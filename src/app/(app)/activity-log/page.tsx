"use client";
import { t } from "@/lib/i18n";
import { Suspense, useState } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { qs, useApi } from "@/lib/client";
import { Btn, Empty, ErrorBox, Loading, PageHeader, Pager, Select } from "@/components/app-ui";
import { Timeline } from "@/components/timeline";

const ACTIONS = ["login", "settings.changed", "role.changed", "client.created", "account_mapping.updated", "export.generated", "period.locked", "period.unlocked"];
const TARGET: Record<string, string> = { client: "Mandant", account_template: "Kontenrahmen-Konto", user: "Benutzer", plugin: "Plugin", firm: "Kanzlei", deadline: "Frist", exception: "Ausnahme", integration: "Integration", report_template: "Berichtsvorlage", skr: "Kontenrahmen" };
const targetLabel = (ref: string, name?: string | null) => { if (ref.startsWith("/api/v1/integrations")) return t("Integration");
  const [k, id] = ref.split("/"); if (!TARGET[k]) return name ?? ref; return name ? `${t(TARGET[k])}: ${name}` : id && !/^[0-9a-f-]{30,}$/.test(id) ? `${t(TARGET[k])}: ${id}` : t(TARGET[k]); };
const actionLabel = (a: string) => { const m = a.match(/^(?:post|patch|put|delete):\/api\/v1\/(.+)$/i); return m ? t(a) !== a ? t(a) : m[1] : t(a); };
function Inner() {
  const sp = useSearchParams(); const r = useRouter(); const [f, setF] = useState({ userId: "", action: sp.get("action") ?? "", from: "", to: "", page: 1 }); const [open, setOpen] = useState<string | null>(null);
  const users = useApi<any[]>("/users"); const { data, loading, error } = useApi<any>(`/activity-log${qs({ ...f, from: f.from, to: f.to ? f.to + "T23:59:59" : "", pageSize: 25 })}`);
  const link = (t: string) => t.startsWith("client/") ? "/clients/" + t.split("/")[1] : t.startsWith("account_template") ? "/chart-of-accounts" : t.startsWith("user/") ? "/team" : t.startsWith("plugin") ? "/plugins" : t.startsWith("firm/") ? "/settings" : null;
  const csv = () => { const c = data.items.map((e: any) => [e.createdAt, e.userName, e.action, targetLabel(e.targetRef, e.targetName)].join(";")).join("\n"); const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([c])); a.download = "aktivitaet.csv"; a.click(); };
  return <>
    <PageHeader title={t("Aktivitätsprotokoll")} />
    <div className="mb-3 flex flex-wrap gap-2"><Select value={f.userId} onChange={(v) => setF({ ...f, userId: v, page: 1 })} placeholder={t("Benutzer")} options={(users.data ?? []).map((u) => [u.id, u.name])} />
      <Select multi value={f.action} onChange={(v) => setF({ ...f, action: v, page: 1 })} placeholder={t("Aktion")} options={ACTIONS.map((a) => [a, t(a)])} />
      <input type="date" className="rounded-md border px-2 text-sm" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /><input type="date" className="rounded-md border px-2 text-sm" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></div>
    <ErrorBox e={error} />
    {loading ? <Loading /> : !data.items.length ? <Empty>{t("Keine Einträge im Filter")}</Empty> : <>
      <Timeline items={data.items}
        renderTarget={(e) => link(e.targetRef) ? <button className="text-primary underline-offset-4 hover:underline" onClick={() => r.push(link(e.targetRef)!)}>{targetLabel(e.targetRef, e.targetName)}</button> : targetLabel(e.targetRef, e.targetName)}
        details={(e) => (e.beforeValue || e.afterValue) ? <div><button className="text-xs text-primary underline-offset-4 hover:underline" onClick={() => setOpen(open === e.id ? null : e.id)}>{open === e.id ? t("Zuklappen") : t("Anzeigen")}</button>
          {open === e.id && <div className="mt-1 rounded bg-muted px-3 py-2 font-mono text-xs">{t("Vorher:")} {JSON.stringify(e.beforeValue)}<br />{t("Nachher:")} {JSON.stringify(e.afterValue)}</div>}</div> : null} />
      <div className="mt-4"><Pager page={f.page} pageSize={25} total={data.total} set={(p) => setF({ ...f, page: p })} /></div></>}
    <div className="mt-3"><Btn disabled={!data?.items?.length} onClick={csv}>{t("CSV exportieren")}</Btn></div>
  </>;
}
export default function Page() { return <Suspense fallback={<Loading />}><Inner /></Suspense>; }
