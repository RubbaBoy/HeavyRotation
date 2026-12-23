import { ApiError, isTransientFetchError, transientKind, upstreamUnavailable } from "./errors";
import { logEvent } from "./telemetry";

/**
 * Client for the Hevy API.
 * - API reference: https://developers.hevy.com/openapi.json
 * - Authentication: https://developers.hevy.com/authentication
 *
 * The client uses an OAuth access token in the `Authorization: Bearer` header.
 * After Hevy approves the OAuth app, it works for all Hevy users, with or without Hevy Pro.
 *
 * Each function gets the credential as a parameter. Do not log credentials.
 */
export const HEVY_API_BASE = "https://api.hevyapp.com";
export const HEVY_AUTHORIZE_URL = "https://hevy.com/oauth/authorize";
export const HEVY_TOKEN_URL = "https://hevy.com/api/token";

export interface HevyCredential {
  accessToken: string;
}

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

export function buildAuthorizeUrl(clientId: string, redirectUri: string, state: string): string {
  const url = new URL(HEVY_AUTHORIZE_URL);
  url.search = new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, state }).toString();
  return url.toString();
}

/** The time limit for each call to Hevy. */
const TIMEOUT_MS = 10_000;

async function tokenRequest(params: Record<string, string>): Promise<HevyTokenResponse> {
  const res = await fetch(HEVY_TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams(params),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new ApiError("upstream_error", 502, `Hevy token request failed (${res.status}).`);
  }
  return (await res.json()) as HevyTokenResponse;
}

/** Exchanges an authorization code for tokens. Use this function only on the server, because it uses the client secret. */
export function exchangeCode(clientId: string, clientSecret: string, code: string): Promise<HevyTokenResponse> {
  return tokenRequest({ grant_type: "authorization_code", code, client_id: clientId, client_secret: clientSecret });
}

/**
 * Gets a new access token with a refresh token. Each refresh token is single-use.
 * The response has a new refresh token. It can omit the user fields.
 */
export function refreshTokens(
  clientId: string,
  clientSecret: string,
  refreshToken: string,
): Promise<Partial<HevyTokenResponse> & Pick<HevyTokenResponse, "access_token" | "expires_in" | "refresh_token">> {
  return tokenRequest({
    grant_type: "refresh_token",
    refresh_token: refreshToken,
    client_id: clientId,
    client_secret: clientSecret,
  });
}

export interface HevyFetchOptions {
  /** The time limit of the call, in milliseconds. The default is TIMEOUT_MS. */
  timeoutMs?: number;
  /** The error statuses that the caller handles. For these statuses, the function returns the response. */
  pass?: readonly number[];
}

export async function hevyFetch(credential: HevyCredential, path: string, init?: RequestInit, options: HevyFetchOptions = {}): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(`${HEVY_API_BASE}${path}`, {
      ...init,
      headers: { ...init?.headers, authorization: `Bearer ${credential.accessToken}`, accept: "application/json" },
      signal: AbortSignal.timeout(options.timeoutMs ?? TIMEOUT_MS),
    });
  } catch (err) {
    if (isTransientFetchError(err)) {
      logEvent("upstream_error", { api: "hevy", kind: transientKind(err) }, "warn");
      throw upstreamUnavailable("hevy");
    }
    throw err;
  }
  if (res.ok || options.pass?.includes(res.status)) return res;
  // A 401 is the normal end of a Hevy connection, not an error of Hevy.
  if (res.status !== 401) logEvent("upstream_error", { api: "hevy", kind: "http", status: res.status }, "warn");

  switch (res.status) {
    case 401:
      throw new ApiError("session_expired", 401, "Your Hevy connection expired. Connect again.");
    case 403:
      // 403 means that the app does not have the scope for the endpoint.
      throw new ApiError("upstream_error", 403, "This app doesn't have permission for that Hevy data.");
    case 429:
      // The response has no Retry-After header. The gate sets the wait time (see worker/upstream-gate.ts).
      throw new ApiError("rate_limited", 429, "Hevy is rate limiting requests.", { scope: "hevy" });
    default:
      if (res.status >= 500) throw upstreamUnavailable("hevy");
      throw new ApiError("upstream_error", 502, `Hevy API error (${res.status}).`);
  }
}

/** A workout, with only the fields that the Worker uses. */
export interface HevyWorkout {
  id: string;
  title: string;
  /** ISO 8601. */
  start_time: string;
  /** ISO 8601. */
  end_time: string;
  /** ISO 8601. */
  updated_at: string;
  exercises?: HevyExercise[];
  /** The images and videos of the workout. */
  media?: unknown[];
}

/** An exercise of a workout, with only the fields that the Worker uses. */
export interface HevyExercise {
  title: string;
  exercise_template_id: string;
  sets?: HevySet[];
}

/** A set of an exercise. Hevy does not record when the user did the set. */
export interface HevySet {
  /** "normal", "warmup", "dropset", or "failure". */
  type: string;
  weight_kg: number | null;
  reps: number | null;
}

export type HevyWorkoutEvent =
  | { type: "updated"; workout: HevyWorkout }
  | { type: "deleted"; id: string; deleted_at?: string };

export interface HevyWorkoutEventsPage {
  page: number;
  page_count: number;
  events: HevyWorkoutEvent[];
}

/**
 * Gets one page of workout events (updates and deletions) since a time. The events are in order from newest to oldest.
 * Each page has a maximum of 10 events. With OAuth, this endpoint needs the `read-workout` scope.
 */
export async function listWorkoutEvents(
  credential: HevyCredential,
  since: string,
  page: number,
): Promise<HevyWorkoutEventsPage> {
  const query = new URLSearchParams({ since, page: String(page), pageSize: "10" });
  const res = await hevyFetch(credential, `/v1/workouts/events?${query}`);
  return (await res.json()) as HevyWorkoutEventsPage;
}

/** The number of workouts in one Hevy page. Hevy gives a maximum of 10. */
export const HEVY_PAGE_SIZE = 10;

export interface HevyWorkoutsPage {
  page: number;
  page_count: number;
  workouts: HevyWorkout[];
}

/**
 * Gets one page of workouts. The workouts are in order from newest to oldest, so page 1 has the most recent workouts.
 * With OAuth, this endpoint needs the `read-workout` or the `modify-workout` scope.
 */
export async function listWorkouts(credential: HevyCredential, page: number): Promise<HevyWorkoutsPage> {
  const query = new URLSearchParams({ page: String(page), pageSize: String(HEVY_PAGE_SIZE) });
  const res = await hevyFetch(credential, `/v1/workouts?${query}`);
  return (await res.json()) as HevyWorkoutsPage;
}

/**
 * Gets the number of images and videos that one workout has in Hevy now.
 * With OAuth, this endpoint needs the `read-workout` or the `modify-workout` scope.
 */
export async function getWorkoutMediaCount(credential: HevyCredential, workoutId: string): Promise<number> {
  const res = await hevyFetch(credential, `/v1/workouts/${encodeURIComponent(workoutId)}`, undefined, { pass: [404] });
  if (res.status === 404) throw new ApiError("not_found", 404, "Hevy does not have this workout.");
  const workout = (await res.json().catch(() => null)) as { media?: unknown[] } | null;
  return Array.isArray(workout?.media) ? workout.media.length : 0;
}

/** A set in the history of one exercise, with only the fields that the Worker uses. */
export interface HevyExerciseHistoryEntry {
  weight_kg: number | null;
  reps: number | null;
  /** "normal", "warmup", "dropset", or "failure". */
  set_type: string;
}

/**
 * Gets all the sets of one exercise template that the user did before a time. The response has no pages.
 * With OAuth, this endpoint needs the `read-workout` scope.
 */
export async function getExerciseHistory(
  credential: HevyCredential,
  exerciseTemplateId: string,
  before: string,
): Promise<HevyExerciseHistoryEntry[]> {
  const query = new URLSearchParams({ end_date: before });
  const res = await hevyFetch(credential, `/v1/exercise_history/${encodeURIComponent(exerciseTemplateId)}?${query}`);
  const body = (await res.json()) as { exercise_history?: HevyExerciseHistoryEntry[] };
  return body.exercise_history ?? [];
}

/** The maximum number of images and videos that Hevy keeps for one workout. */
export const HEVY_MAX_MEDIA = 3;

/** The time limit for an image upload to Hevy. */
const UPLOAD_TIMEOUT_MS = 30_000;

/**
 * Adds a PNG image to a workout, after the media that the workout has. Returns the number of images and videos of the workout.
 * With OAuth, this endpoint needs the `modify-workout` scope.
 *
 * Caution: do not call this function again after a timeout or a network error. Hevy can have the image, and a second call adds it again.
 */
export async function addWorkoutImage(credential: HevyCredential, workoutId: string, png: Uint8Array): Promise<number> {
  let res: Response;
  try {
    res = await hevyFetch(
      credential,
      `/v1/workouts/${encodeURIComponent(workoutId)}/images`,
      { method: "POST", headers: { "content-type": "image/png" }, body: png },
      { timeoutMs: UPLOAD_TIMEOUT_MS, pass: [400, 404] },
    );
  } catch (err) {
    if (err instanceof ApiError && err.status === 403) {
      throw new ApiError("forbidden", 403, "Heavy Rotation does not have permission to change your Hevy workouts. Sign out, then connect Hevy again.");
    }
    if (err instanceof ApiError && err.code === "upstream_unavailable") {
      throw new ApiError("upstream_error", 502, "Hevy did not answer. Look at the workout in Hevy before you try again.");
    }
    throw err;
  }
  // The image is a PNG from the Worker, so a 400 status means that the workout has no space.
  if (res.status === 400) {
    throw new ApiError("invalid_request", 409, `This workout has ${HEVY_MAX_MEDIA} images and videos in Hevy already. Remove one in Hevy, then try again.`);
  }
  if (res.status === 404) throw new ApiError("not_found", 404, "Hevy does not have this workout.");
  const workout = (await res.json().catch(() => null)) as { media?: unknown[] } | null;
  return Array.isArray(workout?.media) ? workout.media.length : 1;
}
