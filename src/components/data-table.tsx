"use client";
// Reusable data table (shadcn "data-table" pattern on @tanstack/react-table):
// sortable headers, search box, faceted multi-select filters, column-visibility toggle, pagination.
import { useState, type ReactNode } from "react";
import { type ColumnDef, type ColumnFiltersState, type SortingState, type VisibilityState, type Row, flexRender, getCoreRowModel, getFacetedRowModel, getFacetedUniqueValues, getFilteredRowModel, getPaginationRowModel, getSortedRowModel, useReactTable } from "@tanstack/react-table";
import { ArrowDown, ArrowUp, ChevronsUpDown, Columns3, ListFilter, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { t } from "@/lib/i18n";

export type Facet = { id: string; title: string; options?: [string, string][] }; // options default to the column's unique values

export const multiFilter = (row: Row<any>, id: string, value: string[]) => !value?.length || value.includes(String(row.getValue(id) ?? ""));

export function SortHeader({ column, title }: { column: any; title: string }) {
  const s = column.getIsSorted();
  return <button className="-ml-2 inline-flex items-center gap-1 rounded px-2 py-1 hover:bg-muted" onClick={() => column.toggleSorting(s === "asc")}>{title}{s === "asc" ? <ArrowUp className="size-3.5" /> : s === "desc" ? <ArrowDown className="size-3.5" /> : <ChevronsUpDown className="size-3.5 opacity-40" />}</button>;
}

function FacetFilter({ column, title, options }: { column: any; title: string; options: [string, string][] }) {
  const sel = new Set<string>((column.getFilterValue() as string[]) ?? []); const counts = column.getFacetedUniqueValues();
  return <DropdownMenu><DropdownMenuTrigger asChild><Button variant="outline" size="sm" className="border-dashed"><ListFilter />{title}{sel.size > 0 && <Badge variant="secondary" className="ml-1 rounded-sm px-1.5">{sel.size}</Badge>}</Button></DropdownMenuTrigger>
    <DropdownMenuContent align="start" className="max-h-72 w-52 overflow-y-auto"><DropdownMenuLabel>{title}</DropdownMenuLabel><DropdownMenuSeparator />
      {options.map(([v, l]) => <DropdownMenuCheckboxItem key={v} checked={sel.has(v)} onSelect={(e) => e.preventDefault()} onCheckedChange={(c) => { c ? sel.add(v) : sel.delete(v); column.setFilterValue(sel.size ? [...sel] : undefined); }}>
        <span className="flex-1">{l}</span><span className="ml-2 text-xs tabular-nums text-muted-foreground">{counts.get(v) ?? 0}</span></DropdownMenuCheckboxItem>)}</DropdownMenuContent></DropdownMenu>;
}

export function DataTable<T>({ columns, data, facets = [], searchPlaceholder, pageSize = 25, initialSort, initialHidden, onRowClick, toolbar, empty, getRowId }: {
  columns: ColumnDef<T, any>[]; data: T[]; facets?: Facet[]; searchPlaceholder?: string; pageSize?: number; initialSort?: SortingState; initialHidden?: VisibilityState;
  onRowClick?: (r: T) => void; toolbar?: ReactNode; empty?: ReactNode; getRowId?: (r: T) => string;
}) {
  const [sorting, setSorting] = useState<SortingState>(initialSort ?? []); const [filters, setFilters] = useState<ColumnFiltersState>([]);
  const [vis, setVis] = useState<VisibilityState>(initialHidden ?? {}); const [q, setQ] = useState("");
  const table = useReactTable({ data, columns, getRowId: getRowId as any, state: { sorting, columnFilters: filters, columnVisibility: vis, globalFilter: q }, onSortingChange: setSorting, onColumnFiltersChange: setFilters, onColumnVisibilityChange: setVis, onGlobalFilterChange: setQ,
    globalFilterFn: (row, _id, v) => { const s = String(v).toLowerCase(); return row.getAllCells().some((c) => { const x = c.getValue(); return (typeof x === "string" || typeof x === "number") && String(x).toLowerCase().includes(s); }); },
    getCoreRowModel: getCoreRowModel(), getSortedRowModel: getSortedRowModel(), getFilteredRowModel: getFilteredRowModel(), getFacetedRowModel: getFacetedRowModel(), getFacetedUniqueValues: getFacetedUniqueValues(), getPaginationRowModel: getPaginationRowModel(), initialState: { pagination: { pageSize } } });
  const rows = table.getRowModel().rows; const active = filters.length > 0 || q !== ""; const { pageIndex } = table.getState().pagination; const total = table.getFilteredRowModel().rows.length;
  return <div className="space-y-3">
    <div className="flex flex-wrap items-center gap-2">
      <Input className="h-8 w-56 bg-card" placeholder={searchPlaceholder ?? t("Suchen…")} value={q} onChange={(e) => setQ(e.target.value)} />
      {facets.map((f) => { const col = table.getColumn(f.id); if (!col) return null; const opts = f.options ?? [...col.getFacetedUniqueValues().keys()].filter((k) => k !== "" && k != null).sort().map((k) => [String(k), String(k)] as [string, string]); return <FacetFilter key={f.id} column={col} title={f.title} options={opts} />; })}
      {active && <Button variant="ghost" size="sm" onClick={() => { setFilters([]); setQ(""); }}>{t("Zurücksetzen")}<X /></Button>}
      <div className="ml-auto flex items-center gap-2">{toolbar}
        <DropdownMenu><DropdownMenuTrigger asChild><Button variant="outline" size="sm"><Columns3 />{t("Spalten")}</Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48"><DropdownMenuLabel>{t("Spalten anzeigen")}</DropdownMenuLabel><DropdownMenuSeparator />
            {table.getAllColumns().filter((c) => c.getCanHide()).map((c) => <DropdownMenuCheckboxItem key={c.id} checked={c.getIsVisible()} onSelect={(e) => e.preventDefault()} onCheckedChange={(v) => c.toggleVisibility(!!v)}>{(c.columnDef.meta as any)?.label ?? c.id}</DropdownMenuCheckboxItem>)}</DropdownMenuContent></DropdownMenu></div>
    </div>
    <div className="overflow-hidden rounded-lg border bg-card"><Table>
      <TableHeader className="bg-muted/50">{table.getHeaderGroups().map((g) => <TableRow key={g.id}>{g.headers.map((h) => <TableHead key={h.id} className="whitespace-nowrap text-muted-foreground">{h.isPlaceholder ? null : flexRender(h.column.columnDef.header, h.getContext())}</TableHead>)}</TableRow>)}</TableHeader>
      <TableBody>{rows.length ? rows.map((r) => <TableRow key={r.id} className={onRowClick ? "cursor-pointer" : undefined} onClick={() => onRowClick?.(r.original)}>{r.getVisibleCells().map((c) => <TableCell key={c.id} className={(c.column.columnDef.meta as any)?.className}>{flexRender(c.column.columnDef.cell, c.getContext())}</TableCell>)}</TableRow>)
        : <TableRow><TableCell colSpan={table.getVisibleLeafColumns().length} className="h-24 text-center text-muted-foreground">{empty ?? t("Keine Ergebnisse")}</TableCell></TableRow>}</TableBody></Table></div>
    <div className="flex items-center justify-between text-sm text-muted-foreground"><span>{t("{n} Einträge", { n: total })}</span>
      <div className="flex items-center gap-2"><span>{t("Seite {p} von {n}", { p: pageIndex + 1, n: Math.max(1, table.getPageCount()) })}</span>
        <Button variant="outline" size="sm" disabled={!table.getCanPreviousPage()} onClick={() => table.previousPage()}>{t("Zurück")}</Button><Button variant="outline" size="sm" disabled={!table.getCanNextPage()} onClick={() => table.nextPage()}>{t("Weiter")}</Button></div></div>
  </div>;
}
