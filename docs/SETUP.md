# Hosting this catalog on GitHub Pages

Everything in this folder is static: `index.html`, `sources.json`, `assets/` and
the `sources/*.stt` bundles the app installs. No server, no worker, no redirects.

## One-time repository setup

1. **Settings → Pages → Build and deployment → Source: GitHub Actions.**
2. Push to `main`. `.github/workflows/pages.yml` builds the list and publishes
   this folder; the page lands at
   `https://<owner>.github.io/<repo>/`.
3. In Suwatte: **Settings → Sources → Manage Sources → Add source list** and paste

   ```
   https://<owner>.github.io/<repo>/sources.json
   ```

   The page's own *Add the list to Suwatte* button uses the same URL, so it works
   on the phone that has the app installed.

## Rebuilding the published files

`docs/` is generated — edit `web/` and `src/`, then:

```bash
npm install
npm run build          # rebuilds dist/ and docs/
```

The build writes `docs/index.html`, `docs/sources.json`, `docs/assets/`,
`docs/404.html`, `docs/.nojekyll` and `docs/main.css`. Commit the changes.

## Custom domain (optional)

Add a `docs/CNAME` file containing the domain, point a `CNAME` DNS record at
`<owner>.github.io`, and use `https://<domain>/sources.json` in Suwatte.

## Why `.nojekyll`

GitHub Pages otherwise runs Jekyll over the folder, which would drop files whose
names start with an underscore. The file is written by the build.
