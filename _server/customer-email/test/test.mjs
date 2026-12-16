// Run: node _server/customer-email/test/test.mjs   (no installs needed)
import fs from 'node:fs'; import vm from 'node:vm'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const here=path.dirname(fileURLToPath(import.meta.url)), root=path.resolve(here,'../../..');
const L=await import(path.join(here,'../logic.mjs'));
let pass=0,fail=0;const ok=(c,m)=>{if(c)pass++;else{fail++;console.log('FAIL',m)}};
// Templates load the same way in the app and the server.
const src=fs.readFileSync(path.join(root,'email-templates.js'),'utf8');
ok(src===fs.readFileSync(path.join(here,'../email-templates.js'),'utf8'),'server copy of email-templates.js matches the app copy');
const g={};vm.runInNewContext(src,{globalThis:g});const T=g.DunhamEmails;
ok(T&&T.render,'templates load');
for(const k of ['done','visit','invoice','reminder','quote']){const m=T.render(k,T.sample[k]);
 ok(m.subject&&m.text&&m.html,k+' renders');ok(!/undefined|NaN|null|\[object/.test(m.subject+m.text),k+' has no undefined');
 ok(!/[—–]/.test(m.subject+m.text),k+' has no long dashes');ok(m.text.includes('(951) 312-5767'),k+' has the phone');
 ok(!/<script/i.test(m.html),k+' html is plain');}
// Odd input never breaks a template
for(const k of ['done','visit','invoice','reminder','quote']){let e='';try{T.render(k,{});T.render(k,{name:'<b>x</b>',site:'A\u0000B',techs:[null,''],tasks:[null],units:[null,{tag:''}],date:'bad'})}catch(x){e=x.message}ok(!e,k+' survives odd input '+e)}
ok(T.render('done',{site:'<script>x</script>'}).html.includes('&lt;script&gt;'),'html escapes');
// Facts from job rows
const works=[{id:'a',crew:'c1',loc:'s1',status:'done',doneBy:'chris',doneOn:'2026-12-15',units:['u2','u1'],checks:{u1:{result:'Good'},u2:{result:'Needs'}},tasks:[{t:'Changed filters',done:true},{t:'Not done',done:false}]},
 {id:'b',crew:'c1',loc:'s1',status:'done',doneBy:'david',doneOn:'2026-12-15',units:['u1'],checks:{u1:{result:'Good'}},tasks:[{t:'changed filters',done:true}]}];
const f=T.doneFacts(works,{name:'Gavina',contact:'Pat Lee'},[{id:'u1',tag:'A/C-#1'},{id:'u2',tag:'A/C-#2'}],[{id:'chris',name:'Chris Ramos'},{id:'david',name:'David Muro'}]);
ok(f.tasks.length===1&&f.units.length===2&&f.units[0].tag==='A/C-#1'&&f.techs.length===2,'crew facts merge');
const dm=T.render('done',f);ok(/Hi Pat,/.test(dm.text)&&/Chris and David/.test(dm.text)&&/A\/C-#2: Needs a repair/.test(dm.text),'done wording uses facts');
ok(T.doneSkip(works,{name:'X'})==='','done allowed');ok(T.doneSkip([{...works[0],walk:true}],{name:'X'})!=='','walkthrough skipped');
ok(T.doneSkip([{...works[0],status:'todo'},works[1]],{name:'X'})!=='','unfinished crew skipped');ok(T.doneSkip(works,null)!=='','no site skipped');
ok(T.recipient('done',{cemail:'Site@x.com'},{billto:'AP <ap@x.com>'})==='site@x.com','site email first for done');
ok(T.recipient('invoice',{cemail:'site@x.com'},{billto:'Accounts AP <ap@x.com>'})==='ap@x.com','billing email first for invoice');
ok(T.recipient('done',{},{})==='','no email');
// Config: everything starts off
const c0=L.cfgOf(null);ok(!c0.on&&!c0.k.done&&!Object.keys(c0.locs).length&&c0.replyTo==='mark@dunhamhvac.com','starts off');
ok(L.cfgOf({on:'true',k:{done:1}}).on===false&&L.cfgOf({on:'true',k:{done:1}}).k.done===false,'only real true counts');
ok(L.allowed(L.cfgOf({on:true,k:{done:true},locs:{s1:true}}),'done','s1')==='','allowed when all on');
ok(L.allowed(L.cfgOf({on:true,k:{done:true},locs:{}}),'done','s1')!=='','customer off blocks');
ok(L.allowed(L.cfgOf({on:false,k:{done:true},locs:{s1:true}}),'done','s1')!=='','company off blocks');
// In-memory server
function mem(){const log=[];let n=0;const st={work:[],locs:{s1:{id:'s1',name:'Gavina',contact:'Pat Lee',cemail:'pat@gav.com'}},billing:{s1:{billto:'AP <ap@gav.com>'}},bills:{b1:{id:'b1',loc:'s1',status:'verified'}},quotes:{q1:{id:'q1',loc:'s1'}},units:[{id:'u1',loc:'s1',tag:'A/C-#1'},{id:'u2',loc:'s1',tag:'A/C-#2'}],people:[{id:'chris',name:'Chris Ramos'},{id:'david',name:'David Muro'}]};
 const db={log,st,async queued(){return log.filter(r=>r.status==='queued'&&['done','visit'].includes(r.kind))},async worksForRef(ref){return st.work.filter(w=>w.id===ref||w.crew===ref)},async worksOn(d){return st.work.filter(w=>w.date===d)},
  async loc(id){return st.locs[id]||null},async bill(id){return st.bills[id]||null},async quote(id){return st.quotes[id]||null},async units(ids){return st.units.filter(u=>ids.includes(u.id))},async people(){return st.people},async billing(id){return st.billing[id]||{}},
  async sentSince(){return log.filter(r=>r.status==='sent').length},async countRef(k,p){return log.filter(r=>r.kind===k&&r.ref.startsWith(p)).length},
  async enqueue(r){if(log.some(x=>x.kind===r.kind&&x.ref===r.ref))return null;const row={id:++n,status:'queued',tries:0,created_at:new Date().toISOString(),...r};log.push(row);return row},
  async claim(id,tries,to,subject){
   const r=log.find(r=>r.id===id&&r.status==='queued'&&r.tries===tries);
   if(!r)return false;
   Object.assign(r,{status:'sending',to_addr:to,subject});return true
  },
  async update(id,p,expected='queued'){const r=log.find(r=>r.id===id&&r.status===expected);if(!r)throw Error('changed');Object.assign(r,p)}};return db}
const sent=[];const send=async m=>{sent.push(m);return 'id'+sent.length};
const ON=L.cfgOf({on:true,k:{done:true,visit:true,invoice:true,reminder:true,quote:true},locs:{s1:true}});
{ // Work finished, crew of two
 const db=mem();db.st.work=JSON.parse(JSON.stringify(works));db.st.work[1].status='todo';
 await db.enqueue({kind:'done',ref:'c1',loc:'s1'});
 let r=await L.runQueue({db,send,T,cfg:ON});ok(r.waiting===1&&sent.length===0,'waits for whole crew');
 db.st.work[1].status='done';r=await L.runQueue({db,send,T,cfg:ON});ok(r.sent===1&&sent.length===1&&sent[0].to==='pat@gav.com','sends to site contact once crew is done');
 ok(sent[0].replyTo==='mark@dunhamhvac.com','reply goes to Mark');
 r=await L.runQueue({db,send,T,cfg:ON});ok(r.sent===0&&sent.length===1,'never twice');
 ok(!(await db.enqueue({kind:'done',ref:'c1',loc:'s1'})),'same job cannot be queued twice');
}
{ // Switched off after queueing: skipped, nothing sent
 const db=mem();db.st.work=JSON.parse(JSON.stringify(works));await db.enqueue({kind:'done',ref:'c1',loc:'s1'});const before=sent.length;
 await L.runQueue({db,send,T,cfg:L.cfgOf({on:false,k:{done:true},locs:{s1:true}})});ok(sent.length===before&&db.log[0].status==='skipped','off means not sent');
}
{ // No email on file
 const db=mem();db.st.work=JSON.parse(JSON.stringify(works));delete db.st.locs.s1.cemail;db.st.billing.s1={};await db.enqueue({kind:'done',ref:'c1',loc:'s1'});const before=sent.length;
 await L.runQueue({db,send,T,cfg:ON});ok(sent.length===before&&/No email/.test(db.log[0].why),'no email on file skipped');
}
{ // Daily limit
 const db=mem();db.st.work=JSON.parse(JSON.stringify(works));for(let i=0;i<3;i++){const r=await db.enqueue({kind:'test',ref:'t'+i});r.status='sent'}
 await db.enqueue({kind:'done',ref:'c1',loc:'s1'});const before=sent.length;
 await L.runQueue({db,send,T,cfg:{...ON,max:3}});ok(sent.length===before&&db.log[3].status==='queued'&&/limit/.test(db.log[3].why),'daily limit holds it');
}
{ // Unknown delivery stays held for manual reconciliation
 const db=mem();db.st.work=JSON.parse(JSON.stringify(works));await db.enqueue({kind:'done',ref:'c1',loc:'s1'});const bad=async()=>{throw new Error('boom')};
 for(let i=0;i<6;i++)await L.runQueue({db,send:bad,T,cfg:ON});ok(db.log[0].status==='failed'&&db.log[0].tries===1,'no blind resend after an uncertain response');
}
{ // Visit reminders: only from 3 PM Los Angeles time, for tomorrow, once
 const db=mem();const now=new Date('2026-12-15T23:30:00Z');// 3:30 PM in LA
 db.st.work=[{id:'v1',loc:'s1',status:'todo',date:'2026-12-16',who:'chris',title:'Quarterly maintenance'},{id:'v2',loc:'s1',status:'todo',date:'2026-12-17'},{id:'v3',loc:'s1',status:'todo',date:'2026-12-16',walk:true}];
 ok(await L.queueVisits({db,cfg:ON,now:new Date('2026-12-15T20:00:00Z')})===0,'no reminders before 3 PM');
 ok(await L.queueVisits({db,cfg:ON,now})===1,'one reminder for tomorrow');ok(await L.queueVisits({db,cfg:ON,now})===0,'not twice');
 const before=sent.length;await L.runQueue({db,send,T,cfg:ON,now});ok(sent.length===before+1&&/tomorrow, Wednesday, December 16, for quarterly maintenance/.test(sent[sent.length-1].text),'visit reminder wording');
 db.st.work[0].date='2026-12-18';await db.enqueue({kind:'visit',ref:'v1:2026-12-16',loc:'s1'});
 const db2=mem();db2.st.work=[{id:'v1',loc:'s1',status:'todo',date:'2026-12-18'}];await db2.enqueue({kind:'visit',ref:'v1:2026-12-16',loc:'s1'});await L.runQueue({db:db2,send,T,cfg:ON,now});ok(db2.log[0].status==='skipped','moved visit not reminded');
}
{ // Office sends an invoice: address from the server, 3 a day at most
 const db=mem();const before=sent.length;
 let r=await L.sendManual({db,send,T,cfg:ON,kind:'invoice',id:'b1',facts:{no:'121526A',total:'$480.00',due:'1/14/2027',body:'lines',to:'evil@x.com'},by:'sarah'});
 ok(r.ok&&r.to==='ap@gav.com'&&sent[sent.length-1].to==='ap@gav.com','invoice goes to billing email, phone cannot choose');
 await L.sendManual({db,send,T,cfg:ON,kind:'invoice',id:'b1',facts:{}});await L.sendManual({db,send,T,cfg:ON,kind:'invoice',id:'b1',facts:{}});
 r=await L.sendManual({db,send,T,cfg:ON,kind:'invoice',id:'b1',facts:{}});ok(r.error==='too_many'&&sent.length===before+3,'3 a day');
 r=await L.sendManual({db,send,T,cfg:L.cfgOf({on:true,k:{},locs:{s1:true}}),kind:'quote',id:'q1',facts:{}});ok(r.error==='off','quote off');
 r=await L.sendManual({db,send,T,cfg:ON,kind:'done',id:'b1',facts:{}});ok(r.error==='kind','cannot send automatic kinds by hand');
 r=await L.sendManual({db,send,T,cfg:ON,kind:'quote',id:'nope',facts:{}});ok(r.error==='not_found','unknown quote');
}
ok(L.laDay(new Date('2026-12-16T07:30:00Z'))==='2026-12-15','Los Angeles day');
{
 const db=mem(); db.st.work=structuredClone(works);
 await db.enqueue({kind:'done',ref:'c1',loc:'s1'});
 const before=sent.length;
 await Promise.all([1,2].map(()=>L.runQueue({db,send,T,cfg:ON})));
 ok(sent.length===before+1 && db.log[0].status==='sent','only one worker can reserve the same email');
 ok(!('body' in db.log[0]),'no message text in log')
}
for(const change of [d=>d.work[1].loc='s2',d=>d.units[0].loc='s2',d=>d.work[0].splitFrom='old']){
 const db=mem(); db.st.work=structuredClone(works);change(db.st);
 await db.enqueue({kind:'done',ref:'c1',loc:'s1'});const before=sent.length;
 await L.runQueue({db,send,T,cfg:ON});ok(sent.length===before&&db.log[0].status==='skipped','review incompatible job or unit');
}
{
 const db=mem();db.st.bills.b1.status='draft';const before=sent.length;
 const r=await L.sendManual({db,send,T,cfg:ON,kind:'invoice',id:'b1',facts:{}});
 ok(sent.length===before&&r.error==='unverified','draft billing blocked')
}
console.log(`customer emails: ${pass} passed, ${fail} failed`);process.exit(fail?1:0);
