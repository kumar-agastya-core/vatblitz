import { route } from "@/lib/api";
import { db } from "@/lib/db";
export const GET = route("any", async (c) => {
  const firm = await db.firm.findUniqueOrThrow({ where: { id: c.s.firmId } });
  return { userId: c.s.userId, name: c.s.name, role: c.s.role, firm: { name: firm.name, logoUrl: firm.logoUrl } };
});
