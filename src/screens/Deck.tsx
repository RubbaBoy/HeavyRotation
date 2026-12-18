// The story deck. The user swipes the top card away, taps the left or right edge, or uses the arrow keys.
import { useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import type { RankedItem, RankedSong, StatsResponse } from "../api";
import PlateStack from "../components/PlateStack";
import { plateFor, plural } from "../plates";

interface DeckProps {
  stats: StatsResponse;
  year: number;
  /** The zero-based card to show first. */
  initialCard?: number;
  onSyncAgain: () => void;
  onDisconnect: () => void;
}

interface CardDef {
  id: string;
  /** The name of the card for screen readers. */
  title: string;
  /** The ground colour of the card. */
  ground: string;
  ink: string;
  body: ReactNode;
}

/** A ranked list of the entries after the first. Each entry wears the plate of its rank. */
function RunnerUps({ items }: { items: { key: string; rank: number; main: string; sub?: string; plays: number }[] }) {
  if (items.length === 0) return null;
  return (
    <ol className="runners">
      {items.map((it) => (
        <li key={it.key}>
          <span className="runners__plate" style={{ background: plateFor(it.rank).color, color: plateFor(it.rank).ink }}>
            {plateFor(it.rank).kg}
          </span>
          <span className="runners__text">
            <span className="runners__main">{it.main}</span>
            {it.sub && <span className="runners__sub">{it.sub}</span>}
          </span>
          <span className="runners__plays num">{it.plays}</span>
        </li>
      ))}
    </ol>
  );
}

const artistRows = (items: RankedItem[]) =>
  items.slice(1).map((a, i) => ({ key: a.name, rank: i + 1, main: a.name, plays: a.plays }));
const songRows = (items: RankedSong[]) =>
  items.slice(1).map((s, i) => ({ key: `${s.artist}-${s.name}`, rank: i + 1, main: s.name, sub: s.artist, plays: s.plays }));

function buildCards({ stats, year, onSyncAgain, onDisconnect, restart }: DeckProps & { restart: () => void }): CardDef[] {
  const { totals, topGenres, topArtists, topSongs } = stats;
  const cards: CardDef[] = [];

  if (totals.plays === 0) {
    cards.push({
      id: "empty",
      title: "No gym music yet",
      ground: "var(--concrete)",
      ink: "var(--ink)",
      body: (
        <div className="card-body">
          <h2 className="display">No gym music yet</h2>
          <PlateStack count={1} className="card-stack card-stack--small" />
          <p className="card-lede">
            We found {plural(0, "scrobble")} during your {year} workouts. Check that Last.fm scrobbles the player you use at the gym, then sync again.
          </p>
          <div className="card-actions">
            <button type="button" className="bar-button" onClick={onSyncAgain}>
              Sync again
            </button>
            <button type="button" className="text-button" onClick={onDisconnect}>
              Disconnect
            </button>
          </div>
        </div>
      ),
    });
    return cards;
  }

  cards.push({
    id: "cover",
    title: `Your ${year}, loaded`,
    ground: "var(--ink)",
    ink: "var(--steel)",
    body: (
      <div className="card-body">
        <h2 className="display">
          Your {year},
          <br />
          loaded
        </h2>
        <PlateStack
          count={Math.max(1, topGenres.length)}
          motion="drop"
          className="card-stack"
          rimText={`HEAVY ROTATION · ${year} · `}
          hubIsText
          hub={
            <span className="hub-count">
              <span className="num">{totals.plays.toLocaleString()}</span>
              <span>songs</span>
            </span>
          }
        />
        <p className="card-lede">
          {plural(totals.plays, "song")} across {plural(totals.workoutsWithMusic, "workout")} with music. Here is what you lifted to.
        </p>
      </div>
    ),
  });

  if (topGenres.length > 0) {
    const top = topGenres[0];
    cards.push({
      id: "genres",
      title: `Top genre: ${top.name}`,
      ground: "var(--concrete)",
      ink: "var(--ink)",
      body: (
        <div className="card-body">
          <h2 className="display">
            You trained to <span className="display__name">{top.name}</span>
          </h2>
          <PlateStack count={topGenres.length} motion="drop" className="card-stack card-stack--mid" />
          <ul className="legend legend--plays">
            {topGenres.map((g, i) => (
              <li key={g.name}>
                <span className="legend__chip" style={{ background: plateFor(i).color }} aria-hidden="true" />
                <span className="legend__kg">{plateFor(i).kg}</span>
                <span className="legend__name">{g.name}</span>
                <span className="num">{g.plays}</span>
              </li>
            ))}
          </ul>
        </div>
      ),
    });
  }

  if (topArtists.length > 0) {
    const top = topArtists[0];
    cards.push({
      id: "artists",
      title: `Top artist: ${top.name}`,
      ground: "var(--plate-green)",
      ink: "var(--on-green)",
      body: (
        <div className="card-body">
          <h2 className="display display--name">{top.name}</h2>
          <PlateStack
            count={1}
            motion="drop"
            className="card-stack card-stack--mid"
            rimText={`${top.name} · `.toUpperCase()}
            hubIsText
            hub={
              <span className="hub-count">
                <span className="num">{top.plays.toLocaleString()}</span>
                <span>plays</span>
              </span>
            }
          />
          <p className="card-lede">Your top artist in the gym. The rest of your rack:</p>
          <RunnerUps items={artistRows(topArtists)} />
        </div>
      ),
    });
  }

  if (topSongs.length > 0) {
    const top = topSongs[0];
    cards.push({
      id: "songs",
      title: `Top song: ${top.name} by ${top.artist}`,
      ground: "var(--plate-yellow)",
      ink: "var(--on-yellow)",
      body: (
        <div className="card-body">
          <PlateStack
            count={1}
            motion="drop"
            className="card-stack card-stack--record"
            rimText={`${top.name} · ${top.artist} · `.toUpperCase()}
            hub={top.imageUrl ? <img className="hub-art" src={top.imageUrl} alt="" /> : undefined}
          />
          <h2 className="display display--name">{top.name}</h2>
          <p className="card-lede">
            {top.artist}. Your most played song: <span className="num">{plural(top.plays, "play")}</span>.
          </p>
          <RunnerUps items={songRows(topSongs)} />
        </div>
      ),
    });
  }

  cards.push({
    id: "end",
    title: `Heavy Rotation ${year}`,
    ground: "var(--steel)",
    ink: "var(--ink)",
    body: (
      <div className="card-body">
        <h2 className="display">
          Heavy
          <br />
          Rotation {year}
        </h2>
        <PlateStack
          count={Math.max(1, topGenres.length)}
          motion="drop"
          className="card-stack card-stack--end"
          rimText={`${[topGenres[0]?.name, topArtists[0]?.name, topSongs[0]?.name].filter(Boolean).join(" · ")} · `.toUpperCase()}
          hubIsText
          hub={
            <span className="hub-count">
              <span className="num">{year}</span>
              <span>loaded</span>
            </span>
          }
        />
        <dl className="summary">
          {topGenres[0] && (
            <div>
              <dt>Genre</dt>
              <dd>{topGenres[0].name}</dd>
            </div>
          )}
          {topArtists[0] && (
            <div>
              <dt>Artist</dt>
              <dd>{topArtists[0].name}</dd>
            </div>
          )}
          {topSongs[0] && (
            <div>
              <dt>Song</dt>
              <dd>{topSongs[0].name}</dd>
            </div>
          )}
        </dl>
        <p className="card-lede">
          {plural(totals.plays, "song")} across {plural(totals.workoutsWithMusic, "workout")}.
        </p>
        <div className="card-actions">
          <button type="button" className="bar-button" onClick={restart}>
            Play it again
          </button>
          <div className="card-actions__row">
            <button type="button" className="text-button" onClick={onSyncAgain}>
              Sync again
            </button>
            <button type="button" className="text-button" onClick={onDisconnect}>
              Disconnect
            </button>
          </div>
        </div>
      </div>
    ),
  });

  return cards;
}

/** The distance in pixels that a drag must pass to change the card. */
const SWIPE_DISTANCE = 80;
/** The drag speed in pixels per millisecond that changes the card on a short flick. */
const SWIPE_SPEED = 0.5;

export default function Deck(props: DeckProps) {
  const [index, setIndex] = useState(props.initialCard ?? 0);
  const [drag, setDrag] = useState<number | null>(null);
  const start = useRef<{ x: number; y: number; t: number; id: number } | null>(null);

  const restart = useCallback(() => setIndex(0), []);
  const cards = buildCards({ ...props, restart });
  const last = cards.length - 1;

  const go = useCallback((delta: number) => setIndex((i) => Math.max(0, Math.min(last, i + delta))), [last]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.target instanceof HTMLElement && e.target.closest("input, textarea, dialog")) return;
      if (e.key === "ArrowRight" || e.key === "PageDown") go(1);
      if (e.key === "ArrowLeft" || e.key === "PageUp") go(-1);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go]);

  function onPointerDown(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0 || (e.target as HTMLElement).closest("button, a")) return;
    start.current = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId };
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function onPointerMove(e: PointerEvent<HTMLDivElement>) {
    const s = start.current;
    if (!s || s.id !== e.pointerId) return;
    const dx = e.clientX - s.x;
    // Ignore mostly vertical movement, so that a tall card can still scroll.
    if (drag === null && Math.abs(dx) < 8) return;
    setDrag(dx);
  }

  function onPointerUp(e: PointerEvent<HTMLDivElement>) {
    const s = start.current;
    start.current = null;
    if (!s || s.id !== e.pointerId) return;
    const dx = e.clientX - s.x;
    const speed = Math.abs(dx) / Math.max(1, performance.now() - s.t);
    setDrag(null);
    if (Math.abs(dx) < 8 && Math.abs(e.clientY - s.y) < 8) {
      // A tap: the left third goes back, the rest goes forward.
      const box = e.currentTarget.getBoundingClientRect();
      go(e.clientX - box.left < box.width / 3 ? -1 : 1);
      return;
    }
    if (Math.abs(dx) > SWIPE_DISTANCE || speed > SWIPE_SPEED) go(dx < 0 ? 1 : -1);
  }

  return (
    <main className="screen deck-screen">
      <ol className="deck-progress" aria-hidden="true">
        {cards.map((c, i) => (
          <li
            key={c.id}
            className={i < index ? "is-past" : i === index ? "is-current" : ""}
            style={{ "--load": plateFor(i).color } as CSSProperties}
          />
        ))}
      </ol>

      <div
        className={`deck${drag !== null ? " is-dragging" : ""}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => {
          start.current = null;
          setDrag(null);
        }}
        aria-roledescription="carousel"
        aria-label="Your year in workout music"
      >
        {cards.map((c, i) => {
          const offset = i - index;
          let transform: string;
          if (offset < 0) transform = "translateX(-125%) rotate(-10deg)";
          else if (offset === 0) transform = drag !== null ? `translateX(${drag}px) rotate(${drag / 22}deg)` : "none";
          else if (offset === 1) transform = "translateY(12px) scale(0.955)";
          else transform = "translateY(22px) scale(0.92)";
          return (
            <section
              key={c.id}
              className={`card${offset === 0 ? " is-active" : ""}`}
              style={{ transform, zIndex: cards.length - i, background: c.ground, color: c.ink, visibility: offset > 2 ? "hidden" : undefined }}
              aria-roledescription="slide"
              aria-label={`${i + 1} of ${cards.length}: ${c.title}`}
              aria-hidden={offset !== 0}
              inert={offset !== 0}
            >
              {c.body}
            </section>
          );
        })}
      </div>

      <nav className="deck-nav" aria-label="Cards">
        <button type="button" className="text-button" onClick={() => go(-1)} disabled={index === 0}>
          Back
        </button>
        <span className="visually-hidden" aria-live="polite">
          Card {index + 1} of {cards.length}
        </span>
        <button type="button" className="text-button" onClick={() => go(1)} disabled={index === last}>
          Next
        </button>
      </nav>
    </main>
  );
}
