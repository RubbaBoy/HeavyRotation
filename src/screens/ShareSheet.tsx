// The share screen: the user picks a card, a palette, and a size, then shares or saves the image that the Worker renders.
import { useEffect, useMemo, useRef, useState } from "react";
import {
  getShareImage,
  type PersonalRecordsResponse,
  type ShareFormat,
  type StatsResponse,
  type WorkoutArtists,
} from "../api";
import PlateStack from "../components/PlateStack";
import SharePicker, { type Choice } from "./SharePicker";
import { DEFAULT_PALETTE, findPalette, SHARE_PALETTES, type SharePalette } from "../../worker/share/palettes";
import { formatLb, recordLb, RECORD_TITLE, shortExercise } from "../../worker/share/record-format";

interface ShareSheetProps {
  stats: StatsResponse;
  workoutArtists: WorkoutArtists[] | null;
  records: PersonalRecordsResponse | null;
  year: number;
  onClose: () => void;
}

/** The number of workout types that the user can share. */
const SHARE_WORKOUTS = 3;
const PALETTE_KEY = "heavyRotation.palette";

function choicesFor(stats: StatsResponse, workouts: WorkoutArtists[] | null, records: PersonalRecordsResponse | null, year: number): Choice[] {
  const list: Choice[] = [{ key: "year", card: "year", label: "My year", describe: `My ${year} of gym music` }];
  const genre = stats.topGenres[0];
  if (genre) list.push({ key: "genres", card: "genres", label: "Genres", describe: `My top gym genres, led by ${genre.name}` });
  const song = stats.topSongs[0];
  if (song) list.push({ key: "song", card: "song", label: "Top song", describe: `My top gym song, ${song.name} by ${song.artist}` });
  const artist = stats.topArtists[0];
  if (artist) list.push({ key: "artist", card: "artist", label: "Top artist", describe: `My top gym artist, ${artist.name}` });
  (workouts ?? []).slice(0, SHARE_WORKOUTS).forEach((w, i) => {
    if (w.topArtists.length > 0) {
      list.push({ key: `workout-${i}`, card: "workout", label: w.title, describe: `My top artists for ${w.title}`, workout: i });
    }
  });
  for (const kind of ["heaviest", "volume"] as const) {
    const items = records?.[kind] ?? [];
    if (items.length === 0) continue;
    const title = RECORD_TITLE[kind];
    list.push({ key: `records-${kind}`, card: "records", label: `${title} PRs`, describe: `My ${title.toLowerCase()} PRs of ${year}`, kind });
    items.forEach((r, i) => {
      const value = formatLb(recordLb(r));
      list.push({
        key: `record-${kind}-${i}`,
        card: "record",
       
        label: `${value} ${shortExercise(r.exercise)}`,
        value,
        lift: shortExercise(r.exercise),
        describe: `My ${kind === "heaviest" ? "heaviest" : "highest set volume"} ${r.exercise} PR, ${value}`,
        kind,
        pr: i,
      });
    });
  }
  return list;
}

function savedPalette(): SharePalette {
  try {
    return findPalette(localStorage.getItem(PALETTE_KEY) ?? "") ?? DEFAULT_PALETTE;
  } catch {
    return DEFAULT_PALETTE;
  }
}

type Result = { key: string; blob: Blob; url: string } | { key: string; error: string };

const fileName = (choice: Choice, format: ShareFormat) =>
  `heavy-rotation-${choice.key}-${format}.png`.toLowerCase().replace(/[^a-z0-9.-]+/g, "-");

export default function ShareSheet({ stats, workoutArtists, records, year, onClose }: ShareSheetProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const choices = useMemo(() => choicesFor(stats, workoutArtists, records, year), [stats, workoutArtists, records, year]);
  const [choiceKey, setChoiceKey] = useState(choices[0].key);
  const [palette, setPalette] = useState(savedPalette);
  const [format, setFormat] = useState<ShareFormat>("story");
  const [result, setResult] = useState<Result | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [note, setNote] = useState<string | null>(null);

  const choice = choices.find((c) => c.key === choiceKey) ?? choices[0];
  const key = `${choice.key}|${palette.id}|${format}|${attempt}`;
  const current = result?.key === key ? result : null;

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    getShareImage({ card: choice.card, format, palette: palette.id, workout: choice.workout, kind: choice.kind, pr: choice.pr }, controller.signal).then(
      (blob) => setResult({ key, blob, url: URL.createObjectURL(blob) }),
      (err: unknown) => {
        if (controller.signal.aborted) return;
        setResult({ key, error: err instanceof Error ? err.message : "The image did not load." });
      },
    );
    return () => controller.abort();
  }, [choice.card, choice.workout, choice.kind, choice.pr, format, palette.id, key]);

  // Free the previous image when a new one arrives.
  useEffect(() => {
    if (!result || !("url" in result)) return;
    return () => URL.revokeObjectURL(result.url);
  }, [result]);

  function pickPalette(next: SharePalette) {
    setPalette(next);
    setNote(null);
    try {
      localStorage.setItem(PALETTE_KEY, next.id);
    } catch {
      // The choice is only for this visit when storage is not available.
    }
  }

  function save() {
    if (!current || !("blob" in current)) return;
    const link = document.createElement("a");
    link.href = current.url;
    link.download = fileName(choice, format);
    link.click();
    setNote("Image saved.");
  }

  async function share() {
    if (!current || !("blob" in current)) return;
    const file = new File([current.blob], fileName(choice, format), { type: "image/png" });
    if (!navigator.canShare?.({ files: [file] })) {
      save();
      return;
    }
    try {
      await navigator.share({ files: [file], title: `Heavy Rotation ${year}` });
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      save();
    }
  }

  const ready = current && "blob" in current ? current : null;

  return (
    <dialog ref={dialog} className="share-sheet" aria-labelledby="share-title" onClose={onClose}>
      <div className="share-sheet__inner">
        <div className="share-sheet__head">
          <h2 id="share-title" className="display display--small">
            Share
          </h2>
          <button type="button" className="text-button" onClick={() => dialog.current?.close()}>
            Close
          </button>
        </div>

        <div className={`share-preview share-preview--${format}`} style={{ background: palette.ground }} aria-busy={!current}>
          {ready && <img src={ready.url} alt={`${choice.describe}, in the ${palette.name} colors.`} />}
          {!current && <PlateStack count={3} motion="loop" className="share-preview__wait" label="The image is loading" />}
          {current && "error" in current && (
            <div className="share-preview__error" style={{ color: palette.ink }}>
              <p>{current.error}</p>
              <button type="button" className="text-button" onClick={() => setAttempt((a) => a + 1)}>
                Try again
              </button>
            </div>
          )}
        </div>

        <div className="share-controls">
          <SharePicker choices={choices} value={choice} onChange={setChoiceKey} />

          <fieldset className="share-field">
            <legend className="field-label">Colors</legend>
            <div className="share-swatches">
              {SHARE_PALETTES.map((p) => (
                <label key={p.id} className="share-swatch">
                  <input type="radio" name="share-palette" checked={p.id === palette.id} onChange={() => pickPalette(p)} />
                  <svg viewBox="0 0 48 48" aria-hidden="true" className="share-swatch__tile">
                    <rect width="48" height="48" rx="6" fill={p.ground} />
                    {p.plates.slice(0, 3).map((plate, i) => (
                      <circle key={i} cx="24" cy="24" r={17 - i * 5} fill={plate.color} stroke="rgb(0 0 0 / 0.28)" strokeWidth="1" />
                    ))}
                    <circle cx="24" cy="24" r="4" fill={p.hub} stroke="rgb(0 0 0 / 0.28)" strokeWidth="1" />
                  </svg>
                  <span className="share-swatch__name">{p.name}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset className="share-field">
            <legend className="field-label">Size</legend>
            <div className="share-sizes">
              {(
                [
                  ["story", "Story 9:16"],
                  ["square", "Square 1:1"],
                ] as const
              ).map(([value, label]) => (
                <label key={value} className="share-chip">
                  <input type="radio" name="share-format" checked={format === value} onChange={() => setFormat(value)} />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <div className="share-actions">
            <div className="share-actions__bar">
              <button type="button" className="bar-button" onClick={share} disabled={!ready}>
                Share image
              </button>
              <button type="button" className="text-button" onClick={save} disabled={!ready}>
                Save image
              </button>
              <p className="share-note" role="status">
                {note}
              </p>
            </div>
          </div>
        </div>
      </div>
    </dialog>
  );
}
