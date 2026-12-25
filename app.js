// 器カタログ — 買値・売値・在庫カタログ
const CFG = window.APP_CONFIG || {};
const MOCK = new URLSearchParams(location.search).has('mock') || !CFG.supabaseUrl;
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
  menu:'<svg viewBox="0 0 24 24"><path d="M5 7h14M5 12h14M5 17h14"/></svg>',
};
function ask(msg, okLabel='削除する', danger=true){
  return new Promise(res=>{
    const el=document.createElement('div'); el.className='sheet-wrap';
    el.innerHTML=`<div class="sheet"><p class="askmsg"></p><button class="btn ${danger?'dangerfill':''}" data-a="ok"></button><button class="btn ghost" data-a="no">やめる</button></div>`;
    el.querySelector('.askmsg').textContent=msg; el.querySelector('[data-a=ok]').textContent=okLabel;
    document.body.appendChild(el);
    el.onclick=e=>{ const a=e.target.dataset?.a; if(e.target===el||a){ el.remove(); res(a==='ok'); } };
  });
}
function toast(msg){ const t=document.getElementById('toast'); t.textContent=msg; t.classList.add('show'); clearTimeout(t._h); t._h=setTimeout(()=>t.classList.remove('show'),2200); }
function photoUrl(p){
  if(!p) return '';
  if(/^https:\/\//.test(p)) return p;
  if(/^[\w.-]+\.(jpe?g|png|webp)$/i.test(p) && !p.includes('/')) return 'photos/' + encodeURIComponent(p);
  if(!MOCK && CFG.supabaseUrl) return CFG.supabaseUrl + '/storage/v1/object/public/photos/' + p.split('/').map(encodeURIComponent).join('/');
  return '';
}
const bg = p => { const u=photoUrl(p); return u ? `style="background-image:url('${u.replace(/'/g,'%27')}')"` : ''; };

/* ---------- data layer ---------- */
const state = { brands:[], series:[], items:[], brand:null, q:'', cat:'', onlyStock:false, onlyCheck:false, loaded:false };
let api;

function mockApi(){
  let db;
  const key='tw_mock_db';
  return {
    async session(){ return true; },
    async login(){ return true; },
    async logout(){},
    async load(){
      if(!db){ try{ db=JSON.parse(localStorage.getItem(key)); }catch(e){} }
      if(!db){ db = await (await fetch('mock.json')).json(); db.log=[]; }
      return structuredClone(db);
    },
    _save(){ try{ localStorage.setItem(key, JSON.stringify(db)); }catch(e){} },
    async adjust(id, d){ const it=db.items.find(i=>i.id===id); it.stock=Math.max(0,(it.stock||0)+d); db.log.unshift({item_id:id,delta:d,stock_after:it.stock,created_at:new Date().toISOString()}); this._save(); return it.stock; },
    async log(id){ return db.log.filter(l=>l.item_id===id).slice(0,30); },
    async saveItem(it){ if(it.id){ Object.assign(db.items.find(i=>i.id===it.id), it); } else { it.id='i'+Date.now(); db.items.push(it); } this._save(); return it; },
    async deleteItem(id){ db.items=db.items.filter(i=>i.id!==id); this._save(); },
    async saveSeries(s){ if(s.id){ Object.assign(db.series.find(x=>x.id===s.id), s); } else { s.id='s'+Date.now(); db.series.push(s); } this._save(); return s; },
    async deleteSeries(id){ db.series=db.series.filter(s=>s.id!==id); db.items=db.items.filter(i=>i.series_id!==id); this._save(); },
    async saveBrand(b){ b.id=Date.now(); db.brands.push(b); this._save(); return b; },
    async nextCode(brandId){ const b=db.brands.find(x=>x.id===brandId); const sids=db.series.filter(s=>s.brand_id===brandId).map(s=>s.id);
      const n=Math.max(0,...db.items.filter(i=>sids.includes(i.series_id)).map(i=>parseInt(String(i.code).split('-').pop())||0)); return `${b.code}-${String(n+1).padStart(3,'0')}`; },
    async upload(file){ return new Promise(r=>{ const fr=new FileReader(); fr.onload=()=>r(fr.result); fr.readAsDataURL(file); }); },
  };
}

async function supaApi(){
  if(!window.supabase){ await new Promise((ok,ng)=>{ const sc=document.createElement('script'); sc.src='vendor/supabase-2.49.4.js'; sc.onload=ok; sc.onerror=()=>ng(new Error('ライブラリを読み込めません')); document.head.appendChild(sc); }); }
  const { createClient } = window.supabase;
  const sb = createClient(CFG.supabaseUrl, CFG.supabaseKey, { auth:{ persistSession:true, autoRefreshToken:true } });
  const chk = ({data,error}) => { if(error) throw error; return data; };
  return {
    sb,
    async session(){ const { data } = await sb.auth.getSession(); return !!data.session; },
    async login(pass){ const { error } = await sb.auth.signInWithPassword({ email: CFG.staffEmail, password: pass }); if(error) throw error; },
    async logout(){ await sb.auth.signOut(); },
    async load(){
      const [b,s,i] = await Promise.all([
        sb.from('brands').select('*').order('sort'),
        sb.from('series').select('*').order('sort'),
        sb.from('items').select('*').order('sort').limit(10000),
      ]);
      return { brands:chk(b), series:chk(s), items:chk(i) };
    },
    async adjust(id,d){ return chk(await sb.rpc('adjust_stock',{ p_item:id, p_delta:d })); },
    async log(id){ return chk(await sb.from('stock_log').select('*').eq('item_id',id).order('created_at',{ascending:false}).limit(30)); },
    async saveItem(it){
      const row = { code:it.code, series_id:it.series_id, category:it.category, spec:it.spec, buy:it.buy, sell:it.sell, stock:it.stock, photos:it.photos, memo:it.memo, needs_check:it.needs_check, sort:it.sort ?? 0 };
      if(it.id) return chk(await sb.from('items').update(row).eq('id',it.id).select().single());
      return chk(await sb.from('items').insert(row).select().single());
    },
    async deleteItem(id){ chk(await sb.from('items').delete().eq('id',id)); },
    async saveSeries(s){
      const row = { brand_id:s.brand_id, name:s.name, memo:s.memo, hero_photo:s.hero_photo, sort:s.sort ?? 0 };
      if(s.id) return chk(await sb.from('series').update(row).eq('id',s.id).select().single());
      return chk(await sb.from('series').insert(row).select().single());
    },
    async deleteSeries(id){ chk(await sb.from('series').delete().eq('id',id)); },
    async saveBrand(b){ return chk(await sb.from('brands').insert({ name:b.name, code:b.code, sort:b.sort||0 }).select().single()); },
    async nextCode(brandId){ return chk(await sb.rpc('next_item_code',{ p_brand: brandId })); },
    async upload(file){
      const blob = await shrink(file);
      const path = `${new Date().toISOString().slice(0,7)}/${crypto.randomUUID()}.jpg`;
      chk(await sb.storage.from('photos').upload(path, blob, { contentType:'image/jpeg', upsert:false }));
      return path;
    },
  };
}

// スマホ写真を長辺1600pxのJPEGに縮小
async function shrink(file){
  try{
    const bmp = await createImageBitmap(file, { imageOrientation:'from-image' });
    const s = Math.min(1, 1600/Math.max(bmp.width,bmp.height));
    const c = document.createElement('canvas'); c.width=Math.round(bmp.width*s); c.height=Math.round(bmp.height*s);
    c.getContext('2d').drawImage(bmp,0,0,c.width,c.height);
    return await new Promise(r=>c.toBlob(r,'image/jpeg',0.85));
  }catch(e){ return file; }
}

async function reload(){
  const d = await api.load();
  Object.assign(state, { brands:d.brands, series:d.series, items:d.items, loaded:true });
  if(!state.brand || !state.brands.find(b=>b.id===state.brand)) state.brand = state.brands[0]?.id ?? null;
}

/* ---------- derived ---------- */
const seriesById = id => state.series.find(s=>s.id===id);
const brandById = id => state.brands.find(b=>b.id===id);
const itemsOf = sid => state.items.filter(i=>i.series_id===sid).sort((a,b)=>(a.sort-b.sort)||String(a.code).localeCompare(b.code));
const itemTitle = it => it.spec ? `${it.category}　${it.spec}` : it.category;
const heroOf = s => s.hero_photo || itemsOf(s.id).find(i=>i.photos?.length)?.photos[0] || '';
function matches(it){
  if(state.cat && it.category!==state.cat) return false;
  if(state.onlyStock && !(it.stock>0)) return false;
  if(state.onlyCheck && !it.needs_check) return false;
  if(state.q){
    const s = seriesById(it.series_id);
    const hay = [s?.name, it.category, it.spec, it.code, it.memo].join(' ').toLowerCase();
    return state.q.toLowerCase().split(/\s+/).filter(Boolean).every(w=>hay.includes(w));
  }
  return true;
}

/* ---------- router ---------- */
const go = h => { location.hash = h; };
window.addEventListener('hashchange', render);
function route(){ const p = location.hash.replace(/^#\/?/,'').split('/'); return p; }

async function render(){
  const [a,b,c] = route();
  window.scrollTo(0, 0);
  if(!state.loaded) return;
  if(a==='s' && b) return viewSeries(b);
  if(a==='i' && b) return viewItem(b);
  if(a==='edit' && b==='i') return editItem(c);
  if(a==='edit' && b==='s') return editSeries(c);
  return viewCatalog();
}

/* ---------- catalog ---------- */
function viewCatalog(){
  const brandSeries = state.series.filter(s=>s.brand_id===state.brand);
  const sids = new Set(brandSeries.map(s=>s.id));
  const brandItems = state.items.filter(i=>sids.has(i.series_id));
  const cats = [...new Set(brandItems.map(i=>i.category))].sort((x,y)=>catOrder(x)-catOrder(y));
  const filtering = state.q || state.cat || state.onlyStock || state.onlyCheck;
  const tiles = brandSeries.map(s=>{
    const all = itemsOf(s.id), hit = all.filter(matches);
    return { s, all, hit };
  }).filter(t => !filtering || t.hit.length || (state.q && !state.cat && !state.onlyStock && !state.onlyCheck && t.s.name.toLowerCase().includes(state.q.toLowerCase())));
  const totalStock = brandItems.reduce((a,i)=>a+(i.stock||0),0);
  const checkN = brandItems.filter(i=>i.needs_check).length;
  $app.innerHTML = `
  <header class="bar band">
    <div class="bar-row">
      <div class="crest" aria-hidden="true">器</div>
      <div class="brandmark">Catalogue<small>買値・売値・在庫</small></div>
      <button class="iconbtn" id="refresh" aria-label="再読み込み">${ICON.refresh}</button>
      <button class="iconbtn" id="menu" aria-label="メニュー">${ICON.menu}</button>
    </div>
    ${state.brands.length>1 ? `<div class="tabs">${state.brands.map(b=>`<button class="tab ${b.id===state.brand?'on':''}" data-brand="${b.id}">${esc(b.name)}</button>`).join('')}</div>` : ''}
  </header>
  <div class="filters">
    <div class="search">${ICON.search}<input id="q" type="search" placeholder="シリーズ名・品目・サイズで検索" value="${esc(state.q)}" autocomplete="off"></div>
    <div class="chips">
      <button class="chip ${!state.cat?'on':''}" data-cat="">すべて</button>
      ${cats.map(c=>`<button class="chip ${state.cat===c?'on':''}" data-cat="${esc(c)}">${esc(c)}</button>`).join('')}
      <button class="chip gold ${state.onlyStock?'on':''}" data-toggle="onlyStock">在庫あり</button>
      ${checkN?`<button class="chip gold ${state.onlyCheck?'on':''}" data-toggle="onlyCheck">要確認 ${checkN}</button>`:''}
    </div>
  </div>
  <main>
    <div class="summary"><span>${esc(brandById(state.brand)?.name||'')}　${tiles.length} シリーズ</span><span class="num">在庫 計 ${totalStock}</span></div>
    ${tiles.length ? `<div class="grid">${tiles.map(tileHtml).join('')}</div>` :
      `<div class="empty-state"><b>見つかりません</b>検索語や絞り込みを変えてください</div>`}
  </main>
  <button class="fab" id="add" aria-label="追加">${ICON.plus}</button>`;
  const q = document.getElementById('q');
  q.addEventListener('input', e=>{ state.q=e.target.value; const pos=e.target.selectionStart; viewCatalog(); const n=document.getElementById('q'); n.focus(); n.setSelectionRange(pos,pos); });
  $app.querySelectorAll('[data-cat]').forEach(b=>b.onclick=()=>{ state.cat=b.dataset.cat; viewCatalog(); });
  $app.querySelectorAll('[data-toggle]').forEach(b=>b.onclick=()=>{ state[b.dataset.toggle]=!state[b.dataset.toggle]; viewCatalog(); });
  $app.querySelectorAll('[data-brand]').forEach(b=>b.onclick=()=>{ state.brand=+b.dataset.brand; state.cat=''; viewCatalog(); });
  $app.querySelectorAll('[data-series]').forEach(b=>b.onclick=()=>go('/s/'+b.dataset.series));
  document.getElementById('refresh').onclick=async()=>{ await safe(reload); viewCatalog(); toast('最新の状態にしました'); };
  document.getElementById('menu').onclick=menu;
  document.getElementById('add').onclick=addMenu;
}
function tileHtml({s,all,hit}){
  const h = heroOf(s);
  const show = (state.q||state.cat||state.onlyStock||state.onlyCheck) ? hit : all;
  const stock = all.reduce((a,i)=>a+(i.stock||0),0);
  const sells = show.map(i=>i.sell).filter(n=>n!=null);
  const range = sells.length ? (Math.min(...sells)===Math.max(...sells) ? `売 ${yen(sells[0])}` : `売 ${yen(Math.min(...sells))}〜${yen(Math.max(...sells))}`) : '';
  const chk = all.some(i=>i.needs_check);
  return `<button class="tile" data-series="${esc(s.id)}">
    <div class="ph ${h?'':'empty'}" ${bg(h)}>${h?'':'器'}${chk?'<span class="badge">要確認</span>':''}${s.memo?`<span class="badge r">${esc(s.memo)}</span>`:''}</div>
    <div class="meta"><div class="name">${esc(s.name)}</div>
    <div class="range num">${range}</div>
    <div class="sub num"><span>${show.length}${show.length!==all.length?`/${all.length}`:''} 品目</span><span>在庫 ${stock}</span></div></div>
  </button>`;
}
const CAT_ORDER=['プレート','カップ＆ソーサー','マグカップ','ボウル','ポット','クリーマー','シュガーポット'];
const catOrder = c => { const i=CAT_ORDER.indexOf(c); return i<0?99:i; };

/* ---------- series ---------- */
function viewSeries(id){
  const s = seriesById(id); if(!s) return go('/');
  const items = itemsOf(id);
  const groups = {};
  items.forEach(i=>(groups[i.category] ||= []).push(i));
  const stock = items.reduce((a,i)=>a+(i.stock||0),0);
  const h = heroOf(s);
  $app.innerHTML = `
  <header class="bar"><div class="bar-row">
    <button class="back" id="bk">${ICON.back}一覧</button>
    <div class="bar-title"></div>
    <button class="iconbtn" id="ed" aria-label="シリーズを編集">${ICON.edit}</button>
  </div></header>
  <main>
    <div class="hero" ${bg(h)}></div>
    <div class="shead">
      <div class="rule"></div>
      <div class="brand">${esc(brandById(s.brand_id)?.name||'')}</div>
      <h1>${esc(s.name)}</h1>
      <div class="stats num"><span>${items.length} 品目</span><span>在庫 計 ${stock}</span></div>
      ${s.memo?`<span class="memo">${esc(s.memo)}</span>`:''}
    </div>
    ${Object.keys(groups).sort((a,b)=>catOrder(a)-catOrder(b)).map(c=>`
      <section class="cat"><h2>${esc(c)}</h2><div class="rows">${groups[c].map(rowHtml).join('')}</div></section>`).join('') || '<div class="empty-state"><b>品目がありません</b>右下の＋から追加できます</div>'}
  </main>
  <button class="fab" id="add" aria-label="品目を追加">${ICON.plus}</button>`;
  document.getElementById('bk').onclick=()=>go('/');
  document.getElementById('ed').onclick=()=>go('/edit/s/'+id);
  document.getElementById('add').onclick=()=>go('/edit/i/new?s='+id);
  bindRows();
}
function rowHtml(it){
  const p = it.photos?.[0];
  return `<div class="row ${it.stock===0?'zero':''}" data-item="${esc(it.id)}">
    <div class="thumb ${p?'':'empty'}" ${bg(p)}>${p?'':'器'}</div>
    <div class="info">
      <div class="t">${esc(it.spec||it.category)}${it.needs_check?' <span class="flag">要確認</span>':''}</div>
      <div class="c num">${esc(it.code)}　粗利 ${yen(it.sell-it.buy)}${it.memo?'　'+esc(it.memo):''}</div>
      <div class="pline">
        <div class="prices num">
          <span class="p buy"><i>買値</i><b>${yen(it.buy)}</b></span>
          <span class="p sell"><i>売値</i><b>${yen(it.sell)}</b></span>
        </div>
        ${stepHtml(it)}
      </div>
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
function bindRows(){
  $app.querySelectorAll('[data-item]').forEach(r=>r.onclick=e=>{ if(e.target.closest('.step')) return; go('/i/'+r.dataset.item); });
  $app.querySelectorAll('[data-step] button').forEach(b=>b.onclick=async e=>{
    e.stopPropagation();
    const box=b.closest('[data-step]'), id=box.dataset.step, d=+b.dataset.d;
    const it=state.items.find(i=>i.id===id);
    box.classList.add('busy');
    try{
      const v = await api.adjust(id,d);
      it.stock = v;
      box.querySelector('.n').textContent=v; box.querySelector('.n').classList.remove('unk');
      box.querySelector('[data-d="-1"]').disabled = !(v>0);
      box.closest('.row')?.classList.toggle('zero', v===0);
      if(navigator.vibrate) navigator.vibrate(10);
      if(box.classList.contains('big')) loadHist(id);
    }catch(err){ toast('更新できませんでした：'+(err.message||err)); }
    box.classList.remove('busy');
  });
}

/* ---------- item ---------- */
function viewItem(id){
  const it = state.items.find(i=>i.id===id); if(!it) return go('/');
  const s = seriesById(it.series_id);
  const ph = it.photos||[];
  const mg = it.sell-it.buy, rate = it.sell ? Math.round(mg/it.sell*100) : 0;
  $app.innerHTML = `
  <header class="bar"><div class="bar-row">
    <button class="back" id="bk">${ICON.back}${esc(s?.name||'戻る')}</button>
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
    </div>
    ${it.needs_check?`<div class="notice">要確認：${esc(it.needs_check)}</div>`:''}
    <div class="pricecard num">
      <div class="buy"><i>買値</i><b>${yen(it.buy)}</b></div>
      <div class="sell"><i>売値</i><b>${yen(it.sell)}</b></div>
      <div class="wide"><i>粗利</i><b>${yen(mg)}<small style="font-size:12px;color:var(--mute);font-weight:500">　${rate}%</small></b></div>
    </div>
    <div class="stockcard"><i>在庫</i>${stepHtml(it,true)}</div>
    ${it.memo?`<div class="note">${esc(it.memo)}</div>`:''}
    <div class="hist"><h3>在庫の履歴</h3><div id="hist"><div class="muted">読み込み中…</div></div></div>
  </main>`;
  document.getElementById('bk').onclick=()=>go('/s/'+it.series_id);
  document.getElementById('sl').onclick=()=>go('/s/'+it.series_id);
  document.getElementById('ed').onclick=()=>go('/edit/i/'+id);
  const gal=document.getElementById('gal');
  gal.addEventListener('scroll',()=>{ const k=Math.round(gal.scrollLeft/gal.clientWidth); document.querySelectorAll('.dots span').forEach((d,j)=>d.classList.toggle('on',j===k)); },{passive:true});
  bindRows(); loadHist(id);
}
async function loadHist(id){
  const el=document.getElementById('hist'); if(!el) return;
  try{
    const L = await api.log(id);
    el.innerHTML = L.length ? `<ul>${L.map(l=>`<li><span>${esc(new Date(l.created_at).toLocaleString('ja-JP',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}))}</span><span class="num"><span class="d ${l.delta>0?'plus':'minus'}">${l.delta>0?'+':''}${l.delta}</span>　→ ${l.stock_after}</span></li>`).join('')}</ul>` : '<div class="muted">まだ履歴はありません</div>';
  }catch(e){ el.innerHTML='<div class="muted">履歴を読み込めませんでした</div>'; }
}

/* ---------- edit item ---------- */
async function editItem(idq){
  const [id, qs] = (idq||'').split('?');
  const isNew = id==='new';
  const pre = new URLSearchParams(qs||'');
  const base = isNew ? { code:'', series_id: pre.get('s') || '', category:'', spec:'', buy:'', sell:'', stock:0, photos:[], memo:'', needs_check:'' } : state.items.find(i=>i.id===id);
  if(!base) return go('/');
  const it = structuredClone(base);
  const cats = [...new Set([...CAT_ORDER, ...state.items.map(i=>i.category)])];
  const seriesOpts = state.brands.map(b=>`<optgroup label="${esc(b.name)}">${state.series.filter(s=>s.brand_id===b.id).sort((x,y)=>x.name.localeCompare(y.name,'ja')).map(s=>`<option value="${esc(s.id)}" ${s.id===it.series_id?'selected':''}>${esc(s.name)}</option>`).join('')}</optgroup>`).join('');
  $app.innerHTML = `
  <header class="bar"><div class="bar-row">
    <button class="back" id="bk">${ICON.back}キャンセル</button>
    <div class="bar-title">${isNew?'品目を追加':'品目を編集'}</div><div style="width:60px"></div>
  </div></header>
  <main><form class="form" id="f" autocomplete="off">
    <div class="sec">写真</div>
    <div class="phgrid" id="phs"></div>
    <p class="hint">1枚目が一覧の表紙になります。×で外せます。</p>
    <div class="field"><label>シリーズ</label><select name="series_id" required><option value="">選択してください</option>${seriesOpts}</select>
      <p class="hint">無いシリーズは <a href="#/edit/s/new" style="color:var(--gold)">新規シリーズを作成</a></p></div>
    <div class="two">
      <div class="field"><label>品目</label><input name="category" list="cats" required value="${esc(it.category)}" placeholder="カップ＆ソーサー"><datalist id="cats">${cats.map(c=>`<option value="${esc(c)}">`).join('')}</datalist></div>
      <div class="field"><label>仕様（サイズ・種類）</label><input name="spec" value="${esc(it.spec)}" placeholder="27cm / トリオ"></div>
    </div>
    <div class="three">
      <div class="field"><label>買値</label><input name="buy" type="number" inputmode="numeric" min="0" step="100" required value="${esc(it.buy)}"></div>
      <div class="field"><label>売値</label><input name="sell" type="number" inputmode="numeric" min="0" step="100" required value="${esc(it.sell)}"></div>
      <div class="field"><label>在庫</label><input name="stock" type="number" inputmode="numeric" min="0" value="${it.stock??''}" placeholder="未"></div>
    </div>
    <div class="field"><label>メモ</label><input name="memo" value="${esc(it.memo)}" placeholder="共箱 など"></div>
    <div class="field"><label>要確認（空欄で解除）</label><input name="needs_check" value="${esc(it.needs_check)}"></div>
    <div class="field"><label>管理番号</label><input name="code" value="${esc(it.code)}" placeholder="保存時に自動採番"></div>
    <div class="actions">
      <button class="btn" type="submit" id="sv">保存</button>
      ${isNew?'':'<button class="btn danger" type="button" id="del">この品目を削除</button>'}
    </div>
  </form>
  <input type="file" id="cam" accept="image/*" capture="environment" hidden>
  <input type="file" id="lib" accept="image/*" multiple hidden>
  </main>`;
  const drawPh = () => {
    document.getElementById('phs').innerHTML = it.photos.map((p,k)=>`<div class="pi" ${bg(p)}><button type="button" data-rm="${k}" aria-label="写真を外す">×</button>${k===0?'<span class="lead">表紙</span>':''}</div>`).join('')
      + `<button type="button" class="add" id="addcam">${ICON.cam}撮影</button><button type="button" class="add" id="addlib">${ICON.plus}選択</button>`;
    document.querySelectorAll('[data-rm]').forEach(b=>b.onclick=()=>{ it.photos.splice(+b.dataset.rm,1); drawPh(); });
    document.getElementById('addcam').onclick=()=>document.getElementById('cam').click();
    document.getElementById('addlib').onclick=()=>document.getElementById('lib').click();
  };
  drawPh();
  const onFiles = async e => {
    const files=[...e.target.files]; e.target.value='';
    for(const f of files){ toast('写真をアップロード中…'); try{ it.photos.push(await api.upload(f)); drawPh(); }catch(err){ toast('アップロード失敗：'+(err.message||err)); } }
    if(files.length) toast('写真を追加しました');
  };
  document.getElementById('cam').onchange=onFiles; document.getElementById('lib').onchange=onFiles;
  document.getElementById('bk').onclick=()=>history.back();
  document.getElementById('f').onsubmit=async e=>{
    e.preventDefault();
    const fd=new FormData(e.target);
    Object.assign(it, { series_id:fd.get('series_id'), category:fd.get('category').trim(), spec:fd.get('spec').trim(), buy:+fd.get('buy'), sell:+fd.get('sell'),
      stock: fd.get('stock')==='' ? null : Math.max(0,+fd.get('stock')), memo:fd.get('memo').trim(), needs_check:fd.get('needs_check').trim(), code:fd.get('code').trim() });
    const sv=document.getElementById('sv'); sv.disabled=true;
    try{
      if(!it.code) it.code = await api.nextCode(seriesById(it.series_id).brand_id);
      if(isNew) it.sort = Math.max(0,...state.items.map(i=>i.sort||0))+1;
      const saved = await api.saveItem(it);
      await reload(); toast('保存しました'); location.replace('#/i/'+saved.id);
    }catch(err){ toast('保存できませんでした：'+(err.message||err)); sv.disabled=false; }
  };
  const del=document.getElementById('del');
  if(del) del.onclick=async()=>{
    if(!(await ask(`「${seriesById(it.series_id)?.name||''} ${itemTitle(it)}」を削除します。元に戻せません。`))) return;
    try{ await api.deleteItem(it.id); await reload(); toast('削除しました'); location.replace('#/s/'+it.series_id); }catch(err){ toast('削除できませんでした：'+(err.message||err)); }
  };
}

/* ---------- edit series ---------- */
function editSeries(id){
  const isNew = id==='new';
  const base = isNew ? { brand_id: state.brand, name:'', memo:'', hero_photo:'' } : seriesById(id);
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
      <div class="field"><label>管理番号の頭（英字2〜3）</label><input name="bcode" placeholder="RC" maxlength="4" style="text-transform:uppercase"></div>
    </div>
    <div class="field"><label>シリーズ名</label><input name="name" required value="${esc(s.name)}"></div>
    <div class="field"><label>メモ（アンティーク等・タイルに表示）</label><input name="memo" value="${esc(s.memo)}"></div>
    <div class="sec">表紙写真</div>
    <div class="phgrid" id="hero"></div>
    <div class="actions">
      <button class="btn" type="submit" id="sv">保存</button>
      ${isNew?'':'<button class="btn danger" type="button" id="del">このシリーズを削除</button>'}
    </div>
  </form><input type="file" id="lib" accept="image/*" hidden></main>`;
  const drawHero = () => {
    const opts = [...new Set([s.hero_photo, ...photos].filter(Boolean))];
    document.getElementById('hero').innerHTML = opts.map(p=>`<div class="pi" ${bg(p)} data-pick="${esc(p)}" style="cursor:pointer;${p===s.hero_photo?'outline:3px solid var(--gold);outline-offset:2px':''}">${p===s.hero_photo?'<span class="lead">表紙</span>':''}</div>`).join('')
      + `<button type="button" class="add" id="up">${ICON.cam}写真を追加</button>`;
    document.querySelectorAll('[data-pick]').forEach(d=>d.onclick=()=>{ s.hero_photo = s.hero_photo===d.dataset.pick ? '' : d.dataset.pick; drawHero(); });
    document.getElementById('up').onclick=()=>document.getElementById('lib').click();
  };
  drawHero();
  document.getElementById('lib').onchange=async e=>{ const f=e.target.files[0]; e.target.value=''; if(!f) return; toast('アップロード中…'); try{ s.hero_photo=await api.upload(f); drawHero(); }catch(err){ toast('アップロード失敗：'+(err.message||err)); } };
  const sel=document.querySelector('[name=brand_id]');
  sel.onchange=()=>{ document.getElementById('nb').hidden = sel.value!=='new'; };
  document.getElementById('bk').onclick=()=>history.back();
  document.getElementById('f').onsubmit=async e=>{
    e.preventDefault(); const fd=new FormData(e.target); const sv=document.getElementById('sv'); sv.disabled=true;
    try{
      let bid = fd.get('brand_id');
      if(bid==='new'){
        const name=fd.get('bname').trim(), code=fd.get('bcode').trim().toUpperCase();
        if(!name || !/^[A-Z]{2,4}$/.test(code)) throw new Error('ブランド名と英字2〜4文字の頭文字を入れてください');
        const b = await api.saveBrand({ name, code, sort: state.brands.length+1 }); bid=b.id;
      }
      Object.assign(s,{ brand_id:+bid, name:fd.get('name').trim(), memo:fd.get('memo').trim() });
      if(isNew) s.sort = Math.max(0,...state.series.map(x=>x.sort||0))+1;
      const saved = await api.saveSeries(s);
      await reload(); state.brand = saved.brand_id; toast('保存しました'); location.replace('#/s/'+saved.id);
    }catch(err){ toast(err.message||'保存できませんでした'); sv.disabled=false; }
  };
  const del=document.getElementById('del');
  if(del) del.onclick=async()=>{
    const n=itemsOf(id).length;
    if(!(await ask(`シリーズ「${s.name}」と、その品目 ${n} 件をすべて削除します。元に戻せません。`))) return;
    try{ await api.deleteSeries(id); await reload(); toast('削除しました'); location.replace('#/'); }catch(err){ toast('削除できませんでした：'+(err.message||err)); }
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
async function menu(){
  const info=`品目 ${state.items.length}件 / シリーズ ${state.series.length}件`;
  if(MOCK){ if(await ask(info+'\n\nお試しモードです。変更をリセットしますか？','リセットする')){ try{localStorage.removeItem('tw_mock_db');}catch(e){} location.reload(); } return; }
  if(await ask(info+'\n\nこの端末からログアウトしますか？','ログアウト',false)){ await api.logout(); location.reload(); }
}

/* ---------- login & boot ---------- */
function viewLogin(msg=''){
  $app.innerHTML = `<div class="login">
    <div class="crest big" aria-hidden="true">器</div><div class="mark">Catalogue</div><div class="sub">買値・売値・在庫</div>
    <div class="ornament"></div>
    <form id="lf"><input type="password" id="pw" placeholder="合言葉" autocomplete="current-password" required>
    <button class="btn" type="submit">入る</button><div class="err">${esc(msg)}</div></form></div>`;
  document.getElementById('lf').onsubmit=async e=>{
    e.preventDefault(); const pw=document.getElementById('pw').value;
    try{ await api.login(pw); await boot(); }catch(err){ viewLogin('合言葉が違います'); }
  };
}
async function safe(fn){ try{ return await fn(); }catch(e){ toast('読み込めませんでした：'+(e.message||e)); } }
async function boot(){
  $app.innerHTML='<div class="loading">LOADING</div>';
  if(!api) api = MOCK ? mockApi() : await supaApi();
  if(!(await api.session())) return viewLogin();
  try{ await reload(); }
  catch(e){ if(/JWT|auth|401|permission/i.test(e.message||'')) return viewLogin(); $app.innerHTML=`<div class="empty-state"><b>読み込めませんでした</b>${esc(e.message||e)}<br><br><button class="btn ghost" onclick="location.reload()">再読み込み</button></div>`; return; }
  render();
}
document.addEventListener('visibilitychange', async ()=>{
  if(document.visibilityState==='visible' && state.loaded && !location.hash.startsWith('#/edit')){ await safe(reload); render(); }
});
if('serviceWorker' in navigator && !MOCK) navigator.serviceWorker.register('sw.js').catch(()=>{});
boot();
