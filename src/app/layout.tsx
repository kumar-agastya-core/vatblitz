import "./globals.css";
import { cookies } from "next/headers";
import { Geist, Geist_Mono } from "next/font/google";
import { LangProvider } from "@/components/LangProvider";
import { ThemeProvider } from "@/components/theme-provider";
import { Toaster } from "@/components/ui/sonner";
import { LANG_COOKIE, parseLang } from "@/lib/i18n";

const fontSans = Geist({ subsets: ["latin"], variable: "--font-sans" });
const fontMono = Geist_Mono({ subsets: ["latin"], variable: "--font-mono" });

export const metadata = { title: "Vatblitz" };
export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const lang = parseLang((await cookies()).get(LANG_COOKIE)?.value);
  return (
    <html lang={lang} suppressHydrationWarning className={`${fontSans.variable} ${fontMono.variable} font-sans antialiased`}>
      <body>
        <ThemeProvider>
          <LangProvider initial={lang}>{children}<Toaster richColors /></LangProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
