"""Makes the static Archivo fonts and the width table for the share images.

Satori needs static fonts, and the app has the Archivo variable font only.
This script makes one static font for each text style of the share images.
It also writes the advance width of each character to worker/share/metrics.ts.

Run it from the project root after a change to public/fonts:

    python3 -m venv .venv-fonts
    .venv-fonts/bin/pip install fonttools brotli
    .venv-fonts/bin/python scripts/share-fonts.py
"""

import json
from pathlib import Path

from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "public" / "fonts"
OUT = ROOT / "worker" / "share" / "fonts"

# The name, the width axis, and the weight axis of each style. See DESIGN.md "Typography".
STYLES = [("display", 62, 900), ("stamp", 75, 800), ("body", 100, 500), ("body-bold", 100, 700)]
SUBSETS = ["latin", "latin-ext"]
CHARS = [chr(c) for c in range(32, 127)] + list(
    "ÀÁÂÃÄÅÇÈÉÊËÌÍÎÏÑÒÓÔÕÖØÙÚÛÜÝàáâãäåçèéêëìíîïñòóôõöøùúûüýÿ·–—’‘“”…×"
)


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    widths: dict[str, dict[str, float]] = {}
    for name, wdth, wght in STYLES:
        for subset in SUBSETS:
            font = instantiateVariableFont(TTFont(SOURCE / f"archivo-{subset}.woff2"), {"wdth": wdth, "wght": wght})
            font.flavor = None
            # The Worker bundles .bin files as binary data.
            font.save(OUT / f"archivo-{name}-{subset}.bin")
            if subset == "latin":
                upm = font["head"].unitsPerEm
                cmap = font.getBestCmap()
                hmtx = font["hmtx"]
                widths[name] = {
                    ch: round(hmtx[cmap[ord(ch)]][0] / upm, 4) for ch in CHARS if ord(ch) in cmap
                }

    fallback = {name: round(sum(w.values()) / len(w), 4) for name, w in widths.items()}
    lines = [
        "// The advance widths of the Archivo fonts in worker/share/fonts, in em.",
        "// scripts/share-fonts.py writes this file. Do not edit it.",
        "// The share templates use the widths to fit text, because Satori does not shrink text to fit a box.",
        "",
        'export type FontName = "display" | "stamp" | "body" | "body-bold";',
        "",
        "export const ADVANCE: Record<FontName, Record<string, number>> = "
        + json.dumps(widths, ensure_ascii=False)
        + ";",
        "",
        "/** The width for a character that is not in the table. */",
        "export const FALLBACK_ADVANCE: Record<FontName, number> = " + json.dumps(fallback) + ";",
        "",
    ]
    (ROOT / "worker" / "share" / "metrics.ts").write_text("\n".join(lines), encoding="utf-8")


if __name__ == "__main__":
    main()
