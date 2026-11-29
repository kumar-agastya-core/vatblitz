"use client";
import { t } from "@/lib/i18n";
import { useState } from "react";
import { api, useApi } from "@/lib/client";
import { Btn, Card, Chip, Empty, ErrorBox, Field, Loading, PageHeader, Table, Td, inputCls, TableRow } from "@/components/app-ui";
import { L } from "@/lib/labels";

const SEC: Record<string, string> = { cash_runway: "Liquiditätsreichweite", margin_by_channel: "Marge nach Kanal", cost_ratios: "Kostenquoten", benchmarking: "Benchmarking", anomalies: "Auffälligkeiten" };
export default function Templates() {
  const { data, loading, error, reload } = useApi<any[]>("/report-templates"); const [ed, setEd] = useState<any>(null); const [err, setErr] = useState(""); const [drag, setDrag] = useState<number | null>(null);
  const toggle = (k: string) => setEd({ ...ed, sections: ed.sections.includes(k) ? ed.sections.filter((s: string) => s !== k) : [...ed.sections, k], sectionOrder: ed.sectionOrder.includes(k) ? ed.sectionOrder.filter((s: string) => s !== k) : [...ed.sectionOrder, k] });
  const logo = (file?: File) => { if (!file) return; if (!file.type.startsWith("image/") || file.size > 2 * 1024 * 1024) return setErr(t("Nur Bilder, maximal 2 MB")); const fr = new FileReader(); fr.onload = () => setEd({ ...ed, brandingLogoUrl: fr.result }); fr.readAsDataURL(file); };
  const save = async (asNew = false, def = false) => { try { setErr(""); const { id, updatedAt, ...rest } = ed; await api("/report-templates", { method: "POST", body: { ...(asNew ? {} : { id }), ...rest, name: asNew ? rest.name + " " + t("(Kopie)") : rest.name, isDefault: def || (!asNew && rest.isDefault), status: "active" } }); setEd(null); reload(); } catch (e: any) { setErr(e.body?.fieldErrors?.sections?.[0] ?? e.message); } };
  const order = ed ? ed.sectionOrder.filter((s: string) => ed.sections.includes(s)) : [];
  return <>
    <PageHeader title={t("Berichtsvorlagen")} />
    <ErrorBox e={error} />
    {loading ? <Loading /> : !data?.length ? <Empty>{t("Keine Vorlagen vorhanden")}</Empty> :
      <Table head={[t("Name"), t("Gilt für"), t("Abschnitte"), t("Zuletzt geändert"), t("Status")]}>{data.map((tpl) => <TableRow key={tpl.id} className="cursor-pointer hover:bg-muted/50" onClick={() => setEd(tpl)}>
        <Td>{tpl.name}{tpl.isDefault && <Chip t="blue">{t("Standard")}</Chip>}</Td><Td>{tpl.appliesTo === "all" ? t("Alle Mandanten") : tpl.appliesTo}</Td><Td>{tpl.sections.length}</Td><Td>{new Date(tpl.updatedAt).toLocaleDateString("de-DE")}</Td><Td><Chip t={tpl.status === "active" ? "green" : "slate"}>{tpl.status === "active" ? t("Aktiv") : t("Entwurf")}</Chip></Td></TableRow>)}</Table>}
    {ed && <div className="mt-6 grid gap-4 lg:grid-cols-2">
      <Card title={t("Editor")}><Field label={t("Name")}><input className={inputCls} value={ed.name} onChange={(e) => setEd({ ...ed, name: e.target.value })} /></Field>
        {Object.entries(SEC).map(([k, l]) => <label key={k} className="flex gap-2 text-sm"><input type="checkbox" checked={ed.sections.includes(k)} onChange={() => toggle(k)} />{t(l)}</label>)}
        <p className="mt-3 text-sm font-medium">{t("Reihenfolge (ziehen)")}</p>{order.map((s: string, i: number) => <div key={s} draggable onDragStart={() => setDrag(i)} onDragOver={(e) => e.preventDefault()} onDrop={() => { if (drag === null) return; const o = [...order]; const [m] = o.splice(drag, 1); o.splice(i, 0, m); setEd({ ...ed, sectionOrder: o }); setDrag(null); }} className="my-1 cursor-grab rounded border bg-muted px-2 py-1 text-sm">⋮⋮ {t(SEC[s])}</div>)}
        <Field label={t("Logo (Bild, max. 2 MB)")}><input type="file" accept="image/*" onChange={(e) => logo(e.target.files?.[0])} /></Field>
        <Field label={t("Akzentfarbe")}><input type="color" value={ed.brandingColor ?? "#2563eb"} onChange={(e) => setEd({ ...ed, brandingColor: e.target.value })} /></Field>
        <Field label={t("Fußzeile / Haftungsausschluss")}><input className={inputCls} value={ed.footerDisclaimer ?? ""} onChange={(e) => setEd({ ...ed, footerDisclaimer: e.target.value })} /></Field>
        {err && <p className="text-sm text-destructive">{err}</p>}
        <div className="flex gap-2"><Btn v="primary" onClick={() => save()}>{t("Speichern")}</Btn><Btn onClick={() => save(false, true)}>{t("Als Standard festlegen")}</Btn><Btn onClick={() => save(true)}>{t("Als neue Vorlage speichern")}</Btn></div>
        <p className="mt-2 text-xs text-muted-foreground">{t("Einzelne Mandanten können unter „Profil & Einstellungen“ eine abweichende Vorlage erhalten.")}</p></Card>
      <Card title={t("Vorschau")}><div className="rounded border p-4" style={{ borderTop: `4px solid ${ed.brandingColor ?? "#2563eb"}` }}>
        {ed.brandingLogoUrl && <img src={ed.brandingLogoUrl} alt="" className="mb-2 h-8" />}<div className="mb-3 font-semibold">{t("Monatsbericht – Beispiel GmbH")}</div>
        {order.map((s: string) => <div key={s} className="mb-2 rounded bg-muted p-2 text-sm">{t(SEC[s])} {t("(Platzhalterdaten)")}</div>)}<div className="mt-4 text-xs text-muted-foreground">{ed.footerDisclaimer}</div></div></Card></div>}
  </>;
}
