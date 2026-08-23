import { describe, expect, it } from "vitest";

import {
  lookupContact,
  normName,
  normVat,
  type ContactCandidate,
} from "./pipeline-contacts.server";

describe("normName", () => {
  it("lowercases, strips legal suffixes and punctuation", () => {
    expect(normName("Acme GmbH & Co. KG")).toBe("acme");
    expect(normName("Beispiel AG")).toBe("beispiel");
  });

  it("handles null/empty input", () => {
    expect(normName(null)).toBe("");
    expect(normName("")).toBe("");
  });
});

describe("normVat", () => {
  it("strips whitespace and uppercases", () => {
    expect(normVat("de 123 456 789")).toBe("DE123456789");
  });
});

describe("lookupContact", () => {
  const contacts: ContactCandidate[] = [
    { id: "c1", name: "Acme GmbH", vat_id: "DE111111111", iban: "DE1111", role_vendor: true },
    { id: "c2", name: "Beispiel AG", vat_id: null, iban: "DE2222", role_vendor: true },
    {
      id: "c3",
      name: "Own Company GmbH",
      vat_id: "DE999999999",
      iban: "DE9999",
      role_vendor: false,
    },
  ];

  it("matches on exact VAT ID first", () => {
    const id = lookupContact(
      { vendorName: "Totally Different Name", iban: null, vatId: "DE111111111" },
      contacts,
      "DE999999999",
      new Set(),
    );
    expect(id).toBe("c1");
  });

  it("matches on exact IBAN when VAT ID is absent", () => {
    const id = lookupContact(
      { vendorName: "Unrelated", iban: "de2222", vatId: null },
      contacts,
      "DE999999999",
      new Set(),
    );
    expect(id).toBe("c2");
  });

  it("excludes the client's own VAT ID from matching", () => {
    const id = lookupContact(
      { vendorName: "Own Company GmbH", iban: null, vatId: "DE999999999" },
      contacts,
      "DE999999999",
      new Set(),
    );
    // own VAT excluded -> falls through to fuzzy name, which matches c3
    // (role_vendor: false) not at all since fuzzy only considers vendors,
    // and c3 is excluded by role_vendor=false — so no match.
    expect(id).toBeNull();
  });

  it("excludes the client's own IBANs from matching", () => {
    const id = lookupContact(
      { vendorName: "Nothing similar at all", iban: "DE9999", vatId: null },
      contacts,
      "",
      new Set(["DE9999"]),
    );
    expect(id).toBeNull();
  });

  it("falls back to fuzzy name matching with legal-suffix normalisation", () => {
    const id = lookupContact(
      { vendorName: "Acme AG", iban: null, vatId: null },
      contacts,
      "",
      new Set(),
    );
    expect(id).toBe("c1");
  });

  it("returns null (never creates) when nothing matches well enough", () => {
    const id = lookupContact(
      { vendorName: "Completely Unknown Vendor Ltd", iban: null, vatId: null },
      contacts,
      "",
      new Set(),
    );
    expect(id).toBeNull();
  });
});
