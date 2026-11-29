// Idempotent: creates the demo firm/admin user (admin@demo.de / demo1234)
// if it doesn't already exist. Safe to run on every deploy -- does nothing
// once the user is present. Used by the `vercel-build` script so a fresh
// (e.g. newly provisioned) database always has a working login.
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const db = new PrismaClient();

async function main() {
  const email = "admin@demo.de";
  const existing = await db.user.findFirst({ where: { email } });
  if (existing) {
    console.log("[ensure-demo-user] demo user already exists, skipping");
    return;
  }

  const firm = await db.firm.create({ data: { name: "Demo Firm" } });
  const passwordHash = await bcrypt.hash("demo1234", 10);
  await db.user.create({
    data: {
      firmId: firm.id,
      email,
      name: "Demo Admin",
      passwordHash,
      role: "admin",
      status: "active",
    },
  });
  console.log("[ensure-demo-user] created demo firm + admin user");
}

main()
  .catch((err) => {
    console.warn("[ensure-demo-user] skipped due to error:", err instanceof Error ? err.message : err);
  })
  .finally(async () => {
    await db.$disconnect();
  });
