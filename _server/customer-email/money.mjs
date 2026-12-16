// Dunham Field customer emails: invoice, reminder and quote words built on the server from the saved records.
// These copy the app's own rules (calc, taxable, money, invoice numbers, the invoice and quote texts), so an email says
// what the office approved, not what a phone happened to send. Keep them in step with index.html.

export const money = (n) => { n = +n || 0; return (n < -0.004 ? "-$" : "$") + Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
export const mdY = (iso) => { if (!iso || !/^\d{4}-\d\d-\d\d/.test(iso)) return ""; const [y, m, d] = String(iso).split("-"); return `${+m}/${+d}/${y}`; };
// Calendar math on whole days, the same in every time zone.
export const addD = (s, n) => {
  if (!s || !/^\d{4}-\d\d-\d\d$/.test(String(s).slice(0, 10))) return "";
  const d = new Date(String(s).slice(0, 10) + "T00:00:00Z");
  if (isNaN(d)) return "";
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
export const taxable = (l) => +l.price > 0 && !l.proj && !!(l.part || l.bulk || !/^(Labor|Flat rate|Trip charge|Extra work|Install)/.test(l.desc || ""));
const lines = (b) => (Array.isArray(b && b.lines) ? b.lines : []);
export const calc = (b) => {
  const ls = lines(b);
  const sub = ls.reduce((a, l) => a + l.qty * l.price, 0);
  const tax = b.tax > 0 ? Math.round(ls.filter(taxable).reduce((a, l) => a + l.qty * l.price, 0) * b.tax) / 100 : 0;
  return { sub, tax, charge: sub + tax };
};
export const paidOf = (b) => (b.pays || []).reduce((a, p) => a + (+p.amt || 0), 0);
export const balOf = (b) => Math.round((calc(b).charge - paidOf(b)) * 100) / 100;
export const shortNo = (n) => String(n || "").replace(/(\d{1,2})\/(\d{1,2})\/\d\d(\d\d) ?([A-Z]*)/, (x, m, d, y, l) => m.padStart(2, "0") + d.padStart(2, "0") + y + l);
// rep is the job report the invoice came from, when it has one.
export const invNo = (b, rep) => (b.no ? shortNo(b.no) : shortNo(rep && rep.no ? rep.no : mdY(b.date)));
export const qNum = (q) => String((q && q.no) || "").replace(/^Q\s+/, "");

export const billText = (b, loc) => {
  const c = calc(b);
  return `Dunham Mechanical Services (Dunham HVAC) · (951) 312-5767 · Lic. #993612\nInvoice for ${(loc && loc.name) || ""}, ${mdY(b.date)}\nDue ${mdY(addD(b.date, 30))} (net 30)\n${b.title}\n\n` +
    lines(b).map((l) => `${l.desc}  ${l.qty} x ${money(l.price)} = ${money(l.qty * l.price)}`).join("\n") +
    (c.tax ? `\n\nSubtotal ${money(c.sub)}\nSales tax on parts (${b.tax}%) ${money(c.tax)}` : "") +
    `\n\nTotal ${money(c.charge)}\n\nPlease make your check payable to:\nDUNHAM MECHANICAL SERVICES\nOverdue accounts are subject to a service charge of 5% per month.`;
};
export const invText = (b, loc, rep) => {
  const pd = paidOf(b);
  return billText(b, loc).replace("Invoice for", "Invoice " + invNo(b, rep) + " for") +
    (pd ? `\nPaid so far ${money(pd)}\nBalance due ${money(balOf(b))}` : "") + "\n\nThank you for your business.";
};
export const remText = (b, loc, rep) =>
  `Hi,\n\nThis is a friendly reminder that invoice ${invNo(b, rep)} from Dunham HVAC for ${money(balOf(b))} is still open. We sent it on ${mdY(b.sent)}. A copy is below. Please let us know if you have any questions.\n\nThank you,\nDunham HVAC · (951) 312-5767\n\n` +
  invText(b, loc, rep);
export function quoteText(q, l) {
  const t = calc({ lines: lines(q) });
  return `Dunham HVAC · (951) 312-5767 · License #993612\nQuote ${qNum(q)}\n${l ? "For: " + l.name + (l.site ? ", " + l.site : "") + (l.addr ? "\n" + l.addr : "") : ""}\nDate: ${mdY(q.date)} · ${q.valid ? "Good until: " + mdY(q.valid) : ""}\n\n${q.title ? q.title + "\n\n" : ""}${q.scope ? "Scope of work:\n" + q.scope + "\n\n" : ""}` +
    lines(q).map((x) => `${x.desc}  ${x.qty} x ${money(x.price)} = ${money(x.qty * x.price)}`).join("\n") +
    `\n\nTotal ${money(t.charge)}${q.notes ? "\n\n" + q.notes : ""}`;
}

// What goes into the email, the same shape the phone used to send.
export const invFacts = (b, loc, rep, kind) => ({
  no: invNo(b, rep), total: money(calc(b).charge), balance: money(balOf(b)), due: mdY(addD(b.date, 30)),
  body: kind === "reminder" ? remText(b, loc, rep) : invText(b, loc, rep),
});
export const quoteFacts = (q, loc) => ({ no: qNum(q), total: money(calc({ lines: lines(q) }).charge), body: quoteText(q, loc) });
