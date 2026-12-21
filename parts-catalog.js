/* Dunham HVAC Field: starter parts catalog and forgiving part search.
   Loaded before the app script. No prices here, only names, sizes and part numbers.
   Part numbers come from public supplier and maker pages (Dec 2026):
   - Belts: Dayco 4L/5L cross reference (4L number = outside length x10, 4L = AX; A/AX number = inside length, outside = +2; B/BX = +3).
   - Capacitors: Titan Pro round dual run, TRCFD + the two ratings without the slash (TRCFD455 = 45/5, TRCFD4575 = 45/7.5).
   - Contactors: Packard C130A, C140A, C230A, C240A, C340A (poles, amps, 24V coil).
   - Igniters and flame sensors: White-Rodgers ignition list (21D64-2, 767A, 789A, 790 series).
   - Filter driers: Sporlan Catch-All C-032, C-032-S, C-083, C-164-S.
   - Transformer: Packard PF42440 (40VA, 120/208/240 to 24V).
   - Filter sizes: common nominal sizes from filter size guides; MERV 8, 11 and 13 grades.
   - Refrigerants: ASHRAE 34 numbers; usual cylinder sizes from supplier listings (R-410A 25 lb, R-454B 20 lb, R-22 30 lb, R-134a 30 lb).
   - Copper: ACR tubing by outside diameter, soft coils 50 ft, hard sticks 20 ft; line sets by the foot.
   - Wire: thermostat wire by conductor count, THHN by gauge, by the foot.
   Some parts are used by amount, not by count: refrigerant by the pound, copper, wire, pipe, insulation
   and filter media by the foot, coil cleaner and mastic by the gallon. measureOf(name) says which.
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
 /* Refrigerants, used by the pound. [type, other names, usual cylinder lb] */
 const REFS = [['R-410A', ['410', '410a', 'puron', 'genetron azr20'], 25], ['R-454B', ['454', '454b', 'opteon xl41', 'puron advance', 'a2l'], 20], ['R-32', ['r32', 'a2l'], 20],
  ['R-22', ['22', 'freon 22', 'hcfc-22'], 30], ['R-134a', ['134', '134a'], 30], ['R-404A', ['404', '404a'], 24], ['R-407C', ['407', '407c'], 25], ['R-448A', ['448', 'solstice n40'], 25],
  ['R-449A', ['449', 'opteon xp40'], 25], ['R-422D', ['422', 'mo29'], 25], ['R-438A', ['438', 'mo99'], 25], ['R-507A', ['507'], 25], ['R-513A', ['513', 'opteon xp10'], 25],
  ['R-421A', ['421', 'choice'], 25], ['R-427A', ['427', 'fx100'], 25], ['R-290', ['propane', '290'], 1], ['R-600a', ['isobutane', '600a'], 1], ['R-123', ['123'], 100], ['R-514A', ['514'], 100]];
 const REFN = REFS.map(([r, a]) => add('Refrigerant ' + r, null, [r, 'freon', 'gas', ...a]));

 /* Filter grades and more sizes. A plain "pleated filter" is the usual MERV 8. */
 const f2x = [...new Set([...f2, '12x20', '14x20', '14x25', '15x20', '16x16', '18x20', '18x25', '20x30', '24x30'])], f4x = [...new Set([...f4, '12x24', '14x20', '14x25', '16x24', '18x24', '18x25', '20x30', '25x25'])];
 const merv = (sizes, d, m) => sizes.map(s => add(s + 'x' + d + ' MERV ' + m + ' pleated filter', null, ['merv' + m, 'm' + m]));
 const f1m11 = merv(f1, 1, 11), f1m13 = merv(f1, 1, 13), f2m13 = merv(f2x, 2, 13), f4m13 = merv(f4x, 4, 13), f4m11 = merv(f4x, 4, 11);
 const bag = ['12x24x12', '12x24x15', '12x24x22', '20x20x15', '20x20x22', '20x24x15', '20x24x22', '24x24x12', '24x24x15', '24x24x22', '24x24x30'].flatMap(s => [s + ' bag filter', s + ' MERV 14 bag filter']);
 const rigid = ['12x24x12', '24x24x12', '20x24x12', '20x20x12'].map(s => s + ' rigid box filter');
 /* Copper, by the foot: soft coils and hard sticks. Fittings and line sets. */
 const OD = ['1/4', '3/8', '1/2', '5/8', '3/4', '7/8', '1-1/8', '1-3/8', '1-5/8', '2-1/8'];
 const soft = ['1/4', '3/8', '1/2', '5/8', '3/4', '7/8'].map(d => add(d + ' soft ACR copper', null, [d + ' acr', d + ' copper coil', 'soft copper', 'refrigeration tubing']));
 const hard = OD.map(d => add(d + ' hard ACR copper', null, [d + ' acr', d + ' copper stick', 'hard drawn', 'type l acr']));
 const fit = n => OD.slice(0, 9).map(d => d + ' ' + n);
 /* Copper fittings, counted each, 1/4 to 1-5/8. Reducers go one or two sizes down. */
 const FD = OD.slice(0, 9), red = []; FD.forEach((d, i) => { for (const j of [i - 1, i - 2]) if (j >= 0) red.push(add(d + ' x ' + FD[j] + ' reducer', null, ['reducing coupling', 'bushing'])) });
 const flare = ['1/4', '3/8', '1/2', '5/8'].flatMap(d => [d + ' flare nut', d + ' short flare nut', 'Flare union ' + d, 'Flare cap ' + d, 'Flare plug ' + d, 'Flare elbow ' + d, 'Flare tee ' + d, 'Flare to sweat adapter ' + d]);
 const acc = ['1/4', '3/8', '1/2', '5/8', '3/4', '7/8'].map(d => add('Access valve ' + d + ' sweat', null, ['schrader port', 'access port', 'access fitting'])).concat(['1/4', '3/8', '1/2', '5/8', '3/4', '7/8', '1-1/8'].map(d => add('Access tee ' + d, null, ['schrader tee', 'access port tee'])));
 const lsets = ['1/4 x 3/8', '1/4 x 1/2', '1/4 x 5/8', '3/8 x 5/8', '3/8 x 3/4', '3/8 x 7/8', '3/8 x 1-1/8', '1/2 x 1-1/8'].map(s => add('Line set ' + s, null, ['lineset', 'line set ' + s.replace(/ x /, 'x')]));
 /* Wire, by the foot */
 const tw = ['18/2', '18/3', '18/4', '18/5', '18/6', '18/7', '18/8', '18/10'].map(s => add('Thermostat wire ' + s, null, ['stat wire', 't-stat wire', s + ' wire', 'low voltage wire']));
 const thhn = ['14', '12', '10', '8', '6'].map(g => add('THHN wire ' + g + ' AWG', null, [g + ' gauge wire', g + ' awg', 'building wire']));
 const cable = ['14/2 NM cable', '12/2 NM cable', '10/2 NM cable', '10/3 NM cable', '12/2 MC cable', '10/2 MC cable', '1/2 liquid tight flex', '3/4 liquid tight flex', '1 liquid tight flex', '1/2 EMT conduit', '3/4 EMT conduit'];
 const LTF = ['1/2 liquid tight connector straight', '1/2 liquid tight connector 90', '3/4 liquid tight connector straight', '3/4 liquid tight connector 90', '1/2 EMT connector', '3/4 EMT connector', '1/2 EMT coupling', '3/4 EMT coupling'];

 const CATALOG = [
  ['Belts', [['A (half inch)', A], ['AX cogged', AX], ['B (5/8 inch)', B], ['BX cogged', BX], ['4L', L4], ['5L', L5], ['3L', L3]]],
  ['Filters', [['1 inch pleated', f1.map(s => s + 'x1 pleated filter')], ['1 inch MERV 11', f1m11], ['1 inch MERV 13', f1m13], ['2 inch pleated', f2x.map(s => s + 'x2 pleated filter')], ['2 inch MERV 13', f2m13],
   ['4 inch pleated', f4x.map(s => s + 'x4 pleated filter')], ['4 inch MERV 11', f4m11], ['4 inch MERV 13', f4m13], ['Bag and box', [...bag, ...rigid]],
   ['Media and other', ['Filter media roll', 'Filter media roll 1 inch', 'Filter media roll 2 inch', 'Polyester pad media roll', 'Washable filter', 'Grease baffle filter 20x20', 'Grease baffle filter 20x16', 'Grease baffle filter 20x25', 'Grease baffle filter 16x16', 'Grease baffle filter 16x25', 'Charcoal filter', 'Filter frame 20x25x1', 'Filter frame 24x24x2', 'Filter clips']]]],
  ['Capacitors', [['Dual run (µF/µF 440V)', duals], ['Single run (µF 440V)', singles], ['Start', ['88-106 µF start capacitor', '108-130 µF start capacitor', '124-149 µF start capacitor', '145-174 µF start capacitor', '189-227 µF start capacitor', '243-292 µF start capacitor', 'Hard start kit']]]],
  ['Contactors and relays', [['Contactors', ['1 pole 30A contactor 24V', '1 pole 40A contactor 24V', '2 pole 30A contactor 24V', '2 pole 40A contactor 24V', '3 pole 40A contactor 24V', '3 pole 50A contactor 24V', '3 pole 60A contactor 24V', '3 pole 75A contactor 24V', '3 pole 90A contactor 24V', '2 pole 40A contactor 120V coil', '3 pole 40A contactor 120V coil', '3 pole 40A contactor 208/240V coil']], ['Relays', ['Fan relay 24V SPDT', 'RIB relay 24V', 'Time delay relay', 'Potential start relay', 'PTC start relay', 'Sequencer', 'Defrost timer', 'Phase monitor', 'Lockout relay', 'Overload relay', 'Current sensing switch']]]],
  ['Motors', [['Condenser fan', ['1/6 HP condenser fan motor 1075 RPM', '1/4 HP condenser fan motor 1075 RPM', '1/3 HP condenser fan motor 1075 RPM', '1/2 HP condenser fan motor 1075 RPM', '3/4 HP condenser fan motor 1075 RPM', '1 HP condenser fan motor 1140 RPM', '1/6 HP condenser fan motor 825 RPM', '1/4 HP condenser fan motor 825 RPM', '1/3 HP condenser fan motor 825 RPM', '1/2 HP condenser fan motor 825 RPM', '1/3 HP condenser fan motor 460V', '1/2 HP condenser fan motor 460V', '1/3 HP ECM condenser fan motor', '1/2 HP ECM condenser fan motor']], ['Blower direct drive', ['1/3 HP blower motor', '1/2 HP blower motor', '3/4 HP blower motor', '1 HP blower motor', 'ECM X13 1/2 HP', 'ECM X13 3/4 HP', 'ECM X13 1 HP', 'ECM module', 'Universal PSC blower motor 1/3-1/2 HP', 'Universal PSC blower motor 3/4 HP']], ['Belt drive 1725 RPM', ['1/2 HP belt drive motor 56 frame', '3/4 HP belt drive motor 56 frame', '1 HP belt drive motor 56 frame', '1.5 HP belt drive motor 56 frame', '2 HP belt drive motor 145T', '3 HP belt drive motor 182T', '5 HP belt drive motor 184T', '7.5 HP belt drive motor 213T']], ['Small motors', ['9W evaporator fan motor', '16W evaporator fan motor', 'ECM evaporator fan motor', 'Inducer motor', 'Draft motor', 'Condensate pump motor', 'Swamp cooler pump 115V', 'Motor mount band', 'Motor capacitor strap', 'Motor mount kit']]]],
  ['Bearings and pulleys', [['Bearings', ['1/2 pillow block bearing', '5/8 pillow block bearing', '3/4 pillow block bearing', '1 inch pillow block bearing', '1-3/16 pillow block bearing', '1-7/16 pillow block bearing', '1-11/16 pillow block bearing', '3/4 flange bearing', '1 inch flange bearing', 'Swamp cooler bearing 3/4', 'Swamp cooler bearing 1 inch', 'Bearing grease']], ['Pulleys', ['1VL34 adjustable pulley', '1VL40 adjustable pulley', '1VL44 adjustable pulley', '2VL40 adjustable pulley', '2VL44 adjustable pulley', 'AK series pulley', 'BK series pulley', 'Blower pulley', 'Pulley bushing', 'Shaft key stock']], ['Fan blades', ['16 inch fan blade', '18 inch fan blade', '20 inch fan blade', '22 inch fan blade', '24 inch fan blade', '26 inch fan blade', '28 inch fan blade', 'Blower wheel']]]],
  ['Gas heat', [['Ignition', ['Hot surface igniter', 'Silicon nitride igniter', 'Spark igniter', ...IGN, 'Thermocouple', 'Thermopile', 'Pilot assembly', 'Ignition control module']], ['Flame sensors', FS], ['Controls', ['Gas valve 24V', 'Gas valve 24V LP', 'Pressure switch', 'Limit switch', 'Rollout switch', 'Inducer assembly', 'Furnace control board', 'Flame rod', 'Gas flex connector', 'Gas cock 1/2', 'Sediment trap']]]],
  ['Controls and electrical', [['Controls', ['Thermostat, non-programmable', 'Thermostat, programmable', 'Thermostat, Wi-Fi', 'Thermostat guard', 'Transformer 40VA', 'Transformer 50VA', 'Transformer 75VA', 'Transformer 100VA', 'Universal control board', 'Defrost board', 'Economizer controller', 'Economizer actuator', 'Damper actuator', 'Temp sensor or thermistor', 'Duct sensor', 'Float switch safety', 'Smoke detector duct']], ['Wire (by the foot)', [...tw, ...thhn, ...cable]], ['Electrical', ['3A fuse', '5A fuse', '15A cartridge fuse', '20A cartridge fuse', '25A cartridge fuse', '30A cartridge fuse', '40A cartridge fuse', '45A cartridge fuse', '50A cartridge fuse', '60A cartridge fuse', 'Breaker 15A', 'Breaker 20A', 'Breaker 30A', 'Breaker 40A', 'Breaker 50A', 'Breaker 60A', '30A disconnect non-fused', '60A disconnect non-fused', '60A disconnect fused', '100A disconnect fused', 'Whip 1/2 x 6 ft', 'Whip 3/4 x 6 ft', 'Wire nuts', 'Terminal lugs', 'Spade terminals', 'Ring terminals', 'Butt connectors', 'Electrical tape', 'GFCI receptacle', ...LTF]]]],
  ['Refrigerant and refrigeration', [['Refrigerant (by the pound)', REFN], ['Sealed system', ['Filter drier 3/8', 'Filter drier 1/4', 'Filter drier 1/4 sweat', 'Filter drier 3/8 sweat', 'Filter drier 1/2 sweat', 'Filter drier 5/8 sweat', 'Suction drier', 'Suction line filter drier 7/8', 'TXV', 'Access fitting', 'Sight glass', 'Liquid line solenoid', 'Service valve', 'Pressure switch high', 'Pressure switch low', 'Crankcase heater', 'Compressor', 'Refrigerant oil POE', 'Refrigerant oil mineral', 'Leak sealant', 'Acid test kit']], ['Refrigeration', ['Door gasket', 'Door closer', 'Defrost heater', 'Defrost termination thermostat', 'Drain line heater', 'Door heater wire', 'Box thermometer', 'Strip curtain', 'Evaporator coil', 'Condenser coil']]]],
  ['Copper and fittings', [['Soft copper (by the foot)', soft], ['Hard copper (by the foot)', hard], ['ACR copper', ['1/4 ACR copper', '3/8 ACR copper', '1/2 ACR copper', '5/8 ACR copper', '3/4 ACR copper', '7/8 ACR copper', '1-1/8 ACR copper']], ['Line sets (by the foot)', lsets],
   ['Sweat fittings (each)', [...fit('coupling'), ...fit('90 elbow'), ...fit('street 90 elbow'), ...fit('long radius 90 elbow'), ...fit('45 elbow'), ...fit('street 45 elbow'), ...fit('tee'), ...fit('cap'), ...fit('return bend'), ...fit('repair coupling'), ...red]],
   ['Flare fittings (each)', flare], ['Access ports (each)', [...acc, 'Schrader cores', 'Schrader caps', 'Locking caps', 'Core removal tool']],
   ['Brazing', ['Brazing rod 15%', 'Brazing rod 5%', 'Brazing rod 0%', 'Silver solder 45%', 'Flux', 'Brazing paste', 'Heat block paste', 'Line set coupler kit']]]],
  ['Water, drain and swamp', [['Condensate', ['Condensate pump 115V', 'Condensate pump 230V', 'Mini split condensate pump', 'Float switch', 'Drain pan tablets', 'P-trap 3/4', '3/4 PVC fittings', '3/4 PVC 90 elbow', '3/4 PVC tee', '3/4 PVC coupling', '3/4 PVC cleanout tee', '1 inch PVC 90 elbow', 'Secondary drain pan', 'Drain line cleanout']], ['Pipe (by the foot)', ['3/4 PVC pipe', '1 inch PVC pipe', '1-1/4 PVC pipe', '3/4 CPVC pipe', '1/4 poly tubing', '3/8 vinyl drain tubing', '5/8 vinyl drain tubing']], ['Swamp cooler', ['Aspen pad set', 'Rigid media pad 12 inch', 'Swamp cooler pump 115V', 'Float valve', 'Distribution spider', 'Water line kit', 'Bleed-off kit', '2 speed motor 1/2 HP', '2 speed motor 3/4 HP', 'Pan coating']], ['Water and steam', ['Relief valve', 'Low water cutoff', 'Sight glass gasket', 'Steam trap', 'Expansion tank', 'Circulator pump', 'Water feed valve', 'Backflow preventer']]]],
  ['Duct and insulation', [['Insulation (by the foot)', ['Pipe insulation 1/4', 'Pipe insulation 3/8', 'Pipe insulation 1/2', 'Pipe insulation 5/8', 'Pipe insulation 3/4', 'Pipe insulation 7/8', 'Pipe insulation 1-1/8', 'Pipe insulation 1-3/8', 'UV line set cover']], ['Duct (by the foot)', ['Flex duct 6 inch', 'Flex duct 8 inch', 'Flex duct 10 inch', 'Flex duct 12 inch', 'Flex duct 14 inch', 'Duct wrap insulation', 'Strut channel', 'Threaded rod 3/8']], ['Duct parts', ['Duct collar 6 inch', 'Duct collar 8 inch', 'Duct collar 10 inch', 'Duct collar 12 inch', 'Register 10x6', 'Return grille 20x20', 'Return grille 20x25', 'Volume damper 8 inch', 'Duct strap']]]],
  ['Supplies', [['By amount', ['Coil cleaner', 'Evaporator coil cleaner', 'Duct mastic', 'Ice machine cleaner', 'Ice machine sanitizer']], ['Shop supplies', ['Zip ties', 'Foil tape', 'Duct tape', 'Refrigerant oil', 'Nitrogen', 'Acetylene', 'MAPP gas', 'PVC cement', 'PVC primer', 'Wire', 'Screws', 'Self-tapping screws #8 x 1/2', 'Self-tapping screws #10 x 3/4', 'Anchors', 'Leak detector solution', 'Line set tape', 'Condenser pad', 'Equipment pad', 'Rubber isolation pads', 'Silicone sealant', 'Foam gasket tape', 'Rags']]]]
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
  dryer: 'drier', filt: 'filter', brg: 'bearing', pully: 'pulley', mfd: 'uf', 'µf': 'uf', freon: 'refrigerant', puron: 'r-410a', lineset: 'line', copr: 'copper', coper: 'copper', insullation: 'insulation', insulaton: 'insulation', mastik: 'mastic', vbelt: 'belt', fsensor: 'flame' };
 const GEN = /\b(belts?|v-?belt|pleated|filters?|dual|run|capacitors?|caps?|uf|µf|mfd|round|refrigerant|freon)\b/g;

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
 /* Parts used by amount. u is the unit the app keeps it in; ways lists the other units a tech can type it in,
    with how many of the main unit one of them is (16 oz to a lb, 12 in to a ft, 128 oz to a gallon).
    pack and pn say how it is bought, like a 25 lb cylinder or a 50 ft coil, so a new stock row starts right. */
 const UNITS = { lb: { n: 'pounds', step: 0.25, ways: [['lb', 1], ['oz', 1 / 16]] }, ft: { n: 'feet', step: 1, ways: [['ft', 1], ['in', 1 / 12]] }, gal: { n: 'gallons', step: 0.25, ways: [['gal', 1], ['qt', 0.25], ['oz', 1 / 128]] } };
 const REFT = Object.fromEntries(REFS.map(([r, , c]) => [r, c]));
 const refType = n => { const m = String(n || '').toUpperCase().replace(/\s+/g, '').match(/R-?(\d{2,4}[A-Z]?)/); if (!m) return ''; const r = 'R-' + m[1]; return REFT[r] ? r : (REFS.find(([x]) => x.replace('-', '') === r.replace('-', '')) || [''])[0] };
 function measureOf(name) {
  const n = String(name || '').toLowerCase(), M = (u, k, pn, pack) => ({ u, k, pn, pack, step: UNITS[u].step, ways: UNITS[u].ways });
  if (/\boil\b|sealant|acid test|recovery|scale|gauge|charging/.test(n)) return null;
  if (/^refrigerant\b|^r-?\d{2,4}[a-z]?$/.test(n)) { const r = refType(n); return M('lb', 'ref', 'cylinder', REFT[r] || 25) }
  if (/\bline ?set\b/.test(n) && !/coupler|tape|cover/.test(n)) return M('ft', 'lineset', 'coil', 50);
  if (/soft acr copper|copper tubing|soft copper|copper coil/.test(n)) return M('ft', 'tube', 'coil', 50);
  if (/hard acr copper|acr copper$|type l copper|copper pipe/.test(n)) return M('ft', 'tube', 'stick', 20);
  if (/thermostat wire|stat wire/.test(n)) return M('ft', 'wire', 'spool', 250);
  if (/thhn|nm cable|mc cable/.test(n)) return M('ft', 'wire', 'spool', /thhn/.test(n) ? 500 : 250);
  if (/liquid tight flex$|emt conduit$/.test(n)) return M('ft', 'wire', 'roll', /emt/.test(n) ? 10 : 100);
  if (/^wire$/.test(n)) return M('ft', 'wire', 'spool', 250);
  if (/pipe insulation|line set cover/.test(n)) return M('ft', 'insul', 'piece', 6);
  if (/flex duct/.test(n)) return M('ft', 'flex', 'box', 25);
  if (/duct wrap/.test(n)) return M('ft', 'insul', 'roll', 50);
  if (/pvc pipe|cpvc pipe/.test(n)) return M('ft', 'pvc', 'stick', 10);
  if (/poly tubing|vinyl drain tubing/.test(n)) return M('ft', 'pvc', 'roll', 100);
  if (/strut channel|threaded rod/.test(n)) return M('ft', 'strut', 'stick', 10);
  if (/media roll/.test(n)) return M('ft', 'media', 'roll', 20);
  if (/coil cleaner|ice machine (cleaner|sanitizer)/.test(n)) return M('gal', 'cleaner', 'gallon', 1);
  if (/duct mastic/.test(n)) return M('gal', 'mastic', 'bucket', 2);
  return null
 }
 const CAT_ALL = CATALOG.flatMap(([c, gs]) => gs.flatMap(([g, its]) => its.map(n => ({ n, c, g }))));
 const pnOf = n => (INFO[n] && INFO[n].pn[0]) || '';
 G.DHP = { CATALOG, CAT_ALL, INFO, alsoOf, sameSize, pnOf, score, find, same, core, ck, norm, measureOf, UNITS, REFS: REFS.map(r => r[0]), refType };
})(typeof window !== 'undefined' ? window : globalThis);
