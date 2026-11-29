import { createHash, randomUUID } from "crypto";
import fs from "fs";
import path from "path";
import { MOCK_CATEGORIES } from "./categories";
import { mockSign } from "./signature";
import { AuthError, ContactRow, PostingCategoryRow, VendorProfile, CreateVoucherInput, LexwareApi, LexwareError, Page, PatchVoucherInput, PaymentDetail, Profile, VoucherDetail, VoucherRow } from "./types";
import { acquire } from "./limiter";

// File-persisted mock of the Lexware Office API (state per API key) so created/patched vouchers survive restarts.
interface State { profile: Profile; contacts: ContactRow[]; vouchers: Record<string, VoucherDetail>; payments: Record<string, PaymentDetail>; subs: Record<string, { eventType: string; callbackUrl: string }> }
const DIR = path.join(process.cwd(), ".data", "lexware-mock");
const cache = new Map<string, { s: State; mtime: number }>();
const rng = (seed: string) => { let h = parseInt(createHash("sha1").update(seed).digest("hex").slice(0, 8), 16); return () => ((h = (h * 1664525 + 1013904223) >>> 0) / 4294967296); };
const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 864e5);
const keyFile = (apiKey: string) => path.join(DIR, createHash("sha1").update(apiKey).digest("hex").slice(0, 12) + ".json");

function generate(apiKey: string): State {
  const r = rng(apiKey); const pick = <T,>(a: readonly T[]) => a[Math.floor(r() * a.length)];
  const names = ["Müller & Söhne", "Nordwind Logistik", "Hansa Büroservice", "Kaffeerösterei Berg", "Stadtwerke Wolfsburg", "Werbeagentur Pixel", "Lieferant Schmidt", "Kunde Weber GmbH", "Online-Shop Kunde", "Dr. Hoffmann", "Bäckerei Kaiser", "Digital Ideas UG"];
  const contacts: ContactRow[] = names.map((n, i) => ({ id: `ct-${i}`, displayName: n, roles: i % 3 === 0 ? ["vendor"] : i % 3 === 1 ? ["customer"] : ["customer", "vendor"], email: `info@${n.toLowerCase().replace(/[^a-z]/g, "")}.de`, phone: null, vatId: i % 2 === 0 ? `DE${String(100000000 + i * 7919)}` : null, taxNumber: null, iban: null, street: i % 4 === 0 ? `Hauptstraße ${i + 1}` : null, zip: i % 4 === 0 ? "38440" : null, city: i % 4 === 0 ? "Wolfsburg" : null, countryCode: "DE" }));
  const vouchers: Record<string, VoucherDetail> = {}; const payments: Record<string, PaymentDetail> = {};
  const today = new Date(); let n = 1;
  for (let m = 23; m >= 0; m--) {
    const count = 6 + Math.floor(r() * 6);
    for (let k = 0; k < count; k++) {
      const date = addDays(new Date(today.getFullYear(), today.getMonth() - m, 1), Math.floor(r() * 27));
      if (date > today) continue;
      const sales = r() < 0.45; const credit = r() < 0.06;
      const cat = pick(MOCK_CATEGORIES.filter((c) => (sales ? c.kind === "income" : c.kind === "outgo") && (c.id !== "cat-out-new" || m < 2)));
      const total = Math.round((sales ? 400 + r() * 6000 : 60 + r() * 2500) * 100) / 100;
      const type = sales ? (credit ? "salescreditnote" : "salesinvoice") : credit ? "purchasecreditnote" : "purchaseinvoice";
      const age = Math.floor((today.getTime() - date.getTime()) / 864e5);
      let status: VoucherDetail["voucherStatus"] = age > 45 ? (r() < 0.5 ? "paid" : "paidoff") : r() < 0.6 ? "open" : "paid";
      if (age < 20 && r() < 0.12) status = "unchecked"; if (age < 5 && r() < 0.05) status = "blank"; if (r() < 0.02) status = "voided";
      const id = randomUUID(); const contact = pick(contacts); const due = addDays(date, 14 + Math.floor(r() * 16));
      const open = status === "open" ? total : 0;
      vouchers[id] = { id, voucherType: type, voucherStatus: status, voucherNumber: `${sales ? "RE" : "ER"}-${String(n++).padStart(4, "0")}`, voucherDate: iso(date), updatedDate: addDays(date, 2).toISOString(), dueDate: iso(due), contactName: contact.displayName, contactId: contact.id, totalAmount: total, openAmount: open, currency: "EUR", archived: false, categoryId: cat.id, remark: null, version: 1 };
      if (status === "open" || status === "paid" || status === "paidoff") payments[id] = { openAmount: open, paymentStatus: open ? (sales ? "openRevenue" : "openExpense") : "balanced", paidDate: open ? null : iso(addDays(date, 10)), paymentItems: open ? [] : [{ type: "paymentItem", postingDate: iso(addDays(date, 10)), amount: total }] };
    }
  }
  const small = /small|klein/i.test(apiKey); const basic = /basic/i.test(apiKey);
  return { profile: { organizationId: randomUUID(), companyName: apiKey.match(/^name:([^:]+):/)?.[1] ?? "Mock Company GmbH", taxType: small ? "vatfree" : "net", smallBusiness: small, businessFeatures: basic ? ["INVOICING"] : ["INVOICING", "BOOKKEEPING", "DOCUMENT_SCAN"] }, contacts, vouchers, payments, subs: {} };
}
function load(apiKey: string): State {
  // Several server bundles (routes, worker) share the state file: reload whenever another process changed it.
  fs.mkdirSync(DIR, { recursive: true }); const f = keyFile(apiKey);
  const hit = cache.get(apiKey); const mtime = fs.existsSync(f) ? fs.statSync(f).mtimeMs : 0;
  if (hit && hit.mtime === mtime && mtime) return hit.s;
  const s = mtime ? (JSON.parse(fs.readFileSync(f, "utf8")) as State) : generate(apiKey);
  cache.set(apiKey, { s, mtime }); if (!mtime) save(apiKey); return s;
}
const save = (apiKey: string) => { const f = keyFile(apiKey); fs.writeFileSync(f, JSON.stringify(cache.get(apiKey)!.s)); cache.set(apiKey, { s: cache.get(apiKey)!.s, mtime: fs.statSync(f).mtimeMs }); };
const row = (v: VoucherDetail): VoucherRow => ({ id: v.id, voucherType: v.voucherType, voucherStatus: v.voucherStatus, voucherNumber: v.voucherNumber, voucherDate: v.voucherDate, updatedDate: v.updatedDate, dueDate: v.dueDate, contactName: v.contactName, totalAmount: v.totalAmount, openAmount: v.openAmount, currency: "EUR", archived: v.archived });
const paginate = <T,>(all: T[], page: number, size: number): Page<T> => ({ content: all.slice(page * size, (page + 1) * size), totalPages: Math.max(1, Math.ceil(all.length / size)), totalElements: all.length, number: page, last: (page + 1) * size >= all.length });

export function mockLexware(apiKey: string, clientId: string): LexwareApi {
  const guard = async () => { await acquire(clientId); if (!apiKey || /invalid|revoked/i.test(apiKey)) throw new AuthError(); return load(apiKey); };
  return {
    async profile() { return (await guard()).profile; },
    async voucherlist({ page, size, updatedDateFrom }) {
      const s = await guard(); let all = Object.values(s.vouchers);
      if (updatedDateFrom) all = all.filter((v) => v.updatedDate > updatedDateFrom);
      all.sort((a, b) => b.voucherDate.localeCompare(a.voucherDate)); return paginate(all.map(row), page, size);
    },
    async voucher(id) { const v = (await guard()).vouchers[id]; if (!v) throw new LexwareError(404, "voucher not found"); return v; },
    async payments(id) { const p = (await guard()).payments[id]; if (!p) throw new LexwareError(404, "payments not found"); return p; },
    async contacts(page, size) { return paginate((await guard()).contacts, page, size); },
    async createContact(p: VendorProfile) { const s = await guard(); const id = randomUUID(); s.contacts.push({ id, displayName: p.name, roles: ["vendor"], email: p.email ?? null, phone: p.phone ?? null, vatId: p.vatId ?? null, taxNumber: p.taxNumber ?? null, iban: p.iban ?? null, street: p.street ?? null, zip: p.zip ?? null, city: p.city ?? null, countryCode: p.countryCode ?? "DE" }); save(apiKey); return { id }; },
    async updateContact(id: string, patch: Partial<VendorProfile>) { const s = await guard(); const c = s.contacts.find((x) => x.id === id); if (!c) throw new LexwareError(404, "contact not found"); const { name, ...rest } = patch; if (name) c.displayName = name; Object.assign(c, Object.fromEntries(Object.entries(rest).filter(([, v]) => v != null))); save(apiKey); },
    async postingCategories(): Promise<PostingCategoryRow[]> { await guard(); return MOCK_CATEGORIES.map((c) => ({ id: c.id, name: c.name, type: c.kind as "income" | "outgo", groupName: c.kind === "income" ? "Erlöse" : "Aufwendungen", splitAllowed: c.kind === "income", contactRequired: false })); },
    async createVoucher(i: CreateVoucherInput) {
      const s = await guard(); const id = randomUUID(); const now = new Date().toISOString();
      s.vouchers[id] = { id, voucherType: i.voucherType, voucherStatus: "open", voucherNumber: i.voucherNumber ?? null, voucherDate: i.voucherDate, updatedDate: now, dueDate: iso(addDays(new Date(i.voucherDate), 14)), contactName: i.contactName, contactId: null, totalAmount: i.totalAmount, openAmount: i.totalAmount, currency: "EUR", archived: false, categoryId: i.categoryId, remark: i.remark, version: 1 };
      save(apiKey); return { id };
    },
    async patchVoucher(id, p: PatchVoucherInput) {
      const s = await guard(); const v = s.vouchers[id]; if (!v) throw new LexwareError(404, "voucher not found");
      if (v.voucherStatus !== "unchecked" && v.voucherStatus !== "open") throw new LexwareError(409, `voucher in status ${v.voucherStatus} is read-only`); // Lexware's own writability rule
      Object.assign(v, p, { updatedDate: new Date().toISOString(), version: v.version + 1 }); if (p.voucherStatus) { v.voucherStatus = "open"; v.openAmount = v.totalAmount; }
      save(apiKey);
    },
    async uploadFile(_file, fileName) {
      // OCR: Lexware immediately creates a real voucher (blank -> unchecked) with OCR-extracted fields.
      const s = await guard(); const id = randomUUID(); const h = parseInt(createHash("sha1").update(fileName + Date.now()).digest("hex").slice(0, 6), 16);
      const [vendor, ocrCategory] = [["Telekom Deutschland", "cat-out-office"], ["Bürobedarf Meier", "cat-out-office"], ["Tankstelle Aral", "cat-out-other"], ["Amazon Business", "cat-out-goods"], ["Hotel Atlantic", "cat-out-marketing"]][h % 5]; // OCR suggestion follows the vendor
      s.vouchers[id] = { id, voucherType: "purchaseinvoice", voucherStatus: "unchecked", voucherNumber: null, voucherDate: iso(addDays(new Date(), -(h % 9))), updatedDate: new Date().toISOString(), dueDate: null, contactName: vendor, contactId: null, totalAmount: Math.round((20 + (h % 40000) / 100) * 100) / 100, openAmount: 0, currency: "EUR", archived: false, categoryId: ocrCategory, remark: `OCR: ${fileName}`, version: 1 };
      save(apiKey); return { voucherId: id };
    },
    async createSubscription(eventType, callbackUrl) { const s = await guard(); const id = randomUUID(); s.subs[id] = { eventType, callbackUrl }; save(apiKey); return { subscriptionId: id }; },
    async deleteSubscription(id) { const s = await guard(); delete s.subs[id]; save(apiKey); },
  };
}

/** Test/demo helper: mutate the mock account and deliver a signed webhook, as Lexware would. */
export async function mockEmitWebhook(apiKey: string, callbackUrl: string, eventType: string, resourceId: string, organizationId: string) {
  const body = JSON.stringify({ organizationId, eventType, resourceId, eventDate: new Date().toISOString() });
  await fetch(callbackUrl, { method: "POST", headers: { "content-type": "application/json", "X-Lxo-Signature": mockSign(body) }, body });
}
export function mockAddVoucher(apiKey: string, partial: Partial<VoucherDetail> = {}): VoucherDetail {
  const s = load(apiKey); const id = randomUUID(); const now = new Date().toISOString();
  const v: VoucherDetail = { id, voucherType: "salesinvoice", voucherStatus: "open", voucherNumber: `RE-${Math.floor(Math.random() * 9000 + 1000)}`, voucherDate: iso(new Date()), updatedDate: now, dueDate: iso(addDays(new Date(), 14)), contactName: "Neukunde Demo", contactId: null, totalAmount: 1190, openAmount: 1190, currency: "EUR", archived: false, categoryId: "cat-in-19", remark: null, version: 1, ...partial };
  s.vouchers[id] = v; save(apiKey); return v;
}
export function mockDeleteVoucher(apiKey: string, id: string) { const s = load(apiKey); delete s.vouchers[id]; save(apiKey); }
export const mockOrganizationId = (apiKey: string) => load(apiKey).profile.organizationId;
