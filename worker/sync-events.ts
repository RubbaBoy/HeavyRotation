import type { RunResult } from "./sync-runs";
import type { RateLimitScope, SyncPhase, SyncProgress, SyncRun, SyncSnapshot, SyncStatus } from "./types";

/**
 * Converts the events of a sync Workflow instance (`instance.subscribe()`) to snapshots for the client.
 * The functions are pure, so they do not depend on the Workflow runtime.
 *
 * The snapshot never contains raw event data. The `workflow_started` event holds the run input,
 * and the input holds the encrypted Hevy token.
 *
 * The first snapshot comes from the `sync_runs` row. A `workflow_queued` event does not change the status,
 * because `subscribe()` sends the full history again, and the row can show a later status.
 *
 * The step names come from worker/sync-workflow.ts:
 * - "start", "hevy p{page} t{n}", "hevy done", "hevy bests", "hevy best {exerciseTemplateId} t{n}": the workouts phase.
 * - "lastfm total t{n}", "sample t{n}": the check phase.
 * - "plan r{round}", "range r{round}.{i} t{n}": the music phase.
 * - "genre plan r{round}", "genre r{round}.{i} t{n}": the genres phase.
 * - "art plan r{round}", "art r{round}.{i} t{n}": the art phase. It runs at the same time as the genres phase,
 *   so the snapshot shows the two phases as the "genres" phase with the sum of the progress.
 * - "wait {scope} {step}": a sleep for an upstream gate.
 * - "finish": the end of the run.
 */
export type SyncEvent = { type: string; timestamp: number } & Record<string, unknown>;

export const TERMINAL_STATUSES: readonly SyncStatus[] = ["done", "stopped", "failed", "cancelled"];

export function initialSnapshot(run: SyncRun): SyncSnapshot {
  return {
    status: run.status,
    phase: "start",
    done: 0,
    total: 0,
    wait: null,
    fit: run.fit,
    hevyIncomplete: run.hevyIncomplete,
    error: run.errorCode,
    position: run.position,
  };
}

function phaseOf(stepName: string): SyncPhase | null {
  if (stepName === "start") return "start";
  if (stepName.startsWith("hevy ")) return "workouts";
  if (stepName.startsWith("lastfm total") || stepName.startsWith("sample")) return "check";
  if (stepName.startsWith("plan r") || stepName.startsWith("range r")) return "music";
  if (stepName.startsWith("genre ")) return "genres";
  if (stepName.startsWith("art ")) return "genres";
  if (stepName === "finish") return "finish";
  return null;
}

function scopeOf(stepName: string): RateLimitScope {
  return phaseOf(stepName) === "workouts" ? "hevy" : "lastfm";
}

/**
 * True for a step or a sleep of the art phase. The art phase runs at the same time as the genres phase.
 * Its waits do not show in the snapshot, because the genres phase can continue during a Deezer wait.
 */
function isArt(stepName: string): boolean {
  return stepName.startsWith("art ") || stepName.startsWith("wait deezer ");
}

const EMPTY_PARTS: NonNullable<SyncSnapshot["parts"]> = { genres: { done: 0, total: 0 }, art: { done: 0, total: 0 } };

/** Changes the progress of one part of the genres phase. `done` and `total` become the sums of the parts. */
function withPart(s: SyncSnapshot, part: "genres" | "art", change: (p: SyncProgress) => SyncProgress): SyncSnapshot {
  const parts = { ...(s.parts ?? EMPTY_PARTS) };
  parts[part] = change(parts[part]);
  return {
    ...s,
    parts,
    done: parts.genres.done + parts.art.done,
    total: parts.genres.total + parts.art.total,
  };
}

/** Sets the phase. A new phase starts its progress at 0. */
function withPhase(s: SyncSnapshot, phase: SyncPhase | null): SyncSnapshot {
  if (!phase || phase === s.phase) return s;
  const next: SyncSnapshot = { ...s, phase, done: 0, total: 0 };
  delete next.parts;
  return next;
}

/** The `value` of a gated step output, if the output has one. */
function valueOf(output: unknown): Record<string, unknown> | null {
  if (!output || typeof output !== "object") return null;
  const value = (output as { value?: unknown }).value;
  return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
}

const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);

export function reduceSyncEvent(s: SyncSnapshot, e: SyncEvent): SyncSnapshot {
  const stepName = typeof e.stepName === "string" ? e.stepName : "";
  switch (e.type) {
    case "workflow_started":
    case "workflow_running":
      return s.status === "queued" ? { ...s, status: "running", position: undefined } : s;
    case "step_started":
    case "attempt_started":
      if (isArt(stepName)) return withPhase(s, phaseOf(stepName));
      return { ...withPhase(s, phaseOf(stepName)), wait: null };
    case "attempt_errored": {
      if (isArt(stepName)) return s;
      const delay = num(e.retryDelayMs);
      if (delay <= 0) return s;
      return { ...s, wait: { until: e.timestamp + delay, scope: scopeOf(stepName), reason: "upstream_unavailable" } };
    }
    case "sleep_started": {
      if (isArt(stepName)) return s;
      const scope: RateLimitScope = stepName.startsWith("wait hevy") ? "hevy" : "lastfm";
      return { ...s, wait: { until: e.timestamp + num(e.durationMs), scope, reason: "rate_limited" } };
    }
    case "sleep_completed":
      if (isArt(stepName)) return s;
      return { ...s, wait: null };
    case "step_completed":
      return stepCompleted(s, stepName, e.output);
    case "wait_started":
      return { ...s, status: "waiting_fit", wait: null };
    case "wait_completed":
    case "wait_timed_out":
      return { ...s, status: "running" };
    case "workflow_completed": {
      const out = (e.output ?? {}) as Partial<RunResult>;
      return {
        ...s,
        status: out.status ?? "done",
        phase: "finish",
        wait: null,
        fit: out.fit ?? s.fit,
        hevyIncomplete: out.hevyIncomplete ?? s.hevyIncomplete,
        error: out.errorCode ?? null,
      };
    }
    case "workflow_errored":
      return { ...s, status: "failed", wait: null, error: s.error ?? "internal_error" };
    case "workflow_terminated":
      return { ...s, status: "cancelled", wait: null };
    default:
      return s;
  }
}

function stepCompleted(s: SyncSnapshot, stepName: string, output: unknown): SyncSnapshot {
  const next = withPhase(s, phaseOf(stepName));
  if (stepName.startsWith("genre plan r") || stepName.startsWith("art plan r")) {
    const remaining = num((output as { remaining?: unknown } | null)?.remaining);
    return withPart(next, stepName.startsWith("art") ? "art" : "genres", (p) => ({ ...p, total: p.done + remaining }));
  }
  if (stepName.startsWith("plan r")) {
    const remaining = num((output as { remaining?: unknown } | null)?.remaining);
    return { ...next, total: next.done + remaining };
  }
  const value = valueOf(output);
  if (!value) return next;
  if (stepName.startsWith("hevy p")) {
    if (value.expired) return { ...next, hevyIncomplete: true };
    return { ...next, done: num(value.page), total: num(value.pageCount) };
  }
  if (stepName.startsWith("sample")) {
    const fit = value.fit;
    return fit === "ok" || fit === "no_gym_music" || fit === "no_scrobbles" ? { ...next, fit } : next;
  }
  if (stepName.startsWith("range r")) return { ...next, done: next.done + num(value.saved) };
  if (stepName.startsWith("genre r") || stepName.startsWith("art r")) {
    const done = num(value.done);
    return withPart(next, stepName.startsWith("art") ? "art" : "genres", (p) => ({ ...p, done: p.done + done }));
  }
  return next;
}

/** True if two snapshots show the same state to the client. */
export function sameSnapshot(a: SyncSnapshot, b: SyncSnapshot): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
