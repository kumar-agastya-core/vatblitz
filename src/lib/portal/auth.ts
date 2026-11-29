// Portal auth realm. Completely separate from firm auth (src/lib/auth.ts): own cookie, own signing key, own token type.
// A portal token can never verify as a firm token (different key) and firm code never reads this cookie.
import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import crypto from "crypto";
import { db } from "../db";

export interface PortalSession { portalUserId: string; clientId: string; name: string }
export const PORTAL_COOKIE = "vb_portal";
export const PORTAL_SESSION_HOURS = 12;
const key = () => new TextEncoder().encode(`${process.env.JWT_SECRET!}|portal-realm`);

export const signPortalSession = (s: PortalSession) =>
  new SignJWT({ ...s, typ: "portal" }).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime(`${PORTAL_SESSION_HOURS}h`).sign(key());

/** clientId comes from the verified token + the user row, never from request input. */
export async function getPortalSession(): Promise<PortalSession | null> {
  const token = (await cookies()).get(PORTAL_COOKIE)?.value; if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key());
    if (payload.typ !== "portal") return null;
    const u = await db.clientPortalUser.findUnique({ where: { id: payload.portalUserId as string } });
    if (!u || u.status !== "active" || u.clientId !== payload.clientId) return null;
    return { portalUserId: u.id, clientId: u.clientId, name: u.name };
  } catch { return null; }
}

export const newToken = () => { const raw = crypto.randomBytes(32).toString("base64url"); return { raw, hash: hashToken(raw) }; };
export const hashToken = (raw: string) => crypto.createHash("sha256").update(raw).digest("hex");

// Minimal in-memory brute-force throttle for the public portal endpoints (per key, e.g. ip+email): 6 attempts / 15 min.
const hits = new Map<string, number[]>();
export function throttled(key: string, max = 6, windowMs = 15 * 60_000) {
  const now = Date.now(); const arr = (hits.get(key) ?? []).filter((x) => now - x < windowMs); arr.push(now); hits.set(key, arr);
  return arr.length > max;
}
