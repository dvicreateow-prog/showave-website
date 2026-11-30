/* SHOWAVE Stage AV Engineering & Export Suite (showave-stage-phase-c, 2026-11-16)
   ==========================================================================
   Computes rigging load schedules, 3-phase power balance, DMX universe audit,
   and stage inventory from stage.layout, GSL5 fixtures, Grid Tool screens,
   and the Venue geometry. Generates AutoCAD DXF (Plan + Elevation in metres),
   CSV crew schedules, and printable multi-view Engineering PDF Dossiers.

   Honesty: GSL5 fixture profiles do not carry wattage or mass; fixture & truss
   electrical/mass figures are clearly labelled typical estimates (est.),
   while Grid Tool geometry, deck module counts, and DMX addresses are exact. */
(function installShowaveStageEngineering(global) {
  'use strict';
  if (global.ShowaveStageEngineering) return;

  const num = (v, f) => Number.isFinite(Number(v)) ? Number(v) : f;
  const round = (v, d = 1) => { const k = Math.pow(10, d); return Math.round(num(v, 0) * k) / k; };
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  const FIXTURE_TYPICAL = Object.freeze({
    beam:   { label: 'Moving Beam',    watts: 480,  kg: 18,  basis: 'typical est.' },
    spot:   { label: 'Spot / Profile', watts: 750,  kg: 24,  basis: 'typical est.' },
    wash:   { label: 'Moving Wash',    watts: 450,  kg: 14,  basis: 'typical est.' },
    mover:  { label: 'Moving Head',    watts: 550,  kg: 19,  basis: 'typical est.' },
    bar:    { label: 'LED Pixel Bar',  watts: 160,  kg: 6.5, basis: 'typical est.' },
    matrix: { label: 'Matrix / Blinder', watts: 1200, kg: 12, basis: 'typical est.' },
    strobe: { label: 'Strobe',         watts: 1000, kg: 11,  basis: 'typical est.' },
    laser:  { label: 'Show Laser',     watts: 250,  kg: 8,   basis: 'typical est.' },
    par:    { label: 'PAR / Fresnel',  watts: 220,  kg: 5.5, basis: 'typical est.' },
    sfx:    { label: 'SFX Device',     watts: 600,  kg: 12,  basis: 'typical est.' },
    device: { label: 'Device',         watts: 150,  kg: 6,   basis: 'typical est.' }
  });

  function classifyFixture(fixture, model) {
    const k = model && model.kind || 'device';
    if (k === 'mover') {
      const n = String((model && model.profileName) || fixture.name || '');
      if (/beam/i.test(n)) return 'beam';
      if (/spot|profile|hybrid/i.test(n)) return 'spot';
      if (/wash/i.test(n)) return 'wash';
      return 'mover';
    }
    return FIXTURE_TYPICAL[k] ? k : 'device';
  }

  function analyze(layout, rig, gridWalls, venueBuilt, options) {
    const opts = options || {};
    const voltage = num(opts.voltage, 230); // phase-to-neutral V (230V 3-phase EU / 120V US)
    const items = (layout && layout.items) || [];
    const fixtures = (rig && rig.fixtures) || [];
    const modelOf = opts.modelFor || (() => ({ kind: 'device', profile: null, profileName: '' }));

    /* 1. LED Screens (Grid Tool + Standalone Stage Screens) */
    const screens = [];
    (gridWalls || []).forEach(wall => {
      let area = 0, cabinets = 0, pxW = 0, pxH = 0, specWatts = 0, specKg = 0;
      (wall.cards || []).forEach(card => {
        const p = card.physical || {};
        const wM = num(p.widthMm, 0) / 1000, hM = num(p.heightMm, 0) / 1000;
        const a = wM * hM;
        area += a;
        const cab = card.cabinet || {};
        const cw = Math.max(0.1, num(cab.widthMm, 500) / 1000), ch = Math.max(0.1, num(cab.heightMm, 500) / 1000);
        const cols = Math.max(1, Math.round(wM / cw)), rows = Math.max(1, Math.round(hM / ch));
        cabinets += cols * rows;
        pxW += num(card.pixelsW, Math.round(wM * 256));
        pxH = Math.max(pxH, num(card.pixelsH, Math.round(hM * 256)));
        specWatts += num(card.powerMaxW, 0) > 0 ? num(card.powerMaxW, 0) : a * 550;
        specKg += num(card.weightKg, 0) > 0 ? num(card.weightKg, 0) : a * 28;
      });
      screens.push({
        id: `wall:${wall.gridId}`, source: 'Grid Tool', name: wall.name,
        widthM: round((wall.maxX - wall.minX) / 1000, 2),
        areaSqm: round(area, 2), cabinets, pixels: `${pxW} × ${pxH}`,
        peakW: Math.round(specWatts), avgW: Math.round(specWatts * 0.42), weightKg: round(specKg, 1),
        basis: 'Grid dimensions + est. 550 W/m² & 28 kg/m²'
      });
    });
    items.filter(i => i.type === 'screen').forEach(s => {
      const w = num(s.w, 6), h = num(s.h, 3.375), area = s.shape === 'round' ? Math.PI * (w / 2) * (h / 2) : w * h;
      const cw = Math.max(0.1, num(s.cabinetW, 0.5)), ch = Math.max(0.1, num(s.cabinetH, 0.5));
      const cabinets = Math.max(1, Math.round(w / cw) * Math.round(h / ch));
      screens.push({
        id: s.id, source: 'Stage', name: s.name,
        widthM: round(w, 2), heightM: round(h, 2), areaSqm: round(area, 2), cabinets, pixels: '—',
        peakW: Math.round(area * 550), avgW: Math.round(area * 230), weightKg: round(area * 28, 1),
        basis: 'typical est. (550 W/m², 28 kg/m²)'
      });
    });

    /* 2. Trusses & Hung Structures */
    const trusses = items.filter(i => i.type === 'truss' || i.type === 'truss-circle').map(t => ({
      id: t.id, name: t.name, type: t.type,
      x: num(t.x, 0), y: num(t.y, 0), z: num(t.z, 0),
      spanM: round(t.type === 'truss-circle' ? Math.PI * num(t.w, 6) : num(t.w, 10), 2),
      selfKg: round((t.type === 'truss-circle' ? Math.PI * num(t.w, 6) : num(t.w, 10)) * 9.5, 1),
      fixtures: [], hungKg: 0, cableKg: 0, totalKg: 0, maxRatedKg: t.type === 'truss-circle' ? 600 : Math.max(400, Math.round(1400 - num(t.w, 10) * 30)),
      status: 'OK'
    }));

    /* 3. Lighting & SFX Fixtures + DMX Audit */
    const dmxUniverses = new Map();
    const lightingRows = fixtures.map(f => {
      const m = modelOf(f);
      const cls = classifyFixture(f, m);
      const spec = FIXTURE_TYPICAL[cls];
      const footprint = Math.max(1, Number(m && m.profile && m.profile.footprint) || 1);
      const u = Number(f.universe) || 1, a = Number(f.address) || 1;
      if (!dmxUniverses.has(u)) dmxUniverses.set(u, { universe: u, fixtures: 0, usedChannels: 0, maxAddr: 0, conflicts: 0, map: new Uint8Array(513) });
      const uni = dmxUniverses.get(u);
      uni.fixtures++;
      uni.usedChannels += footprint;
      uni.maxAddr = Math.max(uni.maxAddr, a + footprint - 1);
      for (let ch = a; ch < Math.min(513, a + footprint); ch++) {
        if (uni.map[ch]) { uni.conflicts++; break; }
        uni.map[ch] = 1;
      }
      // Match to closest truss if hung near it
      let trussName = 'Floor / Independent';
      let bestTruss = null, bestDist = 1.6;
      const fp = f.position || { x: 0, y: 0, z: 0 };
      trusses.forEach(tr => {
        const dz = Math.abs(fp.z - tr.z);
        if (dz > 1.2) return;
        const d = tr.type === 'truss-circle'
          ? Math.abs(Math.hypot(fp.x - tr.x, fp.y - tr.y) - num(items.find(i => i.id === tr.id)?.w, 6) / 2)
          : Math.abs(fp.y - tr.y) + Math.max(0, Math.abs(fp.x - tr.x) - tr.spanM / 2);
        if (d < bestDist) { bestDist = d; bestTruss = tr; }
      });
      if (bestTruss) {
        bestTruss.fixtures.push(f.id);
        bestTruss.hungKg += spec.kg;
        trussName = bestTruss.name;
      } else if (fp.z >= 2.2) {
        trussName = 'Roof / Rigging';
      }
      return {
        id: f.id, name: f.name, profileName: (m && m.profileName) || cls, clsLabel: spec.label,
        universe: u, address: a, footprint, truss: trussName,
        x: round(fp.x, 2), y: round(fp.y, 2), z: round(fp.z, 2),
        watts: spec.watts, kg: spec.kg, basis: spec.basis
      };
    });

    trusses.forEach(tr => {
      tr.cableKg = round(tr.hungKg * 0.15, 1);
      tr.totalKg = round(tr.selfKg + tr.hungKg + tr.cableKg, 1);
      const pct = tr.totalKg / Math.max(1, tr.maxRatedKg);
      tr.status = pct > 0.95 ? 'Over' : pct > 0.75 ? 'Check' : 'OK';
    });

    /* 4. Audio Line Arrays + Venue Equipment */
    const audioArrays = items.filter(i => i.type === 'line-array').map(a => {
      const boxes = Math.round(num(a.boxes, 8));
      const boxKg = 56, bumperKg = 48, riggingKg = 24;
      const totalKg = round(boxes * boxKg + bumperKg + riggingKg, 1);
      const avgW = boxes * 750, peakW = boxes * 1500;
      return { id: a.id, name: a.name, boxes, splay: num(a.splay, 1.5), trimZ: round(a.z, 2), totalKg, avgW, peakW, basis: 'typical est. (56 kg & 750 W avg/box)' };
    });

    /* 5. 3-Phase Power Balance (L1 / L2 / L3) */
    const loadItems = [];
    screens.forEach(s => loadItems.push({ name: `LED: ${s.name}`, category: 'Video', watts: s.peakW, avgWatts: s.avgW }));
    lightingRows.forEach(l => loadItems.push({ name: `LX: ${l.name}`, category: 'Lighting', watts: l.watts, avgWatts: Math.round(l.watts * 0.65) }));
    audioArrays.forEach(a => loadItems.push({ name: `PA: ${a.name}`, category: 'Audio', watts: a.peakW, avgWatts: a.avgW }));
    items.filter(i => i.type === 'sfx').forEach(e => loadItems.push({ name: `SFX: ${e.name}`, category: 'SFX', watts: 600, avgWatts: 200 }));
    loadItems.sort((a, b) => b.watts - a.watts);
    const phases = [
      { name: 'L1', watts: 0, avgWatts: 0, amps: 0, circuits: [] },
      { name: 'L2', watts: 0, avgWatts: 0, amps: 0, circuits: [] },
      { name: 'L3', watts: 0, avgWatts: 0, amps: 0, circuits: [] }
    ];
    loadItems.forEach(item => {
      const target = phases.slice().sort((a, b) => a.watts - b.watts)[0];
      target.watts += item.watts;
      target.avgWatts += item.avgWatts;
      target.circuits.push(item);
    });
    phases.forEach(p => { p.amps = round(p.watts / Math.max(100, voltage), 1); p.kw = round(p.watts / 1000, 2); });
    const maxPhaseW = Math.max(...phases.map(p => p.watts)), minPhaseW = Math.min(...phases.map(p => p.watts));
    const imbalancePct = maxPhaseW > 0 ? round((maxPhaseW - minPhaseW) / maxPhaseW * 100, 1) : 0;
    const distros = items.filter(i => i.type === 'distro').map(d => ({ name: d.name, phases: Math.round(num(d.phases, 3)), amps: Math.round(num(d.amps, 63)), maxW: Math.round(num(d.phases, 3)) * Math.round(num(d.amps, 63)) * voltage }));
    const totalPeakW = loadItems.reduce((s, x) => s + x.watts, 0);
    const totalAvgW = loadItems.reduce((s, x) => s + x.avgWatts, 0);
    const totalDistroCapW = distros.reduce((s, d) => s + d.maxW, 0);
    const totalStageWeightKg = round(
      screens.reduce((s, x) => s + x.weightKg, 0) +
      trusses.reduce((s, x) => s + x.totalKg, 0) +
      lightingRows.filter(l => l.truss === 'Floor / Independent' || l.truss === 'Roof / Rigging').reduce((s, l) => s + l.kg, 0) +
      audioArrays.reduce((s, x) => s + x.totalKg, 0),
      1
    );

    const vStats = (venueBuilt && venueBuilt.stats) || {};
    return {
      voltage,
      screens,
      trusses,
      lightingRows,
      audioArrays,
      distros,
      dmxUniverses: [...dmxUniverses.values()].map(u => ({ universe: u.universe, fixtures: u.fixtures, usedChannels: u.usedChannels, maxAddr: u.maxAddr, conflicts: u.conflicts })),
      power: { phases, totalPeakKw: round(totalPeakW / 1000, 2), totalAvgKw: round(totalAvgW / 1000, 2), imbalancePct, totalDistroCapKw: round(totalDistroCapW / 1000, 2) },
      totals: {
        screens: screens.length,
        screenSqm: round(screens.reduce((s, x) => s + x.areaSqm, 0), 2),
        cabinets: screens.reduce((s, x) => s + x.cabinets, 0),
        fixtures: lightingRows.length,
        trusses: trusses.length,
        rigWeightKg: totalStageWeightKg,
        deckCount: vStats.deckCount || 0,
        deckAreaSqm: vStats.deckAreaSqm || 0,
        moduleLabel: vStats.moduleLabel || '',
        barrierCount: vStats.barrierCount || 0,
        towerCount: vStats.towerCount || 0,
        trussMeters: vStats.trussMeters || 0,
        crowdCount: venueBuilt && venueBuilt.crowd ? venueBuilt.crowd.length : 0
      }
    };
  }

  /* --------------------------------------------------------------- AutoCAD DXF (Plan + Elevation in m) */
  function exportDXF(analysis, layout, gridWalls, rig) {
    const out = [];
    const add = (...lines) => lines.forEach(l => out.push(String(l)));
    const layerLine = (layer, x1, y1, x2, y2, color) => add(0, 'LINE', 8, layer, 62, color || 7, 10, x1.toFixed(4), 20, y1.toFixed(4), 30, '0.0', 11, x2.toFixed(4), 21, y2.toFixed(4), 31, '0.0');
    const layerRect = (layer, cx, cy, w, h, color) => {
      const x0 = cx - w / 2, x1 = cx + w / 2, y0 = cy - h / 2, y1 = cy + h / 2;
      layerLine(layer, x0, y0, x1, y0, color); layerLine(layer, x1, y0, x1, y1, color);
      layerLine(layer, x1, y1, x0, y1, color); layerLine(layer, x0, y1, x0, y0, color);
    };
    const layerCircle = (layer, cx, cy, r, color) => add(0, 'CIRCLE', 8, layer, 62, color || 7, 10, cx.toFixed(4), 20, cy.toFixed(4), 30, '0.0', 40, Math.max(0.05, r).toFixed(4));
    const layerText = (layer, x, y, h, txt, color) => add(0, 'TEXT', 8, layer, 62, color || 7, 10, x.toFixed(4), 20, y.toFixed(4), 30, '0.0', 40, h.toFixed(3), 1, String(txt).replace(/[\r\n]+/g, ' '));

    add(0, 'SECTION', 2, 'HEADER', 9, '$INSUNITS', 70, 6, 0, 'ENDSEC'); // 6 = metres
    add(0, 'SECTION', 2, 'ENTITIES');

    const elevOffsetY = -42; // Front elevation sits cleanly below Top Plan
    layerText('TEXT_LABELS', -12, 16, 0.7, 'TOP PLAN (METRES)', 3);
    layerText('TEXT_LABELS', -12, elevOffsetY + 14, 0.7, 'FRONT ELEVATION (METRES)', 3);
    layerLine('FOH_BARRIER', -20, elevOffsetY, 20, elevOffsetY, 8); // Stage zero ground datum

    const items = (layout && layout.items) || [];
    const fixtures = (rig && rig.fixtures) || [];

    // Venue main deck outline in Plan & Elevation
    const v = layout && layout.venue;
    if (v && v.type && v.type !== 'none' && global.ShowaveStageVenue) {
      const built = global.ShowaveStageVenue.build(v, {});
      (built.surfaces || []).forEach(s => {
        const w = s.x1 - s.x0, d = s.y1 - s.y0, cx = (s.x0 + s.x1) / 2, cy = (s.y0 + s.y1) / 2;
        layerRect('STAGE_DECK', cx, cy, w, d, 8);
        layerRect('STAGE_DECK', cx, elevOffsetY + s.z / 2, w, s.z, 8);
      });
    }

    items.forEach(it => {
      const x = num(it.x, 0), y = num(it.y, 0), z = num(it.z, 0);
      if (it.type === 'platform' || it.type === 'booth' || it.type === 'podium') {
        layerRect('STAGE_DECK', x, y, num(it.w, 2), num(it.d, 2), 8);
        layerRect('STAGE_DECK', x, elevOffsetY + z + num(it.h, 1) / 2, num(it.w, 2), num(it.h, 1), 8);
        layerText('TEXT_LABELS', x, y, 0.3, it.name, 7);
      } else if (it.type === 'truss') {
        const w = num(it.w, 10), s = num(it.size, 0.29);
        layerRect('TRUSS', x, y, w, s, 4);
        layerRect('TRUSS', x, elevOffsetY + z + s / 2, w, s, 4);
        layerText('TEXT_LABELS', x - w / 2, elevOffsetY + z + s + 0.25, 0.28, `${it.name} (${w}m @ ${z.toFixed(1)}m)`, 4);
      } else if (it.type === 'truss-circle') {
        const r = num(it.w, 6) / 2, s = num(it.size, 0.29);
        layerCircle('TRUSS', x, y, r, 4);
        layerRect('TRUSS', x, elevOffsetY + z + s / 2, r * 2, s, 4);
      } else if (it.type === 'truss-tower') {
        const s = num(it.size, 0.29), h = num(it.h, 6.8);
        layerRect('TRUSS', x, y, s, s, 4);
        layerRect('TRUSS', x, elevOffsetY + z + h / 2, s, h, 4);
      } else if (it.type === 'screen') {
        const w = num(it.w, 6), h = num(it.h, 3.375);
        layerRect('LED_SCREENS', x, y, w, 0.15, 5);
        layerRect('LED_SCREENS', x, elevOffsetY + z + h / 2, w, h, 5);
        layerText('TEXT_LABELS', x - w / 2, elevOffsetY + z + h + 0.25, 0.28, `${it.name} (${w}x${h}m)`, 5);
      } else if (it.type === 'line-array') {
        const h = num(it.boxes, 8) * 0.36;
        layerRect('AUDIO_PA', x, y, 1.05, 0.6, 3);
        layerRect('AUDIO_PA', x, elevOffsetY + z - h / 2, 1.05, h, 3);
      }
    });

    (gridWalls || []).forEach(wall => {
      if (wall.place && wall.place.hidden) return;
      const w = (wall.maxX - wall.minX) / 1000, wx = num(wall.place?.x, 0), wy = num(wall.place?.y, 4.4), wz = num(wall.place?.z, 1.6);
      layerRect('LED_SCREENS', wx, wy, w, 0.18, 6);
      layerText('TEXT_LABELS', wx - w / 2, wy + 0.4, 0.35, `GRID: ${wall.name} (${w.toFixed(2)}m)`, 6);
      (wall.cards || []).forEach(c => {
        const p = c.physical, cw = p.widthMm / 1000, ch = p.heightMm / 1000;
        const midX = (wall.minX + wall.maxX) / 2;
        const cx = wx + (+p.xMm + cw * 500 - midX) / 1000;
        const cz = wz + (wall.maxY - (+p.yMm + ch * 500)) / 1000;
        layerRect('LED_SCREENS', cx, elevOffsetY + cz, cw, ch, 6);
      });
    });

    fixtures.forEach(f => {
      const p = f.position || { x: 0, y: 0, z: 0 };
      layerCircle('LIGHTING', num(p.x, 0), num(p.y, 0), 0.18, 2);
      layerCircle('LIGHTING', num(p.x, 0), elevOffsetY + num(p.z, 0), 0.16, 2);
    });

    add(0, 'ENDSEC', 0, 'EOF');
    return out.join('\n') + '\n';
  }

  /* --------------------------------------------------------------- CSV Schedule */
  function exportCSV(analysis, showTitle) {
    const lines = [];
    const row = (...cols) => lines.push(cols.map(c => `"${String(c == null ? '' : c).replace(/"/g, '""')}"`).join(','));
    row('SHOWAVE Stage Engineering Schedule', showTitle || 'Untitled Show', new Date().toISOString());
    lines.push('');
    row('SUMMARY', 'Metric', 'Value', 'Basis');
    row('Summary', 'LED Screens', `${analysis.totals.screens} walls (${analysis.totals.screenSqm} m², ${analysis.totals.cabinets} cabinets)`, 'Exact geometry');
    row('Summary', 'Lighting Fixtures', analysis.totals.fixtures, 'GSL5 Patch');
    row('Summary', 'Estimated Rig Weight', `${analysis.totals.rigWeightKg} kg (${Math.round(analysis.totals.rigWeightKg * 2.205)} lbs)`, 'Typical fixture/screen estimates');
    row('Summary', 'Total Peak Power', `${analysis.power.totalPeakKw} kW (${analysis.voltage}V 3-Phase)`, 'Typical estimates');
    row('Summary', 'Phase Imbalance', `${analysis.power.imbalancePct}%`, 'Greedy L1/L2/L3 distribution');
    lines.push('');
    row('DMX PATCH', 'Fixture', 'Type', 'Universe', 'Address', 'Channels', 'Truss / Mount', 'X (m)', 'Y (m)', 'Z (m)', 'Est. Watts', 'Est. Weight (kg)');
    analysis.lightingRows.forEach(l => row('Patch', l.name, l.profileName, l.universe, l.address, l.footprint, l.truss, l.x, l.y, l.z, l.watts, l.kg));
    lines.push('');
    row('RIGGING LOADS', 'Structure', 'Span (m)', 'Fixtures', 'Self (kg)', 'Hung (kg)', 'Cable +15% (kg)', 'Total (kg)', 'Advisory Limit (kg)', 'Status');
    analysis.trusses.forEach(t => row('Truss', t.name, t.spanM, t.fixtures.length, t.selfKg, t.hungKg, t.cableKg, t.totalKg, t.maxRatedKg, t.status));
    lines.push('');
    row('3-PHASE POWER', 'Phase', 'Peak Watts', 'Avg Watts', 'Current (A)', 'Circuits');
    analysis.power.phases.forEach(p => row('Power', p.name, p.watts, p.avgWatts, p.amps, p.circuits.length));
    return lines.join('\r\n') + '\r\n';
  }

  /* --------------------------------------------------------------- Printable Multi-View PDF Dossier */
  function openDossierPrint(analysis, viewImages, showTitle) {
    const win = global.open('', '_blank', 'width=1100,height=850');
    if (!win) return false;
    const viewsHtml = (viewImages || []).map(v => `<figure class="shot"><img src="${v.dataUrl}" alt="${esc(v.label)}"><figcaption>${esc(v.label)}</figcaption></figure>`).join('');
    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(showTitle || 'SHOWAVE')} — AV Engineering Dossier</title>
<style>
  @page { size: A4 landscape; margin: 12mm; }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 24px; font: 12px/1.45 "Segoe UI", system-ui, sans-serif; color: #161b26; background: #fff; }
  header { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2px solid #0067c8; padding-bottom: 10px; margin-bottom: 16px; }
  header small { display: block; color: #5b677a; font-weight: 700; letter-spacing: .1em; text-transform: uppercase; font-size: 10px; }
  header h1 { margin: 2px 0 0; font-size: 20px; }
  .actions { display: flex; gap: 8px; }
  .actions button { padding: 7px 14px; border: 1px solid #0067c8; border-radius: 6px; background: #0067c8; color: #fff; font: inherit; font-weight: 600; cursor: pointer; }
  .kpis { display: grid; grid-template-columns: repeat(5, 1fr); gap: 10px; margin-bottom: 16px; }
  .kpi { padding: 10px; border: 1px solid #d5dde8; border-radius: 6px; background: #f7f9fc; }
  .kpi small { display: block; color: #5b677a; font-size: 10px; font-weight: 700; text-transform: uppercase; }
  .kpi strong { font-size: 16px; color: #0e1420; }
  .shots { display: grid; grid-template-columns: repeat(2, 1fr); gap: 12px; margin-bottom: 18px; page-break-after: always; }
  .shot { margin: 0; border: 1px solid #d5dde8; border-radius: 6px; overflow: hidden; background: #0b0e14; }
  .shot img { display: block; width: 100%; height: 220px; object-fit: cover; }
  .shot figcaption { padding: 6px 10px; background: #f1f5fa; color: #161b26; font-weight: 600; font-size: 11px; border-top: 1px solid #d5dde8; }
  h2 { margin: 16px 0 6px; font-size: 14px; border-bottom: 1px solid #d5dde8; padding-bottom: 4px; color: #0e1420; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 14px; font-size: 11px; }
  th, td { border: 1px solid #d5dde8; padding: 5px 7px; text-align: left; }
  th { background: #eef3f9; font-weight: 700; }
  .num { text-align: right; font-variant-numeric: tabular-nums; }
  .note { color: #5b677a; font-size: 10.5px; margin-top: 8px; }
  @media print { .actions { display: none; } body { padding: 0; } }
</style></head><body>
<header>
  <div><small>SHOWAVE STAGE · AV PRODUCTION &amp; ENGINEERING DOSSIER</small><h1>${esc(showTitle || 'Untitled Show')}</h1></div>
  <div class="actions"><button onclick="window.print()">Print / Save PDF</button></div>
</header>
<div class="kpis">
  <div class="kpi"><small>LED Screens</small><strong>${analysis.totals.screens} (${analysis.totals.screenSqm} m²)</strong></div>
  <div class="kpi"><small>Lighting Rig</small><strong>${analysis.totals.fixtures} fixtures</strong></div>
  <div class="kpi"><small>Est. Suspended + Screen Mass</small><strong>${analysis.totals.rigWeightKg} kg</strong></div>
  <div class="kpi"><small>3-Phase Peak Load (${analysis.voltage}V)</small><strong>${analysis.power.totalPeakKw} kW</strong></div>
  <div class="kpi"><small>Stage Deck Modules</small><strong>${analysis.totals.deckCount || 'Custom'} (${analysis.totals.deckAreaSqm} m²)</strong></div>
</div>
<section class="shots">${viewsHtml}</section>
<h2>1. 3-Phase Electrical Power Distribution (${analysis.voltage}V / Phase)</h2>
<table><thead><tr><th>Phase</th><th class="num">Peak (kW)</th><th class="num">Avg (kW)</th><th class="num">Current (A)</th><th class="num">Circuits</th></tr></thead><tbody>
${analysis.power.phases.map(p => `<tr><td><strong>${esc(p.name)}</strong></td><td class="num">${p.kw}</td><td class="num">${round(p.avgWatts / 1000, 2)}</td><td class="num">${p.amps} A</td><td class="num">${p.circuits.length}</td></tr>`).join('')}
</tbody></table>
<h2>2. Rigging &amp; Truss Load Schedule (Est.)</h2>
<table><thead><tr><th>Truss</th><th class="num">Span</th><th class="num">Fixtures</th><th class="num">Self Weight</th><th class="num">Hung + 15% Cable</th><th class="num">Total Est.</th><th>Advisory</th></tr></thead><tbody>
${analysis.trusses.length ? analysis.trusses.map(t => `<tr><td>${esc(t.name)}</td><td class="num">${t.spanM} m</td><td class="num">${t.fixtures.length}</td><td class="num">${t.selfKg} kg</td><td class="num">${round(t.hungKg + t.cableKg, 1)} kg</td><td class="num"><strong>${t.totalKg} kg</strong></td><td>${esc(t.status)} (vs ${t.maxRatedKg} kg typ.)</td></tr>`).join('') : '<tr><td colspan="7">No trusses placed in Stage.</td></tr>'}
</tbody></table>
<h2>3. LED Video Walls</h2>
<table><thead><tr><th>Screen</th><th>Source</th><th class="num">Width</th><th class="num">Area</th><th class="num">Cabinets</th><th class="num">Est. Peak Power</th><th class="num">Est. Weight</th></tr></thead><tbody>
${analysis.screens.length ? analysis.screens.map(s => `<tr><td>${esc(s.name)}</td><td>${esc(s.source)}</td><td class="num">${s.widthM} m</td><td class="num">${s.areaSqm} m²</td><td class="num">${s.cabinets}</td><td class="num">${s.peakW} W</td><td class="num">${s.weightKg} kg</td></tr>`).join('') : '<tr><td colspan="7">No LED screens.</td></tr>'}
</tbody></table>
<h2>4. Lighting &amp; DMX512 Patch (${analysis.lightingRows.length} fixtures)</h2>
<table><thead><tr><th>Fixture</th><th>Model</th><th class="num">Univ.Addr</th><th class="num">Ch</th><th>Mount / Truss</th><th class="num">X / Y / Z (m)</th><th class="num">Est. W / kg</th></tr></thead><tbody>
${analysis.lightingRows.length ? analysis.lightingRows.map(l => `<tr><td>${esc(l.name)}</td><td>${esc(l.profileName)}</td><td class="num">${l.universe}.${l.address}</td><td class="num">${l.footprint}</td><td>${esc(l.truss)}</td><td class="num">${l.x} / ${l.y} / ${l.z}</td><td class="num">${l.watts}W · ${l.kg}kg</td></tr>`).join('') : '<tr><td colspan="7">No fixtures patched in GSL5.</td></tr>'}
</tbody></table>
<p class="note">Note: Geometry, deck counts, and DMX addresses reflect the live SHOWAVE Stage and GSL5 patch. Electrical wattage and mechanical weights marked "est." are typical class estimates when fixture personalities do not specify them; verify final rigging loads against certified truss manufacturer tables and a licensed rigger before installation.</p>
</body></html>`;
    win.document.open();
    win.document.write(html);
    win.document.close();
    return true;
  }

  global.ShowaveStageEngineering = Object.freeze({ analyze, exportDXF, exportCSV, openDossierPrint, FIXTURE_TYPICAL });
})(typeof window !== 'undefined' ? window : globalThis);
