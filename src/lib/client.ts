"use client";
import { t } from "@/lib/i18n";import { useCallback, useEffect, useRef, useState } from "react";

export class ApiError extends Error { constructor(public status: number, m: string, public body: any) { super(m); } }
export async function api<T = any>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const r = await fetch(`/api/v1${path}`, { method: init?.method ?? "GET", headers: { "content-type": "application/json" }, body: init?.body ? JSON.stringify(init.body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401) { location.href = "/login"; throw new ApiError(401, "401", j); }
  if (!r.ok) throw new ApiError(r.status, j.error ?? t("Fehler"), j);
  return j;
}
export function useApi<T = any>(path: string | null) {
  // Responses are tagged with the path they were requested for: a slow earlier request can never overwrite a newer one,
  // and data from a previous path is never shown for the current one.
  const [res, setRes] = useState<{ path: string; data: T | null; error: ApiError | null } | null>(null);
  const seq = useRef(0);
  const load = useCallback(async () => {
    if (!path) return; const n = ++seq.current;
    try { const d = await api<T>(path); if (n === seq.current) setRes({ path, data: d, error: null }); }
    catch (e) { if (n === seq.current) setRes({ path, data: null, error: e as ApiError }); }
  }, [path]);
  useEffect(() => { load(); }, [load]);
  const fresh = !!path && res?.path === path;
  return { data: fresh ? res!.data : null, error: fresh ? res!.error : null, loading: !!path && !fresh, reload: load };
}
export const qs = (o: Record<string, string | number | string[] | undefined | null>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) { const s = Array.isArray(v) ? v.join(",") : v; if (s !== undefined && s !== null && s !== "") p.set(k, String(s)); }
  const s = p.toString(); return s ? `?${s}` : "";
};
