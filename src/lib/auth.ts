import { SignJWT, jwtVerify } from "jose";
import { cookies, headers } from "next/headers";
import { db } from "./db";

export type Role = "admin" | "bookkeeper" | "reviewer" | "read_only";
export interface Session { userId: string; firmId: string; role: Role; name: string }

const secret = () => new TextEncoder().encode(process.env.JWT_SECRET!);
export const COOKIE = "vb_session";

export async function signSession(s: Session, minutes: number) {
  return new SignJWT({ ...s }).setProtectedHeader({ alg: "HS256" })
    .setIssuedAt().setExpirationTime(`${minutes}m`).sign(secret());
}

// firm_id ALWAYS comes from the verified token, never from request input.
export async function getSession(): Promise<Session | null> {
  const h = await headers();
  const bearer = h.get("authorization")?.replace(/^Bearer /i, "");
  const token = bearer ?? (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret());
    const user = await db.user.findUnique({ where: { id: payload.userId as string } });
    if (!user || user.status !== "active" || user.firmId !== payload.firmId) return null;
    return { userId: user.id, firmId: user.firmId, role: user.role, name: user.name };
  } catch { return null; }
}
