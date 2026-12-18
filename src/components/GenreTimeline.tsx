// The genre trend as a top-down timeline. Each month is one row: a bar loaded with one segment for each genre.
import { useState, type CSSProperties } from "react";
import type { GenreTrendPoint, GenreTrendResponse } from "../api";
import { plateFor } from "../plates";
import { dayFormat, longPointLabel } from "../trend-format";

const monthFormat = new Intl.DateTimeFormat(undefined, { month: "short", timeZone: "UTC" });

/** The short label of one point: the month for monthly points, else the first day of the week. */
function pointLabel(point: GenreTrendPoint, bucket: GenreTrendResponse["bucket"]) {
  return bucket === "month" ? monthFormat.format(point.start * 1000) : dayFormat.format(point.start * 1000);
}


/** The segments of one point: the series in order, then one segment for other and unknown genres. */
function segments(point: GenreTrendPoint, genres: readonly string[]) {
  const list = genres.map((name, i) => ({ key: name, name, plays: point.counts[i] ?? 0, rank: i as number | null }));
  list.push({ key: "__other", name: "Other", plays: point.other + point.unknown, rank: null });
  return list.filter((s) => s.plays > 0);
}

function detailText(point: GenreTrendPoint, genres: readonly string[], bucket: GenreTrendResponse["bucket"]) {
  const when = longPointLabel(point, bucket);
  if (point.total === 0) return `${when}: no music during workouts.`;
  const parts = segments(point, genres).map((s) => `${s.name} ${s.plays}`);
  return `${when}: ${point.total.toLocaleString()} songs. ${parts.join(" · ")}`;
}

export default function GenreTimeline({ trend }: { trend: GenreTrendResponse }) {
  const { genres, points, bucket } = trend;
  const max = Math.max(1, ...points.map((p) => p.total));
  // Show the details of the most recent point with plays at the start.
  const lastWithPlays = points.reduce((found, p, i) => (p.total > 0 ? i : found), -1);
  const [selected, setSelected] = useState(lastWithPlays);
  const current = selected >= 0 ? points[selected] : null;

  return (
    <div className="timeline">
      <ul className="timeline__legend" aria-label="Genres">
        {genres.map((g, i) => (
          <li key={g}>
            <span className="legend__chip" style={{ background: plateFor(i).color }} aria-hidden="true" />
            {g}
          </li>
        ))}
        <li>
          <span className="legend__chip legend__chip--other" aria-hidden="true" />
          Other
        </li>
      </ul>

      <ol className="timeline__rows" aria-hidden="true">
        {points.map((p, i) => (
          <li key={p.start}>
            <button
              type="button"
              tabIndex={-1}
              className={`timeline__row${i === selected ? " is-selected" : ""}`}
              onClick={() => setSelected(i)}
            >
              <span className="timeline__label">{pointLabel(p, bucket)}</span>
              <span className="timeline__track">
                {segments(p, genres).map((s) => (
                  <span
                    key={s.key}
                    className={`timeline__seg${s.rank === null ? " timeline__seg--other" : ""}`}
                    style={
                      {
                        width: `${(s.plays / max) * 100}%`,
                        background: s.rank === null ? undefined : plateFor(s.rank).color,
                      } as CSSProperties
                    }
                  />
                ))}
              </span>
              <span className="timeline__total num">{p.total > 0 ? p.total.toLocaleString() : "–"}</span>
            </button>
          </li>
        ))}
      </ol>

      <p className="timeline__detail" aria-live="polite">
        {current ? detailText(current, genres, bucket) : "No music during workouts yet."}
      </p>

      <table className="visually-hidden">
        <caption>Plays of each genre, {bucket === "month" ? "by month" : "by week"}</caption>
        <thead>
          <tr>
            <th scope="col">{bucket === "month" ? "Month" : "Week"}</th>
            {genres.map((g) => (
              <th key={g} scope="col">
                {g}
              </th>
            ))}
            <th scope="col">Other</th>
            <th scope="col">Total</th>
          </tr>
        </thead>
        <tbody>
          {points.map((p) => (
            <tr key={p.start}>
              <th scope="row">{longPointLabel(p, bucket)}</th>
              {genres.map((g, i) => (
                <td key={g}>{p.counts[i] ?? 0}</td>
              ))}
              <td>{p.other + p.unknown}</td>
              <td>{p.total}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
