"""
pdf_extractor.py
────────────────
PDF text extraction with German invoice boilerplate stripping.

Usage:
    from pdf_extractor import extract_pdf_text
    text = extract_pdf_text("/path/to/invoice.pdf")
"""

import re
from pathlib import Path

import pdfplumber

# Stop words that indicate the start of boilerplate/legal text.
# Everything from the first occurrence of any of these onwards is stripped.
GLOBAL_STOP_WORDS = [
    "Zahlungsbedingungen",
    "AGB",
    "Allgemeine Geschäftsbedingungen",
    "Bankverbindung",
    "Haftungsausschluss",
    "Impressum",
]


def extract_pdf_text(file_path: str, max_chars: int = 6000) -> str:
    """
    Extract and clean text from a PDF file.

    Steps:
      1. Extract text from all pages using pdfplumber
      2. Truncate at the first occurrence of any GLOBAL_STOP_WORD
      3. Collapse excessive blank lines
      4. Remove header/footer lines that repeat 3+ times
      5. Truncate to max_chars

    Args:
        file_path: Absolute path to the PDF file.
        max_chars: Maximum number of characters to return (default 6000).

    Returns:
        Cleaned, stripped invoice text.

    Raises:
        ValueError: If the file does not exist.
    """
    p = Path(file_path)
    if not p.exists():
        raise ValueError(f"File not found: {file_path}")

    # ── Extract text from all pages ───────────────────────────────────────
    try:
        with pdfplumber.open(str(p)) as pdf:
            page_texts = []
            for page in pdf.pages:
                text = page.extract_text()
                if text:
                    page_texts.append(text)
        full_text = "\n".join(page_texts)
    except Exception as exc:
        # Return whatever partial text we may have accumulated
        full_text = "\n".join(page_texts) if page_texts else ""  # type: ignore[possibly-undefined]
        if not full_text:
            raise ValueError(f"PDF extraction failed: {exc}") from exc

    # ── Strip at first stop-word ──────────────────────────────────────────
    lower = full_text.lower()
    cut = len(full_text)
    for sw in GLOBAL_STOP_WORDS:
        idx = lower.find(sw.lower())
        if 0 <= idx < cut:
            cut = idx
    text = full_text[:cut]

    # ── Collapse runs of 3+ blank lines ──────────────────────────────────
    text = re.sub(r"\n{3,}", "\n\n", text)

    # ── Remove repeated short lines (headers / footers) ───────────────────
    line_counts: dict[str, int] = {}
    for ln in text.splitlines():
        stripped = ln.strip()
        if stripped:
            line_counts[stripped] = line_counts.get(stripped, 0) + 1

    repeated = {s for s, cnt in line_counts.items() if cnt >= 3 and len(s) < 80}
    if repeated:
        seen: dict[str, int] = {}
        kept: list[str] = []
        for ln in text.splitlines():
            stripped = ln.strip()
            if stripped in repeated:
                seen[stripped] = seen.get(stripped, 0) + 1
                if seen[stripped] > 1:
                    continue
            kept.append(ln)
        text = "\n".join(kept)

    return text[:max_chars]
