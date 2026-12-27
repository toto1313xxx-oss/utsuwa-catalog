// 写真で探す：端末の照合で絞った候補（最大6件）から、AI（Claude Haiku）に同じ柄を選ばせる
// ・スタッフとしてログインした人だけ使える
// ・候補の写真はアプリ同梱の写真か、Supabaseに保存した写真だけ（任意のURLは取りに行かない）
// ・評価（2026-12-27、店頭写真166問）：1位の正解 62.0%→73.5%（「該当なし」のときは元の1位を出すと77.7%）
import { createClient } from "jsr:@supabase/supabase-js@2";

const STAFF = "staff@catalog.local";
const MODEL = "claude-haiku-5-5";
const REPO = "https://toto1313xxx-oss.github.io/utsuwa-catalog/photos/";
const SB_URL = Deno.env.get("SUPABASE_URL") ?? "";
const STORE = SB_URL + "/storage/v1/object/public/photos/";
const ORIGINS = ["https://toto1313xxx-oss.github.io"];
const PROMPT = `1枚目は店で撮った洋食器の写真です。続く候補はカタログに登録済みの写真で、それぞれブランドとシリーズ名が付いています。
1枚目と同じシリーズ（同じ柄・同じ色）の候補を選んでください。器の形（皿・カップなど）が違っても、柄と色が同じなら同じシリーズです。
どの候補とも違う場合は 0 を選んでください。迷うだけなら近い方を選び、確信度を low にしてください。
回答はJSONだけ: {"pick": 番号, "conf": "high"|"mid"|"low"}`;

const cors = (req: Request) => {
  const o = req.headers.get("origin") ?? "";
  return {
    "Access-Control-Allow-Origin": ORIGINS.includes(o) ? o : ORIGINS[0],
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
};
const json = (req: Request, body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors(req), "content-type": "application/json" } });

const SRC = /^(repo:[\w.-]+|store:[\w-]+(\/[\w-]+)*\/[\w.-]+)\.(jpe?g|png|webp)$/i;
const TYPES: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" };

function b64(u: Uint8Array) { let s = ""; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); }
async function fetchImg(url: string) {
  const r = await fetch(url); if (!r.ok) return null;
  const u = new Uint8Array(await r.arrayBuffer()); if (u.length > 5_000_000) return null;
  const ext = url.split(".").pop()!.toLowerCase();
  return { type: "image", source: { type: "base64", media_type: TYPES[ext] ?? "image/jpeg", data: b64(u) } };
}
async function candImg(src: string) {
  if (src.startsWith("repo:")) return fetchImg(REPO + encodeURIComponent(src.slice(5)));
  const p = src.slice(6).split("/").map(encodeURIComponent).join("/");
  return (await fetchImg(STORE + "t/" + p)) ?? (await fetchImg(STORE + p));   // 長辺640pxの写しがあればそちら
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });
  if (req.method !== "POST") return json(req, { error: "method" }, 405);
  // スタッフだけ
  const jwt = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const sb = createClient(SB_URL, Deno.env.get("SUPABASE_ANON_KEY") ?? "");
  const { data: { user } } = await sb.auth.getUser(jwt);
  if (user?.email !== STAFF) return json(req, { error: "forbidden" }, 403);

  let body: { q?: string; c?: { s: string; l: string }[] };
  try { body = await req.json(); } catch { return json(req, { error: "body" }, 400); }
  const q = body.q ?? "", c = Array.isArray(body.c) ? body.c : [];
  if (!/^[A-Za-z0-9+/=]+$/.test(q) || q.length > 2_000_000) return json(req, { error: "query" }, 400);
  if (!c.length || c.length > 6 || !c.every(x => typeof x?.s === "string" && SRC.test(x.s) && !x.s.includes("..") && typeof x.l === "string" && x.l.length <= 80))
    return json(req, { error: "candidates" }, 400);

  const imgs = await Promise.all(c.map(x => candImg(x.s).catch(() => null)));
  const content: unknown[] = [{ type: "text", text: "1枚目（店で撮った写真）" }, { type: "image", source: { type: "base64", media_type: "image/jpeg", data: q } }];
  const map: number[] = [];   // AIに見せた番号 → 元の候補の位置
  imgs.forEach((im, k) => { if (!im) return; map.push(k); content.push({ type: "text", text: `候補${map.length}：${c[k].l}` }, im); });
  if (!map.length) return json(req, { error: "no candidates" }, 502);
  content.push({ type: "text", text: PROMPT });

  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": Deno.env.get("ANTHROPIC_API_KEY") ?? "", "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: MODEL, max_tokens: 2048, messages: [{ role: "user", content }] }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) return json(req, { error: "ai", status: r.status }, 502);
  const txt = (j.content ?? []).filter((x: { type: string }) => x.type === "text").map((x: { text: string }) => x.text).join("");
  let pick = -1, conf = "low";
  try { const o = JSON.parse(txt.match(/\{[^{}]*"pick"[^{}]*\}/)![0]); pick = Number(o.pick); conf = ["high", "mid", "low"].includes(o.conf) ? o.conf : "low"; } catch { /* 読めない回答 */ }
  if (!(pick >= 0 && pick <= map.length)) return json(req, { error: "parse" }, 502);
  return json(req, { pick: pick === 0 ? -1 : map[pick - 1], conf, model: MODEL });   // pick: 元の候補の位置（0始まり）、-1 は該当なし
});
