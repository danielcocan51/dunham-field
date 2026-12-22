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
    phAll: (o) => { const a = []; if (o.photo) a.push({ src: o.photo, pl: false, cap: o.photoCap }); if (o.plate) a.push({ src: o.plate, pl: true, cap: o.plateCap }); (o.more || []).forEach((m) => a.push({ src: m.src, pl: m.k === "plate", cap: m.cap })); return a; },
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
ok(p.model.val === "48TC" && p.model.was === "OLD123" && p.model.kind === "mk" && p.model.plate, "a model already on the unit is kept; the photo's is offered beside it");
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
g.EQR.use("u1|model");
ok(g.unit.model === "OLD123" && g.unit.maker.model.v === "48TC", "Save it on a different model keeps the unit's and saves the photo's beside it");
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


// 11. New unit: every photo at once, sorted, captioned and read in one pass; flags another unit and a serial already on site
{
  const draft = { loc: "L1", make: "", model: "", serial: "", size: "", ref: "", filters: "", photo: "a.jpg", more: [{ src: "b.jpg", k: "pic", cap: "" }, { src: "c.jpg", k: "pic", cap: "My note" }, { src: "d.jpg", k: "pic", cap: "" }] };
  g = app({ ai: AI, unit: draft,
    read: { photos: [{ n: 1, shows: "unit_plate" }, { n: 2, shows: "whole_unit" }, { n: 3, shows: "blower_motor_plate", other: true }, { n: 4, shows: "belt_and_pulleys" }],
      fields: [F("model", "50XC036"), F("serial", "4419X55"), F("bmHp", "1", 3, "blower_motor_plate")], need: [] },
    specs: { specs: [] } });
  g.ctx.plTarget = () => draft;
  let kept = 0; g.ctx.svKeep = () => kept++;
  g.ctx.S = { units: [{ id: "x9", loc: "L1", tag: "RTU-4", serial: "4419-X55" }] };
  await g.EQR.sort("sv"); await tick();
  ok(g.calls.read.length === 1 && g.calls.read[0].s.join() === "a.jpg,b.jpg,c.jpg,d.jpg", "one read for all four photos");
  ok(draft.plate === "a.jpg" && draft.plateCap === "Unit nameplate", "unit plate becomes the nameplate photo, captioned");
  ok(draft.photo === "b.jpg" && draft.photoCap === "Whole unit", "whole-unit photo becomes the main photo");
  const c = draft.more.find((m) => m.src === "c.jpg"), dd = draft.more.find((m) => m.src === "d.jpg");
  ok(c.k === "plate" && c.cap === "My note", "motor plate goes with nameplate photos, the tech's own caption kept");
  ok(dd.k === "pic" && dd.cap === "Belt and pulleys", "belt photo stays a unit photo, captioned");
  ok(kept === 1, "draft kept on the phone after sorting");
  ok(g.st().prop.model.val === "50XC036" && g.st().sorted.n === 4, "fields read in the same pass");
  ok(g.st().other.length === 1 && g.st().dup && g.st().dup.tag === "RTU-4", "flags a photo of another unit and a serial already on the site");
  const h = g.EQR.panel("sv", draft);
  ok(/Sorted 4 photos/.test(h) && /another unit/.test(h) && /already on RTU-4/.test(h), "review shows the sort and the warnings");
  ok(!/survey/i.test("") && !g.saved, "nothing saved to the unit list until the survey is saved");
}
// 12. Sort with the AI off: nothing moves, the tech is told to sort by hand
{
  const draft = { loc: "L1", photo: "a.jpg", more: [{ src: "b.jpg", k: "pic" }] };
  g = app({ ai: { ready: false, on: true }, unit: draft });
  g.ctx.plTarget = () => draft;
  await g.EQR.sort("sv");
  ok(g.calls.read.length === 0 && draft.photo === "a.jpg" && /by hand/.test(g.toasts.join()), "AI off: nothing moves, sort by hand");
}
// 13. More than 8 photos: read in batches, photo numbers kept straight
{
  const more = Array.from({ length: 10 }, (_, i) => ({ src: "p" + i + ".jpg", k: "pic", cap: "" }));
  const draft = { loc: "L1", more };
  g = app({ ai: AI, unit: draft, specs: { specs: [] } });
  g.ctx.plTarget = () => draft; g.ctx.svKeep = () => {}; g.ctx.S = { units: [] };
  let n = 0;
  g.ctx.paiRead = async (s) => { n++; return n === 1 ? { photos: [{ n: 1, shows: "whole_unit" }], fields: [], need: [] } : { photos: [{ n: 2, shows: "unit_plate" }], fields: [F("model", "ZX99887", 2)], need: [] }; };
  await g.EQR.sort("sv"); await tick();
  ok(n === 2 && draft.plate === "p9.jpg" && draft.photo === "p0.jpg", "two batches; photo 2 of the second batch is photo 10");
  ok(g.st().prop.model.src === "p9.jpg", "the line points at the right photo");
}

// Daniel, Dec 22: units get modified, so what a unit has is kept; refrigerant and charge are never replaced or looked up
{
  const unit = { id: "u9", tag: "RTU-9", make: "Carrier", model: "M1000", serial: "S1", size: "", ref: "R-22", belt: "", specs: { charge: "10 lb" }, plate: "p.jpg" };
  const g = app({ ai: AI, unit,
    read: { photos: [{ n: 1, shows: "unit_plate" }], fields: [F("ref", "R-410A"), F("charge", "7 lb"), F("tons", "5"), F("model", "M1000")], need: [] },
    specs: { specs: [{ k: "ref", v: "R-454B", url: "https://x.com/a", host: "x.com", match: "exact" }, { k: "charge", v: "9 lb", url: "https://x.com/a", host: "x.com", match: "exact" }, { k: "mca", v: "20", url: "https://x.com/a", host: "x.com", match: "exact" }] } });
  await g.EQR.read("u9"); await tick();
  const p = g.st().prop;
  ok(p.ref && p.ref.note && p.charge && p.charge.note, "a different refrigerant or charge is a note only");
  const html = g.EQR.panel("u9", g.unit);
  ok(!/eqrUse:[^\]]*:u9\|ref/.test(html) && /eqrKeep:OK:u9\|ref/.test(html), "no Use or Save on refrigerant, only OK");
  g.EQR.use("u9|ref"); g.EQR.useAll("u9"); g.EQR.keep("u9|ref"); g.EQR.keep("u9|charge");
  ok(g.unit.ref === "R-22" && g.unit.specs.charge === "10 lb" && !(g.unit.maker || {}).ref, "refrigerant and charge stay as they were");
  ok(g.unit.specs.mca === "20" && g.unit.size === "5 ton", "other blanks still fill from the photo and the lookup");
  const u2 = { id: "u8", tag: "RTU-8", make: "", model: "M2000", serial: "", size: "", ref: "", belt: "", specs: {}, plate: "p.jpg" };
  const g2 = app({ ai: AI, unit: u2, read: { photos: [{ n: 1, shows: "unit_plate" }], fields: [F("model", "M2000")], need: [] },
    specs: { specs: [{ k: "ref", v: "R-410A", url: "https://x.com/a", host: "x.com", match: "exact" }, { k: "charge", v: "9 lb", url: "https://x.com/a", host: "x.com", match: "exact" }] } });
  await g2.EQR.read("u8"); await tick();
  ok(!g2.st().prop.ref && !g2.st().prop.charge, "a blank refrigerant or charge is never filled from the lookup");
  const u3 = { id: "u7", tag: "RTU-7", make: "", model: "M3", serial: "", size: "", ref: "", belt: "", specs: {}, plate: "p.jpg" };
  const g3 = app({ ai: AI, unit: u3, read: { photos: [{ n: 1, shows: "unit_plate" }], fields: [F("model", "M3"), F("ref", "R-410A")], need: [] } });
  await g3.EQR.read("u7"); await tick();
  ok(g3.st().prop.ref.kind === "photo" && g3.unit.ref === "", "a blank refrigerant from the plate waits for the tech");
  g3.EQR.useAll("u7");
  ok(g3.unit.ref === "R-410A", "the tech's Use fills a blank refrigerant");
}
// An exhaust fan: the type goes with the read and the lookup, and its motor is called the fan motor
{
  const unit = { id: "u6", tag: "EF-1", type: "Exhaust fan", make: "", model: "", serial: "", size: "", ref: "", belt: "", specs: {}, plate: "p.jpg" };
  let kinds = [];
  const g = app({ ai: AI, unit, read: { photos: [{ n: 1, shows: "blower_motor_plate" }], fields: [F("model", "165ACRUH", 1, "blower_motor_plate"), F("bmHp", "1/2", 1, "blower_motor_plate")], need: [{ photo: "blower_motor_plate", why: "x" }] } });
  const r0 = g.ctx.paiRead, s0 = g.ctx.paiSpecs;
  g.ctx.paiRead = async (s, sk, k) => { kinds.push(k); return r0(s, sk); };
  g.ctx.paiSpecs = async (mk, mo, k) => { kinds.push(k); return s0(mk, mo); };
  await g.EQR.read("u6"); await tick();
  ok(kinds.join() === "Exhaust fan,Exhaust fan", "the unit's type goes with the read and the lookup");
  const html = g.EQR.panel("u6", g.unit);
  ok(/Fan motor HP/.test(html) && /fan motor\u2019s nameplate|fan motor’s nameplate/.test(html), "a fan's motor is called the fan motor");
}
// The same value written another way is no change: 24.9 and 24.9A, 1/5 and 1/5Hp, 3.96 lb and 1.8kg (3.96LBS), Cook and Loren Cook Company
{
  const unit = { id: "u5", tag: "MS-1", type: "Mini split", make: "Loren Cook Company", model: "M5", serial: "", size: "", ref: "", belt: "", specs: { mca: "24.9", cfmHp: "1/5", charge: "3.96 lb" }, plate: "p.jpg" };
  const g = app({ ai: AI, unit, read: { photos: [{ n: 1, shows: "unit_plate" }], fields: [F("make", "COOK"), F("model", "M5"), F("mca", "24.9A"), F("cfmHp", "1/5Hp"), F("charge", "1.8kg(63.49oz) (3.96LBS)"), F("mocp", "25.0A")], need: [] } });
  await g.EQR.read("u5"); await tick();
  const pr = g.st().prop;
  ok(!pr.make && !pr.mca && !pr.cfmHp && !pr.charge && pr.mocp && pr.mocp.kind === "photo", "a value written another way shows no line; a blank still fills");
}
console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
