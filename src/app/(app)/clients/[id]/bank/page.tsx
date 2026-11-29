"use client";
import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Landmark, Plus } from "lucide-react";
import { toast } from "sonner";
import { t } from "@/lib/i18n";
import { api, useApi } from "@/lib/client";
import { can } from "@/lib/can";
import { isLexwareExtensionAvailable, runLexwareExtensionFetch } from "@/lib/lexwareExtension";
import { ageDays, fmtDate, fmtEur } from "@/lib/format";
import { Btn, Card, Chip, Empty, ErrorBox, Field, Loading, Modal, PageHeader, Pager, Table, Td, TableRow, statusTone } from "@/components/app-ui";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Input } from "@/components/ui/input";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { useClient } from "@/components/client/ctx";

function Inner() {
  const { id, role } = useClient(); const sp = useSearchParams(); const [tab, setTab] = useState(sp.get("tab") ?? "feed");
  return <>
    <PageHeader title={t("Bank & Abgleich")} sub={t("Tatsächlicher Kontostand und Darlehen – erstmals bei uns geführt, Lexware bietet dafür keine API")} />
    <Tabs value={tab} onValueChange={setTab}><TabsList className="mb-4"><TabsTrigger value="feed">{t("Bankfeed")}</TabsTrigger><TabsTrigger value="unmatched">{t("Nicht zugeordnet")}</TabsTrigger><TabsTrigger value="loans">{t("Darlehen")}</TabsTrigger></TabsList>
      <TabsContent value="feed"><Feed id={id} role={role} /></TabsContent><TabsContent value="unmatched"><Unmatched id={id} role={role} /></TabsContent><TabsContent value="loans"><Loans id={id} role={role} /></TabsContent></Tabs>
  </>;
}

// Prefers the companion Chrome extension (runs entirely in the user's own
// browser, with their own Lexware session -- see chrome-extension/README.md).
// Falls back to the server-side job (scripts/lexware/browser.ts, needs a
// dedicated debug-port Chrome running on the same machine as the server)
// when the extension isn't installed or doesn't answer.
function useLexwareFetch(id: string, role: string | undefined, onDone: () => void) {
  const [status, setStatus] = useState<"idle" | "running" | "failed">("idle");

  const lastMonth = () => {
    const now = new Date(); const last = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
    return `${last.getUTCFullYear()}-${String(last.getUTCMonth() + 1).padStart(2, "0")}`;
  };

  const pollServerJob = async () => {
    try {
      const r = await api<any>(`/clients/${id}/integrations/lexware/export-sync`);
      if (r.status === "queued" || r.status === "running") { setTimeout(pollServerJob, 3000); return; }
      if (r.status === "failed") { setStatus("failed"); toast.error(r.lastError ?? t("Export fehlgeschlagen")); return; }
      setStatus("idle"); toast.success(t("Lexware-Daten aktualisiert")); onDone();
    } catch (e: any) { setStatus("failed"); toast.error(e.message); }
  };

  const fetchNow = async (opts?: { silent?: boolean }) => {
    if (!can(role, "resync")) return;
    setStatus("running");
    const month = lastMonth();
    if (await isLexwareExtensionAvailable()) {
      try {
        await runLexwareExtensionFetch({ clientId: id, month });
        setStatus("idle"); if (!opts?.silent) toast.success(t("Lexware-Daten aktualisiert")); onDone();
      } catch (e: any) { setStatus("failed"); if (!opts?.silent) toast.error(e.message); }
      return;
    }
    try {
      await api(`/clients/${id}/integrations/lexware/export-sync`, { method: "POST", body: { month } });
      if (!opts?.silent) toast.info(t("Lexware-Export gestartet – das dauert 1–2 Minuten"));
      setTimeout(pollServerJob, 2000);
    } catch (e: any) { setStatus("failed"); if (!opts?.silent) toast.error(e.message); }
  };

  return { status, fetchNow };
}

function LexwareFetchButton({ status, onClick }: { status: "idle" | "running" | "failed"; onClick: () => void }) {
  const busy = status === "running";
  return <Btn disabled={busy} onClick={onClick}>{busy ? t("Wird abgerufen…") : t("Von Lexware abrufen")}</Btn>;
}

function Feed({ id, role }: { id: string; role?: string }) {
  const accs = useApi<any[]>(`/clients/${id}/bank-accounts`); const [page, setPage] = useState(1); const tx = useApi<any>(`/clients/${id}/bank-accounts/all/transactions?page=${page}&pageSize=25`);
  const connect = async () => { try { await api(`/clients/${id}/bank-accounts`, { method: "POST" }); toast.success(t("Konto verbunden")); accs.reload(); tx.reload(); } catch (e: any) { toast.error(e.message); } };
  const reloadAll = () => { accs.reload(); tx.reload(); };
  const lex = useLexwareFetch(id, role, reloadAll);
  const autoTriggered = useRef(false);
  useEffect(() => {
    if (autoTriggered.current || accs.loading || !accs.data) return;
    autoTriggered.current = true;
    const acc = accs.data[0];
    const staleMs = 10 * 24 * 60 * 60 * 1000; // monthly-ish cadence is enough -- avoid re-triggering a real Lexware export on every page visit
    const isStale = !acc?.lastSyncedAt || Date.now() - new Date(acc.lastSyncedAt).getTime() > staleMs;
    if (isStale) void lex.fetchNow({ silent: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accs.loading, accs.data]);
  if (accs.loading) return <Loading />; if (accs.error) return <ErrorBox e={accs.error} />;
  if (!accs.data?.length) return <div className="rounded-lg border border-dashed p-10 text-center"><Landmark className="mx-auto mb-2 size-8 text-muted-foreground" /><p className="mb-3 text-muted-foreground">{t("Noch kein Bankkonto verbunden")}</p>{can(role, "bankConnect") ? <Btn v="primary" onClick={connect}>{t("Konto verbinden")}</Btn> : <p className="text-xs text-muted-foreground">{t("Nur Admin kann ein Konto verbinden")}</p>}</div>;
  return <>
    <div className="mb-3 flex justify-end">{can(role, "resync") && <LexwareFetchButton status={lex.status} onClick={() => lex.fetchNow()} />}</div>
    <div className="mb-4 grid gap-3 sm:grid-cols-2">{accs.data.map((a) => <Card key={a.id}><div className="flex items-center justify-between"><div><div className="font-medium">{a.displayName}</div><div className="text-sm text-muted-foreground">{a.ibanMasked} · {a.provider}</div></div><Chip t={statusTone(a.status)}>{a.status}</Chip></div><div className="mt-2 text-2xl font-semibold tabular-nums">{fmtEur(Number(a.currentBalance))}</div><div className="text-xs text-muted-foreground">{t("Zuletzt synchronisiert: {d}", { d: fmtDate(a.lastSyncedAt) })}</div></Card>)}</div>
    {tx.loading || !tx.data ? <Loading /> : tx.data.items.length === 0 ? <Empty>{t("Keine Bankbuchungen")}</Empty> : <><Table head={[t("Datum"), t("Beschreibung"), t("Betrag"), t("Zuordnung")]}>{tx.data.items.map((x: any) => <TableRow key={x.id}><Td>{fmtDate(x.bookingDate)}</Td><Td>{x.description}</Td><Td className={Number(x.amount) < 0 ? "text-destructive" : ""}>{fmtEur(Number(x.amount))}</Td><Td>{x.matchStatus === "matched" ? <Chip t="green">{x.matchedBatch ? `${x.matchedBatch.plugin} ${x.matchedBatch.externalSettlementId}` : (x.matchedVoucher?.voucherNumber ?? t("Zugeordnet"))}</Chip> : <Chip t="amber">{t("Nicht zugeordnet")}</Chip>}</Td></TableRow>)}</Table><Pager page={page} pageSize={25} total={tx.data.total} set={setPage} /></>}
  </>;
}

function Unmatched({ id, role }: { id: string; role?: string }) {
  const [page, setPage] = useState(1); const { data, loading, error, reload } = useApi<any>(`/clients/${id}/bank-accounts/all/transactions?matchStatus=unmatched&page=${page}&pageSize=25`); const [sel, setSel] = useState<any>(null);
  const cand = useApi<{ vouchers: any[]; batches: any[] }>(sel ? `/clients/${id}/bank-transactions/${sel.id}/candidates` : null); const [confirm, setConfirm] = useState<{ voucherId?: string; batchId?: string; diff: number } | null>(null);
  const match = async (target: { voucherId?: string; batchId?: string }, force = false) => { try { await api(`/clients/${id}/bank-transactions/${sel.id}/match`, { method: "PATCH", body: { ...target, force } }); toast.success(t("Zugeordnet")); setSel(null); setConfirm(null); reload(); } catch (e: any) { if (e.status === 409 && e.body?.details?.requiresConfirmation) setConfirm({ ...target, diff: e.body.details.diff }); else toast.error(e.message); } };
  if (loading) return <Loading />; if (error) return <ErrorBox e={error} />;
  if (!data.items.length) return <Empty>{t("Alle Bankbuchungen sind zugeordnet")}</Empty>;
  return <>
    <Table head={[t("Datum"), t("Alter"), t("Beschreibung"), t("Betrag"), ""]}>{data.items.map((x: any) => <TableRow key={x.id}><Td>{fmtDate(x.bookingDate)}</Td><Td>{ageDays(x.bookingDate)} {t("Tage")}</Td><Td>{x.description}</Td><Td>{fmtEur(Number(x.amount))}</Td><Td><Btn disabled={!can(role, "bankMatch")} onClick={() => setSel(x)}>{t("Zuordnen")}</Btn></Td></TableRow>)}</Table>
    <Pager page={page} pageSize={25} total={data.total} set={setPage} />
    {sel && <Modal title={t("Bankbuchung zuordnen")} onClose={() => { setSel(null); setConfirm(null); }}>
      <p className="mb-3 text-sm">{sel.description} · <b>{fmtEur(Number(sel.amount))}</b> · {fmtDate(sel.bookingDate)}</p>
      {confirm && <Alert variant="destructive" className="mb-3"><AlertDescription><div>{t("Betrag weicht um {d} € ab. Trotzdem zuordnen?", { d: confirm.diff })}</div><div className="mt-2"><Btn v="danger" onClick={() => match({ voucherId: confirm.voucherId, batchId: confirm.batchId }, true)}>{t("Trotzdem zuordnen")}</Btn></div></AlertDescription></Alert>}
      <div className="mb-2 text-sm font-medium">{t("Vorschläge")}</div>
      {cand.loading ? <Loading /> : !cand.data?.vouchers.length && !cand.data?.batches.length ? <p className="text-sm text-muted-foreground">{t("Keine passenden Belege gefunden")}</p> : <div className="space-y-2">{(cand.data?.batches ?? []).map((b) => <div key={b.batchId} className="flex items-center justify-between rounded-md border border-primary/40 p-2 text-sm"><div><div>{b.plugin} · <span className="font-mono text-xs">{b.externalSettlementId}</span></div><div className="text-xs text-muted-foreground">{t("Sammelabrechnung (alle Belege dieser Abrechnung)")} · {fmtEur(b.totalNetAmount)}{b.diff > 0 && ` (Δ ${b.diff.toFixed(2)} €)`}</div></div><Btn onClick={() => match({ batchId: b.batchId })}>{t("Zuordnen")}</Btn></div>)}{(cand.data?.vouchers ?? []).map((c) => <div key={c.voucherId} className="flex items-center justify-between rounded-md border p-2 text-sm"><div><div>{c.voucherNumber} · {c.contactName}</div><div className="text-xs text-muted-foreground">{fmtDate(c.voucherDate)} · {fmtEur(c.totalAmount)}{c.diff > 0 && ` (Δ ${c.diff.toFixed(2)} €)`}</div></div><Btn onClick={() => match(c.voucherId)}>{t("Zuordnen")}</Btn></div>)}</div>}
    </Modal>}
  </>;
}

function Loans({ id, role }: { id: string; role?: string }) {
  const loans = useApi<any[]>(`/clients/${id}/loans`); const [add, setAdd] = useState(false); const [sched, setSched] = useState<any>(null); const rows = useApi<any[]>(sched ? `/clients/${id}/loans/${sched.id}/schedule` : null);
  const [f, setF] = useState({ lenderName: "", originalAmount: "", interestRate: "", startDate: "", termMonths: "60", nextPaymentDate: "" }); const [err, setErr] = useState<Record<string, string>>({});
  const save = async () => { try { await api(`/clients/${id}/loans`, { method: "POST", body: { lenderName: f.lenderName, originalAmount: Number(f.originalAmount), interestRate: Number(f.interestRate), startDate: f.startDate, termMonths: Number(f.termMonths), nextPaymentDate: f.nextPaymentDate || null } }); setAdd(false); setErr({}); loans.reload(); toast.success(t("Darlehen gespeichert")); } catch (e: any) { const fe = e.body?.details?.fieldErrors ?? e.body?.fieldErrors ?? {}; setErr(Object.fromEntries(Object.entries(fe).map(([k, v]: any) => [k, v[0]]))); if (!Object.keys(fe).length) toast.error(e.message); } };
  if (loans.loading) return <Loading />; if (loans.error) return <ErrorBox e={loans.error} />;
  return <>
    <div className="mb-3 flex justify-end">{can(role, "loan") && <Btn v="primary" onClick={() => setAdd(true)}><Plus className="size-4" />{t("Darlehen hinzufügen")}</Btn>}</div>
    {!loans.data?.length ? <Empty>{t("Keine Darlehen erfasst")}</Empty> : <div className="grid gap-3 sm:grid-cols-2">{loans.data.map((l) => <Card key={l.id}><div className="flex justify-between"><div className="font-medium">{l.lenderName}</div><Chip t={l.status === "active" ? "green" : "slate"}>{l.status === "active" ? t("Aktiv") : t("Getilgt")}</Chip></div>
      <dl className="mt-2 grid grid-cols-2 gap-1 text-sm"><dt className="text-muted-foreground">{t("Ursprungsbetrag")}</dt><dd>{fmtEur(Number(l.originalAmount))}</dd><dt className="text-muted-foreground">{t("Restschuld")}</dt><dd>{fmtEur(Number(l.currentBalance))}</dd><dt className="text-muted-foreground">{t("Zinssatz")}</dt><dd>{Number(l.interestRate)} %</dd><dt className="text-muted-foreground">{t("Nächste Rate")}</dt><dd>{fmtDate(l.nextPaymentDate)}</dd></dl><div className="mt-3"><Btn onClick={() => setSched(l)}>{t("Tilgungsplan")}</Btn></div></Card>)}</div>}
    {add && <Modal title={t("Darlehen hinzufügen")} onClose={() => setAdd(false)}>
      <Field label={t("Kreditgeber")} error={err.lenderName}><Input value={f.lenderName} onChange={(e) => setF({ ...f, lenderName: e.target.value })} /></Field>
      <div className="grid grid-cols-2 gap-3"><Field label={t("Ursprungsbetrag (EUR)")} error={err.originalAmount}><Input type="number" value={f.originalAmount} onChange={(e) => setF({ ...f, originalAmount: e.target.value })} /></Field><Field label={t("Zinssatz %")} error={err.interestRate}><Input type="number" step="0.01" value={f.interestRate} onChange={(e) => setF({ ...f, interestRate: e.target.value })} /></Field>
        <Field label={t("Startdatum")} error={err.startDate}><Input type="date" value={f.startDate} onChange={(e) => setF({ ...f, startDate: e.target.value })} /></Field><Field label={t("Laufzeit (Monate)")} error={err.termMonths}><Input type="number" value={f.termMonths} onChange={(e) => setF({ ...f, termMonths: e.target.value })} /></Field></div>
      <Field label={t("Nächste Zahlung (heute oder später)")} error={err.nextPaymentDate}><Input type="date" value={f.nextPaymentDate} onChange={(e) => setF({ ...f, nextPaymentDate: e.target.value })} /></Field><Btn v="primary" onClick={save}>{t("Speichern")}</Btn></Modal>}
    {sched && <Modal title={`${t("Tilgungsplan")} – ${sched.lenderName}`} onClose={() => setSched(null)}>{rows.loading ? <Loading /> : <div className="max-h-96 overflow-y-auto"><Table head={[t("Fällig"), t("Tilgung"), t("Zinsen"), t("Status")]}>{(rows.data ?? []).map((r) => <TableRow key={r.id}><Td>{fmtDate(r.dueDate)}</Td><Td>{fmtEur(Number(r.principalAmount))}</Td><Td>{fmtEur(Number(r.interestAmount))}</Td><Td><Chip t={r.status === "paid" ? "green" : "blue"}>{r.status === "paid" ? t("Bezahlt") : t("Geplant")}</Chip></Td></TableRow>)}</Table></div>}</Modal>}
  </>;
}
export default function Page() { return <Suspense fallback={<Loading />}><Inner /></Suspense>; }
