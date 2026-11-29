# VatBlitz Lexware Export extension

Fetches the two Lexware DATEV exports (Buchungsstapel + Kontoumsaetze/Girokonten)
using your own already-logged-in browser session, and uploads them straight into
VatBlitz. Runs entirely client-side: no server-side browser, no stored password,
no dedicated debug-port Chrome profile needed.

## Load it (unpacked, for development)

1. Open `chrome://extensions`.
2. Turn on "Developer mode" (top right).
3. Click "Load unpacked" and select this `chrome-extension/` folder.
4. Copy the extension's ID shown on its card.
5. Add it to your repo's `.env`:
   ```
   NEXT_PUBLIC_LEXWARE_EXTENSION_ID=<the id you copied>
   ```
6. Restart `npm run dev` (env vars are read at build/start time).

Reloading the extension from the same folder path keeps the same ID; you only
need to repeat step 4/5 if you remove and re-add it, or move the folder.

## How it works

- Your VatBlitz web page (`src/lib/lexwareExtension.ts`) messages the extension
  directly via `chrome.runtime.sendMessage`, which Chrome exposes to pages
  matching `externally_connectable` in `manifest.json` (currently
  `http://localhost:3000/*` -- add your production origin here too once you
  deploy).
- `background.js` opens (or reuses) a background Lexware tab, asks
  `content-script.js` to drive the real Export UI (same fields/buttons a human
  clicks), then polls the job-status endpoint and downloads the finished file
  directly via `fetch(..., { credentials: "include" })` -- this works because
  an extension's background fetch with `host_permissions` can read
  authenticated response bodies, unlike a page's own JS.
- It POSTs the ZIP bytes to `/api/v1/clients/:id/integrations/lexware/export-upload`,
  which parses and upserts them (same logic the CDP-based server job uses).

## What's unverified

The content script's selectors (button/field text, placeholders) are built from
what we observed on screenshots and network inspection earlier in this
project, not from live interaction -- there's no GUI browser available to test
against while building this. The very first real run is the first live test.
If a step fails, the error names exactly which element it couldn't find (e.g.
"Timed out waiting for 'Individueller Zeitraum toggle'") -- that pinpoints the
one line in `content-script.js` to fix, not a guessing game.

## Requirements for it to actually work

- You must be logged into Lexware *in the same Chrome profile* the extension
  is installed in (any tab, or none open yet -- the extension opens one).
- You must be logged into VatBlitz in that same browser (for the upload
  request's session cookie).
- No `--remote-debugging-port` / dedicated profile dance needed for this path
  -- that's only for the CDP-based fallback (`scripts/lexware/browser.ts`),
  used automatically when this extension isn't installed or doesn't respond.
