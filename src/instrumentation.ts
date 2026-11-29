export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { startWorker } = await import("./lib/jobs");
  const { scheduler } = await import("./lib/sync/engine"); // registers backfill / webhook / poll handlers
  await import("./lib/sync/plugin-push"); // registers plugin_push / plugin_reconcile handlers
  await import("./lib/automation/job"); // registers invoice_automation
  // lexwareBrowserExport drives Playwright against a locally-running Chrome
  // profile (see scripts/lexware/browser.ts) -- it only works for an
  // on-prem/local server process, not a serverless host like Vercel, which
  // has no Playwright browser binaries available. Guard it so a missing
  // Playwright install doesn't crash server boot in hosted environments;
  // the extension-based export path keeps working regardless.
  try {
    await import("./lib/automation/lexwareBrowserExport"); // registers lexware_browser_export
  } catch (err) {
    console.warn(
      "[instrumentation] lexware_browser_export handler unavailable (expected on hosted/serverless deployments):",
      err instanceof Error ? err.message : err,
    );
  }
  startWorker(scheduler);
}
