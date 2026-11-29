"use client";
import { t } from "@/lib/i18n";
import { useState } from "react";
import { api, useApi } from "@/lib/client";
import { Btn, Chip, ErrorBox, Field, Loading, Modal, PageHeader, Select, inputCls } from "@/components/app-ui";
import { DataTable, SortHeader, multiFilter } from "@/components/data-table";
import type { ColumnDef } from "@tanstack/react-table";
import { fmtDateTime } from "@/lib/format";
import { L } from "@/lib/labels";

export default function Chart() {
  const [skr, setSkr] = useState<"SKR03" | "SKR04">("SKR03"); const [ov, setOv] = useState<{ id: string; tag: string; notes: string } | null>(null); const [pub, setPub] = useState<number | null>(null); const [ack, setAck] = useState(false); const [msg, setMsg] = useState("");
  const { data, loading, error, reload } = useApi<any[]>(`/account-templates?skrVersion=${skr}`);
  const hist = useApi<any>("/activity-log?action=account_mapping.updated&pageSize=15");
  const rows = data ?? [];
  const save = async (id: string, body: any) => { try { await api(`/account-templates/${id}`, { method: "PATCH", body }); reload(); hist.reload(); } catch (e: any) { setMsg(e.message); } };
  const cols: ColumnDef<any>[] = [
    { accessorKey: "accountNumber", header: ({ column }) => <SortHeader column={column} title={t("Konto")} />, meta: { label: t("Konto") } },
    { accessorKey: "accountNameDe", header: ({ column }) => <SortHeader column={column} title={t("Bezeichnung")} />, meta: { label: t("Bezeichnung") } },
    { accessorKey: "bwaCategory", header: t("BWA-Kategorie"), cell: ({ row }) => <Chip>{t(row.original.bwaCategory)}</Chip>, filterFn: multiFilter, meta: { label: t("BWA-Kategorie") } },
    { id: "tag", accessorFn: (a) => a.behavioralTag ?? "untagged", header: t("Verhaltens-Tag"), filterFn: multiFilter, meta: { label: t("Verhaltens-Tag") }, cell: ({ row }) => { const a = row.original; return <div className="flex items-center gap-2">
      <select className={`rounded border bg-transparent px-1 text-sm ${a.untagged ? "border-destructive/50" : ""}`} value={a.behavioralTag ?? ""} onChange={(e) => e.target.value && save(a.id, { behavioralTag: e.target.value, notes: a.notes })}>
        <option value="">{t("– ungetaggt –")}</option>{Object.entries(L.tag).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>{a.untagged && <Chip t="red">{t("ungetaggt")}</Chip>}</div>; } },
    { accessorKey: "notes", header: t("Notizen"), meta: { label: t("Notizen") }, cell: ({ row }) => { const a = row.original; return <input className={inputCls} defaultValue={a.notes ?? ""} disabled={!a.behavioralTag} onBlur={(e) => e.target.value !== (a.notes ?? "") && save(a.id, { behavioralTag: a.behavioralTag, notes: e.target.value })} />; } },
  ];
  return <>
    <PageHeader title={t("Kontenrahmen-Standard")} sub={t("Zuletzt aktualisiert: {d}", { d: fmtDateTime(rows.map((r) => r.updatedAt).sort().at(-1)) })}>
      <Btn onClick={() => setOv({ id: "", tag: "", notes: "" })}>{t("Override hinzufügen")}</Btn><Btn v="primary" onClick={async () => setPub((await api(`/account-templates/impact?skrVersion=${skr}`)).affectedClients)}>{t("Veröffentlichen")}</Btn></PageHeader>
    <div className="mb-3 flex gap-2">{(["SKR03", "SKR04"] as const).map((s) => <button key={s} onClick={() => setSkr(s)} className={`rounded-md border px-3 py-1.5 text-sm ${skr === s ? "bg-primary text-primary-foreground" : "bg-card"}`}>{s}</button>)}</div>
    <ErrorBox e={error ?? (msg ? { message: msg } : null)} />
    <div className="grid gap-4 lg:grid-cols-[1fr_20rem]">
      {loading ? <Loading /> : <DataTable columns={cols} data={rows} getRowId={(a: any) => a.id} pageSize={50} searchPlaceholder={t("Konto suchen")} initialSort={[{ id: "accountNumber", desc: false }]}
        facets={[{ id: "bwaCategory", title: t("BWA-Kategorie") }, { id: "tag", title: t("Verhaltens-Tag"), options: [["untagged", t("ungetaggt")], ...Object.entries(L.tag) as [string, string][]] }]} />}
      <aside className="rounded-lg border bg-card p-3 text-sm"><h2 className="mb-2 font-medium">{t("Änderungsverlauf")}</h2>
        {(hist.data?.items ?? []).map((h: any) => <div key={h.id} className="border-b py-1"><div>{h.userName}: {h.beforeValue?.tag ?? "–"} → {h.afterValue?.tag}</div><div className="text-xs text-muted-foreground">{fmtDateTime(h.createdAt)}</div></div>)}</aside></div>
    {ov && <Modal title={t("Firmenweite Ausnahme zum Standard-Tag")} onClose={() => setOv(null)}>
      <Field label={t("Konto")}><Select value={ov.id} onChange={(v) => setOv({ ...ov, id: v })} placeholder={t("Wählen…")} options={(data ?? []).map((a) => [a.id, `${a.accountNumber} ${a.accountNameDe}`])} /></Field>
      <Field label={t("Verhaltens-Tag")}><Select value={ov.tag} onChange={(v) => setOv({ ...ov, tag: v })} placeholder={t("Wählen…")} options={Object.entries(L.tag)} /></Field>
      <Field label={t("Notizen")}><input className={inputCls} value={ov.notes} onChange={(e) => setOv({ ...ov, notes: e.target.value })} /></Field>
      <Btn v="primary" disabled={!ov.id || !ov.tag} onClick={async () => { await save(ov.id, { behavioralTag: ov.tag, notes: ov.notes || null }); setOv(null); }}>{t("Speichern")}</Btn></Modal>}
    {pub !== null && <Modal title={t("Veröffentlichen")} onClose={() => { setPub(null); setAck(false); }}>
      <p className="mb-3 text-sm">{t("Diese Änderung wirkt sich auf")} <b>{pub}</b> {t("Mandanten mit")} {skr} {t("aus.")}</p>
      <label className="mb-3 flex gap-2 text-sm"><input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />{t("Ich habe die Auswirkungen zur Kenntnis genommen")}</label>
      <Btn v="primary" disabled={!ack} onClick={async () => { await api("/account-templates/publish", { method: "POST", body: { skrVersion: skr, acknowledgedClientCount: pub } }); setPub(null); setAck(false); hist.reload(); }}>{t("Veröffentlichen")}</Btn></Modal>}
  </>;
}
