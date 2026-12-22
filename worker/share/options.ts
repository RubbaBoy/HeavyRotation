// The cards and the formats of the share images. The Worker and the app both use these lists.

export const SHARE_CARDS = ["year", "genres", "song", "artist", "workout", "record", "records"] as const;
export type ShareCard = (typeof SHARE_CARDS)[number];

/** "story" is 1080 × 1920 (9:16). "square" is 1080 × 1080 (1:1). */
export const SHARE_FORMATS = ["story", "square"] as const;
export type ShareFormat = (typeof SHARE_FORMATS)[number];

/** The public address of the app. The share images show it. It must be the same as `domains` in cloudflare.config.ts. */
export const SITE_HOST = "heavyrotation.yarr.is";
