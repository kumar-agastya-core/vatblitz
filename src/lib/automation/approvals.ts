import { db } from "../db";
import { enqueue } from "../jobs";
import { HttpError } from "../permissions";
import { automationRunnable } from "./config";
import { extractVendor } from "./extract";
import { ContactCandidate, DiffEntry, EnrichField, Extracted, dedupeKey, enrichmentDiff, hashDiff, matchContact, minimumDataGate, normIban, normName } from "./identity";
import type { ReviewEntry } from "./review";

const ENRICH_CAP = Number(process.env.AUTOMATION_ENRICH_PER_RUN) || 15; // each enrichment read of a PDF costs one Claude call
const enrichmentOn = () => process.env.AUTOMATION_ENRICHMENT !== "false";

async function context(clientId: string) {
  const client = await db.client.findUniqueOrThrow({ where: { id: clientId } });
  const rows = await db.contactMirror.findMany({ where: { clientId } });
  const contacts: ContactCandidate[] = rows.map((c) => ({ id: c.lexwareContactId, name: c.displayName, vatId: c.vatId, iban: c.iban, taxNumber: c.taxNumber, countryCode: c.countryCode, email: c.email, phone: c.phone, street: c.street, zip: c.zip, city: c.city, vendor: c.roles.includes("vendor") }));
  return { client, contacts, own: { vat: client.vatId ?? "", ibans: new Set(client.ibans.map(normIban)), nameNorm: normName(client.name) } };
}
const profileOf = (e: Extracted) => ({ name: e.vendorName ?? "", vatId: e.vatId, taxNumber: e.taxNumber, iban: e.iban, street: e.street, zip: e.zip, city: e.city, countryCode: (e.country ?? "DE").toUpperCase(), email: e.email, phone: e.phone, kleinunternehmer: e.kleinunternehmer });
export type Profile = ReturnType<typeof profileOf>;

/**
 * After every tool run: (1) PDFs that stalled on "no contact" become one pending new-vendor request per vendor,
 * (2) invoices the tool just booked are compared with their Lexware contact and differences become enrichment suggestions.
 * Never throws – approvals are an add-on and must not break a run.
 */
export async function ingestApprovals(clientId: string, run: { entries: Record<string, ReviewEntry>; ok: string[] }): Promise<{ requests: number; enrichments: number }> {
  const out = { requests: 0, enrichments: 0 };
  try {
    const { syncContacts, ctxFor } = await import("../sync/engine"); await syncContacts(await ctxFor(clientId)).catch(() => {}); // the tool created/updated contacts itself: refresh our mirror first
    const { client, contacts, own } = await context(clientId);
    for (const [file, e] of Object.entries(run.entries)) {
      if (e.reason !== "no_contact") continue;
      try { if (await proposeVendor(clientId, client.name, file, e.vendor, contacts, own)) out.requests++; } catch (err) { console.error("[approvals] vendor", file, err); }
    }
    if (enrichmentOn()) for (const file of run.ok.slice(0, ENRICH_CAP)) {
      try { if (await suggestEnrichment(clientId, file, contacts, own)) out.enrichments++; } catch (err) { console.error("[approvals] enrich", file, err); }
    }
  } catch (err) { console.error("[approvals] ingest failed", err); }
  return out;
}

async function proposeVendor(clientId: string, ownName: string, file: string, hint: string | null, contacts: ContactCandidate[], own: Awaited<ReturnType<typeof context>>["own"]) {
  const ex = await extractVendor(clientId, "inbox", file, { ownVat: own.vat, hintName: hint });
  const m = matchContact(ex, contacts, [], own);
  if (m.contactId) return false; // contact exists after all (created in Lexware meanwhile): the tool books it on its next run
  const p = profileOf(ex); const gate = minimumDataGate({ legalName: p.name, vatId: p.vatId, taxNumber: p.taxNumber, ownName, kleinunternehmer: p.kleinunternehmer });
  if (!gate.ok || m.selfMatch) return false; // too little evidence (or the model read the recipient): stays a plain manual-review item
  const key = dedupeKey({ vatId: p.vatId, iban: p.iban, name: p.name });
  const pending = await db.contactCreationRequest.findFirst({ where: { clientId, dedupeKey: key, status: "pending" } });
  const validation = { borderline: m.borderline };
  if (pending) { if (!pending.files.includes(file)) await db.contactCreationRequest.update({ where: { id: pending.id }, data: { files: [...pending.files, file], validation } }); return false; }
  await db.contactCreationRequest.create({ data: { clientId, profile: p, dedupeKey: key, files: [file], validation } });
  return true;
}

async function suggestEnrichment(clientId: string, file: string, contacts: ContactCandidate[], own: Awaited<ReturnType<typeof context>>["own"]) {
  const ex = await extractVendor(clientId, "processed", file, { ownVat: own.vat });
  const m = matchContact(ex, contacts, [], own);
  const c = m.contactId && contacts.find((x) => x.id === m.contactId); if (!c || m.selfMatch) return false;
  const local: Partial<Record<EnrichField, string | null>> = { vatId: c.vatId, iban: c.iban, taxNumber: c.taxNumber, street: c.street ?? null, zip: c.zip ?? null, city: c.city ?? null, email: c.email ?? null, phone: c.phone ?? null };
  const diff = enrichmentDiff(local, { vatId: ex.vatId, iban: ex.iban, taxNumber: ex.taxNumber, street: ex.street, zip: ex.zip, city: ex.city, email: ex.email, phone: ex.phone });
  if (!diff.length) return false;
  const valuesHash = hashDiff(diff);
  const pending = await db.contactEnrichmentSuggestion.findFirst({ where: { clientId, lexwareContactId: c.id, valuesHash, status: "pending" } });
  if (pending) { if (!pending.files.includes(file)) await db.contactEnrichmentSuggestion.update({ where: { id: pending.id }, data: { evidenceCount: { increment: 1 }, files: [...pending.files, file] } }); return false; }
  await db.contactEnrichmentSuggestion.create({ data: { clientId, lexwareContactId: c.id, contactName: c.name, diff: diff as never, valuesHash, files: [file] } });
  return true;
}

// ---------------------------------------------------------------- decisions

/** Create the vendor in Lexware (idempotent: reuses an existing contact with the same VAT ID), mirror it locally, then let the tool book the waiting PDFs. */
export async function approveVendor(clientId: string, id: string, userId: string, edits?: Partial<Profile>) {
  const r = await db.contactCreationRequest.findFirst({ where: { id, clientId } }); if (!r) throw new HttpError(404, "Anfrage nicht gefunden");
  if (r.status !== "pending") throw new HttpError(409, "Anfrage wurde bereits entschieden");
  const p = { ...(r.profile as unknown as Profile), ...(edits ?? {}) };
  const { ctxFor } = await import("../sync/engine"); const ctx = await ctxFor(clientId);
  const existing = await db.contactMirror.findFirst({ where: { clientId, vatId: p.vatId ?? "__none__" } });
  const contactId = existing?.lexwareContactId ?? (await ctx.api.createContact({ name: p.name, vatId: p.vatId, taxNumber: p.taxNumber, iban: p.iban, street: p.street, zip: p.zip, city: p.city, countryCode: p.countryCode, email: p.email, phone: p.phone })).id;
  await db.contactMirror.upsert({ where: { clientId_lexwareContactId: { clientId, lexwareContactId: contactId } }, update: {}, create: { clientId, lexwareContactId: contactId, displayName: p.name, roles: ["vendor"], email: p.email ?? null, phone: p.phone ?? null, vatId: p.vatId ?? null, taxNumber: p.taxNumber ?? null, iban: p.iban ?? null, street: p.street ?? null, zip: p.zip ?? null, city: p.city ?? null, countryCode: p.countryCode ?? "DE" } });
  await db.contactCreationRequest.update({ where: { id }, data: { status: "approved", decidedAt: new Date(), decidedBy: userId, resultingContactId: contactId, profile: p } });
  const queued = await triggerRun(clientId);
  return { contactId, files: r.files.length, queued };
}
export async function rejectVendor(clientId: string, id: string, userId: string) {
  const r = await db.contactCreationRequest.findFirst({ where: { id, clientId } }); if (!r) throw new HttpError(404, "Anfrage nicht gefunden");
  if (r.status !== "pending") throw new HttpError(409, "Anfrage wurde bereits entschieden");
  await db.contactCreationRequest.update({ where: { id }, data: { status: "rejected", decidedAt: new Date(), decidedBy: userId } });
}

/** Apply the suggested fields to the Lexware contact (version-aware PUT) and to the local mirror. `fields` lets the reviewer accept only some of the suggested fields. */
export async function approveEnrichment(clientId: string, id: string, fields?: string[]) {
  const s = await db.contactEnrichmentSuggestion.findFirst({ where: { id, clientId } }); if (!s) throw new HttpError(404, "Vorschlag nicht gefunden");
  if (s.status !== "pending") throw new HttpError(409, "Vorschlag wurde bereits entschieden");
  const diff = (s.diff as unknown as DiffEntry[]).filter((d) => !fields || fields.includes(d.field)); if (!diff.length) throw new HttpError(400, "Keine Felder ausgewählt");
  const patch: Record<string, string> = Object.fromEntries(diff.map((d) => [d.field, d.proposed]));
  const mirror = await db.contactMirror.findUnique({ where: { clientId_lexwareContactId: { clientId, lexwareContactId: s.lexwareContactId } } });
  const { ctxFor } = await import("../sync/engine"); const ctx = await ctxFor(clientId);
  const { iban, ...lexwarePatch } = patch; // IBAN is not part of Lexware's contact schema: stays local
  if (Object.keys(lexwarePatch).length) await ctx.api.updateContact(s.lexwareContactId, { name: mirror?.displayName ?? s.contactName, ...lexwarePatch });
  if (mirror) await db.contactMirror.update({ where: { id: mirror.id }, data: { ...lexwarePatch, ...(iban ? { iban } : {}) } });
  await db.contactEnrichmentSuggestion.update({ where: { id }, data: { status: "approved", decidedAt: new Date() } });
  return { applied: diff.length };
}
export async function rejectEnrichment(clientId: string, id: string) {
  const s = await db.contactEnrichmentSuggestion.findFirst({ where: { id, clientId } }); if (!s) throw new HttpError(404, "Vorschlag nicht gefunden");
  if (s.status !== "pending") throw new HttpError(409, "Vorschlag wurde bereits entschieden");
  await db.contactEnrichmentSuggestion.update({ where: { id }, data: { status: "rejected", decidedAt: new Date() } });
}

/** Queues one run for the client (no-op in mock mode or when one is already queued). Returns whether a job was queued. */
export async function triggerRun(clientId: string) {
  if (!automationRunnable()) return false;
  if (await db.job.count({ where: { clientId, type: "invoice_automation", status: { in: ["queued", "running"] } } })) return true;
  await enqueue("invoice_automation", clientId, { trigger: "manual" }, { priority: 2 }); return true;
}

export async function pendingCounts(clientId: string) {
  const [vendors, enrichments] = await Promise.all([db.contactCreationRequest.count({ where: { clientId, status: "pending" } }), db.contactEnrichmentSuggestion.count({ where: { clientId, status: "pending" } })]);
  return { vendors, enrichments };
}
