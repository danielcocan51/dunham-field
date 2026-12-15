// node _server/plate-read/test/test.mjs   (made-up data, no network)
import { cfgOf, cost, worst, tidy, readPlate, monthStart, MODELS, SCHEMA, FIELDS } from "../logic.mjs";
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("FAIL", m); } };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), m + " got " + JSON.stringify(a));

// settings
eq(cfgOf(undefined), { on: false, cap: 5, second: true }, "off by default, $5 cap");
eq(cfgOf({ on: "yes" }).on, false, "only true turns it on");
eq(cfgOf({ on: true, cap: 12.345 }).cap, 12.35, "cap rounded to cents");
eq(cfgOf({ cap: -3 }).cap, 5, "bad cap falls back");
eq(cfgOf({ cap: 5000 }).cap, 100, "cap max $100");
eq(cfgOf({ second: false }).second, false, "stronger retry can be switched off");

// cost
ok(Math.abs(cost(MODELS.first, { input_tokens: 2000, output_tokens: 300 }) - 0.00035) < 1e-9, "haiku cost");
ok(Math.abs(cost(MODELS.second, { input_tokens: 2000, output_tokens: 300 }) - 0.007) < 1e-9, "sonnet cost");
eq(cost("nope", { input_tokens: 5 }), 0, "unknown model costs 0");
ok(worst(MODELS.first, 3) < 0.002, "worst haiku read under a fifth of a cent");
ok(/^\d{4}-\d{2}$/.test(monthStart(new Date("2026-12-01T05:00:00Z"))), "month format");
eq(monthStart(new Date("2027-01-01T05:00:00Z")), "2026-12", "month in Los Angeles time");

// schema
eq(SCHEMA.required.sort(), [...FIELDS, "readable", "unsure"].sort(), "schema requires every field");
ok(SCHEMA.additionalProperties === false, "schema closed");

// tidy
let f = tidy({ make: " Carrier ", model: "24abc636a003", serial: "1219e12345", tons: "", btu: "36,000", refrigerant: "r410a", voltage: "208/230", phase: "1", mfg_date: "", readable: true, unsure: ["serial", "btu"] });
eq([f.make, f.model, f.serial, f.size, f.ref, f.sizeFrom], ["Carrier", "24ABC636A003", "1219E12345", "3", "R-410A", "btu"], "tidy carrier");
eq(f.unsure, ["serial", "size"], "unsure mapped to app fields");
f = tidy({ model: "X", tons: "2.5 TON", refrigerant: "R-454B", readable: true });
eq([f.size, f.ref, f.sizeFrom], ["2.5", "R-454B", "tons"], "tons wins");
f = tidy({ model: "X", btu: "60000", refrigerant: "freon" });
eq([f.size, f.ref], ["5", ""], "bad refrigerant dropped");
f = tidy({ model: "X", btu: "100" });
eq(f.size, "", "silly btu ignored");
f = tidy({ readable: false, model: "ABC" });
eq(f.readable, false, "not readable stays not readable");
f = tidy({ model: "", serial: "", make: "", readable: true });
eq(f.readable, false, "empty answer is not readable");
f = tidy({ model: "AB\u0000C—D", serial: "x".repeat(200) });
eq([f.model, f.serial.length], ["AB C-D", 40], "control chars and long text cleaned");
f = tidy(null);
eq(f.readable, false, "null answer");

// readPlate
const photo = { media: "image/jpeg", data: "QUJD" };
function fakeDb(spent = 0, today = 0) {
  const rows = [];
  return { rows, async spentThisMonth() { return spent; }, async readsToday() { return today; }, async log(r) { rows.push(r); } };
}
const good = { make: "Trane", model: "4TTR4036L1000A", serial: "21351ABCDF", tons: "3", btu: "", refrigerant: "R-410A", voltage: "", phase: "", mfg_date: "", readable: true, unsure: [] };
const usage = { input_tokens: 1800, output_tokens: 250 };
const on = cfgOf({ on: true, cap: 5 });
let calls;
const caller = (answers) => { calls = []; return async (model) => { calls.push(model); const a = answers.shift(); if (a instanceof Error) throw a; return a; }; };

let r = await readPlate({ cfg: on, ready: false, photos: [photo], pid: "p1", db: fakeDb(), call: caller([]) });
eq(r.error, "not_set_up", "no key: not set up");
eq(calls.length, 0, "no key: no call");
r = await readPlate({ cfg: cfgOf({}), ready: true, photos: [photo], pid: "p1", db: fakeDb(), call: caller([]) });
eq(r.error, "off", "switched off");
eq(calls.length, 0, "off: no call");
r = await readPlate({ cfg: on, ready: true, photos: [], pid: "p1", db: fakeDb(), call: caller([]) });
eq(r.error, "no_photo", "no photo");
r = await readPlate({ cfg: on, ready: true, photos: [{ media: "text/html", data: "x" }], pid: "p1", db: fakeDb(), call: caller([]) });
eq(r.error, "bad_photo", "wrong type refused");
r = await readPlate({ cfg: on, ready: true, photos: [{ media: "image/jpeg", data: "x".repeat(3_000_000) }], pid: "p1", db: fakeDb(), call: caller([]) });
eq(r.error, "bad_photo", "huge photo refused");
r = await readPlate({ cfg: on, ready: true, photos: [photo], pid: "p1", db: fakeDb(0, 60), call: caller([]) });
eq(r.error, "too_many", "daily limit per person");
r = await readPlate({ cfg: on, ready: true, photos: [photo], pid: "p1", db: fakeDb(4.9999), call: caller([]) });
eq(r.error, "cap", "monthly cap reached");
eq(calls.length, 0, "cap: no call");

let d = fakeDb();
r = await readPlate({ cfg: on, ready: true, photos: [photo, photo, photo, photo], pid: "p1", db: d, call: caller([{ json: good, usage }]) });
ok(r.ok, "good read");
eq(r.fields.model, "4TTR4036L1000A", "good read model");
eq(r.fields.size, "3", "good read size");
eq([calls.length, calls[0], r.model], [1, MODELS.first, "quick"], "quick model only when complete");
eq(d.rows.length, 1, "one log row");
ok(d.rows[0].cost > 0 && d.rows[0].ok === true && d.rows[0].pid === "p1", "log row filled");

r = await readPlate({ cfg: on, ready: true, photos: [photo], pid: "p1", db: fakeDb(), call: caller([{ json: { ...good, serial: "" }, usage }, { json: good, usage }]) });
eq([calls, r.model, r.fields.serial], [[MODELS.first, MODELS.second], "strong", "21351ABCDF"], "missing serial: stronger model tried");
r = await readPlate({ cfg: on, ready: true, photos: [photo], pid: "p1", db: fakeDb(), call: caller([{ json: { ...good, unsure: ["model"] }, usage }, { json: { ...good, model: "", serial: "" }, usage }]) });
eq([calls.length, r.model, r.fields.model], [2, "quick", "4TTR4036L1000A"], "better first answer kept");
r = await readPlate({ cfg: cfgOf({ on: true, second: false }), ready: true, photos: [photo], pid: "p1", db: fakeDb(), call: caller([{ json: { ...good, serial: "" }, usage }]) });
eq([calls.length, r.ok], [1, true], "second off: one call");
r = await readPlate({ cfg: cfgOf({ on: true, cap: 0.01 }), ready: true, photos: [photo], pid: "p1", db: fakeDb(0.0085), call: caller([{ json: { ...good, serial: "" }, usage }]) });
eq(calls.length, 1, "no stronger try when it could pass the cap");
r = await readPlate({ cfg: on, ready: true, photos: [photo], pid: "p1", db: fakeDb(), call: caller([{ refused: true, usage }, { refused: true, usage }]) });
eq(r.error, "failed", "both refused");
d = fakeDb();
r = await readPlate({ cfg: on, ready: true, photos: [photo], pid: "p1", db: d, call: caller([new Error("busy"), { json: good, usage }]) });
eq([r.ok, r.model, d.rows.length, d.rows[0].why], [true, "strong", 2, "busy"], "error on first: second tried, both logged");
r = await readPlate({ cfg: on, ready: true, photos: [photo], pid: "p1", db: fakeDb(), call: caller([{ json: { readable: false }, usage }, { json: { readable: false }, usage }]) });
eq(r.error, "unreadable", "not a nameplate");
ok(r.cost > 0, "cost reported even when unreadable");

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
