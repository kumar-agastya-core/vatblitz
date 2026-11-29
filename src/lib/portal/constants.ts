export const DIRECT = "Direkt (Lexware)"; // income that did not come through a plugin
/** Owner-facing deadline names + one-line explanation (German source keys, translated with t()). */
export const DL: Record<string, [string, string]> = {
  ust_voranmeldung: ["USt-Voranmeldung", "Meldung der Umsatzsteuer an das Finanzamt. Siehe „Umsatzsteuer“."], gewerbesteuer_vorauszahlung: ["Gewerbesteuer-Vorauszahlung", "Vorauszahlung der Gewerbesteuer an die Gemeinde."],
  annual_filing: ["Jahreserklärung", "Jährliche Steuererklärung – baut auf dem Jahresbericht auf."], loan_payment: ["Darlehensrate", "Fällige Rate Ihres Darlehens."], period_close: ["Periodenabschluss", "Ihr Buchhalter schließt die Periode ab – danach sind Zahlen im Bericht endgültig."],
};
