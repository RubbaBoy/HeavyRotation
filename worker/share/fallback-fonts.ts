// The fonts for characters that the Archivo fonts do not have, for example Greek, Cyrillic, Japanese, and symbols.
// Satori asks for a font when a text has such characters. The Worker gets a Noto font from Google Fonts
// with only those characters. Thus, the request holds single characters, not the full text.

export interface FallbackFont {
  name: string;
  data: ArrayBuffer;
  weight: 700;
  style: "normal";
}

/** The Noto family for each language code of Satori. "unknown" is each script without a code, for example Greek and Cyrillic. */
const FAMILY: Record<string, string> = {
  "ja-JP": "Noto Sans JP",
  "ko-KR": "Noto Sans KR",
  "zh-CN": "Noto Sans SC",
  "zh-TW": "Noto Sans TC",
  "zh-HK": "Noto Sans HK",
  "th-TH": "Noto Sans Thai",
  "ar-AR": "Noto Sans Arabic",
  "he-IL": "Noto Sans Hebrew",
  "bn-IN": "Noto Sans Bengali",
  "ta-IN": "Noto Sans Tamil",
  "te-IN": "Noto Sans Telugu",
  "ml-IN": "Noto Sans Malayalam",
  devanagari: "Noto Sans Devanagari",
  kannada: "Noto Sans Kannada",
  symbol: "Noto Sans Symbols 2",
  math: "Noto Sans Math",
  emoji: "Noto Emoji",
  unknown: "Noto Sans",
};

const TIMEOUT_MS = 3_000;
/** The largest font file that the Worker reads. */
const MAX_FONT_BYTES = 1_000_000;
/** The maximum number of fonts in the memory of one isolate. */
const MAX_CACHED = 200;

/** The fonts that this isolate has, by the URL of the Google Fonts style sheet. Null means that Google Fonts has no font. */
const cache = new Map<string, ArrayBuffer | null>();

async function fetchFont(family: string, chars: string, bold: boolean): Promise<ArrayBuffer | null> {
  const query = `family=${encodeURIComponent(family)}${bold ? ":wght@700" : ""}&text=${encodeURIComponent(chars)}`;
  const css = await fetch(`https://fonts.googleapis.com/css2?${query}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!css.ok) return null;
  // Without a browser user agent, Google Fonts gives a TrueType file, which Satori can read.
  const url = /src:\s*url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\)\s*format\('(?:truetype|opentype)'\)/.exec(await css.text())?.[1];
  if (!url) return null;
  const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) return null;
  const data = await res.arrayBuffer();
  return data.byteLength <= MAX_FONT_BYTES ? data : null;
}

/**
 * Gets a font for the characters of `segment`. Satori calls this function with a language code and a text.
 * A failure gives no font, so that the image shows an empty box for the character.
 */
export async function loadFallbackFonts(code: string, segment: string): Promise<FallbackFont[]> {
  const family = code
    .split("|")
    .map((c) => FAMILY[c])
    .find(Boolean);
  if (!family) return [];
  const chars = [...new Set(segment)].sort().join("");
  const key = `${family}\u0000${chars}`;
  let data = cache.get(key);
  if (data === undefined) {
    try {
      // Some families have no bold weight.
      data = (await fetchFont(family, chars, true)) ?? (await fetchFont(family, chars, false));
    } catch {
      return [];
    }
    if (cache.size >= MAX_CACHED) cache.clear();
    cache.set(key, data);
  }
  return data ? [{ name: `fallback ${key}`, data, weight: 700, style: "normal" }] : [];
}
