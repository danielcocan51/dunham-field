/* Dunham HVAC Field: lets the app open with no signal.
   Pages: try the network first, fall back to the saved copy.
   Libraries and fonts: use the saved copy, refresh it in the background.
   Server data (supabase.co) is never cached here; the app keeps its own copy. */
const V='field-v34';
const SHELL=['./','index.html','manifest.webmanifest','favicon.svg','favicon-96.png','apple-touch-icon.png','logo-512.png','equip-review.js','equip-review.css','survey-location.js','survey-location.css','email-templates.js','parts-catalog.js',
 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.js',
 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js',
 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(V).then(c=>Promise.all(SHELL.map(u=>c.add(new Request(u,{mode:u.startsWith('http')?'cors':'same-origin'})).catch(()=>{})))).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==V).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
const timeout=(p,ms)=>Promise.race([p,new Promise((_,no)=>setTimeout(()=>no(new Error('slow')),ms))]);
self.addEventListener('fetch',e=>{
 const r=e.request,u=new URL(r.url);
 if(r.method!=='GET'||u.hostname.endsWith('supabase.co')||u.hostname.includes('arcgisonline')||u.hostname.includes('nominatim')||/\/(privacy|eula|inventory|afv-climate)(\.html)?$/.test(u.pathname))return;
 if(r.mode==='navigate'||(u.origin===location.origin&&/\/(index\.html)?$/.test(u.pathname))){
  e.respondWith(timeout(fetch(r.url,{cache:'no-cache',credentials:'same-origin'}),6000).then(res=>{if(res.ok){const c=res.clone();caches.open(V).then(x=>x.put('index.html',c))}return res}).catch(()=>caches.match('index.html').then(m=>m||caches.match('./'))));return}
 if(u.origin===location.origin||/cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com|fonts\.(googleapis|gstatic)\.com|tessdata/.test(u.hostname)){
  e.respondWith(caches.open(V).then(async c=>{const hit=await c.match(r);const net=fetch(r).then(res=>{if(res.ok||res.type==='opaque')c.put(r,res.clone());return res}).catch(()=>hit);return hit||net}));}
});
