// Run with jsdom installed: node _server/test/sync-test.mjs
// No remote assets or network. Use the Field client with a scripted database.
import { JSDOM, VirtualConsole } from 'jsdom';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const html = readFileSync(new URL('../../index.html',import.meta.url),'utf8');
const errors = [];
const vc = new VirtualConsole();
vc.on('jsdomError', e=>errors.push(e.message));
const dom = new JSDOM(html.replace('const sb=window.supabase?', 'let sb=window.supabase?'),{
  runScripts:'dangerously', pretendToBeVisual:true, url:'https://example.invalid/', virtualConsole:vc,
  beforeParse(w){
    w.matchMedia=()=>({matches:false,addListener(){},removeListener(){},addEventListener(){},removeEventListener(){}});
    w.scrollTo=()=>{}; w.HTMLElement.prototype.scrollIntoView=()=>{};
  }
});

async function exercise(){
  sb={auth:{}};

  const tests={},ver=n=>'2026-12-20T20:00:0'+n+'.000Z',user={id:'fixture-user'},person={id:'a',role:'admin',user_id:user.id,name:'Installer',active:true}
  const site={name:'Site',contact:'',access:'',site:''},u0={tag:'EF-3',loc:'l',serial:'original',model:'M',history:[],type:'Exhaust fan'}
  function row(t,data,n=1){return {id:t==='units'?'u':'l',data,updated_at:ver(n)}}
  function send(t,data,n){onChange(t,{eventType:'UPDATE',new:row(t,data,n)})}
  function reset(){
   clearTimeout(laterT);clearTimeout(saveT);clearTimeout(cacheT);S.offline=null;S.me=S.real=person.id;S.uid=user.id;S.people=[person];S.demo=false;S.mode=null;S.feed=[];S.audit=[];feedMine=[];audMine=[];sheet=null;stack=[{v:'board'}];IXV++
   TABLES.forEach(t=>{S[t]=[];snap[t]={};SUPD[t]={}})
   for(const [t,data] of [['units',u0],['locs',site]]){const r=row(t,data);S[t]=[{...data,id:r.id}];snap[t][r.id]=docOf(S[t][0]);rememberRow(t,r)}
   for(const k of ['price','book','billing','partnames','prefs','clock','acct','qblists','emails','plateai'])snap.settings[k]=docOf(S[k])
   workVersion.clear();rowVer.set('units|u',ver(1));rowVer.set('locs|l',ver(1));inflight.clear();pendMem=null;localStorage.clear();lsInit()
  }
  live=()=>{};chLive=()=>{}
  sb.auth.getUser=async()=>({data:{user}})
  function db(hook){
   sb.from=t=>{
    let action='read',payload,eqs={},single=false
    const q={select(){return q},update(o){action='update';payload=o;return q},insert(o){action='insert';payload=o;return q},upsert(o){action='upsert';payload=o;return q},order(){return q},limit(){return q},eq(k,v){eqs[k]=v;return q},in(){return q},maybeSingle(){single=true;return q},then(ok,err){return Promise.resolve().then(async()=>{
     const r=await hook(t,action,payload,eqs);if(r)return r
     const data=({people:[person],locs:[row(t,site)],units:[row(t,u0)]})[t]||[]
     return {data:single?data[0]:data,error:null}
    }).then(ok,err)}}
    return q
   }
  }
  async function check(key,fn){reset();try{tests[key]=!!(await fn())}catch(e){tests[key]=String(e)}}
  await check('stale unit delivery',()=>{send('units',{...u0,serial:'second'},3);send('units',{...u0,serial:'old'},2);return U('u').serial==='second'&&rowVer.get('units|u')===ver(3)})
  await check('live location reference',()=>{L('l');send('locs',{...site,name:'New site'},2);L('l').access='updated';return S.locs[0].access==='updated'&&L('l').name==='New site'})
  await check('concurrent different fields',()=>{U('u').serial='mine';send('units',{...u0,model:'other'},2);return U('u').serial==='mine'&&U('u').model==='other'})
  await check('simultaneous same field saved for review',()=>{U('u').serial='mine';send('units',{...u0,serial:'other'},2);return U('u').serial==='other'&&reviewRows().some(r=>r.fields.serial==='mine')})
  await check('failed refresh leaves page and row unchanged',async()=>{U('u').serial='mine';db(async t=>{if(t==='stock'){await new Promise(r=>setTimeout(r,10));return {error:Error('connection lost')}}});await refreshAll('test');return U('u').serial==='mine'&&!!pendingRows().units})
  await check('edit made during reconnect',async()=>{S.offline=Date.now();db(t=>{if(t==='units')U('u').serial='during'});await refreshAll('test');return U('u').serial==='during'&&!!pendingRows().units})
  await check('new insert must be confirmed',async()=>{S.units.push({...u0,id:'new'});db((t,a)=>a==='insert'?{data:[],error:null}:null);await sync();return !!pendingRows().units?.new&&fsSaveTxt()[1]==='bad'})
  await check('lost response retry remembers version',async()=>{S.units.push({...u0,id:'new'});db((t,a)=>{if(t==='units')return a==='insert'?{error:{message:'duplicate',code:'23505'}}:{data:{id:'new',data:JSON.parse(docOf(S.units.find(u=>u.id==='new')),(k,v)=>k==='id'?undefined:v),updated_at:ver(3)}}});await sync();return !pendingRows().units&&rowVer.get('units|new')===ver(3)})
  await check('retry after network failure',async()=>{U('u').serial='offline';db((t,a)=>a==='update'?{error:{message:'offline'}}:null);await sync();let local=!!JSON.parse(localStorage.getItem('dunham-pending-'+S.uid))?.rows?.units?.u;db((t,a)=>a==='update'?{data:[{id:'u',updated_at:ver(2)}]}:null);await sync();return local&&!pendingRows().units&&!localStorage.getItem('dunham-pending-'+S.uid)})
  await check('pending survives offline restore',async()=>{U('u').serial='pending';await keepPending(true);U('u').serial='original';pendMem=null;await applyPending();return U('u').serial==='pending'})
  await check('second edit during first save',async()=>{U('u').serial='first';db((t,a)=>{if(a==='update'){U('u').serial='second';return {data:[{id:'u',updated_at:ver(2)}]}}});await sync();return pendingRows().units?.u?.serial==='second'&&JSON.parse(snap.units.u).serial==='first'})
  await check('slow settings read fails safely',async()=>{U('u').serial='mine';db(t=>t==='settings'?{data:null,error:{message:'no response'}}:null);let status;try{status=await load()}catch{}return status!=='ok'&&U('u').serial==='mine'})
  await check('old job event ignored',()=>{const work={who:'a',title:'New',status:'todo',units:[],tasks:[],loc:'l'};S.work=[{...work,id:'j'}];snap.work.j=docOf(S.work[0]);workVersion.set('j',ver(3));onChange('work',{eventType:'UPDATE',new:{id:'j',data:{...work,title:'old'},updated_at:ver(2)}});return WK('j').title==='New'&&workVersion.get('j')===ver(3)})
  await check('late response after timeout',async()=>{
   db(async t=>{if(t==='units'){await new Promise(r=>setTimeout(r,30));return {data:[row(t,{...u0,serial:'late'})]}}});
   try{await load(5)}catch{}
   U('u').serial='after';await new Promise(r=>setTimeout(r,50));return U('u').serial==='after'
  })
  await check('live change during snapshot',async()=>{
   db(t=>{if(t==='units')send('units',{...u0,model:'updated'},2)})
   return await load()==='changed'&&U('u').model==='updated'
  })
  await check('missing version does not send blind update',async()=>{
   let writes=0;rowVer.clear();U('u').serial='mine';db((t,a)=>{if(t==='units'&&a==='update')writes++})
   await sync();return !writes&&rowVer.get('units|u')===ver(1)&&U('u').serial==='mine'
  })
  await check('chat delivery before response',async()=>{
   S.chats=[{id:'c'}];S.chatMsg={};db((t,a,p)=>{if(t==='chat_msgs'&&a==='insert'){chPutMsg({...p,created_at:ver(3)});return {error:Error('connection lost')}}})
   const ok=await chSend('c','sample',{},'test-id')
   return ok&&chMsgs('c').length===1&&!chMsgs('c')[0].pending&&!chMsgs('c')[0].failed
  })
  await check('failed messages can be retried without duplication',async()=>{
   S.chatMsg={};db(()=>{throw Error('offline')});const ok=await chSend('c','sample',{},'test-id')
   if(ok||!chMsgs('c')[0].failed)return false
   const msg=chMsgs('c').pop()
   db((t,a)=>a==='insert'?{error:{code:'23505'}}:{data:{id:msg.id,chat_id:'c',sender:S.me,body:msg.body,data:{}}})
   return await chSend('c',msg.body,msg.data,msg.id)&&chMsgs('c').length===1&&!chMsgs('c')[0].failed
  })
  await check('chat refresh failure keeps messages',async()=>{
   S.chatMsg={c:[{id:'first',chat_id:'c'}]};db(t=>t==='chat_msgs'?{error:Error('offline')}:null)
   await chatLoad();return chMsgs('c')[0]?.id==='first'
  })
  await check('chat refresh preserves unsent draft',async()=>{
   S.chatMsg={c:[{id:'draft',failed:true,chat_id:'c'}]};db(t=>t==='chats'?{data:[{id:'c'}]}:null)
   await chatLoad();return chMsgs('c')[0]?.id==='draft'
  })
  reset();S.me=null
  return tests
}
try {
  const tests=await dom.window.eval('('+exercise.toString()+')()');
  assert.deepEqual(errors,[]);
  for(const [name,ok] of Object.entries(tests))assert.equal(ok,true,name);
  console.log('sync-test:',Object.keys(tests).length,'pass, 0 fail');
} finally {
  dom.window.close();
}
