import { describe, expect, it } from "vitest";

import { computeCostUsd, type ModelPricing } from "./ai-cost";

const HAIKU: ModelPricing = { inputUsdPerMillion: 1, outputUsdPerMillion: 5 };

describe("computeCostUsd", () => {
  it("prices input and output tokens separately, at the model's own rates", () => {
    const pricing = new Map([["haiku", HAIKU]]);
    const { costUsd, fullyPriced } = computeCostUsd(
      [{ model: "haiku", inputTokens: 1_000_000, outputTokens: 1_000_000 }],
      pricing,
    );
    // 1M input @ $1/M + 1M output @ $5/M = $6, not a single blended rate.
    expect(costUsd).toBeCloseTo(6, 6);
    expect(fullyPriced).toBe(true);
  });

  it("sums cost across multiple items and multiple models", () => {
    const pricing = new Map([
      ["haiku", HAIKU],
      ["sonnet", { inputUsdPerMillion: 3, outputUsdPerMillion: 15 } satisfies ModelPricing],
    ]);
    const { costUsd } = computeCostUsd(
      [
        { model: "haiku", inputTokens: 500_000, outputTokens: 0 },
        { model: "sonnet", inputTokens: 0, outputTokens: 200_000 },
      ],
      pricing,
    );
    expect(costUsd).toBeCloseTo(0.5 * 1 + 0.2 * 15, 6);
  });

  it("excludes unpriced-model tokens from cost and flags fullyPriced=false", () => {
    const pricing = new Map([["haiku", HAIKU]]);
    const { costUsd, unpricedTokens, fullyPriced } = computeCostUsd(
      [
        { model: "haiku", inputTokens: 1_000_000, outputTokens: 0 },
        { model: "unknown-model", inputTokens: 100, outputTokens: 50 },
      ],
      pricing,
    );
    expect(costUsd).toBeCloseTo(1, 6);
    expect(unpricedTokens).toBe(150);
    expect(fullyPriced).toBe(false);
  });

  it("treats a null model as unpriced, not a crash", () => {
    const pricing = new Map<string, ModelPricing>();
    const { costUsd, unpricedTokens, fullyPriced } = computeCostUsd(
      [{ model: null, inputTokens: 10, outputTokens: 20 }],
      pricing,
    );
    expect(costUsd).toBe(0);
    expect(unpricedTokens).toBe(30);
    expect(fullyPriced).toBe(false);
  });

  it("returns zero cost and fullyPriced=true for an empty item list", () => {
    const { costUsd, unpricedTokens, fullyPriced } = computeCostUsd([], new Map());
    expect(costUsd).toBe(0);
    expect(unpricedTokens).toBe(0);
    expect(fullyPriced).toBe(true);
  });
});
