// The cards and the formats of the share images. The Worker and the app both use these lists.

export const SHARE_CARDS = ["year", "genres", "song", "artist", "workout", "record", "records"] as const;
export type ShareCard = (typeof SHARE_CARDS)[number];

/** "story" is 1080 × 1920 (9:16). "square" is 1080 × 1080 (1:1). */
export const SHARE_FORMATS = ["story", "square"] as const;
export type ShareFormat = (typeof SHARE_FORMATS)[number];

/** The public address of the app. The share images show it. It must be the same as `domains` in cloudflare.config.ts. */
export const SITE_HOST = "heavyrotation.yarr.is";

/** The cards of the workout images. Each card is a square image (1080 × 1080) of one workout. */
export const SESSION_CARDS = ["session", "lineup", "setlist", "repeat", "covers"] as const;
export type SessionCard = (typeof SESSION_CARDS)[number];

/**
 * The layouts of the workout images.
 * - "feed" is for the Hevy feed. It shows the title, the date, the duration, and the username of the workout.
 * - "share" is for the share screen of Hevy. Hevy writes on the image there, so the image keeps those areas clear.
 */
export const SESSION_LAYOUTS = ["feed", "share"] as const;
export type SessionLayout = (typeof SESSION_LAYOUTS)[number];
export const DEFAULT_SESSION_LAYOUT: SessionLayout = "feed";
