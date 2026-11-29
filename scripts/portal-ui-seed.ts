// Seeds a throwaway owner login on the archived selftest client for browser checks (ui-owner@example.test). Not for demos: see portal-demo.ts.
import { PrismaClient } from "@prisma/client";
import { selftestClient } from "./_selftest-client";
import { attachQuestion, refreshClientContext } from "../src/lib/portal/context";
import bcrypt from "bcryptjs";
const db = new PrismaClient();
(async () => {
  const A = await selftestClient(db); const email = "ui-owner@example.test";
  await db.clientPortalUser.deleteMany({ where: { email } }); await db.exception.deleteMany({ where: { clientId: A.id } }); await db.portalMessage.deleteMany({ where: { clientId: A.id } }); await db.portalEvent.deleteMany({ where: { clientId: A.id } });
  await db.clientPortalUser.create({ data: { clientId: A.id, email, name: "Olga Owner", passwordHash: await bcrypt.hash("ui-test-password-1", 10), status: "active", invitedByUserId: "x" } });
  const v = await db.voucherMirror.create({ data: { clientId: A.id, lexwareVoucherId: `ui-${Date.now()}`, voucherType: "purchaseinvoice", voucherStatus: "open", voucherNumber: "ER-0195", voucherDate: new Date(), contactName: "Bürowelt AG", totalAmount: 119, openAmount: 119, lexwareCategoryId: "x" } });
  const e = await db.exception.create({ data: { clientId: A.id, type: "unclassified_invoice", severity: "medium", description: "x", sourceRecordRef: `voucher/${v.id}` } }); await attachQuestion(e.id);
  await db.portalMessage.create({ data: { clientId: A.id, authorType: "firm", authorId: "x", authorName: "Anna Buchhalter", body: "Hi Olga, I'm Anna, your bookkeeper." } });
  await refreshClientContext(A.id); console.log(A.id); await db.$disconnect();
})();
