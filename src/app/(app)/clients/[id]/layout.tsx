"use client";
import { t } from "@/lib/i18n";
import Link from "next/link";
import { ReactNode, useState } from "react";
import { useParams, usePathname } from "next/navigation";
import { ArrowLeft, ChevronDown, PanelLeftClose, PanelLeftOpen, Puzzle } from "lucide-react";
import { useApi } from "@/lib/client";
import { L } from "@/lib/labels";
import { Chip, ErrorBox, Loading, statusTone } from "@/components/app-ui";
import { ClientContext } from "@/components/client/ctx";
import { cn } from "@/lib/utils";
import { PLUGIN_APPS } from "@/components/client/plugin-apps";

// Everything except the plugin-app tabs (those are generated per-client below, since which plugins a client has
// connected varies) - this used to all sit in one crowded horizontal strip; it's now a vertical list in a
// left-hand sub-sidebar instead, so there's no practical limit on how many sections a client workspace can have.
const TABS: [string, string][] = [["", "Übersicht"], ["/reports", "Berichte"], ["/ledger", "Buchungen"], ["/exceptions", "Ausnahmen"], ["/income", "Einnahmequellen"], ["/documents", "Belege & Rechnungen"], ["/bank", "Bank & Abgleich"], ["/vat", "USt & Compliance"], ["/deadlines", "Fristen"], ["/integrations", "Integrationen"], ["/notes", "Notizen & Aktivität"], ["/settings", "Einstellungen"]];

function NavLink({ href, active, children }: { href: string; active: boolean; children: ReactNode }) {
  return <Link href={href} className={cn("block truncate rounded-md px-2.5 py-1.5 text-sm transition-colors", active ? "bg-accent font-medium text-foreground" : "text-muted-foreground hover:bg-accent/60 hover:text-foreground")}>{children}</Link>;
}

export default function ClientLayout({ children }: { children: ReactNode }) {
  const { id } = useParams<{ id: string }>(); const path = usePathname(); const base = `/clients/${id}`;
  const c = useApi<any>(`/clients/${id}`); const me = useApi<any>("/me");
  const plugins = useApi<any[]>(`/clients/${id}/plugins`);
  // "Movable" sub-sidebar: collapses to icon-only width at a click, remembered across visits to any client.
  const [collapsed, setCollapsed] = useState(() => typeof window !== "undefined" && window.localStorage.getItem("vb.clientNavCollapsed") === "1");
  const [pluginsOpen, setPluginsOpen] = useState(true);
  const toggleCollapsed = () => { const v = !collapsed; setCollapsed(v); window.localStorage.setItem("vb.clientNavCollapsed", v ? "1" : "0"); };
  if (c.error) return <ErrorBox e={c.error} />; if (!c.data) return <Loading />;
  const rest = path.slice(base.length);
  // Connected plugins with a dedicated app (PLUGIN_APPS) are grouped under one "Plugins" entry instead of each
  // getting its own top-level slot - these are used constantly for that client, so a dropdown keeps them one click
  // away without each one crowding the rest of the nav.
  const pluginTabs: [string, string][] = (plugins.data ?? [])
    .filter((cp) => PLUGIN_APPS[cp.plugin.slug] && cp.status !== "disconnected")
    .map((cp) => [`/plugins/${cp.id}`, (cp.plugin.name as string).replace(/\s*\(Transactions\)\s*$/, "")]);
  const pluginActive = pluginTabs.some(([p]) => rest === p || rest.startsWith(p));
  return <ClientContext.Provider value={{ id, client: c.data, role: me.data?.role, reload: c.reload }}>
    <div className="mb-4">
      <Link href="/clients" className="mb-2 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" />{t("Mandanten")}</Link>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">{c.data.name}</h1>
        <Link href={`${base}/settings`}><Chip>{(L.legalForm as any)[c.data.legalForm]}</Chip></Link>
        <Chip t={statusTone(c.data.status)}>{(L.clientStatus as any)[c.data.status]}</Chip>
      </div>
    </div>
    <div className="flex items-start gap-6">
      <nav aria-label={t("Client workspace")} className={cn("sticky top-4 shrink-0 space-y-3 transition-all", collapsed ? "w-10" : "w-48")}>
        <button type="button" onClick={toggleCollapsed} title={collapsed ? t("Navigation einblenden") : t("Navigation ausblenden")}
          className="flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-accent/60 hover:text-foreground">
          {collapsed ? <PanelLeftOpen className="size-4" /> : <><PanelLeftClose className="size-4" />{t("Einklappen")}</>}
        </button>
        {!collapsed && <div className="space-y-0.5">
          <NavLink href={base} active={rest === ""}>{t(TABS[0][1])}</NavLink>

          {pluginTabs.length > 0 && <div>
            <button type="button" onClick={() => setPluginsOpen((v) => !v)}
              className={cn("flex w-full items-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm transition-colors", pluginActive && !pluginsOpen ? "bg-accent font-medium text-foreground" : "text-muted-foreground hover:bg-accent/60 hover:text-foreground")}>
              <Puzzle className="size-3.5 shrink-0" /><span className="flex-1 truncate text-left">{t("Plugins")}</span><ChevronDown className={cn("size-3.5 shrink-0 transition-transform", pluginsOpen && "rotate-180")} />
            </button>
            {pluginsOpen && <div className="ml-4 mt-0.5 space-y-0.5 border-l pl-2">
              {pluginTabs.map(([p, label]) => <NavLink key={p} href={base + p} active={rest === p || rest.startsWith(p)}>{label}</NavLink>)}
            </div>}
          </div>}

          {TABS.slice(1).map(([p, label]) => <NavLink key={p} href={base + p} active={rest === p || (!!p && rest.startsWith(p))}>{t(label)}</NavLink>)}
        </div>}
      </nav>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  </ClientContext.Provider>;
}
