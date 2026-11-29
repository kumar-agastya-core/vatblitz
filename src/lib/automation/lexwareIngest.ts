// Shared ingest: parses the two Lexware DATEV export ZIPs and upserts the
// result into Postgres. Used by both paths that can produce these ZIPs:
//  - the CDP-based browser job (lexwareBrowserExport.ts), and
//  - the Chrome-extension upload endpoint (export-upload route), which gets
//    the bytes from the user's own browser extension instead of a
//    server-side browser.
// Same parsing/upsert logic regardless of how the bytes arrived.
import crypto from "node:crypto";
import AdmZip from "adm-zip";
import { db } from "@/lib/db";
import {
  decodeCp1252,
  parseStammdaten,
  parseKontoumsaetze,
  parseBuchungsstapel,
  parseSachkonten,
} from "../../../scripts/lexware/parse";

export interface IngestResult {
  contacts: number;
  bankTransactionsUpserted: number;
  bankIban: string | null;
}

const LEGAL_FORM_STOPWORDS = new Set([
  "gmbh", "ug", "mbh", "kg", "ohg", "gbr", "ag", "se", "co",
  "haftungsbeschraenkt", "mini", "einzelunternehmen", "freiberufler",
  "partg", "part", "ev", "inc", "llc", "ltd",
]);

function normalizeWords(s: string): Set<string> {
  const norm = s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ");
  return new Set(norm.split(" ").filter((w) => w.length >= 3 && !LEGAL_FORM_STOPWORDS.has(w)));
}

/** True if the two names share at least one meaningful word, ignoring legal-form
 *  suffixes like "GmbH"/"UG". This is a cross-check that the Lexware account
 *  actually logged into the driving browser belongs to the VatBlitz client
 *  this export is being attached to -- nothing upstream of this (the
 *  extension, the CDP job) verifies that, and getting it wrong silently
 *  attaches one client's real bank/ledger data to a different client's
 *  books. (Confirmed bug: an export triggered for one client picked up
 *  whatever Lexware account happened to be logged into that browser instead.) */
function companyIdentityLikelyMatches(a: string, b: string): boolean {
  const wa = normalizeWords(a), wb = normalizeWords(b);
  if (!wa.size || !wb.size) return false;
  for (const w of wa) if (wb.has(w)) return true;
  return false;
}

/** Extracts the company-name segment Lexware embeds in the Kontoumsätze CSV's
 *  own filename -- confirmed against a real export earlier in this project,
 *  whose entry name looked like
 *  "DATEV-Export_Kontoumsätze_DE41...._Madras-Cafe-Wolfsburg_von_...csv".
 *  This is NOT a documented, stable format. If Lexware ever changes it,
 *  extraction returns null and ingestion is refused below rather than
 *  silently skipping the identity check. */
function extractCompanySlug(entryName: string): string | null {
  const m = /Kontoums.tze_[A-Z]{2}\d{15,}_(.+?)_von_/.exec(entryName);
  return m ? m[1] : null;
}

export async function ingestLexwareExports(
  clientId: string,
  buchungsstapelZip: Buffer,
  kontoumsaetzeZip: Buffer,
): Promise<IngestResult> {
  const client = await db.client.findUnique({ where: { id: clientId }, select: { name: true } });
  if (!client) throw new Error(`No VatBlitz client found for id ${clientId}`);

  const bsZip = new AdmZip(buchungsstapelZip);
  let contactRows: ReturnType<typeof parseStammdaten> = [];
  for (const entry of bsZip.getEntries()) {
    const text = decodeCp1252(entry.getData());
    if (entry.entryName.startsWith("EXTF_Stammdaten")) contactRows = parseStammdaten(text);
    // Buchungsstapel ledger rows and Sachkonten labels are parsed by the CLI's
    // dry-run path, but intentionally not written here yet: ledger rows don't
    // map cleanly onto the invoice-shaped VoucherMirror model. Unresolved --
    // needs a schema decision before wiring in.
    void parseBuchungsstapel;
    void parseSachkonten;
  }

  const bankZip = new AdmZip(kontoumsaetzeZip);
  let bankRows: ReturnType<typeof parseKontoumsaetze> = [];
  let bankIban = "";
  let companySlug: string | null = null;
  for (const entry of bankZip.getEntries()) {
    const text = decodeCp1252(entry.getData());
    bankRows = parseKontoumsaetze(text);
    const m = /Kontoums.tze_([A-Z]{2}\d{20})/.exec(entry.entryName);
    if (m) bankIban = m[1];
    companySlug = companySlug ?? extractCompanySlug(entry.entryName);
  }

  // SAFETY CHECK -- refuse to attach data to the wrong client. Fails closed:
  // if we can't extract a company identifier at all, we do NOT proceed
  // anyway "to be safe" -- an unverifiable export is treated the same as a
  // mismatched one, because the cost of guessing wrong here (one client's
  // real financial data landing on another client's books) is much higher
  // than the cost of asking the user to double check and retry.
  if (!companySlug) {
    throw new Error(
      `Konnte nicht verifizieren, zu welcher Firma dieser Export gehört (Lexware-Dateiname entsprach nicht dem erwarteten Muster). ` +
      `Import für „${client.name}" abgebrochen -- bitte Export manuell prüfen und erneut versuchen.`
    );
  }
  if (!companyIdentityLikelyMatches(companySlug, client.name)) {
    throw new Error(
      `Der eingeloggte Lexware-Account scheint „${companySlug.replace(/-/g, " ")}" zu sein, aber dieser Export wurde für den VatBlitz-Mandanten „${client.name}" angefordert. ` +
      `Import abgebrochen -- bitte sicherstellen, dass in diesem Browser der richtige Lexware-Account eingeloggt ist, und erneut versuchen.`
    );
  }

  for (const c of contactRows) {
    await db.contactMirror.upsert({
      where: { clientId_lexwareContactId: { clientId, lexwareContactId: c.konto } },
      update: { displayName: c.displayName, vatId: c.vatId, street: c.street, zip: c.zip, city: c.city, countryCode: c.countryCode, email: c.email, iban: c.iban, syncedAt: new Date() },
      create: { clientId, lexwareContactId: c.konto, displayName: c.displayName, roles: [], vatId: c.vatId, street: c.street, zip: c.zip, city: c.city, countryCode: c.countryCode, email: c.email, iban: c.iban },
    });
  }

  let bankTransactionsUpserted = 0;
  if (bankRows.length && bankIban) {
    const existing = await db.bankAccount.findFirst({ where: { clientId, externalAccountId: bankIban } });
    const account = existing
      ? await db.bankAccount.update({ where: { id: existing.id }, data: { lastSyncedAt: new Date(), status: "connected" } })
      : await db.bankAccount.create({ data: { clientId, provider: "LexwareDatevExport", externalAccountId: bankIban, ibanMasked: `${bankIban.slice(0, 8)}...${bankIban.slice(-4)}`, displayName: "Girokonto", currentBalance: 0, lastSyncedAt: new Date() } });
    // currentBalance is NOT derivable from this export (no running balance column) -- left untouched on update.

    for (const t of bankRows) {
      if (!t.bookingDate) continue;
      const externalTransactionId = crypto.createHash("sha1").update(`${bankIban}|${t.bookingDate.toISOString()}|${t.amount}|${t.description}|${t.reference ?? ""}`).digest("hex");
      const matchStatus = /nicht\s*zugeordnet/i.test(t.assignmentStatus ?? "") ? "unmatched" : "matched";
      await db.bankTransaction.upsert({
        where: { bankAccountId_externalTransactionId: { bankAccountId: account.id, externalTransactionId } },
        update: {},
        create: { clientId, bankAccountId: account.id, externalTransactionId, bookingDate: t.bookingDate, amount: t.amount, currency: t.currency ?? "EUR", description: t.description, counterpartyName: null, matchStatus },
      });
      bankTransactionsUpserted++;
    }
  }

  return { contacts: contactRows.length, bankTransactionsUpserted, bankIban: bankIban || null };
}
