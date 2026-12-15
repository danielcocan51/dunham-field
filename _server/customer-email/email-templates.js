/* Dunham HVAC Field: wording for automatic customer emails.
   One file used in two places: the app (to show a preview) and the customer-email server function (to send).
   So the preview is always the exact email a customer would get.
   Nothing here sends anything. It only turns facts into a subject and a body.
   Kinds:
     done      Work finished at a site (sent by the server when a job is closed)
     visit     Reminder the afternoon before a scheduled visit (sent by the server)
     invoice   Invoice emailed from Field (office taps Email invoice)
     reminder  Friendly reminder for an unpaid invoice (office taps Remind)
     quote     Quote emailed from Field (office taps Email quote) */
(function(g){
 'use strict';
 const CO={name:'Dunham HVAC',legal:'Dunham Mechanical Services',phone:'(951) 312-5767',lic:'993612',replyTo:'mark@dunhamhvac.com'};
 const KINDS=[
  {k:'done',t:'Work finished',d:'Sent when a job at the customer\'s site is closed. Lists what was done and how each unit was left.'},
  {k:'visit',t:'Visit reminder',d:'Sent the afternoon before a scheduled visit, so someone can let the tech in.'},
  {k:'invoice',t:'Invoices',d:'Email invoice sends from Field instead of opening your email app.'},
  {k:'reminder',t:'Payment reminders',d:'Remind sends a polite reminder from Field for an unpaid invoice.'},
  {k:'quote',t:'Quotes',d:'Email quote sends from Field instead of opening your email app.'}
 ];
 const RESULT={Good:'Working normally',Needs:'Needs a repair. We will be in touch about the next step.',Down:'Not running. We will be in touch about the next step.'};
 const clean=(s,max)=>{s=String(s==null?'':s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g,'').replace(/\r\n?/g,'\n');return max&&s.length>max?s.slice(0,max-1)+'…':s};
 const one=(s,max)=>clean(s,max).replace(/\s+/g,' ').trim();
 const dObj=s=>new Date(String(s).slice(0,10)+'T12:00:00');
 const okDate=s=>/^\d{4}-\d\d-\d\d/.test(String(s||''));
 const dayTxt=s=>okDate(s)?dObj(s).toLocaleDateString('en-US',{weekday:'long',month:'long',day:'numeric'}):'';
 const first=n=>one(n,60).split(' ')[0]||'';
 const hi=f=>f.name?'Hi '+first(f.name)+',':'Hello,';
 const bullets=a=>a.map(x=>'- '+x).join('\n');
 const sign=f=>`If you have any questions, reply to this email or call us at ${CO.phone}.\n\nThank you,\n${CO.name}\n${CO.legal} · ${CO.phone} · Lic. #${CO.lic}`;
 /* People first names joined: "Chris", "Chris and David", "Chris, David and Alex" */
 const names=a=>{a=a.filter(Boolean);return a.length<2?(a[0]||''):a.slice(0,-1).join(', ')+' and '+a[a.length-1]};

 const T={
  done(f){
   const site=one(f.site,120),day=dayTxt(f.date),techs=names((f.techs||[]).map(first));
   const tasks=(f.tasks||[]).map(x=>one(x,160)).filter(Boolean).slice(0,25);
   const units=(f.units||[]).filter(u=>u&&u.tag).slice(0,40);
   const fix=units.some(u=>u.result==='Needs'||u.result==='Down');
   const lines=[hi(f),'',
    `${techs?(f.techs.length>1?'Our technicians '+techs+' finished':'Our technician '+techs+' finished'):'We finished'} the service visit at ${site}${day?' on '+day:''}.`];
   if(tasks.length)lines.push('','What we did:',bullets(tasks));
   if(units.length)lines.push('','How we left each unit:',bullets(units.map(u=>one(u.tag,40)+': '+(RESULT[u.result]||'Checked'))));
   if(f.open)lines.push('','Some of the work is not finished yet. We will contact you to schedule the rest.');
   if(fix&&!f.open)lines.push('','For anything that needs a repair, we will send you a quote before doing more work.');
   lines.push('','Any invoice for this visit will come in a separate email.','',sign(f));
   return {subject:`Service finished at ${site}${f.date&&okDate(f.date)?' on '+dObj(f.date).toLocaleDateString('en-US',{month:'short',day:'numeric'}):''}`,text:lines.join('\n')};
  },
  visit(f){
   const site=one(f.site,120),day=dayTxt(f.date),techs=names((f.techs||[]).map(first)),what=one(f.title,120);
   const lines=[hi(f),'',
    `This is a reminder that ${CO.name} is scheduled to visit ${site} tomorrow, ${day}${what?', for '+what.charAt(0).toLowerCase()+what.slice(1):''}.`];
   if(techs)lines.push('',`${f.techs.length>1?'Your technicians will be':'Your technician will be'} ${techs}.`);
   lines.push('','If someone needs to let us in, or if tomorrow no longer works for you, please reply to this email or call us at '+CO.phone+'.','','Thank you,',CO.name,`${CO.legal} · ${CO.phone} · Lic. #${CO.lic}`);
   return {subject:`Reminder: ${CO.name} visit tomorrow at ${site}`,text:lines.join('\n')};
  },
  invoice(f){
   const site=one(f.site,120),no=one(f.no,30),body=clean(f.body,12000).trim();
   const lines=[hi(f),'',
    `Thank you for choosing ${CO.name}. Your invoice ${no} for work at ${site} is below.${f.total?' The total is '+one(f.total,20)+(f.due?', due by '+one(f.due,20):'')+'.':''}`];
   if(body)lines.push('',body);
   lines.push('',sign(f));
   return {subject:`Invoice ${no} from ${CO.name}`,text:lines.join('\n')};
  },
  reminder(f){
   const site=one(f.site,120),no=one(f.no,30),body=clean(f.body,12000).trim();
   const lines=[hi(f),'',
    `This is a friendly reminder that invoice ${no} for work at ${site} has a balance of ${one(f.balance||f.total,20)}${f.due?', which was due on '+one(f.due,20):''}. If you have already sent payment, thank you, and please disregard this note.`];
   if(body)lines.push('',body);
   lines.push('',sign(f));
   return {subject:`Reminder: invoice ${no} from ${CO.name}`,text:lines.join('\n')};
  },
  quote(f){
   const site=one(f.site,120),no=one(f.no,30),body=clean(f.body,12000).trim();
   const lines=[hi(f),'',
    `Thank you for the chance to quote this work${site?' at '+site:''}. Your quote ${no} is below.${f.total?' The total is '+one(f.total,20)+'.':''}`,'',
    'To approve it, or if you have questions, reply to this email or call us at '+CO.phone+'.'];
   if(body)lines.push('',body);
   lines.push('','Thank you,',CO.name,`${CO.legal} · ${CO.phone} · Lic. #${CO.lic}`);
   return {subject:`Quote ${no} from ${CO.name}`,text:lines.join('\n')};
  }
 };
 const escH=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 /* Plain HTML copy of the text: same words, no images, no tracking. */
 const html=text=>'<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1b2430;white-space:pre-wrap">'+escH(text)+'</div>';
 function render(kind,f){if(!T[kind])throw new Error('Unknown email kind: '+kind);const r=T[kind](f||{});r.subject=one(r.subject,180);r.text=clean(r.text,20000);r.html=html(r.text);return r}

 /* The facts for a finished job, from the job rows (a crew has one row per person), its site and its units.
    Works the same on app objects and on database rows (data plus id). */
 function doneFacts(works,loc,units,people){
  works=(works||[]).filter(Boolean);loc=loc||{};const U=id=>(units||[]).find(u=>u&&u.id===id)||null;
  const P=id=>(people||[]).find(p=>p&&p.id===id);
  const seen=new Set(),tasks=[],us=[],techs=[];let date='';
  works.forEach(w=>{
   (w.tasks||[]).filter(t=>t&&t.done&&t.t).forEach(t=>{const k=String(t.t).toLowerCase();if(!seen.has(k)){seen.add(k);tasks.push(t.t)}});
   (w.units||[]).forEach(id=>{const c=(w.checks||{})[id],u=U(id);if(!u||us.some(x=>x.id===id))return;us.push({id,tag:u.tag||u.name||'',result:c&&c.result||''})});
   const p=P(w.doneBy)||P(w.who);if(p&&p.name&&!techs.includes(p.name))techs.push(p.name);
   if(w.doneOn&&w.doneOn>date)date=w.doneOn});
  return {name:loc.contact||'',site:loc.name||'',date,techs,tasks,units:us.sort((a,b)=>String(a.tag).localeCompare(String(b.tag),'en',{numeric:true})),open:works.some(w=>w.carry)};
 }
 function visitFacts(w,loc,people){const p=(people||[]).find(x=>x&&x.id===w.who);return {name:(loc||{}).contact||'',site:(loc||{}).name||'',date:w.date,title:w.title||'',techs:p&&p.name?[p.name]:[]}}
 /* Why a job should not get a Work finished email, or '' when it may. */
 function doneSkip(works,loc){
  if(!loc||!loc.name)return 'No customer site on this job';
  if(loc.archived)return 'Customer is archived';
  if(works.some(w=>w.walk))return 'Walkthrough, not a service visit';
  if(works.some(w=>w.status!=='done'))return 'Not everyone on the crew has finished';
  if(!works.some(w=>(w.units||[]).length||(w.tasks||[]).some(t=>t&&t.done)))return 'Nothing recorded to report';
  return '';
 }
 const EMAIL=/[^\s,<>;:"'()]+@[^\s,<>;:"'()]+\.[a-z]{2,}/i;
 const pick=s=>{const m=String(s||'').match(EMAIL);return m?m[0].toLowerCase():''};
 /* Who gets it: the site contact for visits and finished work, the billing email for invoices and quotes. */
 function recipient(kind,loc,billing){loc=loc||{};const bill=pick((billing||{}).billto),site=pick(loc.cemail);
  return kind==='done'||kind==='visit'?(site||bill):(bill||site)}
 const sample={
  done:{name:'Pat Lee',site:'Sample Warehouse',date:'2026-12-15',techs:['Chris Ramos'],tasks:['Changed filters','Checked belts'],units:[{tag:'RTU-1',result:'Good'},{tag:'RTU-2',result:'Needs'}],open:false},
  visit:{name:'Pat Lee',site:'Sample Warehouse',date:'2026-12-16',title:'Quarterly maintenance',techs:['Chris Ramos']},
  invoice:{name:'Pat Lee',site:'Sample Warehouse',no:'121526A',total:'$480.00',due:'1/14/2027',body:'(The invoice lines and totals go here, the same as the invoice in Field.)'},
  reminder:{name:'Pat Lee',site:'Sample Warehouse',no:'111026A',total:'$480.00',balance:'$480.00',due:'12/10/2026',body:'(The invoice lines and totals go here, the same as the invoice in Field.)'},
  quote:{name:'Pat Lee',site:'Sample Warehouse',no:'Q-1042',total:'$3,250.00',body:'(The quote lines go here, the same as the quote in Field.)'}
 };
 g.DunhamEmails={CO,KINDS,render,doneFacts,visitFacts,doneSkip,recipient,pick,sample};
})(typeof globalThis!=='undefined'?globalThis:this);
