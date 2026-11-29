"use client";
import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { CheckCircle2, ExternalLink, RefreshCw, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { t } from "@/lib/i18n";
import { api, useApi } from "@/lib/client";
import { L } from "@/lib/labels";
import { can } from "@/lib/can";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { useLang } from "@/components/LangProvider";
import { relTime } from "@/lib/activity-labels";
import { Btn, Card, Chip, Empty, ErrorBox, Field, Loading, Modal, PageHeader, Table, Td, TableRow, statusTone } from "@/components/app-ui";
import { LexwareData, RunHistory } from "@/components/client/lexware-data";
import { AiKeySection } from "@/components/client/ai-key-section";
import { PLUGIN_APPS } from "@/components/client/plugin-apps";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Textarea } from "@/components/ui/textarea";
import { useClient } from "@/components/client/ctx";

function Inner() {
  const { id, role } = useClient(); const sp = useSearchParams(); const [tab, setTab] = useState(sp.get("tab") ?? "lexware");
  return <>
    <PageHeader title={t("Integrationen")} sub={t("Die Verbindungen dieses Mandanten – Lexware und angeschlossene Einnahmequellen")} />
    <Tabs value={tab} onValueChange={setTab}><TabsList className="mb-4"><TabsTrigger value="lexware">{t("Lexware-Verbindung")}</TabsTrigger><TabsTrigger value="data">{t("Lexware-Daten")}</TabsTrigger><TabsTrigger value="plugins">{t("Plugin-Verbindungen")}</TabsTrigger><TabsTrigger value="ai">{t("Claude API")}</TabsTrigger></TabsList>
      <TabsContent value="lexware"><Lexware id={id} role={role} /></TabsContent><TabsContent value="data"><LexwareData id={id} role={role} /></TabsContent><TabsContent value="plugins"><Plugins id={id} role={role} /></TabsContent><TabsContent value="ai"><AiKeySection id={id} role={role} /></TabsContent></Tabs>
  </>;
}

function Lexware({ id, role }: { id: string; role?: string }) {
  const { client } = useClient(); const { lang } = useLang(); const { data, loading, error, reload } = useApi<any>(`/clients/${id}/integrations/lexware`);
  const [key, setKey] = useState(""); const [tested, setTested] = useState<any>(null); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false); const [cool, setCool] = useState(0);
  const c = data?.connection;
  useEffect(() => { if (!c?.backfilling) return; const h = setInterval(reload, 2500); return () => clearInterval(h); }, [c?.backfilling, reload]);
  useEffect(() => { if (cool <= 0) return; const h = setTimeout(() => setCool(cool - 1), 1000); return () => clearTimeout(h); }, [cool]);
  if (loading) return <Loading />; if (error) return <ErrorBox e={error} />;
  const edit = can(role, "lexwareKey");
  const test = async () => { setErr(""); setTested(null); setBusy(true); try { setTested(await api(`/clients/${id}/integrations/lexware/test`, { method: "POST", body: { apiKey: key } })); } catch (e: any) { setErr(e.message); } setBusy(false); };
  const save = async () => { setBusy(true); try { const r = await api(`/clients/${id}/integrations/lexware`, { method: "PUT", body: { apiKey: key } }); toast.success(r.tierGap ? t("Verbunden – Tarif ohne Buchhaltung") : t("Verbunden – Erstsynchronisierung gestartet")); setKey(""); setTested(null); reload(); } catch (e: any) { setErr(e.message); } setBusy(false); };
  const resync = async () => { try { await api(`/clients/${id}/integrations/lexware/resync`, { method: "POST" }); toast.success(t("Synchronisierung gestartet")); setCool(15); setTimeout(reload, 1500); } catch (e: any) { toast.error(e.message); } };
  const simulate = async () => { try { const r = await api(`/clients/${id}/integrations/lexware/simulate`, { method: "POST" }); toast.success(t("Test-Ereignis gesendet: {n}", { n: r.voucherNumber })); setTimeout(reload, 2000); } catch (e: any) { toast.error(e.message); } };
  if (client.integration?.sourceSystem === "lexware_desktop" || c?.sourceSystem === "lexware_desktop") return <Alert><AlertDescription>{t("Dieser Mandant nutzt Lexware Desktop (exportbasiert). Eine automatische API-Synchronisierung ist nicht verfügbar.")}</AlertDescription></Alert>;
  return <div className="space-y-4">
    {c && <Card title={t("Status")}><div className="grid gap-3 text-sm sm:grid-cols-4">
      <div><div className="text-muted-foreground">{t("Status")}</div><Chip t={statusTone(c.status)}>{(L.conn as any)[c.status]}</Chip></div>
      <div><div className="text-muted-foreground">{t("Letzte Synchronisierung")}</div><div className={c.stale ? "text-destructive" : ""}>{relTime(c.lastSyncedAt, lang)} ({fmtDateTime(c.lastSyncedAt)})</div></div>
      <div><div className="text-muted-foreground">{t("Lexware-Firma")}</div><div>{c.companyName ?? "–"}</div></div>
      <div><div className="text-muted-foreground">{t("Tarif / Funktionen")}</div><div className="flex flex-wrap gap-1">{c.businessFeatures.map((f: string) => <Chip key={f}>{f}</Chip>)}</div></div></div>
      {c.lastError && <p className="mt-3 text-sm text-destructive">{c.lastError}</p>}
      <div className="mt-3 text-xs text-muted-foreground">{t("Webhooks aktiv: {n}", { n: c.webhooks })}</div></Card>}
    {c?.tierGap && <Alert variant="destructive"><TriangleAlert className="size-4" /><AlertDescription>{t("Der Lexware-Tarif enthält BOOKKEEPING nicht – Belegdaten sind für diesen Mandanten eingeschränkt.")}</AlertDescription></Alert>}
    {c?.nameMismatch && <Alert><AlertDescription>{t("Hinweis: Der Firmenname in Lexware weicht vom Mandantennamen ab (kein Blocker, nichts wurde geändert).")}</AlertDescription></Alert>}
    {c?.backfilling && <Card title={t("Erstsynchronisierung")}><Progress value={c.syncTotal ? (c.syncDone / c.syncTotal) * 100 : 5} /><div className="mt-2 text-sm text-muted-foreground">{t("{done} / {total} Belege verarbeitet", { done: c.syncDone, total: c.syncTotal })}</div></Card>}
    {c && c.syncPhase === "backfill_history" && <p className="text-xs text-muted-foreground">{t("Ältere Historie wird im Hintergrund nachgeladen – die Berichte sind bereits nutzbar.")}</p>}
    {c && <div className="flex gap-2"><Btn disabled={!can(role, "resync") || cool > 0 || c.status === "needs_reauth"} onClick={resync}><RefreshCw className="size-4" />{cool > 0 ? t("Bitte warten ({s} s)", { s: cool }) : t("Jetzt synchronisieren")}</Btn>{data.mode === "mock" && edit && <Btn onClick={simulate}>{t("Test-Ereignis senden (Mock)")}</Btn>}</div>}
    <Card title={c ? t("API-Schlüssel ersetzen") : t("Lexware verbinden")}>
      <p className="mb-3 text-sm text-muted-foreground">{t("So finden Sie Ihren Schlüssel in Lexware: Erweiterungen → Public API.")}{data.mode === "mock" && <span className="ml-1">{t("Mock-Modus: beliebiger Text außer „invalid“; „basic“ simuliert einen Tarif ohne Buchhaltung, „small“ einen Kleinunternehmer.")}</span>}</p>
      <Field label={t("API-Schlüssel")} error={err}><Input type="password" disabled={!edit} value={key} onChange={(e) => { setKey(e.target.value); setTested(null); }} /></Field>
      {tested && <Alert className="mb-3"><CheckCircle2 className="size-4" /><AlertDescription>{t("Verbunden mit {name}", { name: tested.companyName })}{tested.tierGap && <div className="text-destructive">{t("Tarif ohne BOOKKEEPING – Belegdaten eingeschränkt")}</div>}{tested.nameMismatch && <div>{t("Hinweis: Firmenname weicht vom Mandantennamen ab")}</div>}</AlertDescription></Alert>}
      {!edit && <p className="mb-2 text-sm text-muted-foreground">{t("Nur Admin kann den Schlüssel ändern")}</p>}
      <div className="flex gap-2"><Btn disabled={!edit || !key.trim() || busy} onClick={test}>{t("Verbindung testen")}</Btn><Btn v="primary" disabled={!edit || !tested || busy} onClick={save}>{t("Speichern")}</Btn></div></Card>
    {c && <VendorRules id={id} role={role} />}
    {c && <RunHistory id={id} />}
  </div>;
}

function VendorRules({ id, role }: { id: string; role?: string }) {
  const { data, loading, error, reload } = useApi<{ content: string; maxBytes: number }>(`/clients/${id}/automation/vendor-rules`);
  const [text, setText] = useState<string | null>(null); const [busy, setBusy] = useState(false); const edit = can(role, "resync");
  const value = text ?? data?.content ?? ""; const dirty = text !== null && text !== data?.content;
  const save = async () => { setBusy(true); try { await api(`/clients/${id}/automation/vendor-rules`, { method: "PUT", body: { content: value } }); toast.success(t("Gespeichert")); setText(null); reload(); } catch (e: any) { toast.error(e.body?.fieldErrors?.content?.[0] ?? e.message); } setBusy(false); };
  const run = async () => { try { await api(`/clients/${id}/automation/run`, { method: "POST" }); toast.success(t("Synchronisierung gestartet")); } catch (e: any) { toast.error(e.message); } };
  if (loading) return <Loading />; if (error) return <ErrorBox e={error} />;
  return <Card title={t("Lieferantenregeln (vendor_rules.md)")}>
    <p className="mb-3 text-sm text-muted-foreground">{t("Freitext für die Rechnungs-Automatisierung: Regeln, wie bestimmte Lieferanten zu klassifizieren sind. Der Text geht unverändert als Kontext an Claude, hat höchste Priorität und gilt ab dem nächsten Lauf – kein Neustart nötig.")}</p>
    <Textarea className="min-h-56 font-mono text-sm" spellCheck={false} disabled={!edit} value={value} onChange={(e) => setText(e.target.value)} placeholder={t("Labelident GmbH: We buy shipping labels for parcel dispatch.\n  → Always classify as Sonstige Ausgaben > Verpackungsmaterial, NOT Bürobedarf.")} />
    <div className="mt-3 flex items-center gap-2"><Btn v="primary" disabled={!edit || !dirty || busy} onClick={save}>{t("Speichern")}</Btn><Btn disabled={!edit} onClick={run}>{t("Rechnungen jetzt verarbeiten")}</Btn><span className="ml-auto text-xs text-muted-foreground">{value.length} / {data?.maxBytes}</span></div>
    {!edit && <p className="mt-2 text-xs text-muted-foreground">{t("Keine Berechtigung")}</p>}
  </Card>;
}

function Plugins({ id, role }: { id: string; role?: string }) {
  const { data, loading, error, reload } = useApi<any[]>(`/clients/${id}/plugins`); const reg = useApi<any[]>("/plugins"); const [open, setOpen] = useState(false); const [pid, setPid] = useState(""); const [cred, setCred] = useState<Record<string, string>>({}); const [errs, setErrs] = useState<Record<string, string>>({}); const [scope, setScope] = useState("");
  const def = reg.data?.find((p) => p.id === pid);
  const connect = async () => { try { await api(`/clients/${id}/integrations/plugins/${pid}`, { method: "POST", body: { credentials: cred, channelScope: scope } }); setOpen(false); setPid(""); setCred({}); setErrs({}); setScope(""); toast.success(t("Plugin verbunden")); reload(); } catch (e: any) { const fe = e.body?.details?.fieldErrors ?? e.body?.fieldErrors ?? {}; const errMap = Object.fromEntries(Object.entries(fe).map(([k, v]: any) => [k, v[0]])); if (e.status === 409 && e.body?.details?.conflictingPlugin) errMap.channelScope = e.message; setErrs(errMap); if (!Object.keys(errMap).length) toast.error(e.message); } };
  const disc = async (cp: any) => { if (!confirm(t("Plugin trennen?"))) return; try { await api(`/clients/${id}/integrations/plugins/${cp.id}`, { method: "DELETE" }); reload(); } catch (e: any) { toast.error(e.message); } };
  if (loading) return <Loading />; if (error) return <ErrorBox e={error} />;
  return <>
    <div className="mb-3 flex justify-end"><Btn v="primary" disabled={!can(role, "plugins")} onClick={() => setOpen(true)}>{t("Plugin verbinden")}</Btn></div>
    {!data?.length ? <Empty>{t("Keine Einnahmequelle verbunden")}</Empty> : <Table head={[t("Plugin"), t("Kategorie"), t("Version"), t("Status"), t("Verbunden seit"), ""]}>{data.map((cp) => <TableRow key={cp.id}><Td>{cp.plugin.name}</Td><Td>{(L.pluginCat as any)[cp.plugin.category]}</Td><Td><Chip>{cp.channelScope || "–"}</Chip></Td><Td>{cp.installedVersion}</Td><Td><Chip t={statusTone(cp.status)}>{(L.conn as any)[cp.status] ?? cp.status}</Chip></Td><Td>{fmtDate(cp.installedAt)}</Td><Td><div className="flex gap-2">{PLUGIN_APPS[cp.plugin.slug] && <Link href={`/clients/${id}/plugins/${cp.id}`}><Btn>{t("Öffnen")}</Btn></Link>}{cp.status !== "disconnected" && <Btn v="danger" disabled={!can(role, "plugins")} onClick={() => disc(cp)}>{t("Trennen")}</Btn>}</div></Td></TableRow>)}</Table>}
    {open && <Modal title={t("Plugin verbinden")} onClose={() => setOpen(false)}>
      <Field label={t("Plugin")}><select className="h-9 w-full rounded-md border bg-card px-2 text-sm" value={pid} onChange={(e) => { setPid(e.target.value); setCred({}); setErrs({}); setScope(reg.data?.find((x) => x.id === e.target.value)?.defaultChannelScope ?? ""); }}><option value="">{t("Wählen…")}</option>{(reg.data ?? []).filter((p) => p.status !== "deprecated").map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
      {def && <Field label={t("Kanal (Channel-Scope)")} error={errs.channelScope}><Input value={scope} onChange={(e) => setScope(e.target.value.toLowerCase())} placeholder={t("amazon")} /></Field>}
      {def?.requiredCredentials.map((k: string) => <Field key={k} label={k} error={errs[k]}><Input value={cred[k] ?? ""} onChange={(e) => setCred({ ...cred, [k]: e.target.value })} /></Field>)}
      <Btn v="primary" disabled={!pid || !scope.trim()} onClick={connect}>{t("Verbinden")}</Btn></Modal>}
  </>;
}
export default function Page() { return <Suspense fallback={<Loading />}><Inner /></Suspense>; }
