import fs from "fs";
import path from "path";
import { clientDir, ensureClientDir } from "./config";

// Reasons come from the tool's own stdout ("[skip] …" / "[error] …" lines per "Processing: <voucherId>.pdf" block) and map to the README error table.
export type ReviewReason = "no_contact" | "no_invoice_number" | "locked_bank_transaction" | "claude_failed" | "payload_failed" | "put_failed" | "unexpected_error" | "unknown";
export interface ReviewEntry { reason: ReviewReason; detail: string | null; vendor: string | null; at: string }

export function parseRunOutput(stdout: string): { entries: Record<string, ReviewEntry>; ok: string[] } {
  const entries: Record<string, ReviewEntry> = {}; const ok: string[] = []; let cur: string | null = null; const at = new Date().toISOString();
  const set = (file: string, reason: ReviewReason, detail: string | null, vendor: string | null = null) => { entries[file] = { reason, detail: detail?.slice(0, 400) ?? null, vendor, at }; };
  for (const line of stdout.split("\n")) {
    const p = line.match(/^Processing: (\S+\.pdf)\s*$/); if (p) { cur = p[1]; continue; }
    const u = line.match(/\[unexpected error\] (\S+\.pdf): (.*)$/); if (u) { set(u[1], "unexpected_error", u[2]); continue; }
    if (!cur) continue;
    let m: RegExpMatchArray | null;
    if ((m = line.match(/\[skip\] No contact found for vendor (.+?)\. Create the contact/))) set(cur, "no_contact", null, m[1].replace(/^['"]|['"]$/g, ""));
    else if (/\[skip\] No invoice number found/.test(line)) set(cur, "no_invoice_number", null);
    else if (/\[skip\] Voucher \S+ is locked \(403\)/.test(line)) set(cur, "locked_bank_transaction", null);
    else if ((m = line.match(/\[error\] Claude extraction failed: (.*)$/))) set(cur, "claude_failed", m[1]);
    else if ((m = line.match(/\[error\] Payload build failed: (.*)$/))) set(cur, "payload_failed", m[1]);
    else if ((m = line.match(/\[error\] PUT failed: (.*)$/))) set(cur, "put_failed", m[1]);
    else if (/\[ok\] Voucher \S+ updated/.test(line)) { ok.push(cur); delete entries[cur]; }
  }
  return { entries, ok };
}

const indexFile = (id: string) => path.join(clientDir(id), "review.json");
const readIndex = (id: string): Record<string, ReviewEntry> => { try { return JSON.parse(fs.readFileSync(indexFile(id), "utf8")); } catch { return {}; } };

/** Merges one run's findings into the client's review index (success clears an entry; newer findings replace older ones). */
export function mergeReview(clientId: string, run: { entries: Record<string, ReviewEntry>; ok: string[] }) {
  ensureClientDir(clientId); const idx = readIndex(clientId);
  for (const f of run.ok) delete idx[f];
  Object.assign(idx, run.entries);
  fs.writeFileSync(indexFile(clientId), JSON.stringify(idx, null, 1), { mode: 0o600 });
}

export interface ReviewItem { file: string; voucherId: string; folder: "failed" | "inbox" | "processed"; reason: ReviewReason; detail: string | null; vendor: string | null; lastSeenAt: string | null; sizeBytes: number; modifiedAt: string; lexwareUrl: string }

/**
 * What needs a human: everything in pdf/failed/ (the tool's "needs manual review" folder), plus two cases the tool handles differently
 * from its own README: "no contact" PDFs stay in pdf/inbox/ (retried each run) and "locked (403)" PDFs are moved to pdf/processed/ with the voucher unchanged.
 */
export function listReview(clientId: string): ReviewItem[] {
  ensureClientDir(clientId); const root = clientDir(clientId); const idx = readIndex(clientId); const out: ReviewItem[] = [];
  const scan = (folder: ReviewItem["folder"], only?: (e: ReviewEntry | undefined) => boolean) => {
    const dir = path.join(root, "pdf", folder);
    for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
      if (!/\.pdf$/i.test(f)) continue; const e = idx[f];
      if (only && !only(e)) continue;
      const st = fs.statSync(path.join(dir, f));
      out.push({ file: f, voucherId: f.replace(/\.pdf$/i, ""), folder, reason: e?.reason ?? "unknown", detail: e?.detail ?? null, vendor: e?.vendor ?? null, lastSeenAt: e?.at ?? null, sizeBytes: st.size, modifiedAt: st.mtime.toISOString(), lexwareUrl: `https://app.lexware.de/vouchers/${f.replace(/\.pdf$/i, "")}` });
    }
  };
  scan("failed");
  scan("inbox", (e) => e?.reason === "no_contact");
  scan("processed", (e) => e?.reason === "locked_bank_transaction");
  return out.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
}
