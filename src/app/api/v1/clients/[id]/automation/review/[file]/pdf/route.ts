import fs from "fs";
import path from "path";
import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { assertClientAccess } from "@/lib/permissions";
import { clientDir } from "@/lib/automation/config";

// Streams a waiting invoice PDF so the reviewer can look at the document next to the decision. Auth + client access like every client route; file names are voucher-id only (no path traversal).
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string; file: string }> }) {
  const { id, file } = await params; const s = await getSession(); if (!s) return NextResponse.json({ error: "Nicht angemeldet" }, { status: 401 });
  try { await assertClientAccess(s, id); } catch { return NextResponse.json({ error: "Nicht gefunden" }, { status: 404 }); }
  if (!/^[0-9a-f-]{36}\.pdf$/i.test(file)) return NextResponse.json({ error: "Ungültig" }, { status: 422 });
  for (const folder of ["inbox", "failed", "processed"]) {
    const p = path.join(clientDir(id), "pdf", folder, file);
    if (fs.existsSync(p)) return new NextResponse(new Uint8Array(fs.readFileSync(p)), { headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="${file}"`, "cache-control": "private, no-store" } });
  }
  return NextResponse.json({ error: "Dokument nicht gefunden" }, { status: 404 });
}
