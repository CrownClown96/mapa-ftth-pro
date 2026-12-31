// Mapa FTTH Pro - service worker: funciona offline com o app e os trechos de mapa já vistos
const APP='ftth-app-v64', TILES='ftth-tiles-v1';
const SHELL=['./','./index.html','./manifest.webmanifest','./icon.svg','./icon-192.png',
 './equipe.js','./lib/leaflet.css','./lib/leaflet.js','./lib/leaflet-rotate.js','./lib/images/layers.png','./lib/xlsx.full.min.js','./lib/images/layers-2x.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(APP).then(c=>c.addAll(SHELL)).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==APP&&k!==TILES).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{
  const u=e.request.url;
  if(e.request.method!=='GET')return;
  // servidor da empresa (login, mapa, fotos): sempre direto, nunca guardar
  if(new URL(u).origin===location.origin&&/\/api\//.test(u))return;
  // satélite do Google: nunca guardar (regra do Google); vai direto para a rede
  if(/googleapis\.com/.test(u))return;
  if(/tile\.openstreetmap\.org|arcgisonline\.com|maptiles\.arcgis\.com/.test(u)){
    // mapa: usa o que está guardado, busca na rede se não tiver
    e.respondWith(caches.open(TILES).then(c=>c.match(e.request).then(r=>r||fetch(e.request).then(res=>{c.put(e.request,res.clone());return res}))));
    return;
  }
  // app: rede primeiro (pega atualizações), cache se estiver sem sinal
  e.respondWith(fetch(e.request,{cache:'no-cache'}).then(res=>{const cp=res.clone();caches.open(APP).then(c=>c.put(e.request,cp));return res}).catch(()=>caches.match(e.request)));
});
