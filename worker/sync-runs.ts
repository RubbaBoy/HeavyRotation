import { nowSeconds } from "./db";
import type { LastfmFit, SyncRun, SyncScope, SyncStatus } from "./types";

/**
 * The `sync_runs` table. One row for each sync run. The Worker reads the status of a run from this table,
 * so that `GET /api/sync` does not need a call to the Workflow.
 */
interface RunRow {
  run_id: string;
  hevy_user_id: string;
  lastfm_user: string;
  status: SyncStatus;
  scope: SyncScope;
  fit: LastfmFit | null;
  hevy_incomplete: number;
  error_code: string | null;
  created_at: number;
  finished_at: number | null;
}

export function toSyncRun(row: RunRow): SyncRun {
  return {
    runId: row.run_id,
    status: row.status,
    scope: row.scope === "recent" ? "recent" : "year",
    createdAt: row.created_at,
    finishedAt: row.finished_at,
    fit: row.fit,
    hevyIncomplete: row.hevy_incomplete === 1,
    errorCode: row.error_code,
  };
}

/** Returns the newest run of the user, or null. For a queued run, it adds the number of runs in line before it. */
export async function latestRun(db: D1Database, hevyUserId: string): Promise<SyncRun | null> {
  const row = await db
    .prepare("SELECT * FROM sync_runs WHERE hevy_user_id = ? ORDER BY created_at DESC, run_id DESC LIMIT 1")
    .bind(hevyUserId)
    .first<RunRow>();
  if (!row) return null;
  const run = toSyncRun(row);
  if (run.status === "queued") run.position = await queuePosition(db, row.created_at);
  return run;
}

/** The number of queued runs that were created before a time. */
export async function queuePosition(db: D1Database, createdAt: number): Promise<number> {
  const row = await db
    .prepare("SELECT COUNT(*) AS n FROM sync_runs WHERE status = 'queued' AND created_at < ?")
    .bind(createdAt)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

/** The number of runs that the user started after a time (Unix seconds). */
export async function countRunsSince(db: D1Database, hevyUserId: string, since: number): Promise<number> {
  const row = await db
    .prepare("SELECT COUNT(*) AS n FROM sync_starts WHERE hevy_user_id = ? AND created_at > ?")
    .bind(hevyUserId, since)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

/** Returns the IDs of all runs of the user. */
export async function runIds(db: D1Database, hevyUserId: string): Promise<string[]> {
  const { results } = await db
    .prepare("SELECT run_id FROM sync_runs WHERE hevy_user_id = ?")
    .bind(hevyUserId)
    .all<{ run_id: string }>();
  return results.map((r) => r.run_id);
}

/**
 * Adds a queued run. Returns false if the user already has a run that is not finished.
 * The unique index `sync_runs_active` makes this check safe for two requests at the same time.
 * It also counts the run for the daily limit (`sync_starts`).
 */
export async function insertRun(db: D1Database, runId: string, hevyUserId: string, lastfmUser: string, scope: SyncScope): Promise<boolean> {
  const result = await db
    .prepare(
      `INSERT OR IGNORE INTO sync_runs (run_id, hevy_user_id, lastfm_user, status, scope, created_at) VALUES (?, ?, ?, 'queued', ?, ?)`,
    )
    .bind(runId, hevyUserId, lastfmUser, scope, nowSeconds())
    .run();
  if (result.meta.changes === 0) return false;
  await db.prepare("INSERT OR IGNORE INTO sync_starts (run_id, hevy_user_id, created_at) VALUES (?, ?, ?)").bind(runId, hevyUserId, nowSeconds()).run();
  return true;
}

export async function deleteRun(db: D1Database, runId: string): Promise<void> {
  await db.prepare("DELETE FROM sync_runs WHERE run_id = ?").bind(runId).run();
}

/** Sets the status of a run that is not finished. A finished run does not change. */
export async function setRunStatus(db: D1Database, runId: string, status: "running" | "waiting_fit"): Promise<void> {
  await db
    .prepare(`UPDATE sync_runs SET status = ? WHERE run_id = ? AND status IN ('queued', 'running', 'waiting_fit')`)
    .bind(status, runId)
    .run();
}

export interface RunResult {
  status: Extract<SyncStatus, "done" | "stopped" | "failed" | "cancelled">;
  fit?: LastfmFit | null;
  hevyIncomplete?: boolean;
  errorCode?: string | null;
}

/** Marks a run as finished. A run that is already finished does not change. */
export async function finishRun(db: D1Database, runId: string, result: RunResult): Promise<void> {
  await db
    .prepare(
      `UPDATE sync_runs SET status = ?, fit = ?, hevy_incomplete = ?, error_code = ?, finished_at = ?
       WHERE run_id = ? AND status IN ('queued', 'running', 'waiting_fit')`,
    )
    .bind(result.status, result.fit ?? null, result.hevyIncomplete ? 1 : 0, result.errorCode ?? null, nowSeconds(), runId)
    .run();
}
