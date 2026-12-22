// The story deck. The user swipes the top card away, taps the left or right edge, or uses the arrow keys.
import { useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import type { GenreTrendResponse, PersonalRecord, PersonalRecordsResponse, RankedItem, RankedSong, RecordKind, StatsResponse, WorkoutArtists } from "../api";
import FitName from "../components/FitName";
import GenreTimeline from "../components/GenreTimeline";
import LoadedBar from "../components/LoadedBar";
import PlateStack from "../components/PlateStack";
import ShareSheet from "./ShareSheet";
import { plateFor, plural } from "../plates";
import { longPointLabel } from "../trend-format";
import { tapEnabled } from "../tap-setting";
import { cardSlugs } from "../route";
import { RECORD_TITLE } from "../../worker/share/record-format";
import RecordCard from "./RecordCard";

interface DeckProps {
  stats: StatsResponse;
  /** The top artists of each workout type. Null if the request failed: the deck then has no workout cards. */
  workoutArtists: WorkoutArtists[] | null;
  /** The monthly genre trend. Null if the request failed: the deck then has no trend card. */
  trend: GenreTrendResponse | null;
  /** The PRs. Null if the request failed: the deck then has no PR cards. */
  records: PersonalRecordsResponse | null;
  year: number;
  /** The zero-based card to show first, when `cardId` gives no card. */
  initialCard?: number;
  /** The slug of the card to show (see `cardSlugs`). Null is the first card. */
  cardId: string | null;
  /** Tells the slug of the shown card. Null is the first card. */
  onCard: (id: string | null) => void;
  /** True while the share sheet is open. */
  sharing: boolean;
  onSharing: (open: boolean) => void;
  onSyncAgain: () => void;
  /** Goes back to the home screen. */
  onHome: () => void;
  onDisconnect: () => void;
}

interface CardDef {
  id: string;
  /** The name of the card for screen readers. */
  title: string;
  /** The ground color of the card. */
  ground: string;
  ink: string;
  body: ReactNode;
}

/** A ranked list of the entries after the first. Each entry wears the plate of its rank. */
function RunnerUps({ items }: { items: { key: string; rank: number; main: string; sub?: string; plays: number | string }[] }) {
  if (items.length === 0) return null;
  return (
    <ol className="runners">
      {items.map((it) => (
        <li key={it.key}>
          <span className="mini-plate" style={{ background: plateFor(it.rank).color, color: plateFor(it.rank).ink }}>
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
/** The number of workout types that get a card. */
const WORKOUT_CARDS = 3;

const allArtistRows = (items: RankedItem[]) =>
  items.map((a, i) => ({ key: a.name, rank: i, main: a.name, plays: a.plays }));

/** The month in which the top genre had the most plays, or null. */
function peakOf(trend: GenreTrendResponse) {
  if (trend.genres.length === 0) return null;
  let best = -1;
  trend.points.forEach((p, i) => {
    if ((p.counts[0] ?? 0) > 0 && (best < 0 || p.counts[0] > trend.points[best].counts[0])) best = i;
  });
  return best < 0 ? null : { genre: trend.genres[0], point: trend.points[best] };
}

const songRows = (items: RankedSong[]) =>
  items.slice(1).map((s, i) => ({ key: `${s.artist}-${s.name}`, rank: i + 1, main: s.name, sub: s.artist, plays: s.plays }));

/** A PR card. The body shows one PR as the hero, and the user can choose another PR. */
function recordCard(kind: RecordKind, items: PersonalRecord[]): CardDef | null {
  if (items.length === 0) return null;
  return {
    id: `records-${kind}`,
    title: `${RECORD_TITLE[kind]} PRs`,
    ground: kind === "heaviest" ? "var(--ink)" : "var(--concrete)",
    ink: kind === "heaviest" ? "var(--steel)" : "var(--ink)",
    body: <RecordCard kind={kind} items={items} />,
  };
}

function buildCards({ stats, workoutArtists, trend, records, year, onSyncAgain, onHome, onDisconnect, restart, share }: DeckProps & { restart: () => void; share: () => void }): CardDef[] {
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
<button type="button" className="text-button" onClick={onHome}>
              Home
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
                <span className="mini-plate legend__plate" style={{ background: plateFor(i).color, color: plateFor(i).ink }} aria-hidden="true">
                  {plateFor(i).kg}
                </span>
                <span className="legend__name">{g.name}</span>
                <span className="num">{g.plays}</span>
                <span className="legend__share" aria-hidden="true">
                  <span style={{ width: `${(g.plays / topGenres[0].plays) * 100}%`, background: plateFor(i).color }} />
                </span>
              </li>
            ))}
          </ul>
        </div>
      ),
    });
  }

  const peak = trend ? peakOf(trend) : null;
  if (trend && peak && trend.points.some((p) => p.total > 0)) {
    cards.push({
      id: "trend",
      title: `Genres by month. ${peak.genre} peaked in ${longPointLabel(peak.point, trend.bucket)}`,
      ground: "var(--steel)",
      ink: "var(--ink)",
      body: (
        <div className="card-body card-body--tight">
          <h2 className="display display--small">
            {peak.genre} peaked in {longPointLabel(peak.point, trend.bucket)}
          </h2>
          <p className="card-lede">Each month of the year, loaded with the genres you trained to. Tap a month for its numbers.</p>
          <GenreTimeline trend={trend} />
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
          <FitName name={top.name} className="display display--name" />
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
          <FitName name={top.name} className="display display--name" />
          <p className="card-lede">
            {top.artist}. Your most played song: <span className="num">{plural(top.plays, "play")}</span>.
          </p>
          <RunnerUps items={songRows(topSongs)} />
        </div>
      ),
    });
  }

  for (const kind of ["heaviest", "volume"] as const) {
    const card = records ? recordCard(kind, records[kind]) : null;
    if (card) cards.push(card);
  }

  for (const w of (workoutArtists ?? []).slice(0, WORKOUT_CARDS)) {
    const top = w.topArtists[0];
    if (!top) continue;
    cards.push({
      id: `workout-${w.title}`,
      title: `${w.title}: top artist ${top.name}`,
      ground: "var(--ink)",
      ink: "var(--steel)",
      body: (
        <div className="card-body">
          <FitName name={w.title} className="display display--name" />
          <p className="card-lede">
            {plural(w.workouts, "session")}, {plural(w.plays, "song")}. {top.name} carried the bar.
          </p>
          <LoadedBar
            plays={w.topArtists.map((a) => a.plays)}
            label={`A bar loaded with ${w.topArtists.length} plates, one for each top artist of ${w.title}.`}
          />
          <RunnerUps items={allArtistRows(w.topArtists)} />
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
      <div className="card-body card-body--fit">
        <h2 className="display">
          Heavy
          <br />
          Rotation {year}
        </h2>
        <div className="card-stack-fit">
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
        </div>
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
          <button type="button" className="bar-button" onClick={share}>
            Share my year
          </button>
          <div className="card-actions__row">
            <button type="button" className="text-button" onClick={restart}>
              Play it again
            </button>
            <button type="button" className="text-button" onClick={onSyncAgain}>
              Sync again
            </button>
<button type="button" className="text-button" onClick={onHome}>
              Home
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

/**
 * A control in a card that has this attribute is a place where a swipe can start.
 * A tap on the control goes to the control. The deck does not change the card.
 */
const SWIPE_THROUGH = "[data-swipe-through]";

/** The distance in pixels that a drag must pass to change the card. */
const SWIPE_DISTANCE = 80;
/** The drag speed in pixels per millisecond that changes the card on a short flick. */
const SWIPE_SPEED = 0.5;

export default function Deck(props: DeckProps) {
  const { cardId, onCard, sharing, onSharing } = props;
  const [index, setIndex] = useState(() => {
    // The cards do not change during a visit, so this list has the same slugs as `slugs`.
    const all = cardSlugs(buildCards({ ...props, restart: () => {}, share: () => {} }).map((c) => c.id));
    const found = cardId === null ? -1 : all.indexOf(cardId);
    if (found >= 0) return found;
    // The share sheet opens from the last card.
    if (sharing) return all.length - 1;
    return Math.min(props.initialCard ?? 0, all.length - 1);
  });
  // The drag moves the active card directly in the DOM, so that a pointer move does not render the deck again.
  const [dragging, setDragging] = useState(false);
  const start = useRef<{ x: number; y: number; t: number; id: number; moving: boolean; onControl: boolean } | null>(null);
  const deckRef = useRef<HTMLDivElement>(null);
  const frame = useRef(0);

  const restart = useCallback(() => setIndex(0), []);
  const share = useCallback(() => onSharing(true), [onSharing]);
  const cards = buildCards({ ...props, restart, share });
  const last = cards.length - 1;
  const slugs = cardSlugs(cards.map((c) => c.id));

  // The Back and Forward buttons of the browser change `cardId`. The deck then moves to that card.
  const [seenCardId, setSeenCardId] = useState(cardId);
  if (cardId !== seenCardId) {
    setSeenCardId(cardId);
    const found = cardId === null ? 0 : slugs.indexOf(cardId);
    if (found >= 0) setIndex(found);
  }

  const slug = index === 0 ? null : slugs[index];
  useEffect(() => onCard(slug), [slug, onCard]);

  /** True when the focus was in a card when the card changed. The new card then gets the focus. */
  const focusInCard = useRef(false);
  const go = useCallback(
    (delta: number) => {
      focusInCard.current = document.activeElement instanceof HTMLElement && document.activeElement.closest(".card") !== null;
      setIndex((i) => Math.max(0, Math.min(last, i + delta)));
    },
    [last],
  );

  // The old card becomes inert, so the focus moves to the new card. Otherwise the focus goes back to the page.
  useEffect(() => {
    if (!focusInCard.current) return;
    focusInCard.current = false;
    deckRef.current?.querySelector<HTMLElement>(".card.is-active")?.focus({ preventScroll: true });
  }, [index]);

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
    const target = e.target as HTMLElement;
    const onControl = target.closest(SWIPE_THROUGH) !== null;
    if (e.button !== 0 || (!onControl && target.closest("button, a"))) return;
    start.current = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId, moving: false, onControl };
    // On a control, the capture starts with the drag. A tap then stays on the control, so the control gets its click.
    if (!onControl) e.currentTarget.setPointerCapture(e.pointerId);
  }

  function onPointerMove(e: PointerEvent<HTMLDivElement>) {
    const s = start.current;
    if (!s || s.id !== e.pointerId) return;
    const dx = e.clientX - s.x;
    // Ignore mostly vertical movement, so that a tall card can still scroll.
    if (!s.moving) {
      if (Math.abs(dx) < 8) return;
      s.moving = true;
      if (s.onControl) e.currentTarget.setPointerCapture(e.pointerId);
      deckRef.current?.classList.add("is-dragging");
      setDragging(true);
    }
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      const card = deckRef.current?.querySelector<HTMLElement>(".card.is-active");
      if (card) card.style.transform = `translateX(${dx}px) rotate(${dx / 22}deg)`;
    });
  }

  /**
   * Ends a drag. When the card stays, it moves back to the center with the normal transition.
   * When the card changes, the render gives the card its new position, and the transition starts from the drag position.
   */
  function endDrag(cardStays: boolean) {
    cancelAnimationFrame(frame.current);
    const deck = deckRef.current;
    deck?.classList.remove("is-dragging");
    const card = deck?.querySelector<HTMLElement>(".card.is-active");
    if (card && cardStays) card.style.transform = "none";
    setDragging(false);
  }

  function onPointerUp(e: PointerEvent<HTMLDivElement>) {
    const s = start.current;
    start.current = null;
    if (!s || s.id !== e.pointerId) return;
    const dx = e.clientX - s.x;
    const speed = Math.abs(dx) / Math.max(1, performance.now() - s.t);
    const swipe = s.moving && (Math.abs(dx) > SWIPE_DISTANCE || speed > SWIPE_SPEED);
    const target = index + (dx < 0 ? 1 : -1);
    if (s.moving) endDrag(!swipe || target < 0 || target > last);
    if (Math.abs(dx) < 8 && Math.abs(e.clientY - s.y) < 8) {
      // A tap: the left third goes back, the rest goes forward. A tap on a control goes to the control.
      if (s.onControl || !tapEnabled()) return;
      const box = e.currentTarget.getBoundingClientRect();
      go(e.clientX - box.left < box.width / 3 ? -1 : 1);
      return;
    }
    if (swipe) go(dx < 0 ? 1 : -1);
  }

  return (
    <main className="screen deck-screen">
      <h1 className="visually-hidden">Your {props.year} in workout music</h1>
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
        ref={deckRef}
        className={`deck${dragging ? " is-dragging" : ""}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => {
          const moving = start.current?.moving;
          start.current = null;
          if (moving) endDrag(true);
        }}
        role="region"
        aria-roledescription="carousel"
        aria-label="Your year in workout music"
      >
        {cards.map((c, i) => {
          const offset = i - index;
          let transform: string;
          if (offset < 0) transform = "translateX(-125%) rotate(-10deg)";
          // The drag sets the transform of the active card directly. See onPointerMove.
          else if (offset === 0) transform = "none";
          // The CSS sets the distance that each card under the active card hangs below it.
          else if (offset === 1) transform = "translateY(var(--peek-1)) scale(0.955)";
          else transform = "translateY(var(--peek-2)) scale(0.92)";
          return (
            <section
              key={c.id}
              className={`card${offset === 0 ? " is-active" : ""}`}
              style={{ transform, zIndex: cards.length - i, "--ground": c.ground, background: c.ground, color: c.ink, visibility: offset > 2 ? "hidden" : undefined } as CSSProperties}
              aria-roledescription="slide"
              aria-label={`${i + 1} of ${cards.length}: ${c.title}`}
              aria-hidden={offset !== 0}
              inert={offset !== 0}
              tabIndex={offset === 0 ? -1 : undefined}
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
      {sharing && (
        <ShareSheet stats={props.stats} workoutArtists={props.workoutArtists} records={props.records} year={props.year} onClose={() => onSharing(false)} />
      )}
    </main>
  );
}
