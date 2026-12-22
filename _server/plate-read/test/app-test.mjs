// node _server/plate-read/test/app-test.mjs   Runs equip-review.js with stand-ins for the app (no browser, no network).
import fs from "node:fs"; import vm from "node:vm"; import path from "node:path"; import url from "node:url";
const root = path.resolve(path.dirname(url.fileURLToPath(import.meta.url)), "../../..");
const src = fs.readFileSync(path.join(root, "equip-review.js"), "utf8");
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("FAIL", m); } };
const F = (k, v, photo = 1, shows = "unit_plate", unsure = false) => ({ k, v, photo, shows, unsure });
const tick = () => new Promise((r) => setTimeout(r, 0));

function app({ ai, read, specs, tessText = "", unit: u0 }) {
  const unit = u0 || { id: "u1", tag: "RTU-1", make: "", model: "OLD123", serial: "", size: "", ref: "", belt: "", specs: { mca: "30" }, plate: "p1.jpg", photo: "w.jpg", more: [{ src: "m.jpg", k: "plate" }] };
  const g = { calls: { read: [], specs: [], tess: 0 }, saved: 0, toasts: [], unit };
  const ctx = {
    window: {}, navigator: { onLine: true }, ui: {}, console, URL,
    TOPK: ["size", "belt", "filters", "ref", "make", "model", "serial", "installed", "warranty", "where"],
    SV_MK: ["tag", "type", "where", "make", "model", "serial", "size", "ref", "filters"],
    plTarget: () => unit, U: () => unit, viewing: () => false, isBlurry: () => false,
    phAll: (o) => { const a = []; if (o.photo) a.push({ src: o.photo, pl: false }); if (o.plate) a.push({ src: o.plate, pl: true }); (o.more || []).forEach((m) => a.push({ src: m.src, pl: m.k === "plate" })); return a; },
    plcSync() {}, render() {}, save() { g.saved++; }, toast: (t) => g.toasts.push(t), esc: (x) => String(x), th: (x) => x, B: (a, l, c, v) => `[${a}:${l}:${v}]`,
    plSim: () => 1, plPrep: async () => ({}), parsePlate: (t) => ({ model: t ? "TESS999" : "" }),
    loadTess: async () => ({ recognize: async () => { g.calls.tess++; return { data: { text: tessText } }; } }),
    paiCheck: async () => ai, paiRead: async (s, skip) => { g.calls.read.push({ s, skip: [...skip] }); return read; }, paiSpecs: async (make, model) => { g.calls.specs.push({ make, model }); return specs || { specs: [] }; },
  };
  vm.createContext(ctx); vm.runInContext(src, ctx); g.ctx = ctx; g.EQR = ctx.window.EQR; g.st = () => ctx.ui.plate; return g;
}
const AI = { ready: true, on: true, look: true };

// 1. All photos in one read, nameplate photos first; installed motor vs unit plate; lookup fills blanks only
let g = app({ ai: AI,
  read: { photos: [{ n: 1, shows: "unit_plate" }, { n: 2, shows: "blower_motor_plate" }, { n: 3, shows: "whole_unit" }],
    fields: [F("make", "Carrier"), F("model", "48TC"), F("serial", "12X", 1, "unit_plate", true), F("tons", "5"), F("fla", "4.9"), F("fla", "6.0", 2, "blower_motor_plate"), F("bmHp", "1.5", 2, "blower_motor_plate")],
    need: [{ photo: "belt_and_pulleys", why: "The belt size isn't on any photo." }] },
  specs: { specs: [{ k: "mca", v: "28", url: "https://carrier.com/s.pdf", host: "carrier.com", match: "exact" }, { k: "mocp", v: "40", url: "https://carrier.com/s.pdf", host: "carrier.com", match: "exact" }, { k: "bmHp", v: "2", url: "https://carrier.com/s.pdf", host: "carrier.com", match: "exact" }, { k: "fla", v: "4.9", url: "https://carrier.com/s.pdf", host: "carrier.com", match: "exact" }] } });
await g.EQR.read("u1"); await tick();
let p = g.st().prop;
ok(g.calls.read.length === 1 && g.calls.read[0].s.join() === "p1.jpg,m.jpg,w.jpg", "one read, nameplate photos first, then the others");
ok(g.calls.tess === 0, "phone reader not used");
ok(p.model.val === "48TC" && p.model.was === "OLD123", "model proposed with what is there now");
ok(p.size.val === "5 ton", "size made from tons");
ok(p.fla.val === "6.0" && p.fla.maker.v === "4.9", "motor plate is installed, unit plate kept as maker's spec");
ok(p.serial.unsure === true, "hard-to-read serial flagged");
ok(g.st().need.length === 1 && g.st().need[0].photo === "belt_and_pulleys", "asks for the belt photo");
ok(g.calls.specs[0].model === "48TC" && g.calls.specs[0].make === "Carrier", "lookup for the model just read");
ok(p.mocp && p.mocp.kind === "look" && p.mocp.look.from === "carrier.com", "blank field filled from lookup, with its source");
ok(p.mca && p.mca.kind === "mk" && p.mca.was === "30", "typed value kept; maker's value offered beside it");
ok(p.bmHp.kind === "photo" && p.bmHp.val === "1.5" && p.bmHp.maker.v === "2", "plate wins over lookup; lookup shown as maker's spec");
ok(p.fla.maker.v === "4.9" && !p.fla.agrees, "unit plate maker value not replaced by lookup");
ok(g.unit.model === "OLD123" && g.saved === 0, "nothing saved before Use");
const html = g.EQR.panel("u1", g.unit);
ok(/Photo 2: Blower motor plate/.test(html) && /Photos that would help/.test(html) && /href="https:\/\/carrier.com\/s.pdf"/.test(html), "panel shows photo kinds, asks and sources");
ok(/data-umore="u1\|pic"/.test(html), "belt photo goes in as a unit photo");

g.EQR.use("u1|fla");
ok(g.unit.specs.fla === "6.0" && g.unit.maker.fla.v === "4.9", "Use saves installed and keeps the maker's");
g.EQR.use("u1|mca");
ok(g.unit.specs.mca === "30" && g.unit.maker.mca.v === "28", "Save it keeps the typed value, saves the maker's");
g.EQR.useAll("u1");
ok(g.unit.size === "5 ton" && g.unit.specs.mocp === "40" && g.unit.make === "Carrier", "Use plain lines fills blanks");
ok(g.unit.serial === "" && g.unit.model === "OLD123" && g.st().prop.serial && g.st().prop.model, "hard-to-read and changed lines left for one by one");
ok(g.unit.maker.mocp.v === "40", "looked-up value also kept as maker's spec");
g.EQR.skip("u1|belt_and_pulleys");
ok(!g.st().need.length && g.ctx.ui.plSkip.u1.includes("belt_and_pulleys"), "skip removes the ask");
g.EQR.read("u1"); await tick(); await tick();
ok(g.calls.read[1].skip.includes("belt_and_pulleys"), "skipped photos sent on the next read");

// 2. AI not set up: phone reader with nameplate photos only
g = app({ ai: { ready: false, on: true }, tessText: "x" });
await g.EQR.read("u1");
ok(g.calls.read.length === 0 && g.calls.tess > 0 && g.st().prop.model.val === "TESS999", "not set up: phone reader as before");
// 3. switched off
g = app({ ai: { ready: true, on: false }, tessText: "x" });
await g.EQR.read("u1");
ok(g.calls.read.length === 0 && g.calls.tess > 0, "off: phone reader only");
// 4. at the monthly limit: falls back and says why
g = app({ ai: AI, read: { error: "cap" }, tessText: "x" });
await g.EQR.read("u1");
ok(g.calls.tess > 0 && /limit/.test(g.st().msg), "cap: phone reads, message says why");
// 5. offline
g = app({ ai: AI, read: { fields: [] }, tessText: "x" });
g.ctx.navigator.onLine = false;
await g.EQR.read("u1");
ok(g.calls.read.length === 0, "offline: AI not asked");
// 6. moved to another unit while reading
g = app({ ai: AI, read: { fields: [F("model", "NEW")] } });
g.ctx.paiRead = async () => { g.ctx.plTarget = () => ({ id: "u2" }); return { fields: [F("model", "NEW")] }; };
await g.EQR.read("u1");
ok(!g.st() && g.unit.model === "OLD123", "moved away: nothing proposed or changed");
// 7. lookup switched off on the server
g = app({ ai: { ...AI, look: false }, read: { fields: [F("model", "48TCDA08")] } });
await g.EQR.read("u1"); await tick();
ok(g.calls.specs.length === 0 && !g.st().looking, "lookup off: no lookup");
// 8. lookup finds nothing for that exact model
g = app({ ai: AI, read: { fields: [F("model", "48TCDA08")] }, specs: { specs: [], found: false } });
await g.EQR.read("u1"); await tick();
ok(/No maker/.test(g.st().lookMsg), "nothing found: says so, fills nothing");
// 9. survey draft: only its own boxes, no maker's spec
const draft = { make: "", model: "", serial: "", size: "", ref: "", filters: "", plate: "d.jpg" };
g = app({ ai: AI, unit: draft, read: { fields: [F("model", "ZZ1234"), F("mca", "20"), F("fla", "3", 2, "blower_motor_plate")] }, specs: { specs: [{ k: "mocp", v: "30", url: "https://x.com/a", host: "x.com", match: "exact" }] } });
g.ctx.plTarget = () => draft;
await g.EQR.read("sv"); await tick();
ok(g.st().prop.model && !g.st().prop.mca && !g.st().prop.fla && !g.st().prop.mocp, "survey: only make, model, serial, size, refrigerant, filters");
// 10. a link that isn't https isn't shown as a link
g = app({ ai: AI, read: { fields: [F("model", "48TCDA08")] }, specs: { specs: [{ k: "mocp", v: "40", url: "javascript:alert(1)", host: "x", match: "exact" }] } });
await g.EQR.read("u1"); await tick();
ok(!/javascript:/.test(g.EQR.panel("u1", g.unit)), "no unsafe link");

console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
