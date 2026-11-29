import { z } from "zod";
import { db } from "@/lib/db";
import { route } from "@/lib/api";
import { HttpError } from "@/lib/permissions";
import { clientWhere } from "@/lib/scope";
import { adapterFor } from "@/lib/lexware-legacy";
import { lexwareFor } from "@/lib/lexware";
import { connectLexware } from "@/lib/sync/engine";
import { putSecret } from "@/lib/vault";
import { REPORTABLE } from "@/lib/sync/mapping";
import { isoDate, optionalIsoDate } from "@/lib/validation";

export const GET = route("any", async (c) => {
  const sp = c.req.nextUrl.searchParams;
  const list = (k: string) => sp.get(k)?.split(",").filter(Boolean);
  const where: any = { ...(await clientWhere(c.s)) };
  if (list("status")) where.status = { in: list("status") };
  if (list("legalForm")) where.legalForm = { in: list("legalForm") };
  if (list("industryTag")) where.industryTag = { in: list("industryTag") };
  if (sp.get("bookkeeperId")) where.assignments = { some: { userId: sp.get("bookkeeperId") } };
  if (sp.get("q")) where.name = { contains: sp.get("q"), mode: "insensitive" };
  const [total, rows] = await Promise.all([
    db.client.count({ where }),
    db.client.findMany({
      where, orderBy: { name: "asc" }, skip: (c.page - 1) * c.pageSize, take: c.pageSize,
      include: { vatProfiles: { where: { effectiveTo: null } }, assignments: { include: { user: { select: { id: true, name: true } } } }, integration: true, plugins: { include: { plugin: true } } },
    }),
  ]);
  const comp = await Promise.all(rows.map(async (r) => { // data completeness = share of reportable vouchers with a resolved SKR account
    const base = { clientId: r.id, archived: false, voucherStatus: { in: [...REPORTABLE] } };
    const [t, ok] = await Promise.all([db.voucherMirror.count({ where: base }), db.voucherMirror.count({ where: { ...base, accountNumber: { not: null } } })]);
    return t ? Math.round((ok / t) * 100) : r.completeness;
  }));
  return { total, page: c.page, pageSize: c.pageSize, items: rows.map((r, i) => ({ ...r, completenessScore: comp[i], lastSyncedAt: r.integration?.lastSyncedAt ?? null })) };
});

const vat = z.object({
  filingFrequency: z.enum(["monthly", "quarterly", "annual"]), kleinunternehmer: z.boolean(),
  effectiveFrom: isoDate, effectiveTo: optionalIsoDate,
  standardRate: z.number().default(19), reducedRate: z.number().default(7),
});
const onboardingSchema = z.object({
  name: z.string().min(1).max(255),
  legalForm: z.enum(["einzelunternehmen", "freiberufler", "gbr", "ohg", "kg", "gmbh", "ug"]),
  industryTag: z.string().min(1),
  accountingMethod: z.enum(["eur", "bilanzierung"]),
  fiscalYearStartMonth: z.number().int().min(1).max(12),
  skrVersion: z.enum(["SKR03", "SKR04"]),
  vatProfiles: z.array(vat).min(1),
  integration: z.object({ sourceSystem: z.enum(["lexoffice", "lexware_desktop"]), credentials: z.record(z.string(), z.string()) }),
  bookkeeperId: z.string().optional(), reviewerId: z.string().optional(),
  plugins: z.array(z.object({ pluginId: z.string(), credentials: z.record(z.string(), z.string()) })).default([]),
});

export const POST = route(["admin", "bookkeeper"], async (c) => {
  const b = onboardingSchema.parse(await c.req.json());
  // VAT ranges must not overlap
  const ps = b.vatProfiles.map((v) => ({ ...v, f: new Date(v.effectiveFrom).getTime(), t: v.effectiveTo ? new Date(v.effectiveTo).getTime() : Infinity }));
  for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++)
    if (ps[i].f <= ps[j].t && ps[j].f <= ps[i].t)
      throw new HttpError(422, "Validierungsfehler", { fieldErrors: { vatProfiles: [`Zeiträume überschneiden sich: ${b.vatProfiles[i].effectiveFrom} / ${b.vatProfiles[j].effectiveFrom}`] } });
  // Lexware connection must be testable server-side (re-validated on create)
  let testErr: string | undefined;
  if (b.integration.sourceSystem === "lexoffice") { try { await lexwareFor(b.integration.credentials.apiKey ?? "", "onboarding").profile(); } catch (e: any) { testErr = e.message; } }
  else { const t = await adapterFor("lexware_desktop").testConnection(b.integration.credentials); if (!t.ok) testErr = t.error; }
  if (testErr) throw new HttpError(422, "Validierungsfehler", { fieldErrors: { integration: [testErr] } });
  const assignee = c.s.role === "bookkeeper" ? c.s.userId : b.bookkeeperId;
  const connRef = await putSecret(c.s.firmId, b.integration.credentials);
  const defs = await db.pluginDefinition.findMany({ where: { firmId: c.s.firmId, id: { in: b.plugins.map((p) => p.pluginId) } } });
  const pluginRows: { pluginId: string; installedVersion: string; credentialsRef: string; status: "connected"; channelScope: string }[] = [];
  for (const p of b.plugins) {
    const d = defs.find((x) => x.id === p.pluginId); if (!d) throw new HttpError(422, "Plugin unbekannt");
    const missing = d.requiredCredentials.filter((k) => !p.credentials[k]);
    if (missing.length) throw new HttpError(422, "Validierungsfehler", { fieldErrors: { plugins: missing.map((k) => `${d.name}: ${k} fehlt`) } });
    const scope = d.defaultChannelScope ?? d.slug;
    if (pluginRows.some((r) => r.channelScope === scope)) { const other = defs.find((x) => x.id === pluginRows.find((r) => r.channelScope === scope)!.pluginId)?.name ?? scope; throw new HttpError(409, `Kanal ${scope} ist bereits durch ${other} belegt`, { conflictingPlugin: other, channelScope: scope }); }
    pluginRows.push({ pluginId: d.id, installedVersion: d.version, credentialsRef: await putSecret(c.s.firmId, p.credentials), status: "connected" as const, channelScope: scope });
  }
  const client = await db.client.create({
    data: {
      firmId: c.s.firmId, name: b.name, legalForm: b.legalForm, accountingMethod: b.accountingMethod,
      fiscalYearStartMonth: b.fiscalYearStartMonth, skrVersion: b.skrVersion, industryTag: b.industryTag, status: "active",
      vatProfiles: { create: b.vatProfiles.map((v) => ({ ...v, effectiveFrom: new Date(v.effectiveFrom), effectiveTo: v.effectiveTo ? new Date(v.effectiveTo) : null })) },
      ...(b.integration.sourceSystem === "lexware_desktop" ? { integration: { create: { sourceSystem: "lexware_desktop" as const, status: "connected" as const, credentialsRef: connRef, lastSyncedAt: new Date() } } } : {}),
      plugins: { create: pluginRows },
      assignments: { create: [assignee, b.reviewerId].filter(Boolean).map((u) => ({ firmId: c.s.firmId, userId: u!, assignedByUserId: c.s.userId })) },
    },
  });
  if (b.integration.sourceSystem === "lexoffice") await connectLexware(client.id, c.s.firmId, b.integration.credentials.apiKey ?? ""); // profile -> vault -> webhooks -> backfill (async)
  c.audit({ action: "client.created", targetRef: `client/${client.id}`, after: { name: client.name, legalForm: client.legalForm } });
  return client;
});
