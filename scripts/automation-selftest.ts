// Orchestrator self-test against the real DB. Uses stand-in scripts (AUTOMATION_MAIN) so no Lexware/Claude traffic is generated,
// plus one run of the REAL tool through an unreachable proxy. Usage: tsx --env-file=.env scripts/automation-selftest.ts <stubDir>
import { execFileSync } from "child_process";
import fs from "fs";
import path from "path";
import { PrismaClient } from "@prisma/client";
import { ensureClientDir, TOOL_DIR, clientDir } from "../src/lib/automation/config";
import { runClientAutomation } from "../src/lib/automation/run";
import { listReview } from "../src/lib/automation/review";
import { selftestClient } from "./_selftest-client";

const db = new PrismaClient();
const stubs = process.argv[2];
const must = (cond: unknown, msg: string) => { console.log(cond ? "  PASS" : "  FAIL", msg); if (!cond) process.exitCode = 1; };

async function main() {
  process.env.ANTHROPIC_API_KEY = "test-anthropic-key"; process.env.AUTOMATION_EXTRACT = "mock"; // never call Claude with the fake key
  const client = await selftestClient(db);
  const id = client.id; const dir = ensureClientDir(id);
  await db.client.update({ where: { id }, data: { vatId: "DE123456789", ibans: ["DE89370400440532013000"], zuPruefenOutgoId: null } });
  // pre-seed the client's cache the way the tool's own categories sync would (schema from the tool, row = "Zu prüfen")
  fs.rmSync(path.join(dir, "db", "lexware.db"), { force: true });
  execFileSync(path.join(path.dirname(TOOL_DIR), ".venv/bin/python"), ["-c", `import sqlite3;c=sqlite3.connect('db/lexware.db');c.executescript(open('${TOOL_DIR}/db/schema.sql').read());c.execute("INSERT INTO posting_categories (id,name,type,split_allowed,group_name,contact_required,last_synced_at) VALUES ('aaaaaaaa-0000-4000-8000-000000000001','Zu prüfen','outgo',0,'Sonstige',0,'2026-11-26')");c.execute("INSERT INTO posting_categories (id,name,type,split_allowed,group_name,contact_required,last_synced_at) VALUES ('aaaaaaaa-0000-4000-8000-000000000002','Bürobedarf','outgo',0,'Sonstige',0,'2026-11-26')");c.commit()`], { cwd: dir });
  for (const sub of ["inbox", "processed", "failed"]) for (const f of fs.readdirSync(path.join(dir, "pdf", sub))) fs.unlinkSync(path.join(dir, "pdf", sub, f));
  fs.rmSync(path.join(dir, "review.json"), { force: true });
  const logCount = async (action: string) => db.activityLogEntry.count({ where: { clientId: id, action } });
  const base = { run: await logCount("automation.run"), failed: await logCount("automation.failed") }; // earlier runs of this script stay in the log: compare deltas

  console.log("1) success run (stub prints the tool's summary line + per-PDF blocks)");
  process.env.AUTOMATION_MAIN = path.join(stubs, "ok_stub.py");
  const r1 = await runClientAutomation(id, { trigger: "manual" });
  must(r1.status === "ok", "status ok");
  if (r1.status === "ok") must(JSON.stringify(r1.summary) === JSON.stringify({ contacts: 12, categories: 40, downloaded: 5, open: 1, skipped: 2, failed: 2 }), "summary parsed from the tool's own line: " + JSON.stringify(r1.summary));
  const c1 = await db.client.findUniqueOrThrow({ where: { id } });
  must(c1.zuPruefenOutgoId === "aaaaaaaa-0000-4000-8000-000000000001", "ZU_PRUEFEN_OUTGO_ID discovered from the client's db/lexware.db and stored: " + c1.zuPruefenOutgoId);
  const envText = fs.readFileSync(path.join(dir, ".env"), "utf8");
  must(/LEXWARE_API_KEY=\S+/.test(envText) && /ANTHROPIC_API_KEY=test-anthropic-key/.test(envText) && /OWN_VAT_ID=DE123456789/.test(envText) && /OWN_IBANS=DE89370400440532013000/.test(envText) && envText.includes(`OWN_NAME="${client.name}"`) && /ZU_PRUEFEN_OUTGO_ID=aaaaaaaa-0000-4000-8000-000000000001/.test(envText), ".env generated with all six variables");
  must((fs.statSync(path.join(dir, ".env")).mode & 0o777) === 0o600, ".env is 0600");
  must((await logCount("automation.run")) - base.run === 1 && (await logCount("automation.failed")) - base.failed === 0, "one ActivityLogEntry automation.run");
  const rv = listReview(id);
  console.log("   review:", rv.map((x) => `${x.folder}/${x.reason}`).join(", "));
  must(rv.length === 4 && rv.some((x) => x.folder === "failed" && x.reason === "no_invoice_number") && rv.some((x) => x.folder === "failed" && x.reason === "put_failed") && rv.some((x) => x.folder === "inbox" && x.reason === "no_contact" && x.vendor === "Labelident GmbH") && rv.some((x) => x.folder === "processed" && x.reason === "locked_bank_transaction"), "review view: failed + no-contact (inbox) + locked (processed), with reasons");

  console.log("2) key rotation / client edit -> .env regenerated");
  await db.client.update({ where: { id }, data: { ibans: ["DE89370400440532013000", "DE27100777770209299700"] } });
  const { writeClientEnv } = await import("../src/lib/automation/env");
  const w = await writeClientEnv(id);
  must(w.changed && /OWN_IBANS=DE89370400440532013000,DE27100777770209299700/.test(fs.readFileSync(path.join(dir, ".env"), "utf8")), ".env rewritten with the new IBAN list");
  must(!(await writeClientEnv(id)).changed, "no rewrite when nothing changed");

  console.log("3) pipeline break: non-zero exit");
  process.env.AUTOMATION_MAIN = path.join(stubs, "fail_stub.py");
  const r2 = await runClientAutomation(id);
  must(r2.status === "pipeline_failed" && r2.reason === "nonzero_exit" && /401/.test(r2.detail), "nonzero_exit with stderr tail: " + (r2.status === "pipeline_failed" ? r2.detail.slice(0, 80) : ""));
  console.log("4) exit 0 but no summary");
  process.env.AUTOMATION_MAIN = path.join(stubs, "nosummary_stub.py");
  const r3 = await runClientAutomation(id);
  must(r3.status === "pipeline_failed" && r3.reason === "no_summary", "no_summary");
  console.log("5) timeout");
  process.env.AUTOMATION_MAIN = path.join(stubs, "slow_stub.py"); process.env.AUTOMATION_TIMEOUT_MS = "1500";
  const r4 = await runClientAutomation(id);
  must(r4.status === "pipeline_failed" && r4.reason === "timeout", "timeout");
  delete process.env.AUTOMATION_TIMEOUT_MS;
  must((await logCount("automation.failed")) - base.failed === 3 && (await logCount("automation.run")) - base.run === 1, "failures logged as automation.failed (3), distinct from automation.run (1)");

  console.log("6) REAL tool (main.py) in the client folder, network blocked via an unreachable proxy");
  delete process.env.AUTOMATION_MAIN; process.env.LEXWARE_MODE = "live"; process.env.HTTPS_PROXY = "http://127.0.0.1:9"; process.env.HTTP_PROXY = "http://127.0.0.1:9";
  const r5 = await runClientAutomation(id);
  must(r5.status === "pipeline_failed" && r5.reason === "nonzero_exit", "real main.py ran and broke on the network step -> logged as pipeline failure: " + (r5.status === "pipeline_failed" ? r5.detail.slice(-110) : r5.status));
  must(fs.existsSync(path.join(dir, "db", "lexware.db")) && !fs.existsSync(path.join(TOOL_DIR, "db", "lexware.db")), "tool wrote its state in the client folder, not in the tool folder");

  console.log("7) skipped when there is no active Lexware integration");
  const other = await db.client.findFirstOrThrow({ where: { name: "Dr. Schmidt Beratung" } });
  const r6 = await runClientAutomation(other.id);
  must(r6.status === "skipped", "desktop client skipped: " + JSON.stringify(r6));
  console.log(clientDir(id));
}
main().catch((e) => { console.error(e); process.exit(1); }).finally(() => db.$disconnect());
