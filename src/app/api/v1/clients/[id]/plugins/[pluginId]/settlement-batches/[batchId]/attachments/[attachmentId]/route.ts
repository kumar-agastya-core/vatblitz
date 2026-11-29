// Streams a delivery-plugin settlement batch's source PDF so the user can view it inline (browser's own PDF
// viewer, never a forced download) right next to the figures it produced - "how did that number come about".
// Mirrors automation/review/[file]/pdf/route.ts's pattern: a plain GET, not wrapped by croute/route() (which
// always JSON-wraps its return value and would mangle a binary response), auth + client-scoping done by hand.
import fs from "fs";
import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { assertClientAccess } from "@/lib/permissions";
import { db } from "@/lib/db";

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string; pluginId: string; batchId: string; attachmentId: string }> }) {
  const { id, pluginId, batchId, attachmentId } = await params;
  const s = await getSession();
  if (!s) return NextResponse.json({ error: "Nicht angemeldet" }, { status: 401 });
  try { await assertClientAccess(s, id); } catch { return NextResponse.json({ error: "Nicht gefunden" }, { status: 404 }); }

  const att = await db.pluginSettlementAttachment.findFirst({
    where: { id: attachmentId, batchId, batch: { id: batchId, clientId: id, clientPluginId: pluginId } },
  });
  if (!att || !fs.existsSync(att.fileRef)) return NextResponse.json({ error: "Dokument nicht gefunden" }, { status: 404 });

  return new NextResponse(new Uint8Array(fs.readFileSync(att.fileRef)), {
    headers: { "content-type": att.mimeType, "content-disposition": `inline; filename="${att.fileName.replace(/["\r\n]/g, "_")}"`, "cache-control": "private, no-store" },
  });
}
