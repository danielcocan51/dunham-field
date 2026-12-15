// node _server/plate-read/test/app-test.mjs   Runs equip-review.js with stand-ins for the app (no browser, no network).
import fs from "node:fs"; import vm from "node:vm"; import path from "node:path"; import url from "node:url";
const root = path.resolve(path.dirname(url.fileURLToPath(import.meta.url)), "../../..");
const src = fs.readFileSync(path.join(root, "equip-review.js"), "utf8");
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("FAIL", m); } };

function app({ ai, aiAnswer, tessText = "" }) {
  const unit = { id: "u1", tag: "RTU-1", make: "", model: "OLD123", serial: "", size: "", ref: "", photos: [{ src: "p1.jpg", pl: 1 }] };
  const g = { calls: { pai: 0, tess: 0 }, saved: 0, toasts: [], unit };
  const ctx = {
    window: {}, navigator: { onLine: true }, ui: {}, console,
    plTarget: () => unit, U: () => unit, viewing: () => false, phAll: (o) => o.photos, isBlurry: () => false,
    plcSync() {}, render() {}, save() { g.saved++; }, toast: (t) => g.toasts.push(t), esc: (x) => x, th: (x) => x, B: () => "",
    plSim: () => 1, plPrep: async () => ({}), parsePlate: (t) => ({ model: t ? "TESS999" : "" }),
    loadTess: async () => ({ recognize: async () => { g.calls.tess++; return { data: { text: tessText } }; } }),
    paiCheck: async () => ai, paiRead: async () => { g.calls.pai++; return aiAnswer; },
  };
  vm.createContext(ctx); vm.runInContext(src, ctx); g.ctx = ctx; g.EQR = ctx.window.EQR; return g;
}

// 1. AI on and ready: AI answer proposed, phone reader not used, nothing saved until Use
let g = app({ ai: { ready: true, on: true }, aiAnswer: { fields: { make: "Carrier", model: "48TC", serial: "12X", size: "5", ref: "R-410A", unsure: ["serial"] } } });
await g.EQR.read("u1");
let p = g.ctx.ui.plate.prop;
ok(g.calls.pai === 1 && g.calls.tess === 0, "AI used, phone not");
ok(p.model.val === "48TC" && p.model.was === "OLD123", "model proposed with what is there now");
ok(p.size.val === "5 ton" && p.ref.val === "R-410A", "size and refrigerant proposed");
ok(p.serial.unsure === true, "hard-to-read serial flagged");
ok(g.unit.model === "OLD123" && g.saved === 0, "nothing saved before Use");
g.EQR.use("u1|model");
ok(g.unit.model === "48TC" && g.saved === 1, "Use saves that one field");
g.EQR.keep("u1|serial");
ok(g.unit.serial === "", "Skip leaves it blank");

// 2. AI not set up: phone reader as today
g = app({ ai: { ready: false, on: true }, aiAnswer: null, tessText: "x" });
await g.EQR.read("u1");
ok(g.calls.pai === 0 && g.calls.tess > 0, "not set up: phone reader only");
ok(g.ctx.ui.plate.prop.model.val === "TESS999", "phone result proposed");

// 3. AI switched off
g = app({ ai: { ready: true, on: false }, tessText: "x" });
await g.EQR.read("u1");
ok(g.calls.pai === 0 && g.calls.tess > 0, "off: phone reader only");

// 4. AI at the monthly limit: falls back and says why
g = app({ ai: { ready: true, on: true }, aiAnswer: { error: "cap" }, tessText: "x" });
await g.EQR.read("u1");
ok(g.calls.pai === 1 && g.calls.tess > 0, "cap: falls back to phone");
ok(/limit/.test(g.ctx.ui.plate.msg), "cap: message says the limit was reached");

// 5. Offline: AI not asked
g = app({ ai: { ready: true, on: true }, aiAnswer: { fields: { model: "A" } }, tessText: "x" });
g.ctx.navigator.onLine = false;
await g.EQR.read("u1");
ok(g.calls.pai === 0, "offline: AI not asked");

// 6. Moved to another unit while the AI was reading: reply dropped
g = app({ ai: { ready: true, on: true }, aiAnswer: { fields: { model: "NEW" } } });
const other = { id: "u2", photos: [] };
g.ctx.paiRead = async () => { g.ctx.plTarget = () => other; return { fields: { model: "NEW" } }; };
await g.EQR.read("u1");
ok(!g.ctx.ui.plate && g.unit.model === "OLD123", "moved away: nothing proposed or changed");

console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
