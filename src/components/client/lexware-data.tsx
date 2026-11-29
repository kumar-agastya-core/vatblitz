"use client";
// Read-only mirror of what Lexware holds for the client (contacts, posting categories) + the automation run history with its raw log.
import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { t } from "@/lib/i18n";
import { api, qs, useApi } from "@/lib/client";
import { can } from "@/lib/can";
import { fmtDateTime } from "@/lib/format";
import { Btn, Card, Chip, Empty, ErrorBox, Loading, Modal, Table, Td, TableRow } from "@/components/app-ui";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

export function LexwareData({ id, role }: { id: string; role?: string }) {
  const [kind, setKind] = useState<"contacts" | "categories">("contacts"); const [q, setQ] = useState(""); const [dq, setDq] = useState(""); const [busy, setBusy] = useState(false);
  useEffect(() => { const h = setTimeout(() => setDq(q), 250); return () => clearTimeout(h); }, [q]);
  const { data, loading, error, reload } = useApi<any>(`/clients/${id}/directory${qs({ kind, q: dq })}`);
  const sync = async () => { setBusy(true); try { const r = await api(`/clients/${id}/directory`, { method: "POST", body: { kind } }); toast.success(t("{n} Einträge synchronisiert", { n: r.synced })); reload(); } catch (e: any) { toast.error(e.message); } setBusy(false); };
  return <Card>
    <div className="mb-4 flex flex-wrap items-center gap-3">
      <Tabs value={kind} onValueChange={(v) => { setKind(v as typeof kind); setQ(""); }}><TabsList><TabsTrigger value="contacts">{t("Kontakte")}</TabsTrigger><TabsTrigger value="categories">{t("Kategorien")}</TabsTrigger></TabsList></Tabs>
      <Input className="max-w-xs" placeholder={kind === "contacts" ? t("Suche nach Name, USt-IdNr. oder E-Mail") : t("Suche nach Kategorie oder Gruppe")} value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="ml-auto flex items-center gap-3 text-xs text-muted-foreground">{data?.syncedAt && <span>{t("Stand: {d}", { d: fmtDateTime(data.syncedAt) })}</span>}<Btn disabled={busy || !can(role, "resync")} onClick={sync}><RefreshCw className={`mr-1 inline size-3.5 ${busy ? "animate-spin" : ""}`} />{t("Jetzt synchronisieren")}</Btn></div>
    </div>
    <p className="mb-3 text-sm text-muted-foreground">{kind === "contacts" ? t("Alle Kontakte aus Lexware. Neue Lieferanten und Ergänzungen entstehen über die Freigaben.") : t("Die in Lexware vorhandenen Buchungskategorien. Sie werden dort gepflegt und hier nur angezeigt.")}</p>
    <ErrorBox e={error} />
    {loading && !data ? <Loading /> : !data?.items.length ? <Empty>{kind === "contacts" ? t("Keine Kontakte gefunden") : t("Keine Kategorien gefunden")}</Empty>
      : kind === "contacts" ? <Table head={[t("Name"), t("Rolle"), t("USt-IdNr."), t("Ort"), t("E-Mail")]}>{data.items.map((c: any) => <TableRow key={c.id}><Td>{c.displayName}</Td><Td>{c.roles.map((r: string) => <Chip key={r} t={r === "vendor" ? "blue" : "slate"}>{r === "vendor" ? t("Lieferant") : t("Kunde")}</Chip>)}</Td><Td className="font-mono text-xs">{c.vatId ?? "–"}</Td><Td>{[c.zip, c.city].filter(Boolean).join(" ") || "–"}</Td><Td>{c.email ?? "–"}</Td></TableRow>)}</Table>
      : <Table head={[t("Kategorie"), t("Typ"), t("Gruppe"), t("Aufteilbar"), t("Kontakt nötig")]}>{data.items.map((c: any) => <TableRow key={c.id}><Td>{c.name}</Td><Td><Chip t={c.type === "income" ? "green" : "slate"}>{c.type === "income" ? t("Einnahme") : t("Ausgabe")}</Chip></Td><Td>{c.groupName ?? "–"}</Td><Td>{c.splitAllowed ? t("Ja") : t("Nein")}</Td><Td>{c.contactRequired ? t("Ja") : t("Nein")}</Td></TableRow>)}</Table>}
    {data && <p className="mt-3 text-xs text-muted-foreground">{t("{shown} von {total} angezeigt", { shown: data.items.length, total: data.total })}</p>}
  </Card>;
}

export function RunHistory({ id }: { id: string }) {
  const { data, loading, error } = useApi<any>(`/clients/${id}/automation/runs`); const [log, setLog] = useState<any>(null);
  const open = async (rid: string) => { try { setLog(await api(`/clients/${id}/automation/runs/${rid}`)); } catch (e: any) { toast.error(e.message); } };
  return <Card title={t("Lauf-Verlauf")}>
    <p className="mb-3 text-sm text-muted-foreground">{t("Jeder Lauf der Rechnungsautomatisierung mit den Zahlen des Tools. „Protokoll“ zeigt die komplette Ausgabe – zum Nachvollziehen, wo ein Beleg hängen blieb.")}</p>
    <ErrorBox e={error} />
    {loading ? <Loading /> : !data?.items.length ? <Empty>{t("Noch kein Lauf")}</Empty> : <Table head={[t("Zeitpunkt"), t("Auslöser"), t("Ergebnis"), t("Gebucht"), t("Übersprungen"), t("Fehler"), t("Dauer"), ""]}>{data.items.map((r: any) => <TableRow key={r.id}>
      <Td>{fmtDateTime(r.startedAt)}</Td><Td>{r.trigger === "manual" ? t("Manuell") : t("Automatisch")}</Td>
      <Td>{r.status === "ok" ? <Chip t="green">{t("Erfolgreich")}</Chip> : <Chip t="red">{t("Pipeline-Fehler")}</Chip>}</Td>
      <Td>{r.summary?.open ?? "–"}</Td><Td>{r.summary?.skipped ?? "–"}</Td><Td>{r.summary?.failed ?? "–"}</Td><Td>{Math.round(r.durationMs / 1000)} s</Td>
      <Td><Btn onClick={() => open(r.id)}>{t("Protokoll")}</Btn></Td></TableRow>)}</Table>}
    {log && <Modal title={t("Protokoll")} onClose={() => setLog(null)}>
      {log.reason && <div className="mb-2 break-words rounded-md bg-destructive/10 p-2 text-xs text-destructive">{log.reason}</div>}
      <pre className="max-h-[60vh] overflow-auto whitespace-pre-wrap break-words rounded-md bg-muted p-3 text-xs">{log.log || t("Keine Ausgabe gespeichert")}</pre></Modal>}
  </Card>;
}
