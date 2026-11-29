"use client";
import { useState } from "react";
import Link from "next/link";
import { Logo } from "@/components/Logo";
import { LangSwitch } from "@/components/LangProvider";
import { t } from "@/lib/i18n";
import { papi } from "@/lib/portal/client";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export default function Forgot() {
  const [email, setEmail] = useState(""); const [sent, setSent] = useState(false); const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => { e.preventDefault(); setBusy(true); try { await papi("/auth/forgot", { method: "POST", body: { email } }); } catch { /* same answer either way */ } setSent(true); setBusy(false); };
  return <div className="flex min-h-svh flex-col p-6 md:p-10"><div className="flex items-center justify-between"><Logo /><LangSwitch /></div>
    <div className="flex flex-1 items-center justify-center"><Card className="w-full max-w-sm"><CardHeader><CardTitle className="text-2xl">{t("Passwort zurücksetzen")}</CardTitle><CardDescription>{t("Wir senden Ihnen einen Link zum Festlegen eines neuen Passworts.")}</CardDescription></CardHeader>
      <CardContent>{sent ? <Alert><AlertDescription>{t("Falls ein Zugang zu dieser Adresse existiert, ist eine E-Mail unterwegs.")}</AlertDescription></Alert>
        : <form onSubmit={submit} className="grid gap-4"><div className="grid gap-2"><Label htmlFor="e">{t("E-Mail")}</Label><Input id="e" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></div><Button type="submit" disabled={busy}>{t("Link senden")}</Button></form>}
        <Link href="/portal/login" className="mt-4 block text-center text-sm text-muted-foreground underline">{t("Zurück zur Anmeldung")}</Link></CardContent></Card></div></div>;
}
