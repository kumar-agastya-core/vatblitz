import { registerHandler } from "../jobs";
import { runClientAutomation } from "./run";

// Runs on the same job queue / worker (and 6-hour cadence) as the plugin polling; the worker already serializes jobs per client.
registerHandler("invoice_automation", async (j) => { await runClientAutomation(j.clientId!, { trigger: (j.payload?.trigger as "manual" | "schedule") ?? "schedule" }); });
