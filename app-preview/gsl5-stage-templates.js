/* GSL5 side of the Stage's scene templates and positions (kit stage-templates-20261130, 2026-11-30)
   ==========================================================================
   Loaded with gsl5.html (through the loader at the end of gsl5-preview.js), so it runs in the single GSL5 owner that
   also runs the Stage link (the Library window or SHOWAVE's hidden service frame).

   The Stage's Scenes tab and the Grid Tool's Lights plan send a template or a position already worked out for the
   lights GSL5 has patched (values per light and GSL5 effect specs, from ShowaveLightTemplates). Each plays as GSL5's
   own cue, on a layer of its own:
   - Templates (looks): cues A and B of a "Stage templates" sequence on its own playback. A template is written into
     the cue that is not playing, with its effects (made with autostart off, so they run only while their cue plays),
     and GO fades to it from what is on stage now, so it crossfades from a scene or another template. It lets go of the
     Stage scenes as it starts, and lets go of itself when the Scenes tab goes to a scene (that fade then starts from
     the template on stage), stores a scene, or releases.
   - Positions: cues A and B of a "Stage positions" sequence on a playback ranked above the looks (priority 10). A
     position holds only pan and tilt, so it points the moving heads wherever it says over any look or scene, whose
     colour and level go on as they are, until it is released; then the look's own aim comes back.
   Both play the same in the Stage, the Show and, while GSL5's output is armed, on the real lights, as scenes do.
   Nothing else in the show changes. */
(function installGSL5StageTemplates(global) {
  'use strict';
  if (global.ShowaveGSL5StageTemplates || typeof global.BroadcastChannel !== 'function') return;
  const CHANNEL = 'showave-stage-link-v1', SCENES_PB = 'playback-stage-scenes';
  const LAYERS = Object.freeze({
    template: Object.freeze({ seq: 'sequence-stage-templates', pb: 'playback-stage-templates', cues: ['cue-stage-template-a', 'cue-stage-template-b'], fx: 'effect-stage-template-',
      label: 'Stage templates', prefix: 'Template · ', fallback: 'Template', priority: 0, state: 'templates', result: 'template-result', idKey: 'templateId', noun: 'template' }),
    position: Object.freeze({ seq: 'sequence-stage-positions', pb: 'playback-stage-positions', cues: ['cue-stage-position-a', 'cue-stage-position-b'], fx: 'effect-stage-position-',
      label: 'Stage positions', prefix: 'Position · ', fallback: 'Position', priority: 10, state: 'positions', result: 'position-result', idKey: 'positionId', noun: 'position' })
  });
  let channel = null;
  try { channel = new BroadcastChannel(CHANNEL); } catch (_) { return; }
  const ui = () => global.ShowaveGSL5UI || null, engineOf = () => global.ShowaveGSL5 || null;
  const post = message => { try { channel.postMessage(message); } catch (_) { /* channel closed */ } };
  const clamp01 = v => Math.min(1, Math.max(0, Number(v) || 0));
  const playing = { template: { id: '', name: '', cueId: '' }, position: { id: '', name: '', cueId: '' } };

  /* As after any Stage edit: GSL5's own window repaints once things settle, and the show is saved after a pause. */
  let repaintTimer = 0, saveTimer = 0;
  function settled() {
    clearTimeout(repaintTimer); repaintTimer = setTimeout(() => { const api = ui(); try { if (api && typeof api.render === 'function') api.render(); } catch (_) { /* repaint later */ } }, 350);
    clearTimeout(saveTimer); saveTimer = setTimeout(() => { const api = ui(); try { if (api && typeof api.save === 'function') api.save(); } catch (_) { /* saved with the next edit */ } }, 1500);
  }
  function parts(show, L, create) {
    const engine = engineOf();
    let sequence = show.sequences.find(item => item.id === L.seq) || null;
    if (!sequence && create) sequence = engine.createSequence(show, { id: L.seq, name: L.label, tracking: false });
    if (!sequence) return null;
    let playback = show.playbacks.find(item => item.id === L.pb) || show.playbacks.find(item => item.sequenceId === sequence.id) || null;
    if (!playback && create) playback = engine.assignPlayback(show, { id: L.pb, name: L.label, sequenceId: sequence.id, level: 1, priority: L.priority });
    else if (playback && create && playback.priority !== L.priority) engine.assignPlayback(show, { id: playback.id, name: playback.name, sequenceId: sequence.id, level: playback.level, priority: L.priority });
    return { sequence, playback };
  }
  function activeCue(show, p) {
    if (!p || !p.playback) return '';
    const state = show.runtime && show.runtime.playbacks && show.runtime.playbacks[p.playback.id];
    return state && state.active && state.cursor >= 0 ? p.sequence.cueIds[state.cursor] || '' : '';
  }
  /* What every light shows now, as GSL5 evaluated it: where a fade starts. Only the given attributes when asked. */
  function snapshot(api, only) {
    const show = api.show, source = (api.evaluated && api.evaluated.fixtureValues) || {}, values = {};
    show.fixtures.forEach(fixture => {
      const now = source[fixture.id]; if (!now || typeof now !== 'object') return;
      const keep = only ? only[fixture.id] : null; if (only && !keep) return;
      const clean = {};
      Object.keys(now).forEach(attribute => { if (keep && !(attribute in keep)) return; const v = Number(now[attribute]); if (Number.isFinite(v)) clean[attribute] = clamp01(v); });
      if (Object.keys(clean).length) values[fixture.id] = clean;
    });
    return values;
  }
  function stateMessage(api, L) {
    const show = api && api.show;
    if (!show) return { kind: L.state, source: 'gsl5', active: null };
    const p = parts(show, L, false), cueId = p ? activeCue(show, p) : '', now = playing[L.noun];
    let active = null;
    if (cueId) {
      if (now.cueId === cueId) active = { id: now.id, name: now.name };
      else { const cue = show.cues.find(item => item.id === cueId); active = { id: '', name: String(cue && cue.name || '').replace(L.prefix, '') }; }
    }
    const status = typeof api.status === 'function' ? api.status() : {};
    return { kind: L.state, source: 'gsl5', showId: show.id, active, armed: !!(status && status.bridge && status.bridge.outputting) };
  }
  function cleanValues(show, raw) {
    const known = new Set(show.fixtures.map(f => f.id)), out = {};
    Object.entries(raw && typeof raw === 'object' ? raw : {}).forEach(([fid, attrs]) => {
      if (!known.has(fid) || !attrs || typeof attrs !== 'object') return;
      const clean = {};
      Object.keys(attrs).forEach(attribute => { const v = Number(attrs[attribute]); if (Number.isFinite(v)) clean[attribute] = clamp01(v); });
      if (Object.keys(clean).length) out[fid] = clean;
    });
    return out;
  }
  const KEYS = ['attribute', 'mode', 'waveform', 'base', 'size', 'offset', 'speedBpm', 'direction', 'rateSource', 'rateMultiplier', 'phase', 'spread'];
  function cleanEffect(show, raw) {
    if (!raw || typeof raw !== 'object' || typeof raw.attribute !== 'string' || !raw.attribute) return null;
    const known = new Set(show.fixtures.map(f => f.id));
    const fixtureIds = (Array.isArray(raw.fixtureIds) ? raw.fixtureIds : []).filter(id => typeof id === 'string' && known.has(id));
    if (!fixtureIds.length) return null;
    const spec = { fixtureIds };
    KEYS.forEach(key => { if (raw[key] !== undefined) spec[key] = raw[key]; });
    if (Array.isArray(raw.steps)) spec.steps = raw.steps.slice(0, 64).map(step => ({ value: clamp01(step && step.value), width: Math.max(0.001, Number(step && step.width) || 1), transition: clamp01(step && step.transition) }));
    return spec;
  }
  /* A position holds pan and tilt only (each head of a bar of heads too), whatever was sent: the channels whose job, in
     the light's own profile, is pan or tilt. */
  const POSITION_SEMANTIC = /^(pan|tilt)(-fine)?(-\d+)?(-fine)?$/;
  function positionOnly(show, values) {
    Object.keys(values).forEach(fid => {
      const fixture = show.fixtures.find(f => f.id === fid), profile = fixture && show.profiles.find(p => p.id === fixture.profileId);
      const ok = new Set((profile && profile.channels || []).filter(c => POSITION_SEMANTIC.test(String(c.semantic || c.attribute || ''))).map(c => c.attribute));
      Object.keys(values[fid]).forEach(a => { if (!ok.has(a)) delete values[fid][a]; });
      if (!Object.keys(values[fid]).length) delete values[fid];
    });
    return values;
  }
  function play(api, L, message) {
    const engine = engineOf(), show = api.show;
    let values = cleanValues(show, message.values);
    if (L === LAYERS.position) values = positionOnly(show, values);
    if (!Object.keys(values).length) return { ok: false, message: L === LAYERS.position ? 'None of GSL5\'s lights is a moving head for that position.' : 'None of that template\'s lights are in this GSL5 show.' };
    const p = parts(show, L, true), now = Date.now();
    const current = activeCue(show, p), next = current === L.cues[0] ? L.cues[1] : L.cues[0], slot = next === L.cues[0] ? 'a' : 'b';
    /* The cue written into lets go of its old effects; the one fading out keeps its own until it is replaced. */
    show.effects.filter(effect => String(effect.id).startsWith(`${L.fx}${slot}-`)).map(effect => effect.id).forEach(id => { try { engine.removeEffect(show, id); } catch (_) { /* already gone */ } });
    const name = String(message.name || L.fallback).trim().slice(0, 48) || L.fallback;
    const effectIds = [];
    (Array.isArray(message.effects) ? message.effects : []).slice(0, 48).forEach((raw, index) => {
      const spec = cleanEffect(show, raw); if (!spec) return;
      if (L === LAYERS.position && !POSITION_SEMANTIC.test(spec.attribute)) return;
      const effect = engine.addEffect(show, Object.assign(spec, { id: `${L.fx}${slot}-${index + 1}`, name: `${L.fallback} ${name} · ${spec.attribute}`, autostart: false, enabled: true, startedAt: now }));
      effectIds.push(effect.id);
    });
    const fadeMs = Math.round(Math.min(60000, Math.max(0, Number(message.fadeMs) || 0)));
    /* A template fades from everything on stage; a position from where the beams point now. */
    const from = snapshot(api, L === LAYERS.position ? values : null);
    engine.storeCue(show, { id: next, name: `${L.prefix}${name}`, fadeMs, sequenceId: p.sequence.id, fixtureIds: Object.keys(values), values, effectIds });
    /* A stored scene does not sit under a template: the template fades from it, and the scenes playback lets go.
       A position sits above both and lets go of nothing. */
    if (L === LAYERS.template) {
      const scenes = show.runtime.playbacks && show.runtime.playbacks[SCENES_PB];
      if (scenes && scenes.active && show.playbacks.some(item => item.id === SCENES_PB)) engine.release(show, SCENES_PB);
    }
    if (!(p.playback.level > 0)) engine.setPlaybackLevel(show, p.playback.id, 1, now);
    engine.go(show, p.playback.id, now);
    const state = show.runtime.playbacks[p.playback.id];
    state.cursor = p.sequence.cueIds.indexOf(next); state.active = true; state.startedAt = now; state.fromValues = from;
    playing[L.noun] = { id: String(message[L.idKey] || ''), name, cueId: next };
    settled();
    return { ok: true, cueId: next, effects: effectIds.length };
  }
  function release(api, L) {
    const engine = engineOf(), show = api.show, p = parts(show, L, false);
    if (p && p.playback && activeCue(show, p)) engine.release(show, p.playback.id);
    playing[L.noun] = { id: '', name: '', cueId: '' };
    settled();
    return { ok: true };
  }
  const templateActive = api => { const show = api && api.show, p = show ? parts(show, LAYERS.template, false) : null; return !!(p && activeCue(show, p)); };
  const ROUTES = { 'template-go': [LAYERS.template, 'go'], 'template-release': [LAYERS.template, 'release'], 'position-go': [LAYERS.position, 'go'], 'position-release': [LAYERS.position, 'release'] };

  channel.onmessage = event => {
    const message = event.data || {}, api = ui(), engine = engineOf();
    const ready = api && api.show && engine && typeof engine.storeCue === 'function' && typeof engine.addEffect === 'function';
    if (message.kind === 'templates' || message.kind === 'positions') { if (ready) post(stateMessage(api, message.kind === 'templates' ? LAYERS.template : LAYERS.position)); return; }
    const route = ROUTES[message.kind];
    if (route) {
      const [L, act] = route;
      let result;
      if (!ready) result = { ok: false, message: `GSL5 is not ready for ${L.noun}s yet.` };
      else {
        try { result = act === 'go' ? play(api, L, message) : release(api, L); }
        catch (error) { result = { ok: false, message: error && error.message || `GSL5 refused the ${L.noun}.` }; }
      }
      if (message.requestId) post({ kind: L.result, requestId: message.requestId, result });
      if (ready) post(stateMessage(api, L));
      return;
    }
    /* The Scenes tab's own requests, answered by the Stage link: a template gives way to them. They are handled after
       the link has (a task later), so a stored scene still holds the template's look, and a scene's fade starts from
       the template on stage. A position stays: it sits above scenes as it does above templates. */
    if (!ready || !templateActive(api)) return;
    if (message.kind === 'scene-go') {
      const from = snapshot(api);
      setTimeout(() => {
        try {
          release(api, LAYERS.template);
          const scenes = api.show.runtime.playbacks && api.show.runtime.playbacks[SCENES_PB];
          if (scenes && scenes.active) scenes.fromValues = from;
        } catch (_) { /* the scene plays as the link set it */ }
        post(stateMessage(api, LAYERS.template));
      }, 0);
    } else if (message.kind === 'scene-store' || message.kind === 'scene-update' || message.kind === 'scene-release') {
      setTimeout(() => { try { release(api, LAYERS.template); } catch (_) { /* nothing to let go */ } post(stateMessage(api, LAYERS.template)); }, 0);
    }
  };
  global.ShowaveGSL5StageTemplates = Object.freeze({ channel: CHANNEL, sequence: LAYERS.template.seq, playback: LAYERS.template.pb,
    positions: Object.freeze({ sequence: LAYERS.position.seq, playback: LAYERS.position.pb, priority: LAYERS.position.priority }) });
})(typeof window !== 'undefined' ? window : globalThis);
