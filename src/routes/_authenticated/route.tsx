import {
  createFileRoute,
  Outlet,
  redirect,
  useRouter,
  type ErrorRouteComponent,
} from "@tanstack/react-router";
import { useEffect } from "react";

import { AppShell } from "@/components/app-shell";
import { supabase } from "@/integrations/supabase/client";
import { useT } from "@/lib/i18n/use-translation";
import { reportLovableError } from "@/lib/lovable-error-reporting";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async () => {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) throw redirect({ to: "/auth" });
    return { user: data.user };
  },
  component: AuthenticatedLayout,
  // Scoped to this layout so a crash on a single page (e.g. a bad query on
  // /analytics) only replaces that page's content — the sidebar/nav stays
  // up and the admin can navigate away. Without this, an error here would
  // bubble to the root route's errorComponent instead, which renders a
  // full-page takeover with no nav at all.
  // Router 1.170 types this option as a lazy/async component; the cast keeps
  // the plain function component rendering exactly as before.
  errorComponent: AuthenticatedErrorComponent as ErrorRouteComponent,
});

function AuthenticatedLayout() {
  return (
    <AppShell>
      <Outlet />
    </AppShell>
  );
}

function AuthenticatedErrorComponent({ error, reset }: { error: Error; reset: () => void }) {
  console.error(error);
  const router = useRouter();
  const { t } = useT();
  useEffect(() => {
    reportLovableError(error, { boundary: "authenticated_layout_error_component" });
  }, [error]);

  return (
    <AppShell>
      <div className="flex min-h-[60vh] items-center justify-center px-4">
        <div className="max-w-md text-center">
          <h1 className="text-xl font-semibold tracking-tight text-foreground">
            {t("errorPage.title")}
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">{t("errorPage.description")}</p>
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            <button
              onClick={() => {
                router.invalidate();
                reset();
              }}
              className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
            >
              {t("errorPage.tryAgain")}
            </button>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
