import { z } from "zod";
import { db } from "@/lib/db";
import { route } from "@/lib/api";
export const GET = route("any", async (c) => db.firm.findUniqueOrThrow({ where: { id: c.s.firmId } }));
export const PATCH = route(["admin"], async (c) => {
  const b = z.object({
    name: z.string().min(1), logoUrl: z.string().nullable(), address: z.string().nullable(),
    defaultSkrVersion: z.enum(["SKR03", "SKR04"]), dataRetentionYears: z.number().int().min(10, "GoBD-Minimum: 10 Jahre"),
    twoFactorRequired: z.boolean(), sessionTimeoutMinutes: z.number().int().min(5).max(1440),
    periodOverdueThresholdDays: z.number().int().min(1), staleSyncThresholdHours: z.number().int().min(1), notificationSettings: z.record(z.string(), z.any()),
  }).partial().parse(await c.req.json());
  const before = await db.firm.findUniqueOrThrow({ where: { id: c.s.firmId } });
  const after = await db.firm.update({ where: { id: c.s.firmId }, data: b as never });
  c.audit({ action: "settings.changed", targetRef: `firm/${c.s.firmId}`, before: Object.fromEntries(Object.keys(b).map((k) => [k, (before as any)[k]])), after: b });
  return after;
});
