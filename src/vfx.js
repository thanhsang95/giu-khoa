/* Hiệu ứng kỹ năng và chiến đấu. Mỗi kỹ năng có hình ảnh gợi đúng ý nghĩa bài học:
   Deny = khiên lục giác chặn, Sandbox = lồng ánh sáng, Hook = xích móc chặn trước khi chạy,
   Biến Môi Trường = ký tự { } niêm phong, Xoay Khoá = ấn khoá xoay, chìa cũ vỡ chìa mới sáng.
   Hạt dùng một hệ Points chung (tái sử dụng bộ nhớ), hình phẳng dưới đất dùng một shader decal chung. */
import * as T from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { SKILLS } from "./content.js";

const rnd = Math.random, TAU = Math.PI * 2;
const OUT = "#include <tonemapping_fragment>\n#include <colorspace_fragment>\n";

/* ---------- hệ hạt ---------- */
class Particles {
  constructor(scene, max, additive) {
    this.max = max; this.n = 0;
    const f = k => new Float32Array(max * k);
    Object.assign(this, { pos: f(3), col: f(3), size: f(1), alpha: f(1), vel: f(3), life: f(1), ml: f(1), s0: f(1), s1: f(1), a0: f(1), grav: f(1), drag: f(1) });
    const g = new T.BufferGeometry();
    const attr = (name, arr, k) => { const a = new T.BufferAttribute(arr, k); a.setUsage(T.DynamicDrawUsage); g.setAttribute(name, a); return a; };
    this.aPos = attr("position", this.pos, 3); this.aCol = attr("pcolor", this.col, 3); this.aSize = attr("psize", this.size, 1); this.aAlpha = attr("palpha", this.alpha, 1);
    this.mat = new T.ShaderMaterial({
      uniforms: { scale: { value: innerHeight / 2 } }, transparent: true, depthWrite: false,
      blending: additive ? T.AdditiveBlending : T.NormalBlending,
      vertexShader: `attribute float psize; attribute float palpha; attribute vec3 pcolor; varying float vA; varying vec3 vC; uniform float scale;
        void main(){ vA=palpha; vC=pcolor; vec4 mv=modelViewMatrix*vec4(position,1.0); gl_PointSize=psize*scale/max(0.1,-mv.z); gl_Position=projectionMatrix*mv; }`,
      fragmentShader: additive
        ? `varying float vA; varying vec3 vC; void main(){ float d=length(gl_PointCoord-0.5)*2.0; float a=pow(max(0.0,1.0-d),1.8)*vA; gl_FragColor=vec4(vC*a,a);\n${OUT}}`
        : `varying float vA; varying vec3 vC; void main(){ vec2 p=gl_PointCoord-0.5; float d=length(p)*2.0; float n=0.85+0.15*sin(p.x*23.0+p.y*17.0); float a=smoothstep(1.0,0.15,d)*vA*n; gl_FragColor=vec4(vC,a);\n${OUT}}`
    });
    this.points = new T.Points(g, this.mat); this.points.frustumCulled = false; this.points.renderOrder = additive ? 3 : 2; scene.add(this.points);
  }
  emit(p, v, c, { size = .25, size1 = 0, life = .8, grav = 0, drag = 1.5, alpha = 1 } = {}) {
    if (this.n >= this.max) return; const i = this.n++, i3 = i * 3;
    this.pos.set([p.x, p.y, p.z], i3); this.vel.set([v.x, v.y, v.z], i3); this.col.set([c.r, c.g, c.b], i3);
    this.life[i] = this.ml[i] = life * (.75 + rnd() * .5); this.s0[i] = size; this.s1[i] = size1; this.a0[i] = alpha; this.grav[i] = grav; this.drag[i] = drag;
  }
  update(dt) {
    let i = 0;
    while (i < this.n) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) { this.kill(i); continue; }
      const i3 = i * 3, k = Math.max(0, 1 - this.drag[i] * dt);
      this.vel[i3] *= k; this.vel[i3 + 1] = this.vel[i3 + 1] * k - this.grav[i] * dt; this.vel[i3 + 2] *= k;
      this.pos[i3] += this.vel[i3] * dt; this.pos[i3 + 1] += this.vel[i3 + 1] * dt; this.pos[i3 + 2] += this.vel[i3 + 2] * dt;
      const u = 1 - this.life[i] / this.ml[i];
      this.size[i] = this.s0[i] + (this.s1[i] - this.s0[i]) * u;
      this.alpha[i] = this.a0[i] * Math.min(1, u * 8) * (1 - u * u);
      i++;
    }
    for (const a of [this.aPos, this.aCol, this.aSize, this.aAlpha]) { a.needsUpdate = true; a.clearUpdateRanges(); }
    this.points.geometry.setDrawRange(0, this.n);
  }
  kill(i) {
    const j = --this.n; if (i === j) return;
    for (const [arr, k] of [[this.pos, 3], [this.vel, 3], [this.col, 3]]) arr.copyWithin(i * k, j * k, j * k + k);
    for (const arr of [this.size, this.alpha, this.life, this.ml, this.s0, this.s1, this.a0, this.grav, this.drag]) arr[i] = arr[j];
  }
  clear() { this.n = 0; this.points.geometry.setDrawRange(0, 0); }
}

/* ---------- decal phẳng dưới đất: vòng phép, lưới, cảnh báo, ấn khoá, vòng mục tiêu ---------- */
const DECAL = { circle: 0, grid: 1, telegraph: 2, sigil: 3, target: 4 };
const decalGeo = new T.PlaneGeometry(2, 2); decalGeo.rotateX(-Math.PI / 2);
function decalMat(mode, hex, additive = true) {
  return new T.ShaderMaterial({
    uniforms: { color: { value: new T.Color(hex) }, alpha: { value: 1 }, t: { value: 0 }, prog: { value: 0 }, mode: { value: mode } },
    transparent: true, depthWrite: false, blending: additive ? T.AdditiveBlending : T.NormalBlending,
    polygonOffset: true, polygonOffsetFactor: -2,
    vertexShader: "varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }",
    fragmentShader: `uniform vec3 color; uniform float alpha,t,prog; uniform int mode; varying vec2 vUv;
      float ring(float r,float R,float w){ return smoothstep(w,0.0,abs(r-R)); }
      void main(){
        vec2 p=vUv*2.0-1.0; float r=length(p), a=atan(p.y,p.x), v=0.0;
        if(mode==0){ v=ring(r,.95,.035)+ring(r,.8,.02)+ring(r,.56,.015)*.8;
          float k=fract((a+t*1.6)*12.0/6.2832); v+=step(.81,r)*step(r,.93)*smoothstep(.18,.0,abs(k-.5))*0.9;
          float s=abs(sin((a-t*.8)*2.5)); v+=smoothstep(.025,0.0,abs(r-(.18+.36*s)))*.8; }
        else if(mode==1){ vec2 g=abs(fract(p*3.0)-.5); v=smoothstep(.44,.5,max(g.x,g.y))*.9+ring(r,.97,.035)*1.3; v*=0.6+0.4*sin(t*14.0-r*8.0); }
        else if(mode==2){ v=ring(r,.965,.035)*1.4+step(r,prog)*.32+smoothstep(.04,0.0,abs(r-prog))*1.2; }
        else if(mode==3){ v=ring(r,.95,.03)+ring(r,.72,.02)+ring(r,.42,.02)*.8; float k=fract((a-t*2.4)*8.0/6.2832);
          v+=step(.73,r)*step(r,.93)*step(.55,k)*step(k,.8)*.8; float k2=fract((a+t*3.0)*5.0/6.2832); v+=step(.43,r)*step(r,.7)*smoothstep(.06,0.0,abs(k2-.5))*.7; }
        else { float k=fract((a+t)*14.0/6.2832); v=ring(r,.9,.06)*step(.35,k); }
        v*=step(r,1.0); gl_FragColor=vec4(color*v*2.2, clamp(v*alpha,0.0,1.0));\n${OUT}}`
  });
}

/* ---------- texture vẽ bằng canvas: chấm sáng, ký tự, chìa khoá, xích ---------- */
function canvasTex(w, h, draw) { const c = document.createElement("canvas"); c.width = w; c.height = h; draw(c.getContext("2d"), w, h); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; return t; }
const TEX = {
  glow: canvasTex(64, 64, (x, w) => { const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, "#fff"); g.addColorStop(.25, "rgba(255,255,255,.75)"); g.addColorStop(1, "rgba(255,255,255,0)"); x.fillStyle = g; x.fillRect(0, 0, w, w); }),
  glyph: ch => canvasTex(128, 128, (x) => { x.font = "bold 96px Consolas, monospace"; x.textAlign = "center"; x.textBaseline = "middle"; x.shadowColor = "#fff"; x.shadowBlur = 18; x.fillStyle = "#fff"; x.fillText(ch, 64, 70); }),
  key: canvasTex(128, 128, (x) => { x.strokeStyle = "#fff"; x.fillStyle = "#fff"; x.lineWidth = 10; x.shadowColor = "#fff"; x.shadowBlur = 14;
    x.beginPath(); x.arc(40, 64, 22, 0, TAU); x.stroke(); x.fillRect(60, 59, 54, 10); x.fillRect(96, 69, 8, 18); x.fillRect(82, 69, 8, 12); }),
  cross: canvasTex(128, 128, (x) => { x.strokeStyle = "#fff"; x.lineWidth = 16; x.lineCap = "round"; x.shadowColor = "#fff"; x.shadowBlur = 16; x.beginPath(); x.moveTo(30, 30); x.lineTo(98, 98); x.moveTo(98, 30); x.lineTo(30, 98); x.stroke(); }),
  chain: canvasTex(32, 64, (x) => { x.strokeStyle = "#fff"; x.lineWidth = 6; x.beginPath(); x.ellipse(16, 18, 9, 15, 0, 0, TAU); x.stroke(); x.fillStyle = "#fff"; x.fillRect(13, 36, 6, 28); })
};
TEX.chain.wrapT = T.RepeatWrapping;
const GLYPH = { open: TEX.glyph("{"), close: TEX.glyph("}") };

const hdr = (hex, k) => new T.Color(hex).multiplyScalar(k);
function sprite(tex, hex, k, size) {
  const s = new T.Sprite(new T.SpriteMaterial({ map: tex, color: hdr(hex, k), blending: T.AdditiveBlending, depthWrite: false, transparent: true }));
  s.scale.setScalar(size); return s;
}
function addMat(hex, k, extra) { return new T.MeshBasicMaterial(Object.assign({ color: hdr(hex, k), transparent: true, depthWrite: false, blending: T.AdditiveBlending }, extra || {})); }

/* Khiên lục giác: shader lưới hex + viền Fresnel trên nửa cầu. */
function shieldMat(hex) {
  return new T.ShaderMaterial({
    uniforms: { color: { value: new T.Color(hex) }, alpha: { value: 1 }, t: { value: 0 } }, transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide,
    vertexShader: "varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ vUv=uv; vec4 mv=modelViewMatrix*vec4(position,1.0); vN=normalize(normalMatrix*normal); vV=normalize(-mv.xyz); gl_Position=projectionMatrix*mv; }",
    fragmentShader: `uniform vec3 color; uniform float alpha,t; varying vec2 vUv; varying vec3 vN; varying vec3 vV;
      float hexd(vec2 p){ p.x*=1.1547; p.y+=mod(floor(p.x),2.0)*0.5; p=abs(fract(p)-0.5); return abs(max(p.x*1.5+p.y,p.y*2.0)-1.0); }
      void main(){ float h=smoothstep(.1,.0,hexd(vUv*vec2(18.0,7.0))); float f=pow(1.0-abs(dot(vN,vV)),2.2);
        float sweep=smoothstep(.15,.0,abs(fract(vUv.y*1.0-t*1.4)-.5)-.35);
        float a=(h*(.55+sweep)+f*.9+.05)*alpha; gl_FragColor=vec4(color*(1.2+h*2.5),clamp(a,0.0,1.0));\n${OUT}}`
  });
}

export function createVFX({ scene, camera, renderer, quality, H }) {
  const hi = quality === "high";
  const glow = new Particles(scene, hi ? 5000 : quality === "light" ? 1200 : 2200, true), smoke = new Particles(scene, hi ? 1200 : quality === "light" ? 300 : 500, false);
  const fx = [];             // hiệu ứng có vòng đời: { t, dur, update(u, dt), dispose() }
  const shots = [];
  const V = new T.Vector3(), V2 = new T.Vector3(), C = new T.Color();
  const api = { shake: 0 };

  /* hậu kỳ: bloom cho phần phát sáng ở chất lượng Cao */
  let composer = null;
  if (hi && new URLSearchParams(location.search).get("bloom") !== "0") {
    const rt = new T.WebGLRenderTarget(innerWidth, innerHeight, { type: T.HalfFloatType, samples: 4 });
    composer = new EffectComposer(renderer, rt);
    composer.addPass(new RenderPass(scene, camera));
    composer.addPass(new UnrealBloomPass(new T.Vector2(innerWidth / 2, innerHeight / 2), .55, .45, .92));
    composer.addPass(new OutputPass());
  }
  api.render = () => composer ? composer.render() : renderer.render(scene, camera);
  api.resize = (w, h) => { if (composer) { composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(w, h); } glow.mat.uniforms.scale.value = smoke.mat.uniforms.scale.value = h * renderer.getPixelRatio() / 2; };

  const add = (obj, dur, update) => { if (obj) scene.add(obj); const e = { obj, t: 0, dur, update }; fx.push(e); return e; };
  const decal = (mode, hex, pos, size, dur, update, additive) => {
    const m = new T.Mesh(decalGeo, decalMat(mode, hex, additive)); m.position.set(pos.x, H(pos.x, pos.z) + .06, pos.z); m.scale.setScalar(size); m.renderOrder = 1;
    return add(m, dur, update);
  };
  const rand3 = (s, up = 0) => V2.set((rnd() - .5) * 2 * s, (rnd() - .5) * 2 * s + up, (rnd() - .5) * 2 * s);
  const sparks = (pos, hex, n, { speed = 4, up = 2, size = .22, life = .7, grav = 6, k = 2.5, spread = 0 } = {}) => {
    C.copy(hdr(hex, k)); for (let i = 0; i < n; i++) { V.copy(pos); if (spread) V.add(rand3(spread)); glow.emit(V, rand3(speed, up), C, { size, life, grav, drag: 1.8 }); }
  };
  const puff = (pos, hex, n, { speed = 1.2, up = 1, size = .9, size1 = 2.2, life = 1.4, alpha = .45, spread = .3 } = {}) => {
    C.setHex(hex); for (let i = 0; i < n; i++) { V.copy(pos).add(rand3(spread)); smoke.emit(V, rand3(speed, up), C, { size, size1, life, grav: -.4, drag: 1.2, alpha }); }
  };
  const shock = (pos, hex, size, dur = .5) => decal(DECAL.circle, hex, pos, .3, dur, (u, dt, e) => { e.obj.scale.setScalar(.3 + size * Math.pow(u, .5)); e.obj.material.uniforms.alpha.value = 1 - u; e.obj.material.uniforms.t.value += dt; });

  /* ---------- ra chiêu: vòng phép dưới chân ---------- */
  api.castCircle = (pos, skill) => {
    const hex = SKILLS[skill].hex;
    decal(DECAL.circle, hex, pos, .2, .65, (u, dt, e) => { e.obj.scale.setScalar(.2 + 1.3 * Math.min(1, u * 3)); e.obj.material.uniforms.t.value += dt * 2; e.obj.material.uniforms.alpha.value = u < .6 ? 1 : (1 - u) / .4; });
    sparks(V.copy(pos).setY(pos.y + .15), hex, 14, { speed: 1.5, up: 2.5, size: .14, grav: -1, life: .6 });
  };

  /* ---------- đạn theo kỹ năng ---------- */
  // from: điểm xuất phát; aim(): vị trí tâm mục tiêu hiện tại; onHit(): gọi khi tới nơi (null nếu chỉ để nhìn).
  api.cast = (skill, from, target, aim, onHit, anchor) => {
    const hex = SKILLS[skill].hex, g = new T.Group(); g.position.copy(from);
    g.add(sprite(TEX.glow, hex, 3, .75)); g.add(sprite(TEX.glow, 0xffffff, 2, .28));
    const s = { skill, g, target, aim, onHit, anchor, t: 0, from: from.clone(), arc: .8 + rnd() * .6, side: (rnd() - .5) * 1.2, parts: {} };
    if (skill === "sandbox") { const cube = new T.Mesh(new T.IcosahedronGeometry(.28, 1), addMat(hex, 2.5, { wireframe: true })); g.add(cube); s.parts.spin = cube; }
    if (skill === "deny") { const bolt = new T.Mesh(new T.ConeGeometry(.12, .9, 10), addMat(hex, 3)); bolt.rotation.x = Math.PI / 2; const holder = new T.Group(); holder.add(bolt); g.add(holder); s.parts.aimer = holder; }
    if (skill === "env") { const o = new T.Group(); const a = sprite(GLYPH.open, hex, 3, .55), b = sprite(GLYPH.close, hex, 3, .55); a.position.x = -.35; b.position.x = .35; o.add(a, b); g.add(o); s.parts.orbit = o; }
    if (skill === "rotate") { const k = sprite(TEX.key, hex, 3, .8); g.add(k); s.parts.key = k; }
    if (skill === "hook") {
      const head = new T.Mesh(new T.TorusGeometry(.18, .05, 8, 16, Math.PI * 1.3), addMat(hex, 3)); g.add(head); s.parts.spin = head;
      const chainMat = new T.MeshBasicMaterial({ map: TEX.chain.clone(), color: hdr(hex, 2.2), transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide });
      chainMat.map.wrapT = T.RepeatWrapping; chainMat.map.needsUpdate = true;
      const chain = new T.Mesh(new T.CylinderGeometry(.05, .05, 1, 6, 1, true), chainMat); scene.add(chain); s.parts.chain = chain;
    }
    scene.add(g); shots.push(s); return s;
  };

  /* ---------- trúng đòn ---------- */
  // eff: "good" | "part" | "bad"; pos: tâm mục tiêu; ground: chân mục tiêu; big: boss.
  api.impact = (skill, eff, pos, ground, big) => {
    const hex = SKILLS[skill].hex, R = big ? 2.6 : 1;
    if (eff === "bad") {
      puff(pos, 0x6c6c6c, big ? 14 : 8, { size: .6 * R, size1: 1.8 * R, alpha: .5 }); sparks(pos, 0x9a9a9a, 6, { speed: 2, k: 1.2, size: .15 });
      const x = sprite(TEX.cross, 0xff3030, 3, .1); x.position.copy(pos).setY(pos.y + .3 * R);
      add(x, .55, (u) => { x.scale.setScalar(R * (.6 + u * .5)); x.material.opacity = 1 - u; });
      api.shake = Math.max(api.shake, .25); return;
    }
    if (eff === "part") { sparks(pos, 0xFFB030, big ? 22 : 12, { speed: 3.5, size: .16 }); shock(ground, 0xFFB030, 1.6 * R, .4); return; }
    // đúng kỹ năng
    sparks(pos, hex, big ? 50 : 28, { speed: 5, up: 2.5, size: .2 }); sparks(pos, 0xffffff, 10, { speed: 3, size: .12, k: 3 });
    shock(ground, hex, 2.2 * R, .55);
    if (skill === "deny") {
      const m = new T.Mesh(new T.SphereGeometry(1, 40, 20, 0, TAU, 0, Math.PI / 2), shieldMat(hex)); m.position.copy(ground).setY(ground.y + .02);
      add(m, .9, (u, dt) => { const k = Math.min(1, u * 5); m.scale.set(R * 1.3 * k, R * 1.6 * k, R * 1.3 * k); m.material.uniforms.t.value += dt; m.material.uniforms.alpha.value = u < .55 ? 1 : (1 - u) / .45; });
      const x = sprite(TEX.cross, hex, 3.2, 1); x.position.copy(pos).setY(pos.y + .2 * R);
      add(x, .8, (u) => { x.scale.setScalar(R * (1.4 - u * .4)); x.material.opacity = u < .5 ? 1 : (1 - u) * 2; });
      setTimeout(() => sparks(V.copy(ground).setY(ground.y + R), hex, 26, { speed: 4, up: 1, size: .18, grav: 9, spread: R * .8 }), 450);
    }
    if (skill === "sandbox") {
      const n = big ? 14 : 10, rr = R * 1.15, bars = new T.Group(); bars.position.copy(ground);
      const geo = new T.CylinderGeometry(.035 * R, .035 * R, 2.6 * R, 6), mat = addMat(hex, 2.6);
      for (let i = 0; i < n; i++) { const b = new T.Mesh(geo, mat); const a = i / n * TAU; b.position.set(Math.cos(a) * rr, 1.3 * R, Math.sin(a) * rr); bars.add(b); }
      const lid = new T.Mesh(new T.TorusGeometry(rr, .04 * R, 6, 40), mat); lid.rotation.x = Math.PI / 2; lid.position.y = 2.6 * R; bars.add(lid);
      add(bars, 1.1, (u) => { const d = Math.min(1, u * 6); bars.position.y = ground.y + (1 - d) * 5 * R; mat.opacity = u < .7 ? 1 : (1 - u) / .3; });
      decal(DECAL.grid, hex, ground, rr * 1.15, 1.1, (u, dt, e) => { e.obj.material.uniforms.t.value += dt; e.obj.material.uniforms.alpha.value = u < .7 ? 1 : (1 - u) / .3; });
      setTimeout(() => sparks(V.copy(ground).setY(ground.y + .1), hex, 24, { speed: 3, up: .5, size: .16, spread: rr * .6, grav: 2 }), 170);
    }
    if (skill === "hook") {
      sparks(pos, 0xFFE08A, 30, { speed: 7, up: 3, size: .13, grav: 12, life: .55, k: 3 });
      const ring = new T.Mesh(new T.TorusGeometry(.6 * R, .07, 8, 30, Math.PI * 1.4), addMat(hex, 3)); ring.position.copy(pos);
      add(ring, .5, (u) => { ring.lookAt(camera.position); ring.rotateZ(u * 6); ring.scale.setScalar(1 + u * .6); ring.material.opacity = 1 - u; });
    }
    if (skill === "env") {
      const g = new T.Group(); g.position.copy(pos); const n = 8;
      for (let i = 0; i < n; i++) { const s = sprite(i % 2 ? GLYPH.close : GLYPH.open, hex, 4, .8 * R); s.userData.a = i / n * TAU; g.add(s); }
      add(g, 1, (u, dt) => { const r = R * (1.5 - 1.3 * Math.pow(u, 1.5)); g.children.forEach((s, i) => { const a = s.userData.a + u * 7; s.position.set(Math.cos(a) * r, Math.sin(u * 9 + i) * .2 * R, Math.sin(a) * r); s.material.opacity = u < .8 ? 1 : (1 - u) * 5; }); });
      puff(pos, 0x8FB4FF, big ? 12 : 7, { size: .8 * R, size1: 2 * R, alpha: .25, up: .5 });
      setTimeout(() => sparks(pos, hex, 30, { speed: 4.5, size: .18 }), 850);
    }
    if (skill === "rotate") {
      decal(DECAL.sigil, hex, ground, 2 * R, 1.3, (u, dt, e) => { e.obj.material.uniforms.t.value += dt * (1 + u * 3); e.obj.material.uniforms.alpha.value = u < .75 ? Math.min(1, u * 6) : (1 - u) / .25; });
      const oldK = sprite(TEX.key, 0xB0A6C8, 2.4, 1.5 * R), newK = sprite(TEX.key, 0xFFE08A, 4.5, 1.5 * R);
      oldK.position.copy(pos); newK.position.copy(pos); newK.material.opacity = 0;
      add(oldK, .5, (u) => { oldK.material.rotation = u * 6; oldK.material.opacity = 1 - u; oldK.scale.setScalar(1.5 * R * (1 + u * .3)); });
      setTimeout(() => { sparks(pos, 0x9a8fb0, 22, { speed: 4, size: .14, k: 1.5, grav: 8 }); scene.add(newK);
        add(newK, .8, (u) => { newK.position.y = pos.y + u * .8 * R; newK.material.opacity = u < .6 ? 1 : (1 - u) / .4; newK.scale.setScalar(R * (.8 + Math.min(1, u * 4) * .9)); }); sparks(pos, 0xFFE08A, 26, { speed: 3.5, size: .18, k: 3 }); }, 480);
    }
  };

  /* ---------- quái xuất hiện, quái chết, nhặt đồ, bị đánh ---------- */
  api.spawn = (from, to) => { C.copy(hdr(0xB98AF2, 2.5)); for (let i = 0; i < 26; i++) { V.copy(from).add(rand3(.6, 1)); V2.copy(to).sub(V).multiplyScalar(1.6).add(rand3(.8)); glow.emit(V, V2, C, { size: .2, life: .6, drag: 1 }); } puff(to, 0x3a2a55, 6, { size: .6, size1: 1.6, alpha: .4 }); };
  api.death = (pos, hex, big) => {
    const R = big ? 3 : 1; C.copy(hdr(hex, 2));
    for (let i = 0; i < (big ? 160 : 40); i++) { V.copy(pos).add(rand3(.5 * R)); glow.emit(V, rand3(1.2 * R, 2.5), C, { size: .16 * R, size1: .02, life: 1.4, grav: -1.5, drag: 1.2 }); }
    puff(pos, 0x2a2430, big ? 30 : 10, { size: .8 * R, size1: 2.4 * R, alpha: .55, up: 1.2 });
    sparks(pos, 0xffffff, big ? 30 : 10, { speed: 4 * R, size: .12 });
  };
  api.burst = (pos, hex, n, up) => { const cs = Array.isArray(hex) ? hex : [hex]; cs.forEach(h => sparks(pos, h, Math.ceil((n || 30) / cs.length), { speed: 3.5, up: up || 3, size: .18, grav: 6 })); };
  api.pickup = pos => sparks(pos, 0xFFD34D, 20, { speed: 2.5, up: 3, size: .15, grav: 3 });
  api.hurt = pos => sparks(pos, 0xFF4040, 10, { speed: 3, size: .14, k: 2 });
  api.intent = pos => { shock(pos, 0xFF5A5A, 6, .6); sparks(V.copy(pos).setY(pos.y + 3), 0xFF5A5A, 30, { speed: 4, size: .2 }); };
  api.hint = (pos, big) => shock(pos, 0xFFD34D, big ? 5 : 2, .5);
  api.knockback = (pos) => puff(pos, 0x8a7a60, 4, { size: .4, size1: 1.2, alpha: .35, up: .3, speed: .8 });

  /* Boss dậm: vùng đỏ lấp dần trong dur giây rồi nổ. Trả về object có .pos để kiểm tra trúng. */
  api.slam = (pos, radius, dur, onBoom) => {
    const e = decal(DECAL.telegraph, 0xE03A3A, pos, radius, dur + .05, (u, dt, e) => { e.obj.material.uniforms.prog.value = Math.min(1, u * 1.04); e.obj.material.uniforms.alpha.value = .75 + Math.sin(e.t * 18) * .2 * u; });
    setTimeout(() => {
      onBoom && onBoom();
      const g = V.set(pos.x, H(pos.x, pos.z) + .2, pos.z).clone();
      puff(g, 0x8a7a60, hi ? 34 : 18, { size: 1, size1: 3.2, alpha: .55, up: .6, speed: 4.5, spread: radius * .4, life: 1.6 });
      C.copy(hdr(0x5a4632, 1)); for (let i = 0; i < 30; i++) { V.copy(g).add(rand3(radius * .5)); V.y = g.y; smoke.emit(V, rand3(3, 6), C, { size: .18, size1: .14, life: 1.1, grav: 14, drag: .4, alpha: .95 }); }
      sparks(g, 0xFF6A3A, 30, { speed: 6, up: 2, size: .16 }); shock(g, 0xFF5A3A, radius * 1.4, .45);
      api.shake = Math.max(api.shake, .55);
    }, dur * 1000);
    return e;
  };
  /* Vòng mục tiêu: nét đứt xoay dưới chân mục tiêu. */
  const tgt = new T.Mesh(decalGeo, decalMat(DECAL.target, 0xFFD34D)); tgt.visible = false; tgt.renderOrder = 1; scene.add(tgt);
  api.target = (pos, size, t) => { if (!pos) { tgt.visible = false; return; } tgt.visible = true; tgt.position.set(pos.x, pos.y + .07, pos.z); tgt.scale.setScalar(size); tgt.material.uniforms.t.value = t; };

  api.clear = () => {
    for (const s of shots) { scene.remove(s.g); if (s.parts.chain) scene.remove(s.parts.chain); } shots.length = 0;
    for (const e of fx) if (e.obj) scene.remove(e.obj); fx.length = 0; glow.clear(); smoke.clear();
  };

  api.update = (dt, t) => {
    // đạn: bay vòng cung nhẹ tới tâm mục tiêu, để lại vệt hạt
    for (let i = shots.length - 1; i >= 0; i--) {
      const s = shots[i]; s.t += dt;
      const dead = s.target.dead, tp = dead ? s.last : s.aim(); s.last = tp;
      const dist = s.from.distanceTo(tp), dur = Math.max(.18, dist / 24), u = Math.min(1, s.t / dur);
      V.lerpVectors(s.from, tp, u); V.y += Math.sin(u * Math.PI) * s.arc; V2.set(-(tp.z - s.from.z), 0, tp.x - s.from.x).normalize().multiplyScalar(Math.sin(u * Math.PI) * s.side); V.add(V2);
      const prev = s.g.position.clone(); s.g.position.copy(V);
      const hex = SKILLS[s.skill].hex; C.copy(hdr(hex, 2.2));
      for (let k = 0; k < 3; k++) glow.emit(V2.lerpVectors(prev, V, k / 3), rand3(.35), C, { size: .2, size1: .02, life: .35, drag: 3 });
      if (s.parts.spin) { s.parts.spin.rotation.x += dt * 9; s.parts.spin.rotation.y += dt * 7; }
      if (s.parts.aimer) s.parts.aimer.lookAt(tp);
      if (s.parts.orbit) s.parts.orbit.rotation.z = s.t * 10;
      if (s.parts.key) s.parts.key.material.rotation = -s.t * 12;
      if (s.parts.chain) { const a = s.anchor ? s.anchor() : s.from, ch = s.parts.chain, len = a.distanceTo(V); ch.position.lerpVectors(a, V, .5); ch.scale.set(1, len, 1); ch.lookAt(V); ch.rotateX(Math.PI / 2); ch.material.map.repeat.set(1, len * 3); }
      if (u >= 1) {
        scene.remove(s.g); shots.splice(i, 1);
        if (s.parts.chain) { const ch = s.parts.chain; add(null, .18, (q) => { ch.material.opacity = 1 - q; if (q >= .99) scene.remove(ch); }); }
        if (!dead && s.onHit) s.onHit();
      }
    }
    for (let i = fx.length - 1; i >= 0; i--) {
      const e = fx[i]; e.t += dt; const u = Math.min(1, e.t / e.dur);
      e.update && e.update(u, dt, e);
      if (u >= 1) { if (e.obj) { scene.remove(e.obj); if (e.obj.isMesh && e.obj.geometry !== decalGeo) e.obj.geometry.dispose(); } fx.splice(i, 1); }
    }
    glow.update(dt); smoke.update(dt);
  };
  return api;
}
