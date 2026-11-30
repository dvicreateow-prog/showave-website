/* SHOWAVE saved channels: the main Broadcast destination rows for this
   Windows user, kept by the local helper (/api/saved-channels) so a restart
   does not wipe them. Rows are allow-listed here and again by the helper:
   names, On/Off, orientation, broadcast details, service and the ids of saved
   sign-ins and ingests. Descriptions may have links; receiver URLs, stream
   keys and bearer tokens are never sent. A WHIP URL or an
   ingest the helper could not save stays in this session, and its row is
   saved Off. Independent Studio drafts stay session-only.

   The desktop app and the browser app share one saved list. A save names the
   generation and revision it was based on; the helper refuses anything older
   and this window then shows the newer list instead of overwriting it. That
   base lives in the session-memory store next to the routes, so every window
   or tab that inherits the routes inherits their base too. Writes carry the
   token only a same-origin read returns. The same module owns "Forget saved
   channels & sign-ins". Nothing is sent until Go Live: restoring a row never
   starts it. */
window.OpenLiveSavedChannels = (() => {
'use strict';

const ROUTE = '/api/saved-channels';
const FORGET_ROUTE = '/api/saved-setup/forget';
const SYNC_KEY = 'showave.saved-channels.sync.v1';
const READ_TIMEOUT = 4000;
const KEEPALIVE_BYTES = 60 * 1024;
const ID = /^[A-Za-z0-9_.:@-]{1,160}$/;
const TRANSPORT = /^[A-Z][A-Z0-9_]{1,39}$/;
const PROVIDER = /^[a-z0-9_-]{1,40}$/;
const PLATFORM = /^[A-Za-z0-9_-]{1,40}$/;
const ENDPOINT_REF = /^ep_[0-9a-f]{16}$/;
const SERVICE_KEY = /^[A-Za-z0-9_.:@/ -]{1,240}$/;
const URLISH = /[A-Za-z][A-Za-z0-9+.-]*:\/\//;
const CONTROL = /[\u0000-\u001f\u007f]/g;
const DESCRIPTION_CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;
const own = (value, key) => Object.prototype.hasOwnProperty.call(value, key);

function sanitizeDetails(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const details = {};
  for (const [field, limit, controls] of [
    ['title', 140, CONTROL], ['description', 5000, DESCRIPTION_CONTROL]
  ]) {
    if (own(value, field) && typeof value[field] === 'string')
      details[field] = Array.from(value[field].replace(controls, '')).slice(0, limit).join('');
  }
  if (own(value, 'privacy') && ['', 'public', 'unlisted', 'private'].includes(value.privacy))
    details.privacy = value.privacy;
  return details;
}

const text = value => typeof value === 'string' ? value : '';
const idOrNull = value => {
  if (value == null || value === '') return null;
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return value;
  return typeof value === 'string' && ID.test(value) ? value : undefined;
};

function sanitizeRow(d) {
  if (!d || typeof d !== 'object' || !ID.test(text(d.id))) return null;
  const transport = text(d.transport) || 'ST_DISABLED';
  if (!TRANSPORT.test(transport)) return null;
  const accountId = idOrNull(d.accountId), channelId = idOrNull(d.channelId);
  if (accountId === undefined || channelId === undefined) return null;
  const channel = !!accountId && transport === 'ST_HELPER_RTMP';
  const endpointRef = !channel && ENDPOINT_REF.test(text(d.endpointRef)) ? d.endpointRef : '';
  // A row whose receiver cannot come back after a restart is saved Off.
  const receiverReturns = channel || (transport === 'ST_HELPER_RTMP' ? !!endpointRef : transport !== 'ST_ENDPOINT');
  const name = text(d.name).replace(CONTROL, '').slice(0, 200);
  const serviceKey = text(d.serviceKey);
  const platformId = d.platformId == null || d.platformId === '' ? null
    : (typeof d.platformId === 'number' && Number.isSafeInteger(d.platformId)) ||
      (typeof d.platformId === 'string' && PLATFORM.test(d.platformId)) ? d.platformId : null;
  const row = {
    id: d.id,
    name: URLISH.test(name) ? 'Destination' : name,
    enabled: d.enabled === true && receiverReturns,
    orientation: d.orientation === 'portrait' ? 'portrait' : 'landscape',
    transport,
    serviceKey: SERVICE_KEY.test(serviceKey) && !URLISH.test(serviceKey) ? serviceKey : '',
    platformId,
    accountId,
    channelId,
    provider: PROVIDER.test(text(d.provider)) ? d.provider : null,
    endpointRef
  };
  if (d.extra && typeof d.extra === 'object' && typeof d.extra.madeForKids === 'boolean')
    row.extra = { madeForKids: d.extra.madeForKids };
  if (own(d, 'streamDetails')) {
    const details = sanitizeDetails(d.streamDetails);
    if (details !== undefined) row.streamDetails = details;
  }
  return row;
}

const pristine = row => !row.accountId && !row.endpointRef && row.transport === 'ST_DISABLED' &&
  (!row.serviceKey || row.serviceKey === 'ST_DISABLED') && /^Destination\s+\d+$/i.test(row.name.trim());

/* The list exactly as it is saved: allow-listed rows, and an untouched
   starter slot saved as no channels at all. */
function savedForm(rows) {
  const out = [], seen = new Set();
  let skipped = 0;
  for (const d of Array.isArray(rows) ? rows : []) {
    const row = sanitizeRow(d);
    if (!row || seen.has(row.id)) { skipped++; continue; }
    seen.add(row.id); out.push(row);
  }
  return { rows: out.every(pristine) ? [] : out, skipped };
}
const savedJson = rows => JSON.stringify(savedForm(rows).rows);
const restorable = rows => savedForm(rows).rows.map(row => Object.assign({ url:'' }, row));
const slim = doc => ({ generation: doc.generation || null, revision: doc.revision || 0,
  rows: Array.isArray(doc.rows) ? doc.rows : [], forgotten: !!doc.forgotten });

/* Sync base. Each window keeps its own, because each window keeps its own
   route rows; a sibling tab moving its base must never move this one. It is
   mirrored into the session-memory store only so a window opened later, which
   inherits the routes, can inherit the matching base (see attach). */
const blankSync = () => ({ known:false, generation:null, revision:0, lastSynced:null, pendingAdopt:null });
let windowSync = null;
function readFacade() {
  try {
    const value = JSON.parse(localStorage.getItem(SYNC_KEY) || 'null');
    if (value && typeof value === 'object' && !Array.isArray(value)) return Object.assign(blankSync(), value);
  } catch (_) { /* a damaged base reads as unknown */ }
  return blankSync();
}
const readSync = () => Object.assign(blankSync(), windowSync || readFacade());
function writeSync(patch) {
  const next = Object.assign(readSync(), patch);
  windowSync = next;
  try { localStorage.setItem(SYNC_KEY, JSON.stringify(next)); } catch (_) { /* memory store only */ }
  return next;
}
const sentence = value => { const text = String(value || '').trim(); return /[.!?]$/.test(text) ? text : text + '.'; };
function remember(doc, rows) {
  return writeSync({ known:true,
    generation: typeof doc.generation === 'string' && doc.generation ? doc.generation : null,
    revision: Number.isSafeInteger(doc.revision) && doc.revision >= 0 ? doc.revision : 0,
    lastSynced: savedJson(rows !== undefined ? rows : doc.rows), pendingAdopt: null });
}

let setupToken = '', channelDetailsSupported = false;
const requestSize = body => typeof TextEncoder === 'function'
  ? new TextEncoder().encode(body).byteLength : body.length * 3;
async function call(method, route, body, timeout) {
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeout || READ_TIMEOUT) : 0;
  try {
    const headers = {};
    if (body) { headers['Content-Type'] = 'application/json'; headers['X-SHOWAVE-Setup-Token'] = setupToken; }
    const json = body ? JSON.stringify(body) : undefined;
    // A small save already in flight can finish when its tab closes. Larger
    // documents use an ordinary request: browsers reject keepalive over 64 KiB.
    const keepalive = method === 'POST' && route === ROUTE && json && requestSize(json) <= KEEPALIVE_BYTES;
    const response = await fetch(route, { method, cache:'no-store', credentials:'same-origin',
      headers, body: json, keepalive: !!keepalive, signal: controller ? controller.signal : undefined });
    let data = null;
    try { data = await response.json(); } catch (_) { /* reported by status */ }
    data = data && typeof data === 'object' ? data : {};
    if (method === 'GET' && typeof data.token === 'string') setupToken = data.token;
    if (response.ok && route === ROUTE) channelDetailsSupported = data.channelDetailsSupported === true;
    return { ok: response.ok, status: response.status, data };
  } catch (error) {
    return { ok:false, status:0, data:{ error: error && error.name === 'AbortError'
      ? 'the SHOWAVE helper did not answer in time' : 'the SHOWAVE helper is not reachable' } };
  } finally { clearTimeout(timer); }
}
async function post(route, body, timeout) {
  let result = await call('POST', route, body, timeout);
  if (result.status === 403 && result.data.tokenRequired) {
    // A stale token: read once, then retry once. If the read itself fails,
    // its reason (for example a helper module that did not load) is the news.
    const read = await call('GET', ROUTE);
    if (read.ok && route === ROUTE && !channelDetailsSupported &&
        Array.isArray(body.rows) && body.rows.some(row => own(row, 'streamDetails')))
      return { ok:false, status:503, data:{ error:'Restart SHOWAVE to finish enabling saved channel details' } };
    result = read.ok ? await call('POST', route, body, timeout) : read;
  }
  return result;
}

// Read early so the saved list is ready before Studio's first channel refresh.
const initialRead = call('GET', ROUTE);
const moduleStartedAt = Date.now();
let resolveRestored;
const restoring = new Promise(resolve => { resolveRestored = resolve; });
setTimeout(() => resolveRestored(), READ_TIMEOUT + 1000);

let host = null, timer = 0, flushing = null, again = false, finalRequested = false,
  lastFocusRead = 0, forgetting = false;

const notes = {
  forgotten: 'Saved channels and sign-ins were forgotten in the other SHOWAVE app.',
  conflict: 'The saved channels were changed in the other SHOWAVE app, so this window now shows that version. Make your change again if you still need it.',
  updated: 'Channels updated from the other SHOWAVE app.',
  restored: 'Saved channels restored.'
};

function adoptServer(doc, reason) {
  if (savedJson(doc.rows) === savedJson(host.rows())) { remember(doc); return true; }
  if (!host.replace(restorable(doc.rows))) {
    writeSync({ pendingAdopt: { doc: slim(doc), reason } });
    host.note(reason === 'forgotten'
      ? 'The saved setup was forgotten. This window keeps its channels until it is idle, and does not save them.'
      : reason === 'restored'
        ? 'Saved channels will be restored when this window is idle.'
        : 'The saved channels changed in the other SHOWAVE app. This window switches to that version when it is idle.');
    return false;
  }
  remember(doc);
  host.note(notes[reason] || notes.updated);
  if (reason === 'forgotten' && typeof host.afterForget === 'function') host.afterForget();
  else refreshCatalogue();          // adopted rows may name channels connected elsewhere
  return true;
}

/* Adopt the saved list but keep this window's rows that it does not hold (by
   id, account channel or saved ingest). The base becomes the saved list and
   the union is saved next, against the helper's real revision. False when
   this window has nothing extra to keep. */
function mergeExtras(doc, lead) {
  const theirs = savedForm(doc.rows).rows;
  const held = row => theirs.some(saved => saved.id === row.id ||
    (row.accountId && saved.accountId === row.accountId && String(saved.channelId) === String(row.channelId)) ||
    (row.endpointRef && saved.endpointRef === row.endpointRef));
  // An untouched starter slot is not a channel worth keeping.
  const extra = savedForm(host.rows()).rows.filter(row => !pristine(row) && !held(row));
  if (!extra.length) return false;
  if (host.busy() || !host.replace(restorable(doc.rows).concat(
      host.rows().filter(d => extra.some(row => row.id === d.id))))) {
    writeSync({ pendingAdopt: { doc: slim(doc), reason:'merge' } });
    host.note('Saved channels will be combined with this window’s when it is idle.');
    return true;
  }
  remember(doc);
  host.note(lead + ' Kept from this window: ' + extra.map(row => row.name || 'Destination').join(', ') + '.');
  refreshCatalogue();
  changed();
  return true;
}

function applyPending(pending) {
  if (pending.reason === 'merge') {
    if (!mergeExtras(pending.doc, 'Saved channels restored.')) adoptServer(pending.doc, 'restored');
    return;
  }
  adoptServer(pending.doc, pending.reason);
}

/* The first successful read in a window that never learned a base. */
function lateRead(doc) {
  const theirs = savedJson(doc.rows), mine = savedJson(host.rows());
  // A Forget made after this window opened forgets its rows too; rows made
  // after an older Forget are new and are saved.
  if (doc.forgotten && Number(doc.forgottenAt) * 1000 > moduleStartedAt && mine !== '[]') {
    adoptServer(doc, 'forgotten');
    return;
  }
  if (theirs === mine) { remember(doc); return; }
  if (theirs === '[]') { remember(doc); changed(); return; }   // nothing saved yet: save these
  if (!mergeExtras(doc, 'Saved channels restored.')) adoptServer(doc, doc.forgotten ? 'forgotten' : 'restored');
}

function conflict(doc) {
  if (doc.conflict !== 'forgotten' && savedJson(doc.rows) === savedJson(host.rows())) {
    remember(doc);                // the helper already holds exactly this list
    return;
  }
  // Both apps started with nothing saved and the other saved first: offer
  // this window's rows alongside the other app's instead of dropping them.
  const state = readSync();
  if (doc.conflict === 'changed' && (state.generation === null || state.lastSynced === '[]') &&
      mergeExtras(doc, 'The other SHOWAVE app saved channels too.')) return;
  adoptServer(doc, doc.conflict === 'forgotten' ? 'forgotten' : 'conflict');
}

let lastStoreNote = '', lastCatalogue = 0;
function showStoreNotes(doc) {
  const text = Array.isArray(doc.storeNotes)
    ? doc.storeNotes.filter(note => typeof note === 'string' && note).join(' ') : '';
  if (text && text !== lastStoreNote) host.note(text);
  lastStoreNote = text;
}
function refreshCatalogue() {
  if (!host || typeof host.refreshCatalogue !== 'function') return;
  const now = Date.now();
  if (now - lastCatalogue < 10000) return;
  lastCatalogue = now;
  host.refreshCatalogue();
}

function flush(final) {
  clearTimeout(timer); timer = 0;
  if (!host || host.independent) return Promise.resolve();
  if (flushing) { again = true; finalRequested = finalRequested || !!final; return flushing; }
  flushing = (async () => {
    let state = readSync();
    if (!state.known) {
      await restoring;
      state = readSync();
      if (!state.known) {
        const read = await call('GET', ROUTE);
        if (!read.ok) return;
        lateRead(read.data);
        state = readSync();
        if (!state.known || state.pendingAdopt) return;
      }
    }
    if (state.pendingAdopt) {
      if (!host.busy()) applyPending(state.pendingAdopt);
      return;
    }
    const { rows, skipped } = savedForm(host.rows());
    const json = JSON.stringify(rows);
    if (json === state.lastSynced) return;
    const hasDetails = rows.some(row => own(row, 'streamDetails'));
    if (hasDetails && !channelDetailsSupported) {
      // Updating UI files does not restart an already open desktop helper.
      // An older helper accepts rows but silently drops unfamiliar fields.
      // Re-read to notice a helper restarted since our first read, then stop
      // before writing when it still cannot persist the authored details.
      await call('GET', ROUTE);
      if (!channelDetailsSupported) {
        host.note('Restart SHOWAVE to finish enabling saved channel details. These changes are kept in this session but have not been saved for next time.');
        return;
      }
    }
    const body = { rows, generation: state.generation, revision: state.revision };
    // Unload uses the same revision-checked request. Small bodies keep going
    // through keepalive; a large final body remains best effort. Never race a
    // newer edit against an older in-flight save using the same revision.
    const result = await post(ROUTE, body, 8000);
    if (result.ok) {
      if (hasDetails && result.data.channelDetailsSupported !== true) {
        host.note('Restart SHOWAVE to finish enabling saved channel details. The helper did not confirm saving these details; they are kept in this session.');
        return;
      }
      remember(result.data, rows);
      if (skipped) host.note(skipped + ' channel' + (skipped === 1 ? ' was' : 's were') +
        ' not saved for next time because ' + (skipped === 1 ? 'it has' : 'they have') + ' an unexpected format.');
      return;
    }
    if (result.status === 409) { conflict(result.data); return; }
    host.note(sentence('Channels were not saved for next time: ' + (result.data.error || 'the helper refused them')) +
      ' They stay in this session.');
  })().finally(() => {
    flushing = null;
    if (again) {
      again = false;
      const finishNow = finalRequested; finalRequested = false;
      if (finishNow) flush(true);
      else changed();
    }
  });
  return flushing;
}

function changed() {
  if (!host || host.independent) return;
  clearTimeout(timer);
  timer = setTimeout(() => { flush(false); }, 400);
}

async function refreshFromHelper() {
  if (!host || host.independent) return;
  if (flushing || timer || host.busy()) {
    if (timer && !host.busy()) flush(false);
    return;
  }
  const now = Date.now();
  if (now - lastFocusRead < 2000) return;
  lastFocusRead = now;
  const pending = readSync().pendingAdopt;
  if (pending) { applyPending(pending); return; }
  const read = await call('GET', ROUTE);
  if (!read.ok || !host || flushing || timer || host.busy()) return;
  const doc = read.data, state = readSync();
  showStoreNotes(doc);
  // The channel list itself may have changed in the other app (a new sign-in).
  refreshCatalogue();
  if (!state.known) { lateRead(doc); return; }
  // Local edits not yet saved go to the helper, which decides on conflicts.
  // This precedes the same-version fast path so a failed POST can retry when
  // the user returns, even when nobody else has changed the saved list.
  if (savedJson(host.rows()) !== state.lastSynced) return flush(false);
  if (doc.generation === state.generation && doc.revision === state.revision) return;
  adoptServer(doc, doc.forgotten && doc.generation !== state.generation ? 'forgotten' : 'updated');
}

function forgetSummary(result) {
  const parts = ['Forgot the saved channels, stream keys and sign-ins for this Windows user.'];
  const accounts = Array.isArray(result.accounts) ? result.accounts : [];
  const revoked = accounts.filter(row => row && row.revoked === true).length;
  if (revoked) parts.push('Access was cancelled at the provider for ' + revoked +
    ' account' + (revoked === 1 ? '' : 's') + '.');
  accounts.forEach(row => {
    if (row && (row.error || row.note)) parts.push(String(row.error || row.note));
  });
  if (result.revocationUnknown)
    parts.push('The answer about cancelling access at the provider was lost; check your account’s connected apps if that matters.');
  return parts.join(' ');
}

function openForgetDialog() {
  if (!host || forgetting || host.busy()) {
    if (host && !forgetting) host.note('Stop streaming, and finish any sign-in, before forgetting the saved setup.');
    return;
  }
  const doc = document;
  if (!doc.getElementById('showaveForgetStyle')) {
    const style = doc.createElement('style');
    style.id = 'showaveForgetStyle';
    style.textContent = 'dialog.showave-forget::backdrop{background:rgba(0,0,0,.55)}';
    doc.head.appendChild(style);
  }
  const dialog = doc.createElement('dialog');
  dialog.className = 'showave-forget';
  dialog.setAttribute('aria-labelledby', 'showaveForgetTitle');
  dialog.setAttribute('aria-describedby', 'showaveForgetText');
  // Page resets zero dialog margins; restore the centred modal box explicitly.
  dialog.style.cssText = 'margin:auto;inset:0;box-sizing:border-box;width:min(460px,calc(100vw - 32px));' +
    'max-height:calc(100vh - 32px);overflow:auto;padding:18px 20px;border:1px solid var(--line,#556);' +
    'background:var(--panel,#1b1e24);color:var(--txt,#e8eaf0);font:13px/1.5 Segoe UI,system-ui,sans-serif';
  const form = doc.createElement('form');
  form.method = 'dialog';
  const title = doc.createElement('h2');
  title.id = 'showaveForgetTitle';
  title.style.cssText = 'margin:0 0 8px;font-size:15px';
  title.textContent = 'Forget saved channels and sign-ins?';
  const body = doc.createElement('p');
  body.id = 'showaveForgetText';
  body.style.margin = '0 0 10px';
  body.textContent = 'This removes the saved Broadcast channels, the saved RTMP stream keys and the ' +
    'connected account sign-ins for this Windows user, in both the SHOWAVE desktop app and the browser ' +
    'app. Nothing on your channels themselves is deleted.';
  const label = doc.createElement('label');
  label.style.cssText = 'display:flex;gap:8px;align-items:flex-start;margin:0 0 6px';
  const revoke = doc.createElement('input');
  revoke.type = 'checkbox'; revoke.checked = true; revoke.id = 'showaveForgetRevoke';
  const labelText = doc.createElement('span');
  labelText.textContent = 'Also cancel SHOWAVE’s access at Google (YouTube)';
  label.append(revoke, labelText);
  const hint = doc.createElement('p');
  hint.style.cssText = 'margin:0 0 14px;opacity:.8';
  hint.textContent = 'You can connect again at any time. YouTube will then ask you to Allow once more.';
  const actions = doc.createElement('div');
  actions.style.cssText = 'display:flex;gap:8px;justify-content:flex-end';
  const cancel = doc.createElement('button');
  cancel.type = 'submit'; cancel.value = 'cancel'; cancel.className = 'tb-btn'; cancel.textContent = 'Cancel';
  cancel.autofocus = true;
  const confirm = doc.createElement('button');
  confirm.type = 'submit'; confirm.value = 'forget'; confirm.className = 'tb-btn'; confirm.textContent = 'Forget';
  actions.append(cancel, confirm);
  form.append(title, body, label, hint, actions);
  dialog.append(form);
  doc.body.appendChild(dialog);
  // Act on the button itself; `close` (Escape, or a later close) only cleans up.
  let settled = false;
  const finish = chosen => {
    if (settled) return;
    settled = true;
    const wantsRevoke = revoke.checked;
    if (dialog.open) dialog.close();
    dialog.remove();
    if (host.forgetButton) host.forgetButton.focus();
    if (chosen) forget(wantsRevoke);
  };
  form.addEventListener('submit', event => {
    event.preventDefault();
    finish(!!event.submitter && event.submitter.value === 'forget');
  });
  dialog.addEventListener('close', () => finish(false));
  if (typeof dialog.showModal === 'function') dialog.showModal();
  else dialog.setAttribute('open', '');
  cancel.focus();
}

async function forget(revoke) {
  if (!host || host.busy()) { if (host) host.note('Stop streaming before forgetting the saved setup.'); return; }
  if (forgetting) return;
  forgetting = true;
  clearTimeout(timer); timer = 0;
  const button = host.forgetButton;
  if (button) button.disabled = true;
  const before = readSync().generation;
  let result;
  try {
    if (flushing) await flushing;
    host.note('Forgetting the saved setup…');
    result = await post(FORGET_ROUTE, { revoke: !!revoke }, 45000);
    if (!result.ok && result.status === 0) {
      // The answer was lost: read what the helper actually did.
      const check = await call('GET', ROUTE);
      if (check.ok && check.data.forgotten && check.data.generation && check.data.generation !== before)
        result = { ok:true, status:200, data:{ forgotten:true, channels:check.data, accounts:[], revocationUnknown:!!revoke } };
    }
  } finally {
    forgetting = false;
    if (button) {
      button.disabled = !!host.busy();
      // Focus was parked while the button was disabled; give it back.
      if (!button.disabled && (document.activeElement === document.body || !document.activeElement))
        button.focus();
    }
  }
  if (!result.ok) {
    host.note(sentence('The saved setup was not fully forgotten: ' + (result.data.error || 'the helper did not answer')));
    return;
  }
  const doc = result.data.channels && typeof result.data.channels === 'object' ? result.data.channels : {};
  if (host.replace([])) {
    remember(doc, []);
    if (typeof host.afterForget === 'function') host.afterForget();
    host.note(forgetSummary(result.data));
  } else {
    // A run started meanwhile: never mark these rows as the forgotten list's.
    writeSync({ pendingAdopt: { doc: slim(doc), reason:'forgotten' } });
    host.note(forgetSummary(result.data) + ' This window keeps its channels until the current run ends; they are not saved.');
  }
}

function wireForget() {
  const button = host.forgetButton;
  if (!button) return;
  if (host.independent) {
    // Drafts are session-only; Forget belongs to the main Studio's saved list.
    button.hidden = true;
    return;
  }
  button.addEventListener('click', openForgetDialog);
  const update = () => {
    const busy = forgetting || !!host.busy();
    if (button.disabled !== busy) button.disabled = busy;
    button.title = busy ? 'Stop streaming, and finish any sign-in, before forgetting the saved setup.'
      : 'Forget the saved channels, stream keys and sign-ins for this Windows user.';
  };
  update();
  setInterval(update, 1000);
}

/* Broadcast attaches once, right after load(). `fresh` means this application
   session has no route document yet, so the saved list may be adopted. */
function attach(options) {
  if (host) return restoring;
  host = Object.assign({ note() {}, busy: () => false, replace: () => false, rows: () => [] }, options);
  if (host.independent) { resolveRestored(); wireForget(); return restoring; }
  // Inherit the base a sibling mirrored only when it describes exactly the
  // routes this window loaded; otherwise learn it from the helper.
  const inherited = readFacade();
  windowSync = inherited.known && inherited.lastSynced === savedJson(host.rows()) ? inherited : blankSync();
  initialRead.then(read => {
    if (!read.ok) {
      host.note(sentence('Saved channels could not be read: ' + (read.data.error || 'the helper refused')) +
        ' Channels in this window are kept for this session.');
      return;
    }
    const doc = read.data;
    if (host.fresh) {
      const saved = restorable(doc.rows);
      if (saved.length && host.adopt(saved)) {
        remember(doc);
        host.note('Restored ' + saved.length + ' saved channel' + (saved.length === 1 ? '' : 's') +
          '. Nothing is sent until you press Go Live.');
      } else {
        lateRead(doc);
      }
    } else if (!readSync().known) {
      lateRead(doc);
    }
    showStoreNotes(doc);             // e.g. a saved file that cannot be decrypted right now
  }).catch(() => {}).finally(() => resolveRestored());
  wireForget();
  window.addEventListener('focus', refreshFromHelper);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshFromHelper(); });
  window.addEventListener('pagehide', () => { if (timer || flushing) flush(true); });
  // A peer update deferred during editing must not require another window
  // focus event after the editor closes. Only pending adoption is polled.
  setInterval(() => {
    if (readSync().pendingAdopt && !host.busy() && !flushing && !timer) refreshFromHelper();
  }, 1000);
  return restoring;
}

return Object.freeze({ attach, changed, restoring, sanitizeRow,
  flush: () => flush(false), refresh: refreshFromHelper,
  sanitize: rows => savedForm(rows).rows, get forgetting() { return forgetting; } });
})();
