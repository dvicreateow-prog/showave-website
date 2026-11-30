/* SHOWAVE Stage workspace (showave-stage-phase-c, 2026-11-16)
   ==========================================================================
   One 3D stage where structures, LED screens (live SHOWAVE Show video, local
   media, BPM-reactive visuals, Grid Tool walls), GSL5 lights (with gobos,
   prisms, zoom/frost optics, laser patterns, tungsten decay), stage SFX,
   audio PA coverage, and AV engineering (rigging weights, 3-phase power,
   DXF & multi-view PDF dossiers) work together in real time.

   WHO OWNS WHAT
   - Stage items live in ONE shared list, OpenLiveHub `stage.layout`.
   - LED screens from the Grid Tool live in `grid.screens`; Stage stores only
     where their wall stands in 3D and streams live textures onto them.
   - Lights belong to GSL5 (`showave-stage-link-v1` / `lighting.project`).
   - Preview looks, cues, blinder flash, Auto Director and Fire/Effects affect
     this 3D view only and never reach GSL5, DMX or hardware. */
(function installShowaveStage(global) {
  'use strict';
  if (global.ShowaveStage) return;
  const doc = global.document;
  const root = doc.getElementById('stageRoot');
  if (!root) return;

  const GL = global.ShowaveStageGL, Hub = global.OpenLiveHub || null, Preview = global.ShowaveGSL5Preview || null;
  const Engine = global.ShowaveGSL5 || null, Samples = global.ShowaveGSL5Samples || null, Venue = global.ShowaveStageVenue || null;
  const Seating = global.ShowaveStageSeating || null;
  /* Realistic fixture bodies (showave-stage-fixtures.js); used only when the renderer can draw moving meshes. */
  let FX = global.ShowaveStageFixtures || null;
  const FIXTURE_MODELS = global.ShowaveFixtureModels || null; // real fixture models by personality (showave-fixture-models.js)
  const EQUIPMENT_MODELS = global.ShowaveEquipmentModels || null; // real equipment models by item type (showave-equipment-models.js)
  const Media = global.ShowaveStageMedia || null, Eng = global.ShowaveStageEngineering || null;
  const M = GL && GL.Mat4;
  const LINK = 'showave-stage-link-v1';
  const LAYOUT_KEY = 'stage.layout', SCHEMA = 'showave.stage.layout/1';
  const LAYOUT_KEYS = ['schema', 'units', 'items', 'lights', 'screenWalls', 'venue', 'updatedAt'];
  const GSL5_LIMITS = { x: [-10, 10], y: [-6, 6], z: [-20, 20] };
  const byId = id => doc.getElementById(id);
  const $$ = (selector, scope) => [...(scope || doc).querySelectorAll(selector)];
  const clamp = (v, a, b) => Math.max(a, Math.min(b, Number.isFinite(Number(v)) ? Number(v) : a));
  const num = (v, fallback) => Number.isFinite(Number(v)) ? Number(v) : fallback;
  const rad = deg => deg * Math.PI / 180;
  const safe = value => String(value == null ? '' : value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const clone = value => JSON.parse(JSON.stringify(value));
  const uid = type => `stage-${type}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

  /* ------------------------------------------------------------------ item catalogue */
  const TYPES = {
    platform: { label: 'Platform', defaults: { w: 8, d: 4, h: 1.2 }, size: ['w', 'd', 'h'], help: 'Stage deck. Height is the deck top above the floor.' },
    stairs: { label: 'Stairs', defaults: { w: 1.2, d: 1.6, h: 1.2 }, size: ['w', 'd', 'h'], help: 'Rises towards upstage when rotation is 0.' },
    truss: { label: 'Truss', defaults: { w: 10, size: 0.29, z: 6.5 }, size: ['w', 'size'], help: 'Straight box truss. Height is the bottom chord (trim).' },
    'truss-tower': { label: 'Truss tower', defaults: { h: 6.8, size: 0.29 }, size: ['h', 'size'], help: 'Vertical truss with base plate.' },
    'truss-circle': { label: 'Circle truss', defaults: { w: 6, size: 0.29, z: 6.5 }, size: ['w', 'size'], help: 'Width is the diameter.' },
    'line-array': { label: 'Line array', defaults: { boxes: 8, z: 8.5, splay: 1.5 }, size: ['boxes', 'splay'], help: 'Hang height is the top of the array.' },
    booth: { label: 'DJ booth', defaults: { w: 2.4, d: 1, h: 1.1, ledFront: true }, size: ['w', 'd', 'h'], help: 'Booth with an LED front.' },
    podium: { label: 'Podium', defaults: { w: 0.7, d: 0.55, h: 1.15 }, size: ['w', 'd', 'h'], help: 'Lectern for speeches.' },
    'digital-podium': { label: 'Digital podium', defaults: { w: 0.817, d: 0.666, h: 1.165 }, size: ['w', 'd', 'h'], help: 'TEMAS TM23S digital podium, drawn as DVI\'s exact 3D model at the size on the maker\'s dimensioned drawing (817 × 666 × 1165 mm): grey body, black top tray and base, 43″ upright front display, retractable 15.6″ speaker display, 5″ timer and gooseneck microphone. Change its size and a simple shape is drawn instead. The displays show the stage screen content for now.' },
    'digital-podium-c': { label: 'Digital podium TM23S-C', defaults: { w: 0.65, d: 0.458, h: 1.058 }, size: ['w', 'd', 'h'], help: 'TEMAS TM23S-C digital podium, drawn as DVI\'s exact 3D model at the size on the maker\'s dimensioned drawing (650 × 458 × 1058 mm): white C-shaped body, black speaker panel with a 5″ timer and an HDMI cable retractor, 43″ upright front display and gooseneck microphone. Change its size and a simple shape is drawn instead. The front display shows the stage screen content for now.' },
    'digital-plinth': { label: 'Digital plinth', defaults: { w: 0.4, d: 0.7, h: 0.66 }, size: ['w', 'd', 'h'], help: 'TEMAS Stage-X DS24T panel discussion stand at the maker\'s published size: white body, 24″ upright display on the narrow front, 10.1″ panelist display, 5″ timer and gooseneck microphone on the black top inlay. The displays show the stage screen content for now.' },
    model: { label: '3D model', defaults: { unit: 'm', up: 'y', fitH: 0 }, size: ['fitH'], help: 'A 3D model file (GLB, glTF or OBJ) drawn at its true size and shape. If it comes in the wrong size or lying down, set File units and File up axis; to match a maker\'s figure exactly, type the real height in Real height (0 keeps the file\'s own size). The file stays on your PC and is not copied into the Show, so load it again after reopening.' },
    room: { label: 'Room', defaults: { w: 20, d: 30, h: 4, pillarsX: 0, pillarsY: 0, pillar: 0.5 }, size: ['w', 'd', 'h', 'pillarsX', 'pillarsY', 'pillar'], help: 'Four walls from your measurements, drawn so you can always see inside. Pillars across and Pillars deep add an even grid of columns; add single walls and pillars for anything else. The Top view works as a floor map.' },
    'venue-wall': { label: 'Wall', defaults: { w: 6, d: 0.2, h: 3.5 }, size: ['w', 'd', 'h'], help: 'A single wall. Width is its length; turn it to match the room.' },
    pillar: { label: 'Pillar', defaults: { w: 0.5, d: 0.5, h: 3.5, round: false }, size: ['w', 'd', 'h'], help: 'A column. Round makes it a round column whose width is the diameter.' },
    distro: { label: 'Power distro', defaults: { w: 0.6, d: 0.4, h: 0.5, phases: 3, amps: 63 }, size: ['phases', 'amps'], help: 'Power distribution. Phases and amps set your supply limit in Rig & Power.' },
    screen: { label: 'LED screen', defaults: { w: 6, h: 3.375, z: 1.8, shape: 'rect', curveDeg: 0, tiltDeg: 0, content: 'test', cabinetW: 0.5, cabinetH: 0.5 }, size: ['w', 'h', 'tiltDeg', 'curveDeg', 'cabinetW', 'cabinetH'], help: 'A screen that is not in the Grid Tool.' },
    seating: { label: 'Seating', defaults: { layout: 'theatre' }, size: [], help: 'A block of seats with its chairs, tables and people: theatre rows, classroom, banquet rounds, cabaret, U-shape, boardroom or VIP sofas. The seats face the way the block is turned, so turn it to face the stage. Metres.' },
    sfx: { label: 'Stage effect', defaults: { effect: 'spark', reach: 3 }, size: ['reach'], help: 'Fired in this view only (Fire, or the auto looks with Effects on). Real effects run from their own controller, or from GSL5 with safety enable on.' }
  };
  const EFFECTS = Object.freeze({
    spark: { label: 'Cold spark', kind: 0, reach: [1, 6], count: 230, nozzle: [0, 0, 0.44], aim: [0, 0, 1], help: 'Cold spark fountain; reach is the fountain height. Turned upside down on a truss (Tilt fwd 180°) it makes a spark curtain.' },
    co2: { label: 'CO₂ jet', kind: 1, reach: [2, 12], count: 90, nozzle: [0, 0, 0.7], aim: [0, 0, 1], help: 'CO₂ cryo jet; reach is the plume length. Tilt it forward to fire over the audience.' },
    flame: { label: 'Flame', kind: 2, reach: [1, 10], count: 110, nozzle: [0, 0, 0.52], aim: [0, 0, 1], help: 'Flame projector; reach is the flame height.' },
    pyro: { label: 'Aerial pyro', kind: 3, reach: [6, 60], count: 170, nozzle: [0, 0, 0.56], aim: [0, 0, 1], help: 'Aerial shell; reach is the burst height. Outdoors, fired by a licensed operator.' },
    confetti: { label: 'Confetti', kind: 4, reach: [3, 20], count: 420, nozzle: [0, -0.38, 0.94], aim: [0, -0.423, 0.906], help: 'Confetti cannon; reach is how far the cloud is thrown towards the audience.' }
  });
  const FIELD_LABELS = { w: 'Width', d: 'Depth', h: 'Height', size: 'Section', boxes: 'Boxes', splay: 'Splay °', phases: 'Phases', amps: 'Amps', tiltDeg: 'Roll °', curveDeg: 'Curve °', cabinetW: 'Cabinet W', cabinetH: 'Cabinet H', reach: 'Reach m', screenIn: 'Front display ″', topIn: 'Top display ″', pillarsX: 'Pillars across', pillarsY: 'Pillars deep', pillar: 'Pillar size', fitH: 'Real height m' };
  const FIELD_STEPS = { screenIn: 1, topIn: 0.1, pillarsX: 1, pillarsY: 1, boxes: 1, phases: 1, amps: 1, splay: 0.5, tiltDeg: 1, curveDeg: 1, reach: 0.5 };
  const FIELD_LIMITS = { screenIn: [10, 110], topIn: [5, 32], pillarsX: [0, 12], pillarsY: [0, 24], pillar: [0.1, 3], fitH: [0, 60], w: [0.1, 120], d: [0.1, 120], h: [0.05, 30], size: [0.2, 0.8], boxes: [1, 24], splay: [0, 8], phases: [1, 3], amps: [1, 400], tiltDeg: [-180, 180], curveDeg: [0, 180], cabinetW: [0.1, 2], cabinetH: [0.1, 2], pitchDeg: [-180, 180], rollDeg: [-180, 180], reach: [0.5, 60] };
  const PALETTE = Object.freeze([
    { family: 'Signature', colours: [['Cranberry', '#d41367'], ['Azure', '#0067c8'], ['Royal Blue', '#17458f'], ['Gold', '#f7a81b'], ['Sky Blue', '#00a2e0'], ['Cardinal', '#e02927']] },
    { family: 'Gold', colours: [['Gold', '#f7a81b'], ['Lemonade', '#ffd100'], ['Cider', '#c36d15'], ['Taupe', '#d9c89e']] },
    { family: 'Azure', colours: [['Azure', '#0067c8'], ['Sky Blue', '#00a2e0'], ['Royal Blue', '#17458f'], ['Powder Blue', '#b9d9eb']] },
    { family: 'Cranberry', colours: [['Cranberry', '#d41367'], ['Bubble Gum', '#e96bb0'], ['Fuchsia', '#960048'], ['Cotton Candy', '#f4d3d6']] },
    { family: 'Cardinal', colours: [['Cardinal', '#e02927'], ['Coral', '#ff8189'], ['Vermilion', '#a32035'], ['Himalayan Salt', '#efc2b3']] },
    { family: 'Turquoise', colours: [['Turquoise', '#00adbb'], ['Aquamarine', '#5fd0df'], ['Cerulean', '#006271'], ['Sea Foam', '#afe2e3']] },
    { family: 'Orange', colours: [['Orange', '#ff7600'], ['Tangerine', '#ff8f1c'], ['Persimmon', '#e04403'], ['Peach', '#ffc56e']] },
    { family: 'Violet', colours: [['Violet', '#901f93'], ['Amethyst', '#a05cbf'], ['Aubergine', '#572c5f'], ['Lavender', '#c6bcd0']] },
    { family: 'Grass', colours: [['Grass', '#009739'], ['Key Lime', '#93d500'], ['Evergreen', '#275d38'], ['Moss', '#a7aca2']] },
    { family: 'Greys', colours: [['Charcoal', '#54565a'], ['Pewter', '#898a8d'], ['Smoke', '#b1b1b1'], ['Silver', '#d0cfcd'], ['Storm', '#7a6e66'], ['Ash', '#968b83'], ['Platinum', '#bfb7b0'], ['Cloud', '#d6d1ca'], ['White', '#ffffff']] }
  ]);
  const SIGNATURE = PALETTE[0].colours.map(c => c[1]);
  const COLOUR_NAMES = new Map(PALETTE.flatMap(f => f.colours).map(([name, hex]) => [hex, name]));
  const hexRgb = hex => { const m = /^#([0-9a-f]{6})$/i.exec(String(hex || '').trim()); if (!m) return null; const n = parseInt(m[1], 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; };
  const lightRgb = hex => { const c = hexRgb(hex) || [1, 1, 1], peak = Math.max(...c) || 1; return c.map(v => v / peak); };
  const GROUND_TYPES = new Set(['platform', 'stairs', 'booth', 'podium', 'digital-podium', 'digital-podium-c', 'digital-plinth', 'model', 'distro', 'truss-tower', 'sfx', 'seating']);
  /* Imported 3D models: the parsed file lives here for this session only (hash -> parts). The layout keeps a small
     reference (file name, hash, size), never the geometry: the layout is copied on every edit and for undo. */
  const Models = global.ShowaveStageModels || null, modelStore = new Map();
  const MODEL_UNITS = { m: 1, cm: 0.01, mm: 0.001, in: 0.0254, ft: 0.3048 };
  const MIRRORED = ['rotationDeg', 'rollDeg', 'tiltDeg'];
  const DIRECTOR_SEQ = ['cue1', 'cue3', 'cue4', 'cue5', 'cue6', 'cue7', 'auto2', 'auto4'];

  /* ------------------------------------------------------------------ state */
  let layout = normaliseLayout(Hub ? Hub.get(LAYOUT_KEY, null) : null);
  let lastWritten = JSON.stringify(layout);
  let history = [], future = [];
  let rig = { source: 'none', showId: '', rev: '', fixtures: [], profiles: new Map() };
  let gridRecords = {};
  let live = { values: {}, at: 0, armed: false, showId: '' };
  const view = {
    mode: 'live', look: 'full', speed: 1, bpm: 120, bpmSync: true, night: true, ambient: 0.22, house: 0, haze: 0.55,
    screenContent: 'test', screenLevel: 0.8, bloom: 0.6, paCoverage: false, autoOrbit: false, clean: false,
    director: false, blinder: false, blinderReleaseAt: -1e9,
    families: { mover: true, par: true, bar: true, strobe: true, laser: true, crowd: true },
    snap: true, selection: new Set(), labels: true, collapsed: new Set(),
    colours: SIGNATURE.slice(), gizmo: 'move', symmetry: false, effects: false
  };
  let fireAt = -1e9, fireIds = null, deviceHaze = 0, particleCount = 0;
  const lastOn = new Map();
  const tungstenHold = new Map();
  let screenSpill = null;
  let clipboard = [], pasteCount = 0, venueBuilt = null, snapGuides = [];
  const flyKeys = new Set();
  const camera = { target: [0, 0, 2.2], yaw: -28, pitch: 20, dist: 30, ortho: false, orthoHeight: 22, preset: 'orbit' };
  let cameraTween = null;
  let renderer = null, media = null, staticDirty = true, frameQueued = false, animating = false, startedAt = performance.now();
  let pending = new Map();
  let requests = new Map(), requestSerial = 0, lastWatch = 0, active = true;
  let channel = null, theme = null, drag = null, messageTimer = 0;
  let tapTimes = [], lastFrameTs = performance.now();
  let engVoltage = 230, engTab = 'power', lastAnalysis = null;
  let recorder = null, recChunks = [], recTimer = 0, recStartAt = 0;

  /* ------------------------------------------------------------------ show and hide (kit show-hide, 2026-11-18)
     The user: "how come we can't hide or unhide the venues and halls and other assets". Everything on the Stage can be
     hidden and shown again: a stage item or a Grid Tool layout (its own eye), a GSL5 light (Stage only, kept in
     layout.lights; GSL5 is not changed), the venue or one part of it (layout.venue.hide), and a whole kind of thing
     (stagePrefs.hideKinds, kept with the Show like the key set). Hidden things stay in the Show and in Rig & Power. */
  const KINDS = Object.freeze([['venue', 'Venue'], ['audience', 'Audience'], ['stage', 'Platforms and stairs'], ['rooms', 'Rooms, walls and pillars'], ['truss', 'Truss'], ['sound', 'Speakers'],
    ['set', 'Booths, podiums and plinths'], ['models', '3D models'], ['screens', 'LED screens'], ['power', 'Power'], ['lights', 'Lights'], ['effects', 'Effects']]);
  const KIND_OF = Object.freeze({ platform: 'stage', stairs: 'stage', room: 'rooms', 'venue-wall': 'rooms', pillar: 'rooms', truss: 'truss', 'truss-tower': 'truss', 'truss-circle': 'truss', 'line-array': 'sound',
    seating: 'audience', booth: 'set', podium: 'set', 'digital-podium': 'set', 'digital-podium-c': 'set', 'digital-plinth': 'set', model: 'models', screen: 'screens', distro: 'power', sfx: 'effects' });
  const VENUE_TITLES = Object.freeze({ outdoor: 'Outdoor stage', indoor: 'Indoor hall', arena: 'Arena', open: 'Open space' });
  let hideKindsText = '', hideKindsSet = new Set(), venuePartsKey = '', venuePartsList = [];
  function hiddenKinds() {
    const list = ((layout.extra || {}).stagePrefs || {}).hideKinds, text = Array.isArray(list) ? list.join('|') : '';
    if (text !== hideKindsText) { hideKindsText = text; hideKindsSet = new Set(Array.isArray(list) ? list.filter(key => KINDS.some(row => row[0] === key)) : []); }
    return hideKindsSet;
  }
  const kindHidden = kind => hiddenKinds().has(kind);
  const kindLabel = kind => (KINDS.find(row => row[0] === kind) || ['', kind])[1];
  const itemShown = item => !item.hidden && !kindHidden(KIND_OF[item.type] || 'set');
  const venueHide = () => (layout.venue && layout.venue.hide && typeof layout.venue.hide === 'object' ? layout.venue.hide : {});
  const venuePartKind = part => (part === 'audience' || part === 'chairs' ? 'audience' : 'venue');
  const venuePartShown = part => !venueHide().all && !venueHide()[part] && !kindHidden(venuePartKind(part));
  const lightHidden = id => !!(layout.lights[id] && layout.lights[id].hidden);

  /* ------------------------------------------------------------------ viewport look (kit viewport-look, 2026-11-18)
     The look of a 3D editor's view, in SHOWAVE's own code: red for X, green for Y and blue for Z on the floor lines and
     the gizmo; an outline around what is selected (light orange for the last thing selected, orange for the others);
     the name of the view on the picture. */
  const AXIS = Object.freeze({ x: [1, 0.2, 0.322], y: [0.545, 0.863, 0], z: [0.157, 0.565, 1] });
  const OUTLINE = Object.freeze({ selected: [0.929, 0.341, 0], active: [1, 0.627, 0.157], width: 1.6 });
  let staticRev = 0, outlineKey = '', outlineOwn = [], shownViewName = '';

  /* ------------------------------------------------------------------ Build and Show views (kit build-view, 2026-11-18)
     Build is even light on neutral grey, for placing things; Show is the lit stage with haze, night or day. The choice is
     kept with the Show; a stage with no choice opens in Build. The menu row above the 3D view and the status bar are
     drawn by showave-stage-shell.js; the two floating toolbars rest unless "Classic toolbars" is on.
     SHOWAVE_STAGE_DEFAULTS lets a page that hosts the Stage (and the tests of the Show look) choose the starting view
     and toolbars: { shading: 'show', bars: 'classic' }. */
  const DEFAULTS = global.SHOWAVE_STAGE_DEFAULTS && typeof global.SHOWAVE_STAGE_DEFAULTS === 'object' ? global.SHOWAVE_STAGE_DEFAULTS : {};
  const BUILD_GREY = 0.17;
  let fpsNow = 0;
  const savedPrefs = () => (layout.extra && layout.extra.stagePrefs) || {};
  view.shading = savedPrefs().shading === 'build' || savedPrefs().shading === 'show' ? savedPrefs().shading : DEFAULTS.shading === 'show' ? 'show' : 'build';
  view.grid = true; view.axes = true;
  const classicBars = () => (savedPrefs().bars ? savedPrefs().bars === 'classic' : DEFAULTS.bars === 'classic');
  /* Regions (kit regions, 2026-11-18): the tool column and the side panel fold away, and the side panel can be made
     wider. Kept with the Show like the view. liveSideWidth holds the width while its edge is being dragged. */
  const sideWidth = () => clamp(num(savedPrefs().sideWidth, 304), 240, 560);
  const regionFolded = name => !!savedPrefs()[name === 'tools' ? 'toolsFolded' : 'sideFolded'];
  let liveSideWidth = 0;
  /* Displays switch (kit displays-switch, 2026-11-18). The user: "we need like a button to toggle the displays on
     within our SHOWAVE stage", for the real live feeds of the Grid Tool, SHOWAVE Live and the other SHOWAVE products.
     What every LED screen shows when it has no content of its own (the Screens menu) is now kept with the Show, with
     the last choice that was not Off or Test card, so the Off / Test / Live switch in the menu row comes back as it was
     left. A picture of your own lives in this window only, so that choice is not kept. */
  const SCREEN_MODES = Object.freeze(['test', 'show', 'preview', 'broadcast', 'sign', 'grid', 'hold:checks', 'hold:modules', 'hold:cabinets', 'hold:mask', 'hold:plain', 'visual-prism', 'visual-spectrum', 'visual-plasma', 'visual-banner', 'file', 'colour', 'off']);
  const savedScreens = () => { const s = savedPrefs().screens; return SCREEN_MODES.includes(s) && s !== 'file' ? s : 'test'; };
  const lastLive = () => { const s = savedPrefs().screensLive; return SCREEN_MODES.includes(s) && s !== 'off' && s !== 'test' && s !== 'file' ? s : 'show'; };
  let sessionLive = '', mainFeedLive = false, feedSayTimer = 0, liveSaid = '';
  /* Start page (kit welcome, 2026-11-18). The user, on the "Build your stage" card: "this should look like our welcome
     page" and "what more can we add". The empty stage's card is now a start page in the Home welcome page's layout.
     Its Close and its Start empty close it for this window; View > Start page brings it back, over a stage that has
     things on it too. */
  let welcomeClosed = false, welcomeAsked = false;

  /* ------------------------------------------------------------------ layout & persistence */
  function serialise(l) {
    return clone(Object.assign({}, l.extra || {}, { schema: SCHEMA, units: 'm', items: l.items.concat(l.foreign || []), lights: l.lights, screenWalls: l.screenWalls, venue: l.venue, updatedAt: l.updatedAt }));
  }
  function normaliseLayout(raw) {
    const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    const all = Array.isArray(source.items) ? source.items : [];
    const foreign = all.filter(item => item && typeof item === 'object' && !TYPES[item.type]).map(clone);
    const extra = {};
    Object.keys(source).forEach(key => { if (!LAYOUT_KEYS.includes(key)) extra[key] = clone(source[key]); });
    const items = all.filter(item => item && typeof item === 'object' && TYPES[item.type]).map(item => {
      const base = Object.assign({}, TYPES[item.type].defaults, item);
      base.id = String(item.id || uid(item.type));
      base.name = String(item.name || TYPES[item.type].label).slice(0, 80);
      ['x', 'y', 'z', 'rotationDeg'].forEach(key => { base[key] = num(item[key], key === 'z' ? num(TYPES[item.type].defaults.z, 0) : 0); });
      return base;
    });
    return {
      schema: SCHEMA, units: 'm', items,
      lights: source.lights && typeof source.lights === 'object' ? clone(source.lights) : {},
      screenWalls: source.screenWalls && typeof source.screenWalls === 'object' ? clone(source.screenWalls) : {},
      venue: Venue ? Venue.normalise(source.venue) : { type: 'none' },
      updatedAt: num(source.updatedAt, 0), foreign, extra
    };
  }

  /* ------------------------------------------------------------------ theme (tokens only) */
  const probe = doc.createElement('canvas'); probe.width = probe.height = 1;
  const probeContext = probe.getContext('2d', { willReadFrequently: true });
  function cssColour(value, fallback) {
    if (!value || !probeContext) return fallback;
    try {
      probeContext.clearRect(0, 0, 1, 1); probeContext.fillStyle = '#000'; probeContext.fillStyle = value; probeContext.fillRect(0, 0, 1, 1);
      const d = probeContext.getImageData(0, 0, 1, 1).data;
      return [d[0] / 255, d[1] / 255, d[2] / 255];
    } catch (_) { return fallback; }
  }
  function readTheme() {
    const style = global.getComputedStyle(doc.documentElement);
    const token = (names, fallback) => { for (const name of names) { const v = style.getPropertyValue(name).trim(); if (v) return v; } return fallback; };
    const lum = c => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    let room = cssColour(token(['--content-black', '--inset'], ''), [0.02, 0.02, 0.025]);
    if (lum(room) > 0.12) room = room.map(c => c * 0.08);
    theme = {
      room, line: cssColour(token(['--line2', '--line'], ''), [0.3, 0.3, 0.33]),
      accent: cssColour(token(['--color-accent', '--mint'], ''), [0.25, 0.55, 1]),
      panel: cssColour(token(['--panel'], ''), [0.12, 0.12, 0.13]),
      amber: cssColour(token(['--amber', '--state-warn'], ''), [0.95, 0.7, 0.12]),
      red: cssColour(token(['--red'], ''), [0.9, 0.3, 0.25]),
      green: cssColour(token(['--mint', '--audio-meter-nominal'], ''), [0.3, 0.85, 0.45])
    };
    staticDirty = true; requestFrame();
  }
  let themeTimer = 0;
  const queueTheme = () => { clearTimeout(themeTimer); themeTimer = setTimeout(readTheme, 40); };
  global.addEventListener('openlive:appearancechange', queueTheme);
  if (global.MutationObserver) new MutationObserver(queueTheme).observe(doc.documentElement, { attributes: true, attributeFilter: ['data-color-scheme', 'data-appearance-mode', 'style', 'class'] });

  /* ------------------------------------------------------------------ layout commits and undo */
  function commit(reason, mutator, options) {
    const config = options || {}, gsBefore = layout.updatedAt;
    if (!config.noHistory) { history.push(JSON.stringify(layout)); if (history.length > 120) history.shift(); future.length = 0; }
    const result = mutator ? mutator(layout) : undefined;
    layout.updatedAt = Date.now();
    if (config.grid && !config.noHistory) { if (layout.updatedAt <= gsBefore) layout.updatedAt = gsBefore + 1; gsStepKeep(gsBefore, layout.updatedAt, config.grid); } // a shared Grid Tool screen changed with this step
    publish(reason);
    staticDirty = true; renderPanels(); requestFrame();
    return result;
  }
  function publish(reason) {
    lastWritten = JSON.stringify(normaliseLayout(serialise(layout)));
    if (!Hub || !Hub.set) return;
    try { Hub.set(LAYOUT_KEY, serialise(layout), { reason: reason || 'Stage edit' }); }
    catch (error) { say(`The stage could not be shared: ${error.message}`, 'bad'); }
  }
  function undo() {
    /* Lights added from the Stage leave GSL5 again in one step (stage-lights, adding lights, 2026-11-28). */
    if (placementOnTop()) return undoPlacement();
    if (!history.length) return say('Nothing to undo.');
    const gsFrom = layout.updatedAt;
    future.push(JSON.stringify(layout)); layout = carryPrefs(layout, JSON.parse(history.pop()));
    const gsNote = gsStepFor(layout.updatedAt + '>' + gsFrom, 'before'); // a shared screen this step changed goes back too
    publish('Stage undo'); pruneSelection(); staticDirty = true; renderPanels(); requestFrame(); say(gsNote ? `Undone. ${gsNote}` : 'Undone.');
  }
  function redo() {
    if (unplacedOnTop()) return redoPlacement();
    if (!future.length) return say('Nothing to redo.');
    const gsFrom = layout.updatedAt;
    history.push(JSON.stringify(layout)); layout = carryPrefs(layout, JSON.parse(future.pop()));
    const gsNote = gsStepFor(gsFrom + '>' + layout.updatedAt, 'after');
    publish('Stage redo'); pruneSelection(); staticDirty = true; renderPanels(); requestFrame(); say(gsNote ? `Redone. ${gsNote}` : 'Redone.');
  }

  /* ------------------------------------------------------------------ rig (GSL5) */
  function profileFor(id) {
    return rig.profiles.get(id) || (Engine && Engine.profiles && Engine.profiles[id]) || (Samples && Samples.getProfile ? Samples.getProfile(id) : null) || null;
  }
  function adoptRig(source, showId, fixtures, profiles, rev) {
    const map = new Map();
    (profiles || []).forEach(profile => { if (profile && profile.id) map.set(profile.id, profile); });
    rig = { source, showId: showId || '', rev: rev || '', fixtures: (fixtures || []).filter(f => f && f.id).map(f => ({ id: String(f.id), name: String(f.name || f.id), profileId: String(f.profileId || ''), universe: f.universe, address: f.address, position: { x: num(f.position && f.position.x, 0), y: num(f.position && f.position.y, 0), z: num(f.position && f.position.z, 0) } })), profiles: map };
    for (const [id, p] of [...pending]) {
      const f = rig.fixtures.find(item => item.id === id);
      if (!f || (Math.abs(f.position.x - p.x) < 1e-3 && Math.abs(f.position.y - p.y) < 1e-3 && Math.abs(f.position.z - p.z) < 1e-3)) pending.delete(id);
    }
    models.clear(); pruneSelection(); staticDirty = true; renderPanels(); requestFrame();
  }
  function readHubRig(value) {
    if (rig.source === 'gsl5' && Date.now() - live.at < 3000) return;
    const project = value && value.project;
    if (!project || !Array.isArray(project.fixtures)) { if (rig.source !== 'gsl5') adoptRig('none', '', [], []); return; }
    adoptRig('hub', project.id, project.fixtures, project.profiles, '');
  }

  /* ------------------------------------------------------------------ GSL5 link */
  function openLink() {
    if (typeof global.BroadcastChannel !== 'function') return;
    try { channel = new BroadcastChannel(LINK); } catch (_) { channel = null; return; }
    channel.onmessage = event => {
      const message = event.data || {};
      if (message.kind === 'frame') {
        const first = Date.now() - live.at > 3000;
        live = { values: message.values || {}, at: Date.now(), armed: !!message.armed, showId: message.showId || '' };
        if (first || message.rev !== rig.rev || rig.source !== 'gsl5') { if (!rig.rigAsked || Date.now() - rig.rigAsked > 800) { rig.rigAsked = Date.now(); post({ kind: 'rig' }); } }
        if (first) renderStatus();
        requestFrame();
      } else if (message.kind === 'rig') {
        adoptRig('gsl5', message.showId, message.fixtures, message.profiles, message.rev);
        renderStatus();
      } else if (message.kind === 'result') {
        const done = requests.get(message.requestId);
        if (done) { requests.delete(message.requestId); done(message.result || { ok: false, message: 'GSL5 did not answer.' }); }
      }
    };
  }
  function post(message) { try { if (channel) channel.postMessage(message); } catch (_) {} }
  function ask(kind, payload) {
    return new Promise(resolve => {
      if (!gsl5Live()) return resolve({ ok: false, message: 'Open GSL5 first: lights are edited through it.' });
      const requestId = `stage-${Date.now().toString(36)}-${++requestSerial}`;
      requests.set(requestId, resolve);
      post(Object.assign({ kind, requestId }, payload));
      setTimeout(() => { if (requests.has(requestId)) { requests.delete(requestId); resolve({ ok: false, message: 'GSL5 did not answer in time.' }); } }, 4000);
    });
  }
  const gsl5Live = () => Date.now() - live.at < 2600;
  function syncShowaveBpm() {
    if (!view.bpmSync) return;
    let next = null;
    try {
      const host = hostWindow();
      const elBpm = host && host.document && host.document.getElementById('bpm');
      if (elBpm) { const v = parseFloat(elBpm.textContent); if (Number.isFinite(v) && v >= 40 && v <= 240) next = v; }
    } catch (_) {}
    if (next == null && Hub) {
      const tr = Hub.get('transport', null);
      if (tr && Number.isFinite(Number(tr.bpm)) && Number(tr.bpm) >= 40 && Number(tr.bpm) <= 240) next = Number(tr.bpm);
    }
    if (next != null && Math.abs(next - view.bpm) > 0.25) setBpm(next, true);
  }
  function watchTick() {
    const nowActive = global.__showaveWorkspaceActive !== false && doc.visibilityState !== 'hidden';
    if (nowActive !== active) { if (!nowActive) byId('deskAudio')?.pause(); active = nowActive; if (active) { requestFrame(); renderStatus(); } }
    if (active && Date.now() - lastWatch > 900) { lastWatch = Date.now(); post({ kind: 'watch' }); }
    syncShowaveBpm();
    const wasLive = rig.source === 'gsl5' && live.at && !gsl5Live();
    if (wasLive && !rig.offlineShown) { rig.offlineShown = true; renderStatus(); if (Hub) readHubRig(Hub.get('lighting', null)); }
    if (gsl5Live()) rig.offlineShown = false;
  }

  /* ------------------------------------------------------------------ Grid Tool screens */
  function readGrid(value) {
    const all = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    gridRecords = Object.fromEntries(Object.entries(all).filter(([, record]) => !(record && record.sendSetup && Array.isArray(record.sendSetup.to) && !record.sendSetup.to.includes('stage'))));
    try { mapperCheckedAt = 0; } catch (_) { /* readGrid can run before the Mapper state is declared */ }
    pruneSelection(); staticDirty = true; renderPanels(); renderStatus(); requestFrame();
    noteGridReceipt();
  }
  var gridReceiptTimer = 0;
  function noteGridReceipt() {
    clearTimeout(gridReceiptTimer);
    gridReceiptTimer = setTimeout(() => {
      try {
        if (!Hub || typeof Hub.get !== 'function' || typeof Hub.set !== 'function') return;
        const current = Hub.get('gridReceiptStage', null), before = current && current.layouts && typeof current.layouts === 'object' ? current.layouts : {}, layouts = {};
        let changed = !current;
        Object.entries(gridRecords).forEach(([id, record]) => {
          if (!record || typeof record !== 'object' || Array.isArray(record) || record.sharedLayoutId) return;
          const version = Number(record.send && record.send.version) || 0, prev = before[id];
          if (prev && prev.version === version && prev.status === 'ok') layouts[id] = prev;
          else { layouts[id] = { version, status: 'ok', note: '', at: Date.now() }; changed = true; }
        });
        if (Object.keys(before).some(id => !layouts[id])) changed = true;
        if (changed) Hub.set('gridReceiptStage', { updatedAt: Date.now(), layouts }, { reason: 'grid-receipt:stage' });
      } catch (_) {}
    }, 60);
  }
  /* A DJ booth's LED front can be a Grid Tool screen: a shared layout carrying stageLink {itemId, part: 'ledFront'}.
     The Grid Tool sets its LED product and size (any size); the Stage draws it on the booth front, the booth grows to
     fit, and it moves with the booth. A new one starts as 500 x 500 mm cabinets of 128 x 128 pixels, sent to the Stage
     only: ticking Mapper in the Grid Tool's Send list is the user's choice. */
  const BOOTH_CABINET = Object.freeze({ widthMm: 500, heightMm: 500, pixelsW: 128, pixelsH: 128 });
  function boothScreenId(itemId) {
    const found = Object.entries(gridRecords).find(([, r]) => r && r.stageLink && r.stageLink.part === 'ledFront' && r.stageLink.itemId === itemId);
    return found ? found[0] : '';
  }
  function boothFrontPlace(item) {
    const py = -item.d / 2 - 0.008, a = rad(item.rotationDeg || 0);
    return { x: item.x - py * Math.sin(a), y: item.y + py * Math.cos(a), z: (item.z || 0) + 0.06, rotationDeg: item.rotationDeg || 0, hidden: false, unifiedMedia: true, source: item.source || '' };
  }
  function boothScreenFit(item) {
    if (item.ledFront === false) return null;
    const id = boothScreenId(item.id), wall = id ? gridWalls().find(w => w.gridId === id) : null;
    if (!wall) return null;
    const ww = (wall.maxX - wall.minX) / 1000, wh = (wall.maxY - wall.minY) / 1000;
    return { w: Math.max(item.w, ww + 0.06), h: Math.max(item.h, wh + 0.12), ww, wh, wall };
  }
  function boothScreenPanel(item) {
    const content = feedRows([['source', 'LED front content', item.source, null, { id: `${item.id}:source`, item, field: 'source' }]]);
    const fit = boothScreenFit(item);
    if (!fit) return `${content}<p class="stage-hint">Make the LED front a Grid Tool screen to give it any LED product and size. The booth grows to fit.</p><div class="stage-actions"><button type="button" class="stage-primary" data-act="booth-grid">Make it a Grid Tool screen</button></div>`;
    const card = fit.wall.cards[0] || {}, cab = card.cabinet || {}, many = fit.wall.cards.length > 1;
    const cabinets = !many && cab.widthMm && cab.heightMm ? ` · ${card.cols || 1} × ${card.rows || 1} cabinets of ${Math.round(cab.widthMm)} × ${Math.round(cab.heightMm)} mm` : many ? ` · ${fit.wall.cards.length} screens` : '';
    const grown = fit.w > item.w + 1e-6 || fit.h > item.h + 1e-6 ? ` The booth is drawn ${fit.w.toFixed(2)} × ${fit.h.toFixed(2)} m to fit it.` : '';
    return `${content}<p class="stage-meta">LED front: Grid Tool screen “${safe(fit.wall.name)}” · ${fit.ww.toFixed(2)} × ${fit.wh.toFixed(2)} m${cabinets}</p>
      <p class="stage-hint">Change its LED product and size in the Grid Tool.${grown} Tick Mapper in the Grid Tool's Send list to map Show content to the real screen.</p>
      <div class="stage-actions"><button type="button" data-act="booth-grid-open">Edit in Grid Tool</button></div>`;
  }
  function makeBoothScreen(item) {
    if (!item || item.type !== 'booth') return;
    const existing = boothScreenId(item.id);
    if (existing) { openGrid(existing); return; }
    if (!Hub || typeof Hub.get !== 'function' || typeof Hub.set !== 'function') { say('The Grid Tool cannot be reached from this window. Open the Stage inside SHOWAVE.', 'bad'); return; }
    const all = Hub.get('grid.screens', {}), records = all && typeof all === 'object' && !Array.isArray(all) ? all : {}, cab = BOOTH_CABINET;
    const cols = Math.max(1, Math.round((item.w - 0.06) * 1000 / cab.widthMm)), rows = Math.max(1, Math.round((item.h - 0.17) * 1000 / cab.heightMm));
    const stem = `${String(item.name || 'DJ booth').slice(0, 100)} LED front`;
    let name = stem, n = 2;
    while (Object.values(records).some(r => r && String(r.name || '').toLowerCase() === name.toLowerCase())) name = `${stem} ${n++}`;
    const id = 'grid-display:' + (global.crypto && typeof global.crypto.randomUUID === 'function' ? global.crypto.randomUUID() : Date.now().toString(36) + '-' + Math.random().toString(36).slice(2));
    const rects = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) rects.push({ column: c, row: r, x: c * cab.pixelsW, y: r * cab.pixelsH, w: cab.pixelsW, h: cab.pixelsH, xMm: c * cab.widthMm, yMm: r * cab.heightMm, widthMm: cab.widthMm, heightMm: cab.heightMm, zoneId: 'led-front', zoneName: 'LED front', panelType: 'standard' });
    const card = { id: 'led-front', name: 'LED front', enabled: true, panelType: 'standard', description: '', cabinet: Object.assign({}, cab), cols, rows, gapMm: 0,
      physical: { xMm: 0, yMm: 0, widthMm: cols * cab.widthMm, heightMm: rows * cab.heightMm, rotationDeg: 0 }, output: { xPx: 0, yPx: 0, widthPx: cols * cab.pixelsW, heightPx: rows * cab.pixelsH }, cabinetRects: rects, blanks: [] };
    const record = { id, name, mapperScreen: true, panelType: 'standard', panelDescription: '', cabinetW: cab.widthMm, cabinetH: cab.heightMm, pixelsW: cab.pixelsW, pixelsH: cab.pixelsH, cols, rows, gridLayout: {},
      screenLayout: { schema: 'showave-grid-layout.v2', version: 2, layoutId: id, origin: { kind: 'stage-booth' }, cards: [card] },
      sendSetup: { to: ['stage'], screens: {} }, stageLink: { itemId: item.id, part: 'ledFront', by: 'stage', at: Date.now() } };
    try { Hub.set('grid.screens', Object.assign({}, records, { [id]: record }), { reason: 'stage-booth-screen' }); }
    catch (error) { say(`The Grid Tool screen could not be made: ${error && error.message ? error.message : 'no reason given'}`, 'bad'); return; }
    readGrid(Hub.get('grid.screens', {}));
    say(`“${name}” is now a Grid Tool screen: ${cols} × ${rows} cabinets of 500 × 500 mm. Set its LED product and size in the Grid Tool. Undo in the Stage does not remove it; delete it in the Grid Tool.`, 'good');
  }
  /* ------------------------------------------------------------------ Stage screens are Grid Tool screens */
  /* 2026-11-28. The user, on the Stage's own LED screen: "bring in the ... full grid tool strategy here ... so that we
     have the meters of the screen, type of the screen", then "Yes, build it" to .showave-launcher\stage-screen-target-
     20261128. One screen, two views: a screen added in the Stage is one shared Grid Tool record in grid.screens, marked
     stageLink {part: 'screen', by: 'stage'}. It is a layout of its own, because the Stage places a whole layout as one
     piece and a screen on a stage stands, turns and leans on its own. The Grid Tool decides its panel type, panels across
     x down and blank panels; the Stage keeps only its place (Turn, Lean, Roll) and content, in screenWalls. The panel
     here copies the Grid Tool's controls and words; every change goes through the Grid Tool's own layout code
     (showave-grid-layout.js, loaded into this page) and is one Stage step, which Undo takes back while nothing else has
     changed the screen since. Older Stage screens stay as they are until "Make it a Grid Tool screen". */
  const GRID_PANEL_TYPES = Object.freeze([{"value":"transparent-500x1000-128x128","label":"Transparent LED Screen 500x1000 / 128x128","widthMm":500,"heightMm":1000,"pixelsW":128,"pixelsH":128},{"value":"p39-500x1000-128x256","label":"P3.9 Main Screen 500x1000 / 128x256","widthMm":500,"heightMm":1000,"pixelsW":128,"pixelsH":256},{"value":"p39-500x500-128x128","label":"P3.9 Square Screen 500x500 / 128x128","widthMm":500,"heightMm":500,"pixelsW":128,"pixelsH":128},{"value":"p26-500x500-192x192","label":"P2.6 Detail Screen 500x500 / 192x192","widthMm":500,"heightMm":500,"pixelsW":192,"pixelsH":192},{"value":"p2-500x500-250x250","label":"P2 Detail Screen 500x500 / 250x250","widthMm":500,"heightMm":500,"pixelsW":250,"pixelsH":250},{"value":"p19-500x500-263x263","label":"P1.9 Fine Screen 500x500 / 263x263","widthMm":500,"heightMm":500,"pixelsW":263,"pixelsH":263},{"value":"wide-1000x500-256x128","label":"Wide Banner Screen 1000x500 / 256x128","widthMm":1000,"heightMm":500,"pixelsW":256,"pixelsH":128}]); // the Grid Tool's own panel types, written in from grid-tool.html when this file is built
  const GS_FABULUX = Object.freeze([{"id":"cd-sector-p39","series":"CD Series","model":"CD Series Sector P3.9","shape":"sector","widthMm":500,"heightMm":500,"pixelsW":128,"pixelsH":128,"weightKg":4.5,"note":"Flat quarter circle, 500 mm radius; 4 make a 1 m circle; fits the ends of Spider, Alpha and BN cabinets","source":"fabuluxled.com CD Series (500 x 500 Sector; sector cabinet 4.5 kg) and DVI's RFQ (P3.9); 128 x 128 px is P3.9 over 500 mm"},{"id":"cd-triangular-p39","series":"CD Series","model":"CD Series Triangular P3.9","shape":"triangle","widthMm":500,"heightMm":500,"pixelsW":128,"pixelsH":128,"weightKg":3.6,"note":"Flat right triangle with 500 mm sides; 4 make a diamond","source":"fabuluxled.com CD Series (500 x 500 Triangle; triangular cabinet 3.6 kg) and DVI's RFQ (P3.9); 128 x 128 px is P3.9 over 500 mm"},{"id":"vr-sector-p39","series":"VR Series","model":"VR Series Sector P3.9","shape":"curved","widthMm":500,"heightMm":500,"pixelsW":128,"pixelsH":128,"weightKg":null,"note":"Curved corner piece for round-cornered boxes and columns; its curve is not supplied","source":"DVI's RFQ (500 x 500 mm, P3.9); not listed on fabuluxled.com"},{"id":"ox-p39","series":"OX Series","model":"OX Series P3.9","shape":"square","widthMm":500,"heightMm":500,"pixelsW":128,"pixelsH":128,"weightKg":null,"note":"Outdoor; seamless 90° corners and cubes; optional ±10° curve lock","source":"fabuluxled.com OX Series (500 x 500, P3.9); 128 x 128 px is P3.9 over 500 mm"},{"id":"ofc-p39","series":"OFC Series","model":"OFC Series P3.9","shape":"folding","widthMm":500,"heightMm":500,"depthMm":80,"pixelsW":128,"pixelsH":128,"weightKg":null,"note":"Outdoor IP66; folds ±45° with its handle; columns down to 1.27 m across","source":"fabuluxled.com OFC Series (500 x 500 x 80 mm, P3.9); 128 x 128 px is P3.9 over 500 mm"},{"id":"fc-mini-p39","series":"FC Series Mini 4-in-1","model":"FC Series Mini 4-in-1 P3.9","shape":"folding","widthMm":500,"heightMm":500,"depthMm":80,"pixelsW":128,"pixelsH":128,"weightKg":null,"note":"Indoor; bends up to 45° in 10 steps; 8 make a column 1.2 m across","source":"fabuluxled.com FC Series [Mini 4in1 LED] (500 x 500 x 80 mm, P1.95 / 2.6 / 3.9); 128 x 128 px is P3.9 over 500 mm"}]); // DVI's FABULUX panels (2026-11-30), from ..\grid-blank-shape-20261130\parts\fabulux-panels.json when this file is built
  const GS_PART = 'screen', GS_DEFAULT_TYPE = 'p39-500x1000-128x256';
  const gsSteps = new Map(), gsLater = new Set(), gsConvertChoice = new Map(); // 'stamp>stamp' -> {gridId, before, after}
  let gsApiWait = null, gsCursor = null, gsFocusMap = '';
  function gsApi() { // the Grid Tool's layout code, loaded once into this page
    if (global.ShowaveGridLayout) return global.ShowaveGridLayout;
    if (!gsApiWait) gsApiWait = new Promise(resolve => { const s = doc.createElement('script'); s.src = 'showave-grid-layout.js'; s.onload = () => resolve(global.ShowaveGridLayout || null); s.onerror = () => resolve(null); doc.head.append(s); })
      .then(api => { try { if (api) renderPanels(); else say('The Grid Tool\'s layout code could not be loaded in this window.', 'bad'); } catch (_) { /* the Stage is still starting */ } return api; });
    return null;
  }
  function gsAll() { try { const v = Hub && typeof Hub.get === 'function' ? Hub.get('grid.screens', {}) : {}; return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch (_) { return {}; } }
  function gsMade(record) { return !!(record && record.stageLink && record.stageLink.part === GS_PART && record.stageLink.by === 'stage'); }
  function gsCardOf(record) { const cards = record && record.screenLayout && Array.isArray(record.screenLayout.cards) ? record.screenLayout.cards : []; return cards.length === 1 ? cards[0] : null; }
  function gsBlankList(card) { // a screen's blank panels inside its grid, each once, row by row (as the Grid Tool keeps them)
    const seen = new Set(), out = [], cols = num(card && card.cols, 0), rows = num(card && card.rows, 0);
    (card && Array.isArray(card.blanks) ? card.blanks : []).forEach(p => { const column = Number(p && p.column), row = Number(p && p.row), k = column + ',' + row;
      if (Number.isInteger(column) && Number.isInteger(row) && column >= 0 && row >= 0 && column < cols && row < rows && !seen.has(k)) { seen.add(k); out.push({ column, row }); } });
    return out.sort((a, b) => a.row - b.row || a.column - b.column);
  }
  function gsSig(record) { // a key of a layout's panels; the Grid Tool sends its wiring figures with the same key (gridEngineering)
    const cards = record && record.screenLayout && Array.isArray(record.screenLayout.cards) ? record.screenLayout.cards : [];
    return JSON.stringify(cards.filter(c => c && c.enabled !== false).map(c => { const cab = c.cabinet || {}; return [+c.cols, +c.rows, +cab.widthMm, +cab.heightMm, +cab.pixelsW, +cab.pixelsH, gsBlankList(c).map(p => p.column + ',' + p.row).join(' ')]; }));
  }
  const gsSize = (a, b) => !!(a && b) && +a.widthMm === +b.widthMm && +a.heightMm === +b.heightMm && +a.pixelsW === +b.pixelsW && +a.pixelsH === +b.pixelsH;
  const gsN = n => Math.round(n).toLocaleString('en-GB');
  let gsLibCache = null;
  function gsLibrary() { // maker cabinets imported into the Grid Tool's cabinet library (kept in grid.panelTypes); read again only when it changes
    try {
      if (!Hub || typeof Hub.get !== 'function') return [];
      const stamp = Hub.get('grid.panelTypes.updatedAt', 0);
      if (gsLibCache && gsLibCache.stamp === stamp) return gsLibCache.list;
      const v = Hub.get('grid.panelTypes', null);
      const list = (v && Array.isArray(v.cabinets) ? v.cabinets : []).filter(c => c && c.manufacturer && c.model && [c.widthMm, c.heightMm, c.pixelsW, c.pixelsH].every(x => Number(x) > 0)).slice(0, 2000);
      gsLibCache = { stamp, list }; return list;
    } catch (_) { return []; }
  }
  function gsTypes() { // the panel types the Stage offers: the Grid Tool's own, then the maker cabinets imported there
    const own = GRID_PANEL_TYPES.map(t => ({ value: t.value, label: t.label, widthMm: t.widthMm, heightMm: t.heightMm, pixelsW: t.pixelsW, pixelsH: t.pixelsH, from: 'Screens & Cabinets' }));
    const lib = gsLibrary().map(c => ({ value: `lib:${c.manufacturer}|${c.model}|${+c.widthMm}x${+c.heightMm}x${+c.pixelsW}x${+c.pixelsH}`, label: `${c.manufacturer} ${c.model}`, widthMm: +c.widthMm, heightMm: +c.heightMm, pixelsW: +c.pixelsW, pixelsH: +c.pixelsH, from: `cabinet library${c.source ? `, ${c.source}` : ''}`,
      spec: { manufacturer: String(c.manufacturer), model: String(c.model), source: String(c.source || ''), widthMm: +c.widthMm, heightMm: +c.heightMm, pixelsW: +c.pixelsW, pixelsH: +c.pixelsH, weightKg: Number(c.weightKg) > 0 ? +c.weightKg : null, powerMaxW: Number(c.powerMaxW) > 0 ? +c.powerMaxW : null, powerAverageW: Number(c.powerAverageW) > 0 ? +c.powerAverageW : null } }));
    /* whole panels only: CD shapes are placed on a screen's panels in the Grid Tool (polish step 1, 2026-11-30) */
    const fab = GS_FABULUX.filter(p => !(p.shape === 'sector' || p.shape === 'triangle')).map(p => ({ value: 'fab:' + p.id, label: 'FABULUX ' + p.model, widthMm: p.widthMm, heightMm: p.heightMm, pixelsW: p.pixelsW, pixelsH: p.pixelsH, from: 'fabuluxled.com and your RFQ',
      spec: { fabulux: p.id, manufacturer: 'FABULUX', model: p.model, series: p.series, source: p.source, description: p.note, widthMm: p.widthMm, heightMm: p.heightMm, pixelsW: p.pixelsW, pixelsH: p.pixelsH, weightKg: p.weightKg, powerMaxW: null, powerAverageW: null } }));
    return own.concat(fab, lib); // the FABULUX panels with only the maker's own figures (2026-11-30)
  }
  /* Shaped panels (2026-11-30, as the Grid Tool keeps them): card.shapes [{column,row,kind,corner}], kind 'sector' or 'triangle',
     corner the cut-away corner 'tl' 'tr' 'br' 'bl'; none on a blank position. */
  function gsShapeList(card) {
    const cols = +card.cols || 0, rows = +card.rows || 0, blank = new Set(gsBlankList(card).map(p => p.column + ',' + p.row)), seen = new Set(), out = [];
    for (const s of Array.isArray(card.shapes) ? card.shapes : []) { const c = Number(s && s.column), r = Number(s && s.row), k = c + ',' + r;
      if (Number.isInteger(c) && Number.isInteger(r) && c >= 0 && r >= 0 && c < cols && r < rows && !seen.has(k) && !blank.has(k) && (s.kind === 'sector' || s.kind === 'triangle') && ['tl', 'tr', 'br', 'bl'].includes(s.corner)) { seen.add(k); out.push({ column: c, row: r, kind: s.kind, corner: s.corner }); } }
    return out;
  }
  function gsShapePaths(kind, corner, x, y, w, h) { // keep (the panel's face) and cut (the part cut away), y down; as gridShapePaths in the Grid Tool
    const fu = corner === 'tr' || corner === 'br', fv = corner === 'br' || corner === 'bl', q = v => Math.round(v * 100) / 100;
    const P = (u, v) => `${q(x + (fu ? 1 - u : u) * w)} ${q(y + (fv ? 1 - v : v) * h)}`, sweep = s => (fu !== fv ? 1 - s : s);
    if (kind === 'sector') return { keep: `M${P(1, 1)}L${P(0, 1)}A${q(w)} ${q(h)} 0 0 ${sweep(1)} ${P(1, 0)}Z`, cut: `M${P(0, 1)}L${P(0, 0)}L${P(1, 0)}A${q(w)} ${q(h)} 0 0 ${sweep(0)} ${P(0, 1)}Z` };
    return { keep: `M${P(0, 1)}L${P(1, 1)}L${P(1, 0)}Z`, cut: `M${P(0, 0)}L${P(1, 0)}L${P(0, 1)}Z` };
  }
  function gsShapeTag(s, x, y, w, h) { // the CD panel's place label as on the cabinet ("↖ L"), inside the panel; as in the Grid Tool's Setup map
    const side = Math.min(w, h); if (side < 12) return '';
    const fu = s.corner === 'tr' || s.corner === 'br', fv = s.corner === 'br' || s.corner === 'bl', u = s.kind === 'sector' ? 0.58 : 0.68, v = s.kind === 'sector' ? 0.58 : 0.66, q = n => Math.round(n * 100) / 100;
    const arrow = { tl: '↖', tr: '↗', br: '↘', bl: '↙' }[s.corner], text = side >= 26 ? arrow + ' ' + (s.corner === 'tl' || s.corner === 'bl' ? 'L' : 'R') : arrow;
    return `<text class="gs3-tag" x="${q(x + (fu ? 1 - u : u) * w)}" y="${q(y + (fv ? 1 - v : v) * h)}" font-size="${q(side * (side >= 26 ? 0.34 : 0.5))}">${text}</text>`;
  }
  /* On the 3D Stage: 'column,row' -> the screen shader's shape code (3-6 a quarter circle, 7-10 a right triangle, by cut
     corner tl tr br bl). Each shaped panel is a face of its own, cut by the shader, with no square frame behind it. */
  function wallShapeMap(card) {
    const cols = Math.round(num(card && card.cols, 0)), rows = Math.round(num(card && card.rows, 0)), out = new Map(), blank = wallBlankSet(card) || new Set(), corners = ['tl', 'tr', 'br', 'bl'];
    if (!(cols > 0 && rows > 0) || !Array.isArray(card.shapes)) return null;
    card.shapes.forEach(s => { const c = Number(s && s.column), r = Number(s && s.row), k = c + ',' + r, at = corners.indexOf(s && s.corner);
      if (Number.isInteger(c) && Number.isInteger(r) && c >= 0 && r >= 0 && c < cols && r < rows && at >= 0 && (s.kind === 'sector' || s.kind === 'triangle') && !blank.has(k) && !out.has(k)) out.set(k, (s.kind === 'sector' ? 3 : 7) + at); });
    return out.size ? out : null;
  }
  function wallShapedPieces(pieces, piece, shaped, column) { // a piece of one cell for each shaped panel, carrying its shape code
    if (!shaped) return;
    shaped.forEach((code, k) => { const i = k.indexOf(','), c = +k.slice(0, i), r = +k.slice(i + 1); if (column != null && c !== column) return; const at = column != null ? column : c; piece(at, at + 1, r, r + 1); pieces[pieces.length - 1].shape = code; });
  }
  function gsSpec(card, record) { // the maker's figures on a screen, only while they still describe its panels
    const s = (card && card.cabinetSpecification) || (record && gsCardOf(record) === card ? record.cabinetSpecification : null);
    return s && card && gsSize(s, card.cabinet) ? s : null;
  }
  function gsTypeOfCard(card, record, types) { // the panel type a screen has: the maker cabinet it was given, else the Grid Tool type of its size, else its own size
    const cab = card.cabinet || {}, spec = gsSpec(card, record);
    if (spec) return types.find(t => t.spec && t.spec.manufacturer === spec.manufacturer && t.spec.model === spec.model && gsSize(t, cab)) || { value: 'spec', label: `${spec.manufacturer} ${spec.model}`, widthMm: +cab.widthMm, heightMm: +cab.heightMm, pixelsW: +cab.pixelsW, pixelsH: +cab.pixelsH, from: 'its maker sheet', spec };
    return types.find(t => !t.spec && gsSize(t, cab)) || { value: 'custom', label: `Custom ${gsN(cab.widthMm)} × ${gsN(cab.heightMm)} mm`, widthMm: +cab.widthMm, heightMm: +cab.heightMm, pixelsW: +cab.pixelsW, pixelsH: +cab.pixelsH, from: 'set in the Grid Tool' };
  }
  function gsTypeWords(t) {
    const pw = t.widthMm / t.pixelsW, ph = t.heightMm / t.pixelsH, pitch = Math.abs(pw - ph) < 0.05 ? pw.toFixed(1) : `${pw.toFixed(1)} × ${ph.toFixed(1)}`;
    return `${gsN(t.widthMm)} × ${gsN(t.heightMm)} mm · ${gsN(t.pixelsW)} × ${gsN(t.pixelsH)} px · pitch ${pitch} mm · from ${t.from}`;
  }
  function gsUniqueName(stem) { const taken = new Set(Object.values(gsAll()).map(r => String(r && r.name || '').toLowerCase())); let name = stem, n = 2; while (taken.has(name.toLowerCase())) name = `${stem} ${n++}`; return name; }
  function gsNewRecord(name, cab, cols, rows, colour, spec) { // a layout with one screen, as the Grid Tool keeps it (the DJ booth front is made the same way)
    const id = 'grid-display:' + (global.crypto && typeof global.crypto.randomUUID === 'function' ? global.crypto.randomUUID() : Date.now().toString(36) + '-' + Math.random().toString(36).slice(2));
    const rects = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) rects.push({ column: c, row: r, x: c * cab.pixelsW, y: r * cab.pixelsH, w: cab.pixelsW, h: cab.pixelsH, xMm: c * cab.widthMm, yMm: r * cab.heightMm, widthMm: cab.widthMm, heightMm: cab.heightMm, zoneId: 'screen', zoneName: name, panelType: 'standard' });
    const card = { id: 'screen', name, enabled: true, panelType: 'standard', description: spec ? `${spec.manufacturer} ${spec.model}` : '', cabinet: Object.assign({}, cab), cols, rows, gapMm: 0,
      physical: { xMm: 0, yMm: 0, widthMm: cols * cab.widthMm, heightMm: rows * cab.heightMm, rotationDeg: 0 }, output: { xPx: 0, yPx: 0, widthPx: cols * cab.pixelsW, heightPx: rows * cab.pixelsH }, cabinetRects: rects, blanks: [] };
    if (colour) card.color = colour;
    if (spec) card.cabinetSpecification = clone(spec);
    return { id, name, mapperScreen: true, panelType: 'standard', panelDescription: card.description, cabinetW: cab.widthMm, cabinetH: cab.heightMm, pixelsW: cab.pixelsW, pixelsH: cab.pixelsH, cols, rows, gridLayout: {},
      screenLayout: { schema: 'showave-grid-layout.v2', version: 2, layoutId: id, origin: { kind: 'stage-screen' }, cards: [card] },
      sendSetup: { to: ['stage'], screens: {} }, stageLink: { itemId: '', part: GS_PART, by: 'stage', at: Date.now() } };
  }
  function gsLegacy(record) { // the record's own size fields follow its one screen (the Grid Tool's form reads them)
    const card = gsCardOf(record); if (!card) return record;
    const cab = card.cabinet || {}; Object.assign(record, { cabinetW: cab.widthMm, cabinetH: cab.heightMm, pixelsW: cab.pixelsW, pixelsH: cab.pixelsH, cols: card.cols, rows: card.rows, name: record.name || card.name });
    return record;
  }
  function gsWrite(gridId, record, reason) { // one record of grid.screens (null removes it), stamped as the Grid Tool's own writer stamps it
    const all = Object.assign({}, gsAll()); if (record) all[gridId] = record; else delete all[gridId];
    const api = global.ShowaveGridLayout;
    try {
      if (api && typeof api.writeScreens === 'function') api.writeScreens(Hub, all, reason);
      else if (typeof Hub.transaction === 'function') Hub.transaction(state => { const grid = state.grid && typeof state.grid === 'object' && !Array.isArray(state.grid) ? state.grid : (state.grid = {}); grid.screens = all; grid.updatedAt = Date.now(); }, { changedPath: 'grid.screens', reason }); // as writeScreens does: the freshest grid wins between windows
      else Hub.set('grid.screens', all, { reason });
    } catch (error) { say(`The Grid Tool screen could not be saved: ${error && error.message ? error.message : 'no reason given'}`, 'bad'); return false; }
    readGrid(Hub.get('grid.screens', {}));
    return true;
  }
  function gsOwned(record) { // what a Stage step changes in a shared screen: its name, panels, blanks and panel type (not its Send or the Grid Tool's settings)
    if (!record) return 'none';
    const cards = record.screenLayout && Array.isArray(record.screenLayout.cards) ? record.screenLayout.cards : [];
    return JSON.stringify([String(record.name || ''), cards.map(c => { const cab = c.cabinet || {}, s = c.cabinetSpecification; return [String(c.name || ''), +c.cols, +c.rows, +cab.widthMm, +cab.heightMm, +cab.pixelsW, +cab.pixelsH, gsBlankList(c).map(p => p.column + ',' + p.row).join(' '), s ? `${s.manufacturer}|${s.model}` : '', String(c.description || '')]; })]);
  }
  function gsStepKeep(before, after, step) { gsSteps.set(before + '>' + after, step); if (gsSteps.size > 240) gsSteps.delete(gsSteps.keys().next().value); }
  function gsStepFor(key, side) { // Undo ('before') or Redo ('after') of a Stage step that changed a shared screen; '' or a note for the user
    const step = gsSteps.get(key); if (!step) return '';
    const now = gsAll()[step.gridId] || null, expect = side === 'before' ? step.after : step.before, want = side === 'before' ? step.before : step.after;
    const name = (step.after || step.before || {}).name || 'The screen', away = !layout.screenWalls[step.gridId];
    if (gsOwned(now) !== gsOwned(expect)) return now ? `“${name}” was changed in the Grid Tool since, so the Grid Tool keeps it as it is${away ? '; it is off this stage now (Add lists it to put back)' : ''}.` : `“${name}” was removed in the Grid Tool since.`;
    if (!want && now && now.send && Number(now.send.version) > 0) return `“${name}” was sent from the Grid Tool since, so it stays there${away ? '; it is off this stage now (Add lists it to put back)' : ''}.`;
    const next = want ? clone(want) : null;
    if (next && now) ['send', 'sendSetup', 'gridLayout', 'mapperSplit'].forEach(k => { if (k in now) next[k] = clone(now[k]); else delete next[k]; }); // what the Grid Tool did since (its Send, its settings) stays
    gsWrite(step.gridId, next, side === 'before' ? 'stage-grid-screen-undo' : 'stage-grid-screen-redo');
    return '';
  }
  function gsEdit(gridId, label, change) { // one change of a shared screen through the Grid Tool's layout code: one Stage step
    try {
      const api = gsApi(); if (!api) { say('One moment: the Grid Tool\'s layout code is still loading.'); return false; }
      const before = gsAll()[gridId]; if (!before) { say('This screen is not in the Grid Tool any more.', 'bad'); return false; }
      let after;
      try { after = change(api, before); } catch (error) { say(error && error.message ? error.message : String(error), 'bad'); renderPanels(); return false; }
      let same = !after; try { same = same || JSON.stringify(after) === JSON.stringify(api.importRecord ? api.importRecord(before) : before); } catch (_) { /* compared as it is */ }
      if (same) { renderPanels(); return false; } // nothing changed: no step
      gsLegacy(after);
      if (!gsWrite(gridId, after, 'stage-grid-screen')) return false;
      commit(label, null, { grid: { gridId, before, after } });
      return true;
    } finally {
      if (gsFocusMap) { const id = gsFocusMap; gsFocusMap = ''; requestAnimationFrame(() => { const host = byId('stageInspector'), map = host && host.querySelector(`svg.gs3-map[data-grid="${CSS.escape(id)}"]`); if (map) { map.focus({ preventScroll: true }); gsCursorDraw(map); } }); }
    }
  }
  function gsAddScreen(curved) { // Add › LED screen or Curved screen: a Grid Tool screen of its own, where the view looks
    if (!Hub || typeof Hub.get !== 'function' || typeof Hub.set !== 'function') { say('The Grid Tool cannot be reached from this window. Open the Stage inside SHOWAVE.', 'bad'); return ''; }
    const type = GRID_PANEL_TYPES.find(t => t.value === GS_DEFAULT_TYPE) || GRID_PANEL_TYPES[0];
    if (!type) { say('The Grid Tool\'s panel types are missing from this build.', 'bad'); return ''; }
    const cab = { widthMm: type.widthMm, heightMm: type.heightMm, pixelsW: type.pixelsW, pixelsH: type.pixelsH }, cols = curved ? 20 : 12, rows = curved ? 4 : 3;
    const name = gsUniqueName(curved ? 'Curved screen' : 'LED screen'), record = gsNewRecord(name, cab, cols, rows, '', null), gridId = record.id, [cx, cy] = viewCentre();
    const place = { x: +num(cx, 0).toFixed(2), y: +num(cy, 0).toFixed(2), z: 1.8, rotationDeg: 0, hidden: false, unifiedMedia: true };
    if (curved) place.curve = { sections: [{ cols, angle: 3, locked: false }] };
    if (!gsWrite(gridId, record, 'stage-grid-screen-add')) return '';
    commit(`Add ${name}`, l => { l.screenWalls[gridId] = place; }, { grid: { gridId, before: null, after: record } });
    select(`wall:${gridId}`);
    say(`${name} added: a Grid Tool screen of ${cols} × ${rows} panels, ${(cols * cab.widthMm / 1000).toFixed(2)} × ${(rows * cab.heightMm / 1000).toFixed(2)} m. Choose its panel type and size here or in the Grid Tool.`, 'good');
    return gridId;
  }
  function gsDelete(gridId) { // a screen made in the Stage goes from the Stage and the Grid Tool together; Undo brings both back
    const record = gsAll()[gridId]; if (!record || !gsMade(record)) return;
    if (!gsWrite(gridId, null, 'stage-grid-screen-delete')) return;
    commit(`Delete ${record.name}`, l => { delete l.screenWalls[gridId]; }, { grid: { gridId, before: record, after: null } });
    say(`${record.name} deleted, here and in the Grid Tool. Undo brings it back.`);
  }
  function gsOpen(gridId, canvas) { // Open in Grid Tool, on its Pixel map or Wiring
    openGrid(gridId); if (!canvas) return;
    const host = hostWindow(), pick = tries => {
      try { const frame = host && host.OpenLiveWorkspaceHost && host.OpenLiveWorkspaceHost.getFrame ? host.OpenLiveWorkspaceHost.getFrame('grid') : null, d = frame && frame.contentWindow && frame.contentWindow.document;
        const select = d && d.getElementById('gridDisplaySelect'), tab = d && d.querySelector(`.grid-canvas-tab[data-grid-canvas="${canvas}"]`);
        if (select && select.value === gridId && tab) { tab.click(); return; } } catch (_) { return; }
      if (tries < 40) setTimeout(() => pick(tries + 1), 150);
    };
    pick(0);
  }
  /* The panel of a screen made in the Stage: 1 panel type, 2 panels, 3 shape, 4 place, 5 content, 6 engineering,
     7 the Grid Tool. Numbered as on the board. False when the layout has several screens: those keep the Grid Tool
     screens panel. */
  function gsPanel(out, wall, record) {
    const card = gsCardOf(record); if (!card) return false;
    gsBind();
    const api = gsApi(), gridId = wall.gridId, place = wall.place, cab = card.cabinet || {}, types = gsTypes(), type = gsTypeOfCard(card, record, types);
    const total = card.cols * card.rows, blanks = gsBlankList(card), active = total - blanks.length, off = api ? '' : 'disabled';
    const options = (types.some(t => t.value === type.value) ? '' : `<option value="${safe(type.value)}" selected>${safe(type.label)}</option>`)
      + types.map(t => `<option value="${safe(t.value)}"${t.value === type.value ? ' selected' : ''}>${safe(t.label)}</option>`).join('');
    const stepper = (dim, value, word) => `<span class="gs3-step"><button type="button" data-act="gs-step" data-dim="${dim}" data-by="-1" aria-label="One panel fewer ${word}" ${api && value > 1 ? '' : 'disabled'}>−</button><input type="number" data-field="gs-${dim}" value="${value}" min="1" max="80" step="1" aria-label="Panels ${word}" ${off}><button type="button" data-act="gs-step" data-dim="${dim}" data-by="1" aria-label="One panel more ${word}" ${api && value < 80 ? '' : 'disabled'}>+</button><small>${word}</small></span>`;
    const key = (kind, label, disabled) => `<button type="button" data-act="gs-shape" data-kind="${kind}" ${api && !disabled ? '' : 'disabled'}>${label}</button>`;
    const main = Object.keys(gsAll()).length > 1 && card.mainScreen ? 'Main screen · ' : '';
    out.innerHTML = `<header><small>LED SCREEN · GRID TOOL SCREEN</small><input class="stage-name" data-field="gsName" value="${safe(record.name || card.name)}" aria-label="Name" ${off}></header>
      <p class="stage-meta">${main}Its own layout in the Grid Tool. A change here shows there at once; one there shows here when the Grid Tool sends it.</p>
      ${api ? '' : '<p class="stage-hint">Loading the Grid Tool\'s layout code…</p>'}
      <section class="gs3-sec"><h4 class="gs3-h"><b>1</b>Panel type</h4><label class="stage-field wide"><span class="gs3-sr">Panel type</span><select data-field="gsType" ${off}>${options}</select></label><p class="gs3-note">${safe(gsTypeWords(type))}</p></section>
      <section class="gs3-sec"><h4 class="gs3-h"><b>2</b>Panels</h4><div class="gs3-steps">${stepper('cols', card.cols, 'across')}${stepper('rows', card.rows, 'down')}</div>
        <p class="gs3-chips"><span>${(card.cols * cab.widthMm / 1000).toFixed(2)} × ${(card.rows * cab.heightMm / 1000).toFixed(2)} m</span><span>${gsN(card.cols * cab.pixelsW)} × ${gsN(card.rows * cab.pixelsH)} px</span><span>${gsN(active)} of ${gsN(total)} panels</span></p>
        <p class="gs3-note">Whole panels only: the size and the pixels follow from the panels, so they are shown, not typed.</p></section>
      <section class="gs3-sec"><h4 class="gs3-h"><b>3</b>Shape</h4>${gsMapSvg(card, gridId)}<p class="gs3-note" role="status">${blanks.length ? `${gsN(blanks.length)} blank, gone from the stage: the stage shows through.` : 'Click or drag over the panels to take them out; again to put them back.'}</p>
        <div class="gs3-keys">${key('top', 'Top corners')}${key('corners', 'Four corners')}${key('checker', 'Checker')}${key('invert', 'Invert')}${key('clear', 'Put all back', !blanks.length)}</div>
        ${curveEditorHtml(curveFrameFor(`wall:${gridId}`))}</section>
      <section class="gs3-sec"><h4 class="gs3-h"><b>4</b>Place</h4><div class="stage-fields">${field('wx', 'X', place.x, 0.05)}${field('wy', 'Y', place.y, 0.05)}${field('wz', 'Off the floor', place.z, 0.05)}${field('wr', 'Turn °', place.rotationDeg || 0, 1)}${field('wl', 'Lean °', place.pitchDeg || 0, 1)}${field('wroll', 'Roll °', place.tiltDeg || 0, 1)}</div>
        <p class="gs3-note">Turn about the vertical, Lean forward (+) or back (−) about its bottom edge, Roll on its own face.</p></section>
      <section class="gs3-sec"><h4 class="gs3-h"><b>5</b>Content</h4>${feedRows([['wSource', 'Content', place.source, WALL_EXTRA, { id: `wall:${gridId}`, wall }]])}</section>
      <section class="gs3-sec"><h4 class="gs3-h"><b>6</b>Engineering</h4>${gsEngineering(gridId, card, record, active)}</section>
      <section class="gs3-sec"><h4 class="gs3-h"><b>7</b>Grid Tool</h4><div class="stage-actions"><button type="button" class="stage-primary" data-act="gs-open" data-canvas="">Open in Grid Tool</button><button type="button" data-act="gs-open" data-canvas="map">Pixel map</button><button type="button" data-act="gs-open" data-canvas="wiring">Wiring</button></div></section>
      <div class="stage-actions"><button type="button" data-act="wall-hide">${place.hidden ? 'Show' : 'Hide'}</button><button type="button" data-act="frame">Frame</button>${gsMade(record) ? '<button type="button" data-act="gs-delete">Delete</button>' : ''}</div>`;
    if (gsFocusMap === gridId) { const map = out.querySelector('svg.gs3-map'); if (map) map.focus({ preventScroll: true }); } // a key on the map keeps its focus through the redraws of that change
    return true;
  }
  function gsEngineering(gridId, card, record, active) { // from the panel type's maker figures and the Grid Tool's wiring; where a figure is missing it says so
    const spec = gsSpec(card, record), kg = spec && Number(spec.weightKg) > 0 ? +spec.weightKg : null, pmax = spec && Number(spec.powerMaxW) > 0 ? +spec.powerMaxW : null, pavg = spec && Number(spec.powerAverageW) > 0 ? +spec.powerAverageW : null;
    const kw = w => `${(w / 1000).toFixed(2)} kW`, where = 'add the maker\'s figures in the Grid Tool: Screens & Cabinets › cabinet library, then choose that cabinet here';
    const weight = kg ? `${gsN(active * kg)} kg <small>${gsN(active)} × ${kg} kg</small>` : `<em>Not supplied for this panel type</em> <small>${where}</small>`;
    const power = pmax ? `${kw(active * pmax)} max${pavg ? ` · ${kw(active * pavg)} average` : ''} <small>${gsN(active)} × ${pmax} W</small>` : `<em>Not supplied</em> <small>${kg ? where : 'same place'}</small>`;
    let eng = null; try { const v = Hub && Hub.get ? Hub.get('gridEngineering', null) : null; eng = v && v.layouts && v.layouts[gridId] || null; } catch (_) {}
    const fresh = !!(eng && eng.sig === gsSig(record));
    const signal = fresh ? `${gsN(eng.ports)} port${eng.ports === 1 ? '' : 's'} on ${gsN(eng.senders)} sender${eng.senders === 1 ? '' : 's'}${eng.overloaded ? ' <em>more than the senders carry</em>' : ''}` : '<em>Not counted yet</em> <small>open Wiring in the Grid Tool</small>';
    const runs = fresh ? gsN(eng.powerRuns) : '<em>Not counted yet</em>';
    return `<dl class="gs3-eng"><dt>Weight</dt><dd>${weight}</dd><dt>Power</dt><dd>${power}</dd><dt>Signal</dt><dd>${signal}</dd><dt>Power runs</dt><dd>${runs}</dd></dl>`;
  }
  function gsCellShape(card) { // a panel's width and height to scale, the shorter side 1; a square when the cabinet is not known (2026-11-30)
    const cab = (card && card.cabinet) || {}, w = num(cab.widthMm, 0), h = num(cab.heightMm, 0);
    if (!(w > 0 && h > 0)) return { ax: 1, ay: 1, words: '' };
    const u = Math.min(w, h), mm = v => v.toLocaleString('en-US', { maximumFractionDigits: 1 });
    return { ax: w / u, ay: h / u, words: `, each ${mm(w)} × ${mm(h)} mm` };
  }
  function gsMapSvg(card, gridId) { // the screen's own panels, in its colour, to click or drag over (as in the Grid Tool's Setup)
    // Each panel in its real shape (2026-11-30, as in the Grid Tool's Setup): the cabinet's width and height to scale.
    const cols = card.cols, rows = card.rows, out = new Set(gsBlankList(card).map(p => p.column + ',' + p.row)), shape = gsCellShape(card), q = v => Math.round(v * 100) / 100;
    let gap = 2, k = Math.floor(Math.min((262 - (cols - 1) * gap) / (cols * shape.ax), (140 - (rows - 1) * gap) / (rows * shape.ay), 22));
    if (k < 7) { gap = 1; k = Math.floor(Math.min((262 - (cols - 1)) / (cols * shape.ax), (140 - (rows - 1)) / (rows * shape.ay))); }
    if (k < 3) { gap = 0; k = Math.max(1, Math.min(262 / (cols * shape.ax), 140 / (rows * shape.ay))); }
    const sw = q(k * shape.ax), sh = q(k * shape.ay), px = sw + gap, py = sh + gap, W = q(cols * px - gap), H = q(rows * py - gap);
    let cells = ''; const shaped = new Map(gsShapeList(card).map(s => [s.column + ',' + s.row, s])); // shaped panels in their outline, the part cut away dashed (2026-11-30)
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { const shp = shaped.get(c + ',' + r);
      if (shp) { const p = gsShapePaths(shp.kind, shp.corner, q(c * px), q(r * py), sw, sh); cells += `<path class="gs3-in" d="${p.keep}" data-c="${c}" data-r="${r}"/><path class="gs3-cut" d="${p.cut}"/>` + gsShapeTag(shp, q(c * px), q(r * py), sw, sh); continue; }
      cells += `<rect class="${out.has(c + ',' + r) ? 'gs3-out' : 'gs3-in'}" x="${q(c * px)}" y="${q(r * py)}" width="${sw}" height="${sh}" data-c="${c}" data-r="${r}"/>`; }
    const cur = gsCursor && gsCursor.gridId === gridId && gsCursor.c < cols && gsCursor.r < rows ? `<rect class="gs3-cur" x="${q(gsCursor.c * px)}" y="${q(gsCursor.r * py)}" width="${sw}" height="${sh}"/>` : '';
    return `<svg class="gs3-map" data-grid="${safe(gridId)}" data-cols="${cols}" data-rows="${rows}" data-pitch="${px}" data-px="${px}" data-py="${py}" data-s="${sw}" data-sw="${sw}" data-sh="${sh}" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" tabindex="0" role="application" aria-label="Panels of ${safe(card.name)}: ${cols} across, ${rows} down${shape.words}. Click or drag to take panels out or put them back; arrow keys move, Space changes a panel."${hexRgb(card.color) ? ` style="--sc:${safe(card.color)}"` : ''}>${cells}${cur}</svg>`; // no colour of its own: the accent, as on the Stage
  }
  function gsMapCell(svg, x, y) {
    const b = svg.getBoundingClientRect(), cols = +svg.dataset.cols, rows = +svg.dataset.rows;
    if (!b.width || !b.height || x < b.left || y < b.top || x > b.right || y > b.bottom) return null;
    return { c: Math.min(cols - 1, Math.floor((x - b.left) / b.width * cols)), r: Math.min(rows - 1, Math.floor((y - b.top) / b.height * rows)) };
  }
  function gsBlanksWith(card, cells, toBlank) { const next = new Map(gsBlankList(card).map(p => [p.column + ',' + p.row, p])); cells.forEach(cell => { const k = cell.c + ',' + cell.r; if (toBlank) next.set(k, { column: cell.c, row: cell.r }); else next.delete(k); }); return [...next.values()]; }
  function gsMapDown(event) { // a press on the map starts a stroke: every panel it crosses goes out (or back, when it starts on a gap); one step
    const svg = event.target.closest && event.target.closest('svg.gs3-map'); if (!svg || event.button !== 0) return;
    const host = event.currentTarget, gridId = svg.dataset.grid, card = gsCardOf(gsAll()[gridId]), first = card && gsMapCell(svg, event.clientX, event.clientY); if (!first) return;
    event.preventDefault();
    const out = new Set(gsBlankList(card).map(p => p.column + ',' + p.row)), toBlank = !out.has(first.c + ',' + first.r), cells = new Map();
    const live = () => host.querySelector(`svg.gs3-map[data-grid="${CSS.escape(gridId)}"]`);
    const mark = cell => { const k = cell.c + ',' + cell.r; if (!cell || cells.has(k) || out.has(k) === toBlank) return; cells.set(k, cell); const rect = live() && live().querySelector(`[data-c="${cell.c}"][data-r="${cell.r}"]`); if (rect) rect.setAttribute('class', `${toBlank ? 'gs3-out' : 'gs3-in'} gs3-mark`); };
    mark(first);
    try { host.setPointerCapture(event.pointerId); } catch (_) {}
    const move = ev => { const map = live(); const cell = map && gsMapCell(map, ev.clientX, ev.clientY); if (cell) mark(cell); };
    const up = ev => {
      ['pointermove', 'pointerup', 'pointercancel'].forEach(type => host.removeEventListener(type, type === 'pointermove' ? move : up));
      try { host.releasePointerCapture(event.pointerId); } catch (_) {}
      if (ev.type === 'pointercancel' || !cells.size) { renderPanels(); return; }
      gsEdit(gridId, toBlank ? 'Blank panels out' : 'Blank panels back', (api, rec) => { const c = gsCardOf(rec); return api.setBlanks(rec, c.id, gsBlanksWith(c, [...cells.values()], toBlank)); });
    };
    host.addEventListener('pointermove', move); host.addEventListener('pointerup', up); host.addEventListener('pointercancel', up);
  }
  function gsMapKey(event) { // the map by keyboard: arrows move the marker, Space or Enter changes the panel under it
    const svg = event.target.closest && event.target.closest('svg.gs3-map'); if (!svg) return;
    const gridId = svg.dataset.grid, cols = +svg.dataset.cols, rows = +svg.dataset.rows, step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key], flip = event.key === ' ' || event.key === 'Enter';
    if (!step && !flip) return;
    event.preventDefault(); event.stopPropagation();
    let cur = gsCursor && gsCursor.gridId === gridId ? gsCursor : { gridId, c: 0, r: 0 };
    cur = { gridId, c: clamp(cur.c, 0, cols - 1), r: clamp(cur.r, 0, rows - 1) };
    if (step) { gsCursor = { gridId, c: clamp(cur.c + step[0], 0, cols - 1), r: clamp(cur.r + step[1], 0, rows - 1) }; gsCursorDraw(svg); return; }
    gsCursor = cur; gsFocusMap = gridId;
    const card = gsCardOf(gsAll()[gridId]); if (!card) return;
    const out = gsBlankList(card).some(p => p.column === cur.c && p.row === cur.r);
    gsEdit(gridId, out ? 'Blank panel back' : 'Blank panel out', (api, rec) => { const c = gsCardOf(rec); return api.setBlanks(rec, c.id, gsBlanksWith(c, [cur], !out)); });
  }
  function gsShape(gridId, kind) { // the Grid Tool's ready shapes, the same rules
    gsEdit(gridId, { top: 'Top corners out', corners: 'Four corners out', checker: 'Checker', invert: 'Invert', clear: 'Put all back' }[kind] || 'Blank panels', (api, rec) => {
      const card = gsCardOf(rec), cols = card.cols, rows = card.rows, have = new Map(gsBlankList(card).map(p => [p.column + ',' + p.row, p])), add = (column, row) => have.set(column + ',' + row, { column, row });
      if (kind === 'top') { add(0, 0); add(cols - 1, 0); }
      else if (kind === 'corners') { add(0, 0); add(cols - 1, 0); add(0, rows - 1); add(cols - 1, rows - 1); }
      else if (kind === 'checker') { have.clear(); for (let row = 0; row < rows; row++) for (let column = 0; column < cols; column++) if ((row + column) % 2) add(column, row); }
      else if (kind === 'invert') { const now = new Set(have.keys()); have.clear(); for (let row = 0; row < rows; row++) for (let column = 0; column < cols; column++) if (!now.has(column + ',' + row)) add(column, row); }
      else if (kind === 'clear') have.clear();
      if (have.size >= cols * rows) throw new Error(`${card.name} keeps at least one panel.`);
      return api.setBlanks(rec, card.id, [...have.values()]);
    });
  }
  function gsCursorDraw(svg) { // the keyboard marker on the map, where Space or Enter will act
    const gridId = svg.dataset.grid, cols = +svg.dataset.cols, rows = +svg.dataset.rows;
    if (!gsCursor || gsCursor.gridId !== gridId) gsCursor = { gridId, c: 0, r: 0 };
    gsCursor = { gridId, c: clamp(gsCursor.c, 0, cols - 1), r: clamp(gsCursor.r, 0, rows - 1) };
    svg.querySelectorAll('.gs3-cur').forEach(n => n.remove());
    const sw = +(svg.dataset.sw || svg.dataset.s), sh = +(svg.dataset.sh || svg.dataset.s), px = +(svg.dataset.px || svg.dataset.pitch), py = +(svg.dataset.py || svg.dataset.pitch), q = v => Math.round(v * 100) / 100, rect = doc.createElementNS('http://www.w3.org/2000/svg', 'rect');
    rect.setAttribute('class', 'gs3-cur'); rect.setAttribute('x', q(gsCursor.c * px)); rect.setAttribute('y', q(gsCursor.r * py)); rect.setAttribute('width', sw); rect.setAttribute('height', sh); svg.appendChild(rect); // the cell's own width and height (2026-11-30)
  }
  function gsBind() { // the map's pointer and keys, once, on the panel that holds it
    const host = byId('stageInspector'); if (!host || host.dataset.gsBound) return; host.dataset.gsBound = '1';
    host.addEventListener('pointerdown', gsMapDown); host.addEventListener('keydown', gsMapKey);
    host.addEventListener('focusin', event => { const svg = event.target.closest && event.target.closest('svg.gs3-map'); if (svg) gsCursorDraw(svg); }); // the marker shows as soon as the map has the focus
  }
  /* The panel's fields (the inspector's change handler asks here first). True when handled. */
  function gsChange(id, key, input) {
    if (key === 'gsConvType' || key === 'gsConvSize') { const was = gsConvertChoice.get(id) || {}; gsConvertChoice.set(id, Object.assign({}, was, key === 'gsConvType' ? { type: input.value, size: '' } : { size: input.value })); renderPanels(); return true; }
    if (!id.startsWith('wall:')) return false;
    const gridId = id.slice(5);
    if (key === 'wl' || key === 'wroll') {
      const value = clamp(num(input.value, 0), key === 'wl' ? -90 : -180, key === 'wl' ? 90 : 180);
      commit(key === 'wl' ? 'Lean' : 'Roll', l => { l.screenWalls[gridId] = Object.assign({ x: 0, y: 4.4, z: 1.6, rotationDeg: 0 }, l.screenWalls[gridId] || {}, { [key === 'wl' ? 'pitchDeg' : 'tiltDeg']: value }); });
      return true;
    }
    if (key === 'gsName') { const name = String(input.value || '').trim().slice(0, 80); if (!name) { renderPanels(); return true; }
      gsEdit(gridId, `Rename ${name}`, (api, rec) => { const next = api.rename(rec, gsCardOf(rec).id, name); next.name = name; return next; }); return true; } // the Grid Tool's rename: its panels carry the name too
    if (key === 'gs-cols' || key === 'gs-rows') {
      const dim = key.slice(3), n = Math.round(clamp(num(input.value, 1), 1, 80));
      gsEdit(gridId, `Panels ${dim === 'cols' ? 'across' : 'down'}`, (api, rec) => api.setCabinet(rec, gsCardOf(rec).id, { [dim]: n }, { fitOutput: true })); return true;
    }
    if (key === 'gsType') {
      const type = gsTypes().find(t => t.value === input.value); if (!type) { renderPanels(); return true; }
      gsEdit(gridId, `Panel type ${type.label}`, (api, rec) => {
        const card = gsCardOf(rec), was = card.cabinetSpecification, fromSheet = was && card.description === `${was.manufacturer} ${was.model}`;
        const patch = { cabinet: { widthMm: type.widthMm, heightMm: type.heightMm, pixelsW: type.pixelsW, pixelsH: type.pixelsH }, panelType: /transparent|mesh/i.test(type.label) ? 'mesh' : 'standard' }; // as the Grid Tool's own panel-type menu does
        if (type.spec) patch.description = type.label; else if (fromSheet) patch.description = ''; // a description written in the Grid Tool stays
        const next = api.setCabinet(rec, card.id, patch, { fitOutput: true });
        const c = gsCardOf(next); if (type.spec) c.cabinetSpecification = clone(type.spec); else delete c.cabinetSpecification;
        next.panelDescription = c.description || ''; return next;
      });
      return true;
    }
    return false;
  }
  /* The panel's buttons (the inspector's click handler hands every data-act starting gs- here). */
  function gsAct(act, button, id) {
    const gridId = id && id.startsWith('wall:') ? id.slice(5) : '';
    if (act === 'gs-open') { if (gridId) gsOpen(gridId, button.dataset.canvas || ''); return; }
    if (act === 'gs-delete') { if (gridId) gsDelete(gridId); return; }
    if (act === 'gs-shape') { if (gridId) gsShape(gridId, button.dataset.kind); return; }
    if (act === 'gs-step' && gridId) {
      const dim = button.dataset.dim === 'rows' ? 'rows' : 'cols', by = Number(button.dataset.by) || 0;
      gsEdit(gridId, `Panels ${dim === 'cols' ? 'across' : 'down'}`, (api, rec) => { const card = gsCardOf(rec); return api.setCabinet(rec, card.id, { [dim]: Math.round(clamp(card[dim] + by, 1, 80)) }, { fitOutput: true }); });
      return;
    }
    const item = id ? itemById(id) : null;
    if (act === 'gs-later' && item) { if (button.dataset.again) gsLater.delete(item.id); else gsLater.add(item.id); renderPanels(); return; }
    if (act === 'gs-convert' && item) gsConvert(item);
  }
  /* An older Stage screen: one card makes it a Grid Tool screen, rounded to whole panels of the chosen type. Its place,
     angles and content are kept; it is one step, so Undo takes it back; nothing changes without the button. */
  function gsCountWords(x) { const n = Math.floor(x + 1e-6), f = x - n; if (f < 0.02) return String(n); if (f > 0.98) return String(n + 1); const q = [[0.25, '¼'], [0.5, '½'], [0.75, '¾']].find(([v]) => Math.abs(f - v) < 0.03); return q ? `${n || ''}${q[1]}` : x.toFixed(2); }
  function gsRoundings(item, type) {
    const cw = type.widthMm / 1000, ch = type.heightMm / 1000, fc = num(item.w, 0) / cw, fr = num(item.h, 0) / ch;
    const near = x => { const r = Math.round(x); return Math.abs(x - r) < 0.02 ? [Math.max(1, r)] : [Math.ceil(x), Math.floor(x)].filter(n => n >= 1); };
    const out = [];
    near(fc).forEach(c => near(fr).forEach(r => { if (c <= 80 && r <= 80 && c * r <= 6400) out.push({ key: `${c}x${r}`, cols: c, rows: r, w: c * cw, h: r * ch }); }));
    return out.sort((a, b) => Math.abs(a.w * a.h - item.w * item.h) - Math.abs(b.w * b.h - item.w * item.h)).slice(0, 4);
  }
  function gsConvertType(item, types) { const chosen = gsConvertChoice.get(item.id) || {}; return types.find(t => t.value === chosen.type) || types.find(t => !t.spec && Math.abs(t.widthMm / 1000 - num(item.cabinetW, 0.5)) < 1e-6 && Math.abs(t.heightMm / 1000 - num(item.cabinetH, 0.5)) < 1e-6) || null; }
  function gsConvertCard(item) {
    if ((item.shape || 'rect') !== 'rect') return `<p class="stage-hint">A ${item.shape === 'round' ? 'round' : 'pill-shaped'} screen stays a Stage screen: a Grid Tool screen is a rectangle of whole panels.</p>`;
    if (gsLater.has(item.id)) return `<div class="stage-actions"><button type="button" data-act="gs-later" data-again="1">Make it a Grid Tool screen…</button></div>`;
    const types = gsTypes(), type = gsConvertType(item, types), options = type ? gsRoundings(item, type) : [], chosen = gsConvertChoice.get(item.id) || {}, pick = options.find(o => o.key === chosen.size) || options[0] || null;
    const cw = num(item.cabinetW, 0.5), ch = num(item.cabinetH, 0.5);
    const diff = o => { const parts = []; const dw = Math.round((o.w - item.w) * 100), dh = Math.round((o.h - item.h) * 100);
      if (dw) parts.push(`${Math.abs(dw)} cm ${dw > 0 ? 'wider' : 'narrower'}`); if (dh) parts.push(`${Math.abs(dh)} cm ${dh > 0 ? 'taller' : 'shorter'}`); return parts.join(', ') || 'the same size'; };
    const rows = options.map(o => `<label class="gs3-opt"><input type="radio" name="gsConvSize" data-field="gsConvSize" value="${o.key}" ${pick && o.key === pick.key ? 'checked' : ''}>${o.cols} × ${o.rows} panels · ${o.w.toFixed(2)} × ${o.h.toFixed(2)} m<small>${diff(o)}</small></label>`).join('');
    const typeOptions = `<option value="" ${type ? '' : 'selected'} disabled>Choose from Screens &amp; Cabinets</option>` + types.map(t => `<option value="${safe(t.value)}" ${type && t.value === type.value ? 'selected' : ''}>${safe(t.label)}</option>`).join('');
    return `<section class="gs3-conv" aria-label="Make it a Grid Tool screen"><h4>Make it a Grid Tool screen</h4>
      <p class="gs3-note">“${safe(item.name)}” is ${num(item.w, 0).toFixed(2)} × ${num(item.h, 0).toFixed(2)} m with ${cw.toFixed(2)} × ${ch.toFixed(2)} m panels: ${gsCountWords(item.w / cw)} across, ${gsCountWords(item.h / ch)} down. A real screen needs whole panels.</p>
      <label class="stage-field wide"><span>Panel type</span><select data-field="gsConvType">${typeOptions}</select></label>
      ${type ? rows : '<p class="gs3-note">Choose its panel type to see the whole-panel sizes.</p>'}
      <p class="gs3-note">Its place, angles and content are kept. It becomes its own layout in the Grid Tool, with a panel map, wiring and Send.</p>
      <div class="stage-actions"><button type="button" class="stage-primary" data-act="gs-convert" ${type && pick ? '' : 'disabled'}>Make Grid Tool screen</button><button type="button" data-act="gs-later">Not now</button></div></section>`;
  }
  function gsConvert(item) {
    const types = gsTypes(), type = gsConvertType(item, types); if (!type) { say('Choose its panel type first.', 'bad'); return; }
    const chosen = gsConvertChoice.get(item.id) || {}, options = gsRoundings(item, type), pick = options.find(o => o.key === chosen.size) || options[0];
    if (!pick) { say('No whole-panel size fits that screen.', 'bad'); return; }
    if (!Hub || typeof Hub.get !== 'function' || typeof Hub.set !== 'function') { say('The Grid Tool cannot be reached from this window. Open the Stage inside SHOWAVE.', 'bad'); return; }
    const cab = { widthMm: type.widthMm, heightMm: type.heightMm, pixelsW: type.pixelsW, pixelsH: type.pixelsH };
    const record = gsNewRecord(gsUniqueName(String(item.name || 'LED screen').slice(0, 100)), cab, pick.cols, pick.rows, hexRgb(item.color) ? String(item.color).toLowerCase() : '', type.spec || null), gridId = record.id;
    record.stageLink.itemId = item.id;
    const place = { x: num(item.x, 0), y: num(item.y, 0), z: num(item.z, 0), rotationDeg: num(item.rotationDeg, 0), hidden: !!item.hidden, unifiedMedia: true };
    if (num(item.pitchDeg, 0)) place.pitchDeg = num(item.pitchDeg, 0);
    if (num(item.tiltDeg, 0)) place.tiltDeg = num(item.tiltDeg, 0);
    if (item.source) { place.source = item.source; const pic = item.pictures && item.pictures.source; if (item.source === 'file' && pic) place.picture = clone(pic); }
    if (item.curve && Array.isArray(item.curve.sections) && item.curve.sections.length) place.curve = clone(item.curve);
    else if (num(item.curveDeg, 0) && pick.cols > 1) place.curve = { sections: [{ cols: pick.cols, angle: clamp(Math.round(num(item.curveDeg, 0) / (pick.cols - 1) * 2) / 2, -CURVE_LIMIT, CURVE_LIMIT), locked: false }] };
    if (!gsWrite(gridId, record, 'stage-grid-screen-convert')) return;
    commit(`Make ${item.name} a Grid Tool screen`, l => {
      l.items = l.items.filter(i => i.id !== item.id);
      l.items.forEach(i => { if (i.twinId === item.id) delete i.twinId; });
      l.screenWalls[gridId] = place;
    }, { grid: { gridId, before: null, after: record } });
    gsConvertChoice.delete(item.id);
    select(`wall:${gridId}`);
    say(`${item.name} is now a Grid Tool screen: ${pick.cols} × ${pick.rows} panels, ${pick.w.toFixed(2)} × ${pick.h.toFixed(2)} m. Its place, angles and content are kept. Undo takes it back.`, 'good');
  }
  /* Lean and Roll of a Grid Tool screen on the Stage (the Stage decides where it stands): Lean forward or back about its
     bottom edge, as a Stage screen's Lean; Roll on its own face, about its middle. */
  function gsLeanRoll(base, wall) {
    const lean = num(wall.place.pitchDeg, 0), roll = num(wall.place.tiltDeg, 0);
    if (lean) M.rotateX(base, rad(lean));
    if (roll) { const mid = (wall.maxY - wall.minY) / 2000; M.translate(base, 0, 0, mid); M.rotateY(base, rad(roll)); M.translate(base, 0, 0, -mid); }
  }
  (function gsStyle() { // the panel's own looks, here so no sheet of the Stage changes; selected is a soft accent fill, never an edge strip
    if (doc.getElementById('gsStageCss')) return;
    const s = doc.createElement('style'); s.id = 'gsStageCss';
    s.textContent = [
      '.gs3-sec{margin:10px 0 0;padding:10px 0 0;border-top:1px solid var(--line,rgba(255,255,255,.09))}',
      '.gs3-h{display:flex;align-items:center;gap:7px;margin:0 0 7px;color:var(--txt-hi);font-size:11.5px;font-weight:650}',
      '.gs3-h b{display:inline-grid;place-items:center;width:17px;height:17px;border-radius:50%;background:color-mix(in srgb,var(--color-accent,#3b82f6) 30%,transparent);color:var(--txt-hi);font-size:10px}',
      '.gs3-note{margin:6px 0 0;color:var(--txt-dim);font-size:10.5px;line-height:1.4}',
      '.gs3-steps{display:flex;flex-wrap:wrap;gap:6px 14px}',
      '.gs3-step{display:inline-flex;align-items:center;gap:4px;color:var(--txt-dim);font-size:11px}',
      '.gs3-step button{width:24px;height:24px;padding:0;border:1px solid var(--line2,rgba(255,255,255,.16));border-radius:6px;background:transparent;color:var(--txt-hi);font:inherit;font-size:13px;line-height:1;cursor:pointer}',
      '.gs3-step button:hover:not(:disabled){background:color-mix(in srgb,var(--color-accent,#3b82f6) 18%,transparent)}',
      '.gs3-step button:disabled{opacity:.4;cursor:default}',
      '.gs3-step input{width:46px;height:24px;box-sizing:border-box;padding:0 4px;text-align:center}',
      '.gs3-chips{display:flex;flex-wrap:wrap;gap:5px;margin:8px 0 0}',
      '.gs3-chips span{padding:2px 8px;border-radius:999px;background:color-mix(in srgb,var(--txt-hi,#fff) 9%,transparent);color:var(--txt-hi);font-size:10.5px;font-variant-numeric:tabular-nums}',
      '.gs3-map{display:block;max-width:100%;height:auto;margin:2px 0 0;cursor:crosshair;touch-action:none;outline:0}',
      '.gs3-map:focus-visible{outline:2px solid var(--theme-focus,var(--color-accent,#3b82f6));outline-offset:3px}',
      '.gs3-map .gs3-tag{fill:#fff;font-weight:700;text-anchor:middle;dominant-baseline:central;pointer-events:none}',
      '.gs3-map .gs3-cut{fill:none;stroke:color-mix(in srgb,var(--sc,var(--color-accent,#3b82f6)) 60%,var(--txt-dim,#888));stroke-width:1;stroke-dasharray:2 2;pointer-events:none}',
      '.gs3-map .gs3-in{fill:color-mix(in srgb,var(--sc,var(--color-accent,#3b82f6)) 72%,#000)}',
      '.gs3-map .gs3-out{fill:color-mix(in srgb,var(--sc,var(--color-accent,#3b82f6)) 6%,transparent);stroke:color-mix(in srgb,var(--sc,var(--color-accent,#3b82f6)) 60%,var(--txt-dim,#888));stroke-width:1;stroke-dasharray:2 2}',
      '.gs3-map .gs3-mark{stroke:var(--txt-hi,#fff);stroke-width:1;stroke-dasharray:none}',
      '.gs3-map .gs3-cur{fill:none;stroke:var(--txt-hi,#fff);stroke-width:2;pointer-events:none}',
      '.gs3-keys{display:flex;flex-wrap:wrap;gap:4px;margin:8px 0 0}',
      '.gs3-keys button{height:22px;padding:0 8px;border:1px solid var(--line2,rgba(255,255,255,.16));border-radius:6px;background:transparent;color:var(--txt);font:inherit;font-size:10.5px;cursor:pointer}',
      '.gs3-keys button:hover:not(:disabled){background:color-mix(in srgb,var(--color-accent,#3b82f6) 18%,transparent)}',
      '.gs3-keys button:disabled{opacity:.4;cursor:default}',
      '.gs3-eng{display:grid;grid-template-columns:auto minmax(0,1fr);gap:5px 10px;margin:0;font-size:11px}',
      '.gs3-eng dt{color:var(--txt-dim)}',
      '.gs3-eng dd{margin:0;color:var(--txt-hi);font-variant-numeric:tabular-nums;line-height:1.35}',
      '.gs3-eng small{display:block;color:var(--txt-dim);font-size:10px}',
      '.gs3-eng em{font-style:normal;color:#f0b429}',
      '.gs3-conv{margin:8px 0 10px;padding:10px;border:1px solid color-mix(in srgb,var(--color-accent,#3b82f6) 45%,transparent);border-radius:8px}',
      '.gs3-conv h4{margin:0 0 4px;color:var(--txt-hi);font-size:12px}',
      '.gs3-opt{display:flex;align-items:center;gap:8px;margin:6px 0 0;padding:6px 8px;border:1px solid var(--line2,rgba(255,255,255,.16));border-radius:6px;color:var(--txt-hi);font-size:11px;cursor:pointer}',
      '.gs3-opt small{margin-left:auto;color:var(--txt-dim);font-size:10px;white-space:nowrap}',
      '.gs3-opt:has(input:checked){border-color:transparent;background:color-mix(in srgb,var(--color-accent,#3b82f6) 20%,transparent)}',
      '.gs3-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}'
    ].join('\n');
    doc.head.append(s);
  })();
  try { gsApi(); } catch (_) { /* loaded on first use instead */ } // the Grid Tool's layout code is ready before the first Add
  function gridWalls() {
    const walls = [];
    Object.entries(gridRecords).forEach(([gridId, record]) => {
      let cards = (record && record.screenLayout && Array.isArray(record.screenLayout.cards) ? record.screenLayout.cards : [])
        .filter(card => card && card.enabled !== false && card.physical && [card.physical.xMm, card.physical.yMm, card.physical.widthMm, card.physical.heightMm].every(v => Number.isFinite(Number(v))) && Number(card.physical.widthMm) > 0 && Number(card.physical.heightMm) > 0);
      if (!cards.length && record && Number(record.cols) > 0 && Number(record.rows) > 0) {
        const rects = Array.isArray(record.cabinetRects) && record.cabinetRects.length ? record.cabinetRects : null;
        let rx0 = 0, ry0 = 0, rx1 = 0, ry1 = 0;
        if (rects) {
          rx0 = Infinity; ry0 = Infinity; rx1 = -Infinity; ry1 = -Infinity;
          rects.forEach(c => { rx0 = Math.min(rx0, +c.xMm || 0); ry0 = Math.min(ry0, +c.yMm || 0); rx1 = Math.max(rx1, (+c.xMm || 0) + (+c.widthMm || 0)); ry1 = Math.max(ry1, (+c.yMm || 0) + (+c.heightMm || 0)); });
        } else {
          const cw = Number(record.cabinetW) || 500, ch = Number(record.cabinetH) || 500;
          rx1 = Number(record.cols) * cw; ry1 = Number(record.rows) * ch;
        }
        if (rx1 > rx0 && ry1 > ry0) {
          cards = [{ id: 'wall', name: String(record.name || 'LED Wall'), enabled: true, physical: { xMm: rx0, yMm: ry0, widthMm: rx1 - rx0, heightMm: ry1 - ry0 }, cols: Number(record.cols), rows: Number(record.rows) }];
        }
      }
      if (!cards.length) return;
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      cards.forEach(card => { const p = card.physical; minX = Math.min(minX, +p.xMm); maxX = Math.max(maxX, +p.xMm + +p.widthMm); minY = Math.min(minY, +p.yMm); maxY = Math.max(maxY, +p.yMm + +p.heightMm); });
      if (record && record.stageLink && record.stageLink.part === 'screen' && !layout.screenWalls[gridId]) return; // made in the Stage and not placed on this stage: Add lists it
      let place = Object.assign({ x: 0, y: 4.4, z: 1.6, rotationDeg: 0, hidden: false, unifiedMedia: true }, layout.screenWalls[gridId] || {});
      const link = record && record.stageLink, host = link && link.part === 'ledFront' ? itemById(link.itemId) : null;
      const attached = host && host.type === 'booth' && host.ledFront !== false && !host.hidden ? host : null;
      if (attached) place = boothFrontPlace(attached);
      walls.push({ gridId, name: String(record.name || 'Grid Tool screens'), cards, minX, maxX, minY, maxY, place, attached: attached ? attached.id : '' });
    });
    return walls;
  }

  /* ------------------------------------------------------------------ fixture models and looks */
  /* Exact optics per ACME light from the maker's own papers (stage-lights step 4, showave-stage-optics.js).
     drawnOptics: what each light's beam was last drawn with, for support and tests (ShowaveStage.opticsDrawn). */
  const OPTICS = () => global.ShowaveStageOptics || null;
  const drawnOptics = new Map();
  const models = new Map();
  function modelFor(fixture) {
    const cached = models.get(fixture.id);
    if (cached) return cached;
    const profile = profileFor(fixture.profileId);
    const channels = profile && profile.channels || [];
    const semantics = new Set(channels.map(c => String(c.semantic || c.attribute)));
    const cells = new Map();
    channels.forEach(c => { if (c.cell && c.cell.id && !cells.has(c.cell.id)) cells.set(c.cell.id, c.cell); });
    const cellList = [...cells.values()];
    const ys = new Set(cellList.map(c => num(c.y, 0)));
    const emitters = ['red', 'green', 'blue', 'white', 'amber', 'uv', 'lime', 'cold-white', 'warm-white', 'cyan', 'magenta', 'yellow', 'cct', 'dimmer', 'intensity'].some(s => semantics.has(s));
    const name = `${profile && profile.name || ''} ${profile && profile.source && profile.source.category || ''}`;
    const attrOf = semantic => { const c = channels.find(ch => String(ch.semantic || ch.attribute) === semantic); return c ? c.attribute : null; };
    const fx = semantics.has('spark-output') ? 'spark' : semantics.has('co2-output') ? 'co2' : semantics.has('haze-output') ? 'haze' : semantics.has('fog-output') ? 'fog' : /flame/i.test(name) && !emitters ? 'flame' : '';
    let kind = 'device';
    if (fx) kind = 'sfx';
    else if (semantics.has('pan') || semantics.has('tilt')) kind = 'mover';
    else if (/laser/i.test(name) || semantics.has('pattern') && semantics.has('scan-speed')) kind = 'laser';
    else if (cellList.length >= 4 && ys.size >= 2) kind = 'matrix';
    else if (cellList.length >= 2) kind = /blinder/i.test(name) ? 'matrix' : 'bar';
    else if (/strobe/i.test(name) && emitters) kind = 'strobe';
    else if (emitters) kind = 'par';
    const moverStyle = kind === 'mover' ? (/beam/i.test(name) ? 'beam' : /wash/i.test(name) ? 'wash' : 'spot') : '';
    const travel = profile && profile.source && profile.source.physical || {};
    const model = {
      profile, kind, moverStyle, cells: cellList, cols: Math.max(1, new Set(cellList.map(c => num(c.x, 0))).size), rows: Math.max(1, ys.size),
      panTravel: Number(travel.panDegrees) > 0 ? Number(travel.panDegrees) : 540, tiltTravel: Number(travel.tiltDegrees) > 0 ? Number(travel.tiltDegrees) : 270,
      travelStated: Number(travel.panDegrees) > 0 || Number(travel.tiltDegrees) > 0,
      beamDeg: moverStyle === 'beam' ? 7 : moverStyle === 'wash' ? 28 : kind === 'mover' ? 15 : kind === 'bar' ? 24 : kind === 'matrix' ? 70 : kind === 'strobe' ? 110 : 28,
      hasZoom: semantics.has('zoom'), hasGobo: semantics.has('gobo'), hasPrism: semantics.has('prism'),
      profileName: profile ? `${profile.manufacturer || ''} ${profile.name || ''}`.trim() : fixture.profileId,
      fx, attrs: {
        output: attrOf({ spark: 'spark-output', co2: 'co2-output', haze: 'haze-output', fog: 'fog-output', flame: 'dimmer' }[fx] || ''),
        height: attrOf('spark-height'), enable: attrOf('safety-enable'), pattern: attrOf('pattern'), x: attrOf('position-x'), y: attrOf('position-y'), scan: attrOf('scan-speed')
      }
    };
    /* Where ACME states the product's angles, the light carries them; a fixed beam angle replaces the type default. */
    const optics = OPTICS() && profile ? OPTICS().forProfile(profile) : null;
    if (optics && optics.entry) { model.optics = optics; if (optics.fixedBeam != null) model.beamDeg = optics.fixedBeam; }
    models.set(fixture.id, model);
    return model;
  }

  function familyOf(kind) {
    if (kind === 'mover') return 'mover';
    if (kind === 'par' || kind === 'device') return 'par';
    if (kind === 'bar' || kind === 'matrix') return 'bar';
    if (kind === 'strobe') return 'strobe';
    if (kind === 'laser') return 'laser';
    return 'sfx';
  }
  const hash = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
  function setColour(values, profile, colourFor) {
    const channels = profile && profile.channels || [];
    const cellIndex = new Map(); let next = 0;
    channels.forEach(c => { if (c.cell && c.cell.id && !cellIndex.has(c.cell.id)) cellIndex.set(c.cell.id, next++); });
    const count = Math.max(1, cellIndex.size);
    channels.forEach(c => {
      const s = String(c.semantic || c.attribute);
      const rgb = colourFor(c.cell && cellIndex.has(c.cell.id) ? cellIndex.get(c.cell.id) : 0, count);
      const lo = Math.min(rgb[0], rgb[1], rgb[2]);
      const v = { red: rgb[0], green: rgb[1], blue: rgb[2], white: lo * 0.7, amber: Math.max(0, Math.min(rgb[0], rgb[1] * 1.6) - rgb[2]) * 0.7, lime: 0, uv: Math.max(0, rgb[2] - rgb[1]) * 0.3, cyan: 1 - rgb[0], magenta: 1 - rgb[1], yellow: 1 - rgb[2] }[s];
      if (v != null) values[c.attribute] = clamp(v, 0, 1);
    });
  }
  function setSemantic(values, profile, semantic, value) {
    (profile && profile.channels || []).forEach(c => { if (String(c.semantic || c.attribute) === semantic) values[c.attribute] = clamp(value, 0, 1); });
  }

  const SHOT = { pyro: 3.3, confetti: 7.1 };
  function activeLookName(t) {
    if (!view.director) return view.look;
    const bar = Math.floor((t * (view.bpm / 60) * view.speed) / 8);
    return DIRECTOR_SEQ[((bar % DIRECTOR_SEQ.length) + DIRECTOR_SEQ.length) % DIRECTOR_SEQ.length];
  }
  function effectFire(key, index, t, id) {
    const single = !!SHOT[key], offset = single ? (index % 4) * 0.18 : 0;
    let on = false, start;
    if (t >= fireAt && (!fireIds || fireIds.has(id))) {
      if (single && t - (fireAt + offset) < SHOT[key]) return { output: 1, start: fireAt + offset };
      if (!single && t - fireAt < 3) on = true;
    }
    const look = activeLookName(t);
    if (!on && view.effects && view.mode === 'preview') {
      const s = view.speed * (view.bpm / 120);
      if (key === 'haze' || key === 'fog') return look === 'blackout' ? null : { output: 0.6 };
      if (single) {
        const period = key === 'pyro' ? 8 : 14;
        if (!(key === 'pyro' ? ['auto4', 'auto5', 'cue7'] : ['auto1', 'auto3', 'auto6', 'cue7']).includes(look)) return null;
        start = Math.floor(t * s / period) * period / s + offset;
        return t >= start && t - start < SHOT[key] ? { output: 1, start } : null;
      }
      if (look === 'auto2') on = key === 'spark' && Math.sin((t * s * 0.9 - index * 0.12) * Math.PI * 2) > 0.75;
      else if (look === 'auto4') on = key === 'co2' ? (t * s) % 4 < 0.8 : Math.cos(t * s * Math.PI * 2) > 0.8;
      else if (look === 'auto5') on = hash(index + 40, Math.floor(t * 7 * s)) < (key === 'co2' ? 0.1 : 0.22);
      else if (look === 'strobe') on = key === 'spark';
      else if (look === 'cue7') on = key === 'spark' || key === 'flame' || (key === 'co2' && ((t * s) % 2 < 0.65));
      else if (look === 'cue6') on = key === 'co2' && ((t * s) % 2 < 0.4);
    }
    if (on) lastOn.set(id, t);
    const since = t - (lastOn.has(id) ? lastOn.get(id) : -1e9);
    return on ? { output: 1 } : since < 0.35 ? { output: 1 - since / 0.35 } : null;
  }
  function fire(ids) {
    fireAt = (performance.now() - startedAt) / 1000;
    const list = (ids || [...view.selection]).filter(id => { const item = itemById(id); return item ? item.type === 'sfx' : id.startsWith('light:') && fixtureById(id.slice(6)) && ['sfx', 'laser'].includes(modelFor(fixtureById(id.slice(6))).kind); });
    fireIds = list.length ? new Set(list) : null;
    requestFrame();
    return list.length;
  }
  function setEffects(on) {
    view.effects = !!on; const b = byId('stageEffects'); if (b) b.setAttribute('aria-pressed', String(view.effects));
    say(view.effects ? (view.mode === 'preview' ? 'Effects on: sparks, CO₂, flames, pyro, confetti, hazers and lasers follow the auto looks and C6/C7 in this view.' : 'Effects on: they follow the auto looks once you switch to Preview. Fire (P) works in Live too.') : 'Effects off: only Fire (P) shoots them, in this view only.');
    renderStatus(); requestFrame();
  }
  const hueOf = c => { const mx = Math.max(...c), mn = Math.min(...c), d = mx - mn; if (d < 0.08) return 2; const h = mx === c[0] ? ((c[1] - c[2]) / d) % 6 : mx === c[1] ? (c[2] - c[0]) / d + 2 : (c[0] - c[1]) / d + 4; return ((h / 6) % 1 + 1) % 1; };

  function previewValues(fixture, model, index, count, t, audio) {
    if (!model.profile || !Preview) return {};
    const a = model.attrs, look = activeLookName(t);
    if (model.kind === 'sfx') {
      const values = Preview.presetValues(model.profile, 'blackout'), shot = effectFire(model.fx, index, t, `light:${fixture.id}`);
      if (a.output) values[a.output] = shot ? clamp(shot.output, 0, 1) : 0;
      if (a.enable) values[a.enable] = shot ? 1 : 0;
      if (a.height) values[a.height] = 0.7;
      return values;
    }
    const { values, optics } = lookValues(fixture, model, index, count, t, look, audio);
    if (model.kind === 'laser') {
      const moving = !['full', 'colour', 'blackout', 'strobe', 'cue8', 'cue2'].includes(look);
      if (a.enable) values[a.enable] = (view.effects || look === 'cue7' || t - fireAt < 3) ? 1 : 0;
      if (a.pattern) values[a.pattern] = look === 'cue7' ? 0.85 : 0.15 + (index % 4) * 0.22;
      if (a.scan) values[a.scan] = moving ? 0.35 + 0.18 * (index % 2) : 0;
      if (a.x && moving) values[a.x] = 0.5 + 0.22 * Math.sin(t * 0.5 * view.speed + index);
    }
    return { values, optics };
  }

  /* ------------------------------------------------------------------ where the Stage's own looks aim movers
     (kit stage-look-aims-20261130) C2, C3 and C4 aim each moving head at a real point, worked out by the Stage's own
     geometry (ShowaveLightTemplates.aimAt: base turned by its yaw, upside down when hung, yoke pan, head tilt mirrored
     when hung, the travel the Stage draws with). A fixed pan offset by x only converged for standing lights: a hung
     light's base is turned over, which mirrors its pan, so hung lights went outwards instead.
       centre    the deck's middle, on its top, as the scene templates use it (1.4 m unless the deck says); without a
                 deck, the middle of the rig across, a metre in front of its middle in depth, at 1.4 m.
       podium    the top of the podium nearest centre (podium, digital podium), else centre. */
  let lookAimFrame = null;
  const LOOK_PODIUMS = new Set(['podium', 'digital-podium', 'digital-podium-c']);
  function lookAimContext(t) {
    const fixtures = rig.fixtures || [];
    if (lookAimFrame && lookAimFrame.t === t && lookAimFrame.stamp === layout.updatedAt && lookAimFrame.n === fixtures.length) return lookAimFrame;
    const xs = fixtures.map(f => num(f.position && f.position.x, 0)), ys = fixtures.map(f => num(f.position && f.position.y, 0)).sort((a, b) => a - b);
    const venue = layout.venue || {}, deckH = num(venue.deck && venue.deck.height, 1.4);
    const centre = venue.type && venue.type !== 'none'
      ? { x: 0, y: 0, z: Math.min(3, Math.max(0.2, deckH)) }
      : { x: xs.length ? (Math.min(...xs) + Math.max(...xs)) / 2 : 0, y: ys.length ? ys[Math.floor(ys.length / 2)] - 1 : -1, z: 1.4 };
    let podium = null, best = Infinity;
    (layout.items || []).forEach(item => {
      if (!item || !LOOK_PODIUMS.has(item.type)) return;
      const d = Math.hypot(num(item.x, 0) - centre.x, num(item.y, 0) - centre.y);
      if (d < best) { best = d; podium = { x: num(item.x, 0), y: num(item.y, 0), z: num(item.z, 0) + num(item.h, num(TYPES[item.type] && TYPES[item.type].defaults.h, 1.15)) }; }
    });
    lookAimFrame = { t, stamp: layout.updatedAt, n: fixtures.length, centre, podium: podium || centre };
    return lookAimFrame;
  }
  /* The pan and tilt that send this light's beam to target, or null where the templates' geometry is not loaded (the
     monitor view): the looks then mirror their pan for a hung light, which is what turning its base over undoes. */
  function lookAim(fixture, model, target) {
    const lib = global.ShowaveLightTemplates;
    if (!lib || typeof lib.aimAt !== 'function') return null;
    const p = fixture.position || {}, mount = mountOf(fixture);
    try {
      return lib.aimAt({ x: num(p.x, 0), y: num(p.y, 0), z: num(p.z, 0), hang: mount.mount === 'hang', yaw: mount.yaw, profile: model.profile, travel: { pan: model.panTravel || 540, tilt: model.tiltTravel || 270 } }, target);
    } catch (_) { return null; }
  }
  const lookPan = (fixture, pan) => (mountOf(fixture).mount === 'hang' ? 1 - pan : pan);
  function aimMover(values, profile, aim, fallbackPan, fallbackTilt, fixture) {
    setSemantic(values, profile, 'pan', aim ? aim.pan : lookPan(fixture, fallbackPan));
    setSemantic(values, profile, 'tilt', aim ? aim.tilt : fallbackTilt);
  }

  function lookValues(fixture, model, index, count, t, look, audio) {
    const profile = model.profile;
    const speed = view.speed * (view.bpm / 120), u = count > 1 ? index / (count - 1) : 0.5;
    const optics = { gobo: 0, goboRot: 0, prism: 0, prismRot: 0, frost: 0 };
    if (look === 'blackout') return { values: Preview.presetValues(profile, 'blackout'), optics };
    const values = Preview.presetValues(profile, 'full');
    const mover = model.kind === 'mover';
    const pal = (view.colours.length ? view.colours : SIGNATURE).map(lightRgb), at = k => pal[((k % pal.length) + pal.length) % pal.length];
    const blend = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
    const pulseAudio = audio && audio.active ? 0.35 + 0.65 * audio.bass : 1;

    if (look === 'full' || look === 'strobe') return { values, optics };
    if (look === 'colour') { setColour(values, profile, (cell, cells) => at(cells > 1 ? Math.floor(cell * pal.length / cells) : index)); return { values, optics }; }
    if (look === 'auto1') {
      const p = t * 0.12 * speed, k = p - Math.floor(p), c = blend(at(Math.floor(p)), at(Math.floor(p) + 1), k * k * (3 - 2 * k));
      setColour(values, profile, () => c);
    } else if (look === 'auto2') {
      setColour(values, profile, (cell, cells) => at(Math.floor(fixture.position.x / 3 + cell / cells * 2 + t * 0.9 * speed)));
      const wave = Math.max(0, Math.sin((t * speed * 0.9 - u) * Math.PI * 2));
      setSemantic(values, profile, 'dimmer', clamp((0.2 + 0.8 * wave * wave) * pulseAudio, 0.05, 1));
      if (mover) { setSemantic(values, profile, 'tilt', 0.5 + 0.12 * Math.sin(t * speed + index)); optics.gobo = 1; optics.goboRot = t * 0.3; }
    } else if (look === 'auto3') {
      setColour(values, profile, () => index % 2 ? at(1) : at(0));
      if (mover) { setSemantic(values, profile, 'pan', 0.5 + 0.16 * Math.sin(t * 1.1 * speed + index * 0.7)); setSemantic(values, profile, 'tilt', 0.5 + 0.2 * Math.sin(t * 0.83 * speed + index * 1.3)); optics.gobo = 2; optics.goboRot = -t * 0.4; }
      else setSemantic(values, profile, 'dimmer', 0.38);
    } else if (look === 'auto4') {
      setColour(values, profile, () => index % 2 ? at(2) : at(3));
      if (mover) { setSemantic(values, profile, 'pan', 0.5 + (u - 0.5) * 0.22); setSemantic(values, profile, 'tilt', 0.58 + 0.08 * Math.sin(t * speed * 2)); optics.prism = 0.45; optics.prismRot = t * 0.5; }
      const pulse = 0.5 + 0.5 * Math.cos(t * speed * Math.PI * 2);
      setSemantic(values, profile, 'dimmer', clamp((0.25 + 0.75 * pulse * pulse) * pulseAudio, 0.05, 1));
    } else if (look === 'auto5') {
      const hit = hash(index, Math.floor(t * 7 * speed)) < 0.18;
      setColour(values, profile, () => [1, 1, 1]);
      setSemantic(values, profile, 'dimmer', hit ? 1 : 0.04);
      if (!(profile.channels || []).some(c => String(c.semantic) === 'dimmer' || String(c.semantic) === 'intensity')) setColour(values, profile, () => hit ? [1, 1, 1] : [0.04, 0.04, 0.04]);
      if (mover) { setSemantic(values, profile, 'pan', 0.5 + (u - 0.5) * 0.3); setSemantic(values, profile, 'tilt', 0.62); }
    } else if (look === 'auto6') {
      setColour(values, profile, (cell, cells) => { const k = clamp(fixture.position.x / 20 + 0.5 + cell / cells * 0.1, 0, 0.999) * (pal.length - 1), i = Math.floor(k); return blend(at(i), at(i + 1), k - i); });
      setSemantic(values, profile, 'dimmer', 0.85);
      if (mover) { setSemantic(values, profile, 'pan', 0.5 + 0.1 * Math.sin(t * 0.35 * speed + index * 0.5)); setSemantic(values, profile, 'tilt', 0.56 + 0.06 * Math.sin(t * 0.27 * speed + index)); optics.frost = 0.65; }
    } else if (look === 'cue1') { // C1 Intro: Cyan/Sky backlight silhouette, low front
      setColour(values, profile, () => fixture.position.y > 0 ? [0.0, 0.72, 1.0] : [0.1, 0.28, 0.75]);
      setSemantic(values, profile, 'dimmer', fixture.position.y < -1 ? 0.25 : 0.88);
      if (mover) { setSemantic(values, profile, 'pan', 0.5 + 0.06 * Math.sin(t * 0.3 * speed + u * 2)); setSemantic(values, profile, 'tilt', 0.58); setSemantic(values, profile, 'zoom', 0.25); optics.gobo = 2; optics.goboRot = t * 0.15; }
    } else if (look === 'cue2') { // C2 Broadcast TV keylight: 5600K front + subtle brand wash
      const front = fixture.position.y < 0;
      setColour(values, profile, () => front ? [0.98, 0.99, 1.0] : at(index % 2));
      setSemantic(values, profile, 'dimmer', front ? 0.95 : 0.45);
      if (mover) { const c = lookAimContext(t).centre; aimMover(values, profile, lookAim(fixture, model, { x: c.x + (fixture.position.x - c.x) * 0.35, y: c.y, z: c.z + 1.6 }), 0.5 - clamp(fixture.position.x * 0.025, -0.2, 0.2), 0.64, fixture); setSemantic(values, profile, 'zoom', 0.75); optics.frost = 0.7; }
    } else if (look === 'cue3') { // C3 Center Podium V-Pinspot convergence
      setColour(values, profile, () => index % 2 ? [1.0, 0.75, 0.25] : [0.95, 0.97, 1.0]);
      setSemantic(values, profile, 'dimmer', mover ? 1.0 : 0.2);
      if (mover) { aimMover(values, profile, lookAim(fixture, model, lookAimContext(t).podium), 0.5 - clamp(fixture.position.x * 0.032, -0.35, 0.35), 0.66, fixture); setSemantic(values, profile, 'zoom', 0.08); optics.gobo = 4; }
    } else if (look === 'cue4') { // C4 Symmetric Scissor X-Cross
      const left = fixture.position.x < 0;
      setColour(values, profile, () => left ? at(0) : at(4));
      setSemantic(values, profile, 'dimmer', 0.92);
      if (mover) { const cross = 0.18 + 0.06 * Math.sin(t * speed * 0.9), c = lookAimContext(t).centre, dx = fixture.position.x - c.x, hung = mountOf(fixture).mount === 'hang', reach = Math.max(2, Math.abs(dx) * 0.8) * (1 + 0.33 * Math.sin(t * speed * 0.9)); aimMover(values, profile, lookAim(fixture, model, { x: c.x - (dx < 0 ? -1 : 1) * reach, y: c.y, z: hung ? c.z : num(fixture.position.z, 0) + 6 }), 0.5 + (left ? cross : -cross), 0.61, fixture); optics.gobo = 3; optics.goboRot = t * 0.4; }
    } else if (look === 'cue5') { // C5 Aerial Sky Fan 8-Facet Prism + Gobos
      setColour(values, profile, () => index % 2 ? [0.1, 0.92, 0.65] : [0.98, 0.68, 0.15]);
      setSemantic(values, profile, 'dimmer', 0.95);
      if (mover) { setSemantic(values, profile, 'pan', 0.5 + (u - 0.5) * 0.24); setSemantic(values, profile, 'tilt', 0.44 + 0.06 * Math.sin(t * speed)); setSemantic(values, profile, 'zoom', 0.22); optics.gobo = 2; optics.goboRot = t * 0.7; optics.prism = 0.85; optics.prismRot = t * 0.9; }
    } else if (look === 'cue6') { // C6 Pre-Drop Build-Up (Strobe + rhythmic blinders)
      const beatFrac = (t * speed * 2) % 1;
      const on = model.kind === 'strobe' || model.kind === 'matrix' ? beatFrac < 0.28 : (Math.floor(t * speed * 4 + index) % 3 === 0);
      setColour(values, profile, () => model.kind === 'matrix' ? [1.0, 0.72, 0.32] : [1.0, 0.96, 0.92]);
      setSemantic(values, profile, 'dimmer', on ? 1.0 : 0.08);
      if (mover) { setSemantic(values, profile, 'tilt', 0.5 + 0.14 * Math.sin(t * speed * 3)); optics.prism = 0.5; optics.prismRot = t * 2.2; }
    } else if (look === 'cue7') { // C7 Mainstage Drop Full-On
      setColour(values, profile, (cell, cells) => at(Math.floor(index + cell * pal.length / cells + t * speed * 1.4)));
      const beatPulse = 0.6 + 0.4 * Math.pow(Math.max(0, 1 - ((t * speed) % 1) * 1.8), 2);
      setSemantic(values, profile, 'dimmer', clamp(beatPulse * pulseAudio, 0.4, 1));
      if (mover) { setSemantic(values, profile, 'pan', 0.5 + 0.22 * Math.sin(t * speed * 1.2 + u * 3)); setSemantic(values, profile, 'tilt', 0.53 + 0.12 * Math.cos(t * speed * 1.5 + index * 0.5)); optics.gobo = 1 + (index % 3); optics.goboRot = t * 0.8; optics.prism = index % 2 ? 0.75 : 0; optics.prismRot = -t * 0.7; }
    } else if (look === 'cue8') { // C8 Changeover Safety Blue
      setColour(values, profile, () => [0.09, 0.27, 0.78]);
      setSemantic(values, profile, 'dimmer', 0.32);
      if (mover) { setSemantic(values, profile, 'pan', 0.5); setSemantic(values, profile, 'tilt', 0.62); optics.frost = 0.9; }
    }
    return { values, optics };
  }

  /* ------------------------------------------------------------------ geometry helpers */
  const mat = () => M.identity();
  function itemBase(item) {
    const m = mat(); M.translate(m, item.x, item.y, item.z || 0); M.rotateZ(m, rad(item.rotationDeg || 0));
    if (item.pitchDeg) M.rotateX(m, rad(item.pitchDeg));
    if (item.rollDeg && item.type !== 'screen') M.rotateY(m, rad(item.rollDeg));
    return m;
  }
  function child(base, x, y, z, sx, sy, sz, rx, ry, rz) {
    const m = new Float32Array(base); M.translate(m, x, y, z);
    if (rz) M.rotateZ(m, rz); if (ry) M.rotateY(m, ry); if (rx) M.rotateX(m, rx);
    M.scale(m, sx, sy, sz); return m;
  }
  const MAT = {
    deck: [0.12, 0.12, 0.13], skirt: [0.035, 0.035, 0.04], tape: [0.75, 0.75, 0.72], leg: [0.42, 0.43, 0.46], truss: [0.66, 0.68, 0.72],
    speaker: [0.065, 0.065, 0.07], grill: [0.13, 0.13, 0.14], booth: [0.06, 0.06, 0.065], top: [0.2, 0.2, 0.21], distro: [0.1, 0.1, 0.11],
    red: [0.72, 0.1, 0.08], blue: [0.1, 0.28, 0.75], frame: [0.05, 0.05, 0.055], body: [0.09, 0.09, 0.1], yoke: [0.14, 0.14, 0.15], floor: [0.085, 0.085, 0.095], wall: [0.36, 0.36, 0.38]
  };
  function box(list, base, x, y, z, sx, sy, sz, colour, extra) { list.push(Object.assign({ m: child(base, x, y, z, sx, sy, sz, extra && extra.rx, extra && extra.ry, extra && extra.rz), color: colour }, extra && extra.emit ? { emit: extra.emit } : {}, extra && extra.spec != null ? { spec: extra.spec } : {})); }
  function cyl(list, base, x, y, z, d, length, colour, extra) { list.push(Object.assign({ cylinder: true, m: child(base, x, y, z, d, d, length, extra && extra.rx, extra && extra.ry, extra && extra.rz), color: colour }, extra && extra.emit ? { emit: extra.emit } : {}, extra && extra.spec != null ? { spec: extra.spec } : {})); }
  function mesh(list, base, key, x, y, z, colour, extra) {
    const m = new Float32Array(base); M.translate(m, x, y, z);
    if (extra && extra.rz) M.rotateZ(m, extra.rz); if (extra && extra.ry) M.rotateY(m, extra.ry); if (extra && extra.rx) M.rotateX(m, extra.rx);
    list.push(Object.assign({ m, color: colour, model: key }, extra && extra.emit ? { emit: extra.emit } : {}, extra && extra.spec != null ? { spec: extra.spec } : {}));
  }
  const GLASS = [0.035, 0.04, 0.055];
  /* A lens: dark glass that catches reflections when off; lit, a bright core in a softer ring, or LED cells. */
  function fxLens(list, head, style, z, colour, level) {
    const glow = k => ({ emit: [colour[0], colour[1], colour[2], level * k], spec: 0.95 });
    if (style === 'wash') {
      cyl(list, head, 0, 0, z - 0.004, 0.28, 0.005, [0.02, 0.02, 0.022], { spec: 0.6 });
      FX.CELLS.forEach(([u, v]) => cyl(list, head, u * 0.118, v * 0.118, z, 0.036, 0.007, GLASS, glow(2.4)));
    } else if (style === 'beam') {
      cyl(list, head, 0, 0, z - 0.004, 0.196, 0.006, GLASS, glow(0.45));
      cyl(list, head, 0, 0, z + 0.002, 0.05, 0.004, GLASS, glow(4.2));
    } else {
      cyl(list, head, 0, 0, z - 0.004, 0.186, 0.006, GLASS, glow(1.0));
      cyl(list, head, 0, 0, z + 0.002, 0.085, 0.004, GLASS, glow(2.8));
    }
  }
  /* A hook clamp; the frame's -z points at the truss. */
  function fxClamp(list, frame) { mesh(list, frame, 'fx:clamp', 0, 0, 0, MAT.yoke, { spec: 0.75 }); }

  function trussRun(list, base, length, size) {
    const s = clamp(size, 0.2, 0.8), c = 0.048, half = s / 2 - c / 2;
    [[-half, c / 2], [half, c / 2], [-half, s - c / 2], [half, s - c / 2]].forEach(([y, z]) => box(list, base, 0, y, z, length, c, c, MAT.truss, { spec: 0.72 }));
    const n = Math.max(1, Math.round(length / s)), step = length / n, w = 0.022;
    for (let i = 0; i < n; i++) {
      const x0 = -length / 2 + i * step, flip = i % 2 ? 1 : -1;
      [[-half], [half]].forEach(([y]) => {
        const dx = step, dz = (s - c) * flip, len = Math.hypot(dx, dz);
        box(list, base, x0 + step / 2, y, s / 2, len, w, w, MAT.truss, { ry: -Math.atan2(dz, dx), spec: 0.72 });
      });
      [[c / 2], [s - c / 2]].forEach(([z]) => {
        const dx = step, dy = (s - c) * flip, len = Math.hypot(dx, dy);
        box(list, base, x0 + step / 2, 0, z, len, w, w, MAT.truss, { rz: Math.atan2(dy, dx), spec: 0.72 });
      });
    }
  }
  function pickBox(picks, base, x, y, z, sx, sy, sz, id, priority) { picks.push({ id, m: child(base, x, y, z, Math.max(sx, 0.15), Math.max(sy, 0.15), Math.max(sz, 0.15)), priority: priority || 0 }); }

  /* ------------------------------------------------------------------ seating (kit seating, 2026-11-18)
     The user: "sometimes we have conferences, not standing people always... we need like all options". A seating item
     is a block of seats in one layout; showave-stage-seating.js works out where everything stands. Its chairs, tables
     and sofas go into the picture as boxes and cylinders, its people join the crowd list sitting down, and its counts
     go to the status bar. */
  let seatedPeople = [], seatingTotals = { blocks: 0, seats: 0, tables: 0, people: 0, list: [] }, seatingKey = '';

  // The review scene supplies one mesh per furniture style. All seats share the GPU meshes.
  const reviewMeshes = new Map();
  function reviewPart(name, solids, matrix, materials) {
    if (!reviewMeshes.has(name)) {
      reviewMeshes.set(name, null);
      fetch(HALL_FOLDER + 'serena-victoria-hall/' + name + '.glb?v=24-production')
        .then(response => { if (!response.ok) throw Error(response.status); return response.arrayBuffer(); })
        .then(buffer => {
          const bytes = new Uint8Array(buffer), model = Models.parseGLB(bytes, name);
          model.hash = Models.hashBytes(bytes); model.bytes = bytes.length;
          registerModel(model);
          reviewMeshes.set(name, modelStore.get(model.hash).parts.map((part,i) => ({...part, material:model.parts[i].name})));
          staticDirty = true; requestFrame();
        }).catch(() => {});
    }
    const parts = reviewMeshes.get(name);
    if (!parts) return false;
    for (const part of parts) {
      const color = materials?.(part) || part.color;
      const production = ['hr-round', 'hr-fit', 'hr-furniture', 'crown-chair'].includes(name);
      const display = production && view.shading === 'build' ? color.map(v => 1.055 * Math.pow(Math.max(v,0),1/2.4) - 0.055) : color;
      const emit = (name === 'hr-art' || name === 'dinner-art') ? [...color,0.35] : undefined;
      solids.push({ model: part.key, m: matrix, color: display.map(v => Math.max(0,v)), spec: 0.36, emit });
    }
    return true;
  }
  function reviewChair(base,solids,c,style,frame,pad,conferenceFit) {
    if (!['covered','banquet'].includes(style)) return false;
    const matrix = new Float32Array(base); M.translate(matrix,c.x,c.y,0); M.rotateZ(matrix,c.a);
    return reviewPart(style === 'covered' ? 'covered-chair' : 'crown-chair',solids,matrix,part => {
      if (style === 'covered' && conferenceFit) return frame;
      if (style === 'covered') return /satin/i.test(part.material) ? part.color : frame;
      return part.color;
    });
  }
  function addConferenceRig() {
    const hall = layout.items.find(i => i.model?.venue === 'serena-victoria-hall');
    if (hall?.conferenceFit) { say('The HR conference setup includes its production rig.'); return; }
    if (!hall) { say('Open Victoria Hall in Venue to place its conference rig.'); return; }
    if (layout.items.some(i => i.referenceRig === hall.id)) { say('The Victoria Hall conference rig is already on Stage.'); return; }
    const trusses = [7.1,12.6].map((y,i) => {
      const xy = hallPoint(hall,0,-y);
      return {...clone(TYPES.truss.defaults), id:uid('truss'), type:'truss', name:i?'Rear conference truss':'Front wash truss',
        x:xy[0],y:xy[1],z:hall.z+7.45,w:16.5,size:0.30,rotationDeg:hall.rotationDeg,referenceRig:hall.id};
    });
    commit('Add Victoria Hall conference rig',l => l.items.push(...trusses));
    select(trusses[0].id); say('Conference rig added with six proposed pickups. Venue anchors require confirmation.');
  }
  let quickLightTimer = 0;
  function placeWashLight() {
    clearInterval(quickLightTimer);
    const place = () => beginPlacing({profileId:'generic-rgbw-8',name:'RGBW wash',mode:'5 channel',footprint:5,count:1});
    if (gsl5Live()) { place(); return; }
    openGsl5();
    say('Open GSL5, then return to Stage and click to place the wash.');
    const until = Date.now()+60000;
    quickLightTimer = setInterval(() => {
      if (Date.now() >= until) { clearInterval(quickLightTimer); return; }
      if (gsl5Live()) { clearInterval(quickLightTimer); place(); }
    },300);
  }

  function buildSeating(item, base, solids, picks, id) {
    if (!Seating) { pickBox(picks, base, 0, 0, 0.5, 2, 2, 1, id); return; }
    if (item.conferenceFit && productionDesk.isRemoved('seating')) return;
    const plan = Seating.plan(item);
    const masterRounds = item.conferenceFit && plan.custom && plan.chair === 'covered' && item.perTable === 10 && item.centre !== false;
    if (masterRounds) {
      for (const [x, y, angle] of item.places) {
        const m = new Float32Array(base);
        M.translate(m, x, y, 0); M.rotateZ(m, angle || 0);
        if (!productionDesk.isRemoved('art')) reviewPart(item.dinnerShow ? 'dinner-round' : 'hr-round', solids, m);
      }
    } else Seating.draw(plan, item, { chair: (c,style,frame,pad) => plan.custom && layout.items.some(i => i.model?.venue === 'serena-victoria-hall') && reviewChair(base,solids,c,style,frame,pad,item.conferenceFit), box: (x, y, z, sx, sy, sz, colour, extra) => box(solids, base, x, y, z, sx, sy, sz, colour, extra), cyl: (x, y, z, d, length, colour, extra) => cyl(solids, base, x, y, z, d, length, colour, extra) });
    pickBox(picks, base, 0, 0, 0.5, plan.w, plan.d, 1, id);
    seatedPeople.push(...Seating.people(plan, item));
  }
  /* Seats, tables and people of every seating block, shown or hidden: hidden things stay in the counts. */
  function countSeating() {
    const blocks = Seating ? layout.items.filter(i => i.type === 'seating') : [], key = JSON.stringify(blocks);
    if (key === seatingKey) return seatingTotals;
    seatingKey = key;
    const t = { blocks: blocks.length, seats: 0, tables: 0, people: 0, list: [] };
    blocks.forEach(item => {
      const plan = Seating.plan(item), c = Seating.counts(plan), people = Seating.people(plan, item).length;
      t.seats += c.seats; t.tables += c.tables; t.people += people;
      t.list.push({ id: item.id, name: item.name, layout: plan.layout, seats: c.seats, chairs: c.chairs, tables: c.tables, sofas: c.sofas, people, w: +plan.w.toFixed(2), d: +plan.d.toFixed(2) });
    });
    seatingTotals = t;
    return t;
  }
  function buildItem(item, solids, screens, picks, lights) {
    if (!itemShown(item) || (localView && !localView.has(item.id))) return;
    const base = itemBase(item), id = item.id, skirt = hexRgb(item.skirtColor) || MAT.skirt;
    if (item.type === 'platform') {
      const w = item.w, d = item.d, h = item.h;
      box(solids, base, 0, 0, h - 0.03, w, d, 0.06, MAT.deck, { spec: 0.55 });
      box(solids, base, 0, -d / 2 + 0.015, h - 0.004, w, 0.03, 0.006, MAT.tape, { spec: 0.2 });
      if (h > 0.12) {
        box(solids, base, 0, -d / 2 + 0.01, (h - 0.06) / 2, w - 0.02, 0.012, h - 0.06, skirt, { spec: 0.2 });
        box(solids, base, -w / 2 + 0.01, 0, (h - 0.06) / 2, 0.012, d - 0.02, h - 0.06, MAT.skirt, { spec: 0.2 });
        box(solids, base, w / 2 - 0.01, 0, (h - 0.06) / 2, 0.012, d - 0.02, h - 0.06, MAT.skirt, { spec: 0.2 });
        const nx = Math.max(1, Math.round(w / 2)), ny = Math.max(1, Math.round(d / 2));
        for (let i = 0; i <= nx; i++) for (let j = 0; j <= ny; j++) if (i === 0 || j === 0 || i === nx || j === ny) cyl(solids, base, -w / 2 + 0.1 + (w - 0.2) * i / nx, -d / 2 + 0.1 + (d - 0.2) * j / ny, 0, 0.06, h - 0.06, MAT.leg, { spec: 0.65 });
      }
      pickBox(picks, base, 0, 0, h / 2, w, d, h, id);
    } else if (item.type === 'stairs') {
      const n = Math.max(2, Math.round(item.h / 0.19)), run = item.d / n;
      for (let k = 0; k < n; k++) { const top = item.h * (k + 1) / n; box(solids, base, 0, -item.d / 2 + run * (k + 0.5), top / 2, item.w, run, top, k % 2 ? MAT.deck : [0.1, 0.1, 0.11], { spec: 0.4 }); }
      box(solids, base, -item.w / 2 - 0.03, 0, item.h / 2 + 0.45, 0.04, item.d, 0.04, MAT.leg, { rx: Math.atan2(item.h, item.d), spec: 0.6 });
      pickBox(picks, base, 0, 0, item.h / 2, item.w, item.d, item.h, id);
    } else if (item.type === 'truss') {
      trussRun(solids, base, item.w, item.size);
      if (item.referenceRig) for (const x of [-1,0,1]) {
        const m = new Float32Array(base); M.translate(m,x*(item.w/2-0.45),0,item.size/2);
        reviewPart('pickup',solids,m);
      }
      pickBox(picks, base, 0, 0, item.size / 2, item.w, item.size, item.size, id);
    } else if (item.type === 'truss-tower') {
      const tower = new Float32Array(base); M.translate(tower, 0, 0, item.h / 2); M.rotateY(tower, -Math.PI / 2); M.translate(tower, 0, 0, -item.size / 2);
      trussRun(solids, tower, item.h, item.size);
      box(solids, base, 0, 0, 0.01, 0.8, 0.8, 0.02, MAT.leg, { spec: 0.65 });
      box(solids, base, 0, 0, item.h + 0.12, item.size + 0.12, item.size + 0.12, 0.24, MAT.leg, { spec: 0.6 });
      pickBox(picks, base, 0, 0, item.h / 2, Math.max(item.size, 0.8), Math.max(item.size, 0.8), item.h, id);
    } else if (item.type === 'truss-circle') {
      const r = item.w / 2, n = Math.max(12, Math.round(Math.PI * item.w / 0.9)), chord = 2 * r * Math.sin(Math.PI / n);
      for (let i = 0; i < n; i++) {
        const a = (i + 0.5) / n * Math.PI * 2, piece = new Float32Array(base);
        M.translate(piece, r * Math.cos(Math.PI / n) * Math.cos(a), r * Math.cos(Math.PI / n) * Math.sin(a), 0); M.rotateZ(piece, a + Math.PI / 2);
        trussRun(solids, piece, chord + 0.02, item.size);
      }
      pickBox(picks, base, 0, 0, item.size / 2, item.w + item.size, item.w + item.size, item.size, id);
    } else if (item.type === 'line-array') {
      const n = Math.round(clamp(item.boxes, 1, 24)), hBox = 0.36, wBox = 1.05, dBox = 0.55;
      box(solids, base, 0, 0, 0.04, wBox + 0.1, dBox * 0.6, 0.08, MAT.leg, { spec: 0.6 });
      let px = 0, pz = 0, angle = 0;
      for (let k = 0; k < n; k++) {
        angle += rad(k === 0 ? 0 : num(item.splay, 1.5) * (0.4 + k * 0.18));
        const cz = pz - Math.cos(angle) * hBox / 2, cy = px - Math.sin(angle) * hBox / 2;
        box(solids, base, 0, cy, cz, wBox, dBox, hBox - 0.012, MAT.speaker, { rx: angle, spec: 0.35 });
        box(solids, base, 0, cy - Math.cos(angle) * (dBox / 2 + 0.004), cz + Math.sin(angle) * (dBox / 2 + 0.004), wBox - 0.06, 0.008, hBox - 0.07, MAT.grill, { rx: angle, spec: 0.5 });
        pz -= Math.cos(angle) * hBox; px -= Math.sin(angle) * hBox;
      }
      pickBox(picks, base, 0, px / 2, pz / 2, wBox, dBox + Math.abs(px), Math.abs(pz) + 0.1, id);
    } else if (item.type === 'booth' || item.type === 'podium') {
      const podium = item.type === 'podium', fit = podium ? null : boothScreenFit(item);
      const w = fit ? fit.w : item.w, d = item.d, h = fit ? fit.h : item.h;
      box(solids, base, 0, 0, (h - 0.05) / 2, w, d, h - 0.05, MAT.booth, { spec: 0.3 });
      box(solids, base, 0, podium ? 0.05 : 0, h - 0.025, w + (podium ? 0.06 : 0.12), d + (podium ? 0.1 : 0.12), 0.05, MAT.top, podium ? { rx: -0.25, spec: 0.5 } : { spec: 0.5 });
      if (!podium && item.ledFront !== false && !fit) {
        const m = child(base, 0, -d / 2 - 0.006, (h - 0.05) / 2, w - 0.06, 1, h - 0.17);
        const feed = screenFeed(item.source || '', `${item.id}:source`);
        screens.push({ m, size: [w - 0.06, h - 0.17], color: hexRgb(item.color) || (theme ? theme.accent : [0.3, 0.5, 1]), level: 0.9, shape: 0, content: feed.content, slot: feed.slot, cabinet: [0.25, 0.25], uv: feed.uv });
      }
      pickBox(picks, base, 0, 0, h / 2, w, d, h, id);
    } else if (item.type === 'digital-podium' || item.type === 'digital-podium-c' || item.type === 'digital-plinth') {
      buildDigitalStand(item, base, solids, screens);
      pickBox(picks, base, 0, 0, item.h / 2, item.w, item.d, item.h, id);
    } else if (item.type === 'model') {
      buildModel(item, base, solids, picks, id);
    } else if (item.type === 'room') {
      buildRoom(item, base, solids, picks, id);
    } else if (item.type === 'venue-wall') {
      box(solids, base, 0, 0, item.h / 2, item.w, item.d, item.h, hexRgb(item.color) || MAT.wall, { spec: 0.15 });
      pickBox(picks, base, 0, 0, item.h / 2, item.w, Math.max(item.d, 0.3), item.h, id);
    } else if (item.type === 'pillar') {
      const colour = hexRgb(item.color) || MAT.wall;
      if (item.round) cyl(solids, base, 0, 0, 0, item.w, item.h, colour, { spec: 0.2 });
      else box(solids, base, 0, 0, item.h / 2, item.w, item.d, item.h, colour, { spec: 0.2 });
      pickBox(picks, base, 0, 0, item.h / 2, item.w, item.round ? item.w : item.d, item.h, id);
    } else if (item.type === 'distro') {
      box(solids, base, 0, 0, item.h / 2, item.w, item.d, item.h, MAT.distro, { spec: 0.4 });
      const sockets = Math.max(1, Math.min(6, Math.round(item.phases) * 2));
      for (let k = 0; k < sockets; k++) cyl(solids, base, -item.w / 2 + item.w * (k + 0.5) / sockets, -item.d / 2 - 0.02, item.h * 0.55, 0.07, 0.05, item.amps >= 63 ? MAT.red : MAT.blue, { rx: Math.PI / 2 });
      pickBox(picks, base, 0, 0, item.h / 2, item.w, item.d, item.h, id);
    } else if (item.type === 'screen') {
      addScreenSurface(base, item, screens, solids, lights, hexRgb(item.color) || (theme ? theme.accent : [0.3, 0.5, 1]), [0, 0, 1, 1]);
      pickBox(picks, base, 0, 0, item.h / 2, item.w, Math.max(0.25, item.curveDeg ? item.w * 0.25 : 0.25), item.h, id);
    } else if (item.type === 'seating') {
      buildSeating(item, base, solids, picks, id);
    } else if (item.type === 'sfx') {
      const kind = EFFECTS[item.effect] ? item.effect : 'spark';
      if (kind === 'spark') { box(solids, base, 0, 0, 0.19, 0.36, 0.36, 0.38, MAT.body); box(solids, base, 0, 0, 0.385, 0.3, 0.3, 0.01, MAT.grill); cyl(solids, base, 0, 0, 0.39, 0.07, 0.05, MAT.yoke); }
      else if (kind === 'co2') { box(solids, base, 0, 0, 0.06, 0.32, 0.32, 0.12, MAT.body); cyl(solids, base, 0, 0, 0.12, 0.09, 0.54, MAT.leg); cyl(solids, base, 0, 0, 0.66, 0.13, 0.05, MAT.yoke); }
      else if (kind === 'flame') { box(solids, base, 0, 0, 0.2, 0.46, 0.46, 0.4, MAT.body); cyl(solids, base, 0, 0, 0.4, 0.12, 0.12, MAT.leg); }
      else if (kind === 'pyro') { box(solids, base, 0, 0, 0.15, 0.62, 0.42, 0.3, MAT.distro); for (let k = 0; k < 6; k++) cyl(solids, base, -0.2 + (k % 3) * 0.2, k < 3 ? -0.1 : 0.1, 0.3, 0.1, 0.26, MAT.leg); }
      else { box(solids, base, 0, 0, 0.05, 0.34, 0.34, 0.1, MAT.body); cyl(solids, base, 0, 0, 0.12, 0.16, 0.9, MAT.yoke, { rx: rad(25) }); }
      pickBox(picks, base, 0, kind === 'confetti' ? -0.15 : 0, 0.3, kind === 'pyro' ? 0.62 : 0.46, kind === 'confetti' ? 0.7 : 0.46, kind === 'confetti' ? 1 : 0.6, id);
    }
  }

  /* Digital podium (TEMAS TM23S) and digital plinth (TEMAS Stage-X DS24T). These are the user's own event equipment and
     must read as the real units, so sizes, weights and power are the maker's published figures and the shapes follow the
     maker's product photos: no estimates. The shapes are made from the Stage's box and cylinder primitives, so rounded
     corners and the tray rim are simplified. The displays show the stage screen content until per-screen routing arrives. */
  const STAND_SPECS = {
    'digital-podium': { maker: 'TEMAS TM23S', size: { w: 0.817, d: 0.666, h: 1.165 }, kg: 62, watts: 450, front: 43, top: 15.6, who: 'speaker' }, // size from the maker's dimensioned drawing, as DVI's 3D model
    'digital-podium-c': { maker: 'TEMAS TM23S-C', size: { w: 0.65, d: 0.458, h: 1.058 }, kg: 45, watts: 55, front: 43, top: 0, who: 'speaker' }, // no speaker display: only its front screen takes a picture
    'digital-plinth': { maker: 'TEMAS Stage-X DS24T', size: { w: 0.4, d: 0.7, h: 0.66 }, kg: 41, watts: 0, front: 24, top: 10.1, who: 'panelist' }
  };
  const standResized = item => ['w', 'd', 'h'].some(k => Math.abs(num(item[k], 0) - STAND_SPECS[item.type].size[k]) > 0.0005);
  const standDisplay = (inches, ratio) => { const diag = inches * 0.0254, k = Math.sqrt(1 + ratio * ratio); return [diag / k, diag * ratio / k]; };
  function standNote(item) {
    const spec = STAND_SPECS[item.type], s = spec.size, mm = v => Math.round(v * 1000);
    return `${spec.maker} · ${mm(s.w)} × ${mm(s.d)} × ${mm(s.h)} mm · ${spec.kg} kg${spec.watts ? ` · ${spec.watts} W max` : ''} · ${spec.front}″ front display, ${spec.top ? `${spec.top}″ ${spec.who} display, ` : ''}5″ timer · maker's figures${standResized(item) ? ' · RESIZED: not the maker’s size' : ''}`;
  }
  /* A display whose lower edge is at (x, yBottom, zBottom), leaning back tiltDeg from flat so that it faces +Y, the side
     the speaker or panelist is on. Its housing sits behind it. */
  /* What one screen shows. A screen, a Grid Tool layout and each display of a digital podium or plinth can choose its
     own live source; with no choice it follows the Screens menu. A live source has its own picture slot. */
  const FEED_SLOTS = Object.freeze({ show: 1, preview: 2, broadcast: 3, sign: 4 });
  const WALL_EXTRA = Object.freeze([['grid', 'Grid Tool pixel map']]);
  const FEED_CHOICES = Object.freeze([['', 'Same as the Screens menu'], ['show', 'SHOWAVE Show, live'], ['preview', 'Show preview, live'], ['broadcast', 'Broadcast programme, live'], ['sign', 'Sign, live'], ['test', 'Test card'], ['off', 'Off']]);
  let feedsWanted = new Set(), feedNote = '';
  /* A display's own content (kit display-content): 'file' = the picture or video chosen on this computer for this one
     display (held in this window only; the layout keeps just its key and name), 'hold:<fill>' = a holding slide in the
     Grid Tool canvas look with the DVI seal naming the display. Both come from the display atlases in picture slots 6
     (stills and holding slides) and 7 (videos); each display carries its own uv rect into them. */
  const FILE_CHOICE = Object.freeze(['file', 'Your picture or video…']);
  const HOLD_CHOICES = Object.freeze([['hold:checks', 'Small checks'], ['hold:modules', 'Modules'], ['hold:cabinets', 'Cabinets'], ['hold:mask', 'Panel mask'], ['hold:plain', 'Plain']]);
  /* The default artwork (kit stand-artwork): the picture that ships with SHOWAVE for the front display of a digital
     podium or plinth. Those displays are part of the set, so they show it until someone chooses otherwise and do not
     follow the Screens menu or the other tools unless they are unlocked ('menu' = Same as the Screens menu, stored
     because for them no choice means the artwork). */
  const ART_CHOICE = Object.freeze(['art', 'Default artwork']), ART_KEY = 'builtin:stand-artwork', ART_URL = 'showave-stage-artwork.webp', FOLLOW = 'menu';
  const FOLLOW_CHOICE = Object.freeze([FOLLOW, 'Same as the Screens menu']);
  const DISPLAY_CHOICES = Object.freeze(FEED_CHOICES.concat([FILE_CHOICE, ART_CHOICE, FOLLOW_CHOICE], HOLD_CHOICES));
  const DISPLAY_FIELDS = Object.freeze({ screen: ['source'], booth: ['source'], 'digital-podium': ['frontSource', 'topSource'], 'digital-podium-c': ['frontSource'], 'digital-plinth': ['frontSource', 'topSource'] });
  const ownSource = value => value === 'file' || value === 'art' || HOLD_CHOICES.some(c => c[0] === value);
  const standFront = (item, field) => !!item && field === 'frontSource' && (item.type === 'digital-podium' || item.type === 'digital-plinth');
  /* What a display field means: a stand's front display with no choice shows the default artwork; 'menu' follows. */
  const sourceOf = (item, field) => { const value = item[field] || ''; return value === FOLLOW ? '' : value || (standFront(item, field) ? 'art' : ''); };
  /* The Screens menu can also name a choice every display understands (kit show-hide): Broadcast, Sign, the Grid Tool
     pixel map or a holding slide. A display with no content of its own then takes it as if it were its own choice. */
  const screensAsDisplay = value => value === 'broadcast' || value === 'sign' || value === 'grid' || HOLD_CHOICES.some(c => c[0] === value);
  const screenDefault = () => (screensAsDisplay(view.screenContent) ? view.screenContent : '');
  const holdName = value => (HOLD_CHOICES.find(c => c[0] === value) || ['', ''])[1];
  const subUv = (cell, r) => [cell[0] + (cell[2] - cell[0]) * r[0], cell[1] + (cell[3] - cell[1]) * r[1], cell[0] + (cell[2] - cell[0]) * r[2], cell[1] + (cell[3] - cell[1]) * r[3]];
  let displayRects = new Map(), displaySlots = new Map(), displayPx = new Map(), displayStates = {}, displayCheckedAt = 0, displaySig = '', displayPlaying = false, mapperComp = [1920, 1080];
  function screenFeed(source, display) {
    /* Nothing of its own: follow the Screens menu. The pixel map belongs to Grid Tool screens, so other displays keep the test card. */
    if (!source) { source = screenDefault(); if (source === 'grid') source = 'test'; }
    const menu = media ? media.shaderModeIndex : (view.screenContent === 'off' ? 0 : view.screenContent === 'colour' ? 2 : 1);
    if (ownSource(source)) { const uv = display ? displayRects.get(display) : null; return uv ? { content: 3, slot: displaySlots.get(display) || 6, uv } : { content: 1, slot: 0 }; }
    if (source === 'grid') return { content: 3, slot: 5 };
    if (source === 'test') return { content: 1, slot: 0 };
    if (source === 'off') return { content: 0, slot: 0 };
    if (FEED_SLOTS[source] && media && media.updateFeeds) { feedsWanted.add(source); return { content: 3, slot: FEED_SLOTS[source] }; }
    return { content: menu, slot: 0 };
  }
  /* Content choices for the inspector: one menu a row, then what each live source is doing. */
  function feedRows(rows) {
    const opt = (value, [k, l]) => `<option value="${k}" ${(value || '') === k ? 'selected' : ''}>${safe(l)}</option>`;
    const front = target => !!(target && target.item && standFront(target.item, target.field));
    const menus = rows.map(([key, label, value, extra, target]) => `<label class="stage-field wide"><span>${safe(label)}</span><select data-field="${key}">${front(target) ? opt(value, ART_CHOICE) + opt(value, FOLLOW_CHOICE) + FEED_CHOICES.slice(1).map(c => opt(value, c)).join('') : FEED_CHOICES.map(c => opt(value, c)).join('')}${opt(value, FILE_CHOICE)}<optgroup label="Holding slide">${HOLD_CHOICES.map(c => opt(value, c)).join('')}</optgroup>${(extra || []).map(c => opt(value, c)).join('')}</select></label>`).join('');
    const live = [...new Set(rows.map(row => row[2]).filter(value => FEED_SLOTS[value]))];
    const notes = live.map(value => {
      const status = media && media.feedStatus ? media.feedStatus(value) : { text: '', action: '' }, name = (FEED_CHOICES.find(c => c[0] === value) || ['', value])[1].replace(', live', '');
      return `<p class="stage-meta" data-feed-note="${safe(value)}">${safe(name)}: ${safe(status.text || 'Starting.')}</p>${status.action ? `<div class="stage-actions"><button type="button" data-feed-open="${safe(value)}">${safe(status.action)}</button></div>` : ''}`;
    }).join('');
    return `<div class="stage-fields">${menus}</div>${rows.map(lockNote).join('')}${notes}${rows.map(ownNote).join('')}`;
  }
  /* The lock on a podium's or plinth's front display: locked = its own content (the default artwork, a picture or
     video of the user, a holding slide), which the Displays switch and the other tools leave alone; unlocked = it
     follows the Screens menu like an LED screen. The button swaps between the two and remembers the own content. */
  function lockNote(row) {
    const [key, label, value, , target] = row;
    if (!target || !target.item || !standFront(target.item, target.field)) return '';
    const locked = ownSource(value), following = value === FOLLOW, other = (FEED_CHOICES.find(c => c[0] === value) || ['', ''])[1].replace(', live', '');
    const text = locked ? `${label}: locked to its own content. The Displays switch and the other tools do not change it.`
      : following ? `${label}: unlocked. It follows the Displays switch, like the LED screens.` : `${label}: showing ${other || 'another source'}, not its own content.`;
    return `<p class="stage-meta" data-own-lock-note="${safe(key)}">${safe(text)}</p><div class="stage-actions"><button type="button" data-own-lock="${safe(key)}" aria-pressed="${locked}">${locked ? 'Unlock: follow the displays' : 'Lock to its own content'}</button></div>`;
  }
  /* What a display's own content is doing, under its menu. row: [key, label, value, extra, target]. */
  function ownNote(row) {
    const [key, label, value, , target] = row;
    if (!target || !ownSource(value)) return '';
    const attr = `data-own-note="${safe(key)}"`;
    if (value === 'file') {
      const pic = pictureOf(target) || {}, info = media && media.pictureInfo && pic.key ? media.pictureInfo(pic.key) : { known: false };
      const what = (info.kind || pic.kind) === 'video' ? 'video' : 'picture';
      const text = !info.known ? (pic.name ? `${label}: “${pic.name}” was chosen in an earlier session and is not in this window. Choose it again: your pictures stay on this computer and are kept only while SHOWAVE is open.` : `${label}: no picture chosen yet.`)
        : info.failed ? `${label}: “${info.name}” cannot be shown here. Try a PNG, JPG, MP4 or WebM file.`
        : !info.ready ? `${label}: loading “${info.name}”.`
        : `${label}: your ${what} “${info.name}”, ${info.width} × ${info.height} px, on this display only. It stays on this computer and is kept only while SHOWAVE is open.`;
      return `<p class="stage-meta" ${attr}>${safe(text)}</p><div class="stage-actions"><button type="button" data-pick-picture="${safe(key)}">${info.known ? 'Choose another picture or video…' : 'Choose the picture or video…'}</button></div>`;
    }
    if (value === 'art') return `<p class="stage-meta" ${attr}>${safe(`${label}: the default artwork, 1080 × 1920 px, on this display only.`)}</p>`;
    const entry = displayEntry(target, value);
    return `<p class="stage-meta" ${attr}>${safe(`${label}: holding slide, ${holdName(value)}, in the Grid Tool look with the DVI seal naming ${entry.who}. ${entry.size}.`)}</p>`;
  }
  function pictureOf(target) {
    if (target.item) return (target.item.pictures || {})[target.field] || null;
    if (target.wall) return target.wall.place.picture || (layout.screenWalls[target.wall.gridId] || {}).picture || null;
    if (target.gridId) return (layout.screenWalls[target.gridId] || {}).picture || null;
    const item = target.itemId ? itemById(target.itemId) : null;
    return item ? (item.pictures || {})[target.field] || null : null;
  }
  /* Your picture or video…: a file chosen on this computer for this one display. The file stays in this window's memory
     (media addPicture); the display keeps only its key and name, so nothing large reaches the layout or the hub.
     target: { id, itemId, field } for a screen, podium, plinth or booth display; { id, gridId } for a Grid Tool layout. */
  let picturePicker = null;
  function choosePicture(target) {
    if (!media || !media.addPicture) { say('Pictures need the 3D view, which is not running.', 'bad'); renderInspector(); return; }
    if (!picturePicker) {
      picturePicker = document.createElement('input');
      picturePicker.type = 'file'; picturePicker.id = 'stageDisplayPicture'; picturePicker.hidden = true;
      picturePicker.accept = 'image/*,video/*,.mp4,.webm,.mov,.m4v,.png,.jpg,.jpeg,.webp,.gif,.svg';
      picturePicker.setAttribute('aria-label', 'Choose a picture or video for this display');
      document.body.appendChild(picturePicker);
      picturePicker.addEventListener('change', () => {
        const file = picturePicker.files && picturePicker.files[0], to = picturePicker.stageTarget;
        picturePicker.value = ''; picturePicker.stageTarget = null;
        if (file && to) setDisplayPicture(to, file); else renderInspector();
      });
      picturePicker.addEventListener('cancel', () => { picturePicker.stageTarget = null; renderInspector(); });
    }
    picturePicker.stageTarget = target;
    try { picturePicker.click(); } catch (_) { say('The file picker could not be opened here. Drop the file onto the display instead.', 'bad'); renderInspector(); }
  }
  function setDisplayPicture(target, file) {
    const added = media && media.addPicture ? media.addPicture(file) : { ok: false, message: 'Pictures need the 3D view, which is not running.' };
    if (!added.ok) { say(added.message, 'bad'); renderInspector(); return false; }
    const meta = { key: added.key, name: added.name, kind: added.kind };
    if (target.gridId) {
      const wall = gridWalls().find(w => w.gridId === target.gridId);
      commit(`Picture on ${wall ? wall.name : 'Grid Tool screens'}`, l => {
        const place = Object.assign({ x: 0, y: 4.4, z: 1.6, rotationDeg: 0 }, l.screenWalls[target.gridId] || {});
        place.source = 'file'; place.picture = meta; l.screenWalls[target.gridId] = place;
      });
    } else {
      const item = itemById(target.itemId);
      if (!item || !(DISPLAY_FIELDS[item.type] || []).includes(target.field)) return false;
      commit(`Picture on ${item.name}`, () => { item[target.field] = 'file'; item.pictures = Object.assign({}, item.pictures, { [target.field]: meta }); });
    }
    displayCheckedAt = 0;
    say(`${added.kind === 'video' ? 'Playing' : 'Showing'} “${added.name}” on this display only. It stays on this computer and is kept only while SHOWAVE is open.`, 'good');
    return true;
  }
  /* Redraws the inspector when a picture finishes loading, keeping keyboard focus on the same control. */
  function refreshOwnNotes() {
    const panel = byId('stageInspector');
    if (view.selection.size !== 1 || !panel || !panel.querySelector('[data-own-note]')) return;
    const active = document.activeElement, field = active && panel.contains(active) ? (active.dataset.field || '') : '', pick = active && panel.contains(active) ? (active.dataset.pickPicture || '') : '';
    if (active && panel.contains(active) && /^(INPUT|TEXTAREA)$/.test(active.tagName)) return;
    renderInspector();
    const again = field ? panel.querySelector(`[data-field="${field}"]`) : pick ? panel.querySelector(`[data-pick-picture="${pick}"]`) : null;
    if (again) again.focus();
  }
  function standTopDisplay(base, solids, screens, x, yBottom, zBottom, wd, hd, tiltDeg, colour, content, housing) {
    const tilt = rad(tiltDeg), turn = -(Math.PI / 2 - tilt), cy = yBottom - Math.cos(tilt) * hd / 2, cz = zBottom + Math.sin(tilt) * hd / 2, back = housing / 2 + 0.002;
    box(solids, base, x, cy - Math.sin(tilt) * back, cz - Math.cos(tilt) * back, wd + 0.02, housing, hd + 0.02, MAT.frame, { rx: turn, rz: Math.PI, spec: 0.5 });
    screens.push({ m: child(base, x, cy, cz, wd, 1, hd, turn, 0, Math.PI), size: [wd, hd], color: colour, level: 0.8, shape: 0, content: content.content, slot: content.slot, cabinet: [wd * 2, hd * 2], uv: content.uv });
  }
  /* Gooseneck microphone: a stem, a bend towards the speaker, then the capsule. */
  function standMic(base, solids, x, y, z, reach) {
    const a1 = rad(8), l1 = reach * 0.6, a2 = rad(48), l2 = reach * 0.4;
    cyl(solids, base, x, y, z, 0.018, 0.03, MAT.frame);
    cyl(solids, base, x, y, z, 0.009, l1, MAT.frame, { rx: -a1 });
    const y1 = y + Math.sin(a1) * l1, z1 = z + Math.cos(a1) * l1;
    cyl(solids, base, x, y1, z1, 0.009, l2, MAT.frame, { rx: -a2 });
    cyl(solids, base, x, y1 + Math.sin(a2) * l2, z1 + Math.cos(a2) * l2, 0.02, 0.05, MAT.grill, { rx: -a2 });
  }
  function buildDigitalPodium(item, base, solids, screens, content, colour) {
    const w = item.w, d = item.d, h = item.h, grey = [0.62, 0.63, 0.65], black = [0.03, 0.03, 0.035];
    const kd = d / 0.744, yF = -d / 2 + 0.075 * kd, bw = Math.min(w - 0.1, w * 0.83), zb = 0.02, hb = h - 0.055 - zb;
    /* Body: vertical at the front, leaning back towards the top (330 mm deep at the foot, 520 mm under the tray). */
    const d0 = 0.33 * kd, d1 = 0.52 * kd, theta = Math.atan((d1 - d0) / hb), t = d0 * Math.cos(theta), slab = (hb - 0.07) / Math.cos(theta);
    box(solids, base, 0, yF + d1 / 2 - 0.02, zb / 2, bw + 0.06, d1 + 0.08, zb, black, { spec: 0.4 });
    box(solids, base, 0, yF + d0 / 2, zb + hb / 2, bw, d0, hb, grey, { spec: 0.3 });
    box(solids, base, 0, yF + (d0 + d1) / 2 - Math.cos(theta) * t / 2, zb + hb / 2 + Math.sin(theta) * t / 2 - 0.035, bw, t, slab, grey, { rx: -theta, spec: 0.3 });
    /* Front: black glass with the 43″ display upright. */
    const [long, short] = standDisplay(43, 0.5625), sw = Math.min(short, bw - 0.03), sh = Math.min(long, hb - 0.06);
    box(solids, base, 0, yF - 0.004, zb + hb / 2, bw, 0.008, hb, black, { spec: 0.6 });
    screens.push({ m: child(base, 0, yF - 0.01, zb + hb / 2 + 0.01, sw, 1, sh), size: [sw, sh], color: colour, level: 0.95, shape: 0, content: content.front.content, slot: content.front.slot, cabinet: [sw * 2, sh * 2], uv: content.front.uv });
    cyl(solids, base, bw / 2 - 0.004, yF + d0 * 0.72, 0.11, 0.05, 0.014, black, { ry: Math.PI / 2 });
    /* Top: the wide black tray, sloping gently down towards the speaker, with a raised front edge. */
    const trayT = 0.07, slope = rad(3.5), zt = h - trayT / 2 - 0.012;
    box(solids, base, 0, 0, zt, w, d, trayT, black, { rx: -slope, spec: 0.45 });
    box(solids, base, 0, -d / 2 + 0.014, h + 0.016, w, 0.028, 0.018, black, { spec: 0.45 });
    const [tl, ts] = standDisplay(15.6, 0.5625);
    standTopDisplay(base, solids, screens, 0.05 * (w / 0.697), 0.04 * kd, h - 0.02, Math.min(tl, w - 0.2), ts, 66, colour, content.top, 0.022);
    box(solids, base, -w * 0.3, d * 0.3, h - 0.008 - Math.sin(slope) * d * 0.3, 0.115, 0.07, 0.008, [0.02, 0.02, 0.02], { rx: -slope, emit: [0.25, 1, 0.45, 1.1] });
    standMic(base, solids, -w * 0.27, -d * 0.12, h - 0.02, 0.46);
  }
  function buildDigitalPlinth(item, base, solids, screens, content, colour) {
    const w = item.w, d = item.d, h = item.h, white = [0.8, 0.81, 0.84], black = [0.03, 0.03, 0.035], kx = w / 0.4, ky = d / 0.7, yF = -d / 2;
    box(solids, base, 0, 0, 0.006, w - 0.03, d - 0.03, 0.012, black);
    box(solids, base, 0, 0, 0.012 + (h - 0.012) / 2, w, d, h - 0.012, white, { spec: 0.35 });
    /* Front (the narrow end): black glass with the 24″ display upright. */
    const [long, short] = standDisplay(24, 0.5625), sw = Math.min(short, w - 0.06), sh = Math.min(long, h - 0.08);
    box(solids, base, 0, yF - 0.004, h / 2 + 0.004, w - 0.03, 0.008, h - 0.05, black, { spec: 0.6 });
    screens.push({ m: child(base, 0, yF - 0.01, h / 2 + 0.006, sw, 1, sh), size: [sw, sh], color: colour, level: 0.95, shape: 0, content: content.front.content, slot: content.front.slot, cabinet: [sw * 2, sh * 2], uv: content.front.uv });
    /* Top: black inlay at the front with the panelist display, timer, microphone and charger; bottle holder behind. */
    box(solids, base, -0.01 * kx, yF + 0.2 * ky, h + 0.002, w - 0.1, 0.34 * ky, 0.004, black, { spec: 0.5 });
    const [pl, ps] = standDisplay(10.1, 0.586);
    standTopDisplay(base, solids, screens, -0.07 * kx, yF + 0.085 * ky, h + 0.004, Math.min(pl, w - 0.12), ps, 70, colour, content.top, 0.014);
    box(solids, base, 0.075 * kx, yF + 0.22 * ky, h + 0.007, 0.11, 0.066, 0.006, [0.02, 0.02, 0.02], { emit: [0.25, 1, 0.45, 1.1] });
    standMic(base, solids, 0.02 * kx, yF + 0.13 * ky, h + 0.004, 0.42);
    cyl(solids, base, 0.07 * kx, yF + 0.33 * ky, h + 0.004, 0.09, 0.003, [0.12, 0.12, 0.13], { spec: 0.6 });
    cyl(solids, base, 0.09 * kx, yF + 0.5 * ky, h, 0.085, 0.004, [0.6, 0.61, 0.63], { spec: 0.5 });
  }
  function buildDigitalStand(item, base, solids, screens) {
    const content = { front: screenFeed(sourceOf(item, 'frontSource'), `${item.id}:frontSource`), top: screenFeed(sourceOf(item, 'topSource'), `${item.id}:topSource`) };
    const colour = hexRgb(item.color) || (theme ? theme.accent : [0.3, 0.5, 1]);
    /* DVI's exact model of the unit (showave-equipment-models.js, 2026-11-26) while the item keeps the maker's size
       (or the size this item had before the models came); a resized item keeps the code-made shape. Live pictures go
       on the model's own displays, at the published panel sizes. */
    const unit = EQUIPMENT_MODELS && renderer && renderer.defineModel ? EQUIPMENT_MODELS.modelFor(item.type) : null;
    if (unit) {
      const near = (a, b) => Math.abs(a - b) < 0.002, fits = s => near(item.w, s[0]) && near(item.d, s[1]) && near(item.h, s[2]);
      if (fits(unit.size) || item.type === 'digital-podium' && fits([0.697, 0.744, 1.157])) {
        EQUIPMENT_MODELS.place(solids, renderer, unit, base);
        const show = (name, inches, feed, level) => {
          const s = unit.screens.find(x => x.name === name); if (!s) return;
          const [long, short] = standDisplay(inches, 0.5625), wide = s.width >= s.height;
          const sw = Math.min(wide ? long : short, s.width), sh = Math.min(wide ? short : long, s.height);
          screens.push({ m: EQUIPMENT_MODELS.screenMatrix(base, s, sw, sh, 0.002), size: [sw, sh], color: colour, level, shape: 0, content: feed.content, slot: feed.slot, cabinet: [sw * 2, sh * 2], uv: feed.uv });
        };
        show('DISPLAY_FRONT', item.type === 'digital-plinth' ? 24 : 43, content.front, 0.95);
        show('DISPLAY_PRESENTER', 15.6, content.top, 0.8);
        return;
      }
    }
    (item.type === 'digital-plinth' ? buildDigitalPlinth : buildDigitalPodium)(item, base, solids, screens, content, colour);
  }
  /* Imported 3D model. The file's own coordinates are kept; the item turns, scales and seats them: a Z-up file is
     turned upright, the scale comes from the file units (or from Real height when one is given), and the model is
     centred on the item with its lowest point on the floor or deck. */
  function modelMetrics(item) {
    const info = item.model || {}, b = Array.isArray(info.bounds) && info.bounds.length === 6 ? info.bounds : [-0.25, -0.25, 0, 0.25, 0.25, 0.5], zUp = item.up === 'z';
    const min = zUp ? [b[0], b[2], -b[4]] : [b[0], b[1], b[2]], max = zUp ? [b[3], b[5], -b[1]] : [b[3], b[4], b[5]];
    const raw = [max[0] - min[0], max[1] - min[1], max[2] - min[2]], fit = num(item.fitH, 0);
    const k = fit > 0 && raw[2] > 1e-9 ? fit / raw[2] : (MODEL_UNITS[item.unit] || 1);
    return { k, zUp, size: raw.map(v => v * k), centre: [(min[0] + max[0]) / 2 * k, (min[1] + max[1]) / 2 * k], floor: min[2] * k };
  }
  function modelLoaded(item) { return !!(item.model && item.model.hash && modelStore.has(item.model.hash)); }
  function modelNote(item) {
    const info = item.model || {}, met = modelMetrics(item), f = v => v.toFixed(3);
    return `${info.name || 'Model'} · ${f(met.size[0])} × ${f(met.size[1])} × ${f(met.size[2])} m (wide × deep × high) · ${Number(info.triangles || 0).toLocaleString('en-GB')} triangles · ${info.parts || 0} part${info.parts === 1 ? '' : 's'}${modelLoaded(item) ? '' : ' · FILE NOT LOADED in this window: a box of the same size stands in until you load it again'}${Math.max(...met.size) > 15 ? ' · looks too big: check File units' : ''}${info.hash && equipment.models.has(info.hash) ? ' · kept in your equipment library' : equipment.available ? ' · not in your equipment library: load the file again to keep it' : ''}${(info.warnings || []).length ? ' · ' + info.warnings.join(' · ') : ''}`;
  }
  function buildModel(item, base, solids, picks, id) {
    const met = modelMetrics(item), entry = modelLoaded(item) ? modelStore.get(item.model.hash) : null;
    if (entry) {
      const m = new Float32Array(base); M.translate(m, -met.centre[0], -met.centre[1], -met.floor); M.scale(m, met.k, met.k, met.k); if (met.zUp) M.rotateX(m, -Math.PI / 2);
      if (item.conferenceFit) {
        if (!productionDesk.isRemoved('deck')) reviewPart('hr-deck', solids, m);
        if (!productionDesk.isRemoved('rig')) reviewPart('hr-truss', solids, m);
        if (!productionDesk.isRemoved('furniture')) reviewPart('hr-furniture', solids, m);
        reviewPart(item.dinnerShow ? 'dinner-art' : 'hr-art', solids, m);
      }
      for (const part of entry.parts) {
        let emit = part.emit;
        if (item.model.venue === 'serena-victoria-hall' && view.shading === 'build' && !emit?.[3]) {
          emit = [...part.color.map(v => Math.sqrt(Math.max(0, v))), 0.30];
        }
        solids.push({ model: part.key, m, color: part.color, spec: 0.4, emit });
      }
    } else {
      box(solids, base, 0, 0, met.size[2] / 2, Math.max(met.size[0], 0.05), Math.max(met.size[1], 0.05), Math.max(met.size[2], 0.05), [0.14, 0.18, 0.28], { spec: 0.2, emit: [0.25, 0.45, 0.9, 0.1] });
    }
    /* A template hall surrounds everything: it is picked from the item list, not by clicking, so clicks reach what is inside it. */
    if (!(item.model && item.model.venue)) pickBox(picks, base, 0, 0, met.size[2] / 2, Math.max(met.size[0], 0.15), Math.max(met.size[1], 0.15), Math.max(met.size[2], 0.15), id);
  }
  function registerModel(model) {
    if (!renderer || !renderer.defineModel) throw new Error('3D models need the 3D view, which is not running.');
    const info = { hash: model.hash, name: model.name, bytes: model.bytes, bounds: [...model.bounds.min, ...model.bounds.max].map(v => +v.toFixed(6)), parts: model.parts.length, triangles: model.triangles, warnings: model.warnings };
    const parts = model.parts.map((part, i) => { const key = `${model.hash}:${i}`; renderer.defineModel(key, part.vertices, part.indices); return { key, color: part.color, emit: part.emit }; });
    modelStore.set(model.hash, { info, parts });
    return info;
  }
  /* Read model files chosen or dropped by the user. A file that placed items are waiting for is linked back to them
     (same content, or the same file name when the content was re-exported); otherwise a new item is added. */
  async function importModelFiles(files) {
    const list = [...(files || [])].filter(f => Models && Models.isModelFile(f.name));
    if (!Models) { say('3D model import is not available in this build.', 'bad'); return null; }
    if (!list.length) return null;
    const shown = (list.find(f => !/\.mtl$/i.test(f.name)) || list[0]).name;
    say(`Reading ${shown}…`);
    try {
      const info = registerModel(await Models.parseFiles(list));
      const mainFile = list.find(f => /\.(glb|gltf|obj)$/i.test(f.name)), keepFiles = [mainFile].concat(/\.obj$/i.test(mainFile.name) ? list.filter(f => /\.mtl$/i.test(f.name)).slice(0, 1) : []);
      /* The keep runs alongside; its result is added to whatever was said about the import, never in place of it. */
      const status = { text: '' }, told = () => status.text || `${info.name} is on the stage.`;
      equipmentKeep(info, keepFiles).then(kept => { renderPanels(); say(`${told()} ${kept ? 'It is kept in your equipment library on this PC.' : 'It was not kept: this SHOWAVE has no equipment library running. Restart SHOWAVE and load it again.'}`, !kept || /too big/.test(status.text) ? 'bad' : undefined); })
        .catch(error => say(`${told()} It could not be kept in your equipment library: ${error.message}`, 'bad'));
      const same = layout.items.filter(i => i.type === 'model' && i.model && i.model.hash === info.hash);
      const stale = layout.items.filter(i => i.type === 'model' && i.model && i.model.hash !== info.hash && i.model.name === info.name && !modelStore.has(i.model.hash));
      if (stale.length) commit(`Relink ${info.name}`, () => stale.forEach(i => { i.model = clone(info); }));
      if (same.length || stale.length) {
        staticDirty = true; renderPanels(); requestFrame();
        say(status.text = `${info.name} loaded for ${same.length + stale.length} placed item${same.length + stale.length === 1 ? '' : 's'}${stale.length ? ' (the file had changed, so they now use the new one)' : ''}.`);
        return info;
      }
      const [cx, cy] = viewCentre();
      const item = addItem('model', { name: nextName(info.name.replace(/\.[^.]+$/, '').slice(0, 60) || '3D model'), model: clone(info), z: surfaceUnder({ x: cx, y: cy }) });
      const met = modelMetrics(item);
      say(status.text = `${info.name} added: ${met.size[0].toFixed(2)} × ${met.size[1].toFixed(2)} × ${met.size[2].toFixed(2)} m, ${info.triangles.toLocaleString('en-GB')} triangles.${Math.max(...met.size) > 15 ? ' It looks too big: check File units.' : ''}${info.warnings.length ? ' Note: ' + info.warnings.join('; ') + '.' : ''}`, Math.max(...met.size) > 15 ? 'bad' : undefined);
      return info;
    } catch (error) {
      say(`${shown} could not be read: ${error && error.message ? error.message : error}`, 'bad');
      return null;
    }
  }

  /* Equipment library: the model files the user loaded are kept on this PC by the SHOWAVE helper (at the user's
     request), so placed equipment comes back by itself after SHOWAVE is reopened and in every SHOWAVE window. The
     original file is kept as it is; nothing is sent anywhere else. */
  const equipment = { available: false, token: '', models: new Map(), restoring: new Set() };
  const equipmentUrl = (hash, name) => `/api/equipment/models${hash ? '/' + hash : ''}${name ? '/' + encodeURIComponent(name) : ''}`;
  function equipmentFileName(name) {
    const m = /\.(glb|gltf|obj|mtl)$/i.exec(String(name || '')), ext = m ? m[1].toLowerCase() : 'glb';
    let stem = String(name || 'model').replace(/\.[^.]*$/, '').replace(/[^A-Za-z0-9 _()+-]/g, '_').replace(/^[^A-Za-z0-9]+/, '').trim().slice(0, 100);
    if (!stem || /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(stem)) stem = 'model';
    return `${stem}.${ext}`;
  }
  async function equipmentRefresh() {
    try {
      const response = await fetch(equipmentUrl(), { cache: 'no-store' });
      if (!response.ok) throw new Error(String(response.status));
      const body = await response.json();
      equipment.token = String(body.token || ''); equipment.models = new Map((body.models || []).map(m => [m.hash, m])); equipment.available = true;
    } catch (error) { equipment.available = false; equipment.models = new Map(); }
    return equipment.available;
  }
  async function equipmentKeep(info, files) {
    if (!equipment.available && !(await equipmentRefresh())) return false;
    if (equipment.models.has(info.hash)) return true;
    for (const file of files) {
      const response = await fetch(equipmentUrl(info.hash, equipmentFileName(file.name)), { method: 'POST', headers: { 'X-SHOWAVE-Equipment-Token': equipment.token, 'Content-Type': 'application/octet-stream' }, body: file });
      if (!response.ok) { const body = await response.json().catch(() => ({})); throw new Error(body.error || `the library answered ${response.status}`); }
    }
    await equipmentRefresh();
    return equipment.models.has(info.hash);
  }
  /* Read one kept model back from the library and make it drawable. The content is checked against its hash. */
  async function equipmentRestore(hash) {
    const kept = equipment.models.get(hash);
    if (!kept || !Models || modelStore.has(hash) || equipment.restoring.has(hash)) return modelStore.has(hash);
    equipment.restoring.add(hash);
    try {
      const files = await Promise.all(kept.files.map(async entry => {
        const response = await fetch(equipmentUrl(hash, entry.name), { cache: 'no-store' });
        if (!response.ok) throw new Error(`the library answered ${response.status} for ${entry.name}`);
        return new File([await response.arrayBuffer()], entry.name);
      }));
      const model = await Models.parseFiles(files);
      if (model.hash !== hash) throw new Error('the kept file is not the one that was saved (it changed on disk)');
      registerModel(model);
      return true;
    } finally { equipment.restoring.delete(hash); }
  }
  /* Bring back every placed model whose file is in the library but not loaded in this window. */
  async function equipmentRestoreMissing() {
    const wanted = [...new Set(layout.items.filter(i => i.type === 'model' && i.model && i.model.hash && !modelStore.has(i.model.hash)).map(i => i.model.hash))].filter(hash => equipment.models.has(hash));
    let restored = 0;
    for (const hash of wanted) {
      try { if (await equipmentRestore(hash)) restored++; }
      catch (error) { say(`${equipment.models.get(hash).name} could not be read from your equipment library: ${error.message}`, 'bad'); }
    }
    if (restored) { staticDirty = true; renderPanels(); requestFrame(); say(`${restored} model${restored === 1 ? '' : 's'} loaded from your equipment library.`); }
    return restored;
  }
  async function equipmentForget(hash, name) {
    try {
      const response = await fetch(equipmentUrl(hash), { method: 'DELETE', headers: { 'X-SHOWAVE-Equipment-Token': equipment.token } });
      if (!response.ok) { const body = await response.json().catch(() => ({})); throw new Error(body.error || `the library answered ${response.status}`); }
      await equipmentRefresh(); renderPanels();
      say(`${name || 'The model'} was removed from your equipment library. Items already placed keep showing until SHOWAVE is closed.`);
    } catch (error) { say(`${name || 'The model'} could not be removed from your equipment library: ${error.message}`, 'bad'); }
  }
  async function placeFromLibrary(hash) {
    const kept = equipment.models.get(hash);
    if (!kept) return say('That model is no longer in your equipment library.', 'bad');
    try {
      if (!modelStore.has(hash)) { say(`Reading ${kept.name} from your equipment library…`); await equipmentRestore(hash); }
      const entry = modelStore.get(hash); if (!entry) throw new Error('it could not be read');
      /* Reuse the units, up axis and height already chosen for this model on the stage, so it comes in the same size. */
      const like = layout.items.find(i => i.type === 'model' && i.model && i.model.hash === hash), [cx, cy] = viewCentre();
      addItem('model', Object.assign({ name: nextName(entry.info.name.replace(/\.[^.]+$/, '').slice(0, 60) || '3D model'), model: clone(entry.info), z: surfaceUnder({ x: cx, y: cy }) }, like ? { unit: like.unit, up: like.up, fitH: like.fitH } : {}));
    } catch (error) { say(`${kept.name} could not be placed: ${error.message}`, 'bad'); }
    return null;
  }
  function renderLibraryMenu() {
    const out = byId('stageLibraryList'); if (!out) return;
    const draw = () => {
      const kept = [...equipment.models.values()].sort((a, b) => a.name.localeCompare(b.name));
      out.innerHTML = kept.slice(0, 14).map(m => `<button type="button" role="menuitem" data-add="library:${safe(m.hash)}" title="Place ${safe(m.name)} from your equipment library (${(m.bytes / 1048576).toFixed(1)} MB)">${safe(m.name.replace(/\.[^.]+$/, ''))}</button>`).join('')
        + (kept.length > 14 ? `<small class="stage-hint">and ${kept.length - 14} more in your library</small>` : '');
    };
    draw(); equipmentRefresh().then(draw);
  }

  /* Room from measurements: a floor area with wall lines, and one shell drawn from the inside only, so the camera always sees in (from the audience side
     and from above, where it reads as a floor map), plus an even grid of pillars. Thin pick boxes sit on the four walls
     so a click inside the room still reaches whatever stands in it. */
  function buildRoom(item, base, solids, picks, id) {
    const w = item.w, d = item.d, h = item.h, colour = hexRgb(item.color) || MAT.wall;
    solids.push({ m: child(base, 0, 0, h / 2 - 0.06, w, d, h + 0.12), color: colour, inside: true, spec: 0.15 });
    /* Floor area and wall lines: from the Top view the walls are edge-on, so these make the room read as a floor map. */
    const line = colour.map(v => Math.min(1, v * 1.7)), t = 0.15;
    box(solids, base, 0, 0, 0.01, w, d, 0.02, [0.125, 0.125, 0.135], { spec: 0.3 });
    box(solids, base, 0, -d / 2 + t / 2, 0.035, w, t, 0.03, line); box(solids, base, 0, d / 2 - t / 2, 0.035, w, t, 0.03, line);
    box(solids, base, -w / 2 + t / 2, 0, 0.035, t, d, 0.03, line); box(solids, base, w / 2 - t / 2, 0, 0.035, t, d, 0.03, line);
    const nx = Math.round(clamp(num(item.pillarsX, 0), 0, 12)), ny = Math.round(clamp(num(item.pillarsY, 0), 0, 24)), p = clamp(num(item.pillar, 0.5), 0.1, 3);
    const pillarColour = colour.map(v => Math.min(1, v * 1.15));
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) box(solids, base, -w / 2 + w * (i + 1) / (nx + 1), -d / 2 + d * (j + 1) / (ny + 1), h / 2, p, p, h, pillarColour, { spec: 0.2 });
    pickBox(picks, base, 0, -d / 2, h / 2, w, 0.3, h, id); pickBox(picks, base, 0, d / 2, h / 2, w, 0.3, h, id);
    pickBox(picks, base, -w / 2, 0, h / 2, 0.3, d, h, id); pickBox(picks, base, w / 2, 0, h / 2, 0.3, d, h, id);
  }

  /* Curved by section. A screen is a row of cabinet columns. Each section is a run of columns whose joints all bend by
     the section's angle, from -15 degrees (away from the audience) to +15 (towards it) in half-degree steps; a locked
     section stays flat. The shape is laid out from the left, then turned so its chord lies on the screen's line and
     centred on the screen. SHOWAVE's own design. */
  const CURVE_LIMIT = 15;
  function fitSections(raw, cols) {
    const list = (Array.isArray(raw) ? raw : []).map(s => ({ cols: Math.max(1, Math.round(num(s && s.cols, 1))), angle: clamp(Math.round(num(s && s.angle, 0) * 2) / 2, -CURVE_LIMIT, CURVE_LIMIT), locked: !!(s && s.locked) }));
    if (!list.length) return [{ cols, angle: 0, locked: false }];
    let total = list.reduce((n, s) => n + s.cols, 0);
    while (total > cols && list.length > 1 && list[list.length - 1].cols <= total - cols) total -= list.pop().cols;
    const last = list[list.length - 1]; last.cols = Math.max(1, last.cols + cols - total);
    return list;
  }
  function curveLayout(sections, cols, colW) {
    const pts = [[0, 0]], headings = [], owner = [];
    let x = 0, y = 0, heading = 0, col = 0;
    sections.forEach((sec, si) => {
      for (let k = 0; k < sec.cols && col < cols; k++, col++) {
        if (col > 0 && k > 0 && !sec.locked) heading += rad(sec.angle);
        else if (col > 0 && k === 0 && !sec.locked && !sections[si - 1].locked) heading += rad((sec.angle + sections[si - 1].angle) / 2);
        headings.push(heading); owner.push(si);
        x += Math.cos(heading) * colW; y += Math.sin(heading) * colW; pts.push([x, y]);
      }
    });
    /* Turn the chord onto the x axis and centre it; a bend towards the audience (turning left as the screen runs left to right) bulges to -y, where the audience is. */
    const end = pts[pts.length - 1], turn = Math.atan2(end[1], end[0]), c = Math.cos(-turn), s = Math.sin(-turn);
    const placed = pts.map(([px, py]) => [px * c - py * s, px * s + py * c]), mid = (placed[0][0] + placed[placed.length - 1][0]) / 2;
    placed.forEach(p => { p[0] -= mid; });
    const columns = headings.map((h, j) => ({ x: (placed[j][0] + placed[j + 1][0]) / 2, y: (placed[j][1] + placed[j + 1][1]) / 2, angle: h - turn, section: owner[j] }));
    const xs = placed.map(p => p[0]), ys = placed.map(p => p[1]);
    return { pts: placed, columns, length: cols * colW, width: Math.max(...xs) - Math.min(...xs), depth: Math.max(...ys) - Math.min(...ys) };
  }
  /* Where a point a given distance along the curve lies, and which way that column faces. */
  function curvePointAt(laid, colW, distance) {
    const n = laid.columns.length, j = Math.max(0, Math.min(n - 1, Math.floor(distance / colW))), t = clamp((distance - j * colW) / colW, 0, 1);
    const a = laid.pts[j], b = laid.pts[j + 1];
    return { x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, angle: laid.columns[j].angle };
  }
  /* The screen a curve belongs to: a Stage screen, or Grid Tool screens shown in the Stage (not a booth's front). */
  function curveFrameFor(id) {
    if (!id) return null;
    if (id.startsWith('wall:')) {
      const wall = gridWalls().find(w => `wall:${w.gridId}` === id); if (!wall || wall.attached) return null;
      const width = (wall.maxX - wall.minX) / 1000, cab = num((wall.cards[0] && wall.cards[0].cabinet || {}).widthMm, 500) / 1000;
      const cols = Math.max(1, Math.round(width / Math.max(0.05, cab)));
      return { id, cols, colW: width / cols, curve: wall.place.curve || null };
    }
    const item = itemById(id); if (!item || item.type !== 'screen' || (item.shape || 'rect') !== 'rect') return null;
    const cols = Math.max(1, Math.round(item.w / clamp(item.cabinetW || 0.5, 0.1, 2)));
    return { id, cols, colW: item.w / cols, curve: item.curve || null };
  }
  function curveTargetOf(l, id, create) {
    if (!id) return null;
    if (id.startsWith('wall:')) { const g = id.slice(5); if (!l.screenWalls[g]) { if (!create) return null; l.screenWalls[g] = { x: 0, y: 4.4, z: 1.6, rotationDeg: 0 }; } return l.screenWalls[g]; }
    return l.items.find(i => i.id === id) || null;
  }
  const curveLetter = i => String.fromCharCode(65 + (i % 26)) + (i >= 26 ? String(Math.floor(i / 26)) : '');
  function curveSvg(frame) {
    const sections = fitSections(frame.curve && frame.curve.sections, frame.cols), laid = curveLayout(sections, frame.cols, frame.colW);
    const W = 300, H = 132, pad = 20, scale = Math.min((W - pad * 2) / Math.max(laid.width, 0.01), (H - 52) / Math.max(laid.depth, 0.01));
    const ys = laid.pts.map(p => p[1]), cy = (Math.max(...ys) + Math.min(...ys)) / 2;
    const X = x => (W / 2 + x * scale).toFixed(1), Y = y => (58 - (y - cy) * scale).toFixed(1);
    const segs = laid.columns.map((c, j) => `<line class="sec${sections[c.section].locked ? ' locked' : ''}" x1="${X(laid.pts[j][0])}" y1="${Y(laid.pts[j][1])}" x2="${X(laid.pts[j + 1][0])}" y2="${Y(laid.pts[j + 1][1])}"/>`).join('');
    let first = 0;
    const marks = sections.map((sec, i) => {
      const midCol = laid.columns[Math.min(laid.columns.length - 1, first + Math.floor(sec.cols / 2))], start = laid.pts[first];
      first += sec.cols;
      const label = sec.locked ? 'flat' : `${sec.angle > 0 ? '+' : ''}${sec.angle}°`;
      return `${i ? `<circle class="joint" cx="${X(start[0])}" cy="${Y(start[1])}" r="2.6"/>` : ''}<text class="letter" x="${X(midCol.x)}" y="${(+Y(midCol.y) - 11).toFixed(1)}" text-anchor="middle">${curveLetter(i)}</text><text x="${X(midCol.x)}" y="${(+Y(midCol.y) + 17).toFixed(1)}" text-anchor="middle">${(sec.cols * frame.colW).toFixed(2)} m · ${label}</text>`;
    }).join('');
    const a = laid.pts[0], b = laid.pts[laid.pts.length - 1];
    return `<svg class="stage-curve" data-curve-svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Top view of the screen curve"><text x="6" y="12">TOP VIEW</text><line class="chord" x1="${X(a[0])}" y1="${Y(a[1])}" x2="${X(b[0])}" y2="${Y(b[1])}"/>${segs}${marks}<text x="${W / 2}" y="${H - 6}" text-anchor="middle">▼ towards the audience ▼</text></svg>`;
  }
  function curveReadout(frame) {
    const laid = curveLayout(fitSections(frame.curve && frame.curve.sections, frame.cols), frame.cols, frame.colW);
    return `Total ${laid.length.toFixed(2)} m · ${frame.cols} cabinet${frame.cols === 1 ? '' : 's'} of ${(frame.colW * 100).toFixed(0)} cm · floor space ${laid.width.toFixed(2)} m wide × ${laid.depth.toFixed(2)} m deep`;
  }
  function curveEditorHtml(frame) {
    if (!frame) return '';
    const sections = fitSections(frame.curve && frame.curve.sections, frame.cols), symmetry = !!(frame.curve && frame.curve.symmetry);
    const rows = sections.map((sec, i) => `<div class="stage-curve-row${sec.locked ? ' locked' : ''}" data-curve-row="${i}">
        <b>${curveLetter(i)}</b><input type="number" data-curve-cols="${i}" min="1" max="${frame.cols}" step="1" value="${sec.cols}" aria-label="Section ${curveLetter(i)} cabinets" title="Cabinets in section ${curveLetter(i)}">
        <input type="range" data-curve-angle="${i}" min="${-CURVE_LIMIT}" max="${CURVE_LIMIT}" step="0.5" value="${sec.angle}" ${sec.locked ? 'disabled' : ''} aria-label="Section ${curveLetter(i)} angle per joint">
        <output data-curve-out="${i}">${sec.locked ? '0°' : `${sec.angle > 0 ? '+' : ''}${sec.angle}°`}</output>
        <button type="button" data-curve-act="lock" data-i="${i}" title="${sec.locked ? 'Let this section curve again' : 'Keep this section flat'}">${sec.locked ? 'Unlock' : 'Lock flat'}</button>
        <button type="button" data-curve-act="delete" data-i="${i}" ${sections.length > 1 ? '' : 'disabled'} title="Remove section ${curveLetter(i)}; its cabinets join the next section" aria-label="Remove section ${curveLetter(i)}">×</button></div>`).join('');
    return `<h4 class="stage-sub">Curved by section</h4>${curveSvg(frame)}<p class="stage-meta" data-curve-readout>${curveReadout(frame)}</p>
      <div class="stage-actions"><button type="button" data-curve-act="add">Add division</button><button type="button" data-curve-act="flat">Flatten</button></div>
      <label class="stage-check"><input type="checkbox" data-curve-act="symmetry" ${symmetry ? 'checked' : ''}> Live symmetry (sections mirror across the middle)</label>
      <div class="stage-curve-sections">${rows}</div>
      <p class="stage-hint">Angles are per cabinet joint: + bends towards the audience, − away, from −15° to +15° in half-degree steps. Cabinets set each section's length. A locked section stays flat.</p>`;
  }
  function addScreenSurface(base, item, screens, solids, lights, colour, uvRect) {
    const shape = { rect: 0, round: 1, pill: 2 }[item.shape] || 0;
    const feed = screenFeed(item.source || '', item.display || (item.id ? `${item.id}:source` : '')), content = feed.content;
    if (feed.uv && !item.display) uvRect = subUv(feed.uv, uvRect || [0, 0, 1, 1]);
    const curve = rad(clamp(item.curveDeg || 0, 0, 180)), w = item.w, h = item.h;
    const centre = new Float32Array(base); M.translate(centre, 0, 0, h / 2); M.rotateY(centre, rad(item.tiltDeg || 0));
    const segments = curve > 0.01 && shape === 0 ? Math.max(2, Math.round(curve / rad(6))) : 1;
    const cab = [clamp(item.cabinetW || 0.5, 0.1, 2), clamp(item.cabinetH || 0.5, 0.1, 2)];
    const u0 = uvRect ? uvRect[0] : 0, v0 = uvRect ? uvRect[1] : 0, u1 = uvRect ? uvRect[2] : 1, v1 = uvRect ? uvRect[3] : 1;
    const curved = shape === 0 && item.curve && Array.isArray(item.curve.sections) && item.curve.sections.length ? item.curve.sections : null;
    if (curved) {
      const cols = Math.max(1, Math.round(w / cab[0])), colW = w / cols, laid = curveLayout(fitSections(curved, cols), cols, colW);
      laid.columns.forEach((c, j) => {
        const m = new Float32Array(centre); M.translate(m, c.x, c.y, 0); M.rotateZ(m, c.angle);
        const su0 = u0 + (u1 - u0) * (j / cols), su1 = u0 + (u1 - u0) * ((j + 1) / cols);
        screens.push({ m: child(m, 0, 0, 0, colW + 0.002, 1, h), size: [w, h], color: colour, level: 1, shape: 0, content, slot: feed.slot, cabinet: cab, uv: [su0, v0, su1, v1] });
        box(solids, m, 0, 0.06, 0, colW, 0.1, h + 0.04, MAT.frame, { spec: 0.25 });
      });
    } else if (segments === 1 && Array.isArray(item.parts)) { // blank panels: only the pieces that hold panels (2026-11-26)
      item.parts.forEach(part => {
        const pm = new Float32Array(centre); M.translate(pm, part.x, 0, part.z);
        const f = part.f, pad = item.flushEdges ? [0, 0, 0, 0] : part.pad || [0.02, 0.02, 0.02, 0.02];
        screens.push({ m: child(pm, 0, 0, 0, part.w, 1, part.h), size: [part.w, part.h], color: colour, level: 1, shape: part.shape || 0, content, slot: feed.slot, cabinet: cab, uv: [u0 + (u1 - u0) * f[0], v0 + (v1 - v0) * f[1], u0 + (u1 - u0) * f[2], v0 + (v1 - v0) * f[3]] });
        if (!part.shape) box(solids, pm, (pad[1] - pad[0]) / 2, 0.06, (pad[3] - pad[2]) / 2, part.w + pad[0] + pad[1], 0.1, part.h + pad[2] + pad[3], MAT.frame, { spec: 0.25 }); // a shaped panel: no square frame
      });
    } else if (segments === 1) {
      screens.push({ m: child(centre, 0, 0, 0, w, 1, h), size: [w, h], color: colour, level: 1, shape, content, slot: feed.slot, cabinet: cab, uv: [u0, v0, u1, v1] });
      if (shape === 0) box(solids, centre, 0, 0.06, 0, w + (item.flushEdges ? 0 : 0.04), 0.1, h + (item.flushEdges ? 0 : 0.04), MAT.frame, { spec: 0.25 });
    } else {
      const radius = w / curve;
      for (let s = 0; s < segments; s++) {
        const a0 = -curve / 2 + curve * s / segments, a1 = a0 + curve / segments, am = (a0 + a1) / 2, segW = 2 * radius * Math.sin((a1 - a0) / 2);
        const m = new Float32Array(centre); M.translate(m, radius * Math.sin(am), radius * (1 - Math.cos(am)), 0); M.rotateZ(m, am);
        const su0 = u0 + (u1 - u0) * (s / segments), su1 = u0 + (u1 - u0) * ((s + 1) / segments);
        screens.push({ m: child(m, 0, 0, 0, segW + 0.002, 1, h), size: [w, h], color: colour, level: 1, shape: 0, content, slot: feed.slot, cabinet: cab, uv: [su0, v0, su1, v1] });
        box(solids, m, 0, 0.06, 0, segW, 0.1, h + 0.04, MAT.frame, { spec: 0.25 });
      }
    }
    const level = content === 0 ? 0 : view.screenLevel * (content === 2 ? 0.5 : 0.45) * Math.min(3, w * h / 8);
    if (level > 0.01 && !item.noSpill) {
      const p = M.transformPoint(centre, [0, -0.6, 0]), q = M.transformPoint(centre, [0, -1.6, -0.15]);
      const spillColor = content === 3 && !feed.slot && screenSpill ? screenSpill : content === 2 ? colour : [0.8, 0.82, 0.86];
      lights.push({ pos: p, dir: [q[0] - p[0], q[1] - p[1], q[2] - p[2]], cosOuter: 0.05, cosInner: 0.6, color: spillColor, intensity: level * 2.4, falloff: 0.025, spec: 0.25 });
    }
  }

  /* Like the real screens. A Grid Tool layout's screens can take the Show as Mapper slices it: each screen shows the
     part of the Show its Mapper slice takes (the slice's input area), so the 3D view matches the real screens. Mapper
     runs in its own workspace; the Stage reads its slices there and checks them every second and a half. A layout
     that Mapper has not split shows its one slice across its screens. Mapper routing to a single layer is not followed. */
  let mapperCache = new Map(), mapperSig = '', mapperCheckedAt = 0, mapperState = { hosted: false, open: false };
  const wallMapping = wall => wall.place.mapping || (wall.place.unifiedMedia === false ? 'each' : 'mapper');
  /* A Grid Tool layout left on the Screens menu while that menu shows its test card plays automatically, like a real
     wall: the Grid Tool's pixel map while the Show is dark, and the Show (as Mapper slices it) as soon as anything plays
     in it, a video, an image or any other content. */
  let autoShowLit = false;
  const wallAuto = wall => !wall.place.source && !screenDefault() && (!media || media.mode === 'test');
  function wallSource(wall) {
    if (!wallAuto(wall)) return wall.place.source || screenDefault();
    feedsWanted.add('show');
    return autoShowLit ? 'show' : 'grid';
  }
  function autoTick() {
    const lit = !!(media && media.feedStatus && media.feedStatus('show').lit);
    if (lit !== autoShowLit) { autoShowLit = lit; staticDirty = true; }
  }
  function wallShowsComposition(wall) {
    const src = wallSource(wall);
    return src === 'show' || src === 'preview' || (!src && !!media && (media.mode === 'show' || media.mode === 'preview'));
  }
  const sliceIdOf = (wall, card) => String(card.mapperSliceId || `${wall.gridId}::screen:${card.id}`);
  function readMapperSlices() {
    let hosted = false;
    try {
      const host = hostWindow(), hub = host && host.OpenLiveWorkspaceHost; hosted = !!hub;
      const frame = hub && typeof hub.getFrame === 'function' ? hub.getFrame('map') : null, win = frame && frame.contentWindow;
      const SC = win && win.OpenLiveScreens, setup = SC && typeof SC.setup === 'function' ? SC.setup() : null;
      if (!setup || typeof setup.screens !== 'function') return { hosted, slices: null };
      const comp = typeof setup.compositionSize === 'function' ? setup.compositionSize() : null, cw = num(comp && comp.width, 1920) || 1920, ch = num(comp && comp.height, 1080) || 1080;
      const slices = new Map();
      setup.screens().forEach(screen => (!screen ? [] : typeof screen.slices === 'function' ? screen.slices() : Array.isArray(screen.slices) ? screen.slices : Array.isArray(screen.layers) ? screen.layers : []).forEach(slice => {
        const v = slice && slice.inputRect && Array.isArray(slice.inputRect.vertices) ? slice.inputRect.vertices : null;
        if (!v || v.length < 3) return;
        const xs = v.map(p => num(p.x, 0)), ys = v.map(p => num(p.y, 0)), unit = Math.max(...xs, ...ys) <= 1.001;
        const W = unit ? 1 : cw, Hh = unit ? 1 : ch;
        slices.set(String(slice.uniqueId), [Math.min(...xs) / W, 1 - Math.max(...ys) / Hh, Math.max(...xs) / W, 1 - Math.min(...ys) / Hh]);
      }));
      return { hosted, slices, comp: [cw, ch] };
    } catch (_) { return { hosted, slices: null }; }
  }
  function mapperTick(now) {
    if (now - mapperCheckedAt < 1500) return;
    mapperCheckedAt = now;
    const walls = gridWalls().filter(w => wallMapping(w) === 'mapper');
    if (!walls.length) { if (mapperCache.size || mapperSig) { mapperCache = new Map(); mapperSig = ''; } return; }
    const read = readMapperSlices(), ids = new Set();
    mapperState = { hosted: read.hosted, open: !!read.slices };
    if (read.comp && read.comp[0] > 0 && read.comp[1] > 0) mapperComp = read.comp;
    walls.forEach(w => { ids.add(String(w.gridId)); w.cards.forEach(card => ids.add(sliceIdOf(w, card))); });
    const next = new Map();
    if (read.slices) read.slices.forEach((value, key) => { if (ids.has(key)) next.set(key, value); });
    const sig = `${read.hosted ? 'h' : ''}${read.slices ? 'o' : ''}${JSON.stringify([...next])}`;
    if (sig === mapperSig) return;
    mapperSig = sig; mapperCache = next; staticDirty = true;
    const selected = [...view.selection][0], panel = byId('stageInspector');
    if (selected && selected.startsWith('wall:') && panel && !panel.contains(document.activeElement)) renderInspector();
  }
  function mapperUvFor(wall, card) {
    const own = mapperCache.get(sliceIdOf(wall, card));
    if (own) return own;
    const whole = mapperCache.get(String(wall.gridId)), o = card.output || {};
    if (!whole || !(+o.widthPx > 0)) return null;
    const record = gridRecords[wall.gridId] || {}, cards = wall.cards;
    const W = num(record.outputWidthPx, 0) || Math.max(1, ...cards.map(c => (+(c.output && c.output.xPx) || 0) + (+(c.output && c.output.widthPx) || 0)));
    const H = num(record.outputHeightPx, 0) || Math.max(1, ...cards.map(c => (+(c.output && c.output.yPx) || 0) + (+(c.output && c.output.heightPx) || 0)));
    const du = whole[2] - whole[0], dv = whole[3] - whole[1], x = +o.xPx || 0, y = +o.yPx || 0;
    return [whole[0] + du * x / W, whole[3] - dv * (y + +o.heightPx) / H, whole[0] + du * (x + +o.widthPx) / W, whole[3] - dv * y / H];
  }
  /* Grid Tool pictures: the layout's own pixel map, in picture slot 5. */
  let gridAtlasRects = new Map(), gridPictureSize = new Map(), gridCheckedAt = 0;
  function gridPictures() {
    const walls = gridWalls().filter(w => !w.attached && !w.place.hidden && wallSource(w) === 'grid');
    if (!walls.length) return [];
    let shared = null;
    try { shared = Hub && typeof Hub.get === 'function' ? Hub.get('gridWall', null) : null; } catch (_) { shared = null; }
    return walls.map(w => {
      const record = gridRecords[w.gridId] || {}, published = shared && shared.layouts && shared.layouts[w.gridId], cards = w.cards;
      const width = num(published && published.width, 0) || num(record.outputWidthPx, 0) || Math.max(1, ...cards.map(c => (+(c.output && c.output.xPx) || 0) + (+(c.output && c.output.widthPx) || 0)));
      const height = num(published && published.height, 0) || num(record.outputHeightPx, 0) || Math.max(1, ...cards.map(c => (+(c.output && c.output.yPx) || 0) + (+(c.output && c.output.heightPx) || 0)));
      return { id: w.gridId, key: JSON.stringify(cards.map(c => [c.id, c.name, c.cols, c.rows, c.output && [c.output.xPx, c.output.yPx, c.output.widthPx, c.output.heightPx]])).length + ':' + String(record.send && record.send.version || 0),
        width, height, svg: published && typeof published.svg === 'string' ? published.svg : '', svgKey: published ? String(published.at || published.version || '') : '', cards };
    });
  }
  function gridTick(now) {
    if (!staticDirty && now - gridCheckedAt < 700) return;
    gridCheckedAt = now;
    if (!media || !media.gridAtlas) return;
    const pictures = gridPictures(), result = media.gridAtlas(renderer, pictures);
    if (result.changed) { gridAtlasRects = result.rects; gridPictureSize = new Map(pictures.map(p => [p.id, { width: p.width, height: p.height }])); staticDirty = true; }
  }
  /* Display pictures: which displays show their own picture or a holding slide, and their place in the atlases. */
  const wallDisplay = wall => wall.attached ? `${wall.attached}:source` : `wall:${wall.gridId}`;
  const mapperFound = wall => wall.cards.some(card => mapperCache.has(sliceIdOf(wall, card))) || mapperCache.has(String(wall.gridId));
  const contentPx = aspect => aspect >= 1 ? [Math.min(7680, Math.round(1080 * aspect)), 1080] : [1080, Math.min(7680, Math.round(1080 / aspect))];
  const hexOf = rgb => '#' + rgb.map(v => Math.round(clamp(v, 0, 1) * 255).toString(16).padStart(2, '0')).join('');
  const groupDigits = n => Math.round(n).toLocaleString('en-GB');
  function displayEntries() {
    const out = [];
    layout.items.forEach(item => (DISPLAY_FIELDS[item.type] || []).forEach(field => {
      const value = sourceOf(item, field) || screenDefault();
      if (ownSource(value) && !(item.type === 'booth' && item.ledFront === false)) out.push(displayEntry({ id: `${item.id}:${field}`, item, field }, value));
    }));
    gridWalls().forEach(wall => { const value = wall.place.source || screenDefault(); if (!wall.attached && !wall.place.hidden && ownSource(value)) out.push(displayEntry({ id: `wall:${wall.gridId}`, wall }, value)); });
    return out;
  }
  /* One display's atlas entry: its proportions, its name and, for a holding slide, the parts drawn in the Grid Tool look
     (one for a display; one per Grid Tool screen, at its own pixels, for a layout). */
  function displayEntry(target, value) {
    const art = value === 'art', pic = art ? { key: ART_KEY, name: ART_CHOICE[1] } : pictureOf(target) || {}, kind = value === 'file' || art ? 'file' : 'hold', fill = String(value).slice(5);
    const wall = target.wall || (target.item && target.item.type === 'booth' ? (boothScreenFit(target.item) || {}).wall : null);
    if (wall) {
      const record = gridRecords[wall.gridId] || {}, cards = wall.cards, spanX = Math.max(1, wall.maxX - wall.minX), spanY = Math.max(1, wall.maxY - wall.minY);
      const hasPx = cards.some(c => +(c.output && c.output.widthPx) > 0);
      const W = hasPx ? num(record.outputWidthPx, 0) || Math.max(1, ...cards.map(c => (+(c.output && c.output.xPx) || 0) + (+(c.output && c.output.widthPx) || 0))) : Math.round(spanX);
      const H = hasPx ? num(record.outputHeightPx, 0) || Math.max(1, ...cards.map(c => (+(c.output && c.output.yPx) || 0) + (+(c.output && c.output.heightPx) || 0))) : Math.round(spanY);
      const first = cards[0] && cards[0].physical, mode = wallMapping(wall);
      const fileAspect = mode === 'mapper' && mapperFound(wall) ? mapperComp[0] / mapperComp[1] : mode === 'each' && first ? Math.max(1, +first.widthMm) / Math.max(1, +first.heightMm) : spanX / spanY;
      const parts = cards.map((card, i) => {
        const o = card.output || {}, p = card.physical || {}, cab = card.cabinet || {};
        const box = hasPx ? { x: +o.xPx || 0, y: +o.yPx || 0, w: +o.widthPx || 0, h: +o.heightPx || 0 } : { x: (+p.xMm || 0) - wall.minX, y: wall.maxY - ((+p.yMm || 0) + (+p.heightMm || 0)), w: +p.widthMm || 0, h: +p.heightMm || 0 };
        return Object.assign(box, { key: `${wall.gridId}:${card.id || i}`, name: String(card.name || `Screen ${i + 1}`), label: String(wall.name || 'LED screen'), color: hexRgb(card.color) ? String(card.color).toLowerCase() : '',
          cols: Math.round(+card.cols || 0), rows: Math.round(+card.rows || 0), cabinet: { widthMm: +cab.widthMm || 0, heightMm: +cab.heightMm || 0, pixelsW: +cab.pixelsW || 0, pixelsH: +cab.pixelsH || 0 },
          cabinetRects: hasPx && Array.isArray(card.cabinetRects) ? card.cabinetRects : null });
      });
      return { id: target.id, kind, key: pic.key || '', name: pic.name || wall.name, aspect: kind === 'file' ? fileAspect : W / H, hold: kind === 'hold' ? { fill, w: W, h: H, parts } : null,
        who: cards.length > 1 ? 'each screen' : `“${parts[0] ? parts[0].name : wall.name}”`, size: hasPx ? `The layout’s pixel map from the Grid Tool, ${groupDigits(W)} × ${groupDigits(H)} px` : `Drawn from the layout’s screens in millimetres; send it from the Grid Tool for its pixels` };
    }
    const item = target.item, stand = STAND_SPECS[item.type];
    let mw, mh, label, cabW = 0.25, cabH = 0.25;
    if (stand) {
      const front = target.field === 'frontSource', inches = front ? stand.front : stand.top;
      const [long, short] = standDisplay(inches, front ? 0.5625 : item.type === 'digital-plinth' ? 0.586 : 0.5625);
      mw = front ? short : long; mh = front ? long : short; label = `${inches}″ ${front ? 'front' : stand.who} display`;
    } else if (item.type === 'booth') { mw = Math.max(0.1, item.w - 0.06); mh = Math.max(0.1, item.h - 0.17); label = `LED front ${mw.toFixed(2)} × ${mh.toFixed(2)} m`; }
    else { mw = item.w; mh = item.h; cabW = clamp(item.cabinetW || 0.5, 0.1, 2); cabH = clamp(item.cabinetH || 0.5, 0.1, 2); label = `LED screen ${mw.toFixed(2)} × ${mh.toFixed(2)} m`; }
    const aspect = Math.max(0.05, mw / Math.max(0.01, mh)), [W, H] = contentPx(aspect);
    const colour = hexRgb(item.color) ? String(item.color).toLowerCase() : hexOf(theme ? theme.accent : [0.3, 0.5, 1]);
    const part = { key: target.id, name: String(item.name || 'Display'), label, color: colour, x: 0, y: 0, w: W, h: H, lcd: !!stand,
      cols: Math.max(1, Math.round(mw / cabW)), rows: Math.max(1, Math.round(mh / cabH)), cabinet: { widthMm: Math.round(cabW * 1000), heightMm: Math.round(cabH * 1000), pixelsW: 0, pixelsH: 0 } };
    return { id: target.id, kind, key: pic.key || '', name: pic.name || item.name, aspect, hold: kind === 'hold' ? { fill, w: W, h: H, parts: [part] } : null,
      who: `“${part.name}” (${label})`, size: `Drawn ${groupDigits(W)} × ${groupDigits(H)} px, 1080 px on its short side; the panel’s own resolution is not on record` };
  }
  function displayTick(now) {
    if (!media || !media.displayAtlas || !renderer) return;
    if (staticDirty || now - displayCheckedAt >= 700) {
      displayCheckedAt = now;
      const entries = displayEntries();
      if (media.builtinPicture && entries.some(e => e.key === ART_KEY)) media.builtinPicture(ART_KEY, ART_URL, ART_CHOICE[1]);
      const result = media.displayAtlas(renderer, entries);
      displayPlaying = result.playing; displayStates = result.states;
      displayPx = new Map(entries.filter(e => e.hold).map(e => [e.id, [e.hold.w, e.hold.h]]));
      const sig = JSON.stringify([[...result.rects], [...result.slots], result.states, [...displayPx]]);
      if (result.changed || sig !== displaySig) { displaySig = sig; displayRects = result.rects; displaySlots = result.slots; staticDirty = true; }
    }
    if (displayPlaying && media.displayFrame) media.displayFrame(renderer, now);
  }
  /* A Grid layout showing its own picture: a holding slide is the layout's pixel map, each screen takes its part by its
     output pixels; a picture or video is treated as the Show, so each screen takes its Mapper slice of it (or its place
     across the layout, or the whole picture, as Picture on these screens says). */
  function ownWallUv(wall, card, physical) {
    const id = wallDisplay(wall), cell = displayRects.get(id);
    if (!cell) return [0, 0, 1, 1];
    const o = card.output || {}, size = displayPx.get(id);
    if (wallSource(wall) !== 'file') {
      if (!size || !(+o.widthPx > 0)) return subUv(cell, physical);
      const x = +o.xPx || 0, y = +o.yPx || 0;
      return subUv(cell, [x / size[0], 1 - (y + +o.heightPx) / size[1], (x + +o.widthPx) / size[0], 1 - y / size[1]]);
    }
    const mode = wallMapping(wall);
    if (mode === 'each') return cell;
    return subUv(cell, (mode === 'mapper' && mapperUvFor(wall, card)) || physical);
  }
  /* The picture spread across the layout by where each screen physically sits. */
  function physicalUv(wall, card, unified) {
    const p = card.physical, spanX = Math.max(1, wall.maxX - wall.minX), spanY = Math.max(1, wall.maxY - wall.minY);
    return unified ? [(+p.xMm - wall.minX) / spanX, (wall.maxY - (+p.yMm + +p.heightMm)) / spanY, (+p.xMm + +p.widthMm - wall.minX) / spanX, (wall.maxY - +p.yMm) / spanY] : [0, 0, 1, 1];
  }
  function wallCardUv(wall, card, physical) {
    if (ownSource(wallSource(wall))) return ownWallUv(wall, card, physical);
    if (wallSource(wall) === 'grid') {
      const cell = gridAtlasRects.get(wall.gridId), size = gridPictureSize.get(wall.gridId), o = card.output || {};
      if (!cell) return [0, 0, 1, 1];
      if (!size || !(+o.widthPx > 0)) return cell;
      const du = cell[2] - cell[0], dv = cell[3] - cell[1], x = +o.xPx || 0, y = +o.yPx || 0;
      return [cell[0] + du * x / size.width, cell[3] - dv * (y + +o.heightPx) / size.height, cell[0] + du * (x + +o.widthPx) / size.width, cell[3] - dv * y / size.height];
    }
    const mode = wallMapping(wall);
    if (mode === 'each') return [0, 0, 1, 1];
    if (mode === 'mapper' && wallShowsComposition(wall)) { const mapped = mapperUvFor(wall, card); if (mapped) return mapped; }
    return physical;
  }
  /* The panel line under the picture menu: says plainly what the screens are showing and why. */
  function mappingNote(wall) {
    return (wallAuto(wall) ? `<p class="stage-meta" data-auto-note>${safe(autoShowLit ? 'Automatic: the Show is playing, so these screens show it as Mapper slices it. When the Show goes dark they show the Grid Tool pixel map again.' : 'Automatic: the Grid Tool pixel map while the Show is dark; the Show, as Mapper slices it, as soon as anything plays in it.')}</p>` : '') + mappingNoteFor(wall);
  }
  function mappingNoteFor(wall) {
    const src = wallSource(wall), line = text => `<p class="stage-meta" data-mapping-note>${safe(text)}</p>`;
    if (src === 'file') return line(wallMapping(wall) === 'each' ? 'Each screen shows your whole picture.' : wallMapping(wall) === 'mapper' ? (mapperFound(wall) ? 'Your picture is treated as the Show: each screen shows the part of it that its Mapper slice takes, as the real screens would.' : 'Your picture is spread across the screens by where they stand. Tick Mapper in the Grid Tool’s Send list to slice it as Mapper does.') : 'Your picture is spread across the screens by where they stand.');
    if (ownSource(src)) return line(`Holding slide: ${holdName(src)}, drawn over the layout’s pixel map; each screen shows its own part with the DVI seal naming it.`);
    if (src === 'grid') return line(gridPictureSize.has(wall.gridId) ? (media && media.gridAtlasReport && media.gridAtlasReport().published.includes(wall.gridId) ? 'Showing the Grid Tool’s own pixel map of this layout.' : 'Showing the layout’s pixel map, drawn from its screens and cabinets. The Grid Tool hands over its own picture when the layout is sent (press Send in the Grid Tool).') : 'Preparing the pixel map.');
    if (wallMapping(wall) !== 'mapper') return '';
    if (!wallShowsComposition(wall)) return line('Mapper slices apply to the Show and its preview; this content is shown across the screens.');
    if (!mapperState.hosted) return line('Open the Stage inside SHOWAVE to follow Mapper. Showing one picture across the screens.');
    if (!mapperState.open) return `${line('Mapper is not open yet, so the Show is shown across the screens.')}<div class="stage-actions"><button type="button" data-act="mapper-open">Start Mapper in the background</button></div>`;
    const found = wall.cards.filter(card => mapperCache.has(sliceIdOf(wall, card))).length;
    if (found) return line(`Mapper: ${found} of ${wall.cards.length} screen${wall.cards.length === 1 ? '' : 's'} found; each shows its own slice of the Show, as the real screen does.${found < wall.cards.length ? ' The others are not split in Mapper.' : ''}`);
    if (mapperCache.has(String(wall.gridId))) return line('Mapper shows this layout as one slice; its screens share that slice of the Show.');
    return line('This layout is not in Mapper yet: tick Mapper in the Grid Tool’s Send list. Showing one picture across the screens.');
  }
  /* Blank panels on the 3D Stage (2026-11-26). The user, after sending a Grid Tool screen with panels left out: "If we
     have blacked out the panel, it shows that we don't have any panel there ... the stage still has all the panels
     visible". A Grid screen's card.blanks lists the cabinet positions with no panel, counted from its top left, from 0;
     the screen keeps its size and place. Only the cabinets that are there are built: their LED face (with the seams),
     the frame behind it and the box that is picked and outlined, in pieces of neighbouring cabinets. Each piece shows
     its own part of the content (Picture, Show, holding slides alike), so nothing is squashed and the stage shows
     through a gap. A screen with every panel is built as before. */
  function wallBlankSet(card) { // the blank positions of a card ('column,row'), or null when it has none
    const cols = Math.round(num(card && card.cols, 0)), rows = Math.round(num(card && card.rows, 0)), out = new Set();
    if (!(cols > 0 && rows > 0) || !Array.isArray(card.blanks)) return null;
    card.blanks.forEach(b => { const c = Number(b && b.column), r = Number(b && b.row); if (Number.isInteger(c) && Number.isInteger(r) && c >= 0 && r >= 0 && c < cols && r < rows) out.add(c + ',' + r); });
    return out.size && out.size < cols * rows ? out : null;
  }
  /* The pieces of a w x h surface (centred on 0, 0; z up) that hold panels: x, z their centre, w, h their size, f their
     part of the surface [left, bottom, right, top] as fractions, pad the frame round them [left, right, bottom, top]
     (the frame's 2 cm lip on the screen's outer edges, half a cabinet gap inside). A whole column (curved screens) is one
     surface of its own: then only its runs of rows are cut. */
  function wallPieces(card, w, h, blanks, column, shaped) {
    const cols = Math.round(num(card.cols, 0)), rows = Math.round(num(card.rows, 0)), g = Math.max(0, num(card.gapMm, 0)) / 1000, lip = 0.02, pieces = [];
    const across = column == null ? cols : 1, px = (w + (across > 1 ? g : 0)) / across, py = (h + g) / rows;
    const piece = (c0, c1, r0, r1) => {
      const left = column == null ? c0 * px : 0, right = column == null ? c1 * px - g : w, top = r0 * py, bottom = r1 * py - g;
      const edgeL = column == null ? c0 === 0 : true, edgeR = column == null ? c1 === cols : true;
      pieces.push({ x: (left + right) / 2 - w / 2, z: h / 2 - (top + bottom) / 2, w: right - left, h: bottom - top,
        f: [left / w, (h - bottom) / h, right / w, (h - top) / h], pad: [edgeL ? lip : g / 2, edgeR ? lip : g / 2, r1 === rows ? lip : g / 2, r0 === 0 ? lip : g / 2] });
    };
    if (column != null) { // one column: its runs of rows
      let r0 = -1;
      for (let r = 0; r <= rows; r++) { const on = r < rows && !blanks.has(column + ',' + r) && !(shaped && shaped.has(column + ',' + r)); if (on && r0 < 0) r0 = r; if (!on && r0 >= 0) { piece(column, column + 1, r0, r); r0 = -1; } }
      wallShapedPieces(pieces, piece, shaped, column);
      return pieces;
    }
    let open = []; // runs of columns, grown downwards while the next row has the very same run
    for (let r = 0; r <= rows; r++) {
      const runs = [];
      if (r < rows) { let c0 = -1; for (let c = 0; c <= cols; c++) { const on = c < cols && !blanks.has(c + ',' + r) && !(shaped && shaped.has(c + ',' + r)); if (on && c0 < 0) c0 = c; if (!on && c0 >= 0) { runs.push([c0, c]); c0 = -1; } } }
      const next = [];
      for (const run of runs) { const same = open.find(o => o.c0 === run[0] && o.c1 === run[1]); if (same) { same.r1 = r + 1; next.push(same); } else next.push({ c0: run[0], c1: run[1], r0: r, r1: r + 1 }); }
      for (const o of open) if (!next.includes(o)) piece(o.c0, o.c1, o.r0, o.r1);
      open = next;
    }
    wallShapedPieces(pieces, piece, shaped, null);
    return pieces;
  }
  /* Creative builds fold on the 3D Stage (2026-11-30; the Grid Tool's Curved wall, 90° corner and Cube, polish step 3 of
     .showave-launcher\creative-polish-board-20261130). A card with fold3d {build, kind, order, foldDeg, bendDeg, anchor, top}
     is one face of a build; each face stays an ordinary Grid Tool screen, laid flat there as a net. The faces of a build (in
     one wall) make a chain in their order: at each face's left edge the chain turns by its foldDeg, between its cabinet
     columns by its bendDeg. + turns left as the chain runs left to right: a corner stands out towards the audience and the
     LED faces look outwards; − folds in, as an inside corner or a curve round the audience. The anchor face (else the
     first) stays in the wall's plane where the Grid Tool has it, and the rest go back from it. A lone curve stands as the
     flat card would: its chord on the wall's line, centred on the card. A top face lies on the box, face up, hinged on the
     anchor's top edge. drawnFolds: what each wall's faces were last drawn as, for support and tests (ShowaveStage.foldsDrawn). */
  const drawnFolds = new Map();
  function wallFoldChains(wall) {
    let builds = null;
    wall.cards.forEach(card => {
      const f = card && card.fold3d; if (!f || typeof f !== 'object' || !f.build) return;
      builds = builds || new Map(); const key = String(f.build); if (!builds.has(key)) builds.set(key, []); builds.get(key).push(card);
    });
    if (!builds) return null;
    const out = new Map(), midX = (wall.minX + wall.maxX) / 2, turnOf = v => rad(clamp(num(v, 0), -180, 180));
    builds.forEach(cards => {
      const sides = cards.filter(c => !c.fold3d.top).sort((a, b) => num(a.fold3d.order, 0) - num(b.fold3d.order, 0));
      if (!sides.length) return;
      const pts = [[0, 0]], cols = [], starts = new Map(); let x = 0, y = 0, heading = 0;
      sides.forEach((card, i) => {
        const n = Math.max(1, Math.round(num(card.cols, 0)) || 1), cw = num(card.physical.widthMm, 0) / 1000 / n;
        if (i > 0) heading += turnOf(card.fold3d.foldDeg);
        starts.set(card.id, { x, y, heading });
        for (let c = 0; c < n; c++) {
          if (c > 0) heading += turnOf(card.fold3d.bendDeg);
          const x1 = x + Math.cos(heading) * cw, y1 = y + Math.sin(heading) * cw;
          cols.push({ card, c, n, cw, x: (x + x1) / 2, y: (y + y1) / 2, angle: heading }); x = x1; y = y1; pts.push([x, y]);
        }
      });
      const anchor = sides.find(c => c.fold3d.anchor) || sides[0], a = starts.get(anchor.id);
      const left = (+anchor.physical.xMm - midX) / 1000, aw = num(anchor.physical.widthMm, 0) / 1000;
      let turn = -a.heading, ox = a.x, oy = a.y, dx = left;
      if (sides.length === 1 && anchor.fold3d.kind === 'curve') { // a lone curve: its chord on the wall's line, centred on the card
        turn = Math.hypot(x, y) > 0.001 ? -Math.atan2(y, x) : 0; ox = 0; oy = 0;
        const c = Math.cos(turn), s = Math.sin(turn), xs = pts.map(p => p[0] * c - p[1] * s);
        dx = left + aw / 2 - (Math.min(...xs) + Math.max(...xs)) / 2;
      }
      const c = Math.cos(turn), s = Math.sin(turn);
      cols.forEach(col => { const px = col.x - ox, py = col.y - oy; col.x = px * c - py * s + dx; col.y = px * s + py * c; col.angle += turn; });
      sides.forEach(card => out.set(card.id, { cols: cols.filter(col => col.card === card) }));
      cards.filter(card => card.fold3d.top).forEach(card => out.set(card.id, { top: true, x: left + aw / 2, y: 0, angle: 0, under: anchor }));
    });
    return out.size ? out : null;
  }
  function buildWall(wall, solids, screens, picks, lights) {
    if (wall.place.hidden || kindHidden('screens') || (wall.attached && itemById(wall.attached) && !itemShown(itemById(wall.attached)))) return;
    const base = mat(); M.translate(base, wall.place.x, wall.place.y, wall.place.z); M.rotateZ(base, rad(wall.place.rotationDeg || 0)); gsLeanRoll(base, wall); // Lean and Roll (2026-11-28)
    const midX = (wall.minX + wall.maxX) / 2;
    const spanX = Math.max(1, wall.maxX - wall.minX), spanY = Math.max(1, wall.maxY - wall.minY);
    const unified = wall.place.unifiedMedia !== false;
    const wallFrame = wall.place.curve && Array.isArray(wall.place.curve.sections) && wall.place.curve.sections.length ? curveFrameFor(`wall:${wall.gridId}`) : null;
    const wallCurve = wallFrame ? curveLayout(fitSections(wallFrame.curve.sections, wallFrame.cols), wallFrame.cols, wallFrame.colW) : null;
    let top = 0, gaps = false; const solid = []; const folds = wallFoldChains(wall), foldLog = []; if (folds) gaps = true; // gaps: some card has blank panels; solid: the boxes that hold panels, picked and outlined then
    wall.cards.forEach(card => {
      const blanks = wallBlankSet(card), shaped = wallShapeMap(card); if (blanks || shaped) gaps = true;
      const p = card.physical, w = p.widthMm / 1000, h = p.heightMm / 1000;
      const cx = (+p.xMm + w * 500 - midX) / 1000, cz = (wall.maxY - (+p.yMm + h * 500)) / 1000 - h / 2;
      top = Math.max(top, cz + h);
      const colour = card.color ? cssColour(card.color, theme ? theme.accent : [0.3, 0.5, 1]) : theme ? theme.accent : [0.3, 0.5, 1];
      const cardBase = new Float32Array(base); M.translate(cardBase, cx, 0, cz);
      const cab = card.cabinet || {};
      const uv = wallCardUv(wall, card, physicalUv(wall, card, unified));
      const fold = folds && folds.get(card.id), dir = m => { const o = M.transformPoint(m, [0, 0, 0]), t = M.transformPoint(m, [0, -1, 0]); return [t[0] - o[0], t[1] - o[1], t[2] - o[2]].map(v => +v.toFixed(3)); };
      if (fold && fold.top) { // a top face (Creative builds, 2026-11-30): hinged on its anchor's top edge, lying back over the box, face up
        const u = fold.under.physical, uh = num(u.heightMm, 0) / 1000, uz = (wall.maxY - (+u.yMm + uh * 500)) / 1000 - uh / 2 + uh;
        const tb = new Float32Array(base); M.translate(tb, fold.x, fold.y, uz); M.rotateZ(tb, fold.angle); M.rotateX(tb, -Math.PI / 2);
        const pieces = blanks || shaped ? wallPieces(card, w, h, blanks || new Set(), undefined, shaped) : null;
        const cm = new Float32Array(tb); M.translate(cm, 0, 0, h / 2);
        (pieces || [{ x: 0, z: 0, w, h }]).forEach(piece => solid.push({ m: cm, x: piece.x, z: piece.z, w: piece.w, h: piece.h }));
        foldLog.push({ id: card.id, name: card.name, top: true, centre: M.transformPoint(cm, [0, 0, 0]).map(v => +v.toFixed(3)), facing: dir(tb), w: +w.toFixed(3), h: +h.toFixed(3) });
        addScreenSurface(tb, { w, h, shape: 'rect', flushEdges: true, source: wallSource(wall), display: wallDisplay(wall), tiltDeg: 0, curveDeg: 0, cabinetW: num(cab.widthMm, 500) / 1000, cabinetH: num(cab.heightMm, 500) / 1000, parts: pieces }, screens, solids, lights, colour, uv);
      } else if (fold) { // a face of a 3D build (Creative builds, 2026-11-30): its cabinet columns along the build's chain
        const drawn = [];
        fold.cols.forEach(col => {
          const c = col.c, n = col.n, cw = col.cw;
          const colBase = new Float32Array(base); M.translate(colBase, col.x, col.y, cz); M.rotateZ(colBase, col.angle);
          const cu = [uv[0] + (uv[2] - uv[0]) * (c / n), uv[1], uv[0] + (uv[2] - uv[0]) * ((c + 1) / n), uv[3]];
          const pieces = (blanks || shaped) && n === Math.round(num(card.cols, 0)) ? wallPieces(card, cw, h, blanks || new Set(), c, shaped) : null; // blank and shaped panels: this column's
          const cm = new Float32Array(colBase); M.translate(cm, 0, 0, h / 2);
          (pieces || [{ x: 0, z: 0, w: cw, h }]).forEach(piece => solid.push({ m: cm, x: piece.x, z: piece.z, w: piece.w, h: piece.h }));
          drawn.push({ at: M.transformPoint(cm, [0, 0, 0]).map(v => +v.toFixed(3)), facing: dir(colBase), heading: +((((col.angle * 180 / Math.PI) % 360) + 540) % 360 - 180).toFixed(2) });
          if (pieces && !pieces.length) return;
          addScreenSurface(colBase, { w: cw, h, shape: 'rect', flushEdges: true, source: wallSource(wall), display: wallDisplay(wall), tiltDeg: 0, curveDeg: 0, cabinetW: cw, cabinetH: num(cab.heightMm, 500) / 1000, noSpill: c !== Math.floor(n / 2), parts: pieces }, screens, solids, lights, colour, cu);
        });
        foldLog.push({ id: card.id, name: card.name, cols: drawn });
      } else if (wallCurve) {
        const n = Math.max(1, Math.round(num(card.cols, 0)) || Math.round(w / Math.max(0.05, num(cab.widthMm, 500) / 1000))), cw = w / n;
        for (let c = 0; c < n; c++) {
          const at = curvePointAt(wallCurve, wallFrame.colW, (+p.xMm - wall.minX) / 1000 + (c + 0.5) * cw);
          const colBase = new Float32Array(base); M.translate(colBase, at.x, at.y, cz); M.rotateZ(colBase, at.angle);
          const cu = [uv[0] + (uv[2] - uv[0]) * (c / n), uv[1], uv[0] + (uv[2] - uv[0]) * ((c + 1) / n), uv[3]];
          const pieces = (blanks || shaped) && n === Math.round(num(card.cols, 0)) ? wallPieces(card, cw + 0.002, h, blanks || new Set(), c, shaped) : null; // blank panels: this column's runs of rows
          const cm = new Float32Array(colBase); M.translate(cm, 0, 0, h / 2);
          (pieces || [{ x: 0, z: 0, w: cw + 0.002, h }]).forEach(piece => solid.push({ m: cm, x: piece.x, z: piece.z, w: piece.w, h: piece.h }));
          if (pieces && !pieces.length) continue;
          addScreenSurface(colBase, { w: cw + 0.002, h, shape: 'rect', source: wallSource(wall), display: wallDisplay(wall), tiltDeg: 0, curveDeg: 0, cabinetW: cw, cabinetH: num(cab.heightMm, 500) / 1000, noSpill: c !== Math.floor(n / 2), parts: pieces }, screens, solids, lights, colour, cu);
        }
      } else {
        const pieces = blanks || shaped ? wallPieces(card, w, h, blanks || new Set(), undefined, shaped) : null; // blank panels: the runs of cabinets that are there
        const cm = new Float32Array(cardBase); M.translate(cm, 0, 0, h / 2); M.rotateY(cm, rad(num(p.rotationDeg, 0)));
        (pieces || [{ x: 0, z: 0, w, h }]).forEach(piece => solid.push({ m: cm, x: piece.x, z: piece.z, w: piece.w, h: piece.h }));
        addScreenSurface(cardBase, { w, h, shape: 'rect', source: wallSource(wall), display: wallDisplay(wall), tiltDeg: num(p.rotationDeg, 0), curveDeg: 0, cabinetW: num(cab.widthMm, 500) / 1000, cabinetH: num(cab.heightMm, 500) / 1000, parts: pieces }, screens, solids, lights, colour, uv);
      }
    });
    if (folds) drawnFolds.set(wall.gridId, foldLog); else drawnFolds.delete(wall.gridId);
    const width = (wall.maxX - wall.minX) / 1000;
    if (gaps) solid.forEach(s => pickBox(picks, s.m, s.x, 0, s.z, s.w, 0.3, s.h, wall.attached || `wall:${wall.gridId}`)); // a gap is not picked; the outline follows the panels
    else pickBox(picks, base, 0, 0, top / 2, width, 0.3, Math.max(top, 0.3), wall.attached || `wall:${wall.gridId}`);
  }

  function buildGrid(list) {
    const t = theme || { line: [0.3, 0.3, 0.33], accent: [0.3, 0.5, 1] }, extent = 30, out = [];
    const push = (x1, y1, x2, y2, c, a) => out.push(x1, y1, 0.004, c[0], c[1], c[2], a, x2, y2, 0.004, c[0], c[1], c[2], a);
    for (let i = -extent; i <= extent; i++) {
      const major = i % 5 === 0, a = i === 0 ? 0 : major ? 0.34 : 0.13;
      if (!a) continue;
      push(i, -extent, i, extent, t.line, a); push(-extent, i, extent, i, t.line, a);
    }
    /* The X line (left to right) is red and the Y line (downstage to upstage) is green, as in any 3D editor. */
    push(-extent, 0, extent, 0, AXIS.x, 0.6); push(0, -extent, 0, extent, AXIS.y, 0.6);
    /* A renderer that draws the floor grid itself is given the look instead of the lines: its grid has no edge,
       subdivides as you zoom and fades with distance. The lines above stay for a renderer that cannot. */
    if (renderer && renderer.floorGrid) {
      const lines = view.grid !== false, axes = view.axes !== false;
      list.floorGrid = !lines && !axes ? null : { line: view.shading === 'build' ? [0.27, 0.27, 0.27] : t.line, minor: lines ? 0.26 : 0, major: lines ? 0.55 : 0, axisX: AXIS.x, axisY: AXIS.y, axis: axes ? 0.9 : 0 };
      list.grid = new Float32Array(0);
    }
    else list.grid = new Float32Array(out);
  }

  /* ------------------------------------------------------------------ lights (dynamic per frame) */
  function mountOf(fixture) {
    const pref = layout.lights[fixture.id] || {};
    const mount = pref.mount === 'hang' || pref.mount === 'floor' ? pref.mount : fixture.position.z >= 2.2 ? 'hang' : 'floor';
    return { mount, yaw: num(pref.yawDeg, 0), aimPan: pref.aimPanDeg, aimTilt: pref.aimTiltDeg };
  }
  function staticAim(fixture, mount) {
    if (Number.isFinite(Number(mount.aimPan)) || Number.isFinite(Number(mount.aimTilt))) {
      const tilt = rad(num(mount.aimTilt, mount.mount === 'hang' ? -55 : 70)), pan = rad(num(mount.aimPan, 0));
      return [Math.sin(pan) * Math.cos(tilt), -Math.cos(pan) * Math.cos(tilt), Math.sin(tilt)];
    }
    const p = fixture.position;
    if (mount.mount === 'hang') { const t = [p.x * 0.7, Math.min(p.y, 2) - 2.2, 1.2]; const d = [t[0] - p.x, t[1] - p.y, t[2] - p.z]; const l = Math.hypot(...d) || 1; return d.map(v => v / l); }
    return [0, 0.26, 0.97];
  }
  function orient(m, dir) {
    const l = Math.hypot(dir[0], dir[1], dir[2]) || 1, d = [dir[0] / l, dir[1] / l, dir[2] / l];
    M.rotateZ(m, Math.atan2(d[1], d[0])); M.rotateY(m, Math.acos(clamp(d[2], -1, 1)));
    return m;
  }
  function lensFrame(m) { return [M.transformPoint(m, [0, 0, 0]), M.transformPoint(m, [0, 0, 1])]; }
  function beamLength(apex, dir) {
    if (dir[2] < -0.02) return clamp((apex[2] - 0.02) / -dir[2], 0.5, 40);
    return 24;
  }
  function laserAim(mount) {
    const tilt = rad(num(mount.aimTilt, mount.mount === 'hang' ? -8 : 6)), pan = rad(num(mount.aimPan, 0) + mount.yaw);
    return [Math.sin(pan) * Math.cos(tilt), -Math.cos(pan) * Math.cos(tilt), Math.sin(tilt)];
  }

  function buildDynamic(t, audio) {
    const solids = [], beams = [], glows = [], lights = [], overlay = [], particles = [];
    const liveMode = view.mode === 'live' && gsl5Live();
    const count = rig.fixtures.length;
    const lookName = activeLookName(t);
    const strobeGate = view.mode === 'preview' && lookName === 'strobe' ? ((t * 12 * view.speed) % 1 < 0.22 ? 1 : 0) : 1;
    const blinderAge = t - view.blinderReleaseAt;
    const blinderLevel = view.blinder ? 1 : blinderAge >= 0 && blinderAge < 0.55 ? Math.exp(-blinderAge * 6.5) : 0;
    let animated = (view.mode === 'preview' && !['full', 'blackout', 'colour', 'cue8'].includes(lookName)) || view.director || blinderLevel > 0.01 || view.autoOrbit || !!cameraTween;
    let haze = 0;
    const towards = (m, p, d) => { const a = M.transformPoint(m, p), b = M.transformPoint(m, [p[0] + d[0], p[1] + d[1], p[2] + d[2]]); return [a, [b[0] - a[0], b[1] - a[1], b[2] - a[2]]]; };
    /* Same lamp, wider beam, less light per square metre: a 40 degree wash no longer floods the deck like a 6 degree beam. */
    const beamFlux = deg => clamp(Math.pow(0.0787 / Math.tan(rad(clamp(deg, 2, 120) / 2)), 1.4), 0.08, 1.3);
    const fireLight = (pos, kind, output) => { if (kind === 0 || kind === 2) lights.push({ pos: [pos[0], pos[1], pos[2] + 0.8], dir: [0, 0, -1], cosOuter: -0.3, cosInner: 0.35, color: kind === 2 ? [1, 0.5, 0.16] : [1, 0.72, 0.38], intensity: output * (kind === 2 ? 9 : 4.5), falloff: 0.08, spec: 0.5 }); };

    drawnOptics.clear();
    rig.fixtures.forEach((fixture, index) => {
      if (kindHidden('lights') || lightHidden(fixture.id)) return;
      const model = modelFor(fixture);
      const place = pending.get(fixture.id) || fixture.position;
      const f = { id: fixture.id, position: place };
      const fam = familyOf(model.kind);
      const famOn = view.families[fam] !== false;
      let look = null, values = null, optics = { gobo: 0, goboRot: 0, prism: 0, prismRot: 0, frost: 0 };
      if (Preview && model.profile) {
        if (view.mode === 'preview') {
          const pv = previewValues(f, model, index, count, t, audio);
          values = pv && pv.values ? pv.values : pv;
          if (pv && pv.optics) optics = pv.optics;
        } else if (liveMode) {
          values = live.values[fixture.id];
        }
        if (values) { try { look = Preview.evaluateLook(model.profile, { values }); } catch (_) { look = null; } }
      }
      let gate = famOn ? strobeGate : 0;
      if (look && look.strobe && famOn) { animated = true; const rate = look.strobe.rate > 0 ? look.strobe.rate : 8; gate *= (t * rate) % 1 < 0.2 ? 1 : 0; }
      const mount = mountOf(fixture), hang = mount.mount === 'hang';
      const base = mat(); M.translate(base, place.x, place.y, place.z); M.rotateZ(base, rad(mount.yaw));
      if (hang) M.rotateX(base, Math.PI);
      const emitters = look && look.emitters || [];
      const a = model.attrs || {}, v = values || {};
      /* A colour wheel or preset slot takes its stated colour (only where real slot colours are known). */
      const slot = model.optics && OPTICS() ? OPTICS().colourFor(model.optics, v) : null;
      const colourOf = e => (slot ? OPTICS().applyColour(slot, e) : [e.r, e.g, e.b]);
      /* The angles the light's own optics give it now, for the whole light or one of its cells; null where ACME states
         none (the Stage's generic angles are kept). The lens or mode is the one kept for this light in the layout. */
      const coneOf = (cellName, cellId) => (model.optics && OPTICS() ? OPTICS().cone(model.optics, v, { lens: (layout.lights[fixture.id] || {}).lens, cellName, cellId }) : null);

      if (model.kind === 'sfx') {
        let out = a.output ? num(v[a.output], 0) : 0, enabled = a.enable ? num(v[a.enable], 0) > 0.5 : true;
        if (view.mode !== 'preview') { const shot = effectFire(model.fx, index, t, `light:${fixture.id}`); if (shot) { out = Math.max(out, shot.output); enabled = true; } }
        out = enabled ? clamp(out, 0, 1) : 0;
        if (model.fx === 'haze' || model.fx === 'fog') {
          box(solids, base, 0, 0, 0.16, 0.56, 0.32, 0.3, MAT.body, { spec: 0.3 }); cyl(solids, base, 0, -0.17, 0.18, 0.1, 0.06, MAT.yoke, { rx: Math.PI / 2 });
          if (out > 0.01) {
            haze += out * (model.fx === 'fog' ? 0.55 : 0.35);
            const [p, d] = towards(base, [0, -0.24, 0.18], [0, -1, 0.12]);
            particles.push({ pos: p, dir: d, kind: 1, output: out * 0.45, height: 1.4 + out * 2.2, count: 60 });
          }
        } else {
          const kind = { spark: 0, co2: 1, flame: 2 }[model.fx], top = model.fx === 'co2' ? 0.7 : 0.45;
          box(solids, base, 0, 0, 0.19, 0.36, 0.36, 0.38, MAT.body); cyl(solids, base, 0, 0, 0.38, 0.09, top - 0.38, MAT.yoke);
          if (out > 0.01) {
            const [p, d] = towards(base, [0, 0, top], [0, 0, 1]);
            const reach = model.fx === 'spark' ? 1 + 4 * (a.height ? clamp(num(v[a.height], 0.6), 0, 1) : 0.6) : model.fx === 'co2' ? 6 : 4;
            particles.push({ pos: p, dir: d, kind, output: out, height: reach, count: EFFECTS[model.fx].count });
            fireLight(p, kind, out);
          }
        }
        pickBox(lightPicks, base, 0, 0, 0.2, 0.56, 0.45, 0.45, `light:${fixture.id}`, 1);
      } else if (model.kind === 'laser') {
        const aim = laserAim(mount), can = mat(); M.translate(can, place.x, place.y, place.z); orient(can, aim);
        if (FX) mesh(solids, can, 'fx:laser', 0, 0, 0, MAT.body, { spec: 0.45 }); else box(solids, can, 0, 0, -0.14, 0.26, 0.16, 0.3, MAT.body);
        const clampBase = mat(); M.translate(clampBase, place.x, place.y, place.z); box(solids, clampBase, 0, 0, hang ? 0.14 : -0.14, 0.05, 0.05, 0.16, MAT.yoke);
        const e = emitters[0], enabled = a.enable ? num(v[a.enable], 0) > 0.5 : true;
        const level = e && enabled && famOn ? clamp(e.level, 0, 1) * gate : 0, colour = e ? colourOf(e) : [0, 0, 0];
        box(solids, can, 0, 0, 0.012, 0.07, 0.035, 0.004, [0.02, 0.02, 0.02], { emit: [colour[0], colour[1], colour[2], level * 3] });
        if (level > 0.003) {
          const pattern = a.pattern ? clamp(num(v[a.pattern], 0), 0, 1) : 0.3, scan = a.scan ? clamp(num(v[a.scan], 0), 0, 1) : 0;
          const px = a.x ? clamp(num(v[a.x], 0.5), 0, 1) : 0.5, py = a.y ? clamp(num(v[a.y], 0.5), 0, 1) : 0.5;
          const modeIdx = pattern > 0.72 ? 3 : pattern > 0.48 ? 2 : pattern > 0.24 ? 1 : 0; // 0 fan, 1 liquid sky, 2 tunnel, 3 wave curtain
          const n = 5 + Math.round(pattern * 11), spread = rad(18 + pattern * 48), yaw0 = Math.atan2(aim[1], aim[0]), el0 = Math.asin(clamp(aim[2], -1, 1));
          const sweep = (px - 0.5) * rad(60) + (scan > 0.02 ? Math.sin(t * (0.6 + scan * 5)) * rad(20) : 0);
          const lift = (py - 0.5) * rad(30) + (scan > 0.02 ? Math.cos(t * (0.45 + scan * 3.5)) * rad(3) : 0);
          if (scan > 0.02 || modeIdx > 0) animated = true;
          const apex = M.transformPoint(can, [0, 0, 0.02]);
          for (let i = 0; i < n; i++) {
            const frac = n > 1 ? i / (n - 1) - 0.5 : 0;
            let yaw = yaw0 + sweep + spread * frac, el = el0 + lift;
            if (modeIdx === 1) { yaw = yaw0 + spread * 1.15 * frac; el = el0 + Math.sin(t * 2.4 + frac * 6) * rad(4); }
            else if (modeIdx === 2) { const ca = i / n * Math.PI * 2 + t * 1.6; yaw = yaw0 + Math.cos(ca) * rad(16); el = el0 + Math.sin(ca) * rad(14); }
            else if (modeIdx === 3) { yaw = yaw0 + spread * frac; el = el0 + Math.sin(t * 3 + frac * 8) * rad(9); }
            const dir = [Math.cos(el) * Math.cos(yaw), Math.cos(el) * Math.sin(yaw), Math.sin(el)], length = Math.min(beamLength(apex, dir), 40);
            beams.push({ apex, dir, length, tanHalf: 0.005, color: colour, intensity: -level * 4.5, laser: true });
            if (dir[2] < -0.02) glows.push({ pos: [apex[0] + dir[0] * length, apex[1] + dir[1] * length, apex[2] + dir[2] * length + 0.02], size: 0.14, color: colour, intensity: level * 0.7 });
          }
          glows.push({ pos: apex, size: 0.18, color: colour, intensity: level });
        }
        pickBox(lightPicks, can, 0, 0, -0.14, 0.4, 0.3, 0.42, `light:${fixture.id}`, 1);
      } else if (model.kind === 'mover') {
        const beam = look && look.beam || { pan: 0.5, tilt: 0.5 };
        const pan = rad((num(beam.pan, 0.5) - 0.5) * model.panTravel), tilt = rad((num(beam.tilt, 0.5) - 0.5) * model.tiltTravel);
        const style = model.moverStyle === 'wash' ? 'wash' : model.moverStyle === 'beam' ? 'beam' : 'spot';
        /* A personality with a real 3D model (showave-fixture-models.js, 2026-11-26) is drawn as that model. Hung, its
           control panel faces the base's -y side as the generic head's tilt does, so the same values aim the same way. */
        const rigModel = FIXTURE_MODELS && renderer.defineModel && renderer.dynamicMeshes ? FIXTURE_MODELS.rigFor(model.profile) : null;
        let rigBeam = null;
        if (rigModel) {
          const frame = new Float32Array(base); if (hang) M.rotateZ(frame, Math.PI);
          const e0 = emitters[0], level0 = e0 ? clamp(e0.level, 0, 1) * gate : 0;
          rigBeam = FIXTURE_MODELS.place(solids, renderer, rigModel, frame, pan, tilt, { color: e0 ? colourOf(e0) : [0, 0, 0], level: level0 });
        } else if (FX) {
          mesh(solids, base, 'fx:mh-base', 0, 0, 0, MAT.body, { spec: 0.45 });
          box(solids, base, 0, -0.151, 0.066, 0.1, 0.004, 0.04, [0.02, 0.03, 0.05], { emit: [0.16, 0.4, 1, 0.3], spec: 0.8 }); // menu display
          if (hang) fxClamp(solids, base);
        } else {
          box(solids, base, 0, 0, 0.06, 0.38, 0.3, 0.12, MAT.body, { spec: 0.4 });
          if (hang) box(solids, base, 0, 0, -0.05, 0.12, 0.08, 0.1, MAT.yoke, { spec: 0.65 }); // truss clamp
        }
        const yoke = new Float32Array(base); M.rotateZ(yoke, pan);
        if (rigModel) { /* drawn above */ } else if (FX) {
          cyl(solids, yoke, 0, 0, 0.118, 0.17, 0.02, MAT.yoke, { spec: 0.5 });
          mesh(solids, yoke, 'fx:mh-yoke', 0, 0, 0, MAT.yoke, { spec: 0.5 });
          [-1, 1].forEach(s => cyl(solids, yoke, s * 0.175 - 0.026, 0, 0.33, 0.082, 0.052, MAT.yoke, { ry: Math.PI / 2, spec: 0.6 }));
        } else {
          box(solids, yoke, 0, 0, 0.135, 0.36, 0.1, 0.03, MAT.yoke);
          box(solids, yoke, -0.17, 0, 0.27, 0.035, 0.1, 0.28, MAT.yoke); box(solids, yoke, 0.17, 0, 0.27, 0.035, 0.1, 0.28, MAT.yoke);
        }
        const head = new Float32Array(yoke); M.translate(head, 0, 0, 0.33); M.rotateX(head, hang ? -tilt : tilt);
        const isWash = model.moverStyle === 'wash', isBeam = model.moverStyle === 'beam';
        const headDia = isWash ? 0.32 : 0.26, headLen = isBeam ? 0.37 : isWash ? 0.24 : 0.33;
        if (rigModel) { /* drawn above */ } else if (FX) mesh(solids, head, `fx:mh-head-${style}`, 0, 0, 0, MAT.body, { spec: 0.55 });
        else cyl(solids, head, 0, 0, -headLen * 0.45, headDia, headLen, MAT.body, { spec: 0.5 });
        const e = emitters[0], level = e ? clamp(e.level, 0, 1) * gate : 0, colour = e ? colourOf(e) : [0, 0, 0];
        const lensZ = FX ? FX.LENS_Z[style] : headLen * 0.55;
        if (rigModel) { /* the model's own lens */ } else if (FX) fxLens(solids, head, style, lensZ, colour, level);
        else cyl(solids, head, 0, 0, lensZ, headDia * 0.82, 0.014, [0.02, 0.02, 0.02], { emit: [colour[0], colour[1], colour[2], level * 2.4] });
        if (level > 0.003) {
          const lens = new Float32Array(head); M.translate(lens, 0, 0, lensZ + 0.015);
          const [apex, ahead] = rigBeam ? [rigBeam.apex, [rigBeam.apex[0] + rigBeam.dir[0], rigBeam.apex[1] + rigBeam.dir[1], rigBeam.apex[2] + rigBeam.dir[2]]] : lensFrame(lens), dir = [ahead[0] - apex[0], ahead[1] - apex[1], ahead[2] - apex[2]];
          /* ACME's stated angles where there are some (zoom range end to end, fixed beam, the chosen lens or mode): the
             iris narrows them and frost softens the edge (how far frost widens a beam is not stated, so it does not).
             Otherwise the generic angles as before. */
          const cone = coneOf('');
          let deg = cone && cone.beam != null ? cone.beam : model.beamDeg;
          if (!cone && model.hasZoom && look && look.beam && look.beam.zoom != null) deg = 6 + 36 * clamp(look.beam.zoom, 0, 1);
          const iris = look && look.beam && look.beam.iris != null ? 0.45 + 0.55 * clamp(look.beam.iris, 0, 1) : 1;
          deg *= iris;
          const frost = look && look.beam && look.beam.frost != null ? clamp(look.beam.frost, 0, 1) : optics.frost;
          if (!cone) deg *= 1 + frost * 0.8;
          const exact = cone ? OPTICS().shape(cone.beam != null ? deg : null, cone.field != null ? cone.field * iris : null, frost) : null;
          if (exact && cone.beam == null) deg = 2 * Math.atan(exact.tanHalf) * 180 / Math.PI;
          drawnOptics.set(fixture.id, { kind: 'mover', stated: !!cone, beam: deg, field: cone && cone.field != null ? cone.field * iris : null, option: cone ? cone.option : '', tanHalf: exact ? exact.tanHalf : Math.tan(rad(deg / 2)), soft: exact ? exact.soft : frost, slot: slot ? slot.slot : '', colour: colour.slice() });
          const goboVal = look && look.beam && look.beam.gobo != null ? look.beam.gobo : optics.gobo / 5;
          const gobo = optics.gobo > 0 ? optics.gobo : (goboVal > 0.08 ? 1 + Math.floor(goboVal * 4.99) % 5 : 0);
          const goboRot = optics.goboRot || ((look && look.beam && look.beam.goboRotation || 0) * Math.PI * 2);
          const prismVal = look && look.beam && look.beam.prism != null ? look.beam.prism : optics.prism;
          const facets = prismVal > 0.15 ? (prismVal > 0.6 ? 6 : 3) : 1;
          const prismRot = optics.prismRot || ((look && look.beam && look.beam.prismRotation || 0) * Math.PI * 2);

          glows.push({ pos: apex, size: 0.5, color: colour, intensity: level * 1.1 });
          if (facets > 1) {
            const dl = Math.hypot(dir[0], dir[1], dir[2]) || 1, nd = [dir[0] / dl, dir[1] / dl, dir[2] / dl];
            const ax = Math.abs(nd[2]) < 0.94 ? [0, 0, 1] : [1, 0, 0];
            let ux = nd[1] * ax[2] - nd[2] * ax[1], uy = nd[2] * ax[0] - nd[0] * ax[2], uz = nd[0] * ax[1] - nd[1] * ax[0];
            const ul = Math.hypot(ux, uy, uz) || 1; ux /= ul; uy /= ul; uz /= ul;
            const vx = nd[1] * uz - nd[2] * uy, vy = nd[2] * ux - nd[0] * uz, vz = nd[0] * uy - nd[1] * ux;
            const spread = rad(11);
            for (let fi = 0; fi < facets; fi++) {
              const pa = prismRot + fi / facets * Math.PI * 2, sp = Math.sin(spread), ca = Math.cos(pa), sa = Math.sin(pa);
              const fdir = [nd[0] + (ux * ca + vx * sa) * sp, nd[1] + (uy * ca + vy * sa) * sp, nd[2] + (uz * ca + vz * sa) * sp];
              beams.push({ apex, dir: fdir, length: beamLength(apex, fdir), tanHalf: Math.tan(rad(deg * 0.34)), color: colour, intensity: level * (1.25 / Math.sqrt(facets)), gobo, goboRot, frost });
              lights.push({ pos: apex, dir: fdir, cosOuter: Math.cos(rad(deg * 0.45)), cosInner: Math.cos(rad(deg * 0.2)), color: colour, intensity: level * (18 / facets) * beamFlux(deg), falloff: 0.012, gobo, goboRot, frost });
            }
          } else {
            /* With stated angles the cone crosses half at the beam angle and a tenth at the field angle. */
            const one = { apex, dir, length: beamLength(apex, dir), tanHalf: exact ? exact.tanHalf : Math.tan(rad(deg / 2)), color: colour, intensity: level * 1.25, gobo, goboRot, frost: exact ? exact.soft : frost };
            beams.push(one);
            /* A bar of heads (TORNADO, dvi-light-bodies-20261128): every other head's beam, alike, from its own lens. */
            if (rigBeam && rigBeam.beams) rigBeam.beams.forEach(h => {
              if (Math.hypot(h.apex[0] - apex[0], h.apex[1] - apex[1], h.apex[2] - apex[2]) < 1e-4) return;
              beams.push(Object.assign({}, one, { apex: h.apex, dir: h.dir, length: beamLength(h.apex, h.dir) }));
              glows.push({ pos: h.apex, size: 0.5, color: colour, intensity: level * 1.1 });
            });
            lights.push({ pos: apex, dir, cosOuter: exact && exact.cosOuter != null ? exact.cosOuter : Math.cos(rad(deg / 2 * 1.15)), cosInner: exact && exact.cosInner != null ? exact.cosInner : Math.cos(rad(deg / 2 * 0.55)), color: colour, intensity: level * 22 * beamFlux(deg), falloff: 0.012, gobo, goboRot, frost: exact ? exact.soft : frost });
          }
        }
        pickBox(lightPicks, base, 0, 0, 0.28, 0.5, 0.45, 0.62, `light:${fixture.id}`, 1);
      } else if (model.kind === 'bar' || model.kind === 'matrix') {
        const aim = staticAim({ position: place }, mount);
        const frame = mat(); M.translate(frame, place.x, place.y, place.z); M.rotateZ(frame, rad(mount.yaw));
        const unhung = new Float32Array(frame);
        if (model.kind === 'bar') {
          const yaw = rad(mount.yaw), ayLocal = -Math.sin(yaw) * aim[0] + Math.cos(yaw) * aim[1];
          M.rotateX(frame, Math.atan2(-ayLocal, aim[2]));
        } else orient(frame, aim);
        const cols = model.kind === 'bar' ? Math.max(model.cells.length, 1) : model.cols, rows = model.kind === 'bar' ? 1 : model.rows;
        const pitch = model.kind === 'bar' ? 0.125 : 0.3, width = cols * pitch, height = rows * pitch;
        box(solids, frame, 0, 0, -0.05, width + 0.06, height + 0.06, 0.09, MAT.body);
        box(solids, unhung, 0, 0, hang ? 0.12 : -0.12, 0.08, 0.06, 0.2, MAT.yoke);
        let total = [0, 0, 0], sum = 0;
        const cellsDrawn = [];
        const flashBoost = model.kind === 'matrix' && famOn ? blinderLevel : 0;
        model.cells.slice(0, 256).forEach((cell, k) => {
          const e = emitters.find(item => item.id === cell.id) || emitters[k];
          let level = e ? clamp(e.level, 0, 1) * gate : 0, colour = e ? colourOf(e) : [0, 0, 0];
          if (flashBoost > 0.01) {
            level = Math.max(level, flashBoost);
            colour = [Math.max(colour[0], 1), Math.max(colour[1], 0.72), Math.max(colour[2], 0.34)];
          }
          if (model.kind === 'matrix') {
            const key = `${fixture.id}:${k}`, prev = tungstenHold.get(key) || { v: 0, t };
            const dt = Math.max(0, t - prev.t), decayed = prev.v * Math.exp(-dt * 4.5);
            if (level >= decayed) { tungstenHold.set(key, { v: level, t }); }
            else {
              tungstenHold.set(key, { v: decayed, t });
              if (decayed > 0.01) { animated = true; level = decayed; colour = [Math.max(colour[0], 1.0), Math.max(colour[1], 0.56), Math.max(colour[2], 0.18)]; }
            }
          }
          const cx = model.kind === 'bar' ? (k - (cols - 1) / 2) * pitch : (num(cell.x, 0) - (cols - 1) / 2) * pitch;
          const cy = model.kind === 'bar' ? 0 : ((rows - 1) / 2 - num(cell.y, 0)) * pitch;
          if (FX) {
            if (model.kind === 'matrix') cyl(solids, frame, cx, cy, -0.012, pitch * 0.84, 0.01, [0.42, 0.4, 0.37], { spec: 0.92 }); // reflector
            cyl(solids, frame, cx, cy, -0.004, pitch * (model.kind === 'matrix' ? 0.5 : 0.62), 0.01, GLASS, { emit: [colour[0], colour[1], colour[2], level * 2.4], spec: 0.95 });
          } else box(solids, frame, cx, cy, 0.0, pitch * 0.72, pitch * 0.72, 0.012, [0.02, 0.02, 0.02], { emit: [colour[0], colour[1], colour[2], level * 2.4] });
          if (level > 0.003) {
            const p = M.transformPoint(frame, [cx, cy, 0.02]);
            glows.push({ pos: p, size: model.kind === 'bar' ? 0.2 : 0.44, color: colour, intensity: level * 0.95 });
            if (model.kind === 'bar') {
              const q = M.transformPoint(frame, [cx, cy, 1.02]);
              /* Each cell with its own source's stated angles (a bar with RGB and white pixels states both); in the
                 haze a flood is drawn at most 100 degrees wide, the light it throws keeps its angle. */
              const cellCone = coneOf(cell.name || '', cell.id), cellShape = cellCone ? OPTICS().shape(cellCone.beam, cellCone.field, 0) : null;
              if (cellsDrawn.length < 64) cellsDrawn.push({ name: cell.name || '', stated: !!cellCone, beam: cellCone ? cellCone.beam : model.beamDeg, field: cellCone ? cellCone.field : null, tanHalf: cellShape ? Math.min(cellShape.tanHalf, Math.tan(rad(50))) : Math.tan(rad(model.beamDeg / 2)) });
              beams.push(Object.assign({ apex: p, dir: [q[0] - p[0], q[1] - p[1], q[2] - p[2]], length: beamLength(p, [q[0] - p[0], q[1] - p[1], q[2] - p[2]]), tanHalf: cellShape ? Math.min(cellShape.tanHalf, Math.tan(rad(50))) : Math.tan(rad(model.beamDeg / 2)), color: colour, intensity: level * 0.35 }, cellShape ? { frost: cellShape.soft } : {}));
            }
            total = [total[0] + colour[0] * level, total[1] + colour[1] * level, total[2] + colour[2] * level]; sum += level;
          }
        });
        if (sum > 0.01) {
          const p = M.transformPoint(frame, [0, 0, 0.05]), q = M.transformPoint(frame, [0, 0, 1.05]), n = Math.max(sum, 1);
          const barCone = coneOf(''), barShape = barCone ? OPTICS().shape(barCone.beam, barCone.field, 0.5) : null, barDeg = barCone && barCone.beam != null ? barCone.beam : model.beamDeg;
          drawnOptics.set(fixture.id, { kind: model.kind, stated: !!barCone, beam: barDeg, field: barCone ? barCone.field : null, option: barCone ? barCone.option : '', soft: barShape ? barShape.soft : 0.5, cells: cellsDrawn });
          lights.push({ pos: p, dir: [q[0] - p[0], q[1] - p[1], q[2] - p[2]], cosOuter: barShape && barShape.cosOuter != null ? barShape.cosOuter : Math.cos(rad(Math.min(barDeg / 2 * 1.2, 85))), cosInner: barShape && barShape.cosInner != null ? barShape.cosInner : Math.cos(rad(barDeg / 2 * 0.5)), color: [total[0] / n, total[1] / n, total[2] / n], intensity: sum * (model.kind === 'bar' ? 1.4 : 1.3), falloff: 0.03, frost: barShape ? barShape.soft : 0.5 });
        }
        pickBox(lightPicks, frame, 0, 0, 0, width + 0.2, height + 0.2, 0.3, `light:${fixture.id}`, 1);
      } else {
        const aim = staticAim({ position: place }, mount);
        const can = mat(); M.translate(can, place.x, place.y, place.z); orient(can, aim);
        const device = model.kind === 'device', strobe = model.kind === 'strobe';
        /* A par with DVI's real body (showave-fixture-models.js, dvi-light-bodies-20261128): its bracket turns on the clamp
           or foot and its body tilts so the beam goes where the generic can points; the beam leaves its own lens. */
        const parRig = !device && !strobe && FIXTURE_MODELS && FIXTURE_MODELS.aim && renderer.defineModel && renderer.dynamicMeshes ? FIXTURE_MODELS.rigFor(model.profile, hang ? 'hung' : '') : null;
        if (device) box(solids, can, 0, 0, 0.12, 0.3, 0.3, 0.24, MAT.body);
        else {
          if (parRig) { /* the body is drawn below, with its lamp */ }
          else if (strobe) { if (FX) mesh(solids, can, 'fx:strobe', 0, 0, 0, MAT.body, { spec: 0.45 }); else box(solids, can, 0, 0, 0, 0.52, 0.2, 0.16, MAT.body); }
          else if (FX) {
            mesh(solids, can, 'fx:par', 0, 0, 0, MAT.body, { spec: 0.5 });
            mesh(solids, can, 'fx:par-yoke', 0, 0, 0, MAT.yoke, { spec: 0.55 });
            [-1, 1].forEach(s => cyl(solids, can, s > 0 ? 0.146 : -0.176, 0, 0.02, 0.036, 0.03, MAT.yoke, { ry: Math.PI / 2, spec: 0.6 })); // bracket knobs
          } else cyl(solids, can, 0, 0, -0.12, 0.26, 0.3, MAT.body);
          const clampBase = mat(); M.translate(clampBase, place.x, place.y, place.z);
          if (FX && hang) { M.rotateX(clampBase, Math.PI); fxClamp(solids, clampBase); }
          else if (!parRig || hang) box(solids, clampBase, 0, 0, hang ? 0.1 : -0.1, 0.05, 0.05, 0.2, MAT.yoke);
        }
        const e = emitters[0];
        let level = e && !device ? clamp(e.level, 0, 1) * gate : 0, colour = e ? colourOf(e) : [0, 0, 0];
        if (strobe && blinderLevel > 0.01 && famOn) {
          level = Math.max(level, blinderLevel);
          colour = [Math.max(colour[0], 1), Math.max(colour[1], 0.85), Math.max(colour[2], 0.65)];
        }
        let parBeam = null;
        if (parRig) {
          const at = FIXTURE_MODELS.frame(parRig, base, hang), angles = FIXTURE_MODELS.aim(parRig, at, aim);
          parBeam = FIXTURE_MODELS.place(solids, renderer, parRig, at, angles.pan, angles.tilt, { color: colour, level });
        }
        else if (strobe) box(solids, can, 0, 0, 0.082, 0.46, 0.13, 0.008, [0.05, 0.05, 0.05], { emit: [colour[0], colour[1], colour[2], level * 3.4] });
        else if (!device && FX) {
          cyl(solids, can, 0, 0, 0.168, 0.218, 0.004, [0.02, 0.02, 0.022], { spec: 0.6 });
          FX.CELLS.forEach(([u, w]) => cyl(solids, can, u * 0.094, w * 0.094, 0.171, 0.028, 0.006, GLASS, { emit: [colour[0], colour[1], colour[2], level * 2.2], spec: 0.95 }));
        }
        else if (!device) cyl(solids, can, 0, 0, 0.18, 0.22, 0.012, [0.02, 0.02, 0.02], { emit: [colour[0], colour[1], colour[2], level * 2.2] });
        if (level > 0.003) {
          const lens = new Float32Array(can); M.translate(lens, 0, 0, strobe ? 0.09 : 0.2);
          const [apex, ahead] = parBeam ? [parBeam.apex, [parBeam.apex[0] + parBeam.dir[0], parBeam.apex[1] + parBeam.dir[1], parBeam.apex[2] + parBeam.dir[2]]] : lensFrame(lens), dir = [ahead[0] - apex[0], ahead[1] - apex[1], ahead[2] - apex[2]];
          /* ACME's stated angles where there are some: a zoom par or followspot reads its zoom, a lens light the lens
             kept for it. In the haze a flood is drawn at most 100 degrees wide, as before. */
          const cone = coneOf(''), exact = cone ? OPTICS().shape(cone.beam, cone.field, strobe ? 0.9 : 0.4) : null;
          const deg = cone && cone.beam != null ? cone.beam : exact ? 2 * Math.atan(exact.tanHalf) * 180 / Math.PI : model.beamDeg;
          drawnOptics.set(fixture.id, { kind: model.kind, stated: !!cone, beam: deg, field: cone ? cone.field : null, option: cone ? cone.option : '', tanHalf: exact ? Math.min(exact.tanHalf, Math.tan(rad(50))) : Math.tan(rad(Math.min(deg, 100) / 2)), soft: exact ? exact.soft : strobe ? 0.9 : 0.4, slot: slot ? slot.slot : '', colour: colour.slice() });
          beams.push({ apex, dir, length: beamLength(apex, dir), tanHalf: exact ? Math.min(exact.tanHalf, Math.tan(rad(50))) : Math.tan(rad(Math.min(deg, 100) / 2)), color: colour, intensity: level * (strobe ? 0.45 : 0.9), frost: exact ? exact.soft : strobe ? 0.9 : 0.4 });
          glows.push({ pos: apex, size: strobe ? 1.15 : 0.45, color: colour, intensity: level * (strobe ? 1.45 : 1) });
          lights.push({ pos: apex, dir, cosOuter: exact && exact.cosOuter != null ? exact.cosOuter : Math.cos(rad(Math.min(deg / 2 * 1.2, 85))), cosInner: exact && exact.cosInner != null ? exact.cosInner : Math.cos(rad(deg / 2 * 0.5)), color: colour, intensity: level * (strobe ? 16 : 14 * beamFlux(deg)), falloff: strobe ? 0.02 : 0.015, frost: exact ? exact.soft : 0.5 });
        }
        pickBox(lightPicks, can, 0, 0, 0.05, strobe ? 0.6 : 0.45, 0.45, 0.5, `light:${fixture.id}`, 1);
      }
    });

    /* Stage effect items (no DMX) */
    let fxIndex = 0;
    layout.items.forEach(item => {
      if (item.type !== 'sfx') return;
      const key = EFFECTS[item.effect] ? item.effect : 'spark', spec = EFFECTS[key], shot = effectFire(key, fxIndex++, t, item.id);
      if (!shot) return;
      const base = itemBase(item), [p, d] = towards(base, spec.nozzle, spec.aim), colour = hexRgb(item.color);
      const reach = clamp(item.reach, spec.reach[0], spec.reach[1]);
      particles.push({ pos: p, dir: d, kind: spec.kind, output: shot.output, height: reach, count: spec.count, start: shot.start, hue: colour ? hueOf(colour) : -1 });
      fireLight(p, spec.kind, shot.output);
      if (spec.kind === 3 && shot.start != null) {
        const k = (t - shot.start) / 3.2;
        if (k > 0.3 && k < 0.62) { const c = colour || [1, 0.85, 0.6]; lights.push({ pos: [p[0] + d[0] * reach, p[1] + d[1] * reach, p[2] + d[2] * reach], dir: [0, 0, -1], cosOuter: -0.5, cosInner: 0.2, color: c, intensity: 30 * (0.62 - k) / 0.32, falloff: 0.004 }); }
      }
    });

    const thin = (list, typical) => { const k = 1 / Math.max(1, Math.sqrt(list.length / typical)); if (k < 1) list.forEach(item => { item.intensity *= k; }); };
    thin(beams.filter(b => !b.laser), 60); thin(glows, 90); thin(lights, 40);
    lights.push(...staticLights);
    if (view.paCoverage) paCoverageOverlay(overlay);
    selectionOverlay(overlay);
    if (particles.length || t - fireAt < 7.2) animated = true;
    deviceHaze = Math.min(1.2, haze);
    particleCount = particles.reduce((n, p) => n + (p.count || 0), 0);
    animating = animated;
    return { solids, beams, glows, lights, particles, overlay: new Float32Array(overlay) };
  }
  let staticLights = [], staticPicks = [], lightPicks = [];

  function paCoverageOverlay(out) {
    const col = theme ? theme.green : [0.25, 0.9, 0.5];
    layout.items.forEach(it => {
      if (it.type !== 'line-array') return;
      const base = itemBase(it);
      const origin = M.transformPoint(base, [0, -0.3, -num(it.boxes, 8) * 0.16]);
      const aimAngles = [0, -14, -28];
      aimAngles.forEach((tiltDeg, idx) => {
        const el = rad(tiltDeg);
        [-22, 0, 22].forEach(yawDeg => {
          const yw = rad(num(it.rotationDeg, 0) + yawDeg);
          const dir = [Math.sin(yw) * Math.cos(el), -Math.cos(yw) * Math.cos(el), Math.sin(el)];
          const len = dir[2] < -0.02 ? clamp((origin[2] - 1.5) / -dir[2], 3, 38) : 26;
          const end = [origin[0] + dir[0] * len, origin[1] + dir[1] * len, origin[2] + dir[2] * len];
          const a = idx === 1 ? 0.55 : 0.35;
          out.push(origin[0], origin[1], origin[2], col[0], col[1], col[2], a, end[0], end[1], end[2], col[0], col[1], col[2], a * 0.35);
        });
      });
    });
  }

  /* Selection outline (kit viewport-look). What is selected is handed to the renderer once more as plain shapes; it
     draws an outline around their visible silhouette. A stage item gives its own solids; screens, 3D models, rooms,
     lights, Grid Tool layouts and the venue give their boxes. The last thing selected is the active one. */
  function outlineReady() { return !!(renderer && renderer.setOutline && renderer.outline); }
  function outlineInstances() {
    if (!view.selection.size || view.clean || !outlineReady()) return [];
    const ids = [...view.selection], activeId = ids[ids.length - 1], key = `${staticRev}|${ids.join('|')}`;
    if (key !== outlineKey) {
      outlineKey = key; outlineOwn = [];
      ids.forEach(id => {
        const item = itemById(id); if (!item || !itemShown(item) || (localView && !localView.has(id))) return;
        const solids = [], screens = [], picks = [], colour = [id === activeId ? 0 : 0.75, 0, 0];
        buildItem(item, solids, screens, picks, []);
        const own = solids.filter(s => !s.model && !s.inside);
        own.forEach(s => outlineOwn.push({ m: s.m, cylinder: !!s.cylinder, half: !!s.half, color: colour }));
        if (!own.length || screens.length || own.length !== solids.length) picks.forEach(p => outlineOwn.push({ m: p.m, color: colour }));
      });
    }
    const list = outlineOwn.slice();
    [...staticPicks, ...lightPicks].forEach(p => {
      const venue = p.id === 'venue:deck' && view.selection.has('venue');
      if (!venue && (!view.selection.has(p.id) || itemById(p.id))) return;
      list.push({ m: p.m, color: [(venue ? 'venue' : p.id) === activeId ? 0 : 0.75, 0, 0] });
    });
    return list;
  }
  /* The view's name as a 3D editor prints it: Front, Back, Right, Left, Top or Bottom when the view looks straight along
     an axis without perspective, otherwise User; then Orthographic or Perspective. */
  function viewName() {
    const yaw = ((camera.yaw % 360) + 540) % 360 - 180, near = (a, b) => Math.abs(a - b) < 0.5;
    let name = 'User';
    if (camera.ortho) {
      if (near(camera.pitch, 90)) name = 'Top'; else if (near(camera.pitch, -90)) name = 'Bottom';
      else if (near(camera.pitch, 0)) name = near(yaw, 0) ? 'Front' : near(Math.abs(yaw), 180) ? 'Back' : near(yaw, 90) ? 'Right' : near(yaw, -90) ? 'Left' : 'User';
    }
    return `${name} ${camera.ortho ? 'Orthographic' : 'Perspective'}`;
  }
  /* Build and Show views (kit build-view). */
  function setShading(name, quiet) {
    const next = name === 'show' ? 'show' : 'build';
    if (next === view.shading) return next;
    view.shading = next; staticDirty = true;
    setPref('shading', next, 'Stage view');
    if (!quiet) say(next === 'build' ? 'Build view: even light on neutral grey, for placing things. Lights, haze and night are in the Show view.' : 'Show view: your lights, haze and night or day.');
    return next;
  }
  function applySavedView() { const saved = savedPrefs().shading; if ((saved === 'build' || saved === 'show') && saved !== view.shading) { view.shading = saved; staticDirty = true; } }
  /* Anything on the show console is about the lit stage, so it brings the Show view with it. */
  function needShow() { if (view.shading === 'show') return; setShading('show', true); say('Switched to the Show view, where the lights are.'); }
  function setBars(name) { const next = name === 'classic' ? 'classic' : 'new'; setPref('bars', next, 'Stage toolbars'); say(next === 'classic' ? 'Classic toolbars are back over the picture. Turn them off in View.' : 'The menu row has everything the two toolbars had.'); return next; }
  function toggleRegion(name, folded) {
    const tools = name === 'tools', next = folded == null ? !regionFolded(name) : !!folded;
    setPref(tools ? 'toolsFolded' : 'sideFolded', next ? true : null, 'Stage layout');
    say(tools ? (next ? 'Tool column folded away.' : 'Tool column shown.') : (next ? 'Side panel folded away. N brings it back.' : 'Side panel shown.'));
    global.dispatchEvent(new Event('resize'));
    return next;
  }
  /* The side panel's width in pixels (240 to 560). While its edge is dragged the width is only shown; store keeps it. */
  function setSideWidth(px, store) {
    const w = clamp(Math.round(num(px, 304)), 240, 560);
    liveSideWidth = store ? 0 : w;
    root.style.setProperty('--stage-side', w + 'px');
    if (store) setPref('sideWidth', w === 304 ? null : w, 'Stage layout');
    requestFrame();
    return w;
  }
  function setOverlay(name, on) {
    if (name === 'grid') view.grid = !!on; else if (name === 'axes') view.axes = !!on; else if (name === 'labels') view.labels = !!on; else return false;
    staticDirty = true; renderStatus(); requestFrame();
    return true;
  }
  function selectAllShown() { view.selection = new Set(layout.items.filter(i => itemShown(i) && !(localView && !localView.has(i.id))).map(i => i.id)); renderPanels(); requestFrame(); say(`${view.selection.size} stage item${view.selection.size === 1 ? '' : 's'} selected.`); }
  function selectInverse() { const now = view.selection; view.selection = new Set(layout.items.filter(i => itemShown(i) && !now.has(i.id)).map(i => i.id)); renderPanels(); requestFrame(); say(`${view.selection.size} stage item${view.selection.size === 1 ? '' : 's'} selected.`); }
  function lockSelection() {
    const items = [...view.selection].map(itemById).filter(Boolean);
    if (!items.length) return say('Select stage items to lock.', 'bad');
    const lock = !items.every(i => i.locked);
    commit(lock ? 'Lock' : 'Unlock', () => items.forEach(item => { item.locked = lock; }));
    say(lock ? `${items.length} item${items.length === 1 ? '' : 's'} locked in place.` : `${items.length} item${items.length === 1 ? '' : 's'} can move again.`);
  }
  /* The line under the view's name: what is selected, or which view this is. */
  function selectionLine() {
    const ids = [...view.selection];
    if (!ids.length) return view.shading === 'build' ? 'Build view' : view.mode === 'preview' ? 'Show view · preview look, this view only' : gsl5Live() ? 'Show view · live from GSL5' : 'Show view · lights at rest';
    const last = ids[ids.length - 1], item = itemById(last);
    const name = item ? item.name : last === 'venue' ? 'Venue' : last.startsWith('light:') ? (fixtureById(last.slice(6)) || {}).name || 'Light' : last.startsWith('wall:') ? (gridWalls().find(w => `wall:${w.gridId}` === last) || {}).name || 'Screens' : last;
    const where = item ? item.collection || 'Stage items' : last === 'venue' ? 'Venue' : last.startsWith('light:') ? 'Lights' : 'Screens';
    return `(${ids.length}) ${where} | ${name}`;
  }
  function countsLine() {
    const walls = gridWalls(), screens = walls.reduce((n, w) => n + w.cards.length, 0) + layout.items.filter(i => i.type === 'screen').length, items = layout.items.length, seating = countSeating(), people = (venueBuilt && venueBuilt.crowd ? venueBuilt.crowd.length : 0) + seating.people;
    return `${items} item${items === 1 ? '' : 's'} · ${rig.fixtures.length} light${rig.fixtures.length === 1 ? '' : 's'} · ${screens} screen${screens === 1 ? '' : 's'}${seating.seats ? ` · ${seating.seats.toLocaleString('en-GB')} seat${seating.seats === 1 ? '' : 's'}` : ''}${people ? ` · ${people.toLocaleString('en-GB')} people` : ''}`;
  }
  /* The keys for what you are doing now, for the status bar. */
  function keyHints() {
    const b = blenderKeys();
    if (modalOp) return modalOp.kind === 'measure' ? [['Click', 'Two points'], ['Esc', 'Clear']] : modalOp.kind === 'box' ? [['Drag', 'Box select'], ['Esc', 'Cancel']] : [['X Y Z', 'Lock an axis'], ['0-9', 'Type an amount'], ['Enter', 'Confirm'], ['Esc', 'Cancel'], ['Ctrl', 'Flip the magnet']];
    if (view.selection.size) return [['Drag', 'Move'], ['G', 'Move'], b ? ['R', 'Rotate'] : ['R', 'Turn gizmo'], b ? ['S', 'Scale'] : ['T', 'Move gizmo'], ['Ctrl D', 'Duplicate'], ['F', 'Frame'], b ? ['H', 'Hide'] : ['Del', 'Delete'], ['Esc', 'Deselect']];
    return [['Click', 'Select'], ['Drag', 'Orbit'], ['Right drag', 'Pan'], ['Wheel', 'Zoom'], ['Shift A', 'Add'], ['1-5', 'Views'], ['N', 'Side panel'], ['?', 'Keys']];
  }
  /* What the Displays switch shows: the choice, the last live choice, and whether a live source is really playing. */
  function displaysState() {
    const mode = view.screenContent;
    let feed = '', text = '';
    if (mode === 'show' || mode === 'preview') { feed = mainFeedLive ? 'live' : 'waiting'; text = mainFeedLive ? (mode === 'show' ? 'Live from the Show.' : 'Live from the Show preview.') : 'Open this Stage inside SHOWAVE and play a clip in the Show.'; }
    else if (mode === 'broadcast' || mode === 'sign') { const st = media && media.feedStatus ? media.feedStatus(mode) : null; feed = st && st.live ? 'live' : 'waiting'; text = (st && st.text) || ''; }
    return { mode, feed, text, last: sessionLive || lastLive() };
  }
  function shellState() {
    return { shading: view.shading, snap: !!view.snap, symmetry: !!view.symmetry, gizmo: view.gizmo, keymap: blenderKeys() ? 'blender' : 'showave', clean: !!view.clean, tour: !!view.autoOrbit, bloom: view.bloom > 0.01, pa: !!view.paCoverage,
      labels: view.labels !== false, grid: view.grid !== false, axes: view.axes !== false, selection: view.selection.size, items: [...view.selection].filter(id => itemById(id)).length, modal: modalOp ? modalOp.kind : '',
      sideFolded: regionFolded('side'), toolsFolded: regionFolded('tools'), sideWidth: liveSideWidth || sideWidth(), hints: keyHints(), counts: countsLine(), fps: Math.round(fpsNow), classic: classicBars(), mode: view.mode, viewName: viewName(), clipboard: clipboard.length, hidden: hiddenReport().count, displays: displaysState() };
  }
  function selectionOverlay(out) {
    if (!view.selection.size) return;
    const c = theme ? theme.accent : [0.3, 0.6, 1];
    const corners = [[-.5, -.5, -.5], [.5, -.5, -.5], [.5, .5, -.5], [-.5, .5, -.5], [-.5, -.5, .5], [.5, -.5, .5], [.5, .5, .5], [-.5, .5, .5]];
    const edges = [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]];
    if (!outlineReady()) [...staticPicks, ...lightPicks].forEach(p => {
      if (!view.selection.has(p.id) && !(p.id === 'venue:deck' && view.selection.has('venue'))) return;
      const pts = corners.map(k => M.transformPoint(p.m, k));
      edges.forEach(([a, b]) => out.push(...pts[a], c[0], c[1], c[2], 0.95, ...pts[b], c[0], c[1], c[2], 0.95));
    });
    snapGuides.forEach(g => out.push(...g[0], c[0], c[1], c[2], 0.7, ...g[1], c[0], c[1], c[2], 0.7));
    const g = gizmoState();
    if (!g) return;
    gizmoAxes(g).forEach(axis => {
      const col = axis.colour, a = (drag && drag.gizmo && drag.gizmo.key === axis.key) ? 1 : 0.85;
      const line = (p, q) => out.push(...p, col[0], col[1], col[2], a, ...q, col[0], col[1], col[2], a);
      if (view.gizmo === 'rotate') {
        const ring = ringPoints(g, axis);
        ring.forEach((p, i) => line(p, ring[(i + 1) % ring.length]));
      } else {
        const tip = add(g.origin, scaleV(axis.dir, g.size)), back = add(g.origin, scaleV(axis.dir, g.size * 0.8));
        const [p1, p2] = perpendiculars(axis.dir), w = g.size * 0.07;
        line(g.origin, tip); line(add(g.origin, scaleV(p1, g.size * 0.01)), add(tip, scaleV(p1, g.size * 0.01)));
        [p1, p2].forEach(p => { line(tip, add(back, scaleV(p, w))); line(tip, add(back, scaleV(p, -w))); });
      }
    });
  }

  /* ---- gizmo geometry */
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], scaleV = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
  function perpendiculars(d) {
    const t = Math.abs(d[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    let p1 = [d[1] * t[2] - d[2] * t[1], d[2] * t[0] - d[0] * t[2], d[0] * t[1] - d[1] * t[0]]; const l = Math.hypot(...p1) || 1; p1 = scaleV(p1, 1 / l);
    return [p1, [d[1] * p1[2] - d[2] * p1[1], d[2] * p1[0] - d[0] * p1[2], d[0] * p1[1] - d[1] * p1[0]]];
  }
  function gizmoState() {
    if (view.gizmo === 'select') return null;
    const items = [...view.selection].map(itemById).filter(Boolean);
    if (!items.length || items.length !== view.selection.size) return null;
    const origin = [0, 0, 0]; items.forEach(i => { origin[0] += i.x / items.length; origin[1] += i.y / items.length; origin[2] += (i.z || 0) / items.length; });
    return { items, origin, size: (camera.ortho ? camera.orthoHeight : camera.dist) * 0.085, yaw: items.length === 1 ? rad(items[0].rotationDeg || 0) : 0 };
  }
  function gizmoAxes(g) {
    const t = theme || {}, c = Math.cos(g.yaw), s = Math.sin(g.yaw), local = view.gizmo === 'rotate';
    return [
      { key: 'x', dir: local ? [c, s, 0] : [1, 0, 0], colour: AXIS.x, field: 'pitchDeg' },
      { key: 'y', dir: local ? [-s, c, 0] : [0, 1, 0], colour: AXIS.y, field: 'rollDeg' },
      { key: 'z', dir: [0, 0, 1], colour: AXIS.z, field: 'rotationDeg' }
    ];
  }
  function ringPoints(g, axis) {
    const [p1, p2] = perpendiculars(axis.dir), r = g.size * 0.9, pts = [];
    for (let i = 0; i < 48; i++) { const a = i / 48 * Math.PI * 2; pts.push(add(g.origin, add(scaleV(p1, Math.cos(a) * r), scaleV(p2, Math.sin(a) * r)))); }
    return pts;
  }
  function screenOf(p) { const s = renderer.project(p); return s ? [s.x, s.y] : null; }
  function segmentDistance(p, a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy || 1, t = clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l, 0, 1);
    return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t);
  }
  function gizmoHit(pt) {
    const g = gizmoState(); if (!g || !renderer) return null;
    const p = [pt.x, pt.y]; let best = null;
    gizmoAxes(g).forEach(axis => {
      let d = Infinity;
      if (view.gizmo === 'rotate') { const ring = ringPoints(g, axis).map(screenOf); ring.forEach((a, i) => { const b = ring[(i + 1) % ring.length]; if (a && b) d = Math.min(d, segmentDistance(p, a, b)); }); }
      else {
        const a = screenOf(add(g.origin, scaleV(axis.dir, g.size * 0.38))), b = screenOf(add(g.origin, scaleV(axis.dir, g.size))); if (a && b) d = segmentDistance(p, a, b);
      }
      if (d < 9 && (!best || d < best.d)) best = { d, axis, g };
    });
    return best;
  }

  /* ------------------------------------------------------------------ frame loop */
  function showTitle() {
    if (Hub) {
      const comp = Hub.get('composition', null);
      if (comp && comp.name) return String(comp.name);
    }
    return 'SHOWAVE Stage';
  }
  function rebuildStatic() {
    const solids = [], screens = [], picks = [], lights = [], scene = {};
    feedsWanted = new Set();
    const floor = mat(); M.translate(floor, 0, 0, -0.05); M.scale(floor, 160, 160, 0.1);
    if (view.shading !== 'build') solids.push({ m: floor, color: MAT.floor, spec: 0.45 });
    venueBuilt = Venue ? Venue.build(layout.venue, { colour: hexRgb }) : null;
    if (venueBuilt) {
      /* A hidden part is left out of the picture only: venueBuilt keeps everything for Rig & Power and the counts. */
      const shown = new Map(), partShown = part => { if (!shown.has(part)) shown.set(part, venuePartShown(part)); return shown.get(part); };
      venueBuilt.solids.forEach(solid => { if (partShown(solid.part || 'deck')) solids.push(solid); });
      if (partShown('deck')) picks.push(...venueBuilt.picks);
      scene.crowd = partShown('audience') ? venueBuilt.crowd : [];
    }
    seatedPeople = [];
    layout.items.forEach(item => buildItem(item, solids, screens, picks, lights));
    /* People on seating blocks sit with the crowd, under the same Audience eye. */
    if (seatedPeople.length) scene.crowd = (scene.crowd || []).concat(seatedPeople);
    buildHelpers(solids);
    gridWalls().forEach(wall => buildWall(wall, solids, screens, picks, lights));
    buildGrid(scene);
    const modelDraws = solids.filter(s => s.model);
    scene.solids = modelDraws.length ? solids.filter(s => !s.model) : solids; scene.screens = screens;
    staticPicks = picks; staticLights = lights;
    renderer.setStatic(scene);
    if (renderer.setModels) renderer.setModels(modelDraws);
    staticDirty = false; staticRev++;
  }
  function pickAt(p) {
    if (staticDirty) rebuildStatic();
    renderer.setPicks(staticPicks.concat(lightPicks));
    return renderer.pick(p.x, p.y);
  }
  let dinnerCueIndex = 0;
  const dinnerHall = () => layout.items.find(i => i.dinnerShow && i.type === 'model' && !i.hidden);
  const dinnerCue = () => venueHalls.index?.['serena-victoria-hall']?.dinnerCues?.[dinnerCueIndex];
  const productionDesk = window.ShowaveStageDesk({
    state: () => layout.extra.productionDesk,
    write: (reason, edit) => commit(reason,l=>edit(l.extra.productionDesk ||= {})),
    dinner: dinnerHall, cues: () => venueHalls.index?.['serena-victoria-hall']?.dinnerCues,
    redraw: requestFrame, show: () => { setShading('show',true);requestFrame(); },
    recall: selectDinnerCue, beamLength,
    world: (hall,p) => [...hallPoint(hall,p[0],-p[1]),hall.z+p[2]],
    body: (frame,pos) => box(frame.solids,mat(),pos[0],pos[1],pos[2],.32,.24,.34,[.14,.15,.16],{spec:.55})
  });
  window.refreshShowaveDesk = productionDesk.refresh;
  function selectDinnerCue(index) {
    const hall = dinnerHall();
    if (!hall) return;
    dinnerCueIndex = index;
    const cue = dinnerCue();
    if (!cue) return;
    const {position_m:p,forward:f,lens} = cue.camera;
    const eyeXY = hallPoint(hall,p[0],p[2]), aimXY = hallPoint(hall,p[0]+f[0]*14,p[2]+f[2]*14);
    const eye = [eyeXY[0],eyeXY[1],hall.z+p[1]], target=[aimXY[0],aimXY[1],eye[2]+f[1]*14];
    const d=eye.map((v,i)=>v-target[i]),dist=Math.hypot(...d);
    const canvas=byId('stageCanvas'), aspect=canvas.clientWidth/Math.max(1,canvas.clientHeight);
    cameraTween=null;
    Object.assign(camera,{target,dist,ortho:false,preset:'audience',pitch:Math.asin(d[2]/dist)*180/Math.PI,yaw:Math.atan2(d[0],-d[1])*180/Math.PI,productionFov:2*Math.atan(36/(2*lens*aspect))*180/Math.PI});
    byId('dinnerCueSelect').value=String(index);
    byId('dinnerReference').src='showave-venue-models/serena-victoria-hall/dinner-'+cue.frame+'.webp';
    byId('dinnerReference').alt=cue.name+' — original Blender render';
    setShading('show',true);staticDirty=true;requestFrame();
  }
  byId('dinnerCueSelect').addEventListener('change',e=>selectDinnerCue(Number(e.target.value)));
  byId('dinnerRefToggle').addEventListener('click',()=>{
    const img=byId('dinnerReference');img.hidden=!img.hidden;
    byId('dinnerRefToggle').setAttribute('aria-pressed',String(!img.hidden));
  });
  function dinnerLighting(dynamic) {
    const hall=dinnerHall(), toolbar=byId('dinnerLooks');
    toolbar.hidden=!hall;
    const img=byId('dinnerReference');
    if (!hall) { img.hidden=true;byId('dinnerRefToggle').setAttribute('aria-pressed','false');return; }
    const cue=dinnerCue();
    if (!cue || view.shading==='build') return;
    if (!img.getAttribute('src')) img.src='showave-venue-models/serena-victoria-hall/dinner-'+cue.frame+'.webp';
    for (const light of cue.lights) {
      const [x,y,z]=light.p, a=rad(hall.rotationDeg || 0),d=light.d;
      const xy=hallPoint(hall,x,-y),pos=[...xy,hall.z+z],dir=[d[0]*Math.cos(a)-d[1]*Math.sin(a),d[0]*Math.sin(a)+d[1]*Math.cos(a),d[2]];
      const level=Math.min(1.5,Math.sqrt(light.w/115000));
      if (!productionDesk.isRemoved('rig')) productionDesk.light(dynamic,light.id,pos,dir,light.rgb,light.angle,level,light.soft);
    }
  }
  function environment(audio) {
    if (view.shading==='show' && dinnerHall()) {
      renderer.setEnv({ambient:[.10,.08,.07],sunColor:[0,0,0],house:[.09,.065,.04],room:[.025,.018,.014],fog:.005,exposure:1.25,haze:.7,screenLevel:view.screenLevel,bloom:.45,sky:null,time:(performance.now()-startedAt)/1000,bounce:0,beat:0,crowdDetail});return;
    }
    if (view.shading === 'build') {
      /* Even planning light on neutral grey: no night, sky, fog, haze or bloom, and the crowd stands still. */
      const g = BUILD_GREY;
      renderer.setEnv({ ambient: [0.36, 0.36, 0.37], sunColor: [0.9, 0.9, 0.88], sunDir: [-0.45, -0.65, 0.62], house: [0, 0, 0], room: [g, g, g], fog: 0, exposure: 1, haze: 0, screenLevel: view.screenLevel,
        bloom: 0, sky: { zenith: [g, g, g], horizon: [g, g, g], ground: [g, g, g], stars: 0 }, time: (performance.now() - startedAt) / 1000, bounce: 0, beat: 0, crowdDetail });
      return;
    }
    const night = view.night, a = view.ambient + (camera.ortho ? 0.2 : 0);
    const pulse = audio && audio.active ? audio.avg * 0.08 : 0;
    renderer.setEnv({
      ambient: night ? [0.08 + a * 0.8, 0.08 + a * 0.8, 0.09 + a * 0.88] : [0.55 + a * 0.4, 0.58 + a * 0.4, 0.64 + a * 0.4],
      sunColor: night ? [0, 0, 0] : [1.05, 0.98, 0.9], sunDir: [-0.35, -0.55, 0.75],
      house: [view.house * 0.9, view.house * 0.82, view.house * 0.7],
      room: night ? (theme ? theme.room : [0.02, 0.02, 0.025]) : [0.5 + a * 0.2, 0.55 + a * 0.2, 0.62 + a * 0.2],
      fog: night ? 0.006 : 0.002, exposure: night ? 1.4 : 1.1,
      haze: (view.haze + deviceHaze) * (night ? 1 : 0.35) * (camera.ortho ? 0.45 : 1),
      screenLevel: view.screenLevel,
      bloom: camera.ortho ? 0 : view.bloom,
      sky: venueBuilt && venueBuilt.type !== 'none' && !venueBuilt.sky ? null : night
        ? { zenith: [0.006, 0.01, 0.03], horizon: [0.035, 0.04, 0.065], ground: theme ? theme.room : [0.02, 0.02, 0.025], stars: venueBuilt && venueBuilt.type !== 'none' ? 1 : 0.55 }
        : { zenith: [0.22, 0.42, 0.78], horizon: [0.72, 0.8, 0.88], ground: [0.42, 0.44, 0.42], stars: 0 },
      time: (performance.now() - startedAt) / 1000, bounce: crowdEnergy() + pulse,
      beat: (performance.now() - startedAt) / 1000 * (view.bpm / 60) * view.speed, crowdDetail
    });
  }
  /* The crowd eases into the show and settles again when it stops, instead of switching on and off. */
  let crowdEnergyNow = 0, crowdEnergyAt = 0;
  function crowdEnergy() {
    const now = performance.now(), dt = Math.min(0.25, Math.max(0, (now - crowdEnergyAt) / 1000)), goal = crowdBounce();
    crowdEnergyAt = now;
    crowdEnergyNow += (goal - crowdEnergyNow) * (1 - Math.exp(-dt / (goal > crowdEnergyNow ? 0.7 : 2.2)));
    if (Math.abs(goal - crowdEnergyNow) < 0.004) crowdEnergyNow = goal;
    return crowdEnergyNow;
  }
  function crowdBounce() {
    if (view.families.crowd === false || view.shading === 'build') return 0;
    if (!venueBuilt || !venueBuilt.crowd || !venueBuilt.crowd.length || !venuePartShown('audience')) return 0;
    if (view.mode === 'preview') {
      const lookName = activeLookName((performance.now() - startedAt) / 1000);
      return ['blackout', 'full', 'colour', 'cue8'].includes(lookName) ? 0 : 1;
    }
    return gsl5Live() && rig.fixtures.length ? 0.6 : 0;
  }
  function cameraVectors() {
    const yaw = rad(camera.yaw), pitch = rad(camera.pitch);
    const dir = [Math.sin(yaw) * Math.cos(pitch), -Math.cos(yaw) * Math.cos(pitch), Math.sin(pitch)];
    return { dir, eye: [camera.target[0] + dir[0] * camera.dist, camera.target[1] + dir[1] * camera.dist, camera.target[2] + dir[2] * camera.dist] };
  }
  /* "Up" for the camera. Looking straight down or straight up, the top of the picture is the way the view was already
     heading as it tilted: Y with no turn, turning with the view, and the other way round from below. So the picture does
     not jump at the top or at the bottom, and moving the view by hand goes the right way from below too. */
  function cameraUp() {
    if (Math.abs(camera.pitch) <= 89.5) return [0, 0, 1];
    const yaw = rad(camera.yaw), s = camera.pitch > 0 ? 1 : -1;
    return [-Math.sin(yaw) * s, Math.cos(yaw) * s, 0];
  }
  function applyCamera() {
    const v = cameraVectors();
    renderer.setCamera({ eye: v.eye, target: camera.target.slice(), up: cameraUp(), fov: camera.productionFov || 42, ortho: camera.ortho, orthoHeight: camera.orthoHeight });
  }
  /* The picture's three directions in stage space (unit vectors): right, up and toward the viewer, worked out the way the
     renderer does from the same eye, target and up. The axis ball draws from these, so it cannot disagree with the picture. */
  function viewBasis() {
    const t = cameraVectors().dir, u = cameraUp();
    let r = [u[1] * t[2] - u[2] * t[1], u[2] * t[0] - u[0] * t[2], u[0] * t[1] - u[1] * t[0]];
    const len = Math.hypot(r[0], r[1], r[2]);
    r = len < 1e-6 ? [1, 0, 0] : r.map(n => n / len);
    return { right: r, up: [t[1] * r[2] - t[2] * r[1], t[2] * r[0] - t[0] * r[2], t[0] * r[1] - t[1] * r[0]], toward: t.slice() };
  }
  function requestFrame() {
    if (frameQueued || !renderer) return;
    frameQueued = true;
    global.requestAnimationFrame(() => frame(false));
  }

  let renderScale = 1, lastFrameAt = 0, frameTimes = [], crowdDetail = 1;
  function adapt(now, looping) {
    const dt = now - lastFrameAt; lastFrameAt = now;
    if (!looping || dt > 250) { frameTimes = []; return; }
    frameTimes.push(dt);
    /* Forty frames, or a second and a half on a slow machine, so a slow machine settles quickly too. */
    const total = frameTimes.reduce((a, b) => a + b, 0);
    if (frameTimes.length < 40 && (frameTimes.length < 8 || total < 1500)) return;
    const avg = total / frameTimes.length; frameTimes = [];
    const next = avg > 30 ? Math.max(0.4, renderScale * 0.82) : avg < 19 && renderScale < 1 ? Math.min(1, renderScale * 1.1) : renderScale;
    if (Math.abs(next - renderScale) > 0.01) { renderScale = next; renderer.setScale(renderScale); renderStatus(); }
    /* A slow graphics card also gets fewer finely detailed people. The head count stays the same. */
    if ((venueBuilt && venueBuilt.crowd && venueBuilt.crowd.length) || seatedPeople.length) crowdDetail = avg > 30 ? Math.max(0.15, crowdDetail * 0.6) : avg < 19 && crowdDetail < 1 ? Math.min(1, crowdDetail * 1.15) : crowdDetail;
  }

  function stepCamera(now, dt) {
    if (cameraTween) {
      const k = clamp((now - cameraTween.t0) / cameraTween.dur, 0, 1);
      const e = 1 - Math.pow(1 - k, 3);
      camera.yaw = cameraTween.from.yaw + (cameraTween.to.yaw - cameraTween.from.yaw) * e;
      camera.pitch = cameraTween.from.pitch + (cameraTween.to.pitch - cameraTween.from.pitch) * e;
      camera.dist = cameraTween.from.dist + (cameraTween.to.dist - cameraTween.from.dist) * e;
      for (let i = 0; i < 3; i++) camera.target[i] = cameraTween.from.target[i] + (cameraTween.to.target[i] - cameraTween.from.target[i]) * e;
      if (k >= 1) cameraTween = null;
    } else if (view.autoOrbit && !drag && !camera.ortho) {
      camera.yaw += dt * 11;
    }
  }

  function frame(syncImmediate) {
    if (!syncImmediate) frameQueued = false;
    if (!renderer || (!active && !syncImmediate)) return;
    const now = performance.now();
    const dt = Math.min(0.1, (now - lastFrameTs) / 1000); lastFrameTs = now;
    fpsNow = animating || drag || flyKeys.size ? (fpsNow ? fpsNow * 0.9 + 0.1 / Math.max(dt, 1e-3) : 1 / Math.max(dt, 1e-3)) : 0;
    adapt(now, animating || !!drag || flyKeys.size > 0);
    const t = (now - startedAt) / 1000;
    fly(t);
    stepCamera(now, dt);

    const audio = media ? media.audioEnvelope(t, view.bpm) : null;
    const mediaState = media ? media.updateTexture(renderer, t, { bpm: view.bpm, colours: view.colours, showName: showTitle(), audio }) : { animated: false, spill: null };
    if (mediaState.spill && (!screenSpill || Math.abs(mediaState.spill[0] - screenSpill[0]) + Math.abs(mediaState.spill[1] - screenSpill[1]) + Math.abs(mediaState.spill[2] - screenSpill[2]) > 0.04)) {
      screenSpill = mediaState.spill;
      staticDirty = true;
    }

    lightPicks = [];
    { const liveNow = (view.screenContent === 'show' || view.screenContent === 'preview') && !!mediaState.animated; if (liveNow !== mainFeedLive) { mainFeedLive = liveNow; renderStatus(); } }
    autoTick(); mapperTick(now); gridTick(now); displayTick(now);
    if (staticDirty) rebuildStatic();
    const feeds = media && media.updateFeeds ? media.updateFeeds(renderer, feedsWanted, { slow: renderScale < 0.95 }) : null;
    if (feeds && feeds.note !== feedNote) { feedNote = feeds.note; renderStatus();
      { const m = view.screenContent, st = (m === 'broadcast' || m === 'sign') && media.feedStatus ? media.feedStatus(m) : null; if (st && st.live && liveSaid !== m) { liveSaid = m; say(m === 'broadcast' ? 'Displays live: the Broadcast programme.' : 'Displays live: Sign.', 'good'); } } if (view.selection.size === 1 && byId('stageInspector').querySelector('[data-feed-note]') && !byId('stageInspector').contains(document.activeElement)) renderInspector(); }
    const dynamic = buildDynamic(t, audio);
    dinnerLighting(dynamic);
    productionDesk.added(dynamic,view.shading === "show");
    if (view.shading === 'build') { dynamic.beams = []; dynamic.glows = []; dynamic.lights = []; }
    if (crowdBounce() > 0 || crowdEnergyNow > 0 || mediaState.animated || (feeds && feeds.animated) || (audio && audio.active) || displayPlaying) animating = true;
    renderer.setScale(syncImmediate || (!animating && !drag) ? 1 : renderScale);
    renderer.setDynamic(dynamic);
    if (renderer.setOutline) renderer.setOutline(outlineInstances(), OUTLINE);
    environment(audio); applyCamera();
    const viewNow = viewName();
    if (viewNow !== shownViewName) { shownViewName = viewNow; renderStatus(); }
    try { renderer.render(); } catch (error) { say(`Stage drawing stopped: ${error.message}`, 'bad'); return; }
    placeLabels();
    if (!animating && renderer.hasForegroundPeople) animating = true;
    if (!syncImmediate && (animating || drag || flyKeys.size)) requestFrame();
  }

  let lastFlyAt = 0;
  function fly(t) {
    if (!flyKeys.size) { lastFlyAt = 0; return; }
    const dt = lastFlyAt ? Math.min(0.06, t - lastFlyAt) : 0; lastFlyAt = t;
    if (camera.ortho) { camera.ortho = false; camera.preset = 'orbit'; markView('orbit'); }
    cameraTween = null;
    const speed = (flyKeys.has('shift') ? 18 : 6) * dt, yaw = rad(camera.yaw);
    const f = (flyKeys.has('w') ? 1 : 0) - (flyKeys.has('s') ? 1 : 0), r = (flyKeys.has('d') ? 1 : 0) - (flyKeys.has('a') ? 1 : 0), u = (flyKeys.has('e') ? 1 : 0) - (flyKeys.has('q') ? 1 : 0);
    camera.target[0] += (-Math.sin(yaw) * f + Math.cos(yaw) * r) * speed;
    camera.target[1] += (Math.cos(yaw) * f + Math.sin(yaw) * r) * speed;
    camera.target[2] = clamp(camera.target[2] + u * speed, -2, 80);
  }
  function markView(name) { $$('[data-view]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.view === name))); }
  function fohView() {
    cameraTween = null;
    const deckH = venueBuilt && venueBuilt.type !== 'none' ? Venue.normalise(layout.venue).deck.height : 1.2;
    const eye = venueBuilt && venueBuilt.foh ? [venueBuilt.foh.x, venueBuilt.foh.y, venueBuilt.foh.z + 3] : [0, (venueBuilt ? venueBuilt.frontY : -4) - 22, 3];
    const target = [0, 0, deckH + 2.6], d = [eye[0] - target[0], eye[1] - target[1], eye[2] - target[2]], dist = Math.hypot(...d);
    Object.assign(camera, { productionFov: 0, target, dist, pitch: Math.asin(d[2] / dist) * 180 / Math.PI, yaw: Math.atan2(d[0], -d[1]) * 180 / Math.PI, ortho: false, preset: 'audience' });
    markView('audience'); requestFrame();
  }
  function tweenCameraTo(to) {
    camera.ortho = false; markView('orbit');
    cameraTween = {
      t0: performance.now(), dur: 380,
      from: { yaw: camera.yaw, pitch: camera.pitch, dist: camera.dist, target: camera.target.slice() },
      to
    };
    requestFrame();
  }

  /* ------------------------------------------------------------------ selection and picking */
  function pruneSelection() {
    const valid = new Set(layout.items.map(item => item.id).concat(rig.fixtures.map(f => `light:${f.id}`), gridWalls().map(w => `wall:${w.gridId}`), layout.venue && layout.venue.type !== 'none' ? ['venue'] : []));
    for (const id of [...view.selection]) if (!valid.has(id)) view.selection.delete(id);
  }
  function select(id, additive) {
    if (typeof id === 'string' && id.startsWith('venue:')) id = 'venue';
    if (!additive) view.selection.clear();
    if (id) {
      const item = itemById(id), members = item && item.groupId ? layout.items.filter(i => i.groupId === item.groupId).map(i => i.id) : [id];
      if (additive && view.selection.has(id)) members.forEach(m => view.selection.delete(m)); else members.forEach(m => view.selection.add(m));
    }
    renderPanels(); requestFrame();
  }
  const itemById = id => layout.items.find(item => item.id === id) || null;
  const fixtureById = id => rig.fixtures.find(f => f.id === id) || null;

  /* ------------------------------------------------------------------ adding items */
  function viewCentre() { const at = cursor3d(); if (at) return [at[0], at[1]]; const t = camera.target; return [Math.round(t[0] * 4) / 4, Math.round(t[1] * 4) / 4]; }
  function addItem(type, overrides) {
    const spec = TYPES[type]; if (!spec) return null;
    const [cx, cy] = viewCentre();
    const item = Object.assign({ id: uid(type), type, name: nextName(spec.label), x: cx, y: cy, z: num(spec.defaults.z, 0), rotationDeg: 0 }, clone(spec.defaults), overrides || {});
    const twin = view.symmetry && Math.abs(item.x) > 0.3 ? mirrorOf(item) : null;
    commit(`Add ${spec.label}`, l => { l.items.push(item); if (twin) { item.twinId = twin.id; l.items.push(twin); } });
    select(item.id);
    say(`${item.name} added${twin ? ' with its mirror twin' : ''}. Drag to place; Shift+drag changes height; T / R switch move and turn.`);
    return item;
  }
  const mainDeck = () => venueBuilt && venueBuilt.surfaces && venueBuilt.surfaces[0] || null;
  function addEffect(kind) {
    const key = EFFECTS[kind] ? kind : 'spark', deck = mainDeck(), [cx, cy] = viewCentre();
    const at = deck ? { x: clamp(cx, deck.x0 + 0.5, deck.x1 - 0.5), y: +(deck.y0 + 0.45).toFixed(2), z: deck.z } : { z: surfaceUnder({ x: cx, y: cy }) };
    return addItem('sfx', Object.assign({ name: nextName(EFFECTS[key].label), effect: key, reach: { spark: 3, co2: 6, flame: 4, pyro: 12, confetti: 9 }[key] }, at));
  }
  function makeRow(item, count, spread) {
    const n = Math.round(clamp(count, 2, 24)), w = clamp(spread, 0.5, 60), group = uid('group'), label = (EFFECTS[item.effect] || EFFECTS.spark).label;
    const used = new Set(layout.items.filter(i => i !== item).map(i => i.name)); let k = 1;
    const name = () => { while (used.has(`${label} ${k}`)) k++; used.add(`${label} ${k}`); return `${label} ${k}`; };
    const row = Array.from({ length: n }, (_, i) => { const c = Object.assign(clone(item), { id: i ? uid(item.type) : item.id, name: name(), x: +(-w / 2 + w * i / (n - 1)).toFixed(3), groupId: group }); delete c.twinId; return c; });
    commit(`Row of ${n}`, l => { const at = l.items.indexOf(item); l.items.splice(at < 0 ? l.items.length : at, at < 0 ? 0 : 1, ...row); });
    view.selection = new Set(row.map(c => c.id)); renderPanels(); requestFrame();
    say(`${n} × ${label} across ${w} m, grouped. Fire (P) shoots them in this view.`);
  }
  const swapSide = name => String(name).replace(/\b(left|right|Left|Right|LEFT|RIGHT|L|R)\b/g, w => ({ left: 'right', right: 'left', Left: 'Right', Right: 'Left', LEFT: 'RIGHT', RIGHT: 'LEFT', L: 'R', R: 'L' })[w] || w);
  function mirrorOf(item) {
    const twin = Object.assign(clone(item), { id: uid(item.type), name: swapSide(item.name) === item.name ? `${item.name} (mirror)` : swapSide(item.name), x: -item.x, twinId: item.id });
    MIRRORED.forEach(key => { if (Number.isFinite(Number(item[key]))) twin[key] = -Number(item[key]); });
    if (item.groupId) twin.groupId = `${item.groupId}-m`;
    return twin;
  }
  function syncTwins(items) {
    if (!view.symmetry) return;
    items.forEach(item => {
      const twin = item && item.twinId && itemById(item.twinId); if (!twin) return;
      Object.keys(item).forEach(key => { if (!['id', 'name', 'twinId', 'groupId', 'locked'].includes(key)) twin[key] = clone(item[key]); });
      twin.x = -item.x; MIRRORED.forEach(key => { if (Number.isFinite(Number(item[key]))) twin[key] = -Number(item[key]); });
    });
    staticDirty = true;
  }
  function mirrorSelection() {
    const items = [...view.selection].map(itemById).filter(i => i && !i.twinId);
    if (!items.length) return say('Select stage items without a twin to mirror them across the centre line.');
    const twins = items.map(mirrorOf);
    commit('Mirror', () => { items.forEach((item, i) => { item.twinId = twins[i].id; }); layout.items.push(...twins); });
    say(`${twins.length} mirror twin${twins.length === 1 ? '' : 's'} added. Turn on Live symmetry (L) to keep each pair in step.`);
  }
  function copySelection() {
    const items = [...view.selection].map(itemById).filter(Boolean);
    if (!items.length) return say('Select stage items to copy.');
    clipboard = items.map(clone); pasteCount = 0;
    say(`${items.length} item${items.length === 1 ? '' : 's'} copied. Ctrl+V pastes.`);
  }
  function pasteClipboard() {
    if (!clipboard.length) return say('Nothing copied yet: select items and press Ctrl+C.');
    pasteCount++;
    const ids = new Map(clipboard.map(item => [item.id, uid(item.type)])), groups = new Map();
    const copies = clipboard.map(item => {
      const copy = Object.assign(clone(item), { id: ids.get(item.id), name: nextName(item.name), x: item.x + pasteCount, y: item.y - pasteCount * 0.5 });
      copy.twinId = item.twinId && ids.has(item.twinId) ? ids.get(item.twinId) : undefined;
      if (item.groupId) { if (!groups.has(item.groupId)) groups.set(item.groupId, uid('group')); copy.groupId = groups.get(item.groupId); }
      if (!copy.twinId) delete copy.twinId;
      return copy;
    });
    commit('Paste', l => { l.items.push(...copies); });
    view.selection = new Set(copies.map(c => c.id)); renderPanels(); requestFrame();
  }
  function groupSelection(on) {
    const items = [...view.selection].map(itemById).filter(Boolean);
    if (on && items.length < 2) return say('Select two or more stage items to group them.');
    if (!items.length) return say('Select a group to ungroup it.');
    const groupId = uid('group');
    commit(on ? 'Group' : 'Ungroup', () => { items.forEach(item => { if (on) item.groupId = groupId; else delete item.groupId; }); });
    say(on ? `${items.length} items grouped: clicking one selects all. Ctrl+Shift+G ungroups.` : 'Ungrouped.');
  }
  function nextName(label) {
    const used = new Set(layout.items.map(item => item.name));
    if (!used.has(label)) return label;
    for (let i = 2; i < 999; i++) if (!used.has(`${label} ${i}`)) return `${label} ${i}`;
    return label;
  }
  function addPanelArc() {
    const group = uid('arc'), n = 9, radius = 3.7, cz = 4.2, cx = viewCentre()[0], panelH = 1.8, items = [];
    for (let i = 0; i < n; i++) {
      const a = Math.PI * (i / (n - 1)), x = cx - Math.cos(a) * radius, z = cz + Math.sin(a) * radius;
      items.push({ id: uid('screen'), type: 'screen', name: `Arc panel ${i + 1}`, groupId: group, x, y: 3.9, z: z - panelH / 2, rotationDeg: 0, w: 0.5, h: panelH, shape: 'pill', tiltDeg: Math.round(90 - a * 180 / Math.PI), curveDeg: 0, content: 'test', cabinetW: 0.25, cabinetH: 0.25 });
    }
    items.push({ id: uid('screen'), type: 'screen', name: 'Round centre screen', groupId: group, x: cx, y: 4.0, z: cz - 1.5, rotationDeg: 0, w: 3, h: 3, shape: 'round', tiltDeg: 0, curveDeg: 0, content: 'test', cabinetW: 0.5, cabinetH: 0.5 });
    commit('Add panel arc', l => { l.items.push(...items); });
    view.selection = new Set(items.map(item => item.id)); renderPanels(); requestFrame();
    say('Panel arc added: 9 pill panels around a round centre screen. Select one panel to change it.');
  }
  function addStandardStage() {
    const venue = Venue ? Venue.normalise({ type: 'outdoor' }) : null;
    const span = venue ? venue.roof.span : 18, roofH = venue ? venue.roof.height : 10.5, deckH = venue ? venue.deck.height : 1.4;
    const wingX = span / 2 + 0.35 + 0.8 + (venue ? venue.roof.wingWidth : 4.2) / 2;
    const items = [
      { type: 'truss', name: 'Front truss', x: 0, y: -3.8, z: roofH - 2.2, w: span - 1, size: 0.29 },
      { type: 'truss', name: 'Mid truss', x: 0, y: 0, z: roofH - 2, w: span - 1, size: 0.29 },
      { type: 'truss', name: 'Back truss', x: 0, y: 3.4, z: roofH - 1.8, w: span - 1, size: 0.29 },
      { type: 'line-array', name: 'PA left', x: -wingX, y: -5.4, z: roofH * 0.78, boxes: 10 },
      { type: 'line-array', name: 'PA right', x: wingX, y: -5.4, z: roofH * 0.78, boxes: 10 },
      { type: 'booth', name: 'DJ booth', x: 0, y: 1.2, z: deckH, w: 2.4, d: 1, h: 1.1 },
      { type: 'distro', name: 'Power distro', x: span / 2 - 1.5, y: 5.2, phases: 3, amps: 63 }
    ];
    if (!gridWalls().length) items.push({ type: 'screen', name: 'Main LED screen', x: 0, y: 4.2, z: deckH + 0.6, w: 9, h: 5.0625 });
    const made = items.map(spec => Object.assign({ id: uid(spec.type), z: 0, rotationDeg: 0 }, clone(TYPES[spec.type].defaults), spec));
    made[3].twinId = made[4].id; made[4].twinId = made[3].id;
    commit('Start with a standard stage', l => { l.items.push(...made); if (venue) l.venue = Object.assign(venue, { deck: Object.assign(venue.deck, { across: 7, deep: 9 }) }); });
    view.selection.clear(); renderPanels(); setView('orbit'); frameAll();
    say('Standard stage added: roof on towers, PA wings, subwoofers, monitors, 14 × 9 m deck, barrier, FOH and crowd.');
  }
  /* A new seating block of one layout, where the view is looking, on the floor or on the deck under it. */
  function addSeating(layoutName) {
    if (!Seating) return say('Seating is not part of this copy of SHOWAVE.', 'bad');
    const settings = Seating.fresh(layoutName), label = (Seating.LAYOUTS.find(l => l[0] === settings.layout) || ['', 'Seating'])[1], [cx, cy] = viewCentre();
    const item = addItem('seating', Object.assign(settings, { name: nextName(label), z: surfaceUnder({ x: cx, y: cy }) }));
    if (item) { const c = Seating.counts(Seating.plan(item)); say(`${item.name} added: ${c.seats} seats${c.tables ? `, ${c.tables} table${c.tables === 1 ? '' : 's'}` : ''}. The seats face the way the block is turned; its settings are in the side panel.`); }
    return item;
  }
  /* A conference to start from: an indoor hall, a low stage with steps, a digital podium, a high table, an LED backdrop
     and two side screens, a VIP row and theatre rows with a centre aisle. Every part is an item the Stage already has. */
  function addConference() {
    if (!Seating) return say('Seating is not part of this copy of SHOWAVE.', 'bad');
    const deckH = 0.6, deckW = 12, deckD = 4, front = -deckD / 2;
    const venue = Venue ? Venue.normalise({ type: 'indoor', deck: { module: '2x1', across: 6, deep: 4, height: deckH, front: 'rect', stairs: true, monitors: false },
      hall: { width: 32, depth: 46, height: 7, walls: true, wallColor: '#b79f84' }, audience: { kind: 'none', count: 0, depth: 30, barrier: false, foh: false, subs: false, delayTowers: false } }) : null;
    const seat = (layoutName, more) => Object.assign({ type: 'seating' }, Seating.fresh(layoutName), more);
    const items = [
      { type: 'screen', name: 'Stage backdrop screen', x: 0, y: deckD / 2 - 0.35, z: deckH + 0.35, w: 7, h: 3.9375 },
      { type: 'screen', name: 'Side screen left', x: -(deckW / 2 + 3.4), y: 0.6, z: 1.9, w: 4, h: 2.25, rotationDeg: 12 },
      { type: 'screen', name: 'Side screen right', x: deckW / 2 + 3.4, y: 0.6, z: 1.9, w: 4, h: 2.25, rotationDeg: -12 },
      { type: 'digital-podium', name: 'Digital podium', x: -4.2, y: front + 0.9, z: deckH },
      seat('classroom', { name: 'High table', x: 1.6, y: 0.1, z: deckH, rotationDeg: 180, rows: 1, tables: 2, perTable: 3, aisles: 0, fill: 100 }),
      seat('vip', { name: 'VIP front row', x: 0, y: front - 3.2, sofas: 4, perSofa: 2, fill: 100 }),
      seat('theatre', { name: 'Theatre rows', x: 0, y: front - 11.2, rows: 12, seats: 20, aisles: 1 })
    ];
    const made = items.map(spec => Object.assign({ id: uid(spec.type), z: 0, rotationDeg: 0 }, clone(TYPES[spec.type].defaults), spec));
    made[1].twinId = made[2].id; made[2].twinId = made[1].id;
    commit('Start with a standard conference', l => { l.items.push(...made); if (venue) l.venue = venue; });
    view.selection.clear(); renderPanels(); setView('orbit'); frameAll();
    say(`Standard conference added: hall, 12 × 4 m stage with steps, digital podium, high table, backdrop and two side screens, VIP row and theatre rows: ${countSeating().seats} seats.`);
  }
  /* Starting points (kit welcome): a venue and a list of items added in one step, each made of things the Stage has. */
  const seatBlock = (layoutName, more) => Object.assign({ type: 'seating' }, Seating.fresh(layoutName), more);
  const hallVenue = (across, deep, height, hall) => ({ type: 'indoor', deck: { module: '2x1', across, deep, height, front: 'rect', stairs: true, monitors: false },
    hall: Object.assign({ walls: true, wallColor: '#b79f84' }, hall), audience: { kind: 'none', count: 0, depth: 30, barrier: false, foh: false, subs: false, delayTowers: false } });
  function startFrom(reason, venueSpec, specs, message) {
    const venue = Venue ? Venue.normalise(venueSpec) : null;
    const made = specs.map(spec => Object.assign({ id: uid(spec.type), z: 0, rotationDeg: 0 }, clone(TYPES[spec.type].defaults), spec));
    commit(reason, l => { l.items.push(...made); if (venue) l.venue = venue; });
    view.selection.clear(); renderPanels(); setView('orbit'); frameAll();
    say(message(countSeating()));
    return made;
  }
  /* A gala dinner or awards night: a stage with steps, the digital podium, a backdrop screen, a dance floor and rounds. */
  function addGala() {
    if (!Seating) return say('Seating is not part of this copy of SHOWAVE.', 'bad');
    const deckH = 0.8, deckD = 4, front = -deckD / 2;
    const rounds = seatBlock('banquet', { name: 'Dinner tables', x: 0, across: 5, deep: 4, perTable: 10, fill: 90 }), plan = Seating.plan(rounds);
    rounds.y = +(front - 4.6 - plan.d / 2).toFixed(2);
    return startFrom('Start with a gala dinner', hallVenue(5, 4, deckH, { width: 34, depth: 46, height: 7 }), [
      { type: 'screen', name: 'Stage backdrop screen', x: 0, y: deckD / 2 - 0.35, z: deckH + 0.35, w: 7, h: 3.9375 },
      { type: 'digital-podium', name: 'Digital podium', x: -3.4, y: front + 0.9, z: deckH },
      { type: 'platform', name: 'Dance floor', x: 0, y: front - 2.4, w: 8, d: 3.6, h: 0.06 },
      rounds
    ], t => `Gala dinner added: hall, 10 × 4 m stage with steps, digital podium, backdrop screen, dance floor and ${plan.tables.length} round tables: ${t.seats} seats.`);
  }
  /* A launch or a signing: a small stage, a launch screen, the digital plinth, a signing table, a VIP row and guest rows. */
  function addLaunch() {
    if (!Seating) return say('Seating is not part of this copy of SHOWAVE.', 'bad');
    const deckH = 0.5, deckD = 4, front = -deckD / 2;
    const rows = seatBlock('theatre', { name: 'Guest rows', x: 0, rows: 6, seats: 14, aisles: 1 }), plan = Seating.plan(rows);
    rows.y = +(front - 5.4 - plan.d / 2).toFixed(2);
    return startFrom('Start with a launch or signing', hallVenue(4, 4, deckH, { width: 24, depth: 32, height: 6 }), [
      { type: 'screen', name: 'Launch screen', x: 0, y: deckD / 2 - 0.35, z: deckH + 0.35, w: 5.5, h: 3.09375 },
      { type: 'digital-plinth', name: 'Digital plinth', x: -2.6, y: front + 1, z: deckH },
      seatBlock('classroom', { name: 'Signing table', x: 1.4, y: 0, z: deckH, rotationDeg: 180, rows: 1, tables: 1, perTable: 3, aisles: 0, fill: 100 }),
      seatBlock('vip', { name: 'VIP front row', x: 0, y: front - 3.2, sofas: 3, perSofa: 2, fill: 100 }),
      rows
    ], t => `Launch or signing added: hall, 8 × 4 m stage with steps, launch screen, digital plinth, signing table, VIP row and guest rows: ${t.seats} seats.`);
  }
  /* A wedding reception: the high table on the stage facing the guests, a backdrop screen, a DJ booth, a dance floor and rounds. */
  function addWedding() {
    if (!Seating) return say('Seating is not part of this copy of SHOWAVE.', 'bad');
    const deckH = 0.5, deckW = 10, deckD = 4, front = -deckD / 2;
    const rounds = seatBlock('banquet', { name: 'Guest tables', x: 0, across: 5, deep: 3, perTable: 10, fill: 90 }), plan = Seating.plan(rounds);
    rounds.y = +(front - 6.6 - plan.d / 2).toFixed(2);
    return startFrom('Start with a wedding reception', hallVenue(5, 4, deckH, { width: 34, depth: 42, height: 7 }), [
      { type: 'screen', name: 'Stage backdrop screen', x: 0, y: deckD / 2 - 0.35, z: deckH + 0.35, w: 7, h: 3.9375 },
      seatBlock('classroom', { name: 'High table', x: 0, y: 0.2, z: deckH, rotationDeg: 180, rows: 1, tables: 3, perTable: 3, aisles: 0, fill: 100, chair: 'covered', chairColor: '#f4f1ea', clothColor: '#ffffff' }),
      { type: 'booth', name: 'DJ booth', x: -(deckW / 2 + 2.4), y: front + 0.4, z: 0, w: 2.4, d: 1, h: 1.1 },
      { type: 'platform', name: 'Dance floor', x: 0, y: front - 3.4, w: 9, d: 5, h: 0.06 },
      rounds
    ], t => `Wedding reception added: hall, stage with the high table, backdrop screen, DJ booth, dance floor and ${plan.tables.length} guest tables: ${t.seats} seats.`);
  }
  /* Template halls (showave-venue-halls, 2026-11-26): real venues measured by DVI, copied from its asset library into
     showave-venue-models/ (hall.glb + hall.web.json, listed in index.json) by tools/sync-dvi-fixture-models.py. A hall
     comes in as a 3D model item with its own stage block at the Stage's centre (where lights and items expect the
     stage), no parametric hall or deck, Stage's own editable seating on the hall's free floor, and the hall's default
     viewpoint. Everything comes from the hall's .web.json, so new halls need no code. The hall file is read from
     SHOWAVE's own files, so a placed hall comes back after reopening without the equipment library. */
  const HALL_FOLDER = 'showave-venue-models/';
  const venueHalls = { index: null, meta: new Map(), loading: new Map() };
  const hallFeatures = meta => Object.values(meta && meta.features || {}).flat().filter(f => f && Array.isArray(f.x_m) && Array.isArray(f.y_m) && Array.isArray(f.z_m));
  async function hallsLoad() {
    try {
      const response = await fetch(HALL_FOLDER + 'index.json', { cache: 'no-cache' });
      const doc = response.ok ? await response.json() : null;
      venueHalls.index = doc && doc.halls && typeof doc.halls === 'object' ? doc.halls : {};
      await Promise.all(Object.entries(venueHalls.index).map(async ([id, entry]) => {
        try { const r = await fetch(HALL_FOLDER + entry.json, { cache: 'no-cache' }); if (r.ok) venueHalls.meta.set(id, await r.json()); } catch (_) { /* that hall is left out */ }
      }));
    } catch (_) { venueHalls.index = {}; }
    renderHallButtons(); staticDirty = true; requestFrame();
    return hallRestoreMissing();
  }
  /* DVI's own seating layouts for a hall, as the sync script read them from the hall's layout files. */
  const hallLayouts = entry => (entry && Array.isArray(entry.layouts) ? entry.layouts : []).filter(l => l && /^[a-z0-9-]{1,40}$/.test(String(l.id)) && (l.kind === 'theatre' || l.kind === 'banquet') && Array.isArray(l.places) && l.places.length);
  function renderHallButtons() {
    const list = Object.entries(venueHalls.index || {}).filter(([id]) => venueHalls.meta.has(id));
    const icon = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 13.5h12M3 13.5V6l5-3 5 3v7.5M6 13.5v-3h4v3"/></svg>';
    const button = (id, entry, [style, label, tip], attr, menu) => `<button type="button" ${menu ? 'role="menuitem" ' : ''}${attr}="hall:${safe(id)}:${safe(style)}" title="${safe(entry.title)}: DVI's measured hall with its own stage, ${safe(tip)}">${menu ? '' : icon}${safe(entry.title)} · ${safe(label)}</button>`;
    const styles = entry => (hallLayouts(entry).length
      ? hallLayouts(entry).map(l => [l.id, String(l.title || l.id).toLowerCase(), `and DVI's own ${String(l.title || l.id).toLowerCase()} layout as editable seating, chair for chair`])
      : [['theatre', 'theatre', 'and editable theatre rows on its free floor'], ['banquet', 'banquet', 'and editable round tables on its free floor']]).concat([['empty', 'empty floor', 'with its floor left clear']]);
    const starts = byId('stageHallStarts'), menu = byId('stageHallTemplates');
    if (starts) starts.innerHTML = list.map(([id, e]) => styles(e).map(st => button(id, e, st, 'data-start')).join('')).join('');
    if (menu) menu.innerHTML = list.map(([id, e]) => styles(e).map(st => button(id, e, st, 'data-add', true)).join('')).join('');
  }
  /* What is measured and what is not, from the hall's own description. */
  function hallAccuracy(meta) {
    if (!meta) return '';
    if (typeof meta.accuracy === 'string' && meta.accuracy.trim()) return meta.accuracy.trim();
    const f = meta.features || {}, measured = [], partly = [];
    Object.entries(f).forEach(([key, value]) => {
      const bases = (Array.isArray(value) ? value : [value]).map(v => String(v && v.basis || '').trim()).filter(Boolean), name = key.replace(/_/g, ' ');
      if (!bases.length || key === 'seating') return;
      if (bases.every(b => /^DVI's measured model$/i.test(b))) measured.push(name); else if (bases.some(b => /measured/i.test(b))) partly.push(name);
    });
    const seats = f.seating && /estimate/i.test(String(f.seating.basis || ''));
    return [measured.length ? `Measured by DVI: ${measured.join(', ')}` : '', partly.length ? `partly measured: ${partly.join(', ')}` : '', seats ? 'seat counts and layouts are estimates' : ''].filter(Boolean).join('; ');
  }
  function hallModel(id) {
    const entry = venueHalls.index && venueHalls.index[id];
    if (!entry) return Promise.reject(new Error('that hall is not part of this copy of SHOWAVE'));
    let pending = venueHalls.loading.get(id);
    if (!pending) {
      pending = (async () => {
        const response = await fetch(HALL_FOLDER + entry.glb + '?v=' + entry.sha256, { cache: 'force-cache' });
        if (!response.ok) throw new Error(`the hall file answered ${response.status}`);
        const bytes = new Uint8Array(await response.arrayBuffer()), model = Models.parseGLB(bytes, entry.title);
        model.hash = Models.hashBytes(bytes); model.bytes = bytes.byteLength;
        const info = registerModel(model); info.venue = id;
        return info;
      })();
      venueHalls.loading.set(id, pending); pending.catch(() => venueHalls.loading.delete(id));
    }
    return pending;
  }
  /* Maps a point of the hall file (x across, z from the stage wall, glTF axes) to the Stage for a placed hall item. */
  function hallPoint(item, x, z) {
    const met = modelMetrics(item), a = rad(item.rotationDeg || 0), u = x * met.k - met.centre[0], v = -z * met.k - met.centre[1];
    return [item.x + u * Math.cos(a) - v * Math.sin(a), item.y + u * Math.sin(a) + v * Math.cos(a)];
  }
  /* Flat parts of a placed hall that items stand on (its stage block, apron): not raked tiers, not high decks. */
  function hallSurfaces(item) {
    const meta = item.model && item.model.venue ? venueHalls.meta.get(item.model.venue) : null; if (!meta) return [];
    const k = modelMetrics(item).k;
    return hallFeatures(meta).filter(f => !/raked/i.test(String(f.what || '')) && f.y_m[1] < 1.5 && f.y_m[1] > 0.02).map(f => {
      const c = [hallPoint(item, f.x_m[0], f.z_m[0]), hallPoint(item, f.x_m[1], f.z_m[1]), hallPoint(item, f.x_m[0], f.z_m[1]), hallPoint(item, f.x_m[1], f.z_m[0])];
      return { x0: Math.min(...c.map(q => q[0])), x1: Math.max(...c.map(q => q[0])), y0: Math.min(...c.map(q => q[1])), y1: Math.max(...c.map(q => q[1])), z: (item.z || 0) + f.y_m[1] * k };
    });
  }
  async function hallRestoreMissing() {
    const waiting = layout.items.filter(i => i.type === 'model' && i.model && i.model.venue && !modelStore.has(i.model.hash));
    if (!waiting.length || !Models || !venueHalls.index) return 0;
    let restored = 0;
    for (const id of [...new Set(waiting.map(i => i.model.venue))]) {
      try {
        const info = await hallModel(id), stale = waiting.filter(i => i.model.venue === id && i.model.hash !== info.hash);
        if (stale.length) commit(`Relink ${info.name}`, () => stale.forEach(i => { i.model = clone(info); }), { noHistory: true });
        restored++;
      } catch (error) { say(`${(venueHalls.index[id] || {}).title || 'A hall'} could not be read: ${error.message}`, 'bad'); }
    }
    if (restored) { staticDirty = true; renderPanels(); requestFrame(); }
    return restored;
  }
  async function addHall(id, style) {
    if (!Models || !Seating) return say('Template halls need the 3D model reader and seating, which are not part of this copy of SHOWAVE.', 'bad');
    if (!venueHalls.index) await hallsLoad();
    const entry = venueHalls.index[id], meta = venueHalls.meta.get(id);
    if (!entry || !meta) return say('That hall is not part of this copy of SHOWAVE.', 'bad');
    let info;
    try { say(`Reading ${entry.title}…`); info = await hallModel(id); } catch (error) { return say(`${entry.title} could not be read: ${error.message}`, 'bad'); }
    const f = meta.features || {}, room = meta.room || {}, stageBlock = f.house_stage || null, seating = f.seating || {};
    const b = info.bounds, centre = [(b[0] + b[3]) / 2, (b[1] + b[4]) / 2];
    /* The hall's origin goes where its stage block's centre lands on the Stage's centre (x, y = 0). */
    const ox = stageBlock ? -(stageBlock.x_m[0] + stageBlock.x_m[1]) / 2 : 0, oy = stageBlock ? (stageBlock.z_m[0] + stageBlock.z_m[1]) / 2 : 0;
    const hall = { type: 'model', name: entry.title, model: clone(info), x: +(ox + centre[0]).toFixed(3), y: +(oy + centre[1]).toFixed(3), z: 0, unit: 'm', up: 'y', fitH: 0 };
    /* Free floor: in front of the stage block and apron, between the raked tiers, inside the walls. */
    const fx = room.floor_x_m || (f.floor && f.floor.x_m) || [-15, 15], fz = room.floor_z_m || (f.floor && f.floor.z_m) || [-15, 15];
    const fronts = [stageBlock, f.house_stage_apron].filter(Boolean).map(k => k.z_m[1]);
    const front = (fronts.length ? Math.max(...fronts) : fz[0]) + 1.2;
    let back = fz[1] - 1, left = fx[0] + 1, right = fx[1] - 1;
    hallFeatures(meta).filter(k => /raked|tier/i.test(String(k.what || ''))).forEach(k => {
      if (!(k.z_m[1] > front && k.z_m[0] < back)) return;
      const cx = (k.x_m[0] + k.x_m[1]) / 2;
      if (k.x_m[0] < 0 && k.x_m[1] > 0) back = Math.min(back, k.z_m[0] - 0.8);
      else if (cx < 0) left = Math.max(left, k.x_m[1] + 0.8); else right = Math.min(right, k.x_m[0] - 0.8);
    });
    /* A free floor stated by the hall wins; else the area DVI's own layout files use (tiers are outer bounds only). */
    const free = f.free_floor && Array.isArray(f.free_floor.x_m) && Array.isArray(f.free_floor.z_m) ? f.free_floor : entry.layout_floor && Array.isArray(entry.layout_floor.x_m) ? entry.layout_floor : null;
    if (free) { left = Math.max(fx[0] + 0.5, free.x_m[0]); right = Math.min(fx[1] - 0.5, free.x_m[1]); back = Math.min(fz[1] - 0.5, free.z_m[1]); }
    const width = Math.max(4, right - left), depth = Math.max(4, back - front);
    const fit = candidate => { const p = Seating.plan(candidate); return p.w <= width && p.d <= depth ? p : null; };
    let block = null, plan = null;
    const own = hallLayouts(entry).find(l => l.id === style);
    if (['hr-conference','dinner-show'].includes(style)) hall.conferenceFit = true;
    hall.dinnerShow = style === 'dinner-show';
    if (style === 'empty') { /* the hall with its floor left clear */ }
    else if (own) {
      /* DVI's own layout, chair for chair (or table for table): its places map from the hall file to the Stage, and the
         block sits at their centre, so it moves and turns as one editable block. */
      const pts = own.places.map(q => [+q[0] + ox, -q[1] + oy, +q[2] || 0]), xs = pts.map(q => q[0]), ys = pts.map(q => q[1]);
      const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2, colours = {};
      Object.entries(own.colours || {}).forEach(([k, v]) => { if (['chairColor', 'padColor', 'clothColor'].includes(k) && hexRgb(v)) colours[k] = String(v).toLowerCase(); });
      const extra = own.kind === 'banquet' ? { perTable: Math.round(clamp(own.per_table || seating.banquet_seats_per_table || 10, 2, 12)), tableD: +clamp(own.table_d || 1.8, 0.9, 2.4).toFixed(2) } : {};
      block = seatBlock(own.kind, Object.assign({ name: `${own.title || 'Seating'} layout`, fill: hall.conferenceFit ? 0 : 100, dinnerShow: hall.dinnerShow, conferenceFit: hall.conferenceFit === true, places: pts.map(q => [+(q[0] - cx).toFixed(3), +(q[1] - cy).toFixed(3), +q[2].toFixed(4)]) }, extra, colours));
      ['rows', 'seats', 'aisles', 'aisleW', 'seatPitch', 'rowPitch', 'across', 'deep', 'gap'].forEach(k => { delete block[k]; });
      block.x = +cx.toFixed(3); block.y = +cy.toFixed(3);
    } else if (style === 'banquet') {
      const cap = Math.max(1, Number(seating.banquet_layout_round_tables) || 40), per = Number(seating.banquet_seats_per_table) || 10;
      let best = null;
      for (let across = 1; across <= 20; across++) for (let deep = 1; deep <= 20; deep++) {
        if (across * deep > cap) continue;
        const candidate = seatBlock('banquet', { name: 'Banquet rounds', across, deep, perTable: per, fill: 100 }), p = fit(candidate);
        if (p && (!best || across * deep > best.n)) best = { n: across * deep, candidate, p };
      }
      if (best) { block = best.candidate; plan = best.p; }
    } else {
      const proto = Seating.fresh('theatre'), aisles = width > 14 ? 2 : 1;
      const seats = Math.max(2, Math.floor((width - aisles * proto.aisleW) / proto.seatPitch)), cap = Number(seating.theatre_layout_chairs) || Infinity, rows = Math.max(1, Math.min(Math.floor(depth / proto.rowPitch), Math.ceil(cap / seats)));
      for (let n = seats; n >= 2 && !block; n--) { const candidate = seatBlock('theatre', { name: 'Theatre rows', rows, seats: n, aisles }), p = fit(candidate); if (p) { block = candidate; plan = p; } }
    }
    const specs = [hall];
    if (block && plan) { block.x = +((left + right) / 2 + ox).toFixed(2); block.y = +(-front + oy - plan.d / 2).toFixed(2); }
    if (block) specs.push(block);
    const note = hallAccuracy(meta);
    const estimate = own ? ` It is DVI's own ${String(own.title || own.id).toLowerCase()} layout for this hall, chair for chair.` : style === 'empty' ? '' : style === 'banquet'
      ? (seating.banquet_layout_round_tables ? ` The hall's own banquet layout has ${seating.banquet_layout_round_tables} rounds of ${seating.banquet_seats_per_table || 10} (an estimate).` : '')
      : (seating.theatre_layout_chairs ? ` The hall's own theatre layout has ${seating.theatre_layout_chairs} chairs on the floor${seating.fixed_seats ? ` and ${seating.fixed_seats} fixed seats` : ''} (estimates).` : '');
    startFrom(`Start in ${entry.title}`, { type: 'none' }, specs, t => `${entry.title} added as a template hall with ${block ? `${Seating.counts(Seating.plan(block)).seats} editable seats on its ${own ? 'floor' : 'free floor'}` : style === 'empty' ? 'its floor left clear' : 'no seating (its free floor is too small)'}.${estimate}${note ? ` ${note}.` : ''}`);
    /* Open on the hall's own default viewpoint. */
    const cams = meta.viewpoints && Array.isArray(meta.viewpoints.cameras) ? meta.viewpoints.cameras : [], cam = own?.camera || cams.find(c => c.default) || cams[0];
    if (cam && Array.isArray(cam.position_m) && Array.isArray(cam.forward)) {
      const p = cam.position_m, fw = cam.forward, l = Math.hypot(fw[0], fw[1], fw[2]) || 1, eye = [p[0] + ox, -p[2] + oy, p[1]], dir = [fw[0] / l, -fw[2] / l, fw[1] / l], dist = 14;
      const target = [eye[0] + dir[0] * dist, eye[1] + dir[1] * dist, eye[2] + dir[2] * dist], d = [eye[0] - target[0], eye[1] - target[1], eye[2] - target[2]];
      cameraTween = null;
      Object.assign(camera, { productionFov: cam.fov || 0, target, dist, pitch: Math.asin(d[2] / dist) * 180 / Math.PI, yaw: Math.atan2(d[0], -d[1]) * 180 / Math.PI, ortho: false, preset: 'audience' });
      markView('audience'); requestFrame();
    }
    if (hall.dinnerShow) selectDinnerCue(0);
    return info;
  }
  /* Opens or closes the start page. Opened from the View menu it shows over a stage that already has things on it. */
  function workspaceHome() {
    const owner = window.frameElement?.ownerDocument.defaultView;
    return owner?.OpenLiveWorkspaceHost?.current() === 'stage' ? owner.OpenLiveStartSplash : null;
  }

  function openStartPage() {
    const home = workspaceHome();
    if (!home) return setWelcome(true);
    setWelcome(false);
    home.showSplash();
    return true;
  }

  function openEmptyStageHome() {
    if (byId('stageEmpty').hidden || welcomeAsked || welcomeClosed || !workspaceHome()) return;
    setWelcome(false);
  }

  // A preloaded Stage must wait until its workspace is visible. The next
  // frame also lets the workspace switch finish closing the previous Home.
  window.addEventListener('showave:workspace-visibility', event => {
    if (event.detail?.active) requestAnimationFrame(openEmptyStageHome);
  });
  window.addEventListener('pageshow', () => requestAnimationFrame(openEmptyStageHome));

  function setWelcome(open) {
    welcomeAsked = !!open; welcomeClosed = !open;
    renderStatus();
    if (open) { const first = byId('stageEmptyStart'); if (first) first.focus(); }
    return welcomeAsked;
  }
  /* The Grid Tool lays the screens out and sends them here; from inside SHOWAVE this goes to it. */
  function openGridTool() {
    try { const host = hostWindow(), hub = host && host.OpenLiveWorkspaceHost; if (hub && typeof hub.activate === 'function') { hub.activate('grid'); say('In the Grid Tool, lay out your screens and use Send to put them on the Stage.'); return true; } } catch (_) {}
    say('Open the Grid Tool inside SHOWAVE, lay out your screens and use Send: they appear on the Stage.');
    return false;
  }
  function duplicateSelection(offset) {
    const items = [...view.selection].map(itemById).filter(Boolean);
    if (!items.length) return say('Select a stage item to duplicate. Lights are patched in GSL5.');
    const shift = offset == null ? 1 : offset, groups = new Map();
    const copies = items.map(item => {
      const c = Object.assign(clone(item), { id: uid(item.type), name: nextName(item.name), x: item.x + shift, y: item.y }); delete c.twinId;
      if (item.groupId) { if (!groups.has(item.groupId)) groups.set(item.groupId, uid('group')); c.groupId = groups.get(item.groupId); }
      return c;
    });
    commit('Duplicate', l => { l.items.push(...copies); });
    view.selection = new Set(copies.map(c => c.id)); renderPanels(); requestFrame();
    return copies;
  }
  function deleteSelection() {
    let ids = [...view.selection].filter(id => itemById(id));
    const others = view.selection.size - ids.filter(Boolean).length;
    if (!ids.length) return say(others ? 'Lights are removed in GSL5 Patch; Grid Tool screens in the Grid Tool.' : 'Nothing selected.');
    if (view.symmetry) ids = ids.concat(ids.map(id => itemById(id).twinId).filter(Boolean));
    commit('Delete', l => { l.items = l.items.filter(item => !ids.includes(item.id)); l.items.forEach(item => { if (item.twinId && ids.includes(item.twinId)) delete item.twinId; }); });
    view.selection.clear(); renderPanels(); requestFrame();
    say(`${ids.length} item${ids.length === 1 ? '' : 's'} deleted.${others ? ' Lights and Grid Tool screens stay; edit them in GSL5 or the Grid Tool.' : ''}`);
  }

  /* ------------------------------------------------------------------ hanging lights & rig focus */
  function lightTypeOptions() {
    const own = [...rig.profiles.values()].map(p => ({ id: p.id, label: `${p.manufacturer ? p.manufacturer + ' · ' : ''}${p.name}${p.mode ? ' · ' + p.mode : ''}` }));
    const builtIn = Engine && Engine.profiles ? Object.values(Engine.profiles).map(p => ({ id: p.id, label: `${p.manufacturer || 'Generic'} · ${p.name}` })) : [];
    const samples = Samples ? Samples.profiles.filter(p => !/control|test/i.test(String(p.source && p.source.category))).map(p => ({ id: p.id, label: p.name, group: p.source && p.source.category })) : [];
    return { own, builtIn, samples };
  }
  function deckItem() {
    const s = mainDeck();
    return s ? { id: 'venue', type: 'platform', name: 'Main deck', x: (s.x0 + s.x1) / 2, y: (s.y0 + s.y1) / 2, z: 0, rotationDeg: 0, w: s.x1 - s.x0, d: s.y1 - s.y0, h: s.z } : null;
  }
  function fixturesOnItem(item) {
    if (!item || !rig.fixtures.length) return [];
    return rig.fixtures.filter(f => {
      const p = pending.get(f.id) || f.position;
      if (item.type === 'truss') return Math.abs(p.z - item.z) < 1.0 && Math.abs(p.y - item.y) < 1.2 && Math.abs(p.x - item.x) <= item.w / 2 + 0.8;
      if (item.type === 'truss-circle') return Math.abs(p.z - item.z) < 1.0 && Math.abs(Math.hypot(p.x - item.x, p.y - item.y) - item.w / 2) < 1.2;
      if (item.type === 'platform') return Math.abs(p.z - item.h) < 1.0 && p.x >= item.x - item.w / 2 - 0.5 && p.x <= item.x + item.w / 2 + 0.5;
      if (item.type === 'truss-tower') return Math.hypot(p.x - item.x, p.y - item.y) < 1.2;
      return false;
    }).sort((a, b) => a.position.x - b.position.x);
  }
  function applyRigFocus(item, preset) {
    const list = fixturesOnItem(item);
    if (!list.length) return say('No GSL5 fixtures found on this structure yet.', 'bad');
    commit(`Focus ${item.name} (${preset})`, l => {
      const n = list.length;
      list.forEach((f, i) => {
        const u = n > 1 ? i / (n - 1) - 0.5 : 0;
        const pref = Object.assign({}, l.lights[f.id] || {});
        if (preset === 'fan') { pref.aimPanDeg = Math.round(u * 48); pref.aimTiltDeg = -45; }
        else if (preset === 'converge') { pref.aimPanDeg = Math.round(-clamp(f.position.x * 4, -42, 42)); pref.aimTiltDeg = -58; }
        else if (preset === 'cross') { pref.aimPanDeg = f.position.x < 0 ? 28 : -28; pref.aimTiltDeg = -48; }
        else if (preset === 'audience') { pref.aimPanDeg = 0; pref.aimTiltDeg = -18; }
        else if (preset === 'sky') { pref.aimPanDeg = Math.round(u * 30); pref.aimTiltDeg = 22; }
        else { delete pref.aimPanDeg; delete pref.aimTiltDeg; }
        l.lights[f.id] = pref;
      });
    });
    say(`Applied "${preset}" Stage aim to ${list.length} fixture${list.length === 1 ? '' : 's'} on ${item.name}. (Movers follow GSL5 Pan/Tilt.)`, 'good');
  }
  /* Where n lights go on an item that takes lights, as Hang lights has always placed them. */
  function hangPositions(item, n, spread) {
    const positions = [], base = itemBase(item);
    if (item.type === 'truss') {
      const span = spread ? Math.min(spread, item.w) : item.w, margin = spread ? 0 : Math.min(0.6, item.w / (n + 1));
      for (let i = 0; i < n; i++) { const x = n === 1 ? 0 : -span / 2 + margin + (span - 2 * margin) * i / (n - 1); positions.push(M.transformPoint(base, [x, 0, -0.32])); }
    } else if (item.type === 'truss-circle') {
      for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; positions.push(M.transformPoint(base, [Math.cos(a) * item.w / 2, Math.sin(a) * item.w / 2, -0.32])); }
    } else if (item.type === 'platform') {
      const span = spread ? Math.min(spread, item.w) : Math.max(0, item.w - 1);
      for (let i = 0; i < n; i++) { const x = n === 1 ? 0 : -span / 2 + span * i / (n - 1); positions.push(M.transformPoint(base, [x, -item.d / 2 + 0.35, item.h + 0.15])); }
    } else if (item.type === 'truss-tower') {
      for (let i = 0; i < n; i++) positions.push(M.transformPoint(base, [0, -0.35, Math.max(0.6, item.h - 0.6 - i * 0.9)]));
    } else return null;
    return positions;
  }
  function hangLights(item, profileId, quantity, across) {
    const n = Math.round(clamp(quantity, 1, 48)), spread = Number(across) > 0 ? Number(across) : 0;
    const positions = hangPositions(item, n, spread);
    if (!positions) { say('Select a truss, circle truss, tower or platform to place lights on.', 'bad'); return Promise.resolve({ ok: false, message: 'Select a truss, circle truss, tower or platform to place lights on.' }); }
    return patchLights({ profileId, positions, where: item.name, mount: item.type === 'platform' || item.type === 'truss-tower' ? 'floor' : 'hang', yawDeg: item.rotationDeg || 0 });
  }
  /* One placement = one patch in GSL5 (next free address, no clashes, refused while output is armed, in GSL5's own
     words) and one undo step here. Lights are named onward from those of the same type (gsl5-stage-link.js). */
  var placeBusy = false;
  async function patchLights(o) {
    let clamped = 0;
    const spec = o.positions.map(p => {
      const q = { x: clamp(p[0], ...GSL5_LIMITS.x), y: clamp(p[1], ...GSL5_LIMITS.y), z: clamp(p[2], ...GSL5_LIMITS.z) };
      if (Math.abs(q.x - p[0]) > 1e-6 || Math.abs(q.y - p[1]) > 1e-6) clamped++;
      return q;
    });
    const request = { profileId: o.profileId, quantity: spec.length, positions: spec, name: '', continueNames: true };
    const tell = detail => { try { global.dispatchEvent(new CustomEvent('showave-stage:placed', { detail })); } catch (_) { /* nobody listens */ } };
    placeBusy = true; placeEmit();
    say(`Asking GSL5 to patch ${spec.length} light${spec.length === 1 ? '' : 's'}…`);
    let result;
    try { result = await ask('patch', { spec: request }); } finally { placeBusy = false; }
    if (!result.ok) { say(result.message || 'GSL5 did not patch the lights.', 'bad'); tell({ ok: false, message: result.message || 'GSL5 did not patch the lights.' }); placeEmit(); return result; }
    const ids = (result.fixtureIds || []).map(String);
    recordPlacement(ids, request, o.mount, o.yawDeg, `Add ${ids.length} light${ids.length === 1 ? '' : 's'}`);
    models.clear();
    say(`GSL5 patched ${result.count} light${result.count === 1 ? '' : 's'} on ${o.where}. Ctrl+Z takes ${result.count === 1 ? 'it' : 'them'} out again.${clamped ? ` ${clamped} kept inside GSL5's X ±10 m, Y ±6 m area.` : ''}`, 'good');
    post({ kind: 'rig' });
    tell({ ok: true, count: result.count, fixtureIds: ids, where: o.where, clamped });
    placeEmit();
    return result;
  }
  /* Undo and redo of a placement: the history entry pushed with it is kept, so a placement is undone only while it is
     the last thing done here. Undo takes its lights out of GSL5 (refused while output is armed, as GSL5 words it); redo
     patches the same lights again. */
  var placements = [], unplaced = [];
  function recordPlacement(ids, request, mount, yawDeg, reason) {
    commit(reason, l => { ids.forEach(id => { l.lights[id] = { mount, yawDeg }; }); });
    placements.push({ entry: history[history.length - 1], depth: history.length, fixtureIds: ids.slice(), request, mount, yawDeg });
    if (placements.length > 60) placements.shift();
    unplaced.length = 0;
  }
  function placementOnTop() { const top = placements[placements.length - 1]; return !!top && top.depth === history.length && history[history.length - 1] === top.entry; }
  function unplacedOnTop() { const top = unplaced[unplaced.length - 1]; return !!top && top.depth === future.length && future[future.length - 1] === top.entry; }
  async function undoPlacement() {
    if (placeBusy) return say('Waiting for GSL5…');
    const top = placements[placements.length - 1], n = top.fixtureIds.length;
    placeBusy = true;
    let result;
    try { result = await ask('unpatch', { fixtureIds: top.fixtureIds }); } finally { placeBusy = false; }
    if (!result.ok) return say(result.message || 'GSL5 did not take the lights out.', 'bad');
    if (!placementOnTop() || placements[placements.length - 1] !== top) return say('The lights left GSL5; the Stage changed meanwhile, so its own undo was not used.');
    future.push(JSON.stringify(layout)); layout = carryPrefs(layout, JSON.parse(history.pop()));
    placements.pop(); unplaced.push(Object.assign({}, top, { entry: future[future.length - 1], depth: future.length }));
    publish('Stage undo'); pruneSelection(); staticDirty = true; models.clear(); renderPanels(); requestFrame();
    say(`Undone: ${n} light${n === 1 ? '' : 's'} taken out of GSL5.`);
    post({ kind: 'rig' });
  }
  async function redoPlacement() {
    if (placeBusy) return say('Waiting for GSL5…');
    const top = unplaced[unplaced.length - 1];
    placeBusy = true;
    let result;
    try { result = await ask('patch', { spec: top.request }); } finally { placeBusy = false; }
    if (!result.ok) return say(result.message || 'GSL5 did not patch the lights again.', 'bad');
    if (!unplacedOnTop() || unplaced[unplaced.length - 1] !== top) return say('GSL5 patched the lights again; the Stage changed meanwhile, so its own redo was not used.');
    const ids = (result.fixtureIds || []).map(String);
    history.push(JSON.stringify(layout)); layout = carryPrefs(layout, JSON.parse(future.pop()));
    top.fixtureIds.forEach(id => { if (!ids.includes(id)) delete layout.lights[id]; });
    ids.forEach(id => { layout.lights[id] = { mount: top.mount, yawDeg: top.yawDeg }; });
    unplaced.pop(); placements.push(Object.assign({}, top, { fixtureIds: ids, entry: history[history.length - 1], depth: history.length }));
    publish('Stage redo'); pruneSelection(); staticDirty = true; models.clear(); renderPanels(); requestFrame();
    say(`Redone: GSL5 patched ${ids.length} light${ids.length === 1 ? '' : 's'} again.`);
    post({ kind: 'rig' });
  }

  /* ------------------------------------------------------------------ camera */
  function setView(name) {
    cameraTween = null;
    camera.preset = name;
    if (name === 'front') Object.assign(camera, { yaw: 0, pitch: 0, ortho: true });
    else if (name === 'top') Object.assign(camera, { yaw: 0, pitch: 90, ortho: true });
    else if (name === 'side') Object.assign(camera, { yaw: 90, pitch: 0, ortho: true });
    else if (name === 'audience') Object.assign(camera, { yaw: 0, pitch: 4, ortho: false, dist: 24, target: [0, 0, 3.2] });
    else Object.assign(camera, { yaw: -28, pitch: 20, ortho: false });
    markView(name);
    requestFrame();
  }
  function setAnglePreset(name) {
    if (name === 'foh') { fohView(); return; }
    if (name === 'stage-left') tweenCameraTo({ yaw: -72, pitch: 12, dist: 21, target: [0, 0.5, 3.2] });
    else if (name === 'stage-right') tweenCameraTo({ yaw: 72, pitch: 12, dist: 21, target: [0, 0.5, 3.2] });
    else if (name === 'dj-close') tweenCameraTo({ yaw: -12, pitch: 10, dist: 8.5, target: [0, 1.2, 2.4] });
    else if (name === 'roof-catwalk') tweenCameraTo({ yaw: -35, pitch: 48, dist: 26, target: [0, 0, 5.5] });
  }
  function sceneBounds(ids) {
    let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    const all = [...staticPicks, ...lightPicks].filter(p => !ids || ids.has(p.id));
    all.forEach(p => [[-.5, -.5, -.5], [.5, .5, .5], [-.5, .5, .5], [.5, -.5, -.5]].forEach(c => { const q = M.transformPoint(p.m, c); for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], q[i]); hi[i] = Math.max(hi[i], q[i]); } }));
    if (!Number.isFinite(lo[0])) return null;
    return { lo, hi };
  }
  function frameAll(ids) {
    cameraTween = null;
    if (staticDirty) rebuildStatic();
    const b = sceneBounds(ids) || { lo: [-8, -6, 0], hi: [8, 6, 6] };
    camera.target = [(b.lo[0] + b.hi[0]) / 2, (b.lo[1] + b.hi[1]) / 2, (b.lo[2] + b.hi[2]) / 2];
    const span = Math.max(b.hi[0] - b.lo[0], b.hi[1] - b.lo[1], b.hi[2] - b.lo[2], 2);
    camera.dist = clamp(span * 1.55, 4, 160); camera.orthoHeight = clamp(span * 1.25, 3, 140);
    requestFrame();
  }

  /* ------------------------------------------------------------------ pointer & drag-drop */
  const canvas = byId('stageCanvas');
  function local(event) { const r = canvas.getBoundingClientRect(); return { x: event.clientX - r.left, y: event.clientY - r.top }; }
  const snap = v => view.snap ? Math.round(v * 4) / 4 : Math.round(v * 100) / 100;
  function footprint(m) {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    [[-.5, -.5, -.5], [.5, -.5, -.5], [.5, .5, -.5], [-.5, .5, -.5], [-.5, -.5, .5], [.5, .5, .5]].forEach(c => { const q = M.transformPoint(m, c); x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]); });
    return { x0, x1, y0, y1 };
  }
  function edgeSnap(t, dx, dy) {
    if (!t.box) return { dx, dy, guides: [] };
    const tol = 0.3, me = t.box, z = t.planeZ + 0.03, guides = [];
    let bx = null, by = null;
    t.others.forEach(o => {
      [[me.x0, o.x0], [me.x0, o.x1], [me.x1, o.x0], [me.x1, o.x1], [(me.x0 + me.x1) / 2, (o.x0 + o.x1) / 2]].forEach(([a, b]) => { const d = b - (a + dx); if (Math.abs(d) < tol && (!bx || Math.abs(d) < Math.abs(bx.d))) bx = { d, at: b, o }; });
      [[me.y0, o.y0], [me.y0, o.y1], [me.y1, o.y0], [me.y1, o.y1], [(me.y0 + me.y1) / 2, (o.y0 + o.y1) / 2]].forEach(([a, b]) => { const d = b - (a + dy); if (Math.abs(d) < tol && (!by || Math.abs(d) < Math.abs(by.d))) by = { d, at: b, o }; });
    });
    if (bx) { dx += bx.d; guides.push([[bx.at, Math.min(me.y0 + dy, bx.o.y0) - 1, z], [bx.at, Math.max(me.y1 + dy, bx.o.y1) + 1, z]]); }
    if (by) { dy += by.d; guides.push([[Math.min(me.x0 + dx, by.o.x0) - 1, by.at, z], [Math.max(me.x1 + dx, by.o.x1) + 1, by.at, z]]); }
    return { dx, dy, guides };
  }
  function surfaceUnder(item) {
    let top = 0;
    (venueBuilt && venueBuilt.surfaces || []).concat(...layout.items.filter(o => o !== item && o.type === 'model' && o.model && o.model.venue).map(hallSurfaces)).forEach(s => { if (item.x >= s.x0 && item.x <= s.x1 && item.y >= s.y0 && item.y <= s.y1) top = Math.max(top, s.z); });
    layout.items.forEach(other => {
      if (other === item || other.type !== 'platform') return;
      const p = staticPicks.find(k => k.id === other.id); if (!p) return;
      const b = footprint(p.m); if (item.x >= b.x0 && item.x <= b.x1 && item.y >= b.y0 && item.y <= b.y1) top = Math.max(top, (other.z || 0) + other.h);
    });
    return +top.toFixed(3);
  }
  canvas.addEventListener('pointerdown', event => {
    if (!renderer) return;
    canvas.focus({ preventScroll: true });
    cameraTween = null;
    const p = local(event);
    const base = { pointerId: event.pointerId, start: p, last: p, moved: false, shift: event.shiftKey, additive: event.ctrlKey || event.metaKey };
    const handle = event.button === 0 && !event.altKey ? gizmoHit(p) : null;
    if (handle) {
      const g = handle.g;
      drag = Object.assign(base, { mode: 'gizmo', gizmo: { key: handle.axis.key, axis: handle.axis, g, origins: g.items.map(i => ({ item: i, x: i.x, y: i.y, z: i.z || 0, rotationDeg: i.rotationDeg || 0, pitchDeg: i.pitchDeg || 0, rollDeg: i.rollDeg || 0, tiltDeg: i.tiltDeg || 0 })) } });
      history.push(JSON.stringify(layout)); if (history.length > 120) history.shift(); future.length = 0;
      canvas.setPointerCapture(event.pointerId); event.preventDefault(); return;
    }
    let hit = event.button === 0 ? pickAt(p) : null;
    if (hit && event.altKey && itemById(hit.id)) {
      if (!view.selection.has(hit.id)) select(hit.id, false);
      const items = [...view.selection].map(itemById).filter(Boolean), at = items.findIndex(i => i.id === hit.id);
      const copies = duplicateSelection(0);
      if (copies && copies[at]) hit = { id: copies[at].id };
    }
    const panning = event.button === 1 || (event.button === 0 && event.altKey && !hit);
    drag = Object.assign(base, { mode: event.button === 2 ? 'look' : panning ? 'pan' : hit ? 'item' : 'orbit', hit });
    if (drag.mode === 'item') {
      const id = hit.id;
      const item = itemById(id), fixture = id.startsWith('light:') ? fixtureById(id.slice(6)) : null, wallId = id.startsWith('wall:') ? id.slice(5) : '';
      const wall = wallId ? gridWalls().find(w => w.gridId === wallId) : null;
      const origin = item ? { x: item.x, y: item.y, z: item.z || 0 } : fixture ? Object.assign({}, pending.get(fixture.id) || fixture.position) : wall ? { x: wall.place.x, y: wall.place.y, z: wall.place.z } : null;
      drag.target = { id, item, fixture, wall, origin, planeZ: origin ? origin.z : 0, anchor: origin ? renderer.planePoint(p.x, p.y, origin.z) : null };
      if (item) {
        const ids = view.selection.has(id) ? [...view.selection].filter(i => itemById(i)) : item.groupId ? layout.items.filter(i => i.groupId === item.groupId).map(i => i.id) : [id];
        const twins = view.symmetry ? new Set(ids.map(i => itemById(i).twinId).filter(Boolean)) : new Set();
        drag.target.members = ids.map(i => { const it = itemById(i); return { item: it, x: it.x, y: it.y, z: it.z || 0 }; });
        const own = staticPicks.find(k => k.id === id);
        drag.target.box = own ? footprint(own.m) : null;
        drag.target.others = staticPicks.filter(k => !ids.includes(k.id) && !twins.has(k.id) && !k.id.startsWith('light:')).map(k => footprint(k.m))
          .concat((venueBuilt && venueBuilt.surfaces || []).map(s => ({ x0: s.x0, x1: s.x1, y0: s.y0, y1: s.y1 })));
      }
      if (!origin || id === 'venue:deck') drag.mode = 'orbit';
      else if (item && item.locked) drag.blocked = `${item.name} is locked. Unlock it in the inspector to move it.`;
      else if (fixture && !gsl5Live()) drag.blocked = 'Open GSL5 to move lights: GSL5 owns light positions.';
      else if (fixture && live.armed) drag.blocked = 'Disarm physical output in GSL5 before moving lights.';
    }
    canvas.setPointerCapture(event.pointerId);
    event.preventDefault();
  });
  canvas.addEventListener('pointermove', event => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    const p = local(event), dx = p.x - drag.last.x, dy = p.y - drag.last.y;
    if (!drag.moved && Math.hypot(p.x - drag.start.x, p.y - drag.start.y) < 3) return;
    if (!drag.moved && drag.mode === 'item') {
      if (drag.blocked) { say(drag.blocked, 'bad'); drag.mode = 'orbit'; }
      else {
        if (!view.selection.has(drag.target.id)) select(drag.target.id, false);
        if (drag.target.item || drag.target.wall) { history.push(JSON.stringify(layout)); if (history.length > 120) history.shift(); future.length = 0; }
      }
    }
    drag.moved = true; drag.last = p;
    if (drag.mode === 'look') {
      const eye = cameraVectors().eye;
      if (camera.ortho) { camera.ortho = false; camera.preset = 'orbit'; markView('orbit'); }
      camera.yaw -= dx * 0.22; camera.pitch = clamp(camera.pitch + dy * 0.18, -80, 89);
      const d = cameraVectors().dir;
      camera.target = [eye[0] - d[0] * camera.dist, eye[1] - d[1] * camera.dist, eye[2] - d[2] * camera.dist];
    } else if (drag.mode === 'gizmo') {
      const gz = drag.gizmo, g = gz.g, a = screenOf(g.origin);
      if (a) {
        if (view.gizmo === 'rotate') {
          const s0 = Math.atan2(drag.start.y - a[1], drag.start.x - a[0]), s1 = Math.atan2(p.y - a[1], p.x - a[0]);
          let deg = (s1 - s0) * 180 / Math.PI; deg = ((deg + 540) % 360) - 180;
          const eye = cameraVectors().eye, facing = (eye[0] - g.origin[0]) * gz.axis.dir[0] + (eye[1] - g.origin[1]) * gz.axis.dir[1] + (eye[2] - g.origin[2]) * gz.axis.dir[2];
          deg *= facing > 0 ? -1 : 1;
          const step = view.snap ? 15 : 1; deg = Math.round(deg / step) * step;
          gz.origins.forEach(o => {
            const key = gz.axis.field === 'rollDeg' && o.item.type === 'screen' ? 'tiltDeg' : gz.axis.field;
            o.item[key] = ((o[key] + deg + 540) % 360) - 180;
          });
          showCoordinates({ item: g.items[0] }, { x: g.origin[0], y: g.origin[1], z: g.origin[2] }, `${{ x: 'Tilt', y: 'Roll', z: 'Turn' }[gz.key]} ${deg > 0 ? '+' : ''}${deg}°`);
        } else {
          const b = screenOf(add(g.origin, scaleV(gz.axis.dir, g.size)));
          if (b) {
            const vx = b[0] - a[0], vy = b[1] - a[1], len = Math.hypot(vx, vy) || 1;
            let metres = ((p.x - drag.start.x) * vx + (p.y - drag.start.y) * vy) / len / len * g.size;
            metres = view.snap ? Math.round(metres / 0.05) * 0.05 : Math.round(metres * 1000) / 1000;
            gz.origins.forEach(o => { o.item[gz.key] = +(o[gz.key] + metres).toFixed(3); });
            showCoordinates({ item: g.items[0] }, { x: g.items[0].x, y: g.items[0].y, z: g.items[0].z || 0 });
          }
        }
        syncTwins(gz.origins.map(o => o.item)); staticDirty = true;
      }
    } else if (drag.mode === 'orbit') {
      if (camera.ortho) {
        camera.ortho = false; camera.preset = 'orbit'; if (camera.pitch > 85) camera.pitch = 70;
        markView('orbit');
      }
      camera.yaw += dx * 0.32; camera.pitch = clamp(camera.pitch + dy * 0.28, -8, 89.9);
    } else if (drag.mode === 'pan') {
      const h = canvas.getBoundingClientRect().height || 1;
      const unit = (camera.ortho ? camera.orthoHeight : 2 * camera.dist * Math.tan(rad(21))) / h;
      const yaw = rad(camera.yaw), pitch = rad(camera.pitch);
      const right = [Math.cos(yaw), Math.sin(yaw), 0];
      const up = [-Math.sin(yaw) * Math.sin(pitch), Math.cos(yaw) * Math.sin(pitch), Math.cos(pitch)];
      if (camera.pitch > 89) { up[0] = -Math.sin(yaw); up[1] = Math.cos(yaw); up[2] = 0; }
      for (let i = 0; i < 3; i++) camera.target[i] += (-right[i] * dx + up[i] * dy) * unit;
    } else if (drag.mode === 'item') {
      const t = drag.target;
      let next = Object.assign({}, t.origin);
      if (drag.shift || event.shiftKey) {
        const h = canvas.getBoundingClientRect().height || 1, unit = (camera.ortho ? camera.orthoHeight : 2 * camera.dist * Math.tan(rad(21))) / h;
        next.z = snap(t.origin.z - (p.y - drag.start.y) * unit);
      } else if (t.anchor) {
        const q = renderer.planePoint(p.x, p.y, t.planeZ);
        if (q) { next.x = snap(t.origin.x + q[0] - t.anchor[0]); next.y = snap(t.origin.y + q[1] - t.anchor[1]); }
      }
      snapGuides = [];
      if (t.item) {
        const vertical = drag.shift || event.shiftKey;
        if (!vertical && view.snap) { const s = edgeSnap(t, next.x - t.origin.x, next.y - t.origin.y); next.x = t.origin.x + s.dx; next.y = t.origin.y + s.dy; snapGuides = s.guides; }
        const dxm = next.x - t.origin.x, dym = next.y - t.origin.y, dzm = next.z - t.origin.z;
        t.members.forEach(m => { m.item.x = +(m.x + dxm).toFixed(3); m.item.y = +(m.y + dym).toFixed(3); m.item.z = +(m.z + dzm).toFixed(3); });
        if (!vertical) t.members.forEach(m => { if (GROUND_TYPES.has(m.item.type) && !(m.item.type === 'sfx' && Math.abs(num(m.item.pitchDeg, 0)) > 90)) m.item.z = surfaceUnder(m.item); });
        next.z = t.item.z;
        syncTwins(t.members.map(m => m.item)); staticDirty = true;
      }
      else if (t.wall) { layout.screenWalls[t.wall.gridId] = Object.assign({}, layout.screenWalls[t.wall.gridId] || {}, { x: next.x, y: next.y, z: next.z, rotationDeg: t.wall.place.rotationDeg || 0 }); staticDirty = true; }
      else if (t.fixture) { pending.set(t.fixture.id, { x: clamp(next.x, ...GSL5_LIMITS.x), y: clamp(next.y, ...GSL5_LIMITS.y), z: clamp(next.z, ...GSL5_LIMITS.z) }); }
      showCoordinates(t, next);
    }
    requestFrame();
  });
  function endDrag(event) {
    if (!drag || (event && event.pointerId !== drag.pointerId)) return;
    const finished = drag; drag = null; snapGuides = [];
    if (finished.mode === 'gizmo') {
      if (finished.moved) { layout.updatedAt = Date.now(); publish(view.gizmo === 'rotate' ? 'Turn with gizmo' : 'Move with gizmo'); renderPanels(); }
      else history.pop();
    } else if (!finished.moved && finished.mode !== 'pan' && finished.mode !== 'look') {
      if (finished.hit) select(finished.hit.id, finished.additive);
      else if (finished.mode === 'orbit' && !finished.additive) select(null);
    } else if (finished.mode === 'item' && finished.moved) {
      const t = finished.target;
      if (t.item || t.wall) { layout.updatedAt = Date.now(); publish(t.item ? `Move ${t.item.name}` : 'Move Grid Tool screens'); renderPanels(); }
      else if (t.fixture) {
        const to = pending.get(t.fixture.id);
        ask('place', { positions: [Object.assign({ id: t.fixture.id }, to)], reason: `Stage: move ${t.fixture.name}` }).then(result => {
          if (!result.ok) { pending.delete(t.fixture.id); say(result.message || 'GSL5 did not move the light.', 'bad'); requestFrame(); }
          else { say(`${t.fixture.name} moved in GSL5 (undo there).`, 'good'); post({ kind: 'rig' }); setTimeout(() => { pending.delete(t.fixture.id); requestFrame(); }, 1500); }
        });
      }
    }
    hideCoordinates();
    requestFrame();
  }
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);

  /* ------------------------------------------------------------------ adding lights by pointing
     (stage-lights, adding lights, 2026-11-28: board stage-add-lights-target-20261128, points 4 and 5)
     A light chosen in the light library (showave-stage-lights.js) is placed by pointing; nothing has to be selected
     first. Every place that can take a light lights up: straight and circle trusses, truss towers, the front of each
     deck, and the floor (a light standing where you click). A click places one; a drag along a truss, a deck front or
     the floor places an evenly spaced row, with the count and the spacing shown while dragging; Esc stops. In a row
     placing ("Row of lights on a truss…") a click fills the whole truss as Hang lights does. Ghosts show the number and
     universe.address GSL5 will give each light, worked out as GSL5 does it (after the highest patched address; a
     light that would pass 512 starts the next universe). The placement itself is patchLights above. */
  var placing = null, placeHover = null, placeDrag = null, placeCache = [], placeEmitted = '';
  var FLOOR_PLACE = Object.freeze({ id: 'floor', name: 'Floor', kind: 'floor', mount: 'floor', len: 0 });
  function placeTargets() {
    const out = [];
    const add = (item, kind, mount, len, at, name) => out.push({ id: item.id, name: name || item.name, kind, mount, item, len: Math.max(0, len), at });
    const deck = (item, name) => { const base = itemBase(item), span = Math.max(0, item.w - 1); add(item, 'deck', 'floor', span, s => M.transformPoint(base, [-span / 2 + s, -item.d / 2 + 0.35, item.h + 0.15]), name); };
    layout.items.filter(itemShown).forEach(item => {
      if (localView && !localView.has(item.id)) return;
      const base = itemBase(item);
      if (item.type === 'truss') add(item, 'truss', 'hang', item.w, s => M.transformPoint(base, [-item.w / 2 + s, 0, -0.32]));
      else if (item.type === 'truss-circle') { const r = item.w / 2; add(item, 'circle', 'hang', 2 * Math.PI * r, s => M.transformPoint(base, [Math.cos(s / r) * r, Math.sin(s / r) * r, -0.32])); }
      else if (item.type === 'truss-tower') { const top = Math.max(0.6, item.h - 0.6); add(item, 'tower', 'floor', top - 0.6, s => M.transformPoint(base, [0, -0.35, 0.6 + s])); }
      else if (item.type === 'platform') deck(item, `${item.name} front`);
    });
    const main = deckItem(); if (main) deck(main, 'Main deck front');
    return out;
  }
  /* Along a place: s metres from its start. With the magnet on, a truss or deck front steps by 0.25 m from its
     centre, a tower by 0.25 m in height; without it, by 1 cm. */
  function snapAlong(t, s) {
    if (!t.len) return 0;
    const step = view.snap ? 0.25 : 0.01;
    if (t.kind === 'truss' || t.kind === 'deck') return clamp(Math.round((s - t.len / 2) / step) * step + t.len / 2, 0, t.len);
    if (t.kind === 'tower') return clamp(Math.round((0.6 + s) / step) * step - 0.6, 0, t.len);
    return ((Math.round(s / step) * step) % t.len + t.len) % t.len;
  }
  /* The place under a canvas point: the nearest drawn place within 26 px, and how far along it. */
  function placeNear(p, only) {
    let best = null;
    (only ? [only] : placeCache).forEach(t => {
      const n = Math.max(2, Math.ceil(t.len / 0.1) + 1);
      let prev = null, prevS = 0;
      for (let i = 0; i < n; i++) {
        const s = t.len * i / (n - 1), q = renderer.project(t.at(s));
        if (q && (prev || n === 2)) {
          const a = prev || q, vx = q.x - a.x, vy = q.y - a.y, l2 = vx * vx + vy * vy;
          const u = l2 ? clamp(((p.x - a.x) * vx + (p.y - a.y) * vy) / l2, 0, 1) : 0;
          const d = Math.hypot(a.x + vx * u - p.x, a.y + vy * u - p.y);
          if (!best || d < best.d) best = { t, d, s: prev ? prevS + (s - prevS) * u : s };
        }
        prev = q; prevS = s;
      }
    });
    if (!best || (!only && best.d > 26)) return null;
    best.s = snapAlong(best.t, best.s);
    return best;
  }
  function floorAt(p) { const q = groundPoint(p); if (!q) return null; return view.snap ? [Math.round(q[0] * 4) / 4, Math.round(q[1] * 4) / 4, q[2]] : q.map(v => +v.toFixed(3)); }
  function standing(q) { return [q[0], q[1], surfaceUnder({ x: q[0], y: q[1] }) + 0.15]; }
  /* The lights the current pointing would add, in metres. */
  function placePositions() {
    if (!placing) return [];
    const max = 48, row = placing.row, spacing = placing.spacing;
    const along = (t, s0, s1) => {
      const len = Math.abs(s1 - s0), dir = s1 >= s0 ? 1 : -1;
      if (row) { const n = placing.count; return Array.from({ length: n }, (_, i) => t.at(n === 1 ? s0 : s0 + (s1 - s0) * i / (n - 1))); }
      const n = Math.min(max, Math.floor(len / spacing + 1e-6) + 1);
      return Array.from({ length: n }, (_, i) => t.at(s0 + dir * spacing * i));
    };
    if (placeDrag && placeDrag.moved) {
      const d = placeDrag, t = d.target;
      if (t.kind === 'floor') {
        if (!d.a || !d.b) return [];
        const len = Math.hypot(d.b[0] - d.a[0], d.b[1] - d.a[1]), ux = len ? (d.b[0] - d.a[0]) / len : 0, uy = len ? (d.b[1] - d.a[1]) / len : 0;
        const n = row ? placing.count : Math.min(max, Math.floor(len / spacing + 1e-6) + 1), step = row ? (n > 1 ? len / (n - 1) : 0) : spacing;
        return Array.from({ length: n }, (_, i) => standing([d.a[0] + ux * step * i, d.a[1] + uy * step * i]));
      }
      if (t.kind === 'circle' && !row) {
        let arc = d.s1 - d.s0; if (Math.abs(arc) > t.len / 2) arc -= Math.sign(arc) * t.len;
        return along({ at: s => t.at(((s % t.len) + t.len) % t.len) }, d.s0, d.s0 + arc);
      }
      return along(t, d.s0, d.s1);
    }
    const h = placeDrag ? { t: placeDrag.target, s: placeDrag.s0, point: placeDrag.a } : placeHover;
    if (!h) return [];
    if (h.t.kind === 'floor') return h.point ? [standing(h.point)] : [];
    if (row) return hangPositions(h.t.item, placing.count, 0) || [];
    return [h.t.at(h.s)];
  }
  /* The numbers and addresses GSL5 will give the next lights: after the highest patched address, as GSL5 counts it. */
  function nextAddresses(n, footprint) {
    const size = id => { const p = profileFor(id); return Math.max(1, Number(p && p.footprint) || (p && Array.isArray(p.channels) ? p.channels.length : 1)); };
    let universe = 1, address = 1, top = 0;
    rig.fixtures.forEach((f, i) => {
      const u = Number(f.universe) || 1, next = (Number(f.address) || 1) + size(f.profileId);
      if (u > universe || (u === universe && next > address)) { universe = u; address = next; }
      const m = /(?:fixture:)?(\d+)(?:$|:)/.exec(String(f.id)); top = Math.max(top, m ? Number(m[1]) : i + 1);
    });
    const out = [];
    for (let i = 0; i < n; i++) { if (address + footprint - 1 > 512) { universe++; address = 1; } out.push({ number: top + 1 + i, universe, address }); address += footprint; }
    return out;
  }
  /* Declared, not const: placeLabels uses them for every light's tag, placing or not. */
  function dmxText(universe, address) { return `${universe}.${String(address).padStart(3, '0')}`; }
  function lightNumber(f, i) { const m = /(?:fixture:)?(\d+)(?:$|:)/.exec(String(f.id)); return m ? Number(m[1]) : i + 1; }
  function placeGhosts() {
    if (!placing) return [];
    const at = placePositions(), slots = nextAddresses(at.length, placing.footprint);
    return at.map((p, i) => Object.assign({ at: p }, slots[i]));
  }
  function placeWhere() { const t = placeDrag ? placeDrag.target : placeHover && placeHover.t; return t ? t.name : ''; }
  function placeSummary(ghosts) {
    if (!placing || !ghosts.length) return '';
    const first = ghosts[0], last = ghosts[ghosts.length - 1], lastAddress = last.address + placing.footprint - 1;
    const range = `${dmxText(first.universe, first.address)}–${dmxText(last.universe, lastAddress)}`, where = placeWhere();
    if (ghosts.length === 1) return `${placing.name} · ${range}${where ? ' · ' + where : ''}`;
    const gap = Math.hypot(ghosts[1].at[0] - first.at[0], ghosts[1].at[1] - first.at[1], ghosts[1].at[2] - first.at[2]);
    return `Row of ${ghosts.length} × ${placing.name} · ${gap.toFixed(2)} m apart · ${range}${where ? ' · ' + where : ''}`;
  }
  /* The light library and the Lights region follow the pointing through one event. */
  function placeEmit() {
    const ghosts = placeGhosts();
    const detail = placing ? { active: true, busy: placeBusy, name: placing.name, profileId: placing.profileId, row: placing.row, count: placing.count, spacing: placing.spacing, where: placeWhere(), summary: placeSummary(ghosts), dragging: !!(placeDrag && placeDrag.moved), ghosts: ghosts.map(g => ({ number: g.number, universe: g.universe, address: g.address, at: g.at.map(v => +v.toFixed(3)) })) } : { active: false, busy: placeBusy };
    const sig = JSON.stringify(detail);
    if (sig === placeEmitted) return;
    placeEmitted = sig;
    try { global.dispatchEvent(new CustomEvent('showave-stage:placing', { detail })); } catch (_) { /* nobody listens */ }
  }
  function beginPlacing(spec) {
    const o = spec && typeof spec === 'object' ? spec : {}, profileId = String(o.profileId || '');
    if (!profileId) return false;
    if (!gsl5Live()) { say('Open GSL5 first: lights are added through it.', 'bad'); return false; }
    placing = { profileId, name: String(o.name || profileId).slice(0, 80), mode: String(o.mode || '').slice(0, 80), footprint: Math.max(1, Math.round(Number(o.footprint) || 1)),
      row: !!o.row, count: Math.round(clamp(Number(o.count) || 6, 1, 48)), spacing: +clamp(Number(o.spacing) || 1.5, 0.1, 20).toFixed(2) };
    placeHover = null; placeDrag = null; placeCache = placeTargets();
    if (view.clean) setCleanView(false);
    closeAddMenu(); root.classList.add('is-placing');
    say(placing.row ? `Click a truss to hang ${placing.count} × ${placing.name} along it, or drag over the part you want · Esc stops.` : `Click to place ${placing.name} · drag along a truss for a row · Esc stops.`);
    placeEmit(); requestFrame();
    return true;
  }
  function stopPlacing(quiet) {
    if (!placing) return false;
    placing = null; placeHover = null; placeDrag = null; placeCache = [];
    root.classList.remove('is-placing');
    if (!quiet) say('Stopped placing lights.');
    placeEmit(); requestFrame();
    return true;
  }
  function placeFinish(d) {
    const positions = placePositions(), t = d.target;
    placeDrag = null;
    if (!positions.length) { placeEmit(); requestFrame(); return; }
    if (placeBusy) { say('Waiting for GSL5…'); return; }
    patchLights({ profileId: placing.profileId, positions, where: t.kind === 'floor' ? 'the floor' : t.name, mount: t.mount, yawDeg: t.item ? t.item.rotationDeg || 0 : 0 });
    requestFrame();
  }
  /* The pointer, while placing: left button places; orbit (right button), pan (middle, Alt+drag) and zoom stay. */
  canvas.addEventListener('pointerdown', event => {
    if (!placing || !renderer || event.button !== 0 || event.altKey) return;
    event.stopImmediatePropagation(); event.preventDefault();
    canvas.focus({ preventScroll: true });
    placeCache = placeTargets();
    const p = local(event), near = placeNear(p), ground = near ? null : floorAt(p);
    if (!near && !ground) return;
    placeDrag = { pointerId: event.pointerId, start: p, moved: false, target: near ? near.t : FLOOR_PLACE, s0: near ? near.s : 0, s1: near ? near.s : 0, a: ground, b: ground };
    canvas.setPointerCapture(event.pointerId);
    placeEmit(); requestFrame();
  }, true);
  canvas.addEventListener('pointermove', event => {
    if (!placing || !renderer) return;
    const p = local(event);
    if (placeDrag && event.pointerId === placeDrag.pointerId) {
      event.stopImmediatePropagation();
      if (!placeDrag.moved && Math.hypot(p.x - placeDrag.start.x, p.y - placeDrag.start.y) < 4) return;
      placeDrag.moved = true;
      if (placeDrag.target.kind === 'floor') placeDrag.b = floorAt(p) || placeDrag.b;
      else { const on = placeNear(p, placeDrag.target); if (on) placeDrag.s1 = on.s; }
    } else if (!drag) {
      const near = placeNear(p), ground = near ? null : floorAt(p);
      placeHover = near || (ground ? { t: FLOOR_PLACE, s: 0, point: ground } : null);
    }
    placeEmit(); requestFrame();
  }, true);
  canvas.addEventListener('pointerup', event => {
    if (!placing || !placeDrag || event.pointerId !== placeDrag.pointerId) return;
    event.stopImmediatePropagation();
    placeFinish(placeDrag);
  }, true);
  canvas.addEventListener('pointercancel', event => { if (placeDrag && event.pointerId === placeDrag.pointerId) { placeDrag = null; placeEmit(); requestFrame(); } }, true);
  canvas.addEventListener('pointerleave', () => { if (placing && !placeDrag && placeHover) { placeHover = null; placeEmit(); requestFrame(); } });
  canvas.addEventListener('dblclick', event => { if (placing) event.stopImmediatePropagation(); }, true);
  /* Esc stops placing (a row being dragged is let go first), before the Stage's own Esc. */
  global.addEventListener('keydown', event => {
    if (!placing || event.key !== 'Escape') return;
    event.preventDefault(); event.stopImmediatePropagation();
    if (placeDrag) { placeDrag = null; say('Row let go. Click or drag again, or Esc to stop.'); placeEmit(); requestFrame(); }
    else stopPlacing();
  }, true);
  /* What the labels layer draws while placing: the places that can take a light, the ghosts with their numbers and
     addresses, the row's count and spacing, and every light's number and address. */
  function placingTags(skip) {
    if (!placing || !renderer || view.clean) return [];
    const w = canvas.clientWidth, h = canvas.clientHeight, svg = [], tags = [];
    const hot = placeDrag ? placeDrag.target : placeHover && placeHover.t;
    placeCache.forEach(t => {
      const n = Math.max(2, Math.ceil(t.len / 0.25) + 1);
      let d = '', pen = false;
      for (let i = 0; i < n; i++) { const s = renderer.project(t.at(t.len * i / (n - 1))); if (!s) { pen = false; continue; } d += `${pen ? 'L' : 'M'}${s.x.toFixed(1)} ${s.y.toFixed(1)}`; pen = true; }
      if (t.len === 0 && d) { const s = renderer.project(t.at(0)); d = `M${(s.x - 6).toFixed(1)} ${s.y.toFixed(1)}h12`; }
      if (d) svg.push(`<path class="stage-place-target${t === hot ? ' hot' : ''}" data-place="${safe(t.id)}" d="${d}"/>`);
    });
    /* Tags never pile up: one that would cover another is left out (the first and the last ghost and the row's tag
       always show; the row's tag gives the whole address range). Sizes are the tags' own, in CSS pixels. */
    const boxes = [];
    const room = (x, y, bw, bh, force) => { if (!force && boxes.some(b => x < b.x + b.w && x + bw > b.x && y < b.y + b.h && y + bh > b.y)) return false; boxes.push({ x, y, w: bw, h: bh }); return true; };
    const addrTag = (sx, sy, below, number, text, cls, force) => {
      const bw = Math.max(String(number).length, text.length) * 6.4 + 14, bh = 27, x = sx - bw / 2, y = below ? sy : sy - bh;
      if (room(x, y, bw, bh, force)) tags.push(`<span class="stage-tag stage-tag-addr${cls}" style="transform:translate(${Math.round(sx)}px,${Math.round(sy)}px) translate(-50%,${below ? '0' : '-100%'})"><b>${number}</b><em>${text}</em></span>`);
    };
    const ghosts = placeGhosts(), below = !!(hot && hot.mount === 'hang');
    const summary = placeSummary(ghosts), lead = ghosts.length ? renderer.project(ghosts[ghosts.length - 1].at) : null;
    if (summary && lead) { room(lead.x + 18, lead.y + 18, summary.length * 6.6 + 16, 22, true); tags.push(`<span class="stage-tag stage-place-tag" style="transform:translate(${Math.round(lead.x + 18)}px,${Math.round(lead.y + 18)}px)">${safe(summary)}</span>`); }
    const shown = ghosts.map(g => ({ g, s: renderer.project(g.at) })).filter(o => o.s);
    shown.forEach(({ s }) => svg.push(`<rect class="stage-place-ghost" x="${(s.x - 7).toFixed(1)}" y="${(s.y - 7).toFixed(1)}" width="14" height="14" rx="2"/>`));
    const ends = shown.length > 1 ? [shown[0], shown[shown.length - 1]] : shown;
    ends.concat(shown.slice(1, -1)).forEach(({ g, s }) => addrTag(s.x, below ? s.y + 10 : s.y - 10, below, g.number, dmxText(g.universe, g.address), ' stage-tag-ghost', ends.some(e => e.g === g)));
    if (hot && hot.kind === 'floor' && ghosts.length) ghosts.forEach(g => { const s = renderer.project([g.at[0], g.at[1], g.at[2] - 0.15]); if (s) svg.push(`<ellipse class="stage-place-stand" cx="${s.x.toFixed(1)}" cy="${s.y.toFixed(1)}" rx="16" ry="6"/>`); });
    if (view.labels) rig.fixtures.slice(0, 160).forEach((f, i) => {
      if (skip.has('light:' + f.id)) return;
      const pick = lightPicks.find(k => k.id === 'light:' + f.id); if (!pick) return;
      const s = renderer.project(M.transformPoint(pick.m, [0, 0, 0])); if (!s || s.x < 0 || s.y < 0 || s.x > w || s.y > h) return;
      const under = mountOf(f).mount === 'hang';
      addrTag(s.x, under ? s.y + 12 : s.y - 12, under, lightNumber(f, i), dmxText(f.universe, f.address), '', false);
    });
    tags.push(`<span class="stage-place-hint">${placing.row ? `Click a truss for a row of ${placing.count} · drag over part of it · Esc to stop` : 'Click to place one · drag along a truss for a row · Esc to stop'}${placeBusy ? ' · patching in GSL5…' : ''}</span>`);
    return [`<svg class="stage-place-layer" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true">${svg.join('')}</svg>`].concat(tags);
  }
  canvas.addEventListener('contextmenu', event => event.preventDefault());
  canvas.addEventListener('dblclick', event => { const p = local(event), hit = renderer && pickAt(p); frameAll(hit ? new Set([hit.id]) : null); });
  canvas.addEventListener('wheel', event => {
    event.preventDefault();
    const k = Math.pow(1.0015, event.deltaY);
    camera.dist = clamp(camera.dist * k, 1.5, 220); camera.orthoHeight = clamp(camera.orthoHeight * k, 1, 200);
    requestFrame();
  }, { passive: false });

  /* Drag and drop local video / image onto 3D stage */
  const vp = canvas.parentElement;
  if (vp) {
    const dropHint = byId('stageDropHint');
    const modelPicker = byId('stageModelFile');
    if (modelPicker) modelPicker.addEventListener('change', () => { const chosen = [...modelPicker.files]; modelPicker.value = ''; if (chosen.length) importModelFiles(chosen); });
    vp.addEventListener('dragover', event => { event.preventDefault(); if (dropHint) dropHint.hidden = false; });
    vp.addEventListener('dragleave', event => { if (!vp.contains(event.relatedTarget) && dropHint) dropHint.hidden = true; });
    vp.addEventListener('drop', event => {
      event.preventDefault(); if (dropHint) dropHint.hidden = true;
      const dropped = event.dataTransfer && event.dataTransfer.files ? [...event.dataTransfer.files] : [];
      if (Models && dropped.some(file => Models.isModelFile(file.name))) { importModelFiles(dropped); return; }
      const f = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0];
      const onto = f && renderer ? dropTarget(local(event)) : null;
      if (onto) { setDisplayPicture(onto, f); return; }
      if (f && media && media.loadFile(f)) { setScreenMode('file'); }
    });
  }

  /* A screen, booth front, Grid Tool layout or the front display of a digital podium or plinth under the pointer. */
  function dropTarget(p) {
    let hit = null;
    try { hit = pickAt(p); } catch (_) { hit = null; }
    const id = hit && hit.id ? String(hit.id) : '';
    if (!id) return null;
    if (id.startsWith('wall:')) return { id, gridId: id.slice(5) };
    const item = itemById(id), fields = item ? DISPLAY_FIELDS[item.type] : null;
    if (!fields || (item.type === 'booth' && item.ledFront === false)) return null;
    return { id: `${item.id}:${fields[0]}`, itemId: item.id, field: fields[0] };
  }
  function showCoordinates(t, p, extra) {
    const out = byId('stageCoordinates'); if (!out) return;
    const name = t.item ? t.item.name : t.fixture ? t.fixture.name : t.wall ? t.wall.name : '';
    out.hidden = false; out.textContent = `${name} · ${extra ? extra + ' · ' : ''}X ${p.x.toFixed(2)} · Y ${p.y.toFixed(2)} · Z ${p.z.toFixed(2)} m`;
  }
  function hideCoordinates() { const out = byId('stageCoordinates'); if (out) out.hidden = true; }

  /* ------------------------------------------------------------------ Blender-style handling
     SHOWAVE's own code for Blender's way of working (none of Blender's code is used): grab, rotate and scale as a
     modal operation driven by the mouse, with an axis lock (X / Y / Z) and typed amounts; number-pad views;
     duplicate-and-grab; box select; hide; local view.
     Two key sets. SHOWAVE keys: everything as before, plus the Blender keys that collide with nothing (G, Shift+D, the
     number pad). Blender keys (the switch in the Keys panel): R, S, X, A, B and H take their Blender meaning, and the
     camera flies with W A S D Q E only while the right mouse button is held. The choice is kept in the Show. */
  const pointer = { x: 0, y: 0, right: false };
  let modalOp = null, localView = null, boxEl = null;
  const blenderKeys = () => !!(layout.extra && layout.extra.stagePrefs && layout.extra.stagePrefs.keymap === 'blender');
  const carryPrefs = (from, to) => { const prefs = from && from.extra && from.extra.stagePrefs; if (prefs) to.extra = Object.assign({}, to.extra, { stagePrefs: prefs }); return to; };
  function setKeymap(name) {
    const keymap = name === 'blender' ? 'blender' : 'showave';
    commit('Keys', l => { l.extra = Object.assign({}, l.extra, { stagePrefs: Object.assign({}, l.extra && l.extra.stagePrefs, { keymap }) }); }, { noHistory: true });
    syncKeysButton(); renderKeysPanel();
    say(keymap === 'blender' ? 'Blender keys on: G grab, R rotate, S scale, X delete, A select all, B box select, H hide. Hold the right mouse button to fly with W A S D. Saved with this Show.' : 'SHOWAVE keys on: R and T switch the gizmo, W A S D fly, X effects, B blinder, H front of house. G, Shift+D and the number pad still work.');
  }
  function syncKeysButton() {
    const button = byId('stageKeys'), panel = byId('stageKeysPanel');
    if (button) { button.dataset.keymap = blenderKeys() ? 'blender' : 'showave'; button.setAttribute('aria-pressed', String(!!panel && !panel.hidden)); }
  }
  const KEY_HELP = {
    both: [['G', 'Grab: move the selection with the mouse'], ['X  Y  Z', 'While moving, turning or resizing: lock to that axis (press again to free it)'], ['0-9  .  -', 'While moving, turning or resizing: type an exact amount (metres, degrees or a factor)'],
      ['Enter or click', 'Confirm'], ['Esc or right-click', 'Cancel'], ['Ctrl (held)', 'Flip the magnet for this move'], ['Shift+D', 'Duplicate and move the copy'],
      ['Numpad 1  3  7', 'Front, side and top view (with Ctrl: back, other side, underneath)'], ['Numpad 9', 'Opposite view'], ['Numpad 5', 'Perspective on or off'], ['Numpad 4 6 8 2', 'Orbit in 15° steps'],
      ['Numpad +  -', 'Zoom in and out'], ['Numpad .', 'Frame the selection'], ['Numpad 0', 'Front of house camera'], ['Numpad /', 'Local view: show only the selected items'], ['Shift+right-click', 'Place the 3D cursor on the floor or a deck (new pieces are added there)'], ['Shift+C', 'Remove the 3D cursor'], ['Shift+M', 'Measure: click two points; Esc clears the measurement'], ['?', 'This list']],
    showave: [['T  R', 'Move gizmo, turn gizmo'], ['W A S D Q E', 'Fly the camera (Shift to sprint)'], ['1 to 5', 'Front, top, side, 3D and audience views'], ['F  H', 'Frame, front of house'], ['L  M', 'Symmetry, magnet'],
      ['X  P  B  K', 'Effects, fire, blinder (hold), blackout'], ['Delete', 'Delete the selection'], ['Ctrl+D', 'Duplicate'], ['Arrows, PgUp, PgDn', 'Nudge (Shift for 1 m)'], ['Ctrl+G', 'Group (with Shift: ungroup)'],
      ['Ctrl+C  Ctrl+V  Ctrl+M', 'Copy, paste, mirror'], ['Shift+A', 'Add'], ['Tab', 'Clean view'], ['Ctrl+Z  Ctrl+Y', 'Undo, redo']],
    blender: [['R', 'Rotate (then X, Y or Z to choose the axis)'], ['S', 'Scale: resize (X width, Y depth, Z height)'], ['Alt+G  Alt+R  Alt+S', 'Position back to the centre, rotation to zero, size back to the standard size for that piece'], ['X or Delete', 'Delete the selection'],
      ['A  Alt+A  Ctrl+I', 'Select all, none, invert'], ['B', 'Box select: drag a rectangle (Shift adds to the selection)'], ['H  Shift+H  Alt+H', 'Hide selected, hide the rest, show all'], ['Home', 'Frame everything'],
      ['Right mouse held + W A S D Q E', 'Fly the camera'], ['Shift+B  Shift+X', 'Blinder (hold), effects'], ['T', 'Move gizmo'], ['1 to 5', 'Front, top, side, 3D and audience views'], ['F', 'Frame the selection'], ['L  M  P  K', 'Symmetry, magnet, fire, blackout'],
      ['Ctrl+D', 'Duplicate'], ['Ctrl+G', 'Group (with Shift: ungroup)'], ['Ctrl+C  Ctrl+V  Ctrl+M', 'Copy, paste, mirror'], ['Shift+A', 'Add'], ['Tab', 'Clean view'], ['Ctrl+Z  Ctrl+Y', 'Undo, redo']]
  };
  function renderKeysPanel() {
    const panel = byId('stageKeysPanel'); if (!panel || panel.hidden) return;
    const blender = blenderKeys(), rows = list => list.map(([keys, what]) => `<dt>${safe(keys)}</dt><dd>${safe(what)}</dd>`).join('');
    panel.innerHTML = `<header><strong>Keys</strong><button type="button" data-keys-close aria-label="Close the keys list">Close</button></header>
      <label class="stage-check"><input type="checkbox" id="stageKeymapSwitch" ${blender ? 'checked' : ''}> Blender keys</label>
      <p class="stage-hint">${blender ? 'Blender keys are on for this Show.' : 'SHOWAVE keys are on. Tick Blender keys to make R, S, X, A, B and H work as they do in Blender.'} This is SHOWAVE's own handling in Blender's style; Blender's modelling tools are not part of it.</p>
      <h3>Tools</h3>
      <div class="stage-actions"><button type="button" data-tool="measure" title="Click two points to measure between them (Shift+M)">Measure</button><button type="button" data-tool="cursor-to-selection" title="Put the 3D cursor at the middle of the selection">Cursor to selection</button><button type="button" data-tool="selection-to-cursor" title="Move the selection to the 3D cursor">Selection to cursor</button><button type="button" data-tool="cursor-off" title="Remove the 3D cursor (Shift+C)" ${cursor3d() ? '' : 'disabled'}>Remove cursor</button></div>
      <label class="stage-field wide"><span>Turn and resize around</span><select id="stagePivot">${[['median', 'The middle of the selection'], ['cursor', 'The 3D cursor'], ['each', 'Each item\'s own base point']].map(([value, label]) => `<option value="${value}" ${pivotMode() === value ? 'selected' : ''}>${label}</option>`).join('')}</select></label>
      <h3>In both key sets</h3><dl>${rows(KEY_HELP.both)}</dl>
      <h3>${blender ? 'Blender keys' : 'SHOWAVE keys'}</h3><dl>${rows(blender ? KEY_HELP.blender : KEY_HELP.showave)}</dl>`;
  }
  function toggleKeys(force) {
    const panel = byId('stageKeysPanel'); if (!panel) return;
    panel.hidden = force == null ? !panel.hidden : !force;
    renderKeysPanel(); syncKeysButton();
  }
  /* Modal move / turn / resize. The items change live while the mouse moves; one undo step is written on confirm. */
  function startModal(kind) {
    const items = [...view.selection].map(itemById).filter(item => item && !item.locked);
    if (!items.length) { say(view.selection.size ? 'G, R and S work on unlocked stage items. Move lights by dragging them or in GSL5.' : 'Select a stage item first, then press G to move it.', 'bad'); return false; }
    if (modalOp) endModal(false, true);
    const centre = items.reduce((a, i) => [a[0] + i.x / items.length, a[1] + i.y / items.length, a[2] + (i.z || 0) / items.length], [0, 0, 0]);
    const mode = pivotMode(), pivot = mode === 'cursor' && cursor3d() ? cursor3d() : centre;
    const around = mode !== 'each' && (items.length > 1 || (mode === 'cursor' && !!cursor3d()));
    const screen = screenOf(pivot) || [pointer.x, pointer.y];
    const ex = screenOf([pivot[0] + 1, pivot[1], pivot[2]]), ey = screenOf([pivot[0], pivot[1] + 1, pivot[2]]);
    const cross = ex && ey ? (ex[0] - screen[0]) * (ey[1] - screen[1]) - (ex[1] - screen[1]) * (ey[0] - screen[0]) : -1;
    modalOp = { kind, before: items.map(i => ({ id: i.id, state: clone(i) })), centre, pivot, around, screen, turn: cross < 0 ? -1 : 1, start: { x: pointer.x, y: pointer.y }, anchor: renderer.planePoint(pointer.x, pointer.y, centre[2]), axis: '', typed: '', ctrl: false };
    updateModal();
    return true;
  }
  function updateModal() {
    const op = modalOp; if (!op || op.kind === 'box' || op.kind === 'measure') return;
    const typed = op.typed !== '' && op.typed !== '-' && op.typed !== '.' && Number.isFinite(Number(op.typed)) ? Number(op.typed) : null;
    const pairs = op.before.map(b => ({ item: itemById(b.id), was: b.state })).filter(e => e.item), magnet = view.snap !== op.ctrl, axisName = op.axis ? op.axis.toUpperCase() : '';
    let label = '';
    if (op.kind === 'grab') {
      let d = [0, 0, 0];
      if (typed != null) d[{ '': 0, x: 0, y: 1, z: 2 }[op.axis]] = typed;
      else {
        if (op.axis === 'z') { const h = canvas.getBoundingClientRect().height || 1, unit = (camera.ortho ? camera.orthoHeight : 2 * camera.dist * Math.tan(rad(21))) / h; d[2] = -(pointer.y - op.start.y) * unit; }
        else { const q = renderer.planePoint(pointer.x, pointer.y, op.centre[2]); if (q && op.anchor) { d[0] = op.axis === 'y' ? 0 : q[0] - op.anchor[0]; d[1] = op.axis === 'x' ? 0 : q[1] - op.anchor[1]; } }
        d = d.map(v => magnet ? Math.round(v * 4) / 4 : Math.round(v * 100) / 100);
      }
      pairs.forEach(({ item, was }) => { item.x = +(was.x + d[0]).toFixed(3); item.y = +(was.y + d[1]).toFixed(3); item.z = +((was.z || 0) + d[2]).toFixed(3); });
      if (op.axis !== 'z') pairs.forEach(({ item }) => { if (GROUND_TYPES.has(item.type) && !(item.type === 'sfx' && Math.abs(num(item.pitchDeg, 0)) > 90)) item.z = surfaceUnder(item); });
      label = `Move${axisName ? ' along ' + axisName : ''}: ${op.axis === 'z' ? `Z ${d[2].toFixed(2)}` : op.axis === 'x' ? `X ${d[0].toFixed(2)}` : op.axis === 'y' ? `Y ${d[1].toFixed(2)}` : `X ${d[0].toFixed(2)}  Y ${d[1].toFixed(2)}`} m`;
    } else if (op.kind === 'rotate') {
      let deg;
      if (typed != null) deg = typed;
      else {
        const a0 = Math.atan2(op.start.y - op.screen[1], op.start.x - op.screen[0]), a1 = Math.atan2(pointer.y - op.screen[1], pointer.x - op.screen[0]);
        deg = ((((a1 - a0) * 180 / Math.PI) + 540) % 360 - 180) * op.turn;
        deg = magnet ? Math.round(deg / 15) * 15 : Math.round(deg);
      }
      const field = op.axis === 'x' ? 'pitchDeg' : op.axis === 'y' ? 'rollDeg' : 'rotationDeg', c = Math.cos(rad(deg)), s = Math.sin(rad(deg));
      pairs.forEach(({ item, was }) => {
        item[field] = +(((num(was[field], 0) + deg + 540) % 360) - 180).toFixed(2);
        if (field === 'rotationDeg' && op.around) { const dx = was.x - op.pivot[0], dy = was.y - op.pivot[1]; item.x = +(op.pivot[0] + dx * c - dy * s).toFixed(3); item.y = +(op.pivot[1] + dx * s + dy * c).toFixed(3); }
      });
      label = `Rotate${op.axis === 'x' ? ' (tilt forward)' : op.axis === 'y' ? ' (roll)' : ''}: ${deg}°`;
    } else {
      let f;
      if (typed != null) f = typed;
      else { const d0 = Math.hypot(op.start.x - op.screen[0], op.start.y - op.screen[1]) || 1; f = Math.hypot(pointer.x - op.screen[0], pointer.y - op.screen[1]) / d0; f = magnet ? Math.round(f * 10) / 10 : Math.round(f * 100) / 100; }
      f = clamp(f, 0.01, 100);
      const keys = { '': ['w', 'd', 'h'], x: ['w'], y: ['d'], z: ['h'] }[op.axis];
      pairs.forEach(({ item, was }) => {
        keys.forEach(k => { if (TYPES[item.type].size.includes(k) && Number.isFinite(Number(was[k]))) { const lim = FIELD_LIMITS[k] || [0.01, 1e3]; item[k] = +clamp(was[k] * f, lim[0], lim[1]).toFixed(3); } });
        if (item.type === 'model' && !op.axis) item.fitH = +clamp(modelMetrics(was).size[2] * f, 0.01, 60).toFixed(3);
        if (op.around && !op.axis) { item.x = +(op.pivot[0] + (was.x - op.pivot[0]) * f).toFixed(3); item.y = +(op.pivot[1] + (was.y - op.pivot[1]) * f).toFixed(3); }
      });
      label = `Scale${op.axis ? { x: ' width', y: ' depth', z: ' height' }[op.axis] : ''}: × ${f.toFixed(2)}`;
    }
    syncTwins(pairs.map(e => e.item)); staticDirty = true; requestFrame();
    say(`${label}${op.typed ? `  [${op.typed}]` : ''}  ·  X Y Z lock an axis  ·  type an amount  ·  Enter or click confirms  ·  Esc or right-click cancels`);
  }
  function endModal(confirm, quiet) {
    const op = modalOp; if (!op) return;
    modalOp = null;
    if (op.kind === 'box') { if (boxEl) boxEl.style.display = 'none'; if (!quiet) say(confirm ? '' : 'Box select cancelled.'); return; }
    if (op.kind === 'measure') { if (!confirm) { measure = null; if (!quiet) say('Measure cancelled.'); } staticDirty = true; requestFrame(); return; }
    const put = (item, state) => { Object.keys(item).forEach(k => delete item[k]); Object.assign(item, clone(state)); };
    const done = op.before.map(b => { const item = itemById(b.id); return item ? { id: b.id, state: clone(item) } : null; }).filter(Boolean);
    const originals = op.before.map(b => { const item = itemById(b.id); if (item) put(item, b.state); return item; }).filter(Boolean);
    syncTwins(originals);
    if (confirm) { commit({ grab: 'Move', rotate: 'Turn', scale: 'Resize' }[op.kind], () => { syncTwins(done.map(d => { const item = itemById(d.id); if (item) put(item, d.state); return item; }).filter(Boolean)); }); say(`${{ grab: 'Moved', rotate: 'Turned', scale: 'Resized' }[op.kind]} ${done.length} item${done.length === 1 ? '' : 's'}.`); }
    else { staticDirty = true; renderPanels(); requestFrame(); if (!quiet) say('Cancelled: nothing changed.'); }
  }
  /* Box select: press B, then drag a rectangle over the items. */
  function startBox() {
    if (modalOp) endModal(false, true);
    if (!boxEl) { boxEl = doc.createElement('div'); boxEl.style.cssText = 'position:absolute;z-index:5;display:none;pointer-events:none;border:1px dashed var(--color-accent);background:color-mix(in srgb,var(--color-accent) 14%,transparent)'; canvas.parentElement.appendChild(boxEl); }
    modalOp = { kind: 'box', from: null, add: false };
    say('Box select: drag a rectangle over the items. Shift adds to the selection. Esc or right-click cancels.');
  }
  function drawBox(to) {
    const op = modalOp; if (!op || op.kind !== 'box' || !op.from || !boxEl) return;
    const x = Math.min(op.from.x, to.x), y = Math.min(op.from.y, to.y), w = Math.abs(to.x - op.from.x), h = Math.abs(to.y - op.from.y), r = canvas.getBoundingClientRect(), pr = canvas.parentElement.getBoundingClientRect();
    Object.assign(boxEl.style, { display: 'block', left: `${x + r.left - pr.left}px`, top: `${y + r.top - pr.top}px`, width: `${w}px`, height: `${h}px` });
  }
  function finishBox(to) {
    const op = modalOp; if (!op || op.kind !== 'box' || !op.from) return;
    const x0 = Math.min(op.from.x, to.x), x1 = Math.max(op.from.x, to.x), y0 = Math.min(op.from.y, to.y), y1 = Math.max(op.from.y, to.y);
    const hit = layout.items.filter(i => itemShown(i) && !(localView && !localView.has(i.id))).filter(i => { const s = screenOf([i.x, i.y, (i.z || 0) + 0.3]); return s && s[0] >= x0 && s[0] <= x1 && s[1] >= y0 && s[1] <= y1; });
    const ids = new Set(op.add ? view.selection : []);
    hit.forEach(i => { ids.add(i.id); if (i.groupId) layout.items.forEach(o => { if (o.groupId === i.groupId) ids.add(o.id); }); });
    endModal(true, true);
    view.selection = ids; renderPanels(); requestFrame();
    say(`${hit.length} item${hit.length === 1 ? '' : 's'} in the box${hit.length ? '' : ': the box selects stage items by their base point'}.`);
  }
  doc.addEventListener('pointermove', event => {
    const p = local(event); pointer.x = p.x; pointer.y = p.y;
    if (!modalOp) return;
    if (modalOp.kind === 'box') drawBox(p); else if (modalOp.kind === 'measure') moveMeasure(p); else { modalOp.ctrl = event.ctrlKey || event.metaKey; updateModal(); }
  }, true);
  doc.addEventListener('pointerdown', event => {
    if (event.button === 2) pointer.right = true;
    if (event.button === 2 && event.shiftKey && !modalOp && event.target === canvas) pointer.cursorDown = local(event);
    if (!modalOp) return;
    event.preventDefault(); event.stopPropagation();
    if (modalOp.kind === 'box') { if (event.button === 0) { modalOp.from = local(event); modalOp.add = event.shiftKey; } else endModal(false); }
    else if (modalOp.kind === 'measure') { if (event.button === 0) clickMeasure(local(event)); else endModal(false); }
    else endModal(event.button === 0);
  }, true);
  doc.addEventListener('pointerup', event => {
    if (event.button === 2) pointer.right = false;
    if (event.button === 2 && pointer.cursorDown) { const up = local(event), moved = Math.hypot(up.x - pointer.cursorDown.x, up.y - pointer.cursorDown.y); pointer.cursorDown = null; if (moved < 5) { const q = groundPoint(up); if (q) setCursor(snapPoint(q)); } }
    if (modalOp && modalOp.kind === 'box' && modalOp.from && event.button === 0) { event.preventDefault(); event.stopPropagation(); finishBox(local(event)); }
  }, true);
  global.addEventListener('blur', () => { pointer.right = false; });
  doc.addEventListener('click', event => {
    if (event.target.closest('#stageKeys')) { toggleKeys(); return; }
    if (event.target.closest('[data-keys-close]')) { toggleKeys(false); return; }
  });
  doc.addEventListener('change', event => { if (event.target && event.target.id === 'stageKeymapSwitch') setKeymap(event.target.checked ? 'blender' : 'showave'); });
  function numpadView(code, ctrl) {
    const set = (yaw, pitch, ortho, name) => { cameraTween = null; Object.assign(camera, { yaw, pitch, ortho: ortho == null ? camera.ortho : ortho, preset: name || 'free' }); markView(name || ''); requestFrame(); };
    if (code === 'Numpad1') { if (ctrl) set(180, 0, true); else setView('front'); }
    else if (code === 'Numpad3') { if (ctrl) set(-90, 0, true); else setView('side'); }
    else if (code === 'Numpad7') { if (ctrl) set(0, -90, true); else setView('top'); }
    else if (code === 'Numpad9') set(camera.yaw + 180, -camera.pitch);
    else if (code === 'Numpad5') set(camera.yaw, camera.pitch, !camera.ortho, camera.preset);
    else if (code === 'Numpad4' || code === 'Numpad6') set(camera.yaw + (code === 'Numpad4' ? -15 : 15), camera.pitch);
    else if (code === 'Numpad8' || code === 'Numpad2') set(camera.yaw, clamp(camera.pitch + (code === 'Numpad8' ? 15 : -15), -89, 89));
    else if (code === 'NumpadAdd' || code === 'NumpadSubtract') { const k = code === 'NumpadAdd' ? 0.85 : 1 / 0.85; cameraTween = null; camera.dist = clamp(camera.dist * k, 1, 400); camera.orthoHeight = clamp(camera.orthoHeight * k, 1, 400); requestFrame(); }
    else if (code === 'NumpadDecimal') frameAll(view.selection.size ? new Set(view.selection) : null);
    else if (code === 'Numpad0') fohView();
    else if (code === 'NumpadDivide') {
      if (localView) { localView = null; say('Local view off: everything is shown again.'); }
      else { const ids = [...view.selection].filter(id => itemById(id)); if (!ids.length) { say('Select stage items first, then Numpad / shows only those.', 'bad'); return true; } localView = new Set(ids); say(`Local view: only the ${ids.length} selected item${ids.length === 1 ? '' : 's'} of the stage items are shown (lights, Grid Tool screens and the venue stay). Numpad / again to leave.`); }
      staticDirty = true; requestFrame();
    } else return false;
    return true;
  }
  function clearTransform(what) {
    const items = [...view.selection].map(itemById).filter(item => item && !item.locked);
    if (!items.length) return say('Select a stage item first.', 'bad');
    commit(`Clear ${what}`, () => {
      items.forEach(item => {
        if (what === 'position') { item.x = 0; item.y = 0; item.z = GROUND_TYPES.has(item.type) ? surfaceUnder(item) : num(TYPES[item.type].defaults.z, 0); }
        else if (what === 'rotation') { item.rotationDeg = 0; item.pitchDeg = 0; item.rollDeg = 0; }
        else { const d = TYPES[item.type].defaults; ['w', 'd', 'h'].forEach(k => { if (d[k] != null && TYPES[item.type].size.includes(k)) item[k] = d[k]; }); if (item.type === 'model') item.fitH = 0; }
      });
      syncTwins(items);
    });
    say(`${what[0].toUpperCase() + what.slice(1)} cleared for ${items.length} item${items.length === 1 ? '' : 's'}.`);
  }
  function setHidden(mode) {
    if (mode === 'show') { showEverything(); return; }
    const selected = new Set([...view.selection].filter(id => itemById(id)));
    const targets = mode === 'show' ? layout.items.filter(i => i.hidden) : mode === 'others' ? layout.items.filter(i => !selected.has(i.id) && !i.hidden) : layout.items.filter(i => selected.has(i.id));
    if (!targets.length) return say(mode === 'show' ? 'Nothing is hidden.' : 'Select stage items to hide.', mode === 'show' ? undefined : 'bad');
    commit(mode === 'show' ? 'Show all' : 'Hide', () => targets.forEach(item => { if (mode === 'show') delete item.hidden; else item.hidden = true; }));
    if (mode !== 'show') { targets.forEach(item => view.selection.delete(item.id)); renderPanels(); }
    say(mode === 'show' ? `${targets.length} hidden item${targets.length === 1 ? '' : 's'} shown again.` : `${targets.length} item${targets.length === 1 ? '' : 's'} hidden (still counted in Rig & Power). Alt+H shows everything again.`);
  }
  /* Show and hide (kit show-hide): what is hidden now, the setters, the venue rows of the list, the Show / hide panel and
     the one-click way back. */
  /* The parts the venue has. The list is drawn before the picture is rebuilt, so the parts are worked out here from the
     venue's settings (once for each change of them), not read from the last picture. */
  function venueParts() {
    if (!Venue || !layout.venue || layout.venue.type === 'none') return [];
    const key = JSON.stringify(layout.venue, (name, value) => (name === 'hide' ? undefined : value));
    if (key !== venuePartsKey) { const built = Venue.build(layout.venue, { colour: hexRgb }); venuePartsKey = key; venuePartsList = Array.isArray(built.parts) ? built.parts : []; }
    return venuePartsList;
  }
  function hiddenReport() {
    const h = venueHide(), hasVenue = !!(layout.venue && layout.venue.type !== 'none');
    const out = {
      kinds: [...hiddenKinds()], venue: hasVenue && !!h.all, venueParts: hasVenue ? venueParts().filter(p => h[p.key]).map(p => p.key) : [],
      items: layout.items.filter(i => i.hidden).map(i => i.id), walls: gridWalls().filter(w => !w.attached && w.place.hidden).map(w => w.gridId),
      lights: rig.fixtures.filter(f => lightHidden(f.id)).map(f => f.id)
    };
    out.count = out.kinds.length + (out.venue ? 1 : 0) + out.venueParts.length + out.items.length + out.walls.length + out.lights.length;
    return out;
  }
  function pruneHidden() {
    for (const id of [...view.selection]) {
      const item = itemById(id);
      if ((item && !itemShown(item)) || (id.startsWith('light:') && (kindHidden('lights') || lightHidden(id.slice(6))))) view.selection.delete(id);
    }
  }
  function setKindHidden(kind, hidden) {
    if (!KINDS.some(row => row[0] === kind)) return false;
    const next = new Set(hiddenKinds()); if (hidden) next.add(kind); else next.delete(kind);
    setPref('hideKinds', next.size ? KINDS.map(row => row[0]).filter(key => next.has(key)) : null, hidden ? 'Hide a kind of thing' : 'Show a kind of thing');
    pruneHidden(); renderPanels(); requestFrame();
    return true;
  }
  function setVenueHidden(part, hidden) {
    if (!layout.venue || layout.venue.type === 'none') return false;
    const key = !part || part === 'all' ? 'all' : String(part);
    commit(hidden ? 'Hide venue' : 'Show venue', l => { const h = Object.assign({}, l.venue.hide); if (hidden) h[key] = true; else delete h[key]; l.venue = Object.assign({}, l.venue, { hide: h }); });
    return true;
  }
  /* The lens or optical mode a light has, where ACME states the angle per option (an ordered lens, a lens set by hand,
     a mode the chart does not tie to a channel). Kept in the Stage layout with the light's mount and aim; an empty
     name goes back to the first option the leaflet lists. (stage-lights step 4) */
  function setLightLens(ids, lens) {
    const list = (Array.isArray(ids) ? ids : [ids]).map(String).filter(id => fixtureById(id));
    if (!list.length) return 0;
    const name = String(lens || '').slice(0, 60);
    commit('Lens', l => list.forEach(id => { const pref = Object.assign({}, l.lights[id]); if (name) pref.lens = name; else delete pref.lens; if (Object.keys(pref).length) l.lights[id] = pref; else delete l.lights[id]; }));
    requestFrame();
    return list.length;
  }
  function setLightHidden(id, hidden) {
    if (!fixtureById(id)) return false;
    commit(hidden ? 'Hide light' : 'Show light', l => { const pref = Object.assign({}, l.lights[id]); if (hidden) pref.hidden = true; else delete pref.hidden; if (Object.keys(pref).length) l.lights[id] = pref; else delete l.lights[id]; });
    if (hidden) { view.selection.delete(`light:${id}`); renderPanels(); }
    return true;
  }
  function showEverything() {
    const report = hiddenReport();
    if (!report.count) { say('Nothing is hidden.'); return 0; }
    commit('Show everything', l => {
      l.items.forEach(item => { delete item.hidden; });
      Object.keys(l.screenWalls).forEach(id => { if (l.screenWalls[id] && l.screenWalls[id].hidden) l.screenWalls[id] = Object.assign({}, l.screenWalls[id], { hidden: false }); });
      Object.keys(l.lights).forEach(id => { if (l.lights[id] && l.lights[id].hidden) { const pref = Object.assign({}, l.lights[id]); delete pref.hidden; if (Object.keys(pref).length) l.lights[id] = pref; else delete l.lights[id]; } });
      if (l.venue && l.venue.hide) { const venue = Object.assign({}, l.venue); delete venue.hide; l.venue = venue; }
      const prefs = Object.assign({}, l.extra && l.extra.stagePrefs); delete prefs.hideKinds; l.extra = Object.assign({}, l.extra, { stagePrefs: prefs });
    });
    say(`${report.count} hidden thing${report.count === 1 ? '' : 's'} shown again.`);
    return report.count;
  }
  /* The venue in the list: the whole venue first, then one row for each part it has. A row's name opens the venue's
     inspector; its eye hides that part in the 3D view. */
  function venueRows() {
    if (!layout.venue || layout.venue.type === 'none') return '';
    const h = venueHide(), parts = venueParts(), title = VENUE_TITLES[layout.venue.type] || 'Venue';
    const fixed = { rename: false, renameTitle: 'The venue is set up in its inspector: click its name', lock: false, lockTitle: 'The venue does not move', del: false, deleteTitle: 'To remove the venue, choose No venue in its inspector' };
    const whole = outlinerRow('venue', title, h.all ? 'hidden' : `${parts.length} part${parts.length === 1 ? '' : 's'}`, 'venue', Object.assign({ hidden: !!h.all, eyeTitle: h.all ? `Show the ${title.toLowerCase()}` : `Hide the whole ${title.toLowerCase()}` }, fixed));
    return whole + parts.map(p => {
      const off = !!h[p.key], kind = venuePartKind(p.key), kindOff = kindHidden(kind);
      return outlinerRow(`venue:${p.key}`, p.label, off ? 'hidden' : p.meta || '', 'venue', Object.assign({ hidden: off || !!h.all || kindOff, eye: !h.all && !kindOff,
        eyeTitle: h.all ? `Show the ${title.toLowerCase()} first` : kindOff ? `${kindLabel(kind)} is switched off in Show / hide` : off ? `Show ${p.label}` : `Hide ${p.label}` }, fixed));
    }).join('');
  }
  function kindCounts() {
    const n = {}; KINDS.forEach(row => { n[row[0]] = 0; });
    layout.items.forEach(item => { n[KIND_OF[item.type] || 'set']++; });
    n.screens += gridWalls().length; n.lights = rig.fixtures.length;
    n.venue = layout.venue && layout.venue.type !== 'none' ? venueParts().filter(p => venuePartKind(p.key) === 'venue').length : 0;
    n.audience = venueBuilt && venueBuilt.crowd ? venueBuilt.crowd.length : 0;
    return n;
  }
  function showPanelHtml() {
    const off = hiddenKinds(), n = kindCounts(), report = hiddenReport();
    const row = ([key, label]) => `<button type="button" class="btn stage-show-row" data-kind-eye="${key}" aria-pressed="${!off.has(key)}" title="${off.has(key) ? 'Show' : 'Hide'} ${safe(label.toLowerCase())} in the 3D view">${srcSvg(off.has(key) ? 'eyeOff' : 'eye')}<span>${safe(label)}</span><em>${n[key].toLocaleString('en-GB')}</em></button>`;
    return `<div class="stage-show" id="stageShowPanel" role="group" aria-label="Show or hide kinds of things"><p>Switch a whole kind of thing off in the 3D view. Hidden things stay in the Show and in Rig &amp; Power.</p><div class="stage-show-rows">${KINDS.map(row).join('')}</div>`
      + `<div class="stage-show-foot"><span data-hidden-count>${report.count ? `${report.count} hidden` : 'Nothing is hidden'}</span><button type="button" class="btn" data-show-all${report.count ? '' : ' disabled'}>Show everything</button></div></div>`;
  }
  function hiddenChip() {
    const count = hiddenReport().count;
    return count ? `<button type="button" class="stage-hidden-chip" data-show-all title="Show everything that is hidden (Alt+H with Blender keys)">${srcSvg('eyeOff')}<span><b>${count}</b> hidden · Show all</span></button>` : '';
  }
  /* 3D cursor, pivot choice, measure tool and collections, in Blender's style (SHOWAVE's own code).
     The cursor and the pivot choice are kept in the Show with the key set; a measurement is only on screen. */
  let measure = null;
  const stagePrefs = () => (layout.extra && layout.extra.stagePrefs) || {};
  const cursor3d = () => { const c = stagePrefs().cursor; return Array.isArray(c) && c.length === 3 && c.every(v => Number.isFinite(v)) ? c : null; };
  const pivotMode = () => (['median', 'cursor', 'each'].includes(stagePrefs().pivot) ? stagePrefs().pivot : 'median');
  function setPref(key, value, reason) {
    commit(reason, l => { const prefs = Object.assign({}, l.extra && l.extra.stagePrefs); if (value == null) delete prefs[key]; else prefs[key] = value; l.extra = Object.assign({}, l.extra, { stagePrefs: prefs }); }, { noHistory: true });
  }
  /* The point on the floor, or on the deck top, under a canvas position. */
  function groundPoint(p) {
    const q = renderer.planePoint(p.x, p.y, 0); if (!q) return null;
    const z = surfaceUnder({ x: q[0], y: q[1] });
    if (z > 0.001) { const r = renderer.planePoint(p.x, p.y, z); if (r && Math.abs(surfaceUnder({ x: r[0], y: r[1] }) - z) < 0.001) return [r[0], r[1], z]; }
    return [q[0], q[1], 0];
  }
  /* With the magnet on a point snaps to a nearby item's base point, else to the 0.25 m grid. */
  function snapPoint(q) {
    if (!view.snap) return q.map(v => +v.toFixed(3));
    const nearest = layout.items.filter(i => !i.hidden).map(i => ({ i, d: Math.hypot(i.x - q[0], i.y - q[1]) })).sort((a, b) => a.d - b.d)[0];
    if (nearest && nearest.d < 0.35) return [nearest.i.x, nearest.i.y, +(nearest.i.z || 0).toFixed(3)];
    return [Math.round(q[0] * 4) / 4, Math.round(q[1] * 4) / 4, +q[2].toFixed(3)];
  }
  function setCursor(point) {
    const next = Array.isArray(point) && point.length === 3 && point.every(v => Number.isFinite(v)) ? point.map(v => +Number(v).toFixed(3)) : null;
    if (!next && !cursor3d()) return say('There is no 3D cursor to remove. Shift+right-click places one.');
    setPref('cursor', next, '3D cursor'); renderKeysPanel();
    say(next ? `3D cursor at X ${next[0].toFixed(2)} · Y ${next[1].toFixed(2)} · Z ${next[2].toFixed(2)} m. New pieces are added here; choose 3D cursor in Keys to turn and resize around it. Shift+C removes it.` : '3D cursor removed: new pieces are added at the view centre again.');
  }
  function setPivot(mode) {
    const next = ['median', 'cursor', 'each'].includes(mode) ? mode : 'median';
    setPref('pivot', next === 'median' ? null : next, 'Pivot'); renderKeysPanel();
    say({ median: 'Turning and resizing go around the middle of the selection.', cursor: cursor3d() ? 'Turning and resizing go around the 3D cursor.' : 'Turning and resizing will go around the 3D cursor once you place one (Shift+right-click).', each: 'Each item turns and resizes around its own base point.' }[next]);
  }
  function selectionMedian() {
    const items = [...view.selection].map(itemById).filter(Boolean);
    return items.length ? items.reduce((a, i) => [a[0] + i.x / items.length, a[1] + i.y / items.length, a[2] + (i.z || 0) / items.length], [0, 0, 0]) : null;
  }
  function runTool(tool) {
    if (tool === 'measure') return startMeasure();
    if (tool === 'cursor-off') return setCursor(null);
    const median = selectionMedian();
    if (!median) return say('Select stage items first.', 'bad');
    if (tool === 'cursor-to-selection') return setCursor(median);
    const c = cursor3d(); if (!c) return say('Place the 3D cursor first (Shift+right-click on the stage).', 'bad');
    const items = [...view.selection].map(itemById).filter(item => item && !item.locked), dx = c[0] - median[0], dy = c[1] - median[1];
    commit('Selection to cursor', () => { items.forEach(item => { item.x = +(item.x + dx).toFixed(3); item.y = +(item.y + dy).toFixed(3); if (GROUND_TYPES.has(item.type)) item.z = surfaceUnder(item); }); syncTwins(items); });
    say(`${items.length} item${items.length === 1 ? '' : 's'} moved to the 3D cursor.`);
  }
  function measureText(m) {
    const d = [m.b[0] - m.a[0], m.b[1] - m.a[1], m.b[2] - m.a[2]], length = Math.hypot(d[0], d[1], d[2]);
    return { length, text: `${length.toFixed(2)} m`, detail: `across ${Math.abs(d[0]).toFixed(2)} · deep ${Math.abs(d[1]).toFixed(2)} · up ${Math.abs(d[2]).toFixed(2)} m` };
  }
  function startMeasure() {
    if (modalOp) endModal(false, true);
    measure = null; modalOp = { kind: 'measure' }; staticDirty = true; requestFrame();
    say('Measure: click the first point, then the second. With the magnet on, points snap to item base points and to 0.25 m. Esc or right-click cancels.');
  }
  function moveMeasure(p) {
    if (!measure || !measure.a || measure.done) return;
    const q = groundPoint(p); if (!q) return;
    measure.b = snapPoint(q); staticDirty = true; requestFrame();
    const t = measureText(measure); say(`Measure: ${t.text} (${t.detail}). Click to fix the second point.`);
  }
  function clickMeasure(p) {
    const q = groundPoint(p); if (!q) return;
    const point = snapPoint(q);
    if (!measure || !measure.a) { measure = { a: point, b: point.slice(), done: false }; staticDirty = true; requestFrame(); say('Measure: first point set. Click the second point.'); return; }
    measure.b = point; measure.done = true;
    const t = measureText(measure); endModal(true, true);
    say(`Measured ${t.text} (${t.detail}). Esc clears it; Shift+M measures again.`);
  }
  /* Cursor and measurement drawn into the scene: a white floor cross with a red post, and an amber line between posts. */
  function buildHelpers(solids) {
    const c = cursor3d();
    if (c) {
      const m = mat(); M.translate(m, c[0], c[1], c[2]);
      box(solids, m, 0, 0, 0.012, 0.7, 0.016, 0.016, [0.9, 0.9, 0.9], { emit: [1, 1, 1, 0.9] });
      box(solids, m, 0, 0, 0.012, 0.016, 0.7, 0.016, [0.9, 0.9, 0.9], { emit: [1, 1, 1, 0.9] });
      box(solids, m, 0, 0, 0.35, 0.016, 0.016, 0.7, [0.9, 0.2, 0.15], { emit: [1, 0.25, 0.2, 1.3] });
    }
    if (measure && measure.a && measure.b) {
      const a = measure.a, b = measure.b, d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], length = Math.hypot(d[0], d[1], d[2]), amber = [1, 0.8, 0.2];
      [a, b].forEach(p => { const m = mat(); M.translate(m, p[0], p[1], p[2]); box(solids, m, 0, 0, 0.15, 0.03, 0.03, 0.3, amber, { emit: [1, 0.8, 0.2, 1.4] }); });
      if (length > 0.01) { const m = mat(); M.translate(m, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2 + 0.03); box(solids, m, 0, 0, 0, length, 0.025, 0.025, amber, { rz: Math.atan2(d[1], d[0]), ry: -Math.asin(clamp(d[2] / length, -1, 1)), emit: [1, 0.8, 0.2, 1.4] }); }
    }
  }
  function helperTags() {
    if (!measure || !measure.a || !measure.b || !renderer || view.clean) return [];
    const mid = [(measure.a[0] + measure.b[0]) / 2, (measure.a[1] + measure.b[1]) / 2, (measure.a[2] + measure.b[2]) / 2 + 0.3], s = renderer.project(mid);
    return s ? [`<span class="stage-tag stage-measure-tag" style="transform:translate(${Math.round(s.x)}px,${Math.round(s.y - 6)}px) translate(-50%,-100%)">${safe(measureText(measure).text)}</span>`] : [];
  }
  /* Collections: a name on each item. The item list groups them, and a collection can be selected, hidden or shown. */
  const collectionNames = () => [...new Set(layout.items.map(i => i.collection).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const collectionField = (value, many) => `<label class="stage-field wide"><span>${many ? 'Collection for all selected' : 'Collection'}</span><input type="text" ${many ? 'data-collection-many' : 'data-field="collection"'} list="stageCollectionNames" maxlength="40" value="${safe(value || '')}" placeholder="None"></label><datalist id="stageCollectionNames">${collectionNames().map(n => `<option value="${safe(n)}"></option>`).join('')}</datalist>`;
  function commonCollection(ids) { const names = new Set(ids.map(id => (itemById(id) || {}).collection || '')); return names.size === 1 ? [...names][0] : ''; }
  function itemRows() {
    const row = i => outlinerRow(i.id, i.name, (i.type === 'sfx' ? (EFFECTS[i.effect] || EFFECTS.spark).label : TYPES[i.type].label) + (i.hidden ? ' · hidden' : ''), i.type, { hidden: !!i.hidden, locked: !!i.locked, icon: i.type === 'sfx' ? 'sfx-' + (i.effect || 'spark') : i.type });
    return layout.items.filter(i => !i.collection).map(row).join('') + collectionNames().map(name => {
      const members = layout.items.filter(i => i.collection === name), open = !view.collapsed.has('col:' + name), allHidden = members.every(i => i.hidden);
      return `<div class="stage-collection"><div class="stage-collection-bar"><button type="button" class="stage-group-head" data-group="col:${safe(name)}" aria-expanded="${open}"><span>${safe(name)}</span><em>${members.length}</em></button><button type="button" data-collection-select="${safe(name)}" title="Select everything in ${safe(name)}">Select</button><button type="button" data-collection-eye="${safe(name)}" aria-pressed="${allHidden}" title="${allHidden ? 'Show' : 'Hide'} everything in ${safe(name)}">${allHidden ? 'Show' : 'Hide'}</button></div>${open ? members.map(row).join('') : ''}</div>`;
    }).join('');
  }
  function setCollection(ids, value) {
    const name = String(value || '').trim().slice(0, 40), items = ids.map(itemById).filter(Boolean);
    if (!items.length) return;
    commit(name ? `Collection ${name}` : 'Leave collection', () => items.forEach(item => { if (name) item.collection = name; else delete item.collection; }));
    say(name ? `${items.length} item${items.length === 1 ? '' : 's'} in the collection "${name}".` : `${items.length} item${items.length === 1 ? '' : 's'} taken out of their collection.`);
  }
  doc.addEventListener('click', event => {
    const tool = event.target.closest('[data-tool]'); if (tool) { runTool(tool.dataset.tool); return; }
    const showToggle = event.target.closest('[data-show-toggle]');
    if (showToggle) { view.showPanel = !view.showPanel; renderOutliner(); const again = doc.querySelector('[data-show-toggle]'); if (again) again.focus(); return; }
    const kindEye = event.target.closest('[data-kind-eye]');
    if (kindEye) {
      const kind = kindEye.dataset.kindEye, hide = !kindHidden(kind);
      setKindHidden(kind, hide);
      say(`${kindLabel(kind)} ${hide ? 'hidden in the 3D view (still in the Show and in Rig & Power)' : 'shown again'}.`);
      const again = doc.querySelector(`[data-kind-eye="${kind}"]`); if (again) again.focus();
      return;
    }
    if (event.target.closest('[data-show-all]')) { showEverything(); return; }
    if (event.target.closest('[data-venue-eye]')) { const was = !!venueHide().all; setVenueHidden('all', !was); say(was ? 'The venue is shown again.' : 'The venue is hidden in the 3D view (still in the Show and in Rig & Power).'); return; }
    const pick = event.target.closest('[data-collection-select]');
    if (pick) { view.selection = new Set(layout.items.filter(i => i.collection === pick.dataset.collectionSelect && !i.hidden).map(i => i.id)); renderPanels(); requestFrame(); say(`${view.selection.size} item${view.selection.size === 1 ? '' : 's'} selected in "${pick.dataset.collectionSelect}".`); return; }
    const eye = event.target.closest('[data-collection-eye]');
    if (eye) {
      const name = eye.dataset.collectionEye, members = layout.items.filter(i => i.collection === name), show = members.every(i => i.hidden);
      commit(show ? 'Show collection' : 'Hide collection', () => members.forEach(item => { if (show) delete item.hidden; else item.hidden = true; }));
      if (!show) { members.forEach(item => view.selection.delete(item.id)); renderPanels(); }
      say(show ? `"${name}" is shown again.` : `"${name}" is hidden (still counted in Rig & Power).`);
    }
  });
  doc.addEventListener('change', event => {
    const target = event.target; if (!target) return;
    if (target.id === 'stagePivot') setPivot(target.value);
    else if (target.dataset && target.dataset.collectionMany != null) setCollection([...view.selection], target.value);
  });

  /* Keys handled before the older shortcuts. Returns true when the key was used here. */
  function stageKey(event) {
    const key = event.key, lower = key.toLowerCase(), code = event.code || '', ctrl = event.ctrlKey || event.metaKey, alt = event.altKey, shift = event.shiftKey, plain = !ctrl && !alt && !shift;
    if (modalOp) {
      event.preventDefault();
      if (key === 'Escape') endModal(false);
      else if (modalOp.kind === 'box' || modalOp.kind === 'measure') return true;
      else if (key === 'Enter') endModal(true);
      else if (plain && lower.length === 1 && 'xyz'.includes(lower)) { modalOp.axis = modalOp.axis === lower ? '' : lower; modalOp.typed = ''; updateModal(); }
      else if (/^[0-9.]$/.test(key)) { if (key !== '.' || !modalOp.typed.includes('.')) modalOp.typed += key; updateModal(); }
      else if (key === '-') { modalOp.typed = modalOp.typed.startsWith('-') ? modalOp.typed.slice(1) : '-' + modalOp.typed; updateModal(); }
      else if (key === 'Backspace') { modalOp.typed = modalOp.typed.slice(0, -1); updateModal(); }
      else if (plain && lower.length === 1 && 'grs'.includes(lower) && (lower === 'g' || blenderKeys())) { const next = { g: 'grab', r: 'rotate', s: 'scale' }[lower]; if (next !== modalOp.kind) startModal(next); }
      return true;
    }
    const keysPanel = byId('stageKeysPanel');
    if (key === 'Escape' && keysPanel && !keysPanel.hidden) { toggleKeys(false); return true; }
    if (key === '?') { event.preventDefault(); toggleKeys(); return true; }
    if (/^Numpad/.test(code) && !alt && !shift && numpadView(code, ctrl)) { event.preventDefault(); return true; }
    if (shift && !ctrl && !alt && lower === 'd') { event.preventDefault(); if (duplicateSelection(0)) startModal('grab'); return true; }
    if (plain && lower === 'g') { event.preventDefault(); startModal('grab'); return true; }
    if (shift && !ctrl && !alt && lower === 'm') { event.preventDefault(); startMeasure(); return true; }
    if (shift && !ctrl && !alt && lower === 'c') { event.preventDefault(); setCursor(null); return true; }
    if (key === 'Escape' && measure) { measure = null; staticDirty = true; requestFrame(); say('Measurement cleared.'); return true; }
    if (plain && lower === 'n') { event.preventDefault(); toggleRegion('side'); return true; }
    if (!blenderKeys()) return false;
    if (plain && lower === 't' && !pointer.right) { event.preventDefault(); toggleRegion('tools'); return true; }
    if (pointer.right && plain && lower.length === 1 && 'wasdqe'.includes(lower)) return false;
    if (plain && lower === 'r') { event.preventDefault(); startModal('rotate'); return true; }
    if (plain && lower === 's') { event.preventDefault(); startModal('scale'); return true; }
    if (alt && !ctrl && !shift && lower.length === 1 && 'grs'.includes(lower)) { event.preventDefault(); clearTransform({ g: 'position', r: 'rotation', s: 'size' }[lower]); return true; }
    if (plain && lower === 'x') { event.preventDefault(); if (view.selection.size) deleteSelection(); else say('Nothing selected to delete. Effects are on Shift+X in Blender keys.'); return true; }
    if (plain && lower === 'a') { event.preventDefault(); view.selection = new Set(layout.items.filter(i => itemShown(i) && !(localView && !localView.has(i.id))).map(i => i.id)); renderPanels(); requestFrame(); say(`${view.selection.size} stage item${view.selection.size === 1 ? '' : 's'} selected.`); return true; }
    if (alt && !ctrl && !shift && lower === 'a') { event.preventDefault(); select(null); return true; }
    if (ctrl && !alt && !shift && lower === 'i') { event.preventDefault(); const now = view.selection; view.selection = new Set(layout.items.filter(i => itemShown(i) && !now.has(i.id)).map(i => i.id)); renderPanels(); requestFrame(); return true; }
    if (!ctrl && lower === 'h') { event.preventDefault(); setHidden(alt ? 'show' : shift ? 'others' : 'selected'); return true; }
    if (plain && lower === 'b') { event.preventDefault(); startBox(); return true; }
    if (shift && !ctrl && !alt && lower === 'b') { event.preventDefault(); if (!event.repeat) triggerBlinder(true); return true; }
    if (shift && !ctrl && !alt && lower === 'x') { event.preventDefault(); setEffects(!view.effects); return true; }
    if (key === 'Home' && !ctrl) { event.preventDefault(); frameAll(null); return true; }
    if (plain && lower.length === 1 && 'wdqe'.includes(lower)) return true;
    return false;
  }

  /* ------------------------------------------------------------------ keyboard */
  doc.addEventListener('keydown', event => {
    const target = event.target;
    if (target && (/^(INPUT|SELECT|TEXTAREA)$/.test(target.tagName) || target.isContentEditable)) return;
    const key = event.key, lower = key.toLowerCase(), ctrl = event.ctrlKey || event.metaKey;
    if (stageKey(event)) return;
    if (!ctrl && !event.altKey && (!blenderKeys() || pointer.right) && 'wasdqe'.includes(lower) && lower.length === 1 && !(event.shiftKey && lower === 'a' && !flyKeys.size)) {
      event.preventDefault(); flyKeys.add(lower); if (event.shiftKey) flyKeys.add('shift'); requestFrame(); return;
    }
    if (ctrl && lower === 'z' && !event.shiftKey) { event.preventDefault(); undo(); }
    else if (ctrl && (lower === 'y' || (lower === 'z' && event.shiftKey))) { event.preventDefault(); redo(); }
    else if (ctrl && lower === 'd') { event.preventDefault(); duplicateSelection(); }
    else if (ctrl && lower === 'c') { event.preventDefault(); copySelection(); }
    else if (ctrl && lower === 'v') { event.preventDefault(); pasteClipboard(); }
    else if (ctrl && lower === 'g') { event.preventDefault(); groupSelection(!event.shiftKey); }
    else if (ctrl && lower === 'm') { event.preventDefault(); mirrorSelection(); }
    else if (ctrl && lower === 's') { event.preventDefault(); saveShow(); }
    else if (key === 'Tab') { event.preventDefault(); setCleanView(!view.clean); }
    else if (key === 'Delete' || key === 'Backspace') { if (view.selection.size) { event.preventDefault(); deleteSelection(); } }
    else if (key === 'Escape') {
      const modal = byId('stageEngModal');
      if (modal && !modal.hidden) { modal.hidden = true; return; }
      if (view.clean) { setCleanView(false); return; }
      closeAddMenu(); select(null);
    }
    else if (event.shiftKey && lower === 'a') { event.preventDefault(); toggleAddMenu(); }
    else if (!ctrl && !event.altKey && /^[1-5]$/.test(key)) { setView(['front', 'top', 'side', 'orbit', 'audience'][Number(key) - 1]); }
    else if (!ctrl && lower === 'f') { frameAll(view.selection.size ? new Set(view.selection) : null); }
    else if (!ctrl && (lower === 'h' || key === 'Home')) { fohView(); }
    else if (!ctrl && lower === 't') { setGizmo('move'); }
    else if (!ctrl && lower === 'r') { setGizmo('rotate'); }
    else if (!ctrl && lower === 'l') { setSymmetry(!view.symmetry); }
    else if (!ctrl && lower === 'm') { view.snap = !view.snap; renderStatus(); say(view.snap ? 'Magnet on: moves snap to 0.25 m, edges and deck tops.' : 'Magnet off: free moves.'); }
    else if (!ctrl && !event.altKey && lower === 'x') { setEffects(!view.effects); }
    else if (!ctrl && !event.altKey && lower === 'p') { fireAndSay(); }
    else if (!ctrl && !event.altKey && lower === 'k') { setMode('preview', view.mode === 'preview' && view.look === 'blackout' ? 'full' : 'blackout'); }
    else if (!ctrl && !event.altKey && lower === 'b' && !event.repeat) { triggerBlinder(true); }
    else if (/^Arrow/.test(key) && view.selection.size) { event.preventDefault(); nudge(key, event.shiftKey ? 1 : 0.1); }
    else if ((key === 'PageUp' || key === 'PageDown') && view.selection.size) { event.preventDefault(); nudge(key, event.shiftKey ? 1 : 0.1); }
  });
  doc.addEventListener('keyup', event => {
    const lower = String(event.key || '').toLowerCase();
    if (lower === 'shift') flyKeys.delete('shift');
    if (flyKeys.delete(lower) && ![...flyKeys].some(k => k !== 'shift')) flyKeys.clear();
    if (lower === 'b' && view.blinder) triggerBlinder(false);
  });
  global.addEventListener('blur', () => { flyKeys.clear(); if (view.blinder) triggerBlinder(false); });
  function nudge(key, step) {
    const ids = [...view.selection].filter(id => itemById(id));
    if (!ids.length) return say('Arrow keys move stage items. Move lights by dragging them or in GSL5.');
    const d = { ArrowLeft: [-step, 0, 0], ArrowRight: [step, 0, 0], ArrowUp: [0, step, 0], ArrowDown: [0, -step, 0], PageUp: [0, 0, step], PageDown: [0, 0, -step] }[key];
    commit('Nudge', l => { ids.forEach(id => { const item = l.items.find(i => i.id === id); if (item) { item.x = +(item.x + d[0]).toFixed(3); item.y = +(item.y + d[1]).toFixed(3); item.z = +(item.z + d[2]).toFixed(3); } }); syncTwins(ids.map(itemById)); });
  }
  function setGizmo(mode) {
    view.gizmo = mode === 'rotate' || mode === 'select' ? mode : 'move'; $$('[data-gizmo]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.gizmo === mode)));
    say(mode === 'select' ? 'Select: click to select, drag a selected thing to move it. No gizmo is drawn.' : mode === 'rotate' ? 'Turn: drag a ring (blue turns, red tilts forward, green rolls); magnet snaps to 15°.' : 'Move: drag an arrow along X, Y or Z; magnet snaps to 5 cm.'); requestFrame(); renderStatus();
  }
  function setSymmetry(on) {
    view.symmetry = !!on; const b = byId('stageSymmetry'); if (b) b.setAttribute('aria-pressed', String(view.symmetry));
    say(view.symmetry ? 'Live symmetry on: mirror twins follow moves, turns and sizes; new items off-centre get a twin.' : 'Live symmetry off.');
    renderStatus();
  }
  function triggerBlinder(on) {
    const next = !!on;
    if (next) needShow();
    if (!next && view.blinder) view.blinderReleaseAt = (performance.now() - startedAt) / 1000;
    view.blinder = next;
    const btn = byId('stageBlinder'); if (btn) btn.setAttribute('aria-pressed', String(view.blinder));
    requestFrame();
  }
  function setCleanView(on) {
    view.clean = !!on;
    root.classList.toggle('is-clean', view.clean);
    const btn = byId('stageCleanBtn'); if (btn) btn.setAttribute('aria-pressed', String(view.clean));
    const exit = byId('stageExitClean'); if (exit) exit.hidden = !view.clean;
    requestFrame();
  }

  /* ------------------------------------------------------------------ panels */
  function say(text, tone) {
    const out = byId('stageMessage'); if (!out) return;
    out.textContent = text || ''; out.dataset.tone = tone || '';
    clearTimeout(messageTimer);
    delete out.dataset.stale;
    if (text) messageTimer = setTimeout(() => { if (out.textContent === text) out.dataset.stale = '1'; }, 7000);
  }
  function renderStatus() {
    syncKeysButton();
    const gsl = byId('stageGslStatus'), grid = byId('stageGridStatus'), bpmChip = byId('stageBpmChip');
    const isLive = gsl5Live();
    if (gsl) {
      gsl.dataset.state = isLive ? (live.armed ? 'armed' : 'live') : rig.fixtures.length ? 'rest' : 'off';
      gsl.querySelector('span').textContent = isLive ? `GSL5 live · ${rig.fixtures.length} light${rig.fixtures.length === 1 ? '' : 's'}${live.armed ? ' · output armed' : ''}` : rig.fixtures.length ? `GSL5 closed · ${rig.fixtures.length} lights at rest` : 'GSL5 not running';
    }
    const open = byId('stageOpenGsl5'); if (open) open.hidden = isLive;
    const walls = gridWalls(), screens = walls.reduce((n, w) => n + w.cards.length, 0);
    if (grid) { grid.dataset.state = screens ? 'live' : 'off'; grid.querySelector('span').textContent = screens ? `Grid Tool · ${screens} screen${screens === 1 ? '' : 's'}` : 'Grid Tool · no screens yet'; }
    if (bpmChip) { bpmChip.querySelector('span').textContent = `${Math.round(view.bpm)} BPM${view.bpmSync ? ' · Sync' : ''}${media && media.micActive ? ' · Mic' : ''}`; }
    const magnet = byId('stageMagnet'); if (magnet) magnet.setAttribute('aria-pressed', String(view.snap));
    const stats = byId('stageStats');
    if (stats) {
      const items = layout.items.length, allScreens = screens + layout.items.filter(i => i.type === 'screen').length;
      const venueText = layout.venue && layout.venue.type !== 'none' ? ` · ${{ outdoor: 'outdoor stage', indoor: 'indoor hall', arena: 'arena', open: 'open space' }[layout.venue.type]}${venueBuilt && venueBuilt.crowd && venueBuilt.crowd.length ? ` · <b>${venueBuilt.crowd.length}</b> people` : ''}` : '';
      stats.innerHTML = `<span><b data-view-name>${viewName()}</b> · <b>${items}</b> item${items === 1 ? '' : 's'} · <b>${rig.fixtures.length}</b> light${rig.fixtures.length === 1 ? '' : 's'} · <b>${allScreens}</b> screen${allScreens === 1 ? '' : 's'}${venueText}</span><small>${view.mode === 'preview' ? (view.director ? 'Auto Director · this view only' : 'Preview look · this view only, nothing sent') : isLive ? 'Live from GSL5' : 'Lights at rest'} · magnet ${view.snap ? 'on' : 'off'}${view.symmetry ? ' · symmetry' : ''}${view.effects ? ' · effects on' : ''}${view.bloom > 0.01 ? ' · HDR bloom' : ''}${renderScale < 0.99 ? ` · render ${Math.round(renderScale * 100)}%` : ''}</small>${hiddenChip()}`;
      if (!classicBars()) stats.innerHTML = `<span><b data-view-name>${viewName()}</b></span><small data-view-sub>${safe(selectionLine())}</small>${hiddenChip()}`;
    }
    const empty = byId('stageEmpty');
    if (empty) {
      empty.hidden = welcomeAsked ? false : !!(welcomeClosed || layout.items.length || rig.fixtures.length || screens || (layout.venue && layout.venue.type !== 'none'));
      const grid = byId('stageWelcomeGrid'); if (grid && !empty.hidden) grid.textContent = screens ? `${screens} on the stage` : 'none sent yet';
    }
    const badge = byId('stagePreviewBadge'); if (badge) badge.hidden = view.mode !== 'preview';
    root.classList.toggle('classic-bars', classicBars());
    root.classList.toggle('side-folded', regionFolded('side')); root.classList.toggle('tools-folded', regionFolded('tools'));
    if (liveSideWidth || savedPrefs().sideWidth) root.style.setProperty('--stage-side', (liveSideWidth || sideWidth()) + 'px'); else root.style.removeProperty('--stage-side');
    try { doc.dispatchEvent(new CustomEvent('showave-stage:change')); } catch (_) {}
  }
  /* Sources (2026-11-17). The user, on this list: "this should completely look like the add sources like showave broadcast",
     then chose Both: what is on the Stage reads like Broadcast's Sources dock, and adding works like Broadcast's Add sources.
     Each row is Broadcast's 20 px row: the item's icon and name (click selects, Ctrl or Shift adds, double-click frames it),
     then Rename, Show or Hide, Lock and Delete. Lights follow GSL5 and Grid Tool screens follow the Grid Tool, so the buttons
     they cannot use stay readable and say where that is done. */
  const SRC_ICONS = {
    eye: '<path d="M1.5 8S3.9 3.5 8 3.5 14.5 8 14.5 8 12.1 12.5 8 12.5 1.5 8 1.5 8z"/><circle cx="8" cy="8" r="2"/>',
    eyeOff: '<path d="M2.5 2.5l11 11M6.4 3.7A6.4 6.4 0 0 1 8 3.5c4.1 0 6.5 4.5 6.5 4.5a11.6 11.6 0 0 1-2 2.6M4.2 5.1A11.6 11.6 0 0 0 1.5 8s2.4 4.5 6.5 4.5c1 0 1.9-.3 2.7-.7"/>',
    lock: '<rect x="3.5" y="7" width="9" height="6.5" rx="1"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2"/>',
    unlock: '<rect x="3.5" y="7" width="9" height="6.5" rx="1"/><path d="M5.5 7V5a2.5 2.5 0 0 1 4.9-.7"/>',
    pencil: '<path d="M10.5 2.5l3 3-8 8H2.5v-3z"/>',
    trash: '<path d="M2.5 4.5h11M6 4.5v-2h4v2M4 4.5l.7 9h6.6l.7-9"/>',
    plus: '<path d="M8 3v10M3 8h10"/>', minus: '<path d="M3 8h10"/>', up: '<path d="M8 13V3M4 7l4-4 4 4"/>', down: '<path d="M8 3v10M4 9l4 4 4-4"/>',
    frame: '<path d="M2 5.5V2h3.5M10.5 2H14v3.5M14 10.5V14h-3.5M5.5 14H2v-3.5"/><circle cx="8" cy="8" r="1.6"/>',
    light: '<path d="M5.5 1.5h5l-.9 4.5H6.4zM3.5 14.5 7 7M12.5 14.5 9 7M3.5 14.5h9"/>',
    wall: '<rect x="1.5" y="3" width="13" height="8" rx=".6"/><path d="M8 11v3M5.5 14h5"/>',
    venue: '<path d="M1.5 7 8 2.5 14.5 7M3 6v7.5h10V6M6 13.5v-4h4v4"/>',
    item: '<rect x="2.5" y="2.5" width="11" height="11" rx="1.5"/>'
  };
  const srcSvg = name => `<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">${SRC_ICONS[name] || SRC_ICONS.item}</svg>`;
  /* The drawing the left toolbar shows for that kind of thing, so the list, the toolbar and Add to Stage agree. */
  const SRC_TOOL_KEY = { sfx: 'sfx-spark', model: 'model-file', riser: 'platform', standard: 'platform', room: 'room' };
  function kindIcon(kind) {
    if (kind === 'light' || kind === 'wall' || kind === 'venue') return srcSvg(kind);
    const key = String(kind || '').startsWith('library:') ? 'model-file' : SRC_TOOL_KEY[kind] || kind;
    let tool = null; try { tool = doc.querySelector(`.stage-tool[data-add="${String(key).replace(/[^a-z0-9-]/gi, '')}"] svg`); } catch (_) {}
    return tool ? tool.outerHTML : srcSvg('item');
  }
  function outlinerRow(id, label, meta, kind, opts) {
    const o = opts || {}, on = view.selection.has(id), hidden = !!o.hidden, locked = !!o.locked;
    const act = (key, icon, title, usable, pressed) => `<button type="button" class="btn" data-src-act="${key}" data-src-id="${safe(id)}" title="${safe(title)}" aria-label="${safe(title)}"${pressed == null ? '' : ` aria-pressed="${pressed}"`}${usable ? '' : ' aria-disabled="true"'}>${srcSvg(icon)}</button>`;
    return `<div class="stage-src-row${on ? ' selected' : ''}${hidden ? ' is-hidden' : ''}" data-kind="${safe(kind)}">`
      + `<button type="button" class="btn stage-row stage-src-name" data-select="${safe(id)}" aria-pressed="${on}" data-kind="${safe(kind)}" title="${safe(label)}${meta ? ' · ' + safe(meta) : ''}"><i aria-hidden="true">${kindIcon(o.icon || kind)}</i><span>${safe(label)}</span><small>${safe(meta)}</small></button>`
      + act('rename', 'pencil', o.renameTitle || `Rename ${label}`, o.rename !== false)
      + act('eye', hidden ? 'eyeOff' : 'eye', o.eyeTitle || (hidden ? `Show ${label}` : `Hide ${label}`), o.eye !== false, !hidden)
      + act('lock', locked ? 'lock' : 'unlock', o.lockTitle || (locked ? `Unlock ${label}` : `Lock ${label} in place`), o.lock !== false, locked)
      + act('delete', 'trash', o.deleteTitle || `Delete ${label}`, o.del !== false)
      + '</div>';
  }
  function renderOutliner() {
    const out = byId('stageOutliner'); if (!out) return;
    const walls = gridWalls();
    const group = (key, title, count, body) => {
      const open = !view.collapsed.has(key);
      return `<div class="stage-group"><button type="button" class="stage-group-head" data-group="${key}" aria-expanded="${open}"><span>${title}</span><em>${count}</em></button>${open ? body : ''}</div>`;
    };
    const LIGHT = { rename: false, renameTitle: 'Lights are named in GSL5 Patch', lock: false, lockTitle: 'Lights hang where GSL5 and their truss put them', del: false, deleteTitle: 'Lights are removed in GSL5 Patch' };
    const lightsOff = kindHidden('lights');
    const lightOpts = f => Object.assign({ hidden: lightsOff || lightHidden(f.id), eye: !lightsOff, eyeTitle: lightsOff ? 'Lights are switched off in Show / hide' : lightHidden(f.id) ? `Show ${f.name} on the Stage` : `Hide ${f.name} on the Stage. GSL5 and the real light are not changed` }, LIGHT);
    const wallOpts = w => ({ hidden: !!w.place.hidden, rename: false, renameTitle: 'Rename this layout in the Grid Tool', eyeTitle: `${w.place.hidden ? 'Show' : 'Hide'} ${w.name} on the Stage`, lock: false, lockTitle: w.attached ? 'It moves with its DJ booth' : 'Grid Tool screens are placed from their inspector', del: false, deleteTitle: 'Grid Tool screens are removed in the Grid Tool. Hide them here instead.' });
    const total = rig.fixtures.length + walls.length + layout.items.length, sel = [...view.selection], one = sel.length === 1 ? itemById(sel[0]) : null;
    const peers = one ? layout.items.filter(i => (i.collection || '') === (one.collection || '')) : [], at = one ? peers.indexOf(one) : -1;
    const tool = (key, icon, title, usable) => `<button type="button" class="btn" data-src-tool="${key}" title="${safe(title)}" aria-label="${safe(title)}"${usable ? '' : ' disabled'}>${srcSvg(icon)}</button>`;
    const hiddenNow = hiddenReport().count;
    out.classList.toggle('show-open', !!view.showPanel);
    out.innerHTML = `<header class="stage-src-head mon-head" title="Everything on the Stage. Top of the list first."><strong>Sources</strong><span>Stage · ${total} item${total === 1 ? '' : 's'}</span><button type="button" class="btn stage-show-toggle" data-show-toggle aria-expanded="${!!view.showPanel}" aria-controls="stageShowPanel" title="Show or hide the venue, the audience, lights, screens and other kinds of things">${srcSvg(hiddenNow ? 'eyeOff' : 'eye')}<b>Show / hide</b>${hiddenNow ? `<em>${hiddenNow}</em>` : ''}</button></header>${view.showPanel ? showPanelHtml() : ''}`
      + '<div class="stage-src-body"><div class="stage-src-tools" role="toolbar" aria-orientation="vertical" aria-label="Sources tools">'
      + tool('add', 'plus', 'Add to the Stage (opens Add to Stage)', true)
      + tool('delete', 'minus', 'Delete the selected items', sel.some(id => itemById(id)))
      + tool('up', 'up', 'Move the selected item up the list', at > 0)
      + tool('down', 'down', 'Move the selected item down the list', at >= 0 && at < peers.length - 1)
      + tool('frame', 'frame', 'Frame the selection in the 3D view (or double-click a row)', sel.length > 0)
      + '</div><div class="stage-src-list" aria-label="Stage contents">'
      + [
        layout.venue && layout.venue.type !== 'none' ? group('venue', 'Venue', venueParts().length, venueRows()) : '',
        /* A + on the group opens the light library (stage-lights, adding lights, 2026-11-28). */
        group('lights', 'Lights · GSL5', rig.fixtures.length, rig.fixtures.length ? rig.fixtures.slice(0, 400).map(f => outlinerRow(`light:${f.id}`, f.name, `${f.universe}.${f.address}`, 'light', lightOpts(f))).join('') : '<p>No lights yet: Add › Light, or press Shift+L.</p>')
          .replace('</button>', '</button><button type="button" class="stage-group-add" data-light-add title="Add a light: the light library (Add › Light…)" aria-label="Add a light">+</button>'),
        group('screens', 'Screens · Grid Tool', walls.reduce((n, w) => n + w.cards.length, 0), walls.length ? walls.map(w => outlinerRow(`wall:${w.gridId}`, w.name, w.attached ? 'booth front' : `${w.cards.length} screen${w.cards.length === 1 ? '' : 's'}`, 'wall', wallOpts(w))).join('') : '<p>Screens laid out in the Grid Tool appear here.</p>'),
        group('items', 'Stage items', layout.items.length, layout.items.length ? itemRows() : '<p>Use Add to Stage below to build the stage.</p>')
      ].join('') + '</div></div>';
  }
  /* A row's own buttons. A button that cannot act here says where it is done instead. */
  function sourceAction(button) {
    const id = button.dataset.srcId || '', act = button.dataset.srcAct, item = itemById(id);
    if (button.getAttribute('aria-disabled') === 'true') { say(button.title, 'bad'); return; }
    if (act === 'eye') {
      if (id === 'venue' || id.startsWith('venue:')) {
        const part = id === 'venue' ? 'all' : id.slice(6), was = !!venueHide()[part], found = venueParts().find(p => p.key === part);
        setVenueHidden(part, !was);
        say(`${id === 'venue' ? 'The venue' : found ? found.label : 'That part'} ${was ? 'shown again' : 'hidden in the 3D view (still in the Show and in Rig & Power)'}.`);
      } else if (id.startsWith('light:')) {
        const fid = id.slice(6), was = lightHidden(fid), fixture = fixtureById(fid);
        setLightHidden(fid, !was);
        say(`${fixture ? fixture.name : 'The light'} ${was ? 'shown again' : 'hidden on the Stage. GSL5 and the real light are not changed'}.`);
      } else if (id.startsWith('wall:')) {
        const gridId = id.slice(5), wall = gridWalls().find(w => w.gridId === gridId), was = !!(wall && wall.place.hidden);
        commit(was ? 'Show screens' : 'Hide screens', l => { const place = Object.assign({ x: 0, y: 4.4, z: 1.6, rotationDeg: 0 }, l.screenWalls[gridId] || {}); place.hidden = !place.hidden; l.screenWalls[gridId] = place; });
        say(`${wall ? wall.name : 'The screens'} ${was ? 'shown' : 'hidden'} on the Stage.`);
      } else if (item) { const show = !!item.hidden; commit(show ? `Show ${item.name}` : `Hide ${item.name}`, () => { if (show) delete item.hidden; else item.hidden = true; }); say(`${item.name} ${show ? 'shown' : 'hidden'}.`); }
    } else if (act === 'lock' && item) { const lock = !item.locked; commit(lock ? 'Lock' : 'Unlock', () => { item.locked = lock; }); say(lock ? `${item.name} is locked in place.` : `${item.name} can move again.`); }
    else if (act === 'delete' && item) { view.selection = new Set([id]); deleteSelection(); }
    else if (act === 'rename' && item) {
      if (!(view.selection.size === 1 && view.selection.has(id))) { view.selection = new Set([id]); renderPanels(); requestFrame(); }
      renameFocus = { id, until: Date.now() + 1500 }; focusRename();
      say(`Type the new name for ${item.name}, then press Enter.`);
    }
  }
  /* Rename puts the cursor in the inspector's name. A redraw that lands just after (the hub echoing the last edit) replaces
     that field, so for a moment every redraw puts the cursor back. var: renderPanels can run before this line is reached. */
  var renameFocus = null;
  function focusRename() {
    if (!renameFocus) return;
    if (Date.now() > renameFocus.until || !(view.selection.size === 1 && view.selection.has(renameFocus.id))) { renameFocus = null; return; }
    const input = doc.querySelector('#stageInspector [data-field="name"]');
    if (input && doc.activeElement !== input) { input.focus(); input.select(); }
  }
  function sourceTool(key) {
    if (key === 'add') { const panel = byId('stageAddPanel'); if (panel) { panel.open = true; const search = panel.querySelector('[data-add-search]'); if (search) search.focus(); } return; }
    if (key === 'delete') { deleteSelection(); return; }
    if (key === 'frame') { frameAll(new Set(view.selection)); return; }
    const sel = [...view.selection], item = sel.length === 1 ? itemById(sel[0]) : null, dir = key === 'up' ? -1 : 1; if (!item) return;
    const peers = layout.items.filter(i => (i.collection || '') === (item.collection || '')), next = peers[peers.indexOf(item) + dir];
    if (!next) { say(`${item.name} is already at the ${dir < 0 ? 'top' : 'bottom'} of the list.`); return; }
    commit(dir < 0 ? 'Move up the list' : 'Move down the list', l => { const a = l.items.findIndex(i => i.id === item.id), b = l.items.findIndex(i => i.id === next.id); if (a < 0 || b < 0) return; const t = l.items[a]; l.items[a] = l.items[b]; l.items[b] = t; });
  }
  function field(key, label, value, step, extra) {
    return `<label class="stage-field"><span>${safe(label)}</span><input type="number" data-field="${safe(key)}" value="${safe(Number(value).toFixed(step >= 1 ? 0 : 2))}" step="${step}" ${extra || ''}></label>`;
  }
  function renderInspector() {
    const out = byId('stageInspector'); if (!out) return;
    const ids = [...view.selection];
    if (!ids.length) {
      out.innerHTML = `<header><small>STAGE</small><strong>Nothing selected</strong></header>
        <p class="stage-hint">Click to select (a grouped item selects its group). Drag to move, Shift+drag for height, Alt+drag to duplicate; T and R switch move and turn.</p>
        <p class="stage-hint">Drop any video (MP4/WebM) or image directly onto the 3D stage, or choose <strong>Live SHOWAVE Show</strong> in Screens to drive LED walls live.</p>
        <p class="stage-hint">Select a screen, a digital podium or a plinth to give it its own live content: the <strong>Show</strong>, <strong>Broadcast</strong> or <strong>Sign</strong>.</p>
        <p class="stage-hint">Use <strong>Rig &amp; Power</strong> in the top bar for truss weight loads, 3-phase power balance, AutoCAD .DXF blueprints, and printable PDF engineering dossiers.</p>`;
      return;
    }
    if (ids.length > 1) {
      const items = ids.filter(id => itemById(id)), grouped = items.length && items.every(id => itemById(id).groupId && itemById(id).groupId === itemById(items[0]).groupId);
      out.innerHTML = `<header><small>SELECTION</small><strong>${ids.length} selected${grouped ? ' · grouped' : ''}</strong></header>
        <div class="stage-actions"><button type="button" data-act="duplicate" ${items.length ? '' : 'disabled'}>Duplicate</button><button type="button" data-act="delete" ${items.length ? '' : 'disabled'}>Delete</button>
        <button type="button" data-act="${grouped ? 'ungroup' : 'group'}" ${items.length > 1 ? '' : 'disabled'}>${grouped ? 'Ungroup' : 'Group'}</button><button type="button" data-act="mirror" ${items.length ? '' : 'disabled'}>Mirror</button><button type="button" data-act="frame">Frame</button></div>
        <p class="stage-hint">Ctrl+G groups, Ctrl+Shift+G ungroups, Ctrl+C / Ctrl+V copy and paste, Ctrl+M mirrors across the centre line.</p>${collectionField(commonCollection(items), true)}`;
      return;
    }
    const id = ids[0];
    if (id === 'venue') return renderVenueInspector(out);
    if (id.startsWith('light:')) return renderLightInspector(out, fixtureById(id.slice(6)));
    if (id.startsWith('wall:')) return renderWallInspector(out, gridWalls().find(w => w.gridId === id.slice(5)));
    const item = itemById(id); if (!item) { out.innerHTML = ''; return; }
    const spec = TYPES[item.type], sfx = item.type === 'sfx', effect = sfx ? EFFECTS[item.effect] || EFFECTS.spark : null;
    const extras = spec.size.map(key => field(key, FIELD_LABELS[key] || key, item[key], FIELD_STEPS[key] || 0.05, key === 'reach' && effect ? `min="${effect.reach[0]}" max="${effect.reach[1]}"` : `min="${(FIELD_LIMITS[key] || [-1e3])[0]}" max="${(FIELD_LIMITS[key] || [0, 1e3])[1]}"`)).join('');
    const shape = item.type === 'screen' ? `<label class="stage-field wide"><span>Shape</span><select data-field="shape">${['rect', 'round', 'pill'].map(s => `<option value="${s}" ${item.shape === s ? 'selected' : ''}>${{ rect: 'Rectangle', round: 'Round', pill: 'Pill' }[s]}</option>`).join('')}</select></label>`
      : sfx ? `<label class="stage-field wide"><span>Effect</span><select data-field="effect">${Object.entries(EFFECTS).map(([k, e]) => `<option value="${k}" ${item.effect === k ? 'selected' : ''}>${safe(e.label)}</option>`).join('')}</select></label>` : '';
    const stand = item.type === 'digital-podium' || item.type === 'digital-podium-c' || item.type === 'digital-plinth';
    const standRow = stand && standResized(item) ? `<span class="stage-field wide"><button type="button" class="stage-primary" data-act="maker-size" title="Set width, depth and height back to the maker's published figures">Use maker's sizes</button></span>` : '';
    const roundBox = item.type === 'pillar' ? `<label class="stage-check"><input type="checkbox" data-field="round" ${item.round ? 'checked' : ''}> Round column</label>` : '';
    const collectionRow = collectionField(item.collection);
    const modelRow = item.type === 'model' ? `<label class="stage-field wide"><span>File units</span><select data-field="unit">${Object.keys(MODEL_UNITS).map(u => `<option value="${u}" ${(item.unit || 'm') === u ? 'selected' : ''}>${{ m: 'Metres', cm: 'Centimetres', mm: 'Millimetres', in: 'Inches', ft: 'Feet' }[u]}</option>`).join('')}</select></label><label class="stage-field wide"><span>File up axis</span><select data-field="up">${['y', 'z'].map(u => `<option value="${u}" ${(item.up || 'y') === u ? 'selected' : ''}>${u === 'y' ? 'Y up' : 'Z up'}</option>`).join('')}</select></label>${modelLoaded(item) ? '' : `<span class="stage-field wide"><button type="button" class="stage-primary" data-act="model-load">Load ${safe((item.model && item.model.name) || 'the model file')}…</button></span>`}${item.model && equipment.models.has(item.model.hash) ? `<span class="stage-field wide"><button type="button" data-act="model-forget" title="Delete the kept copy of this model file from this PC. Items already placed keep showing until SHOWAVE is closed.">Remove from equipment library</button></span>` : ''}` : '';
    const led = item.type === 'booth' ? `<label class="stage-check"><input type="checkbox" data-field="ledFront" ${item.ledFront !== false ? 'checked' : ''}> LED front</label>${item.ledFront !== false ? boothScreenPanel(item) : ''}` : '';
    const hang = ['truss', 'truss-circle', 'truss-tower', 'platform'].includes(item.type) ? hangPanel(item) : sfx ? rowPanel(item) : '';
    const tilt = item.type === 'seating' ? '' : field('pitchDeg', item.type === 'screen' ? 'Lean °' : 'Tilt fwd °', item.pitchDeg || 0, 1) + (item.type === 'screen' ? '' : field('rollDeg', 'Roll °', item.rollDeg || 0, 1));
    const colourKey = item.type === 'screen' || item.type === 'booth' || stand || item.type === 'venue-wall' || item.type === 'pillar' || item.type === 'room' || (sfx && (item.effect === 'pyro' || item.effect === 'confetti')) ? 'color' : item.type === 'platform' ? 'skirtColor' : '';
    const colourRow = colourKey ? paletteField(colourKey, item[colourKey], item.type === 'platform' ? 'Skirt colour' : item.type === 'booth' ? 'LED front colour' : item.type === 'venue-wall' || item.type === 'room' ? 'Wall colour' : item.type === 'pillar' ? 'Pillar colour' : sfx ? (item.effect === 'pyro' ? 'Burst colour' : 'Confetti colour') : 'Screen colour', null, sfx ? 'Mixed colours' : '') : '';
    const engNote = item.type === 'screen' ? `Area ${(item.w * item.h).toFixed(2)} m² · weight and power not supplied: a Stage-only screen has no panel type`
      : item.type === 'model' ? modelNote(item)
      : item.type === 'seating' ? seatingNote(item)
      : stand ? standNote(item)
      : item.type === 'room' ? `Floor ${(item.w * item.d).toFixed(0)} m² · ${(2 * (item.w + item.d)).toFixed(1)} m of wall · ${Math.round(num(item.pillarsX, 0)) * Math.round(num(item.pillarsY, 0))} pillars`
      : item.type === 'venue-wall' ? `${(item.w * item.h).toFixed(1)} m² of wall`
      : item.type === 'line-array' ? `Est. ${Math.round(item.boxes * 56 + 72)} kg total hang · ~${Math.round(item.boxes * 750)} W avg`
      : '';
    const help = item.type === 'seating' ? spec.help : sfx ? `${effect.help} ${spec.help}` : `${spec.help} Metres; a 90° forward tilt lays a screen flat as an LED ceiling or floor.`;
    const curveRow = item.type === 'screen' ? curveEditorHtml(curveFrameFor(item.id)) : '';
    const feedRow = item.type === 'screen' ? feedRows([['source', 'Content', item.source, null, { id: `${item.id}:source`, item, field: 'source' }]])
      : stand ? feedRows([['frontSource', 'Front screen', item.frontSource || 'art', null, { id: `${item.id}:frontSource`, item, field: 'frontSource' }], ['topSource', item.type === 'digital-podium' ? 'Speaker screen' : 'Panelist screen', item.topSource, null, { id: `${item.id}:topSource`, item, field: 'topSource' }]].filter(row => item.type !== 'digital-podium-c' || row[0] !== 'topSource')) : '';
    out.innerHTML = `<header><small>${safe((sfx ? effect.label : spec.label).toUpperCase())}${item.groupId ? ' · GROUPED' : ''}${item.twinId ? ' · MIRROR PAIR' : ''}</small><input class="stage-name" data-field="name" value="${safe(item.name)}" aria-label="Name"></header>
      ${engNote ? `<p class="stage-meta">${safe(engNote)}</p>` : ''}${item.type === 'screen' ? gsConvertCard(item) : ''}
      <div class="stage-fields">${field('x', 'X', item.x, 0.05)}${field('y', 'Y', item.y, 0.05)}${field('z', item.type === 'truss' || item.type === 'truss-circle' ? 'Trim' : item.type === 'line-array' ? 'Hang' : 'Z', item.z, 0.05)}${field('rotationDeg', 'Turn °', item.rotationDeg, 1)}${tilt}${extras}${shape}${standRow}${modelRow}${collectionRow}</div>
      ${colourRow}${feedRow}${curveRow}${led}${roundBox}${item.type === 'seating' ? seatingPanel(item) : ''}<p class="stage-hint">${safe(help)}</p>
      <div class="stage-actions">${sfx ? '<button type="button" class="stage-primary" data-act="fire">Fire</button>' : ''}<button type="button" data-act="duplicate">Duplicate</button><button type="button" data-act="delete">Delete</button><button type="button" data-act="mirror" ${item.twinId ? 'disabled' : ''}>Mirror</button><button type="button" data-act="lock" aria-pressed="${!!item.locked}">${item.locked ? 'Locked' : 'Lock'}</button></div>${hang}`;
  }
  function rowPanel(item) {
    const deck = mainDeck(), across = deck ? Math.max(1, Math.round((deck.x1 - deck.x0 - 1) * 2) / 2) : 8;
    return `<section class="stage-hang" aria-label="Make a row"><h4>Make a row</h4>
      <label class="stage-field"><span>Count</span><input type="number" id="stageRowQty" value="4" min="2" max="24" step="1"></label>
      <label class="stage-field"><span>Across m</span><input type="number" id="stageRowSpread" value="${across}" min="0.5" max="60" step="0.5"></label>
      <button type="button" class="stage-primary" data-act="sfx-row">Make a row</button>
      <p class="stage-hint">Evenly spaced and centred on the stage centre line, so the row is symmetric; the copies are grouped.</p></section>`;
  }
  /* A seating block in the side panel: what it holds, its layout, that layout's own settings, the chairs and colours,
     and its people. */
  function seatingNote(item) {
    if (!Seating) return '';
    const plan = Seating.plan(item), c = Seating.counts(plan), people = Seating.people(plan, item).length;
    return `${c.seats} seat${c.seats === 1 ? '' : 's'}${c.tables ? ` · ${c.tables} table${c.tables === 1 ? '' : 's'}` : ''}${c.sofas ? ` · ${c.sofas} sofa${c.sofas === 1 ? '' : 's'}` : ''} · ${people} ${people === 1 ? 'person' : 'people'} · ${plan.w.toFixed(1)} × ${plan.d.toFixed(1)} m`;
  }
  function seatingPanel(item) {
    if (!Seating) return '';
    const plan = Seating.plan(item), d = Seating.DEFAULTS[plan.layout], val = key => (item[key] == null ? d[key] : item[key]), sofa = plan.layout === 'vip';
    const pick = (key, label, value, options) => `<label class="stage-field wide"><span>${safe(label)}</span><select data-field="${key}">${options.map(([k, l]) => `<option value="${k}" ${value === k ? 'selected' : ''}>${safe(l)}</option>`).join('')}</select></label>`;
    const numbers = (plan.custom ? '<p class="stage-hint">This block keeps the arrangement it came with, chair for chair. Changing a count or spacing below makes it a regular block.</p>' : '') + Seating.FIELDS[plan.layout].map(([key, label, step, lo, hi]) => field(key, label, val(key), step, `min="${lo}" max="${hi}"`)).join('');
    const colours = (sofa ? [['chairColor', 'Sofa colour'], ['clothColor', 'Table colour']]
      : [['chairColor', plan.chair === 'banquet' ? 'Chair frame colour' : 'Chair colour']].concat(plan.chair === 'covered' ? [] : [['padColor', 'Seat colour']], plan.tables.length ? [['clothColor', plan.layout === 'boardroom' ? 'Table colour' : 'Cloth colour']] : []))
      .map(([key, label]) => paletteField(key, item[key], label, null, 'As it comes')).join('');
    return `<section class="stage-hang" aria-label="Seating"><h4>Seating</h4><div class="stage-fields">${pick('layout', 'Layout', plan.layout, Seating.LAYOUTS)}${numbers}${sofa ? '' : pick('chair', 'Chair', plan.chair, Seating.CHAIRS)}${field('fill', 'Seats taken %', item.fill == null ? 85 : item.fill, 5, 'min="0" max="100"')}</div>
      <label class="stage-check"><input type="checkbox" data-field="people" ${item.people !== false ? 'checked' : ''}> People on the seats</label>${colours}</section>`;
  }
  /* One change in a seating block's panel. False for a field every item has (name, place, turn). */
  function seatingField(item, key, input) {
    if (!Seating) return false;
    if (key === 'layout') {
      const next = Seating.DEFAULTS[input.value] ? input.value : 'theatre', before = (Seating.LAYOUTS.find(l => l[0] === item.layout) || ['', ''])[1], label = (Seating.LAYOUTS.find(l => l[0] === next) || ['', 'Seating'])[1];
      /* The new layout starts from its own settings; the place, the people and how full it is stay. */
      Object.keys(item).forEach(k => { if (!['id', 'type', 'name', 'x', 'y', 'z', 'rotationDeg', 'people', 'fill', 'hidden', 'locked', 'collection', 'groupId', 'twinId'].includes(k)) delete item[k]; });
      Object.assign(item, Seating.DEFAULTS[next], { layout: next });
      if (before && String(item.name).startsWith(before)) item.name = nextName(label);
      return true;
    }
    if (key === 'chair') { item.chair = Seating.CHAIRS.some(c => c[0] === input.value) ? input.value : 'banquet'; return true; }
    if (key === 'people') { item.people = !!input.checked; return true; }
    if (key === 'fill') { item.fill = Math.round(clamp(input.value, 0, 100)); return true; }
    if (key === 'chairColor' || key === 'padColor' || key === 'clothColor') { if (hexRgb(input.value)) item[key] = input.value.toLowerCase(); else delete item[key]; return true; }
    const row = (Seating.FIELDS[Seating.plan(item).layout] || []).find(f => f[0] === key);
    if (!row) return false;
    /* A count or spacing change turns a block with its own arrangement (a template hall's layout) into a regular one. */
    if (Array.isArray(item.places) && !['perTable', 'tableD'].includes(key)) delete item.places;
    item[key] =row[2] >= 1 ? Math.round(clamp(input.value, row[3], row[4])) : +clamp(input.value, row[3], row[4]).toFixed(2);
    return true;
  }
  function paletteField(key, value, label, path, defaultLabel) {
    const attr = path ? `data-venue="${safe(path)}"` : `data-field="${safe(key)}"`, current = String(value || '').toLowerCase();
    const swatches = SIGNATURE.map(hex => `<button type="button" class="stage-swatch" ${path ? `data-venue-hex="${safe(path)}"` : `data-swatch="${safe(key)}"`} data-hex="${hex}" aria-pressed="${current === hex}" title="${safe(COLOUR_NAMES.get(hex))}" style="--swatch:${hex}"></button>`).join('');
    const options = `<option value="">${safe(defaultLabel || (path ? 'Default' : 'Theme default'))}</option>` + PALETTE.slice(1).map(f => `<optgroup label="${safe(f.family)}">${f.colours.map(([name, hex]) => `<option value="${hex}" ${current === hex ? 'selected' : ''}>${safe(name)}</option>`).join('')}</optgroup>`).join('');
    return `<div class="stage-palette"><span>${safe(label)}</span><div class="stage-swatches">${swatches}</div><select ${attr} aria-label="${safe(label)}">${options}</select></div>`;
  }
  function renderVenueInspector(out) {
    const v = Venue ? Venue.normalise(layout.venue) : null; if (!v) { out.innerHTML = ''; return; }
    const numF = (path, label, value, step, min, max) => `<label class="stage-field"><span>${safe(label)}</span><input type="number" data-venue="${path}" value="${Number(value)}" step="${step}" min="${min}" max="${max}"></label>`;
    const sel = (path, label, value, options) => `<label class="stage-field"><span>${safe(label)}</span><select data-venue="${path}">${options.map(([k, l]) => `<option value="${k}" ${String(value) === k ? 'selected' : ''}>${safe(l)}</option>`).join('')}</select></label>`;
    const check = (path, label, value) => `<label class="stage-check"><input type="checkbox" data-venue="${path}" ${value ? 'checked' : ''}> ${safe(label)}</label>`;
    const d = v.deck, r = v.roof, h = v.hall, a = v.arena, au = v.audience;
    const decks = Object.entries(Venue.DECKS).map(([k, m]) => [k, m.label]);
    out.innerHTML = `<header><small>VENUE</small><strong>Venue &amp; main stage</strong></header>
      ${v.type === 'none' ? '' : `<div class="stage-actions"><button type="button" data-venue-eye title="Hide or show the whole venue in the 3D view. It stays in the Show and in Rig &amp; Power.">${venueHide().all ? 'Show the venue' : 'Hide the venue'}</button></div>`}
      <div class="stage-fields">${sel('type', 'Venue', v.type, [['none', 'No venue'], ['outdoor', 'Outdoor stage'], ['indoor', 'Indoor hall'], ['arena', 'Arena'], ['open', 'Open space']])}</div>
      ${v.type === 'none' ? '<p class="stage-hint">Choose a venue to build the main deck, roof, hall or arena and the audience around your stage items.</p>' : `
      <h4 class="stage-sub">Main deck</h4><div class="stage-fields">${sel('deck.module', 'Deck', d.module, decks)}${numF('deck.height', 'Height m', d.height, 0.1, 0.2, 3)}
        ${numF('deck.across', 'Decks across', d.across, 1, 1, 30)}${numF('deck.deep', 'Decks deep', d.deep, 1, 1, 30)}
        ${sel('deck.front', 'Front', d.front, [['rect', 'Straight'], ['apron', 'Half-round apron'], ['round', 'Round thrust']])}${numF('deck.apron', 'Apron radius m', d.apron, 0.5, 1, 15)}
        ${numF('deck.catwalk', 'Catwalk m', d.catwalk, 0.5, 0, 40)}${numF('deck.catwalkWidth', 'Catwalk width', d.catwalkWidth, 0.1, 1, 6)}${numF('deck.bstage', 'B-stage Ø m', d.bstage, 0.5, 0, 14)}</div>
        ${check('deck.stairs', 'Stairs on both sides', d.stairs)}${check('deck.monitors', 'Downstage floor monitors', d.monitors !== false)}${paletteField('skirt', d.skirt, 'Skirt colour', 'deck.skirt')}
      ${v.type === 'outdoor' ? `<h4 class="stage-sub">Roof</h4><div class="stage-fields">${numF('roof.span', 'Span m', r.span, 0.5, 8, 40)}${numF('roof.depth', 'Depth m', r.depth, 0.5, 6, 30)}${numF('roof.height', 'Clearance m', r.height, 0.5, 4, 22)}
        ${sel('roof.style', 'Roof', r.style, [['pitched', 'Pitched'], ['flat', 'Flat'], ['none', 'Grid only']])}${sel('roof.system', 'Towers', r.system, [['truss', 'Truss towers'], ['scaffold', 'Scaffold']])}${numF('roof.wingWidth', 'PA wing m', r.wingWidth, 0.5, 2, 10)}</div>
        ${check('roof.wings', 'PA wings', r.wings)}${check('roof.scrims', 'Scrims', r.scrims)}` : ''}
      ${v.type === 'indoor' ? `<h4 class="stage-sub">Hall</h4><div class="stage-fields">${numF('hall.width', 'Width m', h.width, 1, 12, 120)}${numF('hall.depth', 'Depth m', h.depth, 1, 12, 160)}${numF('hall.height', 'Height m', h.height, 0.5, 4, 40)}</div>
        ${check('hall.walls', 'Walls and ceiling (near walls hide themselves)', h.walls)}${paletteField('wallColor', h.wallColor, 'Wall colour', 'hall.wallColor')}` : ''}
      ${v.type === 'arena' ? `<h4 class="stage-sub">Stands</h4><div class="stage-fields">${numF('arena.rows', 'Rows', a.rows, 1, 2, 40)}${numF('arena.rise', 'Row rise m', a.rise, 0.02, 0.2, 0.8)}</div>${paletteField('seatColor', a.seatColor, 'Seat colour', 'arena.seatColor')}` : ''}
      <h4 class="stage-sub">Audience &amp; Sound</h4><div class="stage-fields">${sel('audience.kind', 'Audience', au.kind, [['standing', 'Standing'], ['seated', 'Seated'], ['none', 'None']])}${numF('audience.count', 'People', au.count, 50, 0, 6000)}${numF('audience.depth', 'Area depth m', au.depth, 1, 6, 120)}</div>
        ${check('audience.barrier', 'Barrier', au.barrier)}${check('audience.foh', 'FOH riser', au.foh)}${check('audience.subs', 'Subwoofer stack', au.subs !== false)}${check('audience.delayTowers', 'Delay / followspot towers', !!au.delayTowers)}
      <p class="stage-hint">The audience jumps while a show plays. H puts the camera at FOH, 3 m up.</p>${deckItem() ? hangPanel(deckItem()) : ''}`}`;
  }
  function setVenue(path, value) {
    commit('Venue', l => {
      const v = Venue.normalise(l.venue), parts = path.split('.');
      if (parts.length === 1) v[parts[0]] = value; else v[parts[0]][parts[1]] = value;
      l.venue = v;
    });
    if (path === 'type' && value !== 'none') { select('venue'); frameAll(); }
  }
  function hangPanel(item) {
    const options = lightTypeOptions();
    const group = (label, list) => list.length ? `<optgroup label="${safe(label)}">${list.map(o => `<option value="${safe(o.id)}">${safe(o.label)}</option>`).join('')}</optgroup>` : '';
    const sampleGroups = {};
    options.samples.forEach(o => { (sampleGroups[o.group || 'Samples'] = sampleGroups[o.group || 'Samples'] || []).push(o); });
    const verb = item.type === 'platform' ? 'Place lights on deck front' : item.type === 'truss-tower' ? 'Stack lights on tower' : 'Hang lights';
    const onItem = fixturesOnItem(item);
    const focusBox = onItem.length ? `<div class="stage-hint"><strong>${onItem.length}</strong> fixture${onItem.length === 1 ? '' : 's'} hung here · quick Stage aim:</div>
      <div class="stage-focus-grid">
        <button type="button" data-focus="fan">Symmetric fan</button>
        <button type="button" data-focus="converge">Converge center</button>
        <button type="button" data-focus="cross">X-cross</button>
        <button type="button" data-focus="audience">Audience wash</button>
        <button type="button" data-focus="sky">Sky fan</button>
        <button type="button" data-focus="auto">Auto reset</button>
      </div>` : '';
    return `<section class="stage-hang" aria-label="${safe(verb)}"><h4>${safe(verb)}</h4>
      <label class="stage-field wide"><span>Light type</span><select id="stageHangType">${group('In this GSL5 show', options.own)}${group('Generic', options.builtIn)}${Object.entries(sampleGroups).map(([g, list]) => group(g, list)).join('')}</select></label>
      <label class="stage-field"><span>Quantity</span><input type="number" id="stageHangQty" value="6" min="1" max="48" step="1"></label>
      ${item.type === 'truss' || item.type === 'platform' ? `<label class="stage-field"><span>Across m</span><input type="number" id="stageHangSpread" placeholder="all" min="0.5" max="80" step="0.5"></label>` : ''}
      <button type="button" class="stage-primary" data-act="hang" ${gsl5Live() ? '' : 'disabled'}>${safe(verb)}</button>
      ${focusBox}
      <p class="stage-hint">${gsl5Live() ? 'GSL5 patches them at the next free addresses, evenly spaced and centred so left and right match. Undo in GSL5.' : 'Open GSL5 first: it owns the patch.'}</p></section>`;
  }
  function renderLightInspector(out, fixture) {
    if (!fixture) { out.innerHTML = ''; return; }
    const model = modelFor(fixture), mount = mountOf(fixture), pos = pending.get(fixture.id) || fixture.position, pref = layout.lights[fixture.id] || {};
    const aimable = model.kind !== 'mover' && model.kind !== 'sfx', laser = model.kind === 'laser';
    /* A light whose angles ACME states says so instead of "indicative" (stage-lights step 4). */
    const stated = OPTICS() && model.optics ? 'beam angles as ACME states them (Lights panel, Beam)' : '';
    const gaps = model.kind === 'mover' ? (model.travelStated ? `Pan/tilt travel from the profile; ${stated || 'beam angle indicative'}.` : stated ? `Pan/tilt travel (540°/270°) is indicative: the profile does not state it; ${stated}.` : 'Pan/tilt travel (540°/270°) and beam angle are indicative: the profile does not state them.')
      : laser ? 'The laser pattern is indicative: GSL5 profiles carry no pattern table; safety enable gates output.'
      : model.kind === 'sfx' ? (model.fx === 'haze' || model.fx === 'fog' ? 'Its output thickens the haze in this view and shows a plume.' : 'It fires from its output channel only while Safety enable is on; reach is indicative.')
      : stated ? 'Beam angles as ACME states them (Lights panel, Beam).' : 'Beam angle is indicative: GSL5 profiles do not state it.';
    const kindName = { mover: `moving head (${model.moverStyle || 'spot'})`, device: 'device', laser: 'laser', strobe: 'strobe', sfx: { spark: 'cold spark', co2: 'CO₂ jet', flame: 'flame', haze: 'hazer', fog: 'fog machine' }[model.fx] }[model.kind] || model.kind;
    out.innerHTML = `<header><small>LIGHT · GSL5</small><strong>${safe(fixture.name)}</strong></header>
      <p class="stage-meta">${safe(model.profileName)} · Universe ${safe(fixture.universe)} · ${safe(fixture.address)} · ${safe(kindName)}</p>
      <div class="stage-fields">${field('lx', 'X', pos.x, 0.05, `min="-10" max="10" ${gsl5Live() ? '' : 'disabled'}`)}${field('ly', 'Y', pos.y, 0.05, `min="-6" max="6" ${gsl5Live() ? '' : 'disabled'}`)}${field('lz', 'Z', pos.z, 0.05, `min="-20" max="20" ${gsl5Live() ? '' : 'disabled'}`)}
      <label class="stage-field"><span>Mount</span><select data-field="mount"><option value="auto" ${!pref.mount ? 'selected' : ''}>Auto (${mount.mount === 'hang' ? 'hanging' : 'floor'})</option><option value="hang" ${pref.mount === 'hang' ? 'selected' : ''}>Hanging</option><option value="floor" ${pref.mount === 'floor' ? 'selected' : ''}>Floor</option></select></label>
      ${field('yawDeg', 'Turn °', num(pref.yawDeg, 0), 1)}
      ${aimable ? field('aimPanDeg', 'Aim pan °', num(pref.aimPanDeg, 0), 1) + field('aimTiltDeg', 'Aim tilt °', num(pref.aimTiltDeg, laser ? (mount.mount === 'hang' ? -8 : 6) : mount.mount === 'hang' ? -55 : 70), 1) : ''}</div>
      <p class="stage-hint">X, Y and Z are GSL5 positions${gsl5Live() ? ' (saved in GSL5, undo there)' : '; open GSL5 to change them'}. Mount, turn${aimable ? ' and aim' : ''} are Stage previsualisation settings. ${safe(gaps)}</p>
      <div class="stage-actions">${model.kind === 'sfx' ? '<button type="button" class="stage-primary" data-act="fire">Fire</button>' : ''}${aimable ? '<button type="button" data-act="aim-auto">Auto aim</button>' : ''}<button type="button" data-act="open-gsl5">Open in GSL5</button><button type="button" data-act="frame">Frame</button></div>`;
  }
  function renderWallInspector(out, wall) {
    if (!wall) { out.innerHTML = ''; return; }
    if (wall.attached) {
      const host = itemById(wall.attached);
      out.innerHTML = `<header><small>SCREENS · GRID TOOL</small><strong>${safe(wall.name)}</strong></header>
        <p class="stage-meta">LED front of ${safe(host ? host.name : 'a DJ booth')} · ${((wall.maxX - wall.minX) / 1000).toFixed(2)} × ${((wall.maxY - wall.minY) / 1000).toFixed(2)} m</p>
        <p class="stage-hint">Fixed to the booth front: it moves with the booth, and its content is chosen on the booth.</p>
        <div class="stage-actions"><button type="button" data-act="open-grid">Edit in Grid Tool</button><button type="button" data-act="select-host" data-host="${safe(wall.attached)}">Select the booth</button><button type="button" data-act="frame">Frame</button></div>`;
      return;
    }
    { const gsRec = gsAll()[wall.gridId]; if (gsRec && gsMade(gsRec) && gsPanel(out, wall, gsRec)) return; } // a screen made in the Stage: its Grid Tool panel (2026-11-28)
    out.innerHTML = `<header><small>SCREENS · GRID TOOL</small><strong>${safe(wall.name)}</strong></header>
      <p class="stage-meta">${wall.cards.length} screen${wall.cards.length === 1 ? '' : 's'} · ${((wall.maxX - wall.minX) / 1000).toFixed(2)} m wide</p>
      <div class="stage-fields">${field('wx', 'X', wall.place.x, 0.05)}${field('wy', 'Y', wall.place.y, 0.05)}${field('wz', 'Off the floor', wall.place.z, 0.05)}${field('wr', 'Turn °', wall.place.rotationDeg || 0, 1)}${field('wl', 'Lean °', wall.place.pitchDeg || 0, 1)}${field('wroll', 'Roll °', wall.place.tiltDeg || 0, 1)}</div>
      <label class="stage-field wide"><span>Picture on these screens</span><select data-field="wMapping">${[['mapper', 'As Mapper slices it (like the real screens)'], ['unified', 'One picture across the screens'], ['each', 'Each screen shows the whole picture']].map(([k, l]) => `<option value="${k}" ${wallMapping(wall) === k ? 'selected' : ''}>${safe(l)}</option>`).join('')}</select></label>
      ${mappingNote(wall)}
      ${feedRows([['wSource', 'Content', wall.place.source, WALL_EXTRA, { id: `wall:${wall.gridId}`, wall }]])}
      ${curveEditorHtml(curveFrameFor(`wall:${wall.gridId}`))}
      <p class="stage-hint">Sizes, rotation and colours come from the Grid Tool; edit them there. Unified mapping spans one Show video across every screen in the layout.</p>
      <div class="stage-actions"><button type="button" data-act="open-grid">Edit in Grid Tool</button><button type="button" data-act="gs-open" data-canvas="map">Pixel map</button><button type="button" data-act="gs-open" data-canvas="wiring">Wiring</button><button type="button" data-act="wall-hide">${wall.place.hidden ? 'Show' : 'Hide'}</button><button type="button" data-act="frame">Frame</button></div>`;
  }
  function renderPanels() { if (typeof window.refreshShowaveDesk === 'function') window.refreshShowaveDesk(); renderOutliner(); renderInspector(); renderStatus(); focusRename(); renderAddPanel(); }

  /* ------------------------------------------------------------------ panel events */
  byId('stageOutliner').addEventListener('click', event => {
    const srcAct = event.target.closest('[data-src-act]'); if (srcAct) { sourceAction(srcAct); return; }
    const srcTool = event.target.closest('[data-src-tool]'); if (srcTool) { sourceTool(srcTool.dataset.srcTool); return; }
    const head = event.target.closest('[data-group]');
    if (head) { const key = head.dataset.group; if (view.collapsed.has(key)) view.collapsed.delete(key); else view.collapsed.add(key); renderOutliner(); return; }
    const row = event.target.closest('[data-select]'); if (!row) return;
    select(row.dataset.select, event.ctrlKey || event.metaKey || event.shiftKey);
  });
  byId('stageOutliner').addEventListener('dblclick', event => { const row = event.target.closest('[data-select]'); if (row) frameAll(new Set([row.dataset.select])); });
  const inspector = byId('stageInspector');
  let curveDragStart = null;
  /* While a slider moves, the 3D view and the drawing follow it without an undo step; letting go records one. */
  function curveLive(input) {
    const id = [...view.selection][0], frame = curveFrameFor(id), target = curveTargetOf(layout, id, true);
    if (!frame || !target) return;
    if (!curveDragStart) curveDragStart = JSON.stringify(layout);
    const i = Number(input.dataset.curveAngle), value = clamp(Math.round(num(input.value, 0) * 2) / 2, -CURVE_LIMIT, CURVE_LIMIT);
    const sections = fitSections(target.curve && target.curve.sections, frame.cols);
    if (!sections[i]) return;
    sections[i].angle = value;
    const mirror = target.curve && target.curve.symmetry ? sections.length - 1 - i : -1;
    if (mirror >= 0 && mirror !== i) {
      sections[mirror].angle = value;
      const other = inspector.querySelector(`[data-curve-angle="${mirror}"]`); if (other) other.value = String(value);
      const out2 = inspector.querySelector(`[data-curve-out="${mirror}"]`); if (out2) out2.textContent = `${value > 0 ? '+' : ''}${value}°`;
    }
    target.curve = Object.assign({}, target.curve || {}, { sections });
    const out = inspector.querySelector(`[data-curve-out="${i}"]`); if (out) out.textContent = `${value > 0 ? '+' : ''}${value}°`;
    const fresh = curveFrameFor(id), svg = inspector.querySelector('[data-curve-svg]'), readout = inspector.querySelector('[data-curve-readout]');
    if (svg && fresh) svg.outerHTML = curveSvg(fresh);
    if (readout && fresh) readout.textContent = curveReadout(fresh);
    staticDirty = true; requestFrame();
  }
  function curveRelease() {
    if (!curveDragStart) return;
    history.push(curveDragStart); if (history.length > 120) history.shift(); future.length = 0; curveDragStart = null;
    commit('Screen curve', null, { noHistory: true });
  }
  function curveEdit(reason, change) {
    const id = [...view.selection][0], frame = curveFrameFor(id);
    if (!frame) return;
    commit(reason, l => {
      const target = curveTargetOf(l, id, true); if (!target) return;
      const sections = fitSections(target.curve && target.curve.sections, frame.cols);
      const next = change(sections, frame, target);
      if (next === null) delete target.curve;
      else target.curve = Object.assign({}, target.curve || {}, { sections: fitSections(next || sections, frame.cols) });
    });
  }
  inspector.addEventListener('input', event => { const el = event.target.closest('[data-curve-angle]'); if (el) curveLive(el); });
  inspector.addEventListener('change', event => {
    if (event.target.closest('[data-curve-angle]')) return curveRelease();
    const cols = event.target.closest('[data-curve-cols]');
    if (cols) {
      const i = Number(cols.dataset.curveCols);
      curveEdit('Screen curve sections', sections => {
        const want = Math.max(1, Math.round(num(cols.value, sections[i].cols))), give = i + 1 < sections.length ? i + 1 : i - 1;
        if (give < 0) return sections;
        const spare = sections[give].cols - (want - sections[i].cols);
        if (spare < 1) { say('The next section needs at least one cabinet.', 'bad'); return sections; }
        sections[give].cols = spare; sections[i].cols = want; return sections;
      });
      return;
    }
    const sym = event.target.closest('[data-curve-act="symmetry"]');
    if (sym) curveEdit(sym.checked ? 'Curve symmetry on' : 'Curve symmetry off', (sections, frame, target) => {
      target.curve = Object.assign({}, target.curve || {}, { symmetry: sym.checked });
      if (sym.checked) for (let i = 0; i < Math.floor(sections.length / 2); i++) { const m = sections[sections.length - 1 - i]; m.angle = sections[i].angle; m.locked = sections[i].locked; }
      return sections;
    });
  });
  inspector.addEventListener('click', event => {
    const el = event.target.closest('button[data-curve-act]'); if (!el) return;
    const act = el.dataset.curveAct, i = Number(el.dataset.i);
    if (act === 'add') curveEdit('Add curve division', sections => {
      let k = -1; sections.forEach((s, j) => { if (s.cols >= 2 && (k < 0 || s.cols > sections[k].cols)) k = j; });
      if (k < 0) { say('Every section is already one cabinet wide.', 'bad'); return sections; }
      const s = sections[k], a = Math.floor(s.cols / 2);
      sections.splice(k, 1, Object.assign({}, s, { cols: a }), Object.assign({}, s, { cols: s.cols - a }));
      return sections;
    });
    else if (act === 'delete') curveEdit('Remove curve section', sections => {
      if (sections.length < 2) return sections;
      const gone = sections.splice(i, 1)[0], into = sections[Math.min(i, sections.length - 1)];
      into.cols += gone.cols; return sections;
    });
    else if (act === 'lock') curveEdit('Lock curve section', (sections, frame, target) => {
      sections[i].locked = !sections[i].locked;
      if (target.curve && target.curve.symmetry) { const m = sections[sections.length - 1 - i]; if (m) m.locked = sections[i].locked; }
      return sections;
    });
    else if (act === 'flat') curveEdit('Flatten screen', () => null);
  });
  inspector.addEventListener('change', event => {
    const venueInput = event.target.closest('[data-venue]');
    if (venueInput) {
      const path = venueInput.dataset.venue;
      setVenue(path, venueInput.type === 'checkbox' ? venueInput.checked : venueInput.type === 'number' ? num(venueInput.value, 0) : venueInput.value);
      return;
    }
    const input = event.target.closest('[data-field]'); if (!input) return;
    const id = [...view.selection][0], key = input.dataset.field;
    if (!id) return;
    if (id.startsWith('light:')) return changeLight(id.slice(6), key, input);
    if (gsChange(id, key, input)) return; // Grid Tool screens on the Stage: their panels and Lean and Roll; an older screen's conversion
    if (id.startsWith('wall:')) {
      const gridId = id.slice(5), map = { wx: 'x', wy: 'y', wz: 'z', wr: 'rotationDeg' };
      if (key === 'wMapping') return commit('Grid Tool screens picture', l => {
        const place = Object.assign({ x: 0, y: 4.4, z: 1.6, rotationDeg: 0 }, l.screenWalls[gridId] || {});
        place.mapping = ['mapper', 'unified', 'each'].includes(input.value) ? input.value : 'mapper';
        delete place.unifiedMedia;
        l.screenWalls[gridId] = place;
      });
      if (key === 'wSource' && input.value === 'file') return choosePicture({ id: `wall:${gridId}`, gridId });
      if (key === 'wSource') return commit('Grid Tool screens content', l => {
        const place = Object.assign({ x: 0, y: 4.4, z: 1.6, rotationDeg: 0 }, l.screenWalls[gridId] || {});
        if (input.value && DISPLAY_CHOICES.concat(WALL_EXTRA).some(c => c[0] === input.value)) place.source = input.value; else delete place.source;
        l.screenWalls[gridId] = place;
      });
      if (key === 'wUnified') return commit('Wall mapping mode', l => { l.screenWalls[gridId] = Object.assign({ x: 0, y: 4.4, z: 1.6, rotationDeg: 0 }, l.screenWalls[gridId] || {}, { unifiedMedia: input.checked }); });
      if (!map[key]) return;
      return commit('Move Grid Tool screens', l => { l.screenWalls[gridId] = Object.assign({ x: 0, y: 4.4, z: 1.6, rotationDeg: 0 }, l.screenWalls[gridId] || {}, { [map[key]]: num(input.value, 0) }); });
    }
    const item = itemById(id); if (!item) return;
    if ((key === 'source' || key === 'frontSource' || key === 'topSource') && input.value === 'file') return choosePicture({ id: `${item.id}:${key}`, itemId: item.id, field: key });
    commit(`Edit ${item.name}`, () => {
      if (item.type === 'seating' && seatingField(item, key, input)) { /* a seating setting */ }
      else if (key === 'name') item.name = String(input.value || TYPES[item.type].label).slice(0, 80);
      else if (key === 'shape') item.shape = input.value;
      else if (key === 'ledFront') item.ledFront = input.checked;
      else if (key === 'round') item.round = input.checked;
      else if (key === 'unit') item.unit = MODEL_UNITS[input.value] ? input.value : 'm';
      else if (key === 'up') item.up = input.value === 'z' ? 'z' : 'y';
      else if (key === 'collection') { const name = String(input.value || '').trim().slice(0, 40); if (name) item.collection = name; else delete item.collection; }
      else if (key === 'source' || key === 'frontSource' || key === 'topSource') { if (input.value && DISPLAY_CHOICES.some(c => c[0] === input.value) && !(input.value === 'art' && standFront(item, key))) item[key] = input.value; else delete item[key]; if (standFront(item, key) && ownSource(sourceOf(item, key))) item.frontOwn = sourceOf(item, key); }
      else if (key === 'screenTurn') item.screenTurn = input.value === 'landscape' ? 'landscape' : 'portrait';
      else if (key === 'body') item.body = input.value === 'light' ? 'light' : 'dark';
      else if (key === 'pillarsX' || key === 'pillarsY') item[key] = Math.round(clamp(input.value, FIELD_LIMITS[key][0], FIELD_LIMITS[key][1]));
      else if (key === 'color' || key === 'skirtColor') { if (hexRgb(input.value)) item[key] = input.value.toLowerCase(); else delete item[key]; }
      else if (key === 'effect') {
        const before = EFFECTS[item.effect] || EFFECTS.spark; item.effect = EFFECTS[input.value] ? input.value : 'spark';
        const after = EFFECTS[item.effect]; item.reach = clamp(item.reach, after.reach[0], after.reach[1]);
        if (String(item.name).startsWith(before.label)) item.name = nextName(after.label);
      } else if (key === 'reach') { const r = (EFFECTS[item.effect] || EFFECTS.spark).reach; item.reach = clamp(input.value, r[0], r[1]); }
      else { const limits = FIELD_LIMITS[key]; item[key] = limits ? clamp(input.value, limits[0], limits[1]) : num(input.value, 0); }
      syncTwins([item]);
    });
  });
  function changeLight(fixtureId, key, input) {
    const fixture = fixtureById(fixtureId); if (!fixture) return;
    if (['lx', 'ly', 'lz'].includes(key)) {
      const axis = key.slice(1), current = Object.assign({}, pending.get(fixtureId) || fixture.position);
      current[axis] = clamp(input.value, ...GSL5_LIMITS[axis]);
      pending.set(fixtureId, current); requestFrame();
      ask('place', { positions: [Object.assign({ id: fixtureId }, current)], reason: `Stage: move ${fixture.name}` }).then(result => {
        if (!result.ok) { pending.delete(fixtureId); say(result.message, 'bad'); renderInspector(); requestFrame(); }
        else { say(`${fixture.name} moved in GSL5.`, 'good'); post({ kind: 'rig' }); }
      });
      return;
    }
    commit(`Stage aim ${fixture.name}`, l => {
      const pref = Object.assign({}, l.lights[fixtureId] || {});
      if (key === 'mount') { if (input.value === 'auto') delete pref.mount; else pref.mount = input.value; }
      else if (key === 'yawDeg' || key === 'aimPanDeg' || key === 'aimTiltDeg') pref[key] = clamp(input.value, -360, 360);
      l.lights[fixtureId] = pref;
    });
  }
  inspector.addEventListener('click', event => {
    const pickButton = event.target.closest('[data-pick-picture]');
    if (pickButton) {
      const id = [...view.selection][0], field = pickButton.dataset.pickPicture;
      if (id && id.startsWith('wall:')) choosePicture({ id, gridId: id.slice(5) });
      else if (id) choosePicture({ id: `${id}:${field}`, itemId: id, field });
      return;
    }
    const lockButton = event.target.closest('[data-own-lock]');
    if (lockButton) {
      const item = itemById([...view.selection][0]), field = lockButton.dataset.ownLock;
      if (!item || !standFront(item, field)) return;
      const locked = ownSource(sourceOf(item, field));
      commit(locked ? `Unlock ${item.name}` : `Lock ${item.name}`, () => {
        if (locked) { item.frontOwn = sourceOf(item, field); item[field] = FOLLOW; }
        else { const own = item.frontOwn; if (own && own !== 'art' && ownSource(own) && (own !== 'file' || (item.pictures || {})[field])) item[field] = own; else delete item[field]; }
      });
      say(locked ? `${item.name}: front screen unlocked. It now follows the Displays switch.` : `${item.name}: front screen locked to its own content.`, 'good');
      return;
    }
    const feedButton = event.target.closest('[data-feed-open]');
    if (feedButton) {
      if (media && media.openFeed && media.openFeed(feedButton.dataset.feedOpen)) say('Starting it in the background. It plays on the screen as soon as it is ready.', 'good');
      else say('That could not be started from here. Open it once from the top bar.', 'bad');
      return;
    }
    const swatch = event.target.closest('[data-hex]');
    if (swatch) {
      const hex = swatch.dataset.hex;
      if (swatch.dataset.venueHex) return setVenue(swatch.dataset.venueHex, hex);
      const item = itemById([...view.selection][0]), key = swatch.dataset.swatch;
      if (item && key) commit(`Colour ${item.name}`, () => { item[key] = hex; syncTwins([item]); });
      return;
    }
    const focusBtn = event.target.closest('[data-focus]');
    if (focusBtn) {
      const id = [...view.selection][0];
      const item = itemById(id) || (id === 'venue' ? deckItem() : null);
      if (item) applyRigFocus(item, focusBtn.dataset.focus);
      return;
    }
    const button = event.target.closest('[data-act]'); if (!button) return;
    const act = button.dataset.act, id = [...view.selection][0];
    if (act.startsWith('gs-')) gsAct(act, button, id); // Grid Tool screens on the Stage
    else if (act === 'group') groupSelection(true);
    else if (act === 'ungroup') groupSelection(false);
    else if (act === 'mirror') mirrorSelection();
    else if (act === 'duplicate') duplicateSelection();
    else if (act === 'delete') deleteSelection();
    else if (act === 'model-forget') { const it = itemById([...view.selection][0]); if (it && it.model) equipmentForget(it.model.hash, it.model.name); }
    else if (act === 'model-load') { const picker = byId('stageModelFile'); if (picker) picker.click(); }
    else if (act === 'maker-size') { const it = itemById([...view.selection][0]); if (it && STAND_SPECS[it.type]) commit(`Maker's sizes for ${it.name}`, () => { Object.assign(it, STAND_SPECS[it.type].size); syncTwins([it]); }); }
    else if (act === 'frame') frameAll(new Set(view.selection));
    else if (act === 'lock') { const item = itemById(id); if (item) commit(item.locked ? 'Unlock' : 'Lock', () => { item.locked = !item.locked; }); }
    else if (act === 'hang') { const item = itemById(id) || (id === 'venue' ? deckItem() : null), spread = byId('stageHangSpread'); if (item) hangLights(item, byId('stageHangType').value, byId('stageHangQty').value, spread ? spread.value : 0); }
    else if (act === 'fire') fireAndSay();
    else if (act === 'sfx-row') { const item = itemById(id); if (item) makeRow(item, byId('stageRowQty').value, byId('stageRowSpread').value); }
    else if (act === 'aim-auto') { const fid = id.slice(6); commit('Auto aim', l => { const pref = Object.assign({}, l.lights[fid] || {}); delete pref.aimPanDeg; delete pref.aimTiltDeg; l.lights[fid] = pref; }); }
    else if (act === 'open-gsl5') openGsl5();
    else if (act === 'open-grid') openGrid(id && id.startsWith('wall:') ? id.slice(5) : '');
    else if (act === 'mapper-open') {
      let started = false;
      try { const host = hostWindow(), hub = host && host.OpenLiveWorkspaceHost; if (hub && typeof hub.preload === 'function') { hub.preload('map'); started = true; } } catch (_) {}
      say(started ? 'Starting Mapper in the background. The screens follow its slices as soon as it is ready.' : 'Open the Stage inside SHOWAVE to follow Mapper.', started ? 'good' : 'bad');
      mapperCheckedAt = 0;
    }
    else if (act === 'booth-grid') makeBoothScreen(itemById(id));
    else if (act === 'booth-grid-open') openGrid(boothScreenId(id));
    else if (act === 'select-host') { if (itemById(button.dataset.host)) select(button.dataset.host); }
    else if (act === 'wall-hide') { const gridId = id.slice(5); commit('Show or hide screens', l => { const place = Object.assign({ x: 0, y: 4.4, z: 1.6, rotationDeg: 0 }, l.screenWalls[gridId] || {}); place.hidden = !place.hidden; l.screenWalls[gridId] = place; }); }
  });
  function hostWindow() { try { return global.parent && global.parent !== global ? global.parent : null; } catch (_) { return null; } }
  function openGsl5() {
    const host = hostWindow();
    try {
      if (host && typeof host.openGSL5Workspace === 'function') { host.openGSL5Workspace('mapper'); return say('Opening GSL5…'); }
      if (host && typeof host.openGSL5Product === 'function') { host.openGSL5Product(); return say('Opening GSL5…'); }
    } catch (_) {}
    say('Open GSL5 from SHOWAVE: System › GSL5 Lighting Library, or the GSL5 tab beside the Browser panels.');
  }
  function openGrid(layoutId) {
    const host = hostWindow();
    try { if (host && host.OpenLiveWorkspaceHost && typeof host.OpenLiveWorkspaceHost.activate === 'function') { host.OpenLiveWorkspaceHost.activate('grid'); if (layoutId) pickGridLayout(host, layoutId, 0); return; } } catch (_) {}
    say('Open the Grid Tool from SHOWAVE to edit these screens.');
  }

  /* The Grid Tool has no call for opening one layout, so the Stage chooses it in the Grid Tool's own layout menu once
     that menu lists it (the Grid Tool may still be loading). */
  function pickGridLayout(host, layoutId, tries) {
    try {
      const frame = host.OpenLiveWorkspaceHost.getFrame ? host.OpenLiveWorkspaceHost.getFrame('grid') : null, win = frame && frame.contentWindow, select = win && win.document.getElementById('gridDisplaySelect');
      if (select && [...select.options].some(o => o.value === layoutId)) {
        if (select.value !== layoutId) { select.value = layoutId; select.dispatchEvent(new win.Event('change', { bubbles: true })); }
        return;
      }
    } catch (_) { return; }
    if (tries < 40) setTimeout(() => pickGridLayout(host, layoutId, tries + 1), 150);
  }

  /* ------------------------------------------------------------------ add menu & buttons */
  function toggleAddMenu(force) {
    const menu = byId('stageAddMenu'), button = byId('stageAddButton');
    const open = force == null ? menu.hidden : force;
    menu.hidden = !open; button.setAttribute('aria-expanded', String(open));
    if (open) renderLibraryMenu();
    if (open) { const first = menu.querySelector('button'); if (first) first.focus({ preventScroll: true }); }
  }
  function closeAddMenu() { const menu = byId('stageAddMenu'); if (menu && !menu.hidden) toggleAddMenu(false); }
  byId('stageAddButton').addEventListener('click', () => toggleAddMenu());
  /* Add to Stage (2026-11-17): Broadcast's Add sources, for the Stage. A category menu, a search box and one row per thing to
     add, read from the + Add menu so both always offer the same things (your equipment library too); a row adds exactly as
     the menu does (data-add). Enter in the search adds the first match. */
  function renderAddPanel() {
    const panel = byId('stageAddPanel'), menu = byId('stageAddMenu'); if (!panel || !menu || !GRID_SENT) return;
    const host = panel.querySelector('[data-add-list]'), cat = panel.querySelector('[data-add-cat]'), search = panel.querySelector('[data-add-search]'); if (!host) return;
    const cats = [...menu.children].filter(d => d.querySelector('h3')).map(d => ({ name: d.querySelector('h3').textContent.trim(), buttons: [...d.querySelectorAll('[data-add]')] }));
    const want = cat ? cat.value : '', q = (search ? search.value : '').trim().toLowerCase();
    if (cat) { const html = `<option value="">All items</option><option value="${GRID_SENT}">${GRID_SENT}</option>` + cats.map(c => `<option value="${safe(c.name)}">${safe(c.name)}</option>`).join(''); if (cat.dataset.html !== html) { cat.innerHTML = html; cat.dataset.html = html; cat.value = want === GRID_SENT || cats.some(c => c.name === want) ? want : ''; } }
    const rows = [];
    if (!want || want === GRID_SENT) rows.push(...gridSentRows(q));
    for (const c of cats) {
      if (want && c.name !== want) continue;
      for (const b of c.buttons) {
        const label = b.textContent.trim(), key = b.dataset.add || '';
        if (q && !(label + ' ' + c.name).toLowerCase().includes(q)) continue;
        rows.push(`<button type="button" class="btn" data-add="${safe(key)}" title="${safe(b.title || 'Add ' + label + ' to the Stage')}"><span class="stage-src-icon" aria-hidden="true">${kindIcon(key)}</span><span>${safe(label)}</span></button>`);
      }
    }
    const html = rows.join('') || (want === GRID_SENT && !q ? '<p class="stage-src-empty">Nothing sent from the Grid Tool yet. Lay out screens there and press Send with Stage ticked: they appear here and on the Stage.</p>' : `<p class="stage-src-empty">Nothing to add matches “${safe(q)}”${want ? ` in ${safe(want)}` : ''}.</p>`);
    if (host.dataset.html !== html) { host.innerHTML = html; host.dataset.html = html; } // unchanged rows keep keyboard focus
  }
  /* Sent from the Grid Tool (2026-11-17, the user: "remember that at times we might have sent from grid tool"), like the
     layouts Broadcast offers in its Add sources. Every layout the Grid Tool has sent is listed with where it stands: on the
     Stage (select and frame it), hidden on the Stage (show it again), or not ticked for the Stage (opens the Grid Tool on it,
     where Stage is ticked in Send). Booth fronts belong to their booth and are not listed. */
  var GRID_SENT = 'Sent from the Grid Tool'; // var: the panels can redraw before this line runs
  function gridSentRows(q) {
    let all = {};
    try { const v = Hub && typeof Hub.get === 'function' ? Hub.get('grid.screens', {}) : {}; all = v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch (_) {}
    const walls = new Map(gridWalls().map(w => [w.gridId, w])), rows = [];
    for (const [gid, rec] of Object.entries(all)) {
      if (!rec || typeof rec !== 'object' || Array.isArray(rec) || rec.sharedLayoutId || (rec.stageLink && (rec.stageLink.part === 'ledFront' || (rec.stageLink.part === 'screen' && layout.screenWalls[gid])))) continue;
      const name = String(rec.name || 'Layout'), cards = rec.screenLayout && Array.isArray(rec.screenLayout.cards) ? rec.screenLayout.cards.filter(c => c && c.enabled !== false).length : 1;
      if (q && !(name + ' ' + GRID_SENT).toLowerCase().includes(q)) continue;
      const wall = walls.get(gid), version = Number(rec.send && rec.send.version) || 0;
      const state = wall ? (wall.place.hidden ? 'hidden' : 'on') : gridRecords[gid] ? (gsMade(rec) ? 'away' : 'empty') : 'off';
      const where = { on: 'on the Stage', hidden: 'hidden', empty: 'no screens yet', off: 'Stage not ticked', away: 'made in the Stage · not on this stage' }[state];
      const title = { on: `Select ${name} on the Stage and frame it`, hidden: `Show ${name} on the Stage again`, empty: `Open ${name} in the Grid Tool to add its screens`, off: `${name} is not ticked for the Stage: opens it in the Grid Tool, where you tick Stage in Send and press Send`, away: `Put ${name} on this stage again` }[state];
      rows.push(`<button type="button" class="btn stage-grid-sent" data-grid-add="${safe(gid)}" data-grid-state="${state}" title="${safe(title)}"><span class="stage-src-icon" aria-hidden="true">${kindIcon('wall')}</span><span>${safe(name)}</span><small>${cards} screen${cards === 1 ? '' : 's'}${version ? ` · v${version}` : ''} · ${where}</small></button>`);
    }
    return rows;
  }
  function gridSentClick(gid, state) {
    if (state === 'away') { const [cx, cy] = viewCentre(); commit('Put a screen on this stage', l => { l.screenWalls[gid] = { x: +num(cx, 0).toFixed(2), y: +num(cy, 0).toFixed(2), z: 1.8, rotationDeg: 0, hidden: false, unifiedMedia: true }; }); select('wall:' + gid); say('It is on this stage again, where the view looks.'); return; } // a screen made in the Stage, back on this stage
    const wall = gridWalls().find(w => w.gridId === gid);
    if (!wall) { openGrid(gid); say(state === 'empty' ? 'Add screens to this layout in the Grid Tool, then press Send.' : 'In the Grid Tool, tick Stage in Send for this layout, then press Send: it appears on the Stage straight away.'); return; }
    if (wall.place.hidden) commit('Show screens', l => { const place = Object.assign({ x: 0, y: 4.4, z: 1.6, rotationDeg: 0 }, l.screenWalls[gid] || {}); place.hidden = false; l.screenWalls[gid] = place; });
    select('wall:' + gid); frameAll(new Set(['wall:' + gid]));
    say(`${wall.name} ${state === 'hidden' ? 'is shown on the Stage again' : 'is on the Stage'}: selected and framed.`);
  }
  (function bindAddPanel() {
    const panel = byId('stageAddPanel'); if (!panel) return;
    const cat = panel.querySelector('[data-add-cat]'), search = panel.querySelector('[data-add-search]'), lib = byId('stageLibraryList');
    if (cat) cat.addEventListener('change', renderAddPanel);
    if (search) {
      search.addEventListener('input', renderAddPanel);
      search.addEventListener('keydown', event => {
        event.stopPropagation(); // typing a name never runs a Stage shortcut
        if (event.key === 'Enter') { event.preventDefault(); const first = panel.querySelector('[data-add-list] [data-add]'); if (first) first.click(); }
        else if (event.key === 'Escape' && search.value) { event.preventDefault(); search.value = ''; renderAddPanel(); }
      });
    }
    panel.addEventListener('toggle', () => { if (panel.open) renderLibraryMenu(); });
    panel.addEventListener('click', event => { const sent = event.target.closest('[data-grid-add]'); if (sent) gridSentClick(sent.dataset.gridAdd, sent.dataset.gridState); });
    try { if (Hub && typeof Hub.subscribe === 'function') Hub.subscribe('grid.screens', () => renderAddPanel(), { immediate: false }); } catch (_) {}
    if (lib && typeof global.MutationObserver === 'function') new global.MutationObserver(renderAddPanel).observe(lib, { childList: true });
    renderAddPanel();
    try { renderLibraryMenu(); } catch (_) {}
  })();
  doc.addEventListener('click', event => {
    const addBtn = event.target.closest('[data-add]');
    if (addBtn) {
      closeAddMenu();
      const type = addBtn.dataset.add;
      if (type === 'riser') addItem('platform', { name: nextName('Riser'), w: 2, d: 2, h: 0.4 });
      else if (type === 'round-screen') addItem('screen', { name: nextName('Round screen'), shape: 'round', w: 3.2, h: 3.2, z: 2.4 });
      else if (type === 'screen' || type === 'curved-screen') gsAddScreen(type === 'curved-screen'); // a Grid Tool screen of its own (2026-11-28)
      else if (type === 'panel-arc') addPanelArc();
      else if (type.startsWith('library:')) placeFromLibrary(type.slice(8));
      else if (type === 'model-file') { const picker = byId('stageModelFile'); if (picker) picker.click(); else say('3D model import is not available in this build.', 'bad'); }
      else if (type === 'digital-podium' || type === 'digital-podium-c' || type === 'digital-plinth') { const [ax, ay] = viewCentre(); addItem(type, { z: surfaceUnder({ x: ax, y: ay }) }); }
      else if (type === 'standard') addStandardStage();
      else if (type === 'conference') addConference();
      else if (type === 'gala') addGala();
      else if (type === 'launch') addLaunch();
      else if (type === 'wedding') addWedding();
      else if (type.startsWith('hall:')) { const [, hallId, style] = type.split(':'); addHall(hallId, style); }
      else if (type.startsWith('seating-')) addSeating(type.slice(8));
      else if (type.startsWith('sfx-')) addEffect(type.slice(4));
      else if (type === 'stage-desk') productionDesk.open();
      else if (type === 'hall-renders') byId('hallProductionRenders').showModal();
      else if (type === 'quick-wash') placeWashLight();
      else if (type === 'conference-rig') addConferenceRig();
      else if (type === 'light' || type === 'light-row' || type === 'lights') {
        /* Adding lights (2026-11-28): Light… and Row of lights open the light library (showave-stage-lights.js) to place
           by pointing; Hang on the selected truss offers the selected truss, tower or platform, or pointing at one. */
        const truss = [...view.selection].map(itemById).find(item => item && ['truss', 'truss-circle', 'truss-tower', 'platform'].includes(item.type));
        const lib = global.ShowaveStageLights;
        if (lib && typeof lib.openLibrary === 'function') lib.openLibrary({ intent: type === 'light' ? 'place' : type === 'lights' && truss ? 'hang' : 'row', target: type === 'lights' && truss ? { id: truss.id, name: truss.name } : null, from: 'menu' });
        else if (truss) { renderInspector(); const selectEl = byId('stageHangType'); if (selectEl) selectEl.focus(); say(`Choose a light type and quantity for ${truss.name}.`); }
        else say('Select a truss (or a platform) first, then Hang lights.', 'bad');
      } else addItem(type);
      return;
    }
    const menu = byId('stageAddMenu');
    if (menu && !menu.hidden && !event.target.closest('#stageAddMenu') && !event.target.closest('#stageAddButton')) toggleAddMenu(false);
  });
  $$('[data-view]').forEach(button => button.addEventListener('click', () => setView(button.dataset.view)));
  const camMore = byId('stageCamMore');
  if (camMore) camMore.addEventListener('change', () => { if (camMore.value) { setAnglePreset(camMore.value); camMore.value = ''; } });
  const autoOrbitBtn = byId('stageAutoOrbit');
  if (autoOrbitBtn) autoOrbitBtn.addEventListener('click', () => { view.autoOrbit = !view.autoOrbit; autoOrbitBtn.setAttribute('aria-pressed', String(view.autoOrbit)); requestFrame(); });
  const bloomBtn = byId('stageBloom');
  if (bloomBtn) bloomBtn.addEventListener('click', () => { view.bloom = view.bloom > 0.01 ? 0 : 0.6; bloomBtn.setAttribute('aria-pressed', String(view.bloom > 0.01)); renderStatus(); requestFrame(); });
  const paBtn = byId('stagePaCoverage');
  if (paBtn) paBtn.addEventListener('click', () => { view.paCoverage = !view.paCoverage; paBtn.setAttribute('aria-pressed', String(view.paCoverage)); requestFrame(); });
  byId('stageFrame').addEventListener('click', () => frameAll(view.selection.size ? new Set(view.selection) : null));
  byId('stageMagnet').addEventListener('click', () => { view.snap = !view.snap; renderStatus(); });
  byId('stageUndo').addEventListener('click', undo);
  byId('stageRedo').addEventListener('click', redo);
  byId('stageOpenGsl5').addEventListener('click', openGsl5);
  byId('stageEmptyStart').addEventListener('click', () => { welcomeAsked = false; addStandardStage(); });
  { const conference = byId('stageEmptyConference'); if (conference) conference.addEventListener('click', () => { welcomeAsked = false; addConference(); }); }
  byId('stageEmptyAdd').addEventListener('click', event => { event.stopPropagation(); setWelcome(false); toggleAddMenu(true); });
  /* The start page (kit welcome): the other starting points, what can be brought in, and closing it. */
  { const card = byId('stageEmpty');
    if (card) card.addEventListener('click', event => {
      const start = event.target.closest('[data-start]'), bring = event.target.closest('[data-bring]');
      if (start) { const run = { gala: addGala, launch: addLaunch, wedding: addWedding }[start.dataset.start]; if (run) { welcomeAsked = false; run(); } else if (/^hall:/.test(start.dataset.start)) { welcomeAsked = false; const [, hallId, style] = start.dataset.start.split(':'); addHall(hallId, style); } return; }
      if (event.target.closest('#stageWelcomeClose')) { setWelcome(false); say('Start page closed. View > Start page brings it back.'); return; }
      if (!bring) return;
      const what = bring.dataset.bring;
      if (what === 'venue') { setWelcome(false); byId('stageVenueButton').click(); }
      else if (what === 'gsl5') openGsl5();
      else if (what === 'model') { const picker = byId('stageModelFile'); if (picker) picker.click(); else say('3D model import is not available in this build.', 'bad'); }
      else if (what === 'keys') toggleKeys(true);
      else if (what === 'grid') openGridTool();
    });
    /* Keys pressed in the start page stay in it: Tab walks its rows and Enter presses one, and the Stage's own keys
       (Tab is its clean view, G grabs, Delete deletes) must not run under it. Esc closes it. */
    if (card) card.addEventListener('keydown', event => {
      event.stopPropagation();
      if (event.key === 'Escape') { event.preventDefault(); setWelcome(false); const c = byId('stageCanvas'); if (c) c.focus(); }
    });
  }
  byId('stageVenueButton').addEventListener('click', () => { if (!layout.venue || layout.venue.type === 'none') setVenue('type', 'outdoor'); select('venue'); });
  const cleanBtn = byId('stageCleanBtn'); if (cleanBtn) cleanBtn.addEventListener('click', () => setCleanView(!view.clean));
  const exitClean = byId('stageExitClean'); if (exitClean) exitClean.addEventListener('click', () => setCleanView(false));

  function saveShow() {
    const host = hostWindow();
    try {
      if (host && host.document && host.document.getElementById('app')) {
        const Key = host.KeyboardEvent || KeyboardEvent;
        host.dispatchEvent(new Key('keydown', { key: 's', code: 'KeyS', ctrlKey: true, bubbles: true, cancelable: true }));
        return say('Saving the Show with this stage (SHOWAVE File › Save).');
      }
    } catch (_) {}
    say('Save the Show from SHOWAVE (File › Save, Ctrl+S): the stage is saved inside it and recovered with it.');
  }
  byId('stageSaveShow').addEventListener('click', saveShow);
  $$('[data-gizmo]').forEach(b => b.addEventListener('click', () => setGizmo(b.dataset.gizmo)));
  byId('stageSymmetry').addEventListener('click', () => setSymmetry(!view.symmetry));

  /* ------------------------------------------------------------------ Snapshot & Video Capture */
  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = doc.createElement('a'); a.href = url; a.download = filename; a.style.display = 'none';
    doc.body.appendChild(a); a.click();
    setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 1000);
  }
  function takeSnapshot() {
    if (!renderer) return;
    frame(true);
    canvas.toBlob(blob => {
      if (!blob) return say('Could not capture PNG snapshot.', 'bad');
      const slug = showTitle().replace(/[^a-z0-9_-]+/gi, '-').toLowerCase() || 'showave-stage';
      downloadBlob(blob, `${slug}-stage.png`);
      say('Saved 3D viewport PNG snapshot.', 'good');
    }, 'image/png');
  }
  const snapBtn = byId('stageSnapshotBtn'); if (snapBtn) snapBtn.addEventListener('click', takeSnapshot);

  function toggleRecord() {
    const btn = byId('stageRecordBtn');
    if (recorder && recorder.state === 'recording') {
      recorder.stop();
      clearInterval(recTimer);
      if (btn) { btn.setAttribute('aria-pressed', 'false'); btn.querySelector('span').textContent = 'Rec'; }
      return;
    }
    if (global.OpenLiveSessionPolicy && global.OpenLiveSessionPolicy.sessionOnly) {
      return say('Video recording is disabled while session-only policy is active.', 'bad');
    }
    if (typeof canvas.captureStream !== 'function' || typeof global.MediaRecorder !== 'function') {
      return say('This browser does not support WebM canvas recording.', 'bad');
    }
    const mime = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find(m => global.MediaRecorder.isTypeSupported(m)) || '';
    try {
      const stream = canvas.captureStream(60);
      recChunks = [];
      recorder = new global.MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: 12000000 } : undefined);
      recorder.ondataavailable = e => { if (e.data && e.data.size > 0) recChunks.push(e.data); };
      recorder.onstop = () => {
        stream.getTracks().forEach(t => t.stop());
        if (recChunks.length) {
          const blob = new Blob(recChunks, { type: mime || 'video/webm' });
          const slug = showTitle().replace(/[^a-z0-9_-]+/gi, '-').toLowerCase() || 'showave-stage';
          downloadBlob(blob, `${slug}-stage.webm`);
          say('Saved 3D stage show recording (.webm).', 'good');
        }
        recorder = null;
      };
      recorder.start(250);
      recStartAt = Date.now();
      if (btn) { btn.setAttribute('aria-pressed', 'true'); btn.querySelector('span').textContent = '0:00'; }
      recTimer = setInterval(() => {
        const s = Math.floor((Date.now() - recStartAt) / 1000);
        if (btn) btn.querySelector('span').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
      }, 400);
      requestFrame();
      say('Recording 3D Stage video (.webm)… press Rec again to save.', 'good');
    } catch (err) {
      say(`Could not start video recording: ${err.message}`, 'bad');
    }
  }
  const recBtn = byId('stageRecordBtn'); if (recBtn) recBtn.addEventListener('click', toggleRecord);

  /* ------------------------------------------------------------------ Console: Looks, Cues, Families, BPM, Media */
  function renderColours() {
    $$('[data-colour]').forEach(b => b.setAttribute('aria-pressed', String(view.colours.includes(b.dataset.colour))));
    const more = byId('stageMoreColours'); if (more) more.value = '';
    const list = byId('stageColourSet'); if (list) list.textContent = view.colours.length === SIGNATURE.length && view.colours.every((c, i) => c === SIGNATURE[i]) ? 'Signature colours' : view.colours.map(c => COLOUR_NAMES.get(c) || c).join(' · ');
  }
  function toggleColour(hex, additive) {
    if (!additive) { view.colours = [hex]; setMode('preview', 'colour'); }
    else { view.colours = view.colours.includes(hex) ? (view.colours.length > 1 ? view.colours.filter(c => c !== hex) : view.colours) : view.colours.concat(hex); requestFrame(); }
    renderColours();
  }
  $$('[data-colour]').forEach(b => b.addEventListener('click', event => toggleColour(b.dataset.colour, event.ctrlKey || event.metaKey || event.shiftKey)));
  byId('stageMoreColours').addEventListener('change', event => { const hex = event.target.value; if (hexRgb(hex)) toggleColour(hex, view.colours.length > 0 && view.look !== 'colour'); });
  byId('stageSignature').addEventListener('click', () => { view.colours = SIGNATURE.slice(); renderColours(); requestFrame(); say('Looks use the six signature colours.'); });
  (() => {
    const more = byId('stageMoreColours'); if (!more) return;
    more.innerHTML = '<option value="">More colours…</option>' + PALETTE.slice(1).map(f => `<optgroup label="${safe(f.family)}">${f.colours.map(([name, hex]) => `<option value="${hex}">${safe(name)}</option>`).join('')}</optgroup>`).join('');
  })();

  function setMode(mode, look) {
    if (mode === 'preview') needShow();
    view.mode = mode; if (look) view.look = look;
    if (mode !== 'preview') view.director = false;
    $$('[data-mode]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.mode === view.mode)));
    $$('[data-look]').forEach(b => b.setAttribute('aria-pressed', String(view.mode === 'preview' && !view.director && b.dataset.look === view.look)));
    const dirBtn = byId('stageDirector'); if (dirBtn) dirBtn.setAttribute('aria-pressed', String(view.director));
    renderStatus(); requestFrame();
  }
  $$('[data-mode]').forEach(b => b.addEventListener('click', () => setMode(b.dataset.mode)));
  $$('[data-look]').forEach(b => b.addEventListener('click', () => { view.director = false; setMode('preview', b.dataset.look); }));
  const dirBtn = byId('stageDirector');
  if (dirBtn) dirBtn.addEventListener('click', () => { view.director = !view.director; if (view.director) setMode('preview'); else { dirBtn.setAttribute('aria-pressed', 'false'); renderStatus(); requestFrame(); } });

  const blinderBtn = byId('stageBlinder');
  if (blinderBtn) {
    blinderBtn.addEventListener('pointerdown', () => triggerBlinder(true));
    blinderBtn.addEventListener('pointerup', () => triggerBlinder(false));
    blinderBtn.addEventListener('pointerleave', () => { if (view.blinder) triggerBlinder(false); });
  }

  $$('.stage-fam[data-family]').forEach(b => b.addEventListener('click', () => {
    const fam = b.dataset.family;
    view.families[fam] = view.families[fam] === false;
    b.setAttribute('aria-pressed', String(view.families[fam]));
    requestFrame();
  }));

  function setBpm(next, fromSync) {
    view.bpm = Math.round(clamp(next, 40, 240));
    const inp = byId('stageBpm'); if (inp && Number(inp.value) !== view.bpm) inp.value = String(view.bpm);
    if (!fromSync && view.bpmSync) {
      view.bpmSync = false;
      const syncBtn = byId('stageBpmSync'); if (syncBtn) syncBtn.setAttribute('aria-pressed', 'false');
    }
    renderStatus(); requestFrame();
  }
  const bpmInput = byId('stageBpm'); if (bpmInput) bpmInput.addEventListener('change', () => setBpm(bpmInput.value, false));
  const tapBtn = byId('stageTap');
  if (tapBtn) tapBtn.addEventListener('click', () => {
    const now = performance.now();
    tapTimes = tapTimes.filter(t => now - t < 2500);
    tapTimes.push(now);
    if (tapTimes.length >= 2) {
      let sum = 0; for (let i = 1; i < tapTimes.length; i++) sum += tapTimes[i] - tapTimes[i - 1];
      setBpm(60000 / (sum / (tapTimes.length - 1)), false);
    }
  });
  const bpmSyncBtn = byId('stageBpmSync');
  if (bpmSyncBtn) bpmSyncBtn.addEventListener('click', () => {
    view.bpmSync = !view.bpmSync;
    bpmSyncBtn.setAttribute('aria-pressed', String(view.bpmSync));
    if (view.bpmSync) syncShowaveBpm();
    renderStatus();
  });
  const micBtn = byId('stageMic');
  if (micBtn) micBtn.addEventListener('click', async () => {
    if (!media) return;
    const on = await media.toggleMic();
    micBtn.setAttribute('aria-pressed', String(on));
    renderStatus(); requestFrame();
  });

  const slider = (id, key, after) => { const input = byId(id); if (!input) return; input.value = String(view[key]); input.addEventListener('input', () => { view[key] = Number(input.value); if (after) after(); requestFrame(); }); };
  slider('stageSpeed', 'speed'); slider('stageHaze', 'haze'); slider('stageAmbient', 'ambient'); slider('stageHouse', 'house'); slider('stageScreenLevel', 'screenLevel', () => { staticDirty = true; });
  function fireAndSay() {
    needShow();
    const items = layout.items.filter(i => i.type === 'sfx').length, devices = rig.fixtures.filter(f => modelFor(f).kind === 'sfx').length;
    if (!items && !devices) return say('No effects yet: add Cold spark, CO₂, Flame, Pyro or Confetti from Effects, or patch effect devices in GSL5.', 'bad');
    const n = fire();
    say(n ? `Fired ${n} selected effect${n === 1 ? '' : 's'} · this view only, nothing is sent.` : `Fired every effect (${items + devices}) · this view only, nothing is sent.`);
  }
  const effectsButton = byId('stageEffects'); if (effectsButton) effectsButton.addEventListener('click', () => setEffects(!view.effects));
  const fireButton = byId('stageFire'); if (fireButton) fireButton.addEventListener('click', fireAndSay);
  byId('stageNight').addEventListener('click', () => { view.night = !view.night; byId('stageNight').setAttribute('aria-pressed', String(!view.night)); byId('stageNight').querySelector('span').textContent = view.night ? 'Night' : 'Day'; requestFrame(); });

  function setScreenMode(mode, keep) {
    view.screenContent = mode;
    if (media) media.setMode(screensAsDisplay(mode) ? 'test' : mode);
    displayCheckedAt = 0;
    const sel = byId('stageScreenContent'); if (sel && sel.value !== mode) sel.value = mode;
    const pick = byId('stagePickMedia'); if (pick) pick.hidden = mode !== 'file';
    if (mode !== 'off' && mode !== 'test') sessionLive = mode;
    liveSaid = '';
    if (keep !== false && SCREEN_MODES.includes(mode)) {
      const stored = mode === 'test' || mode === 'file' ? null : mode;
      if ((savedPrefs().screens || null) !== stored) setPref('screens', stored, 'Stage displays');
      if (mode !== 'off' && mode !== 'test' && mode !== 'file' && lastLive() !== mode) setPref('screensLive', mode === 'show' ? null : mode, 'Stage displays');
    }
    renderStatus();
    staticDirty = true; requestFrame();
  }
  /* One way in for the Screens menu on the show console, the Displays switch in the menu row and its menu. */
  function chooseScreens(val) {
    if (!SCREEN_MODES.includes(val)) return false;
    setScreenMode(val);
    clearTimeout(feedSayTimer);
    if (val === 'grid') say('Grid Tool screens show their pixel map. Displays that are not Grid Tool screens keep the test card.');
    else if (screensAsDisplay(val)) say('Every display without content of its own now shows this. A display with its own content keeps it.');
    else if (val === 'off') say('Displays off: every screen without content of its own is dark.');
    else if (val === 'test') say('Displays show the test card.');
    else if (val === 'show' || val === 'preview') say(val === 'show' ? 'Displays live: what SHOWAVE Live is sending out. Black screens mean nothing is playing: play a clip in the Show.' : 'Displays live: the SHOWAVE Live preview. Black screens mean nothing is being previewed.');
    /* A live source that is not playing says why, once it has had a moment to start. Broadcast is started in the
       background when it has not been opened yet, since its picture was asked for. */
    if (val === 'show' || val === 'preview' || val === 'broadcast' || val === 'sign') feedSayTimer = setTimeout(() => {
      if (view.screenContent !== val) return;
      const st = displaysState();
      if (st.feed === 'live') return;
      if (val === 'broadcast' && media && media.feedStatus && media.feedStatus('broadcast').action && media.openFeed && media.openFeed('broadcast')) { say('Broadcast has not been opened yet. Starting it in the background: it plays on the displays as soon as it is ready.', 'good'); return; }
      if (st.text) say(st.text);
    }, 900);
    if (val === 'file' && media && !media.fileName) { const inp = byId('stageMediaFile'); if (inp) inp.click(); }
    return true;
  }
  /* A Show's own choice when it opens. A picture of your own is this window's choice, so it is left alone. */
  function applySavedScreens() { if (view.screenContent === 'file') return; const want = savedScreens(); if (want !== view.screenContent) setScreenMode(want, false); }
  byId('stageScreenContent').addEventListener('change', event => { chooseScreens(event.target.value); });
  const pickMediaBtn = byId('stagePickMedia');
  if (pickMediaBtn) pickMediaBtn.addEventListener('click', () => { const inp = byId('stageMediaFile'); if (inp) inp.click(); });
  const mediaFileInp = byId('stageMediaFile');
  if (mediaFileInp) mediaFileInp.addEventListener('change', () => {
    const f = mediaFileInp.files && mediaFileInp.files[0];
    if (f && media && media.loadFile(f)) setScreenMode('file');
    mediaFileInp.value = '';
  });

  /* ------------------------------------------------------------------ Engineering Modal & Exporters */
  function openEngineering() {
    if (!Eng) return;
    const modal = byId('stageEngModal'); if (!modal) return;
    if (staticDirty) rebuildStatic();
    lastAnalysis = Eng.analyze(layout, rig, gridWalls(), venueBuilt, { voltage: engVoltage, modelFor });
    renderEngineering();
    modal.hidden = false;
  }
  function renderEngineering() {
    const body = byId('stageEngBody'); if (!body || !lastAnalysis) return;
    const a = lastAnalysis;
    const kpis = `<div class="stage-eng-kpis">
      <div class="stage-eng-kpi"><small>LED Screens</small><strong>${a.totals.screens} · ${a.totals.screenSqm} m²</strong><span>${a.totals.cabinets} cabinets</span></div>
      <div class="stage-eng-kpi"><small>Lighting &amp; FX</small><strong>${a.totals.fixtures} fixtures</strong><span>${a.dmxUniverses.length} DMX universe${a.dmxUniverses.length === 1 ? '' : 's'}</span></div>
      <div class="stage-eng-kpi"><small>Est. Rig + Screen Mass</small><strong>${a.totals.rigWeightKg} kg</strong><span>${Math.round(a.totals.rigWeightKg * 2.205).toLocaleString()} lbs (typ. est.)</span></div>
      <div class="stage-eng-kpi"><small>3-Phase Peak (${a.voltage}V)</small><strong>${a.power.totalPeakKw} kW</strong><span>Avg ${a.power.totalAvgKw} kW · ${a.power.imbalancePct}% imb.</span></div>
      <div class="stage-eng-kpi"><small>Stage Decks</small><strong>${a.totals.deckCount || '—'} modules</strong><span>${a.totals.deckAreaSqm} m² · ${a.totals.barrierCount} barriers</span></div>
    </div>`;
    const tabs = `<div class="stage-eng-tabs" role="tablist">
      <button type="button" data-eng-tab="power" aria-selected="${engTab === 'power'}">3-Phase Power (${a.power.totalPeakKw} kW)</button>
      <button type="button" data-eng-tab="rigging" aria-selected="${engTab === 'rigging'}">Rigging &amp; Trusses (${a.trusses.length})</button>
      <button type="button" data-eng-tab="screens" aria-selected="${engTab === 'screens'}">LED Walls (${a.screens.length})</button>
      <button type="button" data-eng-tab="dmx" aria-selected="${engTab === 'dmx'}">DMX Patch (${a.lightingRows.length})</button>
    </div>`;
    let panel = '';
    if (engTab === 'power') {
      const maxW = Math.max(1, ...a.power.phases.map(p => p.watts));
      panel = `<div class="stage-phase-grid">${a.power.phases.map(p => `<div class="stage-phase-card">
        <strong>${safe(p.name)} · ${p.amps} A (${p.kw} kW)</strong>
        <div class="stage-phase-bar"><i style="width:${Math.round(p.watts / maxW * 100)}%"></i></div>
        <small>${p.circuits.length} circuit${p.circuits.length === 1 ? '' : 's'} · Avg ${Math.round(p.avgWatts)} W · Peak ${p.watts} W</small>
      </div>`).join('')}</div>
      ${a.distros.length ? `<p class="stage-hint">Stage Power Distros: ${a.distros.map(d => `${safe(d.name)} (${d.phases}Φ ${d.amps}A · ${Math.round(d.maxW / 1000)} kW cap)`).join(', ')}</p>` : '<p class="stage-hint">Add a Power Distro from the left rail to compare against supply breakers. Fixture watts are typical class estimates.</p>'}`;
    } else if (engTab === 'rigging') {
      panel = `<table class="stage-eng-table"><thead><tr><th>Truss</th><th class="num">Span</th><th class="num">Fixtures</th><th class="num">Self kg</th><th class="num">Hung + 15% Cable</th><th class="num">Total Est.</th><th>Status</th></tr></thead><tbody>
        ${a.trusses.length ? a.trusses.map(t => `<tr><td>${safe(t.name)}</td><td class="num">${t.spanM} m</td><td class="num">${t.fixtures.length}</td><td class="num">${t.selfKg}</td><td class="num">${(t.hungKg + t.cableKg).toFixed(1)}</td><td class="num"><strong>${t.totalKg} kg</strong></td><td><span class="stage-pill ${t.status === 'OK' ? 'ok' : t.status === 'Check' ? 'warn' : 'bad'}">${safe(t.status)}</span></td></tr>`).join('') : '<tr><td colspan="7">No trusses placed yet.</td></tr>'}
      </tbody></table>
      ${a.audioArrays.length ? `<h4 class="stage-sub">PA Line Arrays</h4><table class="stage-eng-table"><thead><tr><th>Array</th><th class="num">Boxes</th><th class="num">Trim Z</th><th class="num">Est. Mass</th><th class="num">Est. Avg / Peak</th></tr></thead><tbody>${a.audioArrays.map(ar => `<tr><td>${safe(ar.name)}</td><td class="num">${ar.boxes}</td><td class="num">${ar.trimZ} m</td><td class="num">${ar.totalKg} kg</td><td class="num">${ar.avgW} / ${ar.peakW} W</td></tr>`).join('')}</tbody></table>` : ''}`;
    } else if (engTab === 'screens') {
      panel = `<table class="stage-eng-table"><thead><tr><th>Screen</th><th>Source</th><th class="num">Width</th><th class="num">Area</th><th class="num">Cabinets</th><th class="num">Peak W (est.)</th><th class="num">Weight (est.)</th></tr></thead><tbody>
        ${a.screens.length ? a.screens.map(s => `<tr><td>${safe(s.name)}</td><td>${safe(s.source)}</td><td class="num">${s.widthM} m</td><td class="num">${s.areaSqm} m²</td><td class="num">${s.cabinets}</td><td class="num">${s.peakW} W</td><td class="num">${s.weightKg} kg</td></tr>`).join('') : '<tr><td colspan="7">No LED screens yet.</td></tr>'}
      </tbody></table>`;
    } else {
      panel = `<table class="stage-eng-table"><thead><tr><th>Fixture</th><th>Model</th><th class="num">Univ.Addr</th><th class="num">Ch</th><th>Truss / Mount</th><th class="num">Est. W / kg</th></tr></thead><tbody>
        ${a.lightingRows.length ? a.lightingRows.map(l => `<tr><td>${safe(l.name)}</td><td>${safe(l.profileName)}</td><td class="num">${l.universe}.${l.address}</td><td class="num">${l.footprint}</td><td>${safe(l.truss)}</td><td class="num">${l.watts}W · ${l.kg}kg</td></tr>`).join('') : '<tr><td colspan="6">No lights patched in GSL5.</td></tr>'}
      </tbody></table>`;
    }
    body.innerHTML = kpis + tabs + panel + `<p class="stage-hint">Geometry, deck counts, and DMX addresses are exact from SHOWAVE Stage &amp; GSL5. Electrical wattage and weights are typical class estimates; confirm with certified manufacturer tables before rigging.</p>`;
  }

  function captureFourViews() {
    const saved = { target: camera.target.slice(), yaw: camera.yaw, pitch: camera.pitch, dist: camera.dist, ortho: camera.ortho, orthoHeight: camera.orthoHeight, preset: camera.preset };
    const shots = [];
    const snapView = (label, setup) => {
      setup();
      frame(true);
      shots.push({ label, dataUrl: canvas.toDataURL('image/png') });
    };
    try {
      snapView('1. 3D Stage Overview', () => { setView('orbit'); frameAll(); });
      snapView('2. Front Elevation (Orthographic)', () => { setView('front'); frameAll(); });
      snapView('3. Top Rigging Plan (Orthographic)', () => { setView('top'); frameAll(); });
      snapView('4. FOH Audience Perspective', () => fohView());
    } finally {
      Object.assign(camera, saved);
      markView(camera.preset || 'orbit');
      requestFrame();
    }
    return shots;
  }

  const engBtn = byId('stageEngineeringBtn'); if (engBtn) engBtn.addEventListener('click', openEngineering);
  const engClose = byId('stageEngClose'); if (engClose) engClose.addEventListener('click', () => { byId('stageEngModal').hidden = true; });
  const engModal = byId('stageEngModal');
  if (engModal) {
    engModal.addEventListener('click', event => {
      if (event.target === engModal) { engModal.hidden = true; return; }
      const tab = event.target.closest('[data-eng-tab]');
      if (tab) { engTab = tab.dataset.engTab; renderEngineering(); }
    });
    const voltSel = byId('stageEngVoltage');
    if (voltSel) voltSel.addEventListener('change', () => { engVoltage = Number(voltSel.value) || 230; openEngineering(); });
    const dxfBtn = byId('stageEngDxf');
    if (dxfBtn) dxfBtn.addEventListener('click', () => {
      if (!lastAnalysis) openEngineering();
      const text = Eng.exportDXF(lastAnalysis, layout, gridWalls(), rig);
      downloadBlob(new Blob([text], { type: 'application/dxf' }), `${showTitle().replace(/[^a-z0-9_-]+/gi, '-').toLowerCase()}-stage.dxf`);
      say('Exported 1:1 AutoCAD .DXF (Top Plan + Front Elevation in metres).', 'good');
    });
    const csvBtn = byId('stageEngCsv');
    if (csvBtn) csvBtn.addEventListener('click', () => {
      if (!lastAnalysis) openEngineering();
      const text = Eng.exportCSV(lastAnalysis, showTitle());
      downloadBlob(new Blob([text], { type: 'text/csv;charset=utf-8' }), `${showTitle().replace(/[^a-z0-9_-]+/gi, '-').toLowerCase()}-crew-schedule.csv`);
      say('Exported crew patch, rigging & power .CSV.', 'good');
    });
    const pdfBtn = byId('stageEngPdf');
    if (pdfBtn) pdfBtn.addEventListener('click', () => {
      if (!lastAnalysis) openEngineering();
      const views = captureFourViews();
      if (!Eng.openDossierPrint(lastAnalysis, views, showTitle())) say('Allow pop-ups to open the printable PDF Engineering Dossier.', 'bad');
      else say('Opened 4-view Engineering PDF Dossier.', 'good');
    });
    const saveJsonBtn = byId('stageEngSaveJson');
    if (saveJsonBtn) saveJsonBtn.addEventListener('click', () => {
      const payload = JSON.stringify(serialise(layout), null, 2);
      downloadBlob(new Blob([payload], { type: 'application/json' }), `${showTitle().replace(/[^a-z0-9_-]+/gi, '-').toLowerCase()}-stage.json`);
      say('Saved standalone stage layout .JSON.', 'good');
    });
    const loadJsonBtn = byId('stageEngLoadJson');
    const jsonFile = byId('stageJsonFile');
    if (loadJsonBtn && jsonFile) {
      loadJsonBtn.addEventListener('click', () => jsonFile.click());
      jsonFile.addEventListener('change', () => {
        const f = jsonFile.files && jsonFile.files[0];
        if (!f) return;
        f.text().then(txt => {
          const parsed = JSON.parse(txt);
          const next = normaliseLayout(parsed);
          commit('Import stage JSON', l => { Object.assign(l, next); });
          engModal.hidden = true;
          frameAll();
          say(`Loaded stage from ${f.name}.`, 'good');
        }).catch(err => say(`Could not load stage JSON: ${err.message}`, 'bad')).finally(() => { jsonFile.value = ''; });
      });
    }
  }

  /* labels for the selection */
  function placeLabels() {
    const layer = byId('stageLabels'); if (!layer || !renderer) return;
    const tags = [];
    if (view.labels && !view.clean && view.selection.size <= 3) [...view.selection].forEach(id => {
      const p = [...staticPicks, ...lightPicks].find(item => item.id === id); if (!p) return;
      const top = M.transformPoint(p.m, [0, 0, 0.5]);
      const s = renderer.project(top); if (!s) return;
      const name = id.startsWith('light:') ? (fixtureById(id.slice(6)) || {}).name : id.startsWith('wall:') ? (gridWalls().find(w => `wall:${w.gridId}` === id) || {}).name : (itemById(id) || {}).name;
      /* A light's tag carries its number and universe.address as GSL5 patched it (stage-lights, adding lights). */
      const light = id.startsWith('light:') ? fixtureById(id.slice(6)) : null, at = light ? rig.fixtures.indexOf(light) : -1;
      tags.push(`<span class="stage-tag${light ? ' stage-tag-light' : ''}" style="transform:translate(${Math.round(s.x)}px,${Math.round(s.y - 10)}px) translate(-50%,-100%)">${light ? `<b>${lightNumber(light, at)}</b>${safe(name || '')}<em>${dmxText(light.universe, light.address)}</em>` : safe(name || '')}</span>`);
    });
    layer.innerHTML = tags.concat(helperTags(), placingTags(new Set(view.labels && !view.clean && view.selection.size <= 3 ? [...view.selection] : []))).join('');
  }

  /* ------------------------------------------------------------------ start */
  readTheme();
  if (!GL || !M) { say('This computer cannot draw the 3D stage: WebGL2 is not available.', 'bad'); return; }
  try {
    renderer = GL.create(canvas, {
      onContextLost: () => say('The graphics card reset the 3D view; it will come back by itself.', 'bad'),
      onContextRestored: () => { staticDirty = true; requestFrame(); say(''); },
      onError: error => say(`3D view error: ${error.message}`, 'bad')
    });
  } catch (error) { renderer = null; say(`The 3D view could not start: ${error.message}`, 'bad'); }
  if (!renderer) { const fail = byId('stageNoGl'); if (fail) fail.hidden = false; return; }
  if (FX && !(renderer.defineModel && renderer.dynamicMeshes)) FX = null;
  if (FIXTURE_MODELS) FIXTURE_MODELS.onChange(() => requestFrame());
  if (EQUIPMENT_MODELS) EQUIPMENT_MODELS.onChange(() => { staticDirty = true; requestFrame(); }); // stage items are built once: build them again when a model arrives
  if (FX) FX.meshes.forEach(m => renderer.defineModel(m.key, m.vertices, m.indices));
  media = Media ? Media.create({ hostWindow, onStatus: say, onChange: () => { displayCheckedAt = 0; requestFrame(); refreshOwnNotes(); } }) : null;
  applySavedScreens();
  if (global.ResizeObserver) new ResizeObserver(() => requestFrame()).observe(canvas);
  global.addEventListener('resize', requestFrame);
  global.addEventListener('pagehide', () => { if (media) media.destroy(); if (recorder && recorder.state === 'recording') recorder.stop(); });
  openLink();
  equipmentRefresh().then(() => { renderPanels(); return equipmentRestoreMissing(); });
  hallsLoad();
  if (Hub && Hub.subscribe) {
    Hub.subscribe(LAYOUT_KEY, value => {
      const text = JSON.stringify(normaliseLayout(value));
      if (value && text !== lastWritten && JSON.stringify(layout) !== text) { layout = normaliseLayout(value); lastWritten = text; applySavedView(); applySavedScreens(); pruneSelection(); staticDirty = true; renderPanels(); requestFrame(); equipmentRestoreMissing(); hallRestoreMissing(); }
    }, { immediate: false });
    Hub.subscribe('grid.screens', readGrid, { immediate: true });
    Hub.subscribe('lighting', value => readHubRig(value), { immediate: true });
  }
  setInterval(watchTick, 300);
  watchTick();
  const showConsole = doc.querySelector('.stage-console');
  if (showConsole) {
    showConsole.addEventListener('click', event => { if (event.target.closest('#stageNight,#stageEffects,#stageDirector')) needShow(); }, true);
    showConsole.addEventListener('input', event => { if (event.target.closest('#stageHaze,#stageAmbient,#stageHouse')) needShow(); }, true);
  }
  byId('stageFoh').addEventListener('click', fohView);
  setView('orbit');
  renderPanels();
  renderColours();
  frameAll();
  global.ShowaveStage = Object.freeze({
    get layout() { return serialise(layout); }, get selection() { return [...view.selection]; }, get rig() { return { source: rig.source, fixtures: rig.fixtures.length, live: gsl5Live() }; },
    get stats() { return renderer ? Object.assign({ renderScale, crowdDetail, crowd: venueBuilt ? venueBuilt.crowd.length : 0, seated: seatedPeople.length, symmetry: view.symmetry, gizmo: view.gizmo, bpm: view.bpm, screenContent: view.screenContent }, renderer.stats) : null; },
    get camera() { return Object.assign({}, camera, { target: camera.target.slice() }); },
    get viewBasis() { return viewBasis(); },
    get seating() { return clone(countSeating()); },
    /* The live sources single screens can show, and what each is doing now. */
    get mapping() { return { mapper: Object.assign({}, mapperState, { slices: [...mapperCache.keys()] }), grid: media && media.gridAtlasReport ? media.gridAtlasReport() : null, walls: gridWalls().map(w => ({ id: w.gridId, mapping: wallMapping(w), source: w.place.source || '', shown: wallSource(w), auto: wallAuto(w), uv: w.cards.map(card => wallCardUv(w, card, physicalUv(w, card, w.place.unifiedMedia !== false))) })) }; },
    get displays() {
      return { entries: displayEntries().map(e => ({ id: e.id, kind: e.kind, key: e.key, name: e.name, aspect: +(+e.aspect).toFixed(4), size: e.size, px: e.hold ? [e.hold.w, e.hold.h] : null, state: displayStates[e.id] || '', slot: displaySlots.get(e.id) || 0, uv: displayRects.get(e.id) || null })),
        playing: displayPlaying, atlas: media && media.displayReport ? media.displayReport() : null };
    },
    get feeds() { return media && media.feedReport ? Object.assign({ wanted: [...feedsWanted] }, media.feedReport()) : null; },
    /* Places the camera exactly: any of target [x, y, z], yaw and pitch in degrees, dist in metres, ortho. */
    setCamera(next) {
      const o = next || {}; cameraTween = null;
      ['yaw', 'pitch', 'dist', 'orthoHeight'].forEach(k => { if (o[k] != null && Number.isFinite(Number(o[k]))) camera[k] = Number(o[k]); });
      if (Array.isArray(o.target) && o.target.length === 3 && o.target.every(v => Number.isFinite(Number(v)))) camera.target = o.target.map(Number);
      if (o.ortho != null) camera.ortho = !!o.ortho;
      requestFrame();
    },
    get effects() { return { on: view.effects, particles: particleCount, haze: deviceHaze, items: layout.items.filter(i => i.type === 'sfx').length, devices: rig.fixtures.map(f => ({ id: f.id, kind: modelFor(f).kind, fx: modelFor(f).fx })) }; },
    setView, setAnglePreset, frameAll, addItem, addStandardStage, addConference, addGala, addLaunch, addWedding, addHall, get halls() { return clone(venueHalls.index || {}); }, addSeating, select, setMode, undo, redo, render: requestFrame, setVenue, fohView, mirrorSelection, groupSelection, copySelection, pasteClipboard, setGizmo, setSymmetry,
    addEffect, makeRow, fire, setEffects, setScreenMode, setBpm, triggerBlinder, setCleanView, openEngineering, takeSnapshot,
    importModelFiles, get models() { return [...modelStore.values()].map(entry => clone(entry.info)); },
    get modelStats() { return renderer && renderer.modelStats ? renderer.modelStats : null; },
    get equipment() { return { available: equipment.available, kept: [...equipment.models.values()].map(m => ({ hash: m.hash, name: m.name, bytes: m.bytes, files: m.files.length })) }; },
    equipmentRefresh, equipmentRestoreMissing, placeFromLibrary,
    get keymap() { return blenderKeys() ? 'blender' : 'showave'; }, setKeymap,
    get modal() { return modalOp ? { kind: modalOp.kind, axis: modalOp.axis || '', typed: modalOp.typed || '' } : null; },
    get localView() { return localView ? [...localView] : null; },
    get cursor() { return cursor3d(); }, get pivot() { return pivotMode(); }, get measure() { return measure ? clone(measure) : null; },
    setCursor, setPivot, startMeasure, runTool, setCollection,
    /* Show and hide: what is hidden now, the kinds with their state, and the setters. */
    get visibility() { return hiddenReport(); },
    get kinds() { const n = kindCounts(); return KINDS.map(row => ({ key: row[0], label: row[1], hidden: kindHidden(row[0]), count: n[row[0]] })); },
    get venueParts() { return venueParts().map(p => ({ key: p.key, label: p.label, shown: venuePartShown(p.key) })); },
    setKindHidden, setVenueHidden, setLightHidden, showEverything,
    /* Each light's lens or optical mode, where ACME states the angle per option (stage-lights step 4). */
    setLightLens, lightLens: id => String((layout.lights[id] || {}).lens || ''),
    opticsDrawn: id => { const d = drawnOptics.get(String(id)); return d ? JSON.parse(JSON.stringify(d)) : null; },
    /* Creative builds (2026-11-30): each folded face of a Grid layout as last drawn: its cabinet columns (centre in metres, facing, heading) or, for a top face, its centre and facing. */
    foldsDrawn: gridId => { if (staticDirty) rebuildStatic(); const d = drawnFolds.get(String(gridId)); return d ? JSON.parse(JSON.stringify(d)) : null; },
    /* Adding lights by pointing (stage-lights, adding lights, 2026-11-28). beginPlacing({ profileId, name, mode,
       footprint, row, count, spacing }) starts pointing; stopPlacing() ends it (Esc does too). hangOn(id, profileId,
       count) hangs on one item as Hang lights does. placeAlong(id, metres) gives where a place's point is on the page. */
    beginPlacing, stopPlacing,
    get placing() { return placing ? Object.assign({}, placing, { busy: placeBusy, where: placeWhere(), summary: placeSummary(placeGhosts()), ghosts: placeGhosts().map(g => ({ number: g.number, universe: g.universe, address: g.address, at: g.at.map(v => +v.toFixed(3)) })) }) : null; },
    get placeTargets() { return placeTargets().map(t => ({ id: t.id, name: t.name, kind: t.kind, mount: t.mount, length: +t.len.toFixed(3) })); },
    placeAlong(id, metres) {
      if (!renderer) return null;
      const t = placeTargets().find(x => x.id === id); if (!t) return null;
      const world = t.at(clamp(Number(metres) || 0, 0, t.len)), s = renderer.project(world), r = canvas.getBoundingClientRect();
      return s ? { x: s.x + r.left, y: s.y + r.top, world: world.map(v => +v.toFixed(3)) } : null;
    },
    hangOn(id, profileId, count) { const item = itemById(id) || (id === 'venue' ? deckItem() : null); return item ? hangLights(item, profileId, count, 0) : Promise.resolve({ ok: false, message: 'That item is not on the Stage.' }); },
    get placements() { return { undo: placements.map(p => p.fixtureIds.slice()), redo: unplaced.map(p => p.fixtureIds.slice()), onTop: placementOnTop() }; },
    nextAddresses: (n, footprint) => nextAddresses(Math.max(0, Math.round(Number(n) || 0)), Math.max(1, Math.round(Number(footprint) || 1))),
    /* The menu row and status bar (showave-stage-shell.js): the state they show, and the commands that have no key in the
       SHOWAVE key set. Everything else they do by pressing the Stage's own keys and buttons. */
    get shell() { return shellState(); },
    get shading() { return view.shading; }, setShading,
    commands: Object.freeze({ setShading, setBars, overlay: setOverlay, selectAll: selectAllShown, selectInvert: selectInverse, box: () => startBox(), modal: kind => startModal(kind), hide: mode => setHidden(mode), lock: lockSelection, gizmo: mode => setGizmo(mode), region: toggleRegion, sideWidth: setSideWidth, displays: chooseScreens, welcome: setWelcome, openStartPage,
      frame: selected => frameAll(selected && view.selection.size ? new Set(view.selection) : null) }),
    analyzeEngineering() { if (staticDirty) rebuildStatic(); return Eng ? Eng.analyze(layout, rig, gridWalls(), venueBuilt, { voltage: engVoltage, modelFor }) : null; },
    gizmoScreen() {
      const g = gizmoState(); if (!g || !renderer) return null;
      const r = canvas.getBoundingClientRect(), page = s => s && [s[0] + r.left, s[1] + r.top];
      return { mode: view.gizmo, origin: page(screenOf(g.origin)), axes: gizmoAxes(g).map(a => ({ key: a.key, shaft: page(screenOf(add(g.origin, scaleV(a.dir, g.size * 0.6)))), ring: page(screenOf(ringPoints(g, a)[6])) })) };
    },
    /* A point in metres to its place on the page; the view's name as printed. */
    projectPoint(p) { if (!renderer) return null; const s = renderer.project(p), r = canvas.getBoundingClientRect(); return s ? { x: s.x + r.left, y: s.y + r.top } : null; },
    get viewName() { return viewName(); },
    screenPoint(id) {
      if (!renderer) return null;
      if (staticDirty) rebuildStatic();
      const p = [...staticPicks, ...lightPicks].find(item => item.id === id); if (!p) return null;
      const s = renderer.project(M.transformPoint(p.m, [0, 0, 0])), r = canvas.getBoundingClientRect();
      return s ? { x: s.x + r.left, y: s.y + r.top } : null;
    }
  });
})(window);
