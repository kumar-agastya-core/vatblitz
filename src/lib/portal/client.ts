"use client";
// Portal fetch helpers: own API namespace (/api/portal), own login redirect. Never touches /api/v1.
import { useCallback, useEffect, useRef, useState } from "react";
import { t } from "@/lib/i18n";

export class PError extends Error { constructor(public status: number, m: string, public code?: string) { super(m); } }
export async function papi<T = any>(path: string, init?: { method?: string; body?: unknown | FormData }): Promise<T> {
  const isForm = init?.body instanceof FormData;
  const r = await fetch(`/api/portal${path}`, { method: init?.method ?? "GET", headers: isForm ? undefined : { "content-type": "application/json" }, body: init?.body ? (isForm ? (init.body as FormData) : JSON.stringify(init.body)) : undefined });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && !path.startsWith("/auth")) { location.href = "/portal/login"; throw new PError(401, "401"); }
  if (!r.ok) throw new PError(r.status, j.error ?? t("Fehler"), j.code);
  return j;
}
/** refreshMs: poll while the tab is visible and refetch when it regains focus (live numbers without a page reload). */
export function usePApi<T = any>(path: string | null, refreshMs?: number) {
  const [res, setRes] = useState<{ path: string; data: T | null; error: PError | null } | null>(null); const seq = useRef(0);
  const load = useCallback(async () => {
    if (!path) return; const n = ++seq.current;
    try { const d = await papi<T>(path); if (n === seq.current) setRes({ path, data: d, error: null }); } catch (e) { if (n === seq.current) setRes({ path, data: null, error: e as PError }); }
  }, [path]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!refreshMs || !path) return;
    const tick = () => { if (document.visibilityState === "visible") load(); };
    const h = setInterval(tick, refreshMs); document.addEventListener("visibilitychange", tick); window.addEventListener("focus", tick);
    return () => { clearInterval(h); document.removeEventListener("visibilitychange", tick); window.removeEventListener("focus", tick); };
  }, [load, refreshMs, path]);
  const fresh = !!path && res?.path === path;
  return { data: fresh ? res!.data : null, error: fresh ? res!.error : null, loading: !!path && !fresh, reload: load };
}
