// Parsers for the three DATEV export files Lexware's manual export produces.
// IMPORTANT: these files are Windows-1252 encoded (not UTF-8) -- decode raw
// bytes with TextDecoder('windows-1252') before splitting into rows, or every
// umlaut in vendor names/addresses comes out corrupted.

export function decodeCp1252(buf: Buffer): string {
  return new TextDecoder("windows-1252").decode(buf);
}

/** Minimal semicolon-delimited, double-quoted CSV line splitter (DATEV EXTF style).
 *  Handles quoted fields containing semicolons and "" as an escaped quote. */
export function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') { cur += '"'; i++; } else inQuotes = false;
      } else cur += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ";") { out.push(cur); cur = ""; }
    else cur += ch;
  }
  out.push(cur);
  return out;
}

function toAmount(s: string): number {
  // German decimal comma, optional thousands dots: "1.234,56" -> 1234.56
  if (!s) return 0;
  return Number(s.replace(/\./g, "").replace(",", "."));
}

function ddmmyyyyToDate(s: string): Date | null {
  const m = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(s.trim());
  if (!m) return null;
  return new Date(Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1])));
}

// ---------------------------------------------------------------------------
// EXTF_Buchungsstapel_*.csv -- the booking batch (ledger lines)
// ---------------------------------------------------------------------------
export interface BuchungsstapelRow {
  amount: number;          // always positive magnitude, see `side`
  side: "S" | "H";         // Soll (debit) / Haben (credit)
  konto: string;
  gegenkonto: string;
  belegdatum: Date | null; // reconstructed from the TTMM field + the requested year
  buchungstext: string;
  belegfeld1: string;
  belegfeld2: string;
  geschaeftspartner: string | null; // pulled from the Beleginfo Art/Inhalt pairs by label, not fixed index
  belegnummer: string | null;
}

export function parseBuchungsstapel(csvText: string, requestedYear: number): BuchungsstapelRow[] {
  const lines = csvText.split(/\r\n|\n/).filter((l) => l.trim().length > 0);
  // line 0 = EXTF header metadata row, line 1 = column header row, data from line 2
  const rows: BuchungsstapelRow[] = [];
  for (let i = 2; i < lines.length; i++) {
    const f = splitCsvLine(lines[i]);
    if (f.length < 14) continue;
    const belegdatumRaw = f[9]; // "TTMM", e.g. "0110" = day 01, month 10
    let belegdatum: Date | null = null;
    if (/^\d{4}$/.test(belegdatumRaw)) {
      const day = Number(belegdatumRaw.slice(0, 2));
      const month = Number(belegdatumRaw.slice(2, 4));
      belegdatum = new Date(Date.UTC(requestedYear, month - 1, day));
    }
    // Beleginfo "Art"/"Inhalt" pairs start at index 20 and alternate label/value;
    // read generically by label text instead of trusting a fixed column position.
    let geschaeftspartner: string | null = null;
    let belegnummer: string | null = null;
    for (let c = 20; c < f.length - 1; c += 2) {
      const label = f[c];
      const value = f[c + 1];
      if (label === "Geschaeftspartner" || label === "Geschäftspartner") geschaeftspartner = value || null;
      if (label === "Belegnummer" && value) belegnummer = value;
    }
    rows.push({
      amount: toAmount(f[0]),
      side: (f[1] === "H" ? "H" : "S"),
      konto: f[6],
      gegenkonto: f[7],
      belegdatum,
      buchungstext: f[13],
      belegfeld1: f[10],
      belegfeld2: f[11],
      geschaeftspartner,
      belegnummer,
    });
  }
  return rows;
}

// ---------------------------------------------------------------------------
// EXTF_Sachkonten_*.csv -- account number -> human label
// ---------------------------------------------------------------------------
export function parseSachkonten(csvText: string): { konto: string; label: string }[] {
  const lines = csvText.split(/\r\n|\n/).filter((l) => l.trim().length > 0);
  const out: { konto: string; label: string }[] = [];
  for (let i = 2; i < lines.length; i++) {
    const f = splitCsvLine(lines[i]);
    if (f.length < 2) continue;
    out.push({ konto: f[0], label: f[1] });
  }
  return out;
}

// ---------------------------------------------------------------------------
// EXTF_Stammdaten_*.csv -- Debitoren/Kreditoren (contacts). Fixed DATEV column
// layout; we only pull out the subset VatBlitz's ContactMirror cares about.
// Column indices below were confirmed against a real export's header row.
// ---------------------------------------------------------------------------
const STAMMDATEN_COLS = {
  konto: 0,
  nameUnternehmen: 1,
  euLand: 8,
  euUstId: 9,
  strasse: 15,
  plz: 17,
  ort: 18,
  land: 19,
  email: 32,
  bankbezeichnung1: 41,
  iban1: 44,
  swift1: 46,
} as const;

export interface StammdatenRow {
  konto: string;
  displayName: string;
  vatId: string | null;
  street: string | null;
  zip: string | null;
  city: string | null;
  countryCode: string | null;
  email: string | null;
  iban: string | null;
}

export function parseStammdaten(csvText: string): StammdatenRow[] {
  const lines = csvText.split(/\r\n|\n/).filter((l) => l.trim().length > 0);
  const out: StammdatenRow[] = [];
  for (let i = 2; i < lines.length; i++) {
    const f = splitCsvLine(lines[i]);
    if (f.length < 20) continue;
    out.push({
      konto: f[STAMMDATEN_COLS.konto],
      displayName: f[STAMMDATEN_COLS.nameUnternehmen] || "–",
      vatId: f[STAMMDATEN_COLS.euUstId] || null,
      street: f[STAMMDATEN_COLS.strasse] || null,
      zip: f[STAMMDATEN_COLS.plz] || null,
      city: f[STAMMDATEN_COLS.ort] || null,
      countryCode: f[STAMMDATEN_COLS.land] || null,
      email: f[STAMMDATEN_COLS.email] || null,
      iban: f[STAMMDATEN_COLS.iban1] || null,
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Kontoumsaetze-Girokonten_*.csv -- bank transactions.
// NOT an official documented DATEV layout (no header row); column order below
// is INFERRED from one real export and only lightly validated -- re-check
// against a second month's file before trusting this in production.
// ---------------------------------------------------------------------------
export interface KontoumsatzRow {
  bic: string;
  iban: string;
  bookingDate: Date | null;
  valueDate: Date | null;
  amount: number; // signed: negative = outgoing, positive = incoming
  description: string;
  counterpartyIban: string | null;
  reference: string | null;
  currency: string | null;
  assignmentStatus: string | null; // "vollstaendig zugeordnet" | "teilweise zugeordnet" | "nicht zugeordnet" (unconfirmed set)
}

export function parseKontoumsaetze(csvText: string): KontoumsatzRow[] {
  const lines = csvText.split(/\r\n|\n/).filter((l) => l.trim().length > 0);
  const out: KontoumsatzRow[] = [];
  for (const line of lines) {
    const f = splitCsvLine(line);
    if (f.length < 19) continue;
    out.push({
      bic: f[0],
      iban: f[1],
      bookingDate: ddmmyyyyToDate(f[4]),
      valueDate: ddmmyyyyToDate(f[5]),
      amount: toAmount(f[6]),
      description: f[7],
      counterpartyIban: f[10] || null,
      reference: f[11] || null,
      currency: f[16] || null,
      assignmentStatus: f[18] || null,
    });
  }
  return out;
}
