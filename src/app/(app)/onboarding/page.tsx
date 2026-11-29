"use client";
import { t } from "@/lib/i18n";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api, useApi } from "@/lib/client";
import { Btn, Card, Chip, Field, inputCls } from "@/components/app-ui";
import { L } from "@/lib/labels";

const STEPS = ["Basisdaten", "Buchführung", "Umsatzsteuer", "Quellsystem", "Team", "Plugins", "Prüfen"];
const DRAFT = "vb_onboarding_draft";
const init = { name: "", legalForm: "", industryTag: "", accountingMethod: "", fiscalYearStartMonth: 1, skrVersion: "SKR03", filingFrequency: "monthly", kleinunternehmer: false, effectiveFrom: new Date().getFullYear() + "-01-01", effectiveTo: "", standardRate: 19, reducedRate: 7, sourceSystem: "lexoffice", credentials: {} as Record<string, string>, bookkeeperId: "", reviewerId: "", plugins: {} as Record<string, Record<string, string>> };

export default function Onboarding() {
  const r = useRouter(); const [step, setStep] = useState(0); const [f, setF] = useState(init); const [err, setErr] = useState<Record<string, string>>({}); const [conn, setConn] = useState<null | { ok: boolean; msg?: string }>(null); const [saveMsg, setSaveMsg] = useState("");
  const users = useApi<any[]>("/users"); const plugins = useApi<any[]>("/plugins");
  useEffect(() => { try { const d = localStorage.getItem(DRAFT); if (d) setF({ ...init, ...JSON.parse(d) }); } catch {} }, []);
  const up = (p: Partial<typeof init>) => { setF({ ...f, ...p }); setConn(null); };
  const suggested = ["gmbh", "ug", "ohg", "kg"].includes(f.legalForm) ? "bilanzierung" : "eur";
  useEffect(() => { if (f.legalForm && !f.accountingMethod) setF((x) => ({ ...x, accountingMethod: suggested })); }, [f.legalForm]);
  const validate = () => { const e: Record<string, string> = {};
    if (step === 0) { if (!f.name.trim() || f.name.length > 255) e.name = t("Name erforderlich (1–255 Zeichen)"); if (!f.legalForm) e.legalForm = t("Rechtsform erforderlich"); if (!f.industryTag) e.industryTag = t("Branche erforderlich"); }
    if (step === 3 && !conn?.ok) e.conn = t("Verbindung muss erfolgreich getestet werden"); setErr(e); return !Object.keys(e).length; };
  const testConn = async () => { // client-side call goes through reauth-free test: use POST /clients dry? -> dedicated check
    const res = await fetch("/api/v1/integrations/test", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sourceSystem: f.sourceSystem, credentials: f.credentials }) }); const j = await res.json(); setConn(res.ok ? { ok: true } : { ok: false, msg: j.error }); if (res.ok) setErr(({ conn: _c, ...rest }) => rest); };
  const create = async () => { try {
    await api("/clients", { method: "POST", body: { name: f.name, legalForm: f.legalForm, industryTag: f.industryTag, accountingMethod: f.accountingMethod, fiscalYearStartMonth: f.fiscalYearStartMonth, skrVersion: f.skrVersion,
      vatProfiles: [{ filingFrequency: f.filingFrequency, kleinunternehmer: f.kleinunternehmer, effectiveFrom: f.effectiveFrom, effectiveTo: f.effectiveTo || null, standardRate: f.standardRate, reducedRate: f.reducedRate }],
      integration: { sourceSystem: f.sourceSystem, credentials: f.credentials }, bookkeeperId: f.bookkeeperId || undefined, reviewerId: f.reviewerId || undefined,
      plugins: Object.entries(f.plugins).map(([pluginId, credentials]) => ({ pluginId, credentials })) } });
    localStorage.removeItem(DRAFT); r.push("/clients");
  } catch (e: any) { const fe = e.body?.details?.fieldErrors ?? e.body?.fieldErrors ?? {}; setErr({ submit: e.message + " " + Object.values(fe).flat().join("; ") }); const first = fe.name || fe.legalForm ? 0 : fe.vatProfiles ? 2 : fe.integration ? 3 : fe.plugins ? 5 : null; if (first !== null) setStep(first); } };
  const bks = (users.data ?? []).filter((u) => u.role === "bookkeeper"), revs = (users.data ?? []).filter((u) => u.role === "reviewer");
  const credFields = f.sourceSystem === "lexoffice" ? [["apiKey", t("API-Schlüssel")]] : [["exportPath", t("Exportdatei / Pfad")]];
  return <div className="mx-auto max-w-2xl">
    <h1 className="mb-2 text-2xl font-semibold">{t("Mandanten-Onboarding")}</h1>
    <ol className="mb-6 flex flex-wrap items-center gap-x-2 gap-y-2 text-sm" aria-label={t("Schritt")}>{STEPS.map((st, i) => <li key={st} className="flex items-center gap-2">
      <button type="button" disabled={i > step} onClick={() => setStep(i)} className={`flex items-center gap-2 rounded-full border px-2.5 py-1 ${i === step ? "border-primary bg-primary text-primary-foreground" : i < step ? "bg-accent text-accent-foreground" : "text-muted-foreground"}`}>
        <span className="flex size-5 items-center justify-center rounded-full bg-background/20 text-xs">{i < step ? "✓" : i + 1}</span><span className="hidden sm:inline">{t(st)}</span></button>{i < STEPS.length - 1 && <span className="h-px w-4 bg-border" />}</li>)}</ol>
    <Card>
      {step === 0 && <><Field label={t("Mandantenname")} error={err.name}><input className={inputCls} value={f.name} onChange={(e) => up({ name: e.target.value })} /></Field>
        <Field label={t("Rechtsform")} error={err.legalForm}><select className={inputCls} value={f.legalForm} onChange={(e) => up({ legalForm: e.target.value })}><option value="">{t("Wählen…")}</option>{Object.entries(L.legalForm).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
        <Field label={t("Branche / Geschäftstyp")} error={err.industryTag}><input className={inputCls} value={f.industryTag} onChange={(e) => up({ industryTag: e.target.value })} placeholder={t("z. B. ecommerce, restaurant")} /></Field></>}
      {step === 1 && <><Field label={t("Buchführungsart (Vorschlag: {s})", { s: (L.accounting as any)[suggested] })}><select className={inputCls} value={f.accountingMethod} onChange={(e) => up({ accountingMethod: e.target.value })}>{Object.entries(L.accounting).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
        <Field label={t("Geschäftsjahr beginnt im Monat")}><input type="number" min={1} max={12} className={inputCls} value={f.fiscalYearStartMonth} onChange={(e) => up({ fiscalYearStartMonth: +e.target.value })} /></Field>
        <Field label={t("Kontenrahmen")}><select className={inputCls} value={f.skrVersion} onChange={(e) => up({ skrVersion: e.target.value })}><option>{t("SKR03")}</option><option>{t("SKR04")}</option></select></Field></>}
      {step === 2 && <><Field label={t("Voranmeldungszeitraum")}><select className={inputCls} value={f.filingFrequency} onChange={(e) => up({ filingFrequency: e.target.value })}>{Object.entries(L.vatFreq).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
        <label className="mb-3 flex gap-2 text-sm"><input type="checkbox" checked={f.kleinunternehmer} onChange={(e) => up({ kleinunternehmer: e.target.checked })} />{t("Kleinunternehmer (§ 19 UStG)")}</label>
        <div className="grid grid-cols-2 gap-2"><Field label={t("Gültig ab")}><input type="date" className={inputCls} value={f.effectiveFrom} onChange={(e) => up({ effectiveFrom: e.target.value })} /></Field><Field label={t("Gültig bis")}><input type="date" className={inputCls} value={f.effectiveTo} onChange={(e) => up({ effectiveTo: e.target.value })} /></Field>
          <Field label={t("Regelsatz %")}><input type="number" className={inputCls} value={f.standardRate} onChange={(e) => up({ standardRate: +e.target.value })} /></Field><Field label={t("ermäßigt %")}><input type="number" className={inputCls} value={f.reducedRate} onChange={(e) => up({ reducedRate: +e.target.value })} /></Field></div></>}
      {step === 3 && <><Field label={t("Lexware-Produkt")}><select className={inputCls} value={f.sourceSystem} onChange={(e) => up({ sourceSystem: e.target.value, credentials: {} })}>{Object.entries(L.source).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
        <p className="mb-2 text-xs text-muted-foreground">{f.sourceSystem === "lexoffice" ? t("API-Zugang: Schlüssel in lexoffice unter Einstellungen → Public API erzeugen.") : t("Desktop: Exportdatei hochladen/Pfad angeben (Export-basierte Synchronisierung).")}</p>
        {credFields.map(([k, l]) => <Field key={k} label={l}><input className={inputCls} type={k === "apiKey" ? "password" : "text"} value={f.credentials[k] ?? ""} onChange={(e) => up({ credentials: { ...f.credentials, [k]: e.target.value } })} /></Field>)}
        <div className="flex items-center gap-3"><Btn onClick={testConn}>{t("Verbindung testen")}</Btn>{conn && <Chip t={conn.ok ? "green" : "red"}>{conn.ok ? t("Verbunden") : conn.msg}</Chip>}</div>{err.conn && <p className="mt-2 text-sm text-destructive">{err.conn}</p>}</>}
      {step === 4 && <><Field label={t("Buchhalter")}><select className={inputCls} value={f.bookkeeperId} onChange={(e) => up({ bookkeeperId: e.target.value })}><option value="">–</option>{bks.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></Field>
        <Field label={t("Prüfer/Freigeber")}><select className={inputCls} value={f.reviewerId} onChange={(e) => up({ reviewerId: e.target.value })}><option value="">–</option>{revs.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></Field></>}
      {step === 5 && (plugins.data?.length ? plugins.data.filter((p) => p.status !== "deprecated").map((p) => { const on = !!f.plugins[p.id]; return <div key={p.id} className="mb-3 rounded border p-3"><label className="flex gap-2 text-sm font-medium"><input type="checkbox" checked={on} onChange={(e) => { const n = { ...f.plugins }; e.target.checked ? (n[p.id] = {}) : delete n[p.id]; up({ plugins: n }); }} />{p.name} <Chip>{(L.pluginCat as any)[p.category]}</Chip></label>
        {on && p.requiredCredentials.map((k: string) => <Field key={k} label={k}><input className={inputCls} value={f.plugins[p.id][k] ?? ""} onChange={(e) => up({ plugins: { ...f.plugins, [p.id]: { ...f.plugins[p.id], [k]: e.target.value } } })} /></Field>)}</div>; }) : <p className="text-sm text-muted-foreground">{t("Noch keine Plugins im Register – Schritt kann übersprungen werden.")}</p>)}
      {step === 6 && <div className="space-y-1 text-sm">{[[t("Name"), f.name, 0], [t("Rechtsform"), (L.legalForm as any)[f.legalForm], 0], [t("Branche"), f.industryTag, 0], [t("Buchführung"), t("{m}, {skr}, GJ-Beginn {n}", { m: (L.accounting as any)[f.accountingMethod], skr: f.skrVersion, n: f.fiscalYearStartMonth }), 1], [t("USt"), `${(L.vatFreq as any)[f.filingFrequency]}${f.kleinunternehmer ? ", " + t("Kleinunternehmer") : ""}, ${t("ab")} ${f.effectiveFrom}`, 2], [t("Quellsystem"), (L.source as any)[f.sourceSystem], 3], [t("Team"), `${bks.find((u) => u.id === f.bookkeeperId)?.name ?? "–"} / ${revs.find((u) => u.id === f.reviewerId)?.name ?? "–"}`, 4], [t("Plugins"), Object.keys(f.plugins).length, 5]].map(([k, v, s]) => <div key={k as string} className="flex justify-between border-b py-1"><span><b>{k}:</b> {v}</span><button className="text-primary underline-offset-4 hover:underline" onClick={() => setStep(s as number)}>{t("Bearbeiten")}</button></div>)}
        {err.submit && <p className="text-destructive">{err.submit}</p>}</div>}
    </Card>
    <div className="mt-4 flex justify-between"><div className="flex gap-2"><Btn disabled={step === 0} onClick={() => setStep(step - 1)}>{t("Zurück")}</Btn>
      <Btn onClick={() => { localStorage.setItem(DRAFT, JSON.stringify(f)); setSaveMsg(t("Gespeichert")); setTimeout(() => r.push("/clients"), 300); }}>{t("Speichern und beenden")}</Btn><span className="self-center text-xs">{saveMsg}</span></div>
      {step < 6 ? <Btn v="primary" onClick={() => validate() && setStep(step + 1)}>{t("Weiter")}</Btn> : <Btn v="primary" onClick={create}>{t("Mandant anlegen")}</Btn>}</div></div>;
}
