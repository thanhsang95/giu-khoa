/* Thế giới: đảo ven biển với pháo đài Kho Khoá, Cổng Rò Rỉ dưới vách đá phía bắc, đấu trường đá lát ở giữa.
   Asset Poly Haven (CC0) đã nén sẵn trong assets/polyhaven/glb. Bố cục mặt bằng giữ như bản gốc. */
import * as T from "three";
import { loadGLB, loadHDR, loadTex, PH } from "./assets.js";

export function hash(x, z) { const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return s - Math.floor(s) }
export function vnoise(x, z) { const xi = Math.floor(x), zi = Math.floor(z), xf = x - xi, zf = z - zi, u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf); const a = hash(xi, zi), b = hash(xi + 1, zi), c = hash(xi, zi + 1), d = hash(xi + 1, zi + 1); return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v }
export const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) };
export function islandR(x, z) { const dx = x, dz = z + 4, a = Math.atan2(dz, dx); return Math.hypot(dx, dz) - (4 * Math.sin(a * 3) + 3 * Math.cos(a * 5)) }
export const PLAZA = new T.Vector3(0, 0, 14), PORTAL = new T.Vector3(0, 0, -22), ARENA = new T.Vector3(0, 0, -12);
export const FORT_Z = 31;
// Mặt đất: đảo thấp, đấu trường và sân trước pháo đài được san phẳng.
export function H(x, z) {
  const r = islandR(x, z), land = 1 - smooth(40, 55, r); let h = -2.4 + land * 3.6 + land * (vnoise(x * .07, z * .07) - .5) * .8 + (1 - land) * (vnoise(x * .2, z * .2) - .5) * .4;
  const da = Math.hypot(x - ARENA.x, z - ARENA.z); const flat = 1 - smooth(10, 16, da); h = h * (1 - flat) + 1.15 * flat;
  const ff = (1 - smooth(24, 32, Math.abs(x))) * (1 - smooth(6, 12, Math.abs(z - FORT_Z - 2))); return h * (1 - ff) + 1.25 * ff;
}
// Đường lát đá từ sân Kho Khoá tới đấu trường (giống bản gốc).
export const PATH = []; for (let t = 0; t <= 1; t += 1 / 40) PATH.push(new T.Vector2(Math.sin(t * 3) * 2.5, PLAZA.z - 2 - (PLAZA.z - 2 - (ARENA.z + 9)) * t));
function pathDist(x, z) { let d = 1e9; for (const p of PATH) d = Math.min(d, Math.hypot(x - p.x, z - p.y)); return d }

const v3 = new T.Vector3(), box = new T.Box3();

/* Chuẩn bị một model tĩnh: bật bóng, đổi lá cây từ BLEND sang alphaTest để không lỗi sắp xếp. */
function prep(root, { cast = true, receive = true } = {}) {
  root.traverse(o => {
    if (!o.isMesh) return; o.castShadow = cast; o.receiveShadow = receive;
    const m = o.material; if (m && m.transparent && m.map) { m.transparent = false; m.alphaTest = .45; m.depthWrite = true; m.side = T.DoubleSide; }
  });
  return root;
}
/* Đặt model sao cho đáy chạm mặt đất tại (x,z). */
function placeOnGround(obj, x, z, { rotY = 0, scale = 1, sink = 0, y = null } = {}) {
  obj.rotation.y = rotY; obj.scale.setScalar(scale); obj.position.set(0, 0, 0); obj.updateMatrixWorld(true);
  box.setFromObject(obj); box.getCenter(v3);
  obj.position.set(x - v3.x, (y == null ? H(x, z) : y) - box.min.y - sink, z - v3.z); return obj;
}
/* Gom các mesh trong GLB thành InstancedMesh, một cái cho mỗi material. */
function instanced(gltf, mats, { cast = true } = {}) {
  const parts = []; gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse(o => { if (o.isMesh) parts.push(o) });
  const group = new T.Group(), d = new T.Object3D(), m4 = new T.Matrix4();
  for (const p of parts) {
    const im = new T.InstancedMesh(p.geometry, p.material, mats.length); im.castShadow = cast; im.receiveShadow = true;
    mats.forEach((mx, i) => im.setMatrixAt(i, m4.multiplyMatrices(mx, p.matrixWorld)));
    im.computeBoundingSphere(); group.add(im);
  }
  prep(group, { cast }); group.traverse(o => { if (o.isMesh) o.castShadow = cast });
  return group;
}

/* Vật liệu địa hình: trộn 4 bộ texture PBR (cát, cỏ, đá lát, đá) theo trọng số từng đỉnh. */
function terrainMaterial(tex) {
  const mat = new T.MeshStandardMaterial({ map: tex.grass.d, normalMap: tex.grass.n, roughness: .92, metalness: 0 });
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, {
      tSand: { value: tex.sand.d }, tGrass: { value: tex.grass.d }, tCobble: { value: tex.cobble.d }, tRock: { value: tex.rock.d },
      nSand: { value: tex.sand.n }, nGrass: { value: tex.grass.n }, nCobble: { value: tex.cobble.n }, nRock: { value: tex.rock.n }
    });
    sh.vertexShader = "attribute vec4 splat;\nvarying vec4 vSplat;\n" + sh.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\nvSplat = splat;");
    const head = "uniform sampler2D tSand,tGrass,tCobble,tRock,nSand,nGrass,nCobble,nRock;\nvarying vec4 vSplat;\n" +
      "const vec4 TILE = vec4(1.0, 1.0, 1.4, 0.6);\n" +
      "vec4 splatW(){ vec4 w = vSplat; return w / max(1e-3, w.x+w.y+w.z+w.w); }\n";
    sh.fragmentShader = head + sh.fragmentShader
      .replace("#include <map_fragment>", `
        vec4 sw = splatW(); vec2 uvB = vMapUv;
        vec3 cS = texture2D(tSand, uvB*TILE.x).rgb, cG = texture2D(tGrass, uvB*TILE.y).rgb * vec3(0.66, 0.8, 0.46), cC = texture2D(tCobble, uvB*TILE.z).rgb, cR = texture2D(tRock, uvB*TILE.w).rgb;
        float macro = dot(texture2D(tGrass, uvB*0.071).rgb, vec3(0.333)) * 0.6 + dot(texture2D(tRock, uvB*0.043).rgb, vec3(0.333)) * 0.4;
        float gl = dot(cG, vec3(0.333)); cG = mix(vec3(gl), cG, 1.12);
        diffuseColor.rgb *= (cS*sw.x + cG*sw.y + cC*sw.z + cR*sw.w) * (0.72 + 0.62*macro);`)
      .replace("vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;", `
        vec3 mapN = (texture2D(nSand, vNormalMapUv*TILE.x).xyz*sw.x + texture2D(nGrass, vNormalMapUv*TILE.y).xyz*sw.y
                   + texture2D(nCobble, vNormalMapUv*TILE.z).xyz*sw.z + texture2D(nRock, vNormalMapUv*TILE.w).xyz*sw.w) * 2.0 - 1.0;`)
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = dot(sw, vec4(0.88, 0.95, 0.78, 0.9));");
  };
  return mat;
}

/* Tìm hướng mặt trời trong HDRI (điểm sáng nhất nửa trên) để đèn và bóng khớp với bầu trời. */
function sunFromHDR(tex) {
  const { data, width: w, height: h } = tex.image; let best = -1, bx = 0, by = 0;
  const f = data instanceof Uint16Array ? T.DataUtils.fromHalfFloat : x => x;
  for (let y = 0; y < h / 2; y += 2) for (let x = 0; x < w; x += 2) {
    const i = (y * w + x) * 4, l = f(data[i]) * .3 + f(data[i + 1]) * .6 + f(data[i + 2]) * .1; if (l > best) { best = l; bx = x; by = y }
  }
  const u = (bx + .5) / w, v = 1 - (by + .5) / h, lat = (v - .5) * Math.PI, lon = (u - .5) * 2 * Math.PI;
  return new T.Vector3(Math.cos(lat) * Math.cos(lon), Math.sin(lat), Math.cos(lat) * Math.sin(lon)).normalize();
}

export async function buildWorld({ scene, quality }) {
  const hi = quality === "high", lite = quality === "light"; // light: card tích hợp, điện thoại
  const W = { colliders: [], occluders: [], fires: [], signs: [], torches: [], update: null };

  /* ---------- trời, ánh sáng, sương ---------- */
  const hdr = await loadHDR("assets/polyhaven/hdri/kloofendal_48d_partly_cloudy_puresky.hdr");
  hdr.mapping = T.EquirectangularReflectionMapping;
  // Xoay HDRI để mặt trời nằm phía đông nam, chiếu xiên vào đấu trường khi người chơi nhìn về cổng phía bắc.
  const sun0 = sunFromHDR(hdr), want = Math.atan2(.55, .6), have = Math.atan2(sun0.z, sun0.x), rot = have - want;
  scene.background = hdr; scene.environment = hdr;
  scene.backgroundRotation.set(0, rot, 0); scene.environmentRotation.set(0, rot, 0);
  const sunDir = sun0.clone().applyAxisAngle(new T.Vector3(0, 1, 0), -rot);
  sunDir.y = Math.max(.35, sunDir.y); sunDir.normalize();
  W.sunDir = sunDir;
  const HORIZON = new T.Color(0xC8D3DC); scene.fog = new T.Fog(HORIZON.clone(), 90, 260); W.horizon = HORIZON;
  const sun = new T.DirectionalLight(0xFFF1DC, 2.6); sun.castShadow = true; const sm = hi ? 4096 : lite ? 1024 : 2048; sun.shadow.mapSize.set(sm, sm);
  Object.assign(sun.shadow.camera, { left: -34, right: 34, top: 34, bottom: -34, near: 1, far: 160 }); sun.shadow.bias = -.0004; sun.shadow.normalBias = .04;
  scene.add(sun, sun.target); W.sun = sun;

  /* ---------- địa hình ---------- */
  const tx = id => ({ d: loadTex(`assets/polyhaven/textures/${id}/diff.jpg`, { srgb: true }), n: loadTex(`assets/polyhaven/textures/${id}/nor.jpg`) });
  const tex = { sand: tx("coast_sand_01"), grass: tx("leafy_grass"), cobble: tx("cobblestone_floor_01"), rock: tx("rock_ground") };
  {
    const N = hi ? 260 : lite ? 110 : 170, g = new T.PlaneGeometry(220, 220, N, N); g.rotateX(-Math.PI / 2);
    const p = g.attributes.position, uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i) - 4; p.setY(i, H(x, z)); p.setZ(i, z); uv.setXY(i, x / 4, z / 4); }
    g.computeVertexNormals();
    const nrm = g.attributes.normal, sp = new Float32Array(p.count * 4);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i), h = p.getY(i), ny = nrm.getY(i), n1 = vnoise(x * .35, z * .35), n2 = vnoise(x * .9 + 7, z * .9);
      const da = Math.hypot(x - ARENA.x, z - ARENA.z), dp = Math.hypot(x - PLAZA.x, (z - PLAZA.z) * 1.1), pd = pathDist(x, z);
      let sand = 1 - smooth(.25, .75 + n1 * .3, h);
      let cobble = Math.max(1 - smooth(10.5 + n2 * 1.5, 13, da), 1 - smooth(7 + n2, 9.5, dp), 1 - smooth(1.1 + n2 * .5, 1.9, pd));
      cobble = Math.max(cobble, (1 - smooth(25, 27, Math.abs(x))) * (1 - smooth(3, 5.5, Math.abs(z - FORT_Z + 4.5))));
      let rock = Math.max(smooth(.92, .78, ny), smooth(.62, .8, n1) * .5 * (1 - sand));
      cobble *= 1 - sand; rock *= 1 - cobble;
      const grass = Math.max(0, 1 - sand - cobble - rock) * (.6 + n2 * .6);
      sp.set([sand, grass, cobble, rock], i * 4);
    }
    g.setAttribute("splat", new T.BufferAttribute(sp, 4));
    const ground = new T.Mesh(g, terrainMaterial(tex)); ground.receiveShadow = true; scene.add(ground); W.ground = ground;
  }

  /* ---------- biển ---------- */
  {
    const wn = loadTex("assets/vendor/waternormals.jpg"); wn.repeat.set(24, 24);
    const g = new T.PlaneGeometry(700, 700, 120, 120); g.rotateX(-Math.PI / 2);
    const m = new T.MeshStandardMaterial({ color: 0x0B4A5C, roughness: .06, metalness: 0, normalMap: wn, normalScale: new T.Vector2(.45, .45), transparent: true, opacity: .86, envMapIntensity: 1.1 });
    const water = new T.Mesh(g, m); water.position.y = -.08; water.receiveShadow = true; scene.add(water);
    const base = Float32Array.from(g.attributes.position.array);
    W.water = { mesh: water, base, wn };
  }

  /* ---------- tải song song mọi model ---------- */
  const ids = ["modular_fort_01", "large_castle_door", "large_iron_gate", "coastal_cliff_01", "coast_rocks_01", "coast_rocks_02", "coast_rocks_03",
    "boulder_01", ...["island_tree_01", "island_tree_02", "island_tree_03"].map(id => lite ? id + "_lite" : id), "shrub_01", "shrub_02", "fern_02", "grass_medium_01", "Lantern_01", "stone_fire_pit", "gothic_statue", "rock_face_01", "rock_face_02"];
  const G = Object.fromEntries(await Promise.all(ids.map(async id => [id, await loadGLB(PH(id))])));
  const C = id => prep(G[id].scene.clone(true));

  /* ---------- Kho Khoá: pháo đài lắp từ bộ kit ---------- */
  {
    const kit = {}; G.modular_fort_01.scene.updateMatrixWorld(true);
    G.modular_fort_01.scene.traverse(o => { if (o.name.startsWith("modular_fort_01_")) kit[o.name.replace("modular_fort_01_", "")] = o; });
    const fort = new T.Group(); fort.name = "fort";
    const piece = (name, x, z, rotY, scale = 1) => {
      const src = kit[name]; if (!src) return null; const m = prep(src.clone(true)); // giữ scale của node: meshopt lượng tử hoá đỉnh và bù bằng scale này
      const holder = new T.Group(); holder.add(m); placeOnGround(holder, x, z, { rotY, scale, sink: .35 }); fort.add(holder); return holder;
    };
    const L = 14.8 * .9, gw = 7.4 * .9;
    piece("wall_thin_gate_01", 0, FORT_Z, Math.PI / 2, .9);
    piece("wall_thin_straight_01", -(gw + L) / 2, FORT_Z, Math.PI / 2, .9);
    piece("wall_thin_straight_02", (gw + L) / 2, FORT_Z, Math.PI / 2, .9);
    const tx0 = gw / 2 + L + 3.2;
    piece("tower_round", -tx0, FORT_Z + 1.5, 0, .62); piece("tower_round", tx0, FORT_Z + 1.5, Math.PI, .62);
    piece("wall_thin_straight_03", -tx0 - 1, FORT_Z + 11, 0, .9); piece("wall_thin_straight_04", tx0 + 1, FORT_Z + 11, 0, .9);
    scene.add(fort); fort.traverse(o => { if (o.isMesh) W.occluders.push(o) });
    for (let x = -tx0 - 4; x <= tx0 + 4; x += 2.2) W.colliders.push({ x, z: FORT_Z, r: 1.6 });
    W.colliders.push({ x: -tx0, z: FORT_Z + 1.5, r: 5.2 }, { x: tx0, z: FORT_Z + 1.5, r: 5.2 });
    const door = C("large_castle_door"); placeOnGround(door, 0, FORT_Z - 1.25, { scale: 1.55 }); scene.add(door);
    // Biểu tượng chìa khoá vàng nổi trên cổng.
    const gold = new T.MeshStandardMaterial({ color: 0xE2B04A, metalness: 1, roughness: .22, emissive: 0x3A2400, emissiveIntensity: .4 });
    const key = new T.Group(), km = (geo, x, y) => { const m = new T.Mesh(geo, gold); m.position.set(x, y, 0); m.castShadow = true; key.add(m); return m; };
    km(new T.TorusGeometry(.75, .2, 20, 48), 0, .9); km(new T.CylinderGeometry(.13, .13, 2.2, 24), 0, -.6);
    km(new T.BoxGeometry(.55, .22, .22), .32, -1.4); km(new T.BoxGeometry(.4, .22, .22), .25, -1);
    key.position.set(0, H(0, FORT_Z) + 11.5, FORT_Z - 1); scene.add(key); W.keyEmblem = key;
    W.signs.push({ text: "Kho Khoá", pos: new T.Vector3(0, H(0, FORT_Z) + 13.4, FORT_Z - 1) });
    // Tượng hộ vệ hai bên cổng.
    [-1, 1].forEach(sd => { const s = C("gothic_statue"); placeOnGround(s, sd * 6.2, FORT_Z - 4.2, { rotY: Math.PI + sd * .25, scale: 1.25 }); scene.add(s); W.colliders.push({ x: sd * 6.2, z: FORT_Z - 4.2, r: 1 }) });
  }

  /* ---------- Cổng Rò Rỉ dưới vách đá ---------- */
  // Cổng là một cổng thành cổ bị vùi trong vách đá; khe nứt năng lượng lấp đầy ô vòm, đủ cao cho rồng 6.5 m chui ra.
  // Mọi shader của cổng dùng chung portalU (t, boss) nên chỉ cần W.update đặt hai giá trị đó.
  const NOISE = `
    float h3(vec3 p){ p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
    float n3(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f);
      return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y),
                 mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z); }
    float fbm(vec3 p){ float s = 0., a = .5; for (int i = 0; i < 4; i++) { s += a * n3(p); p = p * 2.03 + 1.7; a *= .5; } return s; }
    // Khoảng cách có dấu tới mép ô vòm (chữ nhật + nửa tròn), x tính từ tâm, y từ chân cổng.
    float archD(vec2 p, float a, float hs){ return p.y < hs ? max(abs(p.x) - a, -p.y) : length(vec2(p.x, p.y - hs)) - a; }
    vec3 leakCol(float k, float boss){ // k: 0 tối sâu, 1 lõi nóng
      vec3 v = mix(mix(vec3(.03,.0,.07), vec3(.36,.1,.95), smoothstep(0.,.55,k)), vec3(.92,.72,1.), smoothstep(.55,1.,k));
      vec3 r = mix(mix(vec3(.08,.0,.0), vec3(.95,.13,.02), smoothstep(0.,.55,k)), vec3(1.,.55,.22), smoothstep(.55,1.,k));
      return mix(v, r, boss); }
`;
  const portalU = { t: { value: 0 }, boss: { value: 0 } }; W.portalU = portalU;
  {
    const gy = H(PORTAL.x, PORTAL.z), GS = 1.55, gateZ = PORTAL.z - 3.4;
    // Ô vòm của wall_thin_gate_01 ở scale GS: nửa rộng OA, chân vòm cao OS (đo trên ảnh chụp).
    const OA = 2.95, OS = 5.6, OH = OS + OA;
    // Vách đá kéo cao hơn để trùm lên cổng; thu ngắn và cắm chân xuống dưới mặt nước để mặt dưới lõm của vách không lộ ra như đá bay.
    const cliff = C("coastal_cliff_01"); placeOnGround(cliff, 0, PORTAL.z - 12); cliff.scale.set(.66, 2.3, 1);
    cliff.updateMatrixWorld(true); box.setFromObject(cliff); cliff.position.y += -3.6 - box.min.y; scene.add(cliff);

    // Cổng đá: mảnh cổng của bộ fort, phóng to và nhuộm tối, có vết nứt phát sáng lan ra từ mép vòm.
    const kit = {}; G.modular_fort_01.scene.traverse(o => { if (o.name === "modular_fort_01_wall_thin_gate_01" || o.name === "modular_fort_01_wall_thin_straight_04") kit[o.name.slice(16)] = o; });
    const crackU = { t: portalU.t, boss: portalU.boss, gO: { value: new T.Vector3(PORTAL.x, gy, gateZ) }, gA: { value: new T.Vector2(OA, OS) } };
    const ruin = m => {
      m = m.clone(); m.color.multiply(new T.Color(.5, .48, .53)); m.roughness = 1;
      m.onBeforeCompile = sh => {
        Object.assign(sh.uniforms, crackU);
        sh.vertexShader = "varying vec3 vWP;\n" + sh.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz;");
        sh.fragmentShader = "uniform float t, boss; uniform vec3 gO; uniform vec2 gA; varying vec3 vWP;\n" + NOISE + sh.fragmentShader.replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
          { vec3 q = vWP - gO; float d = max(archD(q.xy, gA.x, gA.y), 0.) + max(-q.z - 1.6, 0.) * .5;
            float reach = 1.4 + boss * .9, fall = exp(-d / reach);
            float n = fbm(vWP * vec3(.9, 1.1, .9)), c = pow(1. - abs(n * 2. - 1.), 22.) + .5 * pow(1. - abs(fbm(vWP * 2.3 + 4.) * 2. - 1.), 30.);
            float pulse = .55 + .45 * sin(t * 2.2 - d * 2.5);
            totalEmissiveRadiance += leakCol(.8, boss) * c * fall * pulse * (3.5 + boss * 1.2) + leakCol(.4, boss) * exp(-d * 1.6) * .08; }`);
      };
      return m;
    };
    const ruinMats = new Map(), stone = (name, x, z, rotY, scale, sink = .5) => {
      const m = prep(kit[name].clone(true)); m.traverse(o => { if (o.isMesh) { if (!ruinMats.has(o.material)) ruinMats.set(o.material, ruin(o.material)); o.material = ruinMats.get(o.material) } });
      const holder = new T.Group(); holder.add(m); placeOnGround(holder, x, z, { rotY, scale, sink, y: gy }); scene.add(holder); return holder;
    };
    const gh = stone("wall_thin_gate_01", PORTAL.x, gateZ, Math.PI / 2, GS);
    box.setFromObject(gh); const front = box.max.z, top = box.max.y;
    // Hai đoạn tường đổ nghiêng về phía vách, đầu tường chìm vào đá.
    [-1, 1].forEach(sd => { const w = stone("wall_thin_straight_04", sd * 9.6, gateZ - 2.4, Math.PI / 2 - sd * .5, 1.25, 2.2); w.rotation.z = sd * .05; });

    // Khối đá trồi hai bên và phía trên để cổng như khoét vào vách.
    const rock = (id, x, z, h, rotY, sink = .6, y = null) => { const r = C(id); r.traverse(o => { if (o.isMesh) { o.material = o.material.clone(); o.material.color.multiply(new T.Color(.6, .58, .6)); } }); box.setFromObject(r); const s = h / (box.max.y - box.min.y); placeOnGround(r, x, z, { rotY, scale: s, sink, y });
      // Đất dốc dưới khối đá: hạ theo điểm thấp nhất trong đáy, không chỉ theo tâm, để mép đáy không hở.
      if (y == null) { box.setFromObject(r); let lo = 1e9; for (let i = 0; i <= 4; i++) for (let k = 0; k <= 4; k++) lo = Math.min(lo, H(box.min.x + (box.max.x - box.min.x) * i / 4, box.min.z + (box.max.z - box.min.z) * k / 4)); r.position.y += lo - sink - box.min.y; }
      scene.add(r); return r; };
    // Chìm sâu 5 m: chân các khối đá quét bị khoét lõm, chìm nông thì mép đáy treo lơ lửng trên cỏ.
    rock("rock_face_02", -10.6, gateZ - 3.8, 19, .35, 5); rock("rock_face_02", 8.6, gateZ - 1.6, 18, -.4, 5);
    rock("rock_face_02", 15.5, gateZ - 4.5, 18, -.35, 7); rock("rock_face_01", -16, gateZ - 4.5, 15, .7, 5);
    rock("rock_face_01", 0, gateZ - 4.2, 9, 0, 0, top - 3.2);
    // Đá đổ nát dưới chân cổng (boulder_01 ~54k tam giác mỗi khối nên chỉ đặt hai).
    [[-5.4, 1.4, 1.1, .4], [5.6, .8, 1.2, 2.1]].forEach(([x, dz, s, ry]) => { const b = C("boulder_01"); placeOnGround(b, x, front + dz, { rotY: ry, scale: s * 1.9, sink: s * .4 }); scene.add(b) });

    // Song sắt cổng bị kéo dở lên, lệch một bên như xích đã đứt; xích còn lại treo lủng lẳng.
    const port = C("large_iron_gate"); box.setFromObject(port); const ps = (OA * 2 + .6) / (box.max.x - box.min.x);
    port.scale.set(ps, ps * .55, ps); port.position.set(0, 0, 0); port.updateMatrixWorld(true); box.setFromObject(port);
    port.position.set(PORTAL.x + .25 - (box.min.x + box.max.x) / 2, gy + OS + .5 - box.min.y, front - .9 - (box.min.z + box.max.z) / 2); port.rotation.z = .06; port.position.x += .25; scene.add(port);
    const chainMat = new T.MeshStandardMaterial({ color: 0x2A2724, metalness: .9, roughness: .55 });
    const link = new T.TorusGeometry(.13, .035, 6, 12), N = 26, chains = new T.InstancedMesh(link, chainMat, N * 2); chains.castShadow = true;
    const chainTop = [new T.Vector3(-OA + .5, gy + OS + .1, front - .55), new T.Vector3(OA - .4, gy + OS + .45, front - .55)];
    W.portalChains = { mesh: chains, top: chainTop, n: N }; scene.add(chains);

    // Khe nứt rò rỉ: lớp chính trong lòng vòm (mây năng lượng xoáy vào hun hút + gân sét), lớp màn sương phát sáng ngay mép trước.
    const PW = OA * 2 + .5, PH = OH + .3;
    const vs = "varying vec2 vU; void main(){ vU = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }";
    const riftU = { t: portalU.t, boss: portalU.boss, sz: { value: new T.Vector2(PW, PH) }, arch: { value: new T.Vector2(OA - .05, OS) } };
    const rift = new T.Mesh(new T.PlaneGeometry(PW, PH), new T.ShaderMaterial({
      uniforms: riftU, transparent: true, depthWrite: false, vertexShader: vs,
      fragmentShader: `uniform float t, boss; uniform vec2 sz, arch; varying vec2 vU;` + NOISE + `
        void main(){
          vec2 p = (vU - vec2(.5, 0.)) * sz; float d = archD(p, arch.x, arch.y);
          float mask = smoothstep(.12, -.25, d);
          vec2 q = p - vec2(0., arch.y * .78); float r = length(q * vec2(1., .82)), ang = atan(q.y, q.x);
          // toạ độ đường hầm: càng gần tâm càng sâu, cuộn dần vào trong
          vec2 tu = vec2(ang * .9549, 2.2 / (r + .45) + t * .45);
          float cl = fbm(vec3(cos(ang) * 1.6 + tu.y * .35, sin(ang) * 1.6, tu.y * .8));
          vec3 wp = vec3(p * .55, t * .12); float warp = fbm(wp + vec3(0., -t * .25, 0.));
          float vein = pow(1. - abs(fbm(vec3(p * .7 + warp * 1.8, t * .2)) * 2. - 1.), 14.);
          float vein2 = pow(1. - abs(fbm(vec3(p * 1.6 - warp, t * .35 + 3.)) * 2. - 1.), 22.) * smoothstep(.5, 2.5, r);
          float depth = smoothstep(.2, 3.2, r);
          float k = .04 + cl * cl * .7 * depth + vein * .45 + vein2 * .25;
          float rim = exp(-abs(d) * 3.5) * (.7 + .3 * sin(t * 3. + p.y * 1.5));
          float fl = .9 + .1 * sin(t * 7.3) * sin(t * 3.1 + 1.);
          vec3 c = leakCol(clamp(k, 0., 1.), boss) * (.12 + .75 * depth) + leakCol(.95, boss) * (vein * 2.2 + vein2 * .9) * (.35 + depth);
          c += leakCol(.7, boss) * rim * .9;
          c *= fl * (1. + boss * .45);
          gl_FragColor = vec4(c, mask * .97);
        }`
    }));
    rift.position.set(PORTAL.x, gy + PH / 2, gateZ - .2); scene.add(rift);
    const veil = new T.Mesh(new T.PlaneGeometry(PW + 3, PH + 2), new T.ShaderMaterial({
      uniforms: { ...riftU, sz: { value: new T.Vector2(PW + 3, PH + 2) } }, transparent: true, depthWrite: false, blending: T.AdditiveBlending, vertexShader: vs,
      fragmentShader: `uniform float t, boss; uniform vec2 sz, arch; varying vec2 vU;` + NOISE + `
        void main(){
          vec2 p = (vU - vec2(.5, 0.)) * sz; float d = archD(p, arch.x, arch.y);
          float m = fbm(vec3(p.x * .6, p.y * .5 - t * .5, t * .15)), wisp = smoothstep(.45, .85, m);
          float halo = exp(-max(d, 0.) * 1.4) * smoothstep(.0, .6, p.y) * (1. - smoothstep(-.6, -2.5, d) * .6);
          gl_FragColor = vec4(leakCol(.62, boss) * (halo * (.08 + wisp * .45)) * (1. + boss * .5), 1.);
        }`
    }));
    veil.position.set(PORTAL.x, gy + (PH + 2) / 2 - .4, front + .15); scene.add(veil);

    // Ánh sáng tràn ra mặt đất: một tấm bám địa hình, cộng sáng, nhấp nháy theo nhiễu.
    {
      const g = new T.PlaneGeometry(16, 14, 32, 28); g.rotateX(-Math.PI / 2);
      const p = g.attributes.position, z0 = front + 6.2; for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i) + z0; p.setZ(i, z); p.setY(i, H(x, z) + .04); }
      const spill = new T.Mesh(g, new T.ShaderMaterial({
        uniforms: { t: portalU.t, boss: portalU.boss, f: { value: front } }, transparent: true, depthWrite: false, blending: T.AdditiveBlending,
        vertexShader: "varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
        fragmentShader: `uniform float t, boss, f; varying vec3 vP;` + NOISE + `
          void main(){
            float dz = vP.z - f; if (dz < -.4) discard;
            float fan = exp(-pow(vP.x / (2.6 + dz * .45), 2.)) * exp(-max(dz, 0.) * .2) * smoothstep(-.4, .6, dz);
            float n = fbm(vec3(vP.x * .5, vP.z * .5 - t * .6, t * .3));
            float fl = .85 + .15 * sin(t * 6.1) * sin(t * 2.3);
            gl_FragColor = vec4(leakCol(.6, boss) * fan * (.35 + .65 * n) * fl * (.55 + boss * .35), 1.);
          }`
      }));
      spill.renderOrder = 1; scene.add(spill);
    }

    // Tàn lửa và sương trào ra khỏi khe: chuyển động hoàn toàn trên GPU.
    const motes = (n, kind) => {
      const g = new T.BufferGeometry(), r = new Float32Array(n * 4); for (let i = 0; i < r.length; i++) r[i] = Math.random();
      g.setAttribute("position", new T.BufferAttribute(new Float32Array(n * 3), 3)); g.setAttribute("aR", new T.BufferAttribute(r, 4));
      const pts = new T.Points(g, new T.ShaderMaterial({
        uniforms: { t: portalU.t, boss: portalU.boss, o: { value: new T.Vector3(PORTAL.x, gy, gateZ) }, a: { value: OA }, hs: { value: OS }, px: { value: innerHeight * .9 }, kind: { value: kind } },
        transparent: true, depthWrite: false, blending: kind ? T.NormalBlending : T.AdditiveBlending,
        vertexShader: `uniform float t, a, hs, px, kind; uniform vec3 o; attribute vec4 aR; varying float vA, vK;
          void main(){
            float life = fract(t * (kind > .5 ? .05 + aR.w * .03 : .14 + aR.w * .12) + aR.x);
            vec3 p = o + vec3((aR.y - .5) * 2. * a * .9, kind > .5 ? .3 + aR.z * 1.2 : aR.z * (hs + a * .8), 0.);
            if (kind > .5) { p.z += life * (9. + aR.w * 6.); p.x *= 1. + life * 1.4; p.y += sin(t * .4 + aR.y * 9.) * .2; }
            else { p.z += life * (3. + aR.w * 6.); p.y += life * life * (2. + aR.x * 5.); p.x += sin(t * 1.3 + aR.z * 30.) * .5 * life; }
            vA = smoothstep(0., .12, life) * (1. - life); vK = aR.w;
            vec4 mv = modelViewMatrix * vec4(p, 1.); gl_Position = projectionMatrix * mv;
            gl_PointSize = (kind > .5 ? 3.5 + aR.w * 3. : .05 + aR.w * .09) * px / -mv.z;
          }`,
        fragmentShader: `uniform float boss, kind; varying float vA, vK;` + NOISE + `
          void main(){
            vec2 c = gl_PointCoord - .5; float r = length(c); if (r > .5) discard;
            if (kind > .5) gl_FragColor = vec4(leakCol(.35, boss) * .5, vA * .14 * smoothstep(.5, .0, r));
            else gl_FragColor = vec4(leakCol(.75 + vK * .25, boss) * 2.6 * vA * smoothstep(.5, .1, r), 1.);
          }`
      }));
      pts.frustumCulled = false; scene.add(pts);
    };
    motes(hi ? 260 : lite ? 70 : 140, 0); motes(hi ? 40 : lite ? 12 : 24, 1);

    // Dải chữ rune khắc quanh vòm, phát sáng nhịp theo khe nứt.
    {
      const cv = document.createElement("canvas"); cv.width = 1024; cv.height = 64; const x = cv.getContext("2d");
      x.strokeStyle = "#fff"; x.lineWidth = 3.2; x.lineCap = "round"; x.shadowColor = "#fff"; x.shadowBlur = 2;
      let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
      for (let i = 0; i < 22; i++) {
        const cx = 24 + i * 45.5; x.beginPath(); x.moveTo(cx, 10); x.lineTo(cx, 54);
        for (let k = 0; k < 3; k++) { const y0 = 10 + rnd() * 40, sd = rnd() < .5 ? -1 : 1; x.moveTo(cx, y0); x.lineTo(cx + sd * (8 + rnd() * 10), y0 + (rnd() - .5) * 26); }
        x.stroke();
      }
      const rt = new T.CanvasTexture(cv); rt.colorSpace = T.SRGBColorSpace;
      const rr = OA + .5, segs = 48, th = .55, pos = [], uv = [], idx = [];
      // dải bám mép vòm: hai cột đứng + nửa vòng tròn, uv.x chạy dọc theo dải
      const path = []; for (let i = 0; i <= 12; i++) path.push([-rr, OS * i / 12]);
      for (let i = 1; i <= segs; i++) { const a = Math.PI - Math.PI * i / segs; path.push([Math.cos(a) * rr, OS + Math.sin(a) * rr]) }
      for (let i = 12; i >= 0; i--) path.push([rr, OS * i / 12]);
      let L = 0; path.forEach(([px, py], i) => {
        if (i) L += Math.hypot(px - path[i - 1][0], py - path[i - 1][1]);
        const [nx, ny] = py > OS + 1e-3 ? [px / rr, (py - OS) / rr] : [Math.sign(px), 0];
        pos.push(px, py, 0, px + nx * th, py + ny * th, 0); uv.push(L, 0, L, 1);
        if (i) { const b = i * 2; idx.push(b - 2, b - 1, b, b - 1, b + 1, b); }
      });
      for (let i = 0; i < uv.length; i += 2) uv[i] /= L;
      const g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(pos, 3)); g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
      const runes = new T.Mesh(g, new T.ShaderMaterial({
        uniforms: { t: portalU.t, boss: portalU.boss, map: { value: rt }, rep: { value: Math.max(1, Math.round(L / 10)) } }, transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide, vertexShader: vs,
        fragmentShader: `uniform float t, boss, rep; uniform sampler2D map; varying vec2 vU;` + NOISE + `
          void main(){
            float g = texture2D(map, vec2(fract(vU.x * rep), vU.y)).r;
            float wave = .25 + .75 * pow(.5 + .5 * sin(vU.x * 18. - t * 1.6), 3.);
            gl_FragColor = vec4(leakCol(.8, boss) * g * wave * (.9 + boss * .5), 1.);
          }`
      }));
      runes.position.set(PORTAL.x, gy, front + .06); scene.add(runes);
    }

    // Đèn: một đèn hắt ra sân trước cổng (W.portalLight, đổi màu theo boss) và một đèn trong lòng vòm.
    const glow = new T.PointLight(0x9A6BFF, hi ? 24 : 18, 24, 1.6); glow.position.set(PORTAL.x, gy + 3.2, front + 2.2); scene.add(glow); W.portalLight = glow;
    const inner = new T.PointLight(0x9A6BFF, 20, 10, 1.8); inner.position.set(PORTAL.x, gy + 4.5, gateZ + .6); scene.add(inner); W.portalInner = inner;

    // Va chạm: hai trụ cổng, lòng khe nứt, tường đổ và khối đá hai bên.
    W.colliders.push({ x: PORTAL.x - OA - 1.5, z: gateZ + 1, r: 1.6 }, { x: PORTAL.x + OA + 1.5, z: gateZ + 1, r: 1.6 },
      { x: PORTAL.x - OA - 1.5, z: gateZ - 1, r: 1.6 }, { x: PORTAL.x + OA + 1.5, z: gateZ - 1, r: 1.6 }, { x: PORTAL.x, z: gateZ - 1.4, r: 2.6 });
    [-1, 1].forEach(sd => { for (let k = 0; k < 4; k++) W.colliders.push({ x: sd * (7.4 + k * 2.4), z: gateZ - 1.2 - k * 1.2, r: 1.8 }); });
    W.signs.push({ text: "Cổng Rò Rỉ", pos: new T.Vector3(PORTAL.x, top + 1.4, gateZ) });
  }

  /* ---------- đấu trường: vòng chậu lửa đá ---------- */
  {
    const fireTex = new T.CanvasTexture((() => { const c = document.createElement("canvas"); c.width = c.height = 64; const x = c.getContext("2d"); const g = x.createRadialGradient(32, 40, 2, 32, 36, 30); g.addColorStop(0, "rgba(255,240,200,1)"); g.addColorStop(.35, "rgba(255,150,40,.85)"); g.addColorStop(1, "rgba(255,60,0,0)"); x.fillStyle = g; x.fillRect(0, 0, 64, 64); return c })());
    fireTex.colorSpace = T.SRGBColorSpace;
    let lights = 0;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + .2, x = ARENA.x + Math.cos(a) * 13.2, z = ARENA.z + Math.sin(a) * 13.2;
      if (z < PORTAL.z + 3 && Math.abs(x) < 6) continue; if (z > ARENA.z + 10 && Math.abs(x) < 5) continue;
      const pit = C("stone_fire_pit"); placeOnGround(pit, x, z, { rotY: a, scale: 1.3 }); scene.add(pit); W.colliders.push({ x, z, r: 1 });
      const fl = new T.Sprite(new T.SpriteMaterial({ map: fireTex, blending: T.AdditiveBlending, depthWrite: false, transparent: true }));
      fl.scale.set(1.1, 1.5, 1); fl.position.set(x, H(x, z) + .9, z); scene.add(fl);
      let light = null; if (lights < (hi ? 6 : lite ? 2 : 3)) { light = new T.PointLight(0xFF9A3C, 6, 9, 2); light.position.set(x, H(x, z) + 1.3, z); scene.add(light); lights++; }
      W.fires.push({ fl, light, seed: i * 1.7 });
    }
    // Đèn lồng dọc đường lát.
    for (let i = 3; i < PATH.length - 3; i += 7) { const p = PATH[i], sd = i % 2 ? 1 : -1, x = p.x + sd * 2.1, z = p.y; const l = C("Lantern_01"); placeOnGround(l, x, z, { scale: 2.4, rotY: hash(i, 2) * 6 }); scene.add(l) }
  }

  /* ---------- bờ đá, cây, bụi, cỏ (instancing) ---------- */
  {
    // Mảng bờ đá đặt ở mép nước quanh đảo.
    const rockIds = ["coast_rocks_01", "coast_rocks_02", "coast_rocks_03"];
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + .35; let r = 34; while (r < 70 && H(Math.cos(a) * r, Math.sin(a) * r - 4) > -.2) r += .5;
      const x = Math.cos(a) * (r - 4), z = Math.sin(a) * (r - 4) - 4; if (Math.hypot(x - PORTAL.x, z - PORTAL.z) < 16) continue;
      const rk = C(rockIds[i % 3]); placeOnGround(rk, x, z, { rotY: -a + Math.PI / 2, scale: .42 + hash(i, 3) * .15, y: -.9 }); scene.add(rk);
    }
    const ok = (x, z, pad = 0) => {
      if (islandR(x, z) > 41 - pad) return false; if (H(x, z) < .9) return false;
      if (Math.hypot(x - PLAZA.x, z - PLAZA.z) < 11 + pad) return false; if (Math.hypot(x - ARENA.x, z - ARENA.z) < 17 + pad) return false;
      if (Math.abs(x) < 30 && z > FORT_Z - 9 && z < FORT_Z + 16) return false; if (Math.abs(x) < 9 && z < PORTAL.z + 4 && z > PORTAL.z - 8) return false;
      if (pathDist(x, z) < 3.5 + pad) return false; return true;
    };
    const mx = (x, z, s, ry) => new T.Matrix4().compose(new T.Vector3(x, H(x, z) - .05, z), new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), ry), new T.Vector3(s, s, s));
    const scatter = (n, seed, pad, fn) => { const out = []; for (let i = 0; i < 4000 && out.length < n; i++) { const x = (hash(i, seed) - .5) * 92, z = (hash(i, seed + 2) - .5) * 92 - 4; if (ok(x, z, pad)) out.push(fn(x, z, i)) } return out };
    const trees = { island_tree_01: [], island_tree_02: [], island_tree_03: [] }, tk = Object.keys(trees);
    scatter(hi ? 28 : lite ? 12 : 14, 11, 1, (x, z, i) => { const s = 1.1 + hash(i, 17) * .6; trees[tk[i % 3]].push(mx(x, z, s * (i % 3 === 2 ? 1.5 : 1), hash(i, 19) * 6)); W.colliders.push({ x, z, r: .7 }); });
    for (const id of tk) if (trees[id].length) scene.add(instanced(G[lite ? id + "_lite" : id], trees[id]));
    const bush = { shrub_02: [], fern_02: [], shrub_01: [] }, bk = Object.keys(bush);
    scatter(hi ? 80 : lite ? 18 : 36, 31, -1, (x, z, i) => { bush[bk[i % 3]].push(mx(x, z, .7 + hash(i, 33) * .7, hash(i, 35) * 6)) });
    for (const id of bk) if (bush[id].length) scene.add(instanced(G[id], bush[id], { cast: hi && id === "shrub_02" }));
    if (!lite) { const grass = scatter(hi ? 130 : 50, 51, -3, (x, z, i) => mx(x, z, .8 + hash(i, 53) * .6, hash(i, 55) * 6));
      scene.add(instanced(G.grass_medium_01, grass, { cast: false })); }
    // Vài tảng đá lẻ trên cỏ.
    scatter(lite ? 0 : 6, 71, 0, (x, z, i) => { const b = C("boulder_01"); placeOnGround(b, x, z, { rotY: hash(i, 73) * 6, scale: .8 + hash(i, 75) * 1.4, sink: .15 }); scene.add(b); W.colliders.push({ x, z, r: .9 }); });
  }

  /* ---------- cập nhật mỗi frame ---------- */
  const fogStorm = new T.Color(0x5A3036), tmpC = new T.Color();
  W.update = (t, dt, storm, focus) => {
    portalU.t.value = t; portalU.boss.value = storm;
    W.portalLight.color.setRGB(.6 + storm * .4, .42 - storm * .1, 1 - storm * .75); W.portalInner.color.copy(W.portalLight.color);
    { const fl = .85 + .15 * Math.sin(t * 6.1) * Math.sin(t * 2.3); W.portalLight.intensity = (hi ? 24 : 18) * fl * (1 + storm * .6); W.portalInner.intensity = 20 * fl * (1 + storm * .5); }
    { const c = W.portalChains, d = new T.Object3D(); // xích đung đưa, mạnh hơn khi boss xuất hiện
      c.top.forEach((p0, s) => { const sway = Math.sin(t * .9 + s * 2) * .05 + storm * Math.sin(t * 3.1 + s) * .09;
        for (let i = 0; i < c.n; i++) { d.position.set(p0.x + Math.sin(sway) * i * .21, p0.y - i * .21, p0.z); d.rotation.set(0, i % 2 ? Math.PI / 2 : 0, sway); d.scale.set(1, 1.5, 1); d.updateMatrix(); c.mesh.setMatrixAt(s * c.n + i, d.matrix); } });
      c.mesh.instanceMatrix.needsUpdate = true; }
    scene.backgroundIntensity = 1 - storm * .62; scene.environmentIntensity = 1 - storm * .5;
    scene.fog.color.copy(HORIZON).lerp(fogStorm, storm * .75); scene.fog.near = 90 - storm * 55; scene.fog.far = 260 - storm * 120;
    sun.intensity = 2.6 - storm * 1.6; sun.color.setHex(0xFFF1DC).lerp(tmpC.setHex(0xFF8C70), storm * .6);
    sun.position.copy(focus).addScaledVector(W.sunDir, 80); sun.target.position.copy(focus);
    if (W.keyEmblem) W.keyEmblem.rotation.y = t * .6;
    for (const f of W.fires) { const k = 1 + Math.sin(t * 13 + f.seed) * .12 + Math.sin(t * 7.3 + f.seed * 2) * .08; f.fl.scale.set(1.1 * k, 1.5 * k, 1); if (f.light) f.light.intensity = 6 * k * (1 + storm * .5) }
    const w = W.water; w.wn.offset.set(t * .006, t * .004);
    const wp = w.mesh.geometry.attributes.position; for (let i = 0; i < wp.count; i++) { const x = w.base[i * 3], z = w.base[i * 3 + 2]; wp.setY(i, Math.sin(x * .18 + t * .9) * .1 + Math.sin(z * .23 + t * 1.2) * .08 + Math.sin((x + z) * .08 + t * .5) * .07) } wp.needsUpdate = true;
  };
  return W;
}
