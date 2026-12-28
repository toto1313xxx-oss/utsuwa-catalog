const C='tw-v1';
self.addEventListener('install',e=>{self.skipWaiting();});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==C).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));});
self.addEventListener('fetch',e=>{
  const u=new URL(e.request.url);
  if(e.request.method!=='GET'||u.origin!==location.origin) return;
  if(u.pathname.includes('/photos/')||u.pathname.includes('/vendor/')||u.pathname.includes('/models/')){  // 写真と版番号付きライブラリは一度取れば変わらない
    e.respondWith(caches.open(C).then(c=>c.match(e.request).then(r=>r||fetch(e.request).then(res=>{if(res.ok)c.put(e.request,res.clone()).catch(()=>{});return res;}))).catch(()=>fetch(e.request)));   // 端末に保存できない時は普通に読む
  } else {
    e.respondWith(fetch(e.request).then(res=>{if(res.ok){const cl=res.clone();caches.open(C).then(c=>c.put(e.request,cl)).catch(()=>{});}return res;}).catch(()=>caches.match(e.request)));
  }
});
