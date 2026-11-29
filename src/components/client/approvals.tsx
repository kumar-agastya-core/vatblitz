"use client";
// The client's single inbox for everything the invoice automation cannot decide alone:
// new vendors (blocked invoices), contact enrichments (non-blocking) and invoices needing manual review.
import { useState } from "react";
import { ExternalLink, FileText } from "lucide-react";
import { toast } from "sonner";
import { t } from "@/lib/i18n";
import { api, useApi } from "@/lib/client";
import { can } from "@/lib/can";
import { fmtDateTime } from "@/lib/format";
import { Btn, Card, Chip, Empty, ErrorBox, Field, Loading, Modal, Table, Td, TableRow } from "@/components/app-ui";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";

const pdfUrl = (id: string, file: string) => `/api/v1/clients/${id}/automation/review/${file}/pdf`;
const FIELD_LABEL: Record<string, string> = { vatId: "USt-IdNr.", iban: "IBAN", taxNumber: "Steuernummer", street: "Straße", zip: "PLZ", city: "Ort", email: "E-Mail", phone: "Telefon" };
const addr = (p: any) => [p.street, [p.zip, p.city].filter(Boolean).join(" ")].filter(Boolean).join(", ");

/** Runs `fn` for each id one after another (Lexware's rate limit: no parallel writes) and reports the outcome. */
async function bulk(ids: string[], fn: (id: string) => Promise<unknown>) {
  let ok = 0, failed = 0; for (const i of ids) { try { await fn(i); ok++; } catch { failed++; } }
  toast[failed ? "error" : "success"](t("{ok} freigegeben, {failed} fehlgeschlagen", { ok, failed }));
}
function BulkBar({ n, total, onAll, onApprove, busy }: { n: number; total: number; onAll: (v: boolean) => void; onApprove: () => void; busy: boolean }) {
  return <div className="mb-2 flex items-center gap-3 text-sm"><label className="flex items-center gap-2"><Checkbox checked={n === total && total > 0} onCheckedChange={(v) => onAll(!!v)} />{t("Alle auswählen")}</label>{n > 0 && <Btn v="primary" disabled={busy} onClick={onApprove}>{t("Ausgewählte freigeben ({n})", { n })}</Btn>}</div>;
}

export function Approvals({ id, role, ap, review }: { id: string; role?: string; ap: ReturnType<typeof useApi<any>>; review: ReturnType<typeof useApi<any>> }) {
  const [busy, setBusy] = useState(false);
  const [selV, setSelV] = useState<string[]>([]); const [selE, setSelE] = useState<string[]>([]); const [edit, setEdit] = useState<any>(null);
  const reloadAll = () => { ap.reload(); review.reload(); };
  const can_ = can(role, "approveDoc");
  const decide = async (kind: "vendor" | "enrichment", rid: string, action: "approve" | "reject", extra: object = {}) => api(`/clients/${id}/automation/approvals/${kind}/${rid}`, { method: "POST", body: { action, ...extra } });
  const act = async (kind: "vendor" | "enrichment", rid: string, action: "approve" | "reject", extra: object = {}) => {
    setBusy(true);
    try { const r: any = await decide(kind, rid, action, extra); toast.success(action === "reject" ? t("Abgelehnt") : kind === "vendor" ? (r.queued ? t("Lieferant angelegt – die wartenden Belege werden jetzt gebucht") : t("Lieferant angelegt – die Belege werden beim nächsten Lauf gebucht")) : t("Kontakt aktualisiert")); setEdit(null); reloadAll(); }
    catch (e: any) { toast.error(e.message); } setBusy(false);
  };
  const approveMany = async (kind: "vendor" | "enrichment", ids: string[]) => { setBusy(true); await bulk(ids, (x) => decide(kind, x, "approve")); kind === "vendor" ? setSelV([]) : setSelE([]); setBusy(false); reloadAll(); };

  if (ap.loading || review.loading) return <Loading />; if (ap.error || review.error) return <ErrorBox e={ap.error ?? review.error} />;
  const vendors: any[] = ap.data.vendors; const enr: any[] = ap.data.enrichments; const waiting = new Set(vendors.flatMap((v) => v.files as string[])); const items: any[] = review.data.items.filter((x: any) => !waiting.has(x.file)); // a PDF already shown as a new-vendor request is not listed twice
  const toggle = (set: string[], setFn: (v: string[]) => void, x: string) => setFn(set.includes(x) ? set.filter((y) => y !== x) : [...set, x]);
  return <div className="space-y-6">
    {!vendors.length && !enr.length && !items.length && <Empty>{t("Nichts wartet auf eine Freigabe")}</Empty>}

    {vendors.length > 0 && <Card title={t("Neue Lieferanten ({n})", { n: vendors.length })}>
      <p className="mb-3 text-sm text-muted-foreground">{t("Für diese Rechnungen gibt es noch keinen Lieferanten in Lexware. Nach der Freigabe wird er angelegt und die Belege werden gebucht.")}</p>
      {can_ && <BulkBar n={selV.length} total={vendors.length} busy={busy} onAll={(v) => setSelV(v ? vendors.map((x) => x.id) : [])} onApprove={() => approveMany("vendor", selV)} />}
      <div className="divide-y">{vendors.map((v) => { const p = v.profile; const b = v.validation?.borderline; return <div key={v.id} className="flex flex-wrap items-center gap-3 py-3">
        {can_ && <Checkbox checked={selV.includes(v.id)} onCheckedChange={() => toggle(selV, setSelV, v.id)} />}
        <div className="min-w-0 flex-1"><div className="font-medium">{p.name}</div>
          <div className="text-xs text-muted-foreground">{p.vatId ? `${t("USt-IdNr.")}: ${p.vatId}` : p.taxNumber ? `${t("Steuernummer")}: ${p.taxNumber}` : t("Keine USt-IdNr.")}{addr(p) && ` · ${addr(p)}`}</div>
          <div className="mt-1 flex flex-wrap gap-1.5"><Chip t="blue">{t("{n} Beleg(e) warten", { n: v.files.length })}</Chip>{b && <Chip t="amber">{t("Ähnlich: {name} ({pct} %)", { name: b.name, pct: Math.round(b.score * 100) })}</Chip>}</div></div>
        <div className="flex gap-2"><a className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-sm text-primary hover:underline" href={pdfUrl(id, v.files[0])} target="_blank" rel="noreferrer"><FileText className="size-4" />{t("Dokument ansehen")}</a>
          <Btn v="primary" disabled={!can_ || busy} onClick={() => setEdit({ id: v.id, ...p })}>{t("Prüfen & freigeben")}</Btn><Btn v="danger" disabled={!can_ || busy} onClick={() => act("vendor", v.id, "reject")}>{t("Ablehnen")}</Btn></div></div>; })}</div></Card>}

    {enr.length > 0 && <Card title={t("Kontakt-Anreicherungen ({n})", { n: enr.length })}>
      <p className="mb-3 text-sm text-muted-foreground">{t("Aus gebuchten Rechnungen gelernte Angaben, die im Lexware-Kontakt fehlen oder abweichen. Nichts wird ohne Ihre Freigabe geändert.")}</p>
      {can_ && <BulkBar n={selE.length} total={enr.length} busy={busy} onAll={(v) => setSelE(v ? enr.map((x) => x.id) : [])} onApprove={() => approveMany("enrichment", selE)} />}
      <div className="divide-y">{enr.map((s) => <Enrichment key={s.id} s={s} id={id} sel={selE.includes(s.id)} onSel={() => toggle(selE, setSelE, s.id)} can={can_} busy={busy} onApprove={(fields) => act("enrichment", s.id, "approve", { fields })} onReject={() => act("enrichment", s.id, "reject")} />)}</div></Card>}

    {items.length > 0 && <Card title={t("Manuell prüfen ({n})", { n: items.length })}><ReviewQueue id={id} role={role} items={items} reload={review.reload} /></Card>}

    {edit && <Modal title={t("Neuen Lieferanten anlegen")} onClose={() => setEdit(null)}>
      <p className="mb-3 text-sm text-muted-foreground">{t("Angaben aus der Rechnung – bitte kurz prüfen, Änderungen sind möglich.")}</p>
      <Field label={t("Name")}><Input value={edit.name ?? ""} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
      <div className="grid grid-cols-2 gap-3"><Field label={t("USt-IdNr.")}><Input value={edit.vatId ?? ""} onChange={(e) => setEdit({ ...edit, vatId: e.target.value })} /></Field><Field label={t("Steuernummer")}><Input value={edit.taxNumber ?? ""} onChange={(e) => setEdit({ ...edit, taxNumber: e.target.value })} /></Field></div>
      <Field label={t("Straße")}><Input value={edit.street ?? ""} onChange={(e) => setEdit({ ...edit, street: e.target.value })} /></Field>
      <div className="grid grid-cols-3 gap-3"><Field label={t("PLZ")}><Input value={edit.zip ?? ""} onChange={(e) => setEdit({ ...edit, zip: e.target.value })} /></Field><div className="col-span-2"><Field label={t("Ort")}><Input value={edit.city ?? ""} onChange={(e) => setEdit({ ...edit, city: e.target.value })} /></Field></div></div>
      <div className="grid grid-cols-2 gap-3"><Field label={t("E-Mail")}><Input value={edit.email ?? ""} onChange={(e) => setEdit({ ...edit, email: e.target.value })} /></Field><Field label={t("Telefon")}><Input value={edit.phone ?? ""} onChange={(e) => setEdit({ ...edit, phone: e.target.value })} /></Field></div>
      <div className="flex gap-2"><Btn v="primary" disabled={busy || (edit.name ?? "").trim().length < 3} onClick={() => { const { id: rid, countryCode, iban, kleinunternehmer, ...f } = edit; act("vendor", rid, "approve", { edits: Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v === "" ? null : v])) }); }}>{t("Anlegen & freigeben")}</Btn><Btn onClick={() => setEdit(null)}>{t("Abbrechen")}</Btn></div></Modal>}
  </div>;
}

function Enrichment({ s, id, sel, onSel, can: ok, busy, onApprove, onReject }: { s: any; id: string; sel: boolean; onSel: () => void; can: boolean; busy: boolean; onApprove: (f: string[]) => void; onReject: () => void }) {
  const diff: any[] = s.diff; const [chosen, setChosen] = useState<string[]>(diff.filter((d) => d.kind === "fill").map((d) => d.field)); // conflicts are opt-in
  return <div className="flex flex-wrap items-start gap-3 py-3">
    {ok && <Checkbox className="mt-1" checked={sel} onCheckedChange={onSel} />}
    <div className="min-w-0 flex-1"><div className="font-medium">{s.contactName} {s.evidenceCount > 1 && <span className="text-xs font-normal text-muted-foreground">· {t("{n}× gesehen", { n: s.evidenceCount })}</span>}</div>
      <div className="mt-1 space-y-1">{diff.map((d) => <label key={d.field} className="flex items-center gap-2 text-sm"><Checkbox disabled={!ok} checked={chosen.includes(d.field)} onCheckedChange={(v) => setChosen(v ? [...chosen, d.field] : chosen.filter((x) => x !== d.field))} />
        <span className="w-28 text-muted-foreground">{t(FIELD_LABEL[d.field] ?? d.field)}</span>{d.local && <><span className="text-muted-foreground line-through">{d.local}</span><span>→</span></>}<span className="font-medium">{d.proposed}</span><Chip t={d.kind === "fill" ? "green" : "amber"}>{d.kind === "fill" ? t("neu") : t("abweichend")}</Chip></label>)}</div></div>
    <div className="flex gap-2">{s.files[0] && <a className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-sm text-primary hover:underline" href={pdfUrl(id, s.files[0])} target="_blank" rel="noreferrer"><FileText className="size-4" />{t("Dokument ansehen")}</a>}
      <Btn v="primary" disabled={!ok || busy || !chosen.length} onClick={() => onApprove(chosen)}>{t("Übernehmen")}</Btn><Btn v="danger" disabled={!ok || busy} onClick={onReject}>{t("Ablehnen")}</Btn></div></div>;
}

const REASON: Record<string, [string, string]> = {
  no_contact: ["Kein Kontakt", "Übersprungen — Lieferant in Lexware anlegen, dann erneut ausführen"],
  no_invoice_number: ["Keine Rechnungsnummer", "Übersprungen — Beleg bleibt unverändert, PDF in failed/"],
  locked_bank_transaction: ["Gesperrt (403)", "Übersprungen — Beleg ist mit einer Banktransaktion verknüpft und bleibt unverändert"],
  claude_failed: ["Extraktion fehlgeschlagen", "Claude-Extraktion fehlgeschlagen (Rate-Limit 429 wird automatisch bis zu 3× wiederholt; bei aufgebrauchtem Guthaben bricht sie mit Fehler ab)"],
  payload_failed: ["Aktualisierung nicht erstellt", "Die Beleg-Aktualisierung konnte nicht erstellt werden"],
  put_failed: ["Update fehlgeschlagen", "Das Update in Lexware ist fehlgeschlagen"],
  unexpected_error: ["Unerwarteter Fehler", "Unerwarteter Fehler bei der Verarbeitung"],
  unknown: ["Grund unbekannt", "Grund unbekannt – bitte das Protokoll des letzten Laufs prüfen"],
};
function ReviewQueue({ id, role, items, reload }: { id: string; role?: string; items: any[]; reload: () => void }) {
  const retry = async (file: string) => { try { await api(`/clients/${id}/automation/review/${file}/retry`, { method: "POST" }); toast.success(t("Zur erneuten Verarbeitung vorgemerkt")); setTimeout(reload, 800); } catch (e: any) { toast.error(e.message); } };
  return <>
    <p className="mb-3 text-sm text-muted-foreground">{t("Rechnungen, die die Automatisierung nicht selbst abschließen konnte (Ordner pdf/failed/ sowie Belege ohne Kontakt oder gesperrte Belege). Behoben? „Erneut versuchen“ legt das PDF zurück in den Posteingang.")}</p>
    <Table head={[t("Beleg"), t("Grund"), t("Details"), t("Zuletzt gesehen"), ""]}>{items.map((x) => <TableRow key={x.file}>
      <Td><a className="inline-flex items-center gap-1 font-mono text-xs text-primary underline-offset-4 hover:underline" href={pdfUrl(id, x.file)} target="_blank" rel="noreferrer">{x.voucherId.slice(0, 8)}…<ExternalLink className="size-3" /></a><div className="text-xs text-muted-foreground">{x.folder === "failed" ? t("pdf/failed") : x.folder === "inbox" ? t("pdf/inbox") : t("pdf/processed")}</div></Td>
      <Td><Chip t={x.reason === "locked_bank_transaction" || x.reason === "no_contact" || x.reason === "no_invoice_number" ? "amber" : "red"}>{t(REASON[x.reason]?.[0] ?? REASON.unknown[0])}</Chip></Td>
      <Td className="max-w-md whitespace-normal text-sm">{t(REASON[x.reason]?.[1] ?? REASON.unknown[1])}{x.vendor && <div className="text-muted-foreground">{t("Lieferant: {v}", { v: x.vendor })}</div>}{x.detail && <div className="break-words text-xs text-muted-foreground">{x.detail}</div>}</Td>
      <Td>{x.lastSeenAt ? fmtDateTime(x.lastSeenAt) : fmtDateTime(x.modifiedAt)}</Td>
      <Td>{x.folder === "failed" && <Btn disabled={!can(role, "upload")} onClick={() => retry(x.file)}>{t("Erneut versuchen")}</Btn>}</Td></TableRow>)}</Table></>;
}
