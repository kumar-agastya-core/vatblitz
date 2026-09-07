import { describe, expect, it } from "vitest";

import {
  buildCachedPromptParts,
  buildCategorizeOnlyPromptParts,
  buildCategoryAliases,
  buildVendorRuleBlock,
  ZU_PRUEFEN_ALIAS,
} from "./pipeline-prompt.server";

const cats = [
  { id: "bbbbbbbb-0000-0000-0000-000000000002", name: "Werbung", groupName: "Marketing" },
  { id: "aaaaaaaa-0000-0000-0000-000000000001", name: "Bürobedarf", groupName: "Büro" },
  { id: "cccccccc-0000-0000-0000-000000000003", name: "Fortbildung", groupName: "" },
];
const zuPruefen = "dddddddd-0000-0000-0000-000000000009";

describe("buildCategoryAliases", () => {
  it("assigns aliases sorted by UUID so the cached text is stable across runs", () => {
    const a = buildCategoryAliases(cats, zuPruefen);
    const b = buildCategoryAliases([...cats].reverse(), zuPruefen);
    expect(a.lines).toBe(b.lines);
    expect(a.aliasToId.get("C001")).toBe("aaaaaaaa-0000-0000-0000-000000000001");
    expect(a.aliasToId.get("C002")).toBe("bbbbbbbb-0000-0000-0000-000000000002");
    expect(a.aliasToId.get("C003")).toBe("cccccccc-0000-0000-0000-000000000003");
  });

  it("maps the Zu-prüfen alias to the fallback UUID", () => {
    const { aliasToId } = buildCategoryAliases(cats, zuPruefen);
    expect(aliasToId.get(ZU_PRUEFEN_ALIAS)).toBe(zuPruefen);
  });

  it("uses 'Sonstige' for a missing group name and no UUIDs in the lines", () => {
    const { lines } = buildCategoryAliases(cats, zuPruefen);
    expect(lines).toContain("C003 | Sonstige > Fortbildung");
    expect(lines).not.toContain("cccccccc");
  });
});

describe("buildCachedPromptParts", () => {
  const parts = buildCachedPromptParts({
    ownVat: "DE123456789",
    categories: cats,
    zuPruefenUuid: zuPruefen,
    vendorRulesText: "ACME GmbH: always Werbung",
  });

  it("marks both system blocks for prompt caching", () => {
    expect(parts.systemBlocks).toHaveLength(2);
    for (const block of parts.systemBlocks) {
      expect(block.cache_control).toEqual({ type: "ephemeral" });
    }
  });

  it("keeps rules + schema in block 1 and categories + vendor rules in block 2", () => {
    expect(parts.systemBlocks[0]!.text).toContain("§13b ELIGIBILITY");
    expect(parts.systemBlocks[0]!.text).toContain('"category_id"');
    expect(parts.systemBlocks[0]!.text).toContain(`use category ${ZU_PRUEFEN_ALIAS}`);
    expect(parts.systemBlocks[1]!.text).toContain("AVAILABLE CATEGORIES");
    expect(parts.systemBlocks[1]!.text).toContain("ACME GmbH: always Werbung");
  });

  it("keeps the per-call user prompt short (everything static is cached)", () => {
    expect(parts.userPrompt.length).toBeLessThan(300);
  });

  it("resolves aliases back to UUIDs", () => {
    expect(parts.aliasToId.get("C002")).toBe("bbbbbbbb-0000-0000-0000-000000000002");
    expect(parts.aliasToId.get(ZU_PRUEFEN_ALIAS)).toBe(zuPruefen);
  });
});

describe("buildCategorizeOnlyPromptParts", () => {
  it("never includes vendor rules — those are injected per-voucher via buildVendorRuleBlock", () => {
    const parts = buildCategorizeOnlyPromptParts({
      ownVat: "DE123456789",
      categories: cats,
      zuPruefenUuid: zuPruefen,
    });
    for (const block of parts.systemBlocks) {
      expect(block.text).not.toContain("BUSINESS-SPECIFIC VENDOR RULES");
    }
  });
});

describe("buildVendorRuleBlock", () => {
  const rules = [
    { vendor_match: "ACME GmbH", rule_text: "Always book to Werbung, apply §13b." },
    { vendor_match: "Hetzner Online GmbH", rule_text: "Always IT-Betriebskosten." },
  ];

  it("returns the matching rule for an exact name", () => {
    const block = buildVendorRuleBlock("ACME GmbH", rules);
    expect(block).toContain("BUSINESS-SPECIFIC VENDOR RULES");
    expect(block).toContain("ACME GmbH: Always book to Werbung, apply §13b.");
    expect(block).not.toContain("Hetzner");
  });

  it("matches via normName — case/legal-suffix/punctuation insensitive", () => {
    const block = buildVendorRuleBlock("acme", rules);
    expect(block).toContain("ACME GmbH: Always book to Werbung, apply §13b.");
  });

  it("returns null when no rule matches this vendor", () => {
    expect(buildVendorRuleBlock("Deutsche Post AG", rules)).toBeNull();
  });

  it("returns null for an empty/unresolved vendor name", () => {
    expect(buildVendorRuleBlock("", rules)).toBeNull();
  });

  it("concatenates every matching rule if more than one applies", () => {
    const dup = [...rules, { vendor_match: "Acme", rule_text: "Second rule." }];
    const block = buildVendorRuleBlock("ACME GmbH", dup);
    expect(block).toContain("Always book to Werbung");
    expect(block).toContain("Second rule.");
  });
});
