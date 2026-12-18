// Placeholder UI for the connection flow, the sync, and a table of the cached workouts and tracks.
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  ApiRequestError,
  cancelSync,
  connectLastfm,
  continueSync,
  getHevyMe,
  getLastfmMe,
  getStats,
  getSync,
  getWorkouts,
  HEVY_CALLBACK_ERRORS,
  HEVY_LOGIN_URL,
  logoutHevy,
  logoutLastfm,
  startSync,
  TERMINAL_SYNC_STATUSES,
  watchSync,
  type HevyMeResponse,
  type LastfmMeResponse,
  type RankedItem,
  type RateLimitScope,
  type StatsResponse,
  type SyncSnapshot,
  type WaitInfo,
  type WorkoutWithTracks,
} from "./api";

type Status<T> = { state: "idle" } | { state: "loading" } | { state: "ok"; data: T } | { state: "error"; message: string };

const message = (err: unknown) => (err instanceof Error ? err.message : "Something went wrong.");
const isAbort = (err: unknown) => err instanceof DOMException && err.name === "AbortError";

const SCOPE_LABELS: Record<RateLimitScope, string> = {
  hevy: "Waiting for Hevy",
  lastfm: "Waiting for Last.fm",
  user: "Waiting for your request limit to reset",
  anon: "Waiting for your network's request limit to reset",
};

/* ---------- Countdown ---------- */

function formatSeconds(total: number) {
  const s = Math.max(0, Math.ceil(total));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Shows the time left until `until` (Unix milliseconds), and updates each second. */
function Countdown({ until }: { until: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, []);
  return <>{formatSeconds((until - now) / 1000)}</>;
}

/* ---------- Hevy ---------- */

type CallbackError = { message: string; retryAfter: number | null };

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
const initialHevyError = takeCallbackError();

/** After a "busy" redirect, counts down, then opens the Hevy sign-in again. */
function BusyRetry({ retryAfter, text }: { retryAfter: number; text: string }) {
  const [until] = useState(() => Date.now() + retryAfter * 1000);
  useEffect(() => {
    const id = setTimeout(() => window.location.assign(HEVY_LOGIN_URL), until - Date.now());
    return () => clearTimeout(id);
  }, [until]);
  return (
    <p className="waiting">
      {text} Continuing to Hevy in <Countdown until={until} />…
    </p>
  );
}

function HevyCard({ status, setStatus }: { status: Status<HevyMeResponse>; setStatus: (s: Status<HevyMeResponse>) => void }) {
  async function disconnect() {
    await logoutHevy().catch(() => {});
    setStatus({ state: "idle" });
  }

  return (
    <section className="card">
      <h2>Hevy</h2>
      {status.state === "ok" ? (
        <>
          <p className="hello">Hello {status.data.username}</p>
          <button type="button" onClick={disconnect}>
            Disconnect and delete cached data
          </button>
        </>
      ) : status.state === "loading" ? (
        <p className="help">Checking connection…</p>
      ) : (
        <div className="stack">
          {initialHevyError?.retryAfter ? (
            <BusyRetry retryAfter={initialHevyError.retryAfter} text={initialHevyError.message} />
          ) : (
            <a className="button" href={HEVY_LOGIN_URL}>
              Connect with Hevy
            </a>
          )}
          {status.state === "error" && <p className="error">{status.message}</p>}
          <p className="help">
            Heavy Rotation is unofficial and not affiliated with Hevy. We read your workout times to match them with your
            music.
          </p>
        </div>
      )}
    </section>
  );
}

/* ---------- Last.fm ---------- */

function LastfmCard({
  status,
  setStatus,
}: {
  status: Status<LastfmMeResponse>;
  setStatus: (s: Status<LastfmMeResponse>) => void;
}) {
  const [username, setUsername] = useState("");
  const [wait, setWait] = useState<WaitInfo | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const name = username.trim();
    if (!name) return;
    setStatus({ state: "loading" });
    try {
      setStatus({ state: "ok", data: await connectLastfm(name, { onWait: setWait }) });
      setUsername("");
    } catch (err) {
      setStatus({ state: "error", message: message(err) });
    } finally {
      setWait(null);
    }
  }

  async function disconnect() {
    await logoutLastfm().catch(() => {});
    setStatus({ state: "idle" });
  }

  return (
    <section className="card">
      <h2>Last.fm</h2>
      {status.state === "ok" ? (
        <>
          <p className="hello">Hello {status.data.username}</p>
          <button type="button" onClick={disconnect}>
            Disconnect
          </button>
        </>
      ) : (
        <form onSubmit={submit}>
          <label>
            Last.fm username
            <input
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="username"
              autoComplete="off"
              spellCheck={false}
            />
          </label>
          <button type="submit" disabled={status.state === "loading" || !username.trim()}>
            {status.state === "loading" ? "Connecting…" : "Connect"}
          </button>
          {wait && (
            <p className="waiting">
              Busy. Retrying in <Countdown until={wait.until} />…
            </p>
          )}
          {status.state === "error" && <p className="error">{status.message}</p>}
          <p className="help">Your public Last.fm profile and scrobbles.</p>
        </form>
      )}
    </section>
  );
}

/* ---------- Workouts ---------- */

const ERROR_TEXT: Record<string, string> = {
  session_expired: "Your Hevy connection expired. Connect again.",
  lastfm_private: "This Last.fm profile hides its recent listening.",
  user_not_found: "Last.fm does not know this username.",
  upstream_unavailable: "Hevy or Last.fm had errors for too long. Try again later.",
  rate_limited: "Hevy or Last.fm stayed busy for too long. Try again later.",
  too_many_calls: "This sync needed too many Last.fm requests and stopped.",
  lost: "The sync stopped. Try again.",
  stale: "The sync stopped. Try again.",
};

function progressText(s: SyncSnapshot): string {
  if (s.phase === "workouts") return s.total ? `Fetching workouts: page ${s.done} of ${s.total}` : "Checking Hevy for changes…";
  if (s.phase === "check") return "Checking your Last.fm history…";
  if (s.phase === "music") return s.total ? `Fetching music: ${s.done} of ${s.total} workouts` : "Planning the music fetch…";
  if (s.phase === "genres") return s.total ? `Fetching genres: ${s.done} of ${s.total} artists` : "Finding genres…";
  return "Starting…";
}

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });
const timeFormat = new Intl.DateTimeFormat(undefined, { timeStyle: "short" });

function WorkoutsTable({ workouts }: { workouts: WorkoutWithTracks[] }) {
  if (workouts.length === 0) return <p className="help">No cached workouts yet.</p>;
  return (
    <table>
      <thead>
        <tr>
          <th>Date</th>
          <th>Workout</th>
          <th>Time</th>
          <th>Tracks</th>
        </tr>
      </thead>
      <tbody>
        {workouts.map((w) => (
          <tr key={w.id}>
            <td>{dateFormat.format(w.startTime * 1000)}</td>
            <td>{w.title}</td>
            <td>
              {timeFormat.format(w.startTime * 1000)}–{timeFormat.format(w.endTime * 1000)}
            </td>
            <td>
              {!w.tracksFetched ? (
                <span className="help">Not fetched</span>
              ) : w.tracks.length === 0 ? (
                <span className="help">None</span>
              ) : (
                <ol className="tracks">
                  {w.tracks.map((t) => (
                    <li key={`${t.playedAt}-${t.artist}-${t.track}`}>
                      <span className="track">
                        {t.imageUrl ? (
                          <img className="cover" src={t.imageUrl} alt="" width={34} height={34} loading="lazy" />
                        ) : (
                          <span className="cover" />
                        )}
                        <span>
                          {t.artist} – {t.track}
                        </span>
                        {t.genre && <span className="genre">{t.genre}</span>}
                      </span>
                    </li>
                  ))}
                </ol>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

type View = { state: "idle" } | { state: "starting" } | { state: "watching"; snapshot: SyncSnapshot | null } | { state: "error"; message: string };

function WaitPanel({ wait }: { wait: WaitInfo }) {
  return (
    <>
      <p>
        <strong>
          {wait.reason === "upstream_unavailable"
            ? `${wait.scope === "hevy" ? "Hevy" : "Last.fm"} had a temporary error. Your place is saved.`
            : "Lots of people are using Heavy Rotation right now. Your place is saved."}
        </strong>
      </p>
      <p>
        {wait.reason === "upstream_unavailable" ? "Trying again" : wait.scope ? SCOPE_LABELS[wait.scope] : "Waiting"}.
        Continuing in <Countdown until={wait.until} />.
      </p>
    </>
  );
}

/* ---------- Stats ---------- */

function TopList({ title, items }: { title: string; items: RankedItem[] }) {
  return (
    <div>
      <h3>{title}</h3>
      {items.length === 0 ? (
        <p className="help">No data yet</p>
      ) : (
        <ol className="tracks">
          {items.map((item) => (
            <li key={item.name}>
              {item.name} <span className="plays">{plural(item.plays, "play")}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function StatsPanel({ stats }: { stats: StatsResponse }) {
  const { totals, topGenres, topArtists, topSongs } = stats;
  return (
    <div className="stats-panel">
      <h2>Top of the year</h2>
      <p className="help">
        {plural(totals.plays, "play")} in {plural(totals.workoutsWithMusic, "workout")}
      </p>
      <div className="stats">
        <TopList title="Top genres" items={topGenres} />
        <TopList title="Top artists" items={topArtists} />
        <div>
          <h3>Top songs</h3>
          {topSongs.length === 0 ? (
            <p className="help">No data yet</p>
          ) : (
            <ol className="tracks">
              {topSongs.map((s) => (
                <li key={`${s.artist}-${s.name}`}>
                  <span className="track">
                    {s.imageUrl ? (
                      <img className="cover" src={s.imageUrl} alt="" width={34} height={34} loading="lazy" />
                    ) : (
                      <span className="cover" />
                    )}
                    <span>
                      {s.name} – {s.artist} <span className="plays">{plural(s.plays, "play")}</span>
                    </span>
                  </span>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>
    </div>
  );
}

function WorkoutsSection() {
  const [workouts, setWorkouts] = useState<Status<WorkoutWithTracks[]>>({ state: "loading" });
  const [stats, setStats] = useState<Status<StatsResponse>>({ state: "loading" });
  const [view, setView] = useState<View>({ state: "idle" });
  const stopWatch = useRef<(() => void) | null>(null);

  /** Loads the workouts table and the stats at the same time. */
  const loadTable = useCallback(async (signal?: AbortSignal) => {
    await Promise.all([
      getWorkouts({ signal }).then(
        (res) => setWorkouts({ state: "ok", data: res.workouts }),
        (err) => {
          if (!isAbort(err)) setWorkouts({ state: "error", message: message(err) });
        },
      ),
      getStats({ signal }).then(
        (data) => setStats({ state: "ok", data }),
        (err) => {
          if (!isAbort(err)) setStats({ state: "error", message: message(err) });
        },
      ),
    ]);
  }, []);

  /** Follows the newest run of the user until it is finished. */
  const watch = useCallback(() => {
    stopWatch.current?.();
    setView({ state: "watching", snapshot: null });
    stopWatch.current = watchSync(
      (snapshot) => {
        setView({ state: "watching", snapshot });
        if (TERMINAL_SYNC_STATUSES.includes(snapshot.status)) void loadTable();
      },
      () => setView({ state: "error", message: "The connection to the sync was lost. Reload the page." }),
    );
  }, [loadTable]);

  // On load, show the cached data. If a run is in progress (for example, after a reload), follow it.
  useEffect(() => {
    const controller = new AbortController();
    void loadTable(controller.signal);
    getSync({ signal: controller.signal }).then(
      ({ run }) => {
        if (run && !TERMINAL_SYNC_STATUSES.includes(run.status)) watch();
      },
      () => {},
    );
    return () => {
      controller.abort();
      stopWatch.current?.();
    };
  }, [loadTable, watch]);

  async function start() {
    setView({ state: "starting" });
    try {
      await startSync();
      watch();
    } catch (err) {
      const text = err instanceof ApiRequestError && err.code === "not_connected" ? "Reconnect your accounts." : message(err);
      setView({ state: "error", message: text });
    }
  }

  async function answerFit(proceed: boolean) {
    try {
      await continueSync(proceed);
    } catch (err) {
      setView({ state: "error", message: message(err) });
    }
  }

  async function cancel() {
    await cancelSync().catch(() => {});
  }

  const snapshot = view.state === "watching" ? view.snapshot : null;
  const status = snapshot?.status;
  const active = view.state === "starting" || (view.state === "watching" && (!status || !TERMINAL_SYNC_STATUSES.includes(status)));

  return (
    <section className="card wide">
      <h2>Workouts since Jan 1, 2026</h2>
      <div className="stack">
        <button type="button" onClick={start} disabled={active}>
          Fetch workouts and music
        </button>

        {active && status !== "waiting_fit" && (
          <div className={snapshot?.wait || status === "queued" ? "panel waiting" : "panel"} role="status">
            {status === "queued" ? (
              <p>
                <strong>Lots of people are using Heavy Rotation right now.</strong>{" "}
                {snapshot?.position ? `You are number ${snapshot.position + 1} in line.` : "You are next in line."}
              </p>
            ) : snapshot?.wait ? (
              <WaitPanel wait={snapshot.wait} />
            ) : (
              <p>{snapshot ? progressText(snapshot) : "Starting…"}</p>
            )}
            <progress max={snapshot?.total || 1} value={snapshot?.total ? snapshot.done : undefined} />
            <p className="help">You can close this page. The sync continues on the server.</p>
            <button type="button" className="link" onClick={cancel}>
              Cancel
            </button>
          </div>
        )}

        {status === "waiting_fit" && (
          <div className="panel">
            <p>We found no music during your last 3 workouts.</p>
            <button type="button" onClick={() => answerFit(true)}>
              Fetch anyway
            </button>{" "}
            <button type="button" className="link" onClick={() => answerFit(false)}>
              Stop
            </button>
          </div>
        )}

        {status === "done" && snapshot?.fit === "no_scrobbles" && (
          <p className="help">This Last.fm account has no scrobbles in 2026.</p>
        )}
        {status === "done" && snapshot?.fit !== "no_scrobbles" && (
          <p className="help">Done. The data below comes from the cache.</p>
        )}
        {status === "done" && snapshot?.hevyIncomplete && (
          <p className="error">Some workouts were not fetched, because the Hevy access expired. Fetch again.</p>
        )}
        {status === "stopped" && <p className="help">The sync stopped before the music fetch.</p>}
        {status === "cancelled" && <p className="help">Cancelled. The data below is what the sync fetched.</p>}
        {status === "failed" && (
          <p className="error">{ERROR_TEXT[snapshot?.error ?? ""] ?? "The sync failed. Try again."}</p>
        )}
        {view.state === "error" && <p className="error">{view.message}</p>}
      </div>

      {workouts.state === "ok" && <WorkoutsTable workouts={workouts.data} />}
      {workouts.state === "loading" && <p className="help">Loading cached workouts…</p>}
      {workouts.state === "error" && <p className="error">{workouts.message}</p>}

      {stats.state === "ok" && <StatsPanel stats={stats.data} />}
      {stats.state === "error" && <p className="error">{stats.message}</p>}
    </section>
  );
}

/* ---------- App ---------- */

export default function App() {
  const [hevy, setHevy] = useState<Status<HevyMeResponse>>(() =>
    initialHevyError ? { state: "error", message: initialHevyError.message } : { state: "loading" },
  );
  const [lastfm, setLastfm] = useState<Status<LastfmMeResponse>>({ state: "loading" });

  // On load, look for the session cookies.
  useEffect(() => {
    const controller = new AbortController();
    getHevyMe({ signal: controller.signal }).then(
      (data) => setHevy({ state: "ok", data }),
      (err) => {
        if (isAbort(err)) return;
        const notConnected = err instanceof ApiRequestError && err.code === "not_connected";
        setHevy((prev) =>
          prev.state === "error" ? prev : notConnected ? { state: "idle" } : { state: "error", message: message(err) },
        );
      },
    );
    getLastfmMe().then(
      (data) => setLastfm({ state: "ok", data }),
      () => setLastfm({ state: "idle" }),
    );
    return () => controller.abort();
  }, []);

  const bothConnected = hevy.state === "ok" && lastfm.state === "ok";

  return (
    <main>
      <h1>Heavy Rotation</h1>
      <p className="sub">Connect your Hevy account and the Last.fm account you scrobble to.</p>
      <HevyCard status={hevy} setStatus={setHevy} />
      <LastfmCard status={lastfm} setStatus={setLastfm} />
      {bothConnected && <WorkoutsSection key={`${hevy.data.username}/${lastfm.data.username}`} />}
    </main>
  );
}
