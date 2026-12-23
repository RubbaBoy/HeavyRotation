/**
 * Structured log events for Workers Logs.
 *
 * Each event is one object with an `event` name and flat fields. Workers Logs indexes each field,
 * so the Cloudflare dashboard can filter, group, and chart the fields (see OPERATIONS.md).
 *
 * Caution: an event must hold only numbers, status codes, error codes, and the user key.
 * Do not add tokens, cookies, usernames, titles, track names, URLs, run IDs, or upstream response bodies.
 */
export type EventFields = Record<string, string | number | boolean | null | undefined>;

export type EventLevel = "log" | "warn" | "error";

/** Writes one event to the log. */
export function logEvent(event: string, fields: EventFields = {}, level: EventLevel = "log"): void {
  console[level]({ event, ...fields });
}

const encoder = new TextEncoder();
const keyCache = new Map<string, Promise<CryptoKey>>();

function getKey(secret: string): Promise<CryptoKey> {
  let key = keyCache.get(secret);
  if (!key) {
    key = crypto.subtle.importKey("raw", encoder.encode(`log-user:${secret}`), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    keyCache.set(secret, key);
  }
  return key;
}

/**
 * Returns the key that identifies a Hevy user in the log events: 12 hexadecimal characters of an HMAC of the user ID.
 * The same user always gets the same key. The key does not show the user ID.
 * Returns undefined if there is no secret or the calculation fails, so that a log call never stops the work.
 */
export async function userKey(secret: string | undefined, hevyUserId: string): Promise<string | undefined> {
  if (!secret) return undefined;
  try {
    const mac = new Uint8Array(await crypto.subtle.sign("HMAC", await getKey(secret), encoder.encode(hevyUserId)));
    return Array.from(mac.subarray(0, 6), (b) => b.toString(16).padStart(2, "0")).join("");
  } catch {
    return undefined;
  }
}
