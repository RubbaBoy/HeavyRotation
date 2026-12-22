// A debug view of the cached data: the tracks of each workout, and the top lists. A button in the corner opens it.
// The button shows in development. In production, type `heavyRotation.debug(true)` in the browser console and reload.
import { useEffect, useRef, useState } from "react";
import { getStats, getWorkouts, type RankedItem, type StatsResponse, type WorkoutWithTracks } from "./api";
import "./debug.css";

const DEBUG_KEY = "heavyRotation.debug";

function debugEnabled(): boolean {
  if (import.meta.env.DEV) return true;
  try {
    return localStorage.getItem(DEBUG_KEY) === "on";
  } catch {
    return false;
  }
}

window.heavyRotation = {
  ...window.heavyRotation,
  debug(enabled: boolean) {
    if (enabled) localStorage.setItem(DEBUG_KEY, "on");
    else localStorage.removeItem(DEBUG_KEY);
    return enabled ? "Reload the page to show the Data button." : "Reload the page to remove the Data button.";
  },
};

type Data = { state: "loading" } | { state: "ok"; workouts: WorkoutWithTracks[]; stats: StatsResponse } | { state: "error"; message: string };

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });
const timeFormat = new Intl.DateTimeFormat(undefined, { timeStyle: "short" });
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function TopList({ title, items }: { title: string; items: { key: string; label: string; plays: number }[] }) {
  return (
    <div>
      <h3>{title}</h3>
      {items.length === 0 ? (
        <p className="dbg-muted">No data</p>
      ) : (
        <ol>
          {items.map((item) => (
            <li key={item.key}>
              {item.label} <span className="dbg-muted">{plural(item.plays, "play")}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

const ranked = (items: RankedItem[]) => items.map((i) => ({ key: i.name, label: i.name, plays: i.plays }));

function Workouts({ workouts }: { workouts: WorkoutWithTracks[] }) {
  if (workouts.length === 0) return <p className="dbg-muted">No cached workouts.</p>;
  return (
    <table>
      <thead>
        <tr>
          <th>Date</th>
          <th>Workout</th>
          <th>Time</th>
          <th>Artist – track</th>
          <th>Genre</th>
        </tr>
      </thead>
      {workouts.map((w) => {
        const rows = w.tracksFetched && w.tracks.length > 0 ? w.tracks.length : 1;
        const head = (
          <>
            <td rowSpan={rows}>{dateFormat.format(w.startTime * 1000)}</td>
            <td rowSpan={rows}>{w.title}</td>
            <td rowSpan={rows}>
              {timeFormat.format(w.startTime * 1000)}–{timeFormat.format(w.endTime * 1000)}
            </td>
          </>
        );
        return (
          <tbody key={w.id}>
            {!w.tracksFetched || w.tracks.length === 0 ? (
              <tr>
                {head}
                <td colSpan={2} className="dbg-muted">
                  {w.tracksFetched ? "No tracks" : "Not fetched"}
                </td>
              </tr>
            ) : (
              w.tracks.map((t, i) => (
                <tr key={`${t.playedAt}-${t.artist}-${t.track}`}>
                  {i === 0 && head}
                  <td>
                    {t.artist} – {t.track}
                  </td>
                  <td>{t.genre ?? <span className="dbg-muted">–</span>}</td>
                </tr>
              ))
            )}
          </tbody>
        );
      })}
    </table>
  );
}

export default function DebugPanel() {
  return debugEnabled() ? <DebugButton /> : null;
}

function DebugButton() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<Data>({ state: "loading" });

  // Each time the panel opens, get the data again, because a sync can change it.
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    Promise.all([getWorkouts({ signal: controller.signal }), getStats({ signal: controller.signal })]).then(
      ([w, stats]) => setData({ state: "ok", workouts: w.workouts, stats }),
      (err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setData({ state: "error", message: err instanceof Error ? err.message : "Something went wrong." });
      },
    );
    return () => controller.abort();
  }, [open]);

  function show() {
    setData({ state: "loading" });
    dialog.current?.showModal();
    setOpen(true);
  }

  return (
    <>
      <button type="button" className="dbg-toggle" onClick={show}>
        Data
      </button>
      <dialog ref={dialog} className="dbg" onClose={() => setOpen(false)} aria-labelledby="dbg-title">
        <header>
          <h2 id="dbg-title">Cached data</h2>
          <button type="button" onClick={() => dialog.current?.close()}>
            Close
          </button>
        </header>
        {data.state === "loading" && <p className="dbg-muted">Loading…</p>}
        {data.state === "error" && <p className="dbg-error">{data.message}</p>}
        {data.state === "ok" && (
          <>
            <p className="dbg-muted">
              {plural(data.stats.totals.plays, "play")} in {plural(data.stats.totals.workoutsWithMusic, "workout")} with
              music, {plural(data.workouts.length, "workout")} cached
            </p>
            <div className="dbg-tops">
              <TopList title="Top songs" items={data.stats.topSongs.map((s) => ({ key: `${s.artist}-${s.name}`, label: `${s.name} – ${s.artist}`, plays: s.plays }))} />
              <TopList title="Top artists" items={ranked(data.stats.topArtists)} />
              <TopList title="Top genres" items={ranked(data.stats.topGenres)} />
            </div>
            <Workouts workouts={data.workouts} />
          </>
        )}
      </dialog>
    </>
  );
}
