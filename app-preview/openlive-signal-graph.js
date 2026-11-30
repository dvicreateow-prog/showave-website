/* SHOWAVE Signal Graph (signal-graph-2026-11-15)
   -----------------------------------------------------------------------------------------------------------------
   A node view of the Show's signal flow: Sources -> Layers -> Groups -> Mix -> Show -> Outputs -> Destinations.
   It is an optional panel type ('signal-graph') in the Show's area manager: open it from View > Panels or from any
   panel's type menu. It is never part of a default layout.

   It reads public state only and changes nothing by itself:
     - ArenaEngine.renderStack() for the real mixing order (visibility, opacity, blend, crossfader bus, mask),
       ArenaEngine.layers()/selection/subscribe() for the tree and the current selection;
     - the canvases SHOWAVE already paints for live pixels (each Layer's strip thumbnail, the Show Monitor, and
       SHOWAVE Map's screen frames when Map is open), so the graph never decodes or renders media itself;
     - OpenLivePerformance.snapshot() for measured decoder figures (resolution, presented fps, dropped frames);
       generators have no measurement, so they show none instead of an invented cost;
     - OpenLiveStream / OpenLiveStreamUI for the Show's stream and recording state.
   Clicking a node uses the control a person would click (the Layer name, the Clip name, the Show tab).

   Hardware first: one requestAnimationFrame loop per open graph; thumbnails at 8 fps, flowing wires at 15 fps,
   nothing while the panel is hidden, scrolled out of view or the window is in the background; wires stand still
   under prefers-reduced-motion. Family colours appear only on thin strips, ports and wires, never as fills, so
   they cannot be confused with the Programme (red) and Preview (green) tally colours. */
(function installSignalGraph(global) {
  'use strict';
  if (global.OpenLiveSignalGraph) return;

  const TYPE = 'signal-graph', TITLE = 'Signal Graph', SVGNS = 'http://www.w3.org/2000/svg';
  const THUMB_MS = 125, DASH_MS = 66, POLL_MS = 500, GAP_X = 84, ROW_GAP = 18, HEAD_Y = 40;
  /* Sources and Map screens are horizontal cards (picture beside the facts) so a row stays ~100 px and a normal Show
     fits near 100 % zoom; the Show keeps a large picture as the centre of the graph. */
  const SIZE = {
    source: { w: 264, h: 80 }, layer: { w: 200, h: 80 }, group: { w: 200, h: 80 }, mix: { w: 184, h: 80 },
    show: { w: 276, h: 226 }, map: { w: 264, h: 80 }, mapdmx: { w: 228, h: 72 }, mapclosed: { w: 228, h: 80 }, stream: { w: 200, h: 72 },
    record: { w: 200, h: 64 }, dest: { w: 192, h: 64 }
  };
  const ROW_CARD = { source: true, map: true };
  const CARD_THUMB = { w: 112, h: 63 };
  const COLUMNS = [['sources', 'Sources'], ['layers', 'Layers'], ['groups', 'Groups'], ['mix', 'Mix'], ['show', 'Show'],
    ['outputs', 'Outputs'], ['destinations', 'Destinations']];
  const FAMILY_LABEL = {
    video: 'Video', image: 'Image', presentation: 'Presentation', live: 'Live input', generator: 'Generator',
    sign: 'Sign', audio: 'Audio', lighting: 'Lighting', empty: 'No clip', mix: 'Mix', output: 'Output'
  };
  /* 16 x 16 stroke icons drawn for this view (currentColor). */
  const ICON = {
    video: 'M2 4h12v8H2z M7 6.4v3.2l2.6-1.6z',
    image: 'M2 3h12v10H2z M3.5 11.5l3.2-3.2 2.1 2.1 2-2 2.7 2.7 M10.5 6.2h.01',
    presentation: 'M2 3h12v8H2z M8 11v2.5 M5.5 13.5h5 M4.5 8.5l2-2 1.8 1.4 2.7-2.9',
    live: 'M2 5h8.5v6H2z M10.5 7.3L14 5.5v5l-3.5-1.8',
    generator: 'M1.5 8c1.6-4.3 3.4-4.3 5 0s3.4 4.3 5 0 M12.5 3.5l1 1 M13.5 3.5l-1 1',
    sign: 'M3 13l.9-2.9 7.3-7.3 2 2-7.3 7.3z M9.7 4.3l2 2 M2.5 14.5h11',
    audio: 'M2 7v2 M4.8 5v6 M7.6 2.8v10.4 M10.4 5v6 M13.2 7v2',
    lighting: 'M8 2.2a3.8 3.8 0 0 1 2.4 6.7V11H5.6V8.9A3.8 3.8 0 0 1 8 2.2z M6 13.2h4',
    empty: 'M3 3h10v10H3z M3 3l10 10',
    layer: 'M8 2.3l5.8 2.9L8 8.1 2.2 5.2z M2.2 8l5.8 2.9L13.8 8 M2.2 10.8L8 13.7l5.8-2.9',
    group: 'M2 2.5h5v5H2z M9 2.5h5v5H9z M2 9.5h12v4H2z',
    mix: 'M2 5.5h12 M2 10.5h12 M5.5 3.5v4 M10.5 8.5v4',
    show: 'M2 3h12v8.4H2z M6 14h4 M8 11.4V14',
    map: 'M2 3h12v10H2z M6 3v10 M10 3v10 M2 8h12',
    stream: 'M8 8.2h.01 M5.4 5.6a3.7 3.7 0 0 0 0 5.2 M10.6 5.6a3.7 3.7 0 0 1 0 5.2 M3.3 3.5a6.6 6.6 0 0 0 0 9.4 M12.7 3.5a6.6 6.6 0 0 1 0 9.4',
    record: 'M8 3.5a4.5 4.5 0 1 0 .01 0z',
    dest: 'M2 8h8.5 M8 5l3 3-3 3 M13.5 3v10'
  };
  const PORTS = { source: [0, 1], layer: [1, 1], group: [1, 1], mix: [1, 1], show: [1, 1], map: [1, 0], mapdmx: [1, 0], mapclosed: [1, 0], stream: [1, 1], record: [1, 0], dest: [1, 0] };

  const safe = (fn, fallback) => { try { const value = fn(); return value === undefined ? fallback : value; } catch (_) { return fallback; } };
  const uids = new WeakMap(); let uidSeq = 0;
  const uidOf = object => { if (!object || typeof object !== 'object') return 'x'; let id = uids.get(object); if (!id) { id = 'n' + (++uidSeq); uids.set(object, id); } return id; };
  const pct = value => Math.round(Math.max(0, Math.min(1, Number(value) || 0)) * 100) + '%';

  /* ------------------------------------------------------------------------------------------------- model */
  function familyOf(EN, clip) {
    if (!clip) return 'empty';
    if (safe(() => EN.clipContentDomain(clip), '') === 'lighting') return 'lighting';
    if (clip.live || clip.unavailableLive) return 'live';
    if (clip.source) {
      const name = String(clip.source.name || '');
      if (/sign/i.test(name) && safe(() => global.OpenLiveShowSources.is(clip), false)) return 'sign';
      return 'generator';
    }
    const media = clip.media || {};
    if (media.presentation) return 'presentation';
    const kind = String(media.mediaKind || media.kind || media.type || '').toLowerCase();
    if (kind.includes('audio')) return 'audio';
    if (kind.includes('image') || kind.includes('still')) return 'image';
    return 'video';
  }
  /* The Show's own measured rate, as the status bar prints it ("FPS <b data-s="fps">29.6</b>"). */
  function statusFps(doc) {
    const node = doc.querySelector('#status [data-s="fps"]');
    const text = node ? node.textContent.trim() : '';
    return /^\d+(\.\d+)?$/.test(text) ? text + ' fps' : '';
  }
  function mapOutput(doc) {
    const frames = [doc.getElementById('advancedOutputFrame'),
      safe(() => global.OpenLiveWorkspaceHost.getFrame('map'), null), safe(() => global.OpenLiveWorkspaceHost.getFrame('advanced-output'), null)];
    for (const frame of frames) {
      const out = safe(() => frame && frame.contentWindow && frame.contentWindow.__openliveOutput, null);
      if (out && typeof out.screens === 'function') return out;
    }
    return null;
  }
  function screenKey(screen, index) {
    if (screen == null) return 'i' + index;
    if (typeof screen !== 'object') return String(screen);
    return String(screen.id != null ? screen.id : screen.uniqueId != null ? screen.uniqueId : screen.name != null ? screen.name : 'i' + index);
  }
  function readModel() {
    const EN = global.ArenaEngine, doc = global.document;
    if (!EN || typeof EN.renderStack !== 'function' || typeof EN.layers !== 'function') return null;
    const val = param => safe(() => EN.val(param), null);
    const stack = safe(() => EN.renderStack(), null);
    if (!stack) return null;
    const entryOf = new Map(), groups = [];
    const visit = entry => {
      if (!entry) return;
      if (entry.kind === 'crossfade') { (entry.A || []).forEach(visit); (entry.B || []).forEach(visit); return; }
      if (entry.kind === 'group') {
        entryOf.set(entry.node, entry); groups.push(entry);
        (entry.children || []).forEach(child => entryOf.set(child.node, Object.assign({ parent: entry }, child)));
        return;
      }
      entryOf.set(entry.node, entry);
    };
    (stack.order || []).forEach(visit);
    const decoders = safe(() => global.OpenLivePerformance.snapshot().live.decoders, []) || [];
    const decoderOf = new Map(decoders.map(row => [String(row.layer), row]));
    const selection = safe(() => EN.selection, {}) || {};
    const layers = (safe(() => EN.layers(), []) || []).slice().reverse();          // top Layer first, as in the strip
    const nodes = [], edges = [], rows = [];
    const add = node => { nodes.push(node); return node; };
    const compBypassed = !!stack.bypassed;

    layers.forEach((L, row) => {
      const entry = entryOf.get(L) || {};
      const playing = L.playing, clip = playing && playing.clip;
      const family = clip ? familyOf(EN, clip) : 'empty';
      const visible = entry.visible !== false;
      const opacity = Number.isFinite(entry.opacity) ? entry.opacity : safe(() => EN.layerOpacity(L), 0);
      const flowing = !!clip && visible && opacity > 0 && !compBypassed;
      let source = null;
      if (clip) {
        const decoder = decoderOf.get(String(L.index));
        const name = String(val(clip.name) || (clip.source && clip.source.name) || 'Clip');
        const paused = String(val(clip.transport && clip.transport.direction) || '') === 'Paused';
        const facts = [];
        if (decoder) {
          if (decoder.width && decoder.height) facts.push(decoder.width + '×' + decoder.height);
          if (Number.isFinite(decoder.presentedFps)) facts.push(decoder.presentedFps.toFixed(1) + ' fps');
          if (Number.isFinite(decoder.droppedFrames)) facts.push(decoder.droppedFrames + ' dropped');
        }
        const state = decoder && decoder.state ? decoder.state : paused ? 'paused' : 'playing';
        source = add({
          id: 'src:' + uidOf(clip), col: 'sources', kind: 'source', row, family, title: name, kicker: FAMILY_LABEL[family],
          state, meta: facts.join(' · '), measured: !!decoder, progress: Number(playing.position) || 0,
          transition: Number(playing.transitionT) < 1 ? Number(playing.transitionT) : null,
          thumb: { kind: 'layer', index: L.index }, selected: selection.clip === clip, active: flowing, dim: !visible,
          act: { kind: 'clip', deck: clip.deck, layer: clip.layer, column: clip.column, layerIndex: L.index }
        });
      }
      const chips = [];
      if (val(L.bypassed)) chips.push(['B', 'Bypassed', 'warn']);
      if (val(L.solo)) chips.push(['S', 'Solo', 'solo']);
      if (safe(() => val(L.audio.muted), false)) chips.push(['M', 'Audio muted', 'mute']);
      const fx = safe(() => (L.video.effects || []).length, 0) + safe(() => (clip ? (clip.video.effects || []).length : 0), 0);
      if (fx) chips.push([fx + ' FX', fx === 1 ? 'One effect' : fx + ' effects', 'fx']);
      if (entry.bus === 'A' || entry.bus === 'B') chips.push([entry.bus, 'Crossfader bus ' + entry.bus, 'bus']);
      if (entry.mask) chips.push(['Mask', 'Mask ' + entry.mask.mode, 'mask']);
      const layerNode = add({
        id: 'lay:' + uidOf(L), col: 'layers', kind: 'layer', row, family, title: String(safe(() => EN.displayName(L), 'Layer')),
        kicker: clip ? 'Layer' : 'Layer · empty', meta: (entry.blend || 'Alpha') + ' · ' + pct(opacity), level: opacity,
        chips, dim: !visible, selected: selection.layer === L, active: flowing, act: { kind: 'layer', index: L.index }
      });
      if (source) edges.push({ from: source.id, to: layerNode.id, family, active: flowing });
      rows.push({ L, entry, node: layerNode, family, active: flowing });
    });

    const showActive = rows.some(row => row.active) && !compBypassed;
    const groupNodeOf = new Map();
    groups.forEach(group => {
      const members = rows.filter(row => row.entry.parent === group);
      const chips = [];
      if (val(group.node.bypassed)) chips.push(['B', 'Bypassed', 'warn']);
      if (val(group.node.solo)) chips.push(['S', 'Solo', 'solo']);
      if (group.bus === 'A' || group.bus === 'B') chips.push([group.bus, 'Crossfader bus ' + group.bus, 'bus']);
      const active = members.some(row => row.active) && group.visible !== false;
      const node = add({
        id: 'grp:' + uidOf(group.node), col: 'groups', kind: 'group', family: 'mix', title: String(group.name || 'Group'),
        kicker: 'Group · ' + members.length + (members.length === 1 ? ' layer' : ' layers'),
        meta: (group.blend || 'Alpha') + ' · ' + pct(group.opacity), level: group.opacity, chips,
        dim: group.visible === false, selected: selection.group === group.node, active, members: members.map(row => row.node.id), act: null
      });
      members.forEach(row => edges.push({ from: row.node.id, to: node.id, family: row.family, active: row.active && group.visible !== false }));
      groupNodeOf.set(group, node);
    });

    /* The engine puts side A at 0 and side B at 1 (crossfaderTarget): A passes while the crossfader is below 1, B while
       it is above 0, so a bus at the far end of the fader draws a still wire. */
    let mix = null, phase = 0;
    if (stack.mix) {
      phase = Math.max(0, Math.min(1, Number(stack.mix.phase) || 0));
      const position = phase <= 0 ? 'Full A' : phase >= 1 ? 'Full B' : 'A ' + pct(1 - phase) + ' · B ' + pct(phase);
      mix = add({ id: 'mix', col: 'mix', kind: 'mix', family: 'mix', title: 'Crossfader', kicker: 'Mix · ' + (stack.mix.blend || 'Alpha'),
        meta: position, level: phase, active: false, act: null, inputs: [] });
    }
    const passes = bus => bus === 'A' ? phase < 1 : bus === 'B' ? phase > 0 : true;
    const comp = safe(() => EN.comp(), null);
    const size = stack.size && stack.size.w ? stack.size.w + '×' + stack.size.h : '';
    const show = add({
      id: 'show', col: 'show', kind: 'show', family: 'mix', title: String(val(comp && comp.name) || 'Show'), kicker: 'Show',
      meta: [size, statusFps(doc), 'Master ' + pct(stack.master)].filter(Boolean).join(' · '), level: stack.master,
      thumb: { kind: 'comp' }, dim: compBypassed, active: showActive, chips: compBypassed ? [['B', 'Show bypassed', 'warn']] : [],
      act: { kind: 'show' }
    });
    const toMix = (fromId, family, active, bus) => {
      if (mix && (bus === 'A' || bus === 'B')) {
        const through = active && passes(bus);
        edges.push({ from: fromId, to: 'mix', family, active: through, bus }); mix.inputs.push(fromId); if (through) mix.active = true;
      }
      else edges.push({ from: fromId, to: 'show', family, active });
    };
    rows.filter(row => !row.entry.parent).forEach(row => toMix(row.node.id, row.family, row.active && !compBypassed, row.entry.bus));
    groupNodeOf.forEach((node, group) => toMix(node.id, 'mix', node.active && !compBypassed, group.bus));
    if (mix) edges.push({ from: 'mix', to: 'show', family: 'mix', active: mix.active && !compBypassed });

    const ao = mapOutput(doc);
    if (ao) {
      const screens = safe(() => ao.screens(), []) || [];
      /* A Map screen renders a picture only while something consumes it (a projector, a stream, NDI): the graph
         shows that picture when it exists and never retains a screen itself, so it adds no render load to the show.
         DMX outputs carry no picture. */
      screens.forEach((screen, index) => {
        const key = screenKey(screen, index), object = screen && typeof screen === 'object' ? screen : {};
        const enabled = object.enabled !== false && object.disabled !== true;
        const dmx = /dmx/i.test(String(object.type || '')), capturable = object.capturable !== false && !dmx;
        const picture = capturable && !!safe(() => ao.frame(key), null);
        const facts = [];
        if (object.width && object.height) facts.push(object.width + '×' + object.height);
        if (!enabled) facts.push('Disabled');
        else if (capturable && !picture) facts.push('Picture appears while this screen is output');
        const node = add({ id: 'map:' + key, col: 'outputs', kind: capturable ? 'map' : 'mapdmx', family: dmx ? 'lighting' : 'output',
          title: String(object.name || ('Screen ' + (index + 1))), kicker: dmx ? 'Map DMX output' : 'Map screen', meta: facts.join(' · '),
          /* Flowing only while the screen really renders (it has a picture); a DMX output has no evidence here. */
          thumb: capturable ? { kind: 'map', key } : null, active: showActive && enabled && picture, dim: !enabled, act: null });
        edges.push({ from: 'show', to: node.id, family: 'output', active: node.active });
      });
      if (!screens.length) {
        add({ id: 'map:none', col: 'outputs', kind: 'mapclosed', family: 'output', title: 'SHOWAVE Map', kicker: 'Outputs', meta: 'No screens set up', dim: true, active: false, act: null });
        edges.push({ from: 'show', to: 'map:none', family: 'output', active: false });
      }
    } else {
      add({ id: 'map:closed', col: 'outputs', kind: 'mapclosed', family: 'output', title: 'SHOWAVE Map', kicker: 'Outputs',
        meta: 'Not open · its screens appear here once Map is open', dim: true, active: false, act: null });
      edges.push({ from: 'show', to: 'map:closed', family: 'output', active: false });
    }
    const streaming = safe(() => global.OpenLiveStream.streaming.getState(), null);
    const recording = safe(() => !!global.OpenLiveStreamUI.isRecording(), false);
    const streamPhase = streaming ? streaming.phase : 'unavailable';
    const stream = add({
      id: 'stream', col: 'outputs', kind: 'stream', family: 'output', title: 'Stream', kicker: 'Show stream', state: streamPhase,
      meta: !streaming ? 'Unavailable' : streaming.onAir ? 'On air · ' + streaming.sources.join(' · ')
        : streaming.connecting ? 'Connecting' : streaming.uncertain ? 'State unconfirmed' : 'Off',
      onAir: !!(streaming && streaming.onAir), warn: !!(streaming && streaming.uncertain),
      active: !!(streaming && (streaming.onAir || streaming.connecting)) && showActive, dim: !streaming || streamPhase === 'off', act: null
    });
    edges.push({ from: 'show', to: 'stream', family: 'output', active: stream.active, tally: stream.onAir });
    const record = add({ id: 'record', col: 'outputs', kind: 'record', family: 'output', title: 'Recording', kicker: 'Show recording',
      meta: recording ? 'Recording' : 'Off', recording, active: recording, dim: !recording, act: null });
    edges.push({ from: 'show', to: 'record', family: 'output', active: recording, tally: recording });
    if (streaming && (streaming.onAir || streaming.connecting)) {
      const routes = streaming.sources.length ? streaming.sources : ['Connecting'];
      routes.forEach(route => {
        const count = route === 'WHIP' ? streaming.whipSessions : route === 'RTMP' ? streaming.relaySessions : route === 'OBS' ? streaming.obsConnections : 0;
        const title = route === 'RTMP' ? 'RTMP destinations' : route === 'WHIP' ? 'WHIP' : route === 'OBS' ? 'OBS' : 'Connecting';
        const node = add({ id: 'dst:' + route, col: 'destinations', kind: 'dest', family: 'output', title, kicker: 'Destination',
          meta: count ? count + (count === 1 ? ' session' : ' sessions') : '', onAir: !!streaming.onAir, active: true, act: null });
        edges.push({ from: 'stream', to: node.id, family: 'output', active: true, tally: !!streaming.onAir });
      });
    }
    const playingCount = rows.filter(row => row.L.playing).length;
    const summary = [rows.length + (rows.length === 1 ? ' layer' : ' layers'), playingCount + ' playing',
      size ? 'Show ' + size : '', ao ? 'Map open' : 'Map not open',
      'Stream ' + (streaming ? (streaming.onAir ? 'on air' : streaming.connecting ? 'connecting' : streaming.uncertain ? 'unconfirmed' : 'off') : 'unavailable'),
      'Recording ' + (recording ? 'on' : 'off')].filter(Boolean).join(' · ');
    return { nodes, edges, rowCount: rows.length, summary, map: ao };
  }
  function signature(model) {
    return model.nodes.map(node => node.id + '@' + node.col + ':' + (node.row == null ? '' : node.row)).join('|') + '#' +
      model.edges.map(edge => edge.from + '>' + edge.to).join('|');
  }

  /* ------------------------------------------------------------------------------------------------ layout */
  function layout(model) {
    const used = COLUMNS.filter(([key]) => model.nodes.some(node => node.col === key));
    const rowH = SIZE.source.h + ROW_GAP, rowCount = Math.max(1, model.rowCount);
    const columns = {}; let x = 0;
    used.forEach(([key, label]) => {
      const width = Math.max(...model.nodes.filter(node => node.col === key).map(node => SIZE[node.kind].w));
      columns[key] = { x, w: width, label, count: model.nodes.filter(node => node.col === key).length };
      x += width + GAP_X;
    });
    const byId = new Map(model.nodes.map(node => [node.id, node]));
    model.nodes.forEach(node => { const s = SIZE[node.kind]; node.w = s.w; node.h = s.h; node.x = columns[node.col].x + (columns[node.col].w - s.w) / 2; });
    const totalH = rowCount * rowH - ROW_GAP;
    model.nodes.forEach(node => { if (node.row != null) node.y = node.row * rowH + (rowH - ROW_GAP - node.h) / 2; });
    const centreOf = ids => { const ys = ids.map(id => byId.get(id)).filter(Boolean).map(node => node.y + node.h / 2); return ys.length ? (Math.min(...ys) + Math.max(...ys)) / 2 : totalH / 2; };
    model.nodes.filter(node => node.kind === 'group').forEach(node => { node.y = centreOf(node.members) - node.h / 2; });
    const mix = byId.get('mix'); if (mix) mix.y = centreOf(mix.inputs) - mix.h / 2;
    const show = byId.get('show'); show.y = totalH / 2 - show.h / 2;
    const stackAround = (key, centre) => {
      const list = model.nodes.filter(node => node.col === key);
      const height = list.reduce((sum, node) => sum + node.h, 0) + ROW_GAP * Math.max(0, list.length - 1);
      let y = centre - height / 2;
      list.forEach(node => { node.y = y; y += node.h + ROW_GAP; });
    };
    stackAround('outputs', show.y + show.h / 2);
    const stream = byId.get('stream'); if (stream && columns.destinations) stackAround('destinations', stream.y + stream.h / 2);
    let minY = 0, maxY = totalH, maxX = x - GAP_X;
    model.nodes.forEach(node => { minY = Math.min(minY, node.y); maxY = Math.max(maxY, node.y + node.h); });
    model.columns = columns; model.byId = byId;
    model.bounds = { x: -24, y: minY - HEAD_Y - 16, w: maxX + 48, h: maxY - minY + HEAD_Y + 40 };
  }
  function wirePath(from, to) {
    const x1 = from.x + from.w, y1 = from.y + from.h / 2, x2 = to.x, y2 = to.y + to.h / 2;
    const d = Math.max(40, (x2 - x1) * 0.5);
    return 'M' + x1.toFixed(1) + ' ' + y1.toFixed(1) + 'C' + (x1 + d).toFixed(1) + ' ' + y1.toFixed(1) + ' ' +
      (x2 - d).toFixed(1) + ' ' + y2.toFixed(1) + ' ' + x2.toFixed(1) + ' ' + y2.toFixed(1);
  }

  /* ------------------------------------------------------------------------------------------------- view */
  function icon(doc, name) {
    const svg = doc.createElementNS(SVGNS, 'svg');
    svg.setAttribute('viewBox', '0 0 16 16'); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('class', 'sg-icon');
    const path = doc.createElementNS(SVGNS, 'path'); path.setAttribute('d', ICON[name] || ICON.empty);
    svg.append(path); return svg;
  }
  function el(doc, tag, className, text) {
    const node = doc.createElement(tag); if (className) node.className = className;
    if (text != null) node.textContent = text; return node;
  }
  function setText(node, text) { if (node && node.textContent !== text) node.textContent = text; }
  function drawContain(ctx, source, width, height) {
    const sw = source && (source.videoWidth || source.naturalWidth || source.width), sh = source && (source.videoHeight || source.naturalHeight || source.height);
    if (!sw || !sh) return false;
    const scale = Math.min(width / sw, height / sh), dw = sw * scale, dh = sh * scale;
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, width, height);
    ctx.drawImage(source, (width - dw) / 2, (height - dh) / 2, dw, dh);
    return true;
  }

  function build(host) {
    const doc = host.ownerDocument, win = doc.defaultView || global, main = global.document;
    const root = el(doc, 'div', 'sg'); root.tabIndex = 0;
    root.setAttribute('role', 'region'); root.setAttribute('aria-label', 'Signal Graph: the Show\'s signal flow');
    root.setAttribute('aria-roledescription', 'node graph');
    const canvasLayer = el(doc, 'div', 'sg-canvas');
    const world = el(doc, 'div', 'sg-world');
    const wires = doc.createElementNS(SVGNS, 'svg'); wires.setAttribute('class', 'sg-wires'); wires.setAttribute('aria-hidden', 'true');
    const wireGroup = doc.createElementNS(SVGNS, 'g'); wires.append(wireGroup);
    const heads = el(doc, 'div', 'sg-heads'); heads.setAttribute('aria-hidden', 'true');
    const nodeLayer = el(doc, 'div', 'sg-nodes');
    world.append(wires, heads, nodeLayer); canvasLayer.append(world);

    const toolbar = el(doc, 'div', 'sg-toolbar'); toolbar.setAttribute('role', 'toolbar'); toolbar.setAttribute('aria-label', 'Signal Graph view');
    const tool = (label, title, onClick, extra) => {
      const button = el(doc, 'button', 'sg-tool' + (extra ? ' ' + extra : ''), label); button.type = 'button';
      button.title = title; button.setAttribute('aria-label', title); button.addEventListener('click', onClick); toolbar.append(button); return button;
    };
    const fitButton = tool('Fit', 'Fit the whole graph (F)', () => fit(true));
    tool('−', 'Zoom out (-)', () => zoomBy(1 / 1.2));
    const zoomReadout = el(doc, 'span', 'sg-zoom', '100%'); zoomReadout.setAttribute('aria-live', 'off'); toolbar.append(zoomReadout);
    tool('+', 'Zoom in (+)', () => zoomBy(1.2));
    const thumbsButton = tool('Thumbnails', 'Live thumbnails on or off', () => {
      thumbsOn = !thumbsOn; thumbsButton.setAttribute('aria-pressed', String(thumbsOn)); root.classList.toggle('sg-no-thumbs', !thumbsOn); kick();
    }, 'sg-tool-toggle');
    thumbsButton.setAttribute('aria-pressed', 'true');
    const legendButton = tool('Legend', 'Show what the colours mean', () => {
      legend.hidden = !legend.hidden; legendButton.setAttribute('aria-pressed', String(!legend.hidden));
    }, 'sg-tool-toggle');
    legendButton.setAttribute('aria-pressed', 'false');

    const legend = el(doc, 'div', 'sg-legend'); legend.hidden = true;
    legend.append(el(doc, 'div', 'sg-legend-title', 'Signal families'));
    ['video', 'image', 'live', 'generator', 'sign', 'audio', 'lighting', 'output'].forEach(family => {
      const row = el(doc, 'div', 'sg-legend-row'); row.dataset.family = family;
      row.append(el(doc, 'i', 'sg-swatch'), el(doc, 'span', '', FAMILY_LABEL[family])); legend.append(row);
    });
    const tallyRow = el(doc, 'div', 'sg-legend-row sg-legend-tally'); tallyRow.append(el(doc, 'i', 'sg-swatch'), el(doc, 'span', '', 'On air or recording'));
    legend.append(tallyRow, el(doc, 'div', 'sg-legend-note', 'Moving dashes: signal is flowing. Thin and still: nothing passes.'));

    const minimap = el(doc, 'canvas', 'sg-minimap'); minimap.width = 336; minimap.height = 208; minimap.setAttribute('aria-hidden', 'true');
    const status = el(doc, 'div', 'sg-status'); status.setAttribute('role', 'status');
    const empty = el(doc, 'div', 'sg-empty'); empty.hidden = true;
    root.append(canvasLayer, toolbar, legend, minimap, status, empty);
    host.append(root);

    let model = null, sig = '', view = { x: 0, y: 0, z: 1 }, userMoved = false, alive = true, thumbsOn = true;
    let raf = 0, lastThumb = 0, lastDash = 0, dash = 0, intersecting = true, pollTimer = 0, refreshTimer = 0, unsubscribe = null;
    const records = new Map(), wireEls = new Map(), headEls = new Map();
    const reduceMotion = safe(() => win.matchMedia('(prefers-reduced-motion: reduce)'), null);

    function apply() {
      world.style.transform = 'translate(' + view.x.toFixed(1) + 'px,' + view.y.toFixed(1) + 'px) scale(' + view.z.toFixed(3) + ')';
      const grid = 24 * view.z;
      canvasLayer.style.backgroundSize = grid.toFixed(2) + 'px ' + grid.toFixed(2) + 'px';
      canvasLayer.style.backgroundPosition = view.x.toFixed(1) + 'px ' + view.y.toFixed(1) + 'px';
      setText(zoomReadout, Math.round(view.z * 100) + '%');
      root.classList.toggle('sg-far', view.z < 0.55);
      /* The minimap appears only while part of the graph is out of view: then it is the way back, otherwise it
         would only cover nodes. */
      if (model && model.bounds) {
        const b = model.bounds, W = root.clientWidth, H = root.clientHeight;
        const left = view.x + b.x * view.z, top = view.y + b.y * view.z, right = left + b.w * view.z, bottom = top + b.h * view.z;
        minimap.hidden = left >= -2 && top >= -2 && right <= W + 2 && bottom <= H + 2;
      }
      drawMinimap();
    }
    function fit(byUser) {
      if (!model || !model.bounds) return;
      const width = root.clientWidth, height = root.clientHeight; if (!width || !height) return;
      const b = model.bounds, pad = 28, top = 40;
      const z = Math.max(0.2, Math.min(1.25, (width - pad * 2) / b.w, (height - pad - top - 30) / b.h));
      view.z = z; view.x = (width - b.w * z) / 2 - b.x * z; view.y = top + (height - top - 30 - b.h * z) / 2 - b.y * z;
      if (byUser) userMoved = false;
      apply();
    }
    function zoomAt(factor, cx, cy) {
      const z = Math.max(0.2, Math.min(2.5, view.z * factor)); if (z === view.z) return;
      view.x = cx - (cx - view.x) * (z / view.z); view.y = cy - (cy - view.y) * (z / view.z); view.z = z;
      userMoved = true; apply();
    }
    function zoomBy(factor) { zoomAt(factor, root.clientWidth / 2, root.clientHeight / 2); }

    function makeRecord(node) {
      const button = el(doc, 'button', 'sg-node'); button.type = 'button'; button.dataset.kind = node.kind;
      if (ROW_CARD[node.kind]) button.classList.add('sg-node-card');
      const body = el(doc, 'span', 'sg-node-body');
      const head = el(doc, 'span', 'sg-node-head');
      const iconWrap = el(doc, 'span', 'sg-node-icon');
      const title = el(doc, 'span', 'sg-node-title'), kicker = el(doc, 'span', 'sg-node-kicker');
      const titles = el(doc, 'span', 'sg-node-titles'); titles.append(title, kicker);
      head.append(iconWrap, titles);
      const chips = el(doc, 'span', 'sg-chips');
      head.append(chips);
      body.append(head);
      const record = { button, iconWrap, title, kicker, chips, iconName: '', chipKey: '' };
      if (node.thumb) {
        const well = el(doc, 'span', 'sg-thumb');
        const cssW = ROW_CARD[node.kind] ? CARD_THUMB.w : SIZE[node.kind].w - 18;
        const canvas = el(doc, 'canvas'); canvas.width = cssW * 2; canvas.height = Math.round(cssW * 9 / 16) * 2;
        const progress = el(doc, 'span', 'sg-progress'); const bar = el(doc, 'i'); progress.append(bar);
        const badge = el(doc, 'span', 'sg-thumb-badge');
        well.append(canvas, progress, badge);
        button.append(well);
        Object.assign(record, { canvas, ctx: canvas.getContext('2d', { alpha: false }), bar, badge, drawn: false });
      }
      button.append(body);
      const meta = el(doc, 'span', 'sg-node-meta'); const level = el(doc, 'span', 'sg-level'); const levelBar = el(doc, 'i'); level.append(levelBar);
      body.append(meta, level);
      const ports = PORTS[node.kind] || [1, 1];
      if (ports[0]) button.append(el(doc, 'span', 'sg-port sg-port-in'));
      if (ports[1]) button.append(el(doc, 'span', 'sg-port sg-port-out'));
      Object.assign(record, { meta, level, levelBar });
      button.addEventListener('click', () => activate(record.node));
      button.addEventListener('pointerdown', event => event.stopPropagation());
      nodeLayer.append(button);
      return record;
    }
    function updateRecord(record, node) {
      record.node = node;
      const b = record.button;
      b.dataset.family = node.family; b.dataset.state = node.state || '';
      b.classList.toggle('is-dim', !!node.dim); b.classList.toggle('is-selected', !!node.selected);
      b.classList.toggle('is-active', !!node.active); b.classList.toggle('is-onair', !!node.onAir);
      b.classList.toggle('is-recording', !!node.recording); b.classList.toggle('is-warn', !!node.warn);
      b.classList.toggle('is-actionable', !!node.act);
      const iconName = node.kind === 'source' ? node.family : node.kind === 'mapclosed' ? 'map' : node.kind === 'mapdmx' ? 'lighting' : node.kind;
      if (record.iconName !== iconName) { record.iconWrap.replaceChildren(icon(doc, iconName)); record.iconName = iconName; }
      setText(record.title, node.title); setText(record.kicker, node.kicker || '');
      setText(record.meta, node.meta || '');
      const chipKey = (node.chips || []).map(chip => chip.join(':')).join('|') + (node.onAir ? '|air' : '') + (node.recording ? '|rec' : '');
      if (chipKey !== record.chipKey) {
        record.chipKey = chipKey; record.chips.replaceChildren();
        (node.chips || []).forEach(([text, title, tone]) => { const chip = el(doc, 'span', 'sg-chip', text); chip.dataset.tone = tone; chip.title = title; record.chips.append(chip); });
        if (node.onAir) { const chip = el(doc, 'span', 'sg-chip sg-chip-air', 'ON AIR'); record.chips.append(chip); }
        if (node.recording) { const chip = el(doc, 'span', 'sg-chip sg-chip-air', 'REC'); record.chips.append(chip); }
      }
      const showsLevel = Number.isFinite(node.level);
      record.level.hidden = !showsLevel;
      if (showsLevel) record.levelBar.style.width = (Math.max(0, Math.min(1, node.level)) * 100).toFixed(1) + '%';
      if (record.badge) setText(record.badge, node.transition != null ? 'Transition ' + pct(node.transition) : '');
      const chipsText = (node.chips || []).map(chip => chip[1]).join(', ');
      const actionText = node.act ? (node.act.kind === 'show' ? ' Activate to open the Show properties.' : ' Activate to select it.') : '';
      b.setAttribute('aria-label', [node.kicker, node.title].filter(Boolean).join(': ') + '. ' +
        [node.meta, node.state && node.kind === 'source' ? node.state : '', chipsText, node.onAir ? 'On air' : '', node.dim ? 'Not passing signal' : ''].filter(Boolean).join('. ') + '.' + actionText);
      b.title = [node.title, node.meta].filter(Boolean).join(' · ');
    }
    function relayout() {
      layout(model);
      const live = new Set(model.nodes.map(node => node.id));
      records.forEach((record, id) => { if (!live.has(id)) { record.button.remove(); records.delete(id); } });
      model.nodes.forEach(node => {
        let record = records.get(node.id);
        if (!record) { record = makeRecord(node); records.set(node.id, record); }
        const s = record.button.style;
        s.left = node.x + 'px'; s.top = node.y + 'px'; s.width = node.w + 'px'; s.height = node.h + 'px';
        updateRecord(record, node);
      });
      /* Tab order follows the signal: column by column, top to bottom. */
      model.nodes.slice().sort((a, b) => (a.x - b.x) || (a.y - b.y)).forEach(node => nodeLayer.append(records.get(node.id).button));
      const b = model.bounds;
      wires.setAttribute('viewBox', b.x + ' ' + b.y + ' ' + b.w + ' ' + b.h);
      wires.style.left = b.x + 'px'; wires.style.top = b.y + 'px'; wires.style.width = b.w + 'px'; wires.style.height = b.h + 'px';
      const liveWires = new Set();
      model.edges.forEach(edge => {
        const key = edge.from + '>' + edge.to; liveWires.add(key);
        let path = wireEls.get(key);
        if (!path) { path = doc.createElementNS(SVGNS, 'path'); path.setAttribute('class', 'sg-wire'); wireGroup.append(path); wireEls.set(key, path); }
        const from = model.byId.get(edge.from), to = model.byId.get(edge.to);
        if (from && to) path.setAttribute('d', wirePath(from, to));
      });
      wireEls.forEach((path, key) => { if (!liveWires.has(key)) { path.remove(); wireEls.delete(key); } });
      /* A port is drawn only where a wire attaches. */
      const ins = new Set(model.edges.map(edge => edge.to)), outs = new Set(model.edges.map(edge => edge.from));
      records.forEach((record, id) => { record.button.classList.toggle('has-in', ins.has(id)); record.button.classList.toggle('has-out', outs.has(id)); });
      updateWires();
      const liveHeads = new Set();
      Object.keys(model.columns).forEach(key => {
        liveHeads.add(key);
        let head = headEls.get(key);
        if (!head) { head = el(doc, 'div', 'sg-colhead'); heads.append(head); headEls.set(key, head); }
        const column = model.columns[key];
        head.style.left = column.x + 'px'; head.style.top = (b.y + 8) + 'px'; head.style.width = column.w + 'px';
        setText(head, column.label + (key === 'sources' || key === 'layers' ? ' · ' + column.count : ''));
      });
      headEls.forEach((head, key) => { if (!liveHeads.has(key)) { head.remove(); headEls.delete(key); } });
      if (!userMoved) fit(false); else drawMinimap();
    }
    function updateWires() {
      model.edges.forEach(edge => {
        const path = wireEls.get(edge.from + '>' + edge.to); if (!path) return;
        path.dataset.family = edge.family; path.classList.toggle('is-active', !!edge.active);
        path.classList.toggle('is-tally', !!edge.tally);
      });
    }
    function refresh() {
      if (!alive) return;
      const next = readModel();
      if (!next || !next.nodes.length) {
        model = null; sig = ''; root.classList.add('sg-is-empty'); empty.hidden = false;
        setText(empty, global.ArenaEngine ? 'The Show has no Layers yet.' : 'The Signal Graph appears once the Show engine has started.');
        setText(status, ''); return;
      }
      root.classList.remove('sg-is-empty'); empty.hidden = true;
      const nextSig = signature(next);
      const structural = nextSig !== sig;
      if (!structural && model) {
        next.columns = model.columns; next.byId = new Map(next.nodes.map(node => [node.id, node])); next.bounds = model.bounds;
        next.nodes.forEach(node => { const old = model.byId.get(node.id); if (old) Object.assign(node, { x: old.x, y: old.y, w: old.w, h: old.h }); });
        model = next;
        model.nodes.forEach(node => { const record = records.get(node.id); if (record) updateRecord(record, node); });
        updateWires();
      } else { model = next; sig = nextSig; relayout(); }
      setText(status, model.summary);
      kick();
    }
    function scheduleRefresh() { if (refreshTimer) return; refreshTimer = win.setTimeout(() => { refreshTimer = 0; refresh(); }, 120); }

    function thumbSource(node) {
      const t = node.thumb; if (!t) return null;
      if (t.kind === 'layer') return main.querySelector('#layers .layer[data-layer="' + t.index + '"] .lthumb canvas');
      if (t.kind === 'comp') return main.getElementById('monComp');
      if (t.kind === 'map' && model && model.map) return safe(() => model.map.frame(t.key), null);
      return null;
    }
    function drawThumbs() {
      if (!model) return;
      /* On-screen test from the view transform, not from layout reads: no forced layout eight times a second. */
      const W = root.clientWidth, H = root.clientHeight;
      model.nodes.forEach(node => {
        const record = records.get(node.id); if (!record || !record.ctx) return;
        const sx = view.x + node.x * view.z, sy = view.y + node.y * view.z, sw = node.w * view.z, sh = node.h * view.z;
        if (sx + sw < 0 || sy + sh < 0 || sx > W || sy > H || sw < 48) return;
        const source = thumbSource(node);
        const drawn = source ? safe(() => drawContain(record.ctx, source, record.canvas.width, record.canvas.height), false) : false;
        if (!drawn && record.drawn !== false) { record.ctx.fillStyle = '#000'; record.ctx.fillRect(0, 0, record.canvas.width, record.canvas.height); }
        record.drawn = drawn;
        record.button.classList.toggle('has-picture', drawn);
      });
    }
    function updateProgress() {
      if (!model) return;
      model.nodes.forEach(node => {
        if (node.kind !== 'source') return;
        const record = records.get(node.id); if (!record || !record.bar) return;
        const L = safe(() => global.ArenaEngine.layer(node.act.layerIndex), null);
        const position = L && L.playing ? Number(L.playing.position) || 0 : node.progress;
        record.bar.style.width = (Math.max(0, Math.min(1, position)) * 100).toFixed(1) + '%';
      });
    }
    function visible() { return alive && !doc.hidden && intersecting && root.isConnected && root.clientWidth > 0 && root.clientHeight > 0; }
    function frame(time) {
      raf = 0;
      if (!visible()) return;
      const moving = !(reduceMotion && reduceMotion.matches);
      if (moving && time - lastDash >= DASH_MS) { dash = (dash - 1.5) % 16; wires.style.setProperty('--sg-dash', dash.toFixed(1)); lastDash = time; }
      if (thumbsOn && time - lastThumb >= THUMB_MS) { drawThumbs(); updateProgress(); lastThumb = time; }
      const anyFlow = model && model.edges.some(edge => edge.active);
      if ((moving && anyFlow) || thumbsOn) raf = win.requestAnimationFrame(frame);
    }
    function kick() { if (!raf && visible()) raf = win.requestAnimationFrame(frame); }

    function drawMinimap() {
      const ctx = minimap.getContext('2d'); if (!ctx) return;
      const W = minimap.width, H = minimap.height;
      ctx.clearRect(0, 0, W, H);
      if (!model || !model.bounds) return;
      const style = win.getComputedStyle(root), b = model.bounds;
      const scale = Math.min((W - 16) / b.w, (H - 16) / b.h), ox = (W - b.w * scale) / 2 - b.x * scale, oy = (H - b.h * scale) / 2 - b.y * scale;
      minimap._map = { scale, ox, oy };
      model.nodes.forEach(node => {
        const colour = style.getPropertyValue('--sg-' + (node.kind === 'source' ? node.family : node.kind === 'layer' ? node.family : 'mix')).trim() || '#888';
        ctx.globalAlpha = node.dim ? 0.35 : 0.9; ctx.fillStyle = colour;
        ctx.fillRect(ox + node.x * scale, oy + node.y * scale, Math.max(2, node.w * scale), Math.max(2, node.h * scale));
      });
      ctx.globalAlpha = 1;
      const vw = root.clientWidth, vh = root.clientHeight;
      /* The visible part of the graph, kept inside the minimap so it always reads as a box. */
      const x0 = Math.max(1, (-view.x / view.z) * scale + ox), y0 = Math.max(1, (-view.y / view.z) * scale + oy);
      const x1 = Math.min(W - 1, (-view.x / view.z + vw / view.z) * scale + ox), y1 = Math.min(H - 1, (-view.y / view.z + vh / view.z) * scale + oy);
      ctx.strokeStyle = style.getPropertyValue('--sg-ink-hi').trim() || '#fff'; ctx.lineWidth = 2;
      if (x1 > x0 && y1 > y0) ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
    }
    function minimapTo(event) {
      const m = minimap._map; if (!m) return;
      const r = minimap.getBoundingClientRect();
      const mx = (event.clientX - r.left) * (minimap.width / r.width), my = (event.clientY - r.top) * (minimap.height / r.height);
      const wx = (mx - m.ox) / m.scale, wy = (my - m.oy) / m.scale;
      view.x = root.clientWidth / 2 - wx * view.z; view.y = root.clientHeight / 2 - wy * view.z;
      userMoved = true; apply();
    }

    function activate(node) {
      if (!node || !node.act) return;
      const act = node.act;
      if (act.kind === 'layer') { const target = main.querySelector('#layers .layer[data-layer="' + act.index + '"] .lname'); if (target) target.click(); }
      else if (act.kind === 'clip') {
        const cell = main.querySelector('#gridTable .clip[data-id="d' + act.deck + 'l' + act.layer + 'c' + act.column + '"] .name') ||
          main.querySelector('#gridTable .clip.playing[data-l="' + act.layer + '"][data-c="' + act.column + '"] .name');
        if (cell) cell.click();
        else { const target = main.querySelector('#layers .layer[data-layer="' + act.layerIndex + '"] .lname'); if (target) target.click(); }
      } else if (act.kind === 'show') {
        const tab = [...main.querySelectorAll('#props [role="tab"], #props button')].find(button => button.textContent.trim() === 'Show');
        if (tab) tab.click();
      }
      win.setTimeout(refresh, 60);
    }

    /* pan, zoom, keyboard */
    let pan = null;
    canvasLayer.addEventListener('pointerdown', event => {
      if (event.button !== 0 && event.button !== 1) return;
      pan = { id: event.pointerId, x: event.clientX, y: event.clientY, vx: view.x, vy: view.y };
      canvasLayer.setPointerCapture(event.pointerId); root.classList.add('sg-panning'); event.preventDefault(); root.focus({ preventScroll: true });
    });
    canvasLayer.addEventListener('pointermove', event => {
      if (!pan || pan.id !== event.pointerId) return;
      view.x = pan.vx + event.clientX - pan.x; view.y = pan.vy + event.clientY - pan.y; userMoved = true; apply();
    });
    const endPan = event => { if (pan && pan.id === event.pointerId) { pan = null; root.classList.remove('sg-panning'); } };
    canvasLayer.addEventListener('pointerup', endPan); canvasLayer.addEventListener('pointercancel', endPan);
    canvasLayer.addEventListener('dblclick', event => { if (event.target === canvasLayer || event.target === world) fit(true); });
    root.addEventListener('wheel', event => {
      if (event.target.closest && event.target.closest('.sg-legend')) return;
      event.preventDefault();
      const r = root.getBoundingClientRect();
      zoomAt(Math.exp(-event.deltaY * (event.ctrlKey ? 0.01 : 0.0015)), event.clientX - r.left, event.clientY - r.top);
    }, { passive: false });
    root.addEventListener('keydown', event => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const onRoot = event.target === root;
      if (event.key === '+' || event.key === '=') zoomBy(1.2);
      else if (event.key === '-' || event.key === '_') zoomBy(1 / 1.2);
      else if (event.key === '0') zoomAt(1 / view.z, root.clientWidth / 2, root.clientHeight / 2);
      else if (event.key === 'f' || event.key === 'F') fit(true);
      else if (onRoot && event.key.startsWith('Arrow')) {
        const step = 48; if (event.key === 'ArrowLeft') view.x += step; if (event.key === 'ArrowRight') view.x -= step;
        if (event.key === 'ArrowUp') view.y += step; if (event.key === 'ArrowDown') view.y -= step; userMoved = true; apply();
      } else return;
      event.preventDefault(); event.stopPropagation();
    });
    let mini = null;
    minimap.addEventListener('pointerdown', event => { mini = event.pointerId; minimap.setPointerCapture(event.pointerId); minimapTo(event); event.stopPropagation(); event.preventDefault(); });
    minimap.addEventListener('pointermove', event => { if (mini === event.pointerId) minimapTo(event); });
    minimap.addEventListener('pointerup', () => { mini = null; });

    /* lifecycle */
    const resize = new win.ResizeObserver(() => { if (!userMoved) fit(false); else drawMinimap(); kick(); });
    resize.observe(root);
    const sight = typeof win.IntersectionObserver === 'function'
      ? new win.IntersectionObserver(entries => { intersecting = entries.some(entry => entry.isIntersecting); if (intersecting) { refresh(); kick(); } }) : null;
    if (sight) sight.observe(root);
    const onVisibility = () => { if (!doc.hidden) { refresh(); kick(); } };
    doc.addEventListener('visibilitychange', onVisibility);
    unsubscribe = safe(() => global.ArenaEngine.subscribe(scheduleRefresh), null);
    pollTimer = win.setInterval(() => { if (visible()) refresh(); }, POLL_MS);
    refresh();

    return function dispose() {
      alive = false;
      if (raf) win.cancelAnimationFrame(raf);
      win.clearInterval(pollTimer); if (refreshTimer) win.clearTimeout(refreshTimer);
      if (typeof unsubscribe === 'function') safe(unsubscribe);
      resize.disconnect(); if (sight) sight.disconnect();
      doc.removeEventListener('visibilitychange', onVisibility);
      root.remove();
    };
  }

  /* ---------------------------------------------------------------------------------------------- register */
  let tries = 0;
  function register() {
    const areas = global.OpenLiveAreas, manager = areas && typeof areas.get === 'function' ? areas.get('show') : null;
    if (!manager || !manager.types || typeof manager.types.set !== 'function') { if (tries++ < 240) global.setTimeout(register, 250); return; }
    if (!manager.types.has(TYPE)) manager.types.set(TYPE, { id: TYPE, title: TITLE, build, minWidth: 320, minHeight: 220 });
    /* Headers built before this script ran list the types they knew; add this one to their type menus. Areas made
       later read the type list when their header is built. */
    const scope = manager.root || global.document;
    scope.querySelectorAll('.ol-area-header select').forEach(select => {
      if (select.querySelector('option[value="' + TYPE + '"]')) return;
      const option = select.ownerDocument.createElement('option'); option.value = TYPE; option.textContent = TITLE; select.append(option);
    });
  }
  function open() {
    const manager = safe(() => global.OpenLiveAreas.get('show'), null);
    if (!manager) return null;
    for (const [id, record] of manager.records) if (record.type === TYPE && !record.popup) return id;
    return manager.create(TYPE);
  }
  global.OpenLiveSignalGraph = Object.freeze({ version: 1, type: TYPE, build, open, readModel });
  if (global.document.readyState === 'loading') global.document.addEventListener('DOMContentLoaded', register, { once: true });
  else register();
})(window);
