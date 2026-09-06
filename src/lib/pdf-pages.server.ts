// Page-cap helper for Stage 2 extraction (§3 Stage 2 Path B): a 30-page
// telecom bill costs 10× a normal invoice in extraction tokens, and the
// totals are never on page 12. Send only the first 3 and the last page.
import { PDFDocument } from "pdf-lib";

/** Returns a new, smaller PDF containing only the first `maxLeading` pages
 * plus the last page (deduplicated if the document is already short).
 * Falls back to the original bytes if the PDF can't be parsed (never
 * blocks extraction on a page-cap failure) or is already within budget. */
export async function capPdfPages(bytes: Uint8Array, maxLeading = 3): Promise<Uint8Array> {
  try {
    const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
    const total = src.getPageCount();
    if (total <= maxLeading + 1) return bytes;

    const indices = Array.from({ length: Math.min(maxLeading, total) }, (_, i) => i);
    const lastIndex = total - 1;
    if (!indices.includes(lastIndex)) indices.push(lastIndex);

    const out = await PDFDocument.create();
    const copied = await out.copyPages(src, indices);
    for (const page of copied) out.addPage(page);
    return await out.save();
  } catch {
    // A malformed/encrypted PDF just goes through uncapped — extraction
    // quality may suffer but nothing breaks.
    return bytes;
  }
}
