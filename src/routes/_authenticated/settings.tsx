import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { getAdminPreferences, updateAdminPreferences } from "@/lib/admin.functions";
import { APP_NAME } from "@/lib/constants";
import { useT } from "@/lib/i18n/use-translation";

export const Route = createFileRoute("/_authenticated/settings")({
  head: () => ({
    meta: [
      { title: `Einstellungen — ${APP_NAME}` },
      {
        name: "description",
        content: "Workspace-Einstellungen für Benachrichtigungen und Eskalationen.",
      },
      { property: "og:title", content: `Einstellungen — ${APP_NAME}` },
      {
        property: "og:description",
        content: "Workspace-Einstellungen für Benachrichtigungen und Eskalationen.",
      },
    ],
  }),
  component: SettingsPage,
});

function SettingsPage() {
  const { t } = useT();
  const queryClient = useQueryClient();
  const fetchPrefs = useServerFn(getAdminPreferences);
  const runUpdate = useServerFn(updateAdminPreferences);

  const { data: prefs, isLoading } = useQuery({
    queryKey: ["admin-preferences"],
    queryFn: () => fetchPrefs(),
  });

  const [notify, setNotify] = useState(true);
  const [threshold, setThreshold] = useState("3");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (prefs) {
      setNotify(prefs.notifyOnExceptions);
      setThreshold(String(prefs.exceptionAgeThresholdDays));
    }
  }, [prefs]);

  const handleSave = async () => {
    const days = Number.parseInt(threshold, 10);
    if (!Number.isFinite(days) || days < 1 || days > 90) {
      toast.error(t("settings.toasts.thresholdRange"));
      return;
    }
    setBusy(true);
    try {
      await runUpdate({
        data: { notifyOnExceptions: notify, exceptionAgeThresholdDays: days },
      });
      toast.success(t("settings.toasts.saved"));
      await queryClient.invalidateQueries({ queryKey: ["admin-preferences"] });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("settings.toasts.saveFailed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-2xl">
      <PageHeader title={t("settings.title")} description={t("settings.description")} />

      {isLoading ? (
        <Skeleton className="h-64 rounded-xl" />
      ) : (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("settings.cardTitle")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-medium">{t("settings.notifyLabel")}</p>
                <p className="text-xs text-muted-foreground">{t("settings.notifyHint")}</p>
              </div>
              <Switch checked={notify} onCheckedChange={setNotify} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="threshold">{t("settings.thresholdLabel")}</Label>
              <Input
                id="threshold"
                type="number"
                min={1}
                max={90}
                value={threshold}
                onChange={(e) => setThreshold(e.target.value)}
                className="w-32"
              />
              <p className="text-xs text-muted-foreground">{t("settings.thresholdHint")}</p>
            </div>
            <Button onClick={() => void handleSave()} disabled={busy}>
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t("common.save")}
            </Button>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
