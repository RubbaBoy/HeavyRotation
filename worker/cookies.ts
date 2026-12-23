import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { CookieOptions } from "hono/utils/cookie";
import { publicUrl } from "./public-url";

/**
 * Cookie names and options for all API cookies.
 *
 * On https, each name has the `__Host-` prefix. The browser then accepts the cookie only with `Secure`, `Path=/`,
 * and no `Domain`. This stops other subdomains from setting the cookie.
 * On http (local development), the names do not have the prefix, because the browser rejects `__Host-` cookies without `Secure`.
 */
export type Ctx = Context<AppEnv>;

/** The Hono environment of the API. */
export interface AppEnv {
  Bindings: Env;
  Variables: {
    /** The Hevy user ID of the session, after a route read the session. The `api_error` log event uses it. */
    hevyUserId?: string;
  };
}

function isHttps(c: Ctx): boolean {
  return publicUrl(c).protocol === "https:";
}

export function cookieName(c: Ctx, base: string): string {
  return isHttps(c) ? `__Host-${base}` : base;
}

function baseOptions(c: Ctx): CookieOptions {
  return {
    httpOnly: true,
    secure: isHttps(c),
    // With "Lax", the browser sends the cookie on the top-level redirect from hevy.com.
    sameSite: "Lax",
    path: "/",
  };
}

export function readCookie(c: Ctx, base: string): string | undefined {
  return getCookie(c, cookieName(c, base));
}

export function writeCookie(c: Ctx, base: string, value: string, maxAgeSeconds: number): void {
  setCookie(c, cookieName(c, base), value, { ...baseOptions(c), maxAge: Math.max(0, Math.floor(maxAgeSeconds)) });
}

export function removeCookie(c: Ctx, base: string): void {
  deleteCookie(c, cookieName(c, base), baseOptions(c));
}
