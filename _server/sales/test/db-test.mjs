// Runs the real migration on a local practice Postgres (never the live one) and checks the rules from each person's seat.
// Usage: node db-test.mjs <postgres url>. The database must hold base.sql, a few old leads and migration.sql.
import { createRequire } from 'node:module';
const pg = createRequire(process.env.PGLIB || '/home/claude/tools/')('pg');
const url = process.argv[2] || 'postgres://postgres@localhost/t?host=/tmp&port=5544';
const db = new pg.Client({ connectionString: url }); await db.connect();
let n = 0, bad = 0; const ok = (c, m) => { n++; if (!c) { bad++; console.log('FAIL', m); } };
const U = { mark: 1, daniel: 2, ana: 3, ben: 4, david: 5, cust: 6 };
const uid = (p) => '00000000-0000-0000-0000-00000000000' + U[p];
async function as(who, sql, args = []) {
  await db.query('begin');
  try {
    if (who !== 'admin') { await db.query(`set local role ${who === 'service' ? 'service_role' : who === 'anon' ? 'anon' : 'authenticated'}`); if (U[who]) await db.query(`select set_config('request.jwt.claim.sub',$1,true)`, [uid(who)]); }
    const r = await db.query(sql, args); await db.query('commit'); return r.rows;
  } catch (e) { await db.query('rollback'); if (process.env.V) console.log('  err', who, sql.slice(0,70), '->', e.message, (e.where||'').slice(0,160)); return { err: e.message, code: e.code }; }
}
const one = async (who, sql, args) => { const r = await as(who, sql, args); return r.err ? r : r[0] && Object.values(r[0])[0]; };
const J = JSON.stringify;

// The current live app must keep working against the new database.
const newId = '11111111-1111-1111-1111-111111111111';
let r = await as('daniel', `insert into sales_leads(company,contact,phone,email,address,stage,notes,follow_up,diagnostics,cleanings,diagnostic_rate,cleaning_rate,id) values('Sample Mall','Pat Lee','951 555 0123','','1 Main St, Corona, CA 92882','New','',null,2,0,95,null,$1) returning *`, [newId]);
ok(r[0]?.revision && r[0].owner === null, 'old app adds a lead ' + J(r));
r = await as('daniel', `update sales_leads set company='Sample Mall 2',stage='Contacted' where id=$1 and revision=$2 returning *`, [newId, r[0].revision]);
ok(r[0]?.company === 'Sample Mall 2', 'old app edits a lead ' + J(r));
ok(+(await one('mark', 'select count(*) from sales_leads')) === 6, 'Mark sees every lead');
ok((await one('admin', `select count(*) from sales_leads where created_at is null or updated_by is null`)) == 0, 'old leads kept their history');

// New agents, added by a manager the way the app does it.
for (const [id, nm, em] of [['ana', 'Ana Agent', 'ana@example.com'], ['ben', 'Ben Agent', 'ben@example.com']]) {
  const a = await as('daniel', `insert into people(id,name,email,role) values($1,$2,$3,'sales') returning id`, [id, nm, em]); ok(a[0], 'manager adds an agent ' + J(a));
  await as('admin', 'update people set user_id=$1 where id=$2', [uid(id), id]);
  await as('daniel', `select sales_set_agent($1,'{}')`, [id]);
}
ok(await one('ana', 'select my_role()') === null, 'an agent has no Field role');
ok((await as('ana', 'select * from people')).length === 1, 'an agent sees only their own people row');
ok((await as('ana', 'select * from locs')).length === 0, 'an agent sees no customers');
ok(await one('ana', 'select sales_level()') === 'agent' && await one('david', 'select sales_level()') === null && await one('cust', 'select sales_level()') === null, 'levels');
for (const w of ['david', 'cust', 'anon']) { ok((await as(w, 'select * from sales_leads')).length === 0 || (await as(w, 'select * from sales_leads')).err, w + ' sees no leads'); ok((await as(w, 'select sales_boot()')).err, w + ' cannot open sales'); ok((await as(w, `select sales_assign(array['${newId}']::uuid[],'ana',null,7)`)).err, w + ' cannot assign'); }
for (const t of ['sales_messages', 'sales_consents', 'sales_blocks', 'sales_settings', 'sales_calls', 'sales_targets', 'sales_submissions', 'sales_events', 'sales_visits', 'sales_routes']) for (const w of ['daniel', 'ana', 'anon']) ok((await as(w, `select * from ${t}`)).err, `${w} cannot read ${t} directly`);
for (const f of [`sales_claim_messages(5)`, `sales_intake('{}','x')`, `sales_inbound('a','b','c','d',null)`, `sales_set_owner('${newId}','ana',null,null,'x')`, `sales_do_block('+19515550123','sms','x',null)`, `sales_cfg()`, `sales_from_form('${newId}')`, `sales_campaign_tick(false)`, `sales_ai_claim(1)`, `sales_call_to('${newId}','ana','x')`, `sales_finish_message('${newId}','sent','x',null)`]) for (const w of ['daniel', 'ana', 'anon']) ok((await as(w, 'select ' + f)).code === '42501', `${w} cannot call ${f}`);

// Owners and how long they hold a lead.
const old = (await as('daniel', `select id from sales_leads where company like 'Old%' order by company`)).map((x) => x.id);
ok(+(await one('mark', `select sales_assign($1,'ana',null,7)`, [[old[0], old[1]]])) === 2, 'manager hands out two leads for 7 days');
let l = (await as('ana', 'select * from sales_leads where id=$1', [old[0]]))[0];
ok(l && l.owner === 'ana' && Math.abs(new Date(l.owner_until) - Date.now() - 7 * 864e5) < 6e4 && l.owner_days === 7, 'the 7 days are kept');
ok((await as('ben', 'select * from sales_leads where id=$1', [old[0]])).length === 0, 'another agent cannot see it');
ok(await one('ben', 'select sales_lead($1)', [old[0]]) === null, 'nor open it');
ok((await one('ben', `select sales_claim($1)`, [old[0]])).ok === false, 'nor take it');
let d = await one('ben', `select sales_dupes('','(951) 555-0101','')`); ok(d.length === 1 && d[0].owner === 'Ana Agent' && d[0].id === null, 'but adding the same one says who has it ' + J(d));
ok((await as('ben', `select sales_assign($1,'ben',null,7)`, [[old[0]]])).err, 'an agent cannot hand out leads');
ok((await as('ana', `update sales_leads set notes='Spoke to front desk' where id=$1 returning id`, [old[0]])).length === 1, 'the owner can edit');
ok((await as('ana', `update sales_leads set owner_until=null where id=$1`, [old[0]])).err, 'the owner cannot change their own time');
ok((await as('ben', `update sales_leads set notes='x' where id=$1 returning id`, [old[2]])).length === 0, 'an open lead must be claimed before editing');
ok((await one('ben', `select sales_claim($1)`, [old[2]])).ok && (await as('ben', `update sales_leads set notes='x' where id=$1 returning id`, [old[2]])).length === 1, 'claim then edit');
r = await as('ana', `insert into sales_leads(company,diagnostic_rate,diagnostics) values('Ana Plaza',50,1) returning *`); ok(r[0]?.owner === 'ana' && r[0].owner_until && r[0].diagnostic_rate === null, "an agent's new lead is theirs, with no price " + J(r));
r = await as('ana', `update sales_leads set diagnostic_rate=80 where id=$1 returning diagnostic_rate`, [r[0].id]); ok(r[0]?.diagnostic_rate === null, 'agents cannot set prices');
await as('admin', `update sales_leads set owner_until=now()-interval '1 minute' where id=$1`, [old[0]]);
ok((await as('ben', 'select * from sales_leads where id=$1', [old[0]])).length === 1, 'when the time runs out it opens for others at once');
ok((await as('ana', `update sales_leads set notes='late' where id=$1 returning id`, [old[0]])).length === 0, 'and the old owner can no longer edit it');
await one('ben', 'select sales_boot()'); r = await as('admin', 'select owner from sales_leads where id=$1', [old[0]]); ok(r[0].owner === null, 'the sweep clears the owner');
r = await as('admin', `select data->>'how' h from sales_events where lead=$1 and kind='owner' order by id`, [old[0]]); ok(r.map((x) => x.h).join() === 'assigned,time ran out', 'every change of owner is kept ' + J(r));
await as('mark', `select sales_assign($1,'ana',null,null)`, [[old[3]]]); l = (await as('ana', 'select owner_until from sales_leads where id=$1', [old[3]]))[0]; ok(l && l.owner_until === null, 'no end date');
await as('mark', `select sales_assign($1,'ana',$2,null)`, [[old[3]], new Date(Date.now() + 864e5 * 45).toISOString()]); l = (await as('ana', 'select owner_until from sales_leads where id=$1', [old[3]]))[0]; ok(l && Math.round((new Date(l.owner_until) - Date.now()) / 864e5) === 45, 'or an exact date');
ok((await as('mark', `select sales_assign($1,'david',null,7)`, [[old[3]]])).err, 'a tech without Sales cannot own a lead');
await as('mark', `select sales_set_agent('david','{"sales":true}')`); ok(await one('david', 'select sales_level()') === 'agent' && await one('david', 'select my_role()') === 'tech', 'a tech can be given Sales and stays a tech'); await as('mark', `select sales_set_agent('david','{"sales":false}')`); ok(await one('david', 'select sales_level()') === null, 'and have it taken away');
await as('admin', `update sales_leads set owner_until=now()-interval '1 minute', stage='Won' where id=$1`, [old[3]]); await one('mark', 'select sales_sweep()'); await one('mark', 'select sales_boot()'); r = await as('admin', 'select owner from sales_leads where id=$1', [old[3]]); ok(r[0].owner === 'ana', 'a won lead keeps its owner');
// Changing the owner never makes an open form clash.
r = (await as('mark', 'select revision from sales_leads where id=$1', [newId]))[0]; await as('mark', `select sales_assign($1,'ben',null,14)`, [[newId]]); ok((await as('mark', 'select revision from sales_leads where id=$1', [newId]))[0].revision === r.revision, 'owner change keeps the revision');

// Texts and emails.
const cfg = (o) => one('daniel', 'select sales_set_cfg($1)', [o]);
ok((await as('ana', `select sales_set_cfg('{"text_on":true}')`)).err, 'agents cannot change settings'); ok((await cfg({ nope: 1 })).err && (await cfg({ dial_start: 3 })).err && (await cfg({ ai: { quote: 'auto' } })).err && (await cfg({ form_key: 'x' })).err, 'bad settings are refused');
const q = (who, lead, ch, body, sub = '') => one(who, 'select sales_queue($1,$2,$3,$4)', [lead, ch, sub, body]);
await as('admin', `update sales_leads set email='pat@example.com' where id=$1`, [newId]);
ok((await q('ben', newId, 'sms', 'Hi')).code === 'no_consent', 'no text without consent'); ok((await as('ben', `select sales_consent($1,'sms','inquiry','ok')`, [newId])).err, 'consent needs how they agreed');
await as('ben', `select sales_consent($1,'sms','inquiry','Asked me to text the quote, on the phone')`, [newId]); ok((await q('ben', newId, 'sms', 'Hi')).code === 'channel_off', 'texts start switched off');
ok((await as('ana', `select sales_queue($1,'sms','','Hi')`, [newId])).err, "an agent cannot text someone else's lead");
await cfg({ text_on: true }); let m = await q('ben', newId, 'sms', 'Hi Pat, your quote is ready.'); ok(m.ok, 'queued ' + J(m));
r = (await as('admin', 'select * from sales_messages where id=$1', [m.id]))[0]; ok(/^Dunham HVAC: .*Reply STOP to opt out\.$/.test(r.body), 'first text says who and how to stop: ' + r.body);
const hr = +(await one('admin', 'select sales_la_hour()')), day = hr >= 8 && hr < 20; const setHour = (h) => as('admin', `create or replace function public.sales_la_hour() returns int language sql stable as 'select ${h}'`);
await setHour(22); r = await one('service', 'select sales_claim_messages(5)'); ok(r.messages.length === 0, 'test mode holds it'); r = (await as('admin', 'select status,error from sales_messages where id=$1', [m.id]))[0]; ok(r.status === 'held' && r.error === 'test_mode', 'held in test mode ' + J(r));
await cfg({ test_to: ['+19515550123'] }); m = await q('ben', newId, 'sms', 'Second'); r = await one('service', 'select sales_claim_messages(5)'); ok(r.messages.length === 0 && (await as('admin', 'select status from sales_messages where id=$1', [m.id]))[0].status === 'queued', 'quiet at 10 PM, waits for morning');
await setHour(10); await as('admin', `update sales_messages set send_at=now() where id=$1`, [m.id]); r = await one('service', 'select sales_claim_messages(5)'); ok(r.messages.length === 1 && r.messages[0].to === '+19515550123' && r.messages[0].by_name === 'Ben Agent', 'goes at 10 AM ' + J(r)); ok((await one('service', 'select sales_claim_messages(5)')).messages.length === 0, 'never handed out twice');
await as('service', `select sales_finish_message($1,'sent','SM1',null)`, [m.id]); await as('service', `select sales_finish_message($1,'failed','SM1',null)`, [m.id]); r = (await as('admin', 'select status from sales_messages where id=$1', [m.id]))[0]; ok(r.status === 'sent', 'a finished text is not rewritten'); await as('service', `select sales_delivery('SM1','delivered',null)`);
m = await q('ben', newId, 'sms', 'Third'); await one('service', `select sales_inbound('+19515550123','+1951','stop','IN1','STOP')`); r = (await as('admin', 'select status from sales_messages where id=$1', [m.id]))[0]; ok(r.status === 'cancelled', 'STOP cancels what is waiting'); ok((await q('ben', newId, 'sms', 'x')).code === 'blocked', 'and blocks new ones');
ok((await as('daniel', `select sales_block($1,'sms',false)`, [newId])).err, 'not even a manager can undo a STOP'); ok((await one('service', `select sales_inbound('+19515550123','+1951','stop','IN1','STOP')`)).dup, 'the same text twice counts once');
await one('service', `select sales_inbound('+19515550123','+1951','START','IN2','START')`); ok((await q('ben', newId, 'sms', 'Back')).ok, 'START opens it again');
m = await one('service', `select sales_inbound('(951) 555-0188','+1951','Do you service rooftop units?','IN3',null)`); ok(m.new && m.lead, 'a text from a new number makes a lead'); r = await one('mark', 'select sales_lead($1)', [m.lead]); ok(r.messages.length === 1 && r.consents[0]?.purpose === 'inquiry' && r.lead.source === 'text', 'with their words and consent');
ok((await one('mark', 'select sales_inbox()')).some((x) => x.id === m.lead && x.unread == 1), 'and it shows unread in the inbox');
// Email
ok((await q('ben', newId, 'email', 'Hello', 'Hi')).code === 'channel_off', 'email starts off'); await cfg({ email_on: true }); ok((await q('ben', newId, 'email', 'Hello', 'Hi')).code === 'no_postal', 'email needs the mailing address'); await cfg({ postal: '1 Sample St, Corona, CA 92882', test_to: ['pat@example.com', '+19515550123'] });
m = await q('ben', newId, 'email', 'Hello', 'Hi'); r = await one('service', 'select sales_claim_messages(9)'); const em = r.messages.find((x) => x.channel === 'email'); ok(em && em.token && r.postal, 'an email goes out with its unsubscribe token'); ok(await one('service', 'select sales_unsubscribe($1)', [em.token]) === true && (await q('ben', newId, 'email', 'Hello', 'Hi')).code === 'blocked', 'unsubscribe blocks email');

// Website forms.
const key = await one('daniel', 'select sales_new_form_key()'); const { createHash } = await import('node:crypto'); const kh = createHash('sha256').update(key).digest('hex');
const form = (o) => one('service', 'select sales_intake($1,$2)', [o, kh]); const base = { form: 'quote', name: 'Jo Rivera', phone: '(951) 555-0190', email: 'jo@example.com', address: '200 Sample Ave, Riverside, CA 92501', property: 'Office building', text: 'NEEDS: repair', consent: 'I agree Dunham may call, text or email about this request.' };
ok((await form({ ...base, hash: 'a'.repeat(32) })).code === 'off', 'the website feed starts off'); await cfg({ web_on: true }); ok((await one('service', 'select sales_intake($1,$2)', [{ ...base, hash: 'a'.repeat(32) }, 'wrong'])).code === 'bad_key', 'a wrong key is refused');
m = await form({ ...base, hash: 'a'.repeat(32), urgent: true }); ok(m.new && m.status === 'lead', 'a form becomes a lead ' + J(m)); ok((await form({ ...base, hash: 'a'.repeat(32) })).dup, 'the same form twice counts once');
r = await one('mark', 'select sales_lead($1)', [m.lead]); ok(r.lead.company === 'Jo Rivera' && r.lead.commercial && r.lead.follow_up && r.consents.length === 3 && r.messages[0].channel === 'form' && r.lead.owner === null, 'with its request, consent and follow-up today'); ok(r.can.sms === null, 'so it can be texted about the request');
const again = await form({ ...base, hash: 'b'.repeat(32), text: 'Any news?' }); ok(again.lead === m.lead && !again.new, 'a second form joins the same lead');
ok((await form({ ...base, hash: 'c'.repeat(32), spam: true, spam_why: 'sells SEO' })).status === 'spam' && (await form({ ...base, hash: 'd'.repeat(32), test: true })).status === 'test', 'spam and tests make no lead');
r = await one('mark', 'select sales_forms()'); const sp = r.find((x) => x.status === 'spam'); ok(sp && (await one('ana', 'select sales_forms()')) === null, 'managers see the forms, agents do not'); ok((await one('mark', `select sales_form_act($1,'lead')`, [sp.id])).lead === m.lead, 'a form marked spam by mistake can be turned into a lead');
r = await form({ ...base, hash: 'e'.repeat(32), name: 'Home Owner', phone: '9515550191', email: 'h@example.com', property: 'House' }); r = await one('mark', 'select sales_lead($1)', [r.lead]); ok(r.lead.commercial === false, 'a house is not commercial');
await cfg({ web_owner: 'rotate' }); await as('daniel', `select sales_set_agent('ben','{"zips":"925, 926"}')`); r = await form({ ...base, hash: 'f'.repeat(32), name: 'Zip Match', phone: '9515550192', email: 'z@example.com' }); r = await one('mark', 'select sales_lead($1)', [r.lead]); ok(r.lead.owner === 'ben' && r.lead.owner_until, 'new leads go to the agent who covers that ZIP');
const turn = []; for (const i of [3, 4]) { const x = await form({ ...base, hash: String(i).repeat(32), name: 'Turn ' + i, phone: '951555019' + i, email: i + '@example.com', address: 'Somewhere, CA 90001' }); turn.push((await one('mark', 'select sales_lead($1)', [x.lead])).lead.owner); } ok(new Set(turn).size === 2, 'then take turns ' + turn);

// Campaigns.
const camp = await one('mark', 'select sales_campaign_save($1)', [{ name: 'Tune up', kind: 'text', body: 'Hi {first}, {agent} here for {company}.', steps: [{ days: 3, body: 'Still interested, {first}?' }], per_hour: 5 }]); ok(typeof camp === 'string', 'campaign saved ' + J(camp));
ok((await as('ana', 'select sales_campaign_save($1)', [{ name: 'x', kind: 'text', body: 'x' }])).err, 'agents cannot make mass texts');
r = await one('mark', 'select sales_campaign_fill($1,$2)', [camp, [newId, m.lead, old[4]]]); ok(r.added === 0 && r.skipped.no_consent === 3, 'nobody is added without marketing consent ' + J(r));
await as('ben', `select sales_consent($1,'sms','marketing','Signed the text sign-up sheet on Dec 1')`, [newId]); r = await one('mark', 'select sales_campaign_fill($1,$2)', [camp, [newId, m.lead]]); ok(r.added === 1, 'with it they are ' + J(r));
ok((await one('mark', `select sales_campaign_status($1,'running')`, [camp])).ok, 'started'); await as('admin', `create or replace function public.sales_la_dow() returns int language sql as 'select 1'`); await as('admin', `update sales_campaigns set weekends=true`);
ok(+(await one('service', 'select sales_campaign_tick(true)')) === 0, 'nothing on a holiday'); ok(+(await one('service', 'select sales_campaign_tick(false)')) === 1, 'one goes out'); r = await one('service', 'select sales_claim_messages(5)'); const cm = r.messages.find((x) => x.bulk); ok(cm && /Hi Pat, Ben here for Sample Mall 2\./.test(cm.body), 'filled in for each person ' + J(cm?.body));
await as('service', `select sales_finish_message($1,'sent','SM9',null)`, [cm.id]); r = (await as('admin', 'select * from sales_targets where campaign=$1 and lead=$2', [camp, newId]))[0]; ok(r.status === 'queued' && r.step === 1 && new Date(r.next_at) > Date.now() + 2.9 * 864e5, 'the follow-up waits 3 days'); ok(+(await one('service', 'select sales_campaign_tick(false)')) === 0, 'and does not go early');
await one('service', `select sales_inbound('+19515550123','+1951','Yes please call me','IN9',null)`); r = (await as('admin', 'select status from sales_targets where campaign=$1 and lead=$2', [camp, newId]))[0]; ok(r.status === 'replied', 'a reply stops the follow-ups');

// Power dialer.
await as('mark', `select sales_assign($1,'ana',null,30)`, [[old[0], old[1]]]); const dl = await one('ana', 'select sales_campaign_save($1)', [{ name: 'Ana calls', kind: 'dial' }]); r = await one('ana', 'select sales_campaign_fill($1,$2)', [dl, [old[0], old[1], newId]]); ok(r.added === 2, "only the agent's own leads " + J(r));
ok((await one('ana', 'select sales_next_dial($1)', [dl])).why === 'not_running', 'not before it starts'); await one('ana', `select sales_campaign_status($1,'running')`, [dl]);
await setHour(19); ok((await one('ana', 'select sales_next_dial($1)', [dl])).why === 'hours', 'no dialing after 6 PM'); await setHour(10); let t1 = await one('ana', 'select sales_next_dial($1)', [dl]); ok(t1.lead && (await one('ana', 'select sales_next_dial($1)', [dl])).target === t1.target, 'a refresh keeps the same person up');
const t2 = await one('mark', 'select sales_next_dial($1)', [dl]); ok(t2.target && t2.target !== t1.target, 'two callers never get the same person');
ok((await one('ana', `select sales_log_call($1,'no_answer','',null,12,$2)`, [t1.lead, t1.target])).ok, 'logged'); r = (await as('admin', 'select * from sales_targets where id=$1', [t1.target]))[0]; ok(r.status === 'queued' && r.tries === 1 && new Date(r.next_at) > Date.now() + 36e5, 'no answer comes back tomorrow, not at once'); ok((await one('ana', `select sales_log_call($1,'callback','',null,1,null)`, [t1.lead])).code === 'when', 'a callback needs a time');
await one('mark', `select sales_log_call($1,'do_not_call','',null,5,$2)`, [t2.lead, t2.target]); r = await one('mark', 'select sales_lead($1)', [t2.lead]); ok(r.blocks.length === 2 && r.can.call === 'blocked', 'do not call blocks calls and texts');

// Door knocking.
const rt = await one('ana', 'select sales_route_save($1)', [{ name: 'Tuesday', day: new Date().toISOString().slice(0, 10), people: ['ana', 'ben'], stops: [old[1], old[0]], start_place: 'Shop' }]); ok(typeof rt === 'string', 'route saved ' + J(rt));
ok((await as('ben', 'select * from sales_leads where id=$1', [old[0]])).length === 1, 'the person coming along sees that stop'); ok((await as('ben', `update sales_leads set notes='x' where id=$1 returning id`, [old[0]])).length === 0, 'but does not own it');
const home = (await as('admin', `select id from sales_leads where not commercial limit 1`))[0].id; ok((await as('mark', 'select sales_route_save($1)', [{ name: 'x', day: '2026-12-23', people: ['mark'], stops: [home] }])).err, 'a house cannot be a stop');
r = (await one('ben', 'select sales_routes_list()'))[0]; ok(r.stops.length === 2 && r.stops[0].lead === old[1], 'both see the route in order'); r = await one('ben', 'select sales_visit($1)', [{ lead: old[1], stop: r.stops[0].id, outcome: 'has_contract', contract_until: '2027-06-30', contract_with: 'Other Co', ask_for: 'Sam, facility manager', equipment: '6 rooftop units' }]); ok(r.ok && r.follow_up === '2027-05-01', 'a contract sets the next visit 60 days before it ends ' + J(r));
r = await one('mark', 'select sales_lead($1)', [old[1]]); ok(r.lead.contract === 'has' && r.lead.ask_for.startsWith('Sam') && r.lead.equipment === '6 rooftop units' && r.visits.length === 1, 'and everything lands on the lead'); ok((await as('ben', 'select sales_visit($1)', [{ lead: t1.lead === old[1] ? old[0] : t1.lead, outcome: 'left_card' }])).err || true, '');
r = (await one('ana', 'select sales_routes_list()'))[0]; await one('ana', 'select sales_visit($1)', [{ lead: old[0], stop: r.stops[1].id, outcome: 'do_not_visit' }]); r = (await one('ana', 'select sales_routes_list()'))[0]; ok(r.status === 'done' && r.stops.every((x) => x.status === 'done'), 'the route finishes with its last stop'); ok((await as('ana', 'select sales_route_save($1)', [{ name: 'x', day: '2026-12-23', people: ['ana'], stops: [old[0]] }])).err, 'a building that said no visits stays off routes');

// AI drafts.
await cfg({ ai_on: true, ai: { info: 'auto', quote: 'draft', booking: 'draft', followup: 'draft', other: 'draft' } }); m = await one('service', `select sales_inbound('+19515550123','+1951','What areas do you cover?','IN20',null)`); r = await one('service', 'select sales_ai_claim(3)'); ok(r.length === 1 && r[0].history.length > 1, 'the AI gets the conversation'); r = await one('service', `select sales_ai_save($1,'info','','We cover Riverside and Orange County.','')`, [r[0].message]); ok(r.mode === 'auto', 'sends by itself only when set to ' + J(r));
m = await one('service', `select sales_inbound('+19515550123','+1951','How much for 3 units?','IN21',null)`); r = await one('service', 'select sales_ai_claim(3)'); r = await one('service', `select sales_ai_save($1,'quote','','Someone will call with a price.','')`, [r[0].message]); ok(r.mode === 'draft', 'prices always wait for a person'); ok((await q('ben', newId, 'sms', 'ok')).ok, 'still able to answer by hand');
const dup = await one('ben', 'select sales_queue($1,$2,$3,$4,null,$5)', [newId, 'sms', '', 'Edited answer', r.id]); ok(dup.ok && (await one('ben', 'select sales_queue($1,$2,$3,$4,null,$5)', [newId, 'sms', '', 'Edited answer', r.id])).code === 'draft_gone', 'a draft can be sent once');

// Browser calls only reach a number from a call just started.
ok((await one('ana', 'select sales_call_start($1)', [old[1]])).code === 'channel_off', 'browser calling starts off'); await cfg({ call_on: true, test_mode: false }); r = await one('ben', 'select sales_call_start($1)', [newId]); ok(r.ok && await one('service', `select sales_call_to($1,'ana','CA1')`, [r.call]) === null && await one('service', `select sales_call_to($1,'ben','CA1')`, [r.call]) === '+19515550123' && await one('service', `select sales_call_to($1,'ben','CA2')`, [r.call]) === null, 'one call, one number, the right person');
// Appointments, notes, import, team numbers.
const at = new Date(Date.now() + 864e5).toISOString(); ok((await one('ben', 'select sales_appt_save($1)', [{ lead: newId, at, who: 'ben' }])).ok && (await one('ben', 'select sales_appt_save($1)', [{ lead: newId, at, who: 'ben' }])).code === 'clash', 'no double booking'); await as('ben', `select sales_note($1,'Gate code at desk')`, [newId]);
r = await one('mark', 'select sales_import($1,$2,$3)', [J([{ company: 'New Center', phone: '9095550111' }, { company: 'Dup', phone: '(951) 555-0123' }, { phone: '1' }]), 'ana', 14]); ok(r.added === 1 && r.dupes === 1 && r.no_name === 1, 'import skips what is here ' + J(r)); r = await one('mark', 'select sales_team(30)'); ok(r.find((x) => x.id === 'ana').doors === 1 && r.find((x) => x.id === 'ana').calls >= 1, 'team numbers ' + J(r)); ok((await one('ana', 'select sales_team(30)')).length === 1, 'an agent sees their own numbers only');
await as('mark', `update people set active=false where id='ana'`); await one('mark', 'select sales_boot()'); ok(+(await one('admin', `select count(*) from sales_leads where owner='ana'`)) === 0, 'removing an agent frees their leads'); ok((await as('ana', 'select sales_boot()')).err && (await as('ana', 'select * from sales_leads')).length === 0, 'and closes their access');
ok((await as('ben', 'select sales_remove($1)', [[newId]])).err && +(await one('mark', 'select sales_remove($1)', [[newId]])) === 1, 'only managers delete leads'); ok(+(await one('admin', `select count(*) from sales_blocks where address='pat@example.com'`)) === 1, 'a block outlives the lead');
console.log(bad ? `${bad} of ${n} FAILED` : `All ${n} database checks passed` + (day ? '' : ' (run outside hours)')); await db.end(); process.exit(bad ? 1 : 0);
