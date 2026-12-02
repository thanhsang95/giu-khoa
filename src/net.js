/* Kết nối Firebase (Firestore + đăng nhập ẩn danh) cho chế độ team.
   Trả về adapter cùng hình dạng code game đang dùng:
     db.collection(name).onSnapshot(cb, err), db.collection(name).where(f, "==", v).onSnapshot(...)
     db.doc(path).set(obj) / .delete() / .onSnapshot(cb, err)
   Không có config hoặc không kết nối được thì trả về null, game chạy solo. */
const SDK = "https://www.gstatic.com/firebasejs/10.14.1/";

export const clock = { offset: 0 };
export const srvNow = () => Date.now() + clock.offset;

export async function connect() {
  let cfg = null;
  try { cfg = (await import("../firebase-config.js")).default; } catch (_) { return null; }
  if (!cfg || !cfg.apiKey || !cfg.projectId) return null;
  const [{ initializeApp }, A, F] = await Promise.all([
    import(SDK + "firebase-app.js"), import(SDK + "firebase-auth.js"), import(SDK + "firebase-firestore.js")]);
  const app = initializeApp(cfg), auth = A.getAuth(app), fs = F.getFirestore(app);
  const cred = await A.signInAnonymously(auth);
  const uid = cred.user.uid;

  const wrapQuery = s => ({ docs: s.docs.map(d => ({ id: d.id, exists: d.exists(), data: () => d.data() })), metadata: { fromCache: s.metadata.fromCache } });
  const mkQuery = q => ({
    onSnapshot: (cb, err) => F.onSnapshot(q, { includeMetadataChanges: true }, s => cb(wrapQuery(s)), e => err && err(norm(e))),
    where: (f, op, v) => mkQuery(F.query(q, F.where(f, op, v)))
  });
  const norm = e => ({ code: e && e.code, message: e && e.message });
  const wrapErr = p => p.catch(e => { throw norm(e); });
  const db = {
    collection: name => mkQuery(F.collection(fs, name)),
    doc: path => {
      const ref = F.doc(fs, path);
      return {
        set: o => wrapErr(F.setDoc(ref, o)),
        delete: () => wrapErr(F.deleteDoc(ref)),
        onSnapshot: (cb, err) => F.onSnapshot(ref, s => cb({ exists: s.exists(), data: () => s.data() }), e => err && err(norm(e)))
      };
    }
  };

  // Đồng bộ đồng hồ với máy chủ để giờ bắt đầu/kết thúc trận khớp giữa các máy.
  try {
    const ref = F.doc(fs, "_clock/" + uid), t0 = Date.now();
    await F.setDoc(ref, { t: F.serverTimestamp() });
    const s = await F.getDocFromServer(ref), t1 = Date.now();
    const ts = s.data() && s.data().t;
    if (ts && ts.toMillis) clock.offset = ts.toMillis() - (t0 + t1) / 2;
  } catch (_) { /* lệch vài giây vẫn chơi được */ }

  return { db, user: { id: async () => uid, can: async () => true } };
}
