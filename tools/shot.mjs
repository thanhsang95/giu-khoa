// Chụp ảnh trang bằng Chrome headless dùng GPU thật (ANGLE D3D11 trên Windows).
// node tools/shot.mjs <url> <out.png> [waitTitle=ready] [width=1280] [height=720]
// SHOT_EVAL: JS chạy trong trang trước khi chụp; SHOT_WAIT: ms chờ sau SHOT_EVAL; SHOT_SW=1: dùng SwiftShader.
import { chromium } from "playwright";
const [url, out, waitTitle = "ready", w = "1280", h = "720"] = process.argv.slice(2);
const sw = process.env.SHOT_SW === "1";
const browser = await chromium.launch(sw
  ? { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] }
  : { channel: "chrome", args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist", "--enable-webgl"] });
const page = await browser.newPage({ viewport: { width: +w, height: +h } });
const logs = [];
page.on("console", m => logs.push(`[${m.type()}] ${m.text()}`));
page.on("pageerror", e => logs.push(`[pageerror] ${e.message}`));
await page.goto(url);
await page.waitForFunction(t => document.title === t || document.title.startsWith("error"), waitTitle, { timeout: +(process.env.SHOT_TIMEOUT || 90000) }).catch(() => logs.push("[timeout] title=" + waitTitle));
if (process.env.SHOT_EVAL) { const r = await page.evaluate(process.env.SHOT_EVAL); if (r !== undefined) logs.push("[eval] " + JSON.stringify(r)); await page.waitForTimeout(+(process.env.SHOT_WAIT || 1500)); }
await page.screenshot({ path: out, timeout: 60000 });
console.log(logs.filter(l => !l.includes("GPU stall")).join("\n"));
await browser.close();
