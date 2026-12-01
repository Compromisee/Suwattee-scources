/**
 * Cloudflare Worker / Pages Function for the redirect half of this list.
 *
 *   /add?source=<path>   → 302 suwatte://AddSourceFromList?list=…&source=…
 *   /add-list            → 302 suwatte://AddSourceList?list=…
 *   /list.json           → the served sources.json, with CORS
 *   anything else        → the static site (env.ASSETS)
 *
 * A 302 into a custom scheme is what makes an ordinary https link openable from
 * a QR code, a chat app or a link shortener, where `suwatte://` is not a link.
 * The worker never proxies source traffic: sources talk to the sites directly.
 */
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const listUrl = new URL("/sources.json", url).toString();

    if (url.pathname === "/add" || url.pathname === "/add/") {
      const source = url.searchParams.get("source") ?? "";
      const list = url.searchParams.get("list") ?? listUrl;
      const target = source
        ? `suwatte://AddSourceFromList?list=${encodeURIComponent(list)}&source=${encodeURIComponent(source)}`
        : `suwatte://AddSourceList?list=${encodeURIComponent(list)}`;
      return Response.redirect(target, 302);
    }

    if (url.pathname === "/add-list" || url.pathname === "/add-list/") {
      const list = url.searchParams.get("list") ?? listUrl;
      return Response.redirect(`suwatte://AddSourceList?list=${encodeURIComponent(list)}`, 302);
    }

    if (url.pathname === "/health") {
      return new Response(JSON.stringify({ ok: true, list: listUrl }), {
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
      });
    }

    if (!env || !env.ASSETS) {
      return new Response("This worker expects a static-assets binding named ASSETS.", { status: 500 });
    }
    return env.ASSETS.fetch(request);
  },
};
