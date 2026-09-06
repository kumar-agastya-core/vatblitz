import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";

import {
  extractEmbeddedXml,
  looksLikeXml,
  parseZugferdXml,
  tryZugferdExtraction,
} from "./zugferd.server";

const CII_XML = `<?xml version="1.0" encoding="UTF-8"?>
<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100"
  xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100"
  xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100">
  <rsm:ExchangedDocument>
    <ram:ID>RE-2026-4711</ram:ID>
    <ram:IssueDateTime><udt:DateTimeString format="102">20260315</udt:DateTimeString></ram:IssueDateTime>
  </rsm:ExchangedDocument>
  <rsm:SupplyChainTradeTransaction>
    <ram:ApplicableHeaderTradeAgreement>
      <ram:SellerTradeParty>
        <ram:Name>Telekom Deutschland GmbH</ram:Name>
        <ram:SpecifiedTaxRegistration><ram:ID schemeID="VA">DE122265872</ram:ID></ram:SpecifiedTaxRegistration>
        <ram:PostalTradeAddress><ram:CountryID>DE</ram:CountryID></ram:PostalTradeAddress>
      </ram:SellerTradeParty>
      <ram:BuyerTradeParty><ram:Name>Agastya GmbH</ram:Name></ram:BuyerTradeParty>
    </ram:ApplicableHeaderTradeAgreement>
    <ram:ApplicableHeaderTradeSettlement>
      <ram:PayeePartyCreditorFinancialAccount><ram:IBANID>DE89370400440532013000</ram:IBANID></ram:PayeePartyCreditorFinancialAccount>
      <ram:ApplicableTradeTax>
        <ram:CalculatedAmount>7.98</ram:CalculatedAmount>
        <ram:BasisAmount>42.01</ram:BasisAmount>
        <ram:RateApplicablePercent>19</ram:RateApplicablePercent>
      </ram:ApplicableTradeTax>
      <ram:SpecifiedTradeSettlementHeaderMonetarySummation>
        <ram:TaxTotalAmount>7.98</ram:TaxTotalAmount>
        <ram:GrandTotalAmount>49.99</ram:GrandTotalAmount>
      </ram:SpecifiedTradeSettlementHeaderMonetarySummation>
    </ram:ApplicableHeaderTradeSettlement>
  </rsm:SupplyChainTradeTransaction>
</rsm:CrossIndustryInvoice>`;

describe("looksLikeXml", () => {
  it("detects a raw XML document", () => {
    expect(looksLikeXml(new TextEncoder().encode(CII_XML))).toBe(true);
  });
  it("does not misdetect a PDF", () => {
    expect(looksLikeXml(new TextEncoder().encode("%PDF-1.7\n..."))).toBe(false);
  });
});

describe("parseZugferdXml (CII)", () => {
  const result = parseZugferdXml(new TextEncoder().encode(CII_XML));

  it("parses successfully", () => {
    expect(result).not.toBeNull();
  });
  it("extracts vendor identity fields", () => {
    expect(result?.invoice.vendorName).toBe("Telekom Deutschland GmbH");
    expect(result?.vendorVatId).toBe("DE122265872");
    expect(result?.invoice.iban).toBe("DE89370400440532013000");
  });
  it("extracts invoice number and date, converting the 102 date format", () => {
    expect(result?.invoice.invoiceNumber).toBe("RE-2026-4711");
    expect(result?.invoice.invoiceDate).toBe("2026-03-15");
  });
  it("extracts totals and a single 19% tax item", () => {
    expect(result?.invoice.totalGross).toBe(49.99);
    expect(result?.invoice.totalTax).toBe(7.98);
    expect(result?.invoice.taxItems).toHaveLength(1);
    expect(result?.invoice.taxItems[0]).toMatchObject({ rate: 19, tax: 7.98 });
  });
  it("captures the recipient name for the self-exclusion check", () => {
    expect(result?.recipientName).toBe("Agastya GmbH");
  });
  it("returns null for garbage input rather than throwing", () => {
    expect(parseZugferdXml(new TextEncoder().encode("not xml at all"))).toBeNull();
    expect(parseZugferdXml(new TextEncoder().encode("<Unrelated/>"))).toBeNull();
  });
});

describe("extractEmbeddedXml + tryZugferdExtraction (round-trip through a real PDF)", () => {
  it("extracts a factur-x.xml attachment written via pdf-lib's own attach()", async () => {
    const doc = await PDFDocument.create();
    doc.addPage([200, 200]);
    await doc.attach(new TextEncoder().encode(CII_XML), "factur-x.xml", {
      mimeType: "application/xml",
      description: "ZUGFeRD invoice",
    });
    const bytes = await doc.save();

    const xml = await extractEmbeddedXml(bytes);
    expect(xml).not.toBeNull();
    expect(new TextDecoder().decode(xml!)).toContain("Telekom Deutschland GmbH");

    const full = await tryZugferdExtraction(bytes);
    expect(full?.invoice.vendorName).toBe("Telekom Deutschland GmbH");
  });

  it("returns null for a PDF with no embedded files", async () => {
    const doc = await PDFDocument.create();
    doc.addPage([200, 200]);
    const bytes = await doc.save();
    expect(await extractEmbeddedXml(bytes)).toBeNull();
    expect(await tryZugferdExtraction(bytes)).toBeNull();
  });

  it("never throws on a malformed PDF", async () => {
    const garbage = new TextEncoder().encode("not a pdf");
    await expect(extractEmbeddedXml(garbage)).resolves.toBeNull();
    await expect(tryZugferdExtraction(garbage)).resolves.toBeNull();
  });
});
