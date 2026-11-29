// Approvals flow self-test (mock Lexware + mock extraction, no network). Usage: tsx --env-file=.env scripts/approvals-selftest.ts
import fs from "fs";
import path from "path";
import { randomUUID } from "crypto";
import { PrismaClient } from "@prisma/client";
import { selftestClient } from "./_selftest-client";
import { ensureClientDir } from "../src/lib/automation/config";
import { approveEnrichment, approveVendor, ingestApprovals, rejectVendor } from "../src/lib/automation/approvals";
import { ctxFor } from "../src/lib/sync/engine";
import { bigramSimilarity, enrichmentDiff, hashDiff, matchContact, minimumDataGate, normName } from "../src/lib/automation/identity";

const db = new PrismaClient();
const must = (c: unknown, m: string) => { console.log(c ? "  PASS" : "  FAIL", m); if (!c) process.exitCode = 1; };

async function main() {
  console.log("0) pure identity logic");
  must(normName("Agastya GmbH & Co. KG") === "agastya", "legal suffixes stripped, 'AG' not stripped inside 'Agastya'");
  must(bigramSimilarity("hansa bueroservice", "hansa buroservice") > 0.9, "bigram similarity tolerates typos");
  must(!minimumDataGate({ legalName: "Foo Bar", vatId: null, taxNumber: null, ownName: "X", kleinunternehmer: false }).ok, "gate blocks vendor without VAT / tax number");
  must(minimumDataGate({ legalName: "Foo Bar GmbH", vatId: "DE123456789", taxNumber: null, ownName: "X", kleinunternehmer: false }).ok, "gate passes with a valid VAT ID");
  const d = enrichmentDiff({ vatId: null, email: "a@x.de" }, { vatId: "DE123456789", email: "b@x.de", city: "Köln" });
  must(d.length === 3 && d.find((x) => x.field === "vatId")?.kind === "fill" && d.find((x) => x.field === "email")?.kind === "conflict", "diff: fill vs conflict");
  must(hashDiff(d) === hashDiff([...d].reverse()), "diff hash is order-independent");

  const client = await selftestClient(db); const id = client.id; const dir = ensureClientDir(id);
  await db.contactCreationRequest.deleteMany({ where: { clientId: id } }); await db.contactEnrichmentSuggestion.deleteMany({ where: { clientId: id } });
  fs.rmSync(path.join(dir, "extractions.json"), { force: true });
  const ctx = await ctxFor(id); const { syncContacts } = await import("../src/lib/sync/engine"); await syncContacts(ctx);

  const tag = Math.random().toString(36).slice(2, 7); const V1 = `Brandneu ${tag} Software GmbH`, V2 = `Zweite ${tag} Neuware AG`;
  console.log("1) two PDFs of one unknown vendor + one of another -> 2 pending requests (dedupe)");
  const f1 = `${randomUUID()}.pdf`, f2 = `${randomUUID()}.pdf`, f3 = `${randomUUID()}.pdf`;
  for (const f of [f1, f2, f3]) fs.writeFileSync(path.join(dir, "pdf", "inbox", f), "%PDF-1.4 test");
  const at = new Date().toISOString();
  const entries = { [f1]: { reason: "no_contact" as const, detail: null, vendor: V1, at }, [f2]: { reason: "no_contact" as const, detail: null, vendor: V1, at }, [f3]: { reason: "no_contact" as const, detail: null, vendor: V2, at } };
  const r = await ingestApprovals(id, { entries, ok: [] });
  const reqs = await db.contactCreationRequest.findMany({ where: { clientId: id, status: "pending" } });
  must(reqs.length === 2, `2 pending requests (got ${reqs.length}, new=${r.requests})`);
  const brandneu = reqs.find((x) => (x.profile as any).name === V1);
  must(brandneu?.files.length === 2, "both PDFs attached to the same request");
  await ingestApprovals(id, { entries, ok: [] });
  must((await db.contactCreationRequest.count({ where: { clientId: id, status: "pending" } })) === 2, "re-ingest does not duplicate");

  console.log("2) approve -> contact created in Lexware + mirror; reject -> rejected");
  const before = await db.contactMirror.count({ where: { clientId: id } });
  const a = await approveVendor(id, brandneu!.id, "tester");
  const mirror = await db.contactMirror.findUnique({ where: { clientId_lexwareContactId: { clientId: id, lexwareContactId: a.contactId } } });
  must(!!mirror && mirror.displayName === V1 && !!mirror.vatId && (await db.contactMirror.count({ where: { clientId: id } })) === before + 1, "contact mirrored with VAT ID");
  const live = (await ctx.api.contacts(0, 100)).content.find((c) => c.id === a.contactId);
  must(live?.displayName === V1, "contact exists in (mock) Lexware");
  let double = false; try { await approveVendor(id, brandneu!.id, "tester"); } catch { double = true; } must(double, "second decision refused (409)");
  const other = reqs.find((x) => x.id !== brandneu!.id)!; await rejectVendor(id, other.id, "tester");
  must((await db.contactCreationRequest.findUnique({ where: { id: other.id } }))?.status === "rejected", "reject recorded");

  console.log("3) enrichment: booked PDF of an existing contact with missing data -> suggestion -> approve updates contact");
  const target = (await db.contactMirror.findMany({ where: { clientId: id, roles: { has: "vendor" }, vatId: null } }))[0] ?? (await db.contactMirror.findFirstOrThrow({ where: { clientId: id, roles: { has: "vendor" } } }));
  await db.contactMirror.update({ where: { id: target.id }, data: { street: null, zip: null, city: null } });
  const CITY = `Stadt${tag}`; const f4 = `${randomUUID()}.pdf`; fs.writeFileSync(path.join(dir, "pdf", "processed", f4), "%PDF-1.4 test");
  const r2 = await ingestApprovals(id, { entries: {}, ok: [f4] }); // mock extraction derives the vendor from the file name -> will not match; so seed the extraction cache for this file
  const cache = JSON.parse(fs.readFileSync(path.join(dir, "extractions.json"), "utf8")); cache[`processed/${f4}`] = { vendorName: target.displayName, vatId: target.vatId ?? "DE987654321", iban: "DE02120300000000202051", taxNumber: null, street: "Neue Straße 5", zip: "20095", city: CITY, country: "DE", email: null, phone: null, kleinunternehmer: false };
  fs.writeFileSync(path.join(dir, "extractions.json"), JSON.stringify(cache));
  const r3 = await ingestApprovals(id, { entries: {}, ok: [f4] });
  const sug = await db.contactEnrichmentSuggestion.findMany({ where: { clientId: id, status: "pending" } });
  must(r2.enrichments === 0 && r3.enrichments === 1 && sug.length === 1, `one suggestion (first pass ${r2.enrichments}, second ${r3.enrichments})`);
  must((sug[0].diff as any[]).some((x) => x.field === "city"), "diff contains a city entry");
  await ingestApprovals(id, { entries: {}, ok: [f4] });
  must((await db.contactEnrichmentSuggestion.count({ where: { clientId: id, status: "pending" } })) === 1, "same evidence is not duplicated");
  const ap = await approveEnrichment(id, sug[0].id, ["city", "zip", "street", "iban"]);
  const after = await db.contactMirror.findUniqueOrThrow({ where: { clientId_lexwareContactId: { clientId: id, lexwareContactId: sug[0].lexwareContactId } } }); // the contact the suggestion is actually about
  must(ap.applied >= 1 && after.city === CITY && after.iban === "DE02120300000000202051", "contact updated (mirror, IBAN kept locally)");
  must((await ctx.api.contacts(0, 100)).content.find((c) => c.id === sug[0].lexwareContactId)?.city === CITY, "contact updated in (mock) Lexware");

  console.log("4) categories sync");
  const { syncCategories } = await import("../src/lib/sync/engine"); const n = await syncCategories(ctx);
  must(n > 5 && (await db.postingCategory.count({ where: { clientId: id } })) === n, `${n} categories mirrored`);
  for (const f of [f1, f2, f3]) fs.rmSync(path.join(dir, "pdf", "inbox", f), { force: true }); fs.rmSync(path.join(dir, "pdf", "processed", f4), { force: true });
}
main().catch((e) => { console.error(e); process.exit(1); }).finally(() => db.$disconnect());
