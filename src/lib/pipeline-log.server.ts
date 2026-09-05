// Persistent, per-step pipeline debug logging. Every event is written as a
// row into `pipeline_run_logs` (committed immediately, so the Debug tab can
// poll them live while the run is still executing) and mirrored to the
// console for `wrangler tail`. Logging must never break the pipeline: every
// insert is fire-and-forget with its own catch, and `flush()` at the end
// waits for the stragglers so the request doesn't finish before the rows land.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/integrations/supabase/types";

type DB = SupabaseClient<Database>;

export type LogLevel = "info" | "warn" | "error";

export type RunLogger = {
  info: (step: string, message: string, detail?: Record<string, unknown>) => void;
  warn: (step: string, message: string, detail?: Record<string, unknown>) => void;
  error: (step: string, message: string, detail?: Record<string, unknown>) => void;
  /** Same three methods scoped to one voucher — voucher_id lands on the row. */
  forVoucher: (voucherId: string) => {
    info: (step: string, message: string, detail?: Record<string, unknown>) => void;
    warn: (step: string, message: string, detail?: Record<string, unknown>) => void;
    error: (step: string, message: string, detail?: Record<string, unknown>) => void;
  };
  /** Await all pending inserts (best-effort — never throws). */
  flush: () => Promise<void>;
};

// A single log row's detail should stay well under Postgres/jsonb comfort
// and never smuggle a PDF along — cap the serialized payload.
const MAX_DETAIL_CHARS = 50_000;

function sanitizeDetail(detail: Record<string, unknown> | undefined): Json | null {
  if (!detail) return null;
  try {
    let s = JSON.stringify(detail, (_key, value: unknown) =>
      typeof value === "string" && value.length > 20_000
        ? `${value.slice(0, 20_000)}… [gekürzt, ${value.length} Zeichen]`
        : value,
    );
    if (s.length > MAX_DETAIL_CHARS) {
      s = JSON.stringify({ truncated: true, preview: s.slice(0, MAX_DETAIL_CHARS) });
    }
    return JSON.parse(s) as Json;
  } catch {
    return { unserializable: true } as Json;
  }
}

/** Turn any thrown value into a loggable detail object, keeping the stack. */
export function errorDetail(e: unknown): Record<string, unknown> {
  if (e instanceof Error) {
    return { errorName: e.name, errorMessage: e.message, stack: e.stack ?? null };
  }
  return { errorMessage: String(e) };
}

export function createRunLogger(supabase: DB, runId: string, clientId: string): RunLogger {
  let seq = 0;
  const pending: Promise<unknown>[] = [];
  const prefix = `[pipeline ${runId.slice(0, 8)} client=${clientId.slice(0, 8)}]`;

  const write = (
    level: LogLevel,
    step: string,
    message: string,
    detail?: Record<string, unknown>,
    voucherId?: string,
  ) => {
    const consoleFn = level === "error" ? console.error : console.log;
    consoleFn(
      prefix,
      `[${step}]`,
      voucherId ? `voucher=${voucherId.slice(0, 8)}` : "",
      message,
      detail ? JSON.stringify(detail).slice(0, 2000) : "",
    );
    const row = {
      run_id: runId,
      client_id: clientId,
      seq: seq++,
      level,
      step,
      voucher_id: voucherId ?? null,
      message,
      detail: sanitizeDetail(detail),
    };
    const p = Promise.resolve(
      supabase
        .from("pipeline_run_logs")
        .insert(row)
        .then(({ error }) => {
          if (error) console.error(prefix, "log insert failed:", error.message);
        }),
    );
    pending.push(p);
  };

  const scoped = (voucherId?: string) => ({
    info: (step: string, message: string, detail?: Record<string, unknown>) =>
      write("info", step, message, detail, voucherId),
    warn: (step: string, message: string, detail?: Record<string, unknown>) =>
      write("warn", step, message, detail, voucherId),
    error: (step: string, message: string, detail?: Record<string, unknown>) =>
      write("error", step, message, detail, voucherId),
  });

  return {
    ...scoped(undefined),
    forVoucher: (voucherId: string) => scoped(voucherId),
    flush: async () => {
      await Promise.allSettled(pending);
    },
  };
}
