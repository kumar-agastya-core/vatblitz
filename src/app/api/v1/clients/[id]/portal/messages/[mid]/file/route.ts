import fs from "fs";
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { assertClientAccess } from "@/lib/permissions";
import { attachmentAllowed, attachmentType } from "@/lib/portal/attachments";

// Firm staff download a message attachment (same client-access rules as every other client route).
export async function GET(_r: NextRequest, { params }: { params: Promise<{ id: string; mid: string }> }) {
  const s = await getSession(); if (!s) return NextResponse.json({ error: "401" }, { status: 401 });
  const { id, mid } = await params;
  try { await assertClientAccess(s, id); } catch { return NextResponse.json({ error: "403" }, { status: 403 }); }
  const m = await db.portalMessage.findFirst({ where: { id: mid, clientId: id } });
  if (!m?.attachmentRef || !m.attachmentName || !attachmentAllowed(id, m.attachmentRef)) return NextResponse.json({ error: "404" }, { status: 404 });
  return new NextResponse(new Uint8Array(fs.readFileSync(m.attachmentRef)), { headers: { "content-type": attachmentType(m.attachmentName) ?? "application/octet-stream", "content-disposition": `inline; filename="${encodeURIComponent(m.attachmentName)}"`, "x-content-type-options": "nosniff" } });
}
