/* GSL5 -> SHOWAVE Stage link (showave-stage-preview, 2026-11-15)
   ==========================================================================
   Lets the Stage workspace draw what GSL5 is doing without a second lighting
   runtime. Loaded by gsl5.html, so it runs in whichever single GSL5 owner is
   alive (the external Library window or SHOWAVE's hidden service frame).

   - Streams evaluated fixture attribute values (0..1, the same numbers GSL5's
     own preview folds) at <= 30 Hz, and ONLY while a Stage view has asked in
     the last 2.5 s. Nothing is stored; no DMX frame or universe leaves here.
   - Answers rig requests with the patched fixtures and the profiles they use.
   - Passes Stage edits (move lights, hang lights) to ShowaveGSL5UI.stage, which
     applies GSL5's own guards: output disarmed, one undo step, saved.
   - Takes programmer values and clears from the Stage's Lights panel (stage-lights,
     2026-11-26) into GSL5's programmer, as its own encoders do.
   - Keeps the Stage's scenes (2026-11-27): cues of the "Stage scenes" sequence, stored
     from what is on stage, played with a fade, renamed, updated and deleted.
   - Loads an ACME product chosen from the Stage's light list into the show before
     patching it (2026-11-27).
   - Names lights added from the Stage onward, and takes them out again when the
     Stage undoes adding them (2026-11-28). */
(function installGSL5StageLink(global) {
  'use strict';
  if (global.ShowaveGSL5StageLink || typeof global.BroadcastChannel !== 'function') return;
  const CHANNEL = 'showave-stage-link-v1', FRAME_MS = 33, WATCH_MS = 2500;
  let channel = null, watchUntil = 0, timer = 0, frames = 0, rev = '';
  try { channel = new BroadcastChannel(CHANNEL); } catch (_) { return; }
  const ui = () => global.ShowaveGSL5UI || null;
  const post = message => { try { channel.postMessage(message); } catch (_) { /* channel closed */ } };
  /* After programmer values arrive: GSL5's own window repaints once things settle, and the show is saved after a
     pause, as after an encoder change. */
  let repaintTimer = 0, saveTimer = 0;
  function programmed() {
    clearTimeout(repaintTimer); repaintTimer = setTimeout(() => { const api = ui(); try { if (api && typeof api.render === 'function') api.render(); } catch (_) { /* repaint later */ } }, 350);
    clearTimeout(saveTimer); saveTimer = setTimeout(() => { const api = ui(); try { if (api && typeof api.save === 'function') api.save(); } catch (_) { /* saved with the next edit */ } }, 1500);
  }
  /* Stage scenes (stage-lights step 3, 2026-11-27): full looks stored as cues of one GSL5 sequence, "Stage scenes",
     played on its own playback. A scene is a snapshot of what every light is doing (GSL5's evaluated output), so it
     shows the same wherever it is played: the Stage, the Show, and the real lights while output is armed. */
  const SCENES_SEQ = 'sequence-stage-scenes', SCENES_PB = 'playback-stage-scenes', sceneRevs = new Map();
  const bumpScene = id => sceneRevs.set(id, (sceneRevs.get(id) || 0) + 1);
  function scenesParts(show, create) {
    const engine = global.ShowaveGSL5;
    let sequence = show.sequences.find(item => item.id === SCENES_SEQ) || null;
    if (!sequence && create) sequence = engine.createSequence(show, { id: SCENES_SEQ, name: 'Stage scenes', tracking: false });
    if (!sequence) return null;
    let playback = show.playbacks.find(item => item.id === SCENES_PB) || show.playbacks.find(item => item.sequenceId === sequence.id) || null;
    if (!playback && create) playback = engine.assignPlayback(show, { id: SCENES_PB, name: 'Stage scenes', sequenceId: sequence.id, level: 1 });
    return { sequence, playback };
  }
  function scenesActive(show, parts) {
    if (!parts || !parts.playback) return '';
    const state = show.runtime && show.runtime.playbacks && show.runtime.playbacks[parts.playback.id];
    return state && state.active && state.cursor >= 0 ? parts.sequence.cueIds[state.cursor] || '' : '';
  }
  function scenesSignature(show) {
    const parts = scenesParts(show, false), programmed = Object.keys(show.programmer && show.programmer.values || {}).length;
    if (!parts) return 'none#' + programmed;
    let h = 2166136261;
    const add = text => { for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); } };
    parts.sequence.cueIds.forEach(id => {
      const cue = show.cues.find(item => item.id === id);
      if (cue) add(`${cue.id}|${cue.name}|${cue.fadeMs}|${sceneRevs.get(cue.id) || 0}|${Object.keys(cue.values || {}).length}|${(cue.effectIds || []).join(',')};`);
    });
    add(`@${scenesActive(show, parts)}#${programmed}#${parts.playback ? parts.playback.level : ''}`);
    return (h >>> 0).toString(36);
  }
  function scenesMessage(show) {
    const parts = scenesParts(show, false), flat = v => (v && typeof v === 'object' ? Number(v.value) : Number(v));
    const cues = parts ? parts.sequence.cueIds.map(id => show.cues.find(item => item.id === id)).filter(Boolean).map(cue => ({
      id: cue.id, name: cue.name, fadeMs: cue.fadeMs || 0,
      values: Object.fromEntries(Object.entries(cue.values || {}).map(([fid, attrs]) => [fid, Object.fromEntries(Object.entries(attrs || {}).map(([a, v]) => [a, flat(v)]).filter(([, v]) => Number.isFinite(v)))])),
      effects: (cue.effectIds || []).map(id => { const effect = show.effects.find(item => item.id === id); return effect ? { id: effect.id, attribute: effect.attribute || '' } : null; }).filter(Boolean)
    })) : [];
    return { kind: 'scenes', source: 'gsl5', showId: show.id, sig: scenesSignature(show), active: scenesActive(show, parts), level: parts && parts.playback ? parts.playback.level : 0, cues, programmer: Object.keys(show.programmer && show.programmer.values || {}) };
  }
  /* What every light is doing now, as GSL5 evaluated it: the look a stored scene keeps. */
  function scenesSnapshot(api) {
    const show = api.show, source = (api.evaluated && api.evaluated.fixtureValues) || {}, values = {};
    show.fixtures.forEach(fixture => {
      const now = source[fixture.id]; if (!now || typeof now !== 'object') return;
      const clean = {};
      Object.keys(now).forEach(attribute => { const v = Number(now[attribute]); if (Number.isFinite(v)) clean[attribute] = Math.min(1, Math.max(0, v)); });
      if (Object.keys(clean).length) values[fixture.id] = clean;
    });
    return values;
  }
  /* Goes to one scene, fading from what the scenes playback shows now: GO computes the fade's start from the current
     cue, then the cue it moves to is replaced by the chosen one (GSL5's own timeline jump sets the cursor the same way).
     instant: the fade counts as already done (used right after storing, when the stage already shows the look). */
  function sceneGo(engine, show, parts, cueId, instant) {
    const index = parts.sequence.cueIds.indexOf(cueId); if (index < 0) return false;
    const now = Date.now();
    if (!(parts.playback.level > 0)) engine.setPlaybackLevel(show, parts.playback.id, 1, now);
    engine.go(show, parts.playback.id, now);
    const state = show.runtime.playbacks[parts.playback.id];
    state.cursor = index; state.active = true;
    if (instant) { const cue = show.cues.find(item => item.id === cueId); state.startedAt = now - ((cue && cue.fadeMs) || 0) - ((cue && cue.delayMs) || 0) - 1; }
    return true;
  }
  /* ACME products chosen from the Stage's light list (stage-lights step 4, 2026-11-27): a product this show does not
     have yet is loaded from GSL5's ACME library and added to the show, as GSL5's own library window does, and is then
     patched like any light type the show knows. Refused while output is armed, as every Stage patch is. */
  const acmeToLoad = (api, spec) => {
    const id = String(spec && spec.profileId || '');
    return /^acme-/.test(id) && !(api.show.profiles || []).some(p => p.id === id);
  };
  async function loadAcme(api, id) {
    const library = global.ShowaveGSL5Personalities, engine = global.ShowaveGSL5;
    if (!library || typeof library.getProfile !== 'function' || !engine) throw new Error('GSL5\'s ACME library is not loaded in this window.');
    const status = typeof api.status === 'function' ? api.status() : {};
    if (status && status.bridge && status.bridge.outputting) throw new Error('Disarm physical lighting output in GSL5 before patching lights.');
    const raw = await library.getProfile(id);
    if (!raw || !raw.id) throw new Error('GSL5\'s library has no light ' + id + '.');
    const added = typeof engine.ensureProfile === 'function' ? engine.ensureProfile(api.show, raw) : engine.upsertProfile(api.show, raw);
    if (!added || !added.id) throw new Error('GSL5 could not add ' + id + ' to the show.');
    return added.id;
  }
  /* Lights added from the Stage (stage-lights, adding lights, 2026-11-28). GSL5 patches them as any Stage hang: next
     free address, no clashes, one undo step, refused while output is armed. Lights added one by one are then named
     onward from the lights of the same type already in the show ("HYPERZONE 4", "HYPERZONE 5"), so the patch never
     holds two lights of one name from the Stage. */
  function nameOnward(api, ids) {
    const show = api.show, fresh = new Set(ids || []), engine = global.ShowaveGSL5;
    const byProfile = new Map();
    show.fixtures.forEach(f => { if (fresh.has(f.id)) { if (!byProfile.has(f.profileId)) byProfile.set(f.profileId, []); byProfile.get(f.profileId).push(f); } });
    byProfile.forEach((list, profileId) => {
      const profile = show.profiles.find(p => p.id === profileId) || (engine && engine.profiles && engine.profiles[profileId]) || null;
      const base = String(profile && profile.name || '').trim();
      if (!base) return;
      let top = 0;
      show.fixtures.forEach(o => {
        if (fresh.has(o.id)) return;
        const name = String(o.name || '').trim();
        if (name === base) top = Math.max(top, 1);
        else if (name.startsWith(base + ' ') && /^\d+$/.test(name.slice(base.length + 1))) top = Math.max(top, Number(name.slice(base.length + 1)));
      });
      list.forEach((f, i) => { f.name = `${base} ${top + i + 1}`; });
    });
    try { if (typeof api.render === 'function') api.render(); } catch (_) { /* repainted with the next change */ }
  }
  function patchStage(api, spec) {
    const result = api.stage.patch(spec);
    if (result && result.ok && spec && spec.continueNames) { try { nameOnward(api, result.fixtureIds); } catch (_) { /* the names stay as GSL5 gave them */ } }
    return result;
  }

  function signature(show) {
    let h = 2166136261;
    const add = text => { for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); } };
    show.fixtures.forEach(f => add(`${f.id}|${f.profileId}|${f.name}|${f.universe}.${f.address}|${f.position.x},${f.position.y},${f.position.z};`));
    add(`#${show.profiles.length}#${show.id}`);
    return (h >>> 0).toString(36);
  }
  function rig(api) {
    const show = api.show, engine = global.ShowaveGSL5, used = new Map();
    show.fixtures.forEach(f => {
      if (used.has(f.profileId)) return;
      const profile = show.profiles.find(p => p.id === f.profileId) || (engine && engine.profiles && engine.profiles[f.profileId]) || null;
      if (profile) used.set(f.profileId, profile);
    });
    return {
      kind: 'rig', source: 'gsl5', showId: show.id, rev: signature(show),
      fixtures: show.fixtures.map(f => ({ id: f.id, name: f.name, profileId: f.profileId, universe: f.universe, address: f.address, position: { x: f.position.x, y: f.position.y, z: f.position.z } })),
      profiles: JSON.parse(JSON.stringify([...used.values()]))
    };
  }
  function frame() {
    timer = 0;
    if (Date.now() > watchUntil) return;
    const api = ui();
    if (api && api.show) {
      try {
        const show = api.show, source = (api.evaluated && api.evaluated.fixtureValues) || {}, values = {};
        show.fixtures.forEach(f => { if (source[f.id]) values[f.id] = source[f.id]; });
        if (frames++ % 10 === 0) rev = signature(show);
        const status = typeof api.status === 'function' ? api.status() : {};
        post({ kind: 'frame', source: 'gsl5', showId: show.id, rev, at: Date.now(), values, armed: !!(status && status.bridge && status.bridge.outputting), scenes: scenesSignature(show) });
      } catch (_) { /* keep the link alive through a transient UI error */ }
    }
    timer = setTimeout(frame, FRAME_MS);
  }
  channel.onmessage = event => {
    const message = event.data || {};
    const api = ui();
    if (message.kind === 'watch') { watchUntil = Date.now() + WATCH_MS; if (!timer) frame(); return; }
    if (message.kind === 'rig') { if (api && api.show) post(rig(api)); return; }
    if (message.kind === 'patch' && api && api.show && api.stage && acmeToLoad(api, message.spec)) {
      loadAcme(api, String(message.spec.profileId)).then(profileId => {
        let result;
        try { result = patchStage(api, Object.assign({}, message.spec, { profileId })); }
        catch (error) { result = { ok: false, message: error && error.message || 'GSL5 refused the edit.' }; }
        post({ kind: 'result', requestId: message.requestId, result: result || { ok: false, message: 'GSL5 did not apply the edit.' } });
        if (result && result.ok && api.show) post(rig(api));
      }, error => post({ kind: 'result', requestId: message.requestId, result: { ok: false, message: error && error.message || 'GSL5 could not load that ACME light.' } }));
      return;
    }
    /* The Stage's undo of lights it added (stage-lights, adding lights, 2026-11-28): the lights of that one placement
       leave the patch again, under the same guard as patching. Lights already gone in GSL5 are left out. */
    if (message.kind === 'unpatch') {
      const engine = global.ShowaveGSL5;
      let result;
      if (!api || !api.show || !engine || typeof engine.removeFixtures !== 'function') result = { ok: false, message: 'This GSL5 cannot take Stage edits yet.' };
      else {
        const status = typeof api.status === 'function' ? api.status() : {};
        const known = new Set(api.show.fixtures.map(f => f.id));
        const ids = (Array.isArray(message.fixtureIds) ? message.fixtureIds : []).filter(id => typeof id === 'string' && known.has(id));
        if (status && status.bridge && status.bridge.outputting) result = { ok: false, message: 'Disarm physical lighting output in GSL5 before removing lights.' };
        else if (!ids.length) result = { ok: true, count: 0 };
        else {
          try { result = { ok: true, count: engine.removeFixtures(api.show, ids) }; programmed(); }
          catch (error) { result = { ok: false, message: error && error.message || 'GSL5 refused the edit.' }; }
        }
      }
      post({ kind: 'result', requestId: message.requestId, result });
      if (result.ok && api && api.show) post(rig(api));
      return;
    }
    if (message.kind === 'place' || message.kind === 'patch') {
      let result;
      if (!api || !api.stage) result = { ok: false, message: 'This GSL5 cannot take Stage edits yet.' };
      else {
        try { result = message.kind === 'place' ? api.stage.place(message.positions, message.reason) : patchStage(api, message.spec); }
        catch (error) { result = { ok: false, message: error && error.message || 'GSL5 refused the edit.' }; }
      }
      post({ kind: 'result', requestId: message.requestId, result: result || { ok: false, message: 'GSL5 did not apply the edit.' } });
      if (result && result.ok && api && api.show) post(rig(api));
    }
    if (message.kind === 'program' || message.kind === 'program-clear') {
      const engine = global.ShowaveGSL5;
      let result;
      if (!api || !api.show || !engine || typeof engine.setProgrammerValue !== 'function') result = { ok: false, message: 'GSL5 is not ready to take programmer values yet.' };
      else {
        try {
          const show = api.show, known = new Set(show.fixtures.map(f => f.id));
          const ids = (Array.isArray(message.fixtureIds) ? message.fixtureIds : []).filter(id => typeof id === 'string' && known.has(id));
          if (!ids.length) result = { ok: false, message: 'Those lights are not in this GSL5 show.' };
          else {
            if (message.select !== false) engine.selectFixtures(show, { fixtureIds: ids, mode: 'replace' });
            if (message.kind === 'program') {
              const values = {};
              ids.forEach(id => {
                const raw = message.values && message.values[id], clean = {};
                if (raw && typeof raw === 'object') Object.keys(raw).forEach(attribute => { const v = Number(raw[attribute]); if (Number.isFinite(v)) clean[attribute] = Math.min(1, Math.max(0, v)); });
                if (Object.keys(clean).length) values[id] = clean;
              });
              if (Object.keys(values).length) engine.setProgrammerValue(show, Object.keys(values), values);
            } else engine.clearProgrammer(show, Object.assign({ fixtureIds: ids, keepSelection: true, selection: false }, Array.isArray(message.attributes) && message.attributes.length ? { attributes: message.attributes } : {}));
            result = { ok: true, count: ids.length };
            programmed();
          }
        } catch (error) { result = { ok: false, message: error && error.message || 'GSL5 refused the values.' }; }
      }
      if (message.requestId) post({ kind: 'program-result', requestId: message.requestId, result });
    }
    if (typeof message.kind === 'string' && (message.kind === 'scenes' || message.kind.startsWith('scene-'))) {
      const engine = global.ShowaveGSL5;
      let result = null;
      if (!api || !api.show || !engine || typeof engine.storeCue !== 'function') result = { ok: false, message: 'GSL5 is not ready for scenes yet.' };
      else if (message.kind === 'scenes') { post(scenesMessage(api.show)); return; }
      else {
        try {
          const show = api.show, store = message.kind === 'scene-store' || message.kind === 'scene-update';
          const parts = scenesParts(show, message.kind === 'scene-store');
          const inScenes = id => parts && parts.sequence.cueIds.includes(id);
          const cue = message.cueId ? show.cues.find(item => item.id === message.cueId && inScenes(item.id)) || null : null;
          if (!parts) result = { ok: false, message: 'There are no Stage scenes yet.' };
          else if (store) {
            const values = scenesSnapshot(api);
            if (message.kind === 'scene-update' && !cue) result = { ok: false, message: 'That scene is no longer in GSL5.' };
            else if (!Object.keys(values).length) result = { ok: false, message: 'Nothing is on stage to store.' };
            else {
              const name = String(message.name || (cue ? cue.name : `Scene ${parts.sequence.cueIds.length + 1}`)).trim().slice(0, 64) || 'Scene';
              const fadeMs = Math.round(Math.min(600000, Math.max(0, Number(message.fadeMs) || 0)));
              const stored = engine.storeCue(show, { id: cue ? cue.id : undefined, name, fadeMs: cue ? cue.fadeMs : fadeMs, sequenceId: parts.sequence.id, fixtureIds: show.fixtures.map(f => f.id), values });
              bumpScene(stored.id);
              /* The look now lives in the scene: the Programmer lets go of it and the scene shows it, without a fade. */
              engine.clearProgrammer(show, { selection: false, keepSelection: true });
              sceneGo(engine, show, parts, stored.id, true);
              result = { ok: true, cueId: stored.id, name: stored.name };
            }
          } else if (message.kind === 'scene-release') {
            if (parts.playback) engine.release(show, parts.playback.id);
            result = { ok: true };
          } else if (!cue) result = { ok: false, message: 'That scene is no longer in GSL5.' };
          else if (message.kind === 'scene-go') {
            if (message.fadeMs != null && Number.isFinite(Number(message.fadeMs))) cue.fadeMs = Math.round(Math.min(600000, Math.max(0, Number(message.fadeMs))));
            sceneGo(engine, show, parts, cue.id, false);
            result = { ok: true, cueId: cue.id };
          } else if (message.kind === 'scene-rename') {
            const name = String(message.name || '').trim().slice(0, 64);
            if (!name) result = { ok: false, message: 'A scene needs a name.' };
            else { cue.name = name; bumpScene(cue.id); result = { ok: true }; }
          } else if (message.kind === 'scene-delete') {
            const state = parts.playback && show.runtime.playbacks[parts.playback.id], index = parts.sequence.cueIds.indexOf(cue.id);
            if (scenesActive(show, parts) === cue.id && parts.playback) engine.release(show, parts.playback.id);
            parts.sequence.cueIds.splice(index, 1);
            if (state && state.active && state.cursor > index) state.cursor -= 1;
            if (!show.sequences.some(item => item.cueIds.includes(cue.id))) show.cues.splice(show.cues.indexOf(cue), 1);
            sceneRevs.delete(cue.id);
            result = { ok: true };
          } else result = { ok: false, message: 'GSL5 does not know that scene request.' };
        } catch (error) { result = { ok: false, message: error && error.message || 'GSL5 refused the scene change.' }; }
      }
      if (message.requestId) post({ kind: 'scene-result', requestId: message.requestId, result });
      if (result && result.ok && api && api.show) { programmed(); post(scenesMessage(api.show)); }
    }
  };
  global.ShowaveGSL5StageLink = Object.freeze({ channel: CHANNEL });
})(window);
