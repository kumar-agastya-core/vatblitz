// Server-only: the private `client-documents` Storage bucket.
//
// Path convention: "{client_id}/{filename}" for every object, so per-client
// folder segregation (Phase 3) can be enforced later by an RLS policy that
// checks the leading path segment — nothing enforces that split yet, this
// just establishes the convention every caller should already follow.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

const BUCKET = "client-documents";
const DEFAULT_EXPIRY_SECONDS = 60 * 10; // 10 minutes — long enough to load a preview/download, short enough not to be a standing link.

export function clientDocumentPath(clientId: string, filename: string): string {
  return `${clientId}/${filename}`;
}

export async function uploadClientDocument(
  supabase: SupabaseClient<Database>,
  path: string,
  file: Blob | ArrayBuffer | Uint8Array,
  contentType?: string,
) {
  return supabase.storage
    .from(BUCKET)
    .upload(path, file, contentType ? { contentType, upsert: false } : { upsert: false });
}

export async function getSignedDocumentUrl(
  supabase: SupabaseClient<Database>,
  path: string,
  expiresInSeconds: number = DEFAULT_EXPIRY_SECONDS,
) {
  return supabase.storage.from(BUCKET).createSignedUrl(path, expiresInSeconds);
}

export async function deleteClientDocument(supabase: SupabaseClient<Database>, path: string) {
  return supabase.storage.from(BUCKET).remove([path]);
}
