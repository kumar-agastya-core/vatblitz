import fs from "fs";
import path from "path";
import { db } from "../db";
import { AutomationConfigError, automationRunnable, ensureClientDir, mainPy, runTimeoutMs } from "./config";
import { buildClientEnv, writeClientEnv } from "./env";
import { ingestApprovals } from "./approvals";
import { mergeReview, parseRunOutput } from "./review";
import { runPython } from "./spawn";
import { ensureZuPruefen } from "./zu-pruefen";

export interface Summary { contacts: number; categories: number; downloaded: number; open: number; skipped: number; failed: number }
/** The tool prints one line: "Summary: N contacts, M categories synced, D file(s) downloaded — processed: X open, Y skipped (no contact), Z failed." */
const SUMMARY = /Summary:\s*(\d+) contacts?, (\d+) categor\w+ synced, (\d+) file\(s\) downloaded\s*[—–-]+\s*processed:\s*(\d+) open, (\d+) skipped(?: \(no contact\))?, (\d+) failed\./;
export function parseSummary(stdout: string): Summary | null {
  const m = stdout.match(SUMMARY); if (!m) return null;
  return { contacts: +m[1], categories: +m[2], downloaded: +m[3], open: +m[4], skipped: +m[5], failed: +m[6] };
}

export type FailureReason = "config" | "zu_pruefen_not_found" | "categories_sync_failed" | "nonzero_exit" | "no_summary" | "timeout" | "spawn_error";
export type RunResult = { status: "skipped"; reason: string } | { status: "ok"; summary: Summary; durationMs: number } | { status: "pipeline_failed"; reason: FailureReason; detail: string; exitCode: number | null; durationMs: number };

const tailOf = (s: string, n = 6) => s.trim().split("\n").slice(-n).join(" | ").slice(0, 600);
async function log(clientId: string, action: string, afterValue: object) {
  const c = await db.client.findUniqueOrThrow({ where: { id: clientId }, select: { firmId: true } });
  await db.activityLogEntry.create({ data: { firmId: c.firmId, userId: "system", clientId, action, targetRef: `client/${clientId}`, afterValue: afterValue as never } });
}
const record = (clientId: string, trigger: string, status: "ok" | "failed", durationMs: number, extra: { reason?: string; summary?: object; log?: string }) =>
  db.automationRun.create({ data: { clientId, trigger, status, durationMs, reason: extra.reason?.slice(0, 600) ?? null, summary: (extra.summary as never) ?? undefined, log: (extra.log ?? "").slice(-60_000) } }).then(async () => { // keep the last 50 runs per client
    const old = await db.automationRun.findMany({ where: { clientId }, orderBy: { startedAt: "desc" }, skip: 50, select: { id: true } }); if (old.length) await db.automationRun.deleteMany({ where: { id: { in: old.map((o) => o.id) } } });
  }).catch(() => {});
const failed = async (clientId: string, reason: FailureReason, detail: string, exitCode: number | null, durationMs: number, trigger: string, logText = ""): Promise<RunResult> => {
  await record(clientId, trigger, "failed", durationMs, { reason: `${reason}: ${detail}`, log: logText });
  // "automation.failed" = the pipeline itself broke (e.g. expired Lexware key) – distinct from a normal run that reports some failed invoices.
  await log(clientId, "automation.failed", { reason, detail, exitCode, durationMs, trigger });
  return { status: "pipeline_failed", reason, detail, exitCode, durationMs };
};

/** One full run for one client: refresh .env → make sure the "Zu prüfen" UUID is known → spawn the tool in the client's folder → log. */
export async function runClientAutomation(clientId: string, opts: { trigger?: "schedule" | "manual" } = {}): Promise<RunResult> {
  const trigger = opts.trigger ?? "schedule"; const t0 = Date.now();
  if (!automationRunnable()) return { status: "skipped", reason: "Lexware is in mock mode – the tool only runs against the live Lexware API" };
  const conn = await db.integrationConnection.findUnique({ where: { clientId } });
  if (!conn || conn.sourceSystem !== "lexoffice" || conn.status === "not_connected") return { status: "skipped", reason: "no active Lexware integration" };
  if (conn.status === "needs_reauth") return { status: "skipped", reason: "Lexware key needs re-authentication" }; // the sync engine already reports this; no point spawning a run that can only 401
  const dir = ensureClientDir(clientId);
  try { await writeClientEnv(clientId); } catch (e) {
    if (e instanceof AutomationConfigError) return failed(clientId, "config", `${e.code}: ${e.message}`, null, Date.now() - t0, trigger);
    throw e;
  }
  const z = await ensureZuPruefen(clientId).catch((e) => ({ ok: false as const, code: "categories_sync_failed", detail: String(e?.message ?? e) }));
  if (!z.ok) return failed(clientId, z.code as FailureReason, z.detail, null, Date.now() - t0, trigger);
  const env = await buildClientEnv(clientId); // after discovery, so the UUID is included

  const r = await runPython([mainPy()], { cwd: dir, env, timeoutMs: runTimeoutMs() });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  try { // keep the raw output of the last 20 runs next to the client's data; secrets are never printed by the tool
    fs.writeFileSync(path.join(dir, "logs", `run-${stamp}.log`), `${r.stdout}\n--- stderr ---\n${r.stderr}`, { mode: 0o600 });
    const logs = fs.readdirSync(path.join(dir, "logs")).filter((f) => f.startsWith("run-")).sort(); for (const old of logs.slice(0, -20)) fs.unlinkSync(path.join(dir, "logs", old));
  } catch { /* logging must never break a run */ }
  const parsed = parseRunOutput(r.stdout); mergeReview(clientId, parsed); // per-PDF reasons for the "needs manual review" view, even if the run died halfway
  const logText = `${r.stdout}${r.stderr ? `\n--- stderr ---\n${r.stderr}` : ""}`;

  if (r.spawnError) return failed(clientId, "spawn_error", r.spawnError, null, r.durationMs, trigger, logText);
  if (r.timedOut) return failed(clientId, "timeout", `No result after ${Math.round(runTimeoutMs() / 60000)} min – ${tailOf(r.stdout, 2)}`, r.code, r.durationMs, trigger, logText);
  if (r.code !== 0) return failed(clientId, "nonzero_exit", tailOf(r.stderr || r.stdout), r.code, r.durationMs, trigger, logText);
  const summary = parseSummary(r.stdout);
  if (!summary) return failed(clientId, "no_summary", `Process exited 0 but printed no summary line – ${tailOf(r.stdout, 3)}`, r.code, r.durationMs, trigger, logText);
  await log(clientId, "automation.run", { ...summary, durationMs: r.durationMs, trigger }); // numbers come from the tool's own line, not re-derived
  await record(clientId, trigger, "ok", r.durationMs, { summary, log: logText });
  await ingestApprovals(clientId, parsed); // new-vendor proposals + contact enrichment (never throws)
  return { status: "ok", summary, durationMs: r.durationMs };
}
