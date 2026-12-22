/* Dunham HVAC Field: lets the app open with no signal.
   Pages: try the network first, fall back to the saved copy.
   Libraries and fonts: use the saved copy, refresh it in the background.
   Server data (supabase.co) is never cached here; the app keeps its own copy. */
const V='field-v49';
const SHELL=['./','index.html','manifest.webmanifest','favicon.svg','favicon-96.png','apple-touch-icon.png','logo-512.png','logo-light.svg','logo-dark.svg','equip-review.js','equip-review.css','survey-location.js','survey-location.css','email-templates.js','parts-catalog.js','sales-tools.js','sales.js',
 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.js',
 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js',
 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css'];
// Keep the previous working version if an update is interrupted. Third-party
// libraries have versioned URLs, so an existing copy of that URL can be reused.
self.addEventListener('install',e=>e.waitUntil((async()=>{
 const cache=await caches.open(V);
 await Promise.all(SHELL.map(async url=>{
  const cdn=url.startsWith('https:');
  const req=new Request(url,{mode:cdn?'cors':'same-origin',cache:'reload'});
  try{await cache.add(req)}
  catch(err){
   if(cdn){
    const saved=await caches.match(req);
    if(saved&&saved.ok){await cache.put(req,saved);return}
   }
   if(url==='index.html'||url.endsWith('.js')||url.endsWith('.css'))throw err
  }
 }));
 await self.skipWaiting()
})()));
self.addEventListener('activate',e=>e.waitUntil((async()=>{
 const keys=await caches.keys();
 await Promise.all(keys.filter(k=>k!==V&&/^field-v\d+(-[a-z]+)?$/.test(k)).map(k=>caches.delete(k)));
 await self.clients.claim()
})()));
const timeout=(p,ms)=>Promise.race([p,new Promise((_,no)=>setTimeout(()=>no(new Error('slow')),ms))]);
self.addEventListener('fetch',e=>{
 const r=e.request,u=new URL(r.url);
 if(r.method!=='GET'||u.hostname.endsWith('supabase.co')||u.hostname.includes('arcgisonline')||u.hostname.includes('nominatim')||/\/(privacy|eula|inventory|afv-climate|unsubscribe)(\.html)?$/.test(u.pathname))return;
 if(u.origin===location.origin&&/^\/(index\.html)?$/.test(u.pathname)){
  e.respondWith((async()=>{
   const cache=await caches.open(V);
   try{
    const res=await timeout(fetch(r.url,{cache:'no-cache',credentials:'same-origin'}),6000);
    if(res.ok&&res.headers.get('content-type')?.includes('text/html')){
     await cache.put('index.html',res.clone()).catch(()=>{});
    }
    if(res.status<500)return res
   }catch(_){}
   return await cache.match('index.html')||await cache.match('./')||Response.error()
  })());
  return
 }
 if(r.mode==='navigate')return;
 if(u.origin===location.origin||/cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com|fonts\.(googleapis|gstatic)\.com|tessdata/.test(u.hostname)){
  e.respondWith(caches.open(V).then(async c=>{const hit=await c.match(r);const net=fetch(r).then(res=>{if(res.ok||res.type==='opaque')c.put(r,res.clone());return res}).catch(()=>hit);return hit||net}));}
});
