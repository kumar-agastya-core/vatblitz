"use client";
// Owner portal shell: same shadcn Sidebar layout as the firm app, with the owner's navigation.
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { Banknote, CalendarClock, ClipboardList, FileText, History, Home, LogOut, MessageSquare, Moon, PiggyBank, Receipt, Settings, Sun, Upload } from "lucide-react";
import { LogoTile } from "@/components/Logo";
import { LangSwitch } from "@/components/LangProvider";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupContent, SidebarGroupLabel, SidebarHeader, SidebarInset, SidebarMenu, SidebarMenuBadge, SidebarMenuButton, SidebarMenuItem, SidebarProvider, SidebarRail, SidebarTrigger } from "@/components/ui/sidebar";
import { t } from "@/lib/i18n";
import { papi, usePApi } from "@/lib/portal/client";

export default function PortalShell({ children }: { children: React.ReactNode }) {
  const path = usePathname(); const r = useRouter(); const { resolvedTheme, setTheme } = useTheme();
  const me = usePApi<any>("/me"); const ctx = usePApi<any>("/context");
  const open = ctx.data?.openExceptions?.length ?? 0; const unread = me.data?.unreadMessages ?? 0;
  const groups: { group: string; items: { href: string; label: string; icon: any; badge?: number }[] }[] = [
    { group: "Heute", items: [{ href: "/portal", label: "Übersicht", icon: Home }, { href: "/portal/needs-input", label: "Ihre Eingabe", icon: ClipboardList, badge: open }, { href: "/portal/messages", label: "Nachrichten", icon: MessageSquare, badge: unread }] },
    { group: "Ihre Zahlen", items: [{ href: "/portal/reports", label: "Berichte", icon: FileText }, { href: "/portal/bank", label: "Bank", icon: Banknote }, { href: "/portal/income", label: "Einnahmen", icon: PiggyBank }, { href: "/portal/vat", label: "Umsatzsteuer", icon: Receipt }, { href: "/portal/deadlines", label: "Fristen", icon: CalendarClock }] },
    { group: "Ihre Unterlagen", items: [{ href: "/portal/documents", label: "Belege", icon: Upload }, { href: "/portal/activity", label: "Verlauf", icon: History }, { href: "/portal/settings", label: "Einstellungen", icon: Settings }] },
  ];
  const isActive = (h: string) => (h === "/portal" ? path === h : path.startsWith(h));
  const current = groups.flatMap((g) => g.items).find((i) => isActive(i.href));
  const out = async () => { await papi("/auth/logout", { method: "POST" }); r.push("/portal/login"); };
  return <SidebarProvider>
    <Sidebar collapsible="icon">
      <SidebarHeader><SidebarMenu><SidebarMenuItem><SidebarMenuButton size="lg" asChild><Link href="/portal"><LogoTile />
        <div className="grid flex-1 text-left text-sm leading-tight"><span className="truncate font-semibold">{t("Vatblitz")}</span><span className="truncate text-xs text-muted-foreground">{me.data?.clientName ?? ""}</span></div></Link></SidebarMenuButton></SidebarMenuItem></SidebarMenu></SidebarHeader>
      <SidebarContent>{groups.map((g) => <SidebarGroup key={g.group}><SidebarGroupLabel>{t(g.group)}</SidebarGroupLabel><SidebarGroupContent><SidebarMenu>
        {g.items.map((i) => <SidebarMenuItem key={i.href}><SidebarMenuButton asChild isActive={isActive(i.href)} tooltip={t(i.label)}><Link href={i.href}><i.icon /><span>{t(i.label)}</span></Link></SidebarMenuButton>{!!i.badge && <SidebarMenuBadge>{i.badge}</SidebarMenuBadge>}</SidebarMenuItem>)}
      </SidebarMenu></SidebarGroupContent></SidebarGroup>)}</SidebarContent>
      <SidebarFooter><SidebarMenu><SidebarMenuItem><SidebarMenuButton onClick={out} tooltip={t("Abmelden")}><LogOut /><span>{t("Abmelden")}</span></SidebarMenuButton></SidebarMenuItem></SidebarMenu></SidebarFooter>
      <SidebarRail />
    </Sidebar>
    <SidebarInset className="min-w-0">
      <header className="sticky top-0 z-10 flex h-14 shrink-0 items-center gap-2 border-b bg-background/95 px-4 backdrop-blur print:hidden">
        <SidebarTrigger className="-ml-1" /><Separator orientation="vertical" className="mr-2 h-4" />
        <span className="truncate text-sm font-medium">{current ? t(current.label) : ""}</span>
        <div className="ml-auto flex items-center gap-2"><LangSwitch /><Button variant="ghost" size="icon" aria-label={t("Theme")} onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}><Sun className="hidden dark:block" /><Moon className="dark:hidden" /></Button></div>
      </header>
      <main className="min-w-0 flex-1 p-4 md:p-6 print:p-0"><div className="mx-auto max-w-5xl">{children}</div></main>
    </SidebarInset>
  </SidebarProvider>;
}
