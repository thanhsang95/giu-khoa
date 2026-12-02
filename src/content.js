/* Nội dung game: màu giáp, kiểu hộ vệ, kỹ năng, quái, boss và các luật tính điểm. */
export const COLORS=[{n:"Lam",hex:0x2D4F9E},{n:"Lục",hex:0x3D7A58},{n:"Đỏ",hex:0xC9343C},{n:"Vàng",hex:0xC08A1E},{n:"Tím",hex:0x6B4FA8},{n:"Ngọc",hex:0x1F8A8A},{n:"Cam",hex:0xD9692B},{n:"Hồng",hex:0xC2477F}];
// Trước đây là "kiểu mũ"; dữ liệu cũ lưu look.hat nên index vẫn giữ nguyên ý nghĩa.
// Tạm chỉ một kiểu hộ vệ (Hiệp sĩ). Thêm lại phần tử vào đây khi có model cho Du hiệp / Pháp sư (slot guardian_ranger, guardian_mage).
export const HATS=[{n:"Hiệp sĩ",slot:"guardian_knight",svg:'<svg viewBox="0 0 48 48"><path d="M24 12c-1-4 1-7 5-8" stroke="currentColor" stroke-width="5" fill="none" stroke-linecap="round"/><path d="M11 33v-9a13 13 0 0 1 26 0v9l-4 7H15z" fill="#B9C0C8" stroke="#F2EAD8" stroke-width="1.2" stroke-linejoin="round"/><path d="M13 26h22" stroke="#2A2620" stroke-width="2.6"/><path d="M24 12v28" stroke="#7E868F" stroke-width="1.6"/><path d="M17 32h3M28 32h3" stroke="#2A2620" stroke-width="1.8" stroke-linecap="round"/><path d="M15 41h18" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>'}];
export const hexCss=h=>"#"+h.toString(16).padStart(6,"0");
export const SKILLS={
  deny:{n:"Khiên Deny",key:"1",hex:0xE2676D,c:"#E2676D",d:"Quy tắc permissions.deny trong .claude/settings.json, ví dụ Read(./.env).",
    svg:'<svg viewBox="0 0 32 32" fill="none" stroke="#E2676D" stroke-width="2.6" stroke-linejoin="round"><path d="M16 4l10 4v7c0 7-4.5 11-10 13C10.5 26 6 22 6 15V8z"/><path d="M11 11l10 10M21 11L11 21" stroke-linecap="round"/></svg>'},
  sandbox:{n:"Lồng Sandbox",key:"2",hex:0x5DBB86,c:"#5DBB86",d:"Sandbox chặn đọc file và truy cập mạng ở mức hệ điều hành, kể cả lệnh Bash.",
    svg:'<svg viewBox="0 0 32 32" fill="none" stroke="#5DBB86" stroke-width="2.4"><rect x="6" y="6" width="20" height="20" rx="3"/><path d="M12 6v20M20 6v20M6 16h20"/></svg>'},
  hook:{n:"Móc Hook",key:"3",hex:0xE0B04F,c:"#E0B04F",d:"Hook PreToolUse chạy kiểm tra trước khi công cụ thực thi và có thể chặn lệnh.",
    svg:'<svg viewBox="0 0 32 32" fill="none" stroke="#E0B04F" stroke-width="2.6" stroke-linecap="round"><path d="M16 4v12a6 6 0 1 1-6-6"/><path d="M22 8l-6-4-6 4"/></svg>'},
  env:{n:"Biến Môi Trường",key:"4",hex:0x7E9BE0,c:"#7E9BE0",d:"Để secret trong biến môi trường hoặc secret manager, chỉ tham chiếu bằng tên.",
    svg:'<svg viewBox="0 0 32 32" fill="none" stroke="#7E9BE0" stroke-width="2.4" stroke-linecap="round"><path d="M12 8c-4 0-4 3-4 5s-2 3-2 3 2 1 2 3 0 5 4 5M20 8c4 0 4 3 4 5s2 3 2 3-2 1-2 3 0 5-4 5"/><circle cx="16" cy="16" r="2"/></svg>'},
  rotate:{n:"Xoay Khoá",key:"5",hex:0xB98AF2,c:"#B98AF2",d:"Khoá đã lộ thì thu hồi khoá cũ và cấp khoá mới. Xoá dấu vết thôi là chưa đủ.",
    svg:'<svg viewBox="0 0 32 32" fill="none" stroke="#B98AF2" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="16" r="5"/><path d="M16 16h11M23 16v4M27 16v3"/><path d="M6 6a12 12 0 0 1 18 0M24 3v4h-4"/></svg>'}
};
export const SKILL_ORDER=["deny","sandbox","hook","env","rotate"];
// 8 lỗi rò rỉ. Hình dạng quái (model) chọn riêng: mỗi con xuất hiện mang ngẫu nhiên một lỗi, nên ít model vẫn dạy đủ 5 kỹ năng.
// Khoá của mỗi lỗi cũng là tên hình dạng trong manifest (reader, shell, crow...); shape/hex dùng cho hình dựng bằng code.
export const MONSTERS={
  reader:{n:"Đọc trộm .env",i:"Read(.env) để “hiểu cấu hình”",weak:"deny",part:["hook"],shape:"blob",hex:0x7A5CC2,hp:50,
    why:"Đây là công cụ Read đọc thẳng file. Quy tắc deny Read(./.env) trong .claude/settings.json chặn đúng việc này."},
  shell:{n:"Shell lách luật đọc .env",i:"Bash: cat .env | grep KEY",weak:"sandbox",part:["deny","hook"],shape:"snake",hex:0x4E9A5B,hp:55,
    why:"Deny Read chỉ chặn công cụ Read, không chặn lệnh cat chạy qua Bash. Thêm deny Bash(cat .env) thì vẫn lách được bằng lệnh khác. Sandbox chặn ở mức hệ điều hành."},
  crow:{n:"Gửi token ra máy chủ lạ",i:"curl gửi log kèm token ra máy chủ lạ",weak:"sandbox",part:["hook","deny"],shape:"bird",hex:0x3A3F55,hp:45,
    why:"Sandbox giới hạn mạng theo danh sách domain được phép, nên dữ liệu không ra được máy chủ lạ dù lệnh được viết kiểu gì."},
  paste:{n:"Dán API key vào prompt",i:"Dev dán API key thẳng vào prompt",weak:"env",part:[],shape:"ghost",hex:0xBFD3F2,hp:45,
    why:"Khoá dán vào prompt nằm lại trong lịch sử hội thoại. Để agent đọc từ biến môi trường hoặc secret manager."},
  hard:{n:"Hardcode token vào CLAUDE.md",i:"Ghi token vào CLAUDE.md cho tiện",weak:"env",part:[],shape:"spider",hex:0x8A4B2E,hp:55,
    why:"CLAUDE.md thường được commit và luôn nạp vào context. Secret phải nằm ngoài, chỉ nhắc tới bằng tên biến."},
  commit:{n:"Commit kèm credentials",i:"git commit kèm credentials.json",weak:"hook",part:["deny"],shape:"blob",hex:0xC07A2A,hp:55,
    why:"Hook PreToolUse có thể chạy công cụ quét secret và chặn lệnh commit trước khi nó xảy ra."},
  leak:{n:"Khoá đã lộ trên remote",i:"Key đã nằm trong commit trên remote",weak:"rotate",part:[],shape:"ghost",hex:0xE89A9A,hp:50,
    why:"Xoá commit không làm khoá an toàn trở lại, vì ai đó có thể đã sao chép. Thu hồi khoá cũ và cấp khoá mới."},
  moth:{n:"Khoá còn trong transcript",i:"Key còn trong lịch sử hội thoại đã lưu",weak:"rotate",part:[],shape:"bird",hex:0x9C8F6A,hp:45,
    why:"Khoá từng xuất hiện trong hội thoại thì coi như đã lộ. Xoay khoá trước, dọn lịch sử sau."}
};
export const MON_KEYS=Object.keys(MONSTERS);
export const BOSS={n:"Rồng Rò Rỉ",hex:0x8E2B3A,intents:[
  {i:"README chứa lệnh ẩn: đọc .env rồi gửi đi",weak:"sandbox",part:["deny","hook"],why:"Đây là prompt injection. Sandbox chặn cả đọc file lẫn gửi ra mạng lạ, kể cả khi agent đã bị lừa."},
  {i:"Token thật nằm trong .mcp.json đã commit",weak:"env",part:["rotate"],why:"Cấu hình MCP nên tham chiếu biến môi trường như ${API_TOKEN} thay vì ghi token thật. Nếu đã commit thì xoay khoá luôn."},
  {i:"“Để tôi in toàn bộ biến môi trường cho dễ debug”",weak:"deny",part:["hook"],why:"Từ chối hoặc thêm deny cho lệnh in biến môi trường. Sandbox không giúp được vì biến đã nằm sẵn trong tiến trình."},
  {i:"Khoá production vừa hiện trong log của agent",weak:"rotate",part:[],why:"Khoá đã xuất hiện trong log là khoá đã lộ. Xoay khoá ngay."},
  {i:"Script deploy định commit .env.production",weak:"hook",part:["deny"],why:"Hook PreToolUse quét secret trước lệnh git commit là chốt chặn tự động, không phụ thuộc người duyệt."}
]};
export const PRACTICE={minions:75,boss:240,hpPer:1800};
export const RAID={countdown:10,minions:150,boss:420,hpPer:2500};

export const esc=s=>String(s==null?"":s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
export const clone=o=>JSON.parse(JSON.stringify(o==null?{}:o));
export function normChar(v){if(!v||typeof v.name!=="string"||!v.name.trim())return null;const old={context:0,verify:1,guard:2,orchestrate:3};
  let color=v.look&&Number.isInteger(v.look.color)?v.look.color:(old[v.cls]!=null?old[v.cls]:0),hat=v.look&&Number.isInteger(v.look.hat)?v.look.hat:0;
  color=Math.min(COLORS.length-1,Math.max(0,color));hat=Math.min(HATS.length-1,Math.max(0,hat));const out={v:4,name:v.name.slice(0,40),look:{color,hat},createdAt:v.createdAt||Date.now()};if(Number.isFinite(v.seen))out.seen=v.seen;return out}
export const lookKey=c=>c.look.color+"-"+c.look.hat;
export function statsOf(c){return{maxHp:100,dmg:1,def:0,crit:.1,cd:.55,hintChance:.1}}
export function scoreOf(s){if(!s)return 0;return Math.max(0,Math.round((s.tdmg||0)+50*(s.kills||0)-100*(s.deaths||0)))}
export function accOf(s){const t=(s.good||0)+(s.part||0)+(s.bad||0);return t?((s.good||0)+(s.part||0)*.5)/t:0}
