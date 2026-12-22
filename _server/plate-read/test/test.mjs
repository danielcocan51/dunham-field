// node _server/plate-read/test/test.mjs   (made-up data, no network)
import { cfgOf, cost, costAll, worst, worstLookup, tidy, tidyValue, sizeOf, readPlate, lookupSpecs, cleanSpecs, modelMatch, hostOf, monthStart, MODELS, SCHEMA, LOOK_TOOL, LIMITS, READ_FIELDS, LOOK_FIELDS } from "../logic.mjs";
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("FAIL", m); } };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), m + " got " + JSON.stringify(a));

// settings
eq(cfgOf(undefined), { on: false, cap: 5, second: true, look: true, lookModel: "quick" }, "off by default, $5 cap, lookup quick");
eq(cfgOf({ on: "yes" }).on, false, "only true turns it on");
eq(cfgOf({ on: true, cap: 12.345 }).cap, 12.35, "cap rounded to cents");
eq(cfgOf({ cap: -3 }).cap, 5, "bad cap falls back");
eq(cfgOf({ cap: 5000 }).cap, 100, "cap max $100");
eq([cfgOf({ look: false }).look, cfgOf({ lookModel: "careful" }).lookModel, cfgOf({ lookModel: "x" }).lookModel], [false, "careful", "quick"], "lookup switches");

// cost
ok(Math.abs(cost(MODELS.first, { input_tokens: 2000, output_tokens: 300 }) - 0.00035) < 1e-9, "haiku cost");
ok(Math.abs(cost(MODELS.second, { input_tokens: 2000, output_tokens: 300 }) - 0.007) < 1e-9, "sonnet 5.6 cost");
ok(Math.abs(cost(MODELS.first, { input_tokens: 0, output_tokens: 0, server_tool_use: { web_search_requests: 3 } }) - 0.03) < 1e-9, "searches cost a cent each");
ok(Math.abs(costAll(MODELS.first, [{ input_tokens: 1e6 }, { output_tokens: 1e6 }]) - 0.6) < 1e-9, "costAll adds every request");
eq(cost("nope", { input_tokens: 5 }), 0, "unknown model costs 0");
ok(worst(MODELS.first, 8) < 0.006, "worst 8-photo haiku read under 0.6 cents");
ok(worstLookup(MODELS.first) < 0.07 && worstLookup(MODELS.second) < 0.5, "worst lookups bounded");
eq(monthStart(new Date("2027-01-01T05:00:00Z")), "2026-12", "month in Los Angeles time");

// schemas
eq(SCHEMA.required, ["photos", "fields", "need", "readable"], "read schema");
eq(SCHEMA.properties.photos.items.required, ["n", "shows", "other_unit"], "each photo says what it shows and if it is another unit");
ok(SCHEMA.additionalProperties === false && SCHEMA.properties.fields.items.additionalProperties === false, "read schema closed");
ok(LOOK_TOOL.strict === true && LOOK_TOOL.input_schema.properties.specs.items.properties.field.enum.length === LOOK_FIELDS.length, "lookup tool strict");
ok(!LOOK_FIELDS.includes("serial") && !LOOK_FIELDS.includes("mfg") && !LOOK_FIELDS.includes("make"), "never look up one-machine fields");

// values
eq(["R410a", "r 22", "freon"].map((v) => tidyValue("ref", v)), ["R-410A", "R-22", ""], "refrigerant");
eq(["208/230", "208-230V", "460 V", "12"].map((v) => tidyValue("volts", v)), ["208/230", "208/230", "460", ""], "volts");
eq(["3 PH", "1", "single"].map((v) => tidyValue("phase", v)), ["3", "1", ""], "phase");
eq([tidyValue("mfg", "2019-05"), tidyValue("mfg", "2019-13"), tidyValue("mfg", "May 2019")], ["2019-05", "", "2019-05"], "mfg month, also written as May 2019");
eq([tidyValue("mfg", "11/12/2001"), tidyValue("mfg", "09/2017"), tidyValue("mfg", "SEP 2017")], ["2001-11", "2017-09", "2017-09"], "plate date formats");
eq([tidyValue("tons", "2.5 TON"), tidyValue("btu", "36,000"), tidyValue("btu", "12")], ["2.5", "36000", ""], "tons and btu");
eq([tidyValue("model", "48tc\u2014d08"), tidyValue("compType", "scroll"), tidyValue("drive", "belt drive")], ["48TC-D08", "Scroll", ""], "codes and pick lists");
eq([sizeOf("5", ""), sizeOf("", "60000"), sizeOf("", "")], ["5 ton", "5 ton", ""], "size from tons or btu");
eq(tidyValue("belt", "AX48 <b>"), "AX48 b", "angle brackets dropped");

// tidy a read
let t = tidy({
  photos: [{ n: 1, shows: "unit_plate", other_unit: false }, { n: 2, shows: "blower_motor_plate", other_unit: true }, { n: 9, shows: "unit_plate" }, { n: 3, shows: "bogus" }],
  fields: [
    { field: "model", value: "48tcda08a2a5", photo: 1, unsure: false },
    { field: "serial", value: "1219g12345", photo: 1, unsure: true },
    { field: "fla", value: "4.9", photo: 1, unsure: false },
    { field: "fla", value: "6.0", photo: 2, unsure: false },
    { field: "fla", value: "6.0", photo: 2, unsure: false },
    { field: "bmHp", value: "1.5", photo: 2, unsure: false },
    { field: "secret", value: "x", photo: 1, unsure: false },
    { field: "ref", value: "nope", photo: 1, unsure: false },
  ],
  need: [{ photo: "belt_and_pulleys", why: "The belt size isn't on any photo." }, { photo: "belt_and_pulleys", why: "dup" }, { photo: "selfie", why: "x" }],
  readable: true,
}, 3);
eq(t.photos, [{ n: 1, shows: "unit_plate", other: false }, { n: 2, shows: "blower_motor_plate", other: true }], "photos kept only when valid, with the other-unit flag");
eq(t.fields.map((f) => f.k), ["model", "serial", "fla", "fla", "bmHp"], "fields kept, duplicates from one photo dropped, both FLA values kept");
eq(t.fields[3].shows, "blower_motor_plate", "each value knows its photo kind");
eq(t.fields[1].unsure, true, "unsure kept");
eq(t.need, [{ photo: "belt_and_pulleys", why: "The belt size isn't on any photo." }], "asks cleaned");
eq(t.readable, true, "readable");
eq(tidy({ readable: true, fields: [] }, 1).readable, false, "nothing read is not readable");
eq(tidy(null, 1).readable, false, "null answer");

// readPlate
const photo = { media: "image/jpeg", data: "QUJD" };
function fakeDb(spent = 0, today = 0) {
  const rows = [], cache = {};
  return { rows, cache, async spentThisMonth() { return spent; }, async countToday() { return today; }, async log(r) { rows.push(r); }, async cached(k) { return cache[k]; }, async store(k, r) { cache[k] = { ...r, created_at: new Date().toISOString() }; } };
}
const F = (field, value, photo = 1, unsure = false) => ({ field, value, photo, unsure });
const good = { photos: [{ n: 1, shows: "unit_plate" }], fields: [F("make", "Trane"), F("model", "4TTR4036L1000A"), F("serial", "21351ABCDF"), F("tons", "3")], need: [], readable: true };
const usage = { input_tokens: 1800, output_tokens: 250 };
const on = cfgOf({ on: true, cap: 5 });
let calls;
const caller = (answers) => { calls = []; return async (model, ph, skip) => { calls.push({ model, n: ph.length, skip }); const a = answers.shift(); if (a instanceof Error) throw a; return a; }; };

let r = await readPlate({ cfg: on, ready: false, photos: [photo], pid: "p1", db: fakeDb(), call: caller([]) });
eq([r.error, calls.length], ["not_set_up", 0], "no key: not set up, no call");
r = await readPlate({ cfg: cfgOf({}), ready: true, photos: [photo], pid: "p1", db: fakeDb(), call: caller([]) });
eq([r.error, calls.length], ["off", 0], "switched off");
r = await readPlate({ cfg: on, ready: true, photos: [], pid: "p1", db: fakeDb(), call: caller([]) });
eq(r.error, "no_photo", "no photo");
r = await readPlate({ cfg: on, ready: true, photos: [{ media: "text/html", data: "x" }], pid: "p1", db: fakeDb(), call: caller([]) });
eq(r.error, "bad_photo", "wrong type refused");
r = await readPlate({ cfg: on, ready: true, photos: [{ media: "image/jpeg", data: "x".repeat(3_000_000) }], pid: "p1", db: fakeDb(), call: caller([]) });
eq(r.error, "bad_photo", "huge photo refused");
r = await readPlate({ cfg: on, ready: true, photos: [photo], pid: "p1", db: fakeDb(0, LIMITS.readsPerDay), call: caller([]) });
eq(r.error, "too_many", "daily limit per person");
ok(LIMITS.readsPerDay >= 100, "daily limit leaves room for several reads per unit");
r = await readPlate({ cfg: on, ready: true, photos: [photo], pid: "p1", db: fakeDb(4.9999), call: caller([]) });
eq([r.error, calls.length], ["cap", 0], "monthly cap reached, no call");

let d = fakeDb();
r = await readPlate({ cfg: on, ready: true, photos: Array(10).fill(photo), skip: ["filter_rack", "selfie"], pid: "p1", db: d, call: caller([{ json: { ...good, need: [{ photo: "filter_rack", why: "x" }, { photo: "belt_and_pulleys", why: "Belt size" }] }, usage }]) });
ok(r.ok && r.fields.find((f) => f.k === "model").v === "4TTR4036L1000A", "good read");
eq([calls.length, calls[0].model, calls[0].n, calls[0].skip, r.model], [1, MODELS.first, 8, ["filter_rack"], "quick"], "one call with up to 8 photos and the skip list");
eq(r.need.map((a) => a.photo), ["belt_and_pulleys"], "skipped photos never asked again");
eq([d.rows.length, d.rows[0].kind, d.rows[0].ok], [1, "read", true], "one log row");

r = await readPlate({ cfg: on, ready: true, photos: [photo], pid: "p1", db: fakeDb(), call: caller([{ json: { ...good, fields: good.fields.filter((f) => f.field !== "serial") }, usage }, { json: good, usage }]) });
eq([calls.map((c) => c.model), r.model], [[MODELS.first, MODELS.second], "strong"], "missing serial: Sonnet 5.6 tried");
r = await readPlate({ cfg: on, ready: true, photos: [photo], pid: "p1", db: fakeDb(), call: caller([{ json: { ...good, fields: [F("model", "X1", 1, true), F("serial", "S1"), F("make", "Trane")] }, usage }, { json: { ...good, fields: [] }, usage }]) });
eq([calls.length, r.model], [2, "quick"], "unsure model: second try, better first answer kept");
r = await readPlate({ cfg: cfgOf({ on: true, second: false }), ready: true, photos: [photo], pid: "p1", db: fakeDb(), call: caller([{ json: { ...good, fields: [] }, usage }]) });
eq(calls.length, 1, "second off: one call");
r = await readPlate({ cfg: on, ready: true, photos: [photo], pid: "p1", db: fakeDb(), call: caller([{ refused: true, usage }, { refused: true, usage }]) });
eq(r.error, "failed", "both refused");
d = fakeDb();
r = await readPlate({ cfg: on, ready: true, photos: [photo], pid: "p1", db: d, call: caller([new Error("busy"), { json: good, usage }]) });
eq([r.ok, r.model, d.rows.length, d.rows[0].why], [true, "strong", 2, "busy"], "error on first: second tried, both logged");
r = await readPlate({ cfg: on, ready: true, photos: [photo], pid: "p1", db: fakeDb(), call: caller([{ json: { readable: false, fields: [], photos: [], need: [] }, usage }, { json: { readable: false }, usage }]) });
eq(r.error, "unreadable", "not a nameplate");

// lookup: model match and sources
eq([modelMatch("4TTR4036L1000AA", "4TTR4036L1000AA"), modelMatch("4TTR4036L1000AA", "4TTR4036L1"), modelMatch("4TTR4036L1000AA", "4TTR40"), modelMatch("4TTR4036L1000AA", "4TTR4048L1")], ["exact", "base", "", ""], "model match");
eq(modelMatch("48TCDA08A2A5", "48TC**08A2A5"), "family", "maker's family pattern");
eq([hostOf("https://www.carrier.com/x.pdf"), hostOf("http://x.com"), hostOf("javascript:alert(1)")], ["carrier.com", "", ""], "https only");
const seen = new Set(["https://www.trane.com/spec.pdf", "https://parts.example.com/p#frag"]);
let sp = cleanSpecs({ found: true, specs: [
  { field: "mca", value: "21", source_url: "https://www.trane.com/spec.pdf", model_on_source: "4TTR4036L1000AA" },
  { field: "mca", value: "25", source_url: "https://www.trane.com/spec.pdf", model_on_source: "4TTR4036L1000AA" },
  { field: "mocp", value: "35", source_url: "https://made.up/page", model_on_source: "4TTR4036L1000AA" },
  { field: "charge", value: "6 lb 2 oz", source_url: "https://parts.example.com/p", model_on_source: "4TTR4036L1" },
  { field: "rla", value: "14", source_url: "https://www.trane.com/spec.pdf", model_on_source: "4TTR4048L1000AA" },
  { field: "serial", value: "x", source_url: "https://www.trane.com/spec.pdf", model_on_source: "4TTR4036L1000AA" },
] }, "4TTR4036L1000AA", seen);
eq(sp.map((s) => [s.k, s.v, s.host, s.match]), [["mca", "21", "trane.com", "exact"]], "only values from pages the search really returned, for this model, never a refrigerant charge");
eq([LOOK_FIELDS.includes("ref"), LOOK_FIELDS.includes("charge")], [false, false], "refrigerant and charge are never looked up");

// lookupSpecs
const look = { json: { found: true, specs: [{ field: "mca", value: "21", source_url: "https://www.trane.com/spec.pdf", model_on_source: "4TTR4036L1000AA" }] }, seen: ["https://www.trane.com/spec.pdf"], usages: [{ input_tokens: 30000, output_tokens: 2000, server_tool_use: { web_search_requests: 2 } }] };
const lcaller = (answers) => { calls = []; return async (model, make, m) => { calls.push({ model, make, m }); const a = answers.shift(); if (a instanceof Error) throw a; return a; }; };
d = fakeDb();
r = await lookupSpecs({ cfg: on, ready: true, make: "Trane", model: "4ttr4036l1000aa", pid: "p1", db: d, call: lcaller([structuredClone(look)]) });
eq([r.ok, r.specs.length, r.cached, calls[0].model, calls[0].m], [true, 1, false, MODELS.first, "4TTR4036L1000AA"], "lookup with the quick model");
ok(Math.abs(r.cost - (0.003 + 0.001 + 0.02)) < 1e-6, "lookup cost counts tokens and searches");
eq([d.rows[0].kind, Object.keys(d.cache)], ["specs", ["TRANE|4TTR4036L1000AA"]], "logged and cached");
r = await lookupSpecs({ cfg: on, ready: true, make: "trane", model: "4TTR-4036L1000AA", pid: "p2", db: d, call: lcaller([]) });
eq([r.cached, r.cost, calls.length, r.specs[0].v], [true, 0, 0, "21"], "same model again: from cache, free");
r = await lookupSpecs({ cfg: cfgOf({ on: true, lookModel: "careful" }), ready: true, make: "Trane", model: "4TTR4036L1000AB", pid: "p1", db: fakeDb(), call: lcaller([structuredClone(look)]) });
eq(calls[0].model, MODELS.second, "careful lookup uses Sonnet 5.6");
eq(r.specs.length, 0, "a page for another model fills nothing");
r = await lookupSpecs({ cfg: cfgOf({ on: true, look: false }), ready: true, make: "T", model: "4TTR4036", pid: "p1", db: fakeDb(), call: lcaller([]) });
eq([r.error, calls.length], ["off", 0], "lookup switched off");
r = await lookupSpecs({ cfg: on, ready: true, make: "T", model: "AB", pid: "p1", db: fakeDb(), call: lcaller([]) });
eq(r.error, "no_model", "too short a model");
r = await lookupSpecs({ cfg: on, ready: true, make: "T", model: "4TTR4036", pid: "p1", db: fakeDb(4.98), call: lcaller([]) });
eq([r.error, calls.length], ["cap", 0], "lookup refused when it could pass the cap");
r = await lookupSpecs({ cfg: on, ready: true, make: "T", model: "4TTR4036", pid: "p1", db: fakeDb(0, LIMITS.lookupsPerDay), call: lcaller([]) });
eq(r.error, "too_many", "lookup daily limit");
d = fakeDb();
r = await lookupSpecs({ cfg: on, ready: true, make: "T", model: "4TTR4036", pid: "p1", db: d, call: lcaller([{ refused: true, usages: [usage] }]) });
eq([r.error, Object.keys(d.cache).length], ["failed", 0], "refusal: nothing cached");
d = fakeDb();
r = await lookupSpecs({ cfg: on, ready: true, make: "T", model: "4TTR4036", pid: "p1", db: d, call: lcaller([{ json: { found: false, specs: [] }, seen: [], usages: [usage] }]) });
eq([r.ok, r.found, Object.keys(d.cache).length], [true, false, 1], "nothing found is cached too, so it isn't searched again");
d = fakeDb();
r = await lookupSpecs({ cfg: on, ready: true, make: "Trane", model: "4TTR4036L1000AA", pid: "p1", db: d, call: lcaller([structuredClone(look)]), force: MODELS.second });
eq([calls[0].model, d.rows[0].kind, Object.keys(d.cache).length], [MODELS.second, "compare", 0], "compare runs the named model and caches nothing");

// Equipment types (Daniel, Dec 22: "Make sure it works with exhaust fans and other things")
{
  const { kindOf, asksFor, lookFieldsFor, kindNote } = await import("../logic.mjs");
  eq([kindOf("Exhaust fan"), kindOf("exhaust fan<script>"), kindOf("")], ["Exhaust fan", "", ""], "only Field's own types");
  eq([asksFor("Exhaust fan").includes("compressor_plate"), asksFor("Exhaust fan").includes("blower_motor_plate"), asksFor("Exhaust fan").includes("belt_and_pulleys"), asksFor("Rooftop unit").includes("compressor_plate"), asksFor("Air handler").includes("compressor_plate")], [false, true, true, true, false], "a fan is never asked for a compressor photo");
  eq([lookFieldsFor("Exhaust fan").includes("tons"), lookFieldsFor("Exhaust fan").includes("bmHp"), lookFieldsFor("Exhaust fan").includes("belt"), lookFieldsFor("Furnace").includes("eff")], [false, true, true, true], "a fan's lookup is motor, belt and electrical");
  ok(/exhaust fan/.test(kindNote("Exhaust fan")) && /no refrigerant/.test(kindNote("Exhaust fan")) && /belt/.test(kindNote("Exhaust fan")) && kindNote("") === "", "the read says what the equipment is");
  const calls = [];
  const db2 = { spentThisMonth: async () => 0, countToday: async () => 0, log: async () => {} };
  const r = await readPlate({ cfg: { on: true, cap: 5, second: false }, ready: true, kind: "Exhaust fan", photos: [{ media: "image/jpeg", data: "x" }], pid: "p", db: db2,
    call: async (m, ph, sk, kind) => { calls.push(kind); return { usage: {}, json: { photos: [{ n: 1, shows: "blower_motor_plate", other_unit: false }], fields: [{ field: "model", value: "165 ACRUH", photo: 1, unsure: false }, { field: "serial", value: "S1", photo: 1, unsure: false }, { field: "bmHp", value: "1/2", photo: 1, unsure: false }, { field: "ref", value: "R-22", photo: 1, unsure: false }], need: [{ photo: "compressor_plate", why: "x" }, { photo: "belt_and_pulleys", why: "belt size" }], readable: true } }; } });
  eq([calls[0], r.fields.map((f) => f.k).join(), r.need.map((a) => a.photo).join()], ["Exhaust fan", "model,serial,bmHp", "belt_and_pulleys"], "a fan read: no refrigerant, no compressor ask, belt ask kept");
}
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
