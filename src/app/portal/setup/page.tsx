"use client";
import { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Logo } from "@/components/Logo";
import { LangSwitch } from "@/components/LangProvider";
import { t } from "@/lib/i18n";
import { papi } from "@/lib/portal/client";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

function Setup() {
  const token = useSearchParams().get("token") ?? ""; const r = useRouter(); const [pw, setPw] = useState(""); const [pw2, setPw2] = useState(""); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => { e.preventDefault(); setErr(""); if (pw !== pw2) return setErr(t("Die Passwörter stimmen nicht überein")); setBusy(true); try { await papi("/auth/setup", { method: "POST", body: { token, password: pw } }); r.push("/portal"); } catch (x: any) { setErr(x.message); setBusy(false); } };
  return <Card className="w-full max-w-sm"><CardHeader><CardTitle className="text-2xl">{t("Passwort festlegen")}</CardTitle><CardDescription>{t("Wählen Sie ein Passwort mit mindestens 10 Zeichen.")}</CardDescription></CardHeader>
    <CardContent><form onSubmit={submit} className="grid gap-4">
      <div className="grid gap-2"><Label htmlFor="p1">{t("Neues Passwort")}</Label><Input id="p1" type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" minLength={10} required /></div>
      <div className="grid gap-2"><Label htmlFor="p2">{t("Passwort wiederholen")}</Label><Input id="p2" type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} autoComplete="new-password" minLength={10} required /></div>
      {err && <Alert variant="destructive"><AlertDescription>{err}</AlertDescription></Alert>}
      <Button type="submit" disabled={busy || !token}>{t("Speichern und anmelden")}</Button>
      <Link href="/portal/login" className="text-center text-sm text-muted-foreground underline">{t("Zur Anmeldung")}</Link></form></CardContent></Card>;
}
export default function SetupPage() {
  return <div className="flex min-h-svh flex-col p-6 md:p-10"><div className="flex items-center justify-between"><Logo /><LangSwitch /></div><div className="flex flex-1 items-center justify-center"><Suspense><Setup /></Suspense></div></div>;
}
