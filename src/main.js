/* Giữ Khoá: vòng lặp game, trạng thái, HUD và dữ liệu team.
   Logic trận đấu giữ nguyên như bản gốc; thế giới 3D ở world.js, nhân vật ở actors.js, máy chủ ở net.js. */
import * as T from "three";
import { COLORS, HATS, hexCss, SKILLS, SKILL_ORDER, MONSTERS, MON_KEYS, BOSS, PRACTICE, RAID, esc, clone, normChar, lookKey, statsOf, scoreOf, accOf } from "./content.js";
import { buildWorld, H, islandR, hash, PLAZA, PORTAL, ARENA } from "./world.js";
import { setGround, activeMonsterTypes, makeCourier, makeMonster, animateCourier, animateMonster, monsterOneShot, setFlash } from "./actors.js";
import { manager, loadCharacters } from "./assets.js";
import { connect, srvNow } from "./net.js";
import { createVFX } from "./vfx.js";

/* =========================================================
   Helpers & rules
   ========================================================= */
const rnd=Math.random;
function toast(m){const t=document.getElementById("toast");t.textContent=m;t.hidden=false;clearTimeout(toast._t);toast._t=setTimeout(()=>t.hidden=true,3000)}
function uid(){return Date.now().toString(36)+Math.floor(rnd()*1e6).toString(36)}
const LOCAL_KEY="giu-khoa-char";
// Chất lượng: high (card rời), low, light (card tích hợp, điện thoại). Lựa chọn tay lưu trong localStorage;
// lựa chọn do game tự hạ thì gắn cờ auto để còn được hạ tiếp nếu vẫn chậm.
const Q_LEVELS=["high","low","light"],Q_NAME={high:"Cao",low:"Thấp",light:"Nhẹ"},Q_DESC={high:"card đồ hoạ rời",low:"máy tầm trung",light:"card tích hợp, điện thoại"};
const Q_URL=new URLSearchParams(location.search).get("q");
const QUALITY=(()=>{const q=Q_URL||localStorage.getItem("giu-khoa-quality");if(Q_LEVELS.includes(q))return q;return "light"})(); // mặc định Nhẹ để máy yếu chạy được; người chơi tự nâng trong mục Đồ hoạ
const Q_AUTO=!Q_URL&&(!localStorage.getItem("giu-khoa-quality")||localStorage.getItem("giu-khoa-quality-auto")==="1");

/* =========================================================
   State
   ========================================================= */
const S={mode:"real",
  real:{chars:{},meId:null,ready:false,stale:false,writable:true,available:null,room:null,raid:null,lobby:{},scores:{}},
  demo:{chars:{},meId:"me-local",ready:true,writable:true,available:true,room:null,raid:null,lobby:{},scores:{}},
  run:null,sheet:null,draftName:"",doneRaids:new Set(),myRoom:null,myReady:false,starting:null,lastBeat:0};
let DB=null,writeChain=Promise.resolve(),scoreChain=Promise.resolve(),scoreUnsub=null,scoreRaidId=null;
const store=()=>S.mode==="demo"?S.demo:S.real;
const me=()=>{const st=store();return st.chars[st.meId]||null};
function lobbyMembers(room){const now=srvNow();return Object.entries(S.real.lobby).filter(([id,d])=>d&&d.raidId===room.id&&now-d.at<15000).map(([id,d])=>({id,ready:!!d.ready}))}
function roomInfo(){if(S.mode!=="real")return null;const room=S.real.room;if(!room)return null;const now=srvNow();
  if(room.state==="live")return now<room.endAt?room:null;
  if(!lobbyMembers(room).length&&now-room.createdAt>60000)return null;return room}
function writeLobby(){if(!DB||!S.myRoom)return;const id=S.real.meId,doc={raidId:S.myRoom,ready:S.myReady,at:srvNow()};S.real.lobby[id]=doc;S.lastBeat=Date.now();DB.doc("lobby/"+id).set(doc).catch(()=>toast("Chưa cập nhật được phòng, thử lại."))}

// Trên đảo chỉ hiện người đã hoạt động trong ONLINE_MS gần nhất; game đang mở cập nhật "seen" mỗi phút.
const ONLINE_MS=180000;
const isOnline=c=>S.mode!=="real"||srvNow()-((c&&c.seen)||0)<ONLINE_MS;
function heartbeat(){if(S.mode!=="real"||!DB||!S.real.writable||document.visibilityState!=="visible")return;const c=me();if(!c)return;
  const doc={...c,seen:srvNow()};S.real.chars[S.real.meId]=doc;DB.doc("characters/"+S.real.meId).set(doc).catch(()=>{})}
setInterval(()=>{heartbeat();syncGear()},60000);
document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible"){heartbeat();syncGear()}});
function saveChar(doc){
  if(S.mode==="real")doc={...doc,seen:srvNow()};
  const st=store();st.chars[st.meId]=doc;refreshUI();syncGear();
  if(S.mode==="demo"||!DB){try{localStorage.setItem(LOCAL_KEY,JSON.stringify(doc))}catch(_){}return}
  const id=st.meId;
  writeChain=writeChain.then(()=>DB.doc("characters/"+id).set(doc)).catch(e=>{
    if(e&&e.code==="permission-denied"){S.real.writable=false;toast("Máy chủ từ chối lưu nhân vật. Kiểm tra lại firestore.rules.")}
    else if(e&&e.code==="resource-exhausted")toast("Máy chủ đã hết hạn mức hôm nay.");else toast("Chưa lưu được nhân vật, thử lại sau.");
  });
}
function saveScore(force){
  const r=S.run;if(!r||r.kind!=="raid")return;const now=performance.now();
  if(!force&&now-r.lastScoreAt<2500)return;r.lastScoreAt=now;
  const st=store(),doc={raidId:r.raidId,dmg:Math.round(r.bossDmg),tdmg:Math.round(r.bossDmg+r.minionDmg),hits:r.hits,good:r.good,part:r.part,bad:r.bad,kills:r.kills,deaths:r.deaths,miss:r.miss,at:srvNow()};doc.score=scoreOf(doc);
  st.scores[st.meId]=doc;
  if(S.mode==="demo"||!DB)return;
  const id=st.meId;scoreChain=scoreChain.then(()=>DB.doc("raidScores/"+id).set(doc)).catch(()=>{});
}

/* =========================================================
   3D world
   ========================================================= */
const canvas=document.getElementById("c");let renderer;
try{renderer=new T.WebGLRenderer({canvas,antialias:true,powerPreference:"high-performance"})}catch(e){document.body.innerHTML='<div class="fatal"><p>Trình duyệt này chưa bật WebGL nên không vẽ được thế giới 3D. Thử Chrome, Edge hoặc Firefox bản mới.</p></div>';throw e}
renderer.setPixelRatio(QUALITY==="high"?Math.min(window.devicePixelRatio||1,1.75):QUALITY==="low"?Math.min(window.devicePixelRatio||1,1):Math.min(window.devicePixelRatio||1,1)*.8);renderer.shadowMap.enabled=true;renderer.shadowMap.type=QUALITY==="light"?T.PCFShadowMap:T.PCFSoftShadowMap;
renderer.outputColorSpace=T.SRGBColorSpace;renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=.95;
const scene=new T.Scene();
const camera=new T.PerspectiveCamera(50,1,.1,900);
const loadingEl=document.getElementById("loading"),loadBar=loadingEl.querySelector("i"),loadTxt=loadingEl.querySelector("span");
manager.onProgress=(url,n,total)=>{const p=Math.round(100*n/Math.max(1,total));loadBar.style.width=p+"%";loadTxt.textContent="Đang dựng đảo Kho Khoá… "+p+"%"};
let W;
try{[W]=await Promise.all([buildWorld({scene,quality:QUALITY}),loadCharacters()])}
catch(e){console.error(e);document.body.innerHTML='<div class="fatal"><p>Không tải được dữ liệu 3D của đảo. Kiểm tra kết nối mạng rồi tải lại trang.</p></div>';throw e}
const GROUND=W.ground,colliders=W.colliders,keyEmblem=W.keyEmblem;
setGround(H);
/* ---------- labels, damage numbers, fx ---------- */
const labelsEl=document.getElementById("labels");
function makeLabel(cls){const d=document.createElement("div");d.className="lbl "+(cls||"");labelsEl.appendChild(d);return d}
const tmpV=new T.Vector3(),tmpW=new T.Vector3();
function project(pos){tmpV.copy(pos).project(camera);if(tmpV.z>1||tmpV.z<-1||Math.abs(tmpV.x)>1.15||Math.abs(tmpV.y)>1.15)return null;return[(tmpV.x*.5+.5)*innerWidth,(-tmpV.y*.5+.5)*innerHeight]}
function placeLabel(el,pos,minY){const p=project(pos);if(!p){el.style.display="none";return}el.style.display="";const y=minY?Math.max(p[1],minY+el.offsetHeight):p[1];el.style.transform=`translate(${p[0]}px,${y}px) translate(-50%,-100%)`}
// nhãn ý đồ của boss luôn nằm dưới cụm đồng hồ + thanh máu boss để người chơi đọc được
function hudBottom(){const t=document.getElementById("timer");return t?t.getBoundingClientRect().bottom+8:0}
const signs=W.signs.map(s=>{const d=makeLabel("sign");d.textContent=s.text;return{d,pos:s.pos}});
const dmgs=[];
function popDmg(pos,text,cls){const d=document.createElement("div");d.className="dmg "+(cls||"");d.textContent=text;labelsEl.appendChild(d);dmgs.push({d,pos:pos.clone().add(new T.Vector3((rnd()-.5)*.6,0,(rnd()-.5)*.6)),t:0})}
const vfx=createVFX({scene,camera,renderer,quality:QUALITY,H});
const burst=(pos,hex,n,up)=>vfx.burst(pos,hex,n,up);
const INTENT_T=12;
// tâm thân mục tiêu (đạn nhắm vào đây) và điểm chân (hiệu ứng mặt đất)
const centerOf=x=>x.o.g.position.clone().setY(x.o.g.position.y+(x.o.labelY||1.7)*.48);
const handPos=()=>P.pos.clone().add(new T.Vector3(Math.sin(P.yaw)*.35,1.25,Math.cos(P.yaw)*.35));
function spawnPickup(pos){const r=S.run;if(!r)return;const g=new T.Group();const gm=new T.MeshStandardMaterial({color:0xF2B33D,emissive:0xC27A10,emissiveIntensity:.9,metalness:.5,roughness:.3});
  const lens=new T.Mesh(new T.TorusGeometry(.24,.06,8,20),gm);lens.position.y=.12;g.add(lens);const glass=new T.Mesh(new T.CircleGeometry(.22,20),new T.MeshBasicMaterial({color:0xCFF3FF,transparent:true,opacity:.55,side:T.DoubleSide}));glass.position.y=.12;g.add(glass);
  const h=new T.Mesh(new T.CylinderGeometry(.045,.05,.36,6),gm);h.position.set(.2,-.16,0);h.rotation.z=.75;g.add(h);g.position.set(pos.x,H(pos.x,pos.z)+.7,pos.z);scene.add(g);r.pickups.push({g,t:25})}
let AC=null;
function beep(kind){try{AC=AC||new (window.AudioContext||window.webkitAudioContext)();const seq={good:[[660,.07],[990,.12]],crit:[[660,.06],[990,.06],[1320,.16]],part:[[520,.14]],bad:[[170,.26]],hint:[[880,.08],[1175,.08],[1568,.14]],pick:[[1200,.07],[1600,.1]],change:[[330,.12],[247,.2]]}[kind]||[];let t0=AC.currentTime;
  seq.forEach(([f,d])=>{const o=AC.createOscillator(),g=AC.createGain();o.type=(kind==="bad"||kind==="change")?"sawtooth":"triangle";o.frequency.value=f;g.gain.setValueAtTime(.0001,t0);g.gain.exponentialRampToValueAtTime(.11,t0+.012);g.gain.exponentialRampToValueAtTime(.0001,t0+d);o.connect(g);g.connect(AC.destination);o.start(t0);o.stop(t0+d+.03);t0+=d*.8})}catch(_){}}
function flashSkill(skill,eff){const b=document.querySelector('.sk[data-s="'+skill+'"]');if(!b)return;b.classList.remove("ok","no","mid");void b.offsetWidth;b.classList.add(eff==="good"?"ok":eff==="part"?"mid":"no");setTimeout(()=>b.classList.remove("ok","no","mid"),450)}
const HINT_SVG='<svg viewBox="0 0 32 32" fill="none" stroke="#F2B33D" stroke-width="2.6" stroke-linecap="round"><circle cx="13" cy="13" r="8"/><circle cx="13" cy="13" r="4.5" stroke-width="1.2" opacity=".55"/><path d="M19 19l8 8"/></svg>';
const CREST_SVG='<svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="32" cy="32" r="29" stroke-width="2"/><circle cx="32" cy="32" r="24.5" stroke-width="1" opacity=".55"/><path d="M32 3v4M32 57v4M3 32h4M57 32h4" stroke-width="2"/><circle cx="32" cy="21" r="7" stroke-width="3.2"/><circle cx="32" cy="21" r="2.2" fill="currentColor" stroke="none"/><path d="M32 28v20M32 40h6M32 46h5" stroke-width="3.2"/></svg>';
const flashEl=document.getElementById("flash");function hurtFlash(){flashEl.style.opacity=1;clearTimeout(hurtFlash._t);hurtFlash._t=setTimeout(()=>flashEl.style.opacity=0,180)}

/* ---------- player & mates ---------- */
let player=null,playerLook=null;
const P={pos:PLAZA.clone().add(new T.Vector3(0,0,-1)),yaw:Math.PI,target:null,hp:100,down:0};
const mates={};

function syncGear(){
  const st=store(),c=me();
  if(c){if(!player||playerLook!==lookKey(c)){if(player){scene.remove(player.g);player.lbl.remove()}player=makeCourier(COLORS[c.look.color].hex,c.look.hat);playerLook=lookKey(c);scene.add(player.g);player.lbl=makeLabel("me")}
    player.g.visible=true;player.lbl.className="lbl me";player.lbl.innerHTML=esc(c.name)+"<small>bạn</small>";player.lbl.hidden=false}
  else if(player){player.g.visible=false;player.lbl.hidden=true}
  const ids=Object.keys(st.chars).filter(id=>id!==st.meId&&isOnline(st.chars[id])).sort();
  for(const id of Object.keys(mates))if(!ids.includes(id)||mates[id].look!==lookKey(st.chars[id])){scene.remove(mates[id].c.g);mates[id].lbl.remove();delete mates[id]}
  ids.forEach((id,i)=>{const c=st.chars[id];let m=mates[id];
    if(!m){const cr=makeCourier(COLORS[c.look.color].hex,c.look.hat);scene.add(cr.g);m=mates[id]={c:cr,look:lookKey(c),lbl:makeLabel(),seed:hash(i,99),wander:rnd()*10,home:new T.Vector3(),lastDmg:0,fx:0}}
    const n=Math.max(ids.length,6),a=Math.PI*.15+(i/n)*Math.PI*1.7,r=6+Math.floor(i/12)*2.2;m.home.set(PLAZA.x+Math.cos(a)*r,0,PLAZA.z-Math.sin(a)*r*.75+1);
    m.lbl.className="lbl";m.lbl.innerHTML=esc(c.name)});
}

/* =========================================================
   Runs (practice / raid)
   ========================================================= */
function activeRaid(st){const r=st.raid;if(!r||r.state!=="live")return null;const now=srvNow();if(now<r.endAt&&!S.doneRaids.has(r.id))return r;return null}
function startRun(kind,raid){
  const c=me();if(!c)return;if(S.run)endRunCleanup();
  const now=srvNow();let startAt,minionEnd,bossEnd;
  if(kind==="raid"){startAt=raid.startAt;minionEnd=startAt+RAID.minions*1000;bossEnd=raid.endAt}else{startAt=now+3000;minionEnd=startAt+PRACTICE.minions*1000;bossEnd=startAt+PRACTICE.boss*1000}
  const st=statsOf(c);
  S.run={kind,raidId:raid&&raid.id,startAt,minionEnd,bossEnd,monsters:[],boss:null,shots:0,nextSpawn:0,hits:0,good:0,part:0,bad:0,kills:0,miss:{},bossDmg:0,minionDmg:0,combo:0,best:0,
    deaths:0,seen:new Set(),lastScoreAt:0,cd:{},finished:false,slamT:6,lesson:null,lessonT:0,stats:st,hints:0,pickups:[],target:null};
  P.hp=st.maxHp;P.down=0;P.pos.set(ARENA.x+(rnd()-.5)*4,0,ARENA.z+8);P.target=null;P.yaw=Math.PI;cam.yaw=0;
  if(kind==="raid"){S.doneRaids.delete(raid.id);saveScore(true)}
  S.sheet=null;refreshUI();toast(kind==="raid"?"Vào trận team! Quái sắp tràn ra từ Cổng Rò Rỉ.":"Trận solo bắt đầu sau 3 giây.");
}
function endRunCleanup(){const r=S.run;if(!r)return;if(r.pickups)r.pickups.forEach(p=>scene.remove(p.g));r.monsters.forEach(m=>{scene.remove(m.o.g);m.lbl.remove()});if(r.boss){scene.remove(r.boss.o.g);r.boss.lbl.remove()}
  vfx.clear();S.run=null}
function spawnMonster(){
  const r=S.run;const pool=activeMonsterTypes(),vis=pool[Math.floor(rnd()*pool.length)],type=MON_KEYS[Math.floor(rnd()*MON_KEYS.length)],M=MONSTERS[type];const o=makeMonster(vis);
  const a=(rnd()-.5)*1.2;const pos=new T.Vector3(PORTAL.x+Math.sin(a)*2,0,PORTAL.z+2.5);o.g.position.set(pos.x,H(pos.x,pos.z),pos.z);o.g.scale.setScalar(.01);scene.add(o.g);vfx.spawn(new T.Vector3(PORTAL.x,H(PORTAL.x,PORTAL.z)+2.2,PORTAL.z),pos.clone().setY(H(pos.x,pos.z)+.8));
  const lbl=makeLabel("mon");lbl.innerHTML=esc(M.n)+"<small>"+esc(M.i)+"</small>";
  const lvl=r.kind==="raid"?1+Math.floor((srvNow()-r.startAt)/60000)*.15:1;
  r.monsters.push({type,vis,o,lbl,hp:M.hp*lvl,max:M.hp*lvl,born:performance.now(),hit:0,atk:0,speed:.8+rnd()*.3,dead:false,slot:rnd()*Math.PI*2});
}
function spawnBoss(){
  const r=S.run;const o=makeMonster("boss");o.g.position.set(PORTAL.x,H(PORTAL.x,PORTAL.z+3),PORTAL.z+3);o.g.scale.setScalar(.01);scene.add(o.g);
  const lbl=makeLabel("mon boss");r.boss={o,lbl,intent:0,intentT:0,hit:0,born:performance.now(),dead:false};setBossIntent(Math.floor(rnd()*BOSS.intents.length));
  vfx.death(o.g.position.clone().setY(o.g.position.y+3),0xF27A4E,true);toast("Rồng Rò Rỉ đã thoát ra! Đánh đúng điểm yếu theo ý đồ của nó.");
}
function renderMonLabel(x){const r=S.run;if(!r)return;if(x===r.boss){const it=BOSS.intents[x.intent];x.lbl.innerHTML=esc(BOSS.n)+"<small>"+esc(it.i)+"</small>"+(x.revealed===x.intent?'<em class="ans">Điểm yếu: '+esc(SKILLS[it.weak].n)+'</em>':"")+'<span class="ibar"><span></span></span>';x.barEl=x.lbl.querySelector(".ibar span")}
  else{const M=MONSTERS[x.type];x.lbl.innerHTML=esc(M.n)+"<small>"+esc(M.i)+"</small>"+(x.revealed?'<em class="ans">Điểm yếu: '+esc(SKILLS[M.weak].n)+'</em>':"")}}
function setBossIntent(i){const b=S.run.boss;b.intent=i;b.intentT=INTENT_T;b.warn=false;b.lbl.classList.remove("warn");renderMonLabel(b);
  if(performance.now()-b.born>800){popDmg(b.o.g.position.clone().setY(b.o.g.position.y+6.4),"Ý đồ mới!","part");beep("change");vfx.intent(b.o.g.position)}}
function useHint(){const r=S.run;if(!r||r.finished)return;if(!(r.hints>0)){toast("Hết Kính Soi. Hạ quái để nhặt thêm.");return}const tgt=nearestTarget();if(!tgt){toast("Chưa có mục tiêu để soi.");return}
  const isB=tgt===r.boss;if(isB?tgt.revealed===tgt.intent:tgt.revealed){toast("Mục tiêu này đã được soi rồi.");return}
  r.hints--;tgt.revealed=isB?tgt.intent:true;renderMonLabel(tgt);vfx.hint(tgt.o.g.position,isB);beep("hint");
  toast("Kính Soi: điểm yếu là "+SKILLS[(isB?BOSS.intents[tgt.intent]:MONSTERS[tgt.type]).weak].n+".")}
function teamBoss(){
  const r=S.run,st=store();if(!r)return{hp:1,dmg:0,players:1};
  if(r.kind!=="raid")return{hp:PRACTICE.hpPer,dmg:r.bossDmg,players:1};
  let dmg=r.bossDmg,players=1;for(const [id,s] of Object.entries(st.scores)){if(id!==st.meId&&s&&s.raidId===r.raidId){dmg+=s.dmg||0;players++}}
  return{hp:RAID.hpPer*players,dmg,players};
}
function nearestTarget(){
  const r=S.run;if(!r)return null;
  if(r.target&&!r.target.dead&&r.target.o.g.position.distanceTo(P.pos)<24)return r.target;
  let best=null,bd=18;
  for(const m of r.monsters){if(m.dead)continue;const d=m.o.g.position.distanceTo(P.pos);if(d<bd){bd=d;best=m}}
  if(r.boss&&!r.boss.dead){const d=r.boss.o.g.position.distanceTo(P.pos)-2.5;if(d<bd||!best){if(d<24){best=r.boss}}}
  r.target=best;return best;
}
function targetables(){const r=S.run;if(!r)return[];const l=r.monsters.filter(m=>!m.dead);if(r.boss&&!r.boss.dead)l.push(r.boss);return l.sort((a,b)=>a.o.g.position.distanceTo(P.pos)-b.o.g.position.distanceTo(P.pos))}
function cycleTarget(){const r=S.run;if(!r)return;const l=targetables().filter(x=>x.o.g.position.distanceTo(P.pos)<24);if(!l.length)return;const i=l.indexOf(r.target);r.target=l[(i+1)%l.length]}
function cast(skill){
  const r=S.run;if(!r||r.finished||P.down>0)return;const now=performance.now()/1000;if((r.cd.g||0)>now)return;
  if(srvNow()<r.startAt)return;
  const tgt=nearestTarget();if(!tgt){toast("Chưa có quái trong tầm, tiến lại gần cổng.");return}
  r.cd.g=now+r.stats.cd;r.cdLen=r.stats.cd;
  const tp=tgt.o.g.position;P.yaw=Math.atan2(tp.x-P.pos.x,tp.z-P.pos.z);player.cast=.25;
  vfx.castCircle(P.pos,skill);
  vfx.cast(skill,handPos(),tgt,()=>centerOf(tgt),()=>resolveHit(tgt,skill),handPos);
}
function resolveHit(tgt,skill){
  const r=S.run;if(!r||tgt.dead)return;const isBoss=tgt===r.boss;
  const info=isBoss?BOSS.intents[tgt.intent]:MONSTERS[tgt.type];const key=isBoss?"boss"+tgt.intent:tgt.type;
  const eff=skill===info.weak?"good":info.part.includes(skill)?"part":"bad";
  let dmg=28*r.stats.dmg,crit=false;
  if(eff==="good"){crit=rnd()<r.stats.crit;dmg*=crit?2:1;r.good++;r.combo++;r.best=Math.max(r.best,r.combo);if(r.combo>=5)dmg*=1.2}
  else if(eff==="part"){dmg*=.45;r.part++}else{dmg*=.1;r.bad++;r.combo=0;r.miss[key]=(r.miss[key]||0)+1}
  r.hits++;dmg=Math.round(dmg);tgt.hit=.32;if(eff!=="bad")monsterOneShot(tgt.o,"hit");tgt.hitColor=eff==="good"?0xffffff:eff==="part"?0xffa020:0xff2020;
  const hp=tgt.o.g.position.clone();hp.y+=isBoss?5:1.8;popDmg(hp,eff==="good"?(crit?"✓ "+dmg+" chí mạng":"✓ "+dmg):eff==="part"?"~ "+dmg+" một phần":"✗ sai kỹ năng",eff==="good"?(crit?"crit":"good"):eff==="part"?"part":"bad");
  vfx.impact(skill,eff,centerOf(tgt),tgt.o.g.position.clone(),isBoss);
  if(eff==="good"&&!isBoss){const kx=tgt.o.g.position.x-P.pos.x,kz=tgt.o.g.position.z-P.pos.z,kd=Math.hypot(kx,kz)||1;tgt.o.g.position.x+=kx/kd*.9;tgt.o.g.position.z+=kz/kd*.9;vfx.knockback(tgt.o.g.position)}
  beep(eff==="good"?(crit?"crit":"good"):eff);flashSkill(skill,eff);
  if(eff==="bad"){const back=Math.round(9*(1-r.stats.def));hurt(back)}
  if(!r.seen.has(key+eff)){r.seen.add(key+eff);const name=isBoss?BOSS.n:info.n;
    showLesson(eff,eff==="good"?`Đúng! ${SKILLS[skill].n} khắc chế ${name}.`:eff==="part"?`Tạm được: ${SKILLS[skill].n} chỉ gây một phần sát thương.`:`${SKILLS[skill].n} không có tác dụng. Cần ${SKILLS[info.weak].n}.`,info.why,SKILLS[info.weak].c)}
  if(isBoss){r.bossDmg+=dmg;saveScore(false)}
  else{tgt.hp-=dmg;r.minionDmg+=dmg;if(tgt.hp<=0)killMonster(tgt)}
}
function killMonster(m){
  const r=S.run;m.dead=true;r.kills++;vfx.death(centerOf(m),MONSTERS[m.vis].hex,false);
  popDmg(m.o.g.position.clone().setY(m.o.g.position.y+2.2),"+50 điểm","good");
  if(rnd()<r.stats.hintChance)spawnPickup(m.o.g.position);
  saveScore(false);
  setTimeout(()=>{scene.remove(m.o.g);m.lbl.remove();r.monsters=r.monsters.filter(x=>x!==m)},250);
}
function hurt(n){const r=S.run;if(!r||P.down>0||n<=0)return;P.hp-=n;hurtFlash();vfx.hurt(P.pos.clone().setY(P.pos.y+1.2));popDmg(P.pos.clone().setY(P.pos.y+2),"-"+n,"ouch");
  if(P.hp<=0){P.hp=0;P.down=4;r.combo=0;r.deaths++;popDmg(P.pos.clone().setY(P.pos.y+2.6),"-100 điểm","bad");toast("Bạn bị hạ gục (-100 điểm), hồi lại sau 4 giây.");saveScore(true)}}
function accuracy(r){const t=r.good+r.part+r.bad;return t?(r.good+r.part*.5)/t:0}
function showLesson(eff,title,why,color){const r=S.run;r.lesson={eff,title,why,color};r.lessonT=6;renderLesson()}

function finishRun(victory){
  const r=S.run;if(!r||r.finished)return;r.finished=true;const st=store();
  if(r.kind==="raid"){saveScore(true);S.doneRaids.add(r.raidId)}
  const mine={tdmg:r.bossDmg+r.minionDmg,kills:r.kills,deaths:r.deaths,good:r.good,part:r.part,bad:r.bad};
  S.result={victory,kind:r.kind,raidId:r.raidId,acc:accuracy(r),kills:r.kills,deaths:r.deaths,best:r.best,dmg:Math.round(mine.tdmg),score:scoreOf(mine),miss:clone(r.miss)};
  if(victory&&r.boss){vfx.death(centerOf(r.boss),0xF2B33D,true)}
  setTimeout(()=>{endRunCleanup();P.pos.copy(PLAZA).add(new T.Vector3(0,0,-1));S.sheet={type:"result"};document.getElementById("toast").hidden=true;refreshUI()},victory?1800:600);
}

/* =========================================================
   HUD & sheets
   ========================================================= */
const hud=document.getElementById("hud"),sheetEl=document.getElementById("sheet"),createEl=document.getElementById("create");
function fmtT(ms){ms=Math.max(0,ms);const s=Math.ceil(ms/1000);return Math.floor(s/60)+":"+String(s%60).padStart(2,"0")}
function viewHUD(){
  if(document.activeElement&&document.activeElement.id==="quality-sel")return;
  const st=store(),c=me(),r=S.run;let h="";
  if(c){const k={c:hexCss(COLORS[c.look.color].hex)},stt=statsOf(c),hp=r?P.hp:stt.maxHp,mx=stt.maxHp;
    h+=`<section class="pcard" style="--c:${k.c}" aria-label="Nhân vật"><div class="in"><div class="lv"><small>điểm</small><b id="pscore">${r?scoreOf({tdmg:r.bossDmg+r.minionDmg,kills:r.kills,deaths:r.deaths}):"–"}</b></div><h2>${esc(c.name)}</h2><p class="cls">Hộ vệ Kho Khoá</p>
      <div class="bars"><div class="bar hp ${hp/mx<.3?"low":""}" id="hpbar"><i style="width:${Math.round(100*hp/mx)}%"></i></div><small><span id="hptext">${Math.ceil(hp)}/${mx} máu</span><span id="pdeaths">${r?`${r.kills} quái hạ, chết ${r.deaths} lần`:""}</span></small></div></div></section>`}
  if(r){
    h+=`<div class="timer" id="timer"></div><div class="combo" id="combo"></div>`;
    h+=`<div class="skills" role="toolbar" aria-label="Kỹ năng">${SKILL_ORDER.map(s=>{const k=SKILLS[s];return `<button class="sk" data-act="cast" data-s="${s}" style="--c:${k.c}" aria-label="${esc(k.n)}, phím ${k.key}" title="${esc(k.d)}"><kbd>${k.key}</kbd><i class="ic">${k.svg}</i><span>${esc(k.n)}</span><div class="cd" data-cd></div></button>`}).join("")}<button class="sk" data-act="hint" style="--c:#F2B33D" aria-label="Kính Soi, phím Q" title="Hiện điểm yếu của mục tiêu hiện tại. Dùng xong là hết."><kbd>Q</kbd><i class="ic">${HINT_SVG}</i><span id="hintn">Kính Soi</span></button><button class="sk sk-tgt" data-act="cycle" style="--c:#D8B468" aria-label="Đổi mục tiêu, phím Tab" title="Chuyển sang quái khác trong tầm đánh."><kbd>Tab</kbd><i class="ic"><svg viewBox="0 0 32 32" fill="none" stroke="#D8B468" stroke-width="2.4" stroke-linecap="round"><circle cx="16" cy="16" r="9"/><circle cx="16" cy="16" r="3"/><path d="M16 3v5M16 24v5M3 16h5M24 16h5"/></svg></i><span>Mục tiêu</span></button></div>${TOUCH?'<p class="rotate-hint">Xoay ngang để chơi thoải mái hơn</p>':""}`;
    h+=`<div id="lesson"></div><button class="exitbtn" data-act="exit-ask" aria-label="Thoát trận">Thoát<kbd>Esc</kbd></button>`;
  } else if(c){
    const room=roomInfo(),raid=activeRaid(st);let team="";
    if(S.mode!=="real")team=`<p>Chưa kết nối máy chủ nên chưa chơi team được.</p>`;
    else if(!room)team=`<p>Tạo phòng, mọi người tham gia và bấm Sẵn sàng. Tất cả sẵn sàng là vào trận.</p><button class="btn red" data-act="create-room" ${S.real.writable?"":"disabled"}>Tạo phòng team</button>`;
    else if(room.state==="live"){const done=S.doneRaids.has(room.id);
      team=srvNow()<room.startAt?`<p>Trận bắt đầu sau ${Math.ceil((room.startAt-srvNow())/1000)} giây.</p>`:`<p>Trận đang diễn ra, còn ${fmtT(room.endAt-srvNow())}.</p>`;
      if(!done)team+=`<button class="btn red" data-act="join">Vào trận</button>`}
    else{const mem=lobbyMembers(room),inRoom=S.myRoom===room.id&&mem.some(m=>m.id===st.meId),nReady=mem.filter(m=>m.ready).length;
      team=`<p>Phòng đang chờ: ${nReady}/${mem.length} người sẵn sàng.</p>`+(mem.length?`<ul class="members">${mem.map(m=>{const ch=st.chars[m.id];return `<li><b>${esc(ch?ch.name:"Ai đó")}${m.id===st.meId?" (bạn)":""}</b><span class="${m.ready?"ok":"wait"}">${m.ready?"✓ sẵn sàng":"đang chờ"}</span></li>`}).join("")}</ul>`:"");
      team+=inRoom?`<div class="row2">${S.myReady?`<button class="btn ghost" data-act="unready">Huỷ sẵn sàng</button>`:`<button class="btn red" data-act="ready">Sẵn sàng</button>`}<button class="btn ghost" data-act="leave-room">Rời phòng</button></div>`
        :`<button class="btn red" data-act="join-room" ${S.real.writable?"":"disabled"}>Tham gia phòng</button>`;}
    h+=`<section class="side" aria-label="Chế độ chơi"><h3>Chơi solo</h3><p>Tự luyện khoảng 4 phút, không tính vào bảng xếp hạng.</p><button class="btn ghost" data-act="solo">Chơi solo</button><hr><h3>Chơi team</h3>${team}<hr><label class="qsel"><span>Đồ hoạ</span><select id="quality-sel" title="Đổi xong trang sẽ tải lại">${Q_LEVELS.map(q=>`<option value="${q}" ${q===QUALITY?"selected":""}>${Q_NAME[q]} – ${Q_DESC[q]}</option>`).join("")}</select></label></section>`;
    let note="";if(S.mode!=="real")note="Chưa kết nối máy chủ: chỉ chơi solo, nhân vật được lưu trên máy này.";
    else if(S.real.stale)note="Chưa kết nối được dữ liệu của team.";else if(!S.real.writable)note="Máy chủ đang từ chối ghi dữ liệu, kiểm tra cấu hình Firebase.";
    if(note)h+=`<p class="banner">${esc(note)}</p>`;
    h+=`<p class="help"><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> để đi, bấm lên đất để chạy tới, kéo để xoay camera<br>Trong trận: <kbd>1</kbd>–<kbd>5</kbd> ra chiêu, <kbd>Tab</kbd> hoặc bấm vào quái để đổi mục tiêu, <kbd>Q</kbd> dùng Kính Soi</p>`;
  }
  hud.innerHTML=h;renderLesson();
}
function renderLesson(){const el=document.getElementById("lesson");if(!el)return;const r=S.run;if(!r||!r.lesson||r.lessonT<=0){el.innerHTML="";return}
  const l=r.lesson;el.innerHTML=`<div class="lesson" style="--c:${l.eff==="good"?"#3FAE68":l.eff==="part"?"#E0B04F":"#D9473F"}"><span class="tag">${l.eff==="good"?"Sổ tay hộ vệ · đúng chiêu":l.eff==="part"?"Sổ tay hộ vệ · tạm được":"Sổ tay hộ vệ · sai chiêu"}</span><b>${esc(l.title)}</b><p>${esc(l.why)}</p></div>`}
function updateFightHUD(){
  const r=S.run;if(!r)return;const now=srvNow();const t=document.getElementById("timer");
  if(t){let html="";if(now<r.startAt)html=`<b>${Math.ceil((r.startAt-now)/1000)}</b><span>Chuẩn bị</span>`;
    else if(now<r.minionEnd)html=`<b>${fmtT(r.minionEnd-now)}</b><span>Quái nhỏ đang tràn ra, boss xuất hiện khi hết giờ</span>`;
    else{const tb=teamBoss(),left=Math.max(0,tb.hp-tb.dmg);html=`<b>${fmtT(r.bossEnd-now)}</b><span>${r.kind==="raid"?`Boss chung, ${tb.players} người đang đánh`:"Boss trận solo"}</span><div class="bossbar"><div class="t"><span class="bn"><b>${esc(BOSS.n)}</b>${r.boss?`<small>đổi ý đồ sau ${Math.max(0,Math.ceil(r.boss.intentT))}s</small>`:""}</span><span>${Math.ceil(left)}/${tb.hp}</span></div><div class="bar"><i style="width:${100*left/tb.hp}%"></i></div></div>`}
    if(t._h!==html){t.innerHTML=html;t._h=html}}
  const c=document.getElementById("combo");if(c){const html=r.combo>=2?`<b>${r.combo}</b><span>${r.combo>=5?"chuỗi đúng, +20% sát thương":"chuỗi đúng"}</span>`:"";if(c._h!==html){c.innerHTML=html;c._h=html}}
  const nowS=performance.now()/1000,left=Math.max(0,(r.cd.g||0)-nowS),frac=r.cdLen?left/r.cdLen:0;document.querySelectorAll("[data-cd]").forEach(el=>el.style.transform=`scaleY(${frac})`);
  const hbn=document.getElementById("hintn");if(hbn){const tx="Kính Soi ×"+(r.hints|0);if(hbn.textContent!==tx)hbn.textContent=tx;hbn.parentNode.classList.toggle("off",!(r.hints>0))}
  {const tg=r.target&&!r.target.dead?r.target:null;let hw=null;if(tg){if(tg===r.boss){if(tg.revealed===tg.intent)hw=BOSS.intents[tg.intent].weak}else if(tg.revealed)hw=MONSTERS[tg.type].weak}
   document.querySelectorAll(".sk[data-s]").forEach(b=>b.classList.toggle("hint",b.dataset.s===hw))}
  {const ps=document.getElementById("pscore");if(ps){const v=String(scoreOf({tdmg:r.bossDmg+r.minionDmg,kills:r.kills,deaths:r.deaths}));if(ps.textContent!==v)ps.textContent=v}const pd=document.getElementById("pdeaths");if(pd){const v=`${r.kills} quái hạ, chết ${r.deaths} lần`;if(pd.textContent!==v)pd.textContent=v}}
  const hb=document.getElementById("hpbar");if(hb){const pct=Math.round(100*P.hp/r.stats.maxHp);hb.firstChild.style.width=pct+"%";hb.classList.toggle("low",pct<30);const ht=document.getElementById("hptext");if(ht)ht.textContent=(P.down>0?"bị hạ, ":"")+Math.ceil(P.hp)+"/"+r.stats.maxHp+" máu"}
}
function viewSheet(){
  if(!S.sheet){sheetEl.innerHTML="";return}const c=me(),st=store();let inner="",cls="";
  if(S.sheet.type==="exit"&&S.run){const team=S.run.kind==="raid";cls="exit";
    inner=`<h2 id="sh-t">Thoát trận?</h2><p class="muted">${team?"Điểm hiện tại của bạn vẫn được giữ trên bảng xếp hạng của trận này, nhưng bạn sẽ không vào lại trận được nữa.":"Kết quả trận solo này sẽ không được ghi lại."}</p>
      <div class="row"><button class="btn ghost" data-act="close">Ở lại</button><button class="btn red" data-act="exit">Thoát trận</button></div>`}
  else if(S.sheet.type==="result"&&S.result){const R=S.result;
    let board=[];if(R.kind==="raid"){for(const [id,sc] of Object.entries(st.scores))if(sc&&sc.raidId===R.raidId)board.push({id,score:scoreOf(sc),kills:sc.kills||0,deaths:sc.deaths||0,acc:accOf(sc)});board.sort((a,b)=>b.score-a.score||a.deaths-b.deaths)}
    const missAll={};const addMiss=m=>{for(const [k,v] of Object.entries(m||{}))missAll[k]=(missAll[k]||0)+v};
    if(R.kind==="raid"){for(const sc of Object.values(st.scores))if(sc&&sc.raidId===R.raidId)addMiss(sc.miss)}else addMiss(R.miss);
    let wk=null;for(const [k,v] of Object.entries(missAll))if(!wk||v>missAll[wk])wk=k;
    const rank=board.findIndex(b=>b.id===st.meId)+1;cls="result "+(R.victory?"win":"lose");
    inner=`<header class="ban"><div class="crest">${CREST_SVG}</div><span class="eyebrow">${R.victory?"Chiến thắng":"Thất thủ"}</span><h2 id="sh-t">${R.victory?(R.kind==="raid"?"Team đã hạ Rồng Rò Rỉ!":"Bạn đã hạ boss!"):"Hết giờ, Rồng Rò Rỉ đã trốn thoát"}</h2>
      <p class="muted">${R.kind==="raid"?(rank?`Bạn xếp hạng ${rank}/${board.length} trong trận này.`:"Kết quả trận raid."):"Kết quả trận solo, không tính vào bảng xếp hạng."}</p></header>
      <dl class="statgrid"><div><dt>Điểm</dt><dd>${R.score}</dd></div><div><dt>Chính xác</dt><dd>${Math.round(R.acc*100)}%</dd></div><div><dt>Quái hạ</dt><dd>${R.kills}</dd></div><div><dt>Số lần chết</dt><dd>${R.deaths}</dd></div></dl>
      ${board.length?`<h3>Bảng xếp hạng</h3><ol class="board"><li class="head"><span class="n">#</span><span>Người chơi</span><span>Điểm</span><span>Quái</span><span>Chính xác</span><span>Chết</span></li>${board.map((b,i)=>{const ch=st.chars[b.id];return `<li class="${b.id===st.meId?"me":""}"><span class="n">${i+1}</span><span>${esc(ch?ch.name:"Ai đó")}</span><span><b>${b.score}</b></span><span>${b.kills}</span><span>${Math.round(b.acc*100)}%</span><span>${b.deaths}</span></li>`}).join("")}</ol>`:""}
      <p class="muted">Điểm = sát thương gây ra + 50 mỗi quái hạ − 100 mỗi lần bị hạ.</p>
      ${wk?(()=>{const isB=wk.startsWith("boss"),info=isB?BOSS.intents[+wk.slice(4)]:MONSTERS[wk];return `<h3>${R.kind==="raid"?"Team chọn sai nhiều nhất":"Bạn chọn sai nhiều nhất"}</h3><div class="miss"><b>${esc(isB?BOSS.n+": "+info.i:info.n+": "+info.i)}</b><p class="muted">Sai ${missAll[wk]} lần. Cần ${esc(SKILLS[info.weak].n)}. ${esc(info.why)}</p></div>`})():""}
      <div class="row"><button class="btn" data-act="close">Về Kho Khoá</button></div>`}
  else{S.sheet=null;sheetEl.innerHTML="";return}
  sheetEl.innerHTML=`<div class="sheet-wrap" data-act="backdrop"><div class="sheet ${cls}" role="dialog" aria-modal="true" aria-labelledby="sh-t">${inner}</div></div>`;
  const f=sheetEl.querySelector(".btn");if(f)f.focus();
}
function viewCreate(){
  const st=store(),cur=me();const need=!(S.mode==="real"&&!S.real.ready&&S.real.available!==false)&&(!cur||S.editLook)&&!S.run;if(!need){createEl.innerHTML="";return}
  if(S.draftColor==null){S.draftColor=0;S.draftHat=cur?cur.look.hat:0;if(cur&&!S.draftName)S.draftName=cur.name}
  const nm=document.getElementById("cname");if(nm)S.draftName=nm.value;const rc=document.querySelector('input[name="col"]:checked');if(rc)S.draftColor=+rc.value;const rh=document.querySelector('input[name="hat"]:checked');if(rh)S.draftHat=+rh.value;
  if(S.mode==="real"&&!S.real.writable){createEl.innerHTML=`<div class="create-wrap"><div class="create"><header class="head"><div class="crest">${CREST_SVG}</div><h1>Giữ Khoá</h1><p class="tag">Hộ vệ secret cùng Claude Code</p></header><p class="sub">Máy chủ đang từ chối lưu nhân vật nên chưa tạo được. Kiểm tra cấu hình Firebase và firestore.rules.</p></div></div>`;return}
  const cols=COLORS.map((k,i)=>`<div class="sw" style="--c:${hexCss(k.hex)}"><input type="radio" name="col" id="col-${i}" value="${i}" ${S.draftColor===i?"checked":""} aria-label="Màu ${esc(k.n)}"><label for="col-${i}" title="${esc(k.n)}"></label></div>`).join("");
  const hats=HATS.map((h,i)=>`<div class="hat" style="--c:${hexCss(COLORS[S.draftColor].hex)};color:${hexCss(COLORS[S.draftColor].hex)}"><input type="radio" name="hat" id="hat-${i}" value="${i}" ${S.draftHat===i?"checked":""}><label for="hat-${i}">${h.svg}<span style="color:var(--ink)">${esc(h.n)}</span></label></div>`).join("");
  createEl.innerHTML=`<div class="create-wrap"><form class="create" onsubmit="return false"><header class="head"><div class="crest">${CREST_SVG}</div><h1>Giữ Khoá</h1><p class="tag">Hộ vệ secret cùng Claude Code</p></header>
    <p class="sub">Kho Khoá giữ toàn bộ secret của team, và bạn là một hộ vệ của nó. Quái Rò Rỉ đang tràn ra từ cổng phía bắc đảo, mỗi con là một cách làm lộ secret khi dùng Claude Code. Chọn đúng kỹ năng theo ý đồ của từng con để hạ nó. Điểm chỉ tính trong từng trận, cuối trận có bảng xếp hạng. Chỉ tên được giữ lại cho lần sau.</p>
    <label class="l" for="cname">Tên nhân vật</label><input type="text" id="cname" maxlength="40" placeholder="Ví dụ: Sang Khiên Thép" value="${esc(S.draftName)}">
    ${HATS.length>1?`<label class="l">Kiểu hộ vệ</label><div class="hats" role="radiogroup" aria-label="Kiểu hộ vệ">${hats}</div>`:""}
    <div class="acts"><button class="btn" data-act="create">${cur?"Lưu ngoại hình":"Nhận khiên và vào trận"}</button>
      ${cur?`<button class="btn ghost" data-act="cancel-look">Huỷ</button>`:""}</div></form></div>`;
}
function refreshUI(){viewHUD();viewSheet();viewCreate();syncJoy()}
function refresh(){syncGear();refreshUI()}

/* =========================================================
   Actions & input
   ========================================================= */
function act(name,el,ev){
  const st=store(),c=me();
  if(name==="create"){const n=(document.getElementById("cname").value||"").trim().slice(0,40);
    const rc=document.querySelector('input[name="col"]:checked'),rh=document.querySelector('input[name="hat"]:checked');
    if(!n){toast("Đặt tên cho nhân vật trước đã.");document.getElementById("cname").focus();return}
    const editing=!!c;const look={color:rc?+rc.value:(S.draftColor|0),hat:rh?+rh.value:(S.draftHat|0)};
    S.draftName="";S.draftColor=null;S.draftHat=null;S.editLook=false;
    saveChar({v:4,name:n,look,createdAt:c?c.createdAt:Date.now()});syncGear();
    toast(editing?"Đã lưu ngoại hình mới.":"Chào mừng hộ vệ mới! Cổng Rò Rỉ nằm ở phía bắc Kho Khoá.");return}
  if(name==="edit-look"){S.editLook=true;S.draftName="";S.draftColor=null;S.draftHat=null;viewCreate();return}
  if(name==="cancel-look"){S.editLook=false;S.draftName="";S.draftColor=null;S.draftHat=null;viewCreate();return}
  if(name==="cast"){cast(el.dataset.s);return}
  if(name==="hint"){useHint();return}
  if(name==="cycle"){cycleTarget();return}
  if(name==="solo"){startRun("practice");return}
  if(name==="exit-ask"){if(S.run&&!S.run.finished){S.sheet={type:"exit"};viewSheet()}return}
  if(name==="exit"){const r=S.run;if(!r)return;if(r.kind==="raid"){saveScore(true);S.doneRaids.add(r.raidId)}r.finished=true;endRunCleanup();P.pos.copy(PLAZA).add(new T.Vector3(0,0,-1));P.target=null;S.sheet=null;refreshUI();toast("Đã thoát trận.");return}
  if(name==="create-room"){if(!DB)return;const room={id:uid(),state:"lobby",hostId:st.meId,createdAt:srvNow()};S.real.room=room;
    DB.doc("raid/current").set(room).then(()=>{S.myRoom=room.id;S.myReady=false;writeLobby();viewHUD()}).catch(()=>toast("Chưa tạo được phòng, thử lại."));viewHUD();return}
  if(name==="join-room"){const room=roomInfo();if(!room)return;S.myRoom=room.id;S.myReady=false;writeLobby();viewHUD();return}
  if(name==="ready"||name==="unready"){S.myReady=name==="ready";writeLobby();viewHUD();return}
  if(name==="leave-room"){if(DB)DB.doc("lobby/"+st.meId).delete().catch(()=>{});delete S.real.lobby[st.meId];S.myRoom=null;S.myReady=false;viewHUD();return}
  if(name==="join"){const r=activeRaid(st);if(r)startRun("raid",r);return}
  if(name==="close"||(name==="backdrop"&&ev&&ev.target===el)){S.sheet=null;viewSheet();canvas.focus();return}
}
document.addEventListener("click",e=>{const el=e.target.closest("[data-act]");if(el)act(el.dataset.act,el,e)});
document.addEventListener("change",e=>{if(e.target.id==="quality-sel"&&Q_LEVELS.includes(e.target.value)){localStorage.setItem("giu-khoa-quality",e.target.value);localStorage.removeItem("giu-khoa-quality-auto");location.reload();return}if(e.target.name==="col"||e.target.name==="hat"){viewCreate();const el=document.getElementById(e.target.id);if(el)el.focus()}});
const keys={};
const TOUCH=matchMedia("(pointer: coarse)").matches||new URLSearchParams(location.search).has("touch");
document.body.classList.toggle("touch",TOUCH);
// Joystick ảo: đẩy nhẹ thì đi, đẩy hết thì chạy; hướng tính theo camera như WASD.
const joy={x:0,y:0,m:0,el:null,knob:null,id:null};
if(TOUCH){
  joy.el=document.createElement("div");joy.el.className="joy";joy.el.hidden=true;joy.el.setAttribute("aria-hidden","true");
  joy.el.innerHTML='<div class="knob"></div>';document.body.appendChild(joy.el);joy.knob=joy.el.firstChild;
  const move=e=>{const r=joy.el.getBoundingClientRect(),R=r.width/2;let dx=e.clientX-(r.left+R),dy=e.clientY-(r.top+R);const d=Math.hypot(dx,dy);if(d>R){dx*=R/d;dy*=R/d}
    joy.x=dx/R;joy.y=dy/R;joy.m=Math.min(1,d/R);joy.knob.style.transform=`translate(${dx}px,${dy}px)`};
  const end=e=>{if(e.pointerId!==joy.id)return;joy.id=null;joy.x=joy.y=joy.m=0;joy.knob.style.transform="";joy.el.classList.remove("on")};
  joy.el.addEventListener("pointerdown",e=>{e.preventDefault();joy.id=e.pointerId;joy.el.setPointerCapture(e.pointerId);joy.el.classList.add("on");move(e)});
  joy.el.addEventListener("pointermove",e=>{if(e.pointerId===joy.id)move(e)});
  joy.el.addEventListener("pointerup",end);joy.el.addEventListener("pointercancel",end);
}
// Nhấn giữ nút kỹ năng để xem mô tả (máy cảm ứng không có tooltip khi rê chuột); nhấn giữ thì không ra chiêu.
if(TOUCH){
  const tip=document.createElement("div");tip.className="sktip";tip.hidden=true;tip.setAttribute("role","status");document.body.appendChild(tip);
  let lp=null,shown=false,hideT=null;
  document.addEventListener("pointerdown",e=>{const b=e.target.closest(".sk");if(!b)return;clearTimeout(lp);shown=false;
    lp=setTimeout(()=>{const k=b.dataset.s&&SKILLS[b.dataset.s];tip.innerHTML=k?`<b>${esc(k.n)}</b>${esc(k.d)}`:`<b>${esc((b.getAttribute("aria-label")||"").split(",")[0])}</b>${esc(b.title||"")}`;
      clearTimeout(hideT);tip.hidden=false;shown=true},420)},true);
  const end=()=>{clearTimeout(lp);if(shown){clearTimeout(hideT);hideT=setTimeout(()=>tip.hidden=true,2200)}};
  document.addEventListener("pointerup",end,true);document.addEventListener("pointercancel",end,true);
  document.addEventListener("click",e=>{if(shown&&e.target.closest(".sk")){e.stopPropagation();e.preventDefault();shown=false}},true);
  document.addEventListener("contextmenu",e=>{if(e.target.closest(".sk"))e.preventDefault()},true);
}
function syncJoy(){document.body.classList.toggle("in-run",!!S.run);if(!joy.el)return;const show=!!me()&&!createEl.innerHTML&&!S.sheet;joy.el.hidden=!show;if(!show){joy.x=joy.y=joy.m=0;joy.knob.style.transform=""}}
document.addEventListener("keydown",e=>{
  const typing=/INPUT|TEXTAREA/.test(e.target.tagName);
  if(e.key==="Escape"&&S.sheet){S.sheet=null;viewSheet();return}
  if(e.key==="Escape"&&S.run&&!S.run.finished&&!createEl.innerHTML){act("exit-ask");return}
  if(typing){if(e.key==="Enter"&&e.target.id==="cname"){e.preventDefault();act("create",e.target)}return}
  if(createEl.innerHTML)return;
  if(S.sheet)return;
  if(e.code==="Tab"&&S.run){e.preventDefault();cycleTarget();return}
  if((e.key==="q"||e.key==="Q")&&S.run){useHint();return}
  const sk=SKILL_ORDER.find(s=>SKILLS[s].key===e.key);if(sk&&S.run){cast(sk);return}
  keys[e.code]=true;if(e.code.startsWith("Arrow")||e.code==="Space")e.preventDefault();
});
document.addEventListener("keyup",e=>{keys[e.code]=false});addEventListener("blur",()=>{for(const k in keys)keys[k]=false});
const cam={yaw:0,pitch:.42,dist:9.5,cur:new T.Vector3()};let drag=null;const ray=new T.Raycaster(),ndc=new T.Vector2();canvas.tabIndex=0;
canvas.addEventListener("pointerdown",e=>{drag={x:e.clientX,y:e.clientY,moved:false};canvas.setPointerCapture(e.pointerId)});
canvas.addEventListener("pointermove",e=>{if(!drag)return;const dx=e.clientX-drag.x,dy=e.clientY-drag.y;if(!drag.moved&&Math.hypot(dx,dy)>6){drag.moved=true;canvas.classList.add("drag")}
  if(drag.moved){cam.yaw-=dx*.006;cam.pitch=Math.min(1.25,Math.max(.12,cam.pitch+dy*.004));drag.x=e.clientX;drag.y=e.clientY}});
canvas.addEventListener("pointerup",e=>{canvas.classList.remove("drag");if(drag&&!drag.moved&&!S.sheet&&!createEl.innerHTML&&me()){ndc.set(e.clientX/innerWidth*2-1,-(e.clientY/innerHeight)*2+1);ray.setFromCamera(ndc,camera);
  if(S.run){let pick=null,pd=1e9;for(const x of targetables()){const hh=ray.intersectObject(x.o.g,true);if(hh.length&&hh[0].distance<pd){pd=hh[0].distance;pick=x}}if(pick){S.run.target=pick;drag=null;return}}
  const h=ray.intersectObject(GROUND);if(h.length)P.target=h[0].point.clone()}drag=null});
canvas.addEventListener("wheel",e=>{e.preventDefault();cam.dist=Math.min(28,Math.max(4,cam.dist*(1+Math.sign(e.deltaY)*.1)))},{passive:false});
canvas.addEventListener("contextmenu",e=>e.preventDefault());

/* =========================================================
   Loop
   ========================================================= */
const clock=new T.Clock();function resize(){renderer.setSize(innerWidth,innerHeight,false);camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();vfx.resize(innerWidth,innerHeight)}addEventListener("resize",resize);resize();
const fwd=new T.Vector3(),right=new T.Vector3(),mv=new T.Vector3();
function collide(p){for(const c of colliders){const dx=p.x-c.x,dz=p.z-c.z,d=Math.hypot(dx,dz),r=c.r+.35;if(d<r&&d>1e-4){p.x=c.x+dx/d*r;p.z=c.z+dz/d*r}}
  const r=islandR(p.x,p.z);if(r>45){const dx=p.x,dz=p.z+4,d=Math.hypot(dx,dz),k=(d-(r-45))/d;p.x=dx*k;p.z=dz*k-4}}
let lastHud=0,storm=0;const camRay=new T.Raycaster(),tmpV2=new T.Vector3();
function tick(){
  const dt=Math.min(clock.getDelta(),.05),t=clock.elapsedTime,c=me(),r=S.run,now=srvNow(),st=store();
  if(TOUCH)syncJoy();
  // auto-join raid
  if(!r&&c&&!S.sheet){const raid=activeRaid(st);if(raid&&S.myRoom===raid.id&&S.autoAsked!==raid.id){S.autoAsked=raid.id;startRun("raid",raid)}}
  // player movement
  let speed=0;
  if(c&&player){
    if(P.down>0){P.down-=dt;if(P.down<=0&&r){P.hp=r.stats.maxHp;P.pos.set(ARENA.x,0,ARENA.z+10)}}
    else if(!S.sheet){fwd.set(-Math.sin(cam.yaw),0,-Math.cos(cam.yaw));right.set(-fwd.z,0,fwd.x);mv.set(0,0,0);
      if(joy.m>.12){mv.addScaledVector(fwd,-joy.y).addScaledVector(right,joy.x)}
      if(keys.KeyW||keys.ArrowUp)mv.add(fwd);if(keys.KeyS||keys.ArrowDown)mv.sub(fwd);if(keys.KeyD||keys.ArrowRight)mv.add(right);if(keys.KeyA||keys.ArrowLeft)mv.sub(right);
      if(mv.lengthSq()>0)P.target=null;else if(P.target){mv.set(P.target.x-P.pos.x,0,P.target.z-P.pos.z);if(mv.length()<.3){mv.set(0,0,0);P.target=null}}
      if(mv.lengthSq()>0){mv.normalize();speed=joy.m>.12?(joy.m>.9?6:Math.max(1.4,4*joy.m)):(keys.ShiftLeft||keys.ShiftRight)?6:4;P.pos.addScaledVector(mv,speed*dt);collide(P.pos);if(!(player.cast>0)){const ty=Math.atan2(mv.x,mv.z);let dy=ty-P.yaw;dy=Math.atan2(Math.sin(dy),Math.cos(dy));P.yaw+=dy*Math.min(1,dt*12)}}}
    P.pos.y=H(P.pos.x,P.pos.z);player.g.position.copy(P.pos);player.g.rotation.y=P.yaw;player.g.rotation.z=P.down>0&&!(player.mixer&&player.actions.death)?1.3:0;animateCourier(player,speed,dt,P.down>0);
    if(player.charm){const a=t*2;player.charm.position.set(Math.cos(a)*.75,1.7+Math.sin(t*3)*.1,Math.sin(a)*.75);player.charm.rotation.y=t*3}
  }
  // run logic
  if(r&&!r.finished){
    if(now>=r.startAt&&now<r.minionEnd){if(t>r.nextSpawn&&r.monsters.filter(m=>!m.dead).length<3){spawnMonster();r.nextSpawn=t+(r.kind==="raid"?3:3.4)}}
    {const alive=r.monsters.filter(m=>!m.dead).sort((a,b)=>a.o.g.position.distanceTo(P.pos)-b.o.g.position.distanceTo(P.pos));
     alive.forEach((m,i)=>{m.role=(i<2||m===r.target)?"atk":"wait"});}
    if(now>=r.minionEnd&&!r.boss){r.monsters.forEach(m=>{if(!m.dead)burst(m.o.g.position.clone().setY(m.o.g.position.y+.8),[0xB98AF2,0xffffff],14,2);m.dead=true;scene.remove(m.o.g);m.lbl.remove()});r.monsters=[];r.target=null;spawnBoss()}
    for(const m of r.monsters){if(m.dead)continue;const g=m.o.g,age=(performance.now()-m.born)/1000;g.scale.setScalar(Math.min(1,age*2.5));
      const dx=P.pos.x-g.position.x,dz=P.pos.z-g.position.z,d=Math.hypot(dx,dz);let sp=0;
      const atk=m.role==="atk";const ang=m.slot+(atk?0:t*.18);const rad=atk?1.7:5.5;
      const gx=P.pos.x+Math.cos(ang)*rad-g.position.x,gz=P.pos.z+Math.sin(ang)*rad-g.position.z,gd=Math.hypot(gx,gz);
      let wvx=0,wvz=0;if(gd>.25&&P.down<=0){const s=Math.min(m.speed*(atk?1:.7),gd*1.5);wvx=gx/gd*s;wvz=gz/gd*s}
      m.vx=(m.vx||0)+(wvx-(m.vx||0))*Math.min(1,dt*3);m.vz=(m.vz||0)+(wvz-(m.vz||0))*Math.min(1,dt*3);sp=Math.hypot(m.vx,m.vz);
      g.position.x+=m.vx*dt;g.position.z+=m.vz*dt;
      const faceYaw=sp>.3&&!(atk&&d<2.8)?Math.atan2(m.vx,m.vz):Math.atan2(dx,dz);let fdy=faceYaw-g.rotation.y;fdy=Math.atan2(Math.sin(fdy),Math.cos(fdy));
      const mTurn=Math.max(-5,Math.min(5,fdy*6));g.rotation.y+=mTurn*dt;
      if(atk&&d<2.2&&P.down<=0){m.atk-=dt;if(m.atk<=0){m.atk=2;monsterOneShot(m.o,"attack");hurt(Math.round(6*(1-r.stats.def)))}}
      for(const o of r.monsters){if(o===m||o.dead)continue;const ox=g.position.x-o.o.g.position.x,oz=g.position.z-o.o.g.position.z,od=Math.hypot(ox,oz);if(od<1.8&&od>1e-3){g.position.x+=ox/od*(1.8-od)*.5;g.position.z+=oz/od*(1.8-od)*.5}}
      g.position.y=H(g.position.x,g.position.z);const p=m.o.parts;
      p.segs.forEach((s,i)=>{s.position.x=Math.sin(t*6-i*.8)*.18});p.wings.forEach(w=>{w.w.rotation.z=Math.sin(t*14)*.6*w.sd});p.legs.forEach((l,i)=>{l.rotation.x=Math.sin(t*12+i)*.3});
      if(MONSTERS[m.vis].shape==="ghost"&&!m.o.glb)m.o.body.position.y=.4+Math.sin(t*3+m.born)*.15;
      if(m.hit>0){m.hit-=dt;setFlash(m.o,m.hitColor||0xffffff,m.hit*3.5);m.flashing=1}else if(m.flashing){m.flashing=0;setFlash(m.o,0,0)}
      animateMonster(m.o,sp,dt,mTurn,P.pos)}
    if(r.boss){const b=r.boss,g=b.o.g,age=(performance.now()-b.born)/1000;g.scale.setScalar(Math.min(1,age*.8));
      const dx=P.pos.x-g.position.x,dz=P.pos.z-g.position.z,d=Math.hypot(dx,dz),ban=b.o.parts.anim,busy=!!(ban&&ban.once>0&&ban.onceName==="attack");
      let dy=Math.atan2(dx,dz)-g.rotation.y;dy=Math.atan2(Math.sin(dy),Math.cos(dy));
      const bTurn=busy?0:Math.max(-.9,Math.min(.9,dy*1.8));g.rotation.y+=bTurn*dt;
      b.spd=(b.spd||0)+((busy?0:Math.max(0,Math.min(1.5,(d-7.5)*.45)))-(b.spd||0))*Math.min(1,dt*1.5);
      const bv=b.spd*Math.max(0,Math.cos(dy));g.position.x+=Math.sin(g.rotation.y)*bv*dt;g.position.z+=Math.cos(g.rotation.y)*bv*dt;
      g.position.y=H(g.position.x,g.position.z);
      b.o.parts.wings.forEach(w=>{w.w.rotation.z=Math.sin(t*2.5)*.35*w.sd});if(b.o.parts.head)b.o.parts.head.rotation.x=Math.sin(t*1.7)*.12;
      if(b.hit>0){b.hit-=dt;setFlash(b.o,b.hitColor||0xffffff,b.hit*3);b.flashing=1}else if(b.flashing){b.flashing=0;setFlash(b.o,0,0)}animateMonster(b.o,bv,dt,bTurn,P.pos);
      b.intentT-=dt;if(b.barEl)b.barEl.style.width=Math.max(0,100*b.intentT/INTENT_T)+"%";{const w=b.intentT<3;if(b.warn!==w){b.warn=w;b.lbl.classList.toggle("warn",w);if(w)beep("part")}}if(b.intentT<=0)setBossIntent((b.intent+1+Math.floor(rnd()*(BOSS.intents.length-1)))%BOSS.intents.length);
      r.slamT-=dt;if(r.slamT<=0&&age>2){r.slamT=6+rnd()*2;monsterOneShot(b.o,"attack");const sp=P.pos.clone(),run=r;vfx.slam(sp,3,1.5,()=>{if(S.run===run&&!run.finished&&Math.hypot(P.pos.x-sp.x,P.pos.z-sp.z)<3)hurt(Math.round(24*(1-run.stats.def)))})}
      const tb=teamBoss();if(tb.dmg>=tb.hp){b.dead=true;finishRun(true)}}
    if(r.kind==="raid"||r.boss){if(now>=r.bossEnd&&!r.finished)finishRun(false)}
    if(r.lessonT>0){r.lessonT-=dt;if(r.lessonT<=0)renderLesson()}
  }
  // pickups & rings
  if(r){for(let i=r.pickups.length-1;i>=0;i--){const pk=r.pickups[i];pk.t-=dt;pk.g.rotation.y+=dt*2.2;pk.g.position.y=H(pk.g.position.x,pk.g.position.z)+.7+Math.sin(t*3+i)*.12;
    if(pk.t<=0){scene.remove(pk.g);r.pickups.splice(i,1);continue}
    if(P.down<=0&&Math.hypot(P.pos.x-pk.g.position.x,P.pos.z-pk.g.position.z)<1.5){if((r.hints|0)>=5){if(!pk.full){pk.full=1;toast("Túi Kính Soi đã đầy (5).")}continue}
      r.hints=(r.hints|0)+1;popDmg(pk.g.position.clone().setY(pk.g.position.y+1),"+1 Kính Soi","good");beep("pick");vfx.pickup(pk.g.position.clone());scene.remove(pk.g);r.pickups.splice(i,1)}}}
  // mates
  const inRaid=r&&r.kind==="raid";
  Object.entries(mates).forEach(([id,m],i)=>{const g=m.c.g;const sc=st.scores[id];const fighting=inRaid&&sc&&sc.raidId===r.raidId&&r.boss;let sp=0;
    if(fighting){const a=(i/Math.max(1,Object.keys(mates).length))*Math.PI*1.2+Math.PI*.9;const bp=r.boss.o.g.position;const tx=bp.x+Math.cos(a)*7,tz=bp.z-Math.sin(a)*7;const dx=tx-g.position.x,dz=tz-g.position.z,d=Math.hypot(dx,dz);
      if(d>.3){sp=Math.min(5,d*2);g.position.x+=dx/d*sp*dt;g.position.z+=dz/d*sp*dt}g.rotation.y=Math.atan2(bp.x-g.position.x,bp.z-g.position.z);
      if(sc.dmg>m.lastDmg){m.lastDmg=sc.dmg;m.fx=.3}if(m.fx>0){m.fx-=dt;m.c.cast=.2;if(m.fx<=0||rnd()<.05){const skill=BOSS.intents[r.boss.intent].weak;const from=g.position.clone().setY(g.position.y+1.2),boss=r.boss;vfx.cast(skill,from,boss,()=>centerOf(boss),null);m.fx=0}}}
    else{m.wander+=dt;const a=m.wander*.25+m.seed*10;const tx=m.home.x+Math.sin(a)*1.2,tz=m.home.z+Math.cos(a*.7);const dx=tx-g.position.x,dz=tz-g.position.z,d=Math.hypot(dx,dz);
      if(d>3){g.position.x=tx;g.position.z=tz}else if(d>.05){sp=Math.min(1.2,d*2);g.position.x+=dx/d*sp*dt;g.position.z+=dz/d*sp*dt;g.rotation.y=Math.atan2(dx,dz)}m.lastDmg=sc?sc.dmg||0:0}
    g.position.y=H(g.position.x,g.position.z);animateCourier(m.c,sp,dt);if(m.c.charm){const a=t*2+m.seed*6;m.c.charm.position.set(Math.cos(a)*.75,1.7,Math.sin(a)*.75)}});
  // atmosphere: storm during boss
  const wantStorm=r&&r.boss?1:0;storm+=(wantStorm-storm)*Math.min(1,dt*1.5);
  // camera
  const focus=(c&&player)?P.pos:PLAZA;if(!c)cam.yaw+=dt*.08;
  cam.cur.lerp(tmpW.set(focus.x,focus.y+1.2,focus.z),cam.cur.lengthSq()?Math.min(1,dt*6):1);
  const cp=Math.cos(cam.pitch),dist=c?(r&&r.boss?Math.max(cam.dist,14):cam.dist):34;
  camera.position.set(cam.cur.x+Math.sin(cam.yaw)*cp*dist,cam.cur.y+Math.sin(cam.pitch)*dist,cam.cur.z+Math.cos(cam.yaw)*cp*dist);
  camRay.set(cam.cur,tmpV2.copy(camera.position).sub(cam.cur).normalize());camRay.far=dist;const ch=camRay.intersectObjects(W.occluders,false);if(ch.length)camera.position.copy(cam.cur).addScaledVector(camRay.ray.direction,Math.max(1.5,ch[0].distance-.5));
  const gy=H(camera.position.x,camera.position.z)+.6;if(camera.position.y<gy)camera.position.y=gy;camera.lookAt(cam.cur);if(vfx.shake>0){const k=vfx.shake;vfx.shake=Math.max(0,k-dt);camera.position.x+=(rnd()-.5)*k;camera.position.y+=(rnd()-.5)*k*.6}
  if(cam.override){camera.position.copy(cam.override.p);camera.lookAt(cam.override.l)}
  W.update(t,dt,storm,cam.cur);
  vfx.update(dt,t);vfx.render();
  // labels
  for(const s of signs)placeLabel(s.d,s.pos);
  if(player&&player.g.visible)placeLabel(player.lbl,tmpW.copy(player.g.position).setY(player.g.position.y+(player.height||1.6)+.3));
  for(const m of Object.values(mates))placeLabel(m.lbl,tmpW.copy(m.c.g.position).setY(m.c.g.position.y+(m.c.height||1.6)+.3));
  if(!r)vfx.target(null);
  if(r){if(!r.target||r.target.dead)nearestTarget();const tg=r.target&&!r.target.dead?r.target:null;vfx.target(tg&&tg.o.g.position,tg===r.boss?3.2:1.1,t);
    for(const m of r.monsters){if(m.dead){m.lbl.style.display="none";continue}const isT=m===tg;if(m.lbl._t!==isT){m.lbl._t=isT;m.lbl.classList.toggle("tgt",isT);m.lbl.classList.toggle("dim",!isT)}placeLabel(m.lbl,tmpW.copy(m.o.g.position).setY(m.o.g.position.y+m.o.labelY))}
    if(r.boss)placeLabel(r.boss.lbl,tmpW.copy(r.boss.o.g.position).setY(r.boss.o.g.position.y+r.boss.o.labelY),hudBottom())}
  for(let i=dmgs.length-1;i>=0;i--){const d=dmgs[i];d.t+=dt;const p=project(tmpW.copy(d.pos).setY(d.pos.y+d.t*1.4));if(!p||d.t>1){d.d.remove();dmgs.splice(i,1);continue}d.d.style.transform=`translate(${p[0]}px,${p[1]}px) translate(-50%,-50%)`;d.d.style.opacity=String(1-Math.max(0,d.t-.6)/.4)}
  if(r&&t-lastHud>.1){lastHud=t;updateFightHUD()}
  requestAnimationFrame(tick);
}

/* =========================================================
   Boot & data
   ========================================================= */
function watchScores(){
  if(S.mode!=="real"||!DB)return;const raid=S.real.raid;if(!raid){return}
  if(scoreRaidId===raid.id)return;if(scoreUnsub){scoreUnsub();scoreUnsub=null}scoreRaidId=raid.id;
  scoreUnsub=DB.collection("raidScores").where("raidId","==",raid.id).onSnapshot(snap=>{const sc={};snap.docs.forEach(d=>{if(d.exists){const v=d.data();if(v&&typeof v.dmg==="number")sc[d.id]=clone(v)}});
    if(S.run&&S.run.kind==="raid"&&sc[S.real.meId]){sc[S.real.meId].dmg=Math.round(S.run.bossDmg)}S.real.scores=sc;if(S.sheet&&S.sheet.type==="result")viewSheet()},()=>{});
}
refresh();requestAnimationFrame(tick);
if(Q_AUTO&&QUALITY!=="light")setTimeout(()=>{let n=0;const t0=performance.now();const f=()=>{n++;if(performance.now()-t0<4000)return requestAnimationFrame(f);
  const fps=n/((performance.now()-t0)/1000);if(fps>=40)return;
  const next=Q_LEVELS[Q_LEVELS.indexOf(QUALITY)+1];localStorage.setItem("giu-khoa-quality",next);localStorage.setItem("giu-khoa-quality-auto","1");
  const tries=+(sessionStorage.getItem("giu-khoa-auto-reload")||0);
  if(!me()&&tries<2){sessionStorage.setItem("giu-khoa-auto-reload",String(tries+1));location.reload()}
  else toast("Máy đang chạy chậm ("+Math.round(fps)+" khung hình/giây). Lần mở sau sẽ dùng đồ hoạ "+Q_NAME[next]+"; chọn mục Đồ hoạ để đổi ngay.")};requestAnimationFrame(f)},2500);
requestAnimationFrame(()=>requestAnimationFrame(()=>{loadingEl.classList.add("done");setTimeout(()=>{loadingEl.remove();if(window.__gk)document.title="ready"},700)}));
if(new URLSearchParams(location.search).has("debug"))window.__gk={db:()=>DB,player:()=>player,S,P,cam,act,startRun,W,camera,scene,renderer,T,me,spawnMonster,spawnBoss,keys};
function goSolo(){S.real.available=false;S.mode="demo";try{const v=normChar(JSON.parse(localStorage.getItem(LOCAL_KEY)||"null"));if(v)S.demo.chars[S.demo.meId]=v}catch(_){}refresh()}
(async function boot(){
  // ?offline: chạy solo, không ghi gì lên máy chủ (dùng khi test)
  if(new URLSearchParams(location.search).has("offline")){goSolo();return}
  let net=null;try{net=await connect()}catch(e){console.warn("Không kết nối được máy chủ:",e)}
  if(!net){goSolo();return}
  const {db,user}=net,id=await user.id();
  DB=db;S.real.available=true;S.real.meId=id;
  const timer=setTimeout(()=>{S.real.stale=true;S.real.ready=true;if(S.mode==="real")refresh()},10000);
  db.collection("characters").onSnapshot(snap=>{const chars={};snap.docs.forEach(d=>{if(d.exists){const v=normChar(d.data());if(v)chars[d.id]=v}});
    const first=!S.real.ready;S.real.chars=chars;S.real.ready=true;if(first)setTimeout(heartbeat,500);if(!snap.metadata.fromCache){clearTimeout(timer);S.real.stale=false}if(S.mode==="real"){if(S.run){syncGear()}else refresh()}},
    err=>{clearTimeout(timer);S.real.ready=true;if(err&&err.code==="permission-denied")S.real.writable=false;else S.real.stale=true;if(S.mode==="real")refresh()});
  db.doc("raid/current").onSnapshot(snap=>{const v=snap.exists?snap.data():null;
    if(v&&typeof v.id==="string"){const state=v.state==="lobby"?"lobby":"live";
      S.real.room={id:v.id,state,hostId:v.hostId||null,createdAt:Number(v.createdAt)||Number(v.openedAt)||0,startAt:Number(v.startAt)||0,endAt:Number(v.endAt)||0};
      S.real.raid=state==="live"&&S.real.room.endAt?S.real.room:null;if(S.myRoom&&S.myRoom!==v.id){S.myRoom=null;S.myReady=false}if(state==="live")S.starting=null}
    else{S.real.room=null;S.real.raid=null}
    watchScores();if(S.mode==="real"&&!S.run)refreshUI()},()=>{});
  db.collection("lobby").onSnapshot(snap=>{const lb={};snap.docs.forEach(d=>{if(d.exists){const v=d.data();if(v&&typeof v.raidId==="string")lb[d.id]={raidId:v.raidId,ready:!!v.ready,at:Number(v.at)||0}}});
    if(S.myRoom&&S.real.lobby[S.real.meId]&&!lb[S.real.meId])lb[S.real.meId]=S.real.lobby[S.real.meId];S.real.lobby=lb;if(!S.run&&!S.sheet&&!createEl.innerHTML)viewHUD()},()=>{});
})();
setInterval(()=>{
  if(S.mode!=="real"||!DB)return;const room=roomInfo();
  if(room&&room.state==="lobby"&&S.myRoom===room.id){
    if(Date.now()-S.lastBeat>5000)writeLobby();
    const mem=lobbyMembers(room);
    if(mem.length&&mem.every(m=>m.ready)&&S.starting!==room.id){const starter=mem.map(m=>m.id).sort()[0];
      if(starter===S.real.meId){S.starting=room.id;const now=srvNow(),live={id:room.id,state:"live",hostId:room.hostId,createdAt:room.createdAt,startAt:now+6000,endAt:now+6000+RAID.boss*1000};
        DB.doc("raid/current").set(live).catch(()=>{S.starting=null})}}}
  if(room&&!S.run&&me()&&!S.sheet&&!createEl.innerHTML)viewHUD();
},1000);
