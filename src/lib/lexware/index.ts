import { httpLexware } from "./http";
import { mockLexware } from "./mock";
import { lexwareMode } from "./signature";
import type { LexwareApi } from "./types";

/** Factory used by every sync path. LEXWARE_MODE=live switches to api.lexware.io; default is the mock server. */
export const lexwareFor = (apiKey: string, clientId: string): LexwareApi => (lexwareMode() === "live" ? httpLexware(apiKey, clientId) : mockLexware(apiKey, clientId));
export { lexwareMode };
