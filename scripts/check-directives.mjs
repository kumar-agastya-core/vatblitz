// Guards the Next.js rule that "use client" / "use server" must be the FIRST statement of a file.
// A file passes only if its first non-empty, non-comment line is the directive (when the file has one at all).
// Usage: node scripts/check-directives.mjs [dir]   (default: src)   — exits 1 and lists offenders.
import fs from "fs";
import path from "path";

const DIRECTIVE = /^\s*["']use (client|server)["'];?\s*$/;

export function firstCodeLine(source) {
  let inBlock = false;
  for (const raw of source.split("\n")) {
    let line = raw.trim();
    if (inBlock) { const end = line.indexOf("*/"); if (end === -1) continue; inBlock = false; line = line.slice(end + 2).trim(); }
    if (!line || line.startsWith("//")) continue;
    if (line.startsWith("/*")) { if (!line.includes("*/")) inBlock = true; continue; }
    return line;
  }
  return null;
}

export function scan(dir) {
  const bad = [];
  (function walk(d) {
    for (const f of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, f.name);
      if (f.isDirectory()) { if (f.name !== "node_modules" && f.name !== ".next") walk(p); continue; }
      if (!/\.(tsx?|jsx?|mjs)$/.test(f.name)) continue;
      const s = fs.readFileSync(p, "utf8");
      const hasDirective = s.split("\n").some((l) => DIRECTIVE.test(l));
      if (hasDirective && !DIRECTIVE.test(firstCodeLine(s) ?? "")) bad.push(p);
    }
  })(dir);
  return bad;
}

const dir = process.argv[2] ?? "src";
const bad = scan(dir);
if (bad.length) {
  console.error('"use client" / "use server" must be the first statement in:\n' + bad.join("\n"));
  process.exit(1);
}
console.log(`directives ok (${dir})`);
