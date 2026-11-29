// Registry mapping a connected plugin's slug to its dedicated "app" component — the page a client's
// /clients/[id]/plugins/[cpId] route renders. Adding a new per-plugin app is just a new component + an entry here.
import { AmazonDeApp } from "./amazon-de-app";
import { AmazonUsApp } from "./amazon-us-app";
import { LieferandoApp } from "./lieferando-app";
import { WoltApp } from "./wolt-app";
import { UberEatsApp } from "./ubereats-app";

export const PLUGIN_APPS: Record<string, (props: { id: string; role?: string }) => import("react").ReactElement> = {
  "amazon-finances-de": AmazonDeApp,
  "amazon-finances-us": AmazonUsApp,
  "lieferando-finances": LieferandoApp,
  "wolt-finances": WoltApp,
  "ubereats-finances": UberEatsApp,
};
