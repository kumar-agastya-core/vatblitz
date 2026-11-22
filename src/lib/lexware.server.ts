// Server-only: minimal client for the Lexware Office public API.
import type { RunLogger } from "@/lib/pipeline-log.server";

const LEXWARE_API_BASE = "https://api.lexware.io/v1";

// Lexware's hard limit is 2 req/sec (500ms/request). The original Python
// pipeline slept a flat 1.1s before every call — more than double the real
// floor, and with a voucher needing anywhere from 2 (fetch+download) to 6+
// Lexware calls (category resolves, the booking PUT, a post-PUT re-fetch,
// the file re-attach) that excess adds up to real minutes across a batch
// for no safety benefit. 600ms keeps a working margin under the 500ms
// floor instead of doubling it; the 429 retry-with-backoff below is still
// the actual safety net if this ever cuts it too close.
const REQUEST_DELAY_MS = 600;
function throttle(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, REQUEST_DELAY_MS));
}

type LexwareListResponse<T> = { content?: T[]; totalPages?: number; totalElements?: number } | T[];

function extractContent<T>(payload: LexwareListResponse<T>): { items: T[]; totalPages: number } {
  if (Array.isArray(payload)) return { items: payload, totalPages: 1 };
  return { items: payload.content ?? [], totalPages: payload.totalPages ?? 1 };
}

/** Thrown for a 403 on a voucher PUT — means "locked to a bank transaction",
 * not "bad API key". Callers that need to tell the two apart catch this
 * specifically instead of the generic Error 401/403 throws below. */
export class LexwareVoucherLockedError extends Error {
  constructor(voucherId: string) {
    super(`Beleg ${voucherId} ist gesperrt (an Banktransaktion verknüpft)`);
    this.name = "LexwareVoucherLockedError";
  }
}

/** Thrown for a 406 `referenced_category_does_not_exist` — the category UUID
 * we sent was deleted/recreated in Lexware since our last sync. Callers can
 * catch this specifically to re-resolve the category by name and retry. */
export class LexwareCategoryNotFoundError extends Error {
  constructor(public readonly body: string) {
    super(
      "Kategorie-ID existiert nicht mehr in Lexware (vermutlich dort gelöscht/neu " +
        `angelegt) — bitte auf der Kategorien-Seite neu synchronisieren. (${body.slice(0, 200)})`,
    );
    this.name = "LexwareCategoryNotFoundError";
  }
}

// The 1.1s throttle above only paces calls *within* one sequential caller —
// it can't stop two overlapping requests (e.g. a scheduled run and a manual
// approval landing at the same time, or several approve-clicks fired in a
// row) from together bursting past the real 2 req/sec limit. Rather than
// try to build a cross-request global limiter, treat a 429 as the
// self-correcting transient it actually is: back off and retry a few times
// (honoring Retry-After if Lexware sends one) before giving up for real.
const RATE_LIMIT_MAX_RETRIES = 4;

// Same reasoning as anthropic.server.ts's CLAUDE_FETCH_TIMEOUT_MS: a plain
// fetch() with no timeout can simply hang forever on a network stall or a
// Lexware request that never responds — nothing downstream (the per-voucher
// loop, the cron dispatcher) can recover from a Promise that never settles.
// This was the actual cause of a run looking "stuck downloading" with no
// error and no progress. Converts silence past 30s into a normal, already-
// handled failure instead. Lexware itself should answer in well under this;
// 30s is generous headroom, not an expected normal wait.
const LEXWARE_FETCH_TIMEOUT_MS = 30_000;

/** fetch() with the above abort-on-timeout behavior, nothing else — every
 * raw fetch call in this file goes through this instead of calling fetch()
 * directly, so none of them can hang silently. */
async function fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), LEXWARE_FETCH_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (e) {
    if (e instanceof Error && e.name === "AbortError") {
      throw new Error(
        `Lexware-Anfrage nach ${LEXWARE_FETCH_TIMEOUT_MS / 1000}s ohne Antwort abgebrochen`,
      );
    }
    throw e;
  } finally {
    clearTimeout(timeoutId);
  }
}

async function lexwareFetch<T>(
  apiKey: string,
  path: string,
  init?: {
    method?: string;
    body?: unknown;
    accept?: string;
    on403?: "invalid_key" | "locked";
    lockedVoucherId?: string;
  },
): Promise<T> {
  let attempt = 0;
  for (;;) {
    await throttle();
    let res: Response;
    try {
      res = await fetchWithTimeout(`${LEXWARE_API_BASE}${path}`, {
        method: init?.method ?? "GET",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          Accept: init?.accept ?? "application/json",
          ...(init?.body ? { "Content-Type": "application/json" } : {}),
        },
        ...(init?.body ? { body: JSON.stringify(init.body) } : {}),
      });
    } catch (e) {
      // A hang is just as transient/retryable as a 429 — same backoff.
      if (attempt < RATE_LIMIT_MAX_RETRIES) {
        attempt += 1;
        await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** attempt));
        continue;
      }
      throw e;
    }
    if (res.status === 429 && attempt < RATE_LIMIT_MAX_RETRIES) {
      const retryAfterHeader = Number(res.headers.get("retry-after"));
      const waitMs =
        Number.isFinite(retryAfterHeader) && retryAfterHeader > 0
          ? retryAfterHeader * 1000
          : 1000 * 2 ** attempt; // 1s, 2s, 4s, 8s
      attempt += 1;
      await new Promise((resolve) => setTimeout(resolve, waitMs));
      continue;
    }
    return handleLexwareResponse<T>(res, init);
  }
}

async function handleLexwareResponse<T>(
  res: Response,
  init?: { on403?: "invalid_key" | "locked"; lockedVoucherId?: string },
): Promise<T> {
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    if (res.status === 403 && init?.on403 === "locked") {
      throw new LexwareVoucherLockedError(init.lockedVoucherId ?? "?");
    }
    if (res.status === 401 || res.status === 403) {
      throw new Error("Ungültiger API-Schlüssel oder fehlende Berechtigung");
    }
    // A category UUID that once existed but was deleted/recreated in
    // Lexware since our last sync (its own "Zu prüfen" category included —
    // see syncCategories' self-heal for that specific case) surfaces here
    // as a 406 on every single voucher using it, with no other signal.
    // Give a clear, actionable message instead of raw JSON.
    // Lexware has sent this as 406 and (occasionally) 400/422 — key off the
    // IssueList i18nKey, not the status code.
    if (body.includes("referenced_category_does_not_exist")) {
      throw new LexwareCategoryNotFoundError(body);
    }
    throw new Error(`Lexware API-Fehler ${res.status}: ${body.slice(0, 200)}`);
  }
  if (res.status === 204 || !body_has_content(res)) return {} as T;
  return (await res.json()) as T;
}

function body_has_content(res: Response): boolean {
  const len = res.headers.get("content-length");
  return len == null || len !== "0";
}

export type LexwareConnectionTest = {
  companyName: string | null;
  zuPruefenCategory: { id: string; name: string } | null;
};

export async function testLexwareConnection(apiKey: string): Promise<LexwareConnectionTest> {
  const profile = await lexwareFetch<Record<string, unknown>>(apiKey, "/profile");
  const companyName =
    (profile["companyName"] as string | undefined) ??
    (profile["organizationName"] as string | undefined) ??
    null;

  let zuPruefenCategory: { id: string; name: string } | null = null;
  try {
    const categories = await lexwareFetch<LexwareListResponse<{ id: string; name: string }>>(
      apiKey,
      "/posting-categories?size=250",
    );
    const found = extractContent(categories).items.find(
      (c) => typeof c.name === "string" && c.name.toLowerCase().includes("zu prüfen"),
    );
    if (found) zuPruefenCategory = { id: found.id, name: found.name };
  } catch {
    // Category lookup is best-effort; the connection itself is already verified.
  }

  return { companyName, zuPruefenCategory };
}

export type LexwareContact = {
  id: string;
  name: string;
  vatId: string | null;
  taxNumber: string | null;
  iban: string | null;
  street: string | null;
  zip: string | null;
  city: string | null;
  countryCode: string | null;
  email: string | null;
  phone: string | null;
  roleCustomer: boolean;
  roleVendor: boolean;
};

export type RawLexwareContact = {
  id?: string;
  version?: number;
  roles?: { customer?: unknown; vendor?: { voucherConditions?: unknown } | unknown };
  company?: {
    name?: string;
    taxNumber?: string;
    vatRegistrationId?: string;
    contactPersons?: Array<{ emailAddress?: string; phoneNumber?: string }>;
  };
  person?: { firstName?: string; lastName?: string };
  addresses?: {
    billing?: Array<{
      street?: string;
      zip?: string;
      city?: string;
      countryCode?: string;
    }>;
  };
  emailAddresses?: { business?: string[] };
  phoneNumbers?: { business?: string[] };
  note?: string;
  xRechnung?: unknown;
};

export async function fetchLexwareContacts(apiKey: string): Promise<LexwareContact[]> {
  const all: LexwareContact[] = [];
  let page = 0;
  const maxPages = 10;
  while (page < maxPages) {
    const payload = await lexwareFetch<LexwareListResponse<RawLexwareContact>>(
      apiKey,
      `/contacts?vendor=true&size=100&page=${page}`,
    );
    const { items, totalPages } = extractContent(payload);
    for (const raw of items) {
      if (!raw.id) continue;
      const billing = raw.addresses?.billing?.[0];
      const name =
        raw.company?.name ??
        [raw.person?.firstName, raw.person?.lastName].filter(Boolean).join(" ") ??
        "Unbekannt";
      all.push({
        id: raw.id,
        name,
        vatId: raw.company?.vatRegistrationId ?? null,
        taxNumber: raw.company?.taxNumber ?? null,
        iban: null,
        street: billing?.street ?? null,
        zip: billing?.zip ?? null,
        city: billing?.city ?? null,
        countryCode: billing?.countryCode ?? null,
        email: raw.emailAddresses?.business?.[0] ?? null,
        phone: raw.phoneNumbers?.business?.[0] ?? null,
        roleCustomer: Boolean(raw.roles?.customer),
        roleVendor: Boolean(raw.roles?.vendor),
      });
    }
    page += 1;
    if (page >= totalPages || items.length === 0) break;
  }
  return all;
}

export type LexwareContactSyncRow = {
  id: string;
  name: string;
  email: string | null;
  /** "vendor" | "customer" | "both" | "contact" (neither role set). */
  type: string;
  /** Full raw Lexware payload for this contact, stored as-is downstream. */
  raw: RawLexwareContact;
};

// The post-run contact mirror sync (contact-sync.server.ts) needs its own,
// tighter inter-page delay — 300ms, not the 1.1s every other Lexware call
// in this file uses — and needs to run outside lexwareFetch's built-in
// 401/403/lock handling (none of that applies to a read-only GET, and the
// sync must never throw in a way its own caller can't fully control). It
// deliberately calls `fetch` directly instead of going through lexwareFetch.
const CONTACT_SYNC_PAGE_DELAY_MS = 300;
const CONTACT_SYNC_MAX_PAGES = 500; // hard stop against a runaway pagination bug
// Per-page budget, not whole-sync: a single slow/hanging page breaks the
// loop (partial results kept, upserted as-is) instead of risking a stall
// with no cap at all. Deliberately smaller than lexwareFetch's 429 backoff
// ceiling elsewhere — this sync would rather cut a page short and finish
// on the next run than hold things up.
const CONTACT_SYNC_PAGE_TIMEOUT_MS = 5000;

/** One page's worth of the request/status-check/parse, as a single promise
 * so it can be raced against the per-page timeout above. */
async function fetchContactsPage(
  apiKey: string,
  page: number,
): Promise<LexwareListResponse<RawLexwareContact>> {
  const res = await fetch(`${LEXWARE_API_BASE}/contacts?size=100&page=${page}`, {
    headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" },
  });
  if (!res.ok) {
    throw new Error(`Lexware GET /contacts (Seite ${page}) → HTTP ${res.status}`);
  }
  return (await res.json()) as LexwareListResponse<RawLexwareContact>;
}

/** Fetches every contact from Lexware — customer, vendor, or both, no role
 * filter — paginating until Lexware reports no more pages. Used only by the
 * best-effort post-run sync into `lexware_contacts`; the pipeline's own
 * vendor-matching mirror (`contacts`) keeps using fetchLexwareContacts
 * above. Throws on a non-timeout HTTP/network error — the caller
 * (contact-sync.server.ts) is responsible for catching that and treating it
 * as best-effort. A single page timing out is handled here directly: it's
 * logged and the loop breaks, returning whatever pages were already
 * collected, rather than throwing. */
export async function fetchAllLexwareContactsForSync(
  apiKey: string,
  log: RunLogger,
): Promise<LexwareContactSyncRow[]> {
  const all: LexwareContactSyncRow[] = [];
  let page = 0;
  let totalPages = 1;
  for (;;) {
    if (page > 0) {
      await new Promise((resolve) => setTimeout(resolve, CONTACT_SYNC_PAGE_DELAY_MS));
    }

    const pageResult = await Promise.race([
      fetchContactsPage(apiKey, page),
      new Promise<"timeout">((resolve) => {
        setTimeout(() => resolve("timeout"), CONTACT_SYNC_PAGE_TIMEOUT_MS);
      }),
    ]);
    if (pageResult === "timeout") {
      log.warn(
        "contact_sync",
        `Kontakt-Synchronisierung bei Seite ${page + 1} von ${totalPages} abgebrochen (Timeout nach ${CONTACT_SYNC_PAGE_TIMEOUT_MS}ms) — wird beim nächsten Lauf fortgesetzt`,
        { page: page + 1, totalPages },
      );
      break;
    }

    const { items, totalPages: pagesFromPayload } = extractContent(pageResult);
    totalPages = pagesFromPayload;
    for (const raw of items) {
      if (!raw.id) continue;
      const name =
        raw.company?.name ??
        [raw.person?.firstName, raw.person?.lastName].filter(Boolean).join(" ") ??
        "Unbekannt";
      const isVendor = Boolean(raw.roles?.vendor);
      const isCustomer = Boolean(raw.roles?.customer);
      const type =
        isVendor && isCustomer ? "both" : isVendor ? "vendor" : isCustomer ? "customer" : "contact";
      all.push({
        id: raw.id,
        name,
        email: raw.emailAddresses?.business?.[0] ?? null,
        type,
        raw,
      });
    }
    page += 1;
    if (page >= totalPages || items.length === 0 || page >= CONTACT_SYNC_MAX_PAGES) break;
  }
  return all;
}

export type LexwarePostingCategory = {
  id: string;
  name: string;
  type: "income" | "outgo";
  groupName: string;
  splitAllowed: boolean;
  contactRequired: boolean;
};

export async function fetchLexwarePostingCategories(
  apiKey: string,
): Promise<LexwarePostingCategory[]> {
  // Single-page fetch used to silently drop every category past the first
  // 250 — harmless for a small chart of accounts, but this real account has
  // 292, so up to 42 categories (whichever land past page 1 in Lexware's
  // own ordering) were invisible to every lookup that uses this function:
  // live category-UUID resolve at booking time, the sync that populates
  // the local posting_categories mirror, the Categories admin page. A
  // category that's completely real and enabled would get reported as
  // "nicht (mehr) in Lexware gefunden" and silently rerouted to Zu prüfen
  // — not because it was deleted, just because this never asked for page 2.
  const all: LexwarePostingCategory[] = [];
  let page = 0;
  const maxPages = 20; // hard stop against a runaway pagination bug, same pattern as fetchUncheckedVouchers
  for (;;) {
    const payload = await lexwareFetch<
      LexwareListResponse<{
        id: string;
        name: string;
        type: string;
        groupName?: string;
        splitAllowed?: boolean;
        contactRequired?: boolean;
      }>
    >(apiKey, `/posting-categories?size=250&page=${page}`);
    const { items, totalPages } = extractContent(payload);
    for (const c of items) {
      all.push({
        id: c.id,
        name: c.name,
        type: c.type === "income" ? "income" : "outgo",
        groupName: c.groupName ?? "Sonstige",
        splitAllowed: Boolean(c.splitAllowed),
        contactRequired: Boolean(c.contactRequired),
      });
    }
    page += 1;
    if (page >= totalPages || items.length === 0 || page >= maxPages) break;
  }
  return all;
}

/** Live-resolves a posting category's CURRENT UUID by name (case-
 * insensitive, exact match) — the single source of truth both booking
 * paths (pipeline-orchestrator.server.ts and resume-voucher.server.ts) must
 * call right before building a PUT payload. Lexware issues a brand-new
 * UUID whenever a category is deleted/recreated, even with the same name,
 * so a UUID cached in Supabase (posting_categories.id) must never be
 * trusted at booking time — that table stays useful for AI-category-name →
 * Lexware-category-name mapping and the Categories UI, just not for the
 * UUID itself. Returns null if no category with that name exists in
 * Lexware right now (deleted, renamed, or never existed) — callers fall
 * back to a *separate* live lookup for "Zu prüfen", never a hard-coded or
 * cached id. Goes through fetchLexwarePostingCategories, so every call is
 * throttled exactly like every other Lexware call in this file. */
export async function getCategoryUuidByName(
  apiKey: string,
  categoryName: string,
): Promise<string | null> {
  const want = categoryName.trim().toLowerCase();
  if (!want) return null;
  const categories = await fetchLexwarePostingCategories(apiKey);
  return categories.find((c) => c.name.trim().toLowerCase() === want)?.id ?? null;
}

export type LexwareVoucherListItem = {
  id: string;
  voucherType: string;
  voucherStatus: string;
  contactName: string | null;
  voucherDate: string | null;
  totalAmount: number | null;
};

/** Paginated GET /voucherlist, unchecked vouchers only. Mirrors downloader.py's fetch_unchecked_vouchers. */
export async function fetchUncheckedVouchers(apiKey: string): Promise<LexwareVoucherListItem[]> {
  const all: LexwareVoucherListItem[] = [];
  let page = 0;
  const maxPages = 50;
  while (page < maxPages) {
    const payload = await lexwareFetch<
      LexwareListResponse<{
        id: string;
        voucherType?: string;
        voucherStatus?: string;
        contactName?: string;
        voucherDate?: string;
        totalAmount?: number;
      }>
    >(apiKey, `/voucherlist?voucherType=any&voucherStatus=unchecked&page=${page}&size=100`);
    const { items, totalPages } = extractContent(payload);
    for (const raw of items) {
      if (!raw.id) continue;
      all.push({
        id: raw.id,
        voucherType: raw.voucherType ?? "unknown",
        voucherStatus: raw.voucherStatus ?? "unchecked",
        contactName: raw.contactName ?? null,
        voucherDate: raw.voucherDate ?? null,
        totalAmount: raw.totalAmount ?? null,
      });
    }
    page += 1;
    if (page >= totalPages || items.length === 0) break;
  }
  return all;
}

/** Paginated GET /voucherlist for already-booked purchase vouchers ("open"
 * is what this pipeline's own PUT sets a booked voucher to — see
 * buildUpdatePayload) — used by the history bootstrap (§5.1). `page` lets
 * the caller pull one bounded batch at a time rather than the whole
 * history in one call. */
export async function fetchBookedVouchersPage(
  apiKey: string,
  page: number,
  size: number,
): Promise<{ items: LexwareVoucherListItem[]; totalPages: number }> {
  const payload = await lexwareFetch<
    LexwareListResponse<{
      id: string;
      voucherType?: string;
      voucherStatus?: string;
      contactName?: string;
      voucherDate?: string;
      totalAmount?: number;
    }>
  >(
    apiKey,
    `/voucherlist?voucherType=purchaseinvoice&voucherStatus=open&page=${page}&size=${size}`,
  );
  const { items, totalPages } = extractContent(payload);
  return {
    items: items
      .filter((raw) => raw.id)
      .map((raw) => ({
        id: raw.id,
        voucherType: raw.voucherType ?? "unknown",
        voucherStatus: raw.voucherStatus ?? "open",
        contactName: raw.contactName ?? null,
        voucherDate: raw.voucherDate ?? null,
        totalAmount: raw.totalAmount ?? null,
      })),
    totalPages,
  };
}

/** Cheap count-only variant of fetchUncheckedVouchers — one request,
 * size=1, reads totalElements instead of paginating through everything.
 * Used for the client detail page's live "bills uploaded" badge, which
 * polls every 30s and shouldn't pull full voucher data each time. */
export async function fetchUncheckedVoucherCount(apiKey: string): Promise<number> {
  const payload = await lexwareFetch<{ totalElements?: number } | unknown[]>(
    apiKey,
    "/voucherlist?voucherType=any&voucherStatus=unchecked&page=0&size=1",
  );
  if (Array.isArray(payload)) return payload.length;
  return payload.totalElements ?? 0;
}

export type LexwareVoucherFile = { id: string };

export type LexwareVoucherDetail = {
  id: string;
  version: number;
  voucherType: string;
  voucherStatus: string;
  files: LexwareVoucherFile[];
  raw: Record<string, unknown>;
};

/** GET /vouchers/{id} — full voucher including version (needed for optimistic-lock PUT) and files[]. */
export async function getVoucherDetail(
  apiKey: string,
  voucherId: string,
): Promise<LexwareVoucherDetail> {
  const raw = await lexwareFetch<Record<string, unknown>>(apiKey, `/vouchers/${voucherId}`);
  // Lexware returns `files` as an array of plain file-id strings (sometimes a
  // full .../files/{id} URL); older/other endpoints return objects with `id`.
  // Accept all three shapes — treating strings as "no file" made every voucher
  // fail with "Beleg hat keine angehängte Datei".
  const files = Array.isArray(raw["files"])
    ? (raw["files"] as Array<unknown>)
        .map((f) => {
          if (typeof f === "string") return f.trim().split("/").pop() ?? "";
          if (f && typeof f === "object") {
            const id =
              (f as { id?: unknown; fileId?: unknown }).id ?? (f as { fileId?: unknown }).fileId;
            return typeof id === "string" ? id : "";
          }
          return "";
        })
        .filter((id) => id.length > 0)
        .map((id) => ({ id }))
    : [];

  return {
    id: voucherId,
    version: typeof raw["version"] === "number" ? (raw["version"] as number) : 0,
    voucherType:
      typeof raw["voucherType"] === "string" ? (raw["voucherType"] as string) : "unknown",
    voucherStatus:
      typeof raw["voucherStatus"] === "string" ? (raw["voucherStatus"] as string) : "unchecked",
    files,
    raw,
  };
}

/** Extracts the currently-booked contactId/categoryId from a voucher's raw
 * JSON — used by the correction sync (§5.3) to detect whether a human
 * changed what the pipeline originally booked. */
export function extractBookedDecision(raw: Record<string, unknown>): {
  contactId: string | null;
  categoryId: string | null;
} {
  const contactId = typeof raw["contactId"] === "string" ? (raw["contactId"] as string) : null;
  const items = Array.isArray(raw["voucherItems"]) ? (raw["voucherItems"] as Array<unknown>) : [];
  const first = items[0];
  const categoryId =
    first &&
    typeof first === "object" &&
    typeof (first as { categoryId?: unknown }).categoryId === "string"
      ? ((first as { categoryId?: unknown }).categoryId as string)
      : null;
  return { contactId, categoryId };
}

/** GET /files/{id} with Accept: application/pdf — raw bytes, not JSON. Separate from lexwareFetch
 * since that always parses the response as JSON. */
export async function downloadVoucherFile(apiKey: string, fileId: string): Promise<Uint8Array> {
  await throttle();
  const res = await fetchWithTimeout(`${LEXWARE_API_BASE}/files/${fileId}`, {
    headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/pdf" },
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Lexware Datei-Download-Fehler ${res.status}: ${body.slice(0, 200)}`);
  }
  const buf = await res.arrayBuffer();
  return new Uint8Array(buf);
}

/** POST /vouchers/{id}/files — multipart upload that assigns a PDF to an
 * existing voucher. Lexware checksums every upload, so re-sending a file that
 * is already attached is a no-op that returns the existing file id (safe to
 * call after every booking). */
export async function attachVoucherFile(
  apiKey: string,
  voucherId: string,
  bytes: Uint8Array,
  filename = `${voucherId}.pdf`,
): Promise<string | null> {
  await throttle();
  const form = new FormData();
  form.append(
    "file",
    new Blob([bytes as unknown as BlobPart], { type: "application/pdf" }),
    filename,
  );
  const res = await fetchWithTimeout(`${LEXWARE_API_BASE}/vouchers/${voucherId}/files`, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" },
    body: form,
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Lexware Datei-Upload-Fehler ${res.status}: ${body.slice(0, 200)}`);
  }
  const json = (await res.json().catch(() => null)) as { id?: string } | null;
  return json?.id ?? null;
}

/** Thrown when Lexware accepts a voucher PUT (2xx, no error) but a later GET
 * shows voucherStatus never actually moved off "unchecked" — per Lexware's
 * own docs, sending voucherStatus:"open" in this same PUT is the documented
 * way to finalize unchecked→open, so a 2xx response normally means it took.
 * If it silently didn't, that's a real problem worth a real exception, not
 * a run quietly reported as "booked" while the voucher sits in Zu prüfen
 * forever. */
export class LexwareStatusNotAppliedError extends Error {
  constructor(voucherId: string, actualStatus: string) {
    super(
      `Beleg ${voucherId}: Lexware hat die Aktualisierung angenommen, aber der Belegstatus ` +
        `ist weiterhin "${actualStatus}" statt "open" — bitte manuell in Lexware prüfen.`,
    );
    this.name = "LexwareStatusNotAppliedError";
  }
}

/** PUT /vouchers/{id} — mirrors Python's update_voucher: fetch current voucher first for
 * the optimistic-lock version, PUT with Accept: * / * (avoids 406 on
 * empty-body 2xx response), 403 means "locked to a bank transaction" here, not bad credentials.
 * `files` must NOT be sent on update — Lexware rejects already-attached file ids with
 * a 400 missing_entity error; attached files stay on the voucher automatically.
 *
 * This endpoint often returns an empty body on success (hence Accept: * / *
 * above), so its own response can't confirm the finalize actually took —
 * a follow-up GET is the only way to know whether voucherStatus really
 * moved from "unchecked" to "open" as intended, instead of trusting the
 * 2xx and silently reporting "booked" either way. */
export async function updateVoucherFull(
  apiKey: string,
  voucherId: string,
  payload: Record<string, unknown>,
): Promise<void> {
  const current = await getVoucherDetail(apiKey, voucherId);
  const merged: Record<string, unknown> = {
    ...payload,
    version: current.version,
  };
  delete merged["files"];
  await lexwareFetch<Record<string, unknown>>(apiKey, `/vouchers/${voucherId}`, {
    method: "PUT",
    body: merged,
    accept: "*/*",
    on403: "locked",
    lockedVoucherId: voucherId,
  });

  if (payload["voucherStatus"] === "open") {
    const after = await getVoucherDetail(apiKey, voucherId);
    if (after.voucherStatus !== "open") {
      throw new LexwareStatusNotAppliedError(voucherId, after.voucherStatus);
    }
  }
}

/** GET /contacts/{id} — true if it still exists, false on a 404. Same shape
 * of risk as the category self-heal above: a contactId cached from an
 * earlier decision (a run_item sitting in the supervised-review queue,
 * possibly for days) and only reused later when a human approves it. Unlike
 * a category, there's no safe "resolve by name" fallback for a vanished
 * contact — re-matching a vendor from scratch risks silently picking the
 * wrong one — so this only detects the problem early and lets the caller
 * fail clearly, rather than attempting a guessed retry. Rethrows on
 * anything other than a clean 404 (network/5xx) so a transient error can't
 * be misread as "contact deleted". */
export async function checkLexwareContactExists(
  apiKey: string,
  contactId: string,
): Promise<boolean> {
  await throttle();
  const res = await fetchWithTimeout(`${LEXWARE_API_BASE}/contacts/${contactId}`, {
    headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" },
  });
  if (res.status === 404) return false;
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Lexware API-Fehler ${res.status}: ${body.slice(0, 200)}`);
  }
  return true;
}

export type VendorContactProfile = {
  name: string;
  vatId?: string | null;
  taxNumber?: string | null;
  street?: string | null;
  zip?: string | null;
  city?: string | null;
  countryCode?: string | null;
  email?: string | null;
  phone?: string | null;
};

function vendorContactBody(input: VendorContactProfile): Record<string, unknown> {
  const body: Record<string, unknown> = {
    roles: { vendor: {} },
    company: {
      name: input.name,
      ...(input.vatId ? { vatRegistrationId: input.vatId } : {}),
      ...(input.taxNumber ? { taxNumber: input.taxNumber } : {}),
      allowTaxFreeInvoices: false,
    },
  };
  if (input.street || input.zip || input.city) {
    body["addresses"] = {
      billing: [
        {
          street: input.street ?? undefined,
          zip: input.zip ?? undefined,
          city: input.city ?? undefined,
          countryCode: input.countryCode ?? "DE",
        },
      ],
    };
  }
  if (input.email) body["emailAddresses"] = { business: [input.email] };
  if (input.phone) body["phoneNumbers"] = { business: [input.phone] };
  return body;
}

/** Search first, by VAT ID then by exact name — makes vendor creation
 * idempotent under retry (§2.3 ContactApprovalWorkflow: a crash between
 * "created in Lexware" and "written locally" must never create the vendor
 * twice). Returns the existing contact if found, else null. */
export async function searchLexwareContactByVat(
  apiKey: string,
  input: { vatId?: string | null; name: string },
): Promise<LexwareContact | null> {
  const all = await fetchLexwareContacts(apiKey);
  if (input.vatId) {
    const normalized = input.vatId.replace(/\s/g, "").toUpperCase();
    const hit = all.find((c) => c.vatId?.replace(/\s/g, "").toUpperCase() === normalized);
    if (hit) return hit;
  }
  const normalizedName = input.name.trim().toLowerCase();
  const hit = all.find((c) => c.name.trim().toLowerCase() === normalizedName);
  return hit ?? null;
}

/** Creates a vendor contact with the full proposed profile (address, VAT ID,
 * tax number where supported — IBAN is not exposed by Lexware's contact
 * schema, so it stays in the local `contacts` mirror only). Never call this
 * without a searchLexwareContactByVat check first — see the doc's note on
 * idempotency. */
export async function createLexwareVendorContact(
  apiKey: string,
  input: VendorContactProfile,
): Promise<{ id: string }> {
  const payload = await lexwareFetch<{ id?: string }>(apiKey, "/contacts", {
    method: "POST",
    body: { version: 0, ...vendorContactBody(input) },
  });
  if (!payload.id) throw new Error("Lexware hat keinen Kontakt zurückgegeben");
  return { id: payload.id };
}

/** Version-aware update (optimistic locking) — re-reads the contact's
 * current version first, same pattern as updateVoucherFull. Used by the
 * enrichment-approval flow (§4 "Enrich vendor" card). */
export async function updateLexwareVendorContact(
  apiKey: string,
  contactId: string,
  patch: Partial<VendorContactProfile>,
): Promise<void> {
  const current = await lexwareFetch<{ version?: number } & Record<string, unknown>>(
    apiKey,
    `/contacts/${contactId}`,
  );
  const currentName =
    (current["company"] as { name?: string } | undefined)?.name ?? patch.name ?? "";
  const body = vendorContactBody({ name: currentName, ...patch });
  await lexwareFetch(apiKey, `/contacts/${contactId}`, {
    method: "PUT",
    body: { ...current, ...body, version: current.version ?? 0 },
    accept: "*/*",
  });
}
