// Ported from processor.py: Spaltenmethode tax math, math-check verification,
// and the Lexware voucher PUT payload builder (incl. §13b handling).

export type TaxItem = {
  rate: number;
  net: number;
  tax: number;
  gross: number;
  /** Set when extraction identified this line as a pass-through deposit
   * (Pfand/Leergut) rather than a regular purchase — always at the SAME
   * VAT rate as ordinary goods on the same receipt, but a different
   * booking category ("Durchlaufende Posten"). Optional/undefined for
   * every extraction path that predates this — unaffected. */
  categoryHint?: "goods" | "deposit";
  /** Short human-readable summary of what this rate group actually covers
   * (e.g. "4x Bio Curryblätter"), as named by extraction — never a stand-in
   * for the whole invoice. Feeds the categorize call with real per-item
   * context instead of one invoice-wide description, and is the per-bucket
   * context used when a mixed-rate invoice is categorized rate-group by
   * rate-group (see processVoucher's split-booking path). Optional/
   * undefined for ZUGFeRD-sourced items and anything extracted before this
   * field existed. */
  description?: string;
};

export type InvoiceData = {
  vendorName: string | null;
  iban: string | null;
  vatId: string | null;
  taxNumber: string | null;
  invoiceNumber: string | null;
  invoiceDate: string | null;
  dueDate: string | null;
  totalGross: number | null;
  totalTax: number | null;
  taxItems: TaxItem[];
  taxType: "gross" | "net" | "vatfree";
  categorySuggestion: string | null;
};

// Matches a trailing rate marker like " 19% USt", " (7%)", " 19%" at the
// end of a category name — used only to find a same-family sibling
// category when the base chart of accounts splits one economic category
// into separate per-rate accounts (common SKR03/04 practice, e.g.
// "Wareneinkauf 7% USt" / "Wareneinkauf 19% USt").
const TRAILING_RATE_RE = /\s+\(?\d{1,2}\s?%\)?[^()]*$/i;

function categoryBaseName(name: string): string {
  return name.replace(TRAILING_RATE_RE, "").trim();
}

/** Opportunistic, name-pattern-only sibling lookup — never required for
 * split booking to work (that's unconditional in buildUpdatePayload), only
 * consulted when a category's own split_allowed says it can't hold more
 * than one line itself. Returns an empty map (not an error) whenever the
 * resolved category's name carries no rate marker to key off, or no sibling
 * shares its base name — callers must treat an empty/missing entry as
 * "no mapping found", not "this rate doesn't need booking". */
export function findRateCategorySiblings(
  categories: Array<{ id: string; name: string }>,
  resolvedCategoryName: string,
): Map<number, { id: string; name: string }> {
  const base = categoryBaseName(resolvedCategoryName);
  const result = new Map<number, { id: string; name: string }>();
  if (base === resolvedCategoryName) return result;
  for (const c of categories) {
    const m = c.name.match(/(\d{1,2})\s?%/);
    if (!m) continue;
    if (categoryBaseName(c.name) !== base) continue;
    result.set(Number(m[1]), { id: c.id, name: c.name });
  }
  return result;
}

/** tax = gross - gross / (1 + rate/100) — Lexware's own internal calculation. */
export function spaltenmethodeTax(gross: number, rate: number): number {
  if (rate <= 0) return 0;
  return Math.round((gross - gross / (1 + rate / 100)) * 100) / 100;
}

export function mathCheck(inv: InvoiceData): { ok: boolean; reason: string } {
  if (inv.taxItems.length === 0) return { ok: false, reason: "no tax items extracted" };

  const round2 = (n: number) => Math.round(n * 100) / 100;
  const calcGross = round2(inv.taxItems.reduce((s, i) => s + i.gross, 0));
  const calcTax = round2(inv.taxItems.reduce((s, i) => s + i.tax, 0));

  if (inv.totalGross != null) {
    const diff = Math.abs(calcGross - inv.totalGross);
    if (diff > 0.05) {
      return {
        ok: false,
        reason: `gross mismatch: items sum to €${calcGross.toFixed(2)} but invoice total is €${inv.totalGross.toFixed(2)} (diff €${diff.toFixed(2)})`,
      };
    }
  }
  if (inv.totalTax != null && inv.totalTax > 0) {
    const diff = Math.abs(calcTax - inv.totalTax);
    if (diff > 0.05) {
      return {
        ok: false,
        reason: `tax mismatch: items sum to €${calcTax.toFixed(2)} but invoice tax is €${inv.totalTax.toFixed(2)} (diff €${diff.toFixed(2)})`,
      };
    }
  }
  return { ok: true, reason: "" };
}

export type VoucherPutPayload = {
  type: string;
  voucherStatus: string;
  taxType: string;
  totalGrossAmount: number | null;
  totalTaxAmount: number;
  voucherItems: Array<{
    amount: number;
    taxAmount: number;
    taxRatePercent: number;
    categoryId: string;
  }>;
  contactId: string;
  useCollectiveContact: boolean;
  voucherNumber?: string;
  voucherDate?: string;
  dueDate?: string;
  remark?: string;
};

/** Mirrors build_update_payload from processor.py, including the §13b and
 * "Zu prüfen" special cases and the forced taxType="gross" quirk (Lexware
 * rejects taxRatePercent=0 with taxType="vatfree" on this endpoint). */
export function buildUpdatePayload(opts: {
  inv: InvoiceData;
  contactId: string;
  categoryId: string;
  categoryName: string;
  mathOk: boolean;
  mathReason: string;
  isCreditNote: boolean;
  zuPruefenCategoryId: string;
  /** Live-resolved "Durchlaufende Posten" category id — pass-through
   * deposits (Pfand/Leergut) get booked here instead of the invoice's
   * main category. Undefined/not resolved → those lines fall back to the
   * main categoryId, same as before this existed (fail-soft, never a hard
   * failure over a missing category). */
  durchlaufendePostenCategoryId?: string | undefined;
  /** Lexware's own per-category "can this category hold more than one
   * voucherItem" flag (posting_categories.split_allowed) — fetched and
   * mirrored locally but never actually consulted before this. A mixed-
   * VAT-rate invoice (e.g. 7%+19% on one bill) is the normal, compulsory
   * case for ending up with >1 voucherItem here: every distinct rate in
   * inv.taxItems ALWAYS becomes its own line, never collapsed to a
   * "majority rate" — this flag only decides whether those lines can
   * share categoryId, or must be routed to a rate-specific sibling
   * instead. Omit/true: behave as before (all lines share categoryId). */
  splitAllowedForCategory?: boolean | undefined;
  /** Rate-specific sibling categories for the SAME economic category (e.g.
   * a chart-of-accounts that splits "Wareneinkauf" into separate 7%/19%
   * accounts) — keyed by rounded VAT rate. Only consulted when
   * splitAllowedForCategory is false and the invoice actually has more
   * than one distinct rate; the first-seen rate always keeps the
   * originally resolved categoryId regardless, so a voucher with no
   * sibling mapping at all still books exactly as it did before this
   * existed. */
  rateCategoryOverrides?: Map<number, { id: string; name: string }> | undefined;
}): VoucherPutPayload {
  const {
    inv,
    contactId,
    categoryId,
    categoryName,
    mathOk,
    mathReason,
    isCreditNote,
    zuPruefenCategoryId,
    durchlaufendePostenCategoryId,
    splitAllowedForCategory,
    rateCategoryOverrides,
  } = opts;

  const remarkParts: string[] = [];
  if (!mathOk) remarkParts.push(`Bitte prüfen: ${mathReason}`);
  if (categoryId === zuPruefenCategoryId)
    remarkParts.push("Kategorie unbekannt — bitte manuell zuweisen");
  if (isCreditNote)
    remarkParts.push("Gutschrift — bitte Belegtyp manuell auf Gutschrift/Storno ändern");
  if (!durchlaufendePostenCategoryId && inv.taxItems.some((i) => i.categoryHint === "deposit"))
    remarkParts.push(
      "Pfand/Leergut erkannt, aber 'Durchlaufende Posten' nicht gefunden — bitte Position manuell umbuchen",
    );

  const distinctRates = new Set(inv.taxItems.map((t) => Math.round(t.rate)));
  const needsSplitSafety = distinctRates.size > 1 && splitAllowedForCategory === false;
  let firstRateSeen: number | null = null;
  const unmappedSplitRates = new Set<number>();

  const is13b = categoryName.toLowerCase().includes("13b");
  const isZuPruefen = categoryId === zuPruefenCategoryId;

  const items: VoucherPutPayload["voucherItems"] = [];
  const realRatesSuppressed: string[] = [];
  let totalTaxCalc = 0;

  for (const item of inv.taxItems) {
    // Prefer the invoice's own stated total over the per-item gross for the
    // common single-rate case (rounding-robustness: the printed total is
    // usually the more trustworthy of the two) — but ONLY when mathCheck
    // already confirmed they actually agree. When mathOk is false they're
    // known to disagree (this is exactly what mathCheck just caught), so
    // trusting totalGross here would feed the mismatch straight into the
    // line item instead of the remark — confirmed live: this is what sent
    // the wrong amount to Lexware's totalGrossAmount reconciliation below.
    const amount =
      Math.round(
        (mathOk && inv.taxItems.length === 1 && inv.totalGross ? inv.totalGross : item.gross) *
          100,
      ) / 100;
    const rawRate = Number.isInteger(item.rate) ? item.rate : item.rate;

    let rate: number;
    let taxAmt: number;
    if (is13b) {
      rate = 19;
      taxAmt = 0;
    } else if (isZuPruefen) {
      // Confirmed against the real Lexware API (406 invalid_taxrate_19):
      // the "Zu prüfen" category itself only accepts a 0% line — sending
      // the real extracted rate here isn't a style choice, Lexware
      // actively rejects the whole voucher for it. Rate=0/taxAmt=0 stays
      // compulsory for this one bucket; the real numbers go in the remark
      // below instead of being silently lost, which is what this used to
      // get wrong in the other direction (forcing 0 with no trace of the
      // real rate anywhere).
      rate = 0;
      taxAmt = 0;
      if (rawRate !== 0 || item.tax !== 0) {
        realRatesSuppressed.push(`${rawRate}% (Netto ${item.net.toFixed(2)}, USt ${item.tax.toFixed(2)})`);
      }
    } else {
      rate = rawRate;
      taxAmt =
        inv.taxType === "gross"
          ? spaltenmethodeTax(amount, rate)
          : Math.round(item.tax * 100) / 100;
    }

    totalTaxCalc += taxAmt;
    let itemCategoryId =
      item.categoryHint === "deposit" && durchlaufendePostenCategoryId
        ? durchlaufendePostenCategoryId
        : categoryId;

    // Split-safety: only ever reroutes a line AWAY from the originally
    // resolved category, never silently drops a rate. The first distinct
    // rate encountered always keeps categoryId; only a LATER distinct rate,
    // on a category that can't hold more than one line, gets redirected —
    // to its mapped sibling if one exists, otherwise it stays on categoryId
    // anyway (Lexware is the final arbiter) and the missing mapping is
    // surfaced as a remark instead of silently hoping for the best.
    if (needsSplitSafety && itemCategoryId === categoryId && item.categoryHint !== "deposit") {
      const roundedRate = Math.round(item.rate);
      if (firstRateSeen === null) {
        firstRateSeen = roundedRate;
      } else if (roundedRate !== firstRateSeen) {
        const override = rateCategoryOverrides?.get(roundedRate);
        if (override) {
          itemCategoryId = override.id;
        } else {
          unmappedSplitRates.add(roundedRate);
        }
      }
    }

    items.push({
      amount,
      taxAmount: Math.round(taxAmt * 100) / 100,
      taxRatePercent: rate,
      categoryId: itemCategoryId,
    });
  }

  // Confirmed against the real Lexware API: a voucherItem with amount=0
  // AND taxAmount=0 (an extraction artifact — e.g. Claude emitting a
  // second tax_item for a rate the invoice doesn't actually carry a
  // nonzero line for) 500s the whole PUT. The line contributes nothing
  // either way, so it's dropped rather than sent — unless it's the only
  // item, since a voucher always needs at least one line to book.
  const droppedZeroItems = items.filter((i) => i.amount === 0 && i.taxAmount === 0);
  const nonZeroItems = items.filter((i) => !(i.amount === 0 && i.taxAmount === 0));
  const finalItems = nonZeroItems.length > 0 ? nonZeroItems : items;
  if (finalItems !== items && droppedZeroItems.length > 0) {
    remarkParts.push(
      `${droppedZeroItems.length} Position(en) mit 0,00 € entfernt (Extraktions-Artefakt, keine Buchungsrelevanz)`,
    );
    totalTaxCalc = finalItems.reduce((s, i) => s + i.taxAmount, 0);
  }

  if (unmappedSplitRates.size > 0) {
    remarkParts.push(
      `"${categoryName}" erlaubt keine mehrzeiligen Belege, aber eine passende ${[...unmappedSplitRates].map((r) => `${r}%`).join("/")}-Kategorie wurde nicht gefunden — bitte Positionen manuell prüfen`,
    );
  }
  if (realRatesSuppressed.length > 0) {
    remarkParts.push(`Tatsächlich erkannte Steuer: ${realRatesSuppressed.join(", ")}`);
  }

  // Lexware's own PUT validates totalGrossAmount against the sum of
  // voucherItems' own amounts and 406s (invalid_total_amount) on a
  // mismatch — confirmed live. inv.totalGross is extraction's read of the
  // invoice's PRINTED total, which can legitimately disagree with the sum
  // of the (possibly imperfectly split) line items mathCheck already
  // flagged as inconsistent. Using the real sum here is what lets a
  // math-mismatched voucher still book (with the discrepancy visible in
  // the remark) instead of hard-failing at Lexware for a reason the
  // remark already explains.
  const computedGrossTotal =
    Math.round(finalItems.reduce((s, i) => s + i.amount, 0) * 100) / 100;

  const payload: VoucherPutPayload = {
    type: "purchaseinvoice",
    voucherStatus: "open",
    // Always "gross" — "vatfree" rejects taxRatePercent=0 on this endpoint;
    // genuine §4 UStG exemptions also go through as gross + rate=0 + taxAmount=0.
    taxType: "gross",
    totalGrossAmount: computedGrossTotal,
    totalTaxAmount: Math.round(totalTaxCalc * 100) / 100,
    voucherItems: finalItems,
    contactId,
    useCollectiveContact: false,
  };
  if (inv.invoiceNumber) payload.voucherNumber = inv.invoiceNumber;
  if (inv.invoiceDate) payload.voucherDate = inv.invoiceDate;
  if (inv.dueDate) payload.dueDate = inv.dueDate;
  if (remarkParts.length > 0) payload.remark = remarkParts.join(" | ");

  return payload;
}
