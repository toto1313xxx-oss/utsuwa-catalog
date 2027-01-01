// 器カタログ — 買値・売値・在庫カタログ
const CFG = window.APP_CONFIG || {};
const MOCK = !CFG.supabaseUrl;  // 接続先が未設定のときだけお試しモード（本番では ?mock を無効化）
const $app = document.getElementById('app');

/* ---------- helpers ---------- */
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const yen = n => (n == null ? '—' : '¥' + Number(n).toLocaleString('ja-JP'));
const ICON = {
  search:'<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>',
  back:'<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>',
  edit:'<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16v4z"/></svg>',
  plus:'<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  cam:'<svg viewBox="0 0 24 24"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>',
  refresh:'<svg viewBox="0 0 24 24"><path d="M20 11a8 8 0 1 0-2.3 5.7M20 5v6h-6"/></svg>',
  camsearch:'<svg viewBox="0 0 24 24"><path d="M3 8h3l2-3h5l2 3h3v4"/><path d="M3 8v11h9"/><circle cx="10" cy="13" r="3"/><circle cx="17.5" cy="17.5" r="3"/><path d="M20 20l2 2"/></svg>',
  toc:'<svg viewBox="0 0 24 24"><path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z"/><path d="M5 17a3 3 0 0 1 3-3h11M9 8h6"/></svg>',
  sort:'<svg viewBox="0 0 24 24"><path d="M7 4v16M3 16l4 4 4-4M17 20V4M13 8l4-4 4 4"/></svg>',
  home:'<svg viewBox="0 0 24 24"><path d="M4 11l8-7 8 7v9h-5.5v-6h-5v6H4z"/></svg>',
  shelf:'<svg viewBox="0 0 24 24"><rect x="4" y="4" width="7" height="7" rx="1"/><rect x="13" y="4" width="7" height="7" rx="1"/><rect x="4" y="13" width="7" height="7" rx="1"/><rect x="13" y="13" width="7" height="7" rx="1"/></svg>',
  next:'<svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg>',
  help:'<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.6 2.2c-.7.4-1.1.9-1.1 1.8M12 16.6v.1"/></svg>',
  menu:'<svg viewBox="0 0 24 24"><path d="M5 7h14M5 12h14M5 17h14"/></svg>',
};
// 開いているシート・目次などを閉じる（端末の「戻る」で画面だけ変わって残るのを防ぐ）
function closeOverlays(){ document.querySelectorAll('.sheet-wrap,.toc').forEach(e=>e._close?e._close():e.remove()); document.body.style.overflow=''; }
function ask(msg, okLabel='削除する', danger=true){
  return new Promise(res=>{
    const el=document.createElement('div'); el.className='sheet-wrap';
    el.innerHTML=`<div class="sheet"><p class="askmsg"></p><button class="btn ${danger?'dangerfill':''}" data-a="ok"></button><button class="btn ghost" data-a="no">やめる</button></div>`;
    el.querySelector('.askmsg').textContent=msg; el.querySelector('[data-a=ok]').textContent=okLabel;
    document.body.appendChild(el); el._close=()=>{ el.remove(); res(false); };
    el.onclick=e=>{ const a=e.target.dataset?.a; if(e.target===el||a){ el.remove(); res(a==='ok'); } };
  });
}
function toast(msg){ const t=document.getElementById('toast'); t.textContent=msg; t.classList.add('show'); clearTimeout(t._h); t._h=setTimeout(()=>t.classList.remove('show'),msg.length>16?3600:2200); }
function photoUrl(p){
  if(!p) return '';
  if(/^https:\/\/[^\s"'<>()\\]+$/.test(p)) return p;   // 引用符・括弧・空白を含むURLは使わない
  if(MOCK && /^data:image\/[a-z]+;base64,[\w+/=]+$/.test(p)) return p;   // お試し版で撮った写真
  if(/^[\w.-]+\.(jpe?g|png|webp)$/i.test(p) && !p.includes('/')) return 'photos/' + encodeURIComponent(p);
  if(!MOCK && CFG.supabaseUrl) return CFG.supabaseUrl + '/storage/v1/object/public/photos/' + p.split('/').map(encodeURIComponent).join('/');
  return '';
}
const bg = p => { const u=photoUrl(p).replace(/["'()<>\s\\]/g, c=>'%'+c.charCodeAt(0).toString(16).padStart(2,'0')); return u ? `style="background-image:url('${u}')"` : ''; };

/* ---------- 一覧用の小さい写真 ---------- */
// 追加した写真（Supabase保管）は t/ に長辺640pxの写しを置き、一覧・目次・写真検索ではそちらを使う。
// 写しが無い写真は、最初に表示した端末が作って保存する。元の写真は変えない
const isStored = p => !MOCK && !!p && !/^https:/.test(p) && photoUrl(p).startsWith(CFG.supabaseUrl);
const small = new Map();      // 写真 → 表示に使うURL（確定分）
const smallP = new Map();     // 写真 → 確認中のPromise
let thQ = Promise.resolve();  // 写しを作る処理は1枚ずつ
const loads = u => new Promise(r=>{ const i=new Image(); i.onload=()=>r(true); i.onerror=()=>r(false); i.src=u; });
function smallUrl(p){
  if(!isStored(p)) return Promise.resolve(photoUrl(p));
  if(small.has(p)) return Promise.resolve(small.get(p));
  if(!smallP.has(p)) smallP.set(p,(async()=>{
    const u=photoUrl('t/'+p);
    if(await loads(u)){ small.set(p,u); return u; }
    const job=thQ.then(async()=>{ const r=await fetch(photoUrl(p)); if(!r.ok) throw new Error('photo '+r.status);
      const b=await r.blob(), t=await shrink(b,640,0.75); if(!t||t===b) throw new Error('resize');
      small.set(p,URL.createObjectURL(t)); api.putThumb(p,t).catch(()=>{}); return small.get(p); });
    thQ=job.catch(()=>{});
    try{ return await job; }catch(e){ return photoUrl(p); }   // 作れない時は元の写真を出す（次回また試す）
    finally{ smallP.delete(p); }
  })());
  return smallP.get(p);
}
const cssUrl = u => `url('${u.replace(/["'()<>\s\\]/g, c=>'%'+c.charCodeAt(0).toString(16).padStart(2,'0'))}')`;
const bgS = p => p?.blob ? `style="background-image:${cssUrl(p.url)}"` : !isStored(p) ? bg(p) : small.has(p) ? `style="background-image:${cssUrl(small.get(p))}"` : `data-th="${esc(p)}"`;
const thIO = new IntersectionObserver(es=>es.forEach(async e=>{ if(!e.isIntersecting) return; thIO.unobserve(e.target); const p=e.target.dataset.th, u=await smallUrl(p); if(u) e.target.style.backgroundImage=cssUrl(u); }),{ rootMargin:'500px' });   // 画面に近づいた写真だけ読む
new MutationObserver(ms=>{ for(const m of ms) for(const n of m.addedNodes) if(n.nodeType===1){ if(n.dataset.th) thIO.observe(n); n.querySelectorAll('[data-th]').forEach(x=>thIO.observe(x)); } }).observe(document.body,{ childList:true, subtree:true });

/* ---------- data layer ---------- */
const state = { brands:[], series:[], items:[], brand:null, q:'', cat:'', onlyStock:false, onlyZero:false, onlyCheck:false, onlyDup:false, onlyNoPhoto:false, dups:new Set(), sort:'kana', kind:'', color:'', loaded:false };
let api;

function mockApi(){
  let db;
  const key='tw_mock_db4'; try{ ['tw_mock_db','tw_mock_db2','tw_mock_db3'].forEach(k=>localStorage.removeItem(k)); }catch(e){}   // 見本データを作り直したら番号を上げる
  return {
    async session(){ return true; },
    async login(){ return true; },
    async logout(){},
    async load(){
      if(!db){ try{ db=JSON.parse(localStorage.getItem(key)); }catch(e){} }
      if(!db){ db = await (await fetch('mock.json')).json(); db.items.forEach(i=>{ if(i.age!=null){ i.created_at=new Date(Date.now()-i.age*864e5).toISOString(); delete i.age; } }); const at=({ago,...l})=>({ ...l, created_at:new Date(Date.now()-ago*6e4).toISOString() }); db.log=(db.log||[]).map(at); db.plog=(db.plog||[]).map(at); }   // 見本の記録は「何分前」で持つ
      return structuredClone(db);
    },
    _save(){ try{ localStorage.setItem(key, JSON.stringify(db)); }catch(e){} },
    async adjust(id, d){ const it=db.items.find(i=>i.id===id); it.stock=Math.max(0,(it.stock||0)+d); db.log.unshift({item_id:id,delta:d,stock_after:it.stock,created_at:new Date().toISOString()}); this._save(); return it.stock; },
    async recent(since){ return db.log.filter(l=>l.created_at>=since).map(l=>({...l})); },
    async pricesSince(t){ return (db.plog||[]).filter(l=>l.created_at>=t).sort((a,b)=>a.created_at<b.created_at?1:-1); },
    async prices(id){ return (db.plog||[]).filter(l=>l.item_id===id); },
    async log(id){ return db.log.filter(l=>l.item_id===id).slice(0,30); },
    async saveItem(it){ const x=db.items.find(i=>i.id===it.id); if(x){ if(x.buy!==it.buy||x.sell!==it.sell) (db.plog??=[]).unshift({ item_id:x.id, buy_from:x.buy, buy_to:it.buy, sell_from:x.sell, sell_to:it.sell, created_at:new Date().toISOString() }); Object.assign(x, it); } else db.items.push(it={ ...it, created_at:new Date().toISOString() }); this._save(); return it; },
    async setStock(){},
    async setWish(id,on){ const it=db.items.find(i=>i.id===id), info={ ...it.info }; if(on) info.wish=new Date().toISOString(); else delete info.wish; it.info=info; this._save(); return structuredClone(info); },
    async exportAll(){ return { brands:db.brands, series:db.series, items:db.items, stock_log:db.log, price_log:db.plog||[], app_settings:[] }; },
    async deleteItem(id){ db.items=db.items.filter(i=>i.id!==id); this._save(); },
    async saveSeries(s){ const x=db.series.find(y=>y.id===s.id); if(x) Object.assign(x, s); else db.series.push(s); this._save(); return s; },
    async deleteSeries(id){ db.series=db.series.filter(s=>s.id!==id); db.items=db.items.filter(i=>i.series_id!==id); this._save(); },
    async saveBrand(b){ b.id=Date.now(); db.brands.push(b); this._save(); return b; },
    async nextCode(brandId){ const b=db.brands.find(x=>x.id===brandId); const sids=db.series.filter(s=>s.brand_id===brandId).map(s=>s.id);
      const n=Math.max(0,...db.items.filter(i=>sids.includes(i.series_id)).map(i=>parseInt(String(i.code).split('-').pop())||0)); return `${b.code}-${String(n+1).padStart(3,'0')}`; },
    async settings(){ try{ return JSON.parse(localStorage.getItem('tw_settings')||'{}'); }catch(e){ return {}; } },
    async setSetting(k,v){ const o=await this.settings(); o[k]=v; localStorage.setItem('tw_settings',JSON.stringify(o)); },
    async upload(ph){ return new Promise(r=>{ const fr=new FileReader(); fr.onload=()=>r(fr.result); fr.readAsDataURL(ph.blob); }); },
    aiPick: null,   // お試し版ではAI判定を使わない
  };
}

async function supaApi(){
  if(!window.supabase){ await new Promise((ok,ng)=>{ const sc=document.createElement('script'); sc.src='vendor/supabase-2.49.4.js'; sc.onload=ok; sc.onerror=()=>ng(new Error('ライブラリを読み込めません')); document.head.appendChild(sc); }); }
  const { createClient } = window.supabase;
  const sb = createClient(CFG.supabaseUrl, CFG.supabaseKey, { auth:{ persistSession:true, autoRefreshToken:true } });
  const chk = ({data,error}) => { if(error) throw error; return data; };
  // サーバーは1回に最大1000件しか返さないので、最後まで続けて読む
  const pend = new Map();   // 反映されたか分からない在庫の±（品目と向き → 印）。読み直して今の数が分かったら捨てる
  const sendOnce = async (fn,args) => { for(let n=1;;n++){   // 印付きの在庫の変更を送る。返事が無ければ、同じ印で2回まで送り直す
    const r=await Promise.race([sb.rpc(fn,args), new Promise(ok=>setTimeout(()=>ok({ error:new Error('network timeout') }),8000))]).catch(error=>({ error }));
    if(!r.error) return r.data;
    if(r.error.code || n>2) throw r.error;   // code があるのは、通信ではなくサーバーが断った時
    await new Promise(ok=>setTimeout(ok,600*n)); } };
  const allRows = async (t,...keys) => { const out=[]; for(;;){ let q=sb.from(t).select('*'); keys.forEach(k=>q=q.order(k)); const r=chk(await q.range(out.length,out.length+999)); out.push(...r); if(r.length<1000) return out; } };
  return {
    sb,
    async session(){ const { data } = await sb.auth.getSession(); return !!data.session; },
    async login(pass){ const { error } = await sb.auth.signInWithPassword({ email: CFG.staffEmail, password: pass }); if(error) throw error; },
    async logout(){ await sb.auth.signOut({ scope:'local' }); },   // 既定(global)だと共通アカウントの全端末がログアウトされる
    async load(){
      const old=[...pend];
      const [brands,series,items] = await Promise.all(['brands','series','items'].map(t=>allRows(t,'sort','id')));
      old.forEach(([k,v])=>{ if(pend.get(k)===v) pend.delete(k); });
      return { brands, series, items };
    },
    async adjust(id,d){   // 1回押すごとに印を付けて送る。通信が切れて送り直しても、同じ印は1度しか数えない
      const k=id+':'+d, key=pend.get(k)||crypto.randomUUID(); pend.set(k,key);
      try{ const v=await sendOnce('adjust_stock_once',{ p_item:id, p_delta:d, p_key:key }); pend.delete(k); return v; }
      catch(e){ if(e.code) pend.delete(k); throw e; } },   // 通信の失敗なら印は残す。次に同じボタンを押した時に使う
    async recent(since){ const out=[]; for(;;){ const r=chk(await sb.from('stock_log').select('id,item_id,delta,stock_after,created_at').gte('created_at',since).order('created_at',{ascending:false}).order('id',{ascending:false}).range(out.length,out.length+999)); out.push(...r); if(r.length<1000) return out; } },
    async pricesSince(t){ const {data,error}=await sb.from('price_log').select('*').gte('created_at',t).order('created_at',{ascending:false}).limit(1000); if(error){ if(['42P01','PGRST205'].includes(error.code)) return null; throw error; } return data; },
    async prices(id){ const {data,error}=await sb.from('price_log').select('*').eq('item_id',id).order('created_at',{ascending:false}).limit(100); if(error){ if(['42P01','PGRST205'].includes(error.code)) return null; throw error; } return data; },   // 表がまだない時は null
    async log(id){ return chk(await sb.from('stock_log').select('*').eq('item_id',id).order('created_at',{ascending:false}).order('id',{ascending:false}).limit(1000)); },
    async saveItem(it, base){
      const mk = it => { const row = { code:it.code, series_id:it.series_id, category:it.category, spec:it.spec, buy:it.buy, sell:it.sell, photos:it.photos, memo:it.memo, needs_check:it.needs_check, color:it.color||'', color_est:!!it.color_est, sort:it.sort ?? 0 };
        if(hasItemInfo()) row.info = it.info || {};
        return row; };
      if(!base) return chk(await sb.from('items').upsert({ ...mk(it), id:it.id, stock:it.stock }).select().single());   // idは端末で決める：押し直しても二重登録にならない
      const row = changed(mk(it), mk(base));   // 変えた欄だけ送る（他の端末の変更を古い値で上書きしない）。在庫は setStock で扱う
      if(!Object.keys(row).length) return it;
      if(row.info){ const cur=iInfo(chk(await sb.from('items').select('info').eq('id',it.id).single())).wish, info={ ...row.info }; if(cur) info.wish=cur; else delete info.wish; row.info=info; }   // 入荷希望は品目ページで付け外しする。編集中に変わっていても、今の状態を残す
      return chk(await sb.from('items').update(row).eq('id',it.id).select().single());
    },
    async setStock(id, from, to, key){   // 編集画面からの在庫変更。確認と更新はDBの中で一度に行い、他の端末で変わっていたら止める
      try{ return await sendOnce('set_stock_checked',{ p_item:id, p_from:from, p_to:to, p_key:key }); }
      catch(e){ throw e.message==='stock changed' ? stockConflict(e.details?+e.details:null) : e; }
    },
    async setWish(id,on){ const info={ ...iInfo(chk(await sb.from('items').select('info').eq('id',id).single())) }; if(on) info.wish=new Date().toISOString(); else delete info.wish; return chk(await sb.from('items').update({ info }).eq('id',id).select('info').single()).info; },
    async deleteItem(id){ chk(await sb.from('items').delete().eq('id',id)); },
    async saveSeries(s, base){
      const mk = s => { const row = { brand_id:s.brand_id, name:s.name, memo:s.memo, hero_photo:s.hero_photo, sort:s.sort ?? 0 };
        if(hasDesc()) row.description = s.description || '';
        if(hasInfo()) row.info = s.info || {};   // 説明文の列がある時だけ送る（未移行のDBでも保存が失敗しない）
        return row; };
      if(!base) return chk(await sb.from('series').upsert({ ...mk(s), id:s.id }).select().single());
      const row = changed(mk(s), mk(base));
      if(!Object.keys(row).length) return s;
      return chk(await sb.from('series').update(row).eq('id',s.id).select().single());
    },
    async deleteSeries(id){ chk(await sb.from('series').delete().eq('id',id)); },
    async saveBrand(b){ return chk(await sb.from('brands').insert({ name:b.name, code:b.code, sort:b.sort||0 }).select().single()); },
    async nextCode(brandId){ return chk(await sb.rpc('next_item_code',{ p_brand: brandId })); },
    async settings(){ const { data, error } = await sb.from('app_settings').select('key,value'); if(error) return {}; return Object.fromEntries((data||[]).map(r=>[r.key,r.value])); },   // 表が無いDBでは空
    async setSetting(k,v){ chk(await sb.from('app_settings').upsert({ key:k, value:v })); },
    async exportAll(){
      const [brands,series,items,stock_log,price_log,app_settings] = await Promise.all([allRows('brands','id'),allRows('series','id'),allRows('items','id'),allRows('stock_log','id'),allRows('price_log','id'),allRows('app_settings','key')]);
      return { brands, series, items, stock_log, price_log, app_settings };
    },
    async restore(d, ids){   // 控えにあって今は無い品目だけを足す。今ある品目には触れない。途中で切れても、もう一度押せば続きから戻る
      const now=await this.load(), put=async(t,rows)=>{ for(let k=0;k<rows.length;k+=200) chk(await sb.from(t).upsert(rows.slice(k,k+200),{ onConflict:'id', ignoreDuplicates:true })); };
      const S=new Map(d.series.map(s=>[s.id,s])), B=new Map(d.brands.map(b=>[b.id,b])), codes=new Set(now.items.map(i=>i.code)), have=new Set(now.items.map(i=>i.id));
      const bMap=new Map(now.brands.map(b=>[b.id,b.id])), sMap=new Map(now.series.map(s=>[s.id,s.id])), nb=[], ns=[], ni=[], skip=[];
      for(const i of d.items){ if(!ids.has(i.id)||have.has(i.id)) continue;
        const s=S.get(i.series_id), b=B.get(s?.brand_id); if(!s||!b||codes.has(i.code)){ skip.push(i.code); continue; }   // 同じ番号が別の品で使われている
        if(!bMap.has(b.id)){ const x=now.brands.find(y=>y.name===b.name||y.code===b.code); bMap.set(b.id,x?x.id:b.id); if(!x) nb.push(b); }
        if(!sMap.has(s.id)){ const bid=bMap.get(b.id), x=now.series.find(y=>y.brand_id===bid&&y.name===s.name); sMap.set(s.id,x?x.id:s.id); if(!x) ns.push({ ...s, brand_id:bid }); }   // 同じ名前で作り直してあれば、そこへ入れる
        ni.push({ ...i, series_id:sMap.get(s.id) }); }
      await put('brands',nb); await put('series',ns); await put('items',ni);
      const all=new Set([...ni.map(i=>i.id),...[...ids].filter(x=>have.has(x))]); await put('stock_log',d.stock_log.filter(l=>all.has(l.item_id)));
      return { n:ni.length, skip };
    },
    async upload(ph){   // ph = { blob, path }。押し直しても同じ名前で送るので、二重に保管されない
      ph.path ||= `${new Date().toISOString().slice(0,7)}/${crypto.randomUUID()}.jpg`;
      if(ph.done) return ph.path;
      const { error } = await sb.storage.from('photos').upload(ph.path, ph.blob, { contentType:'image/jpeg', upsert:false, cacheControl:YEAR });
      if(error && !/exists|duplicate/i.test(error.message||'')) throw error;
      ph.done = true;
      const t = await shrink(ph.blob,640,0.75);
      if(t && t!==ph.blob){ small.set(ph.path,URL.createObjectURL(t)); this.putThumb(ph.path,t).catch(()=>{}); }   // 失敗しても、次に表示した時に作り直す
      return ph.path;
    },
    async unusedPhotos(){   // 保管中で、どの品目・シリーズにも使われていない写真。登録途中かもしれないので3時間以内のものは除く
      const ls = async dir => { const out=[]; for(;;){ const r=chk(await sb.storage.from('photos').list(dir,{ limit:1000, offset:out.length, sortBy:{ column:'name', order:'asc' } })); out.push(...r); if(r.length<1000) return out; } };
      const files=[];
      for(const d of (await ls('')).filter(x=>!x.id && x.name!=='t')) for(const f of (await ls(d.name)).filter(x=>x.id)) files.push({ path:d.name+'/'+f.name, at:f.created_at, size:f.metadata?.size||0 });
      const [items,series]=await Promise.all([allRows('items','id'),allRows('series','id')]);   // 一覧を取った後に、最新の使用状況を見る
      const used=new Set([...items.flatMap(i=>i.photos||[]),...series.map(x=>x.hero_photo)]);
      return files.filter(f=>!used.has(f.path) && Date.now()-new Date(f.at)>3*36e5);
    },
    async removePhotos(paths){   // 消す直前にもう一度、使われていないことを確かめる
      const ok=new Set((await this.unusedPhotos()).map(f=>f.path)), go=paths.filter(p=>ok.has(p)); let n=0;
      for(let k=0;k<go.length;k+=100){ const part=go.slice(k,k+100); const r=chk(await sb.storage.from('photos').remove(part.flatMap(p=>[p,'t/'+p]))); n+=r.filter(x=>part.includes(x.name)).length; }
      return n;
    },
    async aiPick(q, c){ const { data, error } = await Promise.race([ sb.functions.invoke('photo-ai', { body:{ q, c } }), new Promise((_,ng)=>setTimeout(()=>ng(new Error('timeout')),30000)) ]); if(error) throw error; return data; },   // 写真で探す：AIで候補を選び直す
    async putThumb(p, blob){ await sb.storage.from('photos').upload('t/'+p, blob, { contentType:'image/jpeg', upsert:false, cacheControl:YEAR }); },   // すでにあれば何もしない
  };
}
const YEAR='31536000';   // 写真は名前が変わらない限り中身も変わらないので、端末に長く残して通信を減らす

// 写真を長辺maxのJPEGに縮小
async function shrink(file, max, quality){
  try{
    const bmp = await createImageBitmap(file, { imageOrientation:'from-image' });
    const s = Math.min(1, max/Math.max(bmp.width,bmp.height));
    const c = document.createElement('canvas'); c.width=Math.round(bmp.width*s); c.height=Math.round(bmp.height*s);
    const g=c.getContext('2d'); g.imageSmoothingQuality='high'; g.drawImage(bmp,0,0,c.width,c.height);
    return await new Promise(r=>c.toBlob(r,'image/jpeg',quality));
  }catch(e){ return file; }
}

const changed = (now, old) => Object.fromEntries(Object.entries(now).filter(([k,v])=>JSON.stringify(v)!==JSON.stringify(old[k])));
const stockConflict = cur => Object.assign(new Error(`他の端末で在庫が${cur==null?'「未」':cur}に変わっています。在庫を確かめて、もう一度保存してください`),{ stockNow:cur });
const errMsg = e => { const m=String(e?.message||e||'');
  if(e?.code==='23505') return /code/.test(m) ? '同じ管理番号（または頭文字）がすでにあります' : '同じ名前がすでにあります';
  return /fetch|network|load failed/i.test(m) ? '通信できませんでした。電波を確かめてもう一度押してください' : m; };
// 保存・削除が済んだ後の読み直し。読み直しだけ失敗した時は手元の表示を直し、「保存できなかった」とは言わない
async function refreshAfter(apply){ try{ await reload(); }catch(e){ apply(); } }
const putLocal = (list, row) => { const k=list.findIndex(x=>x.id===row.id); if(k<0) list.push(row); else list[k]={ ...list[k], ...row }; };

let stockRev=0;   // 在庫の±を押すたびに進む。読み直しの途中で±があったら、古い数を読んだかもしれないので読み直す
async function reload(){
  let d; for(let k=0;k<4;k++){ const r=stockRev; d=await api.load(); if(r===stockRev) break; }
  Object.assign(state, { brands:d.brands, series:d.series, items:d.items, loaded:true });
  try{ state.settings = await api.settings(); }catch(e){ state.settings = {}; }
  if(state.brand===null || (state.brand!==0 && !state.brands.find(b=>b.id===state.brand))) state.brand = 0;
}

/* ---------- derived ---------- */
const seriesById = id => state.series.find(s=>s.id===id);
const brandById = id => state.brands.find(b=>b.id===id);
const itemsOf = sid => state.items.filter(i=>i.series_id===sid).sort((a,b)=>(a.sort-b.sort)||String(a.code).localeCompare(b.code));
const itemTitle = it => [it.category||'品目未入力', it.spec].filter(Boolean).join('　');
// 未入力のまま保存できる欄。シリーズが分からない品目は「未分類」シリーズに置く
const UNSORTED='未分類', UNSORTED_CODE='ZZ';
const NONAME='名称未入力';
const named = x => x && x.name!==UNSORTED && !x.name.startsWith(NONAME) ? x.name : '';   // 出品文・相場検索に「未分類」「名称未入力」を出さない
const missingOf = it => { const s=seriesById(it.series_id); return [(!s||!named(s))&&'シリーズ', !it.category&&'品目', it.buy==null&&'買値', it.sell==null&&'売値', it.stock==null&&'在庫'].filter(Boolean); };
// 要確認の理由：空欄（自動）と、人が書いたメモ。同じ内容なら1つだけ出す
const checkOf = it => { const m=missingOf(it), memo=(it.needs_check||'').trim(); return [...new Set([m.length?`${m.join('・')}が空欄`:'', memo])].filter(Boolean).join('／'); };
const margin = it => it.buy==null||it.sell==null ? null : it.sell-it.buy;
const rateOf = it => { const m=margin(it); return m!=null && it.sell ? `${Math.round(m/it.sell*100)}%` : '—'; };   // 粗利率＝（売値−買値）÷売値
const heroOf = s => s.hero_photo || itemsOf(s.id).find(i=>i.photos?.length)?.photos[0] || '';

/* ---------- router ---------- */
const go = h => { location.hash = h; };
if('scrollRestoration' in history) history.scrollRestoration='manual';
let guard=null;   // 編集中のフォーム { hash, dirty() }。保存せずに離れようとした時に確認する
let asking=false;
let draft=null;   // 品目の入力途中でシリーズを作りに行く間、入力と写真を預かる
window.addEventListener('hashchange', async ()=>{
  if(!guard || location.hash===guard.hash) { if(!guard){ closeOverlays(); render(); } return; }
  if(!guard.dirty()){ guard=null; closeOverlays(); return render(); }
  history.pushState(null,'',guard.hash);   // 画面はそのまま、URLを編集画面に戻してから聞く
  if(asking) return;
  asking=true; const ok=await ask('変更が保存されていません。破棄して移動しますか？','破棄して移動'); asking=false;
  if(ok){ guard=null; history.back(); }
});
function route(){ const p = location.hash.replace(/^#\/?/,'').split('/'); return p; }
const depthOf = h => /^#\/?edit\//.test(h) ? 4 : /^#\/?i\//.test(h) ? 3 : /^#\/?s\//.test(h) ? 2 : /^#\/?c(\/|$)/.test(h) ? 1 : /^#\/?l$/.test(h) ? .5 : 0;   // #/ ホーム、#/l 一覧
const leaveEdit = h => { if(editFrom===h) history.back(); else location.replace(h); };   // 保存後に元の画面へ。同じ画面を履歴に2つ並べない
const keyOf = h => depthOf(h) ? h : '#/';
const scrollPos = new Map(); let shown=null, viaHome='', viaTo='/', editFrom='';   // 画面ごとの表示位置。奥の画面から戻った時だけ元の位置に戻す

function render(){
  if(!state.loaded) return;
  const [a,b,c] = route(), key=keyOf(location.hash), y=window.scrollY;
  if(shown!==null) scrollPos.set(shown, y);
  const back = shown===key || (shown!==null && depthOf(key)<depthOf(shown));
  if(a==='i'){ if(shown==='#/'||shown==='#/l'){ viaHome=b; viaTo=shown.slice(1); } } else if(a!=='edit') viaHome='';   // ホームから開いた品目は、ホームへ戻す
  if((key==='#/'||key==='#/l') && shown==='#/c'){ state.q=''; home.fo=false; home.f={}; }
  if((key==='#/' && shown==='#/l') || (key==='#/l' && shown==='#/')){ state.q=''; home.fo=false; home.f={}; }   // 端末の「戻る」でホームと一覧を行き来した時は、検索を閉じる
  if(a==='edit' && !/^#\/?edit\//.test(shown||'')) editFrom=shown||'';   // 編集を開いた元の画面
  shown=key; guard=null; if(a!=='edit') draft=null;
  if(a==='s' && b) viewSeries(b);
  else if(a==='i' && b) viewItem(b);
  else if(a==='edit' && b==='i') editItem(c);
  else if(a==='edit' && b==='s') editSeries(c);
  else if(a==='c') viewCatalog();
  else viewHome(a!=='l');
  const to = back ? (scrollPos.get(key)||0) : 0;
  window.scrollTo(0, to); bandCompact(); window.scrollTo(0, to);   // 見出しの縮小で高さが変わるので、縮めてから合わせ直す
}

/* ---------- 商品説明 ---------- */
// 列（description / info）が無いDBでも壊れないよう、存在を確かめてから使う
const hasCol = (rows, k) => MOCK || rows.some(x=>Object.prototype.hasOwnProperty.call(x,k));
const hasDesc = () => hasCol(state.series,'description');
const hasInfo = () => hasCol(state.series,'info');
const wishOf = it => iInfo(it).wish || '';   // 入荷希望に入れた日時。入れていなければ空
const hasItemInfo = () => hasCol(state.items,'info');
const sInfo = s => (s && s.info && typeof s.info==='object') ? s.info : {};
const bInfo = b => (b && b.info && typeof b.info==='object') ? b.info : {};
const iInfo = it => (it && it.info && typeof it.info==='object') ? it.info : {};
const CONDS = ['新品、未使用','未使用に近い','目立った傷や汚れなし','やや傷や汚れあり','傷や汚れあり','全体的に状態が悪い'];   // メルカリの「商品の状態」と同じ区分
const FLAWS = [['chip','欠け'],['crack','ヒビ'],['scratch','擦れ・スレ'],['gold','金彩の剥げ・薄れ'],['crazing','貫入'],['stain','シミ・汚れ'],['repair','修復跡'],['wear','使用感']];
const ACCS = [['tomobako','共箱'],['box','外箱（共箱以外）'],['paper','説明書・栞'],['none','付属品なし']];
const MARKS = ['裏印あり','裏印なし・不鮮明','未確認'];
const CAT_SYN = { 'カップ＆ソーサー':['カップ&ソーサー','C&S','ティーカップ'], 'プレート':['皿','お皿'], 'マグカップ':['マグ'], 'ボンボニエール':['小物入れ','蓋物'], 'シュガーポット':['シュガーボウル'], 'クリーマー':['ミルクピッチャー'], 'ポット':['ティーポット'], '蓋物':['小物入れ'], 'トレイ':['トレー'], 'ベース':['花瓶'], '花瓶':['フラワーベース'] };
function descBlock(s){   // シリーズ紹介＋データ表＋ブランド紹介（カタログ表示用）
  const b=brandById(s?.brand_id), si=sInfo(s), bi=bInfo(b); const sd=s?.description||'', bd=b?.intro||'';
  const rows=[['英語名',si.en],['柄コード',si.code],['素材',si.material||bi.material||''],['技法',si.technique],['デザイナー',si.designer],['製造',si.status],['バリエーション',variantsOf(s)],['注意',si.caution]].filter(r=>r[1]);
  if(!sd && !bd && !rows.length) return '';
  return `<section class="desc">${sd?`<p class="desc-s">${esc(sd)}</p>`:''}
    ${rows.length?`<dl class="desc-dl">${rows.map(([k,v])=>`<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>`:''}
    ${bd?`<details class="desc-b"><summary>${esc(b.title||b.name)}について</summary><p>${esc(bd)}</p>${bi.marks?`<p class="desc-m"><b>裏印の見分け方</b>　${esc(bi.marks)}</p>`:''}</details>`:''}
    ${Array.isArray(bi.guide)&&bi.guide.length?`<details class="desc-b"><summary>裏印で年代・産地を見る</summary><dl class="desc-dl guide">${bi.guide.map(g=>Array.isArray(g)?`<dt>${esc(g[0])}</dt><dd>${esc(g[1])}</dd>`:'').join('')}</dl><p class="desc-note">目安です。年代は他の特徴（形・柄番号・状態）と合わせて判断してください。</p></details>`:''}
    ${(si.src||[]).length?`<p class="desc-src">出典：${si.src.map((u,k)=>/^https:\/\//.test(u)?`<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${k+1}</a>`:'').join(' ')}</p>`:''}
  </section>`;
}
function variantsOf(s){   // 手元の品目データから、色違い・レースの種類を集める（事実ではなく在庫の実データ）
  if(!s) return ''; const v=new Set();
  for(const it of itemsOf(s.id)){ const [x]=splitVariant(it.spec); if(x) v.add(x); }
  return v.size>1 ? [...v].join('・') : '';
}
const MOUTH=/カップ|マグ|シュガー|タンブラー|ボウル|クリーマー|ポット|蓋物|ボンボニエール/;   // 器の口の径は「口径」と書く
const isMouth=it=>MOUTH.test(it?.category||'');
const hasSaucer=c=>/ソーサー|C&S/i.test(String(c||'').normalize('NFKC'));   // ソーサー付きの品だけ、ソーサーの直径を聞く
function sizeText(it){ const i=iInfo(it); const p=[]; if(i.dia) p.push(`${isMouth(it)?'口径':'直径'} 約${i.dia}cm`); if(i.w&&i.d) p.push(`幅 約${i.w}×奥行 約${i.d}cm`); if(i.h) p.push(`高さ 約${i.h}cm`); if(i.cap) p.push(`容量 約${i.cap}ml`); if(i.saucer) p.push(`ソーサー直径 約${i.saucer}cm`); return p.join(' ／ '); }
const synOf = it => { const u=iInfo(it).use||''; return (CAT_SYN[it.category]||[]).flatMap(x=>x!=='ティーカップ' ? [x] : u==='コーヒー用' ? ['コーヒーカップ'] : /兼用/.test(u) ? ['ティーカップ','コーヒーカップ'] : [x]); };   // コーヒー用のカップに「ティーカップ」と付けない
function keywordsOf(it){
  const s=seriesById(it.series_id), b=brandById(s?.brand_id), si=sInfo(s), bi=bInfo(b);
  const k=[named(b), bi.en, named(s), si.en, it.category, ...synOf(it), splitVariant(it.spec)[0], it.color&&it.color!=='-'?it.color:'', '洋食器','アンティーク食器'===si.status?'':''].filter(Boolean);
  return [...new Set(k.map(x=>String(x).replace(/[\s　]+/g,'')))].filter(x=>x.length>1).map(x=>'#'+x).join(' ');
}
const BAD_CONDS=['やや傷や汚れあり','傷や汚れあり','全体的に状態が悪い'];
const flawMissing = L => BAD_CONDS.includes(L.cond) && !L.flaws.size && !L.flawNote?.trim();   // 傷ありなのに中身が書かれていない
function listingText(it, L){   // L = {cond, flaws:Set, flawNote, accs:Set, mark, note, en}
  const s=seriesById(it.series_id), b=brandById(s?.brand_id), si=sInfo(s);
  const out=[];
  const head=[]; if(s?.description) head.push(s.description); if(USE_NOTE[iInfo(it).use]) head.push(USE_NOTE[iInfo(it).use]); if(b?.intro) head.push(b.intro); if(head.length) out.push(head.join('\n\n'));
  const spec=[];
  if(named(b)) spec.push(`【ブランド】${b.title||b.name}`);   // 未入力の項目は行ごと出さない
  if(named(s)) spec.push(`【シリーズ】${OFFICIAL[s.name]||s.name}${si.en?`（${si.en}）`:''}`);
  if(it.category) spec.push(`【品目】${it.category}${iInfo(it).qty?` ${iInfo(it).qty}`:''}`); else if(iInfo(it).qty) spec.push(`【数量】${iInfo(it).qty}`);
  const sz=sizeText(it); if(sz) spec.push(`【サイズ】${sz}`); 
  const hasCm=/\d\s*cm/.test(it.spec||''); if(it.spec && it.spec!==iInfo(it).shape && !(sz&&hasCm)) spec.push(`【${hasCm?'サイズ・仕様':'仕様'}】${it.spec}`);   // 形と同じ言葉、入力済みの寸法は繰り返さない
  if(iInfo(it).shape) spec.push(`【形】${iInfo(it).shape}`);
  if(iInfo(it).use) spec.push(`【用途】${iInfo(it).use}`);
  const mat=si.material||bInfo(b).material; if(mat) spec.push(`【素材】${mat}`);
  spec.push(`【状態】${L.cond||'（未選択）'}`);
  const fl=FLAWS.filter(([k])=>L.flaws.has(k)).map(([,v])=>v);
  const fnote=L.flawNote?.trim()||'';
  spec.push(`【状態の詳細】${fl.length ? fl.join('、')+'あり'+(fnote?`（${fnote}）`:'') : fnote || (flawMissing(L)?'（気になる点が未入力）':'目立つ欠け・ヒビ・擦れは見当たりません')}`);
  if(L.mark) spec.push(`【裏印】${L.mark}`);
  const ac=ACCS.filter(([k])=>L.accs.has(k)).map(([,v])=>v);
  spec.push(`【付属品】${ac.length?ac.join('、'):'（未選択）'}`);
  out.push('━━━━━━━━━━', spec.join('\n'));
  if(L.note?.trim()) out.push(L.note.trim());
  if(state.settings?.footer?.trim()) out.push(state.settings.footer.trim());
  out.push(keywordsOf(it));
  return out.join('\n\n').replace(/\n{3,}/g,'\n\n');
}
function listingTitle(it){   // 例：ヘレンド アポニー・グリーン プレート 13.5cm（色・レースの種類はシリーズ名の直後）
  const s=seriesById(it.series_id), b=brandById(s?.brand_id); const [v,rest]=splitVariant(it.spec);
  const base = OFFICIAL[s?.name] || named(s);
  const sname = v ? (base ? `${base}${b?.code==='HE'?'・':' '}${v}` : v) : base;
  const mk=c=>[named(b), sname, c, rest, iInfo(it).qty].filter(Boolean).join(' ');
  let t=mk(it.category); if(t.length>40) t=mk(String(it.category||'').replace('カップ＆ソーサー','C&S'));   // 言葉の途中で切れないよう、超える時だけ縮める
  return t.slice(0,40); }   // メルカリの商品名は40文字まで
// 出品タイトルだけ、正規販売店での表記に合わせる（確認できたものだけ。カタログ上の名前は変えない）
const OFFICIAL={ 'フロレンティーンターコイズ':'フロレンティーン ターコイズ' };   // 出典: 高島屋オンラインストア WEDGWOOD
const VARIANT=/^(グリーン|ブルー|オレンジ|ピンク|レッド|ゴールド|プレイン|ハーフレース|フルレース|ダブルレース)(\s|$)/;
function splitVariant(spec){ const m=String(spec||'').match(VARIANT); return m ? [m[1], spec.slice(m[0].length).trim()] : ['', spec||'']; }
function marketLinks(it){
  const s=seriesById(it.series_id), b=brandById(s?.brand_id); const [v]=splitVariant(it.spec);
  const q=[named(b), OFFICIAL[s?.name]||named(s), v, it.category].filter(Boolean).join(' ');   // 寸法や数量まで入れると該当が減りすぎる
  return mercariLink(q,'メルカリ売り切れ相場');
}
const mercariLink=(q,label)=>`<a class="rt-q" href="https://jp.mercari.com/search?keyword=${encodeURIComponent(q)}&status=sold_out" target="_blank" rel="noopener noreferrer">${label}</a>`;
function seriesMarket(s){   // シリーズ画面：品目を絞らず、ブランド＋シリーズで売り切れを見る
  const b=brandById(s?.brand_id);
  if(!named(s)) return '';
  return `<div class="s-mkt">${mercariLink([named(b), OFFICIAL[s?.name]||s?.name].filter(Boolean).join(' '),'メルカリ売り切れ相場（シリーズ全体）')}</div>`;
}
async function copyText(t){
  try{ await navigator.clipboard.writeText(t); return true; }
  catch(e){ const ta=document.createElement('textarea'); ta.value=t; ta.setAttribute('readonly',''); ta.style.cssText='position:fixed;top:-1000px'; document.body.appendChild(ta); ta.select(); let ok=false; try{ ok=document.execCommand('copy'); }catch(_){} ta.remove(); return ok; }
}
function listingHtml(it){
  const hasBox=/共箱/.test(it.memo||'');
  return `<details class="listing" id="lst">
    <summary><h3>出品用の説明文</h3><span class="lst-sum">状態を選んで商品名・説明文をコピー</span></summary>
    <div class="lst-body">
    <div class="lst-row"><label for="lcond">商品の状態</label><select id="lcond"><option value="">選んでください</option>${CONDS.map(c=>`<option>${c}</option>`).join('')}</select></div>
    <div class="lst-sub">気になる点（あるものに印）</div>
    <div class="lst-checks" id="lflaws">${FLAWS.map(([k,v])=>`<label class="ck"><input type="checkbox" value="${k}"><span>${v}</span></label>`).join('')}</div>
    <div class="lst-row col"><label for="lfnote">気になる点の場所・程度（任意）</label><input id="lfnote" placeholder="例：ソーサー裏に小さな擦れ"></div>
    <div class="lst-row"><label for="lmark">裏印</label><select id="lmark"><option value="">選んでください</option>${MARKS.map(m=>`<option>${m}</option>`).join('')}</select></div>
    <div class="lst-sub">付属品</div>
    <div class="lst-checks" id="laccs">${ACCS.map(([k,v])=>`<label class="ck"><input type="checkbox" value="${k}" ${hasBox&&k==='tomobako'?'checked':''}><span>${v}</span></label>`).join('')}</div>
    <div class="lst-row col"><label for="lnote">補足（任意）</label><textarea id="lnote" rows="2" placeholder="例：2客セットです"></textarea></div>
    <div class="lst-prev"><div class="lst-t" id="ltitle"></div><pre id="lprev"></pre></div>
    <div class="lst-btns"><button type="button" class="btn ghost" id="lct">商品名をコピー</button><button type="button" class="btn" id="lcd" disabled>説明文をコピー</button></div>
    <p class="lst-help" id="lhelp"></p>
    <button type="button" class="btn ghost" id="lclr">入力を消す</button>
  </div>
  </details>`;
}
function bindListing(it){
  const $=id=>document.getElementById(id); if(!$('lst')) return;
  const L=()=>({ cond:$('lcond').value, mark:$('lmark').value, flawNote:$('lfnote').value, note:$('lnote').value,
    flaws:new Set([...$('lflaws').querySelectorAll('input:checked')].map(x=>x.value)), accs:new Set([...$('laccs').querySelectorAll('input:checked')].map(x=>x.value)) });
  // 入力は品目ごとに覚えておく（メルカリに切り替えて戻っても消えない）。別の個体に使い回さないよう2時間で消す
  const DK='tw_lst_'+it.id, blank=$('laccs').innerHTML;
  const put=d=>{ $('lcond').value=d.cond||''; $('lmark').value=d.mark||''; $('lfnote').value=d.flawNote||''; $('lnote').value=d.note||'';
    $('lflaws').querySelectorAll('input').forEach(x=>x.checked=(d.flaws||[]).includes(x.value)); if(d.accs) $('laccs').querySelectorAll('input').forEach(x=>x.checked=d.accs.includes(x.value)); };
  const keep=()=>{ const l=L(); try{ sessionStorage.setItem(DK, JSON.stringify({ ...l, flaws:[...l.flaws], accs:[...l.accs], open:$('lst').open, t:Date.now() })); }catch(e){} };
  try{ const d=JSON.parse(sessionStorage.getItem(DK)||'null'); if(d && Date.now()-d.t<72e5){ put(d); $('lst').open=!!d.open; } }catch(e){}
  $('lst').addEventListener('toggle',keep);
  $('lclr').onclick=()=>{ put({}); $('laccs').innerHTML=blank; upd(); keep(); };
  const ready=l=>!!(l.cond && l.mark && l.accs.size && !flawMissing(l));
  // 「付属品なし」は他と同時に選べない
  $('laccs').addEventListener('change',e=>{ if(e.target.value==='none'&&e.target.checked) $('laccs').querySelectorAll('input').forEach(x=>{ if(x.value!=='none') x.checked=false; }); else if(e.target.checked) $('laccs').querySelector('input[value=none]').checked=false; });
  const upd=()=>{ const l=L(); $('ltitle').textContent=listingTitle(it); $('lprev').textContent=listingText(it,l); const ok=ready(l); $('lcd').disabled=!ok; $('lhelp').hidden=ok;
    $('lhelp').textContent = flawMissing(l) ? `「${l.cond}」の時は、気になる点に印を付けるか、場所・程度を書いてください。` : '状態・裏印・付属品を選ぶとコピーできます。実物を確かめてから選んでください。'; };
  const onIn=()=>{ upd(); keep(); }; $('lst').addEventListener('input',onIn); $('lst').addEventListener('change',onIn); upd();
  const done=(b,ok,lab)=>{ b.textContent=ok?'コピーしました':'コピーできませんでした'; setTimeout(()=>b.textContent=lab,1600); };
  $('lct').onclick=async()=>done($('lct'),await copyText(listingTitle(it)),'商品名をコピー');
  $('lcd').onclick=async()=>{ if($('lcd').disabled) return; done($('lcd'),await copyText(listingText(it,L())),'説明文をコピー'); };
}
// カップの用途：メーカー公式の分類で確かめられたものだけ品目に入れてある（出典は docs/description-sources.md）
const USES=['紅茶用','コーヒー用','紅茶・コーヒー兼用','モーニング用'];
const USE_NOTE={ '紅茶用':'口が広く浅めの形で、紅茶の色や香りを楽しみやすいカップです。', 'コーヒー用':'コーヒー向けのカップです。', '紅茶・コーヒー兼用':'紅茶にもコーヒーにも使えるカップです。', 'モーニング用':'たっぷり入る、大きめのモーニングカップです。' };
function itemFacts(it){
  const i=iInfo(it); const sz=sizeText(it); const r=[['形',i.shape],['用途',i.use],['サイズ',sz],['数量',i.qty]].filter(x=>x[1]);
  return r.length?`<dl class="desc-dl facts">${r.map(([k,v])=>`<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>`:'';
}
const U=(u,inp)=>`<div class="u" data-u="${u}">${inp}</div>`;   // 単位を欄の右端に表示
function itemInfoFields(it){ const i=iInfo(it); const n=(k,ph)=>`<input name="i_${k}" inputmode="decimal" value="${esc(i[k]??'')}" placeholder="${ph}">`;
  return `<div class="three"><div class="field"><label id="dialab">${isMouth(it)?'口径':'直径'}</label>${U('cm',n('dia',isMouth(it)?'':'27'))}</div><div class="field"><label>高さ</label>${U('cm',n('h',''))}</div><div class="field"><label>容量</label>${U('ml',n('cap',''))}</div></div>
  <div class="three" id="saucer" ${hasSaucer(it.category)||i.saucer?'':'hidden'}><div class="field"><label>ソーサーの直径</label>${U('cm',n('saucer','15'))}</div></div>
  <div class="three"><div class="field"><label>幅</label>${U('cm',n('w',''))}</div><div class="field"><label>奥行</label>${U('cm',n('d',''))}</div><div class="field"><label>数量</label><input name="i_qty" value="${esc(i.qty||'')}" placeholder="ペア"></div></div>
  <div class="two"><div class="field"><label>形の名前</label><input name="i_shape" value="${esc(i.shape||'')}" placeholder="リー"></div><div class="field"><label>用途</label><select name="i_use"><option value="">—</option>${[...new Set([...USES,i.use].filter(Boolean))].map(x=>`<option ${i.use===x?'selected':''}>${esc(x)}</option>`).join('')}</select></div></div>`; }
// 全角・カンマ・単位は受け付け、1つの数字として読めないものは黙って直さず知らせる
function readNum(fd, name, label, int){
  const v=String(fd.get(name)||'').normalize('NFKC').replace(/[\s,¥]|約|円|cm|ml/gi,''); if(!v) return '';
  if(!(int?/^\d{1,9}$/:/^(\d+\.?\d*|\.\d+)$/).test(v)) throw Object.assign(new Error(`${label}は数字1つで入れてください（今の入力：${fd.get(name)}）`),{ field:name });
  return +v; }
const NUM_LABEL={dia:'口径・直径',h:'高さ',cap:'容量',w:'幅',d:'奥行',saucer:'ソーサーの直径'};
function readItemInfo(fd, base){ const o={...iInfo(base)};
  for(const k of ['dia','h','cap','w','d','saucer']){ const v=readNum(fd,'i_'+k,NUM_LABEL[k]); if(v==='') delete o[k]; else o[k]=v; }
  for(const k of ['qty','shape','use']){ const v=String(fd.get('i_'+k)||'').trim(); if(v) o[k]=v; else delete o[k]; }
  return o; }
const S_FIELDS=[['en','英語名','Florentine Turquoise'],['code','柄コード','W2714'],['material','素材','ボーンチャイナ'],['technique','技法','手描き'],['designer','デザイナー',''],['status','製造','現行品／製造終了'],['caution','注意','類似品に注意']];
function seriesInfoFields(s){ const i=sInfo(s);
  const f=([k,l,ph])=>`<div class="field"><label>${l}</label><input name="si_${k}" value="${esc(i[k]||'')}" placeholder="${ph}"${k==='code'?' autocapitalize="characters" spellcheck="false"':''}></div>`;
  const [en,...rest]=S_FIELDS; const pairs=[]; for(let k=0;k<rest.length;k+=2) pairs.push(`<div class="two">${f(rest[k])}${rest[k+1]?f(rest[k+1]):''}</div>`);
  return `<details class="opt" ${Object.keys(i).some(k=>k!=='src')?'open':''}><summary>シリーズのデータ（任意・確かなものだけ）</summary><div class="opt-b">${f(en)}${pairs.join('')}</div></details>`; }
function readSeriesInfo(fd, base){ const o={...sInfo(base)}; for(const k of S_FIELDS.map(f=>f[0])){ const v=String(fd.get('si_'+k)||'').trim(); if(v) o[k]=v; else delete o[k]; } return o; }
function settingsSheet(){   // 出品文の末尾に付ける店舗共通の定型文
  const el=document.createElement('div'); el.className='sheet-wrap';
  el.innerHTML=`<div class="sheet"><p class="askmsg">出品文の末尾に付ける定型文</p>
    <textarea id="stf" rows="7" class="stf" placeholder="例：中古品のため、細かな擦れ等はご了承ください。&#10;緩衝材で丁寧に梱包して発送します。"></textarea>
    <button class="btn" data-a="sv">保存</button><button class="btn ghost" data-a="x" style="border-color:transparent">閉じる</button></div>`;
  document.body.appendChild(el); el.querySelector('#stf').value=state.settings?.footer||'';
  el.onclick=async e=>{ const a=e.target.dataset?.a; if(!(e.target===el||a)) return;
    if(a==='sv'){ const v=el.querySelector('#stf').value; try{ await api.setSetting('footer',v); state.settings={...(state.settings||{}),footer:v}; toast('保存しました'); }catch(err){ toast('保存できませんでした：'+(err.message||err)); return; } }
    el.remove(); };
}

/* ---------- search helpers ---------- */
const norm = t => String(t??'').normalize('NFKC').toLowerCase().replace(/[\u3041-\u3096]/g, c=>String.fromCharCode(c.charCodeAt(0)+0x60)).replace(/[\s・･\-ー－]/g, m=>m===' '||m==='\u3000'?' ':'');
const KANA_ROWS=[['ア','アイウエオ'],['カ','カキクケコ'],['サ','サシスセソ'],['タ','タチツテト'],['ナ','ナニヌネノ'],['ハ','ハヒフヘホ'],['マ','マミムメモ'],['ヤ','ヤユヨ'],['ラ','ラリルレロ'],['ワ','ワヲン']];
const SMALL={'ァ':'ア','ィ':'イ','ゥ':'ウ','ェ':'エ','ォ':'オ','ッ':'ツ','ャ':'ヤ','ュ':'ユ','ョ':'ヨ','ヴ':'ウ'};
function kanaRow(name){
  let c = String(name||'').normalize('NFKC').charAt(0);
  c = c.replace(/[\u3041-\u3096]/, x=>String.fromCharCode(x.charCodeAt(0)+0x60));
  c = SMALL[c] || c.normalize('NFD').charAt(0);
  const r = KANA_ROWS.find(([,cs])=>cs.includes(c));
  return r ? r[0] : (/[a-z]/i.test(c) ? 'A-Z' : '他');
}
const ROW_ORDER=[...KANA_ROWS.map(r=>r[0]),'A-Z','他'];
const jaSort=(a,b)=>String(a).localeCompare(String(b),'ja');
const COLORS=[['白','#F4F0E6'],['青','#2D4F9C'],['水色','#5BBEC6'],['緑','#3F8A5A'],['赤','#A8283A'],['ピンク','#E79BB0'],['オレンジ','#E58A3A'],['黄','#E3C23A'],['金','#C9A24B'],['銀','#B8BCC4'],['紫','#7A4FA0'],['黒','#222222'],['ベージュ','#D9C3A0'],['グレー','#8E9196'],['茶','#8A5A3C']];
const colorHex = c => (COLORS.find(x=>x[0]===c)||[])[1]||'';
const dot = (c,est) => c ? `<i class="cdot ${est?'est':''}" style="background:${colorHex(c)}" title="${esc(c)}${est?'（写真から推定）':''}"></i>` : '';
const COLOR_WORDS=/^(グリーン|ブルー|オレンジ|レッド|ピンク|イエロー|ゴールド|ブラック|ホワイト|ペールブルー|シャンパン|ベージュ|グレー|パープル|水色|赤茶)$/;
function kindsOf(it){
  const t=String(it.spec||'').replace(/(約\s*)?h\s*(約\s*)?[\d.]+\s*cm/gi,' ').replace(/口径\s*[\d.]+\s*cm/g,' ').replace(/[\d.]+\s*[×x]\s*[\d.]+\s*cm/g,' ').replace(/[\d.]+\s*cm/g,' ').replace(/横/g,' ');
  const k=t.split(/\s+/).map(x=>x.trim()).filter(x=>x && !COLOR_WORDS.test(x) && !/^[\d.]+$/.test(x) && x!=='約');
  if(it.memo && /共箱/.test(it.memo)) k.push('共箱');
  return [...new Set(k)];
}
const inBrand = s => state.brand===0 || s.brand_id===state.brand;
function itemHay(it){ const s=seriesById(it.series_id), b=brandById(s?.brand_id), si=sInfo(s); return norm([s?.name,b?.name,bInfo(b).en,si.en,si.code,s?.description,it.category,it.spec,it.code,it.memo,it.color,iInfo(it).shape,iInfo(it).use,it.buy,it.sell].join(' ')); }
// 見分け：シリーズ・品目・仕様・色・メモがすべて同じ品目（文字だけでは区別できない）
function dupIds(items){ const g=new Map(); for(const i of items){ const k=JSON.stringify([i.series_id,i.category,i.spec,i.color,i.memo]); g.has(k)?g.get(k).push(i.id):g.set(k,[i.id]); } return new Set([...g.values()].filter(v=>v.length>1).flat()); }
const FLAGS=['onlyStock','onlyZero','onlyCheck','onlyNoPhoto','onlyDup'];
const anyFlag = () => FLAGS.some(k=>state[k]);
const clearFilters = () => { Object.assign(state,{ cat:'', color:'', kind:'' }); FLAGS.forEach(k=>state[k]=false); };
function matches(it){
  if(state.onlyZero && it.stock!==0) return false;
  if(state.onlyNoPhoto && it.photos?.length) return false;
  if(state.onlyDup && !state.dups.has(it.id)) return false;
  if(state.cat && it.category!==state.cat) return false;
  if(state.onlyStock && !(it.stock>0)) return false;
  if(state.onlyCheck && !checkOf(it)) return false;
  if(state.color && it.color!==state.color) return false;
  if(state.kind && !kindsOf(it).includes(state.kind)) return false;
  if(state.q){ const h=itemHay(it); return norm(state.q).split(/\s+/).filter(Boolean).every(w=>h.includes(w)); }
  return true;
}
function loadPref(){ try{ state.sort = localStorage.getItem('tw_sort') || 'kana'; }catch(e){ state.sort='kana'; } }
function savePref(){ try{ localStorage.setItem('tw_sort', state.sort); }catch(e){} }
const SORTS=[['kana','五十音'],['kanad','五十音の逆順'],['order','登録順'],['low','売値の安い順'],['sell','売値の高い順'],['stock','在庫の多い順']];

/* ---------- catalog ---------- */
function viewCatalog(){
    $app.innerHTML = `
  <header class="bar band">
    <div class="bar-row">
      <button class="back bkh" id="bkh">${ICON.back}ホーム</button><div class="bar-title">カタログ</div>
      <button class="iconbtn" id="add" aria-label="追加">${ICON.plus}</button>
      <button class="iconbtn" id="toc" aria-label="目次">${ICON.toc}</button>
      <button class="iconbtn" id="man" aria-label="説明書">${ICON.help}</button>
      <button class="iconbtn" id="menu" aria-label="メニュー">${ICON.menu}</button>
    </div>
    ${state.brands.length>1 ? `<div class="tabs"><button class="tab ${state.brand===0?'on':''}" data-brand="0">すべて</button>${state.brands.map(b=>`<button class="tab ${b.id===state.brand?'on':''}" data-brand="${b.id}">${esc(b.name)}</button>`).join('')}</div>` : ''}
  </header>
  <div class="filters">
    <div class="search">${ICON.search}<input id="q" type="search" enterkeyhint="search" placeholder="名前・サイズ・番号・金額で検索" value="${esc(state.q)}" autocomplete="off"><button class="clear" id="qc" aria-label="検索をクリア" ${state.q?'':'hidden'}>×</button><button class="camq" id="camq" aria-label="写真で探す">${ICON.camsearch}</button></div>
    <input type="file" id="camfile" accept="image/*" capture="environment" hidden>
    <input type="file" id="libfile" accept="image/*" hidden>
    <div class="chips" id="chips"></div>
  </div>
  <main id="results"></main>`;
  bandCompact(); deepVis();
  const q=document.getElementById('q'), qc=document.getElementById('qc');
  q.addEventListener('input', ()=>{ state.q=q.value; qc.hidden=!state.q; drawResults(); });
  q.addEventListener('keydown', e=>{ if(e.key==='Enter') q.blur(); });
  qc.onclick=()=>{ state.q=''; q.value=''; qc.hidden=true; drawResults(); q.focus(); };
  ['camfile','libfile'].forEach(id=>document.getElementById(id).onchange=e=>{ const f=e.target.files[0]; e.target.value=''; if(f) photoSearch(f); });
  $app.querySelectorAll('[data-brand]').forEach(b=>b.onclick=()=>{ state.brand=+b.dataset.brand; state.cat=''; state.kind=''; viewCatalog(); b.scrollIntoView({inline:'center',block:'nearest'}); });
  const tb=$app.querySelector('.tabs'), on=tb?.querySelector('.on'); if(on) tb.scrollLeft=on.offsetLeft-tb.offsetLeft-(tb.clientWidth-on.offsetWidth)/2;   // ホームから入った時も選んだブランドが見えるように
  document.getElementById('toc').onclick=openToc;
  document.getElementById('menu').onclick=menu; document.getElementById('man').onclick=manualSheet;
  document.getElementById('add').onclick=addMenu;
  document.getElementById('camq').onclick=photoSourceMenu;
  document.getElementById('bkh').onclick=()=>go('/');
  drawResults();
}
function drawChips(){
  const sids=new Set(state.series.filter(inBrand).map(s=>s.id));
  const items=state.items.filter(i=>sids.has(i.series_id));
  const catCount={}; items.forEach(i=>catCount[i.category]=(catCount[i.category]||0)+1);
  const cats=Object.keys(catCount).filter(Boolean).sort((x,y)=>catOrder(x)-catOrder(y)||catCount[y]-catCount[x]||jaSort(x,y));
  const inCat=items.filter(i=>!state.cat||i.category===state.cat);
  const colCount={}; inCat.forEach(i=>{ if(i.color) colCount[i.color]=(colCount[i.color]||0)+1; });
  const kindCount={}; inCat.filter(i=>!state.color||i.color===state.color).forEach(i=>kindsOf(i).forEach(k=>kindCount[k]=(kindCount[k]||0)+1));
  const kinds=Object.keys(kindCount).sort((a,b)=>kindCount[b]-kindCount[a]||jaSort(a,b));
  if(state.kind && !kindCount[state.kind]) state.kind='';
  if(state.color && !colCount[state.color]) state.color='';
  state.dups=dupIds(items); const dupN=state.dups.size; if(!dupN) state.onlyDup=false;
  const checkN=items.filter(checkOf).length; if(!checkN) state.onlyCheck=false;
  const zeroN=items.filter(i=>i.stock===0).length, nophN=items.filter(i=>!i.photos?.length).length; if(!zeroN) state.onlyZero=false; if(!nophN) state.onlyNoPhoto=false;
  const el=document.getElementById('chips');
  el.innerHTML = `
    <div class="frow"><span class="flab">品目</span>
      <label class="chip sortchip">${ICON.sort}<select id="sort" aria-label="並び順">${SORTS.map(([k,l])=>`<option value="${k}" ${state.sort===k?'selected':''}>${l}</option>`).join('')}</select></label>
      <button class="chip ${!state.cat?'on':''}" data-cat="">すべて</button>
      ${cats.map(c=>`<button class="chip ${state.cat===c?'on':''}" data-cat="${esc(c)}">${esc(c)}<span class="cn">${catCount[c]}</span></button>`).join('')}
    </div>
    <div class="frow"><span class="flab">色</span>
      <button class="chip ${!state.color?'on':''}" data-color="">すべて</button>
      ${COLORS.filter(([c])=>colCount[c]).map(([c,h])=>`<button class="chip swatch ${state.color===c?'on':''}" data-color="${c}"><i style="background:${h}"></i>${c}<span class="cn">${colCount[c]}</span></button>`).join('')}
    </div>
    ${kinds.length?`<div class="frow"><span class="flab">種類</span>
      <button class="chip ${!state.kind?'on':''}" data-kind="">すべて</button>
      ${kinds.map(k=>`<button class="chip ${state.kind===k?'on':''}" data-kind="${esc(k)}">${esc(k)}<span class="cn">${kindCount[k]}</span></button>`).join('')}
    </div>`:''}
    <div class="frow tog">
      <button class="chip gold ${state.onlyStock?'on':''}" data-toggle="onlyStock">在庫あり</button>
      ${zeroN?`<button class="chip gold ${state.onlyZero?'on':''}" data-toggle="onlyZero">在庫なし ${zeroN}</button>`:''}
      ${checkN?`<button class="chip gold ${state.onlyCheck?'on':''}" data-toggle="onlyCheck">要確認 ${checkN}</button>`:''}
      ${nophN?`<button class="chip gold ${state.onlyNoPhoto?'on':''}" data-toggle="onlyNoPhoto">写真なし ${nophN}</button>`:''}
      ${dupN?`<button class="chip gold ${state.onlyDup?'on':''}" data-toggle="onlyDup">見分け未入力 ${dupN}</button>`:''}
      ${(state.cat||state.color||state.kind||anyFlag())?'<button class="chip clearall" data-clear>条件をクリア</button>':''}
    </div>`;
  el.querySelectorAll('[data-cat]').forEach(b=>b.onclick=()=>{ state.cat=b.dataset.cat; state.kind=''; drawResults(); });
  el.querySelectorAll('[data-color]').forEach(b=>b.onclick=()=>{ state.color=b.dataset.color; drawResults(); });
  el.querySelectorAll('[data-kind]').forEach(b=>b.onclick=()=>{ state.kind=b.dataset.kind; drawResults(); });
  el.querySelectorAll('[data-toggle]').forEach(b=>b.onclick=()=>{ const k=b.dataset.toggle; state[k]=!state[k]; if(state[k] && k==='onlyStock') state.onlyZero=false; if(state[k] && k==='onlyZero') state.onlyStock=false; drawResults(); });
  const cl=el.querySelector('[data-clear]'); if(cl) cl.onclick=()=>{ clearFilters(); drawResults(); };
  document.getElementById('sort').onchange=e=>{ state.sort=e.target.value; savePref(); drawResults(); };
}
function sortedTiles(tiles){
  const lo=t=>Math.min(1e12,...t.show.filter(i=>i.sell!=null).map(i=>i.sell));   // 一番安い品で比べる。値段のないシリーズは最後
  const sum=(t,f)=>t.all.reduce((a,i)=>a+(f(i)||0),0);
  const by={
    kana:(a,b)=>jaSort(a.s.name,b.s.name),
    kanad:(a,b)=>jaSort(b.s.name,a.s.name),
    low:(a,b)=>lo(a)-lo(b),
    order:(a,b)=>(a.s.sort-b.s.sort),
    sell:(a,b)=>Math.max(0,...b.show.map(i=>i.sell||0))-Math.max(0,...a.show.map(i=>i.sell||0)),
    stock:(a,b)=>sum(b,i=>i.stock)-sum(a,i=>i.stock),
  }[state.sort]||((a,b)=>0);
  return tiles.sort(by);
}
function drawResults(){
  drawChips();
  const brandSeries = state.series.filter(inBrand);
  const sids = new Set(brandSeries.map(s=>s.id));
  const brandItems = state.items.filter(i=>sids.has(i.series_id));
  const filtering = !!(state.q || state.cat || anyFlag() || state.color || state.kind);
  const nq = norm(state.q);
  let tiles = brandSeries.map(s=>{ const all=itemsOf(s.id), hit=all.filter(matches); return { s, all, hit, show: filtering?hit:all }; })
    .filter(t => !filtering || t.hit.length || (state.q && !state.cat && !anyFlag() && !state.color && !state.kind && norm(t.s.name).includes(nq)));
  tiles = sortedTiles(tiles);
  const hits = filtering ? brandItems.filter(matches) : [];
  if(state.sort==='sell') hits.sort((a,b)=>(b.sell??-1)-(a.sell??-1)); else if(state.sort==='low') hits.sort((a,b)=>(a.sell??1e12)-(b.sell??1e12)); else if(state.sort==='kanad') hits.sort((a,b)=>jaSort(seriesById(b.series_id).name,seriesById(a.series_id).name)||a.sort-b.sort); else if(state.sort==='order') hits.sort((a,b)=>seriesById(a.series_id).sort-seriesById(b.series_id).sort||a.sort-b.sort); else if(state.sort==='stock') hits.sort((a,b)=>(b.stock||0)-(a.stock||0)); else hits.sort((a,b)=>jaSort(seriesById(a.series_id).name,seriesById(b.series_id).name)||a.sort-b.sort);
  const totalStock = brandItems.reduce((a,i)=>a+(i.stock||0),0);
  let grid='';
  if(state.sort==='kana' && !filtering){
    const groups={}; tiles.forEach(t=>(groups[kanaRow(t.s.name)] ||= []).push(t));
    grid = ROW_ORDER.filter(r=>groups[r]).map(r=>`<section class="kgroup" id="k-${r}"><h3 class="khead"><span>${r}</span></h3><div class="grid">${groups[r].map(tileHtml).join('')}</div></section>`).join('');
  } else grid = tiles.length ? `<div class="grid">${tiles.map(tileHtml).join('')}</div>` : '';
  const main=document.getElementById('results');
  main.innerHTML = `
    <div class="summary"><span>${esc(state.brand===0?'全ブランド':(brandById(state.brand)?.name||''))}　${tiles.length} シリーズ${filtering?`・${hits.length} 品目`:''}</span><span class="num">在庫 計 <span data-sum="">${totalStock}</span></span></div>
    ${state.onlyDup?'<p class="hint">シリーズ・品目・仕様・色・メモがすべて同じ品目です。写真を見比べて、仕様に違い（形・大きさなど）を入れるとここから消えます。</p>':''}
    ${filtering && hits.length ? `<section class="hitsec"><h3 class="sechead">品目 <b class="num">${hits.length}</b></h3><div class="rows">${hits.slice(0,60).map(it=>rowHtml(it,true)).join('')}</div>${hits.length>60?`<p class="hint" style="text-align:center">先頭60件を表示。条件を足して絞り込めます</p>`:''}</section>
      ${tiles.length?'<h3 class="sechead">シリーズ</h3>':''}` : ''}
    ${grid || (!hits.length ? `<div class="empty-state"><b>見つかりません</b>ひらがな・カタカナ・数字どれでも探せます</div>` : '')}
    ${state.sort==='kana' && !filtering ? `<nav class="krail" aria-label="五十音">${ROW_ORDER.filter(r=>main.ownerDocument && tiles.some(t=>kanaRow(t.s.name)===r)).map(r=>`<a href="#" data-k="${r}">${r}</a>`).join('')}</nav>`:''}`;
  main.querySelectorAll('[data-series]').forEach(b=>b.onclick=()=>go('/s/'+b.dataset.series));
  main.querySelectorAll('[data-k]').forEach(a=>a.onclick=e=>{ e.preventDefault(); scrollToEl(document.getElementById('k-'+a.dataset.k)); });
  railVis();
  bindRows();
}
const barH=()=>document.querySelector('.bar')?.offsetHeight||0;
function bandCompact(){ const b=document.querySelector('.bar.band'); if(!b) return; const y=window.scrollY;   // 行き来でちらつかないよう幅を持たせる
  if(y>64 && !b.classList.contains('compact')) b.classList.add('compact'); else if(y<8 && b.classList.contains('compact')) b.classList.remove('compact'); }
function railVis(){ const r=document.querySelector('.krail'), f=document.getElementById('results'); if(!r||!f) return; r.classList.toggle('show', f.getBoundingClientRect().top < barH()+40); }
// 上へ戻る：右下に浮かぶボタン。1画面ぶん以上下にいて、上へスクロールした時だけ出る
// （下へスクロール中は隠れるので、在庫の＋−を押す時に重ならない）
const TOTOP_SVG='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5 12l7-7 7 7"/></svg>';
let lastY=0, upAcc=0;
function toTopBtn(){ let b=document.getElementById('totop'); if(b) return b;
  b=document.createElement('button'); b.id='totop'; b.className='totop'; b.setAttribute('aria-label','いちばん上へ'); b.innerHTML=TOTOP_SVG;
  b.onclick=()=>{ document.body.classList.remove('showtop'); window.scrollTo({top:0,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'}); };
  document.body.appendChild(b); return b; }
function deepVis(){ toTopBtn(); const y=window.scrollY, d=y-lastY; lastY=y;
  if(y < window.innerHeight*0.9){ upAcc=0; document.body.classList.remove('showtop'); return; }
  if(d<0){ upAcc+=-d; if(upAcc>24) document.body.classList.add('showtop'); }   // 少し上へ戻したら出す
  else if(d>0){ upAcc=0; document.body.classList.remove('showtop'); } }
window.addEventListener('scroll', ()=>{ bandCompact(); railVis(); deepVis(); }, {passive:true});
// 見出しへ移動：スクロール中に写真が読み込まれて位置がずれるため、止まった後に補正する
function scrollToEl(el){ if(!el) return;
  const want=()=>el.getBoundingClientRect().top+window.scrollY-(window.scrollY>64?barH():barH()-40)-12;
  window.scrollTo({top:want(),behavior:'smooth'});
  let last=-1, still=0, fixes=0; const id=setInterval(()=>{
    const y=Math.round(window.scrollY); still = y===last ? still+1 : 0; last=y;
    if(still<2) return;
    const off=el.getBoundingClientRect().top-(barH()+12);
    if(Math.abs(off)>4 && fixes<3){ fixes++; still=0; window.scrollTo({top:window.scrollY+off,behavior:fixes>1?'auto':'smooth'}); }
    else clearInterval(id);
  },120);
  setTimeout(()=>clearInterval(id),6000);
}

/* ---------- ホーム：押した情報の一覧がその場で出る ---------- */
const LOG_DAYS=400, DAY=864e5, LOG_FROM=new Date(2026,11,26);   // 在庫の記録を始めた日。これより前の動きは分からない
const dayStart = d => { const x=new Date(d); x.setHours(0,0,0,0); return x; };
const agoDays = n => { const x=dayStart(new Date()); x.setDate(x.getDate()-n); return x; };
const dayDiff = d => Math.round((dayStart(new Date())-dayStart(d))/DAY);
const md = d => `${d.getMonth()+1}月${d.getDate()}日`;
function whenLabel(iso){ const d=new Date(iso), n=dayDiff(d), t=`${d.getHours()}:${String(d.getMinutes()).padStart(2,'0')}`; return n<=0 ? `今日 ${t}` : n===1 ? `昨日 ${t}` : `${md(d)} ${t}`; }
// 同じ品目を続けて押した記録は1回にまとめる。＋を押し間違えて−で戻した分は0になるので数えない
const MERGE_MS=10*6e4;
function settle(log){
  const open=new Map(), out=[];
  for(const l of [...log].sort((a,b)=>a.created_at<b.created_at?-1:a.created_at>b.created_at?1:(a.id||0)-(b.id||0))){
    if(!l.delta) continue;   // 空欄との行き来の記録
    const t=+new Date(l.created_at), g=open.get(l.item_id);
    if(g && t-g.t<=MERGE_MS){ g.delta+=l.delta; g.after=l.stock_after; g.t=t; g.at=l.created_at; }
    else { const n={ item_id:l.item_id, delta:l.delta, after:l.stock_after, t, at:l.created_at }; open.set(l.item_id,n); out.push(n); }
  }
  return out.filter(g=>g.delta).sort((a,b)=>b.t-a.t);
}
const signed = n => (n>0?'＋':n<0?'−':'')+Math.abs(n);
const itemById = id => state.items.find(i=>i.id===id);
let hMap=new Map(); const hItem = id => hMap.get(id);   // ホームの一覧用。描くたびに作り直す
const home={ sel:'down', kind:'', days:30, dead:60, raw:null, log:null, pr:undefined, prErr:'', err:'', top:0 };   // log：まとめた後の記録（新しい順）
const RANKS=[['down','販売数'],['up','入荷数'],['most','在庫数']], isRank = k => RANKS.some(r=>r[0]===k);
const DEADS=[60,90,180];
// 販売数＝減った数の合計（足した分は差し引かない）と、補充の候補：2つ以上減り、残りがその数以下
function outOf(log, days=30){ const from=+agoDays(days-1), m=new Map(); for(const l of log) if(l.t>=from && l.delta<0) m.set(l.item_id,(m.get(l.item_id)||0)-l.delta); return m; }
// 入荷数＝増えた数の合計。期間内に新しく登録した品は、登録した時の在庫も入荷に数える
function inOf(log, days=30){
  const from=+agoDays(days-1), m=new Map(), first=new Map(), add=(id,n)=>{ if(n>0) m.set(id,(m.get(id)||0)+n); };
  for(const l of log) if(l.t>=from){ add(l.item_id,l.delta); first.set(l.item_id,l); }   // 新しい順なので、最後に残るのが一番古い記録
  for(const i of state.items) if(i.created_at && +new Date(i.created_at)>=from){ const l=first.get(i.id); add(i.id, l ? (l.after??0)-l.delta : i.stock||0); }
  return m;
}
const lowItems = () => [...outOf(home.log||[])].map(([id,out])=>({ it:hItem(id), out })).filter(x=>x.it && x.it.stock!=null && x.out>=2 && x.it.stock<=x.out).sort((a,b)=>a.it.stock/a.out-b.it.stock/b.out||b.out-a.out||String(a.it.code).localeCompare(b.it.code));
// 入荷希望に入れた後で在庫が増えた品（届いたので、希望から外す目安）
const arrived = () => { const w=new Map(state.items.filter(wishOf).map(i=>[i.id,+new Date(wishOf(i))])); if(!w.size) return new Set();
  return new Set(settle((home.raw||[]).filter(l=>+new Date(l.created_at)>w.get(l.item_id))).filter(l=>l.delta>0).map(l=>l.item_id)); };   // 希望に入れる前の増減は混ぜない
const bySeries = (a,b) => jaSort(seriesById(a.series_id)?.name||'',seriesById(b.series_id)?.name||'')||(a.sort||0)-(b.sort||0);
const isNew = it => !!it.created_at && +new Date(it.created_at)>=+dayStart(new Date());
// 最後に在庫が動いてからの日数。動いた記録がなければ登録日から、登録日も分からなければ記録を始めた日から数える
function idleDays(){
  const last=new Map(); for(const l of home.log||[]) if(!last.has(l.item_id)) last.set(l.item_id,l.t);
  return it => dayDiff(last.get(it.id) ?? it.created_at ?? LOG_FROM);
}
const deadItems = min => { const f=idleDays(); return state.items.filter(i=>i.stock>0).map(it=>({ it, n:f(it) })).filter(x=>x.n>=min).sort((a,b)=>b.n-a.n||(b.it.buy||0)*b.it.stock-(a.it.buy||0)*a.it.stock); };
const HOME_ST=[   // ホームの件数：[印, 名前, 件数, 目立たせる]
  ['down','ランキング'],
  ['mov','動いた品',()=>home.log ? home.log.filter(l=>l.t>=+agoDays(29) && hItem(l.item_id)).length : 0],
  ['dead','デッド在庫',()=>home.log ? deadItems(DEADS[0]).length : 0],
  ['low','補充の候補',()=>home.log ? lowItems().length : 0],
  ['new','今日の登録',()=>state.items.filter(isNew).length],
  ['zero','在庫なし',()=>state.items.filter(i=>i.stock===0).length],
  ['chk','要確認',()=>state.items.filter(checkOf).length,1],
  ['chg','値段の変更',()=>(home.pr||[]).filter(l=>hItem(l.item_id)).length],
  ['dup','見分け',()=>dupIds(state.items).size],
  ['noph','写真なし',()=>state.items.filter(i=>!i.photos?.length).length],
  ['shelf','写真棚',()=>state.series.length]];
const SHORT={ 'ロイヤルコペンハーゲン':'コペンハーゲン', 'リチャードジノリ':'ジノリ' }, shortB=n=>SHORT[n]||n;
function brandsNow(){ const has=new Set(state.items.map(i=>seriesById(i.series_id)?.brand_id)); return state.brands.filter(b=>b.name!==UNSORTED || has.has(b.id)); }   // ブランドを登録すると自動で増える
// 種別：品目の呼び名（自由入力）を、形の近いもの同士でまとめる。上から順に当て、どれにも当たらない品は「その他」
const KINDS=[['cs','カップ＆ソーサー',/ソーサー|C&S|トリオ/],['mug','マグ・タンブラー',/マグ|タンブラー|グラス|^カップ$|(ティー|コーヒー)カップ/],['pl','プレート',/プレート|皿|トレイ|トレー/],['bw','ボウル',/ボウル|ボール|鉢/],
  ['pot','ポット・クリーマー',/ポット|クリーマー|ピッチャー|ティーセット/],['box','蓋物・小箱',/蓋物|ボンボニエール|チュリーン|キャニスター|ボックス|小箱/],['deco','花瓶・置物',/花瓶|ベース|オブジェ|置物|貯金箱|人形|フィギュリン/],['etc','その他',/^/]];
const kindOf = it => KINDS.find(k=>k[2].test(it.category||''))[0];
// 検索欄の下の一覧（b ブランド、k 種別、空 格納）。出すのは片方だけで、最後の状態を端末に覚える（初めは格納）
function showPanel(v){ home.panel=v; for(const [id,b,x] of [['hbn','hbt','b'],['hkn','hkt','k']]){ document.getElementById(id).classList.toggle('off',v!==x); document.getElementById(b).setAttribute('aria-expanded',v===x&&!finding()); } try{ localStorage.setItem('tw_panel',v); }catch(e){} }
// ブランドと種別の一覧。作り直すのは顔ぶれが変わった時だけ
function drawPanels(){
  const el=document.getElementById('hbn'), ek=document.getElementById('hkn'); if(!el) return;
  const fill=(el,L,cur)=>{ const sig=JSON.stringify(L); if(el.dataset.sig!==sig){ el.dataset.sig=sig; el.innerHTML=L.map(([k,t,n])=>`<button type="button" data-v="${k}" ${n===0?'class="nil"':''}>${esc(t)}${n===undefined?'':`<b class="num">${n}</b>`}</button>`).join(''); }
    el.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.v===cur)); };
  fill(el,[['all','すべて'],...brandsNow().map(b=>['b'+b.id,shortB(b.name)])],home.sel);
  const c={}, list=homeBrand(); for(const i of list){ const k=kindOf(i); c[k]=(c[k]||0)+1; }   // 件数は、選んでいるブランドの中の数
  fill(ek,[['','すべて',list.length],...KINDS.map(([k,t])=>[k,t,c[k]||0])],onList()?home.kind:null);
}
const onList = () => home.sel==='all'||/^b\d/.test(home.sel);   // ブランド・種別で並べる画面か
const homeBrand = () => { const id=/^b\d/.test(home.sel) ? +home.sel.slice(1) : 0; return id ? state.items.filter(i=>seriesById(i.series_id)?.brand_id===id) : state.items; };
// 端末の字体や文字の大きさの設定が違っても、キーの内側に必ず収める
function fitKeys(){
  document.querySelectorAll('.hm .key>span').forEach(e=>{ e.style.fontSize=''; const room=e.parentElement.clientWidth-8, w=e.getBoundingClientRect().width; if(w>room) e.style.fontSize=(parseFloat(getComputedStyle(e).fontSize)*room/w-.05).toFixed(2)+'px'; });
}
addEventListener('resize',()=>fitKeys()); document.fonts?.ready.then(()=>fitKeys()); document.fonts?.addEventListener?.('loadingdone',()=>fitKeys());
function viewHome(dash){
  home.dash=dash;
  state.brand=0; clearFilters();   // ホームはいつも全体を見る画面。カタログの絞り込みはここで解く
  if(home.sel[0]==='b' && !state.brands.some(b=>'b'+b.id===home.sel)) home.sel='down';
  document.body.classList.remove('showtop');
  $app.innerHTML=`<div class="hm ${finding()?'find':''} ${dash?'dash':''}" id="hm">
  <header class="hmh"><div class="hmt"><svg class="fude" role="img" aria-label="伏見堂"><use href="#fushimido"/></svg></div><div class="hmf"><label class="hms">${ICON.search}<input id="hq" type="search" enterkeyhint="search" placeholder="名前・番号・金額" value="${esc(state.q)}" autocomplete="off" aria-label="品目を検索"><button type="button" id="hqc" aria-label="検索の言葉を消す" ${state.q?'':'hidden'}>×</button></label>
    <button id="camq" class="key">${ICON.cam}<span>写真</span></button><button id="add" class="key">${ICON.plus}<span>登録</span></button><button type="button" id="hqx" class="hqx">やめる</button></div><div class="hmg"><button type="button" id="hbt" class="hbt" aria-controls="hbn">ブランド<i aria-hidden="true"></i></button><button type="button" id="hkt" class="hkt" aria-controls="hkn">種別<i aria-hidden="true"></i></button><button type="button" id="hhm" class="hhm" aria-label="ホームに戻る"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11.5 12 5l8 6.5M6.5 10v9h11v-9"/></svg>ホーム</button></div><nav class="hbn" id="hbn" aria-label="ブランド"></nav><nav class="hbn" id="hkn" aria-label="種別"></nav></header>
  <input type="file" id="camfile" accept="image/*" capture="environment" hidden>
  <input type="file" id="libfile" accept="image/*" hidden>
  <div class="hmb"><main class="hml" id="hml"></main></div></div>`;
  if(home.fv===undefined){ home.fv=''; try{ home.fv=localStorage.getItem('tw_fv')||''; }catch(e){} }
  if(home.panel===undefined){ home.panel=''; try{ const v=localStorage.getItem('tw_panel')||''; if(v==='b'||v==='k') home.panel=v; }catch(e){} }
  showPanel(home.panel);
  const clearQ=()=>{ if(finding()) document.getElementById('hqx').click(); };
  for(const [id,x] of [['hbt','b'],['hkt','k']]) document.getElementById(id).onclick=()=>{ const f=finding(); clearQ(); showPanel(f||home.panel!==x ? x : ''); };   // 検索中は一覧を隠しているので、押したら検索をやめて出す
  document.getElementById('hhm').onclick=()=>{ clearQ(); showPanel(''); home.dtop=0; go('/'); };
  document.getElementById('hbn').onclick=e=>{ const k=e.target.closest('button'); if(k){ clearQ(); pickHome(k.dataset.v); } };
  document.getElementById('hkn').onclick=e=>{ const k=e.target.closest('button'); if(k){ clearQ(); home.kind=k.dataset.v; pickHome(onList()?home.sel:'all'); } };   // ブランドを選んでいれば、その中で絞る
  const q=document.getElementById('hq'), qc=document.getElementById('hqc'), hm=document.getElementById('hm');
  const find=()=>{ home.fn=0; hm.classList.toggle('find',finding()); qc.hidden=!state.q; showPanel(home.panel); drawHome(true); };
  const openF=()=>{ if(!home.fo){ home.fo=true; find(); } };   // 欄を押すだけで、選ぶボタンと写真を出す
  q.addEventListener('focus',openF); q.addEventListener('click',openF);
  q.addEventListener('input',()=>{ home.fo=true; state.q=q.value; find(); });
  q.addEventListener('keydown',e=>{ if(e.key==='Enter' && !e.isComposing) q.blur(); });
  qc.onclick=()=>{ state.q=''; q.value=''; find(); q.focus(); };
  document.getElementById('hqx').onclick=()=>{ q.blur(); home.fo=false; home.f={}; state.q=''; q.value=''; find(); main.scrollTop=(home.dash?home.dtop:home.top)||0; };
  document.getElementById('camq').onclick=photoSourceMenu;
  document.getElementById('add').onclick=addMenu;
  ['camfile','libfile'].forEach(id=>document.getElementById(id).onchange=e=>{ const f=e.target.files[0]; e.target.value=''; if(f) photoSearch(f); });
  const main=document.getElementById('hml'), sk=()=>finding()?'ftop':home.dash?'dtop':'top', top=home[sk()]||0;
  drawHome(); main.scrollTop=top;   // 品目から戻った時に、見ていた位置へ
  main.onscroll=()=>{ home[sk()]=main.scrollTop; };
  loadHomeLog(top);
}
function pickHome(k){ home.sel=k; if(!onList()) home.kind=''; home.top=0; if(home.dash) go('/l'); else drawHome(true); }
function drawHome(reset){
  const main=document.getElementById('hml'); if(!main) return; hMap=new Map(state.items.map(i=>[i.id,i]));
  const sx=[...main.querySelectorAll('.fsc')].map(e=>[e.dataset.row,e.scrollLeft]);   // 横に送った位置は、描き直しても保つ
  fitKeys(); drawPanels(); main.innerHTML=finding() ? homeFind() : home.dash ? homeTop() : homeList();
  sx.forEach(([k,x])=>{ const e=main.querySelector(`[data-row="${k}"]`); if(e) e.scrollLeft=x; });
  const redo=()=>{ home.fn=0; document.getElementById('hq').blur(); drawHome(true); };   // 選んだらキーボードをしまい、結果を見せる
  main.querySelectorAll('[data-f]').forEach(b=>b.onclick=()=>{ const f=cond(), {f:k,v}=b.dataset; if(f[k]===v) delete f[k]; else f[k]=v; redo(); });
  main.querySelector('[data-fclear]')?.addEventListener('click',()=>{ home.f={}; redo(); });
  main.querySelector('[data-more]')?.addEventListener('click',()=>{ const y=main.scrollTop; home.fn=(home.fn||60)+60; drawHome(); main.scrollTop=y; });
  main.querySelectorAll('[data-fv]').forEach(b=>b.onclick=()=>{ home.fv=b.dataset.fv; try{ localStorage.setItem('tw_fv',home.fv); }catch(e){} const y=main.scrollTop; drawHome(); main.scrollTop=y; });
  main.querySelectorAll('[data-do]').forEach(b=>b.onclick=()=>DASH_DO[b.dataset.do]());
  if(reset) main.scrollTop=0;
  main.querySelectorAll('[data-sel]').forEach(b=>b.onclick=()=>pickHome(b.dataset.sel));
  main.querySelectorAll('[data-dead]').forEach(b=>b.onclick=()=>{ home.dead=+b.dataset.dead; home.top=0; drawHome(true); });
  main.querySelectorAll('[data-days]').forEach(b=>b.onclick=()=>{ home.days=+b.dataset.days; home.top=0; drawHome(!home.dash); });
  main.querySelectorAll('[data-srt]').forEach(b=>b.onclick=()=>{ home.srt=b.dataset.srt; home.top=0; drawHome(true); });
  main.querySelectorAll('[data-rk]').forEach(b=>b.onclick=()=>{ home.rk=b.dataset.rk; drawHome(); });
  main.querySelectorAll('[data-go]').forEach(b=>b.onclick=()=>go('/i/'+b.dataset.go));
  document.getElementById('hretry')?.addEventListener('click',()=>{ home.err=''; drawHome(); loadHomeLog(); });
}
// 1行。値段と在庫は列をそろえる。o：{ no 順位, t1 1行目, t2 2行目, red, v 右の数（ある時は値段の列の代わり）, u 右の小さい字, w 右の補足 }
function hRow(it, o={}){
  const p=it.photos?.[0], t1=o.t1 ?? (seriesById(it.series_id)?.name||''), t2=o.t2 ?? itemTitle(it).replace(/^カップ＆ソーサー　(?=\S)/,'カップ　');
  return `<button type="button" class="hrow ${o.v===undefined?'tb':''}" data-go="${esc(it.id)}">${o.no?`<i class="no num">${o.no}</i>`:''}<span class="ph ${photoUrl(p)?'':'empty'}" ${bgS(p)}>${photoUrl(p)?'':'器'}</span>
    <span class="tx"><b>${esc(t1)}</b><span class="${o.red?'red':''}">${esc(t2)}</span></span>${o.v===undefined
      ? `${cellYen('bu',it.buy)}${cellYen('se',it.sell)}<b class="num sk ${it.stock===0?'zero':it.stock>99?'big':''}">${it.stock??'未'}</b>`
      : `<span class="vl num"><b class="${o.sm?'sm':''}">${o.v}</b><small>${o.w||''}</small></span>`}</button>`;
}
const cellYen=(c,n)=>{ const t=yen(n); return `<span class="num ${c} ${t.length>8?'xl':t.length>7?'lg':''}">${t}</span>`; };   // 10万円以上は字を縮めて列に収める
const COLS='<div class="hcol" aria-hidden="true"><span></span><span>品名</span><span>買値</span><span>売値</span><span>在庫</span></div>';
const hHead=(t,n,seg='')=>`<div class="hhd"><h1>${esc(t)}</h1><span class="num">${n}</span></div>${seg}`;
const hNote=t=>`<p class="hnote">${t}</p>`;
const tabs=(name,opts,cur)=>`<div class="htab" role="group">${opts.map(([v,t])=>`<button type="button" data-${name}="${v}" aria-pressed="${String(v)===String(cur)}">${t}</button>`).join('')}</div>`;
const SAMPLE = MOCK ? hNote('在庫の動きと日数は見本です。実際の記録ではありません') : '';
// ホーム：ランキングの窓、2列のカード、件数の付いた行の順に並べる
const dsvg = d => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const chkN = () => state.items.filter(checkOf).length;
const DEAD_FROM=new Date(LOG_FROM); DEAD_FROM.setDate(DEAD_FROM.getDate()+DEADS[0]);   // 記録を始めてから60日。これより前は0件としか出ないので、件数の代わりに日付を出す
const DASH=[   // [印, 名前, 補足, 目立たせるか, 絵]
  ['add','商品','登録・追加',0,'<path d="M3 8h3.5l2-3h7l2 3H21v11H3z"/><circle cx="12" cy="13" r="3.6"/>'],
  ['all','在庫',()=>`全${state.items.length}品目`,0,'<path d="M4 8l8-4 8 4v8l-8 4-8-4z"/><path d="M4 8l8 4 8-4M12 12v8"/>'],
  ['brand','ブランド',()=>`${brandsNow().length}ブランド`,0,'<path d="M4 8l3-4h10l3 4-8 12z"/><path d="M4 8h16M9 8l3 12 3-12"/>'],
  ['kind','種別','カップ・皿など',0,'<path d="M4 8h12v4a6 6 0 0 1-12 0zM16 9h2a2.5 2.5 0 0 1 0 5h-2.4M3 20h14"/>'],
  ['chk','要確認',()=>`${chkN()}件`,()=>chkN()>0,'<path d="M12 4l9 16H3z"/><path d="M12 10v5M12 17.4v.1"/>'],
  ['dead','デッド在庫',()=>new Date()<DEAD_FROM?`${md(DEAD_FROM)}ごろから`:home.log?`${deadItems(DEADS[0]).length}品目`:'…',()=>!!home.log&&deadItems(DEADS[0]).length>0,'<path d="M7 4h10M7 20h10M8 4c0 5 8 5 8 8s-8 3-8 8M16 4c0 5-8 5-8 8s8 3 8 8"/>'],
  ['cam','写真で探す','似た器を探す',0,'<path d="M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4"/><circle cx="12" cy="12" r="3.6"/>'],
  ['low','補充の候補',()=>home.log?`${lowItems().length}品目`:'…',()=>!!home.log&&lowItems().length>0,'<path d="M5 12a7 7 0 0 1 12-5l2 2M19 12a7 7 0 0 1-12 5l-2-2"/><path d="M19 4v5h-5M5 20v-5h5"/>'],
  ['zero','在庫なし',()=>`${state.items.filter(i=>i.stock===0).length}品目`,0,'<path d="M4 8l8-4 8 4v8l-8 4-8-4z"/><path d="M9 9.5l6 5M15 9.5l-6 5"/>'],
  ['wish','入荷希望',()=>{ const n=state.items.filter(wishOf).length, a=arrived().size; return a?`${n}品目・入荷${a}`:`${n}品目`; },()=>arrived().size>0,'<path d="M12 3v10M8 9.5l4 4 4-4"/><path d="M4 13v7h16v-7"/>']];
const DASH_ST=['mov','shelf','dup','noph','new','chg'], DASH_ETC=[['man','取り扱い説明書'],['form','出品文の定型文'],['out','データを書き出す（控え）'],['menu','設定・控え']];
const openPanel = v => { home.sel='all'; home.kind=''; home.top=0; home.panel=v; go('/l'); };
const DASH_DO={ rank:()=>{ home.panel=''; pickHome(home.rk||'down'); }, add:()=>addMenu(), all:()=>{ home.panel=''; pickHome('all'); }, brand:()=>openPanel('b'), kind:()=>openPanel('k'), shelf:()=>{ state.brand=0; go('/c'); }, cam:()=>photoSourceMenu(), man:()=>manualSheet(), form:()=>settingsSheet(), out:()=>exportSheet(), menu:()=>menu() };
for(const k of ['chk','low','zero','wish','dead',...DASH_ST]) DASH_DO[k]??=()=>{ home.panel=''; pickHome(k); };
// ランキングの行。ホームの窓は先頭の数行だけ、一覧は上位50品目
const place=list=>{ let no=0, prev; return list.map((x,j)=>{ if(x.n!==prev){ no=j+1; prev=x.n; } return { ...x, no }; }); };   // 同じ数は同じ順位
const daysSw = () => `<span class="hsw">${[7,30,90,150].map(d=>`<button type="button" data-days="${d}" aria-pressed="${d===home.days}">${d}日</button>`).join('')}</span>`;
function rankBody(k, max=50){
  const sort=l=>place(l.sort((a,b)=>b.n-a.n||String(a.it.code).localeCompare(b.it.code)).slice(0,max));
  if(k==='most') return sort(state.items.filter(i=>i.stock>0).map(it=>({ it, n:it.stock }))).map(({it,n,no})=>hRow(it,{ no, v:n, w:`売 ${yen(it.sell)}` })).join('');
  if(!home.log) return home.err?`<p class="hnote">記録を読み込めませんでした：${esc(home.err)}<button type="button" class="linkbtn" id="hretry">もう一度読み込む</button></p>`:hNote('読み込んでいます…');
  const l=sort([...(k==='down'?outOf:inOf)(home.log,home.days)].map(([id,n])=>({ it:hItem(id), n })).filter(x=>x.it));
  return SAMPLE+(!MOCK && agoDays(home.days-1)<LOG_FROM ? hNote(`在庫の記録は${md(LOG_FROM)}からです。それより前の動きは入っていません`) : '')+(l.length?l.map(({it,n,no})=>hRow(it,{ no, v:n, w:`残り ${it.stock??'未'}` })).join(''):hNote(`この${home.days}日間に${k==='down'?'売れた':'入荷した'}品はありません`));
}
function homeTop(){
  const v=x=>typeof x==='function'?x():x, k=home.rk||'down';
  return `<div class="dsh"><h1 class="vh">ホーム</h1><section class="drk"><div class="hhd"><h2>ランキング</h2>${k==='most'?'':daysSw()}</div>${tabs('rk',RANKS,k)}<div>${rankBody(k,5)}</div><button type="button" class="dall" data-do="rank">上位50品目を見る${ICON.next}</button></section>
    <div class="dgr">${DASH.map(([k,t,s,w,i])=>{ const on=v(w); return `<button type="button" data-do="${k}">${dsvg(i)}${on?'<i class="dot"></i>':''}<span><b>${t}</b><small class="${on?'red':''}">${v(s)}</small></span></button>`; }).join('')}</div></div>
    <div class="dls">${DASH_ST.map(k=>{ const [,t,n,w]=HOME_ST.find(x=>x[0]===k), c=k==='mov'&&!home.log?'…':n(); return `<button type="button" data-do="${k}"><span>${t}</span><b class="num ${w&&c?'warn':c?'':'nil'}">${c}</b>${ICON.next}</button>`; }).join('')}</div>
    <div class="dls">${DASH_ETC.map(([k,t])=>`<button type="button" data-do="${k}"><span>${t}</span>${ICON.next}</button>`).join('')}</div>`;
}
// 一覧の並べ替え。価格は売値で比べ、空欄の品はどちらの順でも最後に置く
const SRT=[['','標準'],['pa','安い順'],['pd','高い順'],['na','名前順'],['nd','名前逆順']];
const srtBar = n => n>1 ? tabs('srt',SRT,home.srt||'') : '';
function srtList(l){
  const k=home.srt, nm=i=>seriesById(i.series_id)?.name||'', d=/d$/.test(k||'')?-1:1; if(!k) return l;
  return [...l].sort(k[0]==='p' ? (a,b)=>(a.sell==null)-(b.sell==null)||d*((a.sell||0)-(b.sell||0))||bySeries(a,b) : (a,b)=>d*(jaSort(nm(a),nm(b))||jaSort(itemTitle(a),itemTitle(b))));
}
// 検索：言葉のほかに、色・値段・種別・ブランド・在庫の有無を押して絞る。1つの段で選べるのは1つ
const PRICES=[['1','3千円未満',0,3e3],['2','3〜5千円',3e3,5e3],['3','5千〜1万円',5e3,1e4],['4','1〜2万円',1e4,2e4],['5','2万円以上',2e4,Infinity]], NOCOL='色未入力';
const FACET={ color:i=>i.color&&i.color!=='-'?i.color:NOCOL, price:i=>i.sell==null?'':PRICES.find(p=>i.sell>=p[2]&&i.sell<p[3])?.[0]||'', kind:kindOf, brand:i=>String(seriesById(i.series_id)?.brand_id??'') };
const cond = () => home.f ??= {};
const finding = () => !!(home.fo || state.q.trim());
const fHits = (skip, base=state.items.filter(matches)) => { const f=cond(); return base.filter(i=>(!f.stock||i.stock>0) && Object.keys(FACET).every(k=>k===skip||!f[k]||FACET[k](i)===f[k])); };
function fPanel(base){   // base：言葉に合う品
  const f=cond(), all=k=>{ const m={}; for(const i of state.items){ const v=FACET[k](i); m[v]=(m[v]||0)+1; } return m; }, cs=all('color'), known=COLORS.map(c=>c[0]);
  const rows=[['color','色',[...known,...Object.keys(cs).filter(c=>c!==NOCOL&&!known.includes(c)),NOCOL].filter(c=>cs[c]).map(c=>[c,c])],['price','値段',PRICES],['kind','種別',KINDS],['brand','ブランド',brandsNow().map(b=>[String(b.id),shortB(b.name)])]];
  const on=rows.flatMap(([k,,L])=>f[k]?[[k,L.find(x=>x[0]===f[k])?.[1]||f[k]]]:[]);
  return `<div class="fpn">${rows.map(([k,t,L])=>{ const m={}; for(const i of fHits(k,base)){ const v=FACET[k](i); m[v]=(m[v]||0)+1; }
    return `<div class="frw"><b>${t}</b><div class="fsc" data-row="${k}">${L.map(([v,n])=>`<button type="button" data-f="${k}" data-v="${esc(v)}" aria-pressed="${f[k]===v}" ${m[v]||f[k]===v?'':'disabled'}>${k==='color'&&v!==NOCOL?dot(v):''}${esc(n)}<small class="num">${m[v]||0}</small></button>`).join('')}</div></div>`; }).join('')}
    <div class="fon"><button type="button" class="fst" data-f="stock" data-v="1" aria-pressed="${!!f.stock}">在庫ありだけ</button>${on.map(([k,n])=>`<button type="button" class="fx" data-f="${k}" data-v="${esc(f[k])}" aria-label="${esc(n)}をやめる">${esc(n)}<i>×</i></button>`).join('')}${on.length+!!f.stock>1?'<button type="button" class="fcl" data-fclear>全部外す</button>':''}</div></div>`;
}
const fTile = i => { const p=i.photos?.[0], ph=photoUrl(p); return `<button type="button" class="ftl" data-go="${esc(i.id)}"><span class="ph ${ph?'':'empty'}" ${bgS(p)}>${ph?'':'器'}</span><b>${esc(seriesById(i.series_id)?.name||'')}</b><small>${esc(itemTitle(i))}</small><span class="ft num"><b>${yen(i.sell)}</b><i class="${i.stock===0?'zero':''}">在庫 ${i.stock??'未'}</i></span></button>`; };
function homeFind(){
  const base=state.items.filter(matches), row=home.fv==='row', np=i=>row||home.srt||photoUrl(i.photos?.[0])?0:1, hits=srtList(fHits('',base).sort((a,b)=>np(a)-np(b)||bySeries(a,b))), N=home.fn||60, list=hits.slice(0,N);   // 写真で見る時の標準の並びは、写真のない品を後ろへ
  return fPanel(base)+`<div class="hhd"><h1>検索結果</h1><span class="num" aria-live="polite">${hits.length}品目</span><span class="fvw" role="group" aria-label="見え方">${[['','写真'],['row','表']].map(([v,t])=>`<button type="button" data-fv="${v}" aria-pressed="${row===!!v}">${t}</button>`).join('')}</span></div>`+srtBar(hits.length)
    +(hits.length ? (row ? COLS+list.map(i=>hRow(i)).join('') : `<div class="fgr">${list.map(fTile).join('')}</div>`)+(hits.length>N?`<button type="button" class="dall" data-more>続きを見る（あと${hits.length-N}品目）</button>`:'') : hNote('見つかりません。言葉を変えるか、選んだ条件を外してください'));
}
function homeList(){
  const k=home.sel, I=state.items;
  const plain=(t,list,row=i=>hRow(i),none='ありません')=>hHead(t,`${list.length}品目`)+srtBar(list.length)+(list.length?COLS+srtList(list).map(i=>row(i)).join(''):hNote(none));
  if(k==='all' || k[0]==='b'){   // シリーズごとの小見出しの下に、違い（品目・仕様）を並べる
    const bid=k==='all' ? 0 : +k.slice(1), kd=KINDS.find(x=>x[0]===home.kind), list=homeBrand().filter(i=>!kd||kindOf(i)===kd[0]).sort((a,b)=>(bid?0:(state.brands.findIndex(x=>x.id===seriesById(a.series_id)?.brand_id)-state.brands.findIndex(x=>x.id===seriesById(b.series_id)?.brand_id)))||bySeries(a,b));
    let last=null; return hHead([(bid||!kd)&&(kd?shortB:x=>x)(bid?brandById(bid).name:'すべて'),kd?.[1]].filter(Boolean).join('・'),`${list.length}品目　在庫 ${list.reduce((a,i)=>a+(i.stock||0),0)}`)+srtBar(list.length)+(list.length?COLS:hNote(kd?'この種別の品目はありません':'まだ品目がありません。右上の「登録」から追加できます'))+(home.srt ? srtList(list).map(i=>hRow(i)).join('') : list.map(i=>{ const s=seriesById(i.series_id), h=i.series_id!==last; last=i.series_id; return (h?`<h2 class="hsr">${bid?'':`<small>${esc(brandById(s?.brand_id)?.name||'')}</small>`}${esc(s?.name||'')}</h2>`:'')+hRow(i,{ t1:i.category||'品目未入力', t2:i.spec||i.color||i.code }); }).join(''));
  }
  if(k==='wish'){ const a=arrived(), l=I.filter(wishOf).sort((x,y)=>a.has(y.id)-a.has(x.id)||(wishOf(y)<wishOf(x)?-1:1)); return plain('入荷希望',l,i=>hRow(i,a.has(i.id)?{ t2:'入荷しました　'+itemTitle(i), red:1 }:{}),'まだありません。品目ページの「入荷希望に入れる」で追加できます'); }
  if(k==='zero') return plain('在庫なし',I.filter(i=>i.stock===0).sort(bySeries));
  if(k==='noph') return plain('写真なし',I.filter(i=>!i.photos?.length).sort(bySeries),undefined,'すべての品目に写真があります');
  if(k==='chk'){ const l=I.filter(checkOf).sort(bySeries); return plain('要確認',l,i=>hRow(i,{ t2:checkOf(i), red:1 }),'確認が必要な品目はありません'); }
  if(k==='chg'){
    if(!home.pr) return hHead('値段の変更','')+hNote(home.prErr?`値段の記録を読み込めませんでした：${esc(home.prErr)}`:home.pr===null?'値段の記録はまだ始まっていません':'読み込んでいます…');
    const l=home.pr.map(x=>({ ...x, it:hItem(x.item_id) })).filter(x=>x.it), ar=(a,b)=>`${yen(a)}→${yen(b)}`;
    return hHead('値段の変更','この30日')+(MOCK?hNote('値段の変更は見本です。実際の記録ではありません'):'')+(l.length?l.map(x=>{ const d=new Date(x.created_at), day=`${d.getMonth()+1}/${d.getDate()}`, B=x.buy_from!==x.buy_to, S=x.sell_from!==x.sell_to; return hRow(x.it,{ v:S?ar(x.sell_from,x.sell_to):ar(x.buy_from,x.buy_to), sm:1, w:S&&B?`買値 ${ar(x.buy_from,x.buy_to)}・${day}`:`${S?'売値':'買値'}・${day}` }); }).join(''):hNote('この30日に値段を変えた品はありません'));
  }
  if(k==='dup'){ const d=dupIds(I); return hHead('見分け未入力',`${d.size}品目`)+(d.size?hNote('シリーズ・品目・仕様・色・メモが同じです。仕様に違いを入れると、ここから消えます')+COLS+I.filter(i=>d.has(i.id)).sort(bySeries).map(i=>hRow(i,{ t2:itemTitle(i)+'　'+i.code })).join(''):hNote('すべて見分けがつきます')); }
  if(k==='new') return plain('今日の登録',I.filter(isNew).sort((a,b)=>b.created_at<a.created_at?-1:1),undefined,'今日登録した品目はありません');
  // ここから在庫の記録を使う
  const rank=isRank(k), titles={ mov:'動いた品', dead:'デッド在庫', low:'補充の候補' }, tab=rank?tabs('sel',RANKS,k):k==='dead'?tabs('dead',DEADS.map(d=>[d,`${d}日`]),home.dead):'';
  if(k==='most') return hHead('ランキング','上位50品目',tab)+rankBody(k);
  if(rank) return `<div class="hhd"><h1>ランキング</h1>${daysSw()}</div>${tab}`+rankBody(k);
  const head=(n,extra='')=>hHead(titles[k],n,tab+extra);
  if(!home.log) return head('')+(home.err?`<p class="hnote">記録を読み込めませんでした：${esc(home.err)}<button type="button" class="linkbtn" id="hretry">もう一度読み込む</button></p>`:hNote('読み込んでいます…'));
  if(k==='dead'){
    const l=deadItems(home.dead), from=new Date(LOG_FROM); from.setDate(from.getDate()+home.dead);
    const sum=l.reduce((a,x)=>a+(x.it.buy||0)*x.it.stock,0);
    return head(`${l.length}品目`)+SAMPLE+(l.length?`<p class="hsum2">動いていない在庫の合計（買値） <b class="num">${yen(sum)}</b></p>`+l.map(({it,n})=>hRow(it,{ v:n>LOG_DAYS?`${LOG_DAYS}日以上`:`${n}日`, sm:1, w:`動きなし${it.buy==null?'':`・${yen(it.buy)}×${it.stock}`}` })).join('')
      : hNote(`${home.dead}日以上、在庫が動いていない品はありません。${from>new Date()?`<br>在庫の記録は${md(LOG_FROM)}に始まったので、出始めるのは${from.getFullYear()}年${md(from)}ごろです。`:''}`));
  }
  if(k==='low'){ const l=lowItems(); return head(`${l.length}品目`)+SAMPLE+hNote('この30日で2点以上売れ、残りが販売数以下の品です')+(l.length?l.map(({it,out})=>hRow(it,{ v:`残り ${it.stock}`, sm:1, w:`30日の販売 ${out}` })).join(''):hNote('今はありません。在庫の記録がたまると出てきます')); }
  if(k==='mov'){ const l=home.log.filter(x=>x.t>=+agoDays(29)).map(x=>({ ...x, it:hItem(x.item_id) })).filter(x=>x.it); return head('この30日')+SAMPLE+(l.length?l.map(x=>hRow(x.it,{ v:signed(x.delta), w:`${x.after==null?'':`残り ${x.after}・`}${whenLabel(x.at)}` })).join(''):hNote('この30日、在庫の増減はありません')); }
}
let homeSeq=0;
async function loadHomeLog(top=0){   // 在庫の記録は一覧と別に読む（遅くても検索やブランドはすぐ使える）
  const k=++homeSeq;
  api.pricesSince(agoDays(29).toISOString()).then(r=>{ home.pr=r; home.prErr=''; },e=>{ if(!home.pr) home.prErr=errMsg(e); }).then(()=>{ if(k!==homeSeq) return; const m=document.getElementById('hml'); if(!m) return; const y=m.scrollTop; drawHome(); m.scrollTop=y; });
  try{
    const old=home.raw?.length && home.raw[0].id!=null ? home.raw : null;   // 2回目からは、前に読んだ所より新しい分だけ読んで足す
    const got=await api.recent(old ? new Date(+new Date(old[0].created_at)-6e4).toISOString() : agoDays(LOG_DAYS).toISOString()); if(k!==homeSeq) return;
    if(old){ const seen=new Set(got.map(l=>l.id)); home.raw=[...got,...old.filter(l=>!seen.has(l.id))]; } else home.raw=got;
    home.log=settle(home.raw); home.err=''; }
  catch(e){ if(k!==homeSeq) return; if(!home.log) home.err=errMsg(e); }
  const m=document.getElementById('hml'); if(!m) return; const y=m.scrollTop||top; drawHome(); m.scrollTop=y;
}

/* ---------- 写真で探す ---------- */
// 画像の特徴ベクトル（embed.js）で全写真と照合し、シリーズごとに一番近い写真の近さで並べる
// 後から追加された写真は端末で特徴を作り、この端末に保存（次回からは計算しない）
let EM=null, EIDX=null, embP=null, embX={};   // embX：この端末で計算した分（保存する中身）
const EMB_KEY='tw_emb_v1';
const loadEmb = () => embP ||= (async()=>{
  EM = await import('./embed.js'); const m = await EM.loadIndex();
  try{ embX=JSON.parse(localStorage.getItem(EMB_KEY)||'{}')||{}; for(const [k,v] of Object.entries(embX)) try{ m.set(k,EM.unpack(EM.fromB64(v))); }catch(e){ delete embX[k]; } }catch(e){ embX={}; }
  EIDX=m;
})().catch(e=>{ embP=null; throw e; });
const saveEmb = () => { try{ localStorage.setItem(EMB_KEY, JSON.stringify(embX)); }catch(e){} };
let embQ=Promise.resolve();   // 計算は1枚ずつ順番に
const embed1 = b => { const r=embQ.then(()=>EM.embed(b)); embQ=r.catch(()=>{}); return r; };
const embRun=new Map();   // 計算中の写真。閉じてすぐ開き直しても、同じ写真を二重に計算しない
function embPhoto(p){
  if(!embRun.has(p)) embRun.set(p,(async()=>{
    let t; const c=new AbortController(), late=new Promise((_,ng)=>{ t=setTimeout(()=>{ c.abort(); ng(new Error('timeout')); },15000); });   // 読み込みが止まった写真も飛ばす
    const get=async()=>{ const r=await fetch(await smallUrl(p),{ mode:'cors', signal:c.signal }); if(!r.ok) throw new Error('image '+r.status); return r.blob(); };
    let b; try{ b=await Promise.race([get(),late]); } finally{ clearTimeout(t); }
    const v=await embed1(b); EIDX.set(p,v); embX[p]=EM.toB64(EM.pack(v));
  })().finally(()=>embRun.delete(p)));
  return embRun.get(p);
}
const embMiss = photos => photos.filter(p=>!EIDX.has(p) && photoUrl(p));
async function ensureEmb(miss, prog, alive){   // 閉じたら（alive が偽）残りはやめる。済んだ分は保存し、次回は続きから
  for(let i=0;i<miss.length && alive();i++){
    try{ if(!EIDX.has(miss[i])) await embPhoto(miss[i]); }catch(e){}   // 読めない写真は飛ばす
    if(i%5===4) saveEmb();
    if(alive()) prog(i+1);
    await new Promise(ok=>setTimeout(ok));   // 押した操作を先に通す
  }
  saveEmb();
}
function photoOwners(){
  const m=new Map();
  for(const it of state.items) for(const p of (it.photos||[])) if(!m.has(p)) m.set(p,{item:it, series:seriesById(it.series_id)});
  for(const s of state.series) if(s.hero_photo && !m.has(s.hero_photo)) m.set(s.hero_photo,{item:null, series:s});
  return m;
}
function pickPhoto(src){ document.getElementById(src==='lib'?'libfile':'camfile')?.click(); }   // 撮影／保存した写真
function photoSourceMenu(){
  const el=document.createElement('div'); el.className='sheet-wrap';
  el.innerHTML=`<div class="sheet"><p class="askmsg">写真で探す</p><button class="btn" data-a="cam">撮影して探す</button><button class="btn ghost" data-a="lib">保存した写真から選ぶ</button><button class="btn ghost" data-a="x" style="border-color:transparent">閉じる</button></div>`;
  document.body.appendChild(el);
  import('./embed.js').then(m=>m.warmup()).catch(()=>{});   // 撮影している間に照合の準備をしておく
  el.onclick=e=>{ const a=e.target.dataset?.a; if(e.target===el||a){ el.remove(); if(a==='cam'||a==='lib') pickPhoto(a); } };
}
async function photoSearch(file){
  const el=document.createElement('div'); el.className='toc psearch';
  const url=URL.createObjectURL(file);
  let scope = state.brand || 0, alive = true;
  el.innerHTML=`<div class="toc-head"><div class="toc-title"><div><b>写真で探す</b><small id="pss">照合しています…</small></div></div><button class="iconbtn" data-x aria-label="閉じる">×</button></div>
    <div class="ps-q"><div class="ps-img" style="background-image:url('${url}')"></div><div class="ps-tip">器を画面いっぱいに、真上か斜め上から撮ると精度が上がります。<br>結果は候補です。必ず実物と見比べてください。<div class="ps-again"><button class="pschip" data-again="cam">撮り直す</button><button class="pschip" data-again="lib">写真から選ぶ</button></div></div></div>
    <div class="toc-keys" id="psscope"></div>
    <div class="ps-stage" id="psstage" hidden></div>
    <div class="toc-body" id="psres"><div class="muted">照合しています…</div></div>`;
  document.body.appendChild(el); document.body.style.overflow='hidden';
  const close=()=>{ alive=false; if(EIDX) saveEmb(); el.remove(); document.body.style.overflow=''; URL.revokeObjectURL(url); }; el._close=close;
  el.querySelector('[data-x]').onclick=close;
  el.querySelectorAll('[data-again]').forEach(b=>b.onclick=()=>{ const src=b.dataset.again; close(); pickPhoto(src); });
  const stageEl=el.querySelector('#psstage');
  const setStage=(txt)=>{ stageEl.hidden=!txt; stageEl.innerHTML=txt||''; };
  const slow=setTimeout(()=>alive&&setStage('<span class="ps-spin"></span>照合の準備をしています（初回だけ時間がかかります）'),800);
  let q;
  try{ await loadEmb(); if(!alive) return clearTimeout(slow); q = await embed1(file); }
  catch(e){ clearTimeout(slow); if(!alive) return; setStage(''); el.querySelector('#psres').innerHTML='<div class="empty-state"><b>照合できませんでした</b>通信状態を確かめて、もう一度お試しください</div>'; return; }
  clearTimeout(slow);
  if(!alive) return; setStage('');
  const owners=photoOwners(), miss=embMiss([...owners.keys()]), late=new Set(miss);
  let done=!miss.length;   // 全部の写真を照合し終えたか。終わるまでは、初めからある分だけで並べる（計算が進むたびに順番を変えない）
  const L=EM.LEVEL;
  // AI判定（Claude Haiku）：今の候補（最大6件）から同じ柄を選ばせる。範囲（ブランド）ごとに1回
  const ai=new Map();   // scope → {st:'run'|'done'|'err', ids:[シリーズid], pick, conf}
  let qB64=null;
  const toB64=b=>new Promise((ok,ng)=>{ const fr=new FileReader(); fr.onload=()=>ok(String(fr.result).split(',')[1]||''); fr.onerror=ng; fr.readAsDataURL(b); });
  const srcOf=p=>!p||/^https:/.test(p) ? null : p.includes('/') ? 'store:'+p : 'repo:'+p;
  async function runAI(sc, list){
    if(!alive || !api.aiPick || ai.has(sc)) return;
    const cs=list.map(c=>({ s:srcOf(c.p), l:`${brandById(c.o.series.brand_id)?.name||''} ${c.o.series.name}`.slice(0,80), id:c.o.series.id })).filter(x=>x.s);
    if(!cs.length) return;
    const st={ st:'run', ids:cs.map(x=>x.id) }; ai.set(sc,st); draw();
    try{
      qB64 ||= await toB64(await shrink(file,1024,0.85));
      const r=await api.aiPick(qB64, cs.map(({s,l})=>({s,l})));
      Object.assign(st,{ st:'done', pick:r.pick, conf:r.conf });
    }catch(e){ st.st='err'; }
    if(alive && scope===sc) draw();
  }
  const draw=()=>{
    if(!alive) return;
    const scopes=[[0,'全ブランド'],...state.brands.map(b=>[b.id,b.name])];
    el.querySelector('#psscope').innerHTML=scopes.map(([id,n])=>`<button class="pschip ${scope===id?'on':''}" data-sc="${id}">${esc(n)}</button>`).join('');
    el.querySelectorAll('[data-sc]').forEach(b=>b.onclick=()=>{ scope=+b.dataset.sc; draw(); });
    const best=new Map();
    for(const [p,o] of owners){ if(!o.series || !(scope===0 || o.series.brand_id===scope) || (!done && late.has(p))) continue; const f=EIDX.get(p); if(!f) continue;
      const sc=EM.cos(q,f); const cur=best.get(o.series.id); if(!cur || sc>cur.sc) best.set(o.series.id,{sc,p,o}); }
    let list=[...best.values()].sort((a,b)=>b.sc-a.sc).slice(0,6);
    if(done && !ai.has(scope) && list.length){ const sc=scope, l=list; setTimeout(()=>runAI(sc, l)); }
    const A=ai.get(scope), aiId = A?.st==='done' && A.pick>=0 ? A.ids[A.pick] : null;
    if(aiId){ const k=list.findIndex(c=>c.o.series.id===aiId); if(k>0) list=[list[k],...list.slice(0,k),...list.slice(k+1)]; }   // AIが選んだものを先頭に
    const AI_LAB={ high:'AI判定', mid:'AI判定（たぶん）', low:'AI判定（自信なし）' };
    const aiNote = !A ? '' : A.st==='run' ? '<div class="ps-ai-note"><span class="ps-spin"></span>AIが候補を確認しています…</div>'
      : A.st==='err' ? '<div class="ps-ai-note">AI判定は使えませんでした。下の候補はそのまま使えます。</div>'
      : A.pick<0 ? '<div class="ps-weak">AI判定：候補の中に同じ柄はなさそうです。未登録の柄かもしれません。</div>' : '';
    el.querySelector('#pss').textContent = `${scope===0?'全ブランド':(brandById(scope)?.name||'')}から ${best.size} シリーズを照合${done?'':'（途中）'}`;
    const weak = done && list.length && list[0].sc < L.mid && !(aiId && A.conf!=='low');   // AIがはっきり選んだ時は出さない
    const lab = sc => sc>=L.high ? '<em class="ps-lv hi">近い</em>' : sc>=L.mid ? '<em class="ps-lv">やや近い</em>' : '';
    el.querySelector('#psres').innerHTML = list.length ? aiNote+(weak && !(A?.st==='done' && A.pick<0)?'<div class="ps-weak">登録されているシリーズに、はっきり近いものは見つかりませんでした。似ている順に出しています。未登録の柄かもしれません。</div>':'')+`<h4>${done?'候補':'途中の候補'}</h4>`+list.map((c,k)=>{
      const pct=Math.round(100*(c.sc-0.80)/(0.95-0.80));   // 近さ（0.80〜0.95）をそのまま帯の長さに
      const isAI = aiId && c.o.series.id===aiId;
      return `<button class="ps-row ${isAI?'ai':''}" data-s="${esc(c.o.series.id)}" data-i="${esc(c.o.item?.id||'')}">
        <span class="ps-rank">${k+1}</span><span class="toc-ph" ${bgS(c.p)}></span>
        <span class="toc-name"><b class="tocb">${esc(brandById(c.o.series.brand_id)?.name||'')}</b>${esc(c.o.series.name)}${isAI?`<em class="ps-ai ${A.conf}">${AI_LAB[A.conf]||'AI判定'}</em>`:lab(c.sc)}${c.o.item?`<small class="ps-it">${esc(itemTitle(c.o.item))}　売 ${yen(c.o.item.sell)}</small>`:''}
          <span class="ps-bar ${c.sc<L.mid?'lo':''}"><i style="width:${Math.max(4,Math.min(100,pct))}%"></i></span></span></button>`; }).join('')
      : !done ? '<div class="muted">新しい写真を確認しています…</div>' : '<div class="empty-state"><b>候補がありません</b>ブランドを「全ブランド」にしてお試しください</div>';
    el.querySelectorAll('.ps-row').forEach(b=>b.onclick=()=>{ close(); go(b.dataset.i ? '/i/'+b.dataset.i : '/s/'+b.dataset.s); });
  };
  draw();
  if(done) return;
  const N=miss.length; setStage(`<span class="ps-spin"></span><span>候補は途中です。新しい写真を確認中 <span class="num" id="psn">0/${N}</span></span>`);
  await ensureEmb(miss, n=>{ stageEl.querySelector('#psn').textContent=`${n}/${N}`; }, ()=>alive);
  if(!alive) return; done=true; setStage(''); draw();   // 並べ直すのは、ここの1回だけ
}

/* ---------- table of contents ---------- */
function openToc(){
  const brandSeries=state.series.filter(inBrand).sort((a,b)=>jaSort(a.name,b.name));
  const groups={}; brandSeries.forEach(s=>(groups[kanaRow(s.name)] ||= []).push(s));
  const rows=ROW_ORDER.filter(r=>groups[r]);
  const el=document.createElement('div'); el.className='toc';
  el.innerHTML=`<div class="toc-head"><div class="toc-title"><div><b>目次</b><small>${esc(state.brand===0?'全ブランド':(brandById(state.brand)?.name||''))}　${brandSeries.length} シリーズ</small></div></div><button class="iconbtn" data-x aria-label="閉じる">×</button></div>
    <div class="toc-keys">${rows.map(r=>`<button data-j="${r}">${r}</button>`).join('')}</div>
    <div class="toc-body">${rows.map(r=>`<section id="t-${r}"><h4>${r}</h4>${groups[r].map(s=>{ const its=itemsOf(s.id); const st=its.reduce((a,i)=>a+(i.stock||0),0); const h=heroOf(s);
      return `<button class="toc-row" data-s="${esc(s.id)}"><span class="toc-ph" ${bgS(h)}></span><span class="toc-name">${state.brand===0?`<b class="tocb">${esc(brandById(s.brand_id)?.name||'')}</b>`:''}${esc(s.name)}${s.memo?` <em>${esc(s.memo)}</em>`:''}</span><span class="toc-meta num">${its.length}品 / 在庫${st}</span></button>`; }).join('')}</section>`).join('')}</div>`;
  document.body.appendChild(el); document.body.style.overflow='hidden';
  const close=()=>{ el.remove(); document.body.style.overflow=''; };
  el.querySelector('[data-x]').onclick=close;
  el.querySelectorAll('[data-j]').forEach(b=>b.onclick=()=>{ const t=el.querySelector('#t-'+CSS.escape(b.dataset.j)); el.querySelector('.toc-body').scrollTo({top:t.offsetTop-4,behavior:'smooth'}); });
  el.querySelectorAll('[data-s]').forEach(b=>b.onclick=()=>{ close(); go('/s/'+b.dataset.s); });
}
function tileHtml({s,all,show}){
  const h = heroOf(s);
  const stock = all.reduce((a,i)=>a+(i.stock||0),0);
  const sells = show.map(i=>i.sell).filter(n=>n!=null);
  const lo=Math.min(...sells), hi=Math.max(...sells);
  const range = sells.length ? (lo===hi ? yen(lo) : `${yen(lo)}<span class="tilde">〜</span>${yen(hi)}`) : '—';
  const chk = all.some(checkOf);
  return `<button class="tile" data-series="${esc(s.id)}">
    <div class="ph ${h?'':'empty'}" ${bgS(h)}>${h?'':'器'}${chk?'<span class="badge">要確認</span>':''}${s.memo?`<span class="badge r">${esc(s.memo)}</span>`:''}</div>
    <div class="meta">${state.brand===0?`<div class="tbrand">${esc(brandById(s.brand_id)?.name||'')}</div>`:''}<div class="name">${esc(s.name)}</div>
    <div class="range num"><i>売</i>${range}</div>
    <div class="dots">${[...new Set(show.map(i=>i.color).filter(Boolean))].slice(0,6).map(c=>dot(c)).join('')}</div>
    <div class="sub num"><span>${show.length}${show.length!==all.length?`/${all.length}`:''} 品目</span><span>在庫 <span data-sum="${esc(s.id)}">${stock}</span></span></div></div>
  </button>`;
}
const CAT_ORDER=['プレート','カップ＆ソーサー','マグカップ','ボウル','ポット','クリーマー','シュガーポット'];
const catOrder = c => { const i=CAT_ORDER.indexOf(c); return i<0?99:i; };

/* ---------- series ---------- */
function viewSeries(id){
  const s = seriesById(id); if(!s) return go('/c');
  const items = itemsOf(id);
  const groups = {};
  items.forEach(i=>(groups[i.category] ||= []).push(i));
  const stock = items.reduce((a,i)=>a+(i.stock||0),0);
  const h = heroOf(s);
  $app.innerHTML = `
  <header class="bar"><div class="bar-row">
    <button class="back" id="bk">${ICON.back}一覧</button>
    <div class="bar-title"></div>
    <button class="iconbtn" id="add" aria-label="品目を追加">${ICON.plus}</button>
    <button class="iconbtn" id="ed" aria-label="シリーズを編集">${ICON.edit}</button>
  </div></header>
  <main>
    <div class="hero" ${bg(h)}></div>
    <div class="shead">
      <div class="rule"></div>
      <div class="brand">${esc(brandById(s.brand_id)?.name||'')}</div>
      <h1>${esc(s.name)}</h1>
      <div class="stats num"><span>${items.length} 品目</span><span>在庫 計 <span data-sum="${esc(s.id)}">${stock}</span></span></div>
      ${s.memo?`<span class="memo">${esc(s.memo)}</span>`:''}
      ${seriesMarket(s)}
    </div>
    ${Object.keys(groups).length>1?`<nav class="catnav">${Object.keys(groups).sort((a,b)=>catOrder(a)-catOrder(b)).map((c,k)=>`<button data-jump="c${k}">${esc(c||'品目未入力')}<span class="num">${groups[c].length}</span></button>`).join('')}</nav>`:''}
    ${Object.keys(groups).sort((a,b)=>catOrder(a)-catOrder(b)).map((c,k)=>`
      <section class="cat" id="c${k}"><h2>${esc(c||'品目未入力')}</h2><div class="rows">${groups[c].map(it=>rowHtml(it)).join('')}</div></section>`).join('') || '<div class="empty-state"><b>品目がありません</b>右上の＋から追加できます</div>'}
    ${hasDesc()&&s.description?`<h2 class="about-h">このシリーズについて</h2>`:''}${descBlock(s)}
  </main>`;
  document.getElementById('bk').onclick=()=>go('/c');
  document.getElementById('ed').onclick=()=>go('/edit/s/'+id);
  document.getElementById('add').onclick=()=>go('/edit/i/new?s='+id);
  $app.querySelectorAll('[data-jump]').forEach(b=>b.onclick=()=>{ const el=document.getElementById(b.dataset.jump); const top=el.getBoundingClientRect().top+scrollY-(document.querySelector('.bar')?.offsetHeight||0)-(document.querySelector('.catnav')?.offsetHeight||0)-6; scrollTo({top,behavior:'smooth'}); });
  bindRows();
}
function rowHtml(it, withSeries){
  const p = it.photos?.[0];
  const sname = withSeries ? ((state.brand===0?(brandById(seriesById(it.series_id)?.brand_id)?.name||'')+'　':'')+(seriesById(it.series_id)?.name||'')) : '';
  return `<div class="row ${it.stock===0?'zero':''}" data-item="${esc(it.id)}">
    <div class="thumb ${p?'':'empty'}" ${bgS(p)}>${p?'':'器'}</div>
    <div class="info">
      ${sname?`<div class="sn">${esc(sname)}</div>`:''}
      <div class="t">${dot(it.color,it.color_est)}${esc(withSeries?itemTitle(it):(it.spec||it.category||'品目未入力'))}${checkOf(it)?` <span class="flag">要確認：${esc(checkOf(it))}</span>`:''}</div>
      <div class="c num">${esc(it.code)}<span class="mgtag">粗利率 ${rateOf(it)}</span>${it.memo?'　'+esc(it.memo):''}</div>
    </div>
    <div class="pline">
      <div class="prices num">
        <span class="p buy"><i>買値</i><b>${yen(it.buy)}</b></span>
        <span class="p sell"><i>売値</i><b>${yen(it.sell)}</b></span>
      </div>
      ${stepHtml(it)}
    </div>
  </div>`;
}
function stepHtml(it, big){
  const unk = it.stock==null;
  return `<div class="step ${big?'big':''}" data-step="${esc(it.id)}">
    <button data-d="-1" aria-label="在庫を1減らす" ${!(it.stock>0)?'disabled':''}>−</button>
    <span class="n num ${unk?'unk':''}">${unk?'未':it.stock}</span>
    <button data-d="1" aria-label="在庫を1増やす">＋</button></div>`;
}
function showStock(id, v){   // 今の画面にある在庫の数と合計を直す
  $app.querySelectorAll(`[data-step="${CSS.escape(id)}"]`).forEach(box=>{
    const n=box.querySelector('.n'); n.textContent=v; n.classList.remove('unk');
    box.querySelector('[data-d="-1"]').disabled = !(v>0);
    box.closest('.row')?.classList.toggle('zero', v===0); });
  const sum=l=>l.reduce((a,i)=>a+(i.stock||0),0);
  $app.querySelectorAll('[data-sum]').forEach(e=>{ const k=e.dataset.sum; e.textContent=sum(k ? state.items.filter(i=>i.series_id===k) : state.items.filter(i=>{ const s=seriesById(i.series_id); return s && inBrand(s); })); });
}
function bindRows(){
  $app.querySelectorAll('[data-item]').forEach(r=>r.onclick=e=>{ if(e.target.closest('.step')) return; go('/i/'+r.dataset.item); });
  $app.querySelectorAll('[data-step] button').forEach(b=>b.onclick=async e=>{
    e.stopPropagation();
    const box=b.closest('[data-step]'), id=box.dataset.step, d=+b.dataset.d;
    box.classList.add('busy'); stockRev++;
    try{
      const v = await api.adjust(id,d); stockRev++;
      const it=state.items.find(i=>i.id===id); if(it) it.stock = v;   // 待っている間に読み直されていることがあるので、ここで探す
      showStock(id, v);
      if(navigator.vibrate) navigator.vibrate(10);
      if(box.classList.contains('big')) loadHist(id);
    }catch(err){ toast('更新できませんでした：'+errMsg(err)+(err.code?'':'（二重には数えません）')); }
    box.classList.remove('busy');
  });
}

/* ---------- item ---------- */
function viewItem(id){
  const it = state.items.find(i=>i.id===id); if(!it) return go('/');
  const s = seriesById(it.series_id);
  const ph = it.photos||[];
  const miss = missingOf(it);
  $app.innerHTML = `
  <header class="bar"><div class="bar-row">
    <button class="back" id="bk">${ICON.back}${viaHome===id?(viaTo==='/'?'ホーム':'一覧'):esc(s?.name||'戻る')}</button>
    <div class="bar-title"></div>
    <button class="iconbtn" id="ed" aria-label="品目を編集">${ICON.edit}</button>
  </div></header>
  <main>
    <div class="gallery" id="gal">${ph.length?ph.map(p=>`<div ${bg(p)}></div>`).join(''):'<div class="empty">器</div>'}</div>
    ${ph.length>1?`<div class="dots">${ph.map((_,k)=>`<span class="${k?'':'on'}"></span>`).join('')}</div>`:''}
    <div class="ihead">
      <div class="s" id="sl">${esc(s?.name||'')}</div>
      <h1>${esc(itemTitle(it))}</h1>
      <div class="code">${esc(it.code)}</div>
      <div class="tags">${it.color?`<span class="tag">${dot(it.color,it.color_est)}${esc(it.color)}${it.color_est?'<small>（推定）</small>':''}</span>`:''}${kindsOf(it).map(k=>`<span class="tag">${esc(k)}</span>`).join('')}${it.category?`<span class="tag">${esc(it.category)}</span>`:''}</div>
    </div>
    ${miss.length?`<button type="button" class="notice miss" id="mis">要確認：${miss.join('・')}が空欄<span>入力する</span></button>`:''}
    ${it.needs_check && checkOf(it)!==`${miss.join('・')}が空欄`?`<div class="notice">要確認：${esc(it.needs_check)}</div>`:''}
    <div class="pricecard num">
      <div class="buy"><i>買値</i><b>${yen(it.buy)}</b></div>
      <div class="sell"><i>売値</i><b>${yen(it.sell)}</b></div>
      <div class="wide"><i>粗利率</i><b>${rateOf(it)}</b></div>
    </div>
    <div class="stockcard"><i>在庫</i>${stepHtml(it,true)}</div>
    ${hasItemInfo()?`<button type="button" class="wishb" id="wish"></button>`:''}
    <dl class="mng num" id="mng"></dl>
    <section class="sgraph" id="pgraph"><div class="sgh"><h3>値段の推移</h3></div><p class="sgn">読み込み中…</p></section>
    ${it.memo?`<div class="note">${esc(it.memo)}</div>`:''}
    ${itemFacts(it)}
    <div class="retail"><div class="rt-btns">${marketLinks(it)}</div></div>
    ${descBlock(s)}
    ${listingHtml(it)}
    <div class="hist"><h3>在庫の履歴</h3><div id="hist"><div class="muted">読み込み中…</div></div></div>
    <div class="hist" id="phw" hidden><h3>値段の変更履歴</h3><div id="phist"></div></div>
  </main>`;
  const wb=document.getElementById('wish');
  if(wb){
    const draw=()=>{ const w=wishOf(state.items.find(i=>i.id===id)||it); wb.setAttribute('aria-pressed',!!w); wb.innerHTML=w ? `<b>✓ 入荷希望に入っています</b><small>${md(new Date(w))}から・押すと外します</small>` : '<b>入荷希望に入れる</b>'; };
    draw();
    wb.onclick=async()=>{ const now=()=>state.items.find(i=>i.id===id)||it, on=!wishOf(now()); wb.disabled=true; stockRev++;
      try{ const info=await api.setWish(id,on); stockRev++; now().info=info; draw(); toast(on?'入荷希望に入れました':'入荷希望から外しました'); }catch(e){ toast('更新できませんでした：'+errMsg(e)); }
      wb.disabled=false; };
  }
  document.getElementById('bk').onclick=()=>go(viaHome===id ? viaTo : '/s/'+it.series_id);
  document.getElementById('sl').onclick=()=>go('/s/'+it.series_id);
  document.getElementById('ed').onclick=()=>go('/edit/i/'+id);
  document.getElementById('mis')?.addEventListener('click',()=>go(miss.length===1 && s?.name.startsWith(NONAME) ? '/edit/s/'+s.id : '/edit/i/'+id));
  const gal=document.getElementById('gal');
  gal.addEventListener('scroll',()=>{ const k=Math.round(gal.scrollLeft/gal.clientWidth); document.querySelectorAll('.dots span').forEach((d,j)=>d.classList.toggle('on',j===k)); },{passive:true});
  bindRows(); bindListing(it); drawMng(it); loadHist(id); loadPrices(id);
}
/* ---------- 値段の推移の折れ線：1日の終わりの、1点あたりの売値（赤）と買値（青） ---------- */
const PRICE_FROM=new Date(2026,11,28), PRICE_MAX=100;   // 値段の記録を始めた日と、1度に読む件数。これより前の値段は分からないので描かない
function priceDays(it, L, from){   // 今の値段から、記録を新しい順に巻き戻す。[{ t 日付, sell, buy }]。未入力の日は null
  const ev=[...L].sort((a,b)=>a.created_at<b.created_at?1:a.created_at>b.created_at?-1:(b.id||0)-(a.id||0)), out=[]; let sell=it.sell??null, buy=it.buy??null, k=0;
  for(const d=dayStart(new Date()); +d>=+from||!out.length; d.setDate(d.getDate()-1)){ out.push({ t:+d, sell, buy }); for(; k<ev.length && new Date(ev[k].created_at)>=d; k++){ sell=ev[k].sell_from??null; buy=ev[k].buy_from??null; } }
  return out.reverse(); }
const priceG={ days:30 };
function drawPrice(el, all){
  const opts=[[30,'30日'],[90,'90日'],[150,'150日'],[365,'1年']], days=priceG.days, P=all.slice(-days), n=P.length, last=P[n-1];
  const vs=P.flatMap(p=>[p.sell,p.buy]).filter(v=>v!=null), hi=Math.max(1,...vs), lo=Math.min(...vs), raw=(lo>hi*.35?hi-lo:hi)/3||hi/3, e=10**Math.floor(Math.log10(Math.max(1,raw))), step=[1,2,5,10].map(x=>x*e).find(x=>x>=raw), bot=lo>hi*.35?Math.max(0,Math.floor(lo/step-.15)*step):0, top=Math.max(bot+step,Math.ceil(hi/step)*step);
  const short=v=>v>=1e4?`${(v/1e4).toLocaleString('ja-JP',{maximumFractionDigits:2})}万`:v.toLocaleString('ja-JP');
  const W=Math.max(260,el.clientWidth-30), H=190, l=46, rr=34, t=12, b=24, X=i=>n>1?l+(W-l-rr)*i/(n-1):l+(W-l-rr)/2, Y=v=>t+(H-t-b)*(1-(v-bot)/(top-bot)), f=x=>x.toFixed(1), dl=p=>{ const d=new Date(p.t), y=d.getFullYear(); return `${y===new Date().getFullYear()?'':y+'/'}${d.getMonth()+1}/${d.getDate()}`; };   // 去年の日付には年を付ける
  const K=[['sell','売値'],['buy','買値']], path=k=>P.map((p,i)=>p[k]==null?'':`${i&&P[i-1][k]!=null?'L':'M'}${f(X(i))} ${f(Y(p[k]))}`).join(''), mid=n>4?[0,Math.round((n-1)/2),n-1]:n>1?[0,n-1]:[0];
  const read=(p,w,q)=>`<span class="num">${w}</span>${K.map(([k,name])=>`<span class="mk ${k}"><i></i>${name}<b class="num">${yen(p[k])}</b>${q&&p[k]!=null&&q[k]!=null&&q[k]!==p[k]?`<small class="num">${p[k]>q[k]?'＋':'−'}${Math.abs(p[k]-q[k]).toLocaleString('ja-JP')}</small>`:''}</span>`).join('')}`;
  const base=read(last,'今日',n>1?P[0]:null); let ticks=''; for(let v=bot;v<=top+step/1e3;v+=step) ticks+=`<line class="gl" x1="${l}" x2="${f(W-rr)}" y1="${f(Y(v))}" y2="${f(Y(v))}"/><text x="${l-7}" y="${f(Y(v)+4)}" text-anchor="end">${short(v)}</text>`;
  let ys=Y(last.sell)+4, yb=Y(last.buy)+4; if(last.sell!=null&&last.buy!=null&&Math.abs(yb-ys)<14){ const m=(ys+yb)/2, u=last.sell>=last.buy?-7:7; ys=m+u; yb=m-u; }   // 終わりの名前が重ならないように離す
  const moved=k=>P.some((p,i)=>i&&p[k]!==P[i-1][k]), diff=['sell','buy'].some(k=>last[k]!=null&&P[0][k]!=null&&last[k]!==P[0][k]);
  const memo=[n<days&&`記録は${dl(P[0])}からです`,n===1?'値段を変えると、ここに線が伸びます':!moved('sell')&&!moved('buy')?`${dl(P[0])}から値段は変わっていません`:diff&&`増減は${dl(P[0])}との差です`,bot>0&&`目盛りは${short(bot)}円から始まります`,MOCK&&'この線は見本です。実際の記録ではありません'].filter(Boolean);
  el.innerHTML=`<div class="sgh"><h3>値段の推移</h3><div class="htab" role="group" aria-label="期間">${opts.map(([d,w])=>`<button type="button" data-g="${d}" aria-pressed="${d===days}">${w}</button>`).join('')}</div></div><p class="sgr mrd" aria-live="polite">${base}</p>
  <svg viewBox="0 0 ${W} ${H}" tabindex="0" role="img" aria-label="値段の折れ線。${dl(P[0])}は売値${yen(P[0].sell)}・買値${yen(P[0].buy)}、今日は売値${yen(last.sell)}・買値${yen(last.buy)}">${ticks}
    ${mid.map((i,k)=>`<text x="${f(X(i))}" y="${H-5}" text-anchor="${n===1?'middle':k===0?'start':i===n-1?'end':'middle'}">${i===n-1?'今日':dl(P[i])}</text>`).join('')}
    ${n>1?`<path class="ml buy" d="${path('buy')}"/><path class="ml sell" d="${path('sell')}"/>`:''}<line class="ch" y1="${t}" y2="${H-b}" visibility="hidden"/>
    ${['buy','sell'].map(k=>`<circle class="mp ${k}" ${last[k]==null?'visibility="hidden"':''} cx="${f(X(n-1))}" cy="${f(Y(last[k]??bot))}" r="4.5"/>`).join('')}${last.sell==null?'':`<text x="${f(X(n-1)+8)}" y="${f(ys)}">売値</text>`}${last.buy==null?'':`<text x="${f(X(n-1)+8)}" y="${f(yb)}">買値</text>`}</svg><p class="sgn">${memo.join('。')}</p>`;
  el.querySelectorAll('[data-g]').forEach(x=>x.onclick=()=>{ priceG.days=+x.dataset.g; drawPrice(el,all); });
  const svg=el.querySelector('svg'), ch=el.querySelector('.ch'), pt=el.querySelectorAll('.mp'), rd=el.querySelector('.mrd'); let at=n-1;
  const put=(i,on)=>{ at=Math.min(n-1,Math.max(0,i)); const p=P[at], x=f(X(at)); ch.setAttribute('visibility',on?'visible':'hidden'); ch.setAttribute('x1',x); ch.setAttribute('x2',x); ['buy','sell'].forEach((k,j)=>{ pt[j].setAttribute('visibility',p[k]==null?'hidden':'visible'); pt[j].setAttribute('cx',x); pt[j].setAttribute('cy',f(Y(p[k]??bot))); }); rd.innerHTML=on?read(p,dl(p),P[at-1]):base; };
  const mv=e=>{ const R=svg.getBoundingClientRect(); put(n>1?Math.round(((e.clientX-R.left)*W/R.width-l)/(W-l-rr)*(n-1)):0,true); };
  svg.onpointerdown=mv; svg.onpointermove=e=>{ if(e.pointerType==='mouse'||e.buttons) mv(e); }; svg.onpointerleave=e=>{ if(e.pointerType==='mouse') put(n-1,false); }; svg.onblur=()=>put(n-1,false);
  svg.onkeydown=e=>{ const k={ ArrowLeft:-1, ArrowRight:1 }[e.key]; if(k){ e.preventDefault(); put(at+k,true); } };
}
function itemPrice(id, L){   // L：値段の記録。表がない時は null、読めなかった時は false
  const el=document.getElementById('pgraph'), it=itemById(id); if(!el||!it) return;
  if(L===false){ el.innerHTML='<div class="sgh"><h3>値段の推移</h3></div><p class="sgn">記録を読み込めませんでした</p>'; return; }
  if(!L||(it.buy==null&&it.sell==null&&!L.length)){ el.hidden=true; return; }
  const cut=L.length>=PRICE_MAX ? +dayStart(L.at(-1).created_at)+DAY : 0;
  el.hidden=false; drawPrice(el,priceDays(it,L,Math.max(+(MOCK?agoDays(364):PRICE_FROM),it.created_at?+dayStart(it.created_at):0,cut))); }

// 品目ごとの最近の動き。A：在庫の記録（まだ読めていない時は undefined）
function drawMng(it, A){
  const el=document.getElementById('mng'); if(!el) return;
  const S=A&&settle(A), last=S?.[0], n=last&&dayDiff(last.at), out=S&&(outOf(S).get(it.id)||0);
  const c=(t,v,s='')=>`<div><dt>${t}</dt><dd>${v}${s?`<small>${s}</small>`:''}</dd></div>`;
  el.innerHTML=c('最後に動いた日',!A?'…':last?md(new Date(last.at)):'記録なし',!last?'':n?`${n}日前`:'今日')+c('30日の販売数',!A?'…':String(out));
}
async function loadPrices(id){
  const w=document.getElementById('phw'), el=document.getElementById('phist'); if(!w) return;
  try{
    const L=await api.prices(id); if(!el.isConnected) return; itemPrice(id,L); if(!L) return;
    const d=(t,a,b)=>a===b ? '' : `<span>${t} ${yen(a)} → <b>${yen(b)}</b></span>`;
    el.innerHTML=L.length ? `<ul class="ph">${L.map(l=>`<li><span>${esc(new Date(l.created_at).toLocaleDateString('ja-JP',{year:'numeric',month:'numeric',day:'numeric'}))}</span><span class="num chg">${d('買値',l.buy_from,l.buy_to)}${d('売値',l.sell_from,l.sell_to)}</span></li>`).join('')}</ul>${MOCK?'<p class="sgn">この履歴は見本です。実際の記録ではありません</p>':''}` : '<div class="muted">値段の変更はまだありません</div>'; w.hidden=false;
  }catch(e){ if(!el.isConnected) return; el.innerHTML='<div class="muted">値段の履歴を読み込めませんでした</div>'; w.hidden=false; itemPrice(id,false); }
}
async function loadHist(id){
  const el=document.getElementById('hist'); if(!el) return;
  try{
    const A = await api.log(id), L = A.slice(0,30), it=itemById(id); if(!it || !el.isConnected) return;   // 履歴に出すのは新しい30件
    drawMng(it, A);
    el.innerHTML = L.length ? `<ul>${L.map(l=>`<li><span>${esc(new Date(l.created_at).toLocaleString('ja-JP',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}))}</span><span class="num">${l.delta?`<span class="d ${l.delta>0?'plus':'minus'}">${l.delta>0?'+':''}${l.delta}</span>　→ ${l.stock_after}`:l.stock_after==null?'空欄にした':`空欄から　→ ${l.stock_after}`}</span></li>`).join('')}</ul>` : '<div class="muted">まだ履歴はありません</div>';
  }catch(e){ el.innerHTML='<div class="muted">履歴を読み込めませんでした</div>'; }
}

/* ---------- edit item ---------- */
const SHOTS=[['全体','器をまるごと'],['図柄','柄に近づいて'],['刻印','裏返して裏の印を']];   // 写真のガイド。この順に撮る
async function editItem(idq){
  const [id, qs] = (idq||'').split('?');
  const dr = draft?.hash===location.hash ? draft : null; draft=null;   // シリーズを作って戻ってきた時の続き
  const isNew = id==='new';
  const pre = new URLSearchParams(qs||'');
  const base = dr ? dr.base : isNew ? { code:'', series_id: pre.get('s') || '', category:'', spec:'', buy:'', sell:'', stock:0, photos:[], memo:'', needs_check:'', color:'', color_est:false } : state.items.find(i=>i.id===id);
  if(!base) return go('/');
  const it = structuredClone(base);
  const cats = [...new Set([...CAT_ORDER, ...state.items.map(i=>i.category)])].filter(Boolean);
  $app.innerHTML = `
  <header class="bar"><div class="bar-row">
    <button class="back" id="bk">${ICON.back}キャンセル</button>
    <div class="bar-title">${isNew?'品目を追加':'品目を編集'}</div><div style="width:60px"></div>
  </div></header>
  <main><form class="form" id="f" autocomplete="off">
    <div class="sec">写真</div>
    <div class="phgrid" id="phs"></div>
    <ol class="shots" aria-label="撮る写真">${SHOTS.map(([t,h])=>`<li><b>${t}</b><small>${h}</small></li>`).join('')}</ol>
    <p class="hint">1枚目が一覧の表紙になります。×で外せます。</p>
    <div class="field"><label for="slbr">ブランド</label><select id="slbr"><option value="">未入力（分からない）</option>${state.brands.filter(b=>b.name!==UNSORTED).map(b=>`<option value="${b.id}">${esc(b.name)}</option>`).join('')}</select></div>
    <div class="field"><label id="sll">シリーズ</label><input type="hidden" name="series_id" value="${esc(seriesById(it.series_id)?it.series_id:'')}"><button type="button" class="slb" id="slb" aria-labelledby="sll slb"></button>
      <p class="hint">分からない欄は空のまま保存できます。後から「要確認」で探せます。</p></div>
    <div class="two">
      <div class="field"><label>品目</label><input name="category" list="cats" value="${esc(it.category)}" placeholder="カップ＆ソーサー"><datalist id="cats">${cats.map(c=>`<option value="${esc(c)}">`).join('')}</datalist></div>
      <div class="field"><label>仕様（サイズ・種類）</label><input name="spec" value="${esc(it.spec)}" placeholder="27cm / トリオ"></div>
    </div>
    <div class="three">
      <div class="field"><label>買値</label>${U('円',`<input name="buy" type="number" inputmode="numeric" min="0" max="999999999" step="1" value="${esc(it.buy)}" placeholder="未">`)}</div>
      <div class="field"><label>売値</label>${U('円',`<input name="sell" type="number" inputmode="numeric" min="0" max="999999999" step="1" value="${esc(it.sell)}" placeholder="未">`)}</div>
      <div class="field"><label>在庫</label>${U('個',`<input name="stock" type="number" inputmode="numeric" min="0" max="999999" step="1" value="${it.stock??''}" placeholder="未">`)}</div>
    </div>
    <div class="two">
      <div class="field"><label>色${it.color_est?'（写真から推定）':''}</label><select name="color"><option value="">未設定</option>${COLORS.map(([c])=>`<option ${it.color===c?'selected':''}>${c}</option>`).join('')}</select></div>
      <div class="field"><label>メモ</label><input name="memo" value="${esc(it.memo)}" placeholder="共箱 など"></div>
    </div>
    ${hasItemInfo()?`<details class="opt" ${Object.keys(iInfo(it)).some(k=>k!=='wish')?'open':''}><summary>形・用途・寸法・数量（任意）</summary><div class="opt-b">
      ${itemInfoFields(it)}
    </div></details>`:''}
    <div class="two">
      <div class="field"><label>要確認のメモ</label><input name="needs_check" value="${esc(it.needs_check)}" placeholder="空欄で解除"></div>
      <div class="field"><label>管理番号</label><input name="code" value="${esc(it.code)}" placeholder="自動で付けます" autocapitalize="characters" spellcheck="false"></div>
    </div>
    <div class="savebar"><button class="btn" type="submit" id="sv">保存</button></div>
    ${isNew?'':'<div class="actions"><button class="btn danger" type="button" id="del">この品目を削除</button></div>'}
  </form>
  <input type="file" id="cam" accept="image/*" capture="environment" hidden>
  <input type="file" id="lib" accept="image/*" multiple hidden>
  </main>`;
  const form=document.getElementById('f'); const up=picker(form);
  const drawPh = () => {
    if(!form.isConnected) return;   // 送信中に画面を離れた
    document.getElementById('phs').innerHTML = it.photos.map((p,k)=>`<div class="pi" ${bgS(p)}><button type="button" data-rm="${k}" aria-label="写真を外す">×</button>${k===0?'<span class="lead">表紙</span>':''}</div>`).join('')
      + `<button type="button" class="add" id="addcam">${ICON.cam}<span>撮影${SHOTS[it.photos.length]?`<small>${it.photos.length+1} ${SHOTS[it.photos.length][0]}</small>`:''}</span></button><button type="button" class="add" id="addlib">${ICON.plus}選択</button>`;
    document.querySelectorAll('[data-rm]').forEach(b=>b.onclick=()=>{ it.photos.splice(+b.dataset.rm,1); drawPh(); });
    document.getElementById('addcam').onclick=()=>document.getElementById('cam').click();
    document.getElementById('addlib').onclick=()=>document.getElementById('lib').click();
  };
  drawPh();
  const onFiles = async e => {
    const files=[...e.target.files]; e.target.value='';
    await up(files, p=>{ it.photos.push(p); drawPh(); });
  };
  document.getElementById('cam').onchange=onFiles; document.getElementById('lib').onchange=onFiles;
  formHelp(form, ()=>photoKeys(it.photos));
  if(dr){ Object.assign(it, dr.it); drawPh();
    for(const [k,v] of Object.entries(dr.fields)) if(form.elements[k]) form.elements[k].value=v;
    if(dr.open) form.querySelectorAll('details').forEach(d=>d.open=true); }
  const syncCat=()=>{ const c=form.elements.category.value, sc=form.querySelector('#saucer'); if(!sc) return;   // 品目に合わせて寸法の欄を替える。入力済みの直径は隠さない
    sc.hidden=!hasSaucer(c) && !form.elements.i_saucer.value; form.querySelector('#dialab').textContent=isMouth({ category:c })?'口径':'直径'; };
  form.elements.category.addEventListener('input',syncCat); syncCat();
  const slb=document.getElementById('slb'), slbr=document.getElementById('slbr'), sid=form.elements.series_id;   // series_id には、シリーズのid・「b:ブランドのid」（ブランドだけ分かる）・空 のどれかが入る
  const drawSl=()=>{ const v=sid.value, x=v.startsWith('b:')?null:seriesById(v), bid=x?x.brand_id:+v.slice(2)||0, on=x&&x.name!==UNSORTED, h=on&&heroOf(x), ok=h&&photoUrl(h);
    slbr.value=brandById(bid)?.name===UNSORTED||!bid?'':bid; const n=state.series.filter(s=>s.brand_id===+slbr.value&&s.name!==UNSORTED).length;
    slb.innerHTML=(on?`<span class="ph ${ok?'':'empty'}" ${ok?bgS(h):''}>${ok?'':'器'}</span>`:'')+`<span class="slt">${on?esc(x.name):`選ぶ<small>${slbr.value?`${n}件`:'ブランドで絞れます'}</small>`}</span><i>${on?'変更':ICON.next}</i>`; };
  slbr.onchange=()=>{ sid.value=slbr.value?'b:'+slbr.value:''; drawSl(); };
  drawSl();
  const makeSeries=(name,brand)=>{ if(up.busy()) return toast('写真を読み込み中です。少しお待ちください');
    draft={ hash:location.hash, base, it, name, brand, fields:Object.fromEntries([...new FormData(form)].filter(([,v])=>typeof v==='string')), open:!!form.querySelector('details[open]') };
    guard=null; go('/edit/s/new'); };
  slb.onclick=async()=>{ const r=await pickSeries(sid.value,+slbr.value||0); if(!r||!form.isConnected) return; if(r.make) return makeSeries(r.name,r.brand); sid.value=r.id; drawSl(); slb.focus({ preventScroll:true }); };
  let auto=null;   // 自動で付けた番号。押し直しても同じ番号を使う
  let stKey=null;   // 在庫の変更の印。返事が無くて押し直した時に、同じ変更だと分かるようにする
  form.onsubmit=async e=>{
    e.preventDefault(); if(up.busy()) return toast('写真を読み込み中です。少しお待ちください');
    const fd=new FormData(form), sv=document.getElementById('sv');
    if(isNew && !it.photos.length && !['category','spec','buy','sell','memo','needs_check','code','color'].some(k=>String(fd.get(k)||'').trim())) return toast(fd.get('series_id')?'品目・値段・写真のどれかを入れると保存できます':'まだ何も入力されていません。写真だけでも保存できます');
    try{
      Object.assign(it, { series_id:fd.get('series_id'), category:fd.get('category').trim(), spec:fd.get('spec').trim(), buy: fd.get('buy')===''?null:+fd.get('buy'), sell: fd.get('sell')===''?null:+fd.get('sell'),
        stock: fd.get('stock')==='' ? null : Math.max(0,+fd.get('stock')), memo:fd.get('memo').trim(), needs_check:fd.get('needs_check').trim(), code:fd.get('code').trim(), color_est: (fd.get('color')===base.color ? !!base.color_est : false), color:fd.get('color') });
      if(hasItemInfo()) it.info=readItemInfo(fd, base);
    }catch(err){ toast(err.message); showField(form, err.field); return; }
    sv.disabled=true;
    try{
      it.photos = await sendPhotos(it.photos, sv);
      if(!it.series_id || it.series_id.startsWith('b:')) it.series_id = await unsortedSeries(+it.series_id.slice(2)||0);
      if(!isNew && it.code===base.code && it.code.startsWith(UNSORTED_CODE+'-') && brandById(seriesById(it.series_id)?.brand_id)?.code!==UNSORTED_CODE) it.code='';   // ブランドが決まったら、仮の番号を正式な番号に替える
      if(!it.code){ const bid=seriesById(it.series_id).brand_id; if(auto?.bid!==bid) auto={ bid, code:await api.nextCode(bid) }; it.code=auto.code; }
      if(isNew){ it.id ||= crypto.randomUUID(); it.sort = Math.max(0,...state.items.map(i=>i.sort||0))+1; }
      else if(it.stock!==(base.stock??null)){ const from=base.stock??null, k=from+'>'+it.stock; if(stKey?.k!==k) stKey={ k, id:crypto.randomUUID() };
        await api.setStock(it.id, from, it.stock, stKey.id); base.stock=it.stock; stKey=null; }   // 在庫だけ済んで残りの保存に失敗しても、押し直しで二重に動かさない
      const saved = { ...(await api.saveItem(it, isNew?null:base)), stock:it.stock };
      await refreshAfter(()=>putLocal(state.items, saved)); guard=null; const ms=missingOf(saved); toast(ms.length?`保存しました（${ms.join('・')}は空欄）`:'保存しました'); leaveEdit('#/i/'+saved.id);
    }catch(err){
      if(err.code==='23505') auto=null;
      if('stockNow' in err){ stKey=null; base.stock=err.stockNow; form.elements.stock.value=err.stockNow??''; showField(form,'stock'); toast(err.message); }
      else toast('保存できませんでした：'+errMsg(err));
      sv.disabled=false; }
  };
  const del=document.getElementById('del');
  if(del) del.onclick=async()=>{
    if(!(await ask(`「${seriesById(it.series_id)?.name||''} ${itemTitle(it)}」を削除します。元に戻せません。`))) return;
    try{ await api.deleteItem(it.id); await refreshAfter(()=>{ state.items=state.items.filter(i=>i.id!==it.id); }); guard=null; toast('削除しました'); location.replace('#/s/'+it.series_id); }catch(err){ toast('削除できませんでした：'+errMsg(err)); }
  };
}

// シリーズが分からない品目の置き場所。ブランドだけ分かる時はそのブランドの、分からない時は「未分類」ブランドの「未分類」シリーズ
// 一覧のために積んだ履歴に、一覧なしで着いた時（読み直し・「進む」）は1つ戻す。残すと「キャンセル」が1回で効かない
const dropSpk = () => { if(history.state?.spk && !document.querySelector('.spk')) history.back(); };
addEventListener('popstate',dropSpk); dropSpk();
/* シリーズを写真から選ぶ。only があれば、そのブランドの分だけを出す。端末の「戻る」でも閉じるよう履歴を1つ積み、閉じる時に戻す。返り値：{id}・{make,name,brand}・取り消しは undefined */
const serHay = s => { const b=brandById(s.brand_id), si=sInfo(s); return norm([s.name,b?.name,bInfo(b).en,b?.code,si.en,si.code,s.memo,...itemsOf(s.id).map(i=>i.code)].filter(Boolean).join(' ')); };
function pickSeries(cur,only){ return new Promise(res=>{
  const el=document.createElement('div'); el.className='toc spk'; el.setAttribute('role','dialog'); el.setAttribute('aria-modal','true'); el.setAttribute('aria-label','シリーズを選ぶ');
  const all=state.series.filter(s=>s.name!==UNSORTED&&(!only||s.brand_id===only)).map(s=>({ s, hay:serHay(s), n:itemsOf(s.id).length })).sort((a,b)=>jaSort(a.s.name,b.s.name));
  const brands=state.brands.filter(b=>b.name!==UNSORTED);
  const recent=[...new Set([...state.items].filter(i=>i.created_at).sort((a,b)=>a.created_at<b.created_at?1:-1).map(i=>i.series_id))].map(id=>all.find(x=>x.s.id===id)).filter(x=>x&&named(x.s)).slice(0,6);
  let bid=only||0, q='', open=true;
  el.innerHTML=`<div class="toc-head"><div class="toc-title"><div><b>シリーズを選ぶ</b>${only?`<small>${esc(brandById(only).name)}</small>`:''}</div></div><button type="button" class="iconbtn" data-x aria-label="閉じる">×</button></div>
    <div class="spk-q">${ICON.search||''}<input type="search" id="spq" placeholder="${only?'名前・番号':'名前・ブランド・番号'}" aria-label="シリーズを検索" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search"></div>
    <div class="spk-b" id="spb" ${only?'hidden':''}></div><div class="toc-body" id="spl"></div>
    <div class="spk-f"><button type="button" class="btn ghost" data-none>分からない</button><button type="button" class="btn ghost" data-make>新しく作る</button></div>`;
  const $=x=>el.querySelector(x);
  const finish=v=>{ if(!open) return; open=false; removeEventListener('popstate',onPop); $app.inert=false; el.remove(); document.body.style.overflow=''; res(v); };
  let val, leaving=false; const onPop=()=>finish(val);
  const close=v=>{ if(leaving) return; leaving=true; val=v; history.back(); setTimeout(()=>finish(val),600); };
  el._close=()=>finish();
  const tile=({s,n},wb)=>{ const h=heroOf(s), ok=photoUrl(h); return `<button type="button" class="ftl" data-id="${esc(s.id)}" ${s.id===cur?'aria-current="true"':''}><span class="ph ${ok?'':'empty'}" ${ok?bgS(h):''}>${ok?'':'器'}</span><b>${esc(s.name)}</b><small>${wb?esc(shortB(brandById(s.brand_id)?.name||'')):n+'品目'}</small></button>`; };
  const sec=(t,l,wb)=>l.length?`<section><h4>${esc(t)}</h4><div class="spk-g">${l.map(x=>tile(x,wb)).join('')}</div></section>`:'';
  const draw=()=>{
    $('#spb').innerHTML=[{id:0,name:'すべて'},...brands].map(b=>`<button type="button" data-b="${b.id}" aria-pressed="${b.id===bid}">${esc(b.id?shortB(b.name):b.name)}</button>`).join('');
    const w=norm(q).split(' ').filter(Boolean), hit=w.length?all.filter(x=>w.every(t=>x.hay.includes(t))):all, inB=bid?hit.filter(x=>x.s.brand_id===bid):hit;
    let h='';
    if(w.length){ const other=bid&&!inB.length; h=sec(other?'ほかのブランド':`${inB.length}件`,other?hit:inB,1);
      if(!all.length||!hit.length) h=`<div class="empty-state"><b>「${esc(q.trim())}」は見つかりません</b>下の「新しく作る」で、この名前のシリーズを作れます</div>`; }
    else { if(!bid) h+=sec('最近登録した品のシリーズ',recent,1);
      h+=state.brands.filter(b=>!bid||b.id===bid).map(b=>sec(b.name,all.filter(x=>x.s.brand_id===b.id),0)).join(''); }
    $('#spl').innerHTML=h||'<div class="empty-state"><b>まだシリーズがありません</b>下の「新しく作る」で作れます</div>'; $('#spl').scrollTop=0; };
  $('#spq').oninput=e=>{ q=e.target.value; draw(); };
  $('#spq').onkeydown=e=>{ if(e.key==='Enter'&&!e.isComposing){ e.preventDefault(); e.target.blur(); } };
  el.onkeydown=e=>{ if(e.key==='Escape'&&!e.isComposing) close(); };
  el.onclick=e=>{ const t=e.target.closest('button'); if(!t) return;
    if(t.dataset.b!=null){ bid=+t.dataset.b; draw(); const on=$('#spb [aria-pressed=true]'); $('#spb').scrollLeft=on.offsetLeft-(el.clientWidth-on.offsetWidth)/2; }
    else if(t.dataset.id) close({ id:t.dataset.id });
    else if('none' in t.dataset) close({ id:bid?'b:'+bid:'' });
    else if('make' in t.dataset) close({ make:true, name:q.trim(), brand:bid });
    else if('x' in t.dataset) close(); };
  document.body.appendChild(el); document.body.style.overflow='hidden'; draw(); $('[data-x]').focus({ preventScroll:true });
  $app.inert=true; history.pushState({ spk:1 },'',location.hash); addEventListener('popstate',onPop);
}); }
async function unsortedSeries(bid){
  const find=()=>{ const b=bid ? brandById(bid) : state.brands.find(b=>b.name===UNSORTED); return { b, s:b && state.series.find(s=>s.brand_id===b.id && s.name===UNSORTED) }; };
  let { b, s }=find(); if(s) return s.id;
  try{
    if(!b){ b=await api.saveBrand({ name:UNSORTED, code:UNSORTED_CODE, sort:999 }); putLocal(state.brands,{ info:{}, ...b }); }
    s=await api.saveSeries({ id:crypto.randomUUID(), brand_id:b.id, name:UNSORTED, memo:'', hero_photo:'', sort:9999 }, null); putLocal(state.series, s); return s.id;
  }catch(e){ if(e?.code!=='23505') throw e;   // 他の端末が先に作っていた
    await reload(); ({ b, s }=find()); if(s) return s.id; throw e; }
}

/* ---------- 入力欄の共通動作 ---------- */
// ・Enterで保存されない（次の欄へ進む）・説明文の欄は文字量に合わせて伸びる
// ・変更したままキャンセルしたら確認する
// 写真は選んだ時に端末内で縮めておき、「保存」を押した時に初めて送る（使わなかった写真を残さない）
async function preparePhoto(file){
  const b=await shrink(file,1280,0.8);
  if(!b || (b===file && !(/^image\/(jpeg|png|webp)$/.test(file.type) && file.size<5e6))) throw new Error('この写真は読み込めませんでした');
  return { blob:b, url:URL.createObjectURL(b) };
}
function picker(form){
  let n=0;
  const run=async(files, add)=>{ if(!files.length) return; const sv=form.querySelector('#sv'); n++; sv.disabled=true;
    let bad=0; for(const f of files){ try{ add(await preparePhoto(f)); }catch(err){ bad++; } }
    if(!--n) sv.disabled=false;
    if(bad && form.isConnected) toast(`${bad}枚は読み込めませんでした。別の写真でお試しください`); };
  run.busy=()=>n>0; return run;
}
async function sendPhotos(list, sv){   // まだ送っていない写真だけ送り、保管名の一覧を返す
  const total=list.filter(p=>p?.blob&&!p.done).length; let k=0; const out=[];
  try{ for(const p of list){ if(!p?.blob){ out.push(p); continue; } if(!p.done) sv.textContent=`写真を送信中… ${++k}/${total}`; out.push(await api.upload(p)); } }
  finally{ sv.textContent='保存'; }
  return out;
}
const photoKeys = l => JSON.stringify(l.map(p=>p?.blob?p.url:p));
function showField(form, name){ const el=name&&form.elements[name]; if(!el) return; const d=el.closest('details'); if(d) d.open=true; el.focus(); }
function formHelp(f, extra){
  const snap=()=>JSON.stringify([...new FormData(f)].filter(([,v])=>typeof v==='string'))+(extra?extra():'');
  const first=snap(); guard={ hash:location.hash, dirty:()=>snap()!==first };
  f.addEventListener('invalid',e=>{ const d=e.target.closest('details'); if(d) d.open=true; },true);   // 閉じた欄の入力ミスも見えるように
  const fields=()=>[...f.querySelectorAll('input:not([type=hidden]):not([type=checkbox]),select,textarea')].filter(e=>e.offsetParent&&!e.disabled);
  f.addEventListener('keydown',e=>{
    if(e.key!=='Enter'||e.isComposing||e.target.tagName==='TEXTAREA'||e.target.tagName==='BUTTON') return;
    e.preventDefault(); const l=fields(), k=l.indexOf(e.target); if(l[k+1]) l[k+1].focus(); else e.target.blur();
  });
  f.querySelectorAll('input:not([type=date]):not([type=file])').forEach(e=>{ if(!e.enterKeyHint) e.enterKeyHint='next'; });
  const grow=t=>{ t.style.height='auto'; t.style.height=Math.min(t.scrollHeight+2,window.innerHeight*0.6)+'px'; };
  f.querySelectorAll('textarea').forEach(t=>{ grow(t); t.addEventListener('input',()=>grow(t)); });
  f.querySelectorAll('details').forEach(d=>d.addEventListener('toggle',()=>d.querySelectorAll('textarea').forEach(grow)));
  document.getElementById('bk').onclick=async()=>{ if(snap()!==first && !(await ask('変更が保存されていません。破棄して戻りますか？','破棄して戻る'))) return; guard=null; history.back(); };
}

/* ---------- edit series ---------- */
const blankName = (bid, id) => { const used=new Set(state.series.filter(x=>x.brand_id===bid && x.id!==id).map(x=>x.name)); let n=NONAME, k=2; while(used.has(n)) n=`${NONAME} ${k++}`; return n; };   // 同じブランドに同じ名前は置けないので番号を付ける
function editSeries(id){
  const isNew = id==='new';
  const base = isNew ? { brand_id: draft?.brand || state.brand || state.brands[0]?.id, name:draft?.name||'', memo:'', hero_photo:'' } : seriesById(id);
  if(!base) return go('/');
  const s = structuredClone(base);
  const photos = isNew ? [] : [...new Set(itemsOf(id).flatMap(i=>i.photos||[]))];
  $app.innerHTML = `
  <header class="bar"><div class="bar-row">
    <button class="back" id="bk">${ICON.back}キャンセル</button>
    <div class="bar-title">${isNew?'シリーズを追加':'シリーズを編集'}</div><div style="width:60px"></div>
  </div></header>
  <main><form class="form" id="f" autocomplete="off">
    <div class="field"><label>ブランド</label><select name="brand_id">${state.brands.map(b=>`<option value="${b.id}" ${b.id===s.brand_id?'selected':''}>${esc(b.name)}</option>`).join('')}<option value="new">＋ 新しいブランド…</option></select></div>
    <div class="two" id="nb" hidden>
      <div class="field"><label>ブランド名</label><input name="bname" placeholder="ロイヤルコペンハーゲン"></div>
      <div class="field"><label>管理番号の頭（英字2〜3）</label><input name="bcode" placeholder="RC" maxlength="4" autocapitalize="characters" spellcheck="false" style="text-transform:uppercase"></div>
    </div>
    <div class="field"><label>シリーズ名</label><input name="name" placeholder="空欄なら「名称未入力」で保存" value="${esc(s.name)}"></div>
    <div class="field"><label>メモ（アンティーク等・タイルに表示）</label><input name="memo" value="${esc(s.memo)}"></div>
    ${hasDesc()?`<div class="field"><label>説明文（カタログ・出品文に使います）</label><textarea name="description" rows="5">${esc(s.description||'')}</textarea></div>`:''}
    ${hasInfo()?seriesInfoFields(s):''}
    <div class="sec">表紙写真</div>
    <div class="phgrid" id="hero"></div>
    <div class="savebar"><button class="btn" type="submit" id="sv">保存</button></div>
    ${isNew?'':'<div class="actions"><button class="btn danger" type="button" id="del">このシリーズを削除</button></div>'}
  </form><input type="file" id="lib" accept="image/*" hidden></main>`;
  const form=document.getElementById('f'); const up=picker(form);
  const drawHero = () => {
    if(!form.isConnected) return;
    if(s.hero_photo && !photos.includes(s.hero_photo)) photos.unshift(s.hero_photo);
    const opts = photos;
    document.getElementById('hero').innerHTML = opts.map((p,k)=>`<div class="pi" ${bgS(p)} data-pick="${k}" style="cursor:pointer;${p===s.hero_photo?'outline:3px solid var(--gold);outline-offset:2px':''}">${p===s.hero_photo?'<span class="lead">表紙</span>':''}</div>`).join('')
      + `<button type="button" class="add" id="up">${ICON.cam}写真を追加</button>`;
    document.querySelectorAll('[data-pick]').forEach(d=>d.onclick=()=>{ const p=opts[+d.dataset.pick]; s.hero_photo = s.hero_photo===p ? '' : p; drawHero(); });
    document.getElementById('up').onclick=()=>document.getElementById('lib').click();
  };
  drawHero();
  document.getElementById('lib').onchange=async e=>{ const f=e.target.files[0]; e.target.value=''; if(f) await up([f], p=>{ s.hero_photo=p; drawHero(); }); };
  const sel=document.querySelector('[name=brand_id]');
  sel.onchange=()=>{ document.getElementById('nb').hidden = sel.value!=='new'; };
  formHelp(document.getElementById('f'), ()=>photoKeys([s.hero_photo||'']));
  let made=null;   // 作成済みのブランド。シリーズの保存だけ失敗した時に作り直さない
  form.onsubmit=async e=>{
    e.preventDefault(); if(up.busy()) return toast('写真を読み込み中です。少しお待ちください');
    const fd=new FormData(e.target); const sv=document.getElementById('sv'); sv.disabled=true;
    try{
      let bid = fd.get('brand_id');
      if(bid==='new'){
        const name=fd.get('bname').trim(), code=fd.get('bcode').trim().toUpperCase();
        if(!name || !/^[A-Z]{2,4}$/.test(code)) throw new Error('ブランド名と英字2〜4文字の頭文字を入れてください');
        if(made?.name!==name || made?.code!==code) made = { name, code, id:(await api.saveBrand({ name, code, sort: state.brands.filter(b=>b.name!==UNSORTED).length+1 })).id };
        bid=made.id;
      }
      Object.assign(s,{ brand_id:+bid, name:fd.get('name').trim()||blankName(+bid, s.id), memo:fd.get('memo').trim() });
      if(hasDesc()) s.description=(fd.get('description')||'').trim();
      if(hasInfo()) s.info=readSeriesInfo(fd, base);
      if(isNew) s.id ||= crypto.randomUUID();
      if(isNew) s.sort = Math.max(0,...state.series.filter(x=>x.name!==UNSORTED).map(x=>x.sort||0))+1;
      s.hero_photo = (await sendPhotos([s.hero_photo||''], sv))[0];
      const saved = await api.saveSeries(s, isNew?null:base);
      await refreshAfter(()=>{ if(made) putLocal(state.brands,{ sort:state.brands.length+1, info:{}, ...made }); putLocal(state.series, saved); }); guard=null; state.brand = saved.brand_id;
      if(draft){ draft.fields.series_id=saved.id; toast('シリーズを作りました。品目の入力に戻ります'); history.back(); return; }
      toast('保存しました'); leaveEdit('#/s/'+saved.id);
    }catch(err){ toast('保存できませんでした：'+errMsg(err)); sv.disabled=false; }
  };
  const del=document.getElementById('del');
  if(del) del.onclick=async()=>{
    const n=itemsOf(id).length;
    if(!(await ask(`シリーズ「${s.name}」と、その品目 ${n} 件をすべて削除します。元に戻せません。`))) return;
    try{ await api.deleteSeries(id); await refreshAfter(()=>{ state.series=state.series.filter(x=>x.id!==id); state.items=state.items.filter(i=>i.series_id!==id); }); guard=null; toast('削除しました'); location.replace('#/c'); }catch(err){ toast('削除できませんでした：'+errMsg(err)); }
  };
}

/* ---------- menus ---------- */
function addMenu(){
  const el=document.createElement('div');
  el.className='sheet-wrap';
  el.innerHTML=`<div class="sheet"><button class="btn" data-a="i">品目を追加</button><button class="btn ghost" data-a="s">新しいシリーズを追加</button><button class="btn ghost" data-a="x" style="border-color:transparent">閉じる</button></div>`;
  document.body.appendChild(el);
  el.onclick=e=>{ const a=e.target.dataset?.a; if(e.target===el||a){ el.remove(); if(a==='i') go('/edit/i/new'); if(a==='s') go('/edit/s/new'); } };
}
// 取り扱い説明書。画面の動きを変えたら、ここも直す
const MANUAL=[
  ['品目を探す',['ホーム上の検索欄を押すと、「色」「値段」「種別」「ブランド」のボタンと写真が出ます。押すたびに絞り込まれます。各段で選べるのは1つで、もう一度押すと外れます。横に送ると続きがあります。','名前・番号・金額を打って探すこともできます。ボタンと一緒に使えます。「写真」「表」で見え方を切り替え、「やめる」で元の画面に戻ります。色を登録していない品は「色未入力」に出ます。','「写真で探す」（一覧では「写真」）を押して器を撮ると、似ているシリーズを近い順に出します。違うこともあるので、写真を見比べてください。新しい端末では、初めに途中の候補が出ます。確認が終わると並び直します。','ブランドから探す時は、ホームの「ブランド」を押し、ブランド名を押します。一覧の画面では、検索欄の下の「ブランド」で出し入れできます。','カップ＆ソーサーやプレートなど、形から探す時は「種別」を押します。ブランドと両方選ぶと、そのブランドの中だけを出します。','「ホーム」を押すと、検索やブランド・種別の選択をやめて、最初の画面に戻ります。シリーズごとに写真を並べて見る時は、ホームの下の方の「写真棚」を押します。']],
  ['並べ替える',['一覧と検索結果の上にある「安い順」「高い順」「名前順」「名前逆順」で並べ替えます。値段は売値で比べ、空欄の品は最後に出ます。「標準」で元の並びに戻ります。','写真棚は、並び順の欄から選びます。']],
  ['入荷希望',['品目ページの「入荷希望に入れる」を押すと、ホームの「入荷希望」の一覧に入ります。ほかの端末にも出ます。','もう一度押すと外れます。入荷しても自動では外れません。入れた後に在庫が増えると、ホームのカードに赤い丸が付きます。外すと消えます。']],
  ['在庫を増やす・減らす',['品目ページの在庫の「＋」「−」を1回押すと、1つ変わります。押した時点で保存されます。','減らした数はすべて「販売数」、増やした数は「入荷数」に数えます。破損や数え間違いで減らした分も、販売数に入ります。','編集画面で在庫を空欄にしたり、空欄に数を入れたりした分は、販売数にも入荷数にも数えません。']],
  ['品目を登録する',['ホームの「商品」（一覧では「登録」）→「品目を追加」を押します。','先にブランドを選ぶと、シリーズはそのブランドの分だけが写真で並びます。無い時は「新しく作る」を押します。','写真は、1 全体・2 図柄・3 刻印の順に撮ります。1枚目が一覧の表紙になります。','必須の欄はありません。分からない欄は空のまま保存でき、後から「要確認」で探せます。','管理番号は自動で付きます。','カップ＆ソーサーは「形・用途・寸法・数量（任意）」に、ソーサーの直径も入れられます。']],
  ['カップの形（リー・ピオニーなど）',()=>shapesHtml()],
  ['直す・消す',['品目ページ右上の鉛筆を押すと、編集できます。直したら「保存」を押してください。','編集している間に、ほかの端末で在庫が変わると、在庫を直して保存する時に知らせます。欄に今の数が入るので、確かめて直してから、もう一度保存してください。','削除は編集画面の一番下です。消す前に取った控えがあれば、消した品目を戻せます。控えが無いと戻せません。']],
  ['出品文を作る',['品目ページの「出品用の説明文」を開きます。','実物を見て、商品の状態・裏印・付属品を選ぶと、説明文をコピーできます。','店舗共通の文は、ホームの一番下の「設定・控え」→「出品文の定型文」で決めます。']],
  ['ホームのランキング',['販売数・入荷数・在庫数の上位5品目が出ます。「上位50品目を見る」で続きを見られます。','「7日」「30日」「90日」「150日」で、数える期間を変えられます。']],
  ['品目ページの数字',[['粗利率','売値のうち、利益が占める割合です。（売値−買値）÷売値で計算します。買値8,500円・売値17,000円なら50%です。シリーズの画面にも出ます。買値か売値が空欄の時や、売値が0円の時は「—」です'],['最後に動いた日','在庫を最後に増減した日'],['30日の販売数','この30日に減らした数の合計'],['在庫の履歴','増減した日時と数。新しい順に30件まで出ます'],['値段の変更履歴','買値・売値を変えた日と、前後の値段']]],
  ['値段の推移を見る',['品目ページの「値段の推移」に、売値（赤）と買値（青）の動きが1本ずつ出ます。1点あたりの値段で、在庫数はかけていません。','期間は、30日・90日・150日・1年で切り替えられます。','線を指でなぞると、その日の値段が出ます。',`記録は${md(PRICE_FROM)}からです。値段を変えるまでは、横にまっすぐな線です。`]],
  ['ホームの項目',[['ランキング','販売数・入荷数・在庫数の上位50品目。販売数と入荷数は、7日・30日・90日・150日で切り替えられます'],['動いた品','この30日に在庫が増減した品'],['デッド在庫',`${DEADS[0]}日以上、在庫が動いていない品。在庫の記録を${md(LOG_FROM)}に始めたので、出始めるのは${md(DEAD_FROM)}ごろです`],['補充の候補','この30日で2点以上売れ、残りが販売数以下の品'],['今日の登録','今日登録した品'],['在庫なし','在庫が0の品'],['要確認','空欄がある品と、要確認のメモがある品'],['値段の変更','この30日に基本の値段を変えた品'],['見分け','入力内容が同じで、区別がつかない品'],['写真なし','写真が付いていない品'],['写真棚','シリーズの写真が並ぶカタログ。ブランドを選んでいれば、そのブランドから開きます'],['設定・控え','最新の状態にする、出品文の定型文、データの書き出しなど']]],
  ['控えを取る',['ホームの一番下の「設定・控え」→「データを書き出す（控え）」で保存します。「全データ」は控え用、「CSV」は表計算用です。','写真の画像は入りません。','品目やシリーズを間違って消した時は、「設定・控え」→「消した品目を控えから戻す」で、保存した「全データ」のファイルを選びます。消した品目だけが戻り、今ある品目は変わりません。控えを取った後に登録した品は戻せません。']],
  ['困った時',[['新しい画面にならない','アプリを一度閉じて、開き直します'],['ほかの端末の変更が出ない','ホームの一番下の「設定・控え」→「最新の状態にする」を押します'],['合言葉を聞かれた','店の合言葉を入れます']]]];
// カップの形：[ブランド, 形, 用途, 見た目, 例の写真]。見た目は店の写真で確かめたもの、名前と用途の出典は docs/description-sources.md。写真が空なら、その形を登録した品の写真を使う
const SHAPES=[
  ['ウェッジウッド','リー','紅茶・コーヒー兼用','丸みのある胴に、低い台が付いた形。口はあまり開きません。','WW_p005.jpg'],
  ['ウェッジウッド','ピオニー','紅茶用','浅めで、口が外へ大きく開いた形。持ち手は縁より高く、くるりと巻いています。','WW_p006.jpg'],
  ['ウェッジウッド','ボンド','コーヒー用','まっすぐな筒の形。','WW_p014.jpg'],
  ['コペンハーゲン・ヘレンド','ティーカップ','紅茶用','浅くて口が広い形。仕様が「浅型」の品は、この形です。','RC_p005.jpg'],
  ['コペンハーゲン・ヘレンド','コーヒーカップ','コーヒー用','背が高く、口が狭い形。仕様が「深型」の品は、この形です。','RC_p004.jpg'],
  ['大倉陶園','モーニング碗皿','モーニング用','たっぷり入る、大きめのカップ。','OK_p000.jpg'],
  ['大倉陶園','ティー・コーヒー碗皿','紅茶・コーヒー兼用','浅めで、口が広い形。','OK_p005.jpg'],
  ['大倉陶園','コーヒー碗皿','コーヒー用','ティー・コーヒー碗皿より深い形。','OK_p017.jpg'],
  ['マイセン','ノイアー・アウスシュニット','紅茶・コーヒー兼用','縁が波形のカップ。',''],
  ['ヘレンド','デミタスカップ','コーヒー用','小さなコーヒーカップ。','']];
const shapePhoto = ([b,k,,,p]) => p || state.items.find(i=>iInfo(i).shape===k && i.photos?.length && b.includes(brandById(seriesById(i.series_id)?.brand_id)?.name))?.photos[0] || '';
const shapesHtml = () => `<p>編集画面の「形の名前」に入れる名前です。名前が分からない形や、ここに無い形は、空欄のままで構いません。</p>`+SHAPES.map(x=>{ const p=shapePhoto(x); return `<div class="shp"><span class="ph ${p?'':'empty'}" ${bgS(p)}>${p?'':'写真なし'}</span><div><small>${x[0]}</small><b>${x[1]}</b><i>${x[2]}</i><p>${x[3]}</p></div></div>`; }).join('');
function manualSheet(){
  const el=document.createElement('div'); el.className='toc man'; el.setAttribute('role','dialog'); el.setAttribute('aria-label','取り扱い説明書');
  el.innerHTML=`<div class="toc-head"><div class="toc-title"><div><b>取り扱い説明書</b><small>見たい項目を押すと開きます</small></div></div><button class="iconbtn" data-x aria-label="閉じる">×</button></div>
    <div class="toc-body">${MANUAL.map(([t,l])=>`<details><summary>${t}</summary>${typeof l==='function' ? l() : Array.isArray(l[0]) ? `<dl>${l.map(([a,b])=>`<dt>${a}</dt><dd>${b}</dd>`).join('')}</dl>` : `<ul>${l.map(x=>`<li>${x}</li>`).join('')}</ul>`}</details>`).join('')}</div>`;
  const back=document.activeElement, close=()=>{ el.remove(); document.body.style.overflow=''; back?.focus?.({ preventScroll:true }); };
  document.body.appendChild(el); document.body.style.overflow='hidden';
  const x=el.querySelector('[data-x]'); x.onclick=close; x.focus({ preventScroll:true }); el.onkeydown=e=>{ if(e.key==='Escape') close(); };
}
function menu(){
  const el=document.createElement('div'); el.className='sheet-wrap';
  el.innerHTML=`<div class="sheet"><p class="askmsg num">品目 ${state.items.length}件 ／ シリーズ ${state.series.length}件</p>
    <button class="btn" data-a="r">最新の状態にする</button>
    <button class="btn ghost" data-a="s">新しいシリーズを追加</button>
    <button class="btn ghost" data-a="f">出品文の定型文</button>
    <button class="btn ghost" data-a="b">データを書き出す（控え）</button>
    ${MOCK?'':'<button class="btn ghost" data-a="t">消した品目を控えから戻す</button>'}
    ${MOCK?'':'<button class="btn ghost" data-a="p">使っていない写真を整理</button>'}
    ${MOCK?'<button class="btn ghost" data-a="m">お試しの変更をリセット</button>':'<button class="btn ghost" data-a="o">この端末からログアウト</button>'}
    <button class="btn ghost" data-a="x" style="border-color:transparent">閉じる</button></div>`;
  document.body.appendChild(el);
  el.onclick=async e=>{ const a=e.target.dataset?.a; if(!(e.target===el||a)) return; el.remove();
    if(a==='r'){ await safe(reload); render(); toast('最新の状態にしました'); }
    if(a==='s') go('/edit/s/new');
    if(a==='f') settingsSheet();
    if(a==='b') exportSheet();
    if(a==='p') unusedSheet();
    if(a==='t') pickBackup();
    if(a==='m'){ try{localStorage.removeItem('tw_mock_db4');}catch(_){} location.reload(); }
    if(a==='o'){ if(await ask('この端末からログアウトします。次回は合言葉が必要です。','ログアウト',false)){ await api.logout(); location.reload(); } }
  };
}

// 控えの書き出し。先に全データを読み、ボタンを押した瞬間に渡す（iPhoneは押した直後でないと共有を開けない）
const csvCell = v => { let t=String(v??''); if(typeof v==='string' && /^[=+\-@\t\r]/.test(t)) t="'"+t; return /[",\r\n]/.test(t) ? '"'+t.replace(/"/g,'""')+'"' : t; };
function toCsv(d){
  const S=new Map(d.series.map(s=>[s.id,s])), B=new Map(d.brands.map(b=>[b.id,b]));
  const rows=[['管理番号','ブランド','シリーズ','品目','仕様','色','買値','売値','在庫','メモ','要確認','写真']];
  for(const i of [...d.items].sort((a,b)=>String(a.code).localeCompare(b.code))){ const s=S.get(i.series_id), b=B.get(s?.brand_id);
    rows.push([i.code,b?.name,s?.name,i.category,i.spec,i.color,i.buy,i.sell,i.stock,i.memo,i.needs_check,(i.photos||[]).join(' ')]); }
  return '\ufeff'+rows.map(r=>r.map(csvCell).join(',')).join('\r\n');
}
async function exportSheet(){
  const el=document.createElement('div'); el.className='sheet-wrap';
  el.innerHTML=`<div class="sheet"><p class="askmsg">データを読み込んでいます…</p><button class="btn" data-a="json" disabled>控えを保存（全データ）</button><button class="btn ghost" data-a="csv" disabled>表計算用を保存（CSV）</button><button class="btn ghost" data-a="x" style="border-color:transparent">閉じる</button></div>`;
  document.body.appendChild(el); const msg=el.querySelector('.askmsg'); let files=null;
  el.onclick=async e=>{ const a=e.target.dataset?.a; if(e.target===el||a==='x') return el.remove(); if(!files||!files[a]) return;
    const f=files[a];
    if(matchMedia('(pointer: coarse)').matches && navigator.canShare?.({files:[f]})){ try{ await navigator.share({files:[f]}); }catch(err){ if(err.name!=='AbortError') toast('保存できませんでした：'+errMsg(err)); } return; }
    const u=URL.createObjectURL(f), l=document.createElement('a'); l.href=u; l.download=f.name; document.body.appendChild(l); l.click(); l.remove(); setTimeout(()=>URL.revokeObjectURL(u),6e4); };
  try{
    const d=await api.exportAll(); const n=new Date(), day=new Date(n-n.getTimezoneOffset()*6e4).toISOString().slice(0,10);
    files={ json:new File([JSON.stringify({ app:'utsuwa-catalog', exported_at:n.toISOString(), ...d })],`utsuwa-catalog-${day}.json`,{type:'application/json'}),
      csv:new File([toCsv(d)],`utsuwa-catalog-${day}.csv`,{type:'text/csv'}) };
    msg.textContent=`品目 ${d.items.length}件・シリーズ ${d.series.length}件・在庫履歴 ${d.stock_log.length}件・値段の変更 ${d.price_log.length}件。買値を含むので保管先に注意してください（写真の画像は含みません）`;
    el.querySelectorAll('button[disabled]').forEach(b=>b.disabled=false);
  }catch(e){ msg.textContent='読み込めませんでした：'+errMsg(e); }
}

// 控え（全データ）から、消した品目を戻す
function pickBackup(){
  const f=document.createElement('input'); f.type='file'; f.accept='application/json,.json'; f.hidden=true; f.id='bkfile'; document.body.appendChild(f);
  f.oncancel=()=>f.remove(); f.onchange=()=>{ const x=f.files[0]; f.remove(); if(x) restoreSheet(x); }; f.click();
}
async function restoreSheet(file){
  let d; try{ d=JSON.parse(await file.text()); }catch(e){ return toast('控えのファイルを読めませんでした'); }
  if(d?.app!=='utsuwa-catalog' || !['brands','series','items','stock_log'].every(k=>Array.isArray(d[k]))) return toast('「控えを保存（全データ）」で作ったファイルを選んでください');
  try{ await reload(); }catch(e){ return toast('読み込めませんでした：'+errMsg(e)); }
  const have=new Set(state.items.map(i=>i.id)), S=new Map(d.series.map(s=>[s.id,s])), list=d.items.filter(i=>!have.has(i.id)).sort((a,b)=>String(a.code).localeCompare(b.code)), on=new Set(list.map(i=>i.id)), day=new Date(d.exported_at);
  const el=document.createElement('div'); el.className='toc unused rst'; el.setAttribute('role','dialog'); el.setAttribute('aria-label','控えから戻す');
  el.innerHTML=`<div class="toc-head"><div class="toc-title"><div><b>控えから戻す</b><small>${isNaN(day)?'':`${day.getFullYear()}年${md(day)}の控え・`}今は無い品目 ${list.length}件</small></div></div><button class="iconbtn" data-x aria-label="閉じる">×</button></div>
    <div class="toc-body"><p class="hint">${list.length?'控えを取った後に消した品目です。戻さないものは、押して印を外してください。今ある品目の値段や在庫は変わりません。値段の変更履歴は戻りません。':'控えにある品目は、すべて今もあります。戻すものはありません。'}</p>${list.map(i=>`<label class="rsr"><input type="checkbox" checked value="${esc(i.id)}"><span><b>${esc(S.get(i.series_id)?.name||'')}</b><small>${esc(i.code)}　${esc(itemTitle(i))}　在庫 ${i.stock??'未'}</small></span></label>`).join('')}</div>
    <div class="up-foot"><button class="btn" id="rsd"></button></div>`;
  document.body.appendChild(el); document.body.style.overflow='hidden';
  const go2=el.querySelector('#rsd'), close=()=>{ el.remove(); document.body.style.overflow=''; }, draw=()=>{ go2.disabled=!on.size; go2.textContent=on.size?`${on.size}件を戻す`:'戻すものはありません'; };
  el.querySelector('[data-x]').onclick=close; draw();
  el.onchange=e=>{ e.target.checked?on.add(e.target.value):on.delete(e.target.value); draw(); };
  go2.onclick=async()=>{ go2.disabled=true; go2.textContent='戻しています…';
    try{ const r=await api.restore(d,on); await safe(reload); close(); render(); toast(`${r.n}件を戻しました`+(r.skip.length?`。${r.skip.join('・')}は同じ番号が使われているため戻せません`:'')); }
    catch(e){ toast('戻せませんでした：'+errMsg(e)); draw(); } };
}

// 使っていない写真の整理
async function unusedSheet(){
  const el=document.createElement('div'); el.className='toc unused';
  el.innerHTML=`<div class="toc-head"><div class="toc-title"><div><b>使っていない写真</b><small id="ups">調べています…</small></div></div><button class="iconbtn" data-x aria-label="閉じる">×</button></div>
    <div class="toc-body"><p class="hint">どの品目・シリーズにも付いていない写真です。残したい写真は、押して印を外してください。追加から3時間以内の写真は出ません。</p><div class="phgrid" id="upg"></div></div>
    <div class="up-foot"><button class="btn danger" id="upd" disabled>削除する</button></div>`;
  document.body.appendChild(el); document.body.style.overflow='hidden';
  const close=()=>{ el.remove(); document.body.style.overflow=''; }; el.querySelector('[data-x]').onclick=close;
  const info=el.querySelector('#ups'), grid=el.querySelector('#upg'), del=el.querySelector('#upd'); let list=[], on=new Set();
  const draw=()=>{ const mb=list.reduce((a,f)=>a+f.size,0)/1048576;
    info.textContent=list.length?`${list.length}枚・${mb.toFixed(1)}MB`:'ありません';
    grid.innerHTML=list.map((f,k)=>`<button type="button" class="pi ${on.has(f.path)?'on':''}" ${bg(f.path)} data-k="${k}" aria-pressed="${on.has(f.path)}" aria-label="写真${k+1}"><span class="lead">${esc(new Date(f.at).toLocaleString('ja-JP',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}))}</span></button>`).join('');
    grid.querySelectorAll('[data-k]').forEach(b=>b.onclick=()=>{ const p=list[+b.dataset.k].path; on.has(p)?on.delete(p):on.add(p); draw(); });
    del.disabled=!on.size; del.textContent=on.size?`印を付けた${on.size}枚を削除`:'削除する'; };
  const load=async()=>{ list=await api.unusedPhotos(); on=new Set(list.map(f=>f.path)); draw(); };
  del.onclick=async()=>{ const n=on.size; if(!(await ask(`${n}枚の写真を完全に削除します。元に戻せません。`))) return;
    del.disabled=true; del.textContent='削除しています…';
    try{ const d=await api.removePhotos([...on]); toast(d===n?`${d}枚を削除しました`:`${n}枚のうち${d}枚を削除しました`); await load(); }catch(e){ toast('削除できませんでした：'+errMsg(e)); draw(); } };
  try{ await load(); }catch(e){ info.textContent='読み込めませんでした：'+errMsg(e); }
}

/* ---------- login & boot ---------- */
function viewLogin(msg=''){
  $app.innerHTML = `<div class="login">
    <svg class="fude big" role="img" aria-label="伏見堂"><use href="#fushimido"/></svg><div class="sub">器カタログ　買値・売値・在庫</div>
    <div class="ornament"></div>
    <form id="lf"><input type="password" id="pw" placeholder="合言葉" autocomplete="current-password" required>
    <button class="btn" type="submit">入る</button><div class="err">${esc(msg)}</div></form></div>`;
  document.getElementById('lf').onsubmit=async e=>{
    e.preventDefault(); const pw=document.getElementById('pw').value;
    try{ await api.login(pw); }catch(err){ return viewLogin(err.code==='invalid_credentials'||err.status===400 ? '合言葉が違います' : err.status===429 ? '試した回数が多すぎます。少し待ってからお試しください' : '通信できませんでした。電波を確かめてください'); }
    await boot();
  };
}
async function safe(fn){ try{ return await fn(); }catch(e){ toast('読み込めませんでした：'+(e.message||e)); } }
async function boot(){
  loadPref();
  $app.innerHTML='<div class="loading">LOADING</div>';
  if(!api) api = MOCK ? mockApi() : await supaApi();
  if(!(await api.session())) return viewLogin();
  try{ await reload(); }
  catch(e){ if(/JWT|auth|401|permission/i.test(e.message||'')) return viewLogin(); $app.innerHTML=`<div class="empty-state"><b>読み込めませんでした</b>${esc(e.message||e)}<br><br><button class="btn ghost" onclick="location.reload()">再読み込み</button></div>`; return; }
  render();
}
// アプリに戻った時：データが変わっていた時だけ、表示位置と入力を保ったまま描き直す
document.addEventListener('visibilitychange', async ()=>{
  if(document.visibilityState!=='visible' || !state.loaded || guard) return;
  const snap=()=>JSON.stringify([state.brands,state.series,state.items]), before=snap();
  await safe(reload);
  if(guard || snap()===before) return;
  if(document.getElementById('results')) drawResults(); else render();
});
if('serviceWorker' in navigator && !MOCK) navigator.serviceWorker.register('sw.js').catch(()=>{});
boot();
