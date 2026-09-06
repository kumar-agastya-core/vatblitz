// Best-effort, post-run contact mirror sync. Called exactly once by
// pipeline-orchestrator.server.ts, sequentially, after the run's final
// status has already been written to `pipeline_runs` — never mid-run,
// never in parallel with any booking/voucher call, never in a detached
// background task. If it fails or times out, the run itself is already
// complete and unaffected: this only ever logs a warning and returns.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/integrations/supabase/types";
import { fetchAllLexwareContactsForSync } from "@/lib/lexware.server";
import { upsertLexwareContacts } from "@/lib/data/lexware-contacts";
import type { RunLogger } from "@/lib/pipeline-log.server";

type DB = SupabaseClient<Database>;

async function runSync(opts: {
  supabase: DB;
  clientId: string;
  apiKey: string;
  log: RunLogger;
}): Promise<void> {
  const { supabase, clientId, apiKey, log } = opts;
  // Timeout protection lives per-page inside fetchAllLexwareContactsForSync
  // (5s each) — a page that hangs breaks the loop and returns whatever was
  // already collected, rather than throwing. Whatever comes back here,
  // partial or complete, still gets upserted below.
  const contacts = await fetchAllLexwareContactsForSync(apiKey, log);
  if (contacts.length === 0) {
    log.info("contact_sync", "Keine Kontakte von Lexware erhalten (0 Ergebnisse)");
    return;
  }
  const syncedAt = new Date().toISOString();
  const rows = contacts.map((c) => ({
    id: c.id,
    client_id: clientId,
    name: c.name,
    email: c.email,
    type: c.type,
    raw: c.raw as unknown as Json,
    synced_at: syncedAt,
  }));
  const { error } = await upsertLexwareContacts(supabase, rows);
  if (error) throw new Error(error.message);
  log.info(
    "contact_sync",
    `Kontakt-Synchronisierung abgeschlossen: ${contacts.length} abgerufen, ${rows.length} aktualisiert`,
    { fetched: contacts.length, upserted: rows.length },
  );
}

/** Syncs every Lexware contact into `lexware_contacts` for one client.
 * Must be awaited in sequence by the caller (never fired into the
 * background). Timeout protection is per-page (5s each, inside
 * fetchAllLexwareContactsForSync) rather than one timeout wrapping the
 * whole sync — a single slow page cuts the sync short instead of the whole
 * thing racing a clock. Never throws: any failure (a non-timeout HTTP/
 * network error, DB error) is caught below, logged as a warning, and
 * swallowed — this is still the last line of defense. */
export async function syncLexwareContactsAfterRun(opts: {
  supabase: DB;
  clientId: string;
  apiKey: string;
  log: RunLogger;
}): Promise<void> {
  const { log } = opts;
  log.info("contact_sync", "Kontakt-Synchronisierung gestartet (Lexware → lexware_contacts)");

  try {
    await runSync(opts);
  } catch (e) {
    log.warn(
      "contact_sync",
      "Kontakt-Synchronisierung fehlgeschlagen — bester Versuch, Lauf-Ergebnis bleibt unberührt",
      { error: e instanceof Error ? e.message : String(e) },
    );
  }
}
