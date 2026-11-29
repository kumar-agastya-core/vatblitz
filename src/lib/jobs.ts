import { db } from "./db";
import { RateLimitError } from "./lexware/types";

// Postgres-backed job queue + in-process worker. Per-client token buckets (lexware/limiter) throttle the actual API calls.
export type Handler = (job: { id: string; type: string; clientId: string | null; payload: any }) => Promise<void>;
const handlers = new Map<string, Handler>();
export const registerHandler = (type: string, h: Handler) => handlers.set(type, h);

export async function enqueue(type: string, clientId: string | null, payload: object = {}, opts: { priority?: number; delayMs?: number } = {}) {
  return db.job.create({ data: { type, clientId, payload: payload as never, priority: opts.priority ?? 5, runAfter: new Date(Date.now() + (opts.delayMs ?? 0)) } });
}

const g = globalThis as unknown as { __vbWorker?: { started: boolean; running: Set<string> } };
const MAX_PARALLEL = 4;

async function tick() {
  const w = g.__vbWorker!;
  const slots = MAX_PARALLEL - w.running.size; if (slots <= 0) return;
  const busy = new Set([...w.running].filter(Boolean));
  const jobs = await db.job.findMany({ where: { status: "queued", runAfter: { lte: new Date() } }, orderBy: [{ priority: "asc" }, { createdAt: "asc" }], take: 30 });
  for (const j of jobs) {
    if (w.running.size >= MAX_PARALLEL) break;
    const key = j.clientId ?? j.id; if (busy.has(key) || w.running.has(key)) continue; // one job per client at a time
    const claimed = await db.job.updateMany({ where: { id: j.id, status: "queued" }, data: { status: "running", attempts: { increment: 1 } } });
    if (!claimed.count) continue;
    w.running.add(key); busy.add(key);
    void run(j).finally(() => w.running.delete(key));
  }
}

async function run(j: { id: string; type: string; clientId: string | null; payload: unknown; attempts: number; priority: number }) {
  const h = handlers.get(j.type);
  try {
    if (!h) throw new Error(`no handler for job type ${j.type}`);
    await h({ id: j.id, type: j.type, clientId: j.clientId, payload: j.payload });
    await db.job.update({ where: { id: j.id }, data: { status: "done", lastError: null } });
  } catch (e: any) {
    if (e instanceof RateLimitError) { await db.job.update({ where: { id: j.id }, data: { status: "queued", priority: j.priority + 2, runAfter: new Date(Date.now() + 30_000), lastError: e.message } }); return; } // re-queue at lower priority
    const retry = j.attempts < 3;
    await db.job.update({ where: { id: j.id }, data: { status: retry ? "queued" : "failed", runAfter: new Date(Date.now() + 15_000 * j.attempts), lastError: String(e?.message ?? e).slice(0, 500) } });
  }
}

/** Start once per server process (called from instrumentation.ts and lazily from API routes). */
export function startWorker(scheduler?: () => Promise<void>) {
  if (g.__vbWorker?.started) return;
  g.__vbWorker = { started: true, running: new Set() };
  void db.job.updateMany({ where: { status: "running" }, data: { status: "queued" } }); // crash recovery
  setInterval(() => { tick().catch((e) => console.error("[jobs] tick", e)); }, 1000);
  if (scheduler) { const run = () => scheduler().catch((e) => console.error("[jobs] scheduler", e)); setTimeout(run, 5000); setInterval(run, 60_000); }
}
export async function waitForJobs(clientId: string, timeoutMs = 120_000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) { if (!(await db.job.count({ where: { clientId, status: { in: ["queued", "running"] } } }))) return; await new Promise((r) => setTimeout(r, 300)); }
}
