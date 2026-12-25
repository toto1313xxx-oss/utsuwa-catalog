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
  toc:'<svg viewBox="0 0 24 24"><path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z"/><path d="M5 17a3 3 0 0 1 3-3h11M9 8h6"/></svg>',
  sort:'<svg viewBox="0 0 24 24"><path d="M7 4v16M3 16l4 4 4-4M17 20V4M13 8l4-4 4 4"/></svg>',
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
  if(/^https:\/\/[^\s"'<>()\\]+$/.test(p)) return p;   // 引用符・括弧・空白を含むURLは使わない
  if(/^[\w.-]+\.(jpe?g|png|webp)$/i.test(p) && !p.includes('/')) return 'photos/' + encodeURIComponent(p);
  if(!MOCK && CFG.supabaseUrl) return CFG.supabaseUrl + '/storage/v1/object/public/photos/' + p.split('/').map(encodeURIComponent).join('/');
  return '';
}
const bg = p => { const u=photoUrl(p).replace(/["'()<>\s\\]/g, c=>'%'+c.charCodeAt(0).toString(16).padStart(2,'0')); return u ? `style="background-image:url('${u}')"` : ''; };

/* ---------- data layer ---------- */
const state = { brands:[], series:[], items:[], brand:null, q:'', cat:'', onlyStock:false, onlyCheck:false, sort:'kana', kind:'', color:'', loaded:false };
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
      const row = { code:it.code, series_id:it.series_id, category:it.category, spec:it.spec, buy:it.buy, sell:it.sell, stock:it.stock, photos:it.photos, memo:it.memo, needs_check:it.needs_check, color:it.color||'', color_est:!!it.color_est, sort:it.sort ?? 0 };
      if(hasRetail()) Object.assign(row,{ retail_price: it.retail_price ?? null, retail_src: it.retail_src || '', retail_checked: it.retail_checked || null });   // 列がある時だけ送る
      if(it.id) return chk(await sb.from('items').update(row).eq('id',it.id).select().single());
      return chk(await sb.from('items').insert(row).select().single());
    },
    async deleteItem(id){ chk(await sb.from('items').delete().eq('id',id)); },
    async saveSeries(s){
      const row = { brand_id:s.brand_id, name:s.name, memo:s.memo, hero_photo:s.hero_photo, sort:s.sort ?? 0 };
      if(hasDesc()) row.description = s.description || '';   // 説明文の列がある時だけ送る（未移行のDBでも保存が失敗しない）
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
  if(state.brand===null || (state.brand!==0 && !state.brands.find(b=>b.id===state.brand))) state.brand = 0;
}

/* ---------- derived ---------- */
const seriesById = id => state.series.find(s=>s.id===id);
const brandById = id => state.brands.find(b=>b.id===id);
const itemsOf = sid => state.items.filter(i=>i.series_id===sid).sort((a,b)=>(a.sort-b.sort)||String(a.code).localeCompare(b.code));
const itemTitle = it => it.spec ? `${it.category}　${it.spec}` : it.category;
const heroOf = s => s.hero_photo || itemsOf(s.id).find(i=>i.photos?.length)?.photos[0] || '';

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

/* ---------- 商品説明 ---------- */
const hasDesc = () => MOCK || state.series.some(x=>Object.prototype.hasOwnProperty.call(x,'description'));
const CONDS = ['新品、未使用','未使用に近い','目立った傷や汚れなし','やや傷や汚れあり','傷や汚れあり','全体的に状態が悪い'];   // メルカリの「商品の状態」と同じ区分
const ACCS = ['なし','共箱','箱（共箱以外）'];
function descBlock(s){   // シリーズ紹介＋ブランド紹介（カタログ表示用）
  const b=brandById(s?.brand_id); const sd=s?.description||'', bd=b?.intro||'';
  if(!sd && !bd) return '';
  return `<section class="desc">${sd?`<p class="desc-s">${esc(sd)}</p>`:''}${bd?`<details class="desc-b"><summary>${esc(b.title||b.name)}について</summary><p>${esc(bd)}</p></details>`:''}</section>`;
}
function listingText(it, cond, acc, note){
  const s=seriesById(it.series_id), b=brandById(s?.brand_id);
  const L=[];
  if(s?.description) L.push(s.description);
  if(b?.intro) L.push(b.intro);
  const spec=[];
  spec.push(`【ブランド】${b?.title||b?.name||''}`);
  spec.push(`【シリーズ】${s?.name||''}`);
  spec.push(`【品目】${it.category||''}`);
  if(it.spec) spec.push(`【サイズ・仕様】${it.spec}`);
  spec.push(`【状態】${cond||''}`);
  spec.push(`【付属品】${acc||''}`);
  return [L.join('\n\n'), '━━━━━━━━━━', spec.join('\n'), note?.trim()?'\n'+note.trim():''].filter(Boolean).join('\n\n').replace(/\n{3,}/g,'\n\n');
}
// 出品タイトルだけ、正規販売店での表記に合わせる（確認できたものだけ。カタログ上の名前は変えない）
const OFFICIAL={ 'フロレンティーンターコイズ':'フロレンティーン ターコイズ' };   // 出典: 高島屋オンラインストア WEDGWOOD
const VARIANT=/^(グリーン|ブルー|オレンジ|ピンク|レッド|ゴールド|プレイン|ハーフレース|フルレース|ダブルレース)(\s|$)/;
function splitVariant(spec){ const m=String(spec||'').match(VARIANT); return m ? [m[1], spec.slice(m[0].length).trim()] : ['', spec||'']; }
function listingTitle(it){   // 例：ヘレンド アポニー・グリーン プレート 13.5cm（色・レースの種類はシリーズ名の直後）
  const s=seriesById(it.series_id), b=brandById(s?.brand_id); const [v,rest]=splitVariant(it.spec);
  const base = OFFICIAL[s?.name] || s?.name || '';
  const sname = v ? `${base}${b?.code==='HE'?'・':' '}${v}` : base;
  return [b?.name, sname, it.category, rest].filter(Boolean).join(' ').slice(0,40); }   // メルカリの商品名は40文字まで
const hasRetail = () => MOCK || state.items.some(x=>Object.prototype.hasOwnProperty.call(x,'retail_price'));
function retailHtml(it){
  const q=encodeURIComponent([brandById(seriesById(it.series_id)?.brand_id)?.name, listingTitle(it).split(' ').slice(1).join(' '), '価格'].filter(Boolean).join(' '));
  const has = it.retail_price!=null && it.retail_price!=='';
  return `<div class="retail"><div class="rt-l"><i>参考新品価格</i>${has?`<b class="num">${yen(it.retail_price)}</b><small>${it.retail_checked?esc(it.retail_checked)+' 確認':''}${/^https:\/\//.test(it.retail_src||'')?` ・ <a href="${esc(it.retail_src)}" target="_blank" rel="noopener noreferrer">出典</a>`:''}</small>`:'<small>未登録（同じ型・同じ寸法の現行品が確認できた時だけ、編集画面で入れてください）</small>'}</div>
    <a class="rt-q" href="https://www.google.com/search?q=${q}" target="_blank" rel="noopener noreferrer">新品価格を調べる</a></div>`;
}
async function copyText(t){
  try{ await navigator.clipboard.writeText(t); return true; }
  catch(e){ const ta=document.createElement('textarea'); ta.value=t; ta.style.cssText='position:fixed;top:-1000px'; document.body.appendChild(ta); ta.select(); let ok=false; try{ ok=document.execCommand('copy'); }catch(_){} ta.remove(); return ok; }
}
function listingHtml(it){
  const hasBox=/共箱/.test(it.memo||'');
  return `<section class="listing" id="lst">
    <h3>出品用の説明文</h3>
    <div class="lst-row"><label>商品の状態</label><select id="lcond"><option value="">選んでください</option>${CONDS.map(c=>`<option>${c}</option>`).join('')}</select></div>
    <div class="lst-row"><label>付属品</label><select id="lacc"><option value="">選んでください</option>${ACCS.map(a=>`<option ${hasBox&&a==='共箱'?'selected':''}>${a}</option>`).join('')}</select></div>
    <div class="lst-row col"><label>補足（傷の位置など・任意）</label><textarea id="lnote" rows="2" placeholder="例：ソーサー裏に小さな擦れあり"></textarea></div>
    <div class="lst-prev"><div class="lst-t" id="ltitle"></div><pre id="lprev"></pre></div>
    <div class="lst-btns"><button type="button" class="btn ghost" id="lct">商品名をコピー</button><button type="button" class="btn" id="lcd" disabled>説明文をコピー</button></div>
    <p class="lst-help" id="lhelp">状態と付属品を選ぶとコピーできます。実物を確かめてから選んでください。</p>
  </section>`;
}
function bindListing(it){
  const $=id=>document.getElementById(id); if(!$('lst')) return;
  const upd=()=>{ const c=$('lcond').value, a=$('lacc').value; $('ltitle').textContent=listingTitle(it); $('lprev').textContent=listingText(it,c||'（未選択）',a||'（未選択）',$('lnote').value); $('lcd').disabled=!(c&&a); $('lhelp').hidden=!!(c&&a); };
  ['lcond','lacc'].forEach(k=>$(k).onchange=upd); $('lnote').oninput=upd; upd();
  const done=(b,ok,lab)=>{ b.textContent=ok?'コピーしました':'コピーできませんでした'; setTimeout(()=>b.textContent=lab,1600); };
  $('lct').onclick=async()=>done($('lct'),await copyText(listingTitle(it)),'商品名をコピー');
  $('lcd').onclick=async()=>{ if($('lcd').disabled) return; done($('lcd'),await copyText(listingText(it,$('lcond').value,$('lacc').value,$('lnote').value)),'説明文をコピー'); };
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
const COLORS=[['白','#F4F0E6'],['青','#2D4F9C'],['水色','#5BBEC6'],['緑','#3F8A5A'],['赤','#A8283A'],['ピンク','#E79BB0'],['オレンジ','#E58A3A'],['黄','#E3C23A'],['金','#C9A24B'],['銀','#B8BCC4'],['紫','#7A4FA0'],['黒','#222222']];
const colorHex = c => (COLORS.find(x=>x[0]===c)||[])[1]||'';
const dot = (c,est) => c ? `<i class="cdot ${est?'est':''}" style="background:${colorHex(c)}" title="${esc(c)}${est?'（写真から推定）':''}"></i>` : '';
const COLOR_WORDS=/^(グリーン|ブルー|オレンジ|レッド|ピンク|イエロー|ゴールド|ブラック|ホワイト|ペールブルー|シャンパン)$/;
function kindsOf(it){
  const t=String(it.spec||'').replace(/(約\s*)?h\s*(約\s*)?[\d.]+\s*cm/gi,' ').replace(/口径\s*[\d.]+\s*cm/g,' ').replace(/[\d.]+\s*[×x]\s*[\d.]+\s*cm/g,' ').replace(/[\d.]+\s*cm/g,' ').replace(/横/g,' ');
  const k=t.split(/\s+/).map(x=>x.trim()).filter(x=>x && !COLOR_WORDS.test(x) && !/^[\d.]+$/.test(x) && x!=='約');
  if(it.memo && /共箱/.test(it.memo)) k.push('共箱');
  return [...new Set(k)];
}
const inBrand = s => state.brand===0 || s.brand_id===state.brand;
function itemHay(it){ const s=seriesById(it.series_id); return norm([s?.name,brandById(s?.brand_id)?.name,it.category,it.spec,it.code,it.memo,it.color,it.buy,it.sell].join(' ')); }
function matches(it){
  if(state.cat && it.category!==state.cat) return false;
  if(state.onlyStock && !(it.stock>0)) return false;
  if(state.onlyCheck && !it.needs_check) return false;
  if(state.color && it.color!==state.color) return false;
  if(state.kind && !kindsOf(it).includes(state.kind)) return false;
  if(state.q){ const h=itemHay(it); return norm(state.q).split(/\s+/).filter(Boolean).every(w=>h.includes(w)); }
  return true;
}
function loadPref(){ try{ state.sort = localStorage.getItem('tw_sort') || 'kana'; }catch(e){ state.sort='kana'; } }
function savePref(){ try{ localStorage.setItem('tw_sort', state.sort); }catch(e){} }
const SORTS=[['kana','五十音'],['order','登録順'],['sell','売値の高い順'],['stock','在庫の多い順']];

/* ---------- catalog ---------- */
function viewCatalog(){
    $app.innerHTML = `
  <header class="bar band">
    <div class="bar-row">
      <div class="brandmark"><svg class="fude" role="img" aria-label="伏見堂"><use href="#fushimido"/></svg><small>器カタログ　買値・売値・在庫</small></div>
      <button class="iconbtn" id="add" aria-label="追加">${ICON.plus}</button>
      <button class="iconbtn" id="toc" aria-label="目次">${ICON.toc}</button>
      <button class="iconbtn" id="menu" aria-label="メニュー">${ICON.menu}</button>
    </div>
    ${state.brands.length>1 ? `<div class="tabs"><button class="tab ${state.brand===0?'on':''}" data-brand="0">すべて</button>${state.brands.map(b=>`<button class="tab ${b.id===state.brand?'on':''}" data-brand="${b.id}">${esc(b.name)}</button>`).join('')}</div>` : ''}
  </header>
  <div class="filters">
    <div class="search">${ICON.search}<input id="q" type="search" enterkeyhint="search" placeholder="名前・サイズ・番号・金額で検索" value="${esc(state.q)}" autocomplete="off"><button class="clear" id="qc" aria-label="検索をクリア" ${state.q?'':'hidden'}>×</button></div>
    <div class="chips" id="chips"></div>
  </div>
  <main id="results"></main>`;
  bandCompact(); deepVis();
  const q=document.getElementById('q'), qc=document.getElementById('qc');
  q.addEventListener('input', ()=>{ state.q=q.value; qc.hidden=!state.q; drawResults(); });
  q.addEventListener('keydown', e=>{ if(e.key==='Enter') q.blur(); });
  qc.onclick=()=>{ state.q=''; q.value=''; qc.hidden=true; drawResults(); q.focus(); };
  $app.querySelectorAll('[data-brand]').forEach(b=>b.onclick=()=>{ state.brand=+b.dataset.brand; state.cat=''; state.kind=''; viewCatalog(); b.scrollIntoView({inline:'center',block:'nearest'}); });
  document.getElementById('toc').onclick=openToc;
  document.getElementById('menu').onclick=menu;
  document.getElementById('add').onclick=addMenu;
  drawResults();
}
function drawChips(){
  const sids=new Set(state.series.filter(inBrand).map(s=>s.id));
  const items=state.items.filter(i=>sids.has(i.series_id));
  const catCount={}; items.forEach(i=>catCount[i.category]=(catCount[i.category]||0)+1);
  const cats=Object.keys(catCount).sort((x,y)=>catOrder(x)-catOrder(y)||catCount[y]-catCount[x]||jaSort(x,y));
  const inCat=items.filter(i=>!state.cat||i.category===state.cat);
  const colCount={}; inCat.forEach(i=>{ if(i.color) colCount[i.color]=(colCount[i.color]||0)+1; });
  const kindCount={}; inCat.filter(i=>!state.color||i.color===state.color).forEach(i=>kindsOf(i).forEach(k=>kindCount[k]=(kindCount[k]||0)+1));
  const kinds=Object.keys(kindCount).sort((a,b)=>kindCount[b]-kindCount[a]||jaSort(a,b));
  if(state.kind && !kindCount[state.kind]) state.kind='';
  if(state.color && !colCount[state.color]) state.color='';
  const checkN=items.filter(i=>i.needs_check).length;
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
      ${checkN?`<button class="chip gold ${state.onlyCheck?'on':''}" data-toggle="onlyCheck">要確認 ${checkN}</button>`:''}
      ${(state.cat||state.color||state.kind||state.onlyStock||state.onlyCheck)?'<button class="chip clearall" data-clear>条件をクリア</button>':''}
    </div>`;
  el.querySelectorAll('[data-cat]').forEach(b=>b.onclick=()=>{ state.cat=b.dataset.cat; state.kind=''; drawResults(); });
  el.querySelectorAll('[data-color]').forEach(b=>b.onclick=()=>{ state.color=b.dataset.color; drawResults(); });
  el.querySelectorAll('[data-kind]').forEach(b=>b.onclick=()=>{ state.kind=b.dataset.kind; drawResults(); });
  el.querySelectorAll('[data-toggle]').forEach(b=>b.onclick=()=>{ state[b.dataset.toggle]=!state[b.dataset.toggle]; drawResults(); });
  const cl=el.querySelector('[data-clear]'); if(cl) cl.onclick=()=>{ Object.assign(state,{cat:'',color:'',kind:'',onlyStock:false,onlyCheck:false}); drawResults(); };
  document.getElementById('sort').onchange=e=>{ state.sort=e.target.value; savePref(); drawResults(); };
}
function sortedTiles(tiles){
  const sum=(t,f)=>t.all.reduce((a,i)=>a+(f(i)||0),0);
  const by={
    kana:(a,b)=>jaSort(a.s.name,b.s.name),
    order:(a,b)=>(a.s.sort-b.s.sort),
    sell:(a,b)=>Math.max(0,...b.show.map(i=>i.sell))-Math.max(0,...a.show.map(i=>i.sell)),
    stock:(a,b)=>sum(b,i=>i.stock)-sum(a,i=>i.stock),
  }[state.sort]||((a,b)=>0);
  return tiles.sort(by);
}
function drawResults(){
  drawChips();
  const brandSeries = state.series.filter(inBrand);
  const sids = new Set(brandSeries.map(s=>s.id));
  const brandItems = state.items.filter(i=>sids.has(i.series_id));
  const filtering = !!(state.q || state.cat || state.onlyStock || state.onlyCheck || state.color || state.kind);
  const nq = norm(state.q);
  let tiles = brandSeries.map(s=>{ const all=itemsOf(s.id), hit=all.filter(matches); return { s, all, hit, show: filtering?hit:all }; })
    .filter(t => !filtering || t.hit.length || (state.q && !state.cat && !state.onlyStock && !state.onlyCheck && !state.color && !state.kind && norm(t.s.name).includes(nq)));
  tiles = sortedTiles(tiles);
  const hits = filtering ? brandItems.filter(matches) : [];
  if(state.sort==='sell') hits.sort((a,b)=>b.sell-a.sell); else if(state.sort==='stock') hits.sort((a,b)=>(b.stock||0)-(a.stock||0)); else hits.sort((a,b)=>jaSort(seriesById(a.series_id).name,seriesById(b.series_id).name)||a.sort-b.sort);
  const totalStock = brandItems.reduce((a,i)=>a+(i.stock||0),0);
  let grid='';
  if(state.sort==='kana' && !filtering){
    const groups={}; tiles.forEach(t=>(groups[kanaRow(t.s.name)] ||= []).push(t));
    grid = ROW_ORDER.filter(r=>groups[r]).map(r=>`<section class="kgroup" id="k-${r}"><h3 class="khead"><span>${r}</span></h3><div class="grid">${groups[r].map(tileHtml).join('')}</div></section>`).join('');
  } else grid = tiles.length ? `<div class="grid">${tiles.map(tileHtml).join('')}</div>` : '';
  const main=document.getElementById('results');
  main.innerHTML = `
    <div class="summary"><span>${esc(state.brand===0?'全ブランド':(brandById(state.brand)?.name||''))}　${tiles.length} シリーズ${filtering?`・${hits.length} 品目`:''}</span><span class="num">在庫 計 ${totalStock}</span></div>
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

/* ---------- table of contents ---------- */
function openToc(){
  const brandSeries=state.series.filter(inBrand).sort((a,b)=>jaSort(a.name,b.name));
  const groups={}; brandSeries.forEach(s=>(groups[kanaRow(s.name)] ||= []).push(s));
  const rows=ROW_ORDER.filter(r=>groups[r]);
  const el=document.createElement('div'); el.className='toc';
  el.innerHTML=`<div class="toc-head"><div class="toc-title"><div><b>目次</b><small>${esc(state.brand===0?'全ブランド':(brandById(state.brand)?.name||''))}　${brandSeries.length} シリーズ</small></div></div><button class="iconbtn" data-x aria-label="閉じる">×</button></div>
    <div class="toc-keys">${rows.map(r=>`<button data-j="${r}">${r}</button>`).join('')}</div>
    <div class="toc-body">${rows.map(r=>`<section id="t-${r}"><h4>${r}</h4>${groups[r].map(s=>{ const its=itemsOf(s.id); const st=its.reduce((a,i)=>a+(i.stock||0),0); const h=heroOf(s);
      return `<button class="toc-row" data-s="${esc(s.id)}"><span class="toc-ph" ${bg(h)}></span><span class="toc-name">${state.brand===0?`<b class="tocb">${esc(brandById(s.brand_id)?.name||'')}</b>`:''}${esc(s.name)}${s.memo?` <em>${esc(s.memo)}</em>`:''}</span><span class="toc-meta num">${its.length}品 / 在庫${st}</span></button>`; }).join('')}</section>`).join('')}</div>`;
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
  const range = sells.length ? (lo===hi ? yen(lo) : `${yen(lo)}<span class="tilde">〜</span>${yen(hi)}`) : '';
  const chk = all.some(i=>i.needs_check);
  return `<button class="tile" data-series="${esc(s.id)}">
    <div class="ph ${h?'':'empty'}" ${bg(h)}>${h?'':'器'}${chk?'<span class="badge">要確認</span>':''}${s.memo?`<span class="badge r">${esc(s.memo)}</span>`:''}</div>
    <div class="meta">${state.brand===0?`<div class="tbrand">${esc(brandById(s.brand_id)?.name||'')}</div>`:''}<div class="name">${esc(s.name)}</div>
    <div class="range num"><i>売</i>${range}</div>
    <div class="dots">${[...new Set(show.map(i=>i.color).filter(Boolean))].slice(0,6).map(c=>dot(c)).join('')}</div>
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
    <button class="iconbtn" id="add" aria-label="品目を追加">${ICON.plus}</button>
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
    ${descBlock(s)}
    ${Object.keys(groups).length>1?`<nav class="catnav">${Object.keys(groups).sort((a,b)=>catOrder(a)-catOrder(b)).map((c,k)=>`<button data-jump="c${k}">${esc(c)}<span class="num">${groups[c].length}</span></button>`).join('')}</nav>`:''}
    ${Object.keys(groups).sort((a,b)=>catOrder(a)-catOrder(b)).map((c,k)=>`
      <section class="cat" id="c${k}"><h2>${esc(c)}</h2><div class="rows">${groups[c].map(it=>rowHtml(it)).join('')}</div></section>`).join('') || '<div class="empty-state"><b>品目がありません</b>右上の＋から追加できます</div>'}
  </main>`;
  document.getElementById('bk').onclick=()=>go('/');
  document.getElementById('ed').onclick=()=>go('/edit/s/'+id);
  document.getElementById('add').onclick=()=>go('/edit/i/new?s='+id);
  $app.querySelectorAll('[data-jump]').forEach(b=>b.onclick=()=>{ const el=document.getElementById(b.dataset.jump); const top=el.getBoundingClientRect().top+scrollY-(document.querySelector('.bar')?.offsetHeight||0)-(document.querySelector('.catnav')?.offsetHeight||0)-6; scrollTo({top,behavior:'smooth'}); });
  bindRows();
}
function rowHtml(it, withSeries){
  const p = it.photos?.[0];
  const sname = withSeries ? ((state.brand===0?(brandById(seriesById(it.series_id)?.brand_id)?.name||'')+'　':'')+(seriesById(it.series_id)?.name||'')) : '';
  return `<div class="row ${it.stock===0?'zero':''}" data-item="${esc(it.id)}">
    <div class="thumb ${p?'':'empty'}" ${bg(p)}>${p?'':'器'}</div>
    <div class="info">
      ${sname?`<div class="sn">${esc(sname)}</div>`:''}
      <div class="t">${dot(it.color,it.color_est)}${esc(withSeries?itemTitle(it):(it.spec||it.category))}${it.needs_check?' <span class="flag">要確認</span>':''}</div>
      <div class="c num">${esc(it.code)}<span class="mgtag">粗利 ${yen(it.sell-it.buy)}</span>${it.memo?'　'+esc(it.memo):''}</div>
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
      <div class="tags">${it.color?`<span class="tag">${dot(it.color,it.color_est)}${esc(it.color)}${it.color_est?'<small>（推定）</small>':''}</span>`:''}${kindsOf(it).map(k=>`<span class="tag">${esc(k)}</span>`).join('')}<span class="tag">${esc(it.category)}</span></div>
    </div>
    ${it.needs_check?`<div class="notice">要確認：${esc(it.needs_check)}</div>`:''}
    <div class="pricecard num">
      <div class="buy"><i>買値</i><b>${yen(it.buy)}</b></div>
      <div class="sell"><i>売値</i><b>${yen(it.sell)}</b></div>
      <div class="wide"><i>粗利</i><b>${yen(mg)}<small style="font-size:12px;color:var(--mute);font-weight:500">　${rate}%</small></b></div>
    </div>
    ${hasRetail()?retailHtml(it):''}
    <div class="stockcard"><i>在庫</i>${stepHtml(it,true)}</div>
    ${it.memo?`<div class="note">${esc(it.memo)}</div>`:''}
    ${descBlock(s)}
    ${listingHtml(it)}
    <div class="hist"><h3>在庫の履歴</h3><div id="hist"><div class="muted">読み込み中…</div></div></div>
  </main>`;
  document.getElementById('bk').onclick=()=>go('/s/'+it.series_id);
  document.getElementById('sl').onclick=()=>go('/s/'+it.series_id);
  document.getElementById('ed').onclick=()=>go('/edit/i/'+id);
  const gal=document.getElementById('gal');
  gal.addEventListener('scroll',()=>{ const k=Math.round(gal.scrollLeft/gal.clientWidth); document.querySelectorAll('.dots span').forEach((d,j)=>d.classList.toggle('on',j===k)); },{passive:true});
  bindRows(); bindListing(it); loadHist(id);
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
  const base = isNew ? { code:'', series_id: pre.get('s') || '', category:'', spec:'', buy:'', sell:'', stock:0, photos:[], memo:'', needs_check:'', color:'', color_est:false } : state.items.find(i=>i.id===id);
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
    <div class="two">
      <div class="field"><label>色${it.color_est?'（写真から推定）':''}</label><select name="color"><option value="">未設定</option>${COLORS.map(([c])=>`<option ${it.color===c?'selected':''}>${c}</option>`).join('')}</select></div>
      <div class="field"><label>メモ</label><input name="memo" value="${esc(it.memo)}" placeholder="共箱 など"></div>
      ${hasRetail()?`<div class="sec">参考新品価格（任意）</div>
      <div class="two"><div class="field"><label>新品価格（円・税込）</label><input name="retail_price" inputmode="numeric" value="${esc(it.retail_price??'')}" placeholder="同じ型・寸法の現行品のみ"></div>
      <div class="field"><label>確認日</label><input name="retail_checked" type="date" value="${esc(it.retail_checked||'')}"></div></div>
      <div class="field"><label>出典URL（公式・百貨店など）</label><input name="retail_src" type="url" value="${esc(it.retail_src||'')}" placeholder="https://"></div>`:''}
    </div>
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
      stock: fd.get('stock')==='' ? null : Math.max(0,+fd.get('stock')), memo:fd.get('memo').trim(), needs_check:fd.get('needs_check').trim(), code:fd.get('code').trim(), color_est: (fd.get('color')===base.color ? !!base.color_est : false), color:fd.get('color') });
    if(hasRetail()){ const rp=String(fd.get('retail_price')||'').replace(/[^0-9]/g,''); const src=String(fd.get('retail_src')||'').trim();
      Object.assign(it,{ retail_price: rp?+rp:null, retail_src: /^https:\/\/[^\s"'<>]+$/.test(src)?src:'', retail_checked: fd.get('retail_checked')||null }); }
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
  const base = isNew ? { brand_id: state.brand || state.brands[0]?.id, name:'', memo:'', hero_photo:'' } : seriesById(id);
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
    ${hasDesc()?`<div class="field"><label>シリーズの説明文（カタログ・出品文に使います）</label><textarea name="description" rows="5">${esc(s.description||'')}</textarea></div>`:''}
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
      if(hasDesc()) s.description=(fd.get('description')||'').trim();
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
function menu(){
  const el=document.createElement('div'); el.className='sheet-wrap';
  el.innerHTML=`<div class="sheet"><p class="askmsg num">品目 ${state.items.length}件 ／ シリーズ ${state.series.length}件</p>
    <button class="btn" data-a="r">最新の状態にする</button>
    <button class="btn ghost" data-a="s">新しいシリーズを追加</button>
    ${MOCK?'<button class="btn ghost" data-a="m">お試しの変更をリセット</button>':'<button class="btn ghost" data-a="o">この端末からログアウト</button>'}
    <button class="btn ghost" data-a="x" style="border-color:transparent">閉じる</button></div>`;
  document.body.appendChild(el);
  el.onclick=async e=>{ const a=e.target.dataset?.a; if(!(e.target===el||a)) return; el.remove();
    if(a==='r'){ await safe(reload); render(); toast('最新の状態にしました'); }
    if(a==='s') go('/edit/s/new');
    if(a==='m'){ try{localStorage.removeItem('tw_mock_db');}catch(_){} location.reload(); }
    if(a==='o'){ if(await ask('この端末からログアウトします。次回は合言葉が必要です。','ログアウト',false)){ await api.logout(); location.reload(); } }
  };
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
    try{ await api.login(pw); await boot(); }catch(err){ viewLogin('合言葉が違います'); }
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
document.addEventListener('visibilitychange', async ()=>{
  if(document.visibilityState==='visible' && state.loaded && !location.hash.startsWith('#/edit')){ await safe(reload); render(); }
});
if('serviceWorker' in navigator && !MOCK) navigator.serviceWorker.register('sw.js').catch(()=>{});
boot();
