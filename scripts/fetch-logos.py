#!/usr/bin/env python3
"""Harvest a real logo for every source from the site's own favicon.

Order of preference, per site:
  1. the favicon DuckDuckGo has archived for the domain (usually the largest)
  2. /apple-touch-icon.png and /favicon.ico from the site itself

Everything is normalised to a 128px PNG in assets/logos/<slug>.png. Sites that
publish nothing at all are left alone, and the page falls back to a monogram.

    python3 scripts/fetch-logos.py            # only missing slugs
    python3 scripts/fetch-logos.py --force    # re-fetch everything
"""
import io
import json
import os
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LOGO_DIR = os.path.join(ROOT, "assets", "logos")
META = os.path.join(ROOT, "web", "sources.meta.json")
UA = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36"
)


def fetch(url, timeout=20):
    request = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "image/*,*/*"})
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return response.read()


def normalise(payload):
    """Turn any favicon payload (ICO, PNG, SVG-ish) into a 128px RGBA PNG."""
    image = Image.open(io.BytesIO(payload))
    if getattr(image, "ico", None):
        sizes = image.ico.sizes()
        best = max(sizes, key=lambda size: size[0] * size[1])
        image.size = best
    image = image.convert("RGBA")
    width, height = image.size
    side = max(width, height)
    square = Image.new("RGBA", (side, side), (0, 0, 0, 0))
    square.paste(image, ((side - width) // 2, (side - height) // 2))
    return square.resize((128, 128), Image.LANCZOS), best_source_size(width, height)


def best_source_size(width, height):
    return max(width, height)


def harvest(entry):
    slug, website = entry
    domain = website.replace("https://", "").replace("http://", "").split("/")[0]
    attempts = [
        f"https://icons.duckduckgo.com/ip3/{domain}.ico",
        f"https://{domain}/apple-touch-icon.png",
        f"https://{domain}/favicon.ico",
    ]
    for url in attempts:
        try:
            payload = fetch(url)
            if len(payload) < 200:
                continue
            image, source_size = normalise(payload)
        except Exception:
            continue
        image.save(os.path.join(LOGO_DIR, f"{slug}.png"), optimize=True)
        return slug, source_size
    return slug, 0


def main():
    force = "--force" in sys.argv
    meta = json.load(open(META))
    os.makedirs(LOGO_DIR, exist_ok=True)

    # website per source: read from the generated configs and the catalog data
    websites = {}
    catalog_path = os.path.join(ROOT, "dist", "sources.json")
    if os.path.exists(catalog_path):
        for source in json.load(open(catalog_path)).get("sources", []):
            websites[source["path"]] = source.get("website") or ""
    for slug in meta:
        if slug not in websites:
            path = os.path.join(ROOT, "src", "sources", slug, "index.ts")
            if os.path.exists(path):
                text = open(path).read()
                marker = 'baseUrl: "'
                if marker in text:
                    websites[slug] = text.split(marker, 1)[1].split('"', 1)[0]
                else:
                    marker = 'BASE_URL = "'
                    if marker in text:
                        websites[slug] = text.split(marker, 1)[1].split('"', 1)[0]

    queue = []
    for slug, website in websites.items():
        if not website:
            continue
        target = os.path.join(LOGO_DIR, f"{slug}.png")
        if os.path.exists(target) and not force:
            continue
        queue.append((slug, website))

    done = []
    with ThreadPoolExecutor(max_workers=12) as pool:
        for slug, size in pool.map(harvest, queue):
            done.append((slug, size))
            print(f"{slug:34} {size}px")

    fetched = [slug for slug, size in done if size]
    print(f"\n{len(fetched)}/{len(queue)} logos fetched")


if __name__ == "__main__":
    main()
