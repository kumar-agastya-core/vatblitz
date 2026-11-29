"use client";
// Thin wrapper around messaging the VatBlitz Lexware Chrome extension
// (chrome-extension/ in this repo -- see its README for what it does and how
// to load it unpacked). The extension runs the whole Lexware automation
// inside the user's own browser, using their own session, and uploads the
// result straight to export-upload -- this file just starts that off and
// waits for the extension's final response.
const EXTENSION_ID = process.env.NEXT_PUBLIC_LEXWARE_EXTENSION_ID;

function sendToExtension<T = any>(message: unknown, timeoutMs = 5000): Promise<T> {
  return new Promise((resolve, reject) => {
    const w = window as any;
    if (!EXTENSION_ID || !w.chrome?.runtime?.sendMessage) { reject(new Error("Lexware-Erweiterung nicht verfügbar")); return; }
    const timer = setTimeout(() => reject(new Error("Lexware-Erweiterung hat nicht geantwortet")), timeoutMs);
    try {
      w.chrome.runtime.sendMessage(EXTENSION_ID, message, (response: any) => {
        clearTimeout(timer);
        if (w.chrome.runtime.lastError) { reject(new Error(w.chrome.runtime.lastError.message)); return; }
        if (!response) { reject(new Error("Keine Antwort von der Erweiterung")); return; }
        resolve(response);
      });
    } catch (e) { clearTimeout(timer); reject(e as Error); }
  });
}

export async function isLexwareExtensionAvailable(): Promise<boolean> {
  try { const r = await sendToExtension<{ ok: boolean }>({ type: "ping" }, 1500); return !!r?.ok; }
  catch { return false; }
}

export async function runLexwareExtensionFetch(params: { clientId: string; month: string; beraterNr?: string; mandantenNr?: string }) {
  const r = await sendToExtension<{ ok: boolean; error?: string; result?: unknown }>(
    { type: "run-export", apiBase: window.location.origin, ...params },
    150_000, // the real export + upload can take a minute or two
  );
  if (!r.ok) throw new Error(r.error ?? "Lexware-Export fehlgeschlagen");
  return r.result;
}
