// Bank-CSV export for the restaurant delivery-marketplace plugins' settlement batches — the format the firm
// supplied: header "Buchungstag";"Auftraggeber / Empfänger";"Vorgang/Verwendungszweck";"Betrag (EUR)";"Zusatzinfo (optional)".
// One row per settlement batch = one "transfer from the <platform> wallet to the main bank account" entry: the
// restaurant received (or paid out) exactly `totalNetAmount` for that period, same figure the batch gets matched
// against a real BankTransaction with (see settlement-batches/[batchId]/match). German CSV convention: semicolon
// delimiter (Excel/DE locale splits on ";", not ","), comma as decimal separator, CRLF line endings, UTF-8 BOM so
// Excel renders Umlaute correctly, every field quoted (safe even though none of ours currently contain a semicolon).
export interface DeliveryCsvRow { depositDate: string | Date | null; periodStart: string | Date; periodEnd: string | Date | null; totalNetAmount: number; externalSettlementId: string }

const HEADER = ["Buchungstag", "Auftraggeber / Empfänger", "Vorgang/Verwendungszweck", "Betrag (EUR)", "Zusatzinfo (optional)"];

function isoDate(d: string | Date): string {
  const s = typeof d === "string" ? d : d.toISOString();
  return s.slice(0, 10);
}
function deDateFmt(d: string | Date): string {
  const [y, m, day] = isoDate(d).split("-");
  return `${day}.${m}.${y}`;
}
function deAmount(n: number): string {
  return (Math.round(n * 100) / 100).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function csvField(v: string): string {
  return `"${v.replace(/"/g, '""')}"`;
}

/** platformLabel e.g. "Lieferando" -> used as "Auftraggeber / Empfänger" for every row (the counterparty of a
 *  wallet-to-bank transfer is the platform itself, exactly like it appears on the real bank statement). */
export function generateDeliveryCsv(platformLabel: string, rows: DeliveryCsvRow[]): string {
  const lines = [HEADER.map(csvField).join(";")];
  for (const r of rows) {
    const period = r.periodEnd ? `${deDateFmt(r.periodStart)}–${deDateFmt(r.periodEnd)}` : deDateFmt(r.periodStart);
    const buchungstag = deDateFmt(r.depositDate ?? r.periodEnd ?? r.periodStart);
    const zweck = `${platformLabel} Abrechnung ${r.externalSettlementId} (${period})`;
    lines.push([csvField(buchungstag), csvField(platformLabel), csvField(zweck), csvField(deAmount(r.totalNetAmount)), csvField(r.externalSettlementId)].join(";"));
  }
  return "﻿" + lines.join("\r\n") + "\r\n"; // BOM first, CRLF line endings
}
