// VatBlitz Lexware Export -- background service worker.
//
// Receives a request from the VatBlitz web app (via externally_connectable),
// drives Lexware's own Export UI in a background tab through content-script.js,
// then fetches the resulting job + file DIRECTLY with the user's own Lexware
// session cookies (host_permissions lets an extension's background fetch()
// read authenticated response bodies cross-origin -- a restriction that
// applies to some other automation tools, not to a normal extension), and
// posts the ZIP bytes straight to VatBlitz's own API. No server-side browser
// involved anywhere in this path.
//
// Design notes (why it's built this way, from two rounds of review before
// writing this):
//  - We drive the real Export UI via the content script (clicking the actual
//    "Individueller Zeitraum" control, filling the actual date fields) rather
//    than hand-building a POST body for Lexware's internal job-creation
//    endpoint, which is undocumented. We DO call the job-status GET and file
//    GET endpoints directly -- those are plain authenticated reads with an
//    obvious, stable shape, which is a much safer thing to hand-roll than a
//    POST that creates something.
//  - The Lexware tab is opened with active:false so this never steals focus
//    from whatever the user is doing.
//  - Polling uses short (2s) gaps specifically so the MV3 service worker's
//    ~30s idle-termination timer never has a long enough gap to fire --
//    there's always another fetch in flight well within that window.

const JOB_LIST_URL = "https://app.lexware.de/dataexport/dataexport-rest/job/v100/file-exports-for-common-list";
const EXPORT_URL = "https://app.lexware.de/dataexport/export/";

function pad2(n) { return String(n).padStart(2, "0"); }
function ddmmyyyy(d) { return `${pad2(d.getUTCDate())}.${pad2(d.getUTCMonth() + 1)}.${d.getUTCFullYear()}`; }

async function fetchJobList() {
  const res = await fetch(JOB_LIST_URL, { credentials: "include" });
  if (!res.ok) throw new Error(`Lexware job list fetch failed: ${res.status} (are you logged in to Lexware in this browser?)`);
  return res.json();
}

async function pollForJob(type, start, end, beforeIds) {
  const deadline = Date.now() + 60_000;
  const wantStart = start.toISOString().slice(0, 10);
  const wantEnd = end.toISOString().slice(0, 10);
  while (Date.now() < deadline) {
    const jobs = await fetchJobList();
    const match = jobs.find((j) =>
      j.type === type && !beforeIds.has(j.id) &&
      j.properties?.dateRange?.startDate === wantStart &&
      j.properties?.dateRange?.endDate === wantEnd
    );
    if (match && match.status === "OK" && match.fileMetaDataList?.length) return match;
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error(`Timed out waiting for a completed '${type}' export job.`);
}

async function fetchFileBase64(jobId, fileId) {
  const url = `https://app.lexware.de/dataexport/dataexport-rest/job/v100/${jobId}/file/${fileId}`;
  const res = await fetch(url, { credentials: "include" });
  if (!res.ok) throw new Error(`Lexware file fetch failed: ${res.status}`);
  const buf = await res.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(binary);
}

function waitForTabComplete(tabId) {
  return new Promise((resolve) => {
    function listener(id, info) {
      if (id === tabId && info.status === "complete") {
        chrome.tabs.onUpdated.removeListener(listener);
        resolve();
      }
    }
    chrome.tabs.onUpdated.addListener(listener);
  });
}

async function getOrCreateLexwareTab() {
  const tabs = await chrome.tabs.query({ url: "https://app.lexware.de/*" });
  if (tabs[0]) {
    if (!tabs[0].url?.startsWith(EXPORT_URL)) {
      const done = waitForTabComplete(tabs[0].id);
      await chrome.tabs.update(tabs[0].id, { url: EXPORT_URL });
      await done;
    }
    return tabs[0];
  }
  const created = await chrome.tabs.create({ url: EXPORT_URL, active: false });
  await waitForTabComplete(created.id);
  return created;
}

// The "complete" navigation event only means the base page loaded -- the
// Lexware SPA still needs a moment to hydrate and render the actual export
// form before the content script's selectors find anything. Retry briefly
// rather than failing on the very first message.
async function sendToContentScript(tabId, message) {
  const deadline = Date.now() + 20_000;
  let lastErr;
  while (Date.now() < deadline) {
    try { return await chrome.tabs.sendMessage(tabId, message); }
    catch (e) { lastErr = e; await new Promise((r) => setTimeout(r, 500)); }
  }
  throw new Error(`Could not reach the Lexware export page: ${lastErr?.message ?? lastErr}`);
}

async function runExport({ clientId, month, apiBase, beraterNr, mandantenNr }) {
  if (!clientId || !/^\d{4}-\d{2}$/.test(month || "")) throw new Error("run-export requires clientId and month (YYYY-MM)");
  const [year, mon] = month.split("-").map(Number);
  const start = new Date(Date.UTC(year, mon - 1, 1));
  const end = new Date(Date.UTC(year, mon, 0));

  const tab = await getOrCreateLexwareTab();

  const beforeBs = new Set((await fetchJobList()).map((j) => j.id));
  const bsRes = await sendToContentScript(tab.id, {
    action: "trigger-buchungsstapel",
    start: ddmmyyyy(start), end: ddmmyyyy(end),
    beraterNr: beraterNr || "1001", mandantenNr: mandantenNr || "1",
  });
  if (!bsRes?.ok) throw new Error(bsRes?.error || "Could not trigger the Buchungsstapel export on the Lexware page.");
  const bsJob = await pollForJob("DatevBookingStack", start, end, beforeBs);
  const buchungsstapelZipBase64 = await fetchFileBase64(bsJob.id, bsJob.fileMetaDataList[0].id);

  const beforeBank = new Set((await fetchJobList()).map((j) => j.id));
  const bankRes = await sendToContentScript(tab.id, { action: "trigger-girokonten", start: ddmmyyyy(start), end: ddmmyyyy(end) });
  if (!bankRes?.ok) throw new Error(bankRes?.error || "Could not trigger the Girokonten export on the Lexware page.");
  const bankJob = await pollForJob("DatevFinancialTransaction", start, end, beforeBank);
  const kontoumsaetzeZipBase64 = await fetchFileBase64(bankJob.id, bankJob.fileMetaDataList[0].id);

  const uploadRes = await fetch(`${apiBase}/api/v1/clients/${clientId}/integrations/lexware/export-upload`, {
    method: "POST",
    credentials: "include",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ month, buchungsstapelZipBase64, kontoumsaetzeZipBase64 }),
  });
  const uploadJson = await uploadRes.json().catch(() => ({}));
  if (!uploadRes.ok) throw new Error(uploadJson.error || `Upload to VatBlitz failed: ${uploadRes.status} (are you logged in to VatBlitz in this browser?)`);
  return uploadJson;
}

chrome.runtime.onMessageExternal.addListener((message, _sender, sendResponse) => {
  if (message?.type === "ping") { sendResponse({ ok: true }); return false; }
  if (message?.type === "run-export") {
    runExport(message)
      .then((result) => sendResponse({ ok: true, result }))
      .catch((err) => sendResponse({ ok: false, error: String(err?.message ?? err) }));
    return true; // keep the message channel open for the async response
  }
  return false;
});
