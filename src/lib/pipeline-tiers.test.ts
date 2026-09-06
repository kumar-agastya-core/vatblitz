import { describe, expect, it } from "vitest";

import { decideTier, type BookingPatternRow, type TierInput } from "./pipeline-tiers";

const basePattern: BookingPatternRow = {
  bill_kind: "monthly_hosting",
  vat_treatment: "std_19",
  category_id: "cat-software",
  category_group: "Software",
  description_terms: "monthly_hosting",
  amount_typical: 49.99,
  amount_cv: 0.01,
  hit_count: 5,
  conflict_count: 0,
  flags_seen: [],
};

const baseInput: TierInput = {
  patterns: [basePattern],
  billKind: "monthly_hosting",
  vatTreatment: "std_19",
  categoryGroup: "Software",
  amount: 49.99,
  flags: [],
  enabledCategoryIds: new Set(["cat-software"]),
};

describe("decideTier — Tier A (pattern hit)", () => {
  it("hits when everything agrees", () => {
    const d = decideTier(baseInput);
    expect(d.tier).toBe("pattern");
    if (d.tier === "pattern") expect(d.categoryId).toBe("cat-software");
  });

  it("misses when hit_count < 3", () => {
    const d = decideTier({ ...baseInput, patterns: [{ ...basePattern, hit_count: 2 }] });
    expect(d.tier).toBe("claude");
  });

  it("misses when conflict_count > 0 (and Tier B doesn't rescue it below 5 total hits)", () => {
    const d = decideTier({
      ...baseInput,
      patterns: [{ ...basePattern, hit_count: 3, conflict_count: 1 }],
    });
    expect(d.tier).toBe("claude");
  });

  it("misses on vat_treatment mismatch — a §13b invoice never hits a std_19 pattern", () => {
    const d = decideTier({ ...baseInput, vatTreatment: "reverse_charge_13b" });
    expect(d.tier).toBe("claude");
  });

  it("misses when the recurring amount drifts more than 2% (and Tier B doesn't rescue it below 5 total hits)", () => {
    const d = decideTier({
      ...baseInput,
      amount: 60,
      patterns: [{ ...basePattern, hit_count: 3 }],
    });
    expect(d.tier).toBe("claude");
  });

  it("Tier B *does* rescue a Tier-A amount-drift miss once the vendor is well-established (≥5 hits) — by design, Tier B ignores amount", () => {
    const d = decideTier({ ...baseInput, amount: 60 });
    expect(d.tier).toBe("vendor_dominant");
  });

  it("allows amount drift for a non-recurring (high-cv) pattern", () => {
    const d = decideTier({
      ...baseInput,
      amount: 9999,
      patterns: [{ ...basePattern, amount_cv: 0.5 }],
    });
    expect(d.tier).toBe("pattern");
  });

  it("misses when the invoice carries a flag the pattern has never seen", () => {
    const d = decideTier({ ...baseInput, flags: ["foreign_vendor"] });
    expect(d.tier).toBe("claude");
  });

  it("hits when the invoice's flag was already seen by the pattern", () => {
    const d = decideTier({
      ...baseInput,
      flags: ["foreign_vendor"],
      patterns: [{ ...basePattern, flags_seen: ["foreign_vendor"] }],
    });
    expect(d.tier).toBe("pattern");
  });

  it("skips a pattern whose category is no longer enabled and falls to Tier B/C", () => {
    const d = decideTier({ ...baseInput, enabledCategoryIds: new Set(["other-cat"]) });
    expect(d.tier).toBe("claude");
  });
});

describe("decideTier — Tier B (vendor-dominant)", () => {
  const dominantPatterns: BookingPatternRow[] = [
    { ...basePattern, bill_kind: "a", hit_count: 3 },
    { ...basePattern, bill_kind: "b", hit_count: 3 },
  ];

  it("hits when ≥5 total bookings and ≥95% in one category, no flags", () => {
    const d = decideTier({
      ...baseInput,
      billKind: "totally_different_bill_kind_not_in_history",
      patterns: dominantPatterns,
    });
    expect(d.tier).toBe("vendor_dominant");
  });

  it("misses with fewer than 5 total historical bookings", () => {
    const d = decideTier({
      ...baseInput,
      billKind: "unseen",
      patterns: [{ ...basePattern, hit_count: 2 }],
    });
    expect(d.tier).toBe("claude");
  });

  it("misses when no single category reaches 95%", () => {
    const d = decideTier({
      ...baseInput,
      billKind: "unseen",
      patterns: [
        { ...basePattern, category_id: "cat-a", hit_count: 3 },
        { ...basePattern, category_id: "cat-b", hit_count: 3 },
      ],
      enabledCategoryIds: new Set(["cat-a", "cat-b"]),
    });
    expect(d.tier).toBe("claude");
  });

  it("misses when the invoice carries any flag at all", () => {
    const d = decideTier({
      ...baseInput,
      billKind: "unseen",
      flags: ["mixed_rates"],
      patterns: dominantPatterns,
    });
    expect(d.tier).toBe("claude");
  });
});

describe("decideTier — falls to Claude with no history", () => {
  it("returns claude with a diagnostic reason when nothing matches", () => {
    const d = decideTier({ ...baseInput, patterns: [] });
    expect(d.tier).toBe("claude");
    if (d.tier === "claude") {
      expect(d.reason).toContain("Tier A");
      expect(d.reason).toContain("Tier B");
    }
  });
});
