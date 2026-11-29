// VatBlitz Lexware Export -- content script, injected into
// https://app.lexware.de/dataexport/export/*
//
// Drives the real Export UI the same way a human would: finding the actual
// "Individueller Zeitraum" control and date fields and filling them, clicking
// the actual "Export starten" button -- rather than guessing Lexware's
// internal job-creation request schema. This mirrors the approach already
// validated via Playwright/Claude-in-Chrome earlier in this project; the
// mechanism here (a browser extension acting in the user's own real,
// already-logged-in session) carries none of the fingerprints that got a
// freshly-launched automation browser blocked.
//
// UNTESTED LIVE: this sandbox has no GUI browser to click through Lexware's
// actual page with, so these selectors are built from what we observed
// together on screenshots/network inspection earlier, not verified against
// the live DOM. If a selector doesn't match, the error names which step
// failed (see waitFor below) -- paste that back and we fix the one line.

// React-controlled inputs ignore a plain `.value = x` assignment; they only
// pick up a change if you go through the native property setter and then
// dispatch the events React is listening for.
function setReactInputValue(input, value) {
  const proto = input.tagName === "TEXTAREA" ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value").set;
  setter.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

function findByExactText(text) {
  const needle = text.trim();
  const all = document.querySelectorAll("body *");
  for (const el of all) {
    if (el.children.length === 0 && el.textContent?.trim() === needle) return el;
  }
  // Fall back to any element (not just leaves) with that exact text, in case
  // the clickable target wraps a styled inner span rather than being a leaf.
  for (const el of all) {
    if (el.textContent?.trim() === needle) return el;
  }
  return null;
}

async function waitFor(fn, label, timeoutMs = 15000, intervalMs = 300) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const v = fn();
    if (v) return v;
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error(`Timed out waiting for "${label}" on the Lexware export page.`);
}

async function setCustomDateRange(start, end) {
  const toggle = await waitFor(() => findByExactText("Individueller Zeitraum"), "Individueller Zeitraum toggle");
  toggle.click();
  const dateInputs = await waitFor(() => {
    const matches = Array.from(document.querySelectorAll('input[type="text"]')).filter((el) => /^\d{2}\.\d{2}\.\d{4}$/.test(el.value));
    return matches.length >= 2 ? matches : null;
  }, "custom date range inputs");
  setReactInputValue(dateInputs[0], start);
  setReactInputValue(dateInputs[1], end);
}

function clickButtonByText(text) {
  const btn = Array.from(document.querySelectorAll("button")).find((b) => b.textContent?.trim() === text);
  if (!btn) throw new Error(`Button "${text}" not found on the Lexware export page.`);
  btn.click();
}

async function triggerBuchungsstapel({ start, end, beraterNr, mandantenNr }) {
  await setCustomDateRange(start, end);
  const exportType = await waitFor(() => findByExactText("DATEV-konforme Dateien (ohne Belegbilder) exportieren"), "Buchungsstapel export option");
  exportType.click();
  const berater = await waitFor(() => document.querySelector('input[placeholder="Beraternummer (4-7 Ziffern)"]'), "Beraternummer field");
  setReactInputValue(berater, beraterNr);
  const mandant = await waitFor(() => document.querySelector('input[placeholder="Mandantennummer (1-5 Ziffern)"]'), "Mandantennummer field");
  setReactInputValue(mandant, mandantenNr);
  clickButtonByText("Export starten");
}

async function triggerGirokonten({ start, end }) {
  await setCustomDateRange(start, end);
  const giro = await waitFor(() => findByExactText("Girokonten"), "Girokonten option");
  giro.click();
  clickButtonByText("Export starten");
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  (async () => {
    if (message.action === "trigger-buchungsstapel") { await triggerBuchungsstapel(message); return { ok: true }; }
    if (message.action === "trigger-girokonten") { await triggerGirokonten(message); return { ok: true }; }
    return { ok: false, error: `Unknown action: ${message.action}` };
  })()
    .then(sendResponse)
    .catch((err) => sendResponse({ ok: false, error: String(err?.message ?? err) }));
  return true; // async response
});
