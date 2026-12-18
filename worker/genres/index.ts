import { ALIASES } from "./aliases";
import whitelistText from "./genres.txt?raw";
import { compileAliases, parseWhitelist, resolveGenre } from "./resolve";

/** The beets genre whitelist and aliases. The Worker loads them one time in each isolate. */
const WHITELIST = parseWhitelist(whitelistText);
const COMPILED_ALIASES = compileAliases(ALIASES);

/** Returns the genre of an artist from its stored Last.fm tags (see `artist_tags` in worker/db.ts), or null. */
export function artistGenre(tags: readonly string[]): string | null {
  return resolveGenre(tags, WHITELIST, COMPILED_ALIASES);
}
