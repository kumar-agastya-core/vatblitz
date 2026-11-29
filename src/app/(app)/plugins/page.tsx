"use client";
import { t } from "@/lib/i18n";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, useApi } from "@/lib/client";
import { Btn, Card, Chip, Empty, ErrorBox, Field, Loading, Modal, PageHeader, Select, Table, Td, inputCls, TableRow } from "@/components/app-ui";
import { L } from "@/lib/labels";

const FIELD_LABEL: Record<string, string> = { slug: "Kennung (Slug)", name: "Name", description: "Beschreibung", version: "Version", outputContractVersion: "Output-Contract-Version", defaultChannelScope: "Standard-Kanal (Channel-Scope)" };
export default function Plugins() {
  const r = useRouter(); const [cat, setCat] = useState(""); const [open, setOpen] = useState<any>(null); const [add, setAdd] = useState(false); const [err, setErr] = useState("");
  const [n, setN] = useState({ slug: "", name: "", description: "", category: "ecommerce", version: "1.0.0", requiredCredentials: "", outputContractVersion: "2", defaultChannelScope: "" });
  const me = useApi<any>("/me"); const { data, loading, error, reload } = useApi<any[]>("/plugins");
  const rows = (data ?? []).filter((p) => !cat || cat.split(",").includes(p.category)); const isAdmin = me.data?.role === "admin";
  if (me.data && me.data.role !== "admin") return <Empty>{t("Nur Admin kann den Plugin-Katalog verwalten")}</Empty>; // admin-only page
  return <>
    <PageHeader title={t("Plugin-Register")}>{isAdmin && <Btn v="primary" onClick={() => setAdd(true)}>{t("Neues Plugin")}</Btn>}</PageHeader>
    <div className="mb-3"><Select multi value={cat} onChange={setCat} placeholder={t("Kategorie")} options={Object.entries(L.pluginCat)} /></div>
    <ErrorBox e={error} />
    {loading ? <Loading /> : rows.length === 0 ? <Empty>{t("Noch keine Plugins registriert")}</Empty> : <>
      <div className="grid gap-3 md:grid-cols-3">{rows.map((p) => <button key={p.id} onClick={() => setOpen(p)} className="rounded-lg border bg-card p-4 text-left hover:shadow">
        <div className="font-medium">{p.name}</div><div className="mb-2 text-sm text-muted-foreground">{p.description}</div><Chip>{(L.pluginCat as any)[p.category]}</Chip> <Chip t={p.status === "active" ? "green" : p.status === "beta" ? "amber" : "red"}>{(L.pluginStatus as any)[p.status]}</Chip>
        <div className="mt-2 text-xs text-muted-foreground">{p.defaultChannelScope ? t("Kanal: {scope}", { scope: p.defaultChannelScope }) + " · " : ""}v{p.version} · {t("{n} Mandant(en)", { n: p.clientCount })}</div></button>)}</div>
      <h2 className="mb-2 mt-6 font-medium">{t("Versionen")}</h2>
      <Table head={[t("Plugin"), t("Aktuelle Version"), t("Mandanten mit älterer Version"), t("Upgrade")]}>{rows.map((p) => <TableRow key={p.id}><Td>{p.name}</Td><Td>{p.version}</Td>
        <Td><button className="text-primary underline-offset-4 hover:underline" onClick={() => r.push("/clients")}>{p.clientsOnOlderVersion}</button></Td><Td><Btn disabled={!p.clientsOnOlderVersion || !isAdmin} onClick={async () => { await api(`/plugins/${p.id}/upgrade`, { method: "POST" }); reload(); }}>{t("Upgrade")}</Btn></Td></TableRow>)}</Table></>}
    {open && <Modal title={open.name} onClose={() => setOpen(null)}><p className="mb-2 text-sm">{open.description || "–"}</p>
      <p className="text-sm"><b>{t("Benötigte Zugangsdaten:")}</b> {open.requiredCredentials.join(", ") || "–"}</p><p className="text-sm"><b>{t("Output-Contract:")}</b> v{open.outputContractVersion}</p>
      <p className="text-sm"><b>{t("Changelog:")}</b></p>{(open.changelog as any[]).map((c, i) => <div key={i} className="text-sm">{c.version} ({c.date}): {c.summary}</div>)}
      <button className="mt-2 text-sm text-primary underline-offset-4 hover:underline" onClick={() => r.push("/clients")}>{t("{n} Mandanten ansehen", { n: open.clientCount })}</button></Modal>}
    {add && <Modal title={t("Neues Plugin registrieren")} onClose={() => setAdd(false)}>
      {(["slug", "name", "description", "version", "outputContractVersion"] as const).map((k) => <Field key={k} label={t(FIELD_LABEL[k] ?? k)}><input className={inputCls} value={(n as any)[k]} onChange={(e) => setN({ ...n, [k]: e.target.value })} /></Field>)}
      <Field label={t("Kategorie")}><select className={inputCls} value={n.category} onChange={(e) => setN({ ...n, category: e.target.value })}>{Object.entries(L.pluginCat).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
      <Field label={t("Zugangsdaten-Felder (kommagetrennt)")}><input className={inputCls} value={n.requiredCredentials} onChange={(e) => setN({ ...n, requiredCredentials: e.target.value })} /></Field>
      {err && <p className="text-sm text-destructive">{err}</p>}
      <Btn v="primary" onClick={async () => { try { await api("/plugins", { method: "POST", body: { ...n, defaultChannelScope: n.defaultChannelScope || undefined, requiredCredentials: n.requiredCredentials.split(",").map((s) => s.trim()).filter(Boolean) } }); setAdd(false); reload(); } catch (e: any) { setErr(e.message); } }}>{t("Registrieren")}</Btn></Modal>}
  </>;
}
