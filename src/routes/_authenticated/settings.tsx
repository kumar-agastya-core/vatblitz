import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { CheckCircle2, Loader2, Trash2, XCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { getAdminPreferences, updateAdminPreferences } from "@/lib/admin.functions";
import {
  getAnthropicKeyStatus,
  saveAnthropicApiKey,
  testAnthropicKeyNow,
} from "@/lib/anthropic-key.functions";
import { getGeminiKeyStatus, saveGeminiApiKey, testGeminiKeyNow } from "@/lib/gemini-key.functions";
import {
  deleteAiModelPricing,
  getPricingRefreshInfo,
  listAiModelPricing,
  refreshAiModelPricingNow,
  saveAiModelPricing,
} from "@/lib/ai-pricing.functions";
import {
  getDefaultModelSettings,
  listClaudeModels,
  listGeminiModelsForPicker,
  saveDefaultModelSettings,
} from "@/lib/ai-models.functions";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { getBillingProfile, updateBillingProfile } from "@/lib/billing.functions";
import { APP_NAME } from "@/lib/constants";
import { formatDateTime } from "@/lib/format";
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
  const fetchAiPricing = useServerFn(listAiModelPricing);
  const runSavePricing = useServerFn(saveAiModelPricing);
  const runDeletePricing = useServerFn(deleteAiModelPricing);
  const fetchAnthropicKeyStatus = useServerFn(getAnthropicKeyStatus);
  const runSaveAnthropicKey = useServerFn(saveAnthropicApiKey);
  const runTestAnthropicKey = useServerFn(testAnthropicKeyNow);
  const fetchGeminiKeyStatus = useServerFn(getGeminiKeyStatus);
  const runSaveGeminiKey = useServerFn(saveGeminiApiKey);
  const runTestGeminiKey = useServerFn(testGeminiKeyNow);
  const fetchClaudeModels = useServerFn(listClaudeModels);
  const fetchGeminiModels = useServerFn(listGeminiModelsForPicker);
  const fetchDefaultModels = useServerFn(getDefaultModelSettings);
  const runSaveDefaultModels = useServerFn(saveDefaultModelSettings);
  const fetchPricingRefreshInfo = useServerFn(getPricingRefreshInfo);
  const runRefreshPricingNow = useServerFn(refreshAiModelPricingNow);

  const { data: prefs, isLoading } = useQuery({
    queryKey: ["admin-preferences"],
    queryFn: () => fetchPrefs(),
  });
  const { data: billingProfile, isLoading: billingLoading } = useQuery({
    queryKey: ["billing-profile"],
    queryFn: () => fetchBillingProfile(),
  });
  const { data: aiPricing, isLoading: aiPricingLoading } = useQuery({
    queryKey: ["ai-model-pricing"],
    queryFn: () => fetchAiPricing(),
  });
  const { data: anthropicKeyStatus, isLoading: anthropicKeyLoading } = useQuery({
    queryKey: ["anthropic-key-status"],
    queryFn: () => fetchAnthropicKeyStatus(),
  });
  const { data: geminiKeyStatus, isLoading: geminiKeyLoading } = useQuery({
    queryKey: ["gemini-key-status"],
    queryFn: () => fetchGeminiKeyStatus(),
  });
  const { data: claudeModelsResult } = useQuery({
    queryKey: ["claude-models-picker"],
    queryFn: () => fetchClaudeModels(),
  });
  const { data: geminiModelsResult } = useQuery({
    queryKey: ["gemini-models-picker"],
    queryFn: () => fetchGeminiModels(),
  });
  const { data: defaultModels, isLoading: defaultModelsLoading } = useQuery({
    queryKey: ["default-models"],
    queryFn: () => fetchDefaultModels(),
  });
  const { data: pricingRefreshInfo } = useQuery({
    queryKey: ["pricing-refresh-info"],
    queryFn: () => fetchPricingRefreshInfo(),
  });
  const claudeModels = claudeModelsResult?.models ?? [];
  const claudeModelsError = claudeModelsResult?.error ?? null;
  const geminiModels = geminiModelsResult?.models ?? [];
  const geminiModelsError = geminiModelsResult?.error ?? null;

  const [pricingForm, setPricingForm] = useState({ model: "", inputPrice: "", outputPrice: "" });
  const [pricingBusy, setPricingBusy] = useState(false);

  const [anthropicKeyInput, setAnthropicKeyInput] = useState("");
  const [anthropicKeyBusy, setAnthropicKeyBusy] = useState(false);
  const [anthropicTestBusy, setAnthropicTestBusy] = useState(false);
  const [anthropicTestResult, setAnthropicTestResult] = useState<{
    ok: boolean;
    error: string | null;
    modelCount: number | null;
    testedAt: string;
  } | null>(null);
  const [geminiKeyInput, setGeminiKeyInput] = useState("");
  const [geminiKeyBusy, setGeminiKeyBusy] = useState(false);
  const [geminiTestBusy, setGeminiTestBusy] = useState(false);
  const [geminiTestResult, setGeminiTestResult] = useState<{
    ok: boolean;
    error: string | null;
    modelCount: number | null;
    testedAt: string;
  } | null>(null);

  const handleSaveAnthropicKey = async () => {
    const apiKey = anthropicKeyInput.trim();
    if (!apiKey) return;
    setAnthropicKeyBusy(true);
    try {
      await runSaveAnthropicKey({ data: { apiKey } });
      toast.success(t("settings.anthropicKey.toasts.saved"));
      setAnthropicKeyInput("");
      await queryClient.invalidateQueries({ queryKey: ["anthropic-key-status"] });
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : t("settings.anthropicKey.toasts.saveFailed"),
      );
    } finally {
      setAnthropicKeyBusy(false);
    }
  };

  const handleSaveGeminiKey = async () => {
    const apiKey = geminiKeyInput.trim();
    if (!apiKey) return;
    setGeminiKeyBusy(true);
    try {
      const result = await runSaveGeminiKey({ data: { apiKey } });
      if (!result.ok) {
        toast.error(result.error ?? t("settings.geminiKey.toasts.saveFailed"));
        return;
      }
      toast.success(t("settings.geminiKey.toasts.saved"));
      setGeminiKeyInput("");
      await queryClient.invalidateQueries({ queryKey: ["gemini-key-status"] });
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : t("settings.geminiKey.toasts.saveFailed"),
      );
    } finally {
      setGeminiKeyBusy(false);
    }
  };

  const handleTestAnthropicKey = async () => {
    setAnthropicTestBusy(true);
    setAnthropicTestResult(null);
    try {
      const result = await runTestAnthropicKey();
      setAnthropicTestResult(result);
      if (result.ok) {
        toast.success(t("settings.anthropicKey.toasts.testOk", { count: result.modelCount ?? 0 }));
      } else {
        toast.error(result.error ?? t("settings.anthropicKey.toasts.testFailed"));
      }
      await queryClient.invalidateQueries({ queryKey: ["anthropic-key-status"] });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : t("settings.anthropicKey.toasts.testFailed");
      setAnthropicTestResult({
        ok: false,
        error: message,
        modelCount: null,
        testedAt: new Date().toISOString(),
      });
      toast.error(message);
    } finally {
      setAnthropicTestBusy(false);
    }
  };

  const handleTestGeminiKey = async () => {
    setGeminiTestBusy(true);
    setGeminiTestResult(null);
    try {
      const result = await runTestGeminiKey();
      setGeminiTestResult(result);
      if (result.ok) {
        toast.success(t("settings.geminiKey.toasts.testOk", { count: result.modelCount ?? 0 }));
      } else {
        toast.error(result.error ?? t("settings.geminiKey.toasts.testFailed"));
      }
      await queryClient.invalidateQueries({ queryKey: ["gemini-key-status"] });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : t("settings.geminiKey.toasts.testFailed");
      setGeminiTestResult({
        ok: false,
        error: message,
        modelCount: null,
        testedAt: new Date().toISOString(),
      });
      toast.error(message);
    } finally {
      setGeminiTestBusy(false);
    }
  };

  const [defaultModelForm, setDefaultModelForm] = useState({
    claudeModel: "",
    geminiModel: "",
  });
  const [defaultModelsBusy, setDefaultModelsBusy] = useState(false);

  useEffect(() => {
    if (defaultModels) {
      setDefaultModelForm({
        claudeModel: defaultModels.defaultClaudeModel ?? "",
        geminiModel: defaultModels.defaultGeminiModel ?? "",
      });
    }
  }, [defaultModels]);

  const handleSaveDefaultModels = async () => {
    setDefaultModelsBusy(true);
    try {
      await runSaveDefaultModels({
        data: {
          defaultClaudeModel: defaultModelForm.claudeModel || null,
          defaultGeminiModel: defaultModelForm.geminiModel || null,
        },
      });
      toast.success(t("settings.defaultModels.toasts.saved"));
      await queryClient.invalidateQueries({ queryKey: ["default-models"] });
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : t("settings.defaultModels.toasts.saveFailed"),
      );
    } finally {
      setDefaultModelsBusy(false);
    }
  };

  const [pricingRefreshBusy, setPricingRefreshBusy] = useState(false);

  const handleRefreshPricingNow = async () => {
    setPricingRefreshBusy(true);
    try {
      const result = await runRefreshPricingNow();
      if (result.status === "failed") {
        toast.error(t("settings.aiPricing.refresh.toasts.failed"));
      } else {
        toast.success(t("settings.aiPricing.refresh.toasts.done"));
      }
      await queryClient.invalidateQueries({ queryKey: ["ai-model-pricing"] });
      await queryClient.invalidateQueries({ queryKey: ["pricing-refresh-info"] });
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : t("settings.aiPricing.refresh.toasts.failed"),
      );
    } finally {
      setPricingRefreshBusy(false);
    }
  };

  const handleSavePricing = async () => {
    const model = pricingForm.model.trim();
    const inputPrice = Number(pricingForm.inputPrice);
    const outputPrice = Number(pricingForm.outputPrice);
    if (!model || !Number.isFinite(inputPrice) || !Number.isFinite(outputPrice)) {
      toast.error(t("settings.aiPricing.toasts.invalid"));
      return;
    }
    setPricingBusy(true);
    try {
      await runSavePricing({
        data: { model, inputUsdPerMillion: inputPrice, outputUsdPerMillion: outputPrice },
      });
      toast.success(t("settings.aiPricing.toasts.saved"));
      setPricingForm({ model: "", inputPrice: "", outputPrice: "" });
      await queryClient.invalidateQueries({ queryKey: ["ai-model-pricing"] });
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : t("settings.aiPricing.toasts.saveFailed"),
      );
    } finally {
      setPricingBusy(false);
    }
  };

  const handleDeletePricing = async (model: string) => {
    try {
      await runDeletePricing({ data: { model } });
      await queryClient.invalidateQueries({ queryKey: ["ai-model-pricing"] });
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : t("settings.aiPricing.toasts.saveFailed"),
      );
    }
  };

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

      {anthropicKeyLoading ? (
        <Skeleton className="mt-6 h-48 rounded-xl" />
      ) : (
        <Card className="mt-6">
          <CardHeader>
            <CardTitle className="text-base">{t("settings.anthropicKey.title")}</CardTitle>
            <p className="text-sm text-muted-foreground">
              {t("settings.anthropicKey.description")}
            </p>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              {anthropicKeyStatus?.maskedKey ? (
                <>
                  <span className="font-mono text-sm">{anthropicKeyStatus.maskedKey}</span>
                  <Badge
                    variant={
                      anthropicKeyStatus.lastVerifyStatus === "ok" ? "outline" : "destructive"
                    }
                  >
                    {anthropicKeyStatus.lastVerifyStatus === "ok"
                      ? t("settings.anthropicKey.verified")
                      : t("settings.anthropicKey.verifyFailed")}
                  </Badge>
                </>
              ) : anthropicKeyStatus?.envFallbackOnly ? (
                <Badge variant="outline">{t("settings.anthropicKey.envFallback")}</Badge>
              ) : (
                <Badge variant="destructive">{t("settings.anthropicKey.notConfigured")}</Badge>
              )}
              <Button
                size="sm"
                variant="outline"
                onClick={() => void handleTestAnthropicKey()}
                disabled={
                  anthropicTestBusy ||
                  (!anthropicKeyStatus?.maskedKey && !anthropicKeyStatus?.envFallbackOnly)
                }
              >
                {anthropicTestBusy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {t("settings.anthropicKey.testNow")}
              </Button>
            </div>
            {anthropicKeyStatus?.lastVerifiedAt && (
              <p className="text-xs text-muted-foreground">
                {t("settings.anthropicKey.lastVerified", {
                  when: formatDateTime(anthropicKeyStatus.lastVerifiedAt),
                })}
              </p>
            )}
            {anthropicTestResult && (
              <div
                className={`flex items-start gap-2 rounded-lg border p-3 text-sm ${
                  anthropicTestResult.ok
                    ? "border-success/30 bg-success/10 text-success"
                    : "border-destructive/30 bg-destructive/10 text-destructive"
                }`}
              >
                {anthropicTestResult.ok ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                ) : (
                  <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
                )}
                <div>
                  <p className="font-medium">
                    {anthropicTestResult.ok
                      ? t("settings.anthropicKey.testResultOk", {
                          count: anthropicTestResult.modelCount ?? 0,
                        })
                      : t("settings.anthropicKey.testResultFailed")}
                  </p>
                  {anthropicTestResult.error && <p className="mt-1">{anthropicTestResult.error}</p>}
                  <p className="mt-1 text-xs opacity-80">
                    {t("settings.anthropicKey.testedAt", {
                      when: formatDateTime(anthropicTestResult.testedAt),
                    })}
                  </p>
                </div>
              </div>
            )}
            <div className="flex gap-2">
              <Input
                type="password"
                placeholder="sk-ant-..."
                value={anthropicKeyInput}
                onChange={(e) => setAnthropicKeyInput(e.target.value)}
                autoComplete="off"
              />
              <Button onClick={() => void handleSaveAnthropicKey()} disabled={anthropicKeyBusy}>
                {anthropicKeyBusy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {t("settings.anthropicKey.submit")}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">{t("settings.anthropicKey.hint")}</p>
          </CardContent>
        </Card>
      )}

      {geminiKeyLoading ? (
        <Skeleton className="mt-6 h-48 rounded-xl" />
      ) : (
        <Card className="mt-6">
          <CardHeader>
            <CardTitle className="text-base">{t("settings.geminiKey.title")}</CardTitle>
            <p className="text-sm text-muted-foreground">{t("settings.geminiKey.description")}</p>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              {geminiKeyStatus?.maskedKey ? (
                <>
                  <span className="font-mono text-sm">{geminiKeyStatus.maskedKey}</span>
                  <Badge
                    variant={geminiKeyStatus.lastVerifyStatus === "ok" ? "outline" : "destructive"}
                  >
                    {geminiKeyStatus.lastVerifyStatus === "ok"
                      ? t("settings.geminiKey.verified")
                      : t("settings.geminiKey.verifyFailed")}
                  </Badge>
                </>
              ) : geminiKeyStatus?.envFallbackOnly ? (
                <Badge variant="outline">{t("settings.geminiKey.envFallback")}</Badge>
              ) : (
                <Badge variant="destructive">{t("settings.geminiKey.notConfigured")}</Badge>
              )}
              <Button
                size="sm"
                variant="outline"
                onClick={() => void handleTestGeminiKey()}
                disabled={
                  geminiTestBusy ||
                  (!geminiKeyStatus?.maskedKey && !geminiKeyStatus?.envFallbackOnly)
                }
              >
                {geminiTestBusy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {t("settings.geminiKey.testNow")}
              </Button>
            </div>
            {geminiKeyStatus?.lastVerifiedAt && (
              <p className="text-xs text-muted-foreground">
                {t("settings.geminiKey.lastVerified", {
                  when: formatDateTime(geminiKeyStatus.lastVerifiedAt),
                })}
              </p>
            )}
            {geminiTestResult && (
              <div
                className={`flex items-start gap-2 rounded-lg border p-3 text-sm ${
                  geminiTestResult.ok
                    ? "border-success/30 bg-success/10 text-success"
                    : "border-destructive/30 bg-destructive/10 text-destructive"
                }`}
              >
                {geminiTestResult.ok ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                ) : (
                  <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
                )}
                <div>
                  <p className="font-medium">
                    {geminiTestResult.ok
                      ? t("settings.geminiKey.testResultOk", {
                          count: geminiTestResult.modelCount ?? 0,
                        })
                      : t("settings.geminiKey.testResultFailed")}
                  </p>
                  {geminiTestResult.error && <p className="mt-1">{geminiTestResult.error}</p>}
                  <p className="mt-1 text-xs opacity-80">
                    {t("settings.geminiKey.testedAt", {
                      when: formatDateTime(geminiTestResult.testedAt),
                    })}
                  </p>
                </div>
              </div>
            )}
            <div className="flex gap-2">
              <Input
                type="password"
                placeholder="AIza… oder AQ.…"
                value={geminiKeyInput}
                onChange={(e) => setGeminiKeyInput(e.target.value)}
                autoComplete="off"
              />
              <Button onClick={() => void handleSaveGeminiKey()} disabled={geminiKeyBusy}>
                {geminiKeyBusy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {t("settings.geminiKey.submit")}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">{t("settings.geminiKey.hint")}</p>
          </CardContent>
        </Card>
      )}

      {defaultModelsLoading ? (
        <Skeleton className="mt-6 h-64 rounded-xl" />
      ) : (
        <Card className="mt-6">
          <CardHeader>
            <CardTitle className="text-base">{t("settings.defaultModels.title")}</CardTitle>
            <p className="text-sm text-muted-foreground">
              {t("settings.defaultModels.description")}
            </p>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>{t("settings.defaultModels.claudeLabel")}</Label>
                <Select
                  value={defaultModelForm.claudeModel || "__default"}
                  onValueChange={(v) =>
                    setDefaultModelForm({
                      ...defaultModelForm,
                      claudeModel: v === "__default" ? "" : v,
                    })
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__default">
                      {t("settings.defaultModels.claudeDefaultOption")}
                    </SelectItem>
                    {claudeModelsError ? (
                      <div className="px-2 py-1.5 text-xs text-destructive">
                        {t("settings.defaultModels.claudeError", { error: claudeModelsError })}
                      </div>
                    ) : (
                      claudeModels.map((m) => (
                        <SelectItem key={m.id} value={m.id}>
                          {m.displayName}
                        </SelectItem>
                      ))
                    )}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>{t("settings.defaultModels.geminiLabel")}</Label>
                <Select
                  value={defaultModelForm.geminiModel || "__default"}
                  onValueChange={(v) =>
                    setDefaultModelForm({
                      ...defaultModelForm,
                      geminiModel: v === "__default" ? "" : v,
                    })
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__default">
                      {t("settings.defaultModels.geminiDefaultOption")}
                    </SelectItem>
                    {geminiModelsError ? (
                      <div className="px-2 py-1.5 text-xs text-destructive">
                        {t("settings.defaultModels.geminiError", { error: geminiModelsError })}
                      </div>
                    ) : (
                      geminiModels.map((m) => (
                        <SelectItem key={m.id} value={m.id}>
                          {m.displayName}
                        </SelectItem>
                      ))
                    )}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <p className="text-xs text-muted-foreground">{t("settings.defaultModels.hint")}</p>
            <Button onClick={() => void handleSaveDefaultModels()} disabled={defaultModelsBusy}>
              {defaultModelsBusy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t("settings.defaultModels.submit")}
            </Button>
          </CardContent>
        </Card>
      )}

      {aiPricingLoading ? (
        <Skeleton className="mt-6 h-64 rounded-xl" />
      ) : (
        <Card className="mt-6">
          <CardHeader>
            <CardTitle className="text-base">{t("settings.aiPricing.title")}</CardTitle>
            <p className="text-sm text-muted-foreground">{t("settings.aiPricing.description")}</p>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border px-4 py-3">
              <Button
                size="sm"
                variant="outline"
                onClick={() => void handleRefreshPricingNow()}
                disabled={pricingRefreshBusy}
              >
                {pricingRefreshBusy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {t("settings.aiPricing.refresh.button")}
              </Button>
              {pricingRefreshInfo?.lastRefreshStatus && (
                <Badge
                  variant={
                    pricingRefreshInfo.lastRefreshStatus === "ok" ? "outline" : "destructive"
                  }
                >
                  {pricingRefreshInfo.lastRefreshStatus === "ok"
                    ? t("settings.aiPricing.refresh.statusOk")
                    : pricingRefreshInfo.lastRefreshStatus === "partial"
                      ? t("settings.aiPricing.refresh.statusPartial")
                      : t("settings.aiPricing.refresh.statusFailed")}
                </Badge>
              )}
              <span className="text-xs text-muted-foreground">
                {pricingRefreshInfo?.lastRefreshedAt
                  ? t("settings.aiPricing.refresh.lastRefreshed", {
                      when: formatDateTime(pricingRefreshInfo.lastRefreshedAt),
                    })
                  : t("settings.aiPricing.refresh.neverRefreshed")}
              </span>
              {pricingRefreshInfo?.lastRefreshSummary && (
                <p className="w-full text-xs text-muted-foreground">
                  {pricingRefreshInfo.lastRefreshSummary}
                </p>
              )}
              <p className="w-full text-xs text-muted-foreground">
                {t("settings.aiPricing.refresh.hint")}
              </p>
            </div>
            {(aiPricing ?? []).length > 0 && (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("settings.aiPricing.table.model")}</TableHead>
                    <TableHead className="text-right">
                      {t("settings.aiPricing.table.inputPrice")}
                    </TableHead>
                    <TableHead className="text-right">
                      {t("settings.aiPricing.table.outputPrice")}
                    </TableHead>
                    <TableHead>{t("settings.aiPricing.table.updatedAt")}</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(aiPricing ?? []).map((row) => (
                    <TableRow key={row.model}>
                      <TableCell className="font-mono text-sm">{row.model}</TableCell>
                      <TableCell className="text-right">
                        ${row.input_usd_per_million.toFixed(2)}
                      </TableCell>
                      <TableCell className="text-right">
                        ${row.output_usd_per_million.toFixed(2)}
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {formatDateTime(row.updated_at)}
                      </TableCell>
                      <TableCell>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => void handleDeletePricing(row.model)}
                          aria-label={t("settings.aiPricing.deleteAria")}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}

            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-2">
                <Label>{t("settings.aiPricing.form.model")}</Label>
                <Input
                  placeholder="claude-haiku-4-5-20251001"
                  value={pricingForm.model}
                  onChange={(e) => setPricingForm({ ...pricingForm, model: e.target.value })}
                />
                <p className="text-xs text-muted-foreground">
                  {t("settings.aiPricing.form.modelHint")}
                </p>
              </div>
              <div className="space-y-2">
                <Label>{t("settings.aiPricing.form.inputPrice")}</Label>
                <Input
                  type="number"
                  min={0}
                  step="0.01"
                  value={pricingForm.inputPrice}
                  onChange={(e) => setPricingForm({ ...pricingForm, inputPrice: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label>{t("settings.aiPricing.form.outputPrice")}</Label>
                <Input
                  type="number"
                  min={0}
                  step="0.01"
                  value={pricingForm.outputPrice}
                  onChange={(e) => setPricingForm({ ...pricingForm, outputPrice: e.target.value })}
                />
              </div>
            </div>
            <p className="text-xs text-muted-foreground">{t("settings.aiPricing.hint")}</p>
            <Button onClick={() => void handleSavePricing()} disabled={pricingBusy}>
              {pricingBusy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t("settings.aiPricing.form.submit")}
            </Button>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
