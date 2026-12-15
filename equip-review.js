/* Equipment review (Codex order 1): read the nameplate, then let the tech accept each field.
   Nothing is written until the tech taps Use on a line. A scan, a stop, a reply that arrives after
   switching units, losing edit rights or someone else's edit all leave what is saved as it was.
   Uses the reader the app already has (loadTess, plPrep, parsePlate). When the AI nameplate reader is set up
   and switched on (paiCheck, paiRead in the main script), the photos go to it first, and the phone reader is the
   fallback. Either way the tech checks each line. Loaded after the main script. */
(function(){
 'use strict';
 const KEYS=['make','model','serial','size','ref'],NM={make:'Make',model:'Model',serial:'Serial',size:'Size',ref:'Refrigerant'};
 let seq=0;
 const norm=v=>String(v||'').replace(/[^A-Z0-9]/gi,'').toUpperCase();
 const idOf=(who,o)=>who==='sv'?'sv':(o&&o.id)||who;
 // the record the tech is on right now: the survey draft, or the saved unit read fresh by id
 const live=who=>plTarget(who);
 const sameTarget=(st,who)=>{if(!st||st.who!==who)return false;const o=live(who);if(!o)return false;return who==='sv'?o===st.d:o.id===st.id};
 const blocked=who=>{if(who==='sv')return '';if(typeof viewing==='function'&&viewing())return 'View only. Tap Back to me to make changes.';const u=U(who);if(!u||u.ghost||u.retired)return 'This unit is not here anymore, so nothing was changed.';return ''};
 async function read(who){
  const o=live(who);if(!o)return;
  const no=blocked(who);if(no){toast(no);return}
  if(who==='sv'&&((o._ph||{}).plate)){toast('Wait for the nameplate photos to finish adding.');return}
  const srcs=phAll(o).filter(m=>m.pl).map(m=>m.src);if(!srcs.length){toast('Add a nameplate photo first.');return}
  if(ui.plate&&ui.plate.busy)return;
  const tok=++seq,snap={};KEYS.forEach(k=>snap[k]=String(o[k]||''));
  ui.plate={who,d:o,id:idOf(who,o),busy:1,tok,msg:'Reading the plate. This can take up to a minute. Nothing changes until you tap Use.'};plcSync();render();
  const got={},from={},unsure={};let note='';
  // AI reader first, when the office has it set up and switched on. Any problem falls back to the phone reader.
  const ai=navigator.onLine&&typeof paiCheck==='function'?await paiCheck():null;
  if(ai&&ai.ready&&ai.on&&ui.plate&&ui.plate.tok===tok){
   ui.plate.msg='Reading the plate with the AI reader. Nothing changes until you tap Use.';plcSync();render();
   const r=await paiRead(srcs);
   if(!ui.plate||ui.plate.tok!==tok)return;
   if(r.fields){const f=r.fields;KEYS.forEach(k=>{let v=String(f[k]||'').trim();if(!v)return;if(k==='size')v=v+' ton';got[k]=v;from[k]=srcs[0]});(f.unsure||[]).forEach(k=>unsure[k]=1)}
   else note={cap:'The AI reader reached this month\'s limit, so the phone read it.',too_many:'The AI reader limit for today is reached, so the phone read it.',unreadable:'The AI reader could not read it, so the phone tried.'}[r.error]||'The AI reader did not answer, so the phone read it.';
   if(!got.model&&!got.serial&&!got.make){ui.plate.msg='Reading the plate on the phone. This can take up to a minute. Nothing changes until you tap Use.';plcSync();render()}
  }
  if(!got.model&&!got.serial&&!got.make)try{const T=await loadTess();
   for(const s of srcs.slice(0,4)){for(const g of [1,0]){if(!ui.plate||ui.plate.tok!==tok)break;const c=await plPrep(s,g,0);const {data}=await T.recognize(c,'eng');const r=parsePlate((data&&data.text)||'');KEYS.forEach(k=>{if(r[k]&&!got[k]){got[k]=r[k];from[k]=s}});if(got.model&&got.serial)break}if(got.model&&got.serial)break}}
  catch(e){if(ui.plate&&ui.plate.tok===tok){ui.plate={who,d:o,id:idOf(who,o),tok,msg:'Could not read the plate here. The first time needs internet. Nothing was changed. Type the details in from the photo.'};plcSync();render()}return}
  // stopped, another read started, or the tech moved to another unit: drop the reply
  if(!ui.plate||ui.plate.tok!==tok)return;
  if(!sameTarget(ui.plate,who)){ui.plate=null;render();return}
  const cur=live(who),prop={};
  KEYS.forEach(k=>{if(!got[k])return;const now=String(cur[k]||'');if(norm(now)===norm(got[k]))return;prop[k]={val:got[k],was:now,src:from[k],weak:!!now&&(k==='model'||k==='serial')&&plSim(norm(now),norm(got[k]))<.6,unsure:!!unsure[k]}});
  const n=Object.keys(prop).length;let m;
  if(!got.model&&!got.serial&&!got.make)m=srcs.some(isBlurry)?'The nameplate photo looks blurry, so it could not be read. Nothing was changed. Take a sharper one, or type the details in.':'Could not read the plate from the photos. Nothing was changed. A close, straight photo of just the plate reads best.';
  else if(!n)m='The plate matches what is already filled in.';
  else m='Check each line against the plate photo. Tap Use on the ones that are right. Nothing changes until you do.';
  const miss=['model','serial'].filter(k=>!got[k]);if(n&&miss.length)m+=' Could not read the '+miss.join(' or ')+'.';if(note)m+=' '+note;
  ui.plate={who,d:cur,id:idOf(who,cur),tok,prop,snap,msg:m};plcSync();render();toast(n?'Plate read. Check each line.':'Done reading the plate');
 }
 function stop(who){if(!ui.plate||ui.plate.who!==who)return;seq++;ui.plate={who,d:ui.plate.d,id:ui.plate.id,msg:'Stopped. Nothing was changed.'};plcSync();render()}
 function use(v){const [who,k]=split(v),st=ui.plate;if(!st||!st.prop||!st.prop[k]){return}
  if(!sameTarget(st,who)){ui.plate=null;toast('You moved to another unit, so nothing was changed.');render();return}
  const no=blocked(who);if(no){toast(no);return}
  const o=live(who),p=st.prop[k],now=String(o[k]||'');
  if(norm(now)!==norm(p.was)){ // someone changed it while the tech was checking
   p.was=now;if(norm(now)===norm(p.val)){delete st.prop[k];toast(NM[k]+' already says '+now+'.')}else toast('The '+NM[k].toLowerCase()+' was changed to '+(now||'blank')+' while you were checking. Look again before you tap Use.');
   plcSync();render();return}
  o[k]=p.val;delete st.prop[k];if(who!=='sv')save();
  if(!Object.keys(st.prop).length)st.msg='Done. Every line is checked.';
  plcSync();render();toast(NM[k]+' set to '+p.val);
 }
 function keep(v){const [who,k]=split(v),st=ui.plate;if(!st||!st.prop||!st.prop[k])return;delete st.prop[k];if(!Object.keys(st.prop).length)st.msg='Done. Every line is checked.';plcSync();render()}
 function split(v){const i=String(v).lastIndexOf('|');return [v.slice(0,i),v.slice(i+1)]}
 function panel(who,o){const st=ui.plate;if(!st||st.who!==who)return '';if(who==='sv'?st.d!==o:(o&&st.id!==o.id))return '';
  if(st.busy)return `<div class="eqr" role="status"><div class="meta">${esc(st.msg)}</div><div class="row">${B('eqrStop','Stop reading','sm ghost',who)}</div></div>`;
  const ks=KEYS.filter(k=>st.prop&&st.prop[k]);if(!ks.length)return '';
  const src=st.prop[ks[0]].src;
  return `<div class="eqr" role="group" aria-label="Check what the plate says"><div class="eqrgrid">${src?`<img class="eqrph" src="${th(src)}" data-full="${src}" alt="Nameplate photo">`:''}<div class="eqrrows">${ks.map(k=>{const p=st.prop[k];return `<div class="eqrrow"><div><b>${NM[k]}</b><div class="eqrval">Plate: <span class="mono">${esc(p.val)}</span></div><div class="meta">Now: ${p.was?'<span class="mono">'+esc(p.was)+'</span>':'blank'}${p.weak?' · very different, check closely':''}${p.unsure?' · hard to read, check each letter':''}</div></div><div class="row">${B('eqrUse','Use','sm primary',who+'|'+k)}${B('eqrKeep',p.was?'Keep':'Skip','sm',who+'|'+k)}</div></div>`}).join('')}</div></div></div>`}
 window.EQR={read,stop,use,keep,panel,_seq:()=>seq};
})();
