// Pulls Lexware's manual DATEV exports (booking ledger + reconciled bank
// transactions) into VatBlitz, end to end: trigger the export by attaching
// to your own already-logged-in Chrome -> poll until ready -> download ->
// parse -> write.
//
// Prerequisite (one-time, and after every Mac/Chrome restart):
//   killall "Google Chrome"
//   open -na "Google Chrome" --args --remote-debugging-port=9222 \
//     --user-data-dir="$HOME/.vatblitz-chrome"
//   Log into Lexware once in that window and leave it open.
//
// Usage:
//   npx tsx --env-file=.env scripts/lexware-export-sync.ts --client <clientId> --month 2026-10 [--commit]
//     Without --commit, only parses and writes a JSON summary to
//     scripts/lexware/.out/ for you to review -- nothing touches the DB.
//     With --commit, also upserts BankAccount/BankTransaction/ContactMirror.
//
// This same connect/export/parse logic also runs from the app itself (the
// "Fetch" button wired to the lexware_browser_export job) -- this CLI is for
// manual dry runs and debugging that pipeline.

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import AdmZip from "adm-zip";
import { connectToRunningChrome, getOrOpenLexwarePage, requireLoggedIn, runBuchungsstapelExport, runGirokontenExport, downloadFile } from "./lexware/browser";
import { decodeCp1252, parseBuchungsstapel, parseSachkonten, parseStammdaten, parseKontoumsaetze } from "./lexware/parse";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const has = (name: string) => process.argv.includes(`--${name}`);

const OUT_DIR = path.join(process.cwd(), "scripts/lexware/.out");

async function main() {
  const month = arg("month"); // "YYYY-MM"
  const clientId = arg("client");
  const commit = has("commit");
  const beraterNr = arg("berater") ?? "1001";
  const mandantenNr = arg("mandant") ?? "1";

  if (!month || !/^\d{4}-\d{2}$/.test(month)) throw new Error("Pass --month YYYY-MM");
  if (!clientId) throw new Error("Pass --client <VatBlitz Client id> (the row these imports attach to)");

  const [year, mon] = month.split("-").map(Number);
  const start = new Date(Date.UTC(year, mon - 1, 1));
  const end = new Date(Date.UTC(year, mon, 0)); // last day of month

  fs.mkdirSync(OUT_DIR, { recursive: true });

  const { browser, context } = await connectToRunningChrome();
  const page = await getOrOpenLexwarePage(context);
  await requireLoggedIn(page);

  console.log(`[1/4] Triggering Buchungsstapel export for ${month}...`);
  const bsResult = await runBuchungsstapelExport(page, start, end, beraterNr, mandantenNr);
  const bsZipPath = path.join(OUT_DIR, `${month}_buchungsstapel.zip`);
  await downloadFile(page, bsResult.fileUrl, bsZipPath);
  console.log(`      saved ${bsZipPath}`);

  console.log(`[2/4] Triggering Girokonten (bank) export for ${month}...`);
  const bankResult = await runGirokontenExport(page, start, end);
  const bankZipPath = path.join(OUT_DIR, `${month}_kontoumsaetze.zip`);
  await downloadFile(page, bankResult.fileUrl, bankZipPath);
  console.log(`      saved ${bankZipPath}`);

  void browser; // never close()'d: this is your real Chrome, not one we launched -- see browser.ts

  console.log(`[3/4] Parsing...`);
  const bsZip = new AdmZip(bsZipPath);
  let ledgerRows: ReturnType<typeof parseBuchungsstapel> = [];
  let contactRows: ReturnType<typeof parseStammdaten> = [];
  let accountLabels: ReturnType<typeof parseSachkonten> = [];
  for (const entry of bsZip.getEntries()) {
    const text = decodeCp1252(entry.getData());
    if (entry.entryName.startsWith("EXTF_Buchungsstapel")) ledgerRows = parseBuchungsstapel(text, year);
    else if (entry.entryName.startsWith("EXTF_Stammdaten")) contactRows = parseStammdaten(text);
    else if (entry.entryName.startsWith("EXTF_Sachkonten")) accountLabels = parseSachkonten(text);
  }
  const bankZip = new AdmZip(bankZipPath);
  let bankRows: ReturnType<typeof parseKontoumsaetze> = [];
  let bankIban = "";
  for (const entry of bankZip.getEntries()) {
    const text = decodeCp1252(entry.getData());
    bankRows = parseKontoumsaetze(text);
    const m = /Kontoums.tze_([A-Z]{2}\d{20})/.exec(entry.entryName);
    if (m) bankIban = m[1];
  }

  const summary = {
    month, clientId,
    ledgerRows: ledgerRows.length,
    contacts: contactRows.length,
    accountLabels: accountLabels.length,
    bankTransactions: bankRows.length,
    bankIban,
  };
  fs.writeFileSync(path.join(OUT_DIR, `${month}_summary.json`), JSON.stringify({ summary, ledgerRows, contactRows, bankRows }, null, 2));
  console.log(`[4/4] Parsed: ${JSON.stringify(summary, null, 2)}`);
  console.log(`      Full detail written to scripts/lexware/.out/${month}_summary.json -- review it before committing.`);

  if (!commit) {
    console.log(`\nDry run only (no --commit passed). Nothing was written to the database.`);
    return;
  }

  console.log(`\n[commit] Writing to the database...`);
  const { db } = await import("../src/lib/db");

  // -- Contacts (Stammdaten) -------------------------------------------------
  for (const c of contactRows) {
    await db.contactMirror.upsert({
      where: { clientId_lexwareContactId: { clientId, lexwareContactId: c.konto } },
      update: { displayName: c.displayName, vatId: c.vatId, street: c.street, zip: c.zip, city: c.city, countryCode: c.countryCode, email: c.email, iban: c.iban, syncedAt: new Date() },
      create: { clientId, lexwareContactId: c.konto, displayName: c.displayName, roles: [], vatId: c.vatId, street: c.street, zip: c.zip, city: c.city, countryCode: c.countryCode, email: c.email, iban: c.iban },
    });
  }
  console.log(`      contacts upserted: ${contactRows.length}`);

  // -- Bank account + transactions (Kontoumsaetze) ---------------------------
  if (bankRows.length && bankIban) {
    const existing = await db.bankAccount.findFirst({ where: { clientId, externalAccountId: bankIban } });
    const account = existing
      ? await db.bankAccount.update({ where: { id: existing.id }, data: { lastSyncedAt: new Date(), status: "connected" } })
      : await db.bankAccount.create({ data: { clientId, provider: "LexwareDatevExport", externalAccountId: bankIban, ibanMasked: `${bankIban.slice(0, 8)}...${bankIban.slice(-4)}`, displayName: "Girokonto", currentBalance: 0, lastSyncedAt: new Date() } });
    // currentBalance is NOT derivable from this export (no running balance column) -- left untouched on update.

    let created = 0;
    for (const t of bankRows) {
      if (!t.bookingDate) continue;
      const externalTransactionId = crypto.createHash("sha1").update(`${bankIban}|${t.bookingDate.toISOString()}|${t.amount}|${t.description}|${t.reference ?? ""}`).digest("hex");
      const matchStatus = /nicht\s*zugeordnet/i.test(t.assignmentStatus ?? "") ? "unmatched" : "matched";
      const res = await db.bankTransaction.upsert({
        where: { bankAccountId_externalTransactionId: { bankAccountId: account.id, externalTransactionId } },
        update: {},
        create: { clientId, bankAccountId: account.id, externalTransactionId, bookingDate: t.bookingDate, amount: t.amount, currency: t.currency ?? "EUR", description: t.description, counterpartyName: null, matchStatus },
      });
      if (res) created++;
    }
    console.log(`      bank transactions upserted: ${created} (account ${account.id})`);
  }

  console.log(`\nLedger (Buchungsstapel) rows were parsed but NOT written -- they don't map cleanly onto VoucherMirror`);
  console.log(`(that's invoice-shaped; Buchungsstapel is double-entry debit/credit lines). See the summary JSON and`);
  console.log(`let's decide together whether that needs its own table before wiring it in.`);

  await db.$disconnect();
}

main().catch((err) => { console.error(err); process.exit(1); });
