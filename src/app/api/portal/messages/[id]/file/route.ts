import fs from "fs";
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getPortalSession } from "@/lib/portal/auth";
import { attachmentAllowed, attachmentType } from "@/lib/portal/attachments";

export async function GET(_r: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const u = await getPortalSession(); if (!u) return NextResponse.json({ error: "401" }, { status: 401 });
  const m = await db.portalMessage.findFirst({ where: { id: (await params).id, clientId: u.clientId } });
  if (!m?.attachmentRef || !m.attachmentName || !attachmentAllowed(u.clientId, m.attachmentRef)) return NextResponse.json({ error: "404" }, { status: 404 });
  return new NextResponse(new Uint8Array(fs.readFileSync(m.attachmentRef)), { headers: { "content-type": attachmentType(m.attachmentName) ?? "application/octet-stream", "content-disposition": `inline; filename="${encodeURIComponent(m.attachmentName)}"`, "x-content-type-options": "nosniff", "cache-control": "private, max-age=60" } });
}
