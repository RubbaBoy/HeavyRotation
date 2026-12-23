// Renders a share image: Satori lays out the template as SVG, and resvg turns the SVG into a PNG.

import { tracing } from "cloudflare:workers";
import { Resvg } from "@cf-wasm/resvg";
import satori from "@cf-wasm/satori";
import bodyBoldExt from "./fonts/archivo-body-bold-latin-ext.bin";
import bodyBold from "./fonts/archivo-body-bold-latin.bin";
import bodyExt from "./fonts/archivo-body-latin-ext.bin";
import body from "./fonts/archivo-body-latin.bin";
import displayExt from "./fonts/archivo-display-latin-ext.bin";
import displayFont from "./fonts/archivo-display-latin.bin";
import stampExt from "./fonts/archivo-stamp-latin-ext.bin";
import stamp from "./fonts/archivo-stamp-latin.bin";
import { DEEZER_IMAGE_HOSTS } from "../deezer";
import { LASTFM_IMAGE_HOSTS } from "../lastfm";
import { loadFallbackFonts } from "./fallback-fonts";
import type { Node } from "./nodes";
import type { SharePalette } from "./palettes";
import type { ShareCard, ShareFormat } from "./options";
import { buildCard, SIZE, type ShareData } from "./templates";

const FONTS = [
  { name: "Archivo Display", data: displayFont, weight: 900 as const },
  { name: "Archivo Display", data: displayExt, weight: 900 as const },
  { name: "Archivo Stamp", data: stamp, weight: 800 as const },
  { name: "Archivo Stamp", data: stampExt, weight: 800 as const },
  { name: "Archivo", data: body, weight: 500 as const },
  { name: "Archivo", data: bodyExt, weight: 500 as const },
  { name: "Archivo", data: bodyBold, weight: 700 as const },
  { name: "Archivo", data: bodyBoldExt, weight: 700 as const },
].map((f) => ({ ...f, style: "normal" as const }));

/** Returns the PNG of a template. The two trace spans show the time of each render stage. */
export async function renderNode(node: Node, width: number, height: number): Promise<Uint8Array> {
  // The Node type has the same shape as a React element, which Satori reads.
  const svg = await tracing.enterSpan("share.satori", () =>
    satori(node as never, { width, height, fonts: FONTS, loadAdditionalAsset: loadFallbackFonts as never }),
  );
  return tracing.enterSpan("share.resvg", async () => {
    const resvg = await Resvg.async(svg, { fitTo: { mode: "width", value: width } });
    return resvg.render().asPng();
  });
}

/** Returns the PNG of the card, or null when the data has nothing to show on the card. */
export async function renderCard(card: ShareCard, format: ShareFormat, palette: SharePalette, data: ShareData): Promise<Uint8Array | null> {
  const node = buildCard(card, format, palette, data);
  if (!node) return null;
  const { width, height } = SIZE[format];
  return renderNode(node, width, height);
}

/** The largest album art file that the Worker reads. */
const MAX_ART_BYTES = 2_000_000;
const ART_TIMEOUT_MS = 4_000;

/**
 * Gets the album art as a data URL, or null when it is not available.
 * The function reads only HTTPS images on the image hosts of Last.fm and Deezer, and it does not follow a redirect.
 * A failure gives null, so that the card shows the play count in the hub.
 */
export function fetchArt(url: string | null): Promise<string | null> {
  return tracing.enterSpan("share.art", () => readArt(url));
}

async function readArt(url: string | null): Promise<string | null> {
  if (!url) return null;
  try {
    const { protocol, hostname } = new URL(url);
    if (protocol !== "https:" || !(LASTFM_IMAGE_HOSTS.has(hostname) || DEEZER_IMAGE_HOSTS.has(hostname))) return null;
    const res = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(ART_TIMEOUT_MS) });
    const type = res.headers.get("content-type") ?? "";
    if (!res.ok || !/^image\/(jpeg|png)$/.test(type.split(";")[0])) return null;
    if (Number(res.headers.get("content-length")) > MAX_ART_BYTES) return null;
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.byteLength > MAX_ART_BYTES) return null;
    let binary = "";
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return `data:${type.split(";")[0]};base64,${btoa(binary)}`;
  } catch {
    return null;
  }
}
