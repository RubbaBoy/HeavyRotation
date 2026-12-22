// The layouts of the share images. Each card has a story layout (1080 × 1920) and a square layout (1080 × 1080).
// The text is in the first person, because the user posts the image.

import type { PersonalRecord, RankedItem, RecordKind, StatsResponse, WorkoutArtists } from "../types";
import { clip, fitLines, h, plural, formatCount, type Child, type Node } from "./nodes";
import type { SharePalette } from "./palettes";
import { display, footer, header, loadedBar, miniPlate, plateStack, runnerList, text, upArrow, type Hub } from "./parts";

import { SITE_HOST, type ShareCard, type ShareFormat } from "./options";
import { formatLb, gainLb, RECORD_TITLE, recordDate, recordLb, setText, shortExercise, songText } from "./record-format";

export const SIZE: Record<ShareFormat, { width: number; height: number }> = {
  story: { width: 1080, height: 1920 },
  square: { width: 1080, height: 1080 },
};

export interface ShareData {
  year: number;
  /** The Hevy username, or null. */
  user: string | null;
  stats: StatsResponse;
  /** The workout type of the workout card, or null for the other cards. */
  workout: WorkoutArtists | null;
  /** The album art as a data URL, or null: for the song card, the art of the top song; for the record card, the art of the PR song. */
  songArt: string | null;
  /** The PRs of the records card, or the one PR of the record card. Null for the other cards. */
  records: PersonalRecord[] | null;
  /** The kind of PR of the record and records cards. */
  recordKind: RecordKind;
  /** The IANA time zone of the dates. */
  timeZone: string;
}

interface Frame {
  format: ShareFormat;
  palette: SharePalette;
  data: ShareData;
  /** The width inside the margins. */
  inner: number;
  pad: number;
}

/**
 * The margins of each format. Instagram and TikTok draw their controls over the top and the bottom of a story.
 * Thus, the story keeps its content about 260px away from those edges.
 */
const MARGIN: Record<ShareFormat, { x: number; y: number }> = {
  story: { x: 88, y: 260 },
  square: { x: 72, y: 72 },
};

/** Returns null when the data has nothing to show on the card. */
export function buildCard(card: ShareCard, format: ShareFormat, palette: SharePalette, data: ShareData): Node | null {
  const { width, height } = SIZE[format];
  const margin = MARGIN[format];
  const frame: Frame = { format, palette, data, inner: width - margin.x * 2, pad: margin.x };
  const body = BUILDERS[card](frame);
  if (!body) return null;
  const lineSize = format === "story" ? 30 : 26;
  // Satori adds padding outside the set size. Thus, an inner frame makes the margins.
  return h("div", { width, height, alignItems: "center", justifyContent: "center", backgroundColor: palette.ground, color: palette.ink }, [
    h("div", { width: frame.inner, height: height - margin.y * 2, flexDirection: "column", justifyContent: "space-between" }, [
      header(`Heavy Rotation ${data.year}`, data.user ? `@${data.user}` : null, frame.inner, lineSize, palette),
      ...body,
      footer(SITE_HOST, frame.inner, lineSize, palette),
    ]),
  ]);
}

const BUILDERS: Record<ShareCard, (f: Frame) => Child[] | null> = { year, genres, song, artist, workout, record, records };

function stackRim(stats: StatsResponse) {
  const parts = [stats.topGenres[0]?.name, stats.topArtists[0]?.name, stats.topSongs[0]?.name].filter(Boolean);
  return `${parts.join(" · ")} · `.toUpperCase();
}

/** A label above a value: the summary rows and the numbers. */
function labeled(label: string, value: string, width: number, max: number, f: Frame): Node {
  const size = Math.min(max, fitLines(value.toUpperCase(), "display", width, max, max * 0.6).size);
  return h("div", { flexDirection: "column", gap: max * 0.12, width }, [
    text(label.toUpperCase(), "stamp", Math.max(22, max * 0.32), f.palette.soft, {}, 0.14),
    text(clip(value.toUpperCase(), "display", size, width), "display", size, f.palette.ink, { lineHeight: 0.9 }),
  ]);
}

function heading(value: string, width: number, max: number, min: number, f: Frame): Node {
  const fitted = fitLines(value.toUpperCase(), "display", width, max, min);
  return display(fitted.lines, fitted.size, f.palette.ink);
}

/* ---------- The whole year ---------- */

function year(f: Frame): Child[] | null {
  const { stats, year: y } = f.data;
  if (stats.totals.plays === 0) return null;
  const rows: [string, string | undefined][] = [
    ["Genre", stats.topGenres[0]?.name],
    ["Artist", stats.topArtists[0]?.name],
    ["Song", stats.topSongs[0]?.name],
  ];
  const hub: Hub = { kind: "count", value: formatCount(stats.totals.plays), label: "songs" };
  const count = Math.max(1, stats.topGenres.length);
  const numbers = (width: number, size: number) =>
    h("div", { gap: size * 0.6, width }, [
      labeled("Songs", formatCount(stats.totals.plays), (width - size * 0.6) / 2, size, f),
      labeled("Workouts", formatCount(stats.totals.workoutsWithMusic), (width - size * 0.6) / 2, size, f),
    ]);

  if (f.format === "story") {
    return [
      heading(`My ${y}, loaded`, f.inner, 160, 110, f),
      h("div", { justifyContent: "center", width: f.inner }, [plateStack({ size: 520, count, palette: f.palette, rimText: stackRim(stats), hub })]),
      h(
        "div",
        { flexDirection: "column", gap: 28, width: f.inner },
        rows.filter(([, v]) => v).map(([label, value]) => labeled(label, value as string, f.inner, 76, f)),
      ),
      numbers(f.inner, 72),
    ];
  }
  const side = f.inner - 500 - 56;
  return [
    heading(`My ${y}, loaded`, f.inner, 130, 90, f),
    h("div", { width: f.inner, gap: 56, alignItems: "center" }, [
      plateStack({ size: 500, count, palette: f.palette, rimText: stackRim(stats), hub }),
      h("div", { flexDirection: "column", gap: 26, width: side }, [
        ...rows.filter(([, v]) => v).map(([label, value]) => labeled(label, value as string, side, 52, f)),
        numbers(side, 48),
      ]),
    ]),
  ];
}

/* ---------- Top genres ---------- */

function genreLegend(items: RankedItem[], width: number, size: number, f: Frame): Node {
  const top = Math.max(1, items[0]?.plays ?? 1);
  const plate = size * 1.7;
  const textW = width - plate - size * 0.6;
  return h(
    "div",
    { flexDirection: "column", gap: size * 0.5, width },
    items.slice(0, 5).map((g, i) =>
      h("div", { alignItems: "center", gap: size * 0.6 }, [
        miniPlate(i, plate, f.palette),
        h("div", { flexDirection: "column", gap: size * 0.28, width: textW }, [
          h("div", { justifyContent: "space-between", alignItems: "flex-end", width: textW }, [
            text(clip(g.name.toUpperCase(), "stamp", size, textW * 0.7), "stamp", size, f.palette.ink),
            text(formatCount(g.plays), "display", size * 1.1, f.palette.ink),
          ]),
          h("div", { width: textW, height: size * 0.28, borderRadius: size, backgroundColor: f.palette.rule }, [
            h("div", {
              width: Math.max(size * 0.28, (textW * g.plays) / top),
              height: size * 0.28,
              borderRadius: size,
              backgroundColor: f.palette.plates[i].color,
              border: `2px solid rgba(0, 0, 0, 0.28)`,
            }),
          ]),
        ]),
      ]),
    ),
  );
}

function genres(f: Frame): Child[] | null {
  const items = f.data.stats.topGenres;
  if (items.length === 0) return null;
  const title = `I trained to ${items[0].name}`;
  const hub: Hub = { kind: "count", value: formatCount(items[0].plays), label: "songs" };
  if (f.format === "story") {
    return [
      heading(title, f.inner, 150, 110, f),
      h("div", { justifyContent: "center", width: f.inner }, [plateStack({ size: 460, count: items.length, palette: f.palette, hub })]),
      genreLegend(items, f.inner, 40, f),
    ];
  }
  const side = f.inner - 440 - 52;
  return [
    heading(title, f.inner, 130, 90, f),
    h("div", { width: f.inner, gap: 52, alignItems: "center" }, [
      plateStack({ size: 440, count: items.length, palette: f.palette, hub }),
      genreLegend(items, side, 34, f),
    ]),
  ];
}

/* ---------- Top song ---------- */

function song(f: Frame): Child[] | null {
  const songs = f.data.stats.topSongs;
  const top = songs[0];
  if (!top) return null;
  const hub: Hub = f.data.songArt ? { kind: "art", src: f.data.songArt } : { kind: "count", value: formatCount(top.plays), label: "plays" };
  const rimText = `${top.name} · ${top.artist} · `.toUpperCase();
  const rows = songs.slice(1, 5).map((s) => ({ main: s.name, sub: s.artist, plays: s.plays }));
  const lede = (size: number, width: number) =>
    h("div", { width }, [
      text(`${top.artist}. My most played song in the gym: ${plural(top.plays, "play")}.`, "body-bold", size, f.palette.ink, {
        whiteSpace: "normal",
        lineHeight: 1.3,
      }),
    ]);

  if (f.format === "story") {
    return [
      h("div", { justifyContent: "center", width: f.inner }, [plateStack({ size: 500, count: 1, palette: f.palette, rimText, hub })]),
      h("div", { flexDirection: "column", gap: 26, width: f.inner }, [
        heading(top.name, f.inner, 170, 110, f),
        lede(42, f.inner),
      ]),
      rows.length > 0 ? runnerList(rows, 1, f.inner, 36, f.palette) : null,
    ];
  }
  const side = f.inner - 500 - 52;
  return [
    h("div", { width: f.inner, gap: 52, alignItems: "center", flexGrow: 1 }, [
      plateStack({ size: 500, count: 1, palette: f.palette, rimText, hub }),
      h("div", { flexDirection: "column", gap: 22, width: side }, [
        heading(top.name, side, 120, 70, f),
        lede(28, side),
        rows.length > 0 ? h("div", { marginTop: 24 }, [runnerList(rows.slice(0, 3), 1, side, 24, f.palette)]) : null,
      ]),
    ]),
  ];
}

/* ---------- Top artist ---------- */

function artist(f: Frame): Child[] | null {
  const artists = f.data.stats.topArtists;
  const top = artists[0];
  if (!top) return null;
  const hub: Hub = { kind: "count", value: formatCount(top.plays), label: "plays" };
  const rimText = `${top.name} · `.toUpperCase();
  const rows = artists.slice(1, 5).map((a) => ({ main: a.name, plays: a.plays }));
  const artistLede = (size: number, width: number) =>
    h("div", { width }, [text(rows.length > 0 ? `My top artist in the gym, with ${plural(top.plays, "play")}. The rest of my rack:` : `My top artist in the gym, with ${plural(top.plays, "play")}.`, "body-bold", size, f.palette.ink, { whiteSpace: "normal", lineHeight: 1.3 })]);
  if (f.format === "story") {
    return [
      h("div", { flexDirection: "column", gap: 26, width: f.inner }, [
        heading(top.name, f.inner, 160, 110, f),
        artistLede(38, f.inner),
      ]),
      h("div", { justifyContent: "center", width: f.inner }, [plateStack({ size: 480, count: 1, palette: f.palette, rimText, hub })]),
      rows.length > 0 ? runnerList(rows, 1, f.inner, 36, f.palette) : null,
    ];
  }
  const side = f.inner - 460 - 52;
  return [
    h("div", { flexDirection: "column", gap: 18, width: f.inner }, [
      heading(top.name, f.inner, 130, 90, f),
      artistLede(28, f.inner),
    ]),
    h("div", { width: f.inner, gap: 52, alignItems: "center" }, [
      plateStack({ size: 460, count: 1, palette: f.palette, rimText, hub }),
      rows.length > 0 ? runnerList(rows.slice(0, 4), 1, side, 26, f.palette) : null,
    ]),
  ];
}

/* ---------- One workout type ---------- */

function workout(f: Frame): Child[] | null {
  const w = f.data.workout;
  const top = w?.topArtists[0];
  if (!w || !top) return null;
  const rows = w.topArtists.map((a) => ({ main: a.name, plays: a.plays }));
  const plays = w.topArtists.map((a) => a.plays);
  const lede = `${plural(w.workouts, "session")} · ${plural(w.plays, "song")}. ${top.name} carried the bar.`;
  if (f.format === "story") {
    return [
      h("div", { flexDirection: "column", gap: 30, width: f.inner }, [
        heading(w.title, f.inner, 150, 110, f),
        h("div", { width: f.inner }, [text(lede, "body-bold", 38, f.palette.ink, { whiteSpace: "normal", lineHeight: 1.3 })]),
      ]),
      h("div", { width: f.inner, justifyContent: "center" }, [loadedBar(plays, f.inner * 0.85, f.palette)]),
      runnerList(rows, 0, f.inner, 34, f.palette),
    ];
  }
  const side = f.inner - 470 - 52;
  return [
    h("div", { flexDirection: "column", gap: 18, width: f.inner }, [
      heading(w.title, f.inner, 130, 90, f),
      h("div", { width: f.inner }, [text(lede, "body-bold", 28, f.palette.ink, { whiteSpace: "normal", lineHeight: 1.3 })]),
    ]),
    h("div", { width: f.inner, gap: 52, alignItems: "center" }, [
      h("div", { width: 470 }, [loadedBar(plays, 470, f.palette)]),
      runnerList(rows.slice(0, 4), 0, side, 28, f.palette),
    ]),
  ];
}

/* ---------- PRs ---------- */

/** The heading of the records card, in the first person. */
const RECORDS_HEADING: Record<RecordKind, string> = { heaviest: "My heaviest lifts", volume: "My set volume PRs" };

/** The gain of a PR: an up arrow and the gain in lb. */
const gain = (r: PersonalRecord, size: number, color: string, font: "stamp" | "body-bold" = "stamp") =>
  h("div", { alignItems: "center", gap: size * 0.25 }, [upArrow(size, color), text(formatLb(gainLb(r)).toUpperCase(), font, size, color)]);

/** One PR: the lift as the heading, the record with the album art, the value with the gain, and the song. */
function record(f: Frame): Child[] | null {
  const r = f.data.records?.[0];
  if (!r) return null;
  const value = formatLb(recordLb(r));
  const hub: Hub = f.data.songArt ? { kind: "art", src: f.data.songArt } : { kind: "empty" };
  const rimText = `New ${RECORD_TITLE[r.kind]} · ${value} · `.toUpperCase();
  // A volume PR shows its set, so that the value reads as the volume of one set.
  const detail = [r.kind === "volume" ? `Set ${setText(r)}` : null, recordDate(r, f.data.timeZone)].filter(Boolean).join(" · ");
  const stat = (width: number, big: number, small: number) =>
    h("div", { flexDirection: "column", gap: small * 0.6, width }, [
      h("div", { alignItems: "flex-end", gap: small }, [
        text(value.toUpperCase(), "display", big, f.palette.ink, { lineHeight: 0.86 }),
        h("div", { marginBottom: big * 0.08 }, [gain(r, small * 1.1, f.palette.ink)]),
      ]),
      text(detail, "body-bold", small * 0.9, f.palette.soft),
    ]);
  const song = (width: number, size: number) => text(clip(songText(r), "body-bold", size, width), "body-bold", size, f.palette.ink);
  const lift = shortExercise(r.exercise);

  if (f.format === "story") {
    return [
      heading(lift, f.inner, 170, 110, f),
      h("div", { justifyContent: "center", width: f.inner }, [plateStack({ size: 500, count: 1, palette: f.palette, rimText, hub })]),
      h("div", { flexDirection: "column", gap: 40, width: f.inner }, [stat(f.inner, 120, 40), song(f.inner, 40)]),
    ];
  }
  const side = f.inner - 400 - 52;
  return [
    heading(lift, f.inner, 120, 80, f),
    h("div", { width: f.inner, gap: 52, alignItems: "center" }, [
      plateStack({ size: 400, count: 1, palette: f.palette, rimText, hub }),
      h("div", { flexDirection: "column", gap: 32, width: side }, [stat(side, 96, 30), song(side, 30)]),
    ]),
  ];
}

/** The list of PRs. Each row has a rank plate, the lift and the song, and the value with the gain. */
function recordRows(items: PersonalRecord[], width: number, size: number, f: Frame): Node {
  const plate = size * 1.9;
  const valueW = size * 4.6;
  const textW = width - plate - valueW - size;
  return h(
    "div",
    { flexDirection: "column", width, gap: size * 1.1 },
    items.map((r, i) =>
      h("div", { alignItems: "center", gap: size * 0.5 }, [
        miniPlate(i, plate, f.palette),
        h("div", { flexDirection: "column", width: textW, gap: size * 0.25 }, [
          text(clip(shortExercise(r.exercise).toUpperCase(), "stamp", size, textW), "stamp", size, f.palette.ink),
          text(clip(songText(r), "body-bold", size * 0.72, textW), "body-bold", size * 0.72, f.palette.ink),
        ]),
        h("div", { flexDirection: "column", width: valueW, alignItems: "flex-end", gap: size * 0.2 }, [
          text(clip(formatLb(recordLb(r)).toUpperCase(), "display", size * 1.35, valueW), "display", size * 1.35, f.palette.ink, { lineHeight: 0.9 }),
          gain(r, size * 0.62, f.palette.soft, "body-bold"),
        ]),
      ]),
    ),
  );
}

/** Up to 3 PRs of one kind, with their songs. The story adds a plate stack with the number of PRs. */
function records(f: Frame): Child[] | null {
  const items = f.data.records ?? [];
  if (items.length === 0) return null;
  const title = RECORDS_HEADING[f.data.recordKind];
  if (f.format === "story") {
    const hub: Hub = { kind: "count", value: String(items.length), label: items.length === 1 ? "PR" : "PRs" };
    return [
      heading(title, f.inner, 160, 110, f),
      h("div", { justifyContent: "center", width: f.inner }, [plateStack({ size: 420, count: items.length, palette: f.palette, hub })]),
      recordRows(items, f.inner, 42, f),
    ];
  }
  return [heading(title, f.inner, 130, 90, f), recordRows(items, f.inner, 40, f)];
}
