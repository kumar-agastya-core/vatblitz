import { describe, expect, it } from "vitest";

import {
  formatAge,
  formatDate,
  formatDateTime,
  formatDuration,
  formatEur,
  formatNumber,
  formatPercent,
  tokensToEur,
} from "./format";

// Every call passes an explicit locale so these tests never depend on the
// Zustand locale store (which is UI/browser state, not something a unit
// test for pure formatting logic should reach into).

describe("formatEur", () => {
  // Intl.NumberFormat inserts a non-breaking space (U+00A0) before "€" in
  // de-DE, not a regular space — match that exactly rather than eyeballing it.
  it("formats a positive amount in German locale with € and comma decimal", () => {
    expect(formatEur(1234.5, "de")).toBe("1.234,50 €");
  });

  it("formats a positive amount in English locale with € and dot decimal", () => {
    expect(formatEur(1234.5, "en")).toBe("€1,234.50");
  });

  it("treats null/undefined as zero", () => {
    expect(formatEur(null, "de")).toBe("0,00 €");
    expect(formatEur(undefined, "de")).toBe("0,00 €");
  });

  it("never changes currency with locale — amounts stay EUR for both", () => {
    expect(formatEur(10, "de")).toContain("€");
    expect(formatEur(10, "en")).toContain("€");
  });
});

describe("formatNumber", () => {
  it("uses a thousands separator per locale", () => {
    expect(formatNumber(12345, "de")).toBe("12.345");
    expect(formatNumber(12345, "en")).toBe("12,345");
  });

  it("treats null/undefined as zero", () => {
    expect(formatNumber(null, "de")).toBe("0");
  });
});

describe("formatPercent", () => {
  it("converts a 0..1 fraction to a whole-number percent with a % suffix", () => {
    expect(formatPercent(0.5, "de")).toBe("50 %");
    expect(formatPercent(0.256, "de")).toBe("26 %");
  });

  it("returns an em dash for null, undefined, or NaN — never '0 %', which would be misleading", () => {
    expect(formatPercent(null, "de")).toBe("–");
    expect(formatPercent(undefined, "de")).toBe("–");
    expect(formatPercent(Number.NaN, "de")).toBe("–");
  });
});

describe("formatDate / formatDateTime", () => {
  it("formats a known ISO date as DD.MM.YYYY in German", () => {
    expect(formatDate("2026-03-05T00:00:00.000Z", "de")).toBe("05.03.2026");
  });

  it("returns an em dash for null/undefined/invalid input instead of throwing", () => {
    expect(formatDate(null, "de")).toBe("–");
    expect(formatDate(undefined, "de")).toBe("–");
    expect(formatDate("not-a-date", "de")).toBe("–");
    expect(formatDateTime("not-a-date", "de")).toBe("–");
  });

  it("includes a time component in formatDateTime but not in formatDate", () => {
    const iso = "2026-03-05T14:30:00.000Z";
    expect(formatDate(iso, "de")).not.toMatch(/:/);
    expect(formatDateTime(iso, "de")).toMatch(/\d{2}:\d{2}/);
  });
});

describe("formatDuration", () => {
  it("returns an em dash when there's no start time", () => {
    expect(formatDuration(null, null, "de")).toBe("–");
  });

  it("renders sub-minute durations in seconds", () => {
    const start = "2026-01-01T00:00:00.000Z";
    const end = "2026-01-01T00:00:45.000Z";
    expect(formatDuration(start, end, "de")).toMatch(/45/);
  });

  it("renders multi-minute durations with minutes and leftover seconds", () => {
    const start = "2026-01-01T00:00:00.000Z";
    const end = "2026-01-01T00:02:15.000Z";
    const result = formatDuration(start, end, "de");
    expect(result).toMatch(/2/);
    expect(result).toMatch(/15/);
  });

  it("renders hour-scale durations in hours and minutes", () => {
    const start = "2026-01-01T00:00:00.000Z";
    const end = "2026-01-01T01:30:00.000Z";
    const result = formatDuration(start, end, "de");
    expect(result).toMatch(/1/);
    expect(result).toMatch(/30/);
  });

  it("falls back to 'now' when there's no finish time yet (a still-running pipeline run)", () => {
    // Just confirm it doesn't throw and returns a non-empty string — the
    // exact value is time-dependent since it measures against Date.now().
    const result = formatDuration(new Date(Date.now() - 5000).toISOString(), null, "de");
    expect(result.length).toBeGreaterThan(0);
    expect(result).not.toBe("–");
  });
});

describe("formatAge", () => {
  it("returns an em dash for no timestamp", () => {
    expect(formatAge(null, "de")).toBe("–");
  });

  it("distinguishes today, yesterday, and N days ago", () => {
    const today = new Date().toISOString();
    const yesterday = new Date(Date.now() - 86_400_000 - 1000).toISOString();
    const threeDaysAgo = new Date(Date.now() - 3 * 86_400_000 - 1000).toISOString();

    const todayResult = formatAge(today, "de");
    const yesterdayResult = formatAge(yesterday, "de");
    const threeDaysResult = formatAge(threeDaysAgo, "de");

    expect(todayResult).not.toBe(yesterdayResult);
    expect(yesterdayResult).not.toBe(threeDaysResult);
    expect(threeDaysResult).toMatch(/3/);
  });
});

describe("tokensToEur", () => {
  it("converts a known token count to its expected EUR cost", () => {
    // 1000 tokens -> 0.003 EUR per the fixed rate in format.ts.
    expect(tokensToEur(1000)).toBeCloseTo(0.003, 6);
    expect(tokensToEur(1_000_000)).toBeCloseTo(3, 6);
  });

  it("treats null/undefined as zero tokens", () => {
    expect(tokensToEur(null)).toBe(0);
    expect(tokensToEur(undefined)).toBe(0);
  });
});
