import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep } from "cloudflare:workers";
import { ensureSchema, nowSeconds } from "./db";
import {
  artistsMissingTags,
  artMissingLookup,
  fetchArtistTags,
  fetchDeezerArt,
  fetchContext,
  fetchWindow,
  GateWait,
  LATE_SCROBBLE_SECONDS,
} from "./sync";

/**
 * Hourly maintenance. A cron schedule in cloudflare.config.ts starts it at minute 17 of each hour.
 * It uses no Hevy credential: it reads only public Last.fm and Deezer data and the D1 cache.
 *
 * 1. Late scrobbles: Last.fm can get a scrobble some time after the song played. The Worker fetches a window again
 *    if it fetched the window less than 1 hour after the workout ended. This step does that for workouts of the last 48 hours.
 * 2. Missing tags: the Worker gets the Last.fm top tags of artists that have no tags, for example artists of late scrobbles.
 * 3. Missing album art: the Worker searches Deezer for scrobbles that have no Last.fm album art and no Deezer search result.
 *    Steps 2 and 3 run at the same time, because they use different gates.
 * 4. Cleanup, one time each day at 03:00 UTC.
 */
const LATE_WINDOW_LIMIT = 300;
const LATE_LOOKBACK_SECONDS = 48 * 60 * 60;
/** The number of windows in one step. */
const WINDOWS_PER_STEP = 10;
/** The maximum number of artists that get tags in one run. */
const TAG_ARTIST_LIMIT = 40;
/** The number of artists in one step. */
const ARTISTS_PER_STEP = 10;
/** The maximum number of Deezer searches for album art in one run. */
const ART_SEARCH_LIMIT = 40;
/** The number of Deezer searches in one step. */
const SEARCHES_PER_STEP = 10;
const CLEANUP_HOUR_UTC = 3;
const KEEP_SECONDS = 30 * 24 * 60 * 60;
/** A run that is not finished after this time stopped without a status (for example, its instance was deleted). */
const STALE_RUN_SECONDS = 6 * 60 * 60;

interface LateWindow {
  workout_id: string;
  lastfm_user: string;
  start_time: number;
  end_time: number;
}

export class MaintenanceWorkflow extends WorkflowEntrypoint<Env> {
  async run(
    event: Readonly<WorkflowEvent<unknown>>,
    step: WorkflowStep,
  ): Promise<{ refetched: number; tagged: number; art: number; cleanup: boolean }> {
    const db = this.env.DB;

    const windows = await step.do("late list", async () => {
      await ensureSchema(db);
      const now = nowSeconds();
      const { results } = await db
        .prepare(
          `SELECT workout_id, lastfm_user, start_time, end_time FROM scrobble_windows
           WHERE fetched_at < end_time + ?1 AND ?2 >= end_time + ?1 AND end_time > ?2 - ?3
           ORDER BY end_time LIMIT ?4`,
        )
        .bind(LATE_SCROBBLE_SECONDS, now, LATE_LOOKBACK_SECONDS, LATE_WINDOW_LIMIT)
        .all<LateWindow>();
      return results;
    });

    let refetched = 0;
    for (let i = 0; i < windows.length; i += WINDOWS_PER_STEP) {
      const batch = windows.slice(i, i + WINDOWS_PER_STEP);
      for (let attempt = 1; ; attempt++) {
        const out = await step.do(
          `late ${i / WINDOWS_PER_STEP} t${attempt}`,
          { retries: { limit: 3, delay: "10 seconds", backoff: "exponential" } },
          async () => {
            try {
              for (const w of batch) {
                // Last.fm usernames are not case-sensitive, so the lowercase name from the cache works.
                const ctx = fetchContext(this.env, w.lastfm_user);
                await fetchWindow(ctx, { id: w.workout_id, start: w.start_time, end: w.end_time, refetch: true });
              }
              return { done: batch.length, waitMs: 0 };
            } catch (err) {
              if (err instanceof GateWait) return { done: 0, waitMs: err.wait.waitMs };
              throw err;
            }
          },
        );
        if (out.waitMs === 0) {
          refetched += out.done;
          break;
        }
        // Another run uses the Last.fm gate. Maintenance has a low priority, so it stops after a few waits.
        if (attempt >= 5) return { refetched, tagged: 0, art: 0, cleanup: false };
        await step.sleep(`wait lastfm late ${i / WINDOWS_PER_STEP} t${attempt}`, Math.max(1000, out.waitMs));
      }
    }

    // The tags use the Last.fm gate, and the album art uses the Deezer gate. Thus, they run at the same time.
    const [tagged, art] = await Promise.all([this.tags(step), this.art(step)]);

    const scheduled = event.schedule?.scheduledTime ?? event.timestamp.getTime();
    const cleanup = new Date(scheduled).getUTCHours() === CLEANUP_HOUR_UTC;
    if (cleanup) {
      await step.do("cleanup", async () => {
        const now = nowSeconds();
        await db.batch([
          // Scrobbles that no window covers. They stay after a user disconnects Hevy.
          db.prepare(
            `DELETE FROM scrobbles WHERE NOT EXISTS (
               SELECT 1 FROM scrobble_windows sw WHERE sw.lastfm_user = scrobbles.lastfm_user
                 AND scrobbles.played_at BETWEEN sw.start_time AND sw.end_time)`,
          ),
          // Artist tags that no scrobble uses. The tags of the other artists stay for all users.
          db.prepare("DELETE FROM artist_tags WHERE NOT EXISTS (SELECT 1 FROM scrobbles s WHERE s.artist = artist_tags.artist)"),
          // Failed Deezer searches that no scrobble uses. A found cover stays for all users, so no user searches for it again.
          db.prepare(
            `DELETE FROM deezer_art WHERE image_url IS NULL AND NOT EXISTS (
               SELECT 1 FROM scrobbles s WHERE s.artist = deezer_art.artist
                 AND s.album IS deezer_art.title AND deezer_art.kind = 'album')
             AND NOT EXISTS (
               SELECT 1 FROM scrobbles s WHERE s.artist = deezer_art.artist
                 AND s.track = deezer_art.title AND deezer_art.kind = 'track')`,
          ),
          db.prepare("DELETE FROM lastfm_profiles WHERE checked_at < ?").bind(now - KEEP_SECONDS),
          db.prepare("DELETE FROM sync_runs WHERE created_at < ?").bind(now - KEEP_SECONDS),
          db.prepare("DELETE FROM sync_starts WHERE created_at < ?").bind(now - 24 * 60 * 60),
          db
            .prepare(
              `UPDATE sync_runs SET status = 'failed', error_code = 'stale', finished_at = ?
               WHERE status IN ('queued', 'running', 'waiting_fit') AND created_at < ?`,
            )
            .bind(now, now - STALE_RUN_SECONDS),
        ]);
        return { cleaned: true };
      });
    }
    return { refetched, tagged, art, cleanup };
  }

  /** Gets the top tags of artists that have no tags. Returns the number of artists that are done. */
  private async tags(step: WorkflowStep): Promise<number> {
    const artists = await step.do("tags list", () => artistsMissingTags(this.env.DB, TAG_ARTIST_LIMIT));
    let tagged = 0;
    for (let i = 0; i < artists.length; i += ARTISTS_PER_STEP) {
      const batch = artists.slice(i, i + ARTISTS_PER_STEP);
      // The tags are for all users, so the Last.fm username is not important.
      const done = await this.gatedBatch(step, "lastfm", `tags ${i / ARTISTS_PER_STEP}`, () =>
        fetchArtistTags(fetchContext(this.env, ""), batch),
      );
      // The sync runs have a higher priority. Stop the tags after a few waits.
      if (done === null) break;
      tagged += done;
    }
    return tagged;
  }

  /** Does the Deezer searches for album art that the scrobbles of all users need. Returns the number of searches that are done. */
  private async art(step: WorkflowStep): Promise<number> {
    const keys = await step.do("art list", () => artMissingLookup(this.env.DB, ART_SEARCH_LIMIT));
    let art = 0;
    for (let i = 0; i < keys.length; i += SEARCHES_PER_STEP) {
      const batch = keys.slice(i, i + SEARCHES_PER_STEP);
      const done = await this.gatedBatch(step, "deezer", `art ${i / SEARCHES_PER_STEP}`, () =>
        fetchDeezerArt(fetchContext(this.env, ""), batch),
      );
      // The sync runs have a higher priority. Stop the album art after a few waits.
      if (done === null) break;
      art += done;
    }
    return art;
  }

  /** Runs one batch in a step. If the gate has no slot, the run sleeps and tries again. Returns null after 5 waits. */
  private async gatedBatch(
    step: WorkflowStep,
    api: "lastfm" | "deezer",
    name: string,
    call: () => Promise<number>,
  ): Promise<number | null> {
    for (let attempt = 1; attempt <= 5; attempt++) {
      const out = await step.do(
        `${name} t${attempt}`,
        { retries: { limit: 3, delay: "10 seconds", backoff: "exponential" } },
        async () => {
          try {
            return { done: await call(), waitMs: 0 };
          } catch (err) {
            if (err instanceof GateWait) return { done: 0, waitMs: err.wait.waitMs };
            throw err;
          }
        },
      );
      if (out.waitMs === 0) return out.done;
      if (attempt < 5) await step.sleep(`wait ${api} ${name} t${attempt}`, Math.max(1000, out.waitMs));
    }
    return null;
  }
}
