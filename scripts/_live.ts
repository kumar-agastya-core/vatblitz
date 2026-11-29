// Live-update probe: adds one answerable question to the throwaway selftest client (the open portal page should pick it up within ~20 s).
import { PrismaClient } from "@prisma/client";
import { selftestClient } from "./_selftest-client";
import { attachQuestion, refreshClientContext } from "../src/lib/portal/context";
const db = new PrismaClient();
(async () => {
  const A = await selftestClient(db);
  const v = await db.voucherMirror.create({ data: { clientId: A.id, lexwareVoucherId: `live-${Date.now()}`, voucherType: "purchaseinvoice", voucherStatus: "open", voucherNumber: "ER-0777", voucherDate: new Date(), contactName: "Live Test KG", totalAmount: 42, openAmount: 42, lexwareCategoryId: "x" } });
  const e = await db.exception.create({ data: { clientId: A.id, type: "unclassified_invoice", severity: "medium", description: "x", sourceRecordRef: `voucher/${v.id}` } });
  await attachQuestion(e.id); await refreshClientContext(A.id); console.log("added"); await db.$disconnect();
})();
