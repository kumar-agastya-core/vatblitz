import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { getAdminPreferences, updateAdminPreferences } from "@/lib/admin.functions";
import { getBillingProfile, updateBillingProfile } from "@/lib/billing.functions";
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
  const fetchBillingProfile = useServerFn(getBillingProfile);
  const runUpdateBillingProfile = useServerFn(updateBillingProfile);

  const { data: prefs, isLoading } = useQuery({
    queryKey: ["admin-preferences"],
    queryFn: () => fetchPrefs(),
  });
  const { data: billingProfile, isLoading: billingLoading } = useQuery({
    queryKey: ["billing-profile"],
    queryFn: () => fetchBillingProfile(),
  });

  const [notify, setNotify] = useState(true);
  const [threshold, setThreshold] = useState("3");
  const [busy, setBusy] = useState(false);

  const [billingForm, setBillingForm] = useState({
    companyName: "",
    legalForm: "",
    street: "",
    zip: "",
    city: "",
    steuernummer: "",
    ownVatId: "",
    iban: "",
    bic: "",
    kleinunternehmer: false,
  });
  const [billingBusy, setBillingBusy] = useState(false);

  useEffect(() => {
    if (billingProfile) {
      setBillingForm({
        companyName: billingProfile.company_name ?? "",
        legalForm: billingProfile.legal_form ?? "",
        street: billingProfile.street ?? "",
        zip: billingProfile.zip ?? "",
        city: billingProfile.city ?? "",
        steuernummer: billingProfile.steuernummer ?? "",
        ownVatId: billingProfile.own_vat_id ?? "",
        iban: billingProfile.iban ?? "",
        bic: billingProfile.bic ?? "",
        kleinunternehmer: billingProfile.kleinunternehmer,
      });
    }
  }, [billingProfile]);

  const handleSaveBillingProfile = async () => {
    setBillingBusy(true);
    try {
      await runUpdateBillingProfile({ data: billingForm });
      toast.success(t("settings.billingProfile.toasts.saved"));
      await queryClient.invalidateQueries({ queryKey: ["billing-profile"] });
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : t("settings.billingProfile.toasts.saveFailed"),
      );
    } finally {
      setBillingBusy(false);
    }
  };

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

      {billingLoading ? (
        <Skeleton className="mt-6 h-64 rounded-xl" />
      ) : (
        <Card className="mt-6">
          <CardHeader>
            <CardTitle className="text-base">{t("settings.billingProfile.title")}</CardTitle>
            <p className="text-sm text-muted-foreground">
              {t("settings.billingProfile.description")}
            </p>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>{t("settings.billingProfile.companyName")}</Label>
                <Input
                  value={billingForm.companyName}
                  onChange={(e) => setBillingForm({ ...billingForm, companyName: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label>{t("settings.billingProfile.legalForm")}</Label>
                <Input
                  value={billingForm.legalForm}
                  onChange={(e) => setBillingForm({ ...billingForm, legalForm: e.target.value })}
                />
              </div>
              <div className="space-y-2 sm:col-span-2">
                <Label>{t("settings.billingProfile.street")}</Label>
                <Input
                  value={billingForm.street}
                  onChange={(e) => setBillingForm({ ...billingForm, street: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label>{t("settings.billingProfile.zip")}</Label>
                <Input
                  value={billingForm.zip}
                  onChange={(e) => setBillingForm({ ...billingForm, zip: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label>{t("settings.billingProfile.city")}</Label>
                <Input
                  value={billingForm.city}
                  onChange={(e) => setBillingForm({ ...billingForm, city: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label>{t("settings.billingProfile.steuernummer")}</Label>
                <Input
                  value={billingForm.steuernummer}
                  onChange={(e) => setBillingForm({ ...billingForm, steuernummer: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label>{t("settings.billingProfile.ownVatId")}</Label>
                <Input
                  value={billingForm.ownVatId}
                  onChange={(e) => setBillingForm({ ...billingForm, ownVatId: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label>{t("settings.billingProfile.iban")}</Label>
                <Input
                  value={billingForm.iban}
                  onChange={(e) => setBillingForm({ ...billingForm, iban: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label>{t("settings.billingProfile.bic")}</Label>
                <Input
                  value={billingForm.bic}
                  onChange={(e) => setBillingForm({ ...billingForm, bic: e.target.value })}
                />
              </div>
            </div>
            <div className="flex items-center gap-3 rounded-lg border border-border px-4 py-3">
              <Checkbox
                checked={billingForm.kleinunternehmer}
                onCheckedChange={(checked) =>
                  setBillingForm({ ...billingForm, kleinunternehmer: checked === true })
                }
              />
              <div>
                <p className="text-sm font-medium">
                  {t("settings.billingProfile.kleinunternehmer")}
                </p>
                <p className="text-xs text-muted-foreground">
                  {t("settings.billingProfile.kleinunternehmerHint")}
                </p>
              </div>
            </div>
            <Button onClick={() => void handleSaveBillingProfile()} disabled={billingBusy}>
              {billingBusy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t("common.save")}
            </Button>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
