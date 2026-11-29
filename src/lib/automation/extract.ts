import crypto from "crypto";
import fs from "fs";
import path from "path";
import { clientDir } from "./config";
import { lexwareMode } from "../lexware/signature";
import { getClientAnthropicKey } from "../client-ai-key";
import type { Extracted } from "./identity";

// Vendor-profile extraction for the approvals queue (new-vendor proposals + contact enrichment).
// The invoice tool itself never exposes what it read, so approvals need their own cheap read of the PDF.
// Live: Claude reads the PDF, using the CLIENT's own Anthropic API key (client-ai-key.ts) - never a firm-level
// one, so usage is attributable; a client with no key set gets a clear error, not a silent mock fallback. Mock
// mode (AUTOMATION_EXTRACT=mock or lexwareMode() !== "live"): a deterministic profile derived from the file/vendor
// name (demo + tests, no network, no key needed).
const MODEL = () => process.env.CLAUDE_MODEL ?? "claude-sonnet-5-5";
const PROMPT = (ownVat: string) => `You read ONE invoice PDF. Return ONLY a JSON object describing the ISSUER of the invoice (the vendor), never the recipient${ownVat ? ` (our own VAT ID is ${ownVat}; never return it as the vendor's)` : ""}:
{"vendor_name":"full legal company name","vat_id":"USt-IdNr or null","iban":"vendor IBAN or null","tax_number":"Steuernummer or null","street":"street + number or null","zip":"postcode or null","city":"city or null","country":"ISO-3166 alpha-2 or null","email":"or null","phone":"or null","kleinunternehmer":false}
kleinunternehmer = true only if the invoice cites §19 UStG / Kleinunternehmer. No prose, no markdown.`;

const cacheFile = (clientId: string) => path.join(clientDir(clientId), "extractions.json");
const readCache = (clientId: string): Record<string, Extracted> => { try { return JSON.parse(fs.readFileSync(cacheFile(clientId), "utf8")); } catch { return {}; } };

export const extractionIsLive = () => lexwareMode() === "live" && process.env.AUTOMATION_EXTRACT !== "mock"; // AUTOMATION_EXTRACT=mock forces the deterministic extractor (self-tests); the per-client key itself is checked where it's actually used, since "live" no longer implies a firm-level key exists

function mockExtract(file: string, hintName: string | null): Extracted {
  const name = hintName ?? file.replace(/\.pdf$/i, "").replace(/[-_]+/g, " ");
  const h = parseInt(crypto.createHash("sha1").update(name.toLowerCase()).digest("hex").slice(0, 8), 16);
  const slug = name.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 14) || "vendor";
  return { vendorName: name, vatId: `DE${String(100000000 + (h % 900000000))}`, iban: `DE${String(10 + (h % 80))}37040044${String(h).padStart(10, "0").slice(0, 10)}`, taxNumber: null, street: `Industriestraße ${1 + (h % 90)}`, zip: String(10000 + (h % 80000)), city: ["Hamburg", "Berlin", "München", "Köln"][h % 4], country: "DE", email: `rechnung@${slug}.de`, phone: null, kleinunternehmer: false };
}

/** Reads the vendor profile from a PDF. Cached per client + file name so retries never pay twice. */
export async function extractVendor(clientId: string, folder: "inbox" | "processed", file: string, opts: { ownVat: string; hintName?: string | null }): Promise<Extracted> {
  const cache = readCache(clientId); const key = `${folder}/${file}`;
  if (cache[key]) return cache[key];
  let out: Extracted;
  if (!extractionIsLive()) out = mockExtract(file, opts.hintName ?? null);
  else {
    const apiKey = await getClientAnthropicKey(clientId); // throws ClientAiKeyMissingError if this client has no key configured - no silent fallback
    const pdf = fs.readFileSync(path.join(clientDir(clientId), "pdf", folder, file));
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST", headers: { "content-type": "application/json", "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model: MODEL(), max_tokens: 700, messages: [{ role: "user", content: [{ type: "document", source: { type: "base64", media_type: "application/pdf", data: pdf.toString("base64") } }, { type: "text", text: PROMPT(opts.ownVat) }] }] }),
    });
    if (!res.ok) throw new Error(`Claude ${res.status}: ${(await res.text()).slice(0, 160)}`);
    const text: string = (await res.json()).content?.find((b: { type: string }) => b.type === "text")?.text ?? "";
    const j = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
    const s = (v: unknown) => (typeof v === "string" && v.trim() && v.toLowerCase() !== "null" ? v.trim() : null);
    out = { vendorName: s(j.vendor_name), vatId: s(j.vat_id), iban: s(j.iban), taxNumber: s(j.tax_number), street: s(j.street), zip: s(j.zip), city: s(j.city), country: s(j.country), email: s(j.email), phone: s(j.phone), kleinunternehmer: j.kleinunternehmer === true };
  }
  cache[key] = out; fs.writeFileSync(cacheFile(clientId), JSON.stringify(cache, null, 1), { mode: 0o600 });
  return out;
}
