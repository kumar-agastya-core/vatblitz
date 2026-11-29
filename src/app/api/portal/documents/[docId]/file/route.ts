import fs from "fs";
import path from "path";
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getPortalSession } from "@/lib/portal/auth";

// Streams a document - only when it belongs to the session's own client (the clientId is part of the lookup, not a separate check).
export async function GET(_req: NextRequest, { params }: { params: Promise<{ docId: string }> }) {
  const u = await getPortalSession(); if (!u) return NextResponse.json({ error: "401" }, { status: 401 });
  const { docId } = await params;
  const d = await db.stagedDocument.findFirst({ where: { id: docId, clientId: u.clientId } });
  const root = path.join(process.cwd(), ".data", "uploads", u.clientId) + path.sep;
  if (!d || !path.resolve(d.fileRef).startsWith(root) || !fs.existsSync(d.fileRef)) return NextResponse.json({ error: "404" }, { status: 404 });
  const ext = path.extname(d.fileName).toLowerCase(); const type = ext === ".pdf" ? "application/pdf" : ext === ".png" ? "image/png" : "image/jpeg";
  return new NextResponse(new Uint8Array(fs.readFileSync(d.fileRef)), { headers: { "content-type": type, "content-disposition": "inline", "x-content-type-options": "nosniff", "cache-control": "private, max-age=60" } });
}
