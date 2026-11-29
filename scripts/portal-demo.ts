// Demo seed for the owner portal on Nordlicht GmbH: an active owner login, a plain-language question about an open invoice, an intro message.
// Login: /portal/login  ->  owner@nordlicht.example / demo1234  (local demo data only). Usage: tsx --env-file=.env scripts/portal-demo.ts
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { attachQuestion, refreshClientContext } from "../src/lib/portal/context";

const db = new PrismaClient();
(async () => {
  const c = await db.client.findFirstOrThrow({ where: { name: "Nordlicht GmbH" } }); const email = "owner@nordlicht.example";
  const staff = await db.user.findFirstOrThrow({ where: { firmId: c.firmId, status: "active" }, orderBy: { createdAt: "asc" } });
  await db.clientPortalUser.upsert({ where: { email }, update: { status: "active", passwordHash: await bcrypt.hash("demo1234", 10) }, create: { clientId: c.id, email, name: "Nora Nordlicht", invitedByUserId: staff.id, status: "active", passwordHash: await bcrypt.hash("demo1234", 10) } });
  if (!(await db.portalMessage.count({ where: { clientId: c.id } }))) await db.portalMessage.create({ data: { clientId: c.id, authorType: "firm", authorId: staff.id, authorName: staff.name, body: `Hi Nora, ich bin ${staff.name}, Ihr Ansprechpartner. / Hi Nora, I'm ${staff.name}, your point of contact.` } });
  let made = 0;
  for (const e of await db.exception.findMany({ where: { clientId: c.id, type: "unclassified_invoice", resolvedAt: null, dismissed: false }, take: 3 })) { await attachQuestion(e.id); made++; }
  await refreshClientContext(c.id); console.log({ owner: email, questions: made });
  await db.$disconnect();
})();
