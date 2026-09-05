import { describe, expect, it } from "vitest";

import {
  buildCachedPromptParts,
  buildCategoryAliases,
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
