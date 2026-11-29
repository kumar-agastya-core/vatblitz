"use client";
import { useRef, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { Camera, FileText, Upload } from "lucide-react";
import { t } from "@/lib/i18n";
import { fmtDateTime } from "@/lib/format";
import { papi, usePApi } from "@/lib/portal/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Chip, Empty, PageHeader } from "@/components/app-ui";

const STATUS: Record<string, [string, string]> = { processing: ["In Bearbeitung", "blue"], booked: ["Verbucht", "green"], needs_input: ["Ihre Eingabe nötig", "amber"], flagged: ["Rückfrage des Buchhalters", "red"] };

export default function Documents() {
  const { data, loading, reload } = usePApi<any>("/documents"); const [over, setOver] = useState(false); const [busy, setBusy] = useState(false); const pick = useRef<HTMLInputElement>(null); const cam = useRef<HTMLInputElement>(null);
  const send = async (files: FileList | File[]) => {
    setBusy(true);
    for (const f of Array.from(files)) { try { const fd = new FormData(); fd.append("file", f); await papi("/documents", { method: "POST", body: fd }); toast.success(t("{f} hochgeladen", { f: f.name })); } catch (e: any) { toast.error(`${f.name}: ${e.message}`); } }
    setBusy(false); reload();
  };
  return <div className="grid gap-4">
    <PageHeader title={t("Belege")} />
    <Card><CardContent className="pt-6">
      <div onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); if (e.dataTransfer.files.length) send(e.dataTransfer.files); }}
        className={`flex flex-col items-center gap-3 rounded-lg border-2 border-dashed p-8 text-center ${over ? "border-primary bg-muted" : ""}`}>
        <Upload className="size-7 text-muted-foreground" /><div className="font-medium">{t("Belege hierher ziehen oder auswählen")}</div><p className="text-sm text-muted-foreground">{t("PDF, JPG oder PNG, höchstens 5 MB pro Datei")}</p>
        <div className="flex flex-wrap justify-center gap-2"><Button disabled={busy} onClick={() => pick.current?.click()}><Upload />{t("Datei auswählen")}</Button><Button variant="outline" disabled={busy} onClick={() => cam.current?.click()}><Camera />{t("Foto aufnehmen")}</Button></div>
        <input ref={pick} type="file" multiple accept="application/pdf,image/jpeg,image/png" hidden onChange={(e) => { if (e.target.files?.length) send(e.target.files); e.target.value = ""; }} />
        <input ref={cam} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { if (e.target.files?.length) send(e.target.files); e.target.value = ""; }} /></div></CardContent></Card>
    {loading || !data ? <Skeleton className="h-32" /> : data.items.length === 0 ? <Empty>{t("Noch keine Belege hochgeladen")}</Empty>
      : <Card><CardContent className="divide-y pt-2">{data.items.map((d: any) => <div key={d.id} className="flex items-center gap-3 py-3">
        <div className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded border bg-muted">{d.isImage ? <img src={`/api/portal/documents/${d.id}/file`} alt="" className="size-full object-cover" /> : <FileText className="size-5 text-muted-foreground" />}</div>
        <div className="min-w-0 flex-1"><div className="truncate text-sm font-medium">{d.fileName}</div><div className="text-xs text-muted-foreground">{fmtDateTime(d.createdAt)}</div></div>
        {d.status === "needs_input" ? <Link href="/portal/needs-input"><Chip t={STATUS[d.status][1]}>{t(STATUS[d.status][0])}</Chip></Link> : <Chip t={STATUS[d.status][1]}>{t(STATUS[d.status][0])}</Chip>}</div>)}</CardContent></Card>}
  </div>;
}
