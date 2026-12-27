// 写真で探す：画像の特徴ベクトル（MobileNetV3, ImageNet学習済み）で照合する
// 前処理：EXIFの向きを反映 → 中央の正方形を 100%・75%・55% の3通り切り出し → 320px → 各ベクトルを平均
// 評価（店の写真240枚・同じシリーズの別写真を当てる166問）：1位正解 61% / 5位以内 80%（旧方式 52% / 74%）
const BASE = new URL('./', import.meta.url).href;
const MODEL = BASE + 'models/emb-mnv3-int8-v1.onnx', RES = 320, CROPS = [1, .75, .55];
export const DIM = 960;
export const LEVEL = { high: .92, mid: .89 };   // 目安：0.92以上で1位が正しい割合 約73%、0.89未満は「はっきり近いものなし」
let sessP = null;
async function session(){
  if (sessP) return sessP;
  sessP = (async () => {
    const ort = await import(BASE + 'vendor/ort/ort.wasm.min.mjs');
    ort.env.wasm.wasmPaths = BASE + 'vendor/ort/';
    ort.env.wasm.numThreads = 1;                 // GitHub Pages では複数スレッドが使えない
    const s = await ort.InferenceSession.create(MODEL, { executionProviders: ['wasm'] });
    return { ort, s };
  })();
  sessP.catch(() => { sessP = null; });
  return sessP;
}
export const warmup = () => session();
async function bitmap(src){
  if (src instanceof Blob) return createImageBitmap(src, { imageOrientation: 'from-image' });
  const r = await fetch(src, { mode: 'cors' }); if (!r.ok) throw new Error('image ' + r.status);
  return createImageBitmap(await r.blob(), { imageOrientation: 'from-image' });
}
export async function embed(src){
  const { ort, s } = await session(); const bmp = await bitmap(src);
  const W = bmp.width, H = bmp.height, side = Math.min(W, H);
  const cv = (typeof OffscreenCanvas !== 'undefined') ? new OffscreenCanvas(RES, RES) : Object.assign(document.createElement('canvas'), { width: RES, height: RES });
  const g = cv.getContext('2d', { willReadFrequently: true }); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  const n = CROPS.length, x = new Float32Array(n * 3 * RES * RES), P = RES * RES;
  CROPS.forEach((f, k) => {
    const t = side * f; g.drawImage(bmp, (W - t) / 2, (H - t) / 2, t, t, 0, 0, RES, RES);
    const d = g.getImageData(0, 0, RES, RES).data, o = k * 3 * P;
    for (let i = 0; i < P; i++){ x[o + i] = d[4*i] / 255; x[o + P + i] = d[4*i+1] / 255; x[o + 2*P + i] = d[4*i+2] / 255; }
  });
  bmp.close?.();
  const out = await s.run({ x: new ort.Tensor('float32', x, [n, 3, RES, RES]) });
  const e = out.e.data, v = new Float32Array(DIM);
  for (let k = 0; k < n; k++) for (let i = 0; i < DIM; i++) v[i] += e[k*DIM + i];
  return norm(v);
}
function norm(v){ let s = 0; for (const a of v) s += a*a; s = Math.sqrt(s) || 1; for (let i = 0; i < v.length; i++) v[i] /= s; return v; }
export function cos(a, b){ let s = 0; for (let i = 0; i < DIM; i++) s += a[i]*b[i]; return s; }
// 保存形式：1件 = [float32 尺度][int8 × 960]（ベクトルを最大値で割って127倍）
export function pack(v){ let m = 0; for (const a of v) m = Math.max(m, Math.abs(a)); const buf = new ArrayBuffer(4 + DIM), dv = new DataView(buf);
  dv.setFloat32(0, m / 127, true); const q = new Int8Array(buf, 4); for (let i = 0; i < DIM; i++) q[i] = Math.round(v[i] / (m || 1) * 127); return new Uint8Array(buf); }
export function unpack(u8, off = 0){ const dv = new DataView(u8.buffer, u8.byteOffset + off, 4 + DIM), sc = dv.getFloat32(0, true), v = new Float32Array(DIM);
  for (let i = 0; i < DIM; i++) v[i] = dv.getInt8(4 + i) * sc; return norm(v); }
export const toB64 = u8 => btoa(String.fromCharCode(...u8));
export const fromB64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
export async function loadIndex(){   // emb-index.json（写真名の並び）＋ emb-index.bin
  const [m, b] = await Promise.all([fetch(BASE + 'emb-index.json', { cache: 'no-cache' }).then(r => r.json()), fetch(BASE + 'emb-index.bin', { cache: 'no-cache' }).then(r => r.arrayBuffer())]);
  const u8 = new Uint8Array(b), map = new Map(); m.names.forEach((n, i) => map.set(n, unpack(u8, i * (4 + DIM)))); return map;
}
