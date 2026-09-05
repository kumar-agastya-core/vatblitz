// Real, per-model, per-token-type cost — replaces the old flat
// classification_tier constant (which every real Phase 7 run_item made
// meaningless: tier is always null there, so that cost was always €0.00).
//
// Deliberately in USD, not EUR: Anthropic bills in USD, so showing USD is
// what actually "matches the Claude console" — a fabricated USD->EUR rate
// would just be a second made-up number on top of the first one this
// replaces. Cost is null (not 0) for any model with no configured price,
// since a client that can't be priced is not the same as one that cost
// nothing — and 0 quietly hides the gap where 0.003 used to sit.

export type ModelPricing = { inputUsdPerMillion: number; outputUsdPerMillion: number };

export type CostableItem = {
  model: string | null;
  inputTokens: number;
  outputTokens: number;
};

export type CostResult = {
  /** Total cost in USD across every item whose model has a configured price. */
  costUsd: number;
  /** Tokens belonging to items whose model has no price entry — not folded into costUsd. */
  unpricedTokens: number;
  /** True if every item was priced (costUsd is the complete total). */
  fullyPriced: boolean;
};

export function computeCostUsd(
  items: CostableItem[],
  pricing: Map<string, ModelPricing>,
): CostResult {
  let costUsd = 0;
  let unpricedTokens = 0;
  let fullyPriced = true;

  for (const item of items) {
    const rate = item.model ? pricing.get(item.model) : undefined;
    if (!rate) {
      unpricedTokens += item.inputTokens + item.outputTokens;
      fullyPriced = false;
      continue;
    }
    costUsd += (item.inputTokens / 1_000_000) * rate.inputUsdPerMillion;
    costUsd += (item.outputTokens / 1_000_000) * rate.outputUsdPerMillion;
  }

  return { costUsd, unpricedTokens, fullyPriced };
}
