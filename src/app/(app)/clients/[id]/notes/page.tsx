"use client";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Pin, PinOff } from "lucide-react";
import { toast } from "sonner";
import { t } from "@/lib/i18n";
import { api, useApi } from "@/lib/client";
import { can } from "@/lib/can";
import { fmtDateTime } from "@/lib/format";
import { Btn, Card, Empty, ErrorBox, Loading, PageHeader, Pager } from "@/components/app-ui";
import { Timeline } from "@/components/timeline";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { useClient } from "@/components/client/ctx";

const render = (s: string, names: string[]) => s.split(new RegExp(`(@(?:${names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")}))`, "g")).map((p, i) => p.startsWith("@") ? <span key={i} className="rounded bg-accent px-1 font-medium">{p}</span> : p);

function Inner() {
  const { id, role } = useClient(); const sp = useSearchParams(); const [tab, setTab] = useState(sp.get("tab") ?? "notes");
  return <><PageHeader title={t("Notizen & Aktivität")} sub={t("Übergabenotizen und das Aktivitätsprotokoll dieses Mandanten")} />
    <Tabs value={tab} onValueChange={setTab}><TabsList className="mb-4"><TabsTrigger value="notes">{t("Notizen")}</TabsTrigger><TabsTrigger value="activity">{t("Aktivität")}</TabsTrigger></TabsList><TabsContent value="notes"><Notes id={id} role={role} /></TabsContent><TabsContent value="activity"><Activity id={id} /></TabsContent></Tabs></>;
}
function Notes({ id, role }: { id: string; role?: string }) {
  const { data, loading, error, reload } = useApi<any>(`/clients/${id}/notes`); const [text, setText] = useState(""); const w = can(role, "note");
  const post = async () => { if (!text.trim()) return; try { await api(`/clients/${id}/notes`, { method: "POST", body: { content: text } }); setText(""); reload(); } catch (e: any) { toast.error(e.message); } };
  const pin = async (n: any) => { try { await api(`/clients/${id}/notes/${n.id}/pin`, { method: "PATCH", body: { pinned: !n.pinned } }); reload(); } catch (e: any) { toast.error(e.message); } };
  if (loading) return <Loading />; if (error) return <ErrorBox e={error} />;
  const names: string[] = data.users.map((u: any) => u.name); const pinned = data.items.find((n: any) => n.pinned); const rest = data.items.filter((n: any) => !n.pinned);
  const note = (n: any) => <Card key={n.id} className={n.pinned ? "border-primary/50 bg-accent/40" : ""}><div className="flex justify-between gap-2 text-xs text-muted-foreground"><span>{n.author} · {fmtDateTime(n.createdAt)}</span>{w && <button onClick={() => pin(n)} aria-label={t("pin")} className="hover:text-foreground">{n.pinned ? <PinOff className="size-4" /> : <Pin className="size-4" />}</button>}</div><p className="mt-1 whitespace-pre-wrap text-sm">{render(n.content, names)}</p></Card>;
  return <div className="space-y-3">
    {w && <Card><Textarea placeholder={t("Notiz schreiben … mit @Name erwähnen")} value={text} onChange={(e) => setText(e.target.value)} />
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2"><div className="flex flex-wrap gap-1">{names.map((n) => <button key={n} onClick={() => setText(text + (text && !text.endsWith(" ") ? " " : "") + "@" + n + " ")} className="rounded border px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-muted">@{n}</button>)}</div><Btn v="primary" onClick={post} disabled={!text.trim()}>{t("Notiz hinzufügen")}</Btn></div></Card>}
    {pinned && <div><div className="mb-1 text-xs font-medium uppercase text-muted-foreground">{t("Angeheftete Übergabenotiz")}</div>{note(pinned)}</div>}
    {rest.length === 0 && !pinned ? <Empty>{t("Noch keine Notizen")}</Empty> : rest.map(note)}
  </div>;
}
function Activity({ id }: { id: string }) {
  const [page, setPage] = useState(1); const { data, loading, error } = useApi<any>(`/clients/${id}/activity-log?page=${page}&pageSize=25`);
  if (loading) return <Loading />; if (error) return <ErrorBox e={error} />;
  if (!data.items.length) return <Empty>{t("Noch keine Aktivität")}</Empty>;
  return <><Timeline items={data.items} /><div className="mt-4"><Pager page={page} pageSize={25} total={data.total} set={setPage} /></div></>;
}
export default function Page() { return <Suspense fallback={<Loading />}><Inner /></Suspense>; }
