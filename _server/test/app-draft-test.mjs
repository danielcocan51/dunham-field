import { JSDOM, VirtualConsole } from "jsdom";
import fs from "fs";
const html = fs.readFileSync(process.argv[2], "utf8");
const hook = `<script>window.T={get S(){return S},get ui(){return ui},set ui(v){ui=v},startDemo,qbDraftOf,qbDraftIn,qbDraftCard,qbDraftGo,qbDraftForget,qbCopyBox,qbCard,qbbClick,qbo,qbMade,noQb,calc,qbbChange,qbSentCard,qbPracCard,qbPracText,qbDraftList,render:()=>render(),set sb(v){sb=v},get sb(){return sb}}</script></body>`;
const vc = new VirtualConsole(); const errs=[]; vc.on("jsdomError", e => errs.push(String(e.message||e))); vc.on("error", e=>errs.push(String(e)));
const dom = new JSDOM(html.replace("const sb=window.supabase?","let sb=window.supabase?").replace(/<\/body>(?![\s\S]*<\/body>)/, hook), { runScripts: "dangerously", pretendToBeVisual: true, url: "https://field.dunhamhvac.com/", virtualConsole: vc,
  beforeParse(w){ w.matchMedia=()=>({matches:false,addListener(){},removeListener(){},addEventListener(){},removeEventListener(){}}); w.scrollTo=()=>{}; w.HTMLElement.prototype.scrollIntoView=()=>{}; }});
const w = dom.window, T = w.T;
let pass=0, fail=0; const ok=(c,m)=>{if(c)pass++;else{fail++;console.log("FAIL",m)}};
const tick=()=>new Promise(r=>setTimeout(r,20));
if(!T){console.log("hook missing", errs.slice(0,5)); process.exit(1)}
T.startDemo({role:'admin',it:true}); await tick();
const S=T.S;
// make verified invoices like the office would
const vb=S.bills.filter(b=>b.status!=='draft'&&b.lines&&T.calc(b).charge>0.005);
console.log("verified bills in demo:", vb.length, "noQb:", vb.filter(T.noQb).length);
const it=S.qblists.items.map(x=>x.name), pick=n=>it.find(x=>x===n)||it[0];
S.acct=S.acct||{}; S.acct.items={install:pick('Installation'),maint:pick('Service Agreement'),bulk:it[0],trip:it[1]||it[0],extra:it[0],flat:it[0],labor:it[0],ot:it[0],part:pick('Parts')};
vb.forEach(x=>{if(x.tax>0){x.taxCode='Sample City A';x.taxCodeId='5';x.taxRate=x.tax}x.lines.forEach(l=>{delete l.qbItem;delete l.qbAuto})});
console.log("items:", JSON.stringify(S.acct.items));
const b = [...vb].sort((x,y)=>String(x.date).localeCompare(String(y.date))).find(x=>T.noQb(x)&&!T.qbDraftOf(x).why.length) || vb[0];
if(!b){console.log("no verified bill");process.exit(1)}
delete b.qbInv; delete b.qbDraft;
const o = T.qbDraftOf(b); console.log("why:", o.why);
const din = T.qbDraftIn(b);
ok(din.bill===b.id && /^\d{4}-\d\d-\d\d$/.test(din.date) && /^\d{4}-\d\d-\d\d$/.test(din.due) && din.due>din.date, "dates iso, due after date");
ok(din.lines.length===b.lines.length, "one line each");
ok(din.lines.every(l=>!l.item || /^\d+$/.test(l.itemId)), "items have ids");
ok(!din.cust || /^\d+$/.test(din.custId), "customer has id");
ok(!(din.rate>0) || /^\d+$/.test(din.taxCodeId), "tax code id when taxed: "+JSON.stringify([din.rate,din.taxCode,din.taxCodeId]));
const sum=Math.round(din.lines.reduce((a,l)=>a+l.amt,0)*100)/100; ok(Math.abs(sum-din.sub)<0.015, "lines add to sub");
ok(Math.abs(din.sub+din.tax-din.total)<0.015, "sub+tax=total");
// server check on the payload
const { check } = await import(process.argv[3]);
const sv = check(din); ok(o.why.length || sv.length===0, "server check agrees: "+JSON.stringify(sv));
let swept=0,disagree=[];for(const x of vb){if(!T.noQb(x))continue;const w=T.qbDraftOf(x).why;const sv2=check(T.qbDraftIn(x));if(!w.length){swept++;if(sv2.length)disagree.push([x.id,sv2])}}
console.log('payloads checked by server rules:',swept); ok(swept>20&&!disagree.length,'every ready invoice passes the server check '+JSON.stringify(disagree.slice(0,3)));
// draft card in demo shows practice button
let card = T.qbDraftCard(); ok(card.includes('practice') || card.includes('Practice'), "demo card says practice");
ok(card.includes('data-a="qbDraftGo"') === !o.why.length, "button only when ready");
if(!o.why.length){
  // first tap arms, second makes practice draft
  T.qbbClick('qbDraftGo', b.id, null); await tick();
  ok(!b.qbDraft && T.ui.qbd[b.id].sure===1, "first tap only arms");
  ok(T.qbDraftCard().includes('Tap again to put it in QuickBooks</button>'.replace('</button>','')) && T.qbDraftCard().includes('data-v="'+b.id+'">Tap again'), "shows tap again");
  T.qbbClick('qbDraftGo', b.id, null); await tick();
  ok(b.qbDraft && b.qbDraft.demo===1 && !b.qbInv, "practice draft, no QuickBooks number");
  ok(!T.qbMade(b), "practice draft does not lock");
  ok(T.qbDraftCard().includes('Already in QuickBooks'), "card counts it");
  ok(T.qbCopyBox(b).includes('Practice only'), "copy box shows practice");
  // reopen clears practice draft
  w.document.body.insertAdjacentHTML('beforeend', `<button id="ru" data-a="unverify" data-v="${b.id}">x</button>`);
  w.document.getElementById('ru').click(); await tick();
  ok(b.status==='draft' && !b.qbDraft, "reopen allowed and practice draft cleared: "+b.status);
}
// office setting: unsent invoice to start, estimate when picked
ok(T.qbDraftCard().includes('data-qbas="1"') && T.qbDraftCard().includes('value="invoice" selected'), "setting shows, unsent invoice to start");
{const el=w.document.createElement('select');el.dataset.qbas='1';el.innerHTML='<option value="estimate">e</option>';el.value='estimate';T.qbbChange(el);
 ok(S.acct.qbDraftAs==='estimate', "estimate saved as office setting");
 ok(T.qbDraftCard().includes('value="estimate" selected'), "setting shows estimate");
 el.innerHTML='<option value="invoice">i</option>';el.value='invoice';T.qbbChange(el); ok(!('qbDraftAs' in S.acct), "back to unsent invoice");}
// practice run in sample mode makes no calls
{let calls0=0;const of=w.fetch;w.fetch=async()=>{calls0++;return {ok:true,status:200,json:async()=>({})}};
 T.qbbClick('qbPrac','');await tick();
 const p=T.ui.qbp; ok(p && p.rows.length>0, "practice run lists recent invoices: "+(p&&p.rows.length));
 ok(p.rows.every(x=>{const bb=S.bills.find(y=>y.id===x.id);return bb.date>=new Date(Date.now()-31*864e5).toISOString().slice(0,10)}), "only last 30 days");
 const txt=T.qbPracText(); ok(/Nothing was put in QuickBooks/.test(txt) && /would go in as unsent invoices/.test(txt), "report text");
 ok(T.qbPracCard().includes('Copy the report') && !T.qbPracCard().includes('qbPracQb'), "sample mode has no QuickBooks check button");
 ok(calls0===0, "practice run made no calls"); w.fetch=of;}
// sent list in sample mode shows the practice draft made earlier, if any
{const any=S.bills.some(x=>x.qbDraft);const c=T.qbSentCard(); ok(c.includes('Sent to QuickBooks') && (!any || c.includes('Practice')), "sent list in sample mode");}
// production lock: a real draft blocks reopen and the number box
const b2 = vb.find(x=>x!==b) || b; if(b2.status==='draft'){b2.status='sent'}
b2.qbDraft={id:'55',no:'1044',env:'production',as:'invoice',at:'2026-12-15T10:00:00Z',by:'sarah',total:100}; b2.qbInv='1044';
ok(T.qbMade(b2), "real draft locks");
const box=T.qbCopyBox(b2); ok(box.includes('Unlink from QuickBooks') && /data-bqinv="[^"]+"[^>]*disabled/.test(box), "copy box: unlink shown, number locked");
const st=b2.status; w.document.body.insertAdjacentHTML('beforeend', `<button id="ru2" data-a="unverify" data-v="${b2.id}">x</button>`);
w.document.getElementById('ru2').click(); await tick();
ok(b2.status===st && b2.qbDraft, "reopen refused while in QuickBooks");
// real (non-demo) path with a fake server
S.demo=false; T.ui.qb={configured:true,env:'production',connected:{at:'2026-12-14'},drafts:{on:true,as:'invoice'}};
const calls=[]; let reply={status:200,body:{}};
w.fetch=async(url,opt)=>{calls.push({url,body:JSON.parse(opt.body)});return {ok:reply.status<300,status:reply.status,json:async()=>reply.body}};
T.sb={auth:{getSession:async()=>({data:{session:{access_token:'t'}}})}};
const b3 = vb.find(x=>x!==b && x!==b2 && T.noQb(x) && !T.qbDraftOf(x).why.length); 
if(b3){ b3.status=b3.status==='draft'?'sent':b3.status; delete b3.qbInv; delete b3.qbDraft;
  const why3=T.qbDraftOf(b3).why; console.log("b3 why",why3);
  if(!why3.length){
   reply={status:409,body:{error:'busy'}};
   T.qbbClick('qbDraftGo',b3.id); T.qbbClick('qbDraftGo',b3.id); await tick(); await tick();
   ok(calls.length===1 && calls[0].body.action==='draft' && calls[0].body.draft.bill===b3.id, "sends one draft call");
   ok(!b3.qbDraft && T.ui.qbd[b3.id].err[0].includes('Wait two minutes'), "busy shows wait");
   reply={status:200,body:{ok:true,already:false,as:'invoice',id:'77',no:'1050',total:T.qbDraftIn(b3).total,env:'production',at:'2026-12-15T11:00:00Z'}};
   T.qbbClick('qbDraftGo',b3.id); T.qbbClick('qbDraftGo',b3.id); await tick(); await tick();
   ok(b3.qbDraft && b3.qbDraft.no==='1050' && b3.qbInv==='1050', "production draft saves number");
   ok(!T.noQb(b3), "no longer waiting for QuickBooks");
   // forget refused while still there
   reply={status:409,body:{error:'still_there',why:['It is still in QuickBooks as #1050. Delete or void it there first.']}};
   T.qbbClick('qbDraftForget',b3.id); T.qbbClick('qbDraftForget',b3.id); await tick(); await tick();
   ok(b3.qbDraft && T.ui.qbd[b3.id].err[0].includes('still in QuickBooks'), "unlink refused while there");
   ok(calls.at(-1).body.action==='draft_forget' && calls.at(-1).body.bill===b3.id, "forget call body");
   reply={status:200,body:{ok:true,gone:true}};
   T.qbbClick('qbDraftForget',b3.id); T.qbbClick('qbDraftForget',b3.id); await tick(); await tick();
   ok(!b3.qbDraft && !b3.qbInv, "unlink clears draft and number");
   // sandbox does not set number
   reply={status:200,body:{ok:true,as:'estimate',id:'9',no:'1001',total:1,env:'sandbox',at:'2026-12-15T11:00:00Z'}};
   T.qbbClick('qbDraftGo',b3.id); T.qbbClick('qbDraftGo',b3.id); await tick(); await tick();
   ok(b3.qbDraft && b3.qbDraft.env==='sandbox' && !b3.qbInv, "sandbox draft keeps no number");
   delete b3.qbDraft;
   // switched off
   reply={status:403,body:{error:'drafts_off',env:'production'}}; const n=calls.length;
   T.qbbClick('qbDraftGo',b3.id); T.qbbClick('qbDraftGo',b3.id); await tick(); await tick();
   ok(T.ui.qb.drafts.on===false && T.ui.qbd[b3.id].err[0].includes('switched off'), "off turns button off");
   ok(!T.qbDraftCard().includes('data-a="qbDraftGo"'), "no button when off");
   ok(T.qbDraftCard().includes('preview'), "preview title when off");
   // office setting goes with the call; the server's fixed choice wins
   T.ui.qb.drafts={on:true,as:'invoice'}; S.acct.qbDraftAs='estimate'; reply={status:409,body:{error:'busy'}};
   T.qbbClick('qbDraftGo',b3.id); T.qbbClick('qbDraftGo',b3.id); await tick(); await tick();
   ok(calls.at(-1).body.as==='estimate', "office pick sent with the draft");
   T.ui.qb.drafts={on:true,as:'invoice',fixed:true};
   T.qbbClick('qbDraftGo',b3.id); T.qbbClick('qbDraftGo',b3.id); await tick(); await tick();
   ok(calls.at(-1).body.as==='invoice' && T.qbDraftCard().includes('The server is set to make draft invoices'), "server choice wins when set");
   delete S.acct.qbDraftAs; T.ui.qb.drafts={on:true,as:'invoice'};
   // no signal
   const f0=w.fetch; w.fetch=async()=>{throw new Error('net')};
   T.qbbClick('qbDraftGo',b3.id); T.qbbClick('qbDraftGo',b3.id); await tick(); await tick();
   ok(/Could not reach the app server/.test(T.ui.qbd[b3.id].err[0]) && !b3.qbDraft, "no signal in plain words");
   w.fetch=f0;
   // what went to QuickBooks, from the server
   reply={status:200,body:{rows:[{bill_id:b3.id,state:'done',qbo_type:'invoice',qbo_id:'77',doc_no:'1050',total:12.5,pid:'daniel',at:'2026-12-15T11:00:00Z'},{bill_id:'gone1',state:'failed',qbo_type:'invoice',at:'2026-12-14T11:00:00Z',pid:'daniel'}]}};
   T.qbbClick('qbSent',''); await tick(); await tick();
   ok(calls.at(-1).body.action==='draft_list', "sent list asks the server");
   const sc=T.qbSentCard(); ok(sc.includes('Invoice #1050') && sc.includes('Did not go') && sc.includes('not in the app now'), "sent list shows number and failures");
   reply={status:400,body:{error:'action'}}; T.qbbClick('qbSent',''); await tick(); await tick();
   ok(T.ui.qbs.err[0].includes('server update first'), "old server in plain words");
   // practice run checked with QuickBooks, reads only
   T.qbbClick('qbPrac',''); await tick();
   const ready=T.ui.qbp.rows.filter(x=>!x.why.length);
   if(ready.length){
    const n0=calls.length; reply={status:200,body:{results:[{bill:ready[0].id,ok:false,why:['Motor is inactive in QuickBooks.']}]}};
    T.qbbClick('qbPracQb',''); for(let i=0;i<10;i++)await tick();
    const sent=calls.slice(n0); ok(sent.length===Math.ceil(ready.length/20) && sent.every(c=>c.body.action==='draft_check' && c.body.drafts.length<=20), "practice check uses read-only calls, 20 at a time");
    ok(T.ui.qbp.qb[ready[0].id] && !T.ui.qbp.qb[ready[0].id].ok && T.qbPracCard().includes('would be turned down'), "practice check shows QuickBooks answer");
    ok(/QuickBooks check: Motor is inactive/.test(T.qbPracText()), "report has QuickBooks answer");
   } else console.log("no ready invoices in last 30 days for practice check");
   // check failure from server
   T.ui.qb.drafts={on:true,as:'invoice'}; reply={status:400,body:{error:'check',why:['Motor is inactive in QuickBooks.']}};
   T.qbbClick('qbDraftGo',b3.id); T.qbbClick('qbDraftGo',b3.id); await tick(); await tick();
   ok(T.ui.qbd[b3.id].err[0]==='Motor is inactive in QuickBooks.' && !b3.qbDraft, "server reasons shown");
  } else console.log("skip real path, b3 not ready");
}
// view only cannot draft
console.log("errors during load:", errs.filter(e=>!/Could not load|leaflet|supabase|fetch/i.test(e)).slice(0,5));
console.log(`client-test: ${pass} pass, ${fail} fail`);
process.exit(fail?1:0);
