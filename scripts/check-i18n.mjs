// CI/dev check: every t("...") call with a literal string argument anywhere under src/ must have a matching
// English translation in src/lib/i18n-dict.ts's EN dict (checked across the top EN object AND every later
// `{ const add = {...}; for (...) if (!(k in EN)) EN[k] = v; }` additive block - those count too, since they
// genuinely add to EN at module-eval time). This exists because the same class of bug - a new UI string written
// only in German, with English silently falling back to German - has been found and fixed by hand four separate
// times in one session. Run with `npm run check:i18n`; non-zero exit + a listed report when something's missing.
import fs from "fs";
import path from "path";

const ROOT = path.join(import.meta.dirname, "..");
const SRC = path.join(ROOT, "src");
const DICT_FILE = path.join(SRC, "lib", "i18n-dict.ts");

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(p);
  }
  return out;
}

// Pulls every "key": "value"-shaped entry out of the dict file's raw text - robust to the file being split across
// the initial EN object and several later additive blocks, without needing to actually execute the TS.
function extractDictKeys(text) {
  const keys = new Set();
  const re = /"((?:[^"\\]|\\.)*)"\s*:\s*"/g;
  let m;
  while ((m = re.exec(text))) keys.add(m[1].replace(/\\"/g, '"').replace(/\\n/g, "\n"));
  return keys;
}

function extractTCalls(text, file) {
  const found = [];
  // t("...") or t('...') - first argument only, literal string start (skips t(someVar), t(`template`), trDesc()).
  const re = /\bt\(\s*"((?:[^"\\]|\\.)*)"/g;
  let m;
  const lines = text.split("\n");
  let lineStarts = []; { let pos = 0; for (const l of lines) { lineStarts.push(pos); pos += l.length + 1; } }
  while ((m = re.exec(text))) {
    const str = m[1].replace(/\\"/g, '"').replace(/\\n/g, "\n");
    if (!/[A-Za-zÄÖÜäöüß]{2}/.test(str)) continue; // skip pure-symbol/number strings (ids, codes) - nothing to translate
    let line = 1; for (let i = 0; i < lineStarts.length; i++) if (lineStarts[i] <= m.index) line = i + 1; else break;
    found.push({ str, file: path.relative(ROOT, file), line });
  }
  return found;
}

const dictText = fs.readFileSync(DICT_FILE, "utf8");
const dictKeys = extractDictKeys(dictText);

const files = walk(SRC).filter((f) => f !== DICT_FILE);
const missing = [];
const seen = new Set(); // dedupe identical missing strings across call sites, keep first location
for (const f of files) {
  const text = fs.readFileSync(f, "utf8");
  for (const call of extractTCalls(text, f)) {
    if (!dictKeys.has(call.str) && !seen.has(call.str)) { seen.add(call.str); missing.push(call); }
  }
}

if (missing.length === 0) {
  console.log(`check-i18n: OK - every t("...") literal has a matching EN translation (${dictKeys.size} dict entries scanned).`);
  process.exit(0);
}

console.error(`check-i18n: ${missing.length} string(s) passed to t() have no English translation in src/lib/i18n-dict.ts:\n`);
for (const m of missing) console.error(`  ${m.file}:${m.line}  ${JSON.stringify(m.str)}`);
console.error(`\nAdd each one to the EN dict (or an additive block) in src/lib/i18n-dict.ts, then re-run.`);
process.exit(1);
