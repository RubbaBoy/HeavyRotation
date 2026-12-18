import { Hono } from "hono";
import { ApiError, requireEnv } from "./errors";
import { buildAuthorizeUrl, exchangeCode, getHevyUserInfo } from "./hevy";
import { consumeState, endSession, getCredential, issueState, redirectUri, startSession } from "./hevy-auth";
import { getLastfmUser } from "./lastfm";
import type { HevyMeResponse } from "./types";

const LASTFM_USERNAME = /^[A-Za-z][A-Za-z0-9_-]{1,14}$/;

const app = new Hono<{ Bindings: Env }>().basePath("/api");

/* ---------- Hevy OAuth ---------- */

/** Starts the OAuth flow. The "Connect with Hevy" button in the frontend opens this URL as a full page. */
app.get("/hevy/login", (c) => {
  const clientId = requireEnv(c.env, "HEVY_CLIENT_ID");
  requireEnv(c.env, "SESSION_SECRET"); // Stop before the redirect to Hevy if the secret is missing.
  const state = issueState(c);
  return c.redirect(buildAuthorizeUrl(clientId, redirectUri(c), state));
});

/** Hevy sends the user to this URL with `?code&state` or `?error=access_denied`. This route always sends the user back to the SPA. */
app.get("/hevy/callback", async (c) => {
  const back = (error?: string) => c.redirect(error ? `/?hevy_error=${encodeURIComponent(error)}` : "/");
  const { code, state, error } = c.req.query();

  const stateOk = consumeState(c, state);
  if (error) return back(error === "access_denied" ? "access_denied" : "oauth_error");
  if (!stateOk) return back("state_mismatch");
  if (!code) return back("oauth_error");

  try {
    const tokens = await exchangeCode(
      requireEnv(c.env, "HEVY_CLIENT_ID"),
      requireEnv(c.env, "HEVY_CLIENT_SECRET"),
      code,
    );
    await startSession(c, tokens);
    return back();
  } catch (err) {
    console.error("Hevy OAuth callback failed", err instanceof Error ? err.message : err);
    return back("oauth_error");
  }
});

app.post("/hevy/logout", (c) => {
  endSession(c);
  return c.body(null, 204);
});

/**
 * Returns the connected Hevy user.
 * - OAuth: the data comes from the session. The token response includes the username.
 * - API key: the Worker validates the key with `GET /v1/user/info`.
 */
app.get("/hevy/me", async (c) => {
  const auth = await getCredential(c);
  if (!auth) throw new ApiError("not_connected", 401, "Hevy isn't connected.");

  if (auth.session) {
    return c.json<HevyMeResponse>({
      username: auth.session.username,
      profilePic: auth.session.profilePic,
      authMethod: "oauth",
    });
  }
  const user = await getHevyUserInfo(auth.credential);
  return c.json<HevyMeResponse>({ username: user.username, profilePic: null, authMethod: "api_key" });
});

/* ---------- Last.fm ---------- */

app.get("/lastfm/user/:username", async (c) => {
  const username = c.req.param("username").trim();
  if (!LASTFM_USERNAME.test(username)) {
    throw new ApiError("user_not_found", 404, "No Last.fm user with that name.");
  }
  return c.json(await getLastfmUser(c.env.LASTFM_API_KEY, username));
});

/* ---------- Errors and unknown routes ---------- */

app.notFound((c) => c.json({ error: { code: "not_found", message: "Unknown API route." } }, 404));

app.onError((err, c) => {
  if (err instanceof ApiError) {
    if (err.code === "session_expired") endSession(c);
    return c.json({ error: { code: err.code, message: err.message } }, err.status);
  }
  console.error("Unhandled API error", err instanceof Error ? err.message : err);
  return c.json({ error: { code: "internal_error", message: "Something went wrong." } }, 500);
});

export default app satisfies ExportedHandler<Env>;
