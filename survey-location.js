/* Survey location and indoor guides (Claude, branch claude/k-survey-location).
   1. "Use my location here" on the site survey form. Location is read only when the tech taps it.
      The reading shows its accuracy, can be nudged on a small map or cancelled, and is turned into a
      blueprint spot with the site's saved satellite alignment (lat, lng, zoom, refWidth), so the spot is
      the same on every phone, tablet and computer. With no saved alignment the reading stays in the
      draft and, after Save, on this phone only, to be placed later. Raw readings never go on the
      shared unit: only the placed pin (x, y, level) does. If the alignment changes between the
      preview and Save, the spot is worked out again and must be checked before it is used. An existing pin is never moved
      without the tech saying so, and never if someone else moved it meanwhile.
   2. The Inside level shows the roof and outside outlines of the picked building as dashed,
      read-only guides.
   Uses the app's own helpers (L, U, ui, S, render, toast, esc, drawing, bpShape, siteRows, mapRef,
   svKeep, canSv, viewing, cur, geoWhy). Loaded after the main script. Nothing here runs until asked. */
(function(){
 'use strict';
 const GOOD=8,WEAK=20,MAX=60,TIME=20000,OUT=['Outside','Roof','Upper roof'];
 let live=null,seq=0;
 const r2=n=>Math.round(n*100)/100,r7=n=>Math.round(n*1e7)/1e7;
 // Web Mercator, the same projection the satellite map uses, in pixels at zoom z (256 px tiles)
 function proj(lat,lng,z){const s=256*Math.pow(2,z),sn=Math.max(-0.9999,Math.min(0.9999,Math.sin(lat*Math.PI/180)));return {x:(lng+180)/360*s,y:(0.5-Math.log((1+sn)/(1-sn))/(4*Math.PI))*s}}
 // The alignment counts only when it was saved on purpose with its width (refWidth). Without it the
 // photo's scale depends on the screen, so a spot would land differently on each device.
 function aligned(lm){return !!(lm&&Number.isFinite(+lm.lat)&&Number.isFinite(+lm.lng)&&mapRef(lm))}
 function toBp(lm,lat,lng){if(!aligned(lm))return null;const z=+lm.zoom||19,k=mapRef(lm)/400,c=proj(+lm.lat,+lm.lng,z),p=proj(lat,lng,z);return {x:200+(p.x-c.x)/k,y:130+(p.y-c.y)/k}}
 function fromBp(lm,x,y){const z=+lm.zoom||19,k=mapRef(lm)/400,c=proj(+lm.lat,+lm.lng,z),s=256*Math.pow(2,z),px=c.x+(x-200)*k,py=c.y+(y-130)*k,lng=px/s*360-180,n=Math.PI-2*Math.PI*py/s;return {lat:180/Math.PI*Math.atan(0.5*(Math.exp(n)-Math.exp(-n))),lng}}
 function mPerUnit(lm){const z=+lm.zoom||19;return 40075016.686*Math.cos((+lm.lat)*Math.PI/180)/(256*Math.pow(2,z))*mapRef(lm)/400}
 // the saved alignment as one string; a reading remembers it so a later re-alignment is noticed
 const alKey=lm=>aligned(lm)?[+lm.lat,+lm.lng,+lm.zoom||19,mapRef(lm)].join(','):'';
 // readings not placed yet stay on this phone only, never on the shared unit (a tech's raw location stays on their device)
 const PK='dunham-sl-pending';
 function pendAll(){try{const o=JSON.parse(localStorage.getItem(PK)||'{}');return o&&typeof o==='object'?o:{}}catch(e){return {}}}
 function pendGet(id){const r=id&&pendAll()[id];return r&&Number.isFinite(+r.lat)&&Number.isFinite(+r.lng)?r:null}
 function pendSet(id,r){if(!id)return;const o=pendAll();if(r)o[id]=r;else delete o[id];const k=Object.keys(o);if(k.length>200)k.sort((a,b)=>String(o[a].at).localeCompare(String(o[b].at))).slice(0,k.length-200).forEach(x=>delete o[x]);try{localStorage.setItem(PK,JSON.stringify(o))}catch(e){}}
 const ioOf=d=>d&&d.lv==='Inside'?'in':'out';
 const lvFor=(d,io)=>io==='in'?'Inside':(d.lv==='Inside'||!OUT.includes(d.lv)?'Outside':d.lv);
 const pinOf=u=>JSON.stringify([u&&u.x!=null?+u.x:null,u&&u.y!=null?+u.y:null,u?lvOf(u):'']);
 const can=()=>!!ui.sv&&typeof canSv==='function'&&canSv()&&!(typeof viewing==='function'&&viewing());
 // turn a reading into a draft location: where it goes, and whether it can be placed
 function compute(d,rd){
  const io=rd.io==='in'?'in':'out',g={lat:r7(+rd.lat),lng:r7(+rd.lng),acc:Math.max(1,Math.round(+rd.acc||0)),n:rd.n||1,at:rd.at||new Date().toISOString(),by:rd.by||S.me,io,lv:lvFor(d,io)};
  const l=L(d.loc),lm=l&&l.map;g.al=alKey(lm);
  if(!aligned(lm)){g.st='noalign';return g}
  const p=toBp(lm,g.lat,g.lng);
  if(!p||!(p.x>=0&&p.x<=400&&p.y>=0&&p.y<=260)){g.st='off';return g}
  g.x=r2(p.x);g.y=r2(p.y);g.st=g.acc>MAX?'rough':'got';return g
 }
 function stop(){if(live){try{if(live.watch!=null)navigator.geolocation.clearWatch(live.watch)}catch(e){}clearTimeout(live.timer)}live=null}
 // a reading belongs to one draft on one page; anything else means the tech moved on, so it is dropped
 function stale(tok){return !live||live.tok!==tok||!ui.sv||ui.sv!==live.d||ui.sv.rsId!==live.rid||(typeof cur==='function'&&cur().v!=='survey')}
 function liveTxt(){if(!live)return '';const b=live.best;return b?'Within about '+b.acc+' m'+(live.n>1?' ('+live.n+' readings)':'')+(b.acc>WEAK?'. The signal is weak here.':''):'Waiting for the first reading…'}
 function paintLive(){const e=document.getElementById('sl-live');if(e)e.textContent=liveTxt();const b=document.querySelector('[data-sl="use"]');if(b&&live)b.disabled=!live.best}
 function start(){
  const d=ui.sv;if(!d||!can())return;
  if(!navigator.geolocation){ui.slMsg={rid:d.rsId,t:'This device cannot share its location. Place the unit by hand on the blueprint.'};render();return}
  stop();const tok=++seq;ui.slMsg=null;
  live={tok,d,rid:d.rsId,best:null,n:0,io:(d.gps&&d.gps.io)||ioOf(d),watch:null,timer:0};
  try{live.watch=navigator.geolocation.watchPosition(p=>onPos(tok,p),e=>onErr(tok,e),{enableHighAccuracy:true,maximumAge:0,timeout:TIME})}catch(e){onErr(tok,{code:2});return}
  live.timer=setTimeout(()=>finish(tok),TIME);render()
 }
 function onPos(tok,p){
  if(stale(tok)){if(live&&live.tok===tok)stop();return}
  const c=p&&p.coords;if(!c||!Number.isFinite(c.latitude)||!Number.isFinite(c.longitude))return;
  live.n++;const acc=Math.max(1,Math.round(+c.accuracy||9999));
  if(!live.best||acc<live.best.acc)live.best={lat:c.latitude,lng:c.longitude,acc};
  paintLive();if(live.best.acc<=GOOD&&live.n>=2)finish(tok)
 }
 function onErr(tok,e){
  if(stale(tok)){if(live&&live.tok===tok)stop();return}
  if(e&&e.code!==1&&live.best){finish(tok);return}
  const rid=live.rid;stop();
  ui.slMsg={rid,t:e&&e.code===1?(typeof geoWhy==='function'?geoWhy(e):'Location is turned off for this app. Allow location in your phone settings, then try again.')+' You can still place the unit by hand.':'Could not get your location. Step near a door or window and try again, or place the unit by hand.'};render()
 }
 function finish(tok){
  if(stale(tok)){if(live&&live.tok===tok)stop();return}
  const b=live.best,n=live.n,io=live.io,rid=live.rid,d=ui.sv;stop();
  if(!b){ui.slMsg={rid,t:'Could not get your location in time. Step near a door or window and try again, or place the unit by hand.'};render();return}
  d.gps=compute(d,{...b,n,io,at:new Date().toISOString(),by:S.me});svKeep(1);render()
 }
 function nudge(ev,svg){
  const d=ui.sv,g=d&&d.gps;if(!g||g.ok||g.x==null||!ev||!svg.getBoundingClientRect)return;
  const r=svg.getBoundingClientRect();if(!(r.width>0&&r.height>0))return;
  g.x=r2(Math.max(0,Math.min(400,(ev.clientX-r.left)/r.width*400)));g.y=r2(Math.max(0,Math.min(260,(ev.clientY-r.top)/r.height*260)));g.moved=1;svKeep(1);render()
 }
 function use(){
  const d=ui.sv;if(!d||!can())return;
  // a tap while the phone is still reading ends the reading and uses it. A weak reading stops at the
  // review instead, so the tech sees the warning before it goes on the map.
  if(live&&live.d===d){finish(live.tok);const r=ui.sv;if(r!==d||!d.gps||d.gps.st!=='got'||d.gps.x==null||d.gps.acc>WEAK)return}
  const g=d.gps;if(!g||g.st!=='got'||g.x==null)return;
  if(d.edit){const u=U(d.edit);if(u&&!u.ghost&&u.x!=null&&!g.ask&&!g.rep){g.ask=1;svKeep(1);render();return}g.pin0=pinOf(u)}
  ui.slMsg=null;delete g.ask;if(!g.ok)g.lv0=d.lv;g.ok=1;d.lv=g.lv;svKeep(1);render()
 }
 // undo the level change a confirmed spot made, unless the tech picked another level since
 function unconfirm(d){const g=d&&d.gps;if(!g)return;if(g.ok&&g.lv0!=null&&d.lv===g.lv)d.lv=g.lv0;delete g.ok;delete g.lv0;delete g.pin0;delete g.rep}
 function act(a,v,ev,el){
  const d=ui.sv;
  if(a==='start'){start();return}
  if(a==='cancel'){stop();if(d){unconfirm(d);delete d.gps;svKeep(1)}ui.slMsg=null;render();return}
  if(a==='use'){use();return}
  if(a==='again'){if(d&&d.gps){unconfirm(d);if(d.gps.io)ui.slIo=d.gps.io;delete d.gps;svKeep(1)}start();if(live&&ui.slIo){live.io=ui.slIo;ui.slIo=null}return}
  if(a==='io'){const io=v==='in'?'in':'out';if(live){live.io=io;render();return}if(d&&d.gps&&!d.gps.ok){const g=d.gps;d.gps=compute(d,{...g,io});if(g.moved&&d.gps.x!=null){d.gps.x=g.x;d.gps.y=g.y;d.gps.moved=1}svKeep(1);render()}return}
  if(a==='move'){if(d&&d.gps&&d.gps.ask){d.gps.rep=1;delete d.gps.ask;use()}return}
  if(a==='keep'){if(d){delete d.gps;svKeep(1)}render();return}
  if(a==='change'){if(d&&d.gps){unconfirm(d);svKeep(1)}render();return}
  if(a==='saved'){if(!d||!d.edit)return;const rd=pendGet(d.edit);if(!rd)return;d.gps=compute(d,{...rd,n:rd.n||1});svKeep(1);render();return}
  if(a==='nudge'){nudge(ev,el);return}
  if(a==='guide'){const lid=el&&el.dataset.lid;if(!lid)return;ui.slGuide={...(ui.slGuide||{}),[lid]:v||'all'};render();return}
 }
 // the small map in the survey form: the level, the guides on Inside, other units, the reading and its accuracy
 function preview(d,g,tap){
  const l=L(d.loc),lm=l&&l.map,k=aligned(lm)?mPerUnit(lm):0,rr=k?Math.max(4,Math.min(260,g.acc/k)):0;
  const others=S.units.filter(u=>!u.retired&&!u.ghost&&u.loc===d.loc&&u.id!==d.edit&&u.x!=null&&lvOf(u)===g.lv).map(u=>`<circle cx="${u.x*4}" cy="${u.y*2.6}" r="3" class="slother"/>`).join('');
  return `<svg class="slprev${tap?' sltap':''}" viewBox="0 0 400 260" ${tap?'data-sl="nudge" ':''}role="img" aria-label="${esc(g.lv)} map with your location">${drawing(g.lv,'p',d.loc)}${g.lv==='Inside'?guides(d.loc,'p'):''}${others}<circle cx="${g.x}" cy="${g.y}" r="${r2(rr)}" class="slacc"/><circle cx="${g.x}" cy="${g.y}" r="6" class="sldot"/></svg>`
 }
 const btn=(a,t,cls,v)=>`<button type="button" class="sm${cls?' '+cls:''}" data-sl="${a}"${v!=null?` data-v="${esc(v)}"`:''}>${t}</button>`;
 function ioChips(io){return `<div class="row slio" role="group" aria-label="Where you are standing">${['out','in'].map(x=>`<button type="button" class="chip${io===x?' on':''}" data-sl="io" data-v="${x}" aria-pressed="${io===x}">${x==='in'?'Inside the building':'Outside or on the roof'}</button>`).join('')}</div>`}
 function form(d){
  if(!d||!can())return '';
  // the site's map alignment changed since this reading (lined up again here or on another device):
  // work the spot out again from the reading, take back any confirmation, and say so
  if(d.gps&&!(live&&live.d===d)&&d.gps.al!==alKey(L(d.loc)&&L(d.loc).map)){const o=d.gps,was=o.ok||o.x!=null;unconfirm(d);d.gps=compute(d,o);if(was)ui.slMsg={rid:d.rsId,t:'The site map was lined up again after your reading, so the spot was worked out again. Check it before you use it.'};svKeep(1)}
  const g=d.gps,msg=ui.slMsg&&ui.slMsg.rid===d.rsId?`<div class="err">${esc(ui.slMsg.t)}</div>`:'';
  if(live&&live.d===d)return `<div class="slbox" id="sl-box"><b>Finding where you are</b>${ioChips(live.io)}<div class="meta" id="sl-live" aria-live="polite">${esc(liveTxt())}</div><div class="row">${btn('use','Use this spot','primary')}${btn('cancel','Cancel','ghost')}</div></div>`.replace('data-sl="use">',live.best?'data-sl="use">':'data-sl="use" disabled>');
  if(!g){
   const u=d.edit&&U(d.edit),rd=u&&!u.ghost?pendGet(u.id):null,lm=L(d.loc)&&L(d.loc).map;
   const old=rd?`<div class="meta">A location was saved on this phone for this unit${rd.at?' on '+esc(longDate(String(rd.at).slice(0,10))):''}, within about ${+rd.acc||'?'} m.${aligned(lm)?'':' Line up the satellite photo on the blueprint to place it.'}</div>${aligned(lm)?`<div class="row">${btn('saved','Place it from that reading')}</div>`:''}`:'';
   return `<div class="slbox" id="sl-box">${msg}${old}<div class="row">${btn('start','Use my location here')}</div><div class="meta">Puts this unit on the site map where you are standing. Your phone asks first.</div></div>`
  }
  const wk=g.acc>WEAK,acc=`within about ${g.acc} m`;
  if(g.ok)return `<div class="slbox on" id="sl-box">${preview(d,g,false)}<div class="meta">Goes on the ${esc(g.lv.toLowerCase())} map at this spot when you save (${acc}${g.moved?', moved by you':''}).</div><div class="row">${btn('change','Change')}${btn('cancel','Remove','ghost')}</div></div>`;
  if(g.ask)return `<div class="slbox" id="sl-box">${preview(d,g,false)}<div class="hint warnh">${esc(U(d.edit).tag||'This unit')} is already on the map. Move it to where you are?</div><div class="row">${btn('move','Move it here','primary')}${btn('keep','Keep the old spot','ghost')}</div></div>`;
  const keep=' The reading is kept on this phone with this unit when you save.',rows=`<div class="row">${btn('again','Read again')}${btn('cancel','Remove','ghost')}</div>`;
  if(g.st==='noalign')return `<div class="slbox" id="sl-box">${msg}<div class="hint warnh">The satellite photo for this site is not lined up yet, so the unit can't be placed from your location.${keep} Once the photo is lined up on the blueprint, open this unit in the survey to place it.</div><div class="meta">Location ${acc}.</div>${rows}</div>`;
  if(g.st==='off')return `<div class="slbox" id="sl-box">${msg}<div class="hint warnh">Your location is outside this site's drawing. Check you are at the right site.${keep}</div><div class="meta">Location ${acc}.</div>${rows}</div>`;
  if(g.st==='rough')return `<div class="slbox" id="sl-box">${msg}<div class="hint warnh">The signal is too weak to place the unit: about ${g.acc} m off.${keep} Read again near a door or window, or place it by hand later.</div>${rows}</div>`;
  return `<div class="slbox" id="sl-box">${msg}${ioChips(g.io)}${preview(d,g,true)}<div class="meta">Location ${acc}. Tap the map to move the dot if it is off.</div>${wk?`<div class="hint warnh">The signal is weak here, so the spot could be off by about ${g.acc} m. Check it on the map, or step near a door or window and read again.</div>`:''}<div class="row">${btn('use',wk?'Use it anyway':'Use this spot','primary')}${btn('again','Read again')}${btn('cancel','Cancel','ghost')}</div></div>`
 }
 const has=d=>!!(d&&d.gps);
 // called by the survey save, just before the unit is written. Places the unit only when the tech
 // confirmed the spot, the level still matches, and nobody moved the pin since. Always keeps the reading.
 function apply(d,u,isNew){
  const g=d&&d.gps;if(!g||!u)return 0;if(live&&live.d===d)stop();
  const raw={lat:g.lat,lng:g.lng,acc:g.acc,at:g.at,by:g.by,io:g.io};let placed=0,why='';
  if(g.ok&&g.x!=null&&g.y!=null){
   if(g.al!==alKey(L(d.loc)&&L(d.loc).map))why=' was saved, but the site map was lined up again after your reading, so it was not placed. Open it in the survey to place it from the reading.';
   else if(g.lv!==d.lv)why=' was saved, but its level was changed after the location was taken, so it was not placed. The reading is kept on this phone.';
   else if(!isNew&&pinOf(u)!==g.pin0)why=' was moved on the map by someone else while you were here, so it stays where they put it. Your reading is kept on this phone.';
   else{u.x=Math.round(g.x/4*1000)/1000;u.y=Math.round(g.y/2.6*1000)/1000;u.lv=g.lv;placed=1}
  }
  pendSet(u.id,placed?null:{...raw,loc:d.loc});
  if(why){const t=u.tag;setTimeout(()=>toast(t+why),60)}
  return placed
 }
 // which building's outlines to show on Inside: the one picked here, else the full-screen building filter, else all
 function guideSel(lid){
  const l=L(lid),ids=new Set(siteRows(l).map(([id])=>id)),pick=(ui.slGuide||{})[lid];
  if(pick==='off'||pick==='all')return pick;if(pick&&ids.has(pick))return pick;
  const f=String(ui.fsFilter||'');if(f.startsWith('building:')&&ids.has(f.slice(9)))return f.slice(9);
  return 'all'
 }
 const outlines=(l,sel)=>OUT.flatMap(n=>((l.plan||{})[n]||[]).filter(a=>!a.outsideScope&&(sel==='all'||a.buildingId===sel)).map(a=>[n,a]));
 function guides(lid,k){
  const l=L(lid);if(!l||l.ghost)return '';const sel=guideSel(lid);if(sel==='off')return '';
  const sh=outlines(l,sel).map(([n,a])=>bpShape(a,n,false,true)).join('');
  return sh?`<g class="slguide" aria-hidden="true" pointer-events="none">${sh}</g>`:''
 }
 function guideBar(lid){
  const l=L(lid);if(!l||l.ghost)return '';
  const all=outlines(l,'all');if(!all.length)return '<div class="meta slgmeta">Draw the building outline on the Roof or Outside level. It shows here as a guide for placing inside units.</div>';
  const sel=guideSel(lid),rows=siteRows(l).filter(([id])=>all.some(([,a])=>a.buildingId===id));
  const chip=(v,t)=>`<button type="button" class="chip${sel===v?' on':''}" data-sl="guide" data-lid="${esc(lid)}" data-v="${esc(v)}" aria-pressed="${sel===v}">${esc(t)}</button>`;
  return `<div class="row chipscroll slgbar" role="group" aria-label="Building outline guide">${rows.length?chip('all','All buildings')+rows.map(([id,n])=>chip(id,n)).join(''):chip('all','Show building outline')}${chip('off','Hide outline')}</div><div class="meta slgmeta">The roof and outside outlines show as dashed guides here. Change them on the Roof or Outside level.</div>`
 }
 document.addEventListener('click',e=>{const t=e.target&&e.target.closest&&e.target.closest('[data-sl]');if(!t||t.disabled)return;e.preventDefault();e.stopPropagation();act(t.dataset.sl,t.dataset.v,e,t)},true);
  window.SVLOC={form,apply,has,guides,guideBar,act,_:{proj,toBp,fromBp,aligned,mPerUnit,compute,pinOf,onPos:(p)=>live&&onPos(live.tok,p),onErr:(e)=>live&&onErr(live.tok,e),finish:()=>live&&finish(live.tok),live:()=>live,stop}};
})();
