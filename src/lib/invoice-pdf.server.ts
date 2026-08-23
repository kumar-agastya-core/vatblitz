// Server-only: renders a single-page German invoice PDF with pdf-lib.
// Pure JS, no filesystem/native deps — this runs on Cloudflare Workers,
// not Node, so libraries like pdfkit/puppeteer that need a real fs or a
// browser aren't an option here.
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import type { BillingProfile, Client } from "./types";

export type InvoiceLineData = {
  invoiceNumber: string;
  issuedAt: Date;
  periodStart: Date;
  periodEnd: Date;
  amount: number;
};

function formatDate(d: Date): string {
  return d.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" });
}

function formatEur(n: number): string {
  return new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format(n);
}

export async function renderInvoicePdf(
  issuer: BillingProfile | null,
  client: Client,
  invoice: InvoiceLineData,
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595.28, 841.89]); // A4 in points
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.06, 0.06, 0.07);
  const muted = rgb(0.4, 0.4, 0.44);

  let y = 800;
  const left = 56;
  const draw = (
    text: string,
    opts: { x?: number; size?: number; f?: typeof font; color?: ReturnType<typeof rgb> } = {},
  ) => {
    page.drawText(text, {
      x: opts.x ?? left,
      y,
      size: opts.size ?? 10,
      font: opts.f ?? font,
      color: opts.color ?? ink,
    });
  };

  // Issuer block, top-left.
  draw(issuer?.company_name || "—", { f: bold, size: 12 });
  y -= 14;
  if (issuer?.street) {
    draw(issuer.street, { color: muted });
    y -= 12;
  }
  if (issuer?.zip || issuer?.city) {
    draw(`${issuer?.zip ?? ""} ${issuer?.city ?? ""}`.trim(), { color: muted });
    y -= 12;
  }
  if (issuer?.steuernummer) {
    draw(`Steuernummer: ${issuer.steuernummer}`, { color: muted });
    y -= 12;
  }
  if (issuer?.own_vat_id) {
    draw(`USt-IdNr.: ${issuer.own_vat_id}`, { color: muted });
    y -= 12;
  }

  // Client block + invoice meta, right side.
  let ry = 800;
  const right = 340;
  const drawRight = (text: string, opts: { size?: number; f?: typeof font } = {}) => {
    page.drawText(text, {
      x: right,
      y: ry,
      size: opts.size ?? 10,
      font: opts.f ?? font,
      color: ink,
    });
  };
  drawRight(client.name, { f: bold, size: 12 });
  ry -= 14;
  if (client.street) {
    drawRight(client.street);
    ry -= 12;
  }
  if (client.zip || client.city) {
    drawRight(`${client.zip ?? ""} ${client.city ?? ""}`.trim());
    ry -= 12;
  }

  y = Math.min(y, ry) - 40;

  draw(`Rechnung ${invoice.invoiceNumber}`, { f: bold, size: 16 });
  y -= 24;
  draw(`Rechnungsdatum: ${formatDate(invoice.issuedAt)}`);
  y -= 14;
  draw(`Leistungszeitraum: ${formatDate(invoice.periodStart)} – ${formatDate(invoice.periodEnd)}`);
  y -= 30;

  // Line item table.
  draw("Beschreibung", { f: bold });
  page.drawText("Betrag", { x: 480, y, size: 10, font: bold, color: ink });
  y -= 8;
  page.drawLine({
    start: { x: left, y },
    end: { x: 540, y },
    thickness: 0.5,
    color: rgb(0.85, 0.85, 0.87),
  });
  y -= 18;
  draw(
    `Bookkeeping-Service — ${formatDate(invoice.periodStart)} bis ${formatDate(invoice.periodEnd)}`,
  );
  page.drawText(formatEur(invoice.amount), { x: 480, y, size: 10, font, color: ink });
  y -= 8;
  page.drawLine({
    start: { x: left, y },
    end: { x: 540, y },
    thickness: 0.5,
    color: rgb(0.85, 0.85, 0.87),
  });
  y -= 22;

  if (issuer?.kleinunternehmer) {
    draw("Gemäß § 19 UStG wird keine Umsatzsteuer berechnet.", { size: 9, color: muted });
    y -= 14;
    draw(`Gesamtbetrag: ${formatEur(invoice.amount)}`, { f: bold, size: 12 });
  } else {
    const net = invoice.amount / 1.19;
    const vat = invoice.amount - net;
    draw(`Nettobetrag: ${formatEur(net)}`, { color: muted, size: 9 });
    y -= 12;
    draw(`zzgl. 19% USt: ${formatEur(vat)}`, { color: muted, size: 9 });
    y -= 16;
    draw(`Gesamtbetrag: ${formatEur(invoice.amount)}`, { f: bold, size: 12 });
  }
  y -= 30;

  if (issuer?.iban) {
    draw(`Bitte überweisen an: ${issuer.iban}${issuer.bic ? ` (${issuer.bic})` : ""}`, {
      size: 9,
      color: muted,
    });
    y -= 12;
  }
  draw(`Verwendungszweck: ${invoice.invoiceNumber}`, { size: 9, color: muted });

  return doc.save();
}
