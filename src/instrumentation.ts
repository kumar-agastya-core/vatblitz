export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { startWorker } = await import("./lib/jobs");
  const { scheduler } = await import("./lib/sync/engine"); // registers backfill / webhook / poll handlers
  await import("./lib/sync/plugin-push"); // registers plugin_push / plugin_reconcile handlers
  await import("./lib/automation/job"); // registers invoice_automation
  await import("./lib/automation/lexwareBrowserExport"); // registers lexware_browser_export
  startWorker(scheduler);
}
