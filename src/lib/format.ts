import { getLang } from "./i18n";
const TZ = "Europe/Berlin";
const loc = () => (getLang() === "de" ? "de-DE" : "en-GB");
export const fmtDate = (d: string | Date | null | undefined) =>
  d ? new Intl.DateTimeFormat(loc(), { timeZone: TZ, day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date(d)) : "–";
export const fmtDateTime = (d: string | Date | null | undefined) =>
  d ? new Intl.DateTimeFormat(loc(), { timeZone: TZ, day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(d)) : "–";
export const fmtNum = (n: number, digits = 2) =>
  new Intl.NumberFormat(loc(), { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(n);
export const fmtPct = (n: number) => `${fmtNum(n)} %`;
export const fmtEur = (n: number) => new Intl.NumberFormat(loc(), { style: "currency", currency: "EUR" }).format(n);
export const fmtUsd = (n: number) => new Intl.NumberFormat(loc(), { style: "currency", currency: "USD" }).format(n);
export const ageDays = (d: Date | string) => Math.floor((Date.now() - new Date(d).getTime()) / 86400000);
