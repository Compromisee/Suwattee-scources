#!/usr/bin/env python3
"""Compose the icon the app installs, one per source, at assets/<slug>.png.

The app draws `thumbnail` from `<list>/assets/<thumbnail>` with Nuke, in a 40pt
rounded square. Two things break that: an icon that does not exist, and an icon
whose artwork is a 10-pixel favicon blown up past legibility. So this picks, per
source, whichever art actually reads at 40pt:

  1. the real site logo in assets/logos/<slug>.png, when it is detailed enough
     and squarish enough to survive the shrink;
  2. otherwise the letter mark already in assets/<slug>.png.

The output is always a 256x256 8-bit RGB PNG with no alpha, no palette and no
animation — the three things an image decoder is most likely to refuse.

    python3 scripts/make-icons.py            # rebuild every published icon
    python3 scripts/make-icons.py --report   # only say what it would choose
"""
import json
import os
import sys

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ASSETS = os.path.join(ROOT, "assets")
LOGOS = os.path.join(ASSETS, "logos")
META = os.path.join(ROOT, "web", "sources.meta.json")
CACHE = os.path.join(ASSETS, ".marks")          # the letter marks, kept aside
SIZE = 256

# A logo has to have this much detail to survive being drawn at 40pt.
MIN_COLOURS = 40
MIN_SOURCE_EDGE = 64


def is_owned(slug, meta):
    return any(
        "/compromisee" in str(credit.get("url", "")).lower()
        for credit in (meta.get(slug) or {}).get("attribution", [])
    )


def detail(image):
    """Distinct colours in a small copy: a flat block scores low, art scores high."""
    return len(set(image.convert("RGB").resize((64, 64)).getdata()))


def square(image, size=SIZE, background=(255, 255, 255)):
    """Fill the square with the art, cropping transparency and upscaling small art.

    `thumbnail()` only ever shrinks, which left a 32px favicon sitting in the
    middle of a 256px tile — invisible at 40pt. This crops to the artwork's own
    bounding box and then scales it to the tile.
    """
    canvas = Image.new("RGB", (size, size), background)
    art = image.convert("RGBA")
    box = art.getbbox()
    if box:
        art = art.crop(box)
    if art.width == 0 or art.height == 0:
        return canvas
    target = int(size * 0.88)
    scale = min(target / art.width, target / art.height)
    art = art.resize((max(1, round(art.width * scale)), max(1, round(art.height * scale))), Image.LANCZOS)
    canvas.paste(art, ((size - art.width) // 2, (size - art.height) // 2), art)
    return canvas


def choose(slug):
    logo_path = os.path.join(LOGOS, f"{slug}.png")
    if not os.path.exists(logo_path):
        return "mark", None
    logo = Image.open(logo_path)
    if min(logo.size) < MIN_SOURCE_EDGE or detail(logo) < MIN_COLOURS:
        return "mark", None
    return "logo", logo


def main():
    report_only = "--report" in sys.argv
    meta = json.load(open(META, encoding="utf-8"))
    catalog = json.load(open(os.path.join(ROOT, "docs", "sources.json"), encoding="utf-8"))
    slugs = [source["path"] for source in catalog.get("sources", []) if is_owned(source["path"], meta)]

    os.makedirs(CACHE, exist_ok=True)
    used_logo, used_mark = [], []
    for slug in slugs:
        target = os.path.join(ASSETS, f"{slug}.png")
        mark = os.path.join(CACHE, f"{slug}.png")
        if not os.path.exists(mark) and os.path.exists(target):
            # First run: the current thumbnail is the mark, keep a copy of it.
            Image.open(target).save(mark)

        kind, logo = choose(slug)
        if kind == "logo":
            used_logo.append(slug)
            icon = square(logo)
        else:
            used_mark.append(slug)
            if not os.path.exists(mark):
                continue
            icon = Image.open(mark).convert("RGB")
            if icon.size != (SIZE, SIZE):
                icon = icon.resize((SIZE, SIZE), Image.LANCZOS)

        if report_only:
            continue
        icon.save(target, "PNG", optimize=True)

    print(f"icons: {len(used_logo)} real logo(s), {len(used_mark)} letter mark(s), {len(slugs)} total")
    if used_mark:
        print("  letter marks: " + ", ".join(sorted(used_mark)))


if __name__ == "__main__":
    main()
