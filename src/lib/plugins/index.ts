import { amazonPlugin } from "./amazon";
import { amazonFinancesDePlugin, amazonFinancesUsPlugin } from "./amazon-finances";
import { stripePlugin } from "./stripe";
import { lieferandoPlugin } from "./lieferando-finances";
import { woltPlugin } from "./wolt-finances";
import { uberEatsPlugin } from "./ubereats-finances";
import type { IncomePlugin } from "./contract";
// Registry by PluginDefinition.slug. A third plugin only adds a mapping table + an entry here.
// amazon-finances-de/-us run alongside amazon-settlement (not instead of it): near-real-time listTransactions feed,
// cross-checked against the ~14-day authoritative Settlement Report total via the existing mismatch logic.
// lieferando-finances/wolt-finances/ubereats-finances are upload-driven (PDF settlement reports, read via the
// Anthropic API — see delivery-ai-extract.ts) — their fetchBatches is a required no-op; the real ingestion path is
// the dedicated upload route per plugin, which calls each module's parse function + ingestBatches directly.
const plugins: Record<string, IncomePlugin> = {
  [amazonPlugin.slug]: amazonPlugin,
  [amazonFinancesDePlugin.slug]: amazonFinancesDePlugin,
  [amazonFinancesUsPlugin.slug]: amazonFinancesUsPlugin,
  [stripePlugin.slug]: stripePlugin,
  [lieferandoPlugin.slug]: lieferandoPlugin,
  [woltPlugin.slug]: woltPlugin,
  [uberEatsPlugin.slug]: uberEatsPlugin,
};
export const pluginFor = (slug: string): IncomePlugin | null => plugins[slug] ?? null;
export * from "./contract";
export * from "./amazon-finances";
export * from "./eu-vat";
export * from "./amazon-vat";
export * from "./amazon-vat-transactions";
export * from "./amazon-fba-inventory";
export * from "./delivery-income";
export * from "./delivery-ai-extract";
export * from "./lieferando-finances";
export * from "./wolt-finances";
export * from "./ubereats-finances";
