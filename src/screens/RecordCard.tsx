// The body of a PR card in the deck. One PR is the hero, and the user can choose another PR to show as the hero.
import { useState } from "react";
import type { PersonalRecord, RecordKind } from "../api";
import FitName from "../components/FitName";
import PlateStack from "../components/PlateStack";
import { plateFor } from "../plates";
import { formatLb, gainLb, RECORD_TITLE, recordDate, recordLb, setText, shortExercise, songText } from "../../worker/share/record-format";

/** Joins a number and its unit with a no-break space, so that a line break does not separate them. */
const keepUnits = (text: string) => text.replace(/ (lb|×)/g, "\u00a0$1");

/** The gain of a PR: an up arrow and the gain in lb. */
function Gain({ r }: { r: PersonalRecord }) {
  return (
    <span className="pr-gain">
      <svg className="pr-gain__arrow" viewBox="0 0 10 12" aria-hidden="true">
        <path d="M5 0 10 6.2H6.6V12H3.4V6.2H0z" fill="currentColor" />
      </svg>
      <span className="visually-hidden">Up </span>
      {keepUnits(formatLb(gainLb(r)))}
    </span>
  );
}

function MiniPlate({ rank }: { rank: number }) {
  const plate = plateFor(rank);
  return (
    <span className="mini-plate" style={{ background: plate.color, color: plate.ink }} aria-hidden="true">
      {plate.kg}
    </span>
  );
}

/**
 * The record has the plate of the rank of the hero and the album art of its song.
 * Under the record are the PR value and a caption with the lift, the gain and the date, and the song.
 * A volume PR also shows its set.
 * When the card has more than one PR, a tab for each PR is under the caption. A tap on a tab makes that PR the hero.
 */
export default function RecordCard({ kind, items }: { kind: RecordKind; items: PersonalRecord[] }) {
  const [hero, setHero] = useState(0);
  /** The text that a screen reader announces when the hero changes. It is empty until the user chooses a PR. */
  const [news, setNews] = useState("");

  const index = Math.min(hero, items.length - 1);
  const r = items[index];
  const name = RECORD_TITLE[kind];
  const value = formatLb(recordLb(r));
  const lift = shortExercise(r.exercise);

  function show(i: number) {
    if (i === index) return;
    const p = items[i];
    setHero(i);
    setNews(`${name} PR ${i + 1} of ${items.length}: ${shortExercise(p.exercise)}, ${formatLb(recordLb(p))}`);
  }

  return (
    <div className="card-body card-body--fit pr-card">
      <div className="card-stack-fit">
        {/* The key gives each PR a new record, so that the drop motion plays again when the hero changes. */}
        <PlateStack
          key={index}
          count={1}
          first={index}
          motion="drop"
          className="card-stack card-stack--record"
          rimText={`New ${name} · ${lift} · ${value} · `.toUpperCase()}
          hub={r.imageUrl ? <img className="hub-art" src={r.imageUrl} alt="" /> : undefined}
        />
      </div>
      <div key={index} className={`pr-hero${news ? " is-new" : ""}`}>
        <FitName name={keepUnits(value)} className="display display--name" />
        <div className="pr-caption">
          <p className="pr-caption__lift">{lift}</p>
          <p className="pr-caption__meta">
            <Gain r={r} />
            {r.kind === "volume" && <span>{keepUnits(`Set ${setText(r)}`)}</span>}
            <span className="pr-caption__date">{recordDate(r)}</span>
          </p>
          <p className="pr-caption__song">{songText(r)}</p>
        </div>
      </div>
      <p className="visually-hidden" aria-live="polite">
        {news}
      </p>
      {items.length > 1 && (
        <div className="pr-tabs" role="group" aria-label={`${name} PRs`}>
          {items.map((p, i) => (
            <button key={p.exercise} type="button" className="pr-tab" aria-pressed={i === index} data-swipe-through onClick={() => show(i)}>
              <MiniPlate rank={i} />
              <span className="pr-tab__lift">{shortExercise(p.exercise)}</span>
              <span className="pr-tab__value num">{keepUnits(formatLb(recordLb(p)))}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
