import path from "path";
import { db } from "../db";
import { clientDir, ensureClientDir, runTimeoutMs } from "./config";
import { refreshClientEnv, buildClientEnv } from "./env";
import { runPython } from "./spawn";

// Read-only lookup in the client's local cache (db/lexware.db), same query the tool's README describes.
const QUERY = `
import json, sqlite3
try:
    c = sqlite3.connect("file:db/lexware.db?mode=ro", uri=True)
    rows = c.execute("SELECT id, name FROM posting_categories WHERE type='outgo'").fetchall()
except Exception:
    rows = []
hits = [r for r in rows if any(k in (r[1] or "").casefold() for k in ("prüfen", "pruefen", "prufen"))]
print(json.dumps([{"id": r[0], "name": r[1]} for r in hits]))
`;

export async function queryZuPruefen(clientId: string, env: Record<string, string>): Promise<{ id: string; name: string }[]> {
  const r = await runPython(["-c", QUERY], { cwd: clientDir(clientId), env, timeoutMs: 30_000 });
  try { return JSON.parse(r.stdout.trim().split("\n").pop() ?? "[]"); } catch { return []; }
}

/** First categories sync for a client (the tool's own sync_categories(), called as-is). Needed once, before the UUID exists. */
export async function bootstrapCategories(clientId: string, env: Record<string, string>) {
  ensureClientDir(clientId);
  return runPython(["-c", "from categories_sync import sync_categories; sync_categories()"], { cwd: clientDir(clientId), env, timeoutMs: Math.min(runTimeoutMs(), 10 * 60_000) });
}

/**
 * Finds the "Zu prüfen" outgo category UUID in the client's db/lexware.db and stores it on the Client record.
 * Runs the categories sync first if the cache has no such row yet. Returns the UUID or a failure code.
 */
export async function ensureZuPruefen(clientId: string): Promise<{ ok: true; id: string; discovered: boolean } | { ok: false; code: string; detail: string }> {
  const client = await db.client.findUniqueOrThrow({ where: { id: clientId } });
  if (client.zuPruefenOutgoId) return { ok: true, id: client.zuPruefenOutgoId, discovered: false };
  const env = await buildClientEnv(clientId);
  let hits = await queryZuPruefen(clientId, env);
  if (!hits.length) {
    const boot = await bootstrapCategories(clientId, env);
    if (boot.code !== 0) return { ok: false, code: "categories_sync_failed", detail: (boot.stderr || boot.stdout || boot.spawnError || "").trim().split("\n").slice(-3).join(" | ").slice(0, 400) };
    hits = await queryZuPruefen(clientId, env);
  }
  if (!hits.length) return { ok: false, code: "zu_pruefen_not_found", detail: 'No outgo posting category containing "prüfen" exists in this Lexware account' };
  await db.client.update({ where: { id: clientId }, data: { zuPruefenOutgoId: hits[0].id } });
  await db.activityLogEntry.create({ data: { firmId: client.firmId, userId: "system", clientId, action: "automation.zu_pruefen_discovered", targetRef: `client/${clientId}`, afterValue: { categoryId: hits[0].id, name: hits[0].name, candidates: hits.length } as never } });
  await refreshClientEnv(clientId); // the generated .env now carries ZU_PRUEFEN_OUTGO_ID
  return { ok: true, id: hits[0].id, discovered: true };
}
export const dbPath = (clientId: string) => path.join(clientDir(clientId), "db", "lexware.db");
