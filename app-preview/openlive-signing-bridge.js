/* SHOWAVE Sign bridge. Loaded only by SHOWAVE Broadcast (broadcast.html), next to the Sign source.

   A composed Sign scene is a real Broadcast scene. This file is the one door between the two workspaces: the Sign
   workspace (another frame of the same SHOWAVE window) asks, and Broadcast's own Studio does the work with the same
   functions its own editor uses (createScene, Add Source's acquire and insert, the scene item operations, Take).
   There is no second compositor and no second scene store here.

   Rules of this file
   - Every argument is copied with JSON inside this realm before the Studio sees it (the Studio accepts only plain
     objects of its own realm), and every result is plain data. The only live objects handed out are canvases, for a
     drawImage copy (programmeCanvas, frameInfo), and the canvas a caller passes to paintPreview.
   - Nothing here changes Programme except take(), which runs Broadcast's own take driver.
   - A source definition is checked with Broadcast's own rules before the Studio registers it: the Studio saves every
     source through one validator, so one bad label or setting would make every later Broadcast save fail.
   - Limits are refused with a sentence, never cut short: 32 sources in a scene, 16 effects on a source.
   - Nothing here uses requestAnimationFrame: this document is hidden while Sign is in front and paints from the
     Studio's worker ticker.
   - If the Broadcast shell does not offer what this file needs, every call answers
     "Compose controls are unavailable in this SHOWAVE version · Open Broadcast" and nothing is changed.

   Keys: a scene is '<project>|<channel>|<Sign scene id>', a source '<project>|<channel>|<source key>'. The link map
   (key -> Broadcast scene id or source id) lives in SHOWAVE's shared session registry, so it survives a reload of
   either frame and ends with the app session, exactly as Broadcast's own scenes do. */
window.OpenLiveSignBridge = (() => {
  'use strict';
  const UNAVAILABLE = 'Compose controls are unavailable in this SHOWAVE version · Open Broadcast';
  const NOT_READY = 'Broadcast is still starting. Try again in a moment.';
  const LIMIT_SOURCES = 'A scene holds up to 32 sources in Broadcast.';
  const LIMIT_EFFECTS = 'A source holds up to 16 effects in Broadcast.';
  // One link map per Broadcast studio (sign-own-studio-2026-11-22): Sign's own Studio and the Broadcast workspace's studio
  // never share links, though the map is kept in the SHOWAVE window both are in. The Broadcast workspace's name is unchanged.
  const LINKS = 'showave-sign-compose-links-v1' + (() => { try { const c = window.OpenLiveStudioDraftContext; return c && c.independent && c.id && !c.error ? ':' + c.id : ''; } catch (_) { return ''; } })();
  const RASTER = Object.freeze({ w: 1920, h: 1080 });
  const KEY = /^[a-z0-9-]{3,40}\|(?:live|rehearsal)\|[A-Za-z0-9_:.-]{1,80}$/;
  const clone = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
  const plain = value => !!value && typeof value === 'object' && !Array.isArray(value);
  const fail = (message, extra) => Object.assign({ ok: false, message: String(message || 'Broadcast could not do that.') }, extra || {});
  const text = error => (error && error.message) ? error.message : String(error);
  const prefixOf = key => key.slice(0, key.lastIndexOf('|') + 1);

  let shell = null, ST = null, failed = '', acquire = null, resolveReady = null, visible = true, stale = false, lastProgramme = null, lastTaken = null, takeSeen = false;
  const ready = new Promise(resolve => { resolveReady = resolve; });
  const listeners = { programme: new Set(), preview: new Set(), transition: new Set(), changed: new Set() };
  const metas = new Map();            // Broadcast scene id -> {lids, sig, print, external}
  const aliases = new Map();          // a replaced scene's old id -> key, while Programme still holds its snapshot
  const pendingScenes = new Map(), pendingSources = new Map();

  /* ---------------------------------------------------------------- link map */
  function linkStore() {
    // Made in the top window's realm when there is one, so it outlives a reload of this frame.
    const make = () => { try { return window.top.JSON.parse('{"scenes":{},"sources":{}}'); } catch (_) { return { scenes: {}, sources: {} }; } };
    try {
      const policy = window.OpenLiveSessionPolicy;
      if (policy && typeof policy.shared === 'function') {
        const kept = policy.shared(LINKS, make);
        if (plain(kept) && plain(kept.scenes) && plain(kept.sources)) return kept;
      }
    } catch (_) { /* a private map still works for this frame */ }
    return make();
  }
  const links = linkStore();
  const sceneById = id => (id && ST.scenes().find(scene => scene.id === id)) || null;
  function sceneOf(key) {
    const id = links.scenes[key], scene = sceneById(id);
    if (!scene && id) { delete links.scenes[key]; metas.delete(id); }
    return scene;
  }
  function need(key) {
    if (typeof key !== 'string' || !KEY.test(key)) throw Error('This is not a SHOWAVE Sign scene.');
    const scene = sceneOf(key);
    if (!scene) throw Error('This scene is not in Broadcast yet.');
    return scene;
  }
  function keyOfScene(id) {
    if (!id) return null;
    for (const key of Object.keys(links.scenes)) if (links.scenes[key] === id) return key;
    return aliases.get(id) || null;
  }

  /* Links that outlive a restart (sign-scene-links-2026-11-22). Broadcast brings its scenes back after a restart (the
     recents store); the map above ends with the app session. So the map is also kept in Broadcast's own studio
     document (signLinks: key -> Broadcast scene id), saved and brought back with the very scenes it names. A scene
     Broadcast brings back that belonged to a Sign scene is linked again: Sign releases it when that scene is gone (and
     renames it when it was renamed) instead of taking it in as a new scene. Scene ids are unique, so a scene
     Broadcast duplicates is never mistaken for the one it was copied from. */
  function savedLinks() {
    let d = null;
    try { d = ST && typeof ST.doc === 'function' ? ST.doc() : null; } catch (_) { d = null; }
    return d && plain(d.signLinks) ? d.signLinks : null;
  }
  const fromSaved = new Map();        // key -> Broadcast scene id, for links brought back from the saved studio document
  function restoreLinks() {
    const saved = ST ? savedLinks() : null;
    if (!saved) return;
    const taken = new Set(Object.keys(links.scenes).map(key => links.scenes[key]));
    for (const key of Object.keys(saved)) {
      const id = saved[key];
      if (!KEY.test(key) || typeof id !== 'string' || links.scenes[key] || taken.has(id) || !sceneById(id)) continue;
      links.scenes[key] = id; taken.add(id); fromSaved.set(key, id);
    }
  }
  /* restoredLink(key) -> true while key's Broadcast scene is the one brought back from the saved studio after a restart
     (an older copy than the record may be): Sign gives it the record's name instead of taking its name
     (openlive-signing-compose.js); restoredLink(key, true) once that is done, and later renames made in Broadcast count. */
  function restoredLink(key, done) {
    if (done) { fromSaved.delete(key); return false; }
    return fromSaved.has(key) && fromSaved.get(key) === links.scenes[key];
  }
  function keepLinks() {
    let d = null;
    try { d = ST && typeof ST.doc === 'function' ? ST.doc() : null; } catch (_) { d = null; }
    if (!d) return;
    const ids = new Set((ST.scenes() || []).map(scene => scene.id)), out = {};
    for (const key of Object.keys(links.scenes)) if (KEY.test(key) && ids.has(links.scenes[key])) out[key] = links.scenes[key];
    if (JSON.stringify(out) === JSON.stringify(plain(d.signLinks) ? d.signLinks : {})) return;
    d.signLinks = out;
    try { ST.save(); } catch (_) { /* kept with Broadcast's next save */ }
  }
  function sourceOf(prefix, sourceKey) {
    const id = links.sources[prefix + sourceKey], source = id && ST.sources.get(id);
    if (!source && id) delete links.sources[prefix + sourceKey];
    return source || null;
  }
  function keyOfSource(prefix, id) {
    for (const key of Object.keys(links.sources)) if (links.sources[key] === id && key.indexOf(prefix) === 0) return key.slice(prefix.length);
    return null;
  }
  const onProgramme = id => {
    const state = ST.transitionState();
    return (ST.active() || {}).id === id || state.fromId === id || state.toId === id;
  };

  /* ---------------------------------------------------------------- stable layer ids
     Broadcast addresses a placement by its slot index, which shifts when another is removed. The composer keeps its
     own undo stack, so every placement gets an id here. A change of the scene's placements made outside this file
     (Broadcast's own editor, or its docks in Sign's window) counts as external; placements still holding their source keep
     their ids and new ones get new ids (signing-broadcast-docks-2026-11-17). */
  let lidCount = 0;
  const newLid = () => 'L' + (++lidCount).toString(36) + Math.random().toString(36).slice(2, 6);
  const signature = scene => scene.slots.map(slot => slot.sourceId || '').join(',');
  function metaOf(scene) {
    let meta = metas.get(scene.id);
    if (!meta) { meta = { lids: [], sig: null, external: 0 }; metas.set(scene.id, meta); }
    const sig = signature(scene);
    if (meta.sig !== sig || meta.lids.length !== scene.slots.length) {
      if (meta.sig !== null) meta.external++;
      // Placements still holding their source keep their ids, in order (signing-broadcast-docks-2026-11-17): a row removed, added, moved or
      // grouped in Broadcast's docks or editor does not change the other layers' ids, so Sign's selection and undo stay.
      const old = meta.sig ? meta.sig.split(',') : [], pool = new Map();
      if (old.length === meta.lids.length) old.forEach((id, index) => { if (!pool.has(id)) pool.set(id, []); pool.get(id).push(meta.lids[index]); });
      // A placement removed there keeps its id with its source for a while: an Undo brings the layer back with it.
      const gone = meta.gone || (meta.gone = new Map());
      meta.lids = scene.slots.map(slot => {
        const k = slot.sourceId || '', list = pool.get(k);
        if (list && list.length) return list.shift();
        const back = k && gone.get(k);
        if (back) { gone.delete(k); return back; }
        return newLid();
      });
      pool.forEach((list, k) => { if (k) list.forEach(lid => gone.set(k, lid)); });
      while (gone.size > 64) gone.delete(gone.keys().next().value);
      meta.sig = sig;
    }
    return meta;
  }
  /* After a change this file made itself: the ids it kept (or the ones given) stay with their placements. */
  function settle(scene, lids) {
    let meta = metas.get(scene.id);
    if (!meta) { meta = { lids: [], sig: null, external: 0 }; metas.set(scene.id, meta); }
    const kept = lids || meta.lids;
    meta.lids = scene.slots.map((slot, index) => kept[index] || newLid());
    meta.sig = signature(scene);
    return meta;
  }
  function indexOf(scene, lid) {
    const index = metaOf(scene).lids.indexOf(lid);
    if (index < 0 || !scene.slots[index]) throw Error('This layer is no longer in the scene.');
    return index;
  }

  /* ---------------------------------------------------------------- source definitions (checked before the Studio)
     The same limits as the Studio's own saved-source rules (openlive-studio.js savedSourceConfig, sourceDefinition). */
  const KINDS = Object.freeze({ camera: 'camera', screen: 'screen', window: 'screen', game: 'screen', scene: 'scene', live: 'showave', image: 'image', media: 'video',
    'video-slideshow': 'video', color: 'color', text: 'text', present: 'presentation', slideshow: 'slideshow', browser: 'browser', html: 'html', ndi: 'ndi',
    'application-audio': 'audio', 'audio-input': 'audio', 'audio-output': 'audio', 'lower-third': 'text', ticker: 'text', countdown: 'text', qr: 'text',
    'product-card': 'text', generator: 'generator', sports: 'text', audience: 'text', signing: 'text' });
  const CONFIG_KEYS = Object.freeze({ camera: ['device', 'resolution', 'fps', 'audio'], screen: ['audio', 'fps'], window: ['audio', 'fps'], game: ['audio', 'fps'], scene: ['sceneId'],
    live: ['input'], image: ['fileName'], media: ['fileName', 'loop', 'trimIn', 'trimOut', 'rate', 'replay', 'direction', 'mode', 'loopTransition', 'loopTransitionMs'],
    color: ['color'], text: ['text', 'color', 'size', 'fontFamily'], slideshow: ['fileNames', 'seconds', 'loop'], present: ['mode', 'fileName', 'audio'],
    browser: ['url', 'width', 'height'], html: ['fileName', 'width', 'height'], ndi: ['device', 'audioDevice', 'resolution', 'fps'],
    'application-audio': ['suppressLocalAudioPlayback'], 'audio-input': ['device', 'echoCancellation', 'noiseSuppression', 'autoGainControl'], 'audio-output': [] });
  const CREATIVE = new Set(['lower-third', 'ticker', 'countdown', 'qr', 'product-card', 'signing']);
  // Sources Broadcast can make again without the operator: drawn ones, project files and cameras by name.
  const ACQUIRABLE = new Set(['color', 'text', 'lower-third', 'ticker', 'countdown', 'qr', 'product-card', 'signing']);
  const BOOLEANS = ['audio', 'loop', 'replay', 'echoCancellation', 'noiseSuppression', 'autoGainControl', 'suppressLocalAudioPlayback'];
  const NUMBERS = ['size', 'seconds', 'width', 'height', 'fps', 'duration', 'speed', 'overflowSpeed', 'trimIn', 'rate', 'loopTransitionMs'];
  function checkLabel(label) {
    if (typeof label !== 'string' || !label.trim() || label.length > 120 || /[\u0000-\u001f]/.test(label)) throw Error('Use a source name of 1–120 characters.');
    return label.trim();
  }
  function checkConfig(type, config, label) {
    const bad = why => Error((label || 'This source') + ': ' + why);
    if (!plain(config)) throw bad('its settings are not valid.');
    if (type === 'signing') {
      if (!window.OpenLiveSigningSource || typeof window.OpenLiveSigningSource.normalize !== 'function') throw bad('the Sign source is not loaded in Broadcast.');
      return window.OpenLiveSigningSource.normalize(config);
    }
    if (CREATIVE.has(type)) {
      if (!window.OpenLiveCreativeSources || typeof window.OpenLiveCreativeSources.normalize !== 'function') throw bad('this source type is not loaded in Broadcast.');
      return window.OpenLiveCreativeSources.normalize(type, config);
    }
    if (type === 'generator') return window.OpenLiveEffects.normalizeGenerator(config);
    const allowed = CONFIG_KEYS[type];
    if (!allowed) throw bad('its settings are kept by Broadcast for this session only.');
    const out = {};
    for (const key of Object.keys(config)) {
      const value = config[key];
      if (!allowed.includes(key)) throw bad('“' + key + '” is not a setting of this source type.');
      if (value === undefined) continue;
      if (key === 'trimOut' && value === null) { out[key] = null; continue; }
      if (BOOLEANS.includes(key)) { if (typeof value !== 'boolean') throw bad('“' + key + '” must be on or off.'); out[key] = value; continue; }
      if (NUMBERS.includes(key) || key === 'trimOut') {
        if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) throw bad('“' + key + '” must be a number.');
        if (key === 'rate' && (value < 0.25 || value > 2)) throw bad('playback speed must be between 0.25 and 2.');
        if (key === 'loopTransitionMs' && value > 2000) throw bad('the loop transition must be between 0 and 2000 ms.');
        out[key] = value; continue;
      }
      if (key === 'fileNames') {
        if (!Array.isArray(value) || value.length > 32 || value.some(name => typeof name !== 'string' || name.length > 1024 || /[\u0000-\u001f]/.test(name))) throw bad('its file list is not valid.');
        out[key] = value.slice(); continue;
      }
      if (key === 'direction' || key === 'mode' || key === 'loopTransition') {
        const choices = key === 'direction' ? ['forward', 'reverse'] : key === 'mode' ? (type === 'present' ? ['pdf', 'powerpoint', 'powerpoint-live'] : ['loop', 'pingpong', 'hold', 'clear']) : ['cut', 'dissolve'];
        if (!choices.includes(value)) throw bad('“' + key + '” is not a known choice.');
        out[key] = value; continue;
      }
      const control = key === 'text' ? /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/ : /[\u0000-\u001f]/;
      if (typeof value !== 'string' || value.length > (key === 'url' ? 4096 : 2048) || control.test(value)) throw bad('“' + key + '” is not valid text.');
      out[key] = value;
    }
    if (type === 'color' || type === 'text') {
      if (out.color !== undefined && !/^#[0-9a-f]{6}$/i.test(out.color)) throw bad('choose a six-digit colour such as #1A2B3C.');
      if (type === 'text') {
        if (out.text !== undefined && (!out.text.trim() || out.text.length > 1000)) throw bad('enter 1–1000 characters of text.');
        if (out.size !== undefined && (out.size < 12 || out.size > 500)) throw bad('use a text size between 12 and 500 px.');
      }
    }
    if (type === 'camera' && out.resolution !== undefined && !/^\d{3,4}x\d{3,4}$/.test(out.resolution)) throw bad('choose a camera resolution such as 1920x1080.');
    return out;
  }
  /* -> {type, label, config, file?, match?}: a definition the Studio will accept, or it throws the reason. */
  function checkSpec(raw) {
    if (!plain(raw)) throw Error('This source has no definition in the project.');
    const type = raw.type;
    if (typeof type !== 'string' || !Object.prototype.hasOwnProperty.call(KINDS, type)) throw Error('This source type is not available in Broadcast.');
    const label = checkLabel(raw.label), spec = { type, label, config: checkConfig(type, raw.config === undefined ? {} : raw.config, label) };
    if (raw.file !== undefined && raw.file !== null) {
      if (!plain(raw.file) || typeof raw.file.url !== 'string' || raw.file.url.length > 2048) throw Error(label + ': its project file is not valid.');
      const url = new URL(raw.file.url, window.location.href);
      // Local only: the bytes come from the SHOWAVE Sign service of this computer, through this app's own address.
      if (url.origin !== window.location.origin || !/\/api\/signing\/media\/[^/]+\/[^/]+$/.test(url.pathname)) throw Error(label + ': project media is read from SHOWAVE Sign on this computer only.');
      spec.file = { url: url.href, name: String(raw.file.name || 'media').slice(0, 240), mime: String(raw.file.mime || '').slice(0, 120) };
    }
    if (raw.match !== undefined && raw.match !== null) {
      if (!plain(raw.match) || (raw.match.deviceLabel !== undefined && (typeof raw.match.deviceLabel !== 'string' || raw.match.deviceLabel.length > 240))) throw Error(label + ': its device name is not valid.');
      spec.match = { deviceLabel: raw.match.deviceLabel || '' };
    }
    return spec;
  }
  function uniqueLabel(base) {
    const taken = name => [...ST.sources.values()].some(source => String(source.label || '').trim().toLocaleLowerCase() === name.trim().toLocaleLowerCase());
    base = String(base).slice(0, 120);
    let name = base, n = 2;
    while (taken(name)) { const suffix = ' ' + n++; name = base.slice(0, 120 - suffix.length) + suffix; }
    return name;
  }

  /* ---------------------------------------------------------------- creating sources (Broadcast's own Add Source path:
     acquire, check the picture, then addSource or addMediaSource; openlive-source-picker.js finishNew) */
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  async function fetchFile(file, label) {
    let response;
    try { response = await fetch(file.url, { cache: 'no-store', credentials: 'same-origin' }); }
    catch (_) { throw Error(label + ' could not be read from the project. Is the SHOWAVE Sign service running?'); }
    if (!response.ok) throw Error(label + ' is missing from the project.');
    const blob = await response.blob();
    return new File([blob], file.name || 'media', { type: file.mime || blob.type || '' });
  }
  async function cameraDevice(spec, ask) {
    const media = navigator.mediaDevices;
    if (!media || !media.enumerateDevices) throw Error('Camera capture is unavailable in this browser.');
    const cams = async () => (await media.enumerateDevices()).filter(device => device.kind === 'videoinput');
    let list = await cams();
    if (!list.some(device => device.label)) {
      // No names yet means the camera permission was never given in this app. Only an explicit Add or Reconnect asks.
      if (!ask) return null;
      const probe = await media.getUserMedia({ video: true });
      probe.getTracks().forEach(track => track.stop());
      list = await cams();
    }
    const wanted = spec.match && spec.match.deviceLabel;
    const device = wanted ? list.find(item => item.label === wanted) : list[0];
    return device ? { id: device.deviceId, label: device.label } : null;
  }
  function placeholder(spec, label, why) {
    const config = clone(spec.config) || {};
    if (spec.type === 'image' || spec.type === 'media') config.fileName = String((spec.file && spec.file.name) || config.fileName || label).slice(0, 1024);
    return ST.addSource({ sourceType: spec.type, kind: KINDS[spec.type], label, config, el: null, stream: null, disconnected: true, reconnectReason: why,
      audio: { included: false, reason: 'Reconnect this source to receive audio.' } });
  }
  /* strict (an Add or a Reconnect the operator asked for): a source that cannot show its picture is refused with the
     reason and nothing is registered. Otherwise (a scene being rebuilt from the project) it becomes a disconnected
     source with that reason, exactly as Broadcast keeps a capture after a reload, so its placement is not lost. */
  async function createSource(spec, strict) {
    const type = spec.type, label = uniqueLabel(spec.label);
    const hold = why => { if (strict) throw Error(why); return placeholder(spec, label, why); };
    let runtime = null;
    if (type === 'image' || type === 'media') {
      if (!spec.file) return hold(spec.label + ' is missing from the project.');
      try { runtime = await acquire(type, Object.assign({}, spec.config, { file: await fetchFile(spec.file, spec.label) })); }
      catch (error) { return hold(text(error)); }
    } else if (type === 'camera') {
      let device = null;
      try { device = await cameraDevice(spec, strict); }
      catch (error) { return hold(spec.label + ' needs reconnecting: ' + text(error)); }
      if (!device) return hold(spec.match && spec.match.deviceLabel && strict ? spec.match.deviceLabel + ' is not connected to this computer.' : spec.label + ' needs reconnecting.');
      const config = Object.assign({ resolution: '1920x1080', fps: 30, audio: false }, spec.config, { device: device.id });
      try { runtime = await acquire('camera', config); }
      catch (error) { return hold(spec.label + ' needs reconnecting: ' + text(error)); }
    } else if (type === 'generator') {
      runtime = window.OpenLiveEffects.createGeneratorSource(spec.config);
    } else if (ACQUIRABLE.has(type)) {
      runtime = await acquire(type, spec.config);
    } else {
      // Captures and files chosen in Broadcast belong to the browser session: the placement is kept, the picture is not.
      return hold('Choose ' + spec.label + ' again in Broadcast.');
    }
    try {
      let health = ST.sourceStatus(runtime);
      for (let i = 0; i < 100 && !health.ok && health.state === 'loading'; i++) { await wait(50); health = ST.sourceStatus(runtime); }
      if (!health.ok) throw Error(health.why || spec.label + ' is not ready.');
      const record = runtime.kind === 'video' ? ST.addMediaSource(Object.assign({}, runtime, { label })) : ST.addSource(Object.assign({}, runtime, { label }));
      const host = shell.mediaHost && shell.mediaHost();
      if (host && record.el && ['VIDEO', 'AUDIO'].includes(record.el.tagName)) host.append(record.el);
      return record;
    } catch (error) { try { if (runtime.dispose) runtime.dispose(); } catch (_) { /* released */ } throw error; }
  }
  /* The Broadcast source of a project source key: the one already made in this session, or a new one. */
  function sourceFor(prefix, sourceKey, spec, strict) {
    const existing = sourceOf(prefix, sourceKey);
    if (existing) return Promise.resolve(existing);
    const id = prefix + sourceKey;
    if (pendingSources.has(id)) return pendingSources.get(id);
    if (!spec) return Promise.reject(Error('This source is missing from the project.'));
    const job = createSource(spec, strict).then(record => {
      links.sources[id] = record.id;
      if (!ST.save()) {
        // The Studio could not save with this source registered: take it out again so Broadcast keeps saving.
        delete links.sources[id];
        try { ST.discardUnplacedSource(record.id); } catch (_) { /* placed meanwhile: the Studio keeps it */ }
        throw Error(spec.label + ' was refused by Broadcast: its settings could not be saved.');
      }
      return record;
    }).finally(() => pendingSources.delete(id));
    pendingSources.set(id, job);
    return job;
  }
  const statusOf = source => {
    if (!source) return { ok: false, state: 'missing', why: 'No source is placed here.' };
    const health = ST.sourceStatus(source);
    return { ok: !!health.ok, state: health.state || (health.ok ? 'ready' : 'missing'), why: health.why || health.warning || '' };
  };

  /* ---------------------------------------------------------------- scenes */
  function checkScene(raw) {
    if (!plain(raw)) throw Error('This composed scene has no definition.');
    if (raw.layout !== 'free' || raw.sourceWorkflow !== 'obs') throw Error('A composed scene is a blank Broadcast scene (free canvas).');
    if (raw.slots !== undefined && !Array.isArray(raw.slots)) throw Error('This composed scene has no valid source list.');
    if (raw.slots && raw.slots.length > 32) throw Error(LIMIT_SOURCES);
    return raw;
  }
  function describeSlots(scene, prefix) {
    return scene.slots.map((slot, index) => {
      const source = slot.sourceId ? ST.sources.get(slot.sourceId) : null, status = statusOf(source);
      return { index, key: slot.sourceId ? keyOfSource(prefix, slot.sourceId) : null, sourceId: slot.sourceId || null, state: status.state, ok: status.ok, why: status.why };
    });
  }
  function touch() {
    // Broadcast's own panels follow when Broadcast is on screen; while hidden they are refreshed once on return.
    if (visible) { try { shell.refresh(); } catch (_) { /* its panels repaint on the next change */ } } else stale = true;
  }
  /* materialise(key, {scene, bind, sources}, {replace}) -> {ok, sceneId, created, slots}. Never changes Programme.
     Every definition this scene binds is checked first; one refusal refuses the scene, and nothing is registered. */
  function materialise(key, def, options) {
    if (typeof key !== 'string' || !KEY.test(key)) return Promise.resolve(fail('This is not a SHOWAVE Sign scene.'));
    if (pendingScenes.has(key)) return pendingScenes.get(key);
    const job = (async () => {
      def = clone(def) || {}; options = clone(options) || {};
      const prefix = prefixOf(key), settings = checkScene(def.scene), bind = Array.isArray(def.bind) ? def.bind : [];
      if (bind.length > (settings.slots || []).length) throw Error('This composed scene binds more sources than it places.');
      const specs = {};
      for (const sourceKey of new Set(bind.filter(item => typeof item === 'string' && item))) {
        if (!/^[A-Za-z0-9_:.-]{1,80}$/.test(sourceKey)) throw Error('This composed scene names a source the project does not have.');
        const raw = plain(def.sources) ? def.sources[sourceKey] : null;
        specs[sourceKey] = raw ? checkSpec(raw) : null;
      }
      restoreLinks();
      let old = sceneOf(key);
      if (!old && settings.name) {
        const matches = (ST.scenes() || []).filter(s => s && !keyOfScene(s.id) && String(s.name || '').trim() === settings.name.trim());
        if (matches.length) {
          old = matches.find(s => onProgramme(s.id)) || matches[0];
          links.scenes[key] = old.id;
          keepLinks();
          for (const dup of matches) {
            if (dup.id !== old.id && !onProgramme(dup.id)) {
              try { ST.removeScene(dup.id); } catch (_) { /* ignore */ }
            }
          }
        }
      }
      if (old && !options.replace) {
        if (!metas.has(old.id)) settle(old, (old.slots || []).map(() => newLid()));
        return { ok: true, sceneId: old.id, created: false, slots: describeSlots(old, prefix) };
      }
      const scene = await ST.createScene(settings);
      links.scenes[key] = scene.id;
      keepLinks();
      if (old) {
        // The record is newer than this session's copy: the new scene takes over. Programme keeps its own snapshot.
        if (onProgramme(old.id)) aliases.set(old.id, key);
        metas.delete(old.id);
        try { ST.removeScene(old.id); } catch (_) { /* Broadcast keeps it; it is no longer linked */ }
      }
      const notes = {};
      for (let index = 0; index < scene.slots.length; index++) {
        const sourceKey = bind[index];
        if (typeof sourceKey !== 'string' || !sourceKey) continue;
        if (scene.slots[index].sourceId) { links.sources[prefix + sourceKey] = scene.slots[index].sourceId; continue; }   // a generator the Studio made
        try {
          const source = await sourceFor(prefix, sourceKey, specs[sourceKey], false);
          if (!sceneById(scene.id)) throw Error('The scene was removed in Broadcast.');
          if (ST.bind(scene.id, index, source.id) === false) throw Error('The source binding could not be saved.');
        } catch (error) { notes[index] = text(error); }
      }
      settle(scene, scene.slots.map(() => newLid()));
      touch();
      const slots = describeSlots(scene, prefix);
      slots.forEach(slot => { if (notes[slot.index]) { slot.ok = false; slot.state = 'missing'; slot.why = notes[slot.index]; slot.key = bind[slot.index]; } });
      return { ok: true, sceneId: scene.id, created: true, slots };
    })().catch(error => fail(text(error))).finally(() => pendingScenes.delete(key));
    pendingScenes.set(key, job);
    return job;
  }
  function update(key, patch) {
    const scene = need(key); patch = clone(patch) || {};
    if (patch.name !== undefined) {
      if (typeof patch.name !== 'string' || !patch.name.trim() || patch.name.length > 80 || /[\u0000-\u001f]/.test(patch.name)) throw Error('Use a scene name of 1–80 characters.');
      if (scene.name !== patch.name.trim() && !ST.renameScene(scene.id, patch.name)) throw Error('The scene name could not be saved.');
    }
    touch();
    return { ok: true, name: scene.name };
  }
  function release(key) {
    const scene = sceneOf(key);
    if (!scene) return { ok: true, gone: true };
    if (onProgramme(scene.id)) return fail('This scene is on Programme in Broadcast. Take another scene first.');
    if (!ST.removeScene(scene.id)) return fail('Broadcast always keeps one scene.');
    delete links.scenes[key]; metas.delete(scene.id);
    keepLinks();
    touch();
    return { ok: true };
  }
  function listLinks(prefix) {
    prefix = String(prefix || '');
    restoreLinks();
    const out = { scenes: {}, sources: {} };
    for (const key of Object.keys(links.scenes)) if (key.indexOf(prefix) === 0 && sceneOf(key)) out.scenes[key] = links.scenes[key];
    for (const key of Object.keys(links.sources)) if (key.indexOf(prefix) === 0 && ST.sources.has(links.sources[key])) out.sources[key] = links.sources[key];
    return { ok: true, links: out };
  }
  /* Scenes created directly in Broadcast's Scenes dock while working in Sign's Broadcast Studio view: not yet linked
     in links.scenes, so Sign adopts them into the project record as composed scenes. */
  function adoptable(prefix) {
    prefix = String(prefix || '');
    restoreLinks();
    const parts = prefix.split('|'), proj = parts[0] || '', ch = parts[1] === 'rehearsal' ? 'rehearsal' : 'live';
    if (proj) {
      for (const src of ST.sources.values()) {
        if (src && src.sourceType === 'signing' && src.config && !src.config.project) {
          try {
            src.config = Object.assign({}, src.config, { project: proj, channel: src.config.channel || ch });
          } catch (_) { /* frozen config */ }
        }
      }
    }
    const all = ST.scenes() || [];
    const linkedNames = new Set();
    for (const k of Object.keys(links.scenes)) {
      if (k.indexOf(prefix) === 0) {
        const sc = sceneOf(k);
        if (sc && sc.name) linkedNames.add(String(sc.name).trim().toLowerCase());
      }
    }
    const hasLinked = all.some(s => s && !!keyOfScene(s.id));
    const pvwId = shell && typeof shell.getPreview === 'function' ? shell.getPreview() : null;
    const pgmId = (ST.active() || {}).id || null;
    const unlinked = all.filter(scene => {
      if (!scene || keyOfScene(scene.id)) return false;
      const nm = String(scene.name || '').trim().toLowerCase();
      if (nm && linkedNames.has(nm)) return false;
      const slots = Array.isArray(scene.slots) ? scene.slots.filter(slot => slot && slot.sourceId) : [];
      if (slots.length === 1) {
        const s0 = slots[0], src0 = ST.sources.get(s0.sourceId);
        if ((typeof s0.label === 'string' && s0.label.indexOf('Sign · ') === 0) ||
            (src0 && src0.sourceType === 'signing' && src0.config && src0.config.follow === 'scene')) {
          return false;
        }
      }
      const hasSources = slots.length > 0;
      const hasArtwork = (Array.isArray(scene.svgParts) && scene.svgParts.length > 0) || (Array.isArray(scene.contentItems) && scene.contentItems.length > 0);
      if (hasSources || hasArtwork) return true;
      // Skip Broadcast's untouched default blank "Scene 1" unless the user created another scene or put it in Preview/Programme after Sign scenes were built.
      if (scene.name === 'Scene 1' && all.indexOf(scene) === 0) return false;
      // Broadcast names that starter "Default" now (openlive-studio.js restoreDefaultScene): skip it the same way (sign-own-studio-2026-11-22).
      if (scene.name === 'Default' && typeof ST.defaultScene === 'function' && (ST.defaultScene() || {}).id === scene.id) return false;
      return hasLinked || scene.id === pvwId || scene.id === pgmId;
    });
    return { ok: true, scenes: unlinked.map(s => ({ id: s.id, name: String(s.name || 'Scene').slice(0, 80) })) };
  }
  function linkScene(key, sceneId) {
    if (typeof key !== 'string' || !KEY.test(key)) return fail('This is not a SHOWAVE Sign scene.');
    const scene = sceneById(sceneId);
    if (!scene) return fail('This scene is not in Broadcast.');
    links.scenes[key] = scene.id;
    keepLinks();
    settle(scene, scene.slots.map(() => newLid()));
    return exportScene(key);
  }
  /* What the scene looks like now, in the Sign record's shape: Broadcast's own scene-settings export, the source key
     of each placement, and a definition for every source the project has not seen yet (added in Broadcast). */
  const printOf = scene => JSON.stringify([scene.name, scene.slots, scene.freeOrder, scene.svgParts, scene.layout, scene.layoutPending, scene.sourceWorkflow,
    scene.fullTemplateId, scene.fullTemplateStyle, scene.svgPartsMode, scene.svgPartsExtras, scene.contentItems, scene.arrangementOverlayBefore],
    (name, value) => name && name[0] === '_' ? undefined : value);
  function definitionOf(source, prefix) {
    if (!source || typeof source.sourceType !== 'string' || !Object.prototype.hasOwnProperty.call(KINDS, source.sourceType)) return null;
    const type = source.sourceType, saved = (ST.doc().sourceDefinitions || []).find(item => item.id === source.id);
    const def = { type, label: source.label, config: clone((saved && saved.config) || source.config || {}) };
    if (type === 'signing' && prefix) {
      const parts = String(prefix).split('|');
      if (!def.config.project && parts[0]) def.config.project = parts[0];
      if (!def.config.channel && parts[1]) def.config.channel = parts[1];
    }
    if (type === 'camera') {
      const track = source.stream && source.stream.getVideoTracks && source.stream.getVideoTracks()[0];
      def.match = { deviceLabel: (track && track.label) || '' };
      delete def.config.device;                 // device ids differ between the desktop app and a browser
    }
    if (type === 'image' || type === 'media') def.local = true;     // a file chosen in Broadcast: kept for this session
    return def;
  }
  function hashOf(text) {
    let h = 5381;
    for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
    return (h >>> 0).toString(36) + '.' + text.length.toString(36);
  }
  /* exportScene(key, {since}) -> {ok, print, scene, bind, sources, name, sessionOnly} or {ok, unchanged, print}.
     print is a fingerprint of the scene as it is now. A caller that passes the print of the version it already holds
     gets "unchanged" without the Studio validating the whole scene again (Broadcast saves on every take and gain
     move, so most saves change no linked scene). */
  function exportScene(key, options) {
    const scene = sceneOf(key);
    if (!scene) return fail('This scene is no longer in Broadcast.', { gone: true });
    const meta = metaOf(scene), prefix = prefixOf(key), sources = {}, sessionOnly = [];
    const bind = scene.slots.map(slot => {
      if (!slot.sourceId) return null;
      const def = definitionOf(ST.sources.get(slot.sourceId), prefix);
      let sourceKey = keyOfSource(prefix, slot.sourceId);
      if (!sourceKey) {
        // Added in Broadcast's own editor: the project learns it now. A source Broadcast cannot describe (a capture of
        // an older kind) stays for this session, and the caller is told its name.
        if (!def) { sessionOnly.push(slot.label || 'A source'); return null; }
        sourceKey = 'k' + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-3);
        links.sources[prefix + sourceKey] = slot.sourceId;
      }
      if (def) sources[sourceKey] = def;
      return sourceKey;
    });
    const print = hashOf(printOf(scene) + '|' + JSON.stringify(bind));
    if (options && typeof options.since === 'string' && options.since === print) return { ok: true, unchanged: true, print };
    const settings = ST.exportSceneSettings(scene.id).scene;
    return { ok: true, print, scene: settings, bind, sources, name: scene.name, sessionOnly, external: meta.external };
  }

  /* ---------------------------------------------------------------- layers (scene placements) */
  function describeLayer(scene, index, prefix) {
    const slot = scene.slots[index], source = slot.sourceId ? ST.sources.get(slot.sourceId) : null, meta = metaOf(scene);
    const status = statusOf(source), size = source ? ST.sizeOf(source) : { w: 0, h: 0 };
    let picture = null, crop = { x: 0, y: 0, w: 1, h: 1 }, effect = null;
    try { crop = ST.sourceInputSelection(scene, index); } catch (_) { /* full frame */ }
    try { if (status.ok && !source.audioOnly) picture = ST.sourcePictureRectNormalized(scene, index); } catch (_) { picture = null; }
    try { if (slot.effects && slot.effects.length) effect = ST.sourceEffectStatus(scene.id, index); } catch (_) { effect = null; }
    return clone({ id: meta.lids[index], index, label: slot.label || (source && source.label) || 'Source ' + (index + 1), type: source ? source.sourceType || 'source' : 'empty',
      sourceKey: slot.sourceId ? keyOfSource(prefix, slot.sourceId) : null, hidden: !!slot.hidden, locked: !!slot.locked, mute: !!slot.mute,
      audioOnly: !!(source && source.audioOnly), transform: ST.freeTransform(slot.transform), fit: slot.outputFit || 'contain', crop,
      opacity: slot.creative && typeof slot.creative.opacity === 'number' ? slot.creative.opacity : 1, effects: slot.effects || [],
      // Flip horizontal / vertical, kept with the layer's creative settings (signing-mapping-stages-2026-11-17).
      flipX: !!(slot.creative && slot.creative.flipX), flipY: !!(slot.creative && slot.creative.flipY),
      effectStatus: effect, picture, size: { w: size.w || 0, h: size.h || 0 }, status,
      // A SHOWAVE Sign source's own settings (what it shows), for the composer's Sign settings.
      sign: source && source.sourceType === 'signing' && source.config ? source.config : null });
  }
  function layers(key) {
    const scene = need(key), meta = metaOf(scene), prefix = prefixOf(key);
    const rows = ST.freeLayers(scene);
    return { ok: true, sceneId: scene.id, name: scene.name, canvas: clone(RASTER), external: meta.external,
      layers: scene.slots.map((slot, index) => describeLayer(scene, index, prefix)),
      // bottom to top, as Broadcast paints: a layer id, or the key of an artwork piece made in Broadcast
      order: rows.map(row => row.slot ? meta.lids[row.index] : row.key),
      artwork: rows.filter(row => row.part).map(row => ({ key: row.key, label: (ST.sceneContents(scene).find(item => item.key === row.key) || {}).label || 'Artwork' })) };
  }
  function transformOf(raw) {
    if (!plain(raw)) throw Error('Invalid source transform.');
    const out = {};
    for (const name of ['x', 'y', 'w', 'h', 'rotation']) if (raw[name] !== undefined) out[name] = raw[name];
    return ST.freeTransform(out);
  }
  /* The settings of one placement that can be put back (undo of a removal, a paste): everything Broadcast keeps on
     the slot except its source. */
  function slotSettings(slot) {
    const out = {};
    for (const name of ['transform', 'inputSelection', 'outputFit', 'creative', 'effects', 'label', 'hidden', 'locked', 'mute', 'gain']) if (slot[name] !== undefined) out[name] = slot[name];
    return clone(out);
  }
  async function applySettings(scene, index, saved) {
    const id = scene.id, layerKey = 'source:' + index;
    if (saved.transform) ST.updateFreeSource(id, index, { transform: transformOf(saved.transform) });
    const flags = {};
    for (const name of ['hidden', 'mute']) if (typeof saved[name] === 'boolean') flags[name] = saved[name];
    if (Object.keys(flags).length) ST.updateFreeSource(id, index, flags);
    if (typeof saved.label === 'string' && saved.label.trim()) ST.updateSourceItem(id, index, { label: saved.label });
    const patch = {};
    if (saved.outputFit !== undefined) patch.outputFit = saved.outputFit;
    if (saved.inputSelection !== undefined) patch.inputSelection = saved.inputSelection;
    if (saved.creative !== undefined) patch.creative = saved.creative;
    if (saved.effects !== undefined) patch.effects = saved.effects;
    if (Object.keys(patch).length) await ST.editCreativeLayer(id, layerKey, patch);
    if (saved.locked === true) ST.updateSourceItem(id, index, { locked: true });
  }
  /* addLayer(key, {sourceKey, source, id, settings, position}) -> {ok, id, index, sourceKey, layer}
     sourceKey: the project's key for the source (kept in the Sign record); a key already made in this session is
     reused, as Broadcast reuses one camera in many scenes. source: its definition when it is new. settings and
     position put a removed placement back where it was. */
  async function addLayer(key, spec) {
    const scene = need(key), prefix = prefixOf(key); spec = clone(spec) || {};
    if (scene.slots.length >= 32) return fail(LIMIT_SOURCES, { limit: true });
    const sourceKey = spec.sourceKey;
    if (typeof sourceKey !== 'string' || !/^[A-Za-z0-9_:.-]{1,80}$/.test(sourceKey)) throw Error('This source has no project key.');
    const def = sourceOf(prefix, sourceKey) ? null : checkSpec(spec.source);
    const source = await sourceFor(prefix, sourceKey, def, true);
    const live = need(key);
    if (live.slots.length >= 32) return fail(LIMIT_SOURCES, { limit: true });
    const before = metaOf(live).lids.slice();
    // Broadcast's Add Source fills an empty placement first. Here an empty placement is a layer of its own (a source
    // that was missing from the project), so a new layer is always placed on top.
    const empty = live.slots.some(slot => slot.sourceId == null && !slot.locked && !slot.arrangementUnplaced);
    // A Broadcast scene adopted into the project keeps its own layout (Solo, Split…) and has no free placement. Add
    // source turns it into a free canvas with its frames kept as layers, exactly as Broadcast's own Add Source window
    // does (sign-pieces-2026-11-18); before, Broadcast answered "No empty source slot".
    let index;
    if (!empty && live.layout !== 'free' && typeof ST.prepareSourceLayerPlacement === 'function') {
      const at = live.slots.length, place = await ST.prepareSourceLayerPlacement(live, { isCurrent: () => sceneOf(key) === live });
      place([source.id], { visible: true });
      index = at;
    } else index = empty ? ST.addFreeSource(live.id, source.id) : ST.insertSceneSources(live, [source.id], { visible: true })[0];
    const lid = typeof spec.id === 'string' && spec.id && !before.includes(spec.id) ? spec.id : newLid();
    const lids = before.slice(); lids[index] = lid;
    settle(live, lids);
    if (plain(spec.settings)) await applySettings(live, index, spec.settings);
    if (Array.isArray(spec.order)) {
      // Back to its place in the stack (a removal undone): the order names layer ids and artwork keys, bottom to top.
      const meta = metaOf(live), keys = spec.order.map(item => meta.lids.includes(item) ? 'source:' + meta.lids.indexOf(item) : item);
      const now = ST.freeLayers(live).map(row => row.key);
      if (keys.length === now.length && now.every(item => keys.includes(item))) ST.reorderSourceItems(live.id, keys);
    }
    touch();
    return { ok: true, id: lid, index, sourceKey, layer: describeLayer(live, index, prefix), status: statusOf(source) };
  }
  /* updateLayer(key, id, patch) -> {ok, before}. patch: transform {x, y, w, h, rotation} (canvas fractions), hidden,
     mute, label, locked, fit ('contain' | 'cover' | 'stretch' | 'off'), crop {x, y, w, h} (Input Selection, fractions
     of the source) and opacity (0..1). One call is one edit in Broadcast; before holds the values it replaced. */
  async function updateLayer(key, lid, patch) {
    const scene = need(key), index = indexOf(scene, lid), id = scene.id, layerKey = 'source:' + index; patch = clone(patch) || {};
    const known = ['transform', 'hidden', 'mute', 'label', 'locked', 'fit', 'crop', 'opacity', 'flipX', 'flipY'];
    if (!plain(patch) || Object.keys(patch).some(name => !known.includes(name))) throw Error('Unsupported layer setting.');
    const slot = scene.slots[index], before = {};
    if (patch.locked === false && slot.locked) { before.locked = true; ST.updateSourceItem(id, index, { locked: false }); }
    if (patch.transform !== undefined) {
      before.transform = ST.freeTransform(slot.transform);
      ST.updateFreeSource(id, index, { transform: transformOf(Object.assign({}, before.transform, patch.transform)) });
    }
    const flags = {};
    for (const name of ['hidden', 'mute']) if (patch[name] !== undefined) { if (typeof patch[name] !== 'boolean') throw Error('Invalid layer setting.'); before[name] = !!slot[name]; flags[name] = patch[name]; }
    if (Object.keys(flags).length) ST.updateFreeSource(id, index, flags);
    if (patch.label !== undefined) { before.label = slot.label || (ST.sources.get(slot.sourceId) || {}).label || 'Source'; ST.updateSourceItem(id, index, { label: patch.label }); }
    const edit = {};
    if (patch.fit !== undefined) { before.fit = slot.outputFit || 'contain'; edit.outputFit = patch.fit; }
    if (patch.crop !== undefined) { before.crop = ST.sourceInputSelection(scene, index); edit.inputSelection = patch.crop; }
    if (patch.opacity !== undefined) {
      if (typeof patch.opacity !== 'number' || !(patch.opacity >= 0 && patch.opacity <= 1)) throw Error('Opacity must be between 0 and 100 %.');
      before.opacity = slot.creative && typeof slot.creative.opacity === 'number' ? slot.creative.opacity : 1;
      edit.creative = { opacity: patch.opacity };
    }
    // Flip horizontal / vertical (signing-mapping-stages-2026-11-17): one creative edit, as Broadcast's own Layer Inspector does it.
    for (const name of ['flipX', 'flipY']) if (patch[name] !== undefined) {
      if (typeof patch[name] !== 'boolean') throw Error('Invalid layer setting.');
      before[name] = !!(slot.creative && slot.creative[name]);
      edit.creative = Object.assign(edit.creative || {}, { [name]: patch[name] });
    }
    if (Object.keys(edit).length) await ST.editCreativeLayer(id, layerKey, edit);
    if (patch.locked === true && !slot.locked) { before.locked = false; ST.updateSourceItem(id, index, { locked: true }); }
    touch();
    return { ok: true, before, layer: describeLayer(need(key), index, prefixOf(key)) };
  }
  function remove(key, lid) {
    const scene = need(key), index = indexOf(scene, lid), meta = metaOf(scene), prefix = prefixOf(key);
    const slot = scene.slots[index];
    if (slot.locked) return fail('Unlock this layer before removing it.');
    const removed = { id: lid, sourceKey: slot.sourceId ? keyOfSource(prefix, slot.sourceId) : null, settings: slotSettings(slot),
      order: ST.freeLayers(scene).map(row => row.slot ? meta.lids[row.index] : row.key) };
    if (!ST.removeFreeSource(scene.id, index)) return fail('This layer could not be removed.');
    const lids = meta.lids.slice(); lids.splice(index, 1);
    settle(scene, lids);
    touch();
    return { ok: true, removed };
  }
  function duplicate(key, lid) {
    const scene = need(key), index = indexOf(scene, lid);
    if (scene.slots.length >= 32) return fail(LIMIT_SOURCES, { limit: true });
    const before = metaOf(scene).lids.slice(), next = ST.duplicateSourceItem(scene.id, index), made = newLid();
    before[next] = made; settle(scene, before);
    touch();
    return { ok: true, id: made, index: next, layer: describeLayer(scene, next, prefixOf(key)) };
  }
  const orderKeys = (scene, items) => { const meta = metaOf(scene); return items.map(item => meta.lids.includes(item) ? 'source:' + meta.lids.indexOf(item) : item); };
  function order(key, lid, direction) {
    const scene = need(key), index = indexOf(scene, lid), meta = metaOf(scene);
    const before = ST.freeLayers(scene).map(row => row.slot ? meta.lids[row.index] : row.key);
    ST.moveFreeLayer(scene.id, 'source:' + index, direction);
    touch();
    return { ok: true, before };
  }
  function reorder(key, items) {
    const scene = need(key), meta = metaOf(scene);
    if (!Array.isArray(items)) throw Error('The source stack changed. Try again.');
    const before = ST.freeLayers(scene).map(row => row.slot ? meta.lids[row.index] : row.key);
    ST.reorderSourceItems(scene.id, orderKeys(scene, clone(items)));
    touch();
    return { ok: true, before };
  }
  /* The layers under a point of the canvas (fractions), front first: Broadcast's own pointer geometry. */
  function hitTest(key, x, y) {
    const scene = need(key), meta = metaOf(scene), hits = [], editor = window.OpenLiveFreeScene, now = performance.now();
    if (![x, y].every(Number.isFinite)) return { ok: true, id: null, hits };
    for (const row of ST.freeLayers(scene).slice().reverse()) {
      if (!row.slot || row.slot.hidden || row.slot.arrangementUnplaced) continue;
      const source = ST.sources.get(row.slot.sourceId);
      if (source && source.audioOnly) continue;
      let rect; try { rect = ST.sourceRectNormalized(scene, row.index); } catch (_) { continue; }
      let inside = false;
      if (editor && typeof editor.hitPoint === 'function') {
        let bounds = null; try { if (source && ST.sourceStatus(source).ok) bounds = ST.sourcePictureRectNormalized(scene, row.index); } catch (_) { bounds = null; }
        inside = editor.hitPoint(rect, x, y, RASTER.w / RASTER.h, row.slot.creative || {}, 0, now, bounds);
      } else {
        const a = -(rect.rotation || 0) * Math.PI / 180, aspect = RASTER.w / RASTER.h, dx = (x - rect.x - rect.w / 2) * aspect, dy = y - rect.y - rect.h / 2;
        const px = dx * Math.cos(a) - dy * Math.sin(a), py = dx * Math.sin(a) + dy * Math.cos(a);
        inside = Math.abs(px) <= rect.w * aspect / 2 && Math.abs(py) <= rect.h / 2;
      }
      if (inside) hits.push(meta.lids[row.index]);
    }
    return { ok: true, id: hits[0] || null, hits };
  }
  /* A placeholder (a camera without permission, a file that was missing) gets its picture: a new source takes the
     place of the old one in every scene that used it, as Broadcast's own Properties does. */
  async function reconnect(key, lid, spec) {
    const scene = need(key), index = indexOf(scene, lid), prefix = prefixOf(key), slot = scene.slots[index];
    const old = slot.sourceId ? ST.sources.get(slot.sourceId) : null;
    if (old && !old.disconnected && ST.sourceStatus(old).ok) return { ok: true, already: true, status: statusOf(old) };
    const def = checkSpec(clone(spec));
    const sourceKey = (old && keyOfSource(prefix, old.id)) || (typeof (spec || {}).sourceKey === 'string' ? spec.sourceKey : null);
    if (!sourceKey) throw Error('This source has no project key.');
    const made = await createSource(def, true);
    if (made.disconnected) { const why = made.reconnectReason; try { ST.discardUnplacedSource(made.id); } catch (_) { /* kept */ } return fail(why || def.label + ' needs reconnecting.'); }
    for (const item of ST.scenes()) item.slots.forEach((entry, at) => { if (old && entry.sourceId === old.id) ST.bind(item.id, at, made.id); });
    if (!old) ST.bind(need(key).id, index, made.id);
    links.sources[prefix + sourceKey] = made.id;
    for (const item of ST.scenes()) if (metas.has(item.id)) settle(item);
    if (old) { try { ST.removeUnusedSource(old.id); } catch (_) { /* Programme still holds it; Broadcast releases it later */ } }
    touch();
    return { ok: true, status: statusOf(made), layer: describeLayer(need(key), index, prefix) };
  }
  /* configure(key, id, patch, {label}) -> {ok, before, beforeLabel, sourceKey, layer} or {ok, unchanged}: new settings
     for the SHOWAVE Sign source of one layer (its page, signer, ink…), applied the way Broadcast's own Properties
     applies them (openlive-source-picker.js commitNew): a source is prepared with the settings and takes this placement
     only (replaceSceneSource), so Programme, other scenes and undo keep the old one, which is released once nothing
     uses it. The layer keeps its id, place in the stack, transform, crop, opacity, effects and name (or takes the label
     given). before and beforeLabel: what it replaced, for undo. */
  /* sourceFile(key, sourceKey) -> Promise<{ok, blob, name, type} | fail> (sign-keep-pictures-2026-11-30): the file of a
     picture chosen in Broadcast (its Add Source, Properties or a reconnect), so Sign can keep a copy with the project and
     build the source from that copy after a restart. Only an image source that shows its picture now. The blob is the one
     live object handed out besides canvases; the caller must not copy the answer with JSON. */
  async function sourceFile(key, sourceKey) {
    if (typeof key !== 'string' || !KEY.test(key) || typeof sourceKey !== 'string') return fail('This is not a SHOWAVE Sign source.');
    const source = sourceOf(prefixOf(key), sourceKey);
    if (!source || source.sourceType !== 'image') return fail('This picture is not in Broadcast.');
    if (source.disconnected || !statusOf(source).ok) return fail('This picture is not connected.');
    const file = source._sourceConfig && source._sourceConfig.file;
    let blob = file && typeof file.arrayBuffer === 'function' && typeof file.size === 'number' ? file : null;
    if (!blob && source.el && typeof source.el.src === 'string' && /^blob:/.test(source.el.src)) {
      try { blob = await (await fetch(source.el.src)).blob(); } catch (_) { blob = null; }
    }
    if (!blob || !blob.size) return fail('This picture cannot be read again. Add it from the Library instead.');
    const name = String((file && file.name) || (source.config && source.config.fileName) || source.label || 'picture').slice(0, 240);
    return { ok: true, blob, name, type: blob.type || '' };
  }
  const newKey = () => 'k' + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-3);
  async function configure(key, lid, patch, options) {
    let scene = need(key), index = indexOf(scene, lid);
    const prefix = prefixOf(key), slot = scene.slots[index], old = slot.sourceId ? ST.sources.get(slot.sourceId) : null;
    if (!old || old.sourceType !== 'signing') return fail('Only SHOWAVE Sign layers are set up here. Other sources have Properties in Broadcast.');
    if (!plain(patch)) throw Error('These are not valid Sign layer settings.');
    options = clone(options) || {};
    const shown = slot.label || old.label || 'Sign', label = options.label === undefined || options.label === null ? shown : checkLabel(options.label);
    const was = clone(old.config || {}), config = checkConfig('signing', Object.assign({}, was, clone(patch)), shown);
    if (JSON.stringify(config) === JSON.stringify(checkConfig('signing', was, shown)) && label === shown) {
      return { ok: true, unchanged: true, before: was, beforeLabel: shown, layer: describeLayer(scene, index, prefix) };
    }
    const runtime = await acquire('signing', config), drop = () => { try { if (runtime.dispose) runtime.dispose(); } catch (_) { /* released */ } };
    try {
      let health = ST.sourceStatus(runtime);
      for (let i = 0; i < 100 && !health.ok && health.state === 'loading'; i++) { await wait(50); health = ST.sourceStatus(runtime); }
      if (!health.ok) throw Error(health.why || shown + ' is not ready.');
    } catch (error) { drop(); throw error; }
    // The scene may have changed while the source was prepared: the placement is found again by its layer id.
    scene = need(key); index = indexOf(scene, lid);
    const expected = scene.slots[index], lids = metaOf(scene).lids.slice();
    if (expected.sourceId !== old.id) { drop(); return fail(shown + ' changed meanwhile. Try again.'); }
    // Broadcast keeps source names unique (the old source still has its name while this one is made); a layer given a
    // new name gives it to its source as well, so Broadcast's source list names what it shows.
    const base = String((options.label !== undefined && options.label !== null ? label : old.label) || shown).replace(/ \d+$/, '') || 'Sign';
    const record = ST.replaceSceneSource(scene, index, Object.assign({}, runtime, { label: uniqueLabel(base) }), { expected });
    settle(scene, lids);
    const sourceKey = newKey();
    links.sources[prefix + sourceKey] = record.id;
    const now = need(key).slots[index];
    if ((now.label || record.label) !== label) ST.updateSourceItem(scene.id, index, { label });
    try { if (!ST.sourceInUse(old.id)) ST.removeUnusedSource(old.id); } catch (_) { /* still in use: released later */ }
    touch();
    return { ok: true, before: was, beforeLabel: shown, sourceKey, layer: describeLayer(need(key), index, prefix) };
  }
  /* Sources of this project that no scene, Programme or undo step uses any more are released (a camera is closed). */
  function prune(prefix, keep) {
    prefix = String(prefix || ''); keep = Array.isArray(keep) ? keep : [];
    let released = 0;
    for (const id of Object.keys(links.sources)) {
      if (id.indexOf(prefix) !== 0 || keep.includes(id.slice(prefix.length))) continue;
      const sourceId = links.sources[id];
      if (!ST.sources.has(sourceId)) { delete links.sources[id]; continue; }
      try { if (!ST.sourceInUse(sourceId) && ST.removeUnusedSource(sourceId)) { delete links.sources[id]; released++; } } catch (_) { /* still in use */ }
    }
    return { ok: true, released };
  }

  /* ---------------------------------------------------------------- effects (Broadcast's own list and chain rules) */
  function effectCatalog() {
    const list = window.OpenLiveEffects && typeof window.OpenLiveEffects.effectCatalog === 'function' ? window.OpenLiveEffects.effectCatalog() : [];
    return { ok: true, limit: 16, effects: clone(list) };
  }
  const chainOf = (scene, index) => clone(scene.slots[index].effects || []);
  async function addEffect(key, lid, name) {
    const scene = need(key), index = indexOf(scene, lid), before = chainOf(scene, index);
    if (before.length >= 16) return fail(LIMIT_EFFECTS, { limit: true });
    const effect = await ST.addSourceEffect(scene.id, index, String(name));
    touch();
    return { ok: true, effect: clone(effect), before, layer: describeLayer(need(key), index, prefixOf(key)) };
  }
  async function updateEffect(key, lid, effectId, patch) {
    const scene = need(key), index = indexOf(scene, lid), before = chainOf(scene, index);
    await ST.updateSourceEffect(scene.id, index, String(effectId), clone(patch));
    touch();
    return { ok: true, before, layer: describeLayer(need(key), index, prefixOf(key)) };
  }
  async function removeEffect(key, lid, effectId) {
    const scene = need(key), index = indexOf(scene, lid), before = chainOf(scene, index);
    await ST.removeSourceEffect(scene.id, index, String(effectId));
    touch();
    return { ok: true, before, layer: describeLayer(need(key), index, prefixOf(key)) };
  }
  async function moveEffect(key, lid, effectId, delta) {
    const scene = need(key), index = indexOf(scene, lid), before = chainOf(scene, index);
    const moved = await ST.moveSourceEffect(scene.id, index, String(effectId), delta);
    touch();
    return { ok: true, moved: moved !== false, before, layer: describeLayer(need(key), index, prefixOf(key)) };
  }
  async function setEffects(key, lid, chain) {
    const scene = need(key), index = indexOf(scene, lid), before = chainOf(scene, index);
    chain = clone(chain);
    if (!Array.isArray(chain)) throw Error('Invalid effect list.');
    if (chain.length > 16) return fail(LIMIT_EFFECTS, { limit: true });
    await ST.editCreativeLayer(scene.id, 'source:' + index, { effects: chain });
    touch();
    return { ok: true, before, layer: describeLayer(need(key), index, prefixOf(key)) };
  }

  /* ---------------------------------------------------------------- Add Source, shown in Sign
     openPicker(key, doc, {type, onAdded}) -> {ok}: Broadcast's own Add Source window (openlive-source-picker.js) on this
     scene, shown in the caller's document, with Broadcast's own preparation, device list, permissions and SHOWAVE Live
     inputs. The Studio makes and places the source exactly as in Broadcast's editor. The placements already in the scene
     keep their layer ids (the composer's selection and undo stay), and onAdded() is told after each commit. */
  const pickers = new WeakMap();      // document -> {picker, dialog, key, onAdded, before}
  const PICKER_VARS = ['--panel', '--panel2', '--txt', '--txt-dim', '--line', '--font', '--shadow-md', '--inset', '--step-7', '--step-9', '--lc-ctl', '--lc-gap', '--radius-sm',
    '--theme-focus', '--color-accent', '--n200', '--n400', '--n500', '--ctl-face', '--ctl-face-hi', '--head', '--ctl-text', '--ctl-edge', '--btn-hi', '--amber'];
  function pickerAcquire() {
    // As Broadcast's editor makes it: browser pages through the widget host, SHOWAVE Live outputs as inputs.
    const options = { document };
    if (typeof window.showaveInputs === 'function') options.liveInputs = window.showaveInputs;
    if (typeof window.openShowaveInput === 'function') options.openLive = window.openShowaveInput;
    if (window.OpenLiveWidgets && typeof window.OpenLiveWidgets.acquireSource === 'function') options.openBrowser = (config, signal) => window.OpenLiveWidgets.acquireSource(config, signal);
    return window.OpenLiveSourceAcquisition.create(options);
  }
  function pickerLook(doc, dialog) {
    // Broadcast's sheet for the window, once per document; a theme token the other page does not define is Broadcast's.
    if (!doc.querySelector('link[data-showave-source-picker]')) {
      const own = document.querySelector('link[href*="openlive-source-picker.css"]');
      const sheet = doc.createElement('link'); sheet.rel = 'stylesheet'; sheet.href = own ? own.href : 'openlive-source-picker.css'; sheet.setAttribute('data-showave-source-picker', '');
      doc.head.append(sheet);
    }
    try {
      const mine = getComputedStyle(document.documentElement), theirs = doc.defaultView.getComputedStyle(doc.documentElement);
      for (const name of PICKER_VARS) { const v = mine.getPropertyValue(name).trim(); if (v && !theirs.getPropertyValue(name).trim()) dialog.style.setProperty(name, v); }
    } catch (_) { /* the shared theme sheets define them */ }
  }
  function pickerCommitted(entry, records) {
    const scene = sceneOf(entry.key), before = entry.before;
    entry.before = null;
    if (scene && before && before.id === scene.id) {
      // Add Source places on top or fills an empty placement: a placement still holding the same source keeps its id.
      const kept = scene.slots.map((slot, index) => before.ids[index] !== undefined && before.ids[index] === (slot.sourceId || null) ? before.lids[index] : undefined);
      settle(scene, kept);
    }
    const host = shell.mediaHost && shell.mediaHost();
    for (const record of records || []) if (host && record && record.el && ['VIDEO', 'AUDIO'].includes(record.el.tagName)) host.append(record.el);
    try { if (typeof ST.resumeAudio === 'function') ST.resumeAudio(); } catch (_) { /* audio starts on the next gesture */ }
    touch();
    // A callback of a frame that has reloaded throws: it is dropped.
    try { if (entry.onAdded) entry.onAdded({ added: (records || []).length }); } catch (_) { entry.onAdded = null; }
  }
  function openPicker(key, doc, options) {
    const scene = need(key); options = options || {};
    const SP = window.OpenLiveSourcePicker;
    if (!SP || typeof SP.mount !== 'function' || !window.OpenLiveSourceAcquisition) return fail(UNAVAILABLE);
    if (!doc || !doc.body || !doc.defaultView) throw Error('Add Source needs a window to open in.');
    const editing = Number.isInteger(options.editIndex) && !!scene.slots[options.editIndex];      // Properties of a placement (signing-broadcast-docks-2026-11-17)
    if (!editing && scene.slots.length >= 32) return fail(LIMIT_SOURCES, { limit: true });
    let entry = pickers.get(doc);
    if (entry && !entry.dialog.isConnected) { try { entry.picker.destroy(); } catch (_) { /* gone with its page */ } entry = null; }
    if (!entry) {
      entry = { picker: null, dialog: null, key, onAdded: null, before: null };
      const media = navigator.mediaDevices;
      entry.picker = SP.mount({ studio: ST, document: doc, getScene: () => sceneOf(entry.key), acquire: pickerAcquire(),
        devices: () => (media && media.enumerateDevices ? media.enumerateDevices() : Promise.resolve([])),
        liveInputs: typeof window.showaveInputs === 'function' ? window.showaveInputs : () => [],
        requestDeviceAccess: kind => media.getUserMedia({ video: kind === 'video', audio: kind === 'audio' }),
        onCommitted: records => pickerCommitted(entry, records) });
      entry.dialog = [...doc.querySelectorAll('dialog.bc-source-dialog')].pop();
      if (!entry.dialog) { try { entry.picker.destroy(); } catch (_) { /* never shown */ } return fail(UNAVAILABLE); }
      entry.dialog.classList.add('sg-bc-source-dialog');
      pickers.set(doc, entry);
    }
    pickerLook(doc, entry.dialog);
    entry.key = key; entry.onAdded = typeof options.onAdded === 'function' ? options.onAdded : null;
    entry.before = { id: scene.id, lids: metaOf(scene).lids.slice(), ids: scene.slots.map(slot => slot.sourceId || null) };
    if (!entry.picker.open(editing ? { editIndex: options.editIndex, scene } : { type: typeof options.type === 'string' ? options.type : '', existing: !!options.existing,
        opener: options.opener && options.opener.ownerDocument === doc ? options.opener : undefined })) { entry.before = null; return fail('Add Source could not open on this scene. Open it in Broadcast.'); }
    return { ok: true, sceneId: scene.id };
  }
  /* The source kinds of Broadcast's own Add Source, for SHOWAVE Sign's Add source list (signing-add-source-2026-11-17):
     {ok, types: [{id, label, help, category: 'capture' | 'media' | 'graphics', why}]} in Broadcast's order and words. why
     says, in Broadcast's own sentence, when a kind cannot be used on this computer. Plain data only. */
  function pickerTypes() {
    const SP = window.OpenLiveSourcePicker;
    if (!SP || !Array.isArray(SP.catalog)) return fail(UNAVAILABLE);
    return { ok: true, types: SP.catalog.map(entry => {
      let why = '';
      try { const r = typeof SP.availability === 'function' ? SP.availability(entry) : ''; why = typeof r === 'string' ? r : r ? 'Not available on this computer.' : ''; } catch (_) { why = ''; }
      return { id: String(entry.id), label: String(entry.label || entry.id), help: String(entry.help || ''), category: String(entry.category || 'capture'), why };
    }) };
  }
  function closePicker(doc) {
    const entry = doc && pickers.get(doc);
    if (entry && entry.picker.isOpen()) entry.picker.close({ focus: false });
    return { ok: true };
  }
  function pickerOpen(doc) { const entry = doc && pickers.get(doc); return { ok: true, open: !!(entry && entry.picker.isOpen()) }; }

  /* ---------------------------------------------------------------- Broadcast's own docks, in Sign's window
     (signing-broadcast-docks-2026-11-17) SHOWAVE Sign gives elements of its own document; Broadcast's own modules are
     mounted on them here, on Broadcast's own Studio: the Sources dock and the handles on the Preview picture
     (openlive-free-scene.js), the Layer Inspector (openlive-layer-inspector.js) and, where Sign gives them a place, the
     Source tools: Add sources (openlive-source-picker.js's launcher), Effects & Generators (openlive-effects-drawer.js)
     and the media controls. They are Broadcast's code and Broadcast's state: no copy and no adapter. Sign calls refreshDocks to repaint them, because this document is hidden while Sign is in front and
     nothing here ticks by itself. One set per document; a set whose page has gone is let go at the next mount.
       mountDocks(key, doc, {sources, stage, inspector?, launcher?, effects?, media?}, {enabled, change, select, add, open,
         inspect, effects, media}) -> {ok, sceneId, inspector, effects, launcher, media}. The callbacks are Sign's:
         enabled() says whether Sign allows editing now, change() comes after any edit made in these docks,
         select({id, key} | null) when the selected row changes (id: the layer id Sign knows, null for artwork made in
         Broadcast), add() for Add source, open() for what only Broadcast's full editor does, inspect(), effects() and
         media() to bring those parts into view.
       refreshDocks(doc, runtime) -> {ok, key, selection}   runtime: the cheap pass (row states, the stages' pictures)
       selectInDocks(doc, layerId) -> {ok, selected}        unmountDocks(doc) -> {ok}
     Layer ids: a row removed, added, moved or grouped in these docks changes the scene's placements outside this file's
     own calls; metaOf keeps the ids of the placements that still hold their source, so Sign's selection and undo stay. */
  const docks = new WeakMap();        // document -> {key, fs, insp, fx, lx, hosts, on, last}
  // In Broadcast's order. Add Source's sheet holds the rule that draws every source and key icon (.bc-source-icon).
  const DOCK_SHEETS = ['openlive-free-scene.css', 'openlive-effects-drawer.css', 'openlive-creative-toolbar.css', 'openlive-source-picker.css', 'openlive-video-slideshow-controls.css', 'openlive-presentation-source.css'];
  function dockLook(doc, hosts) {
    // Broadcast's own sheets for these docks, once per document; a theme token the other page lacks is Broadcast's.
    for (const name of DOCK_SHEETS) {
      if (doc.querySelector('link[data-showave-dock-sheet="' + name + '"]') || (name === 'openlive-source-picker.css' && doc.querySelector('link[data-showave-source-picker]'))) continue;
      const own = document.querySelector('link[href*="' + name + '"]');
      const sheet = doc.createElement('link'); sheet.rel = 'stylesheet'; sheet.href = own ? own.href : name; sheet.setAttribute('data-showave-dock-sheet', name);
      if (name === 'openlive-source-picker.css') sheet.setAttribute('data-showave-source-picker', '');   // Add Source's window finds it there
      doc.head.append(sheet);
    }
    try {
      const mine = getComputedStyle(document.documentElement), theirs = doc.defaultView.getComputedStyle(doc.documentElement);
      for (const host of [hosts.sources, hosts.inspector, hosts.launcher, hosts.effects, hosts.media, hosts.stage]) {
        if (!host || !host.style) continue;
        for (const name of PICKER_VARS) { const v = mine.getPropertyValue(name).trim(); if (v && !theirs.getPropertyValue(name).trim()) host.style.setProperty(name, v); }
      }
    } catch (_) { /* the shared theme sheets define them */ }
  }
  function dockTell(entry, name, value) {
    const fn = entry.on[name];
    if (typeof fn !== 'function') return undefined;
    try { return fn(value); } catch (_) { entry.on[name] = null; return undefined; }   // a callback of a frame that has reloaded throws: dropped
  }
  function dockSelection(entry) {
    try {
      const scene = sceneOf(entry.key), s = entry.fs.contentSelection();
      if (!scene || !s || s.scene !== scene || !s.row) return null;
      const lids = metaOf(scene).lids;
      const index = typeof s.row.index === 'number' && (s.row.slot || s.row.boundSlot) ? s.row.index : null;
      return { key: String(s.key), index, id: index === null ? null : lids[index] || null };
    } catch (_) { return null; }
  }
  function unmountDocks(doc) {
    const entry = doc && docks.get(doc);
    if (!entry) return { ok: true };
    docks.delete(doc);
    for (const part of [entry.drop, entry.ct, entry.lx, entry.fx, entry.insp, entry.fs]) { try { if (part) part.destroy(); } catch (_) { /* its page has gone */ } }
    return { ok: true };
  }
  function mountDocks(key, doc, hosts, on) {
    const scene = need(key);
    if (!window.OpenLiveFreeScene || typeof window.OpenLiveFreeScene.mount !== 'function') return fail(UNAVAILABLE);
    if (!doc || !doc.body || !doc.defaultView || !hosts || !hosts.sources || !hosts.stage) throw Error('The docks need their places in the window.');
    unmountDocks(doc);
    dockLook(doc, hosts);
    const entry = { key, fs: null, insp: null, fx: null, lx: null, ct: null, drop: null, hosts, on: {}, last: undefined };
    for (const name of ['enabled', 'change', 'select', 'add', 'open', 'inspect', 'effects', 'media', 'tools', 'status']) if (on && typeof on[name] === 'function') entry.on[name] = on[name];
    const withInspector = !!(hosts.inspector && window.OpenLiveLayerInspector && typeof window.OpenLiveLayerInspector.mount === 'function');
    const withEffects = !!(hosts.effects && window.OpenLiveEffectsDrawer && typeof window.OpenLiveEffectsDrawer.mount === 'function');
    const withLauncher = !!(hosts.launcher && window.OpenLiveSourcePicker && typeof window.OpenLiveSourcePicker.mountLauncher === 'function');
    const withMedia = !!hosts.media;
    const withTools = !!(hosts.ctools && window.OpenLiveCreativeToolbar && typeof window.OpenLiveCreativeToolbar.mount === 'function');   // (signing-ctools-2026-11-17)
    const withDrop = !!(window.OpenLiveSourceFileDrop && typeof window.OpenLiveSourceFileDrop.mount === 'function' && window.OpenLiveSourceAcquisition);
    const current = () => sceneOf(entry.key);
    const live = () => !failed && !!shell && !!current() && (typeof entry.on.enabled !== 'function' || dockTell(entry, 'enabled') === true);
    const again = part => { try { if (part) part.refresh(); } catch (_) { /* repainted at the next refresh */ } };
    const changed = () => { touch(); dockTell(entry, 'change'); };
    const picked = () => {
      again(entry.insp); again(entry.fx); again(entry.ct);
      const s = dockSelection(entry), mark = s ? s.id || s.key : null;
      if (mark !== entry.last) { entry.last = mark; dockTell(entry, 'select', s ? { id: s.id, key: s.key } : null); }
    };
    const placed = row => !!row && typeof row.index === 'number' && !!(row.slot || row.boundSlot);
    // A source's Properties: Broadcast's own Add Source window on that placement, in Sign's window.
    const properties = index => { const r = openPicker(entry.key, doc, { editIndex: index, onAdded: changed }); return !!(r && r.ok); };
    const effects = (selection, effectId) => {
      if (!entry.fx || !selection || !placed(selection.row)) return false;
      entry.fs.selectSource(selection.row.index);
      try { entry.fx.show('effects', effectId); } catch (_) { return false; }
      dockTell(entry, 'effects');
      return true;
    };
    entry.fs = window.OpenLiveFreeScene.mount({ studio: ST, root: hosts.sources, stage: hosts.stage, getScene: current, enabled: live, gesturesEnabled: live,
      add: () => { dockTell(entry, 'add'); }, openSources: () => { dockTell(entry, 'add'); },
      openMediaControls: withMedia ? () => { dockTell(entry, 'media'); return true; } : () => false,
      editSource: index => properties(index),
      editContent: row => (placed(row) ? properties(row.index) : (dockTell(entry, 'open'), false)),
      editTransform: () => { picked(); dockTell(entry, 'inspect'); return true; },
      editPart: () => { dockTell(entry, 'open'); return false; },
      externalInspector: withInspector, inspectSelection: () => { picked(); dockTell(entry, 'inspect'); return true; },
      mediaTarget: hosts.media || undefined, onSelection: picked, onChange: changed });
    if (withInspector) {
      entry.insp = window.OpenLiveLayerInspector.mount({ studio: ST, root: hosts.inspector, getSelection: () => entry.fs.contentSelection(), enabled: live,
        openProperties: selection => properties(selection.row.index), openEffects: withEffects ? effects : undefined,
        openContent: selection => (selection && placed(selection.row) ? properties(selection.row.index) : (dockTell(entry, 'open'), false)),
        onChange: () => { again(entry.fs); changed(); } });
    }
    if (withEffects) {
      entry.fx = window.OpenLiveEffectsDrawer.mount({ studio: ST, root: hosts.effects, getScene: current, getSelection: () => entry.fs.contentSelection(), enabled: live,
        onSelectSource: index => { const now = current(), row = now && ST.sceneContents(now).find(item => item.index === index); if (row) entry.fs.selectContent(row.key); },
        onSelectScene: () => {}, onSelectTemplate: () => {},
        onChange: () => { again(entry.fs); again(entry.insp); changed(); } });
    }
    if (withLauncher) {
      // Add sources: Broadcast's list of every kind (search, category, Reuse existing source). A kind opens Broadcast's own
      // Add Source window on it, here in Sign; with Reuse, on the sources already in this app session.
      entry.lx = window.OpenLiveSourcePicker.mountLauncher({ studio: ST, root: hosts.launcher, getScene: current, enabled: live, document: doc,
        getSelection: () => entry.fs.contentSelection(),
        openPicker: options => {
          const o = options || {}, r = openPicker(entry.key, doc, { type: typeof o.type === 'string' ? o.type : '', existing: !!o.existing, opener: o.opener, onAdded: changed });
          if (!r || !r.ok) throw Error((r && r.message) || 'Add Source could not open on this scene.');
          return true;
        } });
    }
    if (withTools) {
      // Broadcast's editing toolbar for the selected layer (Edit, Replace, Stroke, Corners, Crop, Flip, Animate,
      // Transparency, Position, Eraser, BG remover, Undo, Redo), on Sign's strip (signing-ctools-2026-11-17).
      entry.ct = window.OpenLiveCreativeToolbar.mount({ studio: ST, root: hosts.ctools, getSelection: () => entry.fs.selection(), enabled: live,
        visible: () => live() && dockTell(entry, 'tools') !== false, acquire: pickerAcquire(),
        onSource: record => { const host = shell.mediaHost && shell.mediaHost(); if (host && record && record.el && ['VIDEO', 'AUDIO'].includes(record.el.tagName)) host.append(record.el); },
        editArtwork: () => { dockTell(entry, 'open'); return true; },
        onChange: () => { again(entry.fs); again(entry.insp); again(entry.fx); changed(); } });
    }
    if (withDrop) {
      // Files dropped on the Preview picture or on the Sources dock, and Elements, become sources of this scene through
      // Broadcast's own importer (its kinds and its file limit: images, sound, video, PowerPoint, PDF, HTML).
      entry.drop = window.OpenLiveSourceFileDrop.mount({ studio: ST, root: hosts.sources, statusRoot: hosts.sources, previewRoot: hosts.stage, placementCanvas: hosts.stage,
        getScene: current, enabled: live, acquire: pickerAcquire(),
        onCommitted: (records, info) => {
          const host = shell.mediaHost && shell.mediaHost();
          for (const record of records || []) if (host && record && record.el && ['VIDEO', 'AUDIO'].includes(record.el.tagName)) host.append(record.el);
          try { if (typeof ST.resumeAudio === 'function') ST.resumeAudio(); } catch (_) { /* audio starts on the next gesture */ }
          const now = current(), last = records && records.length ? records[records.length - 1] : null;
          if (now && info && info.scene === now && last) { const index = now.slots.findLastIndex(slot => slot.sourceId === last.id); if (index >= 0) entry.fs.selectSource(index); }
          changed();
        },
        onStatus: s => { dockTell(entry, 'status', s ? { message: String(s.message || ''), state: String(s.state || '') } : null); } });
    }
    docks.set(doc, entry);
    again(entry.fs); again(entry.insp); again(entry.fx); again(entry.lx); again(entry.ct);
    return { ok: true, sceneId: scene.id, inspector: !!entry.insp, effects: !!entry.fx, launcher: !!entry.lx, media: withMedia, tools: !!entry.ct, drop: !!entry.drop };
  }
  function refreshDocks(doc, runtime) {
    const entry = doc && docks.get(doc);
    if (!entry) return fail('The docks are not in this window.');
    entry.fs.refresh();
    if (runtime) { if (entry.insp && typeof entry.insp.refreshRuntime === 'function') entry.insp.refreshRuntime(); }
    else { if (entry.insp) entry.insp.refresh(); if (entry.fx) entry.fx.refresh(); if (entry.lx) entry.lx.refresh(); if (entry.ct) entry.ct.refresh(); if (entry.drop) entry.drop.refresh(); }
    return { ok: true, key: entry.key, selection: runtime ? undefined : dockSelection(entry) };
  }
  function selectInDocks(doc, lid) {
    const entry = doc && docks.get(doc), scene = entry && sceneOf(entry.key);
    if (!entry || !scene) return fail('The docks are not in this window.');
    const index = typeof lid === 'string' && lid ? metaOf(scene).lids.indexOf(lid) : -1;
    if (index < 0 || !scene.slots[index]) return { ok: true, selected: false };
    const now = dockSelection(entry);
    if (!now || now.index !== index) entry.fs.selectSource(index);
    return { ok: true, selected: true };
  }

  /* ---------------------------------------------------------------- the T-fader, in Sign's window
     (signing-tfader-2026-11-17) Broadcast's own listen keys and meters (openlive-monitor-audio.js) run here on Broadcast's
     audio engine, on the console Sign gives (Broadcast's T-fader parts and classes, as its panel manager assembles them),
     and the T-bar mixes a scene over Programme by hand on Broadcast's own engine (beginManualTransition,
     setManualTransition), as Broadcast's own T-bar does. Broadcast's console look comes along: its two sheets and the
     T-bar rules written in its page, copied as they are.
       mountConsole(doc, root) -> {ok}       refreshConsole(doc, key?) -> {ok}: meters and listen keys repainted; key: the
       unmountConsole(doc) -> {ok}             Sign scene in Preview, whose sources the Preview meter and listening follow
       beginManual(key, {isCurrent?}) -> {ok, state}   prepares the mix of that scene over Programme
       setManual(amount 0..1) -> {ok, state, taken}    0 returns to Programme, 1 takes the scene (saved in Broadcast)
       cancelManual() -> {ok, state}         manualState() -> {ok, state, programme: key | null}
     state is Broadcast's transitionState(): {state: idle | preparing | manual | fade, progress, ...}. */
  const consoles = new WeakMap();     // document -> {audio, root, previewId}
  const CONSOLE_SHEETS = ['openlive-monitor-audio.css', 'openlive-broadcast-console.css'];
  const CONSOLE_RULES = /\.bc-tbar|\.bc-crossfader|#transitionTbar|#resetTransition|--bc-crossfader/;
  const CONSOLE_VARS = ['--audio-meter-nominal', '--audio-meter-warning', '--audio-meter-error', '--txt-hi', '--line2', '--n500', '--openlive-ui-font-scale'];
  function consoleLook(doc, root) {
    for (const name of CONSOLE_SHEETS) {
      if (doc.querySelector('link[data-showave-console-sheet="' + name + '"]')) continue;
      const own = document.querySelector('link[href*="' + name + '"]');
      const sheet = doc.createElement('link'); sheet.rel = 'stylesheet'; sheet.href = own ? own.href : name; sheet.setAttribute('data-showave-console-sheet', name);
      doc.head.append(sheet);
    }
    // Broadcast's T-bar rules are written in its own page: the ones of the bar, as they are, once per document.
    if (!doc.querySelector('style[data-showave-console-rules]')) {
      const out = [];
      for (const sheet of document.styleSheets) {
        if (!sheet.ownerNode || sheet.ownerNode.tagName !== 'STYLE') continue;
        let rules = null; try { rules = sheet.cssRules; } catch (_) { rules = null; }
        if (rules) for (const rule of rules) if (CONSOLE_RULES.test(rule.cssText)) out.push(rule.cssText);
      }
      const style = doc.createElement('style'); style.setAttribute('data-showave-console-rules', ''); style.textContent = out.join('\n');
      doc.head.append(style);
    }
    try {
      const mine = getComputedStyle(document.documentElement), theirs = doc.defaultView.getComputedStyle(doc.documentElement);
      for (const name of PICKER_VARS.concat(CONSOLE_VARS)) { const v = mine.getPropertyValue(name).trim(); if (v && !theirs.getPropertyValue(name).trim()) root.style.setProperty(name, v); }
    } catch (_) { /* the shared theme sheets define them */ }
  }
  function unmountConsole(doc) {
    const entry = doc && consoles.get(doc);
    if (!entry) return { ok: true };
    consoles.delete(doc);
    try { entry.audio.destroy(); } catch (_) { /* its page has gone */ }
    return { ok: true };
  }
  function mountConsole(doc, root) {
    const MA = window.OpenLiveMonitorAudio;
    if (!MA || typeof MA.mount !== 'function') return fail(UNAVAILABLE);
    if (!doc || !doc.defaultView || !root || root.ownerDocument !== doc) throw Error('The T-fader needs its place in the window.');
    unmountConsole(doc);
    consoleLook(doc, root);
    const audio = MA.mount(root, ST, () => {});
    consoles.set(doc, { audio, root, previewId: undefined });
    audio.render();
    return { ok: true };
  }
  function refreshConsole(doc, key) {
    const entry = doc && consoles.get(doc);
    if (!entry) return fail('The T-fader is not in this window.');
    if (key !== undefined) {
      // The Preview meter and Preview listening follow the Sign scene in Preview, once it is a Broadcast scene.
      const scene = typeof key === 'string' && key ? sceneOf(key) : null, id = scene ? scene.id : null;
      if (id && id !== entry.previewId && typeof ST.setPreviewAudioScene === 'function') ST.setPreviewAudioScene(id);
      entry.previewId = id;
    }
    entry.audio.render();
    return { ok: true };
  }
  async function beginManual(key, options) {
    const scene = need(key), o = options || {};
    if (typeof ST.beginManualTransition !== 'function' || typeof ST.setManualTransition !== 'function') return fail(UNAVAILABLE);
    if (ST.transitionState().state !== 'idle') return fail('Broadcast is finishing another transition. Move the T-bar again in a moment.');
    if ((ST.active() || {}).id === scene.id) return fail('This scene is already on air.');
    // Sign's own check (its Preview still shows this scene) is asked when the bar reaches the end, as Broadcast asks its own.
    const isCurrent = () => { if (failed || !shell || sceneOf(key) !== scene) return false; try { return typeof o.isCurrent !== 'function' || o.isCurrent() === true; } catch (_) { return false; } };
    await ST.beginManualTransition(scene.id, { duration: 0, isCurrent });
    return { ok: true, state: clone(ST.transitionState()) };
  }
  function setManual(amount) {
    const value = Math.max(0, Math.min(1, Number(amount) || 0));
    const state = ST.setManualTransition(value);
    if (value === 0 || value === 1) touch();
    return { ok: true, state: clone(state), taken: value === 1 };
  }
  function cancelManual() { const state = ST.cancelTransition(); touch(); return { ok: true, state: clone(state) }; }
  function manualState() { const a = ST.active(); return { ok: true, state: clone(ST.transitionState()), programme: a ? keyOfScene(a.id) : null }; }

  /* Elements (signing-ctools-2026-11-17): Broadcast's own design library (openlive-design-library.js) opened in Sign's
     window; what it inserts becomes a source of the scene of these docks through Broadcast's importer, as Broadcast's
     Elements does for its Preview. openElements(doc) -> {ok} */
  const ELEMENTS_SHEETS = ['openlive-design-library.css'];
  function openElements(doc) {
    const entry = doc && docks.get(doc), library = window.OpenLiveDesignLibrary;
    if (!entry || !sceneOf(entry.key)) return fail('Put a scene of sources in Preview first.');
    if (!library || typeof library.open !== 'function' || !entry.drop) return fail('The elements library is unavailable in this SHOWAVE version.');
    for (const name of ELEMENTS_SHEETS) {
      if (doc.querySelector('link[data-showave-elements-sheet="' + name + '"]')) continue;
      const own = document.querySelector('link[href*="' + name + '"]');
      const sheet = doc.createElement('link'); sheet.rel = 'stylesheet'; sheet.href = own ? own.href : name; sheet.setAttribute('data-showave-elements-sheet', name);
      doc.head.append(sheet);
    }
    library.open({ document: doc, title: 'Elements', insertLabel: 'Add to Preview', dropTarget: entry.hosts.stage, onInsert: async (asset, placement) => {
      const p = placement || {};
      if (!docks.has(doc) || !sceneOf(entry.key)) throw Error('The scene in Preview changed. Choose the element again.');
      const result = await entry.drop.importFiles([asset.file], Object.assign({}, p, { designAsset: { id: asset.id, source: asset.source, author: asset.author,
        license: asset.license, sourceUrl: asset.sourceUrl, placement: p.mode || 'element' } }));
      if (result && result.cancelled) throw Error('Element import cancelled.');
      if (!result || !result.records || !result.records.length) throw Error((result && result.errors && result.errors[0] && result.errors[0].message) || 'The element was not added. Check the scene in Preview and try again.');
    } });
    return { ok: true };
  }

  /* ---------------------------------------------------------------- pictures */
  /* Broadcast's own paint of the scene into the caller's canvas (ST.renderSceneMonitor), on Broadcast's clock. */
  function paintPreview(canvas, key) {
    try {
      if (failed || !shell || !canvas) return false;
      const scene = sceneOf(key);
      if (!scene) return false;
      ST.renderSceneMonitor(canvas, scene.id, performance.now());
      return true;
    } catch (_) { return false; }
  }
  /* The mapping stages of SHOWAVE Sign (signing-mapping-stages-2026-11-17): Broadcast's own proofs, into the caller's canvas. Nothing is
     committed. paintInput: the source of one layer, whole, before its Input Selection (ST.renderSourceInput; the caller
     gives the canvas the source's shape). paintLayer: one layer alone on the 16:9 canvas, with a draft transform while
     it is dragged (ST.renderCreativeLayer). -> true when a picture was painted. */
  function paintInput(canvas, key, lid) {
    try {
      if (failed || !shell || !canvas) return false;
      const scene = sceneOf(key);
      if (!scene) return false;
      return ST.renderSourceInput(canvas, scene.id, indexOf(scene, lid)) !== false;
    } catch (_) { return false; }
  }
  function paintLayer(canvas, key, lid, draft) {
    try {
      if (failed || !shell || !canvas) return false;
      const scene = sceneOf(key);
      if (!scene) return false;
      const options = { timeMs: performance.now() };
      if (plain(draft)) options.transform = transformOf(clone(draft));
      const result = ST.renderCreativeLayer(canvas, scene.id, 'source:' + indexOf(scene, lid), {}, options);
      return !(result === false || (result && (result.ok === false || result.state === 'failed')));
    } catch (_) { return false; }
  }
  function frameInfo() { try { return failed || !shell ? null : ST.frameInfo('16x9'); } catch (_) { return null; } }
  function programmeCanvas() { const info = frameInfo(); return info ? info.canvas : null; }

  /* ---------------------------------------------------------------- Preview, Take, Programme */
  function programme() {
    const scene = ST.active(), id = (scene && scene.id) || null, state = ST.transitionState();
    // settled: every Sign layer on Programme draws its scene (one made for a take shows a standby card until then).
    let settled = true;
    try {
      for (const slot of (scene && scene.slots) || []) {
        if (!slot.sourceId || slot.hidden) continue;
        const runtime = (typeof ST.programmeMedia === 'function' && ST.programmeMedia(slot.sourceId)) || ST.sources.get(slot.sourceId);
        if (runtime && runtime.sourceType === 'signing' && typeof runtime.runtimeStatus === 'function' && runtime.runtimeStatus().state !== 'ready') settled = false;
      }
    } catch (_) { settled = true; }
    return { ok: true, sceneId: id, key: keyOfScene(id), name: (scene && (scene.programmeLabel || scene.name)) || '', state: state.state, manual: !!state.manual, settled };
  }
  function preview() { const id = shell.getPreview(); return { ok: true, sceneId: id || null, key: keyOfScene(id) }; }
  function setPreview(key) {
    const scene = need(key);
    return shell.setPreview(scene.id) ? { ok: true, sceneId: scene.id } : fail('Broadcast could not show this scene in its Preview. Save the scene configuration in Broadcast, then try again.');
  }
  /* take(key, {mode: 'cut' | 'fade', ms}) -> {ok, message}: Broadcast's own take driver, with this scene's transition. */
  async function take(key, options) {
    const scene = need(key); options = clone(options) || {};
    const mode = options.mode === 'cut' ? 'cut' : 'fade', ms = mode === 'cut' ? 0 : Number(options.ms);
    if (mode === 'fade' && !(ms >= 0 && ms <= 5000)) return fail('Broadcast fades take up to 5 seconds.');
    const result = await shell.take(scene.id, { mode, ms });
    if (!result || result.ok !== true) return fail((result && result.message) || 'Broadcast did not take the scene. Programme is unchanged.');
    return { ok: true, sceneId: scene.id, mode, ms };
  }
  function openEditor(key, options) {
    const scene = need(key); options = clone(options) || {};
    if (!shell.setPreview(scene.id)) return fail('Broadcast could not show this scene in its Preview.');
    const opened = shell.openEditor ? shell.openEditor({ panel: options.panel === 'add' ? 'add' : 'sources' }) : true;
    return { ok: opened !== false, sceneId: scene.id };
  }
  async function cameras() {
    const media = navigator.mediaDevices;
    if (!media || !media.enumerateDevices) return fail('Camera capture is unavailable in this browser.');
    const list = (await media.enumerateDevices()).filter(device => device.kind === 'videoinput');
    return { ok: true, granted: list.some(device => !!device.label), count: list.length, devices: list.filter(device => device.label).map(device => ({ label: device.label })) };
  }

  /* ---------------------------------------------------------------- events */
  function emit(name, detail) {
    for (const fn of [...listeners[name]]) {
      // A callback of a frame that has reloaded throws: it is dropped.
      try { fn(clone(detail)); } catch (_) { listeners[name].delete(fn); }
    }
  }
  function on(name, fn) { if (listeners[name] && typeof fn === 'function') listeners[name].add(fn); return api; }
  function off(name, fn) { if (listeners[name]) listeners[name].delete(fn); return api; }
  function onTransition() {
    if (failed || !shell) return;
    let state; try { state = ST.transitionState(); } catch (_) { return; }
    emit('transition', { state: state.state, manual: !!state.manual, progress: state.progress || 0 });
    const taken = ST.active() || null, id = (taken && taken.id) || null;
    if (state.state !== 'idle' && !takeSeen) { takeSeen = true; lastTaken = taken; }
    if (id !== lastProgramme) { lastProgramme = id; lastTaken = taken; for (const [old] of aliases) if (!onProgramme(old)) aliases.delete(old); emit('programme', programme()); }
    // The same scene taken again, with new layers (sign-pieces-2026-11-18): Sign hears of that take too. Broadcast
    // pins a new Programme picture on every take; until now only a change of scene was told, so Sign's record kept
    // naming the scene that was live before and the audience kept that picture.
    if (state.state === 'idle' && takeSeen) { takeSeen = false; if (id === lastProgramme && taken !== lastTaken) { lastTaken = taken; emit('programme', programme()); } }
  }
  function onVisibility(event) {
    visible = !(event && event.detail && event.detail.active === false);
    if (visible && stale && shell && !failed) { stale = false; try { shell.refresh(); } catch (_) { /* repaints on the next change */ } }
  }

  /* ---------------------------------------------------------------- the shell */
  const STUDIO_NEEDS = ['scenes', 'active', 'createScene', 'removeScene', 'renameScene', 'bind', 'exportSceneSettings', 'addSource', 'addMediaSource', 'insertSceneSources',
    'discardUnplacedSource', 'removeUnusedSource', 'sourceInUse', 'sourceStatus', 'sizeOf', 'freeTransform', 'freeLayers', 'sceneContents', 'updateFreeSource', 'moveFreeLayer',
    'removeFreeSource', 'updateSourceItem', 'duplicateSourceItem', 'reorderSourceItems', 'sourceInputSelection', 'sourceRectNormalized', 'sourcePictureRectNormalized',
    'editCreativeLayer', 'addSourceEffect', 'updateSourceEffect', 'removeSourceEffect', 'moveSourceEffect', 'sourceEffectStatus', 'renderSceneMonitor', 'frameInfo',
    'transitionState', 'takePreviewScene', 'save', 'doc'];
  /* attach({studio, getPreview, setPreview, take, refresh, openEditor, mediaHost}): called once by the Broadcast shell
     after its Studio is mounted. Anything missing fails closed. */
  function attach(given) {
    if (shell || failed) return api;
    try {
      const studio = given && given.studio;
      if (!studio || STUDIO_NEEDS.some(name => typeof studio[name] !== 'function') || !(studio.sources instanceof Map)) throw Error('studio');
      if (['getPreview', 'setPreview', 'take', 'refresh'].some(name => typeof given[name] !== 'function')) throw Error('shell');
      if (!studio.previewWorkflow) throw Error('preview workflow');
      if (!window.OpenLiveSourceAcquisition || typeof window.OpenLiveSourceAcquisition.create !== 'function') throw Error('source acquisition');
      ST = studio; shell = given;
      acquire = window.OpenLiveSourceAcquisition.create({ document });
      lastProgramme = (ST.active() || {}).id || null; lastTaken = ST.active() || null; takeSeen = false;
      visible = window.__showaveWorkspaceActive !== false;
      window.addEventListener('showave:studio-transition', onTransition);
      window.addEventListener('showave:workspace-visibility', onVisibility);
      window.addEventListener('pagehide', () => { for (const name of Object.keys(listeners)) listeners[name].clear(); }, { once: true });
    } catch (error) {
      failed = UNAVAILABLE; shell = null; ST = null;
      try { console.warn('[SHOWAVE Sign bridge] ' + UNAVAILABLE + ' (' + text(error) + ')'); } catch (_) { /* no console */ }
    }
    resolveReady({ ok: !failed, message: failed });
    return api;
  }
  function status() {
    if (failed) return fail(failed, { ready: false, failed: true });
    if (!shell) return fail(NOT_READY, { ready: false, failed: false });
    const draft = window.OpenLiveStudioDraftContext;
    let storageKey = 'openlive.studio.v1';
    try { if (draft && !draft.error && typeof draft.key === 'function') storageKey = draft.key(storageKey); } catch (_) { /* the plain key */ }
    return { ok: true, ready: true, failed: false, previewWorkflow: !!ST.previewWorkflow, running: !!ST.running, raster: clone(RASTER), fps: ST.compositorFps || 0,
      storageKey, visible, scenes: ST.scenes().length, limits: { sources: 32, effects: 16, fadeMs: 5000 } };
  }

  const guarded = fn => (...args) => { try { if (failed) return fail(failed); if (!shell) return fail(NOT_READY); return fn(...args); } catch (error) { return fail(text(error)); } };
  const guardedAsync = fn => async (...args) => { try { if (failed) return fail(failed); if (!shell) return fail(NOT_READY); return await fn(...args); } catch (error) { return fail(text(error)); } };
  const api = {
    version: 1, ready, attach, status,
    materialise: (key, def, options) => failed ? Promise.resolve(fail(failed)) : !shell ? Promise.resolve(fail(NOT_READY)) : materialise(key, def, options),
    update: guarded(update), exportScene: guarded(exportScene), release: guarded(release), links: guarded(listLinks),
    adoptable: guarded(adoptable), linkScene: guarded(linkScene), restoredLink: guarded(restoredLink),
    layers: guarded(layers), addLayer: guardedAsync(addLayer), updateLayer: guardedAsync(updateLayer), remove: guarded(remove), duplicate: guarded(duplicate),
    order: guarded(order), reorder: guarded(reorder), hitTest: guarded(hitTest), reconnect: guardedAsync(reconnect), sourceFile: guardedAsync(sourceFile), configure: guardedAsync(configure), prune: guarded(prune),
    effectCatalog: guarded(effectCatalog), addEffect: guardedAsync(addEffect), updateEffect: guardedAsync(updateEffect), removeEffect: guardedAsync(removeEffect),
    moveEffect: guardedAsync(moveEffect), setEffects: guardedAsync(setEffects),
    paintPreview, paintInput, paintLayer, programmeCanvas, frameInfo,
    preview: guarded(preview), setPreview: guarded(setPreview), take: guardedAsync(take), programme: guarded(programme),
    openEditor: guarded(openEditor), cameras: guardedAsync(cameras),
    openPicker: guarded(openPicker), closePicker: guarded(closePicker), pickerOpen: guarded(pickerOpen), pickerTypes: guarded(pickerTypes),
    mountDocks: guarded(mountDocks), refreshDocks: guarded(refreshDocks), selectInDocks: guarded(selectInDocks), unmountDocks: guarded(unmountDocks),
    mountConsole: guarded(mountConsole), refreshConsole: guarded(refreshConsole), unmountConsole: guarded(unmountConsole),
    beginManual: guardedAsync(beginManual), setManual: guarded(setManual), cancelManual: guarded(cancelManual), manualState: guarded(manualState),
    openElements: guarded(openElements),
    on, off
  };
  return Object.freeze(api);
})();
