/** One play of a song during a workout. The analytics functions count plays. */
export interface Play {
  /** The scrobble time, in Unix seconds. */
  playedAt: number;
  artist: string;
  track: string;
  album: string | null;
  imageUrl: string | null;
  genre: string | null;
}

/** One group of plays with the same key. `latest` is the most recent play of the group. */
export interface RankedGroup {
  key: string;
  plays: number;
  latest: Play;
}

/**
 * Groups the plays by key, counts each group, and returns the first `n` groups.
 * `keyOf` returns null for a play that does not count, for example a play with no genre.
 * Order: the most plays first. With the same plays, the group with the most recent play is first. Then, the order of the keys.
 */
export function rank(plays: readonly Play[], keyOf: (play: Play) => string | null, n: number): RankedGroup[] {
  const groups = new Map<string, RankedGroup>();
  for (const play of plays) {
    const key = keyOf(play);
    if (key === null) continue;
    const group = groups.get(key);
    if (!group) {
      groups.set(key, { key, plays: 1, latest: play });
    } else {
      group.plays++;
      if (play.playedAt > group.latest.playedAt) group.latest = play;
    }
  }
  return [...groups.values()]
    .sort(
      (a, b) =>
        b.plays - a.plays || b.latest.playedAt - a.latest.playedAt || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0),
    )
    .slice(0, n);
}
