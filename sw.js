/* Invoice tracker offline cache. Change VERSION when you upload new app files. */
const VERSION='invoice-tracker-2026-12-22';
const FILES=['./','index.html','app.js','config.js','manifest.webmanifest','msal-browser.min.js','jszip.min.js','pdf-lib.min.js','fontkit.umd.min.js','sans-Regular.ttf','sans-Bold.ttf','icon-192.png','icon-512.png','icon-maskable-512.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(VERSION).then(c=>c.addAll(FILES)).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==VERSION).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{
  const r=e.request,u=new URL(r.url);
  if(r.method!=='GET'||u.origin!==location.origin)return;
  const key=r.mode==='navigate'?'index.html':r;
  // network first so new versions arrive, cache when offline
  e.respondWith(fetch(r).then(res=>{if(res.ok&&r.mode!=='navigate'){const cp=res.clone();caches.open(VERSION).then(c=>c.put(r,cp))}return res}).catch(()=>caches.match(key,{ignoreSearch:true}).then(m=>m||caches.match('./'))));
});
