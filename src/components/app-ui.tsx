"use client";
// App-level building blocks, implemented on top of the shadcn/ui components in ./ui.
import Link from "next/link";
import { ReactNode, useState } from "react";
import { ChevronDown, Inbox } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card as ShCard, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuTrigger, DropdownMenuSeparator, DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Select as ShSelect, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table as ShTable, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import { t } from "@/lib/i18n";

export { TableRow, TableCell };

const tone: Record<string, string> = {
  red: "border-transparent bg-destructive/10 text-destructive",
  green: "border-transparent bg-success/10 text-success",
  amber: "border-transparent bg-warning/15 text-warning",
  blue: "border-transparent bg-info/10 text-info",
  slate: "border-transparent bg-secondary text-secondary-foreground",
};
export const Chip = ({ children, t: tn = "slate" }: { children: ReactNode; t?: string }) =>
  <Badge variant="outline" className={cn("font-medium", tone[tn] ?? tone.slate)}>{children}</Badge>;
export const sevTone = (s: string) => (s === "high" ? "red" : s === "medium" ? "amber" : "slate");
export const statusTone = (s: string) => ({ active: "green", connected: "green", done: "green", on_track: "green", onboarding: "blue", upcoming: "blue", needs_attention: "red", error: "red", overdue: "red", needs_reauth: "amber", inactive: "slate" } as Record<string, string>)[s] ?? "slate";

export const Btn = ({ children, onClick, v = "default", disabled, title, type = "button" }: { children: ReactNode; onClick?: () => void; v?: "default" | "primary" | "danger"; disabled?: boolean; title?: string; type?: "button" | "submit" }) =>
  <Button type={type} size="sm" title={title} disabled={disabled} onClick={onClick}
    variant={v === "primary" ? "default" : "outline"}
    className={v === "danger" ? "border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive" : undefined}>{children}</Button>;

export const PageHeader = ({ title, badge, children, sub }: { title: string; badge?: ReactNode; children?: ReactNode; sub?: string }) =>
  <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
    <div><h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">{title}{badge}</h1>{sub && <p className="text-sm text-muted-foreground">{sub}</p>}</div>
    <div className="flex flex-wrap items-center gap-2">{children}</div>
  </div>;

export const Card = ({ title, children, className = "" }: { title?: string; children: ReactNode; className?: string }) =>
  <ShCard className={cn("gap-3 py-4", className)}>
    {title && <CardHeader className="px-4"><CardTitle className="text-base">{title}</CardTitle></CardHeader>}
    <CardContent className="px-4">{children}</CardContent>
  </ShCard>;

export const Metric = ({ label, value, red, href }: { label: string; value: ReactNode; red?: boolean; href?: string }) => {
  const inner = <ShCard className={cn("gap-1 py-4 transition-colors", href && "hover:bg-muted/50", red && "border-destructive/50")}>
    <CardHeader className="px-4 pb-0"><div className="text-sm text-muted-foreground">{label}</div></CardHeader>
    <CardContent className="px-4"><div className={cn("text-3xl font-semibold tabular-nums", red && "text-destructive")}>{value}</div></CardContent></ShCard>;
  return href ? <Link href={href}>{inner}</Link> : inner;
};

export const Empty = ({ children }: { children: ReactNode }) =>
  <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed p-10 text-center text-sm text-muted-foreground"><Inbox className="size-6 opacity-60" />{children}</div>;
export const Loading = () =>
  <div className="space-y-3" role="status" aria-label={t("Lädt…")}><Skeleton className="h-8 w-48" /><Skeleton className="h-24 w-full" /><Skeleton className="h-48 w-full" /></div>;
export const ErrorBox = ({ e }: { e: { message: string } | null }) => e ? <Alert variant="destructive" className="mb-3"><AlertDescription>{e.message}</AlertDescription></Alert> : null;

export function Table({ head, children }: { head: ReactNode[]; children: ReactNode }) {
  return <div className="overflow-hidden rounded-lg border bg-card">
    <ShTable>
      <TableHeader className="bg-muted/50"><TableRow>{head.map((h, i) => <TableHead key={i} className="whitespace-nowrap text-muted-foreground">{h}</TableHead>)}</TableRow></TableHeader>
      <TableBody>{children}</TableBody>
    </ShTable>
  </div>;
}
export const Td = ({ children, className = "" }: { children?: ReactNode; className?: string }) => <TableCell className={className}>{children}</TableCell>;

const NONE = "__none__";
export function Select({ value, onChange, options, placeholder, multi }: { value: string; onChange: (v: string) => void; options: [string, string][]; placeholder: string; multi?: boolean }) {
  if (!multi) return (
    <ShSelect value={value || NONE} onValueChange={(v) => onChange(v === NONE ? "" : v)}>
      <SelectTrigger size="sm" className="min-w-36 bg-card"><SelectValue placeholder={placeholder} /></SelectTrigger>
      <SelectContent><SelectItem value={NONE} className="text-muted-foreground">{placeholder}</SelectItem>{options.map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}</SelectContent>
    </ShSelect>);
  const sel = value ? value.split(",") : [];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild><Button variant="outline" size="sm" className="bg-card font-normal">{placeholder}{sel.length > 0 && <Badge variant="secondary" className="ml-1 rounded-sm px-1.5">{sel.length}</Badge>}<ChevronDown className="opacity-50" /></Button></DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-48">
        {options.map(([v, l]) => <DropdownMenuCheckboxItem key={v} checked={sel.includes(v)} onSelect={(e) => e.preventDefault()}
          onCheckedChange={() => onChange((sel.includes(v) ? sel.filter((x) => x !== v) : [...sel, v]).join(","))}>{l}</DropdownMenuCheckboxItem>)}
        {sel.length > 0 && <><DropdownMenuSeparator /><DropdownMenuItem onSelect={() => onChange("")}>{t("Zurücksetzen")}</DropdownMenuItem></>}
      </DropdownMenuContent>
    </DropdownMenu>);
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return <Dialog open onOpenChange={(o) => !o && onClose()}>
    <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg"><DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription className="sr-only">{title}</DialogDescription></DialogHeader>{children}</DialogContent>
  </Dialog>;
}
export const Field = ({ label, error, children }: { label: string; error?: string; children: ReactNode }) =>
  <label className="mb-4 block space-y-1.5 text-sm"><span className="block font-medium leading-none">{label}</span>{children}{error && <span className="block text-destructive">{error}</span>}</label>;
export const inputCls = "border-input placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-ring/50 flex h-9 w-full min-w-0 rounded-md border bg-transparent px-3 py-1 text-sm shadow-xs outline-none transition-[color,box-shadow] focus-visible:ring-[3px] disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30";

export function Bars({ data, onClick }: { data: { label: string; value: number; color?: string }[]; onClick?: (l: string) => void }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  return <div className="space-y-2">{data.map((d) => <button key={d.label} onClick={() => onClick?.(d.label)} className="group flex w-full items-center gap-3 text-left text-sm">
    <span className="w-28 shrink-0 truncate text-muted-foreground group-hover:text-foreground">{d.label}</span>
    <span className="h-2.5 flex-1 overflow-hidden rounded-full bg-muted"><span className="block h-full rounded-full bg-primary" style={{ width: `${(d.value / max) * 100}%`, background: d.color, minWidth: d.value ? 6 : 0 }} /></span>
    <span className="w-8 text-right tabular-nums">{d.value}</span></button>)}</div>;
}
export const Pager = ({ page, pageSize, total, set }: { page: number; pageSize: number; total: number; set: (p: number) => void }) =>
  <div className="mt-3 flex items-center justify-between text-sm text-muted-foreground"><span>{total} {t("Einträge")}</span>
    <div className="flex items-center gap-2"><Btn disabled={page <= 1} onClick={() => set(page - 1)}>{t("Zurück")}</Btn><span>{t("Seite")} {page} / {Math.max(1, Math.ceil(total / pageSize))}</span><Btn disabled={page * pageSize >= total} onClick={() => set(page + 1)}>{t("Weiter")}</Btn></div></div>;
export { Spinner };
