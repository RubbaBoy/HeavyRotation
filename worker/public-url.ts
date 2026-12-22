import type { Context } from "hono";

/**
 * Returns the URL of the request as the browser sees it.
 *
 * In development, `tailscale serve` can give the dev server an https address. The proxy sends the request to the
 * dev server on http and puts the original protocol in `X-Forwarded-Proto`. The Worker uses that protocol only in
 * development. In production, the Worker uses only the request URL, because a client can set any header.
 */
export function publicUrl(c: Context): URL {
  const url = new URL(c.req.url);
  if (import.meta.env.DEV && c.req.header("x-forwarded-proto") === "https") url.protocol = "https:";
  return url;
}
