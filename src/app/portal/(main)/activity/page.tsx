"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { FileUp, MessageSquare, MessageSquareReply, Landmark, FileText, UserCheck } from "lucide-react";
import { t } from "@/lib/i18n";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { papi } from "@/lib/portal/client";
import { Card, CardContent } from "@/components/ui/card";
import { Empty, PageHeader } from "@/components/app-ui";

const ICON: Record<string, any> = { document_uploaded: FileUp, exception_answered: MessageSquareReply, message_sent: MessageSquare, bank_synced: Landmark, report_published: FileText, portal_activated: UserCheck };
// Structured events (type + payload) rendered as sentences - the same rows are the agent's memory feed later.
const sentence = (e: any) => {
  const p = e.payload ?? {};
  switch (e.type) {
    case "document_uploaded": return t("Beleg hochgeladen: {f}", { f: p.fileName ?? "" });
    case "exception_answered": return t("Frage beantwortet: „{a}“", { a: p.answer ?? "" });
    case "message_sent": return p.by === "firm" ? t("Nachricht von Ihrem Buchhalter") : t("Nachricht gesendet");
    case "bank_synced": return t("Bank aktualisiert");
    case "report_published": return t("Bericht veröffentlicht");
    case "portal_activated": return t("Portalzugang aktiviert");
    default: return e.type;
  }
};
export default function Activity() {
  const [items, setItems] = useState<any[]>([]); const [next, setNext] = useState<string | null>(null); const [loaded, setLoaded] = useState(false); const busy = useRef(false); const sentinel = useRef<HTMLDivElement>(null);
  const more = useCallback(async (before?: string | null) => { if (busy.current) return; busy.current = true; try { const r = await papi<any>(`/activity${before ? `?before=${encodeURIComponent(before)}` : ""}`); setItems((x) => [...x, ...r.items]); setNext(r.next); } finally { busy.current = false; setLoaded(true); } }, []);
  useEffect(() => { more(null); }, [more]);
  useEffect(() => { const el = sentinel.current; if (!el || !next) return; const o = new IntersectionObserver((en) => { if (en[0].isIntersecting) more(next); }); o.observe(el); return () => o.disconnect(); }, [next, more]);
  const days: [string, any[]][] = []; for (const e of items) { const d = fmtDate(e.at); const last = days[days.length - 1]; if (last?.[0] === d) last[1].push(e); else days.push([d, [e]]); }
  return <div className="grid gap-4"><PageHeader title={t("Verlauf")} />
    {loaded && items.length === 0 && <Empty>{t("Noch nichts passiert – hier erscheint alles, was in Ihrer Buchhaltung geschieht.")}</Empty>}
    {days.map(([d, list]) => <div key={d}><div className="mb-2 text-sm font-medium text-muted-foreground">{d}</div><Card><CardContent className="divide-y pt-2">{list.map((e) => { const I = ICON[e.type] ?? FileText; return <div key={e.id} className="flex items-center gap-3 py-3 text-sm"><I className="size-4 shrink-0 text-muted-foreground" /><span className="flex-1">{sentence(e)}</span><span className="text-xs text-muted-foreground">{fmtDateTime(e.at).split(" ").pop()}</span></div>; })}</CardContent></Card></div>)}
    <div ref={sentinel} className="h-4" /></div>;
}
