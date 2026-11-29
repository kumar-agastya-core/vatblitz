// Job handler for the "lexware_browser_export" job: a server-side fallback
// for the Bank & reconciliation page's Lexware fetch, used when the
// companion Chrome extension (chrome-extension/) isn't installed. Drives a
// dedicated, already-logged-in Chrome over its remote-debugging port (see
// scripts/lexware/browser.ts for the one-time setup), downloads both DATEV
// exports, and hands the bytes to the same ingest logic the extension path
// uses (src/lib/automation/lexwareIngest.ts).
//
// This only works when the VatBlitz server process itself runs on the same
// machine as that dedicated Chrome profile -- i.e. local/on-prem use, not a
// centrally hosted multi-tenant deployment reaching into someone's laptop.
// The extension path (export-upload route) has no such restriction, since
// the browser automation happens client-side in the user's own browser --
// prefer it when available.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { db } from "@/lib/db";
import { registerHandler } from "@/lib/jobs";
import { ingestLexwareExports } from "@/lib/automation/lexwareIngest";
import {
  connectToRunningChrome,
  getOrOpenLexwarePage,
  requireLoggedIn,
  runBuchungsstapelExport,
  runGirokontenExport,
  downloadFile,
} from "../../../scripts/lexware/browser";

export interface LexwareExportPayload {
  month: string; // "YYYY-MM"
  beraterNr?: string;
  mandantenNr?: string;
}

registerHandler("lexware_browser_export", async (job) => {
  const clientId = job.clientId;
  if (!clientId) throw new Error("lexware_browser_export requires a clientId");
  const payload = job.payload as LexwareExportPayload;
  const month = payload.month;
  if (!month || !/^\d{4}-\d{2}$/.test(month)) throw new Error("payload.month must be YYYY-MM");

  const [year, mon] = month.split("-").map(Number);
  const start = new Date(Date.UTC(year, mon - 1, 1));
  const end = new Date(Date.UTC(year, mon, 0));

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "vb-lexware-"));
  const bsZipPath = path.join(tmpDir, "buchungsstapel.zip");
  const bankZipPath = path.join(tmpDir, "kontoumsaetze.zip");

  const { context } = await connectToRunningChrome();
  // deliberately never close()'d -- see scripts/lexware/browser.ts: this is
  // the user's real Chrome, not one this job launched.
  const page = await getOrOpenLexwarePage(context);
  await requireLoggedIn(page);

  const bsResult = await runBuchungsstapelExport(page, start, end, payload.beraterNr ?? "1001", payload.mandantenNr ?? "1");
  await downloadFile(page, bsResult.fileUrl, bsZipPath);

  const bankResult = await runGirokontenExport(page, start, end);
  await downloadFile(page, bankResult.fileUrl, bankZipPath);

  const result = await ingestLexwareExports(clientId, fs.readFileSync(bsZipPath), fs.readFileSync(bankZipPath));
  fs.rmSync(tmpDir, { recursive: true, force: true });

  await db.job.update({
    where: { id: job.id },
    data: { payload: { ...payload, result: { month, ...result } } as never },
  });
});
