// Streams a staged vendor-invoice document so it opens inline in the browser's own PDF/image viewer - same
// pattern as settlement-batches/.../attachments/[attachmentId]/route.ts and automation/review/[file]/pdf/route.ts:
// a plain GET outside croute/route() (which always JSON-wraps its return value and would mangle a binary body).
import fs from "fs";
import path from "path";
import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { assertClientAccess } from "@/lib/permissions";
import { db } from "@/lib/db";

const MIME: Record<string, string> = { ".pdf": "application/pdf", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png" };

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string; docId: string }> }) {
  const { id, docId } = await params;
  const s = await getSession();
  if (!s) return NextResponse.json({ error: "Nicht angemeldet" }, { status: 401 });
  try { await assertClientAccess(s, id); } catch { return NextResponse.json({ error: "Nicht gefunden" }, { status: 404 }); }

  const doc = await db.stagedDocument.findFirst({ where: { id: docId, clientId: id } });
  if (!doc || !fs.existsSync(doc.fileRef)) return NextResponse.json({ error: "Dokument nicht gefunden" }, { status: 404 });

  const mime = MIME[path.extname(doc.fileName).toLowerCase()] ?? "application/octet-stream";
  return new NextResponse(new Uint8Array(fs.readFileSync(doc.fileRef)), {
    headers: { "content-type": mime, "content-disposition": `inline; filename="${doc.fileName.replace(/["\r\n]/g, "_")}"`, "cache-control": "private, no-store" },
  });
}
