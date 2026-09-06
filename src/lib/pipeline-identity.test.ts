import { describe, expect, it } from "vitest";

import {
  bigramSimilarity,
  checkSelfExclusion,
  computeDedupeKey,
  computeEnrichmentDiff,
  hashEnrichmentValues,
  minimumDataGate,
} from "./pipeline-identity";

describe("bigramSimilarity", () => {
  it("returns 1 for identical strings", () => {
    expect(bigramSimilarity("telekom deutschland", "telekom deutschland")).toBe(1);
  });
  it("returns a high score for a near-identical string (typo)", () => {
    const s = bigramSimilarity("telekom deutschland gmbh", "telekom deutschlnd gmbh");
    expect(s).toBeGreaterThan(0.85);
  });
  it("returns a low score for unrelated strings", () => {
    const s = bigramSimilarity("telekom deutschland", "amazon web services");
    expect(s).toBeLessThan(0.3);
  });
  it("handles empty/short strings without throwing", () => {
    expect(bigramSimilarity("", "a")).toBe(0);
    expect(bigramSimilarity("a", "a")).toBe(1);
  });
});

describe("checkSelfExclusion", () => {
  const base = {
    extractedVat: null,
    extractedIban: null,
    extractedName: null,
    ownVat: "DE123456789",
    ownIbans: new Set(["DE89370400440532013000"]),
    ownNameNorm: "agastya", // normName() strips legal-form suffixes like "GmbH"
  };

  it("flags a VAT-ID self-match", () => {
    const r = checkSelfExclusion({ ...base, extractedVat: "DE123456789" });
    expect(r.isSelfMatch).toBe(true);
  });
  it("flags an IBAN self-match", () => {
    const r = checkSelfExclusion({ ...base, extractedIban: "DE89 3704 0044 0532 0130 00" });
    expect(r.isSelfMatch).toBe(true);
  });
  it("flags a name self-match", () => {
    const r = checkSelfExclusion({ ...base, extractedName: "Agastya GmbH" });
    expect(r.isSelfMatch).toBe(true);
  });
  it("does not flag a genuine vendor", () => {
    const r = checkSelfExclusion({
      ...base,
      extractedVat: "DE999999999",
      extractedName: "Telekom Deutschland GmbH",
    });
    expect(r.isSelfMatch).toBe(false);
  });
});

describe("minimumDataGate", () => {
  const own = "Agastya GmbH";

  it("passes with a valid VAT ID and plausible name", () => {
    const g = minimumDataGate({
      legalName: "Neue Firma GmbH",
      vatId: "DE123456789",
      taxNumber: null,
      ownName: own,
      kleinunternehmer: false,
    });
    expect(g.ok).toBe(true);
  });
  it("passes with just a plausible Steuernummer", () => {
    const g = minimumDataGate({
      legalName: "Neue Firma GmbH",
      vatId: null,
      taxNumber: "12/345/67890",
      ownName: own,
      kleinunternehmer: false,
    });
    expect(g.ok).toBe(true);
  });
  it("fails below the bar — no VAT ID and no Steuernummer", () => {
    const g = minimumDataGate({
      legalName: "Neue Firma GmbH",
      vatId: null,
      taxNumber: null,
      ownName: own,
      kleinunternehmer: false,
    });
    expect(g.ok).toBe(false);
  });
  it("fails when the name is too short", () => {
    const g = minimumDataGate({
      legalName: "AB",
      vatId: "DE123456789",
      taxNumber: null,
      ownName: own,
      kleinunternehmer: false,
    });
    expect(g.ok).toBe(false);
  });
  it("fails when the extracted name is actually the client's own name", () => {
    const g = minimumDataGate({
      legalName: own,
      vatId: "DE123456789",
      taxNumber: null,
      ownName: own,
      kleinunternehmer: false,
    });
    expect(g.ok).toBe(false);
  });
  it("fails a kleinunternehmer flag with no Steuernummer to back it", () => {
    const g = minimumDataGate({
      legalName: "Neue Firma GmbH",
      vatId: null,
      taxNumber: null,
      ownName: own,
      kleinunternehmer: true,
    });
    expect(g.ok).toBe(false);
  });
});

describe("computeDedupeKey", () => {
  it("prefers VAT ID", () => {
    expect(computeDedupeKey({ vatId: "DE 123 456 789", iban: "DE89...", name: "X" })).toBe(
      "vat:DE123456789",
    );
  });
  it("falls back to IBAN", () => {
    expect(computeDedupeKey({ vatId: null, iban: "DE89 3704 0044", name: "X" })).toBe(
      "iban:DE8937040044",
    );
  });
  it("falls back to normalised name", () => {
    expect(computeDedupeKey({ vatId: null, iban: null, name: "Neue Firma GmbH" })).toBe(
      "name:neue firma",
    );
  });
});

describe("computeEnrichmentDiff", () => {
  it("proposes a fill when local is empty", () => {
    const diffs = computeEnrichmentDiff({ iban: null }, { iban: "DE89370400440532013000" });
    expect(diffs).toEqual([
      { field: "iban", local: null, proposed: "DE89370400440532013000", kind: "fill" },
    ]);
  });
  it("proposes a conflict when values differ", () => {
    const diffs = computeEnrichmentDiff({ street: "Alte Str. 1" }, { street: "Neue Str. 2" });
    expect(diffs[0]).toMatchObject({
      kind: "conflict",
      local: "Alte Str. 1",
      proposed: "Neue Str. 2",
    });
  });
  it("omits fields that already match", () => {
    const diffs = computeEnrichmentDiff({ city: "Wolfsburg" }, { city: "wolfsburg" });
    expect(diffs).toHaveLength(0);
  });
  it("omits fields with nothing extracted", () => {
    const diffs = computeEnrichmentDiff({ email: null }, { email: null });
    expect(diffs).toHaveLength(0);
  });
});

describe("hashEnrichmentValues", () => {
  it("is stable regardless of diff order", () => {
    const a = computeEnrichmentDiff({ iban: null, city: null }, { iban: "X", city: "Y" });
    const b = computeEnrichmentDiff({ city: null, iban: null }, { city: "Y", iban: "X" });
    expect(hashEnrichmentValues(a)).toBe(hashEnrichmentValues(b));
  });
  it("differs when a value differs", () => {
    const a = computeEnrichmentDiff({ iban: null }, { iban: "X" });
    const b = computeEnrichmentDiff({ iban: null }, { iban: "Y" });
    expect(hashEnrichmentValues(a)).not.toBe(hashEnrichmentValues(b));
  });
});
