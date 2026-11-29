// MOCK adapter (decision: mock both product types until real API/export scope is confirmed).
export type Source = "lexoffice" | "lexware_desktop";
export interface TestResult { ok: boolean; error?: string }
export interface LexwareAdapter {
  testConnection(creds: Record<string, string>): Promise<TestResult>;
  sync(creds: Record<string, string>): Promise<{ pulled: number; pushed: number; errors: string[] }>;
}
const lexoffice: LexwareAdapter = {
  async testConnection(c) { return c.apiKey && !/invalid/i.test(c.apiKey) ? { ok: true } : { ok: false, error: "lexoffice: 401 Unauthorized – API-Schlüssel ungültig (Mock)" }; },
  async sync() { return { pulled: Math.floor(Math.random() * 200), pushed: 0, errors: [] }; },
};
const desktop: LexwareAdapter = {
  async testConnection(c) { return c.exportPath ? { ok: true } : { ok: false, error: "Lexware Desktop: keine Exportdatei hinterlegt (Mock)" }; },
  async sync() { return { pulled: Math.floor(Math.random() * 100), pushed: 0, errors: [] }; },
};
export const adapterFor = (s: Source): LexwareAdapter => (s === "lexoffice" ? lexoffice : desktop);
