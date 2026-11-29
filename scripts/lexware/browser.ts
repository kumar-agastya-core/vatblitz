// Drives Lexware's Export page by ATTACHING to an already-open, already-
// logged-in Chrome instance over the Chrome DevTools Protocol -- never by
// launching a new browser process. Lexware's sign-in/authenticate endpoint
// sits behind bot detection that reliably blocks a freshly-launched
// automation browser (even real Chrome via Playwright's own launch, even
// with anti-automation flags suppressed) with a flat 403. Attaching to your
// own long-lived, hand-logged-in Chrome carries none of those signals --
// it's not a fresh login attempt at all, it's your existing session.
//
// We trigger exports through the actual UI controls (not a hand-built POST
// body for Lexware's internal job API) -- that way the page's own JS
// constructs whatever request shape it wants, and we're not guessing an
// undocumented schema. We DO call the job-status GET endpoint directly to
// poll, since that's a plain authenticated read with an obvious, stable shape.
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";

const EXPORT_URL = "https://app.lexware.de/dataexport/export/";
const JOB_LIST_URL = "https://app.lexware.de/dataexport/dataexport-rest/job/v100/file-exports-for-common-list";

/** Attaches to Chrome's remote-debugging port. Requires Chrome to have been
 *  launched with a dedicated profile, e.g.:
 *    killall "Google Chrome"
 *    open -na "Google Chrome" --args --remote-debugging-port=9222 \
 *      --user-data-dir="$HOME/.vatblitz-chrome"
 *  (Chrome 136+ ignores --remote-debugging-port on the default profile, so a
 *  dedicated --user-data-dir is required -- this also means the debug port
 *  only ever exposes this one dedicated profile, not your everyday browser.)
 *  Log into Lexware once in that window; the session persists in that dir
 *  across restarts, same as any normal Chrome profile. */
export async function connectToRunningChrome(cdpUrl = "http://localhost:9222"): Promise<{ browser: Browser; context: BrowserContext }> {
  let browser: Browser;
  try {
    browser = await chromium.connectOverCDP(cdpUrl);
  } catch (e) {
    throw new Error(
      `Couldn't reach Chrome's debugging port at ${cdpUrl}. Make sure Chrome is running with ` +
      `--remote-debugging-port=9222 --user-data-dir="$HOME/.vatblitz-chrome" and is logged into Lexware. ` +
      `(${(e as Error).message})`
    );
  }
  const context = browser.contexts()[0];
  if (!context) throw new Error("Connected to Chrome, but it has no open profile/context."); // do not call browser.close() here -- see note below
  return { browser, context };
}

/** IMPORTANT: never call `browser.close()` on a browser object returned by
 *  connectOverCDP -- unlike a launched browser, that sends a real Browser.close
 *  CDP command and quits the user's actual Chrome window, including every
 *  other tab they have open. There is nothing to clean up on our end: simply
 *  don't call it, and let the process exit; the CDP websocket drops on its
 *  own without sending Chrome any instruction at all. */

export async function getOrOpenLexwarePage(context: BrowserContext): Promise<Page> {
  const existing = context.pages().find((p) => p.url().includes("lexware.de"));
  return existing ?? (await context.newPage());
}

export async function requireLoggedIn(page: Page): Promise<void> {
  await page.goto(EXPORT_URL, { waitUntil: "domcontentloaded" });
  if (/sign-in|authenticate/.test(page.url())) {
    throw new Error(
      "Not logged into Lexware in the dedicated Chrome profile (redirected to the sign-in page). " +
      "Open that Chrome window and log into Lexware once, then retry."
    );
  }
}

function pad2(n: number): string { return String(n).padStart(2, "0"); }
function ddmmyyyy(d: Date): string { return `${pad2(d.getUTCDate())}.${pad2(d.getUTCMonth() + 1)}.${d.getUTCFullYear()}`; }

export interface ExportJob {
  id: string;
  type: string;
  status: string;
  fileMetaDataList: { id: string; fileName: string }[] | null;
}

async function fetchJobList(page: Page): Promise<ExportJob[]> {
  const res = await page.request.get(JOB_LIST_URL);
  if (!res.ok()) throw new Error(`job list fetch failed: ${res.status()}`);
  return res.json();
}

/** Selects "Individueller Zeitraum" and fills the explicit start/end date fields,
 *  since the "Vordefinierter Zeitraum" dropdown's option labels are locale text
 *  (e.g. "Oktober 2026") -- fragile to depend on for a scripted date range. */
async function setCustomDateRange(page: Page, start: Date, end: Date): Promise<void> {
  await page.getByText("Individueller Zeitraum", { exact: true }).click();
  // The two date textboxes appear once "Individueller Zeitraum" is selected;
  // grab them by their current value pattern (DD.MM.YYYY) right after toggling.
  const candidates = await page.locator("input").all();
  const dateFields: typeof candidates = [];
  for (const el of candidates) {
    const val = await el.inputValue().catch(() => "");
    if (/^\d{2}\.\d{2}\.\d{4}$/.test(val)) dateFields.push(el);
  }
  if (dateFields.length < 2) throw new Error("Could not find the custom date-range inputs after selecting 'Individueller Zeitraum'.");
  await dateFields[0].fill(ddmmyyyy(start));
  await dateFields[1].fill(ddmmyyyy(end));
}

export interface RunExportResult { job: ExportJob; fileUrl: string; }

async function pollForJob(page: Page, type: string, start: Date, end: Date, before: Set<string>): Promise<ExportJob> {
  const deadline = Date.now() + 60_000;
  const wantStart = start.toISOString().slice(0, 10);
  const wantEnd = end.toISOString().slice(0, 10);
  while (Date.now() < deadline) {
    const jobs = await fetchJobList(page);
    const match = jobs.find((j: any) =>
      j.type === type && !before.has(j.id) &&
      j.properties?.dateRange?.startDate === wantStart &&
      j.properties?.dateRange?.endDate === wantEnd
    );
    if (match && match.status === "OK" && match.fileMetaDataList?.length) return match;
    await page.waitForTimeout(2000);
  }
  throw new Error(`Timed out waiting for a completed '${type}' export job.`);
}

/** Buchungsstapel (DATEV-konforme Dateien ohne Belegbilder): booking ledger for the period. */
export async function runBuchungsstapelExport(page: Page, start: Date, end: Date, beraterNr: string, mandantenNr: string): Promise<RunExportResult> {
  await requireLoggedIn(page);
  const before = new Set((await fetchJobList(page)).map((j) => j.id));
  await setCustomDateRange(page, start, end);
  await page.getByText("DATEV-konforme Dateien (ohne Belegbilder) exportieren", { exact: true }).click();
  await page.getByPlaceholder("Beraternummer (4-7 Ziffern)").fill(beraterNr);
  await page.getByPlaceholder("Mandantennummer (1-5 Ziffern)").fill(mandantenNr);
  await page.getByRole("button", { name: "Export starten" }).first().click();
  const job = await pollForJob(page, "DatevBookingStack", start, end, before);
  const file = job.fileMetaDataList![0];
  return { job, fileUrl: `https://app.lexware.de/dataexport/dataexport-rest/job/v100/${job.id}/file/${file.id}` };
}

/** Kontoumsätze der Geschäftskonten -> Girokonten: reconciled bank transactions for the period. */
export async function runGirokontenExport(page: Page, start: Date, end: Date): Promise<RunExportResult> {
  await requireLoggedIn(page);
  const before = new Set((await fetchJobList(page)).map((j) => j.id));
  await setCustomDateRange(page, start, end);
  await page.getByText("Girokonten", { exact: true }).click();
  await page.getByRole("button", { name: "Export starten" }).first().click();
  const job = await pollForJob(page, "DatevFinancialTransaction", start, end, before);
  const file = job.fileMetaDataList![0];
  return { job, fileUrl: `https://app.lexware.de/dataexport/dataexport-rest/job/v100/${job.id}/file/${file.id}` };
}

export async function downloadFile(page: Page, fileUrl: string, saveAs: string): Promise<void> {
  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout: 30_000 }),
    page.goto(fileUrl).catch(() => {}), // navigation itself resolves with no page load (it's a download)
  ]);
  await download.saveAs(saveAs);
}
