// Server-only: minimal client for the Lexware Office public API.

const LEXWARE_API_BASE = "https://api.lexware.io/v1";

type LexwareListResponse<T> = { content?: T[]; totalPages?: number } | T[];

function extractContent<T>(payload: LexwareListResponse<T>): { items: T[]; totalPages: number } {
  if (Array.isArray(payload)) return { items: payload, totalPages: 1 };
  return { items: payload.content ?? [], totalPages: payload.totalPages ?? 1 };
}

async function lexwareFetch<T>(
  apiKey: string,
  path: string,
  init?: { method?: string; body?: unknown },
): Promise<T> {
  const res = await fetch(`${LEXWARE_API_BASE}${path}`, {
    method: init?.method ?? "GET",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      Accept: "application/json",
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
    },
    ...(init?.body ? { body: JSON.stringify(init.body) } : {}),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    if (res.status === 401 || res.status === 403) {
      throw new Error("Ungültiger API-Schlüssel oder fehlende Berechtigung");
    }
    throw new Error(`Lexware API-Fehler ${res.status}: ${body.slice(0, 200)}`);
  }
  return (await res.json()) as T;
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

type RawLexwareContact = {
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
  const payload = await lexwareFetch<
    LexwareListResponse<{
      id: string;
      name: string;
      type: string;
      groupName?: string;
      splitAllowed?: boolean;
      contactRequired?: boolean;
    }>
  >(apiKey, "/posting-categories?size=250");

  return extractContent(payload).items.map((c) => ({
    id: c.id,
    name: c.name,
    type: c.type === "income" ? "income" : "outgo",
    groupName: c.groupName ?? "Sonstige",
    splitAllowed: Boolean(c.splitAllowed),
    contactRequired: Boolean(c.contactRequired),
  }));
}

export async function createLexwareVendorContact(
  apiKey: string,
  input: { name: string; vatId: string },
): Promise<{ id: string }> {
  const payload = await lexwareFetch<{ id?: string }>(apiKey, "/contacts", {
    method: "POST",
    body: {
      version: 0,
      roles: { vendor: {} },
      company: {
        name: input.name,
        vatRegistrationId: input.vatId,
        allowTaxFreeInvoices: false,
      },
    },
  });
  if (!payload.id) throw new Error("Lexware hat keinen Kontakt zurückgegeben");
  return { id: payload.id };
}
