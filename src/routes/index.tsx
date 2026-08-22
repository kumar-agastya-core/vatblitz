import { createFileRoute, Link } from "@tanstack/react-router";
import { BookOpenCheck, Building2, Gauge, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { APP_NAME } from "@/lib/constants";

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
        content:
          "Admin-Panel zur automatisierten Belegbuchung in Lexware für viele Mandanten.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: LandingPage,
});

const FEATURES = [
  {
    icon: Building2,
    title: "Mandanten-Verwaltung",
    text: "Lexware-Anbindung, Kategorie-Profile und Kontakte pro Mandant — zentral gesteuert.",
  },
  {
    icon: Gauge,
    title: "Pipeline-Überwachung",
    text: "Jeder Buchungslauf mit Status, Ergebnissen und Ausnahmen nachvollziehbar.",
  },
  {
    icon: ShieldCheck,
    title: "GoBD-konformes Audit-Log",
    text: "Jede Admin-Aktion wird revisionssicher protokolliert.",
  },
];

function LandingPage() {
  const [signedIn, setSignedIn] = useState(false);

  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => {
      setSignedIn(Boolean(data.session));
    });
  }, []);

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="flex items-center justify-between px-6 py-4">
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <BookOpenCheck className="h-4 w-4" />
          </span>
          <span className="text-base font-semibold">{APP_NAME}</span>
        </div>
        <Button asChild variant={signedIn ? "default" : "outline"} size="sm">
          <Link to={signedIn ? "/dashboard" : "/auth"}>
            {signedIn ? "Zum Dashboard" : "Anmelden"}
          </Link>
        </Button>
      </header>

      <main className="flex flex-1 flex-col items-center justify-center px-6 text-center">
        <h1 className="max-w-2xl text-4xl font-bold tracking-tight sm:text-5xl">
          Buchhaltung für alle Mandanten —{" "}
          <span className="text-primary">automatisiert in Lexware</span>
        </h1>
        <p className="mt-4 max-w-xl text-lg text-muted-foreground">
          Belege einlesen, klassifizieren, buchen — mit Ausnahmen-Workflow,
          Lieferanten-Regeln und voller Kostentransparenz.
        </p>
        <div className="mt-8 flex gap-3">
          <Button asChild size="lg">
            <Link to={signedIn ? "/dashboard" : "/auth"}>
              {signedIn ? "Zum Dashboard" : "Jetzt anmelden"}
            </Link>
          </Button>
        </div>

        <div className="mt-16 grid w-full max-w-4xl gap-4 sm:grid-cols-3">
          {FEATURES.map((f) => (
            <div
              key={f.title}
              className="rounded-xl border border-border bg-card p-5 text-left"
            >
              <f.icon className="h-5 w-5 text-primary" />
              <h2 className="mt-3 text-sm font-semibold">{f.title}</h2>
              <p className="mt-1 text-sm text-muted-foreground">{f.text}</p>
            </div>
          ))}
        </div>
      </main>

      <footer className="px-6 py-4 text-center text-xs text-muted-foreground">
        {APP_NAME} Admin-Panel
      </footer>
    </div>
  );
}
