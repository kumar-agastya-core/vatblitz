"use client";
import Link from "next/link";
import { LogoTile } from "@/components/Logo";
import { usePathname, useRouter } from "next/navigation";
import { ReactNode, useEffect, useState } from "react";
import { useTheme } from "next-themes";
import { Bell, Building2, CalendarClock, ChevronsUpDown, ClipboardList, FileText, Gauge, LayoutDashboard, ListChecks, LogOut, Moon, Plug, Puzzle, Scale, Search, Settings, ShieldCheck, Sun, TrendingUp, UserPlus, Users, type LucideIcon } from "lucide-react";
import { api, useApi } from "@/lib/client";
import { L } from "@/lib/labels";
import { t } from "@/lib/i18n";
import { LangSwitch } from "@/components/LangProvider";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Breadcrumb, BreadcrumbItem, BreadcrumbList, BreadcrumbPage } from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Separator } from "@/components/ui/separator";
import { Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupContent, SidebarGroupLabel, SidebarHeader, SidebarInset, SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarProvider, SidebarRail, SidebarTrigger } from "@/components/ui/sidebar";

type Item = { href: string; label: string; icon: LucideIcon; roles?: string[] };
const NAV: { group: string; items: Item[] }[] = [
  { group: "Operativ", items: [
    { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard }, { href: "/clients", label: "Mandanten", icon: Building2 }, { href: "/deadlines", label: "Fristen", icon: CalendarClock },
    { href: "/exceptions", label: "Ausnahmen", icon: ListChecks }, { href: "/workload", label: "Team-Auslastung", icon: Gauge, roles: ["admin", "reviewer"] } ] },
  { group: "Einrichtung", items: [
    { href: "/chart-of-accounts", label: "Kontenrahmen & Tags", icon: Scale }, { href: "/onboarding", label: "Mandanten-Onboarding", icon: UserPlus, roles: ["admin", "bookkeeper"] },
    { href: "/plugins", label: "Plugin-Register", icon: Puzzle, roles: ["admin"] }, { href: "/report-templates", label: "Berichtsvorlagen", icon: FileText } ] },
  { group: "Verwaltung", items: [
    { href: "/team", label: "Team", icon: Users, roles: ["admin", "reviewer"] }, { href: "/integrations", label: "Integrationen", icon: Plug }, { href: "/settings", label: "Kanzlei-Einstellungen", icon: Settings, roles: ["admin"] } ] },
  { group: "Compliance", items: [
    { href: "/compliance", label: "Compliance", icon: ShieldCheck, roles: ["admin", "bookkeeper", "reviewer"] }, { href: "/activity-log", label: "Aktivitätsprotokoll", icon: ClipboardList, roles: ["admin"] } ] },
  { group: "Insights", items: [{ href: "/benchmarking", label: "Benchmarking", icon: TrendingUp }] },
];

function CommandSearch({ items }: { items: Item[] }) {
  const [open, setOpen] = useState(false); const [q, setQ] = useState(""); const [res, setRes] = useState<any[]>([]); const r = useRouter();
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === "k" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); setOpen((o) => !o); } }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, []);
  useEffect(() => { if (q.length < 2) return setRes([]); const h = setTimeout(async () => setRes((await api(`/clients?q=${encodeURIComponent(q)}&pageSize=6`)).items), 200); return () => clearTimeout(h); }, [q]);
  const go = (href: string) => { setOpen(false); setQ(""); r.push(href); };
  return <>
    <Button variant="outline" className="h-9 w-full max-w-sm justify-start gap-2 text-muted-foreground font-normal" onClick={() => setOpen(true)}>
      <Search className="size-4" /><span className="truncate">{t("Suche: Mandanten, Rechnungen, Dokumente…")}</span><kbd className="ml-auto hidden rounded border bg-muted px-1.5 text-[10px] sm:inline">⌘K</kbd></Button>
    <CommandDialog open={open} onOpenChange={setOpen} title={t("Suche: Mandanten, Rechnungen, Dokumente…")} description={t("Suche: Mandanten, Rechnungen, Dokumente…")}>
      <CommandInput placeholder={t("Suche: Mandanten, Rechnungen, Dokumente…")} value={q} onValueChange={setQ} />
      <CommandList>
        <CommandEmpty>{t("Keine Treffer")}</CommandEmpty>
        {res.length > 0 && <CommandGroup heading={t("Mandanten")}>{res.map((c) => <CommandItem key={c.id} onSelect={() => go(`/clients?q=${encodeURIComponent(c.name)}`)}><Building2 />{c.name}</CommandItem>)}</CommandGroup>}
        <CommandGroup heading={t("Seiten")}>{items.filter((i) => !q || t(i.label).toLowerCase().includes(q.toLowerCase())).map((i) => <CommandItem key={i.href} onSelect={() => go(i.href)}><i.icon />{t(i.label)}</CommandItem>)}</CommandGroup>
      </CommandList>
    </CommandDialog></>;
}

function Bell_() {
  const d = useApi<any>("/dashboard"); const i = useApi<any>("/integrations"); const r = useRouter();
  const alerts: { text: string; href: string }[] = [];
  if (d.data?.kpis.upcomingDeadlines) alerts.push({ text: t("{n} Fristen in den nächsten 7 Tagen", { n: d.data.kpis.upcomingDeadlines }), href: "/deadlines" });
  const bad = i.data?.items.filter((x: any) => x.status !== "connected" || x.stale).length; if (bad) alerts.push({ text: t("{n} Integration(en) mit Problemen", { n: bad }), href: "/integrations" });
  if (d.data?.kpis.openExceptions) alerts.push({ text: t("{n} offene Ausnahmen", { n: d.data.kpis.openExceptions }), href: "/exceptions" });
  return <DropdownMenu>
    <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label={t("Benachrichtigungen")} className="relative"><Bell />{alerts.length > 0 && <Badge className="absolute -right-1 -top-1 h-4 min-w-4 justify-center rounded-full px-1 text-[10px]">{alerts.length}</Badge>}</Button></DropdownMenuTrigger>
    <DropdownMenuContent align="end" className="w-72"><DropdownMenuLabel>{t("Benachrichtigungen")}</DropdownMenuLabel><DropdownMenuSeparator />
      {alerts.length ? alerts.map((a) => <DropdownMenuItem key={a.text} onSelect={() => r.push(a.href)}>{a.text}</DropdownMenuItem>) : <div className="px-2 py-3 text-sm text-muted-foreground">{t("Keine neuen Meldungen")}</div>}</DropdownMenuContent></DropdownMenu>;
}

function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  return <Button variant="ghost" size="icon" aria-label={t("Theme")} onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}><Sun className="hidden dark:block" /><Moon className="dark:hidden" /></Button>;
}

export default function Shell({ children }: { children: ReactNode }) {
  const path = usePathname(); const me = useApi<any>("/me"); const r = useRouter();
  const role = me.data?.role; const initials = (me.data?.name ?? "?").split(" ").map((p: string) => p[0]).slice(0, 2).join("");
  const groups = NAV.map((g) => ({ ...g, items: g.items.filter((i) => !i.roles || !role || i.roles.includes(role)) })).filter((g) => g.items.length);
  const current = groups.flatMap((g) => g.items).find((i) => path.startsWith(i.href));
  const logout = async () => { await api("/auth/logout", { method: "POST" }); r.push("/login"); };
  return <SidebarProvider>
    <Sidebar collapsible="icon">
      <SidebarHeader><SidebarMenu><SidebarMenuItem><SidebarMenuButton size="lg" asChild><Link href="/dashboard">
        <LogoTile />
        <div className="grid flex-1 text-left text-sm leading-tight"><span className="truncate font-semibold">{t("Vatblitz")}</span><span className="truncate text-xs text-muted-foreground">{me.data?.firm.name ?? ""}</span></div></Link></SidebarMenuButton></SidebarMenuItem></SidebarMenu></SidebarHeader>
      <SidebarContent>{groups.map((g) => <SidebarGroup key={g.group}><SidebarGroupLabel>{t(g.group)}</SidebarGroupLabel><SidebarGroupContent><SidebarMenu>
        {g.items.map((i) => <SidebarMenuItem key={i.href}><SidebarMenuButton asChild isActive={path.startsWith(i.href)} tooltip={t(i.label)}><Link href={i.href}><i.icon /><span>{t(i.label)}</span></Link></SidebarMenuButton></SidebarMenuItem>)}
      </SidebarMenu></SidebarGroupContent></SidebarGroup>)}</SidebarContent>
      <SidebarFooter><SidebarMenu><SidebarMenuItem><DropdownMenu>
        <DropdownMenuTrigger asChild><SidebarMenuButton size="lg" className="data-[state=open]:bg-sidebar-accent"><Avatar className="size-8 rounded-lg"><AvatarFallback className="rounded-lg">{initials}</AvatarFallback></Avatar>
          <div className="grid flex-1 text-left text-sm leading-tight"><span className="truncate font-medium">{me.data?.name}</span><span className="truncate text-xs text-muted-foreground">{role && (L.role as any)[role]}</span></div><ChevronsUpDown className="ml-auto size-4" /></SidebarMenuButton></DropdownMenuTrigger>
        <DropdownMenuContent side="top" align="start" className="w-56">
          {role === "admin" && <DropdownMenuItem onSelect={() => r.push("/settings")}><Settings />{t("Kanzlei-Einstellungen")}</DropdownMenuItem>}
          <DropdownMenuItem onSelect={logout}><LogOut />{t("Abmelden")}</DropdownMenuItem></DropdownMenuContent></DropdownMenu></SidebarMenuItem></SidebarMenu></SidebarFooter>
      <SidebarRail />
    </Sidebar>
    <SidebarInset className="min-w-0">
      <header className="sticky top-0 z-10 flex h-14 shrink-0 items-center gap-2 border-b bg-background/95 px-4 backdrop-blur">
        <SidebarTrigger className="-ml-1" /><Separator orientation="vertical" className="mr-2 h-4" />
        <Breadcrumb className="hidden md:block"><BreadcrumbList><BreadcrumbItem><BreadcrumbPage className="text-muted-foreground">{t("Vatblitz")}</BreadcrumbPage></BreadcrumbItem>{current && <><span className="text-muted-foreground">/</span><BreadcrumbItem><BreadcrumbPage>{t(current.label)}</BreadcrumbPage></BreadcrumbItem></>}</BreadcrumbList></Breadcrumb>
        <div className="ml-auto flex flex-1 items-center justify-end gap-2"><CommandSearch items={groups.flatMap((g) => g.items)} /><Bell_ /><LangSwitch /><ThemeToggle /></div>
      </header>
      <main className="min-w-0 flex-1 p-4 md:p-6">{children}</main>
    </SidebarInset>
  </SidebarProvider>;
}
