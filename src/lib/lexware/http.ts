import { acquire } from "./limiter";
import { AuthError, ContactRow, LexwareApi, LexwareError, Page, PostingCategoryRow, RateLimitError, VendorProfile } from "./types";

export const LEXWARE_BASE = "https://api.lexware.io"; // legacy api.lexoffice.io no longer resolves – never fall back to it
// UNCONFIRMED: path of the generic bookkeeping-voucher resource (GET/PATCH). Confirm at developers.lexware.io before going live.
export const VOUCHER_PATH = "/v1/vouchers";
const BACKOFF_MS = [1000, 2000, 4000, 8000, 16000];

/** Lexware contact body for a vendor (company). IBAN is not part of Lexware's contact schema. */
function vendorBody(i: Partial<VendorProfile> & { name: string }) {
  const body: Record<string, unknown> = { roles: { vendor: {} }, company: { name: i.name, ...(i.vatId ? { vatRegistrationId: i.vatId } : {}), ...(i.taxNumber ? { taxNumber: i.taxNumber } : {}), allowTaxFreeInvoices: false } };
  if (i.street || i.zip || i.city) body.addresses = { billing: [{ street: i.street ?? undefined, zip: i.zip ?? undefined, city: i.city ?? undefined, countryCode: i.countryCode ?? "DE" }] };
  if (i.email) body.emailAddresses = { business: [i.email] };
  if (i.phone) body.phoneNumbers = { business: [i.phone] };
  return body;
}
const mapContact = (r: any): ContactRow => { const b = r.addresses?.billing?.[0]; return { id: r.id, displayName: r.company?.name ?? [r.person?.firstName, r.person?.lastName].filter(Boolean).join(" ") ?? "–", roles: [r.roles?.customer && "customer", r.roles?.vendor && "vendor"].filter(Boolean) as ContactRow["roles"], email: r.emailAddresses?.business?.[0] ?? null, phone: r.phoneNumbers?.business?.[0] ?? null, vatId: r.company?.vatRegistrationId ?? null, taxNumber: r.company?.taxNumber ?? null, iban: null, street: b?.street ?? null, zip: b?.zip ?? null, city: b?.city ?? null, countryCode: b?.countryCode ?? null }; };

export function httpLexware(apiKey: string, clientId: string): LexwareApi {
  async function call<T>(method: string, path: string, body?: unknown, raw?: BodyInit, headers: Record<string, string> = {}): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      await acquire(clientId);
      const res = await fetch(LEXWARE_BASE + path, {
        method, headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}), ...headers },
        body: raw ?? (body ? JSON.stringify(body) : undefined),
      });
      if (res.status === 429) { if (attempt >= BACKOFF_MS.length) throw new RateLimitError(); await new Promise((r) => setTimeout(r, BACKOFF_MS[attempt])); continue; }
      if (res.status === 401) throw new AuthError();
      if (!res.ok) throw new LexwareError(res.status, `Lexware ${res.status}: ${(await res.text()).slice(0, 200)}`);
      return (res.status === 204 ? undefined : await res.json()) as T;
    }
  }
  const qs = (o: Record<string, string | number | undefined>) => "?" + Object.entries(o).filter(([, v]) => v !== undefined).map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join("&");
  return {
    profile: () => call("GET", "/v1/profile"),
    voucherlist: (q) => call("GET", "/v1/voucherlist" + qs({ voucherType: "any", voucherStatus: "any", sort: "voucherDate,DESC", size: q.size, page: q.page, updatedDateFrom: q.updatedDateFrom })),
    voucher: (id) => call("GET", `${VOUCHER_PATH}/${id}`),
    payments: (id) => call("GET", `/v1/payments/${id}`),
    contacts: async (page, size) => { const r = await call<Page<any>>("GET", "/v1/contacts" + qs({ page, size })); return { ...r, content: r.content.map(mapContact) }; },
    createContact: async (p) => { const r = await call<{ id: string }>("POST", "/v1/contacts", { version: 0, ...vendorBody(p) }); return { id: r.id }; },
    updateContact: async (id, patch) => { // optimistic locking: re-read the current version, merge, PUT
      const cur = await call<any>("GET", `/v1/contacts/${id}`); const name = cur.company?.name ?? patch.name ?? "";
      const body = vendorBody({ name, ...patch });
      await call("PUT", `/v1/contacts/${id}`, { ...cur, ...body, company: { ...(cur.company ?? {}), ...(body.company as object) }, addresses: (body.addresses as object) ?? cur.addresses, version: cur.version ?? 0 });
    },
    postingCategories: async () => { const out: PostingCategoryRow[] = []; for (let page = 0; page < 20; page++) { const r = await call<Page<any>>("GET", "/v1/posting-categories" + qs({ size: 250, page })); for (const c of r.content) out.push({ id: c.id, name: c.name, type: c.type === "income" ? "income" : "outgo", groupName: c.groupName ?? null, splitAllowed: !!c.splitAllowed, contactRequired: !!c.contactRequired }); if (r.last ?? true) break; } return out; },
    createVoucher: (i) => call("POST", VOUCHER_PATH, i),
    patchVoucher: (id, p) => call("PATCH", `${VOUCHER_PATH}/${id}`, p),
    uploadFile: async (file, name, mime) => { const f = new FormData(); f.append("file", new Blob([new Uint8Array(file)], { type: mime }), name); f.append("type", "voucher"); const r = await call<{ id: string }>("POST", "/v1/files", undefined, f); return { voucherId: r.id }; },
    createSubscription: (eventType, callbackUrl) => call("POST", "/v1/event-subscriptions", { eventType, callbackUrl }),
    deleteSubscription: (id) => call("DELETE", `/v1/event-subscriptions/${id}`),
  };
}
