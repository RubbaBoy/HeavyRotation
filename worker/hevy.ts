import { ApiError } from "./errors";

/**
 * Client for the Hevy API.
 * - API reference: https://developers.hevy.com/openapi.json
 * - Authentication: https://developers.hevy.com/authentication
 *
 * The client accepts two types of credential:
 * - An OAuth access token in the `Authorization: Bearer` header. This is the primary method.
 *   After Hevy approves the OAuth app, it works for all Hevy users, with or without Hevy Pro.
 * - A personal API key in the `api-key` header. This is the fallback method. Only Hevy Pro users have one.
 *
 * Each function gets the credential as a parameter. Do not log or store credentials.
 */
export const HEVY_API_BASE = "https://api.hevyapp.com";
export const HEVY_AUTHORIZE_URL = "https://hevy.com/oauth/authorize";
export const HEVY_TOKEN_URL = "https://hevy.com/api/token";

export type HevyCredential = { type: "oauth"; accessToken: string } | { type: "api_key"; apiKey: string };

/** The response of `POST /api/token` for the `authorization_code` grant. */
export interface HevyTokenResponse {
  access_token: string;
  token_type: "Bearer";
  expires_in: number;
  refresh_token: string;
  user_id: string;
  username: string;
  profile_pic: string | null;
}

/** The data in the response of `GET /v1/user/info`. With OAuth, this endpoint needs the `read-profile` scope. */
export interface HevyUserInfo {
  id: string;
  username: string;
  name: string;
  url: string;
  weight_unit: "kg" | "lbs";
  distance_unit: "kilometers" | "miles";
  is_pro: boolean;
}

export function buildAuthorizeUrl(clientId: string, redirectUri: string, state: string): string {
  const url = new URL(HEVY_AUTHORIZE_URL);
  url.search = new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, state }).toString();
  return url.toString();
}

/** Exchanges an authorization code for tokens. Use this function only on the server, because it uses the client secret. */
export async function exchangeCode(clientId: string, clientSecret: string, code: string): Promise<HevyTokenResponse> {
  const res = await fetch(HEVY_TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      client_id: clientId,
      client_secret: clientSecret,
    }),
  });
  if (!res.ok) {
    throw new ApiError("upstream_error", 502, `Hevy token exchange failed (${res.status}).`);
  }
  return (await res.json()) as HevyTokenResponse;
}

export async function hevyFetch(credential: HevyCredential, path: string, init?: RequestInit): Promise<Response> {
  const auth: Record<string, string> =
    credential.type === "oauth"
      ? { authorization: `Bearer ${credential.accessToken}` }
      : { "api-key": credential.apiKey };
  const res = await fetch(`${HEVY_API_BASE}${path}`, {
    ...init,
    headers: { ...init?.headers, ...auth, accept: "application/json" },
  });
  if (res.ok) return res;

  switch (res.status) {
    case 401:
      throw credential.type === "oauth"
        ? new ApiError("session_expired", 401, "Your Hevy connection expired. Connect again.")
        : new ApiError("invalid_key", 401, "That Hevy API key wasn't accepted.");
    case 403:
      // With OAuth, 403 means that the app does not have the scope for the endpoint.
      // With an API key, the client returns 403 as `not_pro`.
      throw credential.type === "oauth"
        ? new ApiError("upstream_error", 403, "This app doesn't have permission for that Hevy data.")
        : new ApiError("not_pro", 403, "Hevy API keys require Hevy Pro.");
    case 429:
      throw new ApiError("rate_limited", 429, "Hevy is rate limiting requests. Try again shortly.");
    default:
      throw new ApiError("upstream_error", 502, `Hevy API error (${res.status}).`);
  }
}

export async function getHevyUserInfo(credential: HevyCredential): Promise<HevyUserInfo> {
  const res = await hevyFetch(credential, "/v1/user/info");
  const body = (await res.json()) as { data: HevyUserInfo };
  return body.data;
}
