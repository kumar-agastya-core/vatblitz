import { db } from "./db";
/** No mail provider yet: messages land in the OutboxEmail table (visible to firm admins). Replace the body of this function with a real adapter (SMTP/Resend) later. */
export async function sendMail(to: string, subject: string, body: string) {
  await db.outboxEmail.create({ data: { toEmail: to, subject, body } });
}
