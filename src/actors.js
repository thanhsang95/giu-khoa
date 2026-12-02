/* Hộ vệ và quái. Ưu tiên GLB (người dùng thả vào assets/characters/ hoặc placeholder trong manifest),
   không có thì dựng bằng code như bản gốc. Trả về cùng hình dạng object mà vòng lặp game dùng. */
import * as T from "three";
import * as SkeletonUtils from "three/addons/utils/SkeletonUtils.js";
import { characters } from "./assets.js";
import { MONSTERS, MON_KEYS, BOSS } from "./content.js";

const box = new T.Box3(), v3 = new T.Vector3();

function smat(hex, o) { return new T.MeshStandardMaterial(Object.assign({ color: hex, roughness: .55, metalness: .05 }, o || {})); }
function mesh(geo, m, x, y, z) { const o = new T.Mesh(geo, m); o.position.set(x || 0, y || 0, z || 0); o.castShadow = true; o.receiveShadow = true; return o; }

/* ---------- GLB: clone, chuẩn hoá kích thước, nhuộm màu, animation ---------- */
function findClip(clips, pattern) {
  if (!pattern) return null;
  const keys = pattern.toLowerCase().split("|");
  return clips.find(c => { const n = c.name.toLowerCase(); return !n.includes("tpose") && keys.some(k => n.includes(k)); }) || null;
}
function tintMaterials(root, tint, hex) {
  if (!tint) return;
  const col = new T.Color(tint.color || hex), list = tint.materials;
  root.traverse(o => {
    if (!o.isMesh) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      if (list === "all" || (Array.isArray(list) && list.includes(m.name))) m.color.lerp(col, tint.amount == null ? .5 : tint.amount);
    }
  });
}
/* Clip có root motion (hông tự trôi về phía trước, như preset retarget của Tripo) làm nhân vật vừa bị game
   đẩy đi vừa tự trôi, rồi giật lùi khi đổi clip. Bỏ phần trôi tuyến tính và độ lệch so với tư thế nghỉ trên
   mặt phẳng ngang (giả định trục Y hướng lên trong không gian cha của hông), giữ nhịp nhún lên xuống.
   Quãng trôi đo được lưu thành tốc độ tự nhiên của clip (đơn vị model/giây) để khớp bước chân. */
function makeInPlace(gltf) {
  if (gltf.userData.inPlace) return; gltf.userData.inPlace = true;
  for (const clip of gltf.animations) for (const tr of clip.tracks) {
    const m = tr.name.match(/^(.*hips[^.]*).position$/i); if (!m) continue;
    const node = gltf.scene.getObjectByName(m[1]); if (!node) continue;
    const v = tr.values, t = tr.times, n = t.length, dur = (t[n - 1] - t[0]) || 1, last = (n - 1) * 3;
    clip.rootSpeed = Math.hypot(v[last] - v[0], v[last + 2] - v[2]) / dur;
    for (const [k, rest] of [[0, node.position.x], [2, node.position.z]]) {
      const drift = v[last + k] - v[k], off = v[k] - rest;
      for (let i = 0; i < n; i++) v[i * 3 + k] -= off + drift * (t[i] - t[0]) / dur;
    }
  }
}
/* Dựng instance từ model đã load: g (xoay theo yaw) > body (bob/bay) > pivot (rotY, scale) > model. */
function instantiate(entry, hex) {
  const { gltf, cfg } = entry;
  // Bỏ track của các xương bị rig tự động gán sai (manifest dropTracks = regex tên track), làm một lần cho mỗi model.
  if (cfg.dropTracks && !gltf.userData.dropped) { const re = new RegExp(cfg.dropTracks); gltf.animations.forEach(c => { c.tracks = c.tracks.filter(t => !re.test(t.name)); }); gltf.userData.dropped = true; }
  makeInPlace(gltf);
  const model = SkeletonUtils.clone(gltf.scene), mats = [];
  model.traverse(o => {
    if (!o.isMesh) return;
    o.castShadow = true; o.receiveShadow = true; o.frustumCulled = !o.isSkinnedMesh;
    o.material = Array.isArray(o.material) ? o.material.map(m => m.clone()) : o.material.clone();
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      if (m.emissive) { m.userData.e0 = m.emissive.clone(); m.userData.ei0 = m.emissiveIntensity; mats.push(m); }
    }
  });
  tintMaterials(model, cfg.tint, hex);
  const g = new T.Group(), body = new T.Group(), pivot = new T.Group();
  g.add(body); body.add(pivot); pivot.add(model); pivot.rotation.y = cfg.rotY || 0;
  g.updateMatrixWorld(true); box.setFromObject(model, true);
  box.getSize(v3); const h = Math.max(1e-3, cfg.fit === "max" ? Math.max(v3.x, v3.y, v3.z) : v3.y), s = (cfg.height || 1.7) / h;
  pivot.scale.setScalar(s); g.updateMatrixWorld(true); box.setFromObject(model, true);
  box.getCenter(v3); pivot.position.set(-v3.x, -box.min.y, -v3.z);
  if (cfg.fly) body.position.y = cfg.fly;
  const mixer = gltf.animations.length ? new T.AnimationMixer(model) : null, actions = {};
  if (mixer) {
    for (const [k, pat] of Object.entries(cfg.clips || {})) { const c = findClip(gltf.animations, pat); if (c) actions[k] = mixer.clipAction(c); }
    const first = gltf.animations.find(c => !c.name.toLowerCase().includes("tpose"));
    // Không có idle riêng: mượn clip đầu tiên; quái sẽ dừng clip đó thay vì bước tại chỗ (xem animateMonster).
    if (!actions.idle && first) { actions.idle = mixer.clipAction(first); actions.idle.userData = { alias: true }; }
    for (const k of ["cast", "hit", "attack", "death"]) if (actions[k]) { actions[k].setLoop(T.LoopOnce, 1); actions[k].clampWhenFinished = k === "death"; }
  }
  g.updateMatrixWorld(true); box.setFromObject(model, true);
  // Tốc độ tự nhiên (m/s trong thế giới) của clip đi/chạy; clip tại chỗ sẵn thì không đo được.
  const hips = model.getObjectByProperty("isBone", true), ws = hips && hips.parent ? hips.parent.getWorldScale(v3).x : s, speeds = {};
  for (const k of ["walk", "run"]) { const c = actions[k] && actions[k].getClip(); if (c && c.rootSpeed > .05) speeds[k] = c.rootSpeed * ws; }
  return { g, body, mixer, actions, mats, speeds, height: cfg.fit === "max" ? box.max.y - box.min.y : (cfg.height || 1.7), fly: cfg.fly || 0, cur: null };
}
function play(o, name, fade) {
  if (!o.actions[name]) name = o.actions.idle ? "idle" : Object.keys(o.actions)[0];
  if (!name || o.cur === name) return;
  const a = o.actions[name], prev = o.cur && o.actions[o.cur];
  a.reset().setEffectiveWeight(1).fadeIn(fade == null ? .2 : fade).play();
  if (prev && prev !== a) prev.fadeOut(fade == null ? .2 : fade);
  o.cur = name;
}

/* Đèn chớp khi trúng đòn: đặt emissive cho mọi material, k = 0 thì trả về như cũ. */
export function setFlash(o, hex, k) {
  for (const m of o.parts ? o.parts.mats : o.mats) {
    if (k > 0) { m.emissive.setHex(hex); m.emissiveIntensity = k; }
    else { m.emissive.copy(m.userData.e0); m.emissiveIntensity = m.userData.ei0; }
  }
}

/* ---------- Hộ vệ ---------- */
export function makeCourier(hex, hat) {
  const man = characters.manifest, cfg = man && man.guardians[String(hat || 0)];
  const entry = cfg && characters.models[cfg.slot];
  if (entry) {
    const o = instantiate(entry, hex);
    if (o.actions.idle) play(o, "idle", 0);
    return Object.assign(o, { legs: [], arms: [], gear: new T.Group(), phase: 0, cast: 0, charm: null, gearKey: "" });
  }
  return makeProcCourier(hex, hat);
}
export function animateCourier(cr, speed, dt, down) {
  if (cr.mixer) {
    let want = "idle", ts = 1;
    if (down && cr.actions.death) want = "death";
    else if (cr.cast > 0 && cr.actions.cast) want = "cast";
    else if (speed > .15) {
      // Chọn clip theo tốc độ và chỉnh timeScale để bước chân khớp quãng đường thật, không trượt.
      const wN = cr.speeds.walk || 1.5, rN = cr.speeds.run || 5.5;
      want = cr.actions.run && (speed > (wN + rN) / 2 || !cr.actions.walk) ? "run" : "walk";
      ts = Math.min(2, Math.max(.5, speed / (want === "run" ? rN : wN)));
    }
    play(cr, want); if (cr.actions[cr.cur]) cr.actions[cr.cur].timeScale = want === "run" || want === "walk" ? ts : 1;
    if (cr.cast > 0) cr.cast -= dt;
    cr.mixer.update(dt);
    return;
  }
  cr.phase += dt * speed * 2.6; const sw = Math.sin(cr.phase) * Math.min(1, speed / 3) * .7; cr.legs[0].rotation.x = sw; cr.legs[1].rotation.x = -sw; cr.arms[0].rotation.x = -sw * .8;
  if (cr.cast > 0) { cr.cast -= dt; cr.arms[1].rotation.x = -1.6 } else cr.arms[1].rotation.x = sw * .8; cr.body.position.y = Math.abs(Math.sin(cr.phase)) * .06 * Math.min(1, speed / 3);
}
export const courierUsesClipForDown = cr => !!(cr.mixer && cr.actions.death);

function makeProcCourier(hex, hat) {
  const g = new T.Group(), body = new T.Group(); g.add(body);
  const skin = smat(0xE0B494, { roughness: .7 }), navy = smat(0x26314A, { roughness: .8 }), cm = smat(hex, { roughness: .45, metalness: .3 }), dark = smat(new T.Color(hex).multiplyScalar(.7).getHex(), { roughness: .7 }); const legs = [], arms = [];
  [-.11, .11].forEach(x => { const p = new T.Group(); p.position.set(x, .52, 0); p.add(mesh(new T.CapsuleGeometry(.08, .36, 4, 10), navy, 0, -.25, 0)); body.add(p); legs.push(p) });
  body.add(mesh(new T.CylinderGeometry(.23, .29, .62, 20), cm, 0, .82, 0));
  [-.31, .31].forEach(x => { const p = new T.Group(); p.position.set(x, 1.06, 0); p.add(mesh(new T.CapsuleGeometry(.055, .36, 4, 10), cm, 0, -.22, 0)); p.add(mesh(new T.SphereGeometry(.065, 16, 12), skin, 0, -.47, 0)); body.add(p); arms.push(p) });
  body.add(mesh(new T.SphereGeometry(.21, 24, 18), skin, 0, 1.3, 0)); const steel = smat(0xB8C0C8, { metalness: .85, roughness: .3 });
  if (!hat) { body.add(mesh(new T.SphereGeometry(.235, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), steel, 0, 1.33, 0)); body.add(mesh(new T.BoxGeometry(.05, .13, .34), cm, 0, 1.58, -.02)); body.add(mesh(new T.BoxGeometry(.3, .04, .05), steel, 0, 1.36, .2)) }
  else if (hat === 1) { const hood = mesh(new T.SphereGeometry(.27, 24, 16, Math.PI * .15, Math.PI * 1.7), dark, 0, 1.32, -.02); hood.rotation.y = Math.PI; body.add(hood); const tail = mesh(new T.ConeGeometry(.12, .3, 12), dark, 0, 1.28, -.3); tail.rotation.x = -1.9; body.add(tail) }
  else { body.add(mesh(new T.CylinderGeometry(.36, .36, .04, 28), cm, 0, 1.46, 0)); const cn = mesh(new T.ConeGeometry(.2, .62, 20), cm, 0, 1.78, -.03); cn.rotation.x = -.18; body.add(cn); body.add(mesh(new T.CylinderGeometry(.205, .205, .05, 24), smat(0xD9A63A, { metalness: .9, roughness: .3 }), 0, 1.5, 0)) }
  const sh = mesh(new T.CylinderGeometry(.27, .27, .06, 24), dark, 0, .85, -.3); sh.rotation.x = Math.PI / 2; body.add(sh); body.add(mesh(new T.SphereGeometry(.07, 12, 8), smat(0xD9A63A, { metalness: .9, roughness: .3 }), 0, .85, -.34));
  [-.08, .08].forEach(x => body.add(mesh(new T.SphereGeometry(.025, 8, 6), smat(0x1F2638), x, 1.33, .19)));
  const gear = new T.Group(); body.add(gear);
  return { g, body, legs, arms, gear, phase: 0, cast: 0, charm: null, gearKey: "", mixer: null, height: 1.6 };
}

/* ---------- Quái và boss ---------- */
/* Chỉ cho xuất hiện những quái đã có model thật (GLB trong assets/characters). Thả thêm GLB là quái đó tự quay lại.
   Chưa con nào có model thì dùng đủ danh sách như cũ. */
export function activeMonsterTypes() {
  const man = characters.manifest; if (!man) return MON_KEYS;
  const ready = MON_KEYS.filter(k => { const e = man.monsters[k] && characters.models[man.monsters[k].slot]; return e && e.custom; });
  return ready.length ? ready : MON_KEYS;
}
export function makeMonster(type) {
  const man = characters.manifest, isBoss = !MONSTERS[type];
  const cfg = man && (isBoss ? man.boss : man.monsters[type]), entry = cfg && characters.models[cfg.slot];
  if (entry) {
    const o = instantiate(entry, MONSTERS[type] ? MONSTERS[type].hex : BOSS.hex);
    setupMonsterAnim(o, entry.cfg);
    const parts = { bm: null, mats: o.mats, wings: [], segs: [], legs: [], mixer: o.mixer, anim: o };
    return { g: o.g, body: o.body, parts, labelY: o.fly + o.height + .35, glb: true };
  }
  return makeProcMonster(type);
}

/* ---------- chuyển động quái GLB ----------
   gait (manifest): biped = lạch bạch nghiêng người; serpent = uốn lượn, mổ tới; flyer = lượn, nghiêng cánh, bổ nhào;
   quadruped = boss có xương: clip đi + tư thế đứng, đầu dõi theo, đuôi đung đưa, chồm đứng khi tấn công. */
const Q1 = new T.Quaternion(), Q2 = new T.Quaternion(), Q3 = new T.Quaternion(), V1 = new T.Vector3(), UP = new T.Vector3(0, 1, 0);
function setupMonsterAnim(o, cfg) {
  o.gait = cfg.gait || "generic"; o.stride = cfg.stride || o.height * .45; o.attackDur = cfg.attackDur || .7;
  o.pivotZ = (cfg.pivotZ || -.25) * o.height; o.ph = 0; o.pt = Math.random() * 10; o.mv = 0; o.bank = 0; o.look = 0;
  // Chỉ có clip đi: thêm một bản sao đứng yên ở một khung cố định, trộn trọng số theo tốc độ (không đóng băng giữa sải chân).
  const idleAlias = o.actions.idle && (o.actions.idle === o.actions.move || (o.actions.idle.userData || {}).alias);
  if (o.mixer && o.actions.move && (!o.actions.idle || idleAlias)) {
    const pc = o.actions.move.getClip().clone(); pc.name = "pose";
    o.pose = o.mixer.clipAction(pc); o.pose.play(); o.pose.time = cfg.poseTime || 0; o.pose.timeScale = 0;
    o.actions.move.play(); o.actions.move.setEffectiveWeight(0); delete o.actions.idle;
  } else if (o.mixer) play(o, o.actions.move ? "move" : "idle", 0);
  // Xương để chồng chuyển động bằng code (tên đã qua bộ lọc tên của three.js, ví dụ "tripoHead_0").
  if (cfg.bones) {
    const find = re => { const r = new RegExp(re), out = []; o.g.traverse(b => { if (b.isBone && r.test(b.name)) out.push(b); }); return out; };
    o.bones = { head: find(cfg.bones.head), tail: find(cfg.bones.tail || "^$"), spine: find(cfg.bones.spine || "^$") };
  }
  if (cfg.legs) setupLegs(o, cfg);
  // Vỗ cánh cho model tĩnh: uốn đỉnh lưới theo khoảng cách tới trục thân (cạnh ngang dài nhất là sải cánh).
  if (cfg.flap) {
    o.flap = { ph: { value: 0 }, amp: { value: .4 } };
    o.g.traverse(m => {
      if (!m.isMesh) return;
      const geo = m.geometry; if (!geo.boundingBox) geo.computeBoundingBox();
      const bb = geo.boundingBox, ex = bb.max.x - bb.min.x, ez = bb.max.z - bb.min.z, ax = ex >= ez ? "x" : "z";
      const c = ((bb.max[ax] + bb.min[ax]) / 2).toFixed(5), half = (Math.max(ex, ez) / 2).toFixed(5);
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
        mat.onBeforeCompile = sh => {
          sh.uniforms.uFlapPh = o.flap.ph; sh.uniforms.uFlapAmp = o.flap.amp;
          sh.vertexShader = "uniform float uFlapPh, uFlapAmp;\n" + sh.vertexShader.replace("#include <begin_vertex>",
            "#include <begin_vertex>\n float fd = clamp(abs(position." + ax + " - " + c + ") / " + half + ", 0.0, 1.0);\n" +
            " transformed.y += sin(uFlapPh - fd * 0.9) * uFlapAmp * smoothstep(0.1, 1.0, fd) * fd * " + half + ";");
        };
        mat.customProgramCacheKey = () => "flap" + ax + c + half; mat.needsUpdate = true;
      }
    });
  }
}
// Xoay một xương quanh trục thế giới (cộng thêm lên tư thế của clip).
function rotWorld(bone, axis, ang) {
  if (!ang) return; bone.parent.getWorldQuaternion(Q1);
  Q2.setFromAxisAngle(axis, ang); Q3.copy(Q1).invert().multiply(Q2).multiply(Q1); bone.quaternion.premultiply(Q3);
}
const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/* ---------- dáng đi IK cho boss bốn chân ----------
   Mỗi bàn chân bám một điểm trên mặt đất; khi thân đi quá xa, chân nhấc lên vung theo đường cong và đặt xuống điểm
   mới phía trước (không cho hai chân cùng đầu hoặc cùng phía nhấc một lúc). IK kiểu CCD xoay các khớp để chạm điểm đặt.
   Chuỗi xương khai báo trong manifest (legs) vì rig tự động đặt tên sai. */
let groundAt = () => 0;
export function setGround(fn) { groundAt = fn; }
const IV1 = new T.Vector3(), IV2 = new T.Vector3(), IV3 = new T.Vector3(), IAX = new T.Vector3();
function setupLegs(o, cfg) {
  const byName = re => { const r = new RegExp(re); let f = null; o.g.traverse(b => { if (!f && b.isBone && r.test(b.name)) f = b; }); return f; };
  o.g.updateMatrixWorld(true);
  const inv = new T.Matrix4().copy(o.g.matrixWorld).invert();
  o.legs = cfg.legs.map(L => {
    const chain = L.chain.map(byName), eff = byName(L.eff);
    if (!eff || chain.some(b => !b)) return null;
    const rest = eff.getWorldPosition(new T.Vector3()).applyMatrix4(inv); // vị trí bàn chân ở tư thế gốc, trong hệ toạ độ của quái
    return { chain, eff, end: L.end, side: L.side, rest, bind: chain.map(b => b.quaternion.clone()), plant: null, swing: 0, from: new T.Vector3(), to: new T.Vector3() };
  }).filter(Boolean);
}
function ccd(leg, target) {
  for (let it = 0; it < 8; it++) {
    for (let i = leg.chain.length - 1; i >= 0; i--) {
      const j = leg.chain[i], jp = j.getWorldPosition(IV1);
      const a = leg.eff.getWorldPosition(IV2).sub(jp), b = IV3.copy(target).sub(jp);
      if (a.lengthSq() < 1e-6 || b.lengthSq() < 1e-6) continue;
      a.normalize(); b.normalize();
      const ang = Math.min(.35, Math.acos(Math.max(-1, Math.min(1, a.dot(b))))); if (ang < 1e-3) continue;
      IAX.crossVectors(a, b).normalize(); rotWorld(j, IAX, ang); j.updateMatrixWorld(true);
    }
    if (leg.eff.getWorldPosition(IV1).distanceToSquared(target) < 1e-4) break;
  }
}
function legsIK(o, a, dt, speed, liftFront) {
  const g = o.g, h = a.height, stride = h * .2, lift = h * .06, dur = Math.max(.28, .5 - speed * .06);
  g.updateMatrixWorld(true);
  const fwd = IV1.set(0, 0, 1).applyQuaternion(g.quaternion).multiplyScalar(speed * dur * .9).clone();
  for (const L of a.legs) {
    L.chain.forEach((b, i) => b.quaternion.copy(L.bind[i]));
    L.want = L.rest.clone().applyMatrix4(g.matrixWorld).add(fwd); L.want.y = groundAt(L.want.x, L.want.z) + L.rest.y * (g.scale.y || 1);
    if (!L.plant) L.plant = L.want.clone();
  }
  g.updateMatrixWorld(true);
  const swinging = a.legs.filter(L => L.swing > 0);
  const order = a.legs.slice().sort((x, y) => y.plant.distanceToSquared(y.want) - x.plant.distanceToSquared(x.want));
  for (const L of order) {
    if (L.swing > 0 || liftFront) continue; // đang chồm: hai chân sau trụ, không bước mới
    const far = L.plant.distanceTo(L.want), need = far > stride || (speed < .05 && far > stride * .25);
    const blocked = swinging.some(S => S.end === L.end || S.side === L.side) || swinging.length >= 2;
    if (need && !blocked) { L.swing = 1e-4; L.from.copy(L.plant); swinging.push(L); }
  }
  for (const L of a.legs) {
    let target;
    if (liftFront) { L.plant = null; L.swing = 0; continue; } // chồm đứng: điểm xoay sát chân sau, để cả bốn chân theo thân rồi bám đất lại
    if (L.swing > 0) {
      L.swing += dt / dur; const s = Math.min(1, L.swing);
      target = (L.cur || (L.cur = new T.Vector3())).lerpVectors(L.from, L.want, s); target.y += Math.sin(s * Math.PI) * lift;
      if (L.swing >= 1) { L.swing = 0; L.plant.copy(L.want); a.stomp = (a.stomp || 0) + 1; }
    } else target = L.plant;
    ccd(L, target);
  }
  return swinging.length;
}

/* Gọi mỗi frame: speed = tốc độ thật (m/s), turn = tốc độ xoay (rad/s), look = điểm cần nhìn (người chơi). */
export function animateMonster(o, speed, dt, turn = 0, look = null) {
  const a = o.parts.anim; if (!a) return;
  a.pt += dt;
  const loco = Math.max(Math.abs(speed), Math.abs(turn) * a.height * .2); // xoay tại chỗ vẫn bước
  a.mv += ((loco > .05 ? 1 : 0) - a.mv) * Math.min(1, dt * 4);
  a.ph += dt * Math.PI * loco / Math.max(.15, a.stride);
  if (a.mixer) {
    if (a.pose) {
      const w = Math.min(1, loco / (a.stride * .5)); a.mw = (a.mw || 0) + (w - (a.mw || 0)) * Math.min(1, dt * 5);
      a.actions.move.setEffectiveWeight(a.mw); a.pose.setEffectiveWeight(1 - a.mw);
      a.actions.move.timeScale = Math.min(2.2, Math.max(.35, loco / a.stride));
    } else {
      if (a.clipOnce > 0) { a.clipOnce -= dt; if (a.clipOnce <= 0) a.cur = null; }
      if (!(a.clipOnce > 0)) play(a, loco > .05 && a.actions.move ? "move" : "idle");
      if (a.cur === "move") a.actions.move.timeScale = Math.min(2, Math.max(.5, loco / a.stride));
    }
    a.mixer.update(dt);
  }
  // đòn đánh/trúng đòn phát một lần: u chạy 0 → 1
  if (a.once > 0) a.once -= dt;
  const busy = a.once > 0, u = busy ? 1 - a.once / a.onceDur : 1;
  const atk = busy && a.onceName === "attack", hit = busy && a.onceName === "hit", k = busy ? Math.sin(u * Math.PI) : 0;
  const b = o.body, h = a.height, base = a.fly || 0;
  b.scale.set(1, 1, 1); b.position.set(0, base, 0); b.rotation.set(0, 0, 0);
  a.bank += (Math.max(-.5, Math.min(.5, -turn * .22)) - a.bank) * Math.min(1, dt * 3);
  if (a.gait === "biped") {
    b.position.y += Math.abs(Math.sin(a.ph)) * .05 * h * a.mv;
    b.rotation.z = Math.sin(a.ph) * .08 * a.mv;
    b.rotation.x = .12 * a.mv + (atk ? k * .25 : 0) - (hit ? k * .18 : 0);
    b.position.z = (atk ? k * .22 * h : 0) - (hit ? k * .08 * h : 0);
  } else if (a.gait === "serpent") {
    b.position.x = Math.sin(a.ph * .5) * .14 * h * a.mv;
    b.rotation.y = Math.sin(a.ph * .5 + 1.1) * .4 * a.mv;
    const strike = atk ? sm(0, .35, u) * (1 - sm(.45, 1, u)) : 0;
    b.position.z = strike * .7 * h - (hit ? k * .1 * h : 0);
    b.rotation.x = strike * .15 - (hit ? k * .12 : 0);
    const br = 1 + Math.sin(a.pt * 1.8) * .015; b.scale.set(br, 1, br);
  } else if (a.gait === "flyer") {
    b.position.y += Math.sin(a.pt * 2.2) * .18 + Math.sin(a.pt * 5.1) * .04;
    b.rotation.z = a.bank + Math.sin(a.pt * 1.3) * .06;
    b.rotation.x = .18 * a.mv;
    if (atk) { b.position.y -= k * base * .7; b.position.z += k * .5 * h; b.rotation.x += k * .5; }
    if (hit) { b.position.y += k * .25; b.rotation.x -= k * .3; }
    if (a.flap) { const fast = atk || a.mv > .5; a.flap.ph.value += dt * Math.PI * 2 * (fast ? 2.6 : 1.7); a.flap.amp.value += ((fast ? .5 : .28) + Math.sin(a.pt * .7) * .08 - a.flap.amp.value) * Math.min(1, dt * 3); }
  } else if (a.gait === "quadruped") {
    // chồm đứng trên chân sau suốt thời gian cảnh báo rồi đập xuống đúng lúc nổ; xoay quanh điểm chân sau
    let th = 0;
    if (atk) { const tb = (a.attackDur - .4) / a.attackDur; th = u < tb ? -.2 * sm(0, .55, u / tb) : u < tb + .06 ? -.2 + .3 * (u - tb) / .06 : .1 * (1 - sm(tb + .06, 1, u)); }
    if (hit) th -= k * .05;
    b.rotation.x = th; b.position.y += a.pivotZ * Math.sin(th); b.position.z = a.pivotZ - a.pivotZ * Math.cos(th);
    if (a.legs) { const sw = legsIK(o, a, dt, speed, atk && th < -.02); a.bob = (a.bob || 0) + (sw * .012 * h - (a.bob || 0)) * Math.min(1, dt * 6); b.position.y += a.bob; b.rotation.z = Math.sin(a.ph) * .015 * a.mv; }
    if (a.bones) {
      o.g.updateMatrixWorld(true);
      const side = V1.set(1, 0, 0).applyQuaternion(o.g.quaternion);
      if (look) { const want = Math.atan2(look.x - o.g.position.x, look.z - o.g.position.z) - o.g.rotation.y, d = Math.atan2(Math.sin(want), Math.cos(want)); a.look += (Math.max(-.6, Math.min(.6, d)) - a.look) * Math.min(1, dt * 3); }
      const roar = atk ? (th < -.05 ? -.45 * sm(0, .5, u) : .35 * k) : 0;
      for (const hb of a.bones.head.slice(0, 1)) { rotWorld(hb, UP, a.look); rotWorld(hb, side, roar - (hit ? k * .3 : 0) + Math.sin(a.pt * .9) * .04); }
      a.bones.tail.forEach((tb, i) => rotWorld(tb, UP, Math.sin(a.pt * 1.4 - i * .7) * (.08 + .05 * a.mv) - a.look * .15));
      for (const sb of a.bones.spine.slice(0, 1)) rotWorld(sb, side, Math.sin(a.pt * 1.5) * .025);
    }
  } else {
    b.position.y += Math.abs(Math.sin(a.ph)) * .05 * h * a.mv + (a.fly ? Math.sin(a.pt * 2.4) * .12 : 0);
    b.position.z = (atk ? k * .18 * h : 0) - (hit ? k * .08 * h : 0);
    b.rotation.x = (atk ? k * .12 : 0) - (hit ? k * .1 : 0);
  }
  if (a.gait !== "quadruped" && a.gait !== "serpent") { const br = 1 + Math.sin(a.pt * 1.6) * .012 * (1 - a.mv * .5); b.scale.set(1 + (br - 1) * .6, br, 1 + (br - 1) * .6); }
}
export function monsterOneShot(o, name) {
  const a = o.parts.anim; if (!a) return;
  if (!a.mixer || !a.actions[name]) { a.onceName = name; a.onceDur = a.once = name === "attack" ? a.attackDur : .35; return; }
  a.cur = null; play(a, name, .08); a.clipOnce = a.actions[name].getClip().duration * .9;
}

function makeProcMonster(type) {
  const M = MONSTERS[type] || { shape: "boss", hex: BOSS.hex }; const g = new T.Group(), body = new T.Group(); g.add(body);
  const ghost = M.shape === "ghost";
  const bm = new T.MeshStandardMaterial({ color: M.hex, roughness: ghost ? .2 : .5, metalness: .05, transparent: ghost, opacity: ghost ? .72 : 1, emissive: ghost ? M.hex : 0x000000, emissiveIntensity: ghost ? .25 : 1 });
  bm.userData.e0 = bm.emissive.clone(); bm.userData.ei0 = bm.emissiveIntensity;
  const dark = smat(0x2A2030, { roughness: .4 });
  const parts = { bm, mats: [bm], wings: [], segs: [], legs: [] };
  const eye = (x, y, z, s) => { const e = new T.Mesh(new T.SphereGeometry(.09 * s, 16, 12), smat(0xffffff, { roughness: .1 })); e.position.set(x, y, z); const p = new T.Mesh(new T.SphereGeometry(.045 * s, 12, 8), new T.MeshStandardMaterial({ color: 0x111111, emissive: 0xFF3020, emissiveIntensity: .8, roughness: .1 })); p.position.z = .06 * s; e.add(p); body.add(e); return e };
  if (M.shape === "blob") { body.add(mesh(new T.IcosahedronGeometry(.6, 3), bm, 0, .6, 0)); eye(-.2, .8, .48, 1.2); eye(.2, .8, .48, 1.2); [-.3, .3].forEach(x => { const h = mesh(new T.ConeGeometry(.1, .35, 12), dark, x, 1.15, 0); h.rotation.z = -x * .8; body.add(h) }) }
  if (M.shape === "snake") { for (let i = 0; i < 6; i++) { const s = mesh(new T.SphereGeometry(.34 - i * .04, 20, 14), bm, 0, .32, -i * .42); s.scale.set(1, .8, 1.3); body.add(s); parts.segs.push(s) } eye(-.14, .48, .26, 1); eye(.14, .48, .26, 1); const t = mesh(new T.ConeGeometry(.05, .25, 8), smat(0xD23A3A), 0, .3, .42); t.rotation.x = Math.PI / 2; body.add(t) }
  if (M.shape === "bird") { body.position.y = 1.5; body.add(mesh(new T.SphereGeometry(.42, 24, 18), bm, 0, 0, 0)); eye(-.15, .12, .34, 1); eye(.15, .12, .34, 1); const bk = mesh(new T.ConeGeometry(.09, .3, 12), smat(0xE8A92E, { roughness: .3 }), 0, 0, .48); bk.rotation.x = Math.PI / 2; body.add(bk);
    [-1, 1].forEach(sd => { const w = new T.Group(); w.position.set(sd * .3, .05, 0); const wm = mesh(new T.SphereGeometry(.4, 16, 8), bm, sd * .38, 0, 0); wm.scale.set(1, .08, .5); w.add(wm); body.add(w); parts.wings.push({ w, sd }) }) }
  if (M.shape === "spider") { body.add(mesh(new T.SphereGeometry(.5, 24, 18), bm, 0, .55, 0)); body.add(mesh(new T.SphereGeometry(.28, 20, 14), bm, 0, .55, .5)); eye(-.1, .65, .72, .8); eye(.1, .65, .72, .8);
    for (let i = 0; i < 6; i++) { const sd = i < 3 ? -1 : 1, k = i % 3; const l = new T.Group(); l.position.set(sd * .35, .55, (k - 1) * .28); const m = mesh(new T.CapsuleGeometry(.03, .7, 4, 8), smat(0x2A1A10), sd * .35, -.12, 0); m.rotation.z = sd * -.6 + Math.PI / 2; l.add(m); body.add(l); parts.legs.push(l) } }
  if (ghost) { body.position.y = .4; body.add(mesh(new T.SphereGeometry(.5, 28, 20), bm, 0, .9, 0)); const sk = mesh(new T.CylinderGeometry(.5, .62, .8, 28, 1, true), bm, 0, .45, 0); body.add(sk); eye(-.17, .98, .42, 1.2); eye(.17, .98, .42, 1.2) }
  if (M.shape === "boss") { const bigGlow = smat(0x5E1A26, { roughness: .6 });
    const torso = mesh(new T.SphereGeometry(1.6, 32, 24), bm, 0, 2.2, 0); torso.scale.set(1, .9, 1.25); body.add(torso);
    const head = new T.Group(); head.position.set(0, 3.4, 1.1); const hd = mesh(new T.SphereGeometry(.9, 28, 20), bm, 0, 0, 0); hd.scale.set(1, .85, 1.2); head.add(hd);
    [-.35, .35].forEach(x => { const e = new T.Mesh(new T.SphereGeometry(.16, 16, 12), new T.MeshStandardMaterial({ color: 0xFFD34D, emissive: 0xFFB020, emissiveIntensity: 3 })); e.position.set(x, .2, .75); head.add(e) });
    [-.5, .5].forEach(x => { const h = mesh(new T.ConeGeometry(.18, .9, 16), dark, x, .8, -.1); h.rotation.z = -x * .6; head.add(h) }); const jaw = mesh(new T.BoxGeometry(.9, .2, .6), bigGlow, 0, -.45, .5); head.add(jaw); body.add(head); parts.head = head;
    [-1, 1].forEach(sd => { const w = new T.Group(); w.position.set(sd * 1.3, 3, -.3); const wm = mesh(new T.SphereGeometry(1.6, 24, 8), smat(0x5E1A26, { roughness: .7, side: T.DoubleSide }), sd * 1.6, 0, 0); wm.scale.set(1, .05, .6); w.add(wm); body.add(w); parts.wings.push({ w, sd }) });
    for (let i = 0; i < 5; i++) body.add(mesh(new T.ConeGeometry(.25, .7, 12), dark, 0, 3.6 - i * .35, -.6 - i * .35));
    [-1, 1].forEach(sd => [-1, 1].forEach(fz => body.add(mesh(new T.CylinderGeometry(.3, .35, 1, 16), bm, sd * .9, .5, fz * .8)))) }
  g.traverse(o => { if (o.isMesh) o.castShadow = true });
  const labelY = M.shape === "boss" ? 5.6 : M.shape === "bird" ? 2.3 : 1.7;
  return { g, body, parts, labelY, glb: false };
}
