// The layouts of the workout images. Each card is a square image (1080 × 1080) of the music of one workout.
// The user adds the image to a workout in Hevy. There are two layouts.
//
// The "feed" layout is for the Hevy feed. It has a top line with the title and the date of the workout,
// and a bottom line with the address of the app and the username. The cards also show the duration.
//
// The "share" layout is for the share screen of Hevy. On that screen, Hevy writes on the image:
// - the duration, the volume, and the records, across the top of the image (the top band)
// - its logo at the bottom left, and the username at the bottom right, on one line
// Thus, the top band is empty, the content starts below the band, and the address of the app is a small line below the logo.
// A long username fills the line of the logo, so the address is not on that line.
// This layout does not show the data that Hevy writes.

import type { WorkoutSession } from "../analytics/session";
import type { Track } from "../types";
import { clip, fitLines, formatCount, h, measure, plural, type Child, type Node } from "./nodes";
import { SITE_HOST, type SessionCard, type SessionLayout } from "./options";
import { HUB_INK, type SharePalette } from "./palettes";
import { display, footer, header, plateStack, runnerList, text, type Hub } from "./parts";

export const SESSION_SIZE = 1080;
const PAD = 72;
const INNER = SESSION_SIZE - PAD * 2;
/** The bottom edge of the top band, where Hevy writes the numbers of the workout. */
const BAND_BOTTOM = 200;
/** The space between the top band and the content. */
const BAND_GAP = 36;
/** In the "share" layout: the height of the content of a card, below the top band and above the bottom line. */
const SHARE_CONTENT = 700;
// The top line and the bottom line. The size stays readable when a feed shows the image at a third of its width.
const LINE = 30;
/** In the "feed" layout: the space between a line and the content. */
const LINE_GAP = 40;
/** In the "feed" layout: the top edge and the height of the content, between the top line and the bottom line. */
const FEED_TOP = PAD + LINE + LINE_GAP;
const FEED_CONTENT = SESSION_SIZE - FEED_TOP * 2;
/** In the "feed" layout: the height of the line under the cover wall. */
const CAPTION = 70;
/** In the "share" layout: the size of the address, and its center from the bottom edge. The logo of Hevy ends 72px from the bottom edge. */
const SHARE_LINE = 24;
const SHARE_LINE_BOTTOM = 40;
const EDGE = "rgba(0, 0, 0, 0.28)";

export interface SessionShareData {
  session: WorkoutSession;
  /** The album art as data URLs, by the URL of the album art. A card leaves out album art that is not in the map. */
  art: ReadonlyMap<string, string>;
  layout: SessionLayout;
  /** The Hevy username, for the "feed" layout. */
  user: string | null;
  /** An IANA time zone for the date of the "feed" layout. */
  timeZone: string;
}

interface Frame {
  palette: SharePalette;
  data: SessionShareData;
  /** True for the "feed" layout. */
  feed: boolean;
  /** The height of the content of a card. */
  content: number;
  /** The height of the area of the cover wall. */
  wall: number;
}

/** Returns null when the workout has nothing to show on the card. */
export function buildSessionCard(card: SessionCard, palette: SharePalette, data: SessionShareData): Node | null {
  if (data.session.plays === 0) return null;
  const feed = data.layout === "feed";
  const f: Frame = { palette, data, feed, content: feed ? FEED_CONTENT : SHARE_CONTENT, wall: feed ? FEED_CONTENT - CAPTION : SHARE_CONTENT };
  const body = BUILDERS[card](f);
  if (!body) return null;
  const root = { position: "relative", width: SESSION_SIZE, height: SESSION_SIZE, backgroundColor: palette.ground, color: palette.ink };
  const column = { position: "absolute", left: PAD, width: INNER, flexDirection: "column", justifyContent: "space-between" };
  if (feed) {
    return h("div", root, [
      h("div", { position: "absolute", left: PAD, top: PAD, width: INNER, height: LINE }, [header("Heavy Rotation", workoutNote(data), INNER, LINE, palette)]),
      h("div", { ...column, top: FEED_TOP, height: FEED_CONTENT }, body),
      h("div", { position: "absolute", left: PAD, bottom: PAD, width: INNER, height: LINE }, [
        footer(SITE_HOST, INNER, LINE, palette, data.user ? `@${data.user}` : null),
      ]),
    ]);
  }
  return h("div", root, [
    h("div", { ...column, top: BAND_BOTTOM + BAND_GAP, height: SHARE_CONTENT }, body),
    h("div", { position: "absolute", left: PAD, bottom: SHARE_LINE_BOTTOM - SHARE_LINE / 2, width: INNER, height: SHARE_LINE, alignItems: "center" }, [
      text(SITE_HOST.toUpperCase(), "stamp", SHARE_LINE, palette.soft, {}, 0.14),
    ]),
  ]);
}

/** The title and the date of the workout, for the top line of the "feed" layout. The title is cut, so that the date stays. */
function workoutNote(data: SessionShareData): string {
  const date = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: data.timeZone }).format(data.session.startTime * 1000);
  const tail = ` · ${date}`.toUpperCase();
  const room = INNER * 0.5 - measure(tail, "stamp", 0.14) * LINE;
  const title = clip(data.session.title.trim().toUpperCase(), "stamp", LINE, room, 0.14);
  return title ? `${title}${tail}` : date;
}

/** The URLs of the album art that a card shows. */
export function sessionArtUrls(card: SessionCard, s: WorkoutSession): string[] {
  const urls = card === "covers" ? covers(s).slice(0, MAX_COVERS).map((c) => c.imageUrl) : [card === "repeat" ? s.repeats[0]?.imageUrl : null];
  return [...new Set(urls.filter((u): u is string => !!u))];
}

const BUILDERS: Record<SessionCard, (f: Frame) => Child[] | null> = { session, lineup, setlist, repeat, covers: coverWall };

function heading(value: string, width: number, max: number, min: number, f: Frame): Node {
  const fitted = fitLines(value.toUpperCase(), "display", width, max, min);
  return display(fitted.lines, fitted.size, f.palette.ink);
}

const lede = (value: string, size: number, width: number, f: Frame) =>
  h("div", { width }, [text(value, "body-bold", size, f.palette.ink, { whiteSpace: "normal", lineHeight: 1.3 })]);

/** A label above a value. */
function labeled(label: string, value: string, width: number, max: number, f: Frame): Node {
  const size = Math.min(max, fitLines(value.toUpperCase(), "display", width, max, max * 0.6).size);
  return h("div", { flexDirection: "column", gap: max * 0.12, width }, [
    text(label.toUpperCase(), "stamp", Math.max(22, max * 0.32), f.palette.soft, {}, 0.14),
    text(clip(value.toUpperCase(), "display", size, width), "display", size, f.palette.ink, { lineHeight: 0.9 }),
  ]);
}

/** The artist that leads the workout: the artist with the most plays, if it has 2 or more plays and no other artist has as many. */
function headliner(s: WorkoutSession) {
  const [first, second] = s.topArtists;
  return first && first.plays >= 2 && first.plays > (second?.plays ?? 0) ? first : null;
}

/* ---------- The genres ---------- */

function session(f: Frame): Child[] | null {
  const s = f.data.session;
  const lead = headliner(s);
  const genre = s.topGenres[0];
  // Without genres, the rim has the artists.
  const rim = (s.topGenres.length > 0 ? s.topGenres : s.topArtists.slice(0, 5)).map((g) => g.name).join(" · ");
  const hub: Hub = { kind: "count", value: formatCount(s.plays), label: s.plays === 1 ? "song" : "songs" };
  const stack = 540;
  const gap = 48;
  const side = INNER - stack - gap;
  const half = (side - 24) / 2;
  return [
    h("div", { width: INNER, height: f.content, gap, alignItems: "center" }, [
      plateStack({ size: stack, count: Math.max(1, s.topGenres.length), palette: f.palette, rimText: `${rim} · `.toUpperCase(), hub }),
      h("div", { flexDirection: "column", gap: 34, width: side }, [
        genre ? labeled("Top genre", genre.name, side, 60, f) : null,
        lead ? labeled("Top artist", lead.name, side, 60, f) : null,
        h("div", { gap: 24, width: side }, [
          labeled("Songs", formatCount(s.plays), half, 60, f),
          labeled("Artists", formatCount(s.artists), half, 60, f),
        ]),
        f.feed
          ? h("div", { gap: 24, width: side }, [
              labeled("Minutes", formatCount(s.minutes), half, 60, f),
              s.sets > 0 ? labeled("Sets", formatCount(s.sets), half, 60, f) : null,
            ])
          : null,
      ]),
    ]),
  ];
}

/* ---------- The lineup ---------- */

const LINEUP_NAMES = 14;
const SEPARATOR = " · ";

interface Billing {
  line: string;
  size: number;
}

/** Puts the names on `count` lines of almost equal width, in order. Each line gets the largest size that fits the width. */
function billingLines(names: string[], count: number, width: number, max: number): Billing[] {
  const widths = names.map((n) => measure(n, "display"));
  const total = widths.reduce((a, b) => a + b, 0);
  const lines: string[][] = [];
  let at = 0;
  let used = 0;
  for (let j = 0; j < count; j++) {
    const target = (total * (j + 1)) / count;
    const line: string[] = [];
    const mustLeave = count - j - 1;
    while (at < names.length - mustLeave && (line.length === 0 || used + widths[at] / 2 <= target || j === count - 1)) {
      line.push(names[at]);
      used += widths[at];
      at++;
    }
    lines.push(line);
  }
  return lines
    .filter((l) => l.length > 0)
    .map((l) => {
      const line = l.join(SEPARATOR);
      return { line, size: Math.min(max, width / measure(line, "display")) };
    });
}

const LINE_HEIGHT = 0.88;
const billingHeight = (lines: Billing[], gap: number) => lines.reduce((sum, l) => sum + l.size * LINE_HEIGHT, 0) + gap * Math.max(0, lines.length - 1);

/** The largest size of a line, as a multiple of the smallest size. A larger line looks like a headliner. */
const EVEN_RATIO = 1.4;
const isEven = (lines: Billing[]) => Math.max(...lines.map((l) => l.size)) <= Math.min(...lines.map((l) => l.size)) * EVEN_RATIO;

/**
 * Finds the number of lines that fills the height best. Lines of almost equal size come before a better fill,
 * so that no name looks more important than the other names. If no number fits, all lines become smaller.
 */
function billing(names: string[], width: number, height: number, max: number, gap: number): Billing[] {
  if (names.length === 0 || height <= 0) return [];
  const better = (a: Billing[], b: Billing[] | null) =>
    !b || (isEven(a) !== isEven(b) ? isEven(a) : billingHeight(a, gap) > billingHeight(b, gap));
  let best: Billing[] | null = null;
  let smallest: Billing[] = [];
  for (let count = 1; count <= names.length; count++) {
    const lines = billingLines(names, count, width, max);
    const total = billingHeight(lines, gap);
    if (total <= height && better(lines, best)) best = lines;
    if (smallest.length === 0 || total < billingHeight(smallest, gap)) smallest = lines;
  }
  if (best) return best;
  const scale = (height - gap * (smallest.length - 1)) / (billingHeight(smallest, gap) - gap * (smallest.length - 1));
  return smallest.map((l) => ({ line: l.line, size: l.size * scale }));
}

function lineup(f: Frame): Child[] | null {
  const s = f.data.session;
  const lead = headliner(s);
  // Without a headliner, the names are in the order of their first play.
  const firstPlay = new Map<string, number>();
  for (const t of s.tracks) if (!firstPlay.has(t.artist.toLowerCase())) firstPlay.set(t.artist.toLowerCase(), t.playedAt);
  const ordered = lead ? s.topArtists : s.topArtists.toSorted((a, b) => (firstPlay.get(a.name.toLowerCase()) ?? 0) - (firstPlay.get(b.name.toLowerCase()) ?? 0));
  const names = ordered.slice(0, LINEUP_NAMES).map((a) => a.name.toUpperCase());
  const more = ordered.length - names.length;
  const gap = 14;
  // The lines take the content without the note under them.
  const height = f.content - 90;

  let lines: Billing[];
  if (lead) {
    const top: Billing = { line: names[0], size: Math.min(190, fitLines(names[0], "display", INNER, 190, 60).size, INNER / measure(names[0], "display")) };
    // Each line under the headliner is smaller than the headliner, and no line is larger than the line above it.
    const rest = billing(names.slice(1), INNER, height - top.size * LINE_HEIGHT - gap, Math.min(110, top.size * 0.7), gap);
    let limit = Number.POSITIVE_INFINITY;
    lines = [top, ...rest.map((l) => ({ line: l.line, size: (limit = Math.min(limit, l.size)) }))];
  } else {
    lines = billing(names, INNER, height, 150, gap);
  }
  const time = f.feed ? ` in ${plural(s.minutes, "minute")}` : "";
  const note = lead
    ? `${lead.name}: ${lead.plays} of ${plural(s.plays, "song")}${time}.`
    : `${plural(s.artists, "artist")}${time}.${s.plays === s.artists && s.plays > 1 ? " No repeats." : ""}`;
  return [
    h(
      "div",
      { flexDirection: "column", gap, width: INNER },
      lines.map((l) => text(l.line, "display", l.size, f.palette.ink, { lineHeight: LINE_HEIGHT }, -0.005)),
    ),
    lede(more > 0 ? `${note} And ${more} more.` : note, 30, INNER, f),
  ];
}

/* ---------- The setlist ---------- */

const SETLIST_ROWS = 16;

function setlist(f: Frame): Child[] | null {
  const tracks = f.data.session.tracks;
  const over = tracks.length > SETLIST_ROWS;
  const shown = over ? tracks.slice(0, SETLIST_ROWS - 1) : tracks;
  const rows = shown.length + (over ? 1 : 0);
  const cols = rows <= 7 ? 1 : 2;
  const perCol = Math.ceil(rows / cols);
  const colGap = 40;
  const colW = (INNER - colGap * (cols - 1)) / cols;
  // The "feed" layout has a heading above the rows.
  const title = f.feed ? 72 : 0;
  const area = f.content - (f.feed ? title + 24 : 0);
  const rowH = Math.min(110, area / perCol);
  const size = Math.min(40, rowH * 0.38);
  const numW = size * 1.7;
  const nameW = colW - numW;

  const row = (t: Track, i: number) =>
    h("div", { height: rowH, width: colW, alignItems: "center" }, [
      h("div", { width: numW }, [text(String(i + 1).padStart(2, "0"), "display", size * 1.15, f.palette.soft)]),
      h("div", { flexDirection: "column", width: nameW, gap: size * 0.2 }, [
        text(clip(t.artist.toUpperCase(), "stamp", size, nameW), "stamp", size, f.palette.ink),
        text(clip(t.track, "body", size * 0.76, nameW), "body", size * 0.76, f.palette.soft),
      ]),
    ]);
  const cells: Node[] = shown.map(row);
  if (over) {
    cells.push(
      h("div", { height: rowH, width: colW, alignItems: "center", paddingLeft: numW }, [
        text(`+ ${tracks.length - shown.length} MORE`, "stamp", size, f.palette.soft),
      ]),
    );
  }
  return [
    f.feed ? text("THE SETLIST", "display", title, f.palette.ink, { lineHeight: 1 }) : null,
    h(
      "div",
      { width: INNER, height: area, gap: colGap, alignItems: "center" },
      Array.from({ length: cols }, (_, c) => h("div", { flexDirection: "column", width: colW }, cells.slice(c * perCol, (c + 1) * perCol))),
    ),
  ];
}

/* ---------- On repeat ---------- */

function repeat(f: Frame): Child[] | null {
  const s = f.data.session;
  const top = s.repeats[0];
  if (!top) return null;
  const art = top.imageUrl ? f.data.art.get(top.imageUrl) : undefined;
  const hub: Hub = art ? { kind: "art", src: art } : { kind: "count", value: formatCount(top.plays), label: "plays" };
  const stack = 480;
  const side = INNER - stack - 52;
  const rows = s.repeats.slice(1, 4).map((r) => ({ main: r.name, sub: r.artist, plays: r.plays }));
  return [
    h("div", { width: INNER, height: f.content, gap: 52, alignItems: "center" }, [
      plateStack({ size: stack, count: 1, palette: f.palette, rimText: `${top.name} · ${top.artist} · `.toUpperCase(), hub }),
      h("div", { flexDirection: "column", gap: 22, width: side }, [
        heading(top.name, side, 120, 64, f),
        lede(`${top.artist}. On repeat: ${plural(top.plays, "play")}${f.feed ? ` in ${plural(s.minutes, "minute")}` : ""}.`, 28, side, f),
        rows.length > 0 ? h("div", { marginTop: 24 }, [runnerList(rows, 1, side, 24, f.palette)]) : null,
      ]),
    ]),
  ];
}

/* ---------- The cover wall ---------- */

interface Cover {
  artist: string;
  imageUrl: string | null;
}

/** One cover for each different album art of the workout, in play order. A song without album art has no cover. */
function covers(s: WorkoutSession): Cover[] {
  const seen = new Set<string>();
  const list: Cover[] = [];
  for (const t of s.tracks) {
    if (!t.imageUrl || seen.has(t.imageUrl)) continue;
    seen.add(t.imageUrl);
    list.push({ artist: t.artist, imageUrl: t.imageUrl });
  }
  return list;
}

/** The covers in each row of the wall and the width of the wall. */
interface WallPlan {
  rows: number[];
  width: number;
}

const WALL_GAP = 8;
const MAX_COVERS = 12;

const wallHeight = (rows: number[], width: number) =>
  rows.reduce((sum, n) => sum + (width - WALL_GAP * (n - 1)) / n, 0) + WALL_GAP * (rows.length - 1);

/** Rows that each fill the width of the wall. The rows with fewer covers come first, and their covers are larger. */
function rowPlan(count: number, height: number): WallPlan {
  let best: WallPlan = { rows: [count], width: INNER };
  let bestArea = 0;
  for (let r = 1; r <= Math.min(4, count); r++) {
    const base = Math.floor(count / r);
    const extra = count % r;
    const rows = Array.from({ length: r }, (_, i) => (i < r - extra ? base : base + 1));
    // The height of the wall changes in proportion to its width, without the gaps.
    const gaps = WALL_GAP * (r - 1);
    const full = wallHeight(rows, INNER);
    const width = full <= height ? INNER : Math.floor((INNER * (height - gaps)) / (full - gaps));
    // A wall that is much narrower than the image looks like a tower, so a wide wall wins.
    const area = width * wallHeight(rows, width) * (width >= INNER * 0.7 ? 2 : 1);
    if (area > bestArea) [best, bestArea] = [{ rows, width }, area];
  }
  return best;
}

function coverTile(cover: Cover, tile: number, f: Frame): Node {
  const box = { position: "relative", width: tile, height: tile, borderRadius: 6, overflow: "hidden", flexShrink: 0 };
  const src = cover.imageUrl ? f.data.art.get(cover.imageUrl) : undefined;
  if (src) return h("div", box, [h("img", { width: tile, height: tile, objectFit: "cover" }, [], { src, width: tile, height: tile })]);
  // Without the album art, the tile shows the artist. A plate color means a rank, so this tile is steel.
  const inset = tile * 0.09;
  const name = fitLines(cover.artist.toUpperCase(), "stamp", tile - inset * 2, tile * 0.15, tile * 0.1);
  return h("div", { ...box, backgroundColor: f.palette.hub }, [
    // A border inside the tile, so that the tile keeps its size.
    h("div", { position: "absolute", left: 0, top: 0, width: tile, height: tile, borderRadius: 6, border: `3px solid ${EDGE}` }),
    h(
      "div",
      { position: "absolute", left: inset, bottom: inset, width: tile - inset * 2, flexDirection: "column", gap: name.size * 0.1 },
      name.lines.map((line) => text(clip(line, "stamp", name.size, tile - inset * 2), "stamp", name.size, HUB_INK)),
    ),
  ]);
}

function coverWall(f: Frame): Child[] | null {
  const s = f.data.session;
  const found = covers(s).slice(0, MAX_COVERS);
  if (found.length === 0) return null;
  // The wall shows the covers whose album art loaded. If no album art loaded, each cover shows its artist on steel.
  const loaded = found.filter((cover) => cover.imageUrl && f.data.art.has(cover.imageUrl));
  const all = loaded.length > 0 ? loaded : found;
  const plan = rowPlan(all.length, f.wall);
  let next = 0;
  const rows = plan.rows.map((n) => {
    const tile = (plan.width - WALL_GAP * (n - 1)) / n;
    const row = all.slice(next, next + n);
    next += n;
    return h("div", { width: plan.width, gap: WALL_GAP }, row.map((cover) => coverTile(cover, tile, f)));
  });
  return [
    h("div", { width: INNER, height: f.wall, alignItems: "center", justifyContent: "center" }, [
      h("div", { flexDirection: "column", width: plan.width, gap: WALL_GAP }, rows),
    ]),
    f.feed ? lede(`${plural(s.plays, "song")} in ${plural(s.minutes, "minute")}.`, 30, INNER, f) : null,
  ];
}
