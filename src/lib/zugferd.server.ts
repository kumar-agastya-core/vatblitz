// Zero-token extraction path (§3 Stage 2 Path A): if the PDF carries an
// embedded ZUGFeRD/Factur-X CII XML, or a standalone XRechnung UBL/CII XML
// was uploaded directly, parse it deterministically instead of ever
// calling a model. Every function here is defensive — any parse failure
// returns null and the caller falls through to Gemini/Claude, exactly as
// the doc specifies ("never blocks on a page-cap/parse failure").
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFRawStream,
  PDFString,
  decodePDFRawStream,
} from "pdf-lib";
import { XMLParser } from "fast-xml-parser";

import type { InvoiceData, TaxItem } from "./pipeline-tax.server";

const EMBEDDED_XML_NAME_HINTS = [
  "factur-x.xml",
  "zugferd-invoice.xml",
  "xrechnung.xml",
  "invoice.xml",
];

/** Walks the PDF's /Names/EmbeddedFiles name tree looking for a ZUGFeRD/
 * Factur-X/XRechnung attachment and returns its decoded bytes, or null if
 * the PDF has no such attachment (the overwhelming majority of PDFs). */
export async function extractEmbeddedXml(pdfBytes: Uint8Array): Promise<Uint8Array | null> {
  try {
    const doc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true, updateMetadata: false });
    const namesDict = doc.catalog.lookupMaybe(PDFName.of("Names"), PDFDict);
    const embeddedFiles = namesDict?.lookupMaybe(PDFName.of("EmbeddedFiles"), PDFDict);
    const namesArray = embeddedFiles?.lookupMaybe(PDFName.of("Names"), PDFArray);
    if (!namesArray) return null;

    for (let i = 0; i + 1 < namesArray.size(); i += 2) {
      // Name-tree keys are PDFString/PDFHexString (a literal string like
      // "factur-x.xml"), never a PDFName — a PDFName would be a /Slash/Key.
      let filename = "";
      try {
        const nameObj = namesArray.lookupMaybe(i, PDFString, PDFHexString);
        filename = nameObj?.decodeText() ?? "";
      } catch {
        continue;
      }
      const lower = filename.toLowerCase();
      const looksRelevant =
        EMBEDDED_XML_NAME_HINTS.some((hint) => lower.endsWith(hint)) || lower.endsWith(".xml");
      if (!looksRelevant) continue;

      const filespec = namesArray.lookupMaybe(i + 1, PDFDict);
      const ef = filespec?.lookupMaybe(PDFName.of("EF"), PDFDict);
      const fRef = ef?.get(PDFName.of("F")) ?? ef?.get(PDFName.of("UF"));
      if (!fRef) continue;
      const stream = doc.context.lookup(fRef);
      if (!(stream instanceof PDFRawStream)) continue;

      const decoded = decodePDFRawStream(stream).decode();
      return decoded;
    }
    return null;
  } catch {
    return null;
  }
}

/** True if the raw bytes look like a standalone XML file (not a PDF) —
 * Lexware occasionally stores a directly-uploaded XRechnung XML rather
 * than a PDF with an embedded attachment. */
export function looksLikeXml(bytes: Uint8Array): boolean {
  const head = new TextDecoder("utf-8", { fatal: false }).decode(bytes.slice(0, 200)).trimStart();
  return (
    head.startsWith("<?xml") ||
    /^<(rsm:)?CrossIndustryInvoice/.test(head) ||
    /^<(ns\d?:)?Invoice[ >]/.test(head)
  );
}

export type ZugferdResult = {
  invoice: InvoiceData;
  vendorVatId: string | null;
  vendorTaxNumber: string | null;
  vendorCountry: string | null;
  recipientName: string | null;
  flags: string[];
};

const parser = new XMLParser({
  removeNSPrefix: true,
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  textNodeName: "#text",
  isArray: (name) =>
    [
      "SpecifiedTaxRegistration",
      "ApplicableTradeTax",
      "IncludedSupplyChainTradeLineItem",
      "TaxSubtotal",
      "InvoiceLine",
    ].includes(name),
});

function textOf(node: unknown): string | null {
  if (node == null) return null;
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (typeof node === "object" && "#text" in (node as Record<string, unknown>)) {
    const v = (node as Record<string, unknown>)["#text"];
    return v == null ? null : String(v);
  }
  return null;
}

function numOf(node: unknown): number {
  const t = textOf(node);
  const n = t ? Number(t) : NaN;
  return Number.isFinite(n) ? n : 0;
}

/** CII date format "102" = YYYYMMDD. Falls back to passing through an
 * already-ISO string unchanged. */
function ciiDate(node: unknown): string | null {
  const t = textOf((node as Record<string, unknown> | undefined)?.["DateTimeString"] ?? node);
  if (!t) return null;
  if (/^\d{8}$/.test(t)) return `${t.slice(0, 4)}-${t.slice(4, 6)}-${t.slice(6, 8)}`;
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return t;
  return null;
}

function parseCii(root: Record<string, unknown>): ZugferdResult | null {
  const doc = root["CrossIndustryInvoice"] as Record<string, unknown> | undefined;
  if (!doc) return null;

  const exchangedDoc = doc["ExchangedDocument"] as Record<string, unknown> | undefined;
  const invoiceNumber = textOf(exchangedDoc?.["ID"]);
  const issueDate = ciiDate(exchangedDoc?.["IssueDateTime"]);

  const txn = doc["SupplyChainTradeTransaction"] as Record<string, unknown> | undefined;
  const agreement = txn?.["ApplicableHeaderTradeAgreement"] as Record<string, unknown> | undefined;
  const seller = agreement?.["SellerTradeParty"] as Record<string, unknown> | undefined;
  const buyer = agreement?.["BuyerTradeParty"] as Record<string, unknown> | undefined;
  if (!seller) return null;

  const sellerName = textOf(seller["Name"]);
  const taxRegs = (
    Array.isArray(seller["SpecifiedTaxRegistration"])
      ? seller["SpecifiedTaxRegistration"]
      : seller["SpecifiedTaxRegistration"]
        ? [seller["SpecifiedTaxRegistration"]]
        : []
  ) as Array<Record<string, unknown>>;
  let vatId: string | null = null;
  let taxNumber: string | null = null;
  for (const reg of taxRegs) {
    const id = reg["ID"] as Record<string, unknown> | undefined;
    const scheme = (id as { ["@_schemeID"]?: string })?.["@_schemeID"];
    const value = textOf(id);
    if (scheme === "VA") vatId = value;
    else if (scheme === "FC") taxNumber = value;
  }
  const address = seller["PostalTradeAddress"] as Record<string, unknown> | undefined;
  const country = textOf(address?.["CountryID"]);

  const settlement = txn?.["ApplicableHeaderTradeSettlement"] as
    Record<string, unknown> | undefined;
  const payee = settlement?.["PayeePartyCreditorFinancialAccount"] as
    Record<string, unknown> | undefined;
  const iban = textOf(payee?.["IBANID"]);

  const taxes = (
    Array.isArray(settlement?.["ApplicableTradeTax"]) ? settlement!["ApplicableTradeTax"] : []
  ) as Array<Record<string, unknown>>;
  const taxItems: TaxItem[] = taxes.map((t) => ({
    rate: numOf(t["RateApplicablePercent"]),
    net: numOf(t["BasisAmount"]),
    tax: numOf(t["CalculatedAmount"]),
    gross: numOf(t["BasisAmount"]) + numOf(t["CalculatedAmount"]),
  }));
  const reverseCharge = taxes.some((t) => Boolean(textOf(t["ExemptionReasonCode"])));

  const summation = settlement?.["SpecifiedTradeSettlementHeaderMonetarySummation"] as
    Record<string, unknown> | undefined;
  const totalGross = summation ? numOf(summation["GrandTotalAmount"]) : null;
  const totalTax = summation ? numOf(summation["TaxTotalAmount"]) : null;

  const dueDate = ciiDate(
    (settlement?.["SpecifiedTradePaymentTerms"] as Record<string, unknown> | undefined)?.[
      "DueDateDateTime"
    ],
  );

  const flags: string[] = [];
  if (reverseCharge) flags.push("reverse_charge_text");
  if (country && country !== "DE") flags.push("foreign_vendor");
  if (taxItems.length > 1 && new Set(taxItems.map((t) => t.rate)).size > 1)
    flags.push("mixed_rates");
  if (!vatId && taxItems.every((t) => t.tax === 0)) flags.push("no_vat_shown");

  return {
    invoice: {
      vendorName: sellerName,
      iban,
      vatId,
      taxNumber,
      invoiceNumber,
      invoiceDate: issueDate,
      dueDate,
      totalGross,
      totalTax,
      taxItems,
      taxType: "gross",
      categorySuggestion: null,
    },
    vendorVatId: vatId,
    vendorTaxNumber: taxNumber,
    vendorCountry: country,
    recipientName: textOf(buyer?.["Name"]),
    flags,
  };
}

function parseUbl(root: Record<string, unknown>): ZugferdResult | null {
  const doc = root["Invoice"] as Record<string, unknown> | undefined;
  if (!doc) return null;

  const invoiceNumber = textOf(doc["ID"]);
  const issueDate = textOf(doc["IssueDate"]);
  const dueDate = textOf(doc["DueDate"]);

  const supplier = (doc["AccountingSupplierParty"] as Record<string, unknown> | undefined)?.[
    "Party"
  ] as Record<string, unknown> | undefined;
  const customer = (doc["AccountingCustomerParty"] as Record<string, unknown> | undefined)?.[
    "Party"
  ] as Record<string, unknown> | undefined;
  if (!supplier) return null;

  const legalEntity = supplier["PartyLegalEntity"] as Record<string, unknown> | undefined;
  const partyName = (supplier["PartyName"] as Record<string, unknown> | undefined)?.["Name"];
  const sellerName = textOf(legalEntity?.["RegistrationName"]) ?? textOf(partyName);

  const taxScheme = supplier["PartyTaxScheme"] as Record<string, unknown> | undefined;
  const vatId = textOf(taxScheme?.["CompanyID"]);

  const address = supplier["PostalAddress"] as Record<string, unknown> | undefined;
  const country = textOf(
    (address?.["Country"] as Record<string, unknown> | undefined)?.["IdentificationCode"],
  );

  const paymentMeans = doc["PaymentMeans"] as Record<string, unknown> | undefined;
  const iban = textOf(
    (paymentMeans?.["PayeeFinancialAccount"] as Record<string, unknown> | undefined)?.["ID"],
  );

  const taxTotal = doc["TaxTotal"] as Record<string, unknown> | undefined;
  const subtotals = (
    Array.isArray(taxTotal?.["TaxSubtotal"]) ? taxTotal!["TaxSubtotal"] : []
  ) as Array<Record<string, unknown>>;
  const taxItems: TaxItem[] = subtotals.map((s) => ({
    rate: numOf((s["TaxCategory"] as Record<string, unknown> | undefined)?.["Percent"]),
    net: numOf(s["TaxableAmount"]),
    tax: numOf(s["TaxAmount"]),
    gross: numOf(s["TaxableAmount"]) + numOf(s["TaxAmount"]),
  }));
  const reverseCharge = subtotals.some((s) =>
    Boolean(
      textOf((s["TaxCategory"] as Record<string, unknown> | undefined)?.["TaxExemptionReasonCode"]),
    ),
  );

  const monetaryTotal = doc["LegalMonetaryTotal"] as Record<string, unknown> | undefined;
  const totalGross = monetaryTotal ? numOf(monetaryTotal["PayableAmount"]) : null;
  const totalTax = taxTotal ? numOf(taxTotal["TaxAmount"]) : null;

  const flags: string[] = [];
  if (reverseCharge) flags.push("reverse_charge_text");
  if (country && country !== "DE") flags.push("foreign_vendor");
  if (taxItems.length > 1 && new Set(taxItems.map((t) => t.rate)).size > 1)
    flags.push("mixed_rates");
  if (!vatId && taxItems.every((t) => t.tax === 0)) flags.push("no_vat_shown");

  return {
    invoice: {
      vendorName: sellerName,
      iban,
      vatId,
      taxNumber: null,
      invoiceNumber,
      invoiceDate: issueDate,
      dueDate,
      totalGross,
      totalTax,
      taxItems,
      taxType: "gross",
      categorySuggestion: null,
    },
    vendorVatId: vatId,
    vendorTaxNumber: null,
    vendorCountry: country,
    recipientName: textOf(
      (customer?.["PartyLegalEntity"] as Record<string, unknown> | undefined)?.["RegistrationName"],
    ),
    flags,
  };
}

/** Parses CII (ZUGFeRD/Factur-X) or UBL (XRechnung) XML bytes into the
 * pipeline's InvoiceData shape. Returns null on anything unexpected —
 * never throws, since a parse miss should just fall through to the next
 * extraction path, not fail the voucher. */
export function parseZugferdXml(xmlBytes: Uint8Array): ZugferdResult | null {
  try {
    const xmlText = new TextDecoder("utf-8", { fatal: false }).decode(xmlBytes);
    const root = parser.parse(xmlText) as Record<string, unknown>;
    if (root["CrossIndustryInvoice"]) return parseCii(root);
    if (root["Invoice"]) return parseUbl(root);
    return null;
  } catch {
    return null;
  }
}

/** Top-level entry point: try the embedded-in-PDF path, then (if the
 * downloaded bytes are themselves an XML file, not a PDF) the standalone
 * path. Returns null if neither applies — the ordinary extraction path
 * (Gemini/Claude) runs as before, at zero extra cost from this attempt. */
export async function tryZugferdExtraction(fileBytes: Uint8Array): Promise<ZugferdResult | null> {
  if (looksLikeXml(fileBytes)) {
    return parseZugferdXml(fileBytes);
  }
  const embedded = await extractEmbeddedXml(fileBytes);
  if (!embedded) return null;
  return parseZugferdXml(embedded);
}
