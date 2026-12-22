/* Private, online-only workspace. Never include prospect data in staff snapshots. */
const fieldSales=(()=>{
 const stages=['New','Contacted','Visual assessment','Estimate sent','Won','Closed'];
 const open=r=>!['Won','Closed'].includes(r.stage);
 const due=r=>open(r)&&r.follow_up&&r.follow_up<=today();
 const empty=x=>x==null||x==='';
 const rate=x=>empty(x)?null:Number(x);
 const money=cents=>(cents/100).toLocaleString('en-US',{style:'currency',currency:'USD'});
 function amount(r){
  if(!+r.diagnostics&&!+r.cleanings)return null;
  if((+r.diagnostics&&empty(r.diagnostic_rate))||(+r.cleanings&&empty(r.cleaning_rate)))return null;
  return +r.diagnostics*Math.round(100*(+r.diagnostic_rate||0)) + +r.cleanings*Math.round(100*(+r.cleaning_rate||0));
 }
 const price=r=>amount(r)==null?'Unpriced':money(amount(r));
 const allowed=()=>canSales()&&role()==='sales';
 let session=null;
 function reset(){session=null}
 function active(s){return session===s&&allowed()&&s.uid===S.uid}
 function refresh(s){if(active(s))render()}
 async function read(s){
  if(!active(s)||s.loading||s.draft)return;
  s.loading=true;s.error='';
  try{
   const rows=[];
   for(let i=0;;i+=250){
    const {data,error}=await sb.from('sales_leads').select('*').order('updated_at',{ascending:false}).order('id').range(i,i+249);
    if(!active(s))return;
    if(error||!data)throw error;
    rows.push(...data);
    if(data.length<250)break;
   }
   s.rows=rows;
  }catch{ s.error='Could not refresh sales. Check your connection and retry.' }
  s.loading=false;refresh(s);
 }
 async function save(s){
  if(!active(s)||!s.draft||s.busy)return;
  const d=s.draft;
  if(!d.company.trim()){s.error='Enter a company or site name.';refresh(s);return}
  const row={company:d.company.trim(),contact:d.contact,phone:d.phone,email:d.email,address:d.address,stage:d.stage,notes:d.notes,follow_up:d.follow_up||null,diagnostics:+d.diagnostics,cleanings:+d.cleanings,diagnostic_rate:rate(d.diagnostic_rate),cleaning_rate:rate(d.cleaning_rate)};
  s.busy=true;s.error='';refresh(s);
  try{
   const t=sb.from('sales_leads');
   const q=d.revision?t.update(row).eq('id',d.id).eq('revision',d.revision):t.insert({...row,id:d.id});
   const {data,error}=await q.select().maybeSingle();
   if(!active(s))return;
   if(error&&error.code!=='23505')throw error;
   if(!data){
    const latest=await sb.from('sales_leads').select('*').eq('id',d.id).maybeSingle();
    if(!latest.data)throw Error();
    s.conflict=latest.data;s.error='Another version is saved. Copy any notes you need before loading it.';
   }else{
    s.rows=[data,...s.rows.filter(r=>r.id!==data.id)];s.draft=null;s.filter='All';s.search='';s.dirty=false;
    toast('Lead saved');scrollTo(0,0);
   }
  }catch{s.error='Save could not be confirmed. Your edits are still here. Check your connection and retry.'}
  s.busy=false;refresh(s);
 }
 function button(k,label,cls='',v=''){return '<button type="button" data-sale="'+k+'" data-key="'+esc(v)+'" class="'+cls+'">'+label+'</button>'}
 const warning=s=>s.error?'<div role="alert" class="hint">'+esc(s.error)+'</div>':'';
 const css=`<style>
 #salesDesk{display:grid;gap:14px;min-width:0;overflow-wrap:anywhere}
 #salesDesk>*{min-width:0;margin:0}
 #salesDesk .slgrid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
 #salesDesk label{display:grid;gap:5px;font-size:14px;font-weight:600;min-width:0}
 #salesDesk :is(input,select,textarea){width:100%;min-width:0;max-width:100%;font-size:16px}
 #salesDesk .slstats{display:grid;grid-template-columns:1fr 1fr 1.4fr;gap:8px}
 #salesDesk .slstats b{display:block;font-size:clamp(18px,3vw,26px);line-height:1.3;color:var(--ink)}
 #salesDesk .slpill{font-size:13px;color:var(--blue);font-weight:700}
 #salesDesk .slitems{display:grid;gap:10px;grid-template-columns:repeat(auto-fit,minmax(min(100%,340px),1fr));align-items:start}
 #salesDesk .slitems .card{margin:0}
 #salesDesk fieldset{border:0;padding:0;min-width:0;display:grid;gap:14px;margin:0}
 #salesDesk a{color:var(--blue);text-decoration:underline}
 #salesDesk .slnotes{white-space:pre-wrap;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
 @media(max-width:540px){#salesDesk .slgrid{grid-template-columns:minmax(0,1fr)}}
 </style>`;
 function editor(s){
  const d=s.draft;
  const rateInput=(k,label)=>`<label>${label}<input id="sl-${k}" name="${k}" type="number" min="0" max="99999999.99" step="0.01" inputmode="decimal" placeholder="Optional" value="${esc(d[k])}"></label>`;
  const input=(k,label,max,type='text')=>`<label>${label}<input id="sl-${k}" name="${k}" type="${type}" value="${esc(d[k])}" ${type==='number'?'min="0" max="9999" step="1" inputmode="numeric"':max?'maxlength="'+max+'"':''} ${k==='company'?'required':''}></label>`;
  return `<div class="row between"><h1>${d.revision?'Edit lead':'New lead'}</h1>${button('cancel','Cancel','ghost')}</div>
  <form id="salesForm" class="card"><fieldset ${s.busy?'disabled':''}>
   ${input('company','Company or site',160)}
   <div class="slgrid">${input('contact','Contact',160)}${input('phone','Phone',60,'tel')}${input('email','Email',254,'email')}${input('address','Site address',300)}
   <label>Stage<select id="sl-stage" name="stage">${stages.map(x=>'<option '+(d.stage===x?'selected':'')+'>'+x+'</option>').join('')}</select></label>
   ${input('follow_up','Follow up',0,'date')}</div>
   <label>Notes and next steps<textarea id="sl-notes" name="notes" rows="4" maxlength="6000">${esc(d.notes)}</textarea></label>
   <div><h2>Service estimate</h2><div class="meta">Count each unit once. Rates apply only to this lead. You can save without pricing.</div></div>
   <div class="slgrid">${input('diagnostics','Diagnostic only · units',0,'number')}${rateInput('diagnostic_rate','Diagnostic rate per unit ($)')}</div>
   <div class="slgrid">${input('cleanings','Diagnostic + cleaning · units',0,'number')}${rateInput('cleaning_rate','Combined rate per unit ($)')}</div>
   <div class="row between"><b>Estimated total</b><b id="sl-total">${price(d)}</b></div>
   ${warning(s)}${s.conflict?button('latest','Load saved version','ghost'):''}
   <button type="submit" class="primary">${s.busy?'Saving…':'Save lead'}</button>
  </fieldset></form>`;
 }
 function card(r){
  const digits=r.phone.replace(/[^0-9+]/g,'');
  return `<article class="card"><div class="row between"><span class="slpill">${esc(r.stage)}</span><b>${price(r)}</b></div>
   <h2>${esc(r.company)}</h2>
   ${[r.contact,r.address].filter(Boolean).map(x=>'<div class="meta">'+esc(x)+'</div>').join('')}
   ${digits?'<a href="tel:'+digits+'">'+esc(r.phone)+'</a>':''}
   ${r.email?'<a href="mailto:'+esc(encodeURIComponent(r.email).replace('%40','@'))+'">'+esc(r.email)+'</a>':''}
   ${r.notes?'<div class="slnotes">'+esc(r.notes)+'</div>':''}
   <div class="row between"><span class="${due(r)?'slpill':'meta'}">${r.follow_up&&open(r)?'Follow up · '+esc(r.follow_up):''}</span>${button('edit','Open','sm',r.id)}</div></article>`;
 }
 function list(s){
  const leads=s.rows||[],pipeline=leads.filter(open),priced=pipeline.map(amount).filter(x=>x!=null),dueCount=leads.filter(due).length;
  const rows=leads.filter(r=>(s.filter==='All'||(s.filter==='Due'?due(r):s.filter==='Open'?open(r):r.stage===s.filter))&&[r.company,r.phone,r.contact,r.email,r.address].join(' ').toLowerCase().includes(s.search.toLowerCase().trim())).sort((a,b)=>Number(!!due(b))-Number(!!due(a))||(a.follow_up||'z').localeCompare(b.follow_up||'z'));
  return `<div class="row between"><div><h1>Sales</h1><div class="meta">Shared with Daniel and Mark</div></div>${s.rows?button('new','+ New lead','primary'):''}</div>
   ${warning(s)}
   ${s.rows?`<div class="card slstats"><div class="meta">Open<b>${pipeline.length}</b></div><div class="meta">Due now<b>${dueCount}</b></div><div class="meta">Priced leads · ${priced.length}<b>${priced.length?money(priced.reduce((n,x)=>n+x,0)):'—'}</b></div></div>
    <input id="sl-search" aria-label="Search leads" type="search" placeholder="Search companies, sites or contacts" value="${esc(s.search)}">
    <div class="row">${['All','Due','Open','Won','Closed'].map(k=>button('filter',k,'chip'+(k===s.filter?' on':''),k)).join('')}</div>
    <div class="slitems">${rows.length?rows.map(card).join(''):'<div class="card">'+(leads.length?'No matching leads.':'<h2>Start with a company or site</h2><div class="meta">Add a contact, set your next follow-up and estimate the visit.</div>')+'</div>'}</div>`:''}
    <div class="row between"><span class="meta">Online only · ${s.loading?'Updating…':'Refresh for latest changes'}</span>${s.loading?'':button('refresh','Refresh','ghost sm')}</div>`;
 }
 function page(){
  if(!allowed())return '';
  if(!session||session.uid!==S.uid){const s=session={uid:S.uid,loading:true,rows:null,filter:'All',search:''};queueMicrotask(()=>{s.loading=false;read(s)})}
  return '<section id="salesDesk">'+css+(session.draft?editor(session):list(session))+'</section>';
 }
 function input(e){
  const s=session,t=e.target;
  if(!s||!active(s)||!t.closest('#salesDesk'))return;
  if(t.id==='sl-search'){s.search=t.value;refresh(s);return}
  if(!s.draft||!t.name||s.busy)return;
  s.draft[t.name]=t.value;s.dirty=true;
  document.getElementById('sl-total').textContent=price(s.draft);
 }
 document.addEventListener('input',input);
 document.addEventListener('change',input);
 document.addEventListener('submit',e=>{
  if(e.target.id!=='salesForm')return;
  e.preventDefault();if(session)save(session);
 });
 document.addEventListener('click',e=>{
  const b=e.target.closest('#salesDesk [data-sale]'),s=session;
  if(!s||!active(s)||!b||s.busy)return;
  const k=b.dataset.sale,v=b.dataset.key;
  if(k==='refresh'){read(s);refresh(s);return}
  if(k==='filter'){s.filter=v;refresh(s);return}
  if(k==='cancel'&&s.dirty&&!confirm('Discard unsaved lead changes?'))return;
  if(k==='new')s.draft={id:crypto.randomUUID(),company:'',contact:'',phone:'',address:'',email:'',stage:'New',notes:'',follow_up:'',diagnostics:'',cleanings:'',diagnostic_rate:'',cleaning_rate:''};
  if(k==='edit')s.draft={...s.rows.find(r=>r.id===v)};
  if(k==='latest')s.draft={...s.conflict};
  if(k==='cancel')s.draft=null;
  s.conflict=null;s.dirty=false;s.error='';scrollTo(0,0);refresh(s);
 });
 document.addEventListener('click',e=>{
  if(!session?.draft||!active(session)||!e.target.closest('[data-a="mymode"],[data-a="viewas"],[data-a="signout"]'))return;
  if(session.busy||(session.dirty&&!confirm('Leave Sales and discard unsaved changes?')))e.stopImmediatePropagation();
 },true);
 addEventListener('beforeunload',e=>{if(session?.dirty){e.preventDefault();e.returnValue=''}});
 return {page,reset};
})();