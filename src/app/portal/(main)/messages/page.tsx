"use client";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Check, CheckCheck, Paperclip } from "lucide-react";
import { t } from "@/lib/i18n";
import { fmtDateTime } from "@/lib/format";
import { papi, usePApi } from "@/lib/portal/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { PageHeader } from "@/components/app-ui";

export default function Messages() {
  const { data, loading, reload } = usePApi<any>("/messages"); const [body, setBody] = useState(""); const [busy, setBusy] = useState(false); const end = useRef<HTMLDivElement>(null); const [file, setFile] = useState<File | null>(null); const pick = useRef<HTMLInputElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [data?.items.length]);
  const send = async () => { setBusy(true); try { if (file) { const fd = new FormData(); fd.append("body", body); fd.append("file", file); await papi("/messages", { method: "POST", body: fd }); } else await papi("/messages", { method: "POST", body: { body } }); setBody(""); setFile(null); reload(); } catch (e: any) { toast.error(e.message); } setBusy(false); };
  return <div className="grid gap-4"><PageHeader title={t("Nachrichten")} />
    <Card><CardContent className="grid gap-3 pt-6">
      {loading || !data ? <Skeleton className="h-32" /> : <div className="grid max-h-[55vh] gap-3 overflow-y-auto">{data.items.map((m: any) => <div key={m.id} className={`flex flex-col ${m.authorType === "client" ? "items-end" : "items-start"}`}>
        <div className={`max-w-[85%] whitespace-pre-wrap rounded-2xl px-4 py-2 text-sm ${m.authorType === "client" ? "bg-primary text-primary-foreground" : "bg-muted"}`}>{m.body}{m.attachmentName && <a href={`/api/portal/messages/${m.id}/file`} target="_blank" className="mt-1 flex items-center gap-1 underline"><Paperclip className="size-3" />{m.attachmentName}</a>}</div>
        <div className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">{m.authorType === "firm" && `${m.authorName}, `}{fmtDateTime(m.createdAt)}{m.authorType === "client" && (m.readAt ? <><CheckCheck className="size-3" />{t("gesehen")}</> : <Check className="size-3" />)}</div></div>)}<div ref={end} /></div>}
      <form className="grid gap-2" onSubmit={(e) => { e.preventDefault(); send(); }}><Textarea value={body} onChange={(e) => setBody(e.target.value)} placeholder={t("Nachricht an Ihren Buchhalter …")} maxLength={2000} rows={3} />
        <div className="flex items-center justify-end gap-2">{file && <span className="text-xs text-muted-foreground">{file.name}</span>}<input ref={pick} type="file" accept="application/pdf,image/jpeg,image/png" hidden onChange={(e) => { setFile(e.target.files?.[0] ?? null); e.target.value = ""; }} />
          <Button type="button" variant="outline" size="icon" aria-label={t("Datei anhängen")} onClick={() => pick.current?.click()}><Paperclip /></Button><Button type="submit" disabled={busy || (!body.trim() && !file)}>{t("Senden")}</Button></div></form></CardContent></Card>
  </div>;
}
