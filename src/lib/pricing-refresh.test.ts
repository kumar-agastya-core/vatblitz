import { describe, expect, it } from "vitest";

import { parseAnthropicPricing, parseGeminiPricing } from "./pricing-refresh.server";

// Real excerpts saved from the actual live pages (platform.claude.com and
// ai.google.dev) at the time this was written — not synthetic HTML. If
// either provider changes their page structure, these fixtures stay a
// faithful regression test of "does the parser still handle the real
// shape it was built against", even if the live page has since moved on.
const ANTHROPIC_TABLE_EXCERPT = `<table><thead><tr><th>Model</th><th>Base input tokens</th><th>5m cache writes</th><th>1h cache writes</th><th>Cache hits and refreshes</th><th>Output tokens</th></tr></thead><tbody><tr><td class="whitespace-nowrap [&amp;_code]:whitespace-nowrap">Claude Fable 5.1</td><td class="whitespace-nowrap [&amp;_code]:whitespace-nowrap">$10 / MTok</td><td class="whitespace-nowrap [&amp;_code]:whitespace-nowrap">$12.50 / MTok</td><td class="whitespace-nowrap [&amp;_code]:whitespace-nowrap">$20 / MTok</td><td class="whitespace-nowrap [&amp;_code]:whitespace-nowrap">$0.25 / MTok<sup>1</sup></td><td class="whitespace-nowrap [&amp;_code]:whitespace-nowrap">$50 / MTok</td></tr><tr><td class="">Claude Mythos 5.1 (<a href="https://anthropic.com/glasswing" target="_blank" rel="noopener noreferrer">limited availability</a>)</td><td class="whitespace-nowrap [&amp;_code]:whitespace-nowrap">$10 / MTok</td><td class="whitespace-nowrap [&amp;_code]:whitespace-nowrap">$12.50 / MTok</td><td class="whitespace-nowrap [&amp;_code]:whitespace-nowrap">$20 / MTok</td><td class="whitespace-nowrap [&amp;_code]:whitespace-nowrap">$0.25 / MTok<sup>1</sup></td><td class="whitespace-nowrap [&amp;_code]:whitespace-nowrap">$50 / MTok</td></tr><tr><td class="whitespace-nowrap [&amp;_code]:whitespace-nowrap">Claude Fable 5</td><td class="whitespace-nowrap [&amp;_code]:whitespace-nowrap">$10 / MTok</td><td class="whitespace-nowrap [&amp;_code]:whitespace-nowrap">$12.50 / MTok</td><td class="whitespace-nowrap [&amp;_code]:whitespace-nowrap">$20 / MTok</td><td class="whitespace-nowrap [&amp;_code]:whitespace-nowrap">$1 / MTok</td><td class="whitespace-nowrap [&amp;_code]:whitespace-nowrap">$50 / MTok</td></tr><tr><td class="">Claude Mythos 5 (<a href="https://anthropic.com/glasswing" target="_blank" rel="noopener noreferrer">limited availability</a>)</td><td class="whitespace-nowrap [&amp;_code]:whitespace-nowrap">$10 / MTok</td><td class="whitespace-nowrap [&amp;_code]:whitespace-nowrap">$12.50 / MTok</td><td class="whitespace-nowrap [&amp;_code]:whitespace-nowrap">$20 / MTok</td><td class="whitespace-nowrap [&amp;_code]:whitespace-nowrap">$1 / MTok</td><td class="whitespace-nowrap [&amp;_code]:whitespace-nowrap">$50 / MTok</td></tr><tr><td class="whitespace-nowrap [&amp;_code]:whitespace-nowrap">Claude Opus 5</td><td class="whitespace-nowrap [&amp;_code]:whitespace-nowrap">$5 / MTok</td><td class="whitespace-nowrap [&amp;_code]:whitespace-nowrap">$6.25 / MTok</td><td class="whitespace-nowrap [&amp;_code]:whitespace-nowrap">$10 / MTok</td><td class="whitespace-nowrap [&amp;_code]:whitespace-nowrap">$0.50 / MTok</td><td class="whitespace-nowrap [&amp;_code]:whitespace-nowrap">$25 / MTok</td></tr><tr><td class="whitespace-nowrap [&amp;_code]:whitespace-nowrap">Claude Sonnet 5</td><td class="whitespace-nowrap [&amp;_code]:whitespace-nowrap">$2 / MTok</td><td class="whitespace-nowrap [&amp;_code]:whitespace-nowrap">$2.50 / MTok</td><td class="whitespace-nowrap [&amp;_code]:whitespace-nowrap">$4 / MTok</td><td class="whitespace-nowrap [&amp;_code]:whitespace-nowrap">$0.20 / MTok</td><td class="whitespace-nowrap [&amp;_code]:whitespace-nowrap">$10 / MTok</td></tr><tr><td class="">Claude Opus 4 (<a href="/docs/en/about-claude/model-deprecations">retired, except on Google Cloud</a>)</td><td class="whitespace-nowrap [&amp;_code]:whitespace-nowrap">$15 / MTok</td><td class="whitespace-nowrap [&amp;_code]:whitespace-nowrap">$18.75 / MTok</td><td class="whitespace-nowrap [&amp;_code]:whitespace-nowrap">$30 / MTok</td><td class="whitespace-nowrap [&amp;_code]:whitespace-nowrap">$1.50 / MTok</td><td class="whitespace-nowrap [&amp;_code]:whitespace-nowrap">$75 / MTok</td></tr><tr><td class="whitespace-nowrap [&amp;_code]:whitespace-nowrap">Claude Haiku 4.5</td><td class="whitespace-nowrap [&amp;_code]:whitespace-nowrap">$1 / MTok</td><td class="whitespace-nowrap [&amp;_code]:whitespace-nowrap">$1.25 / MTok</td><td class="whitespace-nowrap [&amp;_code]:whitespace-nowrap">$2 / MTok</td><td class="whitespace-nowrap [&amp;_code]:whitespace-nowrap">$0.10 / MTok</td><td class="whitespace-nowrap [&amp;_code]:whitespace-nowrap">$5 / MTok</td></tr></tbody></table>`;

const GEMINI_FLASH_EXCERPT = `<h2 id="gemini-2.5-flash" data-text="Gemini 2.5 Flash" tabindex="-1">Gemini 2.5 Flash</h2>
        <em><a href="/gemini-api/docs/models/gemini-2.5-flash"><code translate="no" dir="ltr">gemini-2.5-flash</code></a></em>
    </div>
<p>Our first hybrid reasoning model.</p>
<section><h3 id="standard_18" data-text="Standard" tabindex="-1">Standard</h3><table class="pricing-table">
  <thead><tr><th></th><th scope="col">Free Tier</th><th scope="col">Paid Tier, per 1M tokens in USD</th></tr></thead>
  <tbody>
    <tr><td>Input price</td><td>Free of charge</td><td>$0.30 (text / image / video)<br>$1.00 (audio)</td></tr>
    <tr><td>Output price (including thinking tokens)</td><td>Free of charge</td><td>$2.50</td></tr>
  </tbody>
</table></section>
<section><h3 id="batch_13" data-text="Batch" tabindex="-1">Batch</h3><table class="pricing-table">`;

const GEMINI_PRO_EXCERPT = `<h2 id="gemini-2.5-pro" data-text="Gemini 2.5 Pro" tabindex="-1">Gemini 2.5 Pro</h2>
        <em><a href="/gemini-api/docs/models/gemini-2.5-pro"><code translate="no" dir="ltr">gemini-2.5-pro</code></a></em>
    </div>
<p>A Pro model which excels at coding and complex reasoning tasks.</p>
<section><h3 id="standard_17" data-text="Standard" tabindex="-1">Standard</h3><table class="pricing-table">
  <thead><tr><th></th><th scope="col">Free Tier</th><th scope="col">Paid Tier, per 1M tokens in USD</th></tr></thead>
  <tbody>
    <tr><td>Input price</td><td>Free of charge</td><td>$1.25, prompts <= 200k tokens<br>$2.50, prompts > 200k tokens</td></tr>
    <tr><td>Output price (including thinking tokens)</td><td>Free of charge</td><td>$10.00, prompts <= 200k tokens<br>$15.00, prompts > 200k</td></tr>
  </tbody>
</table></section>
<section><h3 id="batch_12" data-text="Batch" tabindex="-1">Batch</h3><table class="pricing-table">`;

describe("parseAnthropicPricing (real page excerpt)", () => {
  const result = parseAnthropicPricing(ANTHROPIC_TABLE_EXCERPT);

  it("finds every model this app has a confirmed real ID for", () => {
    expect(result.size).toBe(4);
  });
  it("gets claude-fable-5's base input and output price right", () => {
    expect(result.get("claude-fable-5")).toEqual({ input: 10, output: 50 });
  });
  it("gets claude-opus-5 right", () => {
    expect(result.get("claude-opus-5")).toEqual({ input: 5, output: 25 });
  });
  it("gets claude-sonnet-5 right", () => {
    expect(result.get("claude-sonnet-5")).toEqual({ input: 2, output: 10 });
  });
  it("gets claude-haiku-4-5-20251001 right", () => {
    expect(result.get("claude-haiku-4-5-20251001")).toEqual({ input: 1, output: 5 });
  });
  it("skips rows with no confirmed real model ID (e.g. the retired Opus 4 row) rather than guessing", () => {
    expect(result.size).toBe(4); // Opus 4's row is present in the excerpt but has no mapped ID
  });
  it("never throws on unrelated/malformed HTML", () => {
    expect(() => parseAnthropicPricing("<html>nothing here</html>")).not.toThrow();
    expect(parseAnthropicPricing("").size).toBe(0);
  });
});

describe("parseGeminiPricing (real page excerpts)", () => {
  it("gets gemini-2.5-flash's paid-tier input/output right, ignoring the free-tier column", () => {
    const result = parseGeminiPricing(GEMINI_FLASH_EXCERPT);
    expect(result.get("gemini-2.5-flash")).toEqual({ input: 0.3, output: 2.5 });
  });
  it("gets gemini-2.5-pro right, taking the first (<=200k) tier of a multi-tier price", () => {
    const result = parseGeminiPricing(GEMINI_PRO_EXCERPT);
    expect(result.get("gemini-2.5-pro")).toEqual({ input: 1.25, output: 10 });
  });
  it("finds nothing for a model whose anchor isn't present, without throwing", () => {
    const result = parseGeminiPricing(GEMINI_FLASH_EXCERPT);
    expect(result.has("gemini-2.5-pro")).toBe(false);
    expect(result.size).toBe(1);
  });
  it("never throws on unrelated/malformed HTML", () => {
    expect(() => parseGeminiPricing("<html>nothing here</html>")).not.toThrow();
    expect(parseGeminiPricing("").size).toBe(0);
  });
});
