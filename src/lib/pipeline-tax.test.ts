import { describe, expect, it } from "vitest";

import {
  buildUpdatePayload,
  findRateCategorySiblings,
  mathCheck,
  spaltenmethodeTax,
  type InvoiceData,
} from "./pipeline-tax.server";

const ZU_PRUEFEN = "00000000-0000-0000-0000-000000000000";

function baseInvoice(overrides: Partial<InvoiceData> = {}): InvoiceData {
  return {
    vendorName: "Acme GmbH",
    iban: null,
    vatId: "DE123456789",
    taxNumber: null,
    invoiceNumber: "RE-1",
    invoiceDate: "2026-01-01",
    dueDate: null,
    totalGross: 119,
    totalTax: 19,
    taxItems: [{ rate: 19, net: 100, tax: 19, gross: 119 }],
    taxType: "gross",
    categorySuggestion: null,
    ...overrides,
  };
}

describe("spaltenmethodeTax", () => {
  it("computes tax from gross using Lexware's column method", () => {
    expect(spaltenmethodeTax(119, 19)).toBeCloseTo(19, 2);
  });

  it("returns 0 for a zero or negative rate", () => {
    expect(spaltenmethodeTax(100, 0)).toBe(0);
    expect(spaltenmethodeTax(100, -5)).toBe(0);
  });

  it("matches the 7% reduced rate case", () => {
    // 107 gross at 7% -> net 100, tax 7
    expect(spaltenmethodeTax(107, 7)).toBeCloseTo(7, 2);
  });
});

describe("mathCheck", () => {
  it("passes when tax items sum to the invoice totals within tolerance", () => {
    const { ok } = mathCheck(baseInvoice());
    expect(ok).toBe(true);
  });

  it("fails when there are no tax items", () => {
    const { ok, reason } = mathCheck(baseInvoice({ taxItems: [] }));
    expect(ok).toBe(false);
    expect(reason).toContain("no tax items");
  });

  it("fails on a gross mismatch beyond the €0.05 tolerance", () => {
    const { ok, reason } = mathCheck(baseInvoice({ totalGross: 200 }));
    expect(ok).toBe(false);
    expect(reason).toContain("gross mismatch");
  });

  it("tolerates rounding differences up to €0.05", () => {
    const { ok } = mathCheck(baseInvoice({ totalGross: 119.04 }));
    expect(ok).toBe(true);
  });
});

describe("buildUpdatePayload", () => {
  const commonArgs = {
    contactId: "contact-1",
    categoryId: "cat-1",
    categoryName: "Bürobedarf",
    mathOk: true,
    mathReason: "",
    isCreditNote: false,
    zuPruefenCategoryId: ZU_PRUEFEN,
  };

  it("always forces taxType='gross' on the payload regardless of extracted tax_type", () => {
    const payload = buildUpdatePayload({ inv: baseInvoice({ taxType: "vatfree" }), ...commonArgs });
    expect(payload.taxType).toBe("gross");
  });

  it("§13b categories always get taxRatePercent=19, taxAmount=0", () => {
    const payload = buildUpdatePayload({
      inv: baseInvoice(),
      ...commonArgs,
      categoryName: "Lizenzen und Konzessionen §13b Drittland",
    });
    expect(payload.voucherItems[0]!.taxRatePercent).toBe(19);
    expect(payload.voucherItems[0]!.taxAmount).toBe(0);
    expect(payload.totalTaxAmount).toBe(0);
  });

  it("'Zu prüfen' fallback category forces rate=0/taxAmount=0 (Lexware's own hard constraint) but keeps the real rate visible in the remark", () => {
    const payload = buildUpdatePayload({
      inv: baseInvoice(),
      ...commonArgs,
      categoryId: ZU_PRUEFEN,
      categoryName: "Zu prüfen",
    });
    // Confirmed against the live Lexware API: a non-zero taxRatePercent on
    // the "Zu prüfen" category 406s with invalid_taxrate_19 — this isn't a
    // style choice, Lexware itself rejects the whole voucher for it. The
    // real rate must still be visible to the human reviewer, just via the
    // remark instead of the actual posted line.
    expect(payload.voucherItems[0]!.taxRatePercent).toBe(0);
    expect(payload.voucherItems[0]!.taxAmount).toBe(0);
    expect(payload.remark).toContain("Kategorie unbekannt");
    expect(payload.remark).toContain("Tatsächlich erkannte Steuer");
    expect(payload.remark).toContain("19%");
  });

  it("mixed-rate invoice (7%+19%) always books both rates as separate lines, same category by default", () => {
    const mixed = baseInvoice({
      totalGross: 133.15,
      totalTax: 13.15,
      taxItems: [
        { rate: 7, net: 93.0, tax: 6.51, gross: 99.51 },
        { rate: 19, net: 28.0, tax: 5.32, gross: 33.32 },
      ],
    });
    const payload = buildUpdatePayload({ inv: mixed, ...commonArgs });
    expect(payload.voucherItems).toHaveLength(2);
    expect(payload.voucherItems.map((i) => i.taxRatePercent).sort((a, b) => a - b)).toEqual([
      7, 19,
    ]);
    // Never collapsed to one "majority" rate — every rate present is kept.
    expect(payload.voucherItems.every((i) => i.categoryId === commonArgs.categoryId)).toBe(true);
  });

  it("mixed-rate invoice reroutes the second rate to its sibling when the category can't split", () => {
    const mixed = baseInvoice({
      taxItems: [
        { rate: 7, net: 93.0, tax: 6.51, gross: 99.51 },
        { rate: 19, net: 28.0, tax: 5.32, gross: 33.32 },
      ],
    });
    const payload = buildUpdatePayload({
      inv: mixed,
      ...commonArgs,
      categoryName: "Wareneinkauf 7% USt",
      splitAllowedForCategory: false,
      rateCategoryOverrides: new Map([[19, { id: "cat-19", name: "Wareneinkauf 19% USt" }]]),
    });
    const byRate = new Map(payload.voucherItems.map((i) => [i.taxRatePercent, i.categoryId]));
    expect(byRate.get(7)).toBe(commonArgs.categoryId);
    expect(byRate.get(19)).toBe("cat-19");
  });

  it("mixed-rate invoice keeps the original category and adds a remark when no sibling is found", () => {
    const mixed = baseInvoice({
      taxItems: [
        { rate: 7, net: 93.0, tax: 6.51, gross: 99.51 },
        { rate: 19, net: 28.0, tax: 5.32, gross: 33.32 },
      ],
    });
    const payload = buildUpdatePayload({
      inv: mixed,
      ...commonArgs,
      splitAllowedForCategory: false,
    });
    // Never silently drops the second rate — still books it, just flags it.
    expect(payload.voucherItems).toHaveLength(2);
    expect(payload.voucherItems.every((i) => i.categoryId === commonArgs.categoryId)).toBe(true);
    expect(payload.remark).toContain("erlaubt keine mehrzeiligen Belege");
  });

  it("normal category uses spaltenmethode tax from the gross amount", () => {
    const payload = buildUpdatePayload({ inv: baseInvoice(), ...commonArgs });
    expect(payload.voucherItems[0]!.taxRatePercent).toBe(19);
    expect(payload.voucherItems[0]!.taxAmount).toBeCloseTo(19, 2);
  });

  it("adds a 'Bitte prüfen' remark when the math check failed, but still posts", () => {
    const payload = buildUpdatePayload({
      inv: baseInvoice(),
      ...commonArgs,
      mathOk: false,
      mathReason: "gross mismatch: items sum to €100.00 but invoice total is €119.00 (diff €19.00)",
    });
    expect(payload.voucherStatus).toBe("open");
    expect(payload.remark).toContain("Bitte prüfen");
  });

  it("reconciles totalGrossAmount to the real line-item sum on a math mismatch, instead of 406ing at Lexware", () => {
    // The pikantum-shaped case: extraction's totalGross (589.02, mismatched)
    // disagrees with what the voucherItems actually sum to — Lexware's own
    // PUT validates totalGrossAmount against that sum and rejects
    // (invalid_total_amount) if they disagree, confirmed live.
    const mismatched = baseInvoice({
      totalGross: 589.02,
      taxItems: [{ rate: 19, net: 486.57, tax: 92.45, gross: 579.02 }],
    });
    const payload = buildUpdatePayload({
      inv: mismatched,
      ...commonArgs,
      mathOk: false,
      mathReason: "gross mismatch: items sum to €579.02 but invoice total is €589.02 (diff €10.00)",
    });
    expect(payload.totalGrossAmount).toBeCloseTo(579.02, 2);
    expect(payload.remark).toContain("Bitte prüfen");
  });

  it("drops a 0,00 € voucherItem (extraction artifact) instead of sending it to Lexware", () => {
    // Confirmed against the real Lexware API: a voucherItem with
    // amount=0 AND taxAmount=0 — e.g. Claude emitting a second tax_item
    // for a rate the invoice doesn't actually carry a nonzero line for —
    // 500s the whole PUT. The real line (19%, 579.02) still books fine on
    // its own once the dead 7% line is dropped.
    const withZeroLine = baseInvoice({
      totalGross: 579.02,
      totalTax: 92.45,
      taxItems: [
        { rate: 7, net: 0, tax: 0, gross: 0 },
        { rate: 19, net: 486.57, tax: 92.45, gross: 579.02 },
      ],
    });
    const payload = buildUpdatePayload({ inv: withZeroLine, ...commonArgs });
    expect(payload.voucherItems).toHaveLength(1);
    expect(payload.voucherItems[0]!.taxRatePercent).toBe(19);
    expect(payload.voucherItems[0]!.amount).toBeCloseTo(579.02, 2);
    expect(payload.totalGrossAmount).toBeCloseTo(579.02, 2);
    expect(payload.remark).toContain("0,00 €");
  });

  it("keeps a single 0,00 € voucherItem rather than booking an empty voucher", () => {
    const allZero = baseInvoice({
      totalGross: 0,
      totalTax: 0,
      taxItems: [{ rate: 19, net: 0, tax: 0, gross: 0 }],
    });
    const payload = buildUpdatePayload({ inv: allZero, ...commonArgs });
    expect(payload.voucherItems).toHaveLength(1);
  });

  it("adds a credit-note remark without changing the voucher type (PUT can't change type)", () => {
    const payload = buildUpdatePayload({ inv: baseInvoice(), ...commonArgs, isCreditNote: true });
    expect(payload.type).toBe("purchaseinvoice");
    expect(payload.remark).toContain("Gutschrift");
  });

  it("carries invoiceNumber/invoiceDate through when present", () => {
    const payload = buildUpdatePayload({ inv: baseInvoice(), ...commonArgs });
    expect(payload.voucherNumber).toBe("RE-1");
    expect(payload.voucherDate).toBe("2026-01-01");
  });

  describe("Pfand/Leergut → Durchlaufende Posten", () => {
    const mixedInv = baseInvoice({
      totalGross: 141.66,
      totalTax: 22.66,
      taxItems: [
        { rate: 19, net: 100, tax: 19, gross: 119 },
        { rate: 19, net: 14, tax: 2.66, gross: 16.66, categoryHint: "deposit" },
        { rate: 7, net: 5.07, tax: 0.35, gross: 5.42 },
      ],
    });

    it("books a deposit-hinted line to the resolved Durchlaufende-Posten category, others unchanged", () => {
      const payload = buildUpdatePayload({
        inv: mixedInv,
        ...commonArgs,
        durchlaufendePostenCategoryId: "durchlaufende-posten-id",
      });
      expect(payload.voucherItems).toHaveLength(3);
      expect(payload.voucherItems[0]!.categoryId).toBe("cat-1");
      expect(payload.voucherItems[1]!.categoryId).toBe("durchlaufende-posten-id");
      expect(payload.voucherItems[2]!.categoryId).toBe("cat-1");
    });

    it("falls back the deposit line to the main category when the id wasn't resolved", () => {
      const payload = buildUpdatePayload({ inv: mixedInv, ...commonArgs });
      expect(payload.voucherItems.every((i) => i.categoryId === "cat-1")).toBe(true);
      expect(payload.remark).toContain("Durchlaufende Posten");
    });

    it("adds no such remark and no override when no line is deposit-hinted (unaffected invoices)", () => {
      const payload = buildUpdatePayload({ inv: baseInvoice(), ...commonArgs });
      expect(payload.remark ?? "").not.toContain("Durchlaufende Posten");
    });
  });
});

describe("findRateCategorySiblings", () => {
  const categories = [
    { id: "c7", name: "Wareneinkauf 7% USt" },
    { id: "c19", name: "Wareneinkauf 19% USt" },
    { id: "cOther", name: "Bürobedarf" },
  ];

  it("finds the sibling by stripping the trailing rate marker", () => {
    const siblings = findRateCategorySiblings(categories, "Wareneinkauf 7% USt");
    expect(siblings.get(7)).toEqual({ id: "c7", name: "Wareneinkauf 7% USt" });
    expect(siblings.get(19)).toEqual({ id: "c19", name: "Wareneinkauf 19% USt" });
  });

  it("returns empty when the resolved category name has no rate marker", () => {
    const siblings = findRateCategorySiblings(categories, "Bürobedarf");
    expect(siblings.size).toBe(0);
  });

  it("never matches a differently-named category that happens to mention a rate", () => {
    const siblings = findRateCategorySiblings(
      [{ id: "cX", name: "Reisekosten 19%" }],
      "Wareneinkauf 7% USt",
    );
    expect(siblings.has(19)).toBe(false);
  });
});
