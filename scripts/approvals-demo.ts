// Seeds demo approvals for Nordlicht GmbH (mock mode): two new-vendor requests + one contact enrichment, with real (tiny) PDFs so "View document" works.
import fs from "fs"; import path from "path"; import { randomUUID } from "crypto";
import { PrismaClient } from "@prisma/client";
import { ensureClientDir } from "../src/lib/automation/config";
import { ingestApprovals } from "../src/lib/automation/approvals";
const db = new PrismaClient();
const pdf = (txt: string) => { const s = `BT /F1 18 Tf 60 740 Td (${txt}) Tj ET`; const o = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>", "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>", `<< /Length ${s.length} >>\nstream\n${s}\nendstream`, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"]; let out = "%PDF-1.4\n"; const off: number[] = []; o.forEach((b, i) => { off.push(out.length); out += `${i + 1} 0 obj\n${b}\nendobj\n`; }); const x = out.length; out += `xref\n0 ${o.length + 1}\n0000000000 65535 f \n` + off.map((n) => String(n).padStart(10, "0") + " 00000 n \n").join("") + `trailer\n<< /Size ${o.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF`; return out; };
(async () => {
  const c = await db.client.findFirstOrThrow({ where: { name: "Nordlicht GmbH" } }); const dir = ensureClientDir(c.id); const at = new Date().toISOString();
  await db.contactCreationRequest.deleteMany({ where: { clientId: c.id } }); await db.contactEnrichmentSuggestion.deleteMany({ where: { clientId: c.id } });
  const mk = (n: string, folder: string) => { const f = `${randomUUID()}.pdf`; fs.writeFileSync(path.join(dir, "pdf", folder, f), pdf(`Rechnung ${n}`)); return f; };
  const tag = Math.random().toString(36).slice(2, 5).toUpperCase();
  const a1 = mk("A1", "inbox"), a2 = mk("A2", "inbox"), b1 = mk("B1", "inbox");
  const entries = { [a1]: { reason: "no_contact" as const, detail: null, vendor: `Cloudwerk ${tag} GmbH`, at }, [a2]: { reason: "no_contact" as const, detail: null, vendor: `Cloudwerk ${tag} GmbH`, at }, [b1]: { reason: "no_contact" as const, detail: null, vendor: `Druckhaus ${tag} Meier KG`, at } };
  fs.writeFileSync(path.join(dir, "review.json"), JSON.stringify(entries));
  console.log(await ingestApprovals(c.id, { entries, ok: [] }));
  const target = await db.contactMirror.findFirstOrThrow({ where: { clientId: c.id, roles: { has: "vendor" }, displayName: "Kaffeerösterei Berg" } });
  await db.contactMirror.update({ where: { id: target.id }, data: { street: null, city: null, zip: null, vatId: null } });
  const ok = mk("OK", "processed");
  const cache = JSON.parse(fs.readFileSync(path.join(dir, "extractions.json"), "utf8")); cache[`processed/${ok}`] = { vendorName: target.displayName, vatId: "DE811234567", iban: "DE02120300000000202051", taxNumber: null, street: "Speicherstraße 12", zip: "20457", city: "Hamburg", country: "DE", email: "buchhaltung@kaffee-berg.de", phone: null, kleinunternehmer: false };
  fs.writeFileSync(path.join(dir, "extractions.json"), JSON.stringify(cache));
  console.log(await ingestApprovals(c.id, { entries: {}, ok: [ok] }));
  console.log(await db.contactCreationRequest.count({ where: { status: "pending" } }), await db.contactEnrichmentSuggestion.count({ where: { status: "pending" } }));
  await db.$disconnect();
})();
