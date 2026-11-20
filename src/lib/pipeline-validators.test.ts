import { describe, expect, it } from "vitest";

import {
  deriveVatTreatment,
  ibanChecksumValid,
  steuernummerFormatValid,
  vatIdFormatValid,
  vendorCountryFromVat,
} from "./pipeline-validators";

describe("ibanChecksumValid", () => {
  it("accepts a real, checksum-valid German IBAN", () => {
    expect(ibanChecksumValid("DE89 3704 0044 0532 0130 00")).toBe(true);
  });
  it("rejects a digit-flipped IBAN (mis-read)", () => {
    expect(ibanChecksumValid("DE88 3704 0044 0532 0130 00")).toBe(false);
  });
  it("rejects garbage/null", () => {
    expect(ibanChecksumValid("not an iban")).toBe(false);
    expect(ibanChecksumValid(null)).toBe(false);
    expect(ibanChecksumValid(undefined)).toBe(false);
  });
});

describe("vatIdFormatValid", () => {
  it("accepts a well-formed German VAT ID", () => {
    expect(vatIdFormatValid("DE123456789")).toBe(true);
  });
  it("accepts a well-formed Luxembourg VAT ID", () => {
    expect(vatIdFormatValid("LU12345678")).toBe(true);
  });
  it("rejects wrong digit count for the country", () => {
    expect(vatIdFormatValid("DE12345")).toBe(false);
  });
  it("rejects an unknown country prefix", () => {
    expect(vatIdFormatValid("XX123456789")).toBe(false);
  });
  it("accepts an EU OSS-scheme VAT number (e.g. Canva Pty Ltd, AU)", () => {
    expect(vatIdFormatValid("EU372042198")).toBe(true);
  });
  it("rejects null/empty", () => {
    expect(vatIdFormatValid(null)).toBe(false);
    expect(vatIdFormatValid("")).toBe(false);
  });
});

describe("steuernummerFormatValid", () => {
  it("accepts a plausible 11-digit Steuernummer", () => {
    expect(steuernummerFormatValid("12/345/67890")).toBe(true);
  });
  it("rejects something too short", () => {
    expect(steuernummerFormatValid("12345")).toBe(false);
  });
});

describe("vendorCountryFromVat", () => {
  it("detects Germany from a DE VAT ID", () => {
    expect(vendorCountryFromVat("DE123456789")).toBe("DE");
  });
  it("detects EU from a LU VAT ID", () => {
    expect(vendorCountryFromVat("LU12345678")).toBe("EU");
  });
  it("treats GB as non-EU (post-Brexit)", () => {
    expect(vendorCountryFromVat("GB123456789")).toBe("NON_EU");
  });
  it("falls back to address country when no VAT ID", () => {
    expect(vendorCountryFromVat(null, "US")).toBe("NON_EU");
    expect(vendorCountryFromVat(null, "DE")).toBe("DE");
  });
  it("returns UNKNOWN with nothing to go on", () => {
    expect(vendorCountryFromVat(null, null)).toBe("UNKNOWN");
  });
  it("doesn't treat an EU OSS-scheme VAT number as an EU-member VAT ID", () => {
    expect(vendorCountryFromVat("EU372042198")).toBe("UNKNOWN");
  });
});

describe("deriveVatTreatment", () => {
  it("returns std_19 for a domestic 19% invoice", () => {
    const t = deriveVatTreatment({
      taxItems: [{ rate: 19, tax: 9.5 }],
      vendorCountry: "DE",
      flags: [],
    });
    expect(t).toBe("std_19");
  });
  it("returns red_7 for a domestic 7% invoice", () => {
    const t = deriveVatTreatment({
      taxItems: [{ rate: 7, tax: 3.5 }],
      vendorCountry: "DE",
      flags: [],
    });
    expect(t).toBe("red_7");
  });
  it("returns reverse_charge_13b for a foreign vendor with no VAT charged", () => {
    const t = deriveVatTreatment({
      taxItems: [{ rate: 0, tax: 0 }],
      vendorCountry: "EU",
      flags: [],
    });
    expect(t).toBe("reverse_charge_13b");
  });
  it("never returns §13b when the foreign vendor actually charged VAT", () => {
    const t = deriveVatTreatment({
      taxItems: [{ rate: 19, tax: 9.5 }],
      vendorCountry: "EU",
      flags: [],
    });
    expect(t).not.toBe("reverse_charge_13b");
    expect(t).toBe("std_19");
  });
  it("returns kleinunternehmer when flagged, regardless of country", () => {
    const t = deriveVatTreatment({
      taxItems: [{ rate: 0, tax: 0 }],
      vendorCountry: "DE",
      flags: ["kleinunternehmer_19UStG"],
    });
    expect(t).toBe("kleinunternehmer");
  });
  it("picks the dominant rate on mixed-rate invoices", () => {
    const t = deriveVatTreatment({
      taxItems: [
        { rate: 19, tax: 1 },
        { rate: 7, tax: 8 },
      ],
      vendorCountry: "DE",
      flags: [],
    });
    expect(t).toBe("red_7");
  });
});
