/* Equipment review: read the unit's photos, then let the tech accept each field.
   Nothing is written until the tech taps Use on a line. A scan, a stop, a reply that arrives after
   switching units, losing edit rights or someone else's edit all leave what is saved as it was.
   With the AI reader set up and on (paiCheck, paiRead, paiSpecs in the main script):
   - every photo of the unit goes in one read, which says what each photo shows, copies what the plates print,
     and asks for the photos that would settle what is missing or doesn't agree;
   - then the maker's spec for that exact model is looked up on the web.
   What the photos show wins over the lookup. A motor or compressor plate counts as what is installed; when the
   unit's own plate or the maker's spec says something else, both are shown and both are kept.
   Lookups only fill blank fields; a value someone typed is never replaced by one.
   Daniel, Dec 22: units get modified (refrigerant changed, parts swapped), so a value already on a unit is never
   replaced by the reader, the photos or the lookup. A different reading is shown beside it, and can be saved beside it.
   Refrigerant and charge are never looked up, and a different refrigerant or charge is a note only.
   Without the AI reader, the phone reads the nameplate photos as before (loadTess, plPrep, parsePlate). */
(function(){
 'use strict';
 const NM={make:'Make',model:'Model',serial:'Serial',size:'Size',tons:'Cooling tons',btu:'Cooling BTU',heatIn:'Heat input BTU',heatOut:'Heat output BTU',eff:'Efficiency',ref:'Refrigerant',charge:'Factory charge',volts:'Voltage',phase:'Phase',mfg:'Manufactured',mca:'MCA',mocp:'Max fuse or breaker',rla:'Compressor RLA',lra:'Compressor LRA',fla:'Fan motor FLA',comp:'Compressor model',compType:'Compressor type',ncomp:'Number of compressors',bmHp:'Blower motor HP',bmRpm:'Blower motor RPM',bmFrame:'Motor frame',bmModel:'Blower motor model',cfmHp:'Condenser fan motor HP',cfmRpm:'Condenser fan RPM',cfmModel:'Condenser fan motor model',belt:'Belt size',mPulley:'Motor pulley',bPulley:'Blower pulley',filters:'Filters',cfm:'CFM',drive:'Drive',gasType:'Gas type',stages:'Heat stages',meter:'Metering device'};
 const ORDER=Object.keys(NM);
 const SHOW={unit_plate:'Unit nameplate',indoor_unit_plate:'Indoor unit nameplate',blower_motor_plate:'Blower motor plate',condenser_fan_motor_plate:'Condenser fan motor plate',compressor_plate:'Compressor plate',wiring_diagram:'Wiring diagram',belt_and_pulleys:'Belt and pulleys',filter_rack:'Filters',control_box:'Control box',whole_unit:'Whole unit',other:'Other',unreadable:'Too blurry to read'};
 const ASK={closer_unit_plate:'A closer, straight photo of the unit nameplate',indoor_unit_plate:'The indoor unit\u2019s nameplate',blower_motor_plate:'The blower motor\u2019s nameplate',condenser_fan_motor_plate:'The condenser fan motor\u2019s nameplate',compressor_plate:'The compressor\u2019s nameplate',wiring_diagram:'The wiring diagram',belt_and_pulleys:'The belt and pulleys, with the numbers showing',filter_rack:'The filters, with the size showing'};
 const PLATEISH=new Set(['unit_plate','indoor_unit_plate','other','unreadable']);
 // On fans, the blower motor is the fan motor.
 const fanish=o=>/fan|hood|swamp|make-up/i.test((o&&o.type)||'');
 const nm=(k,o)=>fanish(o)&&/^bm/.test(k)?NM[k].replace('Blower motor','Fan motor'):NM[k];
 const ask=(a,o)=>a==='blower_motor_plate'&&fanish(o)?'The fan motor\u2019s nameplate':ASK[a];
 const NOTE_ONLY=new Set(['ref','charge']),NO_LOOK=new Set(['ref','charge']);
 // A value already on the unit stays. What the photo says goes beside it, or is only a note.
 const beside=(who,k,v,now,src,shows,unsure)=>({kind:'mk',val:v,was:now,src,plate:1,unsure:!!unsure,note:who==='sv'||NOTE_ONLY.has(k),maker:{v,from:shows&&!PLATEISH.has(shows)?SHOW[shows]:'the photo of the plate'}});
 const MATCH={exact:'this exact model',base:'the base model',family:'this model family'};
 let seq=0;
 const norm=v=>String(v||'').replace(/[^A-Z0-9]/gi,'').toUpperCase();
 // The same value written another way: 24.9 and 24.9A, 25 and 25.0A, 1/5 and 1/5Hp, 3.96 lb and 1.8kg (3.96LBS), Cook and Loren Cook Company.
 const CODES=new Set(['model','serial','comp','bmModel','cfmModel']);
 const nums=v=>{const out=[];String(v||'').replace(/(\d+(?:\.\d+)?)(?:\s*\/\s*(\d+(?:\.\d+)?))?/g,(m,a,b)=>{if(b&&+b>0&&+b<=16&&!/\./.test(a))out.push(+a/+b);else{out.push(+a);if(b)out.push(+b)}return m});return out};
 const same=(k,a,b)=>{const x=norm(a),y=norm(b);if(x===y)return true;if(!x||!y||CODES.has(k))return false;
  if(k==='make')return Math.min(x.length,y.length)>=3&&(x.includes(y)||y.includes(x));
  const p=nums(a),q=nums(b);if(!p.length||!q.length)return false;const [s1,l1]=p.length<=q.length?[p,q]:[q,p];
  return s1.every(n=>l1.some(m=>Math.abs(m-n)<0.006))};
 const idOf=(who,o)=>who==='sv'?'sv':(o&&o.id)||who;
 const live=who=>plTarget(who);
 const top=()=>typeof TOPK!=='undefined'?TOPK:['size','belt','filters','ref','make','model','serial','installed','warranty','where'];
 const svKeys=()=>typeof SV_MK!=='undefined'?SV_MK:['make','model','serial','size','ref','filters'];
 // Where a field lives: on the unit itself, or in unit.specs. A survey draft only has its own boxes.
 const can=(who,k)=>who==='sv'?svKeys().includes(k):true;
 const getV=(who,o,k)=>who==='sv'||top().includes(k)?String(o[k]||''):String((o.specs||{})[k]||'');
 function setV(who,o,k,v){if(who==='sv'||top().includes(k))o[k]=v;else{o.specs=Object.assign({},o.specs||{});o.specs[k]=v}}
 function setMaker(who,o,k,m){if(who==='sv'||!m)return;o.maker=Object.assign({},o.maker||{});o.maker[k]={v:m.v,from:m.from||'',url:m.url||'',at:new Date().toISOString().slice(0,10)}}
 const sameTarget=(st,who)=>{if(!st||st.who!==who)return false;const o=live(who);if(!o)return false;return who==='sv'?o===st.d:o.id===st.id};
 const blocked=who=>{if(who==='sv')return '';if(typeof viewing==='function'&&viewing())return 'View only. Tap Back to me to make changes.';const u=U(who);if(!u||u.ghost||u.retired)return 'This unit is not here anymore, so nothing was changed.';return ''};
 const skipOf=id=>{ui.plSkip=ui.plSkip||{};return ui.plSkip[id]=ui.plSkip[id]||[]};
 const still=(tok,who)=>ui.plate&&ui.plate.tok===tok&&sameTarget(ui.plate,who);
 const done=st=>!Object.keys(st.prop||{}).length&&!(st.need||[]).length&&!st.looking;

 // Turn what the photos say into lines to check. Component plates are what is installed; the unit plate is the maker's.
 function fromPhotos(who,cur,r,srcs){
  const prop={},byK={};
  (r.fields||[]).forEach(f=>{(byK[f.k]=byK[f.k]||[]).push(f)});
  if(!byK.size&&(byK.tons||byK.btu)){const t=(byK.tons||[])[0],b=(byK.btu||[])[0];const v=t?t.v+' ton':String(Math.round(+b.v/12000*2)/2)+' ton';byK.size=[{k:'size',v,photo:(t||b).photo,shows:(t||b).shows,unsure:(t||b).unsure}]}
  Object.keys(byK).forEach(k=>{if(!NM[k]||!can(who,k))return;
   const fs=byK[k],comp=fs.filter(f=>!PLATEISH.has(f.shows)),plate=fs.filter(f=>PLATEISH.has(f.shows));
   const inst=comp[0]||plate[0],mk=comp.length&&plate.length&&norm(comp[0].v)!==norm(plate[0].v)?plate[0]:null;
   const now=getV(who,cur,k),src=inst.photo?srcs[inst.photo-1]:null;
   const maker=mk?{v:mk.v,from:SHOW[mk.shows]||'the unit nameplate',photo:mk.photo?srcs[mk.photo-1]:null}:null;
   if(same(k,now,inst.v)){if(maker)prop[k]={kind:'mk',val:maker.v,was:now,maker,src:maker.photo};return}
   if(now){prop[k]=beside(who,k,inst.v,now,src,inst.shows,inst.unsure);return}
   prop[k]={kind:'photo',val:inst.v,was:now,src,shows:inst.shows,unsure:!!inst.unsure,maker};
  });
  return prop}

 // Lookup lines: plate values win, blank fields get filled, typed values stay and the maker's value is offered beside them.
 function addLook(who,cur,st,specs){let n=0;
  (specs||[]).forEach(s=>{const k=s.k;if(!NM[k]||!can(who,k)||NO_LOOK.has(k))return;const look={v:s.v,from:s.host,url:s.url,match:s.match};
   const p=st.prop[k];
   if(p&&p.kind==='photo'){if(same(k,p.val,s.v)){p.agrees=s.host;n++}else if(!p.maker){p.maker={v:s.v,from:s.host,url:s.url,match:s.match};n++}return}
   if(p)return;const now=getV(who,cur,k);
   if(!now){st.prop[k]={kind:'look',val:s.v,was:'',look};n++}
   else if(!same(k,now,s.v)&&who!=='sv'){st.prop[k]={kind:'mk',val:s.v,was:now,maker:{v:s.v,from:s.host,url:s.url,match:s.match}};n++}
  });return n}

 async function read(who){
  const o=live(who);if(!o)return;
  const no=blocked(who);if(no){toast(no);return}
  if(who==='sv'&&o._ph&&((o._ph.plate||0)+(o._ph.pic||0))){toast('Wait for the photos to finish adding.');return}
  const all=phAll(o),plates=all.filter(m=>m.pl),srcs=[...plates,...all.filter(m=>!m.pl)].map(m=>m.src);
  if(!srcs.length){toast('Add photos of the unit first, with the nameplate.');return}
  if(ui.plate&&(ui.plate.busy||ui.plate.looking))return;
  const tok=++seq,id=idOf(who,o);
  ui.plate={who,d:o,id,busy:1,tok,msg:'Reading the photos. Nothing changes until you tap Use.'};plcSync();render();
  const ai=navigator.onLine&&typeof paiCheck==='function'?await paiCheck():null;
  if(!ui.plate||ui.plate.tok!==tok)return;
  if(ai&&ai.ready&&ai.on){
   const sent=srcs.slice(0,8);ui.plate.msg='Reading '+sent.length+' photo'+(sent.length===1?'':'s')+' with the AI reader. Nothing changes until you tap Use.';plcSync();render();
   const r=await paiRead(sent,skipOf(id),o.type||'');
   if(!ui.plate||ui.plate.tok!==tok)return;
   if(!sameTarget(ui.plate,who)){ui.plate=null;render();return}
   if(r.fields)return finish(who,tok,ai,r,sent);
   ui.plate.note={cap:'The AI reader reached this month\u2019s limit, so the phone read it.',too_many:'The AI reader limit for today is reached, so the phone read it.',unreadable:'The AI reader could not read it, so the phone tried.'}[r.error]||'The AI reader did not answer, so the phone read it.';
  }
  return phone(who,tok,o,plates.map(m=>m.src));
 }

 // After a read: lines to check, photo kinds, asks, warnings, then the maker's spec lookup.
 function finish(who,tok,ai,r,sent,sorted){
  const cur=live(who),prop=fromPhotos(who,cur,r,sent);
  const shows=sorted?[]:(r.photos||[]).map(p=>({src:sent[p.n-1],shows:p.shows})).filter(p=>p.src);
  const need=(r.need||[]).filter(a=>ASK[a.photo]&&!skipOf(idOf(who,cur)).includes(a.photo));
  const n=Object.keys(prop).length,model=(prop.model&&prop.model.val)||getV(who,cur,'model'),make=(prop.make&&prop.make.val)||getV(who,cur,'make');
  const other=(r.photos||[]).filter(p=>p.other&&sent[p.n-1]).map(p=>({src:sent[p.n-1],shows:p.shows}));
  const ser=(prop.serial&&prop.serial.val)||getV(who,cur,'serial'),loc=who==='sv'?cur.loc:cur.loc,me=who==='sv'?cur.edit:cur.id;
  const dup=norm(ser).length>=4&&typeof S!=='undefined'?(S.units||[]).find(u=>u.loc===loc&&u.id!==me&&!u.ghost&&!u.retired&&norm(u.serial)===norm(ser)):null;
  const flag=Object.values(prop).some(p=>p.maker&&p.kind==='photo');
  let m=n?'Check each line against the photos. Tap Use on the ones that are right. Nothing changes until you do.':'The photos match what is already filled in.';
  if(flag)m+=' Some parts don\u2019t match the unit\u2019s own plate. They may have been replaced.';
  if(need.length)m+=' A few more photos would fill in the rest. You can skip any you can\u2019t get.';
  const look=ai.look!==false&&norm(model).length>=4&&typeof paiSpecs==='function';
  ui.plate={who,d:cur,id:idOf(who,cur),tok,prop,shows,need,other,dup:dup?{tag:dup.tag||'another unit',serial:ser}:null,sorted:sorted||null,looking:look?1:0,msg:m};plcSync();render();toast(n?'Photos read. Check each line.':'Done reading the photos');
  if(look)lookup(who,tok,make,model,cur.type||'')}

 // New unit: every photo taken at once, in any order. The AI says what each shows; plates go with the nameplate photos,
 // captions are added where blank, and the fields are read in the same pass. Nothing is saved until the survey is saved.
 const PLATES=new Set(['unit_plate','indoor_unit_plate','blower_motor_plate','condenser_fan_motor_plate','compressor_plate']);
 async function sort(who){
  if(who!=='sv')return read(who);
  const o=live(who);if(!o)return;
  if(o._ph&&((o._ph.plate||0)+(o._ph.pic||0))){toast('Wait for the photos to finish adding.');return}
  const all=phAll(o);if(!all.length){toast('Take the photos first, in any order.');return}
  if(ui.plate&&(ui.plate.busy||ui.plate.looking))return;
  const ai=navigator.onLine&&typeof paiCheck==='function'?await paiCheck():null;
  if(!(ai&&ai.ready&&ai.on)){toast(navigator.onLine?'The AI reader isn\u2019t on. Put the nameplate photos in the nameplate box by hand.':'You\u2019re offline. Put the nameplate photos in the nameplate box by hand, or sort them when you have signal.');return}
  const tok=++seq,srcs=all.map(m=>m.src);
  ui.plate={who,d:o,id:'sv',busy:1,tok,msg:'Sorting and reading '+srcs.length+' photo'+(srcs.length===1?'':'s')+'. Nothing is saved until you save the unit.'};plcSync();render();
  const r={photos:[],fields:[],need:[]};
  for(let i=0;i<Math.min(srcs.length,24);i+=8){
   const x=await paiRead(srcs.slice(i,i+8),skipOf('sv'),o.type||'');
   if(!ui.plate||ui.plate.tok!==tok)return;
   if(!sameTarget(ui.plate,who)){ui.plate=null;render();return}
   if(!x.fields){ui.plate={who,d:o,id:'sv',tok,msg:{cap:'The AI reader reached this month\u2019s limit. Put the nameplate photos in the nameplate box by hand.',too_many:'The AI reader limit for today is reached. Sort the photos by hand.'}[x.error]||'The AI reader did not answer. Nothing was changed. Try again, or sort the photos by hand.'};plcSync();render();return}
   (x.photos||[]).forEach(p=>r.photos.push({...p,n:p.n+i}));(x.fields||[]).forEach(f=>r.fields.push({...f,photo:f.photo?f.photo+i:0}));(x.need||[]).forEach(a=>{if(!r.need.some(y=>y.photo===a.photo))r.need.push(a)})}
  const cur=live(who),kind=new Map(r.photos.map(p=>[srcs[p.n-1],p.shows])),orig=new Map((cur.more||[]).map(m=>[m.src,m]));
  const items=phAll(cur).map(m=>{const k=kind.get(m.src);return {src:m.src,cap:m.cap||(k&&k!=='other'&&k!=='unreadable'?SHOW[k]:''),pl:k?PLATES.has(k):m.pl,k,was:m.pl}});
  const main=items.find(x=>x.k==='whole_unit')||items.find(x=>!x.pl),plate=items.find(x=>x.k==='unit_plate')||items.find(x=>x.pl);
  if(main){cur.photo=main.src;if(main.cap)cur.photoCap=main.cap;else delete cur.photoCap}else{delete cur.photo;delete cur.photoCap}
  if(plate){cur.plate=plate.src;if(plate.cap)cur.plateCap=plate.cap;else delete cur.plateCap}else{delete cur.plate;delete cur.plateCap}
  cur.more=items.filter(x=>x!==main&&x!==plate).map(x=>({...(orig.get(x.src)||{}),src:x.src,k:x.pl?'plate':'pic',cap:x.cap||''}));
  const moved=items.filter(x=>x.k&&x.pl!==x.was).length,nPl=items.filter(x=>x.pl).length;
  if(typeof svKeep==='function')svKeep(1);
  const sentNow=srcs;// numbers in r refer to the order sent
  return finish(who,tok,ai,r,sentNow,{n:items.length,plates:nPl,moved,more:srcs.length>24?srcs.length-24:0})}
 async function lookup(who,tok,make,model,kind){
  const r=await paiSpecs(make,model,kind);
  if(!still(tok,who))return;
  const st=ui.plate,cur=live(who);st.looking=0;
  if(r.specs){const n=addLook(who,cur,st,r.specs);st.lookMsg=n?'Looked up the maker\u2019s spec for '+model+(r.cached?' (looked up before, so no charge)':'')+'. Lines that came from it say where.':r.found===false||!r.specs.length?'No maker\u2019s spec for exactly '+model+' was found, so nothing was filled in from the web.':'The maker\u2019s spec matches what you have.'}
  else st.lookMsg={cap:'The lookup was skipped because the monthly limit is reached.',too_many:'The lookup limit for today is reached.',off:''}[r.error]??'The lookup did not answer. The lines from the photos are still here.';
  if(done(st))st.msg='Done. Every line is checked.';
  plcSync();render()}

 // Phone reader, as before: only the nameplate photos, make, model and serial.
 async function phone(who,tok,o,srcs){
  if(!srcs.length){if(ui.plate&&ui.plate.tok===tok){ui.plate={who,d:o,id:idOf(who,o),tok,msg:'The phone can only read nameplate photos. Add one as a nameplate photo, or type the details in.'};plcSync();render()}return}
  const KEYS=['make','model','serial'],got={},from={},note=ui.plate&&ui.plate.note||'';
  if(ui.plate&&ui.plate.tok===tok){ui.plate.msg='Reading the plate on the phone. This can take up to a minute. Nothing changes until you tap Use.';plcSync();render()}
  try{const T=await loadTess();
   for(const s of srcs.slice(0,4)){for(const g of [1,0]){if(!ui.plate||ui.plate.tok!==tok)break;const c=await plPrep(s,g,0);const {data}=await T.recognize(c,'eng');const r=parsePlate((data&&data.text)||'');KEYS.forEach(k=>{if(r[k]&&!got[k]){got[k]=r[k];from[k]=s}});if(got.model&&got.serial)break}if(got.model&&got.serial)break}}
  catch(e){if(ui.plate&&ui.plate.tok===tok){ui.plate={who,d:o,id:idOf(who,o),tok,msg:'Could not read the plate here. The first time needs internet. Nothing was changed. Type the details in from the photo.'};plcSync();render()}return}
  if(!ui.plate||ui.plate.tok!==tok)return;
  if(!sameTarget(ui.plate,who)){ui.plate=null;render();return}
  const cur=live(who),prop={};
  KEYS.forEach(k=>{if(!got[k])return;const now=getV(who,cur,k);if(same(k,now,got[k]))return;prop[k]=now?beside(who,k,got[k],now,from[k],'unit_plate',0):{kind:'photo',val:got[k],was:now,src:from[k]}});
  const n=Object.keys(prop).length;let m;
  if(!got.model&&!got.serial&&!got.make)m=srcs.some(isBlurry)?'The nameplate photo looks blurry, so it could not be read. Nothing was changed. Take a sharper one, or type the details in.':'Could not read the plate from the photos. Nothing was changed. A close, straight photo of just the plate reads best.';
  else if(!n)m='The plate matches what is already filled in.';
  else m='Check each line against the plate photo. Tap Use on the ones that are right. Nothing changes until you do.';
  const miss=['model','serial'].filter(k=>!got[k]);if(n&&miss.length)m+=' Could not read the '+miss.join(' or ')+'.';if(note)m+=' '+note;
  ui.plate={who,d:cur,id:idOf(who,cur),tok,prop,snap:{},msg:m};plcSync();render();toast(n?'Plate read. Check each line.':'Done reading the plate');
 }

 function stop(who){if(!ui.plate||ui.plate.who!==who)return;seq++;ui.plate={who,d:ui.plate.d,id:ui.plate.id,msg:'Stopped. Nothing was changed.'};plcSync();render()}
 function apply(who,k,quiet){const st=ui.plate,p=st.prop[k],o=live(who);
  if(p.kind==='mk'){if(p.note){delete st.prop[k];return ''}setMaker(who,o,k,p.maker);delete st.prop[k];return NM[k]+': kept '+(p.was||'blank')+', saved the '+(p.plate?'plate\u2019s ':'maker\u2019s ')+p.val+' beside it'}
  const now=getV(who,o,k);
  if(norm(now)!==norm(p.was)){p.was=now;if(norm(now)===norm(p.val)){delete st.prop[k];return quiet?'':NM[k]+' already says '+now+'.'}return quiet?'':'The '+NM[k].toLowerCase()+' was changed to '+(now||'blank')+' while you were checking. Look again before you tap Use.'}
  setV(who,o,k,p.val);
  if(p.kind==='look')setMaker(who,o,k,{v:p.val,from:p.look.from,url:p.look.url});
  else if(p.maker)setMaker(who,o,k,p.maker);
  delete st.prop[k];return NM[k]+' set to '+p.val}
 function use(v){const [who,k]=split(v),st=ui.plate;if(!st||!st.prop||!st.prop[k])return;
  if(!sameTarget(st,who)){ui.plate=null;toast('You moved to another unit, so nothing was changed.');render();return}
  const no=blocked(who);if(no){toast(no);return}
  const t=apply(who,k);if(who!=='sv')save();
  if(done(st))st.msg='Done. Every line is checked.';plcSync();render();if(t)toast(t)}
 // Use every line that wasn't marked hard to read, very different, or in disagreement with the maker's spec.
 function useAll(who){const st=ui.plate;if(!st||!st.prop)return;
  if(!sameTarget(st,who)){ui.plate=null;toast('You moved to another unit, so nothing was changed.');render();return}
  const no=blocked(who);if(no){toast(no);return}
  const ks=ORDER.filter(k=>st.prop[k]&&easy(st.prop[k]));let n=0;ks.forEach(k=>{if(apply(who,k,1)&&!st.prop[k])n++});
  if(n&&who!=='sv')save();if(done(st))st.msg='Done. Every line is checked.';plcSync();render();toast(n?n+' line'+(n===1?'':'s')+' used.':'Nothing changed.')}
 const easy=p=>p.kind!=='mk'&&!p.unsure&&!p.weak&&!p.maker&&!p.was;
 function keep(v){const [who,k]=split(v),st=ui.plate;if(!st||!st.prop||!st.prop[k])return;delete st.prop[k];if(done(st))st.msg='Done. Every line is checked.';plcSync();render()}
 function skip(v){const [who,a]=split(v),st=ui.plate;if(!st||st.who!==who)return;const s=skipOf(st.id);if(!s.includes(a))s.push(a);st.need=(st.need||[]).filter(x=>x.photo!==a);if(done(st))st.msg='Done. Every line is checked.';plcSync();render();toast('Skipped. Those fields stay blank.')}
 function split(v){const i=String(v).lastIndexOf('|');return [v.slice(0,i),v.slice(i+1)]}
 const host=u=>{try{const x=new URL(u);return x.protocol==='https:'?x.href:''}catch(e){return ''}};
 const srcLink=(from,url)=>{const h=host(url);return h?`<a href="${esc(h)}" target="_blank" rel="noopener noreferrer">${esc(from)}</a>`:esc(from)};
 function row(who,k,p){const st=ui.plate||{};
  const what=p.kind==='mk'&&p.plate?`<div class="eqrval">Photo says: <span class="mono">${esc(p.val)}</span></div><div class="meta">Kept what the unit has now: <span class="mono">${esc(p.was)}</span>, since units can be changed${p.unsure?' \u00b7 hard to read':''}. ${p.note?'Nothing here changes it.':'Save it keeps that and saves the photo\u2019s value beside it.'}</div>`
   :p.kind==='mk'?`<div class="eqrval">Maker\u2019s spec: <span class="mono">${esc(p.val)}</span></div><div class="meta">From ${p.maker&&p.maker.url?srcLink(p.maker.from,p.maker.url):esc((p.maker&&p.maker.from)||'')}${p.maker&&p.maker.match?' for '+MATCH[p.maker.match]:''}. Now: <span class="mono">${esc(p.was)}</span>. Use keeps what you have and saves the maker\u2019s value beside it.</div>`
   :p.kind==='look'?`<div class="eqrval">Looked up: <span class="mono">${esc(p.val)}</span></div><div class="meta">From ${srcLink(p.look.from,p.look.url)} for ${MATCH[p.look.match]||'this model'}. Not on the photos, so check it if you can.</div>`
   :`<div class="eqrval">${p.shows&&!PLATEISH.has(p.shows)?esc(SHOW[p.shows]):'Plate'}: <span class="mono">${esc(p.val)}</span></div><div class="meta">Now: ${p.was?'<span class="mono">'+esc(p.was)+'</span>':'blank'}${p.weak?' \u00b7 very different, check closely':''}${p.unsure?' \u00b7 hard to read, check each letter':''}${p.agrees?' \u00b7 matches the maker\u2019s spec from '+esc(p.agrees):''}</div>${p.maker?`<div class="meta"><b>Doesn\u2019t match:</b> ${p.maker.url?srcLink(p.maker.from,p.maker.url):esc(p.maker.from)} says <span class="mono">${esc(p.maker.v)}</span>. The part may have been replaced. Use saves <span class="mono">${esc(p.val)}</span> as installed and keeps the other as the maker\u2019s spec.</div>`:''}`;
  return `<div class="eqrrow"><div><b>${esc(nm(k,st.d))}</b>${what}</div><div class="row">${p.note?B('eqrKeep','OK','sm',who+'|'+k):B('eqrUse',p.kind==='mk'?'Save it':'Use','sm primary',who+'|'+k)+B('eqrKeep',p.kind==='mk'||!p.was?'Skip':'Keep','sm',who+'|'+k)}</div></div>`}
 function panel(who,o){const st=ui.plate;if(!st||st.who!==who)return '';if(who==='sv'?st.d!==o:(o&&st.id!==o.id))return '';
  if(st.busy)return `<div class="eqr" role="status"><div class="meta">${esc(st.msg)}</div><div class="row">${B('eqrStop','Stop reading','sm ghost',who)}</div></div>`;
  const ks=ORDER.filter(k=>st.prop&&st.prop[k]),need=st.need||[],shows=st.shows||[];
  const warn=(st.sorted?`<div class="meta"><b>Sorted ${st.sorted.n} photo${st.sorted.n===1?'':'s'}:</b> ${st.sorted.plates} nameplate or ID photo${st.sorted.plates===1?'':'s'}, the rest as unit photos${st.sorted.moved?', '+st.sorted.moved+' moved':''}. Captions were added where they were blank. Change any that are wrong above.${st.sorted.more?' The last '+st.sorted.more+' were not read; 24 is the most at once.':''}</div>`:'')
   +(st.other||[]).map(x=>`<div class="hint">One photo (${esc(SHOW[x.shows]||'Other')}) may be of another unit. Check it, and take it off with \u00d7 if it is.</div>`).join('')
   +(st.dup?`<div class="hint">Serial ${esc(st.dup.serial)} is already on ${esc(st.dup.tag)} at this site. Check you aren\u2019t adding the same unit twice.</div>`:'');
  if(!ks.length&&!need.length&&!st.looking&&!st.lookMsg&&!warn)return '';
  const src=(ks.map(k=>st.prop[k].src).find(Boolean))||'',nEasy=ks.filter(k=>easy(st.prop[k])).length;
  const pl=a=>a==='belt_and_pulleys'||a==='filter_rack'||a==='wiring_diagram'?'pic':'plate';
  const inp=a=>who==='sv'?`data-svph="${pl(a)==='pic'?'photo':'plate'}"`:`data-umore="${esc(st.id)}|${pl(a)}"`;
  return `<div class="eqr" role="group" aria-label="Check what the photos say">${warn}
  ${shows.length?`<div class="meta">${shows.map((p,i)=>'Photo '+(i+1)+': '+esc(SHOW[p.shows]||'Other')).join(' \u00b7 ')}</div>`:''}
  ${ks.length?`<div class="eqrgrid">${src?`<img class="eqrph" src="${th(src)}" data-full="${src}" alt="Unit photo">`:''}<div class="eqrrows">${ks.map(k=>row(who,k,st.prop[k])).join('')}</div></div>${nEasy>1?`<div class="row">${B('eqrAll','Use the '+nEasy+' plain lines','sm',who)}</div><div class="meta">Lines marked hard to read, very different or not matching stay for you to check one by one.</div>`:''}`:''}
  ${st.looking?`<div class="meta" role="status">Looking up the maker\u2019s spec for this model\u2026</div>`:st.lookMsg?`<div class="meta">${esc(st.lookMsg)}</div>`:''}
  ${need.length?`<div class="eqrneed"><b>Photos that would help</b>${need.map(a=>`<div class="eqrrow"><div><b>${esc(ask(a.photo,st.d))}</b>${a.why?`<div class="meta">${esc(a.why)}</div>`:''}</div><div class="row"><label class="phadd eqradd">Add photo<input type="file" accept="image/*" multiple ${inp(a.photo)} aria-label="${esc(ask(a.photo,st.d))}"></label>${B('eqrSkip','Skip','sm ghost',who+'|'+a.photo)}</div></div>`).join('')}<div class="meta">After you add them, tap Read again.</div></div>`:''}
  </div>`}
 window.EQR={read,sort,stop,use,useAll,keep,skip,panel,_seq:()=>seq};
})();
