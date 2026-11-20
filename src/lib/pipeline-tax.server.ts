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
  taxType: string;
  categorySuggestion: string | null;
};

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

  const is13b = categoryName.toLowerCase().includes("13b");

  const items: VoucherPutPayload["voucherItems"] = [];
  let totalTaxCalc = 0;

  for (const item of inv.taxItems) {
    const amount =
      Math.round(
        (inv.taxItems.length === 1 && inv.totalGross ? inv.totalGross : item.gross) * 100,
      ) / 100;
    const rawRate = Number.isInteger(item.rate) ? item.rate : item.rate;

    let rate: number;
    let taxAmt: number;
    if (is13b) {
      rate = 19;
      taxAmt = 0;
    } else {
      // "Zu prüfen" means the CATEGORY is unclear, not the tax rate — the
      // rate was still read straight off the invoice and is just as
      // trustworthy here as on any other booking. Previously this forced
      // rate=0/taxAmt=0 for the whole "Zu prüfen" bucket, so every voucher
      // that landed there (wrong category, failed live category resolve,
      // low-confidence AI pick, …) showed up in Lexware as "keine Steuer"
      // even when the invoice clearly showed e.g. 7%/19% — turning one
      // review task (fix the category) into two (also re-figure the VAT
      // from the source PDF by hand). Keep the real rate/amount regardless
      // of which category bucket it ends up in.
      rate = rawRate;
      taxAmt =
        inv.taxType === "gross"
          ? spaltenmethodeTax(amount, rate)
          : Math.round(item.tax * 100) / 100;
    }

    totalTaxCalc += taxAmt;
    const itemCategoryId =
      item.categoryHint === "deposit" && durchlaufendePostenCategoryId
        ? durchlaufendePostenCategoryId
        : categoryId;
    items.push({
      amount,
      taxAmount: Math.round(taxAmt * 100) / 100,
      taxRatePercent: rate,
      categoryId: itemCategoryId,
    });
  }

  const payload: VoucherPutPayload = {
    type: "purchaseinvoice",
    voucherStatus: "open",
    // Always "gross" — "vatfree" rejects taxRatePercent=0 on this endpoint;
    // genuine §4 UStG exemptions also go through as gross + rate=0 + taxAmount=0.
    taxType: "gross",
    totalGrossAmount: inv.totalGross,
    totalTaxAmount: Math.round(totalTaxCalc * 100) / 100,
    voucherItems: items,
    contactId,
    useCollectiveContact: false,
  };
  if (inv.invoiceNumber) payload.voucherNumber = inv.invoiceNumber;
  if (inv.invoiceDate) payload.voucherDate = inv.invoiceDate;
  if (inv.dueDate) payload.dueDate = inv.dueDate;
  if (remarkParts.length > 0) payload.remark = remarkParts.join(" | ");

  return payload;
}
