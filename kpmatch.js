// 写真で探す・第2段：柄の特徴点（ORB）を照合し、位置関係が矛盾しない点の数で候補を並べ替える
// OpenCV のブラウザ版（約13MB、初回のみ読み込み・以後はキャッシュ）を使う。外部サービスには送らない。
const QK = 800, IK = 300, MAXS = 400, RATIO = 0.8, THR = 6;
export const BONUS = { w: 0.5, lo: 10, span: 35 };   // 加点 = w × clip((一致点 − lo) / span, 0, 1)
let cvP = null;
export function loadCV(src = new URL('vendor/opencv-5.0.0.js', document.baseURI.replace(/tools\/[^/]*$/, '')).href){
  if (cvP) return cvP;
  cvP = new Promise((res, rej) => {
    const sc = document.createElement('script'); sc.src = src; sc.async = true;
    sc.onload = async () => { try { let cv = window.cv; if (cv instanceof Promise) cv = await cv; else if (!cv.Mat) await new Promise(r => cv.onRuntimeInitialized = r); res(cv); } catch (e) { rej(e); } };
    sc.onerror = () => { cvP = null; rej(new Error('opencv load')); }; document.head.appendChild(sc);
  });
  return cvP;
}
async function bitmapOf(src){
  if (src instanceof ImageBitmap) return src;
  const blob = src instanceof Blob ? src : await (await fetch(src)).blob();
  return await createImageBitmap(blob, { imageOrientation: 'from-image' });
}
// 画像 → {pts: Float32Array(2n), desc: Uint8Array(32n), n}
export async function detect(cv, src, nfeat = QK){
  const bmp = await bitmapOf(src);
  const s = Math.min(1, MAXS / Math.max(bmp.width, bmp.height));
  const w = Math.max(8, Math.round(bmp.width * s)), h = Math.max(8, Math.round(bmp.height * s));
  const c = (typeof OffscreenCanvas !== 'undefined') ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
  const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(bmp, 0, 0, w, h);
  const rgba = cv.matFromImageData(g.getImageData(0, 0, w, h)), gray = new cv.Mat(), eq = new cv.Mat();
  const kp = new cv.KeyPointVector(), desc = new cv.Mat(), none = new cv.Mat();
  const clahe = new cv.CLAHE(2.0, new cv.Size(8, 8)), orb = new cv.ORB(nfeat);
  try {
    cv.cvtColor(rgba, gray, cv.COLOR_RGBA2GRAY); clahe.apply(gray, eq);
    orb.detectAndCompute(eq, none, kp, desc);
    const n = desc.rows, pts = new Float32Array(n * 2);
    for (let i = 0; i < n; i++){ const p = kp.get(i).pt; pts[2*i] = p.x; pts[2*i+1] = p.y; }
    return { n, pts, desc: new Uint8Array(desc.data.slice(0, n * 32)) };
  } finally { [rgba, gray, eq, kp, desc, none, clahe, orb].forEach(m => m.delete()); if (!(src instanceof ImageBitmap)) bmp.close && bmp.close(); }
}
// 2点で決まる相似変換（回転・拡大・平行移動）を RANSAC で当てはめ、誤差 THR 以内の対応数を返す
function rng(seed){ let x = seed >>> 0 || 1; return () => (x ^= x << 13, x ^= x >>> 17, x ^= x << 5, (x >>> 0) / 4294967296); }
export function ransacSim(P, Q, m){
  if (m < 6) return 0;
  const rnd = rng(m * 2654435761), th2 = THR * THR; let best = 0, iters = 500;
  for (let it = 0; it < iters; it++){
    const i = Math.floor(rnd() * m); let j = Math.floor(rnd() * (m - 1)); if (j >= i) j++;
    const px = P[2*j] - P[2*i], py = P[2*j+1] - P[2*i+1], qx = Q[2*j] - Q[2*i], qy = Q[2*j+1] - Q[2*i+1];
    const dd = px*px + py*py; if (dd < 4) continue;
    const a = (qx*px + qy*py) / dd, b = (qy*px - qx*py) / dd;          // q = (a+ib)·p + t
    const sc = Math.hypot(a, b); if (sc < 0.2 || sc > 5) continue;
    const tx = Q[2*i] - (a*P[2*i] - b*P[2*i+1]), ty = Q[2*i+1] - (b*P[2*i] + a*P[2*i+1]);
    let c = 0;
    for (let k = 0; k < m; k++){ const ex = a*P[2*k] - b*P[2*k+1] + tx - Q[2*k], ey = b*P[2*k] + a*P[2*k+1] + ty - Q[2*k+1]; if (ex*ex + ey*ey < th2) c++; }
    if (c > best){ best = c; const r = c / m, need = Math.log(0.01) / Math.log(1 - r*r + 1e-12); iters = Math.min(iters, Math.max(30, Math.ceil(need))); }
  }
  return best;
}
// 照合器：問い合わせ画像の特徴点を一度だけ用意し、各写真と照合
export function matcher(cv, q){
  const qd = cv.matFromArray(q.n, 32, cv.CV_8U, q.desc), bf = new cv.BFMatcher(cv.NORM_HAMMING, false);
  const P = new Float32Array(q.n * 2), Q = new Float32Array(q.n * 2);
  return {
    inliers(t, tMat){
      if (q.n < 8 || t.n < 8) return 0;
      const mm = new cv.DMatchVectorVector();
      try {
        bf.knnMatch(qd, tMat, mm, 2); let m = 0;
        for (let i = 0, N = mm.size(); i < N; i++){
          const v = mm.get(i);   // 取り出した入れ物は毎回解放する（解放しないとメモリが尽きて止まる）
          try {
            if (v.size() < 2) continue; const a = v.get(0), b = v.get(1);
            if (a.distance < RATIO * b.distance){ P[2*m] = q.pts[2*a.queryIdx]; P[2*m+1] = q.pts[2*a.queryIdx+1]; Q[2*m] = t.pts[2*a.trainIdx]; Q[2*m+1] = t.pts[2*a.trainIdx+1]; m++; }
          } finally { v.delete(); }
        }
        return ransacSim(P, Q, m);
      } finally { mm.delete(); }
    },
    free(){ qd.delete(); bf.delete(); }
  };
}
export function bonus(inl){ return BONUS.w * Math.min(1, Math.max(0, (inl - BONUS.lo) / BONUS.span)); }
// 索引ファイル kp-index.bin：写真ごとに [u16 点数] + 点数×([u16 x×8][u16 y×8][32バイト記述子])
export function parseIndex(buf, names){
  const dv = new DataView(buf), out = {}; let o = 0;
  for (const nm of names){ const n = dv.getUint16(o, true); o += 2; const pts = new Float32Array(n*2), desc = new Uint8Array(n*32);
    for (let i = 0; i < n; i++){ pts[2*i] = dv.getUint16(o, true) / 8; pts[2*i+1] = dv.getUint16(o+2, true) / 8; desc.set(new Uint8Array(buf, o + 4, 32), i*32); o += 36; }
    out[nm] = { n, pts, desc }; }
  return out;
}
export function encodeIndex(list){ // [{n,pts,desc}] in name order
  const size = list.reduce((t, x) => t + 2 + x.n * 36, 0), buf = new ArrayBuffer(size), dv = new DataView(buf); let o = 0;
  for (const x of list){ dv.setUint16(o, x.n, true); o += 2; for (let i = 0; i < x.n; i++){ dv.setUint16(o, Math.round(x.pts[2*i]*8), true); dv.setUint16(o+2, Math.round(x.pts[2*i+1]*8), true); new Uint8Array(buf, o+4, 32).set(x.desc.subarray(i*32, i*32+32)); o += 36; } }
  return buf;
}
export const INDEX_K = IK;
