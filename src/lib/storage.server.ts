// Server-only: the private Storage buckets (`client-documents`, `invoices`).
//
// Path convention: "{client_id}/{filename}" for every object in both
// buckets — the RLS policy on storage.objects reads the leading path
// segment as the client id and checks it against can_see_client(), so this
// convention isn't just tidiness, it's what makes per-client segregation
// actually hold.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

const DOCUMENTS_BUCKET = "client-documents";
const INVOICES_BUCKET = "invoices";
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
    .from(DOCUMENTS_BUCKET)
    .upload(path, file, contentType ? { contentType, upsert: false } : { upsert: false });
}

export async function getSignedDocumentUrl(
  supabase: SupabaseClient<Database>,
  path: string,
  expiresInSeconds: number = DEFAULT_EXPIRY_SECONDS,
) {
  return supabase.storage.from(DOCUMENTS_BUCKET).createSignedUrl(path, expiresInSeconds);
}

export async function deleteClientDocument(supabase: SupabaseClient<Database>, path: string) {
  return supabase.storage.from(DOCUMENTS_BUCKET).remove([path]);
}

export function invoicePdfPath(clientId: string, invoiceNumber: string): string {
  return `${clientId}/${invoiceNumber}.pdf`;
}

export async function uploadInvoicePdf(
  supabase: SupabaseClient<Database>,
  path: string,
  file: Uint8Array,
) {
  return supabase.storage
    .from(INVOICES_BUCKET)
    .upload(path, file, { contentType: "application/pdf", upsert: false });
}

export async function getSignedInvoiceUrl(
  supabase: SupabaseClient<Database>,
  path: string,
  expiresInSeconds: number = DEFAULT_EXPIRY_SECONDS,
) {
  return supabase.storage.from(INVOICES_BUCKET).createSignedUrl(path, expiresInSeconds);
}
