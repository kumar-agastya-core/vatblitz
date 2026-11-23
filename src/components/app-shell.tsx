import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useMatches, useNavigate, useSearch } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  BookOpenCheck,
  Building2,
  CheckSquare,
  ChevronsLeft,
  ChevronsRight,
  ChevronsUpDown,
  History,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  PlayCircle,
  Receipt,
  ScrollText,
  Search,
  Settings,
  StickyNote,
  Tags,
  Terminal,
  Users,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import { LocaleToggle } from "@/components/locale-toggle";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { supabase } from "@/integrations/supabase/client";
import { listClients } from "@/lib/clients.functions";
import { APP_NAME } from "@/lib/constants";
import { useT } from "@/lib/i18n/use-translation";
import { cn } from "@/lib/utils";

// Tabs on the client-detail page (clients.$id.tsx), reused here as a
// client-scoped sidebar so a selected client behaves like a workspace
// (Stripe/Linear/Vercel-style) instead of a single page with in-content
// tabs — the sidebar IS the nav once a client is selected.
const WORKSPACE_TABS = [
  { tab: "settings", labelKey: "clientDetail.tabs.settings", icon: LayoutDashboard },
  { tab: "runs", labelKey: "clientDetail.tabs.runs", icon: PlayCircle },
  { tab: "review", labelKey: "clientDetail.tabs.review", icon: CheckSquare },
  { tab: "debug", labelKey: "clientDetail.tabs.debug", icon: Terminal },
  { tab: "contacts", labelKey: "clientDetail.tabs.contacts", icon: Users },
  { tab: "categories", labelKey: "clientDetail.tabs.categories", icon: Tags },
  { tab: "invoices", labelKey: "clientDetail.tabs.invoices", icon: Receipt },
  { tab: "notes", labelKey: "clientDetail.tabs.notes", icon: StickyNote },
] as const;

// Grouped under small uppercase section labels (reference: Katalyst admin
// template) instead of one flat list — reads faster once there are 10 items.
const NAV_GROUPS = [
  {
    groupKey: "nav.groupOverview",
    items: [
      { to: "/dashboard", labelKey: "nav.dashboard", icon: LayoutDashboard },
      { to: "/clients", labelKey: "nav.clients", icon: Building2 },
    ],
  },
  {
    groupKey: "nav.groupAutomation",
    items: [
      { to: "/runs", labelKey: "nav.runs", icon: PlayCircle },
      { to: "/exceptions", labelKey: "nav.exceptions", icon: AlertTriangle },
      { to: "/categories", labelKey: "nav.categories", icon: Tags },
      { to: "/rules", labelKey: "nav.rules", icon: ScrollText },
    ],
  },
  {
    groupKey: "nav.groupAdmin",
    items: [
      { to: "/credentials", labelKey: "nav.credentials", icon: KeyRound },
      { to: "/analytics", labelKey: "nav.analytics", icon: BarChart3 },
      { to: "/audit", labelKey: "nav.audit", icon: History },
      { to: "/settings", labelKey: "nav.settings", icon: Settings },
    ],
  },
] as const;

const SIDEBAR_COLLAPSED_KEY = "sidebar-collapsed";

function NavLinks({
  onNavigate,
  collapsed,
}: {
  onNavigate?: () => void;
  collapsed?: boolean;
}) {
  const { t } = useT();
  return (
    <nav className="flex flex-col gap-5 px-3">
      {NAV_GROUPS.map((group) => (
        <div key={group.groupKey}>
          {!collapsed ? (
            <p className="mb-1.5 px-3 text-[10px] font-semibold tracking-wider text-sidebar-foreground/45 uppercase">
              {t(group.groupKey)}
            </p>
          ) : null}
          <div className="flex flex-col gap-0.5">
            {group.items.map((item) => (
              <Link
                key={item.to}
                to={item.to}
                onClick={onNavigate}
                title={collapsed ? t(item.labelKey) : undefined}
                activeProps={{
                  className: "bg-sidebar-accent text-sidebar-accent-foreground font-medium",
                }}
                className={cn(
                  "flex items-center gap-3 rounded-lg px-3 py-2 text-sm text-sidebar-foreground/75 transition-all duration-150 hover:translate-x-0.5 hover:bg-sidebar-accent/60",
                  collapsed && "justify-center px-0",
                )}
              >
                <item.icon className="h-4 w-4 shrink-0" />
                {!collapsed ? t(item.labelKey) : null}
              </Link>
            ))}
          </div>
        </div>
      ))}
    </nav>
  );
}

function WorkspaceNavLinks({
  clientId,
  clientName,
  onNavigate,
  collapsed,
}: {
  clientId: string;
  clientName: string;
  onNavigate?: () => void;
  collapsed?: boolean;
}) {
  const { t } = useT();
  const search = useSearch({ strict: false }) as { tab?: string };
  const activeTab = search.tab ?? "settings";

  const fetchClients = useServerFn(listClients);
  const { data: clients } = useQuery({
    queryKey: ["clients"],
    queryFn: () => fetchClients(),
  });

  return (
    <nav className="flex flex-col gap-3 px-3">
      <Link
        to="/clients"
        onClick={onNavigate}
        className={cn(
          "flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium text-sidebar-foreground/60 transition-colors hover:bg-sidebar-accent/60 hover:text-sidebar-foreground",
          collapsed && "justify-center px-0",
        )}
        title={collapsed ? t("clientDetail.backToClients") : undefined}
      >
        <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
        {!collapsed ? t("clientDetail.backToClients") : null}
      </Link>

      {/* Client switcher — the workspace-picker pattern (Stripe/Linear/
       * Vercel): pick a different client without leaving the workspace
       * context, instead of going back to the list each time. */}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            title={collapsed ? clientName : undefined}
            className={cn(
              "flex items-center gap-2 rounded-lg border border-sidebar-border bg-sidebar-accent/40 px-3 py-2 text-left text-sm font-semibold text-sidebar-foreground transition-colors hover:bg-sidebar-accent/70",
              collapsed && "justify-center px-0",
            )}
          >
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-primary/15 text-[11px] font-bold text-primary">
              {clientName.slice(0, 2).toUpperCase()}
            </span>
            {!collapsed ? (
              <>
                <span className="min-w-0 flex-1 truncate">{clientName}</span>
                <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-sidebar-foreground/40" />
              </>
            ) : null}
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-64">
          <DropdownMenuLabel>{t("clientDetail.switchClient")}</DropdownMenuLabel>
          <DropdownMenuSeparator />
          {(clients ?? []).map((c) => (
            <DropdownMenuItem key={c.id} asChild>
              <Link
                to="/clients/$id"
                params={{ id: c.id }}
                search={{ tab: activeTab }}
                onClick={onNavigate}
                className="flex items-center gap-2"
              >
                <span
                  className={cn(
                    "h-1.5 w-1.5 shrink-0 rounded-full",
                    c.id === clientId ? "bg-primary" : "bg-transparent",
                  )}
                />
                <span className="truncate">{c.name}</span>
              </Link>
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>

      <div className="flex flex-col gap-0.5">
        {WORKSPACE_TABS.map((item) => (
          <Link
            key={item.tab}
            to="/clients/$id"
            params={{ id: clientId }}
            search={{ tab: item.tab }}
            onClick={onNavigate}
            title={collapsed ? t(item.labelKey) : undefined}
            className={cn(
              "flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-all duration-150 hover:translate-x-0.5 hover:bg-sidebar-accent/60",
              activeTab === item.tab
                ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
                : "text-sidebar-foreground/75",
              collapsed && "justify-center px-0",
            )}
          >
            <item.icon className="h-4 w-4 shrink-0" />
            {!collapsed ? t(item.labelKey) : null}
          </Link>
        ))}
      </div>
    </nav>
  );
}

function SidebarBrand({ collapsed }: { collapsed?: boolean }) {
  return (
    <Link
      to="/dashboard"
      className={cn("flex items-center gap-2 px-5 py-4", collapsed && "justify-center px-0")}
    >
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
        <BookOpenCheck className="h-4 w-4" />
      </span>
      {!collapsed ? (
        <span className="text-base font-semibold tracking-tight text-sidebar-foreground">
          {APP_NAME}
        </span>
      ) : null}
    </Link>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const { t } = useT();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [email, setEmail] = useState<string | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  // Being under /clients/$id (or a nested child route of it, e.g. the
  // Pipeline Lab) switches the whole sidebar into workspace mode — the
  // selected client's own sections replace the global nav, the way
  // Stripe/Linear/Vercel scope their sidebar to the active
  // account/workspace instead of keeping one flat global menu everywhere.
  const matches = useMatches();
  const clientMatch = matches.find(
    (m) => m.routeId.startsWith("/_authenticated/clients/$id") && "id" in m.params,
  );
  const activeClientId = (clientMatch?.params as { id?: string } | undefined)?.id;

  const fetchClientsForShell = useServerFn(listClients);
  const { data: shellClients } = useQuery({
    queryKey: ["clients"],
    queryFn: () => fetchClientsForShell(),
    enabled: Boolean(activeClientId),
  });
  const activeClientName =
    shellClients?.find((c) => c.id === activeClientId)?.name ?? "…";

  useEffect(() => {
    void supabase.auth.getUser().then(({ data }) => {
      setEmail(data.user?.email ?? null);
    });
    try {
      setCollapsed(window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "1");
    } catch {
      // localStorage unavailable (private mode etc) — default expanded.
    }
  }, []);

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, next ? "1" : "0");
      } catch {
        // Best-effort persistence only.
      }
      return next;
    });
  };

  const handleSignOut = async () => {
    await queryClient.cancelQueries();
    queryClient.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  };

  const initials = (email ?? "A").slice(0, 2).toUpperCase();

  return (
    <div className="min-h-screen bg-background">
      {/* Desktop sidebar */}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 hidden flex-col border-r border-sidebar-border bg-sidebar transition-[width] duration-200 ease-out md:flex",
          collapsed ? "w-[76px]" : "w-64",
        )}
      >
        <div className="flex items-center justify-between">
          <SidebarBrand collapsed={collapsed} />
          {!collapsed ? (
            <Button
              variant="ghost"
              size="icon"
              className="mr-3 h-7 w-7 rounded-full text-sidebar-foreground/50 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground"
              aria-label={t("nav.collapseSidebar")}
              onClick={toggleCollapsed}
            >
              <ChevronsLeft className="h-4 w-4" />
            </Button>
          ) : null}
        </div>
        <div className="flex-1 overflow-y-auto py-2">
          {activeClientId ? (
            <WorkspaceNavLinks
              clientId={activeClientId}
              clientName={activeClientName}
              collapsed={collapsed}
            />
          ) : (
            <NavLinks collapsed={collapsed} />
          )}
        </div>
        {collapsed ? (
          <div className="flex justify-center border-t border-sidebar-border py-2">
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7 rounded-full text-sidebar-foreground/50 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground"
              aria-label={t("nav.expandSidebar")}
              onClick={toggleCollapsed}
            >
              <ChevronsRight className="h-4 w-4" />
            </Button>
          </div>
        ) : (
          <div className="border-t border-sidebar-border px-5 py-3 text-xs text-sidebar-foreground/60">
            {t("nav.sidebarFooter")}
          </div>
        )}
      </aside>

      <div className={cn("transition-[padding] duration-200 ease-out", collapsed ? "md:pl-[76px]" : "md:pl-64")}>
        <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-border bg-background/80 px-4 backdrop-blur-md md:px-6">
          <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
            <SheetTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="md:hidden"
                aria-label={t("nav.openMenu")}
              >
                <Menu className="h-5 w-5" />
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="w-64 bg-sidebar p-0">
              <SidebarBrand />
              <div className="py-2">
                {activeClientId ? (
                  <WorkspaceNavLinks
                    clientId={activeClientId}
                    clientName={activeClientName}
                    onNavigate={() => setMobileOpen(false)}
                  />
                ) : (
                  <NavLinks onNavigate={() => setMobileOpen(false)} />
                )}
              </div>
            </SheetContent>
          </Sheet>

          {/* Decorative command-bar look (reference template) — not wired to
           * a command palette yet, purely a visual/structural anchor for the
           * header. */}
          <div className="relative hidden max-w-md flex-1 md:block">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <div className="flex h-9 w-full items-center rounded-lg border border-input bg-muted/40 pr-2 pl-9 text-sm text-muted-foreground transition-colors hover:border-ring/40">
              <span className="flex-1 truncate">{t("nav.searchPlaceholder")}</span>
              <kbd className="hidden rounded-md border border-border bg-background px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground sm:inline-block">
                ⌘K
              </kbd>
            </div>
          </div>

          <div className="flex-1 md:hidden" />
          <div className="flex items-center gap-1">
            <LocaleToggle />
            <ThemeToggle />
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" className="gap-2 rounded-full px-2">
                <span className="relative flex h-7 w-7 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
                  {initials}
                  <span className="absolute -right-0.5 -bottom-0.5 h-2 w-2 rounded-full border-2 border-background bg-success" />
                </span>
                <span className="hidden max-w-[180px] truncate text-sm sm:inline">
                  {email ?? t("appShell.adminFallback")}
                </span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuLabel className="truncate">{email}</DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => navigate({ to: "/settings" })}>
                <Settings className="mr-2 h-4 w-4" /> {t("nav.settings")}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => void handleSignOut()}>
                <LogOut className="mr-2 h-4 w-4" /> {t("appShell.signOut")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </header>

        <main className={cn("mx-auto w-full max-w-7xl p-4 md:p-6")}>{children}</main>
      </div>
    </div>
  );
}
