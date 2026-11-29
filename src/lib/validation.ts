import { z } from "zod";

/** Required YYYY-MM-DD date. Empty or malformed input is a 422 with a field error, never a 500. */
export const isoDate = z.string().min(1, "Pflichtfeld").regex(/^\d{4}-\d{2}-\d{2}$/, "Ungültiges Datum").refine((s) => !Number.isNaN(Date.parse(s)), "Ungültiges Datum");
/** Optional date: "" and null both mean "not set". */
export const optionalIsoDate = z.preprocess((v) => (v === "" || v === undefined ? null : v), isoDate.nullable());
