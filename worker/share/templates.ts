// The layouts of the share images. Each card has a story layout (1080 × 1920) and a square layout (1080 × 1080).
// The text is in the first person, because the user posts the image.

import type { RankedItem, StatsResponse, WorkoutArtists } from "../types";
import { clip, fitLines, h, plural, formatCount, type Child, type Node } from "./nodes";
import type { SharePalette } from "./palettes";
import { display, header, loadedBar, miniPlate, plateStack, runnerList, text, type Hub } from "./parts";

import type { ShareCard, ShareFormat } from "./options";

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
  /** The album art of the top song as a data URL, or null. */
  songArt: string | null;
}

interface Frame {
  format: ShareFormat;
  palette: SharePalette;
  data: ShareData;
  /** The width inside the margins. */
  inner: number;
  pad: number;
}

/** Returns null when the data has nothing to show on the card. */
export function buildCard(card: ShareCard, format: ShareFormat, palette: SharePalette, data: ShareData): Node | null {
  const { width, height } = SIZE[format];
  const pad = format === "story" ? 88 : 72;
  const frame: Frame = { format, palette, data, inner: width - pad * 2, pad };
  const body = BUILDERS[card](frame);
  if (!body) return null;
  const headSize = format === "story" ? 30 : 26;
  // Satori adds padding outside the set size. Thus, an inner frame makes the margins.
  return h("div", { width, height, alignItems: "center", justifyContent: "center", backgroundColor: palette.ground, color: palette.ink }, [
    h("div", { width: frame.inner, height: height - pad * 2, flexDirection: "column", justifyContent: "space-between" }, [
      header(data.year, data.user, frame.inner, headSize, palette),
      ...body,
    ]),
  ]);
}

const BUILDERS: Record<ShareCard, (f: Frame) => Child[] | null> = { year, genres, song, artist, workout };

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
      heading(`My ${y}, loaded`, f.inner, 180, 120, f),
      h("div", { justifyContent: "center", width: f.inner }, [plateStack({ size: 640, count, palette: f.palette, rimText: stackRim(stats), hub })]),
      h(
        "div",
        { flexDirection: "column", gap: 28, width: f.inner },
        rows.filter(([, v]) => v).map(([label, value]) => labeled(label, value as string, f.inner, 92, f)),
      ),
      numbers(f.inner, 84),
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
      heading(title, f.inner, 190, 120, f),
      h("div", { justifyContent: "center", width: f.inner }, [plateStack({ size: 640, count: items.length, palette: f.palette, hub })]),
      genreLegend(items, f.inner, 46, f),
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
      h("div", { justifyContent: "center", width: f.inner }, [plateStack({ size: 640, count: 1, palette: f.palette, rimText, hub })]),
      h("div", { flexDirection: "column", gap: 26, width: f.inner }, [
        heading(top.name, f.inner, 170, 110, f),
        lede(42, f.inner),
      ]),
      rows.length > 0 ? runnerList(rows, 1, f.inner, 40, f.palette) : null,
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
        heading(top.name, f.inner, 190, 120, f),
        artistLede(38, f.inner),
      ]),
      h("div", { justifyContent: "center", width: f.inner }, [plateStack({ size: 640, count: 1, palette: f.palette, rimText, hub })]),
      rows.length > 0 ? runnerList(rows, 1, f.inner, 40, f.palette) : null,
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
        heading(w.title, f.inner, 190, 120, f),
        h("div", { width: f.inner }, [text(lede, "body-bold", 38, f.palette.ink, { whiteSpace: "normal", lineHeight: 1.3 })]),
      ]),
      loadedBar(plays, f.inner, f.palette),
      runnerList(rows, 0, f.inner, 40, f.palette),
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
