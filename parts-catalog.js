/* Dunham HVAC Field: starter parts catalog and forgiving part search.
   Loaded before the app script. No prices here, only names, sizes and part numbers.
   Part numbers come from public supplier and maker pages (Dec 2026):
   - Belts: Dayco 4L/5L cross reference (4L number = outside length x10, 4L = AX; A/AX number = inside length, outside = +2; B/BX = +3).
   - Capacitors: Titan Pro round dual run, TRCFD + the two ratings without the slash (TRCFD455 = 45/5, TRCFD4575 = 45/7.5).
   - Contactors: Packard C130A, C140A, C230A, C240A, C340A (poles, amps, 24V coil).
   - Igniters and flame sensors: White-Rodgers ignition list (21D64-2, 767A, 789A, 790 series).
   - Filter driers: Sporlan Catch-All C-032, C-032-S, C-083, C-164-S.
   - Transformer: Packard PF42440 (40VA, 120/208/240 to 24V).
   - Filter sizes: common nominal sizes from filter size guides.
   A part number is a starting point. Check it against the old part before ordering. */
(function (G) {
 'use strict';
 const rng = (a, b, s = 1) => { const o = []; for (let i = a; i <= b; i += s) o.push(i); return o };
 const INFO = {};            // name -> {pn:[...], also:[...]}
 const add = (name, pn, also) => { const x = INFO[name] || (INFO[name] = { pn: [], also: [] }); if (pn) x.pn.push(...[].concat(pn)); if (also) x.also.push(...[].concat(also)); return name };

 /* Belts */
 const A = rng(20, 112).map(n => 'A' + n + ' belt'), AX = rng(20, 112).map(n => 'AX' + n + ' belt');
 const B = rng(24, 144).map(n => 'B' + n + ' belt'), BX = rng(24, 144).map(n => 'BX' + n + ' belt');
 const L4 = rng(230, 1000, 10).map(n => '4L' + n + ' belt'), L5 = rng(300, 1000, 10).map(n => '5L' + n + ' belt'), L3 = rng(200, 500, 10).map(n => '3L' + n + ' belt');

 /* Filters: width x height x depth */
 const f1 = ['10x10', '10x20', '10x24', '12x12', '12x20', '12x24', '12x30', '14x14', '14x18', '14x20', '14x24', '14x25', '14x30', '15x20', '15x25', '16x16', '16x20', '16x24', '16x25', '16x30', '18x18', '18x20', '18x24', '18x25', '18x30', '20x20', '20x24', '20x25', '20x30', '24x24', '24x30', '25x25', '30x30'];
 const f2 = ['12x24', '16x20', '16x24', '16x25', '18x24', '20x20', '20x24', '20x25', '24x24', '25x25'];
 const f4 = ['16x20', '16x25', '20x20', '20x24', '20x25', '24x24'];

 /* Capacitors. Titan Pro numbers only where the maker's list shows them. */
 const TITAN = ['30/5', '35/5', '40/5', '45/5', '50/5', '55/5', '60/5', '70/5', '80/5', '45/3', '60/3', '45/7.5', '50/7.5', '55/7.5', '60/7.5', '70/7.5', '80/7.5', '45/10', '80/10'];
 const duals = ['20/5', '25/5', '30/5', '35/5', '40/5', '45/5', '50/5', '55/5', '60/5', '70/5', '80/5', '40/7.5', '45/7.5', '50/7.5', '55/7.5', '60/7.5', '70/7.5', '80/7.5', '45/10', '80/10', '35/3', '40/3', '45/3', '50/3', '60/3'].map(s => add(s + ' dual run capacitor', TITAN.includes(s) ? 'TRCFD' + s.replace(/[\/.]/g, '') : null, [s.replace('/', '+') + ' MFD', 'dual cap', '440V']));
 const singles = ['2', '3', '4', '5', '6', '7.5', '10', '12.5', '15', '20', '25', '30', '35', '40', '45', '50', '55', '60', '70', '80'].map(s => add(s + ' µF run capacitor', null, [s + ' MFD', 'single cap', '440V']));

 /* Contactors */
 add('1 pole 30A contactor 24V', 'C130A'); add('1 pole 40A contactor 24V', 'C140A'); add('2 pole 30A contactor 24V', 'C230A'); add('2 pole 40A contactor 24V', 'C240A'); add('3 pole 40A contactor 24V', 'C340A');

 /* Gas heat */
 add('Hot surface igniter', null, ['HSI', 'ignitor']); add('Silicon nitride igniter', null, ['HSI', 'ignitor']); add('Spark igniter', null, 'ignitor');
 const IGN = [
  add('Universal nitride igniter 120V', '21D64-2', ['HotRod', 'HSI', 'ignitor']),
  add('Universal igniter kit', '21D64-44', ['HotRod EX', 'ignitor']),
  add('Nitride igniter, Goodman', '789A-707A1', 'ignitor'), add('Nitride igniter, Carrier', '789A-751A1', 'ignitor'), add('Nitride igniter, Lennox', '789A-801A1', 'ignitor'),
  add('Nitride igniter, Trane', '789A-820', 'ignitor'), add('Nitride igniter, Nordyne', '789A-914A1', 'ignitor'), add('Nitride igniter, York', '789A-956A1', 'ignitor'),
  add('Carbide igniter, Rheem Lennox Trane', '767A-372', ['ignitor', 'silicon carbide']), add('Carbide igniter, Goodman York Nordyne Trane', ['767A-371', '767A-373'], ['ignitor', 'silicon carbide']),
  add('Carbide igniter, Carrier', '767A-370', ['ignitor', 'silicon carbide'])];
 const FS = [add('Flame sensor', null, 'flame rod'), add('Universal flame sensor', '790-843A1', 'flame rod'), add('Flame sensor, Goodman straight', '790-707A1'), add('Flame sensor, Carrier 73 degree', '790-751A1'),
  add('Flame sensor, Lennox 90 degree', '790-801A1'), add('Flame sensor, Trane 90 degree', '790-820A1'), add('Flame sensor, York straight', '790-956A1')];

 /* Sealed system */
 add('Filter drier 1/4', 'C-032', ['1/4 flare drier', 'catch-all']); add('Filter drier 3/8', 'C-083', ['3/8 flare drier', 'catch-all']);
 add('Filter drier 1/4 sweat', 'C-032-S', 'catch-all'); add('Filter drier 1/2 sweat', 'C-164-S', 'catch-all');
 add('Transformer 40VA', 'PF42440', ['120/208/240 to 24V', 'xfmr']);
 add('R-410A', null, ['410', 'puron', 'refrigerant']); add('R-454B', null, ['454', 'refrigerant']); add('R-32', null, 'refrigerant'); add('R-22', null, ['freon 22', 'refrigerant']);
 add('R-134a', null, ['134', 'refrigerant']); add('R-404A', null, ['404', 'refrigerant']); add('R-448A', null, ['448', 'refrigerant']); add('R-407C', null, ['407', 'refrigerant']); add('R-290', null, ['propane', 'refrigerant']);

 const CATALOG = [
  ['Belts', [['A (half inch)', A], ['AX cogged', AX], ['B (5/8 inch)', B], ['BX cogged', BX], ['4L', L4], ['5L', L5], ['3L', L3]]],
  ['Filters', [['1 inch pleated', f1.map(s => s + 'x1 pleated filter')], ['2 inch pleated', f2.map(s => s + 'x2 pleated filter')], ['4 inch pleated', f4.map(s => s + 'x4 pleated filter')],
   ['Bag and other', ['24x24x22 bag filter', '12x24x22 bag filter', '24x24x12 bag filter', 'Filter media roll', 'Washable filter', 'Grease baffle filter 20x20', 'Grease baffle filter 20x16', 'Grease baffle filter 20x25', 'Charcoal filter']]]],
  ['Capacitors', [['Dual run (µF/µF 440V)', duals], ['Single run (µF 440V)', singles], ['Start', ['88-106 µF start capacitor', '108-130 µF start capacitor', '124-149 µF start capacitor', '145-174 µF start capacitor', '189-227 µF start capacitor', '243-292 µF start capacitor', 'Hard start kit']]]],
  ['Contactors and relays', [['Contactors', ['1 pole 30A contactor 24V', '1 pole 40A contactor 24V', '2 pole 30A contactor 24V', '2 pole 40A contactor 24V', '3 pole 40A contactor 24V', '3 pole 50A contactor 24V', '3 pole 60A contactor 24V', '3 pole 75A contactor 24V', '2 pole 40A contactor 120V coil', '3 pole 40A contactor 120V coil']], ['Relays', ['Fan relay 24V SPDT', 'RIB relay 24V', 'Time delay relay', 'Potential start relay', 'PTC start relay', 'Sequencer', 'Defrost timer', 'Phase monitor', 'Lockout relay']]]],
  ['Motors', [['Condenser fan', ['1/6 HP condenser fan motor 1075 RPM', '1/4 HP condenser fan motor 1075 RPM', '1/3 HP condenser fan motor 1075 RPM', '1/2 HP condenser fan motor 1075 RPM', '3/4 HP condenser fan motor 1075 RPM', '1 HP condenser fan motor 1140 RPM', '1/6 HP condenser fan motor 825 RPM', '1/4 HP condenser fan motor 825 RPM', '1/3 HP condenser fan motor 825 RPM', '1/2 HP condenser fan motor 825 RPM', '1/3 HP condenser fan motor 460V', '1/2 HP condenser fan motor 460V']], ['Blower direct drive', ['1/3 HP blower motor', '1/2 HP blower motor', '3/4 HP blower motor', '1 HP blower motor', 'ECM X13 1/2 HP', 'ECM X13 3/4 HP', 'ECM X13 1 HP', 'ECM module']], ['Belt drive 1725 RPM', ['1/2 HP belt drive motor 56 frame', '3/4 HP belt drive motor 56 frame', '1 HP belt drive motor 56 frame', '1.5 HP belt drive motor 56 frame', '2 HP belt drive motor 145T', '3 HP belt drive motor 182T', '5 HP belt drive motor 184T']], ['Small motors', ['9W evaporator fan motor', '16W evaporator fan motor', 'ECM evaporator fan motor', 'Inducer motor', 'Draft motor', 'Condensate pump motor', 'Swamp cooler pump 115V', 'Motor mount band', 'Motor capacitor strap']]]],
  ['Bearings and pulleys', [['Bearings', ['3/4 pillow block bearing', '1 inch pillow block bearing', '1-3/16 pillow block bearing', '1-7/16 pillow block bearing', '1 inch flange bearing', 'Swamp cooler bearing 3/4', 'Swamp cooler bearing 1 inch']], ['Pulleys', ['1VL34 adjustable pulley', '1VL40 adjustable pulley', '1VL44 adjustable pulley', '2VL40 adjustable pulley', 'AK series pulley', 'BK series pulley', 'Blower pulley', 'Pulley bushing']], ['Fan blades', ['18 inch fan blade', '20 inch fan blade', '22 inch fan blade', '24 inch fan blade', '26 inch fan blade', 'Blower wheel']]]],
  ['Gas heat', [['Ignition', ['Hot surface igniter', 'Silicon nitride igniter', 'Spark igniter', ...IGN, 'Thermocouple', 'Pilot assembly', 'Ignition control module']], ['Flame sensors', FS], ['Controls', ['Gas valve 24V', 'Pressure switch', 'Limit switch', 'Rollout switch', 'Inducer assembly', 'Furnace control board', 'Flame rod']]]],
  ['Controls and electrical', [['Controls', ['Thermostat, non-programmable', 'Thermostat, programmable', 'Thermostat, Wi-Fi', 'Thermostat wire 18/8', 'Thermostat wire 18/5', 'Transformer 40VA', 'Transformer 50VA', 'Transformer 75VA', 'Universal control board', 'Defrost board', 'Economizer controller', 'Temp sensor or thermistor', 'Float switch safety']], ['Electrical', ['3A fuse', '5A fuse', '30A cartridge fuse', '60A cartridge fuse', 'Breaker 15A', 'Breaker 20A', 'Breaker 30A', 'Breaker 40A', 'Breaker 60A', '60A disconnect non-fused', '60A disconnect fused', 'Whip 3/4 x 6 ft', 'Wire nuts', 'Terminal lugs', 'Spade terminals']]]],
  ['Refrigerant and refrigeration', [['Refrigerant', ['R-410A', 'R-454B', 'R-32', 'R-22', 'R-134a', 'R-404A', 'R-448A', 'R-407C', 'R-290']], ['Sealed system', ['Filter drier 3/8', 'Filter drier 1/4', 'Filter drier 1/4 sweat', 'Filter drier 1/2 sweat', 'Suction drier', 'TXV', 'Schrader cores', 'Access fitting', 'Sight glass', 'Liquid line solenoid', 'Service valve', 'Pressure switch high', 'Pressure switch low', 'Crankcase heater', 'Compressor']], ['Refrigeration', ['Door gasket', 'Door closer', 'Defrost heater', 'Defrost termination thermostat', 'Drain line heater', 'Door heater wire', 'Box thermometer', 'Strip curtain', 'Evaporator coil', 'Condenser coil']]]],
  ['Copper and fittings', [['ACR copper', ['1/4 ACR copper', '3/8 ACR copper', '1/2 ACR copper', '5/8 ACR copper', '3/4 ACR copper', '7/8 ACR copper', '1-1/8 ACR copper']], ['Fittings', ['1/4 coupling', '3/8 coupling', '1/2 coupling', '5/8 coupling', '3/4 coupling', '7/8 coupling', '3/8 90 elbow', '1/2 90 elbow', '3/4 90 elbow', '7/8 90 elbow', '1/4 flare nut', '3/8 flare nut', 'Flare union 1/4', 'Flare union 3/8']], ['Line sets', ['Line set 1/4 x 3/8', 'Line set 3/8 x 3/4', 'Line set 3/8 x 7/8', 'Line set 3/8 x 1-1/8']]]],
  ['Water, drain and swamp', [['Condensate', ['Condensate pump 115V', 'Condensate pump 230V', 'Float switch', 'Drain pan tablets', 'P-trap 3/4', '3/4 PVC fittings', 'Secondary drain pan']], ['Swamp cooler', ['Aspen pad set', 'Rigid media pad 12 inch', 'Swamp cooler pump 115V', 'Float valve', 'Distribution spider', 'Water line kit', 'Bleed-off kit', '2 speed motor 1/2 HP', '2 speed motor 3/4 HP', 'Pan coating']], ['Water and steam', ['Relief valve', 'Low water cutoff', 'Sight glass gasket', 'Steam trap', 'Expansion tank', 'Circulator pump', 'Water feed valve', 'Backflow preventer']]]],
  ['Supplies', [['Shop supplies', ['Coil cleaner', 'Evaporator coil cleaner', 'Zip ties', 'Foil tape', 'Duct mastic', 'Refrigerant oil', 'Nitrogen', 'Brazing rod 15%', 'Brazing rod 0%', 'Pipe insulation 3/4', 'Pipe insulation 7/8', 'PVC cement', 'Wire', 'Screws', 'Leak detector solution', 'Ice machine cleaner', 'Ice machine sanitizer', 'Line set tape', 'Condenser pad']]]]
 ];

 /* Other ways people write the same thing. */
 function alsoOf(name) {
  const n = String(name || ''), x = INFO[n], o = x ? x.pn.concat(x.also) : [];
  let m = n.match(/^(A|AX)(\d+) belt$/); if (m) { const L = (+m[2] + 2) * 10; o.push('4L' + L, (m[1] === 'A' ? 'AX' : 'A') + m[2]) }
  m = n.match(/^(B|BX)(\d+) belt$/); if (m) { const L = (+m[2] + 3) * 10; o.push('5L' + L, (m[1] === 'B' ? 'BX' : 'B') + m[2]) }
  m = n.match(/^4L(\d+) belt$/); if (m && +m[1] % 10 === 0) { const i = +m[1] / 10 - 2; if (i >= 20) o.push('AX' + i, 'A' + i) }
  m = n.match(/^5L(\d+) belt$/); if (m && +m[1] % 10 === 0) { const i = +m[1] / 10 - 3; if (i >= 24) o.push('BX' + i, 'B' + i) }
  m = n.match(/^(\d+)x(\d+)x(\d+) /); if (m) o.push(m[2] + 'x' + m[1] + 'x' + m[3]);
  return o
 }
 /* For belts: the matching size in the other series, shown as a note. */
 function sameSize(name) { const n = String(name || ''); if (!/ belt$/.test(n)) return ''; return alsoOf(n).filter(s => /^(4L|5L)/.test(s) || (/^4L|^5L/.test(n) && /^AX|^BX/.test(s))).join(' / ') }

 const SYN = { cap: 'capacitor', caps: 'capacitor', capasitor: 'capacitor', capacitator: 'capacitor', capaciter: 'capacitor', capcitor: 'capacitor', contacter: 'contactor', contactr: 'contactor', cont: 'contactor',
  ignitor: 'igniter', ignighter: 'igniter', hsi: 'igniter', mtr: 'motor', cond: 'condenser', condensor: 'condenser', evap: 'evaporator', blwr: 'blower', stat: 'thermostat', tstat: 'thermostat', xfmr: 'transformer', transfomer: 'transformer',
  dryer: 'drier', filt: 'filter', brg: 'bearing', pully: 'pulley', mfd: 'uf', 'µf': 'uf', freon: 'refrigerant', vbelt: 'belt', fsensor: 'flame' };
 const GEN = /\b(belts?|v-?belt|pleated|filters?|dual|run|capacitors?|caps?|uf|µf|mfd|round)\b/g;

 /* Lowercase, µ to u, 45+5 to 45/5, 20 x 25 to 20x25, keep letters, numbers, / and . */
 const norm = s => String(s || '').toLowerCase().replace(/µ/g, 'u').replace(/(\d)\s*\+\s*(\d)/g, '$1/$2').replace(/(\d)\s*[x×*]\s*(?=\d)/g, '$1x').replace(/\bmfd\b|\bµf\b/g, 'uf');
 const ck = s => norm(s).replace(/[^a-z0-9\/.]+/g, '');
 const words = s => norm(s).split(/[^a-z0-9\/.]+/).filter(Boolean);
 /* The part that tells two of the same kind apart: A42 belt and A42 are the same, so are 45/5 dual run capacitor and Run capacitor 45/5. */
 const core = s => norm(s).replace(GEN, ' ').replace(/[^a-z0-9\/.]+/g, '');

 function lev(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1; let p = rng(0, b.length);
  for (let i = 1; i <= a.length; i++) { const c = [i]; let best = i; for (let j = 1; j <= b.length; j++) { c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); if (c[j] < best) best = c[j] } if (best > max) return max + 1; p = c }
  return p[b.length]
 }
 const idx = new Map();
 function prep(name, extra) {
  const key = name + '\u0000' + (extra || ''); let x = idx.get(key); if (x) return x;
  const all = [name, ...alsoOf(name), ...(extra ? [].concat(extra) : [])].filter(Boolean);
  x = { name, hay: all.map(ck), w: [...new Set(all.flatMap(words))], c: ck(name), core: core(name) };
  if (idx.size > 20000) idx.clear(); idx.set(key, x); return x
 }
 /* Score one name against what was typed. -1 means no match. Every typed word has to land somewhere. */
 function score(q, name, extra) {
  const qs = words(q); if (!qs.length) return -1; const it = prep(name, extra), qc = ck(q);
  let sc = 0;
  for (const t of qs) {
   let got = 0;
   if (it.w.some(w => w.startsWith(t))) got = 3; else if (it.c.includes(t)) got = 2.5; else if (it.hay.some(h => h.includes(t))) got = 2;
   else if (SYN[t] && it.hay.some(h => h.includes(SYN[t]))) got = 2;
   else if (t.length >= 4 && /^[a-z]+$/.test(t)) { const mx = t.length >= 7 ? 2 : 1; if (it.w.some(w => lev(t, w, mx) <= mx || (w.length > t.length && lev(t, w.slice(0, t.length), mx) <= mx))) got = 1 }
   if (!got) { if (/^[a-z]+$/.test(t) && t.length <= 3 && qs.length > 1) continue; return -1 }
   if (/^\d+$/.test(t) && got >= 2) { const re = new RegExp('(^|[^0-9])' + t + '($|[^0-9])'); if (re.test(norm(name))) got += 1; else if (it.hay.slice(1).some(h => re.test(h))) got += 0.5 }
   sc += got
  }
  if (qc && it.c === qc) sc += 20; else if (qc && core(q) && core(q) === it.core) sc += 15; else if (qc && it.hay.some(h => h === qc)) sc += 12;
  if (qc && it.c.startsWith(qc)) sc += 4;
  return sc
 }
 /* Rank names. opts.have(name) gives how many we have, so parts on hand come first when the match is as good. */
 function find(q, names, opts = {}) {
  const lim = opts.limit || 40, have = opts.have || (() => 0), out = [], seen = new Set();
  for (const n of names) { const k = ck(n); if (!n || seen.has(k)) continue; seen.add(k); const s = score(q, n, opts.extra && opts.extra(n)); if (s >= 0) out.push([s + (have(n) > 0 ? 2 : 0), n.length, n]) }
  out.sort((a, b) => b[0] - a[0] || a[1] - b[1] || a[2].localeCompare(b[2]));
  return out.slice(0, lim).map(x => x[2])
 }
 /* The saved name that means the same thing, or null. Names earlier in the lists win (put stock first). */
 function same(q, lists) {
  const qc = ck(q), qk = core(q); if (!qc) return null;
  for (const L of lists) { const h = L.find(n => ck(n) === qc); if (h) return h }
  if (qk.length < 2) return null;
  for (const L of lists) { const h = L.filter(n => core(n) === qk); if (h.length) return h[0] }
  return null
 }
 const CAT_ALL = CATALOG.flatMap(([c, gs]) => gs.flatMap(([g, its]) => its.map(n => ({ n, c, g }))));
 const pnOf = n => (INFO[n] && INFO[n].pn[0]) || '';
 G.DHP = { CATALOG, CAT_ALL, INFO, alsoOf, sameSize, pnOf, score, find, same, core, ck, norm };
})(typeof window !== 'undefined' ? window : globalThis);
