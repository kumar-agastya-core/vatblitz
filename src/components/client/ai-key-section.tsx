// Client-level "Claude API" section: this client's own Anthropic API key (every Claude-API call for this client -
// delivery-plugin PDF parsing, the vendor-invoice extractor - uses it, never a firm-level key, per client-ai-key.ts)
// plus a live token-usage readout pulled straight from Anthropic's own Usage & Cost Analytics API (not a number we
// tally ourselves from our own calls), filtered to this client's key id.
"use client";
import { useState } from "react";
import { toast } from "sonner";
import { t } from "@/lib/i18n";
import { api, useApi } from "@/lib/client";
import { can } from "@/lib/can";
import { Btn, Card, Chip, Empty, ErrorBox, Field, Loading, Metric } from "@/components/app-ui";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Input } from "@/components/ui/input";
import { TriangleAlert } from "lucide-react";

function fmtTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)} Mio.`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)} Tsd.`;
  return String(n);
}

export function AiKeySection({ id, role }: { id: string; role?: string }) {
  const keyInfo = useApi<{ configured: boolean; keyId: string | null }>(`/clients/${id}/ai-key`);
  const usage = useApi<{ configured: boolean; adminKeyConfigured: boolean; keyId?: string; hoursBack?: number; dataRefreshedAt?: string | null; hours: { startingAt: string; requests: number; inputTokens: number; outputTokens: number; totalTokens: number }[]; totals: { requests: number; inputTokens: number; outputTokens: number; totalTokens: number } | null }>(`/clients/${id}/ai-usage`);
  const [apiKey, setApiKey] = useState(""); const [keyId, setKeyId] = useState(""); const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  const edit = can(role, "plugins");

  if (keyInfo.loading) return <Loading />;
  if (keyInfo.error) return <ErrorBox e={keyInfo.error} />;

  const save = async () => {
    setBusy(true); setErr("");
    try { await api(`/clients/${id}/ai-key`, { method: "PUT", body: { apiKey, keyId } }); toast.success(t("Claude-API-Key gespeichert")); setApiKey(""); setKeyId(""); keyInfo.reload(); usage.reload(); }
    catch (e: any) { setErr(e.message); }
    setBusy(false);
  };
  const clear = async () => {
    if (!confirm(t("Key wirklich entfernen? Uploads und die Rechnungs-Automatisierung für diesen Mandanten funktionieren danach nicht mehr, bis ein neuer Key hinterlegt wird."))) return;
    try { await api(`/clients/${id}/ai-key`, { method: "DELETE" }); toast.success(t("Key entfernt")); keyInfo.reload(); usage.reload(); } catch (e: any) { toast.error(e.message); }
  };

  return <div className="space-y-4">
    <Card title={t("Claude-API-Key")}>
      <p className="mb-3 text-sm text-muted-foreground">{t("Jeder Mandant bekommt seinen eigenen Claude-API-Key – darüber laufen alle KI-Aufrufe für diesen Mandanten (Beleg-Auslesen, PDF-Abrechnungen bei Lieferando/Wolt/Uber Eats). Ohne eigenen Key funktionieren diese Funktionen für diesen Mandanten nicht; es gibt keinen automatischen Rückgriff auf einen gemeinsamen Key.")}</p>
      {keyInfo.data!.configured
        ? <div className="mb-3 flex flex-wrap items-center gap-2"><Chip t="green">{t("Key hinterlegt")}</Chip><span className="font-mono text-xs text-muted-foreground">{keyInfo.data!.keyId}</span>{edit && <Btn v="danger" onClick={clear}>{t("Entfernen")}</Btn>}</div>
        : <Alert className="mb-3"><TriangleAlert className="size-4" /><AlertDescription>{t("Noch kein Key hinterlegt – Uploads und die Automatisierung sind für diesen Mandanten blockiert.")}</AlertDescription></Alert>}
      {edit && <div className="grid max-w-xl gap-3">
        <Field label={t("API-Key (sk-ant-...)")}><Input type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder="sk-ant-api03-..." /></Field>
        <Field label={t("Key-ID (apikey_..., aus der Anthropic Console)")} error={err}><Input value={keyId} onChange={(e) => setKeyId(e.target.value)} placeholder="apikey_01..." /></Field>
        <p className="text-xs text-muted-foreground">{t("Beides finden Sie in der Anthropic Console unter API Keys: der Key selbst beim Erstellen (nur einmal sichtbar), die Key-ID dauerhaft in der Liste.")}</p>
        <div><Btn v="primary" disabled={!apiKey.trim() || !keyId.trim() || busy} onClick={save}>{keyInfo.data!.configured ? t("Key ersetzen") : t("Speichern")}</Btn></div>
      </div>}
      {!edit && <p className="text-sm text-muted-foreground">{t("Nur Admin kann den Key ändern")}</p>}
    </Card>

    <Card title={t("Token-Nutzung (letzte 24 Std.)")}>
      {usage.loading ? <Loading /> : usage.error ? <ErrorBox e={usage.error} /> : !usage.data!.configured
        ? <Empty>{t("Erst einen Key hinterlegen, um die Nutzung zu sehen")}</Empty>
        : !usage.data!.adminKeyConfigured
        ? <Alert><TriangleAlert className="size-4" /><AlertDescription>{t("ANTHROPIC_ADMIN_API_KEY ist firmweit nicht konfiguriert – ohne einen Admin-API-Key der Organisation kann die echte Nutzung nicht von Anthropic abgerufen werden.")}</AlertDescription></Alert>
        : <>
          <div className="mb-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Metric label={t("Anfragen")} value={String(usage.data!.totals?.requests ?? 0)} />
            <Metric label={t("Input-Tokens")} value={fmtTokens(usage.data!.totals?.inputTokens ?? 0)} />
            <Metric label={t("Output-Tokens")} value={fmtTokens(usage.data!.totals?.outputTokens ?? 0)} />
            <Metric label={t("Tokens gesamt")} value={fmtTokens(usage.data!.totals?.totalTokens ?? 0)} />
          </div>
          <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>{t("Direkt aus der Anthropic Usage & Cost Analytics API, gefiltert auf diesen Mandanten.")}{usage.data!.dataRefreshedAt && ` · ${t("Stand: {d}", { d: new Date(usage.data!.dataRefreshedAt).toLocaleString() })}`}</span>
            <Btn onClick={() => usage.reload()}>{t("Aktualisieren")}</Btn>
          </div>
        </>}
    </Card>
  </div>;
}
