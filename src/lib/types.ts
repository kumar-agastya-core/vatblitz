import type { Database } from "@/integrations/supabase/types";

type Tables = Database["public"]["Tables"];

export type Client = Tables["clients"]["Row"];
export type ClientCredential = Tables["client_lexware_credentials"]["Row"];
export type ClientProfile = Tables["client_profiles"]["Row"];
export type PostingCategory = Tables["posting_categories"]["Row"];
export type Contact = Tables["contacts"]["Row"];
export type PendingContact = Tables["pending_contacts"]["Row"];
export type VendorRule = Tables["vendor_rules"]["Row"];
export type PipelineRun = Tables["pipeline_runs"]["Row"];
export type RunItem = Tables["run_items"]["Row"];
export type ExceptionRow = Tables["exceptions"]["Row"];
export type AuditLogRow = Tables["audit_log"]["Row"];
export type BusinessTypeTemplate = Tables["business_type_templates"]["Row"];
export type AdminPreferences = Tables["admin_preferences"]["Row"];
export type ClientNote = Tables["client_notes"]["Row"];
export type BillingProfile = Tables["billing_profile"]["Row"];
export type Invoice = Tables["invoices"]["Row"];
export type AiModelPricing = Tables["ai_model_pricing"]["Row"];

export type ClientListRow = Client & {
  lastRunAt: string | null;
  bookedToday: number;
  openExceptions: number;
  cacheHitRate: number | null;
  credentialStatus: string | null;
  riskScore: number;
};

export type ClientDetail = {
  client: Client;
  credential:
    | (Pick<
        ClientCredential,
        "id" | "last_verified_at" | "last_verify_status" | "last_verify_error"
      > & { maskedKey: string | null })
    | null;
  profile: ClientProfile | null;
};

export type RunWithClient = PipelineRun & { clientName: string };

export type RunItemWithClient = RunItem & { clientName: string };

export type ExceptionWithClient = ExceptionRow & { clientName: string };

export type ExceptionWithRefs = ExceptionWithClient & {
  pendingContact: PendingContact | null;
  runItem: RunItem | null;
};

export type RuleWithClient = VendorRule & { clientName: string | null };

export type AnalyticsData = {
  daily: Array<{
    date: string;
    booked: number;
    skipped: number;
    failed: number;
    /** § "Claude calls per 100 vouchers" — the one graph the target-solution
     * doc says proves the tiering design is working: 100 when every voucher
     * still needs Claude, trending toward 0 as booking_patterns builds up. */
    claudeCallsPer100: number | null;
  }>;
  byClient: Array<{
    clientId: string;
    clientName: string;
    vouchers: number;
    cacheRate: number | null;
    avgCostUsd: number | null;
    totalCostUsd: number;
    /** Tokens from a model with no configured price — not included in totalCostUsd. */
    unpricedTokens: number;
    monthlyFee: number | null;
    marginPct: number | null;
  }>;
  totalVouchers: number;
  totalCostUsd: number;
  /** False if any voucher ran on a model with no price configured (Settings
   * → KI-Modellpreise) — totalCostUsd is then a partial, not the real total. */
  fullyPriced: boolean;
};

export type CredentialRow = {
  clientId: string;
  clientName: string;
  clientStatus: string;
  maskedKey: string;
  lastVerifiedAt: string | null;
  lastVerifyStatus: string;
  lastVerifyError: string | null;
};

export type DashboardData = {
  activeClients: number;
  totalClients: number;
  bookedToday: number;
  openExceptions: number;
  tokensToday: number;
  /** Real USD cost of today's tokens, priced per model (see ai-cost.ts) —
   * not the old flat-rate estimate. Partial if tokensTodayFullyPriced is false. */
  tokensTodayCostUsd: number;
  tokensTodayFullyPriced: boolean;
  attention: Array<{
    kind: "failed_run" | "credential_failed" | "paused_with_exceptions" | "aging_exception";
    clientId: string;
    clientName: string;
    detail: string;
  }>;
  dailyBooked: Array<{ date: string; booked: number }>;
};

export type CategoryUsage = Record<string, number>;
