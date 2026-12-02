#!/usr/bin/env bash
# Build this site with no npm, no Node and no network.
#
#   ./build.sh          # rebuild the site shell in docs/
#   ./build.sh --serve  # …then serve docs/ at http://localhost:8000
#
# What it does: inlines web/main.css, web/motion.css, web/catalog.js and
# web/motion.js into web/index.html, using the catalog the last Node build wrote
# (docs/sources.json + web/sources.meta.json + docs/sources/<slug>.json previews).
#
# What it does NOT do: compile the TypeScript sources. Those need the Suwatte
# toolchain, so the .stt bundles in docs/sources/ are the ones the last
# `npm run build` published. Editing web/ never needs that step; editing src/
# does.
set -euo pipefail
cd "$(dirname "$0")"

fail() { printf '%s\n' "$1" >&2; exit 1; }

[ -f docs/sources.json ] || fail "docs/sources.json is missing — nothing to build from."
[ -f web/index.html ] || fail "web/index.html is missing."

mkdir -p /tmp/suwatte-build
python3 - <<'EOF'
import json, os, re, sys

root = os.getcwd()

def read(*parts):
    with open(os.path.join(root, *parts), encoding="utf-8") as handle:
        return handle.read()

catalog = json.loads(read("docs", "sources.json"))
try:
    meta = json.loads(read("web", "sources.meta.json"))
except FileNotFoundError:
    meta = {}

# Home previews and chapter counts, captured by publish-bundles.mjs.
previews = {}
preview_dir = os.path.join(root, "docs", "sources")
if os.path.isdir(preview_dir):
    for name in os.listdir(preview_dir):
        if not name.endswith(".json"):
            continue
        try:
            with open(os.path.join(preview_dir, name), encoding="utf-8") as handle:
                previews[name[:-5]] = json.load(handle)
        except ValueError:
            pass

def is_owned(slug):
    """Compromisee's sources: credited to a Compromisee repository on their card."""
    return any("/compromisee" in str(credit.get("url", "")).lower()
               for credit in (meta.get(slug) or {}).get("attribution", []))

def listed_thumbnail(slug):
    """The icon the app will fetch. make-icons.py writes every published slug, and
    a brand-new source is covered by the logo until the next icon pass runs."""
    base = os.path.join(root, "docs", "assets")
    for name in (slug + ".png", "logos/" + slug + ".png"):
        if os.path.exists(os.path.join(base, name)):
            return name
    return None

def data_uri(path):
    import base64
    with open(path, "rb") as handle:
        return "data:image/png;base64," + base64.b64encode(handle.read()).decode("ascii")

# Real site marks, inlined the same way the Node build does, so the page stays a
# single portable file with no requests of its own.
logos = {}
logo_dir = os.path.join(root, "assets", "logos")
if os.path.isdir(logo_dir):
    for name in sorted(os.listdir(logo_dir)):
        if name.endswith(".png"):
            logos[name[:-4]] = data_uri(os.path.join(logo_dir, name))

sources = []
for source in catalog.get("sources", []):
    extra = meta.get(source.get("path")) or meta.get(source.get("sourceId")) or {}
    logo = extra.get("logo")
    has_logo = bool(logo) and (
        os.path.exists(os.path.join(root, "assets", "logos", logo))
        or os.path.exists(os.path.join(root, "assets", "logos", logo + ".png"))
    )
    sources.append({
        "id": source.get("id"),
        "name": source.get("name"),
        "version": source.get("version"),
        "website": source.get("website"),
        "path": source.get("path"),
        "languages": source.get("languages") or [],
        "rating": source.get("rating"),
        "environment": source.get("environment"),
        "thumbnail": listed_thumbnail(source.get("path")),
        "logo": logo if has_logo else None,
        "logoData": logos.get(logo) if has_logo else None,
        "status": extra.get("status", "live"),
        "statusNote": extra.get("statusNote"),
        "summary": extra.get("summary"),
        "tagline": extra.get("tagline"),
        "types": extra.get("types", []),
        "features": extra.get("features", []),
        "genres": extra.get("genres", []),
        "attribution": extra.get("attribution", []),
        "cloudflare": extra.get("cloudflare"),
        "bundle": "sources/%s.stt" % source.get("path"),
        "preview": previews.get(source.get("path")),
        "chapters": max(
            [count or 0 for feed in (previews.get(source.get("path")) or {}).get("feeds", [])
             for count in feed.get("chapterCounts", [])] or [0]
        ),
    })

# The gate writes its verdict into docs/ because dist/ is scratch (deleted to
# keep the workspace inside its budget). dist/ is still honoured for a tree that
# has not been cleaned yet.
for candidate in (("docs", "conformance.json"), ("dist", "conformance.json")):
    try:
        conformance = json.loads(read(*candidate))
        break
    except FileNotFoundError:
        conformance = None

list_url = os.environ.get("CATALOG_LIST_URL", "")
site = {
    "conformance": conformance,
    "listName": catalog.get("listName") or "Suwatte Source List",
    "generatedAt": catalog.get("generatedAt"),
    "catalogVersion": catalog.get("catalogVersion"),
    "listUrl": list_url,
    "redirectBase": os.environ.get("CATALOG_REDIRECT_BASE", ""),
    "sources": sources,
    "previews": previews,
}

page = read("web", "index.html")
page = page.replace('<link rel="stylesheet" href="./main.css" />', "<style>\n%s\n</style>" % read("web", "main.css"))
page = page.replace('<link rel="stylesheet" href="./motion.css" />', "<style>\n%s\n</style>" % read("web", "motion.css"))
data = "<script>window.CATALOG = %s;</script>" % json.dumps(site, separators=(",", ":"))
page = page.replace('<script src="./catalog-data.js"></script>\n    <script src="./catalog.js"></script>',
                    data + "\n    <script>\n" + read("web", "catalog.js") + "\n</script>")
page = page.replace('<script src="./motion.js"></script>', "<script>\n%s\n</script>" % read("web", "motion.js"))
page = re.sub(r'(href|src)="/assets/', r'\1="./assets/', page)

with open(os.path.join(root, "docs", "index.html"), "w", encoding="utf-8") as handle:
    handle.write(page)
with open(os.path.join(root, "docs", "catalog-data.js"), "w", encoding="utf-8") as handle:
    handle.write("window.CATALOG = %s;\n" % json.dumps(site, separators=(",", ":")))
for name in ("main.css", "motion.css", "catalog.js", "motion.js"):
    with open(os.path.join(root, "docs", name), "w", encoding="utf-8") as handle:
        handle.write(read("web", name))

# The list the app installs: Compromisee's sources only, with an icon that exists.
publishable = [s for s in catalog.get("sources", []) if is_owned(s.get("path"))]
for source in publishable:
    source["thumbnail"] = listed_thumbnail(source.get("path")) or source.get("thumbnail")
with open(os.path.join(root, "docs", "sources.json"), "w", encoding="utf-8") as handle:
    json.dump({**catalog, "sources": publishable}, handle, separators=(",", ":"))

# One list per language, in a folder of its own: the app groups a list's runners
# only by the language each one declares, so a separate folder is what makes
# "English sources", "Thai sources", … appear as separate groups in the app.
by_language = {}
for source in catalog.get("sources", []):
    if not is_owned(source.get("path")):
        continue
    for code in source.get("languages") or []:
        by_language.setdefault(code, []).append({
            **source,
            "thumbnail": listed_thumbnail(source.get("path")) or source.get("thumbnail"),
        })

for code, members in by_language.items():
    slug = re.sub(r"[^a-z0-9]+", "-", str(code).lower())
    folder = os.path.join(root, "docs", "lang", slug)
    os.makedirs(folder, exist_ok=True)
    with open(os.path.join(folder, "sources.json"), "w", encoding="utf-8") as handle:
        json.dump({
            **catalog,
            "listName": "%s — %s" % (catalog.get("listName") or "Sources", code),
            "sources": members,
        }, handle, separators=(",", ":"))

# Only the previews the page can use are shipped: Compromisee's sources.
shipped_previews = {path: preview for path, preview in previews.items() if is_owned(path)}
with open(os.path.join(root, "docs", "catalog-data.js"), "w", encoding="utf-8") as handle:
    handle.write("window.CATALOG = %s;\n" % json.dumps({**site, "previews": shipped_previews}, separators=(",", ":")))

print("Built docs/index.html — %d source(s), %d home preview(s), %d logo(s), %d language list(s)." % (
    len(publishable), len(shipped_previews), sum(1 for s in sources if s["logo"]), len(by_language)))
EOF

if [ "${1:-}" = "--serve" ]; then
  port="${PORT:-8000}"
  echo "Serving docs/ at http://localhost:$port — Ctrl-C to stop."
  exec python3 -m http.server "$port" --directory docs
fi
