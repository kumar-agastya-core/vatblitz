import { croute, ALL } from "@/lib/client-route";
import { HttpError } from "@/lib/permissions";
import { balanceSheet } from "@/lib/reports";
export const GET = croute(ALL, async (c) => {
  if (c.client.accountingMethod !== "bilanzierung") throw new HttpError(404, "Bilanz nur für bilanzierende Mandanten"); // tab does not exist for EÜR clients
  return balanceSheet(c.client.id);
});
