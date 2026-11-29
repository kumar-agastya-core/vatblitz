"use client";
// Activity timeline: composition of Avatar + Card + relative time, grouped by day (no official shadcn block exists).
import { type ReactNode } from "react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Card } from "@/components/ui/card";
import { Chip } from "@/components/app-ui";
import { actionLabel, relTime, targetLabel } from "@/lib/activity-labels";
import { getLang, t } from "@/lib/i18n";
import { fmtDate, fmtDateTime } from "@/lib/format";

const initials = (n?: string | null) => (n ?? "?").split(/\s+/).map((x) => x[0]).slice(0, 2).join("").toUpperCase();
const dayKey = (d: string) => new Date(d).toISOString().slice(0, 10);

export function Timeline({ items, renderTarget, details }: { items: any[]; renderTarget?: (e: any) => ReactNode; details?: (e: any) => ReactNode }) {
  const groups = new Map<string, any[]>(); items.forEach((e) => groups.set(dayKey(e.createdAt), [...(groups.get(dayKey(e.createdAt)) ?? []), e]));
  const today = dayKey(new Date().toISOString()), yest = dayKey(new Date(Date.now() - 864e5).toISOString());
  return <div className="space-y-6">{[...groups.entries()].map(([day, es]) => <section key={day}>
    <h3 className="mb-3 text-xs font-medium uppercase tracking-wide text-muted-foreground">{day === today ? t("Heute") : day === yest ? t("Gestern") : fmtDate(day)}</h3>
    <ol className="relative space-y-3 border-l pl-6">{es.map((e) => <li key={e.id} className="relative">
      <Avatar className="absolute -left-[2.35rem] size-7 border bg-background"><AvatarFallback className="text-[10px]">{initials(e.userName)}</AvatarFallback></Avatar>
      <Card className="gap-1 px-4 py-3"><div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm"><span className="font-medium">{e.userName}</span><Chip>{actionLabel(e.action)}</Chip>
        <span className="text-muted-foreground">{renderTarget ? renderTarget(e) : targetLabel(e.targetRef, e.targetName)}</span><span className="ml-auto text-xs text-muted-foreground" title={fmtDateTime(e.createdAt)}>{relTime(e.createdAt, getLang())}</span></div>
        {details?.(e)}</Card></li>)}</ol></section>)}</div>;
}
