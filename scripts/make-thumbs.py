"""Flat letter-mark thumbnails for every source in the catalog.

The catalog is deliberately flat — no gradients, glows or badges — so these marks
are a single solid colour with the source's initials centred, nothing else.

The .jxl artwork of the imported sources stays in assets/ for the app; browsers
cannot render JXL, which is why the page uses these PNGs.
"""
from PIL import Image, ImageDraw, ImageFont
import colorsys
import hashlib
import pathlib

OUT = pathlib.Path(__file__).resolve().parent.parent / "assets"
SIZE = 256

SOURCES = {
    # written for this repository
    "madaradex": "MD",
    "comix": "CX",
    "kagane": "KG",
    # imported verbatim from ld3z/suwatte-sources
    "atsumaru": "A",
    "atsumaru-novels": "AN",
    "chikari": "CH",
    "chikari-novels": "CN",
    "lnori": "LN",
    "lunarx": "LX",
    "madokami": "MK",
    "novelarchive": "NA",
    "novelbuddy": "NB",
    "novelfire": "NF",
    "toonkotsu": "TK",
    "yaoime": "YM",
    # ported from Mantton/SuwatteSources
    "asurascans": "AS",
    "flamecomics": "FC",
    "mangakatana": "KT",
    "mangapill": "MP",
    "toonily": "TL",
    "weebcentral": "WC",
    # ported from keiyoushi/extensions-source
    "manhwaread": "MW",
    # ported from Compromisee/Inkget-sources
    "elftoon": "EF",
    "natomanga": "NT",
    "manhwabuddy": "MB",
    "manhwa18": "M18",
    "xcomic": "XC",
    "baetoon": "BT",
    "webtoonclub": "WC",
    "writerscans": "WR",
    "omegascans": "OS",
    "mangadass": "MDs",
    "manhwatop": "MT",
    "toonx": "TX",
    "mangareadz": "MRZ",
    "dynasty": "DY",
    "mangadex": "MDX",
}


def flat_colour(seed: str) -> tuple[int, int, int]:
    """One muted, mid-dark tone per source — no gradient, just a stable hue."""
    digest = hashlib.sha256(seed.encode()).digest()
    hue = digest[0] / 255
    # Keep every mark in the same tonal band so the grid reads evenly.
    red, green, blue = colorsys.hls_to_rgb(hue, 0.26, 0.34)
    return round(red * 255), round(green * 255), round(blue * 255)


def font(size: int) -> ImageFont.FreeTypeFont:
    for path in (
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
    ):
        if pathlib.Path(path).exists():
            return ImageFont.truetype(path, size)
    return ImageFont.load_default()


# Any source without a hand-picked mark gets one from its own name, so every
# entry in the catalog can name a thumbnail that exists.
CATALOG = pathlib.Path(__file__).resolve().parent.parent / "dist" / "sources.json"
if CATALOG.exists():
    import json

    for entry in json.loads(CATALOG.read_text())["sources"]:
        slug = entry["path"]
        if slug in SOURCES:
            continue
        words = "".join(c if c.isalnum() or c == " " else " " for c in entry["name"]).split()
        initials = (
            words[0][:2].upper()
            if len(words) == 1
            else (words[0][0] + words[1][0]).upper()
        )
        SOURCES[slug] = initials or "??"


for slug, initials in SOURCES.items():
    target = OUT / f"{slug}.png"
    image = Image.new("RGB", (SIZE, SIZE), flat_colour(slug))
    draw = ImageDraw.Draw(image)
    label = font(86 if len(initials) > 1 else 108)
    box = draw.textbbox((0, 0), initials, font=label)
    draw.text(
        ((SIZE - (box[2] - box[0])) / 2 - box[0], (SIZE - (box[3] - box[1])) / 2 - box[1]),
        initials,
        font=label,
        fill=(255, 255, 255),
    )
    image.save(target, optimize=True)
    print("wrote", target)
