"use client";
import { useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { FileText, PartyPopper } from "lucide-react";
import { t, trDesc } from "@/lib/i18n";
import { fmtDateTime } from "@/lib/format";
import { papi, usePApi } from "@/lib/portal/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/app-ui";

function Thumb({ id }: { id?: string }) {
  const [big, setBig] = useState(false); const [bad, setBad] = useState(false);
  if (!id) return <div className="flex size-20 shrink-0 items-center justify-center rounded-md border bg-muted text-muted-foreground"><FileText className="size-6" /></div>;
  return <>
    <button type="button" onClick={() => setBig(true)} className="size-20 shrink-0 overflow-hidden rounded-md border bg-muted" aria-label={t("Beleg vergrößern")}>
      {bad ? <FileText className="m-auto size-6 text-muted-foreground" /> : <img src={`/api/portal/documents/${id}/file`} alt="" className="size-full object-cover" onError={() => setBad(true)} />}</button>
    {big && <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4" onClick={() => setBig(false)}>{bad ? <Link href={`/api/portal/documents/${id}/file`} target="_blank" className="rounded bg-background p-4">{t("Beleg öffnen")}</Link> : <img src={`/api/portal/documents/${id}/file`} alt="" className="max-h-full max-w-full rounded-md bg-white" />}</div>}</>;
}

export default function NeedsInput() {
  const { data: c, loading, reload } = usePApi<any>("/context"); const [text, setText] = useState<Record<string, string>>({}); const [busy, setBusy] = useState("");
  if (loading || !c) return <Skeleton className="h-40" />;
  const open = c.openExceptions as any[]; const done = c.answeredWaiting as any[]; const total = open.length + done.length;
  const submit = async (id: string) => { setBusy(id); try { await papi(`/needs-input/${id}/answer`, { method: "POST", body: { text: text[id] ?? "" } }); toast.success(t("Danke – Ihre Antwort ist angekommen")); reload(); } catch (e: any) { toast.error(e.message); } setBusy(""); };
  return <div className="grid gap-4">
    <PageHeader title={t("Ihre Eingabe")} sub={total > 0 ? t("{a} von {b} beantwortet", { a: done.length, b: total }) : undefined} />
    {total > 0 && <Progress value={(done.length / total) * 100} className="max-w-xs" />}
    {open.length === 0 && <Card><CardContent className="flex flex-col items-center gap-2 py-10 text-center"><PartyPopper className="size-8 text-muted-foreground" /><div className="font-medium">{t("Gerade braucht nichts Ihre Eingabe")}</div><p className="text-sm text-muted-foreground">{t("Wenn Ihr Buchhalter eine Frage hat, erscheint sie hier.")}</p></CardContent></Card>}
    {open.map((q) => <Card key={q.id}><CardContent className="flex flex-col gap-4 pt-6 sm:flex-row"><Thumb id={q.documentId} />
      <form className="grid flex-1 gap-3" onSubmit={(e) => { e.preventDefault(); submit(q.id); }}>
        <label htmlFor={`a-${q.id}`} className="font-medium">{trDesc(q.clientQuestion)}</label>
        <div className="flex gap-2"><Input id={`a-${q.id}`} value={text[q.id] ?? ""} onChange={(e) => setText({ ...text, [q.id]: e.target.value })} placeholder={t("Ihre Antwort")} maxLength={500} /><Button type="submit" disabled={busy === q.id || !(text[q.id] ?? "").trim()}>{t("Senden")}</Button></div></form></CardContent></Card>)}
    {done.length > 0 && <Card><CardHeader><CardTitle className="text-base">{t("Beantwortet – wartet auf Ihren Buchhalter")}</CardTitle></CardHeader><CardContent className="grid gap-3">
      {done.map((q) => <div key={q.id} className="text-sm"><div className="text-muted-foreground">{trDesc(q.clientQuestion)}</div><div>{q.answer} <span className="text-xs text-muted-foreground">{fmtDateTime(q.answeredAt)}</span></div></div>)}</CardContent></Card>}
  </div>;
}
