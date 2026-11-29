// Generic "app" shell for a connected plugin — installing a plugin is meant to feel like installing an app inside
// Vatblitz, not like adding a row to a shared tab: this page is its own dedicated surface, found via the
// "Öffnen" action on the Integrations → Plugin-Verbindungen list, with its own header and all of that plugin's
// data in one place. The actual dashboard content is looked up by plugin slug in PLUGIN_APPS (plugin-apps/index.tsx);
// a plugin with no registered app yet gets a plain "not built yet" placeholder instead of a broken page.
"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { t } from "@/lib/i18n";
import { useApi } from "@/lib/client";
import { useClient } from "@/components/client/ctx";
import { Chip, Empty, ErrorBox, Loading, statusTone } from "@/components/app-ui";
import { L } from "@/lib/labels";
import { fmtDate } from "@/lib/format";
import { PLUGIN_APPS } from "@/components/client/plugin-apps";

export default function Page() {
  const { id, cpId } = useParams<{ id: string; cpId: string }>();
  const { role } = useClient();
  const plugins = useApi<any[]>(`/clients/${id}/plugins`);
  if (plugins.loading) return <Loading />;
  if (plugins.error) return <ErrorBox e={plugins.error} />;
  const cp = plugins.data!.find((p) => p.id === cpId);
  if (!cp) return <Empty>{t("Plugin-Verbindung nicht gefunden")}</Empty>;
  const App = PLUGIN_APPS[cp.plugin.slug];

  return <>
    <Link href={`/clients/${id}/integrations?tab=plugins`} className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" />{t("Integrationen")}</Link>
    <div className="mb-6 flex flex-wrap items-center gap-3">
      <h2 className="text-xl font-semibold tracking-tight">{cp.plugin.name}</h2>
      <Chip t={statusTone(cp.status)}>{(L.conn as any)[cp.status] ?? cp.status}</Chip>
      <span className="text-sm text-muted-foreground">{t("Verbunden seit {d}", { d: fmtDate(cp.installedAt) })}</span>
    </div>
    {App ? <App id={id} role={role} /> : <Empty>{t("Für dieses Plugin ist noch keine eigene Ansicht hinterlegt")}</Empty>}
  </>;
}
