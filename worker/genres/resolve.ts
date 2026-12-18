/**
 * Gives one genre to an artist from the artist's Last.fm top tags.
 *
 * The functions use the method of the beets `lastgenre` plugin with its default settings:
 * whitelist on, canonical off, count 1, aliases on, title case on, and no ignorelist.
 * The functions are pure, so they do not depend on the Workers runtime.
 */

export interface Alias {
  pattern: RegExp;
  replacement: string;
}

/** The minimum weight of a Last.fm tag (the beets `min_weight` default). Last.fm gives 100 to the top tag. */
export const MIN_TAG_WEIGHT = 10;

/** Makes a set of lowercase genres from the text of a whitelist file. Ignores empty lines and lines that start with "#". */
export function parseWhitelist(text: string): Set<string> {
  const whitelist = new Set<string>();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim().toLowerCase();
    if (line && !line.startsWith("#")) whitelist.add(line);
  }
  return whitelist;
}

/**
 * Compiles the alias entries. A pattern must match the full tag, with no case difference.
 * `\w` changes to `[\p{L}\p{N}_]`, because `\w` in a Python pattern also matches letters that are not ASCII.
 */
export function compileAliases(entries: readonly (readonly [string, readonly string[]])[]): Alias[] {
  const aliases: Alias[] = [];
  for (const [replacement, patterns] of entries) {
    for (const p of patterns) {
      const source = p.replaceAll(String.raw`\w`, String.raw`[\p{L}\p{N}_]`);
      aliases.push({ pattern: new RegExp(`^(?:${source})$`, "iu"), replacement: replacement.toLowerCase() });
    }
  }
  return aliases;
}

/** Changes a tag to its standard spelling. The first alias that matches applies. `\1` in the replacement is group 1. */
export function normalizeTag(tag: string, aliases: readonly Alias[]): string {
  const lower = tag.toLowerCase();
  for (const { pattern, replacement } of aliases) {
    const m = pattern.exec(lower);
    if (m) return replacement.replace(/\\(\d+)/g, (_, n: string) => m[Number(n)] ?? "");
  }
  return lower;
}

/**
 * Writes a genre in title case, as Python `str.title()` does.
 * A letter after a letter becomes lowercase. Other letters become uppercase. Examples: "j-pop" gives "J-Pop", "r&b" gives "R&B".
 */
export function titleCase(text: string): string {
  let out = "";
  let afterLetter = false;
  for (const ch of text) {
    const lower = ch.toLowerCase();
    const upper = ch.toUpperCase();
    const isCased = lower !== upper;
    out += isCased ? (afterLetter ? lower : upper) : ch;
    afterLetter = isCased;
  }
  return out;
}

/**
 * Returns the genre of an artist, or null if no tag is a genre.
 * `tags` are the tag names with a weight of MIN_TAG_WEIGHT or more, in the order of Last.fm (highest weight first).
 */
export function resolveGenre(tags: readonly string[], whitelist: ReadonlySet<string>, aliases: readonly Alias[]): string | null {
  for (const tag of tags) {
    const genre = normalizeTag(tag, aliases).trim();
    if (genre && whitelist.has(genre.toLowerCase())) return titleCase(genre);
  }
  return null;
}
