// 写真で探す — 端末内で完結する類似画像検索（色分布＋模様＋線の向き）
// 外部サービスや追加ダウンロードは不要。特徴量の定義は検証スクリプト(feat.py)と同一。
const SIZE = 160, SIG = 0.25;
// 重みは同梱写真241枚で交差検証して決めた値（ring=縁と中心で分けた色、mom=色の平均とばらつき）
const W = { color: 0.31, lbp: 3.12, hog: 0.56, ring0: 0.31, ring1: 0.25, mom: 0.05 };
export const DIMS = { color: 168, lbp: 10, hog: 15, ring0: 54, ring1: 54, mom: 18 };
const KEYS = ['color','lbp','hog','ring0','ring1','mom'];
let MOM_SD = null; export function setMomSd(sd){ MOM_SD = sd; }

async function toBitmap(src){
  if (src instanceof Blob) return await createImageBitmap(src, { imageOrientation: 'from-image' }); // 撮影時の向き(EXIF)を反映
  const r = await fetch(src); if (!r.ok) throw new Error('image ' + r.status);
  return await createImageBitmap(await r.blob(), { imageOrientation: 'from-image' });
}
function pixels(bmp){
  const s = Math.min(1, SIZE / Math.max(bmp.width, bmp.height));
  const w = Math.max(8, Math.round(bmp.width * s)), h = Math.max(8, Math.round(bmp.height * s));
  const c = (typeof OffscreenCanvas !== 'undefined') ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
  const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  g.drawImage(bmp, 0, 0, w, h);
  return normalize({ w, h, d: g.getImageData(0, 0, w, h).data });
}
// 照明の違いを打ち消す：グレーワールド法で色かぶりを補正し、明るさを揃える
function normalize(px){
  const { w, h, d } = px; let r = 0, g = 0, b = 0, ws = 0; const cy = (h - 1) / 2, cx = (w - 1) / 2;
  const samp = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++){
    const wy = (y - cy) / (h * 0.2), wx = (x - cx) / (w * 0.2), ww = Math.exp(-(wy*wy + wx*wx) / 2), i = (y*w + x) * 4;
    r += d[i]*ww; g += d[i+1]*ww; b += d[i+2]*ww; ws += ww;
    if (Math.abs(y - cy) < h * 0.3 && Math.abs(x - cx) < w * 0.3) samp.push(i);   // 中央付近だけで明るさを測る
  }
  r /= ws; g /= ws; b /= ws; const m = (r + g + b) / 3 || 1;
  const cl = v => Math.min(1.4, Math.max(0.7, v));
  const kr = cl(m / (r || 1)), kg = cl(m / (g || 1)), kb = cl(m / (b || 1));
  const lum = Float32Array.from(samp, i => Math.max(d[i]*kr, d[i+1]*kg, d[i+2]*kb)).sort();
  const p95 = lum[Math.floor(lum.length * 0.95)] || 255;
  const k = Math.min(2.0, Math.max(0.75, 235 / p95));
  const o = new Uint8ClampedArray(d.length);
  for (let i = 0; i < d.length; i += 4){ o[i] = d[i]*kr*k; o[i+1] = d[i+1]*kg*k; o[i+2] = d[i+2]*kb*k; o[i+3] = 255; }
  return { w, h, d: o };
}
function features({ w, h, d }){
  const n = w * h, cy = (h - 1) / 2, cx = (w - 1) / 2;
  const color = new Float64Array(168), lbp = new Float64Array(10), hog = new Float64Array(15);
  const gray = new Float32Array(n), wt = new Float32Array(n);
  const ring0 = new Float64Array(54), ring1 = new Float64Array(54);
  const ms = [[0,0,0,0,0,0,0],[0,0,0,0,0,0,0],[0,0,0,0,0,0,0]]; // 各帯: 件数, Σgray, Σgray², Σo1, Σo1², Σo2, Σo2²
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++){
    const i = y * w + x, r = d[i*4]/255, gg = d[i*4+1]/255, b = d[i*4+2]/255;
    const wy = (y - cy) / (h * SIG), wx = (x - cx) / (w * SIG), ww = Math.exp(-(wy*wy + wx*wx) / 2);
    wt[i] = ww; gray[i] = (r + gg + b) / 3;
    const mx = Math.max(r, gg, b), mn = Math.min(r, gg, b), dd = mx - mn + 1e-6;
    let hh = mx === r ? (((gg - b) / dd) % 6 + 6) % 6 : mx === gg ? (b - r) / dd + 2 : (r - gg) / dd + 4; hh /= 6;
    const s = mx > 0 ? (mx - mn) / (mx + 1e-6) : 0, v = mx;
    let k;
    if (s > 0.18){
      const hb = Math.min(Math.floor(hh * 18), 17), sb = Math.min(Math.floor((s - 0.18) / 0.82 * 3), 2), vb = Math.min(Math.floor(v * 3), 2);
      k = hb * 9 + sb * 3 + vb;
    } else k = 162 + Math.min(Math.floor(v * 6), 5);
    color[k] += ww;
    // 同心円の帯（中心/中間/縁）ごとの色
    const ry = (y - cy) / (h / 2), rx = (x - cx) / (w / 2), rr = Math.sqrt(ry*ry + rx*rx);
    let k54;
    if (s > 0.18){ k54 = Math.min(Math.floor(hh * 12), 11) * 4 + (s > 0.5 ? 2 : 0) + (v > 0.55 ? 1 : 0); }
    else k54 = 48 + Math.min(Math.floor(v * 6), 5);
    const rw = Math.exp(-Math.pow(rr / 0.9, 4));
    if (rr < 0.35) ring0[k54] += rw; else if (rr < 0.65) ring1[k54] += rw;
    const band = rr < 0.35 ? 0 : rr < 0.65 ? 1 : rr < 1.0 ? 2 : -1;
    if (band >= 0){ const g0 = (r + gg + b) / 3, o1 = r - gg, o2 = (r + gg - 2*b) / 2, m = ms[band];
      m[0]++; m[1] += g0; m[2] += g0*g0; m[3] += o1; m[4] += o1*o1; m[5] += o2; m[6] += o2*o2; }
  }
  const mom = new Float32Array(18);
  for (let bnd = 0; bnd < 3; bnd++){ const m = ms[bnd], c = m[0] || 1;
    for (let j = 0; j < 3; j++){ const mu = m[1 + 2*j] / c; mom[bnd*6 + j*2] = mu; mom[bnd*6 + j*2 + 1] = Math.sqrt(Math.max(0, m[2 + 2*j] / c - mu*mu)); } }
  // 模様（LBP：回転に強い一様パターン）
  const off = [[-1,-1],[-1,0],[-1,1],[0,1],[1,1],[1,0],[1,-1],[0,-1]];
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++){
    const c = gray[y*w + x]; let bits = 0;
    for (let k = 0; k < 8; k++){ const [dy, dx] = off[k]; if (gray[(y+dy)*w + x+dx] >= c + 0.02) bits |= 1 << k; }
    let ones = 0, trans = 0;
    for (let k = 0; k < 8; k++){ const b1 = (bits >> k) & 1, b0 = (bits >> ((k + 7) % 8)) & 1; ones += b1; trans += b1 !== b0; }
    lbp[trans <= 2 ? ones : 9] += wt[y*w + x];
  }
  // 線の向き（12方向）と線の密度
  const dens = [0, 0, 0], th = [0.05, 0.12, 0.25];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++){
    const gx = (x > 0 && x < w - 1) ? gray[y*w + x+1] - gray[y*w + x-1] : 0;
    const gy = (y > 0 && y < h - 1) ? gray[(y+1)*w + x] - gray[(y-1)*w + x] : 0;
    const mag = Math.hypot(gx, gy); if (!mag) continue;
    let a = Math.atan2(gy, gx) % Math.PI; if (a < 0) a += Math.PI;
    const m = mag * wt[y*w + x];
    hog[Math.min(Math.floor(a / Math.PI * 12), 11)] += m;
    for (let t = 0; t < 3; t++) if (mag > th[t]) dens[t] += m;
  }
  hog[12] = dens[0]; hog[13] = dens[1]; hog[14] = dens[2];
  return { color: unit(color), lbp: unit(lbp), hog: unit(hog), ring0: unit(ring0), ring1: unit(ring1), mom };
}
function unit(v){ let s = 0; const o = new Float32Array(v.length); for (let i = 0; i < v.length; i++){ o[i] = Math.sqrt(Math.max(v[i], 0)); s += o[i]*o[i]; } s = Math.sqrt(s) || 1; for (let i = 0; i < o.length; i++) o[i] /= s; return o; }
export async function extract(src){ const bmp = await toBitmap(src); try { return features(pixels(bmp)); } finally { bmp.close && bmp.close(); } }

// 索引：写真名 → 量子化した特徴量（0〜255）。mom は -1〜1 を 0〜255 に写す
export function pack(f){ const a = []; for (const k of KEYS) for (const x of f[k]) a.push(k === 'mom' ? Math.round((Math.max(-1, Math.min(1, x)) + 1) / 2 * 255) : Math.round(Math.min(1, x) * 255)); let s = ''; for (const b of a) s += String.fromCharCode(b); return btoa(s); }
export function unpack(b64){ const s = atob(b64), a = new Float32Array(s.length); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i) / 255; let o = 0; const r = {}; for (const k of KEYS){ r[k] = a.subarray(o, o + DIMS[k]); if (k === 'mom') r[k] = r[k].map(v => v * 2 - 1); o += DIMS[k]; } return r; }
function dot(a, b){ let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; }
const WSUM = KEYS.reduce((t, k) => t + W[k], 0);
export function score(q, f){
  let t = 0; for (const k of KEYS){ if (k === 'mom'){ if (!MOM_SD) continue; let d2 = 0; for (let i = 0; i < 18; i++){ const z = (q.mom[i] - f.mom[i]) / MOM_SD[i]; d2 += z*z; } t += W.mom * Math.exp(-d2 / 18 / 2); } else t += W[k] * dot(q[k], f[k]); }
  return t / WSUM;
}
