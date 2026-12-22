// The app shell. It finds the state of the user (connections, sync run, cached stats) and shows the matching screen.
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ApiRequestError,
  cancelSync,
  connectLastfm,
  continueSync,
  getHevyMe,
  getLastfmMe,
  getGenreTrend,
  getPersonalRecords,
  getSessions,
  getStats,
  getSync,
  getWorkoutArtists,
  logoutHevy,
  logoutLastfm,
  startSync,
  TERMINAL_SYNC_STATUSES,
  watchSync,
  type GenreTrendResponse,
  type PersonalRecordsResponse,
  type SessionsResponse,
  type StatsResponse,
  type SyncScope,
  type SyncSnapshot,
  type WaitInfo,
  type WorkoutArtists,
} from "./api";
import DebugPanel from "./DebugPanel";
import Deck from "./screens/Deck";
import Home, { type SetupStep } from "./screens/Home";
import PlateStack from "./components/PlateStack";
import { YEAR } from "./plates";
import { readRoute, shownWorkout, workoutFromSlug, workoutSlugs, writeRoute, type Route } from "./route";
import {
  previewCard,
  previewMode,
  SAMPLE_RECORDS,
  SAMPLE_SESSIONS,
  SAMPLE_SNAPSHOT,
  SAMPLE_STATS,
  SAMPLE_TREND,
  SAMPLE_WORKOUT_ARTISTS,
  sampleAddToHevy,
  sampleHevyState,
  sampleSessionDetail,
  sampleSessionImage,
} from "./preview";
import Session from "./screens/Session";
import Syncing from "./screens/Syncing";
import { initialHevyError, SYNC_ERROR_TEXT } from "./sync-text";

type Screen =
  | { name: "loading" }
  | { name: "setup"; step: SetupStep }
  | { name: "syncing"; snapshot: SyncSnapshot | null }
  | {
      name: "deck";
      stats: StatsResponse;
      workoutArtists: WorkoutArtists[] | null;
      trend: GenreTrendResponse | null;
      records: PersonalRecordsResponse | null;
    }
  | { name: "session"; data: SessionsResponse; noOlder: boolean };

const message = (err: unknown) => (err instanceof Error ? err.message : "Something went wrong.");
const isNotConnected = (err: unknown) => err instanceof ApiRequestError && err.code === "not_connected";

/** The text for a run that finished without a Wrapped. Null means that the run gives a Wrapped. */
function endText(s: SyncSnapshot): string | null {
  if (s.status === "failed") return SYNC_ERROR_TEXT[s.error ?? ""] ?? "The sync failed. Try again.";
  if (s.status === "cancelled") return "You canceled the sync. Start it again when you are ready.";
  if (s.status === "stopped") return "The sync stopped before the music fetch.";
  if (s.fit === "no_scrobbles") return `This Last.fm account has no scrobbles in ${YEAR}.`;
  return null;
}

const PREVIEW = previewMode();
const initialScreen: Screen =
  PREVIEW === "deck"
    ? { name: "deck", stats: SAMPLE_STATS, workoutArtists: SAMPLE_WORKOUT_ARTISTS, trend: SAMPLE_TREND, records: SAMPLE_RECORDS }
    : PREVIEW === "sync"
      ? { name: "syncing", snapshot: SAMPLE_SNAPSHOT }
      : PREVIEW === "session"
        ? { name: "session", data: SAMPLE_SESSIONS, noOlder: false }
        : { name: "loading" };
/** The route of the page load. A preview has no routes. */
const INITIAL_ROUTE: Route = PREVIEW ? { name: "home" } : readRoute();

export default function App() {
  const [screen, setScreen] = useState<Screen>(initialScreen);
  const [hevyName, setHevyName] = useState<string | null>(null);
  const [lastfmName, setLastfmName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(initialHevyError?.message ?? null);
  const [busy, setBusy] = useState(false);
  const [lastfmWait, setLastfmWait] = useState<WaitInfo | null>(null);
  const [yearReady, setYearReady] = useState(false);
  /** The workout that the user picked on the workout screen. It stays during a sync. */
  const [sessionWorkout, setSessionWorkout] = useState<string | null>(null);
  /** A message for the workout screen that is not a problem. */
  const [notice, setNotice] = useState<string | null>(null);
  const stopWatch = useRef<(() => void) | null>(null);
  /** The slug of the shown card of the deck. Null is the first card. */
  const [deckCard, setDeckCard] = useState<string | null>(INITIAL_ROUTE.name === "year" ? INITIAL_ROUTE.card : null);
  /** True while the share sheet of the deck is open. */
  const [sharing, setSharing] = useState(INITIAL_ROUTE.name === "year" && INITIAL_ROUTE.share);
  /** The workout slug from the URL. The workout screen selects this workout when the workouts load. */
  const urlWorkout = useRef(INITIAL_ROUTE.name === "workouts" ? INITIAL_ROUTE.slug : null);
  /** True when the next URL change adds a history entry, because the user opened a different view. */
  const pushNext = useRef(false);
  /** True when the URL of the share sheet has the URL of its card behind it in the history. */
  const sharePushed = useRef(false);

  /** Shows the deck from the cached stats. On an error, shows the build step. */
  const showResult = useCallback(async () => {
    try {
      // The deck needs the stats. The workout cards, the trend card, and the PR cards are optional: a failure only removes them.
      const [stats, workoutArtists, trend, records] = await Promise.all([
        getStats(),
        getWorkoutArtists().then((r) => r.workouts, () => null),
        getGenreTrend({ bucket: "month", top: 5 }).catch(() => null),
        getPersonalRecords().catch(() => null),
      ]);
      setScreen({ name: "deck", stats, workoutArtists, trend, records });
    } catch (err) {
      setError(message(err));
      setScreen({ name: "setup", step: "build" });
    }
  }, []);

  /**
   * Shows the workout screen from the cached workouts. On an error, shows the build step.
   * `before` is the number of workouts before a request for older workouts. With the same number after it, Hevy has no older workouts.
   */
  const showSession = useCallback(async (before?: number) => {
    try {
      const data = await getSessions();
      const fromUrl = workoutFromSlug(data.workouts, urlWorkout.current);
      urlWorkout.current = null;
      if (fromUrl) setSessionWorkout(fromUrl);
      setScreen({ name: "session", data, noOlder: before !== undefined && data.workouts.length <= before });
    } catch (err) {
      setError(message(err));
      setScreen({ name: "setup", step: "build" });
    }
  }, []);

  /** Follows the newest sync run until it is finished. Then shows the result of its scope. */
  const watch = useCallback((scope: SyncScope, before?: number) => {
    stopWatch.current?.();
    setScreen({ name: "syncing", snapshot: null });
    stopWatch.current = watchSync(
      (snapshot) => {
        if (!TERMINAL_SYNC_STATUSES.includes(snapshot.status)) {
          setScreen({ name: "syncing", snapshot });
          return;
        }
        const text = endText(snapshot);
        if (text) {
          setError(text);
          setScreen({ name: "setup", step: "build" });
        } else {
          if (snapshot.hevyIncomplete) setError("Some workouts were not fetched, because the Hevy access expired.");
          if (scope === "recent") {
            void showSession(before);
          } else {
            setYearReady(!snapshot.hevyIncomplete);
            void showResult();
          }
        }
      },
      () => {
        setError("The connection to the sync was lost. Reload the page.");
        setScreen({ name: "setup", step: "build" });
      },
    );
  }, [showResult, showSession]);

  // On load, find the connections, then the newest run.
  useEffect(() => {
    if (PREVIEW) return;
    const controller = new AbortController();
    const signal = controller.signal;
    (async () => {
      try {
        const hevy = await getHevyMe({ signal });
        setHevyName(hevy.username);
      } catch (err) {
        if (signal.aborted) return;
        if (!isNotConnected(err)) setError((e) => e ?? message(err));
        setScreen({ name: "setup", step: "hevy" });
        return;
      }
      try {
        const lastfm = await getLastfmMe();
        setLastfmName(lastfm.username);
      } catch {
        if (signal.aborted) return;
        setScreen({ name: "setup", step: "lastfm" });
        return;
      }
      try {
        const { run, yearReady: ready } = await getSync({ signal });
        if (signal.aborted) return;
        setYearReady(ready);
        // Without a run in progress, the route gives the screen.
        if (run && !TERMINAL_SYNC_STATUSES.includes(run.status)) watch(run.scope);
        else if (INITIAL_ROUTE.name === "workouts") await showSession();
        else if (INITIAL_ROUTE.name === "year" && ready) await showResult();
        else setScreen({ name: "setup", step: "build" });
      } catch (err) {
        if (signal.aborted) return;
        setError(message(err));
        setScreen({ name: "setup", step: "build" });
      }
    })();
    return () => {
      controller.abort();
      stopWatch.current?.();
    };
  }, [watch, showResult, showSession]);

  // Keep the URL the same as the shown view. The loading screen and the sync screen do not change the URL.
  useEffect(() => {
    if (PREVIEW) return;
    let route: Route;
    if (screen.name === "setup") route = { name: "home" };
    else if (screen.name === "deck") route = { name: "year", card: deckCard, share: sharing };
    else if (screen.name === "session") {
      const workout = shownWorkout(screen.data.workouts, sessionWorkout);
      route = { name: "workouts", slug: (workout && workoutSlugs(screen.data.workouts).get(workout.id)) ?? null };
    } else return;
    writeRoute(route, pushNext.current ? "push" : "replace");
    pushNext.current = false;
  }, [screen, deckCard, sharing, sessionWorkout]);

  // The Back and Forward buttons of the browser show the view of the URL.
  useEffect(() => {
    if (PREVIEW) return;
    function onPop() {
      if (screen.name === "loading" || screen.name === "syncing") return;
      // The connection steps have only the home route.
      if (screen.name === "setup" && screen.step !== "build") return;
      const route = readRoute();
      pushNext.current = false;
      sharePushed.current = route.name === "year" && route.share;
      setError(null);
      setNotice(null);
      if (route.name === "year" && (yearReady || screen.name === "deck")) {
        setDeckCard(route.card);
        setSharing(route.share);
        if (screen.name !== "deck") {
          setScreen({ name: "loading" });
          void showResult();
        }
      } else if (route.name === "workouts") {
        if (screen.name === "session") {
          const id = workoutFromSlug(screen.data.workouts, route.slug);
          if (id) setSessionWorkout(id);
        } else {
          urlWorkout.current = route.slug;
          setScreen({ name: "loading" });
          void showSession();
        }
      } else {
        setSharing(false);
        setScreen({ name: "setup", step: "build" });
      }
    }
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [screen, yearReady, showResult, showSession]);

  async function addLastfm(username: string) {
    setBusy(true);
    setError(null);
    try {
      const me = await connectLastfm(username, { onWait: setLastfmWait });
      setLastfmName(me.username);
      setScreen({ name: "setup", step: "build" });
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
      setLastfmWait(null);
    }
  }

  /**
   * Starts a sync run and follows it. `before` is for a request for older workouts (see `showSession`).
   * `fromSession` is true for a refresh on the workout screen.
   */
  async function build(scope: SyncScope = "year", before?: number, fromSession = false) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const { run } = await startSync(scope, before !== undefined);
      // The server returns the last run when it ended a short time ago. Then there is no new sync to follow.
      if (fromSession && run && TERMINAL_SYNC_STATUSES.includes(run.status)) {
        await showSession(before);
        setNotice("These workouts are up to date. You can refresh again in 2 minutes.");
        return;
      }
      // The server can return a run of the other scope that is in progress.
      watch(run?.scope ?? scope, before);
    } catch (err) {
      setError(isNotConnected(err) ? "Your connection expired. Connect your accounts again." : message(err));
      setScreen({ name: "setup", step: "build" });
    } finally {
      setBusy(false);
    }
  }

  /** Opens the Wrapped: from the cache if the cache has the year, or else after a sync. */
  function openYear() {
    setError(null);
    pushNext.current = true;
    setDeckCard(null);
    setSharing(false);
    if (yearReady) {
      setScreen({ name: "loading" });
      void showResult();
    } else {
      void build("year");
    }
  }

  /** Opens the workout screen after a sync of the recent workouts. */
  function openWorkouts() {
    pushNext.current = true;
    void build("recent");
  }

  /** Starts the sync of the year again. The deck then starts at the first card. */
  function syncAgain() {
    setDeckCard(null);
    setSharing(false);
    void build("year");
  }

  /** Opens or closes the share sheet. The Back button of the browser also closes it. */
  const setShareOpen = useCallback((open: boolean) => {
    if (open) {
      pushNext.current = !PREVIEW;
      sharePushed.current = !PREVIEW;
      setSharing(true);
    } else if (sharePushed.current) {
      window.history.back();
    } else {
      setSharing(false);
    }
  }, []);

  function goHome() {
    pushNext.current = true;
    setSharing(false);
    setError(null);
    setNotice(null);
    setScreen({ name: "setup", step: "build" });
  }

  async function disconnect() {
    stopWatch.current?.();
    await Promise.all([logoutHevy().catch(() => {}), logoutLastfm().catch(() => {})]);
    setHevyName(null);
    setLastfmName(null);
    setError(null);
    setYearReady(false);
    setSessionWorkout(null);
    setNotice(null);
    setDeckCard(null);
    setSharing(false);
    pushNext.current = false;
    setScreen({ name: "setup", step: "hevy" });
  }

  async function answerFit(proceed: boolean) {
    try {
      await continueSync(proceed);
    } catch (err) {
      setError(message(err));
    }
  }

  return (
    <>
      {screen.name === "loading" && (
        <main className="screen screen--loading" aria-busy="true">
          <PlateStack count={5} motion="loop" className="loading__stack" />
          <span className="visually-hidden">Loading</span>
        </main>
      )}
      {screen.name === "setup" && (
        <Home
          step={screen.step}
          hevyName={hevyName}
          lastfmName={lastfmName}
          error={error}
          busy={busy}
          lastfmWait={lastfmWait}
          yearReady={yearReady}
          onConnectLastfm={addLastfm}
          onBuild={openYear}
          onWorkout={openWorkouts}
          onDisconnect={disconnect}
        />
      )}
      {screen.name === "syncing" && (
        <Syncing snapshot={screen.snapshot} onCancel={() => void cancelSync().catch(() => {})} onAnswerFit={answerFit} />
      )}
      {screen.name === "deck" && <Deck stats={screen.stats} workoutArtists={screen.workoutArtists} trend={screen.trend} records={screen.records} year={YEAR} initialCard={PREVIEW ? previewCard() : 0} cardId={deckCard} onCard={setDeckCard} sharing={sharing} onSharing={setShareOpen} onSyncAgain={syncAgain} onHome={goHome} onDisconnect={disconnect} />}
      {screen.name === "session" && (
        <Session
          key={screen.data.workouts.length}
          data={screen.data}
          noOlder={screen.noOlder}
          selectedId={sessionWorkout}
          onSelect={setSessionWorkout}
          error={error}
          notice={notice}
          loadImage={PREVIEW ? sampleSessionImage : undefined}
          loadDetail={PREVIEW ? sampleSessionDetail : undefined}
          addToHevy={PREVIEW ? sampleAddToHevy : undefined}
          loadHevyState={PREVIEW ? sampleHevyState : undefined}
          onRefresh={() => void build("recent", undefined, true)}
          onLoadOlder={() => void build("recent", screen.data.workouts.length, true)}
          onHome={goHome}
        />
      )}
      {screen.name !== "syncing" && <DebugPanel />}
    </>
  );
}
