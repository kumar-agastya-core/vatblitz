import fs from "fs";
import path from "path";
import { z } from "zod";
import { croute, ALL } from "@/lib/client-route";
import { clientDir, ensureClientDir } from "@/lib/automation/config";

const MAX = 64 * 1024;
const file = (id: string) => path.join(clientDir(id), "vendor_rules.md");
// Free text on purpose: the tool feeds this file to Claude as-is (re-read on every run), so there is no structured editor.
export const GET = croute(ALL, async (c) => { ensureClientDir(c.client.id); return { content: fs.readFileSync(file(c.client.id), "utf8"), maxBytes: MAX }; });
export const PUT = croute(["admin", "bookkeeper"], async (c) => {
  const { content } = z.object({ content: z.string().max(MAX, "Maximal 64 KB") }).parse(await c.req.json());
  ensureClientDir(c.client.id); const f = file(c.client.id); const before = fs.readFileSync(f, "utf8");
  const tmp = `${f}.${process.pid}.tmp`; fs.writeFileSync(tmp, content, { mode: 0o600 }); fs.renameSync(tmp, f);
  c.audit({ action: "automation.vendor_rules_updated", targetRef: `client/${c.client.id}`, before: { chars: before.length }, after: { chars: content.length } });
  return { saved: true, chars: content.length };
});
