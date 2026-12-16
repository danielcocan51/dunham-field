// Checks that the server's email words (money.mjs) match the app's own words in index.html, line for line.
// Made-up data only. Run: node _server/customer-email/test/money-test.mjs
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as M from "../money.mjs";

let pass = 0, fail = 0;
const ok = (c, name) => { if (c) pass++; else { fail++; console.log("FAIL", name); } };
const eq = (a, b, name) => ok(JSON.stringify(a) === JSON.stringify(b), name + "\n  got  " + JSON.stringify(a) + "\n  want " + JSON.stringify(b));

// Pull the app's own definitions out of index.html and run them with a small stand-in for the app's state.
const html = readFileSync(fileURLToPath(new URL("../../../index.html", import.meta.url)), "utf8");
const grab = (name) => {
  const re = new RegExp("^(?:const " + name + "=.*|function " + name + "\\(.*)$", "m");
  const m = html.match(re);
  if (!m) throw new Error("index.html no longer defines " + name);
  return m[0].replace(/;const moneyK=.*$/, ";");
};
const names = ["money", "mdY", "dObj", "addD", "taxable", "calc", "paidOf", "balOf", "shortNo", "invNo", "qNum", "qTotal", "billText", "invText", "remText", "quoteText", "emInvFacts", "emQFacts"];
const src = names.map(grab).join("\n") + "\nreturn {emInvFacts,emQFacts,addD};";
const S = { reports: [], locs: [] };
const app = new Function("S", "L", src)(S, (id) => S.locs.find((l) => l.id === id) || { name: "" });

const loc = { id: "l1", name: "Sample Plaza", site: "Building A", addr: "100 Main St, Riverside, CA" };
S.locs.push(loc);
S.reports.push({ id: "r1", no: "12/9/2026 B" });
const bills = [
  { id: "b1", loc: "l1", status: "verified", date: "2026-12-10", tax: 9.5, no: "12/10/2026 A", title: "No cool call, RTU-3", sent: "2026-12-11",
    lines: [{ desc: "Labor 2.5 h", qty: 2.5, price: 135, cost: 0 }, { desc: "Trip charge", qty: 1, price: 85, cost: 0 }, { desc: "Capacitor 45/5 MFD", qty: 1, price: 42.4, cost: 20, part: true }] },
  { id: "b2", loc: "l1", status: "verified", date: "2026-11-30", tax: 0, rep: "r1", title: "Flat rate visit",
    lines: [{ desc: "Flat rate: no cool call", qty: 1, price: 249, cost: 0 }], pays: [{ amt: 100 }], sent: "2026-12-01" },
  { id: "b3", loc: "l1", status: "verified", date: "2027-02-27", tax: 7.75, title: "Project work, leap check",
    lines: [{ desc: "Install economizer", qty: 1, price: 1800, cost: 900, proj: true }, { desc: "Filters 20x20", qty: "4", price: "12.5", cost: 5, bulk: true },
      { desc: "Credit for overcharge", qty: 1, price: -20, cost: 0 }], pays: [{ amt: "500" }, { amt: 1000 }] },
  { id: "b4", loc: "l1", status: "verified", date: "2026-12-31", tax: 9.5, title: "Year end", lines: [] },
];
for (const b of bills) for (const k of ["invoice", "reminder"]) eq(M.invFacts(b, loc, S.reports.find((r) => r.id === b.rep), k), app.emInvFacts(b, k), b.id + " " + k + " words match the app");
const quotes = [
  { id: "q1", loc: "l1", no: "Q 1207", date: "2026-12-07", valid: "2027-01-06", title: "Replace RTU-3", scope: "Remove old unit.\nSet new unit.",
    notes: "Crane extra.", lines: [{ desc: "RTU 5 ton", qty: 1, price: 8900 }, { desc: "Labor", qty: 16, price: 135 }] },
  { id: "q2", loc: "", no: "1300", date: "2026-12-08", lines: [{ desc: "Service call", qty: 1, price: 0 }] },
];
for (const q of quotes) eq(M.quoteFacts(q, q.loc ? loc : null), app.emQFacts(q), q.id + " quote words match the app");
for (const [s, n] of [["2026-12-10", 30], ["2027-01-31", 30], ["2028-02-01", 28], ["2026-03-08", 1], ["2026-11-01", 30]]) eq(M.addD(s, n), app.addD(s, n), "date " + s + " + " + n);
eq(M.addD("", 30), "", "no date gives no due date");

console.log(`money-test: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
