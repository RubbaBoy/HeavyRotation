// The text for the connection and the sync states.
import { HEVY_CALLBACK_ERRORS, type RateLimitScope, type SyncSnapshot, type WaitInfo } from "./api";

const SCOPE_LABELS: Record<RateLimitScope, string> = {
  hevy: "Waiting for Hevy",
  lastfm: "Waiting for Last.fm",
  deezer: "Waiting for Deezer",
  user: "Waiting for your request limit to reset",
  anon: "Waiting for your network's request limit to reset",
};

export const SYNC_ERROR_TEXT: Record<string, string> = {
  session_expired: "Your Hevy connection expired. Connect again.",
  lastfm_private: "This Last.fm profile hides its recent listening. Make it public on Last.fm, then try again.",
  user_not_found: "Last.fm does not know this username. Check it and try again.",
  upstream_unavailable: "Hevy or Last.fm had errors for too long. Try again later.",
  rate_limited: "Hevy or Last.fm stayed busy for too long. Try again later.",
  too_many_calls: "This sync needed too many Last.fm requests and stopped.",
  lost: "The sync stopped. Try again.",
  stale: "The sync stopped. Try again.",
};

/** The headline and the detail line for a running sync. */
export function progressText(s: SyncSnapshot | null): { head: string; detail: string } {
  if (!s) return { head: "Warming up", detail: "Starting the sync…" };
  if (s.status === "queued")
    return {
      head: "In line",
      detail: s.position ? `Lots of people are syncing. You are number ${s.position + 1} in line.` : "You are next in line.",
    };
  if (s.phase === "workouts")
    return { head: "Loading workouts", detail: s.total ? `Hevy page ${s.done} of ${s.total}` : "Checking Hevy for changes…" };
  if (s.phase === "check") return { head: "Checking Last.fm", detail: "Looking for music in your recent workouts…" };
  if (s.phase === "music")
    return { head: "Matching music", detail: s.total ? `${s.done} of ${s.total} workouts` : "Planning the music fetch…" };
  if (s.phase === "genres")
    return {
      head: "Sorting genres and covers",
      detail: s.total ? `${s.done} of ${s.total} artists and albums` : "Finding genres and album art…",
    };
  return { head: "Finishing", detail: "Almost there…" };
}

export function waitText(wait: WaitInfo | SyncSnapshot["wait"]): string {
  if (!wait) return "";
  if (wait.reason === "upstream_unavailable")
    return `${wait.scope === "hevy" ? "Hevy" : "Last.fm"} had a temporary error. Your place is saved.`;
  return `${wait.scope ? SCOPE_LABELS[wait.scope] : "Waiting"}. Your place is saved.`;
}

export type CallbackError = { message: string; retryAfter: number | null };

/** Reads `?hevy_error=` (and `retry_after`) from the redirect to the SPA, then removes them from the URL. */
function takeCallbackError(): CallbackError | null {
  const url = new URL(window.location.href);
  const code = url.searchParams.get("hevy_error");
  if (!code) return null;
  const retryAfter = Number(url.searchParams.get("retry_after"));
  url.searchParams.delete("hevy_error");
  url.searchParams.delete("retry_after");
  window.history.replaceState(null, "", url);
  return {
    message: HEVY_CALLBACK_ERRORS[code] ?? HEVY_CALLBACK_ERRORS.oauth_error,
    retryAfter: code === "busy" ? (Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : 15) : null,
  };
}

// Read the parameter one time, when the module loads. StrictMode runs state initializers two times.
export const initialHevyError = takeCallbackError();
