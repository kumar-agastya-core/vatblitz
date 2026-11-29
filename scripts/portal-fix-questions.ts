// One-off repair: re-render owner-facing questions that were stored with raw pipe-delimited plugin codes. Usage: tsx --env-file=.env scripts/portal-fix-questions.ts
import { PrismaClient } from "@prisma/client";
import { regenerateOpenQuestions } from "../src/lib/portal/context";
const db = new PrismaClient();
(async () => {
  const bad = (await db.exception.findMany({ where: { clientQuestion: { not: null } }, select: { clientQuestion: true } })).filter((e) => /\|/.test(e.clientQuestion!)).length;
  const n = await regenerateOpenQuestions();
  const after = (await db.exception.findMany({ where: { clientQuestion: { not: null } }, select: { clientQuestion: true, clientAnswer: true } }));
  console.log({ withPipesBefore: bad, regenerated: n, stillWithPipes: after.filter((e) => /\|/.test(e.clientQuestion!)).length, ofWhichAnswered: after.filter((e) => /\|/.test(e.clientQuestion!) && e.clientAnswer).length });
  console.log(after.slice(0, 3).map((e) => e.clientQuestion));
  await db.$disconnect();
})();
