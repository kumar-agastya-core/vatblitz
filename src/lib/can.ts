// Client-side mirror of the server permission matrix (server enforces; this only disables/hides controls).
const W = ["admin", "bookkeeper", "reviewer"];
export const CAN = {
  tagOverride: W, upload: ["admin", "bookkeeper"], approveDoc: W, bankMatch: W, bankConnect: ["admin"], loan: ["admin", "bookkeeper"],
  vat: ["admin"], portal: ["admin", "bookkeeper"], lock: W, unlock: ["admin", "reviewer"], resolve: W, lexwareKey: ["admin"], resync: ["admin", "bookkeeper"],
  plugins: ["admin"], note: W, export: W, settings: ["admin"], deadlines: ["admin", "bookkeeper"],
} as const;
export const can = (role: string | undefined, a: keyof typeof CAN) => !!role && (CAN[a] as readonly string[]).includes(role);
