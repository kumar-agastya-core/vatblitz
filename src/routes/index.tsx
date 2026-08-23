import { createFileRoute, Link } from "@tanstack/react-router";
import { BookOpenCheck, Building2, Gauge, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";

import { LocaleToggle } from "@/components/locale-toggle";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { APP_NAME } from "@/lib/constants";
import { useT } from "@/lib/i18n/use-translation";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: `${APP_NAME} — Lexware Buchhaltungs-Automatisierung` },
      {
        name: "description",
        content:
          "Admin-Panel zur automatisierten Belegbuchung in Lexware für viele Mandanten: Pipeline-Läufe, Ausnahmen, Lieferanten-Regeln und KI-Kosten im Blick.",
      },
      { property: "og:title", content: `${APP_NAME} — Lexware Buchhaltungs-Automatisierung` },
      {
        property: "og:description",
        content: "Admin-Panel zur automatisierten Belegbuchung in Lexware für viele Mandanten.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: LandingPage,
});

function LandingPage() {
  const { t } = useT();
  const [signedIn, setSignedIn] = useState(false);

  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => {
      setSignedIn(Boolean(data.session));
    });
  }, []);

  const FEATURES = [
    { icon: Building2, key: "clients" },
    { icon: Gauge, key: "pipeline" },
    { icon: ShieldCheck, key: "audit" },
  ] as const;

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="flex items-center justify-between px-6 py-4">
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <BookOpenCheck className="h-4 w-4" />
          </span>
          <span className="text-base font-semibold">{APP_NAME}</span>
        </div>
        <div className="flex items-center gap-2">
          <LocaleToggle />
          <Button asChild variant={signedIn ? "default" : "outline"} size="sm">
            <Link to={signedIn ? "/dashboard" : "/auth"}>
              {signedIn ? t("landing.dashboardCta") : t("landing.loginCta")}
            </Link>
          </Button>
        </div>
      </header>

      <main className="flex flex-1 flex-col items-center justify-center px-6 text-center">
        <h1 className="max-w-2xl text-4xl font-bold tracking-tight sm:text-5xl">
          {t("landing.heroTitleLine1")}{" "}
          <span className="text-primary">{t("landing.heroTitleHighlight")}</span>
        </h1>
        <p className="mt-4 max-w-xl text-lg text-muted-foreground">{t("landing.heroSubtitle")}</p>
        <div className="mt-8 flex gap-3">
          <Button asChild size="lg">
            <Link to={signedIn ? "/dashboard" : "/auth"}>
              {signedIn ? t("landing.heroCtaSignedIn") : t("landing.heroCtaSignedOut")}
            </Link>
          </Button>
        </div>

        <div className="mt-16 grid w-full max-w-4xl gap-4 sm:grid-cols-3">
          {FEATURES.map((f) => (
            <div key={f.key} className="rounded-xl border border-border bg-card p-5 text-left">
              <f.icon className="h-5 w-5 text-primary" />
              <h2 className="mt-3 text-sm font-semibold">{t(`landing.features.${f.key}.title`)}</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                {t(`landing.features.${f.key}.text`)}
              </p>
            </div>
          ))}
        </div>
      </main>

      <footer className="px-6 py-4 text-center text-xs text-muted-foreground">
        {APP_NAME} {t("landing.footer")}
      </footer>
    </div>
  );
}
