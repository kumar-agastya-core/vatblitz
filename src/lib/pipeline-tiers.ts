// Tier A/B pattern-cache decision logic (§3 Stage 4, §1.2). Pure function
// over an already-fetched set of booking_patterns rows for one contact —
// no I/O here, so the actual "is this vendor free now" logic is fully
// unit-testable without a database.
import { bigramSimilarity } from "./pipeline-identity";

export type BookingPatternRow = {
  bill_kind: string;
  vat_treatment: string;
  category_id: string;
  category_group: string | null;
  description_terms: string | null;
  amount_typical: number | null;
  amount_cv: number | null;
  hit_count: number;
  conflict_count: number;
  flags_seen: string[];
};

export type TierDecision =
  | { tier: "pattern"; categoryId: string; pattern: BookingPatternRow }
  | { tier: "vendor_dominant"; categoryId: string; pattern: BookingPatternRow }
  | { tier: "claude"; reason: string };

export type TierInput = {
  patterns: BookingPatternRow[];
  billKind: string;
  vatTreatment: string;
  categoryGroup: string | null;
  amount: number | null;
  flags: string[];
  enabledCategoryIds: Set<string>;
};

const DESCRIPTION_SIMILARITY_THRESHOLD = 0.6;
const RECURRING_AMOUNT_CV_THRESHOLD = 0.05;
const RECURRING_AMOUNT_TOLERANCE = 0.02;

/** §3 Stage 4 "Tier A — pattern hit". All conditions must hold; the first
 * one that fails is returned as the `reason` a Tier-C (Claude) call is
 * still needed, so the debug log can show exactly why the cache missed. */
function tryTierA(input: TierInput): TierDecision | { miss: string } {
  const candidates = input.patterns.filter(
    (p) =>
      input.enabledCategoryIds.has(p.category_id) &&
      p.vat_treatment === input.vatTreatment &&
      (p.bill_kind === input.billKind ||
        (p.description_terms &&
          bigramSimilarity(p.description_terms, input.billKind) >=
            DESCRIPTION_SIMILARITY_THRESHOLD)),
  );
  if (candidates.length === 0) return { miss: "no matching pattern (bill kind / VAT treatment)" };

  for (const pattern of candidates) {
    if (
      pattern.category_group &&
      input.categoryGroup &&
      pattern.category_group !== input.categoryGroup
    ) {
      continue; // group cross-check failed — the doc's "hint earns its keep here"
    }
    if (pattern.hit_count < 3 || pattern.conflict_count > 0) continue;
    const unseenFlag = input.flags.some((f) => !pattern.flags_seen.includes(f));
    if (unseenFlag) continue;
    if (input.amount != null && pattern.amount_typical != null && pattern.amount_cv != null) {
      const isRecurring = pattern.amount_cv < RECURRING_AMOUNT_CV_THRESHOLD;
      if (isRecurring) {
        const delta = Math.abs(input.amount - pattern.amount_typical) / pattern.amount_typical;
        if (delta > RECURRING_AMOUNT_TOLERANCE) continue;
      }
    }
    return { tier: "pattern", categoryId: pattern.category_id, pattern };
  }
  return { miss: "candidate pattern(s) found but failed hit_count/conflict/flags/amount guard" };
}

/** §3 Stage 4 "Tier B — vendor-dominant hit". Looser than Tier A: doesn't
 * need bill_kind agreement, just "this vendor is ≥95% one category". */
function tryTierB(input: TierInput): TierDecision | { miss: string } {
  const sameTreatment = input.patterns.filter((p) => p.vat_treatment === input.vatTreatment);
  const totalHits = sameTreatment.reduce((s, p) => s + p.hit_count, 0);
  if (totalHits < 5) return { miss: `only ${totalHits} historical bookings (<5 required)` };

  const byCategory = new Map<string, { hits: number; pattern: BookingPatternRow }>();
  for (const p of sameTreatment) {
    const entry = byCategory.get(p.category_id);
    if (entry) entry.hits += p.hit_count;
    else byCategory.set(p.category_id, { hits: p.hit_count, pattern: p });
  }
  const dominant = [...byCategory.entries()].sort((a, b) => b[1].hits - a[1].hits)[0];
  if (!dominant) return { miss: "no category history for this VAT treatment" };
  const [categoryId, { hits, pattern }] = dominant;
  if (hits / totalHits < 0.95)
    return {
      miss: `dominant category is only ${Math.round((hits / totalHits) * 100)}% (<95% required)`,
    };
  if (!input.enabledCategoryIds.has(categoryId))
    return { miss: "dominant category is no longer enabled" };
  if (
    pattern.category_group &&
    input.categoryGroup &&
    pattern.category_group !== input.categoryGroup
  ) {
    return { miss: "dominant category's group disagrees with the Stage-2 group hint" };
  }
  if (input.flags.length > 0)
    return { miss: "invoice carries flags — vendor-dominant requires none" };
  return { tier: "vendor_dominant", categoryId, pattern };
}

/** Runs Tier A, then Tier B, then falls back to "claude" with the reason
 * both tiers missed — this is the single call site the orchestrator uses
 * per voucher, keeping the actual tiering logic testable in one place. */
export function decideTier(input: TierInput): TierDecision {
  const a = tryTierA(input);
  if (!("miss" in a)) return a;
  const b = tryTierB(input);
  if (!("miss" in b)) return b;
  return { tier: "claude", reason: `Tier A: ${a.miss}; Tier B: ${b.miss}` };
}
