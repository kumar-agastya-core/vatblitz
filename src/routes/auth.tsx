import { useServerFn } from "@tanstack/react-start";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { BookOpenCheck, Loader2 } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LocaleToggle } from "@/components/locale-toggle";
import { supabase } from "@/integrations/supabase/client";
import { createAdminAccount, getSetupStatus } from "@/lib/admin.functions";
import { APP_NAME } from "@/lib/constants";
import { useT } from "@/lib/i18n/use-translation";

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: `Anmelden — ${APP_NAME}` },
      { name: "description", content: "Anmeldung zum LexwareAI Admin-Panel." },
      { property: "og:title", content: `Anmelden — ${APP_NAME}` },
      { property: "og:description", content: "Anmeldung zum LexwareAI Admin-Panel." },
    ],
  }),
  component: AuthPage,
});

function AuthPage() {
  const { t } = useT();
  const navigate = useNavigate();
  const checkSetup = useServerFn(getSetupStatus);
  const createAdmin = useServerFn(createAdminAccount);

  const [needsSetup, setNeedsSetup] = useState<boolean | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => {
      if (data.session) void navigate({ to: "/dashboard", replace: true });
    });
    checkSetup()
      .then((res) => setNeedsSetup(res.needsSetup))
      .catch(() => setNeedsSetup(false));
  }, [checkSetup, navigate]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      if (needsSetup) {
        await createAdmin({ data: { email, password } });
        toast.success(t("auth.toastAccountCreated"));
      }
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) {
        toast.error(
          error.message === "Invalid login credentials"
            ? t("auth.toastWrongCredentials")
            : error.message,
        );
        return;
      }
      await navigate({ to: "/dashboard" });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("auth.toastLoginFailed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-muted/40 px-4">
      <div className="fixed right-4 top-4">
        <LocaleToggle />
      </div>
      <Card className="w-full max-w-sm">
        <CardHeader className="items-center text-center">
          <span className="mb-2 flex h-11 w-11 items-center justify-center rounded-xl bg-primary text-primary-foreground">
            <BookOpenCheck className="h-5 w-5" />
          </span>
          <CardTitle className="text-xl">
            {APP_NAME} {t("auth.adminSuffix")}
          </CardTitle>
          <CardDescription>
            {needsSetup === null
              ? t("auth.descriptionLoading")
              : needsSetup
                ? t("auth.descriptionSetup")
                : t("auth.descriptionLogin")}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {needsSetup === null ? (
            <div className="flex justify-center py-6">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : (
            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="email">{t("auth.emailLabel")}</Label>
                <Input
                  id="email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={t("auth.emailPlaceholder")}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="password">{t("auth.passwordLabel")}</Label>
                <Input
                  id="password"
                  type="password"
                  required
                  minLength={8}
                  autoComplete={needsSetup ? "new-password" : "current-password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={t("auth.passwordPlaceholder")}
                />
              </div>
              <Button type="submit" className="w-full" disabled={busy}>
                {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {needsSetup ? t("auth.submitSetup") : t("auth.submitLogin")}
              </Button>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
