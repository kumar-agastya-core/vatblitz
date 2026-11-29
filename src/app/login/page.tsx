"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import { Logo, LogoMark } from "@/components/Logo";
import { t } from "@/lib/i18n";
import { api } from "@/lib/client";
import { LangSwitch } from "@/components/LangProvider";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export default function Login() {
  const [email, setEmail] = useState("admin@demo.de"); const [password, setPassword] = useState(""); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false); const r = useRouter();
  const submit = async (e: React.FormEvent) => { e.preventDefault(); setBusy(true); try { await api("/auth/login", { method: "POST", body: { email, password } }); r.push("/dashboard"); } catch (x: any) { setErr(x.message); setBusy(false); } };
  return <div className="grid min-h-svh lg:grid-cols-2">
    <div className="flex flex-col gap-4 p-6 md:p-10">
      <div className="flex items-center justify-between"><Logo /><LangSwitch /></div>
      <div className="flex flex-1 items-center justify-center"><Card className="w-full max-w-sm"><CardHeader><CardTitle className="text-2xl">{t("Anmelden")}</CardTitle><CardDescription>{t("demo: admin@demo.de")}</CardDescription></CardHeader>
        <CardContent><form onSubmit={submit} className="grid gap-4">
          <div className="grid gap-2"><Label htmlFor="email">{t("E-Mail")}</Label><Input id="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" /></div>
          <div className="grid gap-2"><Label htmlFor="pw">{t("Passwort")}</Label><Input id="pw" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" /></div>
          {err && <Alert variant="destructive"><AlertDescription>{err}</AlertDescription></Alert>}
          <Button type="submit" disabled={busy}>{t("Anmelden")}</Button></form></CardContent></Card></div>
    </div>
    <div className="relative hidden flex-col justify-between overflow-hidden bg-muted p-10 lg:flex">
      <LogoMark className="pointer-events-none absolute -right-52 -bottom-64 h-[60rem] text-muted-foreground/10" />
      <div />
      <div className="relative max-w-md space-y-6">
        <h2 className="text-3xl font-semibold tracking-tight">{t("Buchhaltung und USt. für alle Mandanten, an einem Ort.")}</h2>
        <ul className="space-y-3 text-muted-foreground">
          {[t("Lexware- und Bankdaten automatisch synchronisieren"), t("Fristen und Ausnahmen immer im Blick"), t("Berichte und Exporte mit einem Klick")].map((x) => <li key={x} className="flex items-start gap-2"><Check className="mt-0.5 size-4 shrink-0 text-foreground" />{x}</li>)}
        </ul>
      </div>
    </div>
  </div>;
}
