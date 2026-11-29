import fs from "fs";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { assertClientAccess } from "@/lib/permissions";
export async function GET(_: Request, { params }: { params: Promise<{ id: string; jobId: string }> }) {
  const s = await getSession(); if (!s) return NextResponse.json({ error: "Nicht angemeldet" }, { status: 401 });
  const { id, jobId } = await params; await assertClientAccess(s, id);
  const j = await db.exportJob.findFirst({ where: { id: jobId, clientId: id, firmId: s.firmId } });
  if (!j?.filePath || !fs.existsSync(j.filePath)) return NextResponse.json({ error: "Export nicht gefunden" }, { status: 404 });
  await db.exportJob.update({ where: { id: j.id }, data: { status: "downloaded" } });
  return new NextResponse(fs.readFileSync(j.filePath), { headers: { "content-type": "application/json", "content-disposition": `attachment; filename="gobd-export-${j.id.slice(0, 8)}.json"` } });
}
