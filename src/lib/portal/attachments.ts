import fs from "fs";
import path from "path";
import { randomUUID } from "crypto";
import { HttpError } from "../permissions";

const TYPES: Record<string, string> = { ".pdf": "application/pdf", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg" };
export const attachmentType = (name: string) => TYPES[path.extname(name).toLowerCase()];
const dirOf = (clientId: string) => path.join(process.cwd(), ".data", "portal-attachments", clientId);
/** Message attachments live in a per-client folder; the file route below re-checks that the path stays inside it. */
export async function saveAttachment(clientId: string, f: File) {
  if (!attachmentType(f.name) || !Object.values(TYPES).includes(f.type)) throw new HttpError(422, "Validierungsfehler", { fieldErrors: { file: ["Nur PDF, JPG oder PNG erlaubt"] } });
  if (f.size > 5 * 1024 * 1024) throw new HttpError(422, "Validierungsfehler", { fieldErrors: { file: ["Maximal 5 MB"] } });
  const dir = dirOf(clientId); fs.mkdirSync(dir, { recursive: true });
  const ref = path.join(dir, `${randomUUID()}-${f.name.replace(/[^\w.\-]/g, "_")}`); fs.writeFileSync(ref, Buffer.from(await f.arrayBuffer()));
  return { ref, name: f.name };
}
export const attachmentAllowed = (clientId: string, ref: string) => path.resolve(ref).startsWith(dirOf(clientId) + path.sep) && fs.existsSync(ref);
