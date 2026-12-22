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
  type StatsResponse,
  type SyncSnapshot,
  type WaitInfo,
  type WorkoutArtists,
} from "./api";
import DebugPanel from "./DebugPanel";
import Deck from "./screens/Deck";
import Home, { type SetupStep } from "./screens/Home";
import PlateStack from "./components/PlateStack";
import { YEAR } from "./plates";
import { previewCard, previewMode, SAMPLE_RECORDS, SAMPLE_SNAPSHOT, SAMPLE_STATS, SAMPLE_TREND, SAMPLE_WORKOUT_ARTISTS } from "./preview";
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
    };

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
      : { name: "loading" };

export default function App() {
  const [screen, setScreen] = useState<Screen>(initialScreen);
  const [hevyName, setHevyName] = useState<string | null>(null);
  const [lastfmName, setLastfmName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(initialHevyError?.message ?? null);
  const [busy, setBusy] = useState(false);
  const [lastfmWait, setLastfmWait] = useState<WaitInfo | null>(null);
  const stopWatch = useRef<(() => void) | null>(null);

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

  /** Follows the newest sync run until it is finished. */
  const watch = useCallback(() => {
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
          void showResult();
        }
      },
      () => {
        setError("The connection to the sync was lost. Reload the page.");
        setScreen({ name: "setup", step: "build" });
      },
    );
  }, [showResult]);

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
        const { run } = await getSync({ signal });
        if (signal.aborted) return;
        if (run && !TERMINAL_SYNC_STATUSES.includes(run.status)) watch();
        else if (run?.status === "done") void showResult();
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
  }, [watch, showResult]);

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

  async function build() {
    setBusy(true);
    setError(null);
    try {
      await startSync();
      watch();
    } catch (err) {
      setError(isNotConnected(err) ? "Your connection expired. Connect your accounts again." : message(err));
      setScreen({ name: "setup", step: "build" });
    } finally {
      setBusy(false);
    }
  }

  async function disconnect() {
    stopWatch.current?.();
    await Promise.all([logoutHevy().catch(() => {}), logoutLastfm().catch(() => {})]);
    setHevyName(null);
    setLastfmName(null);
    setError(null);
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
          onConnectLastfm={addLastfm}
          onBuild={build}
          onDisconnect={disconnect}
        />
      )}
      {screen.name === "syncing" && (
        <Syncing snapshot={screen.snapshot} onCancel={() => void cancelSync().catch(() => {})} onAnswerFit={answerFit} />
      )}
      {screen.name === "deck" && <Deck stats={screen.stats} workoutArtists={screen.workoutArtists} trend={screen.trend} records={screen.records} year={YEAR} initialCard={PREVIEW ? previewCard() : 0} onSyncAgain={build} onDisconnect={disconnect} />}
      {screen.name !== "syncing" && <DebugPanel />}
    </>
  );
}
