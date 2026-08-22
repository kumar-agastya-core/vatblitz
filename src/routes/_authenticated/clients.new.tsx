import { useQuery } from "@tanstack/react-query";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { ArrowLeft, ArrowRight, Check, Loader2, PlugZap, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  createClient,
  getTemplateSuggestion,
  previewContactsImport,
  testApiKey,
} from "@/lib/clients.functions";
import { listCategories } from "@/lib/categories.functions";
import type { LexwareContact } from "@/lib/lexware.server";
import { APP_NAME, BUSINESS_TYPES, LEGAL_FORMS, SCHEDULES } from "@/lib/constants";

export const Route = createFileRoute("/_authenticated/clients/new")({
  head: () => ({
    meta: [
      { title: `Mandant anlegen — ${APP_NAME}` },
      { name: "description", content: "Neuen Mandanten mit Lexware-Anbindung einrichten." },
      { property: "og:title", content: `Mandant anlegen — ${APP_NAME}` },
      { property: "og:description", content: "Neuen Mandanten mit Lexware-Anbindung einrichten." },
    ],
  }),
  component: NewClientWizard,
});

const STEPS = ["Geschäftsdaten", "Lexware-Verbindung", "Kategorien", "Kontakte & Abschluss"];

type ConnectionTestResult = {
  companyName: string | null;
  zuPruefenCategory: { id: string; name: string } | null;
};

function NewClientWizard() {
  const navigate = useNavigate();
  const runTestApiKey = useServerFn(testApiKey);
  const runPreviewContacts = useServerFn(previewContactsImport);
  const runTemplateSuggestion = useServerFn(getTemplateSuggestion);
  const runCreateClient = useServerFn(createClient);
  const fetchCategories = useServerFn(listCategories);

  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);

  // Step 1
  const [name, setName] = useState("");
  const [legalForm, setLegalForm] = useState("");
  const [businessType, setBusinessType] = useState("");
  const [ownVatId, setOwnVatId] = useState("");
  const [ownIbans, setOwnIbans] = useState("");

  // Step 2
  const [apiKey, setApiKey] = useState("");
  const [testResult, setTestResult] = useState<ConnectionTestResult | null>(null);

  // Step 3
  const [categoryIds, setCategoryIds] = useState<string[]>([]);

  // Step 4
  const [contacts, setContacts] = useState<LexwareContact[]>([]);
  const [duplicates, setDuplicates] = useState<string[][]>([]);
  const [contactsLoaded, setContactsLoaded] = useState(false);
  const [schedule, setSchedule] = useState("manual_only");
  const [activate, setActivate] = useState(true);

  const { data: categoryData } = useQuery({
    queryKey: ["all-categories"],
    queryFn: () => fetchCategories(),
  });

  const allCategories = categoryData?.categories ?? [];

  const canContinue =
    step === 0
      ? name.trim().length > 0
      : step === 1
        ? testResult != null
        : step === 2
          ? categoryIds.length > 0
          : true;

  const handleTestConnection = async () => {
    setBusy(true);
    try {
      const result = await runTestApiKey({ data: { apiKey } });
      setTestResult(result);
      toast.success(
        result.companyName
          ? `Verbindung OK — ${result.companyName}`
          : "Verbindung erfolgreich",
      );
    } catch (error) {
      setTestResult(null);
      toast.error(error instanceof Error ? error.message : "Verbindung fehlgeschlagen");
    } finally {
      setBusy(false);
    }
  };

  const handleApplyTemplate = async () => {
    if (!businessType) return;
    try {
      const { categoryIds: ids } = await runTemplateSuggestion({
        data: { businessType },
      });
      if (ids.length > 0) {
        setCategoryIds(ids);
        toast.success(`Vorlage angewendet (${ids.length} Kategorien)`);
      } else {
        toast.info("Keine Vorlage für diesen Geschäftstyp");
      }
    } catch {
      toast.error("Vorlage konnte nicht geladen werden");
    }
  };

  const handleLoadContacts = async () => {
    setBusy(true);
    try {
      const result = await runPreviewContacts({ data: { apiKey } });
      setContacts(result.contacts);
      setDuplicates(result.duplicates);
      setContactsLoaded(true);
      toast.success(`${result.contacts.length} Kontakte gefunden`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Kontakte konnten nicht geladen werden");
    } finally {
      setBusy(false);
    }
  };

  const handleCreate = async () => {
    setBusy(true);
    try {
      const { id } = await runCreateClient({
        data: {
          name: name.trim(),
          legalForm,
          businessType,
          ownVatId,
          ownIbans: ownIbans
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
          apiKey,
          zuPruefenCategoryId: testResult?.zuPruefenCategory?.id ?? null,
          categoryIds,
          schedule,
          activate,
          contacts,
        },
      });
      toast.success("Mandant angelegt");
      await navigate({ to: "/clients/$id", params: { id } });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Anlage fehlgeschlagen");
    } finally {
      setBusy(false);
    }
  };

  const handleNext = async () => {
    if (step === 3) {
      await handleCreate();
      return;
    }
    setStep(step + 1);
  };

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="Mandant anlegen"
        description={`Schritt ${step + 1} von ${STEPS.length}: ${STEPS[step]}`}
      />

      <div className="mb-6 flex gap-2">
        {STEPS.map((label, i) => (
          <div key={label} className="flex-1">
            <div
              className={
                i <= step
                  ? "h-1.5 rounded-full bg-primary"
                  : "h-1.5 rounded-full bg-muted"
              }
            />
            <p className="mt-1 hidden text-xs text-muted-foreground sm:block">{label}</p>
          </div>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{STEPS[step]}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {step === 0 && (
            <>
              <div className="space-y-2">
                <Label htmlFor="name">Mandanten-Name *</Label>
                <Input
                  id="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Muster GmbH"
                />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label>Rechtsform</Label>
                  <Select value={legalForm} onValueChange={setLegalForm}>
                    <SelectTrigger>
                      <SelectValue placeholder="Wählen …" />
                    </SelectTrigger>
                    <SelectContent>
                      {LEGAL_FORMS.map((f) => (
                        <SelectItem key={f} value={f}>
                          {f}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label>Geschäftstyp</Label>
                  <Select value={businessType} onValueChange={setBusinessType}>
                    <SelectTrigger>
                      <SelectValue placeholder="Wählen …" />
                    </SelectTrigger>
                    <SelectContent>
                      {BUSINESS_TYPES.map((t) => (
                        <SelectItem key={t.value} value={t.value}>
                          {t.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="ownVatId">Eigene USt-IdNr.</Label>
                <Input
                  id="ownVatId"
                  value={ownVatId}
                  onChange={(e) => setOwnVatId(e.target.value)}
                  placeholder="DE123456789"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="ownIbans">Eigene IBANs (kommagetrennt)</Label>
                <Input
                  id="ownIbans"
                  value={ownIbans}
                  onChange={(e) => setOwnIbans(e.target.value)}
                  placeholder="DE89 3704 0044 0532 0130 00, …"
                />
                <p className="text-xs text-muted-foreground">
                  Wird genutzt, um eigene Überweisungen von echten Lieferantenbelegen zu unterscheiden.
                </p>
              </div>
            </>
          )}

          {step === 1 && (
            <>
              <div className="space-y-2">
                <Label htmlFor="apiKey">Lexware API-Schlüssel *</Label>
                <Input
                  id="apiKey"
                  type="password"
                  value={apiKey}
                  onChange={(e) => {
                    setApiKey(e.target.value);
                    setTestResult(null);
                  }}
                  placeholder="Lexware Office → Einstellungen → API"
                />
                <p className="text-xs text-muted-foreground">
                  Wird verschlüsselt gespeichert und niemals im Browser protokolliert.
                </p>
              </div>
              <Button
                variant="outline"
                onClick={() => void handleTestConnection()}
                disabled={busy || apiKey.length < 8}
              >
                {busy ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <PlugZap className="mr-2 h-4 w-4" />
                )}
                Verbindung testen
              </Button>
              {testResult && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200">
                  <p className="flex items-center gap-2 font-medium">
                    <Check className="h-4 w-4" /> Verbindung erfolgreich
                  </p>
                  {testResult.companyName && <p className="mt-1">Unternehmen: {testResult.companyName}</p>}
                  <p className="mt-1">
                    {testResult.zuPruefenCategory
                      ? `„Zu prüfen"-Kategorie gefunden: ${testResult.zuPruefenCategory.name}`
                      : "Keine „Zu prüfen"-Kategorie gefunden — bitte in Lexware anlegen."}
                  </p>
                </div>
              )}
            </>
          )}

          {step === 2 && (
            <>
              <div className="flex items-center justify-between">
                <p className="text-sm text-muted-foreground">
                  Welche Kategorien darf die Automatisierung für diesen Mandanten verwenden?
                </p>
                {businessType && (
                  <Button variant="outline" size="sm" onClick={() => void handleApplyTemplate()}>
                    Vorlage „{BUSINESS_TYPES.find((t) => t.value === businessType)?.label}" anwenden
                  </Button>
                )}
              </div>
              <div className="max-h-80 space-y-1 overflow-y-auto rounded-lg border border-border p-3">
                {allCategories.length === 0 ? (
                  <p className="py-6 text-center text-sm text-muted-foreground">
                    Keine Kategorien vorhanden — synchronisiere sie später auf der Kategorien-Seite.
                  </p>
                ) : (
                  allCategories.map((cat) => (
                    <label
                      key={cat.id}
                      className="flex cursor-pointer items-center gap-3 rounded-md px-2 py-1.5 hover:bg-accent"
                    >
                      <Checkbox
                        checked={categoryIds.includes(cat.id)}
                        onCheckedChange={(checked) =>
                          setCategoryIds((prev) =>
                            checked === true
                              ? [...prev, cat.id]
                              : prev.filter((id) => id !== cat.id),
                          )
                        }
                      />
                      <span className="flex-1 text-sm">{cat.name}</span>
                      <Badge variant="outline" className="text-xs">
                        {cat.group_name}
                      </Badge>
                    </label>
                  ))
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                {categoryIds.length} Kategorien ausgewählt
              </p>
            </>
          )}

          {step === 3 && (
            <>
              <div className="flex items-center justify-between">
                <p className="text-sm text-muted-foreground">
                  Lieferanten-Kontakte aus Lexware übernehmen (für USt-IdNr.-Prüfung und §13b-Erkennung).
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void handleLoadContacts()}
                  disabled={busy}
                >
                  {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                  Kontakte laden
                </Button>
              </div>

              {contactsLoaded && (
                <>
                  <div className="max-h-64 space-y-1 overflow-y-auto rounded-lg border border-border p-3">
                    {contacts.length === 0 ? (
                      <p className="py-4 text-center text-sm text-muted-foreground">
                        Keine Kontakte gefunden.
                      </p>
                    ) : (
                      contacts.map((c) => {
                        const isDupe = duplicates.some((group) => group.includes(c.id));
                        return (
                          <div
                            key={c.id}
                            className="flex items-center gap-3 rounded-md px-2 py-1.5 text-sm"
                          >
                            <span className="flex-1 truncate">{c.name}</span>
                            {c.vatId ? (
                              <span className="text-xs text-muted-foreground">{c.vatId}</span>
                            ) : (
                              <Badge variant="outline" className="border-amber-300 text-xs text-amber-600">
                                Keine USt-IdNr.
                              </Badge>
                            )}
                            {isDupe && (
                              <Badge variant="outline" className="text-xs">
                                Duplikat bereinigt
                              </Badge>
                            )}
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7"
                              aria-label={`${c.name} entfernen`}
                              onClick={() =>
                                setContacts((prev) => prev.filter((x) => x.id !== c.id))
                              }
                            >
                              <Trash2 className="h-3.5 w-3.5 text-muted-foreground" />
                            </Button>
                          </div>
                        );
                      })
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {contacts.length} Kontakte werden übernommen.
                  </p>
                </>
              )}

              <div className="grid gap-4 border-t border-border pt-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label>Automatisierungs-Rhythmus</Label>
                  <Select value={schedule} onValueChange={setSchedule}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {SCHEDULES.map((s) => (
                        <SelectItem key={s.value} value={s.value}>
                          {s.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex items-center justify-between rounded-lg border border-border px-4 py-2">
                  <div>
                    <p className="text-sm font-medium">Direkt aktivieren</p>
                    <p className="text-xs text-muted-foreground">
                      Sonst Status „Onboarding"
                    </p>
                  </div>
                  <Switch checked={activate} onCheckedChange={setActivate} />
                </div>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <div className="mt-4 flex justify-between">
        <Button
          variant="outline"
          onClick={() => (step === 0 ? navigate({ to: "/clients" }) : setStep(step - 1))}
          disabled={busy}
        >
          <ArrowLeft className="mr-2 h-4 w-4" /> Zurück
        </Button>
        <Button onClick={() => void handleNext()} disabled={!canContinue || busy}>
          {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          {step === 3 ? "Mandant anlegen" : "Weiter"}
          {step < 3 && <ArrowRight className="ml-2 h-4 w-4" />}
        </Button>
      </div>
    </div>
  );
}
