// Nén model Poly Haven (gltf gốc) thành GLB nhẹ: giảm lưới, meshopt, texture WebP.
// Chạy: node tools/optimize.mjs [--force]   (sau khi đã chạy node tools/fetch-polyhaven.mjs)
// Kết quả ghi vào assets/polyhaven/glb/<id>.glb, đó là thứ game load và thứ được commit.
import { readdirSync, existsSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(root, "assets/polyhaven/models"), out = join(root, "assets/polyhaven/glb");
const cli = join(root, "node_modules/@gltf-transform/cli/bin/cli.js");
const force = process.argv.includes("--force");

// Thực vật và đá quét 3D là asset chất lượng phim (0.3–5 triệu poly): [tỉ lệ đỉnh giữ lại, sai số tối đa], không khoá biên.
const RATIO = { island_tree_01: [0.06, 0.02], island_tree_02: [0.06, 0.02], island_tree_03: [0.05, 0.02], grass_medium_01: [0.1, 0.02],
  shrub_01: [0.06, 0.02], boulder_01: [0.01, 0.05], Lantern_01: [0.2, 0.02] };
// Đá/vách lưới liền khối: giảm theo sai số, khoá biên để mép không rách.
const ERR = { coast_rocks_01: 0.003, coast_rocks_02: 0.003, coast_rocks_03: 0.003, coastal_cliff_01: 0.003,
  coastal_cliff_02: 0.003, dead_tree_trunk: 0.002 };
// Bộ fort là kit nhiều mảnh: không flatten/join để còn lắp lại theo tên node.
const KIT = new Set(["modular_fort_01"]);

for (const id of readdirSync(src)) {
  const input = join(src, id, id + ".gltf"), dst = join(out, id + ".glb");
  if (!existsSync(input) || (existsSync(dst) && !force)) continue;
  const opts = ["--compress", "meshopt", "--texture-compress", "webp", "--texture-size", "1024", "--palette", "false", "--instance", "false"];
  if (RATIO[id]) opts.push("--simplify-ratio", String(RATIO[id][0]), "--simplify-error", String(RATIO[id][1]));
  else if (ERR[id]) opts.push("--simplify-error", String(ERR[id]), "--simplify-lock-border", "true");
  else opts.push("--simplify-error", "0.0005");
  if (KIT.has(id)) opts.push("--flatten", "false", "--join", "false");
  const r = spawnSync(process.execPath, [cli, "optimize", input, dst, ...opts], { encoding: "utf8" });
  if (r.status !== 0) { console.error(r.stdout, r.stderr); throw new Error("gltf-transform failed: " + id); }
  console.log(id.padEnd(20), (statSync(dst).size / 2 ** 20).toFixed(2) + " MB");
}
// Bản "lite" cho mức đồ hoạ Nhẹ (card tích hợp, điện thoại): lưới rất thấp, texture 512.
const LITE = { island_tree_01: [0.015, 0.06], island_tree_02: [0.015, 0.06], island_tree_03: [0.012, 0.06] };
for (const [id, [ratio, err]] of Object.entries(LITE)) {
  const input = join(src, id, id + ".gltf"), dst = join(out, id + "_lite.glb");
  if (!existsSync(input) || (existsSync(dst) && !force)) continue;
  const r = spawnSync(process.execPath, [cli, "optimize", input, dst, "--compress", "meshopt", "--texture-compress", "webp", "--texture-size", "512",
    "--palette", "false", "--instance", "false", "--simplify-ratio", String(ratio), "--simplify-error", String(err)], { encoding: "utf8" });
  if (r.status !== 0) { console.error(r.stdout, r.stderr); throw new Error("gltf-transform failed: " + id + " lite"); }
  console.log((id + "_lite").padEnd(20), (statSync(dst).size / 2 ** 20).toFixed(2) + " MB");
}
const total = readdirSync(out).reduce((s, f) => s + statSync(join(out, f)).size, 0);
console.log("Tổng GLB:", (total / 2 ** 20).toFixed(1), "MB");
