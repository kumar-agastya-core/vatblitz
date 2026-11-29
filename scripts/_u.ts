import { PrismaClient } from "@prisma/client"; import bcrypt from "bcryptjs"; const db = new PrismaClient();
(async () => { const u = await db.user.findFirst({ where: { email: "admin@demo.de" } }); console.log({ found: !!u, status: u?.status, hashOk: u?.passwordHash ? await bcrypt.compare("demo1234", u.passwordHash) : null, users: await db.user.count() }); await db.$disconnect(); })();
