// The workout screen: the user picks a workout and a palette, then saves the square images that the Worker renders.
// The user adds the images to the workout in Hevy.
import { useEffect, useMemo, useRef, useState } from "react";
import { shownWorkout } from "../route";
import { addSessionImageToHevy, ApiRequestError, getSessionDetail, getSessionHevyState, getSessionImage, type SessionCard, type SessionLayout, type SessionDetail, type SessionsResponse, type SessionSummary } from "../api";
import PaletteField from "../components/PaletteField";
import PlateStack from "../components/PlateStack";
import { savedLayout, savedPalette, saveLayout, savePalette } from "../palette-storage";
import type { SharePalette } from "../../worker/share/palettes";

interface SessionProps {
  data: SessionsResponse;
  /** True after a request for older workouts that found no more workouts. */
  noOlder: boolean;
  /** The ID of the workout to show, or null for the most recent workout with music. The app keeps it during a sync. */
  selectedId: string | null;
  onSelect: (id: string) => void;
  /** A problem of the last sync, or null. */
  error: string | null;
  /** A message about the last sync that is not a problem, or null. */
  notice: string | null;
  /** Gets one image. The default gets it from the Worker. The design preview gives sample images. */
  loadImage?: typeof getSessionImage;
  /** Gets the text of one workout. The default gets it from the Worker. */
  loadDetail?: typeof getSessionDetail;
  /** Adds one image to the workout in Hevy. The default asks the Worker. */
  addToHevy?: typeof addSessionImageToHevy;
  loadHevyState?: typeof getSessionHevyState;
  /** Gets the most recent workouts and their music again. */
  onRefresh: () => void;
  /** Gets the workouts before the oldest workout in the list. */
  onLoadOlder: () => void;
  onHome: () => void;
}

const CARD_NAME: Record<SessionCard, string> = {
  session: "Genres",
  lineup: "Lineup",
  setlist: "Setlist",
  repeat: "On repeat",
  covers: "Covers",
};

/** The description of each image before the data of the workout arrives. */
const CARD_ALT: Record<SessionCard, string> = {
  session: "The genres of the workout as a stack of plates, with the top genre and the number of songs and artists",
  lineup: "The artists of the workout, as a poster",
  setlist: "The songs of the workout, in play order",
  repeat: "The song with the most plays in the workout",
  covers: "The album art of the workout, as a wall of covers",
};

/** The day of a workout for its tile, for example "Tue · Dec 22". */
function tileDate(w: SessionSummary): string {
  const date = new Date(w.startTime * 1000);
  return `${date.toLocaleDateString("en-US", { weekday: "short" })} · ${date.toLocaleDateString("en-US", { month: "short", day: "numeric" })}`;
}

/** The time before the images of a new selection load. A fast move through the tiles does not start renders in the Worker. */
const SETTLE_MS = 250;

/** An image loads when it is this near to the visible part of the screen. */
const NEAR_VIEW = "50% 0px";

const monthKey = (w: SessionSummary) => {
  const date = new Date(w.startTime * 1000);
  return `${date.getFullYear()}-${date.getMonth()}`;
};
const monthName = (w: SessionSummary) => new Date(w.startTime * 1000).toLocaleDateString("en-US", { month: "short" });

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const fileName = (w: SessionSummary, card: SessionCard) =>
  `heavy-rotation-${w.title}-${new Date(w.startTime * 1000).toISOString().slice(0, 10)}-${card}.png`.toLowerCase().replace(/[^a-z0-9.-]+/g, "-");

const count = (n: number, word: string) => `${n.toLocaleString("en-US")} ${word}${n === 1 ? "" : "s"}`;
const songsText = (w: SessionSummary) => (w.plays === 0 ? "No songs" : count(w.plays, "song"));

/** The description of an image from the data of the workout. Without the data, the description names only the kind of image. */
function altText(card: SessionCard, w: SessionSummary, detail: SessionDetail | null): string {
  if (!detail) return CARD_ALT[card];
  switch (card) {
    case "session":
      return [`The genres of this workout: ${count(w.plays, "song")} by ${count(detail.artistCount, "artist")}`, detail.topGenre ? `Top genre: ${detail.topGenre}` : null]
        .filter(Boolean)
        .join(". ");
    case "lineup":
      return `The artists of this workout: ${detail.artists.join(", ")}`;
    case "setlist":
      return `The songs of this workout, in play order: ${detail.songs.join("; ")}`;
    case "repeat":
      return detail.repeat ? `The most repeated song: ${detail.repeat.name} by ${detail.repeat.artist}, ${count(detail.repeat.plays, "play")}` : CARD_ALT.repeat;
    case "covers":
      return CARD_ALT.covers;
  }
}

/** The layouts that the user can pick, with the text that tells what each layout is for. */
const LAYOUTS: { value: SessionLayout; label: string; hint: string }[] = [
  { value: "feed", label: "Feed", hint: "For your Hevy feed. The images show the workout title, the date, the minutes and your username." },
  {
    value: "share",
    label: "Sharing",
    hint: "For when you share the workout from Hevy. Hevy writes the duration, volume and records on the image, so the images keep that space clear.",
  },
];

type Image = { blob: Blob; url: string } | { error: string };

/** The state of one request to add an image to Hevy: in progress, done, or failed. */
type HevyState = { adding: true } | { done: true } | { error: string };

export default function Session(props: SessionProps) {
  const { data, noOlder, selectedId, onSelect, error, notice, onRefresh, onLoadOlder, onHome } = props;
  const { loadImage = getSessionImage, loadDetail = getSessionDetail, addToHevy = addSessionImageToHevy, loadHevyState = getSessionHevyState } = props;
  const { workouts } = data;
  const [palette, setPalette] = useState<SharePalette>(savedPalette);
  const [layout, setLayout] = useState<SessionLayout>(savedLayout);
  /** The palette and the layout together. An image is for one workout, one card, and one look. */
  const look = `${palette.id}:${layout}`;
  const [detail, setDetail] = useState<SessionDetail | null>(null);
  /** The loaded images of one workout and palette (`scope`). The images of a different scope are not kept. */
  const [loaded, setLoaded] = useState<{ scope: string; items: Record<string, Image> }>({ scope: "", items: {} });
  const [attempt, setAttempt] = useState(0);
  const [note, setNote] = useState<string | null>(null);
  /** The images that were near the visible part of the screen, as "workout|card". */
  const [seen, setSeen] = useState<ReadonlySet<string>>(new Set());
  /** The workout whose images all load, because the user asked to save all images. */
  const [loadAll, setLoadAll] = useState<string | null>(null);
  /** The requests to add an image to Hevy in this visit, as "workout|card". */
  const [hevy, setHevy] = useState<Record<string, HevyState>>({});
  /** The number of images and videos of a workout in Hevy that this visit learned, by workout ID. */
  const [hevyMedia, setHevyMedia] = useState<Record<string, number>>({});
  /** The cards from the app that a workout has in Hevy, as this visit learned from Hevy, by workout ID. */
  const [hevySent, setHevySent] = useState<Record<string, SessionCard[]>>({});
  /** The workouts that got an image in this visit. */
  const posted = useRef(new Set<string>());
  /** The image that asks the user to confirm the post to Hevy, as "workout|card|palette". */
  const [confirming, setConfirming] = useState<string | null>(null);
  /** The object URLs of the loaded images, to free them. */
  const urls = useRef(new Map<string, string>());
  /** The images that are loaded or in progress. An image loads one time for each workout and palette. */
  const requested = useRef(new Set<string>());
  const strip = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLOListElement>(null);

  const workout = shownWorkout(workouts, selectedId);
  // An empty list of workouts gives no cards.
  const cards = useMemo(() => workout?.cards ?? [], [workout]);
  const keyOf = (card: SessionCard) => `${workout?.id}|${card}|${look}`;
  const cardKey = (card: SessionCard) => `${workout?.id}|${card}`;
  const shownId = workout?.id;
  const scope = `${shownId}|${look}`;
  const images = loaded.scope === scope ? loaded.items : {};
  /** Adds one image to the images of its scope. */
  const putImage = (to: string, key: string, image: Image) =>
    setLoaded((all) => ({ scope: to, items: all.scope === to ? { ...all.items, [key]: image } : { [key]: image } }));
  const wantsAll = loadAll === shownId;

  // An image loads when it comes near the visible part of the screen. Thus, the Worker does not render an image that the user does not look at.
  useEffect(() => {
    const items = [...(list.current?.querySelectorAll<HTMLElement>("[data-card]") ?? [])];
    if (!shownId || items.length === 0) return;
    const mark = (found: HTMLElement[]) =>
      setSeen((all) => {
        const next = new Set(all);
        for (const item of found) next.add(`${shownId}|${item.dataset.card}`);
        return next.size === all.size ? all : next;
      });
    if (typeof IntersectionObserver === "undefined") return mark(items);
    const observer = new IntersectionObserver(
      (entries) => mark(entries.filter((e) => e.isIntersecting).map((e) => e.target as HTMLElement)),
      { rootMargin: NEAR_VIEW },
    );
    items.forEach((item) => observer.observe(item));
    return () => observer.disconnect();
  }, [shownId, cards]);

  useEffect(() => {
    if (!workout) return;
    const controller = new AbortController();
    const load = (card: SessionCard) => {
      const key = `${workout.id}|${card}|${look}`;
      if (requested.current.has(key)) return;
      requested.current.add(key);
      loadImage(workout.id, card, palette.id, layout, controller.signal).then(
        (blob) => {
          const url = URL.createObjectURL(blob);
          urls.current.set(key, url);
          putImage(`${workout.id}|${look}`, key, { blob, url });
        },
        (err: unknown) => {
          requested.current.delete(key);
          if (controller.signal.aborted) return;
          putImage(`${workout.id}|${look}`, key, { error: err instanceof Error ? err.message : "The image did not load." });
        },
      );
    };
    const wanted = cards.filter((card) => wantsAll || seen.has(`${workout.id}|${card}`));
    const timer = setTimeout(() => wanted.forEach(load), SETTLE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [workout, cards, look, palette.id, layout, attempt, loadImage, seen, wantsAll]);

  // The screen keeps only the images of the shown workout and palette. The browser cache has the other images for a short time.
  useEffect(() => {
    const keep = (key: string) => key.startsWith(`${shownId}|`) && key.endsWith(`|${look}`);
    for (const [key, url] of urls.current) {
      if (keep(key)) continue;
      URL.revokeObjectURL(url);
      urls.current.delete(key);
      requested.current.delete(key);
    }
  }, [shownId, look]);

  // The text of the workout, for the descriptions of the images.
  const workoutKey = workout && workout.cards.length > 0 ? workout.id : null;
  useEffect(() => {
    if (!workoutKey) return;
    const controller = new AbortController();
    loadDetail(workoutKey, controller.signal).then(setDetail, () => {});
    return () => controller.abort();
  }, [workoutKey, loadDetail]);
  const described = detail && detail.id === workout?.id ? detail : null;

  // The user can remove an image in Hevy. Thus the screen asks Hevy for the number of images of a workout that has images:
  // when the user selects the workout, and when the user comes back to the page.
  const hasMedia = workout?.hevyMedia !== 0;
  useEffect(() => {
    if (!workoutKey) return;
    const id = workoutKey;
    const controller = new AbortController();
    const check = () => {
      if (document.visibilityState !== "visible" || !(hasMedia || posted.current.has(id))) return;
      loadHevyState(id, controller.signal).then(
        (state) => {
          setHevyMedia((all) => ({ ...all, [id]: state.media }));
          setHevySent((all) => ({ ...all, [id]: state.sent }));
          // A workout with no images in Hevy does not have the images that this visit added.
          if (state.media === 0) setHevy((all) => Object.fromEntries(Object.entries(all).filter(([key, value]) => !(key.startsWith(`${id}|`) && "done" in value))));
        },
        () => {},
      );
    };
    check();
    document.addEventListener("visibilitychange", check);
    return () => {
      controller.abort();
      document.removeEventListener("visibilitychange", check);
    };
  }, [workoutKey, hasMedia, loadHevyState]);

  useEffect(() => {
    const all = urls.current;
    return () => all.forEach((url) => URL.revokeObjectURL(url));
  }, []);

  // The strip keeps the tile of the shown workout in view.
  useEffect(() => {
    strip.current?.querySelector("input:checked")?.closest("label")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [shownId]);

  /** The first workout of each month in the list, for the month buttons. */
  const months = useMemo(() => {
    const first = new Map<string, SessionSummary>();
    for (const w of workouts) if (!first.has(monthKey(w))) first.set(monthKey(w), w);
    return [...first.values()];
  }, [workouts]);

  function showMonth(id: string) {
    const tile = strip.current?.querySelector<HTMLElement>(`[data-workout="${CSS.escape(id)}"]`);
    tile?.scrollIntoView({ block: "nearest", inline: "start", behavior: reducedMotion() ? "auto" : "smooth" });
  }

  function page(direction: 1 | -1) {
    const el = strip.current;
    el?.scrollBy({ left: direction * el.clientWidth * 0.8, behavior: reducedMotion() ? "auto" : "smooth" });
  }

  function pickPalette(next: SharePalette) {
    setPalette(next);
    setNote(null);
    savePalette(next);
  }

  function pickLayout(next: SessionLayout) {
    setLayout(next);
    setNote(null);
    setConfirming(null);
    saveLayout(next);
  }

  function retry(card: SessionCard) {
    requested.current.delete(keyOf(card));
    setLoaded((all) => {
      const { [keyOf(card)]: _failed, ...items } = all.items;
      return { ...all, items };
    });
    setAttempt((a) => a + 1);
  }

  function download(card: SessionCard, image: { url: string }) {
    if (!workout) return;
    const link = document.createElement("a");
    link.href = image.url;
    link.download = fileName(workout, card);
    link.click();
  }

  /* ---------- Hevy ---------- */

  const media = workout ? (hevyMedia[workout.id] ?? workout.hevyMedia) : null;
  const maxMedia = workout?.hevyMaxMedia ?? 0;
  const hevyFull = media !== null && media >= maxMedia;
  const inHevy = (card: SessionCard) => !!workout && ((hevySent[workout.id] ?? workout.hevySent).includes(card) || "done" in (hevy[cardKey(card)] ?? {}));

  function closeConfirm(card: SessionCard) {
    setConfirming(null);
    // The focus goes back to the button that opened the question.
    requestAnimationFrame(() => document.getElementById(`hevy-${card}`)?.focus());
  }

  function sendToHevy(card: SessionCard) {
    if (!workout) return;
    const id = workout.id;
    const key = cardKey(card);
    closeConfirm(card);
    posted.current.add(id);
    setHevy((all) => ({ ...all, [key]: { adding: true } }));
    addToHevy(id, card, palette.id, layout).then(
      (result) => {
        setHevy((all) => ({ ...all, [key]: { done: true } }));
        setHevyMedia((all) => ({ ...all, [id]: result.media }));
      },
      (err: unknown) => {
        // Hevy answers 409 when the workout has no space.
        if (err instanceof ApiRequestError && err.status === 409) setHevyMedia((all) => ({ ...all, [id]: maxMedia }));
        setHevy((all) => ({ ...all, [key]: { error: err instanceof Error ? err.message : "Hevy did not get the image." } }));
      },
    );
  }

  /* ---------- Save all ---------- */

  const ready = cards.flatMap((card) => {
    const image = images[keyOf(card)];
    return image && "blob" in image ? [{ card, image }] : [];
  });
  const settled = cards.length > 0 && cards.every((card) => images[keyOf(card)]);

  async function saveAll() {
    if (!workout || ready.length === 0) return;
    const files = ready.map(({ card, image }) => new File([image.blob], fileName(workout, card), { type: "image/png" }));
    setLoadAll(null);
    // On a phone, the share sheet can save all images to the photo library in one step.
    if (navigator.canShare?.({ files })) {
      try {
        await navigator.share({ files });
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
      }
    }
    for (const { card, image } of ready) {
      download(card, image);
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    setNote(`${ready.length} images saved.`);
  }

  // The first selection of "Save all" loads the images that are not loaded. The browser opens the share sheet only a short
  // time after a tap, and the images can take longer. Thus, the user selects the button again when the images are ready.
  function saveAllClick() {
    if (!workout) return;
    if (settled) return void saveAll();
    setLoadAll(workout.id);
    setNote(null);
  }
  const waitsForAll = wantsAll && !settled;

  const loading = cards.some((card) => (wantsAll || seen.has(cardKey(card))) && !images[keyOf(card)]);

  return (
    <main className="screen session">
      <header className="session__head">
        <h1 className="display display--small">{workout?.title || "Workouts"}</h1>
        <button type="button" className="text-button" onClick={onHome}>
          Home
        </button>
      </header>

      {workouts.length === 0 ? (
        <p className="session__empty">Hevy has no workouts for you this year.</p>
      ) : (
        <>
          <div className="session__pick">
            <fieldset className="workout-field">
              <legend className="field-label">Workout</legend>
              {(months.length > 1 || workouts.length > 3) && (
                <div className="workout-jump">
                  {months.length > 1 && (
                    <div className="workout-jump__months" role="group" aria-label="Show a month">
                      {months.map((w) => (
                        <button key={monthKey(w)} type="button" className="text-button" onClick={() => showMonth(w.id)}>
                          {monthName(w)}
                        </button>
                      ))}
                    </div>
                  )}
                  <div className="workout-jump__page">
                    <button type="button" className="text-button" onClick={() => page(-1)}>
                      Newer
                    </button>
                    <button type="button" className="text-button" onClick={() => page(1)}>
                      Older
                    </button>
                  </div>
                </div>
              )}
              <div className="workout-strip" ref={strip}>
                {workouts.map((w) => (
                  <label key={w.id} className="workout-tile" data-workout={w.id}>
                    {/* A workout with no songs has no images. Its tile takes the focus, so that each user learns of it, but it is not a choice. */}
                    <input
                      type="radio"
                      name="session-workout"
                      className="visually-hidden"
                      checked={w.id === workout?.id}
                      aria-disabled={w.plays === 0 || undefined}
                      onChange={() => {
                        if (w.plays === 0) return;
                        onSelect(w.id);
                        setNote(null);
                      }}
                    />
                    <span className="workout-tile__date">{tileDate(w)}</span>
                    <span className="workout-tile__title">{w.title || "Workout"}</span>
                    <span className="workout-tile__songs num">{songsText(w)}</span>
                  </label>
                ))}
                {data.canLoadOlder && !noOlder && (
                  <button type="button" className="workout-tile workout-tile--more" onClick={onLoadOlder}>
                    Load older workouts
                  </button>
                )}
              </div>
            </fieldset>
            {cards.length > 0 && workouts[0].plays === 0 && (
              <p className="status-line status-line--wait">
                Last.fm has no songs for your most recent workout. Songs can reach Last.fm late. Refresh in a few minutes.
              </p>
            )}
            <div className="session__links">
              <button type="button" className="text-button" onClick={onRefresh}>
                Refresh
              </button>
            </div>
            {error && (
              <p className="status-line status-line--error" role="alert">
                {error}
              </p>
            )}
            {notice && (
              <p className="status-line status-line--wait" role="status">
                {notice}
              </p>
            )}
          </div>

          {cards.length === 0 ? (
            <p className="session__empty">Last.fm has no songs for this workout. Songs can reach Last.fm late. Refresh in a few minutes.</p>
          ) : (
            <>
              <PaletteField value={palette} onChange={pickPalette} />

              <fieldset className="share-field">
                <legend className="field-label">Optimize for</legend>
                <div className="share-sizes">
                  {LAYOUTS.map(({ value, label }) => (
                    <label key={value} className="share-chip">
                      <input type="radio" name="session-layout" checked={layout === value} onChange={() => pickLayout(value)} aria-describedby="session-layout-hint" />
                      <span>{label}</span>
                    </label>
                  ))}
                </div>
                <p className="session__hint" id="session-layout-hint">
                  {LAYOUTS.find((l) => l.value === layout)?.hint}
                </p>
              </fieldset>

              {/* A screen reader hears when the images of the workout are ready. */}
              <p className="visually-hidden" role="status">
                {loading ? "The images are loading." : ready.length === cards.length ? `${cards.length} images are ready.` : ""}
              </p>

              {hevyFull && (
                <p className="status-line status-line--wait">
                  This workout has {maxMedia} images and videos in Hevy, the maximum. To add an image, remove one in Hevy, then refresh.
                </p>
              )}

              <ol className="session__cards" aria-label="Images of this workout" ref={list}>
                {cards.map((card) => {
                  const image = images[keyOf(card)];
                  const shown = !!image && "url" in image;
                  const sent = hevy[cardKey(card)];
                  const adding = !!sent && "adding" in sent;
                  const there = inHevy(card);
                  return (
                    <li key={card} className="session-card" data-card={card}>
                      <div className="session-card__frame" style={{ background: palette.ground }} aria-busy={!image}>
                        {image && "url" in image && <img src={image.url} alt={`${workout ? altText(card, workout, described) : ""}. ${palette.name} colors.`} />}
                        {!image && <PlateStack count={3} motion="loop" className="share-preview__wait" label="The image is loading" />}
                        {image && "error" in image && (
                          <div className="share-preview__error" style={{ color: palette.ink }}>
                            <p>{image.error}</p>
                            <button type="button" className="text-button" onClick={() => retry(card)}>
                              Try again
                            </button>
                          </div>
                        )}
                      </div>
                      {confirming === keyOf(card) ? (
                        <div className="session-card__bar session-card__bar--ask" role="group" aria-label={`Post the ${CARD_NAME[card]} image to Hevy`}>
                          <span className="session-card__ask">{there ? "Hevy has this image. Post it again?" : "Post this image to your Hevy workout?"}</span>
                          <button type="button" className="text-button" autoFocus onClick={() => sendToHevy(card)}>
                            Post
                          </button>
                          <button type="button" className="text-button" onClick={() => closeConfirm(card)}>
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <div className="session-card__bar">
                          <span className="session-card__name">{CARD_NAME[card]}</span>
                          <button
                            type="button"
                            id={`hevy-${card}`}
                            className="text-button"
                            disabled={!shown || adding || hevyFull}
                            onClick={() => setConfirming(keyOf(card))}
                          >
                            {adding ? "Adding…" : there ? "Add again" : "Add to Hevy"}
                          </button>
                          <button type="button" className="text-button" disabled={!shown} onClick={() => image && "url" in image && download(card, image)}>
                            Save
                          </button>
                        </div>
                      )}
                      {/* The line is always in the page, so that a screen reader tells its new text. */}
                      <p className="status-line status-line--wait session-card__status" role="status">
                        {there && !adding && (hevyFull ? "In Hevy. The workout is full." : media === null ? "In Hevy." : `In Hevy. The workout has space for ${maxMedia - media} more.`)}
                      </p>
                      {sent && "error" in sent && (
                        <p className="status-line status-line--error" role="alert">
                          {sent.error}
                        </p>
                      )}
                    </li>
                  );
                })}
              </ol>

              <div className="share-actions">
                <div className="share-actions__bar session__bar">
                  <button type="button" className="bar-button" onClick={saveAllClick} disabled={waitsForAll}>
                    {waitsForAll ? "Loading images…" : `Save all ${cards.length} images`}
                  </button>
                  <p className="share-note" role="status">
                    {note ?? (wantsAll && settled && ready.length > 0 ? "The images are ready. Select Save all." : null)}
                  </p>
                </div>
              </div>
            </>
          )}
        </>
      )}
    </main>
  );
}
