import { describe, expect, it } from "vitest";

import { parseClaudeInvoice, type ClaudeExtractedJson } from "./pipeline-orchestrator.server";

describe("parseClaudeInvoice", () => {
  it("self-heals a fractional rate (0.19) back to a percent (19)", () => {
    const json: ClaudeExtractedJson = {
      tax_items: [{ rate: 0.19, net: 100, tax: 19, gross: 119 }],
    };
    const inv = parseClaudeInvoice(json);
    expect(inv.taxItems[0]!.rate).toBe(19);
  });

  it("self-heals a fractional 7% rate (0.07) back to a percent (7)", () => {
    const json: ClaudeExtractedJson = {
      tax_items: [{ rate: 0.07, net: 5.07, tax: 0.35, gross: 5.42 }],
    };
    const inv = parseClaudeInvoice(json);
    expect(inv.taxItems[0]!.rate).toBe(7);
  });

  it("leaves an already-correct percent rate untouched", () => {
    const json: ClaudeExtractedJson = {
      tax_items: [{ rate: 19, net: 100, tax: 19, gross: 119 }],
    };
    const inv = parseClaudeInvoice(json);
    expect(inv.taxItems[0]!.rate).toBe(19);
  });

  it("leaves a genuine 0% rate untouched (not misfired by the (0,1) guard)", () => {
    const json: ClaudeExtractedJson = {
      tax_items: [{ rate: 0, net: 100, tax: 0, gross: 100 }],
    };
    const inv = parseClaudeInvoice(json);
    expect(inv.taxItems[0]!.rate).toBe(0);
  });

  it("carries categoryHint through unaffected by the rate normalization", () => {
    const json: ClaudeExtractedJson = {
      tax_items: [{ rate: 0.19, net: 14, tax: 2.66, gross: 16.66, category_hint: "deposit" }],
    };
    const inv = parseClaudeInvoice(json);
    expect(inv.taxItems[0]!.rate).toBe(19);
    expect(inv.taxItems[0]!.categoryHint).toBe("deposit");
  });
});
