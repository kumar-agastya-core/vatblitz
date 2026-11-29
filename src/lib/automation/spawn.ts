import { spawn } from "child_process";
import { pythonBin, TOOL_DIR } from "./config";

export interface PyResult { code: number | null; signal: string | null; stdout: string; stderr: string; timedOut: boolean; durationMs: number; spawnError?: string }
const CAP = 400_000;

/** Runs the Python interpreter in `cwd` with ONLY the client's variables (plus PATH/HOME…) – no Vatblitz secrets leak into the child. */
export function runPython(args: string[], opts: { cwd: string; env: Record<string, string>; timeoutMs: number }): Promise<PyResult> {
  const t0 = Date.now();
  return new Promise((resolve) => {
    const base: Record<string, string> = {};
    for (const k of ["PATH", "HOME", "LANG", "LC_ALL", "TMPDIR", "SSL_CERT_FILE", "REQUESTS_CA_BUNDLE", "HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY"]) if (process.env[k]) base[k] = process.env[k]!;
    const env = { ...base, ...opts.env, PYTHONPATH: TOOL_DIR, PYTHONDONTWRITEBYTECODE: "1", PYTHONUNBUFFERED: "1" } as unknown as NodeJS.ProcessEnv;
    const child = spawn(pythonBin(), args, { cwd: opts.cwd, env, stdio: ["ignore", "pipe", "pipe"] }); // no .pyc: the tool folder stays untouched
    let stdout = "", stderr = "", timedOut = false, done = false;
    const tail = (s: string, add: string) => (s + add).slice(-CAP);
    child.stdout.on("data", (d) => (stdout = tail(stdout, d.toString())));
    child.stderr.on("data", (d) => (stderr = tail(stderr, d.toString())));
    const timer = setTimeout(() => { timedOut = true; child.kill("SIGTERM"); setTimeout(() => child.kill("SIGKILL"), 5000); }, opts.timeoutMs);
    const finish = (r: Partial<PyResult>) => { if (done) return; done = true; clearTimeout(timer); resolve({ code: null, signal: null, stdout, stderr, timedOut, durationMs: Date.now() - t0, ...r }); };
    child.on("error", (e) => finish({ spawnError: e.message }));
    child.on("close", (code, signal) => finish({ code, signal }));
  });
}
