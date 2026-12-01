import { emulateSourceEntry } from "@suwatte/toolchain/emulator";

const slug = process.argv[2] ?? "sushiscan";

async function main() {
  const keepAlive = setInterval(() => undefined, 1000);
  const mod = await import(`../src/sources/${slug}/index`);
  const s: any = emulateSourceEntry(mod);
  try {
    const list = await s.getItemList({ key: "popular" }, 1);
    console.log("items", list.items.length);
    console.log(JSON.stringify(list.items.slice(0, 2), null, 1));
    const search = await s.getSearchResults({ query: "the" }, 1).catch((e: any) => ({ items: [], e }));
    console.log("search", search.items.length, JSON.stringify(search.items?.slice(0, 1)));
    if (list.items.length) {
      const c = await s
        .getContent(list.items[0].id)
        .catch((e: any) => {
          console.log("content err:", String(e).slice(0, 160), "URL:", e?.req?.url ?? "");
          return null;
        });
      if (c) console.log("content ok:", c.title, c.webUrl);
    }
  } catch (error: any) {
    console.log("ERR", String(error).slice(0, 200));
  }
  clearInterval(keepAlive);
}

main();
