"use client";
// shadcn `calendar-31` layout (Calendar on the left, the selected day's event list below/next to it), bound to deadlines.
// Shared by the firm-wide Deadlines page and the client Deadlines page. A dot marks every day that has a deadline
// (red when one of them is overdue); selecting a day lists that day's deadlines.
import { useMemo, useState } from "react";
import { de, enUS } from "react-day-picker/locale";
import { Check } from "lucide-react";
import { t, getLang } from "@/lib/i18n";
import { L } from "@/lib/labels";
import { fmtDate } from "@/lib/format";
import { Calendar } from "@/components/ui/calendar";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Chip, statusTone } from "@/components/app-ui";
import { cn } from "@/lib/utils";

export interface CalendarDeadline { id: string; type: string; status: string; dueDate: string; clientId?: string; client?: { name: string } }

const iso = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const parse = (k: string) => { const [y, m, d] = k.split("-").map(Number); return new Date(y, m - 1, d); };
const BAR: Record<string, string> = { ust_voranmeldung: "after:bg-chart-1", gewerbesteuer_vorauszahlung: "after:bg-chart-2", annual_filing: "after:bg-chart-3", loan_payment: "after:bg-chart-4", period_close: "after:bg-chart-5" }; // colour per deadline `type`
const DOT = "relative after:absolute after:bottom-1 after:left-1/2 after:size-1 after:-translate-x-1/2 after:rounded-full";

export function DeadlineCalendar({ items, month, onMonthChange, onDone, onOpen, showClient = true, className }: {
  items: CalendarDeadline[]; month: Date; onMonthChange: (d: Date) => void;
  onDone?: (d: CalendarDeadline) => void; onOpen?: (d: CalendarDeadline) => void; showClient?: boolean; className?: string;
}) {
  const [day, setDay] = useState<Date | undefined>(new Date());
  const byDay = useMemo(() => { const m = new Map<string, CalendarDeadline[]>(); items.forEach((d) => { const k = d.dueDate.slice(0, 10); m.set(k, [...(m.get(k) ?? []), d]); }); return m; }, [items]);
  const keys = [...byDay.keys()];
  const overdue = keys.filter((k) => byDay.get(k)!.some((d) => d.status === "overdue")).map(parse);
  const normal = keys.filter((k) => !byDay.get(k)!.some((d) => d.status === "overdue")).map(parse);
  const sel = day ? byDay.get(iso(day)) ?? [] : [];
  return (
    <Card className={cn("w-fit max-w-full gap-0 py-4", className)}>
      <CardContent className="px-4">
        <Calendar mode="single" weekStartsOn={1} locale={getLang() === "de" ? de : enUS} month={month} onMonthChange={onMonthChange} selected={day} onSelect={setDay} showOutsideDays={false}
          className="bg-transparent p-0 [--cell-size:--spacing(11)]" modifiers={{ due: normal, overdue }} modifiersClassNames={{ due: `${DOT} after:bg-foreground`, overdue: `${DOT} after:bg-destructive` }} />
      </CardContent>
      <CardFooter className="flex min-w-80 flex-col items-stretch gap-3 border-t px-4 pb-0 pt-4">
        <CardHeader className="gap-0.5 px-1 py-0"><CardTitle className="text-sm">{day ? fmtDate(iso(day)) : t("Tag wählen")}</CardTitle>
          <CardDescription>{sel.length ? t("{n} Fristen", { n: sel.length }) : t("Keine Fristen an diesem Tag")}</CardDescription></CardHeader>
        <div className="flex flex-col gap-2">
          {sel.map((d) => (
            <div key={d.id} className={cn("relative flex items-center justify-between gap-3 rounded-md bg-muted p-2 pl-6 text-sm after:absolute after:inset-y-2 after:left-2 after:w-1 after:rounded-full", BAR[d.type] ?? "after:bg-primary/70")}>
              <button className="min-w-0 text-left" onClick={() => onOpen?.(d)} disabled={!onOpen}>
                <div className="truncate font-medium">{showClient && d.client ? d.client.name : (L.deadline as any)[d.type]}</div>
                <div className="truncate text-xs text-muted-foreground">{showClient ? (L.deadline as any)[d.type] : fmtDate(d.dueDate)}</div>
              </button>
              <div className="flex shrink-0 items-center gap-1.5">
                <Chip t={statusTone(d.status)}>{(L.deadlineStatus as any)[d.status]}</Chip>
                {onDone && d.status !== "done" && <Button variant="ghost" size="icon" className="size-7" title={t("Erledigt")} onClick={() => onDone(d)}><Check /><span className="sr-only">{t("Erledigt")}</span></Button>}
              </div>
            </div>
          ))}
        </div>
      </CardFooter>
    </Card>
  );
}
