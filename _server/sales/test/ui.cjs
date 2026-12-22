// Opens the real app in a browser against the practice database (never the live one), signed in as any sample person.
// Needs: a database built from base.sql + migration.sql + ui-seed.sql, Playwright and a Chromium. Paths can be set by environment.
const { createRequire } = require('module'), fs = require('fs'), path = require('path');
const { chromium } = require(process.env.PLAYWRIGHT || '/opt/node-tools/node_modules/playwright');
const pg = createRequire(process.env.PGLIB || '/home/claude/tools/')('pg');
const ROOT = path.resolve(__dirname, '../../..'), URL_ = process.env.DB || 'postgres://postgres@localhost/ui?host=/tmp&port=5544';
pg.types.setTypeParser(1700, Number); pg.types.setTypeParser(20, Number); pg.types.setTypeParser(1082, (v) => v); pg.types.setTypeParser(1184, (v) => v.replace(' ', 'T').replace(/([+-]\d\d)$/, '$1:00'));
const uid = (n) => '00000000-0000-0000-0000-0000000000' + String(n).padStart(2, '0');
const U = { mark: 1, daniel: 2, ana: 3, ben: 4, david: 5, cust: 6 };
const db = new pg.Pool({ connectionString: URL_, max: 6 });
async function as(user, f) { const c = await db.connect(); try { await c.query('begin'); await c.query('set local role authenticated'); await c.query(`select set_config('request.jwt.claim.sub',$1,true)`, [uid(U[user])]); const r = await f(c); await c.query('commit'); return r; } catch (e) { await c.query('rollback'); throw e; } finally { c.release(); } }
const q = (s) => '"' + String(s).replace(/"/g, '') + '"';
const val = (v) => (v !== null && typeof v === 'object' && !Array.isArray(v) ? JSON.stringify(v) : v);
async function run(user, o) {
  try {
    if (o.rpc) return await as(user, async (c) => {
      const t = await c.query(`select a.name, format_type(a.t,null) ty from pg_proc p, unnest(p.proargnames, p.proargtypes::oid[]) a(name,t) where p.proname=$1 and p.pronamespace='public'::regnamespace`, [o.rpc]).catch(() => ({ rows: [] }));
      const ty = Object.fromEntries(t.rows.map((r) => [r.name, r.ty])), ks = Object.keys(o.args || {}).filter((k) => o.args[k] !== undefined);
      const r = await c.query(`select public.${q(o.rpc)}(${ks.map((k, i) => `${q(k)}=>$${i + 1}::${ty[k] || 'text'}`).join(',')}) v`, ks.map((k) => (ty[k] === 'jsonb' ? JSON.stringify(o.args[k]) : o.args[k])));
      return { data: r.rows[0] && r.fields[0].dataTypeID !== 2278 ? r.rows[0].v : null, error: null };
    });
    const known = /^(people|locs|sales_leads)$/.test(o.table); if (!known) return { data: o.one ? null : [], error: null };
    return await as(user, async (c) => {
      const a = []; const p = (v) => (a.push(val(v)), '$' + a.length); let sql;
      const w = o.where.length ? ' where ' + o.where.map(([k, op, v]) => (op === 'in' ? `${q(k)} = any(${p(v)})` : v === null ? `${q(k)} is null` : `${q(k)} ${op} ${p(v)}`)).join(' and ') : '';
      if (o.op === 'insert') { const r = Array.isArray(o.row) ? o.row[0] : o.row, k = Object.keys(r); sql = `insert into public.${q(o.table)}(${k.map(q)}) values(${k.map((x) => p(r[x]))})`; }
      else if (o.op === 'update') { a.length = 0; const k = Object.keys(o.row), set = k.map((x) => `${q(x)}=${p(o.row[x])}`); const w2 = o.where.map(([k2, op, v]) => `${q(k2)} ${op} ${p(v)}`).join(' and '); sql = `update public.${q(o.table)} set ${set} where ${w2}`; }
      else sql = `select * from public.${q(o.table)}${w}${o.order ? ` order by ${q(o.order)}` : ''}${o.range ? ` limit ${o.range[1] - o.range[0] + 1} offset ${o.range[0]}` : ''}`;
      if (o.op && o.select) sql += ' returning *';
      const r = await c.query(sql, a); return { data: o.one ? r.rows[0] || null : r.rows, error: null };
    });
  } catch (e) { return { data: null, error: { message: e.message, code: e.code } }; }
}
const CLIENT = `(()=>{const S={access_token:'t',user:{id:window.__uid,email:'x@example.com',user_metadata:{}}};
 const slow=()=>sessionStorage.getItem('__slow');
 const from=t=>{const o={table:t,where:[]},q={select(){o.select=1;return q},insert(r){o.op='insert';o.row=r;return q},upsert(r){o.op='upsert';o.row=r;return q},update(r){o.op='update';o.row=r;return q},delete(){o.op='delete';return q},
  eq(k,v){o.where.push([k,'=',v]);return q},neq(k,v){o.where.push([k,'<>',v]);return q},gt(k,v){o.where.push([k,'>',v]);return q},gte(k,v){o.where.push([k,'>=',v]);return q},lt(k,v){o.where.push([k,'<',v]);return q},in(k,v){o.where.push([k,'in',v]);return q},is(){return q},not(){return q},or(){return q},order(k){o.order=k;return q},limit(n){o.range=[0,n-1];return q},range(a,b){o.range=[a,b];return q},
  maybeSingle(){o.one=1;return q},single(){o.one=1;return q},abortSignal(){return q},then(a,b){return (slow()?Promise.reject(new Error('no signal')):window.__db(o)).then(a,b)}};return q};
 window.supabase={createClient:()=>({auth:{onAuthStateChange(f){setTimeout(()=>f('INITIAL_SESSION',S),0);return {data:{subscription:{unsubscribe(){}}}}},getSession:async()=>({data:{session:S}}),getUser:async()=>({data:{user:S.user}}),updateUser:async()=>({data:{},error:null}),signOut:async()=>({})},from,rpc:(f,a)=>window.__db({rpc:f,args:a||{}}),channel(){const c={on(){return c},subscribe(){return c},send(){},track(){}};return c},removeChannel(){},storage:{from:()=>({})}})}})()`;
async function launch() { return chromium.launch({ executablePath: process.env.CHROMIUM || '/tmp/chromium', args: ['--no-sandbox', '--disable-gpu', '--single-process', '--no-zygote'] }); }
// opts: w, h, dark, square, sales (start in Sales), status (what the server function says is connected)
async function open(br, user, o = {}) {
  const ctx = await br.newContext({ viewport: { width: o.w || 390, height: o.h || 844 }, colorScheme: o.dark ? 'dark' : 'light', hasTouch: (o.w || 390) < 900, acceptDownloads: true, timezoneId: 'America/Los_Angeles' });
  const pg_ = await ctx.newPage(), errs = [], sent = [], dialogs = []; let busy = 0, last = 0;
  const quiet = async (t) => { const t0 = Date.now(); await pg_.waitForTimeout(120); while (Date.now() - t0 < 8000 && (busy || Date.now() - last < 90)) await pg_.waitForTimeout(40); await pg_.waitForTimeout(60); };
  pg_.on('pageerror', (e) => errs.push(e.message + ' ' + String(e.stack || '').split('\n')[1])); pg_.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text()); }); pg_.on('dialog', (d) => { dialogs.push(d.message()); d.accept().catch(() => {}); });
  await pg_.exposeFunction('__db', async (x) => { busy++; try { return await run(user, x); } finally { busy--; last = Date.now(); } }); await pg_.addInitScript(([u, sq, sales]) => { window.__uid = u; try { Object.defineProperty(navigator, 'serviceWorker', { value: { register: async () => ({}), addEventListener() {}, ready: new Promise(() => {}) } }); if (!sessionStorage.getItem('__start')) { sessionStorage.setItem('__start', '1'); if (sales) localStorage.setItem('dunham-mode', 'sales'); else localStorage.removeItem('dunham-mode'); }  if (sq) localStorage.setItem('dunham-look', 'square'); } catch (e) {} }, [uid(U[user]), !!o.square, o.sales !== false]);
  await pg_.route('**/*', (r) => {
    const rq = r.request(), u = new URL(rq.url()), js = (b, s = 200) => r.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(b) });
    if (u.hostname === 'field.dunhamhvac.com') { const f = path.join(ROOT, u.pathname === '/' ? 'index.html' : u.pathname); if (fs.existsSync(f) && fs.statSync(f).isFile()) return r.fulfill({ body: fs.readFileSync(f), contentType: { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' }[path.extname(f)] || 'application/octet-stream' }); return r.fulfill({ status: 404, body: '' }); }
    if (/functions\/v1\/sales\/status/.test(u.href)) return js(o.status || { text: false, call: false, email: false, ai: false, timer: false });
    if (/functions\/v1\//.test(u.href)) { sent.push(u.pathname + ' ' + (rq.postData() || '')); return js({ ok: true }); }
    if (/nominatim/.test(u.href)) { sent.push('geo ' + u.search); const n = [...(u.searchParams.get('q') || '')].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 997, 7); return js(/nowhere/i.test(u.search) ? [] : [{ lat: String(33.85 + n / 14000), lon: String(-117.6 + n / 9000) }]); }
    if (/supabase-js/.test(u.href)) return r.fulfill({ contentType: 'text/javascript', body: CLIENT });
    if (/leaflet/.test(u.href) && process.env.LEAFLET) { const f = path.join(process.env.LEAFLET, path.basename(u.pathname).replace('.min', '')); if (fs.existsSync(f)) return r.fulfill({ body: fs.readFileSync(f), contentType: /css$/.test(f) ? 'text/css' : 'text/javascript' }); }
    if (/\.css/.test(u.pathname)) return r.fulfill({ contentType: 'text/css', body: '' }); if (/\.(png|jpg)/.test(u.pathname)) return r.fulfill({ status: 204, body: '' });
    return r.fulfill({ contentType: 'text/javascript', body: '' });
  });
  await pg_.goto('https://field.dunhamhvac.com/'); await pg_.waitForFunction(() => typeof S !== 'undefined' && S.me, null, { timeout: 12000 }).catch(() => {}); await pg_.waitForTimeout(o.wait || 900); await quiet(); await pg_.evaluate(() => { const b = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'OK' && /where you are/.test(b.closest('.card')?.innerText || '')); if (b) b.click(); });
  const tap = async (k, v, t = 350) => { const s = `#salesDesk [data-sale="${k}"]${v === undefined ? '' : `[data-key="${v}"]`}`; const e = pg_.locator(s).first(); await e.click({ timeout: 4000 }); await quiet(); };
  const text = () => pg_.evaluate(() => (document.querySelector('#salesDesk') || document.body).innerText);
  const wide = () => pg_.evaluate(() => { const W = document.documentElement.clientWidth, o = []; if (document.documentElement.scrollWidth > W + 1) o.push('page ' + document.documentElement.scrollWidth + '>' + W); document.querySelectorAll('#salesDesk *').forEach((e) => { if (e.closest('#slMap,.slscroll,.slwrap')) return; const r = e.getBoundingClientRect(); if (r.width && (r.right > W + 1 || r.left < -1)) o.push(e.tagName + '.' + e.className + ' ' + Math.round(r.right)); if (/^(BUTTON|A)$/.test(e.tagName) && e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).display !== 'inline') o.push('squeezed: ' + e.innerText.slice(0, 30)); }); return o.slice(0, 6); });
  return { page: pg_, ctx, errs, sent, dialogs, quiet, tap, text, wide, go: async (v, a) => { await pg_.evaluate(([v, a]) => { stack = [{ v: 'sales' }, ...(v === 'sales' ? [] : [{ v, a }])]; render(); }, [v, a]); await quiet(); }, shot: (n) => pg_.screenshot({ path: '/tmp/shots/' + n + '.png', fullPage: false }), full: (n) => pg_.screenshot({ path: '/tmp/shots/' + n + '.png', fullPage: true }) };
}
const sql = (t, a) => db.query(t, a).then((r) => r.rows);
module.exports = { launch, open, sql, as, uid, U, end: () => db.end() };
