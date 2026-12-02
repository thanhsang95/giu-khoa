// Tải asset CC0 từ Poly Haven về assets/polyhaven/. Chạy: node tools/fetch-polyhaven.mjs
// Bỏ qua file đã có, nên chạy lại được nhiều lần.
import { mkdir, writeFile, access } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "assets", "polyhaven");
const API = "https://api.polyhaven.com/files/";
const UA = { "User-Agent": "giu-khoa-game-fetch/1.0" };

export const MODELS = [
  "modular_fort_01", "large_castle_door", "large_iron_gate",
  "coastal_cliff_01", "coastal_cliff_02", "coast_rocks_01", "coast_rocks_02", "coast_rocks_03", "boulder_01",
  "island_tree_01", "island_tree_02", "island_tree_03", "shrub_01", "shrub_02", "fern_02", "grass_medium_01",
  "Lantern_01", "stone_fire_pit", "gothic_statue", "dead_tree_trunk", "rock_face_01", "rock_face_02",
];
export const TEXTURES = ["leafy_grass", "coast_sand_01", "cobblestone_floor_01", "rock_ground"];
export const HDRI = "kloofendal_48d_partly_cloudy_puresky";
const RES = process.env.PH_RES || "1k";

const exists = p => access(p).then(() => true, () => false);
async function json(url) { const r = await fetch(url, { headers: UA }); if (!r.ok) throw new Error(url + " " + r.status); return r.json(); }
async function download(url, out) {
  if (await exists(out)) return false;
  const r = await fetch(url, { headers: UA }); if (!r.ok) throw new Error(url + " " + r.status);
  await mkdir(dirname(out), { recursive: true }); await writeFile(out, Buffer.from(await r.arrayBuffer())); return true;
}

async function fetchModel(id) {
  const f = await json(API + id), g = f.gltf[RES] || f.gltf["1k"];
  const dir = join(ROOT, "models", id);
  await download(g.gltf.url, join(dir, id + ".gltf"));
  await Promise.all(Object.entries(g.gltf.include || {}).map(([rel, v]) => download(v.url, join(dir, rel))));
}
async function fetchTexture(id) {
  const f = await json(API + id), dir = join(ROOT, "textures", id);
  for (const [key, name] of [["Diffuse", "diff"], ["nor_gl", "nor"], ["arm", "arm"]]) {
    const v = f[key] && f[key][RES] && f[key][RES].jpg; if (v) await download(v.url, join(dir, name + ".jpg"));
  }
}
async function fetchHdri(id) {
  const f = await json(API + id); await download(f.hdri["2k"].hdr.url, join(ROOT, "hdri", id + ".hdr"));
}

for (const id of MODELS) { process.stdout.write("model " + id + "... "); await fetchModel(id); console.log("ok"); }
for (const id of TEXTURES) { process.stdout.write("texture " + id + "... "); await fetchTexture(id); console.log("ok"); }
process.stdout.write("hdri " + HDRI + "... "); await fetchHdri(HDRI); console.log("ok");
