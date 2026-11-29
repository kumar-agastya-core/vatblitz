import fs from "fs";
import { lexwareMode } from "../lexware/signature";
import path from "path";

// Layout: automation/lexware-invoice-automation/ = the tool, used verbatim and never modified.
//         automation/clients/<clientId>/       = one isolated working directory per client (.env, db/, pdf/, vendor_rules.md).
// Runtime-only path (a folder next to the app, not a bundled asset): tell Turbopack not to trace it, otherwise the build follows automation/.venv symlinks and panics.
export const AUTOMATION_ROOT = path.join(/*turbopackIgnore: true*/ process.cwd(), "automation");
export const TOOL_DIR = path.join(AUTOMATION_ROOT, "lexware-invoice-automation");
export const CLIENTS_DIR = path.join(AUTOMATION_ROOT, "clients");

/** Entry point of the tool. Overridable only for tests/stubs; production always runs the tool's own main.py. */
export const mainPy = () => process.env.AUTOMATION_MAIN ?? path.join(TOOL_DIR, "main.py");
/** Interpreter: AUTOMATION_PYTHON, else the project venv (automation/.venv, built from the tool's requirements.txt), else python3. */
export function pythonBin() {
  if (process.env.AUTOMATION_PYTHON) return process.env.AUTOMATION_PYTHON;
  const venv = path.join(AUTOMATION_ROOT, ".venv", "bin", "python");
  return fs.existsSync(venv) ? venv : "python3";
}
export const runTimeoutMs = () => Number(process.env.AUTOMATION_TIMEOUT_MS) || 30 * 60_000;
export const automationEnabled = () => process.env.AUTOMATION_ENABLED !== "false";
/**
 * The tool talks to the real api.lexware.io and the real Claude API, so it must never run against the mock Lexware server's demo keys.
 * Runs are allowed in live mode, or when AUTOMATION_MAIN points at a stand-in script (tests).
 */
export const automationRunnable = () => lexwareMode() === "live" || !!process.env.AUTOMATION_MAIN;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The client id becomes a directory name: it must be a UUID (no path traversal). */
export function clientDir(clientId: string) {
  if (!UUID.test(clientId)) throw new Error("invalid client id");
  return path.join(CLIENTS_DIR, clientId.toLowerCase());
}

/** Creates the folder skeleton the tool expects relative to its working directory. Idempotent. */
export function ensureClientDir(clientId: string) {
  const d = clientDir(clientId);
  for (const sub of ["db", "pdf/inbox", "pdf/processed", "pdf/failed", "logs"]) fs.mkdirSync(path.join(d, sub), { recursive: true });
  const rules = path.join(d, "vendor_rules.md");
  if (!fs.existsSync(rules)) fs.writeFileSync(rules, "", { mode: 0o600 });
  return d;
}

export class AutomationConfigError extends Error { constructor(public code: string, message: string) { super(message); } }
