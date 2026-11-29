// One independent token bucket per client API key: 2 req/s, burst 4. All job types for a client share it.
interface Bucket { tokens: number; last: number }
const g = globalThis as unknown as { __lxBuckets?: Map<string, Bucket> };
const buckets = (g.__lxBuckets ??= new Map<string, Bucket>());
// Live: 2 req/s (Lexware hard ceiling), burst 4. Mock mode is faster by default so local demos are usable (LEXWARE_RATE overrides).
const rate = () => Number(process.env.LEXWARE_RATE) || (process.env.LEXWARE_MODE === "live" ? 2 : 40);
const burst = () => (process.env.LEXWARE_MODE === "live" ? 4 : 80);

export async function acquire(clientId: string): Promise<void> {
  for (;;) {
    const now = Date.now(); const b = buckets.get(clientId) ?? { tokens: burst(), last: now };
    b.tokens = Math.min(burst(), b.tokens + ((now - b.last) / 1000) * rate()); b.last = now;
    if (b.tokens >= 1) { b.tokens -= 1; buckets.set(clientId, b); return; }
    buckets.set(clientId, b);
    await new Promise((r) => setTimeout(r, Math.ceil(((1 - b.tokens) / rate()) * 1000)));
  }
}
