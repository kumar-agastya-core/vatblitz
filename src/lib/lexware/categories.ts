// Mock Lexware category catalogue and its default SKR mapping (used by the mock server and the seed).
export const MOCK_CATEGORIES = [
  { id: "cat-in-19", name: "Erlöse 19 % USt", kind: "income", skr03: "8400", skr04: "4400" },
  { id: "cat-in-service", name: "Erlöse Dienstleistungen", kind: "income", skr03: "8400", skr04: "4400" },
  { id: "cat-out-goods", name: "Wareneinkauf", kind: "outgo", skr03: "3400", skr04: "5400" },
  { id: "cat-out-rent", name: "Miete", kind: "outgo", skr03: "4210", skr04: "6310" },
  { id: "cat-out-marketing", name: "Werbekosten", kind: "outgo", skr03: "4600", skr04: "6600" },
  { id: "cat-out-office", name: "Bürobedarf", kind: "outgo", skr03: "4930", skr04: "6815" },
  { id: "cat-out-wages", name: "Löhne und Gehälter", kind: "outgo", skr03: "4100", skr04: "6020" },
  { id: "cat-out-other", name: "Sonstige betriebliche Aufwendungen", kind: "outgo", skr03: "4900", skr04: "6815" }, // SKR03 4900 is intentionally untagged in the seed
  // income-plugin revenue categories (one Lexware voucher per revenue_category, each resolving to its own SKR account)
  { id: "cat-in-refund", name: "Erlösschmälerungen (Erstattungen)", kind: "income", skr03: "8700", skr04: "4700" },
  { id: "cat-in-shipping", name: "Erlöse Versandkosten", kind: "income", skr03: "8195", skr04: "4125" },
  { id: "cat-out-marketplace-fee", name: "Verkaufsprovisionen (Marktplatz)", kind: "outgo", skr03: "4760", skr04: "6760" },
  { id: "cat-out-processor-fee", name: "Nebenkosten des Geldverkehrs (Zahlungsdienstleister)", kind: "outgo", skr03: "4970", skr04: "6855" },
  { id: "cat-out-adjustment", name: "Sonstige Anpassungen (Plugin)", kind: "outgo", skr03: "4980", skr04: "6815" },
  // Tips: deliberately unmapped like cat-out-new below, on purpose, not an oversight -- whether a received tip books to a
  // pass-through liability account (owed to staff) or a dedicated income account is the firm's own call, not ours to guess.
  // First push attempt raises the same "category not mapped" Exception cat-out-new already produces, until the firm's
  // advisor assigns a real SKR03/04 account via CategoryMapping.
  { id: "cat-in-tips", name: "Trinkgelder (durchlaufender Posten)", kind: "income", skr03: null, skr04: null },
  { id: "cat-out-new", name: "Neue Kategorie (nicht zugeordnet)", kind: "outgo", skr03: null, skr04: null }, // deliberately unmapped -> Exception
] as const;
export const INCOME_CATEGORY = "cat-in-19";

/** Normalized revenue_category -> Lexware categoryId (then CategoryMapping -> SKR account). */
export const REVENUE_CATEGORY_LEXWARE: Record<string, string> = { gross_sales: "cat-in-19", refund: "cat-in-refund", shipping_income: "cat-in-shipping", marketplace_fee: "cat-out-marketplace-fee", processor_fee: "cat-out-processor-fee", adjustment: "cat-out-adjustment", tip: "cat-in-tips" };
