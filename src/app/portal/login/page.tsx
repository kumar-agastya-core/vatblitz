"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Logo } from "@/components/Logo";
import { LangSwitch } from "@/components/LangProvider";
import { t } from "@/lib/i18n";
import { papi } from "@/lib/portal/client";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

// No self-signup anywhere: a portal account exists only because the firm invited it.
export default function PortalLogin() {
  const [email, setEmail] = useState(""); const [password, setPassword] = useState(""); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false); const r = useRouter();
  const submit = async (e: React.FormEvent) => { e.preventDefault(); setBusy(true); setErr(""); try { await papi("/auth/login", { method: "POST", body: { email, password } }); r.push("/portal"); } catch (x: any) { setErr(x.message); setBusy(false); } };
  return <div className="flex min-h-svh flex-col p-6 md:p-10">
    <div className="flex items-center justify-between"><Logo /><LangSwitch /></div>
    <div className="flex flex-1 items-center justify-center"><Card className="w-full max-w-sm"><CardHeader><CardTitle className="text-2xl">{t("Mandantenportal")}</CardTitle><CardDescription>{t("Melden Sie sich mit dem Zugang an, den Ihr Buchhalter für Sie eingerichtet hat.")}</CardDescription></CardHeader>
      <CardContent><form onSubmit={submit} className="grid gap-4">
        <div className="grid gap-2"><Label htmlFor="email">{t("E-Mail")}</Label><Input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" required /></div>
        <div className="grid gap-2"><Label htmlFor="pw">{t("Passwort")}</Label><Input id="pw" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required /></div>
        {err && <Alert variant="destructive"><AlertDescription>{err}</AlertDescription></Alert>}
        <Button type="submit" disabled={busy}>{t("Anmelden")}</Button>
        <Link href="/portal/forgot" className="text-center text-sm text-muted-foreground underline">{t("Passwort vergessen?")}</Link></form></CardContent></Card></div></div>;
}
