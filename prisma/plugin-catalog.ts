// Idempotent: installs the global plugin catalog (PluginDefinition rows).
// The catalog is shared across all firms -- one row per plugin slug, not per firm.
// Run: npx tsx --env-file=.env prisma/plugin-catalog.ts
import { PrismaClient } from "@prisma/client";
const db = new PrismaClient();
type Plugin = { slug: string; name: string; description: string; category: any; version?: string; status?: any; requiredCredentials: string[]; defaultChannelScope: string };
const amz = ["sellerId", "refreshToken", "marketplace"];
const catalog = [
  { slug: "amazon-settlement", name: "Amazon Settlement Reports", description: "Unbundles Amazon settlement reports into sales, fees, refunds and payouts per marketplace.", category: "ecommerce", requiredCredentials: amz, defaultChannelScope: "amazon" },
  { slug: "amazon-finances-de", name: "Amazon Deutschland (Transactions)", description: "Amazon Finances API feed for the EU marketplace with per-order OSS/VAT classification.", category: "ecommerce", requiredCredentials: amz, defaultChannelScope: "amazon_finances_de_readonly" },
  { slug: "amazon-finances-us", name: "Amazon US (Transactions)", description: "Amazon Finances API feed for the US marketplace. Revenue/fee visibility only.", category: "ecommerce", requiredCredentials: amz, defaultChannelScope: "amazon_finances_us_readonly" },
  { slug: "stripe-billing", name: "Stripe Payouts", description: "Revenue, refunds and Stripe fees from payouts.", category: "saas_billing", requiredCredentials: ["apiKey"], defaultChannelScope: "stripe_direct" },
  { slug: "lieferando-finances", name: "Lieferando", description: "Upload-driven: Lieferando settlement reports (PDF).", category: "ecommerce", requiredCredentials: [], defaultChannelScope: "lieferando" },
  { slug: "wolt-finances", name: "Wolt", description: "Upload-driven: Wolt settlement documents (PDF).", category: "ecommerce", requiredCredentials: [], defaultChannelScope: "wolt" },
  { slug: "ubereats-finances", name: "Uber Eats", description: "Upload-driven: Uber Eats settlement reports (PDF).", category: "ecommerce", requiredCredentials: [], defaultChannelScope: "ubereats" },
  { slug: "shopify-payouts", name: "Shopify Payouts", description: "Splits Shopify payouts into orders, shipping, taxes and payment fees.", category: "ecommerce", version: "1.0.1", status: "active", requiredCredentials: ["shopDomain", "accessToken"], defaultChannelScope: "shopify" },
  { slug: "orderbird-pos", name: "orderbird POS", description: "Daily Z-reports from the till, split by tax rate and payment method.", category: "pos", version: "0.9.0", status: "beta", requiredCredentials: ["apiKey", "locationId"], defaultChannelScope: "pos_orderbird" },
  { slug: "paypal-classic", name: "PayPal (classic)", description: "Legacy PayPal transaction import. Replaced by payment-provider plugins.", category: "payments", version: "1.0.0", status: "deprecated", requiredCredentials: ["clientId", "secret"], defaultChannelScope: "paypal" },
] as Plugin[];
async function main() {
  for (const p of catalog) {
    const data = { ...p, version: p.version ?? "1.0.0", status: p.status ?? "active", outputContractVersion: "2" };
    await db.pluginDefinition.upsert({ where: { slug: p.slug }, update: {}, create: data });
  }
  console.log("catalog installed:", catalog.length, "plugins");
}
main().catch((err) => {
  console.warn("[plugin-catalog] skipped due to error:", err instanceof Error ? err.message : err);
}).finally(() => db.$disconnect());
