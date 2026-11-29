// Portal self-test over real HTTP against the running dev server (:3000). Uses ONLY throwaway clients (never demo data).
// Usage: tsx --env-file=.env scripts/portal-selftest.ts
import { PrismaClient } from "@prisma/client";
import { selftestClient } from "./_selftest-client";
import { attachQuestion, humanizeDescription, refreshClientContext } from "../src/lib/portal/context";

const db = new PrismaClient(); const B = process.env.BASE ?? "http://localhost:3000";
const ip = `203.0.113.${Math.floor(Math.random() * 250)}-${Date.now()}`; // fresh client address per run so the login throttle does not trip on reruns
const must = (c: unknown, m: string) => { console.log(c ? "  PASS" : "  FAIL", m); if (!c) process.exitCode = 1; };
const cookieOf = (r: Response) => (r.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).join("; ");
const j = async (r: Response) => r.json().catch(() => ({}));

async function main() {
  const A = await selftestClient(db); const firm = await db.firm.findFirstOrThrow({ where: { id: A.firmId } });
  const NAME_B = "Selftest B GmbH (do not use)";
  const Bc = (await db.client.findFirst({ where: { name: NAME_B } })) ?? await db.client.create({ data: { firmId: A.firmId, name: NAME_B, legalForm: A.legalForm, accountingMethod: A.accountingMethod, skrVersion: A.skrVersion, industryTag: A.industryTag, status: "inactive", archived: true } });
  const email = "owner-selftest@example.test"; const email2 = "owner-b-selftest@example.test"; const pw = "correct-horse-battery";
  await db.outboxEmail.deleteMany({ where: { toEmail: { in: [email, email2] } } }); await db.clientPortalUser.deleteMany({ where: { OR: [{ email: { in: [email, email2] } }, { clientId: { in: [A.id, Bc.id] } }] } }); await db.portalMessage.deleteMany({ where: { clientId: { in: [A.id, Bc.id] } } }); await db.portalEvent.deleteMany({ where: { clientId: { in: [A.id, Bc.id] } } });
  await db.exception.deleteMany({ where: { clientId: { in: [A.id, Bc.id] } } }); await db.stagedDocument.deleteMany({ where: { clientId: { in: [A.id, Bc.id] } } });

  console.log("0) humanised plugin descriptions (no raw pipe codes for owners)");
  must(humanizeDescription("Order|Promotion|Shipping") === "Promotion / Shipping", "Order|Promotion|Shipping -> Promotion / Shipping");
  must(humanizeDescription("other-transaction|other-transaction|Storage Fee") === "Storage Fee", "other-transaction|other-transaction|Storage Fee -> Storage Fee");
  must(humanizeDescription("Order|ItemPrice|Principal") === "Item Price / Principal", "camelCase split");
  must(!humanizeDescription("a|b|c|d").includes("|") && humanizeDescription("Solo") === "Solo" && humanizeDescription("other-transaction") === "Other transaction", "never a pipe; single token kept");

  console.log("1) firm login + invite");
  const fl = await fetch(`${B}/api/v1/auth/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "admin@demo.de", password: "demo1234" }) });
  const firmCookie = cookieOf(fl); must(fl.ok && firmCookie.includes("vb_session"), "firm admin logged in");
  const fh = { "content-type": "application/json", cookie: firmCookie };
  const inv = await j(await fetch(`${B}/api/v1/clients/${A.id}/portal`, { method: "POST", headers: fh, body: JSON.stringify({ email, name: "Olga Owner" }) }));
  const token = new URL(inv.setupUrl).searchParams.get("token")!; must(!!token, "invite returned a one-time link");
  must((await db.outboxEmail.count({ where: { toEmail: email } })) === 1, "invite mail in outbox");
  must((await db.portalMessage.count({ where: { clientId: A.id, authorType: "firm" } })) === 1, "intro message pre-seeded from the bookkeeper");
  const second = await fetch(`${B}/api/v1/clients/${A.id}/portal`, { method: "POST", headers: fh, body: JSON.stringify({ email: email2, name: "Second" }) });
  must(second.status === 409, "a second login for the same client is refused (v1: one per client)");

  console.log("2) distinct login errors");
  const login = (e: string, p: string) => fetch(`${B}/api/portal/auth/login`, { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": ip }, body: JSON.stringify({ email: e, password: p }) });
  must((await login(email, "whatever-1234")).status === 403, "invited, not yet activated -> 403");
  must((await login("nobody@example.test", "x")).status === 401, "unknown account -> 401 (same as wrong password)");
  const bad = await fetch(`${B}/api/portal/auth/setup`, { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": ip }, body: JSON.stringify({ token: "x".repeat(30), password: pw }) });
  must(bad.status === 410, "bogus / expired link -> 410");
  const short = await fetch(`${B}/api/portal/auth/setup`, { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": ip }, body: JSON.stringify({ token, password: "short" }) });
  must(short.status === 422, "short password refused");
  const su = await fetch(`${B}/api/portal/auth/setup`, { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": ip }, body: JSON.stringify({ token, password: pw }) });
  const pc = cookieOf(su); must(su.ok && pc.includes("vb_portal"), "setup link activates the account and signs in");
  must((await fetch(`${B}/api/portal/auth/setup`, { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": ip }, body: JSON.stringify({ token, password: pw }) })).status === 410, "the link is single-use");
  must((await login(email, "wrong-password-1")).status === 401, "wrong password -> 401");
  const ph = { cookie: pc };

  console.log("3) realm isolation (structural)");
  must((await fetch(`${B}/api/portal/context`, { headers: ph })).ok, "portal session reads its own context");
  must((await fetch(`${B}/api/v1/clients`, { headers: ph })).status === 401, "portal cookie -> firm API: 401");
  must((await fetch(`${B}/api/v1/clients/${A.id}`, { headers: ph })).status === 401, "portal cookie -> firm client endpoint: 401");
  for (const p of ["/dashboard", `/clients/${A.id}`, "/team"]) { const r = await fetch(`${B}${p}`, { headers: ph, redirect: "manual" }); must(r.status >= 300 && r.status < 400 && (r.headers.get("location") ?? "").includes("/login") && !(r.headers.get("location") ?? "").includes("/portal"), `portal cookie -> firm page ${p}: redirected to firm login`); }
  must((await fetch(`${B}/api/portal/context`, { headers: { cookie: firmCookie } })).status === 401, "firm cookie -> portal API: 401");
  const fp = await fetch(`${B}/portal`, { headers: { cookie: firmCookie }, redirect: "manual" }); must((fp.headers.get("location") ?? "").includes("/portal/login"), "firm cookie -> /portal: redirected to portal login");
  must((await fetch(`${B}/api/v1/clients`, { headers: { authorization: `Bearer ${pc.split("=")[1]}` } })).status === 401, "portal token used as firm Bearer token: 401");

  console.log("4) needs-your-input: ask, answer, never resolve");
  const v = await db.voucherMirror.create({ data: { clientId: A.id, lexwareVoucherId: `selftest-${Date.now()}`, voucherType: "purchaseinvoice", voucherStatus: "open", voucherNumber: "ER-0195", voucherDate: new Date(), contactName: "Bürowelt AG", totalAmount: 119, openAmount: 119, lexwareCategoryId: "x" } });
  const ex = await db.exception.create({ data: { clientId: A.id, type: "unclassified_invoice", severity: "medium", description: "x", sourceRecordRef: `voucher/${v.id}` } });
  const exB = await db.exception.create({ data: { clientId: Bc.id, type: "unclassified_invoice", severity: "medium", description: "x", sourceRecordRef: "voucher/none" } });
  const sync = await db.exception.create({ data: { clientId: A.id, type: "sync_error", severity: "high", description: "x", sourceRecordRef: "connection/x" } });
  for (const e of [ex, exB, sync]) await attachQuestion(e.id);
  const exA = await db.exception.findUniqueOrThrow({ where: { id: ex.id } }); const sy = await db.exception.findUniqueOrThrow({ where: { id: sync.id } });
  must(exA.answerableByClient && !!exA.clientQuestion?.includes("ER-0195"), "unclassified invoice -> plain-language question written at creation");
  must(!sy.answerableByClient && !sy.clientQuestion, "sync_error is NOT answerable (config table decides)");
  await refreshClientContext(A.id); // in the app this runs on exception creation / sync / resolve
  const ctx = await j(await fetch(`${B}/api/portal/context`, { headers: ph }));
  const mine = (ctx.openExceptions ?? []).find((x: any) => x.id === ex.id);
  must(!!mine && (ctx.openExceptions ?? []).length === 1, "context lists exactly the one answerable question (not sync_error, not the other client's)");
  must(ctx.status === "red", "traffic light is red while a high-severity item is open");
  const wrong = await fetch(`${B}/api/portal/needs-input/${exB.id}/answer`, { method: "POST", headers: { ...ph, "content-type": "application/json" }, body: JSON.stringify({ text: "x" }) }); must(wrong.status === 404, "answering ANOTHER client's exception -> 404");
  const nonAns = await fetch(`${B}/api/portal/needs-input/${sync.id}/answer`, { method: "POST", headers: { ...ph, "content-type": "application/json" }, body: JSON.stringify({ text: "x" }) }); must(nonAns.status === 404, "answering a non-answerable exception -> 404");
  const ans = await fetch(`${B}/api/portal/needs-input/${ex.id}/answer`, { method: "POST", headers: { ...ph, "content-type": "application/json" }, body: JSON.stringify({ text: "Office supplies" }) }); must(ans.ok, "owner answers");
  const after = await db.exception.findUniqueOrThrow({ where: { id: ex.id } });
  must((after.clientAnswer as any)?.text === "Office supplies" && after.resolvedAt === null && !after.dismissed, "answer stored; exception NOT resolved");
  const ctx2 = await j(await fetch(`${B}/api/portal/context`, { headers: ph }));
  must(ctx2.openExceptions.length === 0 && ctx2.answeredWaiting.length === 1, "moves to 'answered, waiting on your bookkeeper'");
  must((await fetch(`${B}/api/v1/clients/${A.id}/exceptions/${ex.id}/resolve`, { method: "PATCH", headers: { ...ph, "content-type": "application/json" }, body: JSON.stringify({ action: "acknowledge" }) })).status === 401, "portal cannot call the firm resolve endpoint");
  const fx = await j(await fetch(`${B}/api/v1/clients/${A.id}/exceptions?category=unclassified`, { headers: fh })); must(fx.items?.find((x: any) => x.id === ex.id)?.clientAnswer?.text === "Office supplies", "firm side sees the owner's answer on the exception");

  console.log("5) documents");
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
  const fd = new FormData(); fd.append("file", new File([png], "kassenbon.png", { type: "image/png" }));
  const up = await fetch(`${B}/api/portal/documents`, { method: "POST", headers: ph, body: fd }); const upj = await j(up); must(up.ok && !!upj.id, "owner uploads an image");
  const bad2 = new FormData(); bad2.append("file", new File(["x"], "evil.exe", { type: "application/x-msdownload" }));
  must((await fetch(`${B}/api/portal/documents`, { method: "POST", headers: ph, body: bad2 })).status === 422, "disallowed file type refused");
  const docs = await j(await fetch(`${B}/api/portal/documents`, { headers: ph })); must(docs.items?.[0]?.status === "processing", "status: processing");
  const sd = await db.stagedDocument.findUniqueOrThrow({ where: { id: upj.id } }); must(sd.uploadedBy === "client", "stored as uploadedBy=client (firm queue flags it)");
  must((await fetch(`${B}/api/portal/documents/${upj.id}/file`, { headers: ph })).status === 200, "owner can open own document");
  const other = await db.stagedDocument.create({ data: { clientId: Bc.id, uploadedByUserId: "x", fileRef: "/etc/hosts", fileName: "x.pdf", lexwareVoucherId: "x" } });
  must((await fetch(`${B}/api/portal/documents/${other.id}/file`, { headers: ph })).status === 404, "another client's document -> 404");
  const fdocs = await j(await fetch(`${B}/api/v1/clients/${A.id}/documents`, { headers: fh })); must(fdocs.items?.find((d: any) => d.id === upj.id)?.fromClient === true, "firm documents list flags 'from client'");

  console.log("6) messages + activity");
  const mp = await fetch(`${B}/api/portal/messages`, { method: "POST", headers: { ...ph, "content-type": "application/json" }, body: JSON.stringify({ body: "Hello bookkeeper" }) }); must(mp.ok, "owner sends a message");
  const reply = await fetch(`${B}/api/v1/clients/${A.id}/portal/messages`, { method: "POST", headers: fh, body: JSON.stringify({ body: "Hi Olga" }) }); must(reply.ok, "firm replies");
  const fm = await j(await fetch(`${B}/api/v1/clients/${A.id}/portal/messages`, { headers: fh })); must(fm.items.find((m: any) => m.authorType === "client")?.readAt, "firm reading marks the owner's message seen");
  const om = await j(await fetch(`${B}/api/portal/messages`, { headers: ph })); must(om.items.length >= 3 && om.items.every((m: any) => m.clientId === A.id), "owner thread: intro + 2 messages, own client only");
  const act = await j(await fetch(`${B}/api/portal/activity`, { headers: ph })); const types = act.items.map((e: any) => e.type);
  must(["document_uploaded", "exception_answered", "message_sent"].every((t) => types.includes(t)), "structured activity events recorded: " + [...new Set(types)].join(","));

  console.log("6b) remaining pages: auth-gated, own-client data, attachments, settings");
  const eps = ["/reports/bwa?period=year", "/reports/balance-sheet", "/deadlines", "/vat", "/income", "/bank", "/settings", "/me", "/context"];
  for (const e of eps) must((await fetch(`${B}/api/portal${e}`)).status === 401, `no session -> 401 ${e}`);
  for (const e of eps) must((await fetch(`${B}/api/portal${e}`, { headers: ph })).ok, `session -> 200 ${e}`);
  const cx = await j(await fetch(`${B}/api/portal/context`, { headers: ph })); must(cx.charts?.months?.length === 12 && Array.isArray(cx.loans), "context carries 12-month charts + loans");
  const bw = await j(await fetch(`${B}/api/portal/reports/bwa?period=quarter&back=1`, { headers: ph })); must(bw.kind === "quarter" && !!bw.current?.period && !!bw.previous, "BWA with comparison period");
  const st = await j(await fetch(`${B}/api/portal/settings`, { headers: ph })); must(/^belege@[a-z0-9-]+\.vatblitz\.de$/.test(st.forwardingEmail) && st.forwardingActive === false, "forwarding address shown, flagged not active yet");
  must((await fetch(`${B}/api/portal/settings`, { method: "PATCH", headers: { ...ph, "content-type": "application/json" }, body: JSON.stringify({ push: true }) })).ok && (await db.clientPortalUser.findUniqueOrThrow({ where: { email } })).notifyPush === true, "notification preference saved");
  const mfd = new FormData(); mfd.append("body", "see attached"); mfd.append("file", new File([png], "bon.png", { type: "image/png" }));
  const am = await j(await fetch(`${B}/api/portal/messages`, { method: "POST", headers: ph, body: mfd })); must(!!am.attachmentName, "owner message with attachment");
  must((await fetch(`${B}/api/portal/messages/${am.id}/file`, { headers: ph })).status === 200, "owner opens own attachment");
  must((await fetch(`${B}/api/v1/clients/${A.id}/portal/messages/${am.id}/file`, { headers: fh })).status === 200, "firm opens the attachment");
  must((await fetch(`${B}/api/v1/clients/${A.id}/portal/messages/${am.id}/file`, { headers: ph })).status === 401, "portal cookie cannot use the firm attachment route");
  const evil = new FormData(); evil.append("body", "x"); evil.append("file", new File(["x"], "a.exe", { type: "application/x-msdownload" })); must((await fetch(`${B}/api/portal/messages`, { method: "POST", headers: ph, body: evil })).status === 422, "attachment type allow-list");
  const otherMsg = await db.portalMessage.create({ data: { clientId: Bc.id, body: "b", authorType: "firm", authorId: "x", authorName: "x", attachmentRef: "/etc/hosts", attachmentName: "hosts.pdf" } });
  must((await fetch(`${B}/api/portal/messages/${otherMsg.id}/file`, { headers: ph })).status === 404, "another client's attachment -> 404");

  console.log("6c) BUG 1: firm can hand an ACTIVE, locked-out owner a fresh sign-in link");
  const re = await j(await fetch(`${B}/api/v1/clients/${A.id}/portal`, { method: "POST", headers: fh, body: JSON.stringify({ email, name: "Olga Owner" }) })); must(!!re.setupUrl, "reissue on an active account returns a one-time link");
  const newPw = "brand-new-password-9"; const rs = await fetch(`${B}/api/portal/auth/setup`, { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": ip }, body: JSON.stringify({ token: new URL(re.setupUrl).searchParams.get("token"), password: newPw }) });
  must(rs.ok, "owner completes the reset through that link"); must((await login(email, pw)).status === 401 && (await login(email, newPw)).ok, "old password dead, new password works");

  console.log("7) disable + reset");
  const uid = (await db.clientPortalUser.findUniqueOrThrow({ where: { email } })).id;
  must((await fetch(`${B}/api/v1/clients/${A.id}/portal`, { method: "PATCH", headers: fh, body: JSON.stringify({ userId: uid, status: "disabled" }) })).ok, "firm disables the account");
  must((await fetch(`${B}/api/portal/context`, { headers: ph })).status === 401, "disabled user's existing session stops working immediately");
  must((await login(email, newPw)).status === 403, "disabled -> 403 distinct message");
  await fetch(`${B}/api/v1/clients/${A.id}/portal`, { method: "PATCH", headers: fh, body: JSON.stringify({ userId: uid, status: "active" }) });
  const before = await db.outboxEmail.count({ where: { toEmail: email } });
  must((await fetch(`${B}/api/portal/auth/forgot`, { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": ip }, body: JSON.stringify({ email }) })).ok && (await db.outboxEmail.count({ where: { toEmail: email } })) === before + 1, "forgot password -> reset mail in outbox");
  must((await fetch(`${B}/api/portal/auth/forgot`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "nobody@example.test" }) })).ok, "forgot for unknown address answers the same (no account enumeration)");

  // cleanup (throwaway data only)
  await db.exception.deleteMany({ where: { clientId: { in: [A.id, Bc.id] } } }); await db.voucherMirror.deleteMany({ where: { id: v.id } }); await db.stagedDocument.deleteMany({ where: { clientId: { in: [A.id, Bc.id] } } });
  await db.portalMessage.deleteMany({ where: { clientId: { in: [A.id, Bc.id] } } }); await db.portalEvent.deleteMany({ where: { clientId: { in: [A.id, Bc.id] } } }); await db.clientPortalUser.deleteMany({ where: { email: { in: [email, email2] } } });
  await db.activityLogEntry.deleteMany({ where: { clientId: { in: [A.id, Bc.id] }, action: { startsWith: "portal." } } });
  void firm;
}
main().catch((e) => { console.error(e); process.exit(1); }).finally(() => db.$disconnect());
