import { emulateSourceEntry } from "@suwatte/toolchain/emulator";

async function main() {
  const keepAlive = setInterval(() => undefined, 1000);
  const mod = await import(`../src/sources/${process.argv[2] ?? "sushiscan"}/index`);
  const s: any = emulateSourceEntry(mod);
  const list = await s.getItemList({ key: "popular" }, 1);
  try {
    await s.getContent(list.items[0].id);
  } catch (error: any) {
    console.log("message:", String(error).slice(0, 120));
    console.log("keys:", Object.keys(error));
    console.log("request url:", error.request?.url ?? error.req?.url ?? error.request?.urlString);
    console.log("status:", error.response?.status ?? error.res?.status);
  }
  clearInterval(keepAlive);
}
main();
