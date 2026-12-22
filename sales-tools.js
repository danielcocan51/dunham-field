/* Dunham Field sales: small helpers with no screen and no network, so they can be tested on their own.
   Route order, map links, CSV files and phone numbers. */
(function(g){
 'use strict';
 const R=3958.8,rad=x=>x*Math.PI/180;
 const has=p=>!!p&&Number.isFinite(p.lat)&&Number.isFinite(p.lng);
 function miles(a,b){const s=Math.sin(rad(b.lat-a.lat)/2)**2+Math.cos(rad(a.lat))*Math.cos(rad(b.lat))*Math.sin(rad(b.lng-a.lng)/2)**2;return 2*R*Math.asin(Math.min(1,Math.sqrt(s)))}
 function length(start,list,round){let d=0,p=start;for(const s of list){if(p)d+=miles(p,s);p=s}if(round&&start&&list.length)d+=miles(p,start);return d}
 /* Shortest order it can find: nearest stop first from several beginnings, then keep swapping while it gets shorter. */
 function order(start,stops,round){
  const n=stops.length;if(n<2)return stops.slice();
  const P=start?[start,...stops]:stops.slice(),N=P.length,d=P.map(a=>P.map(b=>miles(a,b))),loop=!!(round&&start);
  const cost=t=>{let c=0;for(let i=1;i<t.length;i++)c+=d[t[i-1]][t[i]];return loop?c+d[t[t.length-1]][t[0]]:c};
  const near=first=>{const t=[first],left=new Set(P.map((_,i)=>i));left.delete(first);while(left.size){const p=t[t.length-1];let b=-1;for(const i of left)if(b<0||d[p][i]<d[p][b])b=i;t.push(b);left.delete(b)}return t};
  const better=t=>{const lo=start?1:0;let c=cost(t),go=true,guard=0;
   while(go&&guard++<200){go=false;
    for(let i=lo;i<N-1;i++)for(let j=i+1;j<N;j++){const u=t.slice(0,i).concat(t.slice(i,j+1).reverse(),t.slice(j+1)),k=cost(u);if(k<c-1e-9){t=u;c=k;go=true}}
    for(let len=1;len<=3;len++)for(let i=lo;i+len<=N;i++){const seg=t.slice(i,i+len),rest=t.slice(0,i).concat(t.slice(i+len));for(let j=lo;j<=rest.length;j++){if(j===i)continue;for(const s of [seg,seg.slice().reverse()]){const u=rest.slice(0,j).concat(s,rest.slice(j)),k=cost(u);if(k<c-1e-9){t=u;c=k;go=true;j=rest.length+1;break}}}if(go)break}}
   return [t,c]};
  let best=null;for(const f of start?[0]:P.map((_,i)=>i).slice(0,12)){const r=better(near(f));if(!best||r[1]<best[1])best=r}
  const t=start?best[0].slice(1):best[0];return t.map(i=>P[i]);
 }
 /* Two cars: cut the area into slices around the start, close to the same number of stops each, then order each slice. */
 function split(start,stops,k,round){
  k=Math.max(1,Math.min(k,stops.length));if(k===1)return [order(start,stops,round)];
  const c=start||{lat:stops.reduce((a,s)=>a+s.lat,0)/stops.length,lng:stops.reduce((a,s)=>a+s.lng,0)/stops.length},cs=Math.cos(rad(c.lat)),ang=s=>Math.atan2(s.lat-c.lat,(s.lng-c.lng)*cs),by=stops.slice().sort((a,b)=>ang(a)-ang(b)),n=by.length;let best=null;
  for(let o=0;o<Math.min(n,24);o++){const ring=by.slice(o).concat(by.slice(0,o)),parts=[];let i=0;for(let x=0;x<k;x++){const m=Math.floor(n/k)+(x<n%k?1:0);parts.push(ring.slice(i,i+m));i+=m}const t=parts.map(p=>n>30?p:order(start,p,round)),l=t.map(p=>length(start,p,round)),v=Math.max(...l)+.25*l.reduce((a,b)=>a+b,0);if(!best||v<best[1])best=[t,v]}
  return best[0].map(p=>order(start,p,round));
 }
 /* ---------- Map links ---------- */
 const at=s=>s.address&&street(s.address)?s.address:has(s)?s.lat.toFixed(6)+','+s.lng.toFixed(6):s.address||'',e=encodeURIComponent;
 function legs(stops,size){const o=[];for(let i=0;i<stops.length;i+=size)o.push(stops.slice(i,i+size));return o}
 /* Google takes 3 stops on the way plus the last one on a phone, 9 plus one on a computer. It starts from where you are. */
 const googleSize=touch=>touch?4:10;
 const google=l=>'https://www.google.com/maps/dir/?api=1&travelmode=driving&destination='+e(at(l[l.length-1]))+(l.length>1?'&waypoints='+l.slice(0,-1).map(s=>e(at(s))).join('%7C'):'');
 const apple=l=>'https://maps.apple.com/directions?mode=driving&destination='+e(at(l[l.length-1]))+l.slice(0,-1).map(s=>'&waypoint='+e(at(s))).join('');
 const waze=s=>'https://waze.com/ul?'+(has(s)?'ll='+s.lat.toFixed(6)+'%2C'+s.lng.toFixed(6):'q='+e(s.address||''))+'&navigate=yes';
 /* ---------- Words and files ---------- */
 const street=a=>/^\s*\d+[A-Za-z]?[\s-]/.test(String(a||''));
 const city=a=>{const p=String(a||'').replace(/,?\s*(USA|United States)\s*$/i,'').split(',').map(x=>x.trim()).filter(Boolean);if(p.length<2)return p.length&&!street(p[0])?p[0].replace(/\s+(CA|California)?\s*\d{5}(-\d{4})?$/,''):'';const last=p[p.length-1];return /^(CA|California|[A-Z]{2})(\s+\d{5}(-\d{4})?)?$/i.test(last)||/^\d{5}/.test(last)?p[p.length-2].replace(/^.*\d+\s+.*(Suite|Ste|Unit)\s*\S+\s*/i,''):last};
 const phone=p=>{const d=String(p||'').replace(/(ext|x|#).*$/i,'').replace(/\D/g,'').replace(/^1(?=\d{10}$)/,'');return /^[2-9]\d{9}$/.test(d)?'('+d.slice(0,3)+') '+d.slice(3,6)+'-'+d.slice(6):String(p||'')};
 const tel=p=>{const d=String(p||'').replace(/(ext|x|#).*$/i,'').replace(/\D/g,'').replace(/^1(?=\d{10}$)/,'');return /^[2-9]\d{9}$/.test(d)?'+1'+d:''};
 function parseCsv(text){const rows=[];let r=[],f='',q=false;text=String(text||'').replace(/^\ufeff/,'');const sep=(text.split('\n')[0].match(/\t/g)||[]).length>(text.split('\n')[0].match(/,/g)||[]).length?'\t':',';
  for(let i=0;i<text.length;i++){const c=text[i];if(q){if(c==='"'){if(text[i+1]==='"'){f+='"';i++}else q=false}else f+=c}else if(c==='"'&&f==='')q=true;else if(c===sep){r.push(f);f=''}else if(c==='\n'||c==='\r'){if(c==='\r'&&text[i+1]==='\n')i++;r.push(f);rows.push(r);r=[];f=''}else f+=c}
  if(f!==''||r.length){r.push(f);rows.push(r)}return rows.filter(x=>x.some(y=>y.trim()))}
 const HEAD={company:/^(company|business|name of business|business name|company name|site|property name|customer|account)$/,contact:/^(contact|contact name|name|full name|person|first name)$/,phone:/^(phone|phone number|telephone|tel|mobile|cell|work phone)$/,email:/^(email|e-?mail|email address)$/,address:/^(address|full address|street|street address|location|mailing address)$/,city:/^(city|town)$/,state:/^(state|st)$/,zip:/^(zip|zip ?code|postal( code)?)$/,notes:/^(notes?|comments?|description|details)$/,btype:/^(type|building type|property type|industry|category)$/,ask_for:/^(ask for|title|role|decision maker|manager)$/,hours:/^(hours|open hours|business hours)$/,equipment:/^(equipment|units|hvac)$/};
 function mapCsv(rows){if(rows.length<2)return {rows:[],cols:[]};const h=rows[0].map(x=>x.trim().toLowerCase()),ix={};for(const k in HEAD){const i=h.findIndex(x=>HEAD[k].test(x));if(i>=0)ix[k]=i}
  const get=(r,k)=>ix[k]==null?'':String(r[ix[k]]||'').trim();return {cols:Object.keys(ix),rows:rows.slice(1).map(r=>{const o={};for(const k of ['company','contact','phone','email','address','notes','btype','ask_for','hours','equipment'])o[k]=get(r,k);const tail=[get(r,'city'),[get(r,'state'),get(r,'zip')].filter(Boolean).join(' ')].filter(Boolean).join(', ');if(tail&&!o.address.toLowerCase().includes(get(r,'city').toLowerCase()||'\u0000'))o.address=[o.address,tail].filter(Boolean).join(', ');if(!o.company&&o.contact)o.company=o.contact;return o})}}
 /* A cell that starts like a formula gets a quote in front, so a spreadsheet never runs it. */
 const cell=v=>{v=String(v==null?'':v);if(/^[=+\-@\t\r]/.test(v)&&!/^[+-]?[\d\s().-]+$/.test(v))v="'"+v;return /[",\n\r]/.test(v)?'"'+v.replace(/"/g,'""')+'"':v};
 const toCsv=(cols,rows)=>[cols.map(c=>cell(c[1])).join(','),...rows.map(r=>cols.map(c=>cell(typeof c[0]==='function'?c[0](r):r[c[0]])).join(','))].join('\r\n');
 const T={miles,length,order,split,legs,google,googleSize,apple,waze,street,city,phone,tel,parseCsv,mapCsv,toCsv,has};
 if(typeof module==='object'&&module.exports)module.exports=T;else g.SalesTools=T;
})(typeof globalThis!=='undefined'?globalThis:this);
