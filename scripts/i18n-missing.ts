// Lists t("…") source strings in the given files that have no EN entry. Usage: tsx scripts/i18n-missing.ts file…
import fs from "fs";
import { EN } from "../src/lib/i18n-dict";
const seen = new Set<string>();
for (const f of process.argv.slice(2)) {
  const src = fs.readFileSync(f, "utf8");
  for (const m of src.matchAll(/\bt\(\s*"((?:[^"\\]|\\.)*)"/g)) { const k = JSON.parse(`"${m[1]}"`); if (!(k in EN) && !seen.has(k)) { seen.add(k); console.log(JSON.stringify(k)); } }
  for (const m of src.matchAll(/throw new HttpError\(\d+,\s*"((?:[^"\\]|\\.)*)"/g)) { const k = JSON.parse(`"${m[1]}"`); if (!(k in EN) && !seen.has(k)) { seen.add(k); console.log(JSON.stringify(k)); } }
}
