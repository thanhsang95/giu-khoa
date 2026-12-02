/* Tải asset: GLB Poly Haven, HDRI, texture terrain và model nhân vật (GLB người dùng hoặc placeholder). */
import * as T from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { RGBELoader } from "three/addons/loaders/RGBELoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";

export const manager = new T.LoadingManager();
const gltfLoader = new GLTFLoader(manager).setMeshoptDecoder(MeshoptDecoder);
const texLoader = new T.TextureLoader(manager);
const hdrLoader = new RGBELoader(manager);
// GLB nhân vật có thể không tồn tại; dùng loader riêng để 404 không làm hỏng thanh tiến trình.
const quietLoader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);

const cache = new Map();
export const PH = id => "assets/polyhaven/glb/" + id + ".glb";

export function loadGLB(url) {
  if (!cache.has(url)) cache.set(url, gltfLoader.loadAsync(url));
  return cache.get(url);
}
export function loadHDR(url) { return hdrLoader.loadAsync(url); }
export function loadTex(url, { srgb = false, repeat = true } = {}) {
  const t = texLoader.load(url);
  if (srgb) t.colorSpace = T.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = T.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/* Model nhân vật. assets/manifest.json khai báo từng slot; file GLB đặt ở assets/characters/<slot>.glb.
   Thiếu file thì dùng placeholder trong manifest, không có placeholder thì actors.js dựng hình bằng code. */
export const characters = { manifest: null, models: {} };

export async function loadCharacters() {
  const man = await fetch("assets/manifest.json").then(r => r.json());
  characters.manifest = man;
  const slots = [...Object.values(man.guardians), ...Object.values(man.monsters), man.boss];
  await Promise.all(slots.map(async s => {
    let g = null, custom = false;
    try { g = await quietLoader.loadAsync("assets/characters/" + s.slot + ".glb"); custom = true; } catch (_) { }
    if (!g && s.placeholder) { try { g = await loadGLB(s.placeholder.file); } catch (_) { } }
    if (g) characters.models[s.slot] = { gltf: g, custom, cfg: custom ? s : { ...s, ...s.placeholder } };
  }));
  return characters;
}
