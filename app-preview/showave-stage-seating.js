/* SHOWAVE Stage seating (kit seating, 2026-11-18)
   ==========================================================================
   Conference and function seating as blocks a planner places like any other
   stage item: theatre rows with aisles, classroom tables, banquet rounds,
   cabaret half-rounds, a U-shape, a boardroom table and a row of VIP sofas.

   This file is geometry only. plan(item) says where every chair, table and
   sofa of a block stands in the block's own frame (X across, +Y towards the
   stage, Z up, the origin at the centre of the block on the floor) and how
   big the block is. draw(plan, item, shapes) builds the furniture from the
   Stage's own boxes and cylinders. people(plan, item) seats 3D people on
   the seats. No page and no renderer are touched here.

   An angle "a" is the way a seat faces: 0 faces +Y (the stage), and it turns
   towards -X as it grows, the same way a stage item's Turn does. */
(function installShowaveStageSeating(global) {
  'use strict';
  const num = (v, f) => (Number.isFinite(Number(v)) ? Number(v) : f);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, num(v, a)));
  const whole = (v, a, b) => Math.round(clamp(v, a, b));
  const hash = (a, b) => { const s = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return s - Math.floor(s); };
  const rgb = hex => { const m = /^#([0-9a-f]{6})$/i.exec(String(hex || '').trim()); if (!m) return null; const n = parseInt(m[1], 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; };
  const shade = (c, k) => [Math.min(1, c[0] * k), Math.min(1, c[1] * k), Math.min(1, c[2] * k)];
  const turn = (ox, oy, a) => [ox * Math.cos(a) - oy * Math.sin(a), ox * Math.sin(a) + oy * Math.cos(a)];

  const LAYOUTS = Object.freeze([['theatre', 'Theatre rows'], ['classroom', 'Classroom'], ['banquet', 'Banquet rounds'], ['cabaret', 'Cabaret'], ['ushape', 'U-shape'], ['boardroom', 'Boardroom'], ['vip', 'VIP sofas']]);
  const CHAIRS = Object.freeze([['banquet', 'Banquet chair'], ['covered', 'Chair with a cover'], ['conference', 'Conference chair'], ['ladder', 'Ladder-back chair']]);
  /* What a new block of each layout starts with. Theatre and banquet start in the colours of a dressed function hall:
     gold banquet chairs in rows, white cloths and covered chairs at the rounds. */
  const DEFAULTS = Object.freeze({
    theatre: Object.freeze({ rows: 10, seats: 20, aisles: 1, aisleW: 1.5, seatPitch: 0.55, rowPitch: 0.95, chair: 'banquet', chairColor: '#c59a1e', padColor: '#e2b93b' }),
    classroom: Object.freeze({ rows: 5, tables: 4, perTable: 3, aisles: 1, aisleW: 1.5, rowPitch: 1.6, chair: 'conference', chairColor: '#1d1e22', padColor: '#2b3140', clothColor: '#f1efe9' }),
    banquet: Object.freeze({ across: 4, deep: 3, perTable: 10, tableD: 1.8, gap: 1.6, chair: 'covered', chairColor: '#f4f1ea', padColor: '#f4f1ea', clothColor: '#ffffff', centre: true }),
    cabaret: Object.freeze({ across: 4, deep: 3, perTable: 6, tableD: 1.8, gap: 1.6, chair: 'covered', chairColor: '#f4f1ea', padColor: '#f4f1ea', clothColor: '#ffffff', centre: true }),
    ushape: Object.freeze({ side: 8, base: 6, seatPitch: 0.65, chair: 'conference', chairColor: '#1d1e22', padColor: '#2b3140', clothColor: '#f1efe9' }),
    boardroom: Object.freeze({ side: 8, ends: 1, seatPitch: 0.65, chair: 'conference', chairColor: '#1d1e22', padColor: '#2b3140', clothColor: '#4a3524' }),
    vip: Object.freeze({ sofas: 4, perSofa: 2, gap: 0.5, chairColor: '#efe9dd', clothColor: '#3a2c20' })
  });
  /* The fields a layout uses, in the order its panel shows them: [key, label, step, least, most]. */
  const FIELDS = Object.freeze({
    theatre: [['rows', 'Rows', 1, 1, 60], ['seats', 'Seats in a row', 1, 1, 80], ['aisles', 'Aisles', 1, 0, 4], ['aisleW', 'Aisle width', 0.1, 0.6, 4], ['seatPitch', 'Seat spacing', 0.01, 0.45, 1.2], ['rowPitch', 'Row spacing', 0.05, 0.75, 2.5]],
    classroom: [['rows', 'Rows', 1, 1, 40], ['tables', 'Tables in a row', 1, 1, 20], ['perTable', 'Seats at a table', 1, 1, 4], ['aisles', 'Aisles', 1, 0, 4], ['aisleW', 'Aisle width', 0.1, 0.6, 4], ['rowPitch', 'Row spacing', 0.05, 1.2, 3]],
    banquet: [['across', 'Tables across', 1, 1, 20], ['deep', 'Tables deep', 1, 1, 20], ['perTable', 'Seats at a table', 1, 2, 12], ['tableD', 'Table size', 0.1, 0.9, 2.4], ['gap', 'Space between', 0.1, 0.3, 4]],
    cabaret: [['across', 'Tables across', 1, 1, 20], ['deep', 'Tables deep', 1, 1, 20], ['perTable', 'Seats at a table', 1, 2, 8], ['tableD', 'Table size', 0.1, 0.9, 2.4], ['gap', 'Space between', 0.1, 0.3, 4]],
    ushape: [['side', 'Seats on a side', 1, 1, 30], ['base', 'Seats at the end', 1, 1, 30], ['seatPitch', 'Seat spacing', 0.01, 0.55, 1.2]],
    boardroom: [['side', 'Seats on a side', 1, 1, 30], ['ends', 'Seats at each end', 1, 0, 2], ['seatPitch', 'Seat spacing', 0.01, 0.55, 1.2]],
    vip: [['sofas', 'Sofas', 1, 1, 30], ['perSofa', 'Seats on a sofa', 1, 1, 3], ['gap', 'Space between', 0.1, 0.1, 3]]
  });
  const SEAT = 0.46, COVERED_SEAT = 0.44, SOFA_SEAT = 0.5, TABLE = 0.74, TRESTLE = 0.6, BOARD = 1.2;
  /* What people at a conference or a dinner wear: dark suits and dresses, shirts, and some strong colour. */
  const CLOTHES = Object.freeze([[0.05, 0.06, 0.09], [0.08, 0.09, 0.14], [0.16, 0.16, 0.18], [0.3, 0.3, 0.32], [0.72, 0.72, 0.7], [0.8, 0.78, 0.72], [0.35, 0.05, 0.07], [0.05, 0.2, 0.42],
    [0.07, 0.3, 0.18], [0.62, 0.42, 0.04], [0.55, 0.2, 0.1], [0.45, 0.12, 0.3], [0.6, 0.25, 0.05], [0.12, 0.3, 0.32], [0.03, 0.03, 0.035], [0.5, 0.06, 0.07], [0.7, 0.7, 0.68], [0.1, 0.1, 0.12]]);

  /* n places across at one spacing, cut into (aisles + 1) groups as equal as they can be with an aisle between groups,
     centred on 0. */
  function across(n, aisles, pitch, aisleW) {
    const groups = Math.max(1, Math.min(aisles + 1, n)), base = Math.floor(n / groups), extra = n % groups, list = [];
    let x = 0;
    for (let g = 0; g < groups; g++) {
      const size = base + (g < extra ? 1 : 0);
      for (let i = 0; i < size; i++) { list.push(x + pitch / 2); x += pitch; }
      if (g < groups - 1) x += aisleW;
    }
    return { list: list.map(v => v - x / 2), width: x, aisles: groups - 1 };
  }

  function plan(raw) {
    const item = raw && typeof raw === 'object' ? raw : {}, layout = DEFAULTS[item.layout] ? item.layout : 'theatre', d = DEFAULTS[layout];
    const lim = {}; FIELDS[layout].forEach(f => { lim[f[0]] = f; });
    const get = key => { const f = lim[key], v = item[key] == null ? d[key] : item[key]; return f[2] >= 1 ? whole(v, f[3], f[4]) : clamp(v, f[3], f[4]); };
    const out = { layout, w: 0, d: 0, chairs: [], tables: [], sofas: [], lows: [], aisles: 0 };
    const chairStyle = layout === 'vip' ? '' : (CHAIRS.some(c => c[0] === item.chair) ? item.chair : d.chair), h = chairStyle === 'covered' ? COVERED_SEAT : SEAT;
    const chair = (x, y, a) => out.chairs.push({ x, y, a, h });
    /* A block may carry its own arrangement (places, 2026-11-26): [x, y, turn] per chair for theatre, per table for
       banquet or cabaret, in the block's frame. Template halls use it for the hall's own layouts, chair for chair. */
    const places = Array.isArray(item.places) && (layout === 'theatre' || layout === 'banquet' || layout === 'cabaret')
      ? item.places.slice(0, 4000).filter(q => Array.isArray(q) && Number.isFinite(+q[0]) && Number.isFinite(+q[1])).map(q => [+q[0], +q[1], Number.isFinite(+q[2]) ? +q[2] : 0]) : [];
    if (places.length) {
      const round = layout !== 'theatre', per = round ? get('perTable') : 1, td = round ? get('tableD') : 0, reach = round ? td / 2 + 0.62 : 0.3;
      const span = layout === 'cabaret' ? Math.PI * 220 / 180 : Math.PI * 2, from = layout === 'cabaret' ? -Math.PI / 2 - span / 2 : -Math.PI / 2;
      places.forEach(([x, y, a]) => {
        if (!round) return chair(x, y, a);
        out.tables.push({ kind: 'round', x, y, d: td, centre: item.centre == null ? d.centre !== false : item.centre !== false });
        for (let k = 0; k < per; k++) { const t = from + a + span * (k + 0.5) / per; chair(x + (td / 2 + 0.32) * Math.cos(t), y + (td / 2 + 0.32) * Math.sin(t), Math.atan2(Math.cos(t), -Math.sin(t))); }
      });
      out.w = 2 * Math.max(...places.map(q => Math.abs(q[0]))) + 2 * reach; out.d = 2 * Math.max(...places.map(q => Math.abs(q[1]))) + 2 * reach; out.custom = true;
    } else if (layout === 'theatre') {
      const rows = get('rows'), xs = across(get('seats'), get('aisles'), get('seatPitch'), get('aisleW')), rp = get('rowPitch'), depth = (rows - 1) * rp + 0.6;
      for (let r = 0; r < rows; r++) xs.list.forEach(x => chair(x, depth / 2 - 0.3 - r * rp, 0));
      out.w = xs.width; out.d = depth; out.aisles = xs.aisles;
    } else if (layout === 'classroom') {
      const rows = get('rows'), per = get('perTable'), length = Math.max(1.2, per * 0.6), xs = across(get('tables'), get('aisles'), length, get('aisleW')), rp = get('rowPitch'), depth = (rows - 1) * rp + TRESTLE + 0.6;
      for (let r = 0; r < rows; r++) {
        const ty = depth / 2 - TRESTLE / 2 - r * rp;
        xs.list.forEach(tx => {
          out.tables.push({ kind: 'rect', x: tx, y: ty, l: length, w: TRESTLE, a: 0 });
          for (let i = 0; i < per; i++) chair(tx - length / 2 + length * (i + 0.5) / per, ty - TRESTLE / 2 - 0.35, 0);
        });
      }
      out.w = xs.width; out.d = depth; out.aisles = xs.aisles;
    } else if (layout === 'banquet' || layout === 'cabaret') {
      const nx = get('across'), ny = get('deep'), per = get('perTable'), td = get('tableD'), reach = td / 2 + 0.62, pitch = 2 * reach + get('gap');
      /* A cabaret table keeps the side that faces the stage open: its chairs sit on the arc at the back. */
      const span = layout === 'cabaret' ? Math.PI * 220 / 180 : Math.PI * 2, from = layout === 'cabaret' ? -Math.PI / 2 - span / 2 : -Math.PI / 2;
      out.w = (nx - 1) * pitch + 2 * reach; out.d = (ny - 1) * pitch + 2 * reach;
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
        const cx = -out.w / 2 + reach + i * pitch, cy = out.d / 2 - reach - j * pitch;
        out.tables.push({ kind: 'round', x: cx, y: cy, d: td, centre: item.centre == null ? d.centre !== false : item.centre !== false });
        for (let k = 0; k < per; k++) { const t = from + span * (k + 0.5) / per; chair(cx + (td / 2 + 0.32) * Math.cos(t), cy + (td / 2 + 0.32) * Math.sin(t), Math.atan2(Math.cos(t), -Math.sin(t))); }
      }
    } else if (layout === 'ushape') {
      /* Open towards the stage: a table across the end, an arm up each side, chairs round the outside. */
      const side = get('side'), base = get('base'), sp = get('seatPitch'), lb = base * sp, la = side * sp, y0 = -(TRESTLE + la - 0.6) / 2;
      out.tables.push({ kind: 'rect', x: 0, y: y0 + TRESTLE / 2, l: lb + 2 * TRESTLE, w: TRESTLE, a: 0 });
      [-1, 1].forEach(sx => out.tables.push({ kind: 'rect', x: sx * (lb / 2 + TRESTLE / 2), y: y0 + TRESTLE + la / 2, l: la, w: TRESTLE, a: Math.PI / 2 }));
      for (let i = 0; i < base; i++) chair(-lb / 2 + sp * (i + 0.5), y0 - 0.35, 0);
      for (let i = 0; i < side; i++) { chair(-(lb / 2 + TRESTLE + 0.35), y0 + TRESTLE + sp * (i + 0.5), -Math.PI / 2); chair(lb / 2 + TRESTLE + 0.35, y0 + TRESTLE + sp * (i + 0.5), Math.PI / 2); }
      out.w = lb + 2 * TRESTLE + 1.2; out.d = TRESTLE + la + 0.6;
    } else if (layout === 'boardroom') {
      const side = get('side'), ends = get('ends'), sp = get('seatPitch'), length = side * sp + (ends ? 0.3 : 0);
      out.tables.push({ kind: 'rect', x: 0, y: 0, l: length, w: BOARD, a: 0, wood: true });
      for (let i = 0; i < side; i++) { const x = -side * sp / 2 + sp * (i + 0.5); chair(x, -(BOARD / 2 + 0.35), 0); chair(x, BOARD / 2 + 0.35, Math.PI); }
      for (let i = 0; i < ends; i++) { const y = ends === 1 ? 0 : (i ? 0.3 : -0.3); chair(-(length / 2 + 0.35), y, -Math.PI / 2); chair(length / 2 + 0.35, y, Math.PI / 2); }
      out.w = length + (ends ? 1.2 : 0); out.d = BOARD + 1.2;
    } else {
      /* VIP: sofas in a row facing the stage, a low table in front of each. */
      const n = get('sofas'), per = get('perSofa'), gap = get('gap'), ws = per * 0.62 + 0.4, depth = 1.75;
      out.w = n * ws + (n - 1) * gap; out.d = depth;
      for (let i = 0; i < n; i++) {
        const sx = -out.w / 2 + ws / 2 + i * (ws + gap), sy = -depth / 2 + 0.45;
        out.sofas.push({ x: sx, y: sy, a: 0, w: ws, seats: per });
        out.lows.push({ x: sx, y: sy + 0.45 + 0.3 + 0.25, l: per === 1 ? 0.5 : 0.9, w: 0.5 });
      }
    }
    /* Where people sit: every chair, then every place on a sofa. */
    out.seatsAt = out.chairs.map(c => ({ x: c.x, y: c.y, a: c.a, h: c.h }));
    out.sofas.forEach(s => { for (let k = 0; k < s.seats; k++) out.seatsAt.push({ x: s.x - (s.seats - 1) * 0.31 + k * 0.62, y: s.y + 0.06, a: s.a, h: SOFA_SEAT }); });
    out.seats = out.seatsAt.length; out.chair = chairStyle;
    return out;
  }
  const counts = p => ({ seats: p.seats, chairs: p.chairs.length, tables: p.tables.length + p.lows.length, sofas: p.sofas.length });

  /* Dense blocks use square-section uprights to keep the frame inexpensive to draw. */
  function chairShape(s, c, style, frame, pad, plain) {
    const at = (ox, oy) => { const t = turn(ox, oy, c.a); return [c.x + t[0], c.y + t[1]]; };
    if (style === 'covered') {
      s.box(c.x, c.y, 0.22, 0.46, 0.46, 0.44, frame, { rz: c.a, spec: 0.1 });
      const b = at(0, -0.215); s.box(b[0], b[1], 0.7, 0.46, 0.07, 0.54, frame, { rz: c.a, rx: 0.07, spec: 0.1 });
      s.box(b[0], b[1], 0.66, 0.466, 0.080, 0.072, shade(frame, 0.77), { rz: c.a, rx: 0.07, spec: 0.28 });
      return;
    }
    s.box(c.x, c.y, 0.435, 0.42, 0.42, 0.05, pad, { rz: c.a, spec: 0.14 });
    const back = at(0, -0.19), metal = { rz: c.a, spec: 0.55 };
    if (style === 'ladder') {
      for (const height of [0.63, 0.75, 0.87]) s.box(...back, height, 0.38, 0.032, 0.048, frame, metal);
    } else {
      s.box(...back, 0.77, 0.39, 0.045, 0.29, frame, metal);
      const inset = at(0, -0.166);
      s.box(...inset, 0.77, 0.35, 0.035, 0.25, pad, { rz: c.a, spec: 0.12 });
    }
    for (const side of [-0.18, 0.18]) for (const depth of [-0.19, 0.17]) {
      const foot = at(side, depth), height = depth < 0 ? 0.90 : 0.42;
      if (plain) s.box(...foot, height / 2, 0.026, 0.026, height, frame, metal);
      else s.cyl(...foot, 0, 0.026, height, frame, metal);
    }
  }
  /* Builds a block's furniture. shapes: { box(x, y, z, sx, sy, sz, colour, extra), cyl(x, y, z, diameter, length, colour, extra) }
     in the block's own frame, where a box's z is its centre and a cylinder's z is its foot. */
  function draw(p, item, s) {
    const d = DEFAULTS[p.layout], frame = rgb(item.chairColor) || rgb(d.chairColor), pad = rgb(item.padColor) || rgb(d.padColor) || frame, cloth = rgb(item.clothColor) || rgb(d.clothColor) || [0.9, 0.9, 0.88];
    const plain = p.chairs.length > 700;
    p.chairs.forEach(c => { if (!s.chair?.(c,p.chair,frame,pad)) chairShape(s, c, p.chair, frame, pad, plain); });
    if (p.layout === 'banquet' || p.layout === 'cabaret') {
      // Room for a place setting depends on both the table diameter and the seats around it.
      const radius = p.tables[0].d / 2, diners = p.chairs.length / p.tables.length;
      const arc = p.layout === 'cabaret' ? 220 * Math.PI / 180 : 2 * Math.PI;
      const plate = Math.min(0.245, radius * 0.44, radius * arc / diners * 0.55);
      for (const c of p.chairs) {
        const place = (side, forward) => {
          const delta = turn(side, forward + 0.34 + plate / 2, c.a);
          return [c.x + delta[0], c.y + delta[1]];
        };
        s.cyl(...place(0, 0), TABLE, plate, 0.012, [0.88, 0.86, 0.79], { spec: 0.48 });
        s.box(...place(0, 0), TABLE + 0.017, plate * 0.32, plate * 0.62, 0.01, shade(pad, 0.77), { rz: c.a, spec: 0.08 });
        s.cyl(...place(plate * 0.51, plate * 0.53), TABLE, plate * 0.22, plate * 0.43, [0.50, 0.63, 0.66], { spec: 0.85 });
      }
    }
    p.tables.forEach(t => {
      if (t.kind === 'round') {
        s.cyl(t.x, t.y, 0, t.d, TABLE, cloth, { spec: 0.08 });
        if (t.centre) { s.cyl(t.x, t.y, TABLE, 0.1, 0.2, [0.72, 0.78, 0.8], { spec: 0.85 }); s.cyl(t.x, t.y, TABLE + 0.2, 0.3, 0.1, [0.92, 0.45, 0.1], { spec: 0.1 }); }
      } else if (t.wood) {
        s.box(t.x, t.y, TABLE - 0.025, t.l, t.w, 0.05, cloth, { rz: t.a, spec: 0.5 });
        s.box(t.x, t.y, (TABLE - 0.05) / 2, t.l * 0.86, t.w * 0.5, TABLE - 0.05, shade(cloth, 0.7), { rz: t.a, spec: 0.3 });
      } else s.box(t.x, t.y, TABLE / 2, t.l, t.w, TABLE, cloth, { rz: t.a, spec: 0.08 });
    });
    p.sofas.forEach(f => {
      const at = (ox, oy) => { const t = turn(ox, oy, f.a); return [f.x + t[0], f.y + t[1]]; }, e = { rz: f.a, spec: 0.12 }, cushion = shade(frame, 1.06);
      s.box(f.x, f.y, 0.2, f.w, 0.86, 0.4, frame, e);
      const back = at(0, -0.33); s.box(back[0], back[1], 0.63, f.w, 0.2, 0.46, frame, e);
      [-1, 1].forEach(side => { const a = at(side * (f.w / 2 - 0.1), 0); s.box(a[0], a[1], 0.31, 0.2, 0.86, 0.62, frame, e); });
      for (let k = 0; k < f.seats; k++) { const q = at(-(f.seats - 1) * 0.31 + k * 0.62, 0.08); s.box(q[0], q[1], 0.45, 0.58, 0.62, 0.1, cushion, e); }
    });
    p.lows.forEach(t => { s.box(t.x, t.y, 0.18, t.l * 0.8, t.w * 0.7, 0.36, shade(cloth, 0.75), { spec: 0.3 }); s.box(t.x, t.y, 0.38, t.l, t.w, 0.04, cloth, { spec: 0.6 }); });
  }

  const textSeed = text => { let n = 7; for (const ch of String(text || '')) n = (n * 31 + ch.charCodeAt(0)) % 9973; return n; };
  /* The people on a block's seats, in stage space, as the Stage's people renderer takes them. "fill" is how many seats
     in a hundred are taken; which ones stays the same for the same block. */
  function people(p, item) {
    if (item.people === false) return [];
    const fill = clamp(item.fill == null ? 85 : item.fill, 0, 100) / 100, t = num(item.rotationDeg, 0) * Math.PI / 180, c = Math.cos(t), s = Math.sin(t), seed = textSeed(item.id), out = [];
    p.seatsAt.forEach((q, i) => {
      if (hash(i + 1, seed) >= fill) return;
      out.push({ pos: [num(item.x, 0) + q.x * c - q.y * s, num(item.y, 0) + q.x * s + q.y * c, num(item.z, 0) + q.h - 0.84], scale: 0.93 + hash(i, seed + 5) * 0.12,
        color: CLOTHES[Math.floor(hash(i, seed + 3) * CLOTHES.length)], phase: hash(i, seed + 7), yaw: t + q.a, seed: hash(i, seed + 11), seated: true });
    });
    return out;
  }
  /* A new block's settings for a layout: its own defaults, with people on and most seats taken. */
  const fresh = layout => Object.assign({ layout: DEFAULTS[layout] ? layout : 'theatre', people: true, fill: 85 }, DEFAULTS[DEFAULTS[layout] ? layout : 'theatre']);

  global.ShowaveStageSeating = Object.freeze({ LAYOUTS, CHAIRS, DEFAULTS, FIELDS, plan, counts, draw, people, fresh });
})(typeof window !== 'undefined' ? window : globalThis);
