/* SHOWAVE recents (showave-recents-2026-11-17).
   Every workspace remembers its last five items, newest first and without duplicates, in one store on this PC
   (%LOCALAPPDATA%\SHOWAVE\Recents, served by the local helper at /api/recents). The desktop app's window storage
   ends with the app, so the store is the helper's file, and the desktop app and the browser app share it.
   - File (top bar, every workspace): New project and Open Recent for the workspace in front, and the newest
     items of all workspaces.
   - Home › Recent Files: the newest items of the other workspaces under the recent Shows.
   - An item that is no longer where SHOWAVE last saw it stays in the list, marked missing, until it is removed.
   Pass 1 remembers: Show (Show files), Sign (projects), Book Studio (projects), Grid Tool (layouts) and Map
   (setups). Timeline and Stage are saved inside the Show, so their File menu lists Shows.
   showave-recents-broadcast-2026-11-17 adds Broadcast (studios) and works like OBS: your work in Broadcast, Grid Tool
   and Map is kept on this PC while you work, and a workspace that starts with its work gone (a desktop restart)
   reopens where you left off; Book Studio reopens the project you used last. The Show stays file-based.
   showave-recents-more-2026-11-17 adds Chaser (projects, kept while you work) and Encode (the files you give its tools
   and Convert list; copies up to 4 MB). Forge (Preview) cannot save patches yet, so it has none, and says so.
   showave-recents-menus-2026-11-17 puts Open Recent inside the File menus Sign, Map, Encode, Chaser and Timeline
   already have, and gives Timeline its own recents (the Timeline files you open; New Timeline).
   showave-recents-clear-2026-11-30 lets Home clean its Recent list: Clear beside the heading, a remove (×) on each row
   and Remove from list on a missing item, with Undo until Home closes (the store changes only then, so Undo is exact).
   File › Open Recent reads the same lists. The Show's own list (OpenLiveProjects) is cleared through that service.
   The loader at the end of openlive-session-policy.js adds this file to SHOWAVE's workspace pages and applies a
   pending layout or setup reopen before the page's own scripts read it. */
(function installShowaveRecents(global) {
  'use strict';
  const doc = global.document;
  if (!doc || global.ShowaveRecents) return;

  const ROUTE = '/api/recents', LIMIT = 5, REQUEST_KEY = 'showave.recents.request.v1';
  const PAGES = { 'index.html': 'show', 'broadcast.html': 'broadcast', 'timeline.html': 'timeline', 'wire.html': 'forge',
    'advanced-output.html': 'map', 'stage.html': 'stage', 'book-studio.html': 'book-studio', 'alley.html': 'encode',
    'signing.html': 'signing', 'chaser.html': 'chaser', 'grid-tool.html': 'grid' };
  const TITLES = { show: 'Show', broadcast: 'Broadcast', timeline: 'Timeline', forge: 'Forge', map: 'Map', stage: 'Stage',
    'book-studio': 'Book Studio', encode: 'Encode', signing: 'Sign', chaser: 'Chaser', grid: 'Grid Tool' };
  /* Timeline and Stage are saved inside the Show: their File menu offers the Show's list. */
  const LIST_OF = { stage: 'show' };   // Timeline has files of its own (showave-recents-menus-2026-11-17)
  const page = (global.location.pathname.split('/').pop() || 'index.html').toLowerCase();
  const embedded = /(?:^|[?&])embed(?:=|&|$)/.test(global.location.search.slice(1));
  const here = embedded ? null : PAGES[page] || null;
  const isHost = page === 'index.html' && (() => { try { return global.top === global; } catch (_) { return false; } })();

  /* ------------------------------------------------------------------ the store */
  let cache = null, token = '', loading = null;
  const listeners = new Set();
  const channel = typeof global.BroadcastChannel === 'function' ? new global.BroadcastChannel('showave-recents-v1') : null;
  function emit() { listeners.forEach(fn => { try { fn(cache); } catch (error) { console.warn('[recents]', error); } }); }
  function load(force) {
    if (cache && !force) return Promise.resolve(cache);
    if (loading) return loading;
    loading = fetch(ROUTE, { cache: 'no-store', credentials: 'same-origin' })
      .then(response => response.ok ? response.json() : Promise.reject(new Error('Recents are unavailable (' + response.status + ').')))
      .then(data => { token = String(data.token || ''); cache = data.workspaces && typeof data.workspaces === 'object' ? data.workspaces : {}; emit(); return cache; })
      .finally(() => { loading = null; });
    return loading;
  }
  async function send(url, body, type, retried) {
    if (!token) await load(true);
    const response = await fetch(url, { method: 'POST', body, cache: 'no-store', credentials: 'same-origin',
      headers: { 'Content-Type': type, 'X-SHOWAVE-Recents-Token': token } });
    const data = await response.json().catch(() => ({}));
    if (response.status === 403 && data.tokenRequired && !retried) { token = ''; return send(url, body, type, true); }
    if (!response.ok) throw new Error(data.error || 'Your recents could not be saved (' + response.status + ').');
    return data;
  }
  async function change(op) {
    const data = await send(ROUTE, JSON.stringify(op), 'application/json');
    if (data.workspaces) { cache = data.workspaces; emit(); }
    try { channel && channel.postMessage({ type: 'changed' }); } catch (_) {}
    return data;
  }
  async function keep(data) { return send(ROUTE + '/copy', new Blob([data], { type: 'application/octet-stream' }), 'application/octet-stream'); }   // text or a file
  async function keptBlob(copy) {
    const response = await fetch(ROUTE + '/copy/' + encodeURIComponent(copy), { cache: 'no-store', credentials: 'same-origin' });
    if (!response.ok) { const error = new Error('The kept copy is no longer on this PC.'); error.missing = response.status === 404; throw error; }
    return response.blob();
  }
  async function keptText(copy) {
    const response = await fetch(ROUTE + '/copy/' + encodeURIComponent(copy), { cache: 'no-store', credentials: 'same-origin' });
    if (!response.ok) { const error = new Error('The kept copy is no longer on this PC.'); error.missing = response.status === 404; throw error; }
    return response.text();
  }
  if (channel) channel.onmessage = event => { if (event.data && event.data.type === 'changed') load(true).catch(() => {}); };
  const list = ws => (cache && Array.isArray(cache[ws]) ? cache[ws] : []);
  const find = (ws, id) => list(ws).find(entry => entry.id === id) || null;
  async function remember(ws, entry, text) {
    const record = Object.assign({}, entry);
    if (typeof text === 'string' || text instanceof Blob) { const kept = await keep(text); record.copy = kept.copy; record.bytes = kept.bytes; }
    return change({ op: 'add', workspace: ws, entry: record });
  }
  const mark = (ws, entry, missing) => entry && !!entry.missing !== !!missing
    ? change({ op: 'mark', workspace: ws, id: entry.id, missing: !!missing }).catch(() => {}) : Promise.resolve();
  const remove = (ws, id) => change({ op: 'remove', workspace: ws, id });
  const clear = ws => change({ op: 'clear', workspace: ws });

  /* ------------------------------------------------------------------ clearing and removing (showave-recents-clear-2026-11-30) */
  /* What stays when items leave a list, said the same way on Home and in the File menus. Grid Tool, Map, Broadcast and
     Chaser reopen their work from SHOWAVE's own kept copies, which the helper deletes once no recent lists them. */
  const KEPT = { grid: ['layout', 'layouts'], map: ['setup', 'setups'], broadcast: ['studio', 'studios'], chaser: ['project', 'projects'] };
  function staysLine(ws, n) {
    const one = n === 1;
    if (KEPT[ws]) return 'SHOWAVE no longer keeps ' + (one ? 'a copy of this ' + KEPT[ws][0] : 'copies of these ' + KEPT[ws][1]) + ' to reopen after a restart.';
    if (ws === 'show') return one ? 'The Show file stays where it is.' : 'Your Show files stay where they are.';
    if (ws === 'signing' || ws === 'book-studio') return (one ? 'The project stays' : 'Your projects stay') + ' in ' + TITLES[ws] + '.';
    return one ? 'The file stays where it is.' : 'Your files stay where they are.';
  }
  const clearQuestion = ws => 'Clear the recent list of ' + TITLES[ws] + '? ' + staysLine(ws, 2);
  /* What Home has taken off a list but not yet off the store: it waits for Undo until Home closes, shows another tool's
     list or the page goes away. This window's File menus leave it out too. A Show is named by its project id (the Show's
     own list), everything else by its recent id; each id keeps the stamp it had, and only an unchanged item goes. */
  let homeBatch = null;
  const settling = new Set();
  const hiddenShows = new Map();   // Show project id -> stamp: off the Show's list, still in Home's last read of it
  function heldIds(ws) {
    let out = null;
    [homeBatch, ...settling].forEach(batch => { if (batch && batch.ws === ws) batch.ids.forEach((_, id) => { (out = out || new Set()).add(id); }); });
    return out;
  }
  const heldKey = (ws, entry) => ws === 'show' ? entry.ref : entry.id;
  function shownList(ws) { const held = heldIds(ws); return held ? list(ws).filter(entry => !held.has(heldKey(ws, entry))) : list(ws); }
  /* The Show's own recent list is OpenLiveProjects'. In the browser app each Show is a record in IndexedDB
     showave-projects-v1 and one can go on its own; the desktop app's project service can only clear its whole list. */
  const showProjects = () => global.OpenLiveProjects && typeof global.OpenLiveProjects.list === 'function' ? global.OpenLiveProjects : null;
  const showsOneByOne = () => !global.OpenLiveDesktop && !!showProjects() && !!global.indexedDB;
  async function showStamps(ids) {
    const P = showProjects(), out = new Map();
    const records = P ? await P.list() : [];
    (Array.isArray(records) ? records : []).forEach(record => {
      if (record && record.id != null && (!ids || ids.has(String(record.id)))) out.set(String(record.id), Number(record.recentAt || record.updatedAt) || 0);
    });
    return out;
  }
  function projectsDb() {
    return new Promise((resolve, reject) => {
      const request = global.indexedDB.open('showave-projects-v1', 1);
      request.onupgradeneeded = () => { try { request.transaction.abort(); } catch (_) {} };   // only openlive-projects.js makes it
      request.onsuccess = () => { const db = request.result; db.onversionchange = () => db.close(); resolve(db); };
      request.onerror = () => reject(request.error || new Error('The list of recent Shows could not be opened.'));
      request.onblocked = () => reject(new Error('Close another SHOWAVE tab to change the recent Shows.'));
    });
  }
  /* Deletes the Show records that still have the stamp they had when they were taken off (one opened or saved since
     stays). Only SHOWAVE's record of a recent Show goes; the Show file itself is never touched. -> the ids deleted */
  async function dropShows(stamps) {
    const db = await projectsDb();
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction('projects', 'readwrite'), store = tx.objectStore('projects'), gone = [];
        stamps.forEach((at, id) => {
          const read = store.get(id);
          read.onsuccess = () => { const record = read.result; if (record && (Number(record.recentAt || record.updatedAt) || 0) === at) { store.delete(id); gone.push(id); } };
        });
        tx.oncomplete = () => resolve(gone);
        tx.onerror = () => reject(tx.error || new Error('The recent Shows could not be changed.'));
        tx.onabort = () => reject(tx.error || new Error('The recent Shows were not changed.'));
      });
    } finally { db.close(); }
  }
  /* Right away (File › Open Recent): one item, or a whole list. A Show leaves the Show's own list too; otherwise the next
     look at that list would put it back. */
  async function forgetNow(ws, entry) {
    if (ws !== 'show') return remove(ws, entry.id);
    if (!showsOneByOne()) throw new Error('The desktop app can only clear the whole list of recent Shows.');
    const stamps = await showStamps(new Set([entry.ref]));
    (await dropShows(stamps)).forEach(id => hiddenShows.set(id, stamps.get(id)));
    await remove('show', entry.id).catch(() => null);
    if (ADAPTERS.show) await ADAPTERS.show.sync();
  }
  async function clearNow(ws) {
    const P = ws === 'show' ? showProjects() : null;
    if (!P) return clear(ws);
    if (typeof P.clearRecent !== 'function') throw new Error('The recent Shows cannot be cleared here.');
    const stamps = await showStamps();
    await P.clearRecent();
    stamps.forEach((at, id) => hiddenShows.set(id, at));
    await clear('show').catch(() => null);
    if (ADAPTERS.show) await ADAPTERS.show.sync();
  }
  function opsFor(batch) {
    const current = list(batch.ws), doomed = current.filter(entry => batch.ids.has(entry.id) && batch.ids.get(entry.id) === entry.at);
    if (!doomed.length) return [];
    return doomed.length === current.length ? [{ op: 'clear', workspace: batch.ws }]
      : doomed.map(entry => ({ op: 'remove', workspace: batch.ws, id: entry.id }));
  }
  /* A change sent as the page goes away: nothing waits for the answer. */
  function sendNow(op) {
    if (!token) return;
    try {
      fetch(ROUTE, { method: 'POST', body: JSON.stringify(op), keepalive: true, cache: 'no-store', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-SHOWAVE-Recents-Token': token } }).catch(() => {});
    } catch (_) {}
  }
  /* Home's batch becomes final: the store (or the Show's own list) changes now. background: the page is going away. */
  function commitHome(background) {
    const batch = homeBatch;
    homeBatch = null;
    if (!batch || !batch.ids.size) return Promise.resolve();
    if (batch.ws === 'show') {
      if (!showsOneByOne()) return Promise.resolve();
      const gone = dropShows(batch.ids);
      if (background) { gone.catch(() => {}); return Promise.resolve(); }
      settling.add(batch);
      return gone.then(ids => { ids.forEach(id => hiddenShows.set(id, batch.ids.get(id))); return ADAPTERS.show ? ADAPTERS.show.sync() : null; })
        .catch(error => say((error && error.message) || 'The recent Shows could not be changed.', true))
        .finally(() => { settling.delete(batch); emit(); });
    }
    if (background) { opsFor(batch).forEach(sendNow); return Promise.resolve(); }
    settling.add(batch);
    return load(true).catch(() => null)
      .then(() => opsFor(batch).reduce((chain, op) => chain.then(() => change(op)), Promise.resolve()))
      .catch(error => say((error && error.message) || 'Your recents could not be changed.', true))
      .finally(() => { settling.delete(batch); emit(); });
  }

  /* ------------------------------------------------------------------ small helpers */
  function say(text, bad) {
    if (isHost && typeof global.msg === 'function') { try { global.msg(text); return; } catch (_) {} }
    let box = doc.getElementById('showave-recents-toast');
    if (!box) {
      box = doc.createElement('div'); box.id = 'showave-recents-toast'; box.setAttribute('role', 'status');
      box.style.cssText = 'position:fixed;left:50%;bottom:28px;transform:translateX(-50%);z-index:2147483000;max-width:min(560px,90vw);' +
        'padding:8px 14px;border-radius:6px;background:#141a22;color:#e8eef5;border:1px solid #2b3846;font:12px/1.4 system-ui,sans-serif;' +
        'box-shadow:0 6px 24px rgba(0,0,0,.45);pointer-events:none';
      (doc.body || doc.documentElement).appendChild(box);
    }
    box.textContent = text; box.style.borderColor = bad ? '#b0413e' : '#2b3846'; box.hidden = false;
    clearTimeout(say.timer); say.timer = setTimeout(() => { box.hidden = true; }, 4200);
  }
  function when(at) {
    const date = new Date(Number(at) || 0), now = new Date();
    if (!Number(at)) return '';
    const time = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    if (date.toDateString() === now.toDateString()) return 'Today ' + time;
    if (now - date < 6 * 864e5) return date.toLocaleDateString([], { weekday: 'short' }) + ' ' + time;
    return date.toLocaleDateString([], { day: 'numeric', month: 'short', year: date.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
  }
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  async function until(test, ms) {
    const end = Date.now() + ms, safe = () => { try { return test(); } catch (error) { console.warn('[recents]', error); return null; } };
    let value; while (!(value = safe()) && Date.now() < end) await wait(120); return value;
  }
  const newId = () => 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);

  /* ------------------------------------------------------------------ layouts and setups kept as copies */
  /* Grid Tool and Map keep their working layout or setup in window storage, which the desktop app loses on
     restart. Each document gets an id of its own (showave.recents.doc.<ws>), so a new layout never replaces an
     older one with the same name. A copy is kept once you have changed something and it has rested ten seconds. */
  const SNAPSHOTS = {
    map: { key: 'openlive.ao.setup.v1', kind: 'map-setup', what: 'setup',
      title: data => { const names = screenNames(data && data.screens); return names.length ? names.slice(0, 2).join(', ') + (names.length > 2 ? ' +' + (names.length - 2) : '') : 'Map setup'; },
      detail: data => { const n = screenNames(data && data.screens).length; return n ? n + (n === 1 ? ' screen' : ' screens') : ''; } }
  };
  function screenNames(screens) {
    const items = Array.isArray(screens) ? screens : screens && Array.isArray(screens.screens) ? screens.screens
      : screens && typeof screens === 'object' ? Object.values(screens).filter(item => item && typeof item === 'object') : [];
    return items.map(item => String(item.name || item.label || '').trim()).filter(Boolean);
  }
  const docKey = ws => 'showave.recents.doc.' + ws;
  function docId(ws) {
    let id = null;
    try { id = global.localStorage.getItem(docKey(ws)); } catch (_) {}
    if (!/^[A-Za-z0-9_-]{6,40}$/.test(id || '')) { id = newId(); try { global.localStorage.setItem(docKey(ws), id); } catch (_) {} }
    return id;
  }
  function snapshotWatcher(ws) {
    const cfg = SNAPSHOTS[ws];
    let touched = false, initial = null, seen = null, sent = null, busy = null;
    try { initial = global.localStorage.getItem(cfg.key); } catch (_) {}
    const restored = global.__showaveRecentsRestored;
    if (restored && restored.key === cfg.key) { sent = initial; say(restored.after && restored.after.blank ? 'New, empty ' + TITLES[ws] + ' ' + cfg.what + '.'
      : 'Reopened “' + (restored.title || TITLES[ws]) + '”' + (restored.after && restored.after.auto ? ', where you left off.' : ' from your recents.')); }
    ['pointerdown', 'keydown', 'input', 'change', 'drop'].forEach(type =>
      doc.addEventListener(type, event => { if (event.isTrusted) touched = true; }, true));
    async function flush(force) {
      let value = null;
      try { value = global.localStorage.getItem(cfg.key); } catch (_) {}
      if (!value || value === sent || (!force && (!touched || value === initial))) return false;
      if (value.length > 3.9 * 1024 * 1024) { console.warn('[recents] ' + TITLES[ws] + ' ' + cfg.what + ' is larger than 4 MB; not kept'); sent = value; return false; }
      let data = null;
      try { data = JSON.parse(value); } catch (_) { return false; }
      if (busy) await busy;
      busy = remember(ws, { kind: cfg.kind, ref: docId(ws), title: cfg.title(data), detail: cfg.detail(data) }, value)
        .then(() => { sent = value; return true; }, error => { console.warn('[recents]', error); return false; });
      try { return await busy; } finally { busy = null; }
    }
    setInterval(() => {
      let value = null;
      try { value = global.localStorage.getItem(cfg.key); } catch (_) {}
      if (value && value === seen && value !== sent) flush(false);
      seen = value;
    }, 5000);
    return {
      canNew: true,
      async open(entry, options) {
        if (touched) await flush(true);
        let text;
        try { text = await keptText(entry.copy || ''); }
        catch (error) { if (error.missing || !entry.copy) await mark(ws, entry, true); say('“' + entry.title + '” is no longer on this PC.', true); return; }
        if (!text) { await mark(ws, entry, true); say('“' + entry.title + '” is no longer on this PC.', true); return; }
        goWith(entry.id);
      },
      async newProject() {
        if (!global.confirm('Start a new, empty ' + TITLES[ws] + ' ' + cfg.what + '? What is open now stays in File › Open Recent.')) return;
        if (touched) await flush(true);
        goWith('new');
      }
    };
  }
  /* Open Recent and New load the workspace again with ?showave-recent=<entry id | new>. Window storage lives only in
     memory while SHOWAVE windows are open, so nothing is handed over through it: the loader at the end of
     openlive-session-policy.js reads that entry's kept copy from the store before the page's own scripts start. */
  function goWith(id, url) {
    const target = new URL(url || global.location.href, global.location.href);
    target.searchParams.set('showave-recent', id);
    global.location.assign(target.pathname.split('/').pop() + target.search + target.hash);
  }
  /* Grid Tool's named layouts live in the hub, not in the layout the loader restores: once per window session, a
     Grid Tool that started with its work gone and got nothing back from the loader reopens the newest one. */
  function startedEmpty(ws) {
    const absent = Array.isArray(global.__showaveRecentsAbsent) ? global.__showaveRecentsAbsent : [];
    if (!absent.length || global.__showaveRecentsRestored) return false;
    try {
      const key = 'showave.recents.reopened.' + ws + (global.location.search || '');
      if (global.sessionStorage.getItem(key)) return false;
      global.sessionStorage.setItem(key, '1');
    } catch (_) { return false; }
    return true;
  }
  async function reopenOnStart(ws, adapter, choose) {
    if (!adapter || !startedEmpty(ws)) return;
    await load(true).catch(() => null);
    const entry = choose ? choose(list(ws)) : list(ws).find(item => !item.missing);
    if (entry && !entry.missing) adapter.open(entry, { auto: true });
  }

  /* ------------------------------------------------------------------ Broadcast studios */
  /* Broadcast's work is a Studio: the main studio or an independent Studio draft (broadcast.html?studio=<id>),
     like OBS's scene collections. The one open is kept on this PC while you work; Open Recent switches studios the
     way Broadcast's own studio list does, and never while a stream, a recording or its cleanup is running. */
  const STUDIO_BASES = ['openlive.broadcast.stream-info.v1', 'openlive.broadcast.run-settings.v1', 'openlive.broadcast.v1',
    'openlive.studio.v1', 'showave.studio.captions.programme.v1', 'showave.studio.commerce.programme.v1', 'showave.studio.theme.v1'];
  const STUDIO_MANIFEST = 'openlive.studio-draft.v1:';
  const studioKeys = id => id ? [STUDIO_MANIFEST + id].concat(STUDIO_BASES.map(base => base + ':' + id)) : STUDIO_BASES.slice();
  function broadcastAdapter() {
    const ctx = global.OpenLiveStudioDraftContext || {};
    const asked = (() => { try { return new URLSearchParams(global.location.search).get('studio') || ''; } catch (_) { return ''; } })();
    const id = ctx.independent ? String(ctx.id || asked) : asked, ref = id || 'main';
    const read = key => { try { return global.localStorage.getItem(key); } catch (_) { return null; } };
    const busy = () => {
      try {
        if (typeof masterRunBusy !== 'undefined' && masterRunBusy) return 'Wait for the current start or stop operation to finish before changing Studios.';
        if (typeof hasEndCleanup === 'function' && hasEndCleanup()) return 'Finish Retry End cleanup before changing Studios.';
        if (typeof runActive === 'function' && runActive()) return 'End the current stream or recording before changing Studios.';
      } catch (_) {}
      return '';
    };
    function working() {
      if (ctx.error) return null;
      const items = {};
      studioKeys(id).forEach(key => { const value = read(key); if (value !== null) items[key] = value; });
      const doc_ = items['openlive.studio.v1' + (id ? ':' + id : '')];
      if (!doc_) return null;
      let title = 'Main studio', scenes = 0;
      if (id) {
        const field = key => { try { return String(JSON.parse(items[key] || '{}').title || '').trim(); } catch (_) { return ''; } };
        title = field(STUDIO_MANIFEST + id) || field('openlive.broadcast.stream-info.v1:' + id) || 'Studio';
      }
      try { const studio = JSON.parse(doc_); scenes = Array.isArray(studio && studio.scenes) ? studio.scenes.length : 0; } catch (_) {}
      return { kind: 'broadcast-studio', ref, title, detail: scenes ? scenes + (scenes === 1 ? ' scene' : ' scenes') : '', text: JSON.stringify({ studio: id || null, items }) };
    }
    const keeper = autosave('broadcast', working, 'studio');
    const api = {
      canNew: true,
      async open(entry) {
        const why = busy();
        if (why) { say(why, true); return; }
        await keeper.flush();
        const target = entry.ref === 'main' ? '' : entry.ref, url = 'broadcast.html' + (target ? '?studio=' + encodeURIComponent(target) : '');
        const there = target ? read(STUDIO_MANIFEST + target) !== null && read('openlive.studio.v1:' + target) !== null : read('openlive.studio.v1') !== null;
        if (there) {   // still open in this session: switch to it as Broadcast's own studio list does
          if (target === id && !ctx.error) { say('“' + entry.title + '” is already open.'); return; }
          global.location.assign(url); return;
        }
        let saved = null;
        try { saved = JSON.parse(await keptText(entry.copy || '')); } catch (_) { saved = null; }
        if (!saved || !saved.items || typeof saved.items !== 'object') { await mark('broadcast', entry, true); say('“' + entry.title + '” is no longer on this PC.', true); return; }
        goWith(entry.id, url);
      },
      async newProject() {
        const why = busy();
        if (why) { say(why, true); return; }
        await keeper.flush();
        const manage = doc.getElementById('manageStudios');
        if (manage && !manage.disabled) manage.click();
        else say((manage && manage.title) || 'Broadcast’s studio list is not available in this window.', true);
      }
    };
    if (keeper.restored) say(keeper.restored.after && keeper.restored.after.auto ? 'Reopened “' + keeper.restored.title + '”, where you left off.' : 'Reopened “' + keeper.restored.title + '” from your recents.');
    return api;
  }
  /* Keeps the work a workspace has open: after you have changed something and it has rested, it goes to the store.
     The one open when the page started is not kept again until it changes. */
  function autosave(ws, working, what) {
    const sig = w => w ? [w.kind, w.ref, w.title, w.text].join('\u0000') : '';
    const restoredMark = global.__showaveRecentsRestored || null;   // set by the loader only on the page the hand-over named
    let touched = false, initial, seen = '', sent = '', busy = null;
    ['pointerdown', 'keydown', 'input', 'change', 'drop'].forEach(type =>
      doc.addEventListener(type, event => { if (event.isTrusted) touched = true; }, true));
    async function flush() {
      if (!touched) return false;
      const w = working(), s = sig(w);
      if (!w || s === sent) return false;
      if (w.text.length > 3.9 * 1024 * 1024) { console.warn('[recents] ' + TITLES[ws] + ' ' + what + ' is larger than 4 MB; not kept'); sent = s; return false; }
      if (busy) await busy;
      busy = remember(ws, { kind: w.kind, ref: w.ref, title: w.title, detail: w.detail }, w.text)
        .then(() => { sent = s; return true; }, error => { console.warn('[recents]', error); return false; });
      try { return await busy; } finally { busy = null; }
    }
    setTimeout(() => {
      initial = sig(working());
      if (restoredMark) sent = initial;
      setInterval(() => {
        const s = sig(working());
        if (s !== initial) initial = null;
        if (s && s === seen && s !== sent && initial === null) flush();
        seen = s;
      }, 4000);
    }, 2500);
    return { flush, restored: restoredMark };
  }

  /* ------------------------------------------------------------------ Grid Tool layouts */
  /* Grid Tool has named layouts (records in the hub's grid.screens, chosen in its layout list) and the unnamed
     Current layout (its window storage). The one in use is kept once you have changed or chosen it; a named layout
     reopens by selecting it, and comes back from its kept copy when it is gone (a desktop restart, a removal). */
  function gridAdapter() {
    const KEY = 'showave-grid-tool-v1', select = () => doc.getElementById('gridDisplaySelect');
    const hub = () => global.OpenLiveHub && typeof global.OpenLiveHub.get === 'function' ? global.OpenLiveHub : null;
    const sig = w => w ? [w.kind, w.ref, w.title, w.text].join('\u0000') : '';
    const restored = global.__showaveRecentsRestored && global.__showaveRecentsRestored.key === KEY ? global.__showaveRecentsRestored : null;
    let touched = false, initial, seen = '', sent = '', busy = null;
    ['pointerdown', 'keydown', 'input', 'change', 'drop'].forEach(type =>
      doc.addEventListener(type, event => { if (event.isTrusted) touched = true; }, true));
    async function flush() {
      const w = gridWorking(), s = sig(w);
      if (!w || s === sent) return false;
      if (w.text.length > 3.9 * 1024 * 1024) { console.warn('[recents] Grid Tool layout is larger than 4 MB; not kept'); sent = s; return false; }
      if (busy) await busy;
      busy = remember('grid', { kind: w.kind, ref: w.ref, title: w.title, detail: w.detail }, w.text)
        .then(() => { sent = s; return true; }, error => { console.warn('[recents]', error); return false; });
      try { return await busy; } finally { busy = null; }
    }
    until(() => select() && hub(), 20000).then(async ready => {
      if (!ready) return;
      await wait(1500);
      if (restored && restored.after && restored.after.select === '') {
        // Grid Tool puts back the layout it had selected as it starts; wait until that has settled, then choose Current layout.
        let last = null, steady = 0;
        for (let i = 0; i < 20 && steady < 3; i++) { const now = select().value; steady = now === last ? steady + 1 : 0; last = now; await wait(400); }
        if (select().value !== '') { select().value = ''; select().dispatchEvent(new Event('change', { bubbles: true })); await wait(400); }
      }
      initial = sig(gridWorking());
      if (restored) { sent = initial; say(restored.after && restored.after.blank ? 'New, empty Grid Tool layout.'
        : 'Reopened “' + (restored.title || 'layout') + '”' + (restored.after && restored.after.auto ? ', where you left off.' : ' from your recents.')); }
      reopenOnStart('grid', api);
      setInterval(() => {
        const s = sig(gridWorking());
        if (s !== initial) initial = null;
        if (touched && s && s === seen && s !== sent && initial === null) flush();
        seen = s;
      }, 4000);
    });
    const api = {
      canNew: true,
      async open(entry, options) {
        const auto = !!(options && options.auto);
        if (touched) await flush();
        if (entry.kind === 'grid-current') {
          let text;
          try { text = await keptText(entry.copy || ''); }
          catch (error) { await mark('grid', entry, true); say('“' + entry.title + '” is no longer on this PC.', true); return; }
          if (!text) { await mark('grid', entry, true); say('“' + entry.title + '” is no longer on this PC.', true); return; }
          goWith(entry.id); return;
        }
        const H = await until(hub, 10000);
        if (!H) { say('Grid Tool is still starting. Choose the recent again in a moment.', true); return; }
        const all = H.get('grid.screens', {}) || {};
        if (!all[entry.ref]) {
          let record = null;
          try { record = JSON.parse(await keptText(entry.copy || '')); } catch (_) { record = null; }
          if (!record || typeof record !== 'object' || Array.isArray(record)) { await mark('grid', entry, true); say('“' + entry.title + '” is no longer on this PC.', true); return; }
          H.set('grid.screens', Object.assign({}, all, { [entry.ref]: record }), { reason: 'recents:reopen' });
        }
        const list = await until(() => { const s = select(); return s && [...s.options].some(o => o.value === entry.ref) ? s : null; }, 8000);
        if (!list) { say('Grid Tool could not show “' + entry.title + '”.', true); return; }
        list.value = entry.ref; list.dispatchEvent(new Event('change', { bubbles: true }));
        await mark('grid', entry, false);
        if (auto) say('Reopened “' + entry.title + '”, where you left off.');
      },
      async newProject() {
        if (!global.confirm('Start a new, empty Grid Tool layout? What is open now stays in File › Open Recent.')) return;
        if (touched) await flush();
        goWith('new');
      }
    };
    return api;
  }
  function gridWorking() {
    const KEY = 'showave-grid-tool-v1', hub = global.OpenLiveHub, sel = doc.getElementById('gridDisplaySelect');
    const id = sel ? sel.value : '', all = hub && typeof hub.get === 'function' ? hub.get('grid.screens', {}) || {} : {};
    const record = id && all && typeof all === 'object' ? all[id] : null;
    if (record && typeof record === 'object') return { kind: 'grid-layout', ref: id, title: String(record.name || '').trim() || 'Layout',
      detail: (Number(record.cols) || 1) + ' × ' + (Number(record.rows) || 1) + ' cabinets', text: JSON.stringify(record) };
    let prefs = null;
    try { prefs = global.localStorage.getItem(KEY); } catch (_) {}
    if (!prefs) return null;
    let data = {};
    try { data = JSON.parse(prefs) || {}; } catch (_) {}
    const input = doc.getElementById('projectTitle');
    return { kind: 'grid-current', ref: docId('grid'), title: String(input && input.value || data.projectTitle || '').trim() || 'Current layout',
      detail: 'Current layout' + (data.cols && data.rows ? ' · ' + data.cols + ' × ' + data.rows + ' cabinets' : ''), text: prefs };
  }

  /* ------------------------------------------------------------------ Timeline files */
  /* Timeline opens and saves Timeline files of its own (File › Open Timeline…). The ones you open are its recents;
     Open Recent loads a kept copy through the same Open Timeline input. */
  function timelineAdapter() {
    doc.addEventListener('change', event => {
      const input = event.target, file = input && input.files && input.files[0];
      if (!event.isTrusted || !input || input.id !== 'tlProjectFileInput' || !file || file.size > 4 * 1024 * 1024) return;
      file.text().then(text => remember('timeline', { kind: 'timeline-file', ref: (file.name + '|' + file.size).slice(0, 500),
        title: file.name.replace(/\.json$/i, ''), detail: 'Timeline file' }, text)).catch(error => console.warn('[recents]', error));
    }, true);
    return {
      canNew: true,
      async open(entry) {
        let text = null;
        try { text = await keptText(entry.copy || ''); } catch (_) { text = null; }
        if (!text) { await mark('timeline', entry, true); say('“' + entry.title + '” is no longer on this PC.', true); return; }
        const input = await until(() => doc.getElementById('tlProjectFileInput'), 5000);
        if (!input) { say('Timeline is still starting. Choose the recent again in a moment.', true); return; }
        const box = new DataTransfer();
        box.items.add(new File([text], entry.title.replace(/[\\/:*?"<>|]+/g, '-') + '.json', { type: 'application/json' }));
        input.files = box.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
        await mark('timeline', entry, false);
      },
      async newProject() {
        const button = doc.querySelector('#tlMenuFile [data-action="new-project"]');
        if (button) button.click(); else say('Timeline’s New is not available in this window.', true);
      }
    };
  }

  /* ------------------------------------------------------------------ Open Recent in the workspaces' own File menus */
  /* The same last five, inside the File menu each workspace already has: Sign (its studio asks menuEntries), Map and
     Encode (an item added to their menu lists, built when the menu opens) and Chaser and Timeline (rows added under
     their Load/Open item each time the menu opens). */
  function menuEntries(ws) {
    const entries = list(ws);
    if (!entries.length) return [{ label: 'Nothing yet', disabled: 'Open or save something in ' + TITLES[ws] + ' and it appears here.' }];
    const out = entries.map(entry => ({ label: entryLabel(entry), detail: when(entry.at),
      title: [entry.detail, entry.missing ? 'Not found where SHOWAVE last saw it; choose it to try again.' : ''].filter(Boolean).join(' · '),
      run: () => global.ShowaveRecents.open(ws, entry.id) }));
    if (entries.some(entry => entry.missing)) out.push({ sep: true }, { label: 'Remove Missing from List',
      run: () => Promise.all(list(ws).filter(entry => entry.missing).map(entry => remove(ws, entry.id))).catch(error => say(error.message, true)) });
    out.push({ sep: true }, { label: 'Clear Recent', run: () => {
      if (global.confirm(clearQuestion(ws))) clear(ws).catch(error => say(error.message, true));
    } });
    return out;
  }
  /* Map and Encode keep their menu lists private and draw each menu as a .dropdown of .dd-item rows when it opens.
     When their File dropdown appears, an Open Recent row is added under the anchor row in the same markup; its
     submenu is drawn by drawMenu with the same classes (labels as text, never markup). */
  let dropdownWatch = null;
  const dropdownAnchors = [];
  function closePageMenus() {
    closeMenus(0);
    doc.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
    doc.querySelectorAll('.dropdown').forEach(menu => menu.remove());
    doc.querySelectorAll('.menu-top.open').forEach(top => { top.classList.remove('open'); top.setAttribute('aria-expanded', 'false'); });
  }
  function addRecentRow(dropdown) {
    if (!dropdown.classList || !dropdown.classList.contains('dropdown') || dropdown.classList.contains('showave-recents-menu') ||
        dropdown.querySelector('[data-showave-recents]')) return;
    for (const { ws, anchor } of dropdownAnchors) {
      const after = [...dropdown.querySelectorAll('.dd-item')].find(row => anchor.test(row.textContent.replace(/^\s*✓/, '').trim()));
      if (!after) continue;
      const row = doc.createElement('div');
      row.className = 'dd-item'; row.dataset.showaveRecents = '1'; row.tabIndex = -1;
      row.setAttribute('role', 'menuitem'); row.setAttribute('aria-haspopup', 'menu'); row.setAttribute('aria-expanded', 'false');
      ['chk', '', 'arrow'].forEach((cls, i) => { const span = doc.createElement('span'); if (cls) span.className = cls; span.textContent = i === 1 ? 'Open Recent' : i === 2 ? '▸' : ''; row.appendChild(span); });
      const items = () => menuEntries(ws).map(entry => entry.sep ? { sep: 1 } : { l: entry.label + (entry.detail ? '  ·  ' + entry.detail : ''),
        dis: !!entry.disabled, title: [typeof entry.disabled === 'string' ? entry.disabled : '', entry.title].filter(Boolean).join(' · '),
        fn: () => { closePageMenus(); entry.run(); } });
      const open = async focus => {
        const r = row.getBoundingClientRect();
        row.setAttribute('aria-expanded', 'true');
        let sub = drawMenu(items(), r.right - 2, r.top - 3, 0, row);
        if (focus && sub._first()) sub._first().focus();
        const before = JSON.stringify(list(ws));
        await load(true).catch(() => null);
        if (openMenus[0] === sub && JSON.stringify(list(ws)) !== before) { sub = drawMenu(items(), r.right - 2, r.top - 3, 0, row); if (focus && sub._first()) sub._first().focus(); }
      };
      row.addEventListener('mouseenter', () => open(false));
      row.addEventListener('mousedown', event => event.stopPropagation());
      row.addEventListener('click', event => { event.stopPropagation(); open(true); });
      row.addEventListener('keydown', event => { if (['ArrowRight', 'Enter', ' '].includes(event.key)) { event.preventDefault(); event.stopPropagation(); open(true); } });
      dropdown.addEventListener('mouseover', event => { const other = event.target.closest && event.target.closest('.dd-item'); if (other && other !== row) closeMenus(0); });
      after.after(row);
      return;
    }
  }
  function dropdownMenu(ws, anchor) {
    if (!doc.body) return false;
    dropdownAnchors.push({ ws, anchor });
    if (!dropdownWatch) {
      dropdownWatch = new MutationObserver(records => records.forEach(record => {
        record.addedNodes.forEach(node => { if (node.nodeType === 1) addRecentRow(node); });
        if (openMenus.length && openMenus[0]._opener && !openMenus[0]._opener.isConnected) closeMenus(0);   // its dropdown closed
      }));
      dropdownWatch.observe(doc.body, { childList: true });
    }
    return true;
  }
  function domMenu(ws, menuId, afterSelector) {
    const menu = doc.getElementById(menuId);
    if (!menu) return false;
    if (!doc.getElementById('showave-recents-menu-style')) {
      const style = doc.createElement('style'); style.id = 'showave-recents-menu-style';
      style.textContent = '.showave-recents-menu-head{padding:5px 12px 2px;font-size:10.5px;font-weight:600;letter-spacing:.02em;opacity:.65;pointer-events:none}';
      doc.head.appendChild(style);
    }
    let shown = '';
    const fill = () => {
      const entries = menuEntries(ws), key = JSON.stringify(entries.map(entry => [entry.label, entry.detail, entry.title, !!entry.sep]));
      if (key === shown && menu.querySelector('[data-showave-recents]')) return;
      shown = key;
      menu.querySelectorAll('[data-showave-recents]').forEach(node => node.remove());
      const anchor = menu.querySelector(afterSelector), next = anchor ? anchor.nextSibling : menu.firstChild;
      const mk = (tag, cls, text) => { const node = doc.createElement(tag); if (cls) node.className = cls; if (text != null) node.textContent = text; node.dataset.showaveRecents = '1'; return node; };
      const sep = () => { const node = mk('div', 'sep'); node.setAttribute('role', 'separator'); return node; };
      const nodes = [sep(), mk('div', 'showave-recents-menu-head', 'Open Recent')];
      nodes[1].setAttribute('role', 'presentation');
      entries.forEach(entry => {
        if (entry.sep) return;   // one group: entries, then Remove Missing and Clear Recent
        const button = mk('button', '', entry.label);
        button.type = 'button'; button.setAttribute('role', 'menuitem');
        const tip = [entry.detail, typeof entry.disabled === 'string' ? entry.disabled : '', entry.title].filter(Boolean).join(' · ');
        if (tip) button.title = tip;
        if (entry.disabled) { button.disabled = true; button.setAttribute('aria-disabled', 'true'); }
        else button.addEventListener('click', () => entry.run());
        nodes.push(button);
      });
      nodes.push(sep());
      nodes.forEach(node => menu.insertBefore(node, next));
    };
    new MutationObserver(() => {
      if (menu.hidden) return;
      fill();
      load(true).then(() => { if (!menu.hidden) fill(); }).catch(() => {});
    }).observe(menu, { attributes: true, attributeFilter: ['hidden'] });
    fill();
    return true;
  }
  function installOwnMenu(ws) {
    if (ws === 'map') return dropdownMenu('map', /^Import AdvancedOutput/);
    if (ws === 'encode') return dropdownMenu('encode', /^Add Folder/);
    if (ws === 'chaser') return domMenu('chaser', 'chMenuFile', '[data-action="load-project"]');
    if (ws === 'timeline') return domMenu('timeline', 'tlMenuFile', '[data-action="load-project"]');
    return true;   // Sign asks menuEntries from its own File menu
  }

  /* ------------------------------------------------------------------ Chaser projects */
  /* Chaser keeps its project in memory only. The one open is kept while you work; Open Recent loads a kept copy
     through Chaser's own Open project input (its checks, its undo history). It is not reopened at start on its own:
     Chaser follows Resolume's current map when it starts, and loading a project ends that. */
  function chaserAdapter() {
    function working() {
      let p = null;
      try { p = global.OpenLiveChaser && global.OpenLiveChaser.project; } catch (_) { p = null; }
      if (!p || !Array.isArray(p.sequences)) return null;
      const n = p.sequences.length;
      return { kind: 'chaser-project', ref: String(p.id || docId('chaser')), title: String(p.name || '').trim() || 'Chaser project',
        detail: n + (n === 1 ? ' sequence' : ' sequences'), text: JSON.stringify(p) };
    }
    const keeper = autosave('chaser', working, 'project');
    return {
      canNew: true,
      async open(entry) {
        await keeper.flush();
        let text = null;
        try { text = await keptText(entry.copy || ''); } catch (_) { text = null; }
        if (!text) { await mark('chaser', entry, true); say('“' + entry.title + '” is no longer on this PC.', true); return; }
        const input = await until(() => doc.getElementById('chProjectFileInput'), 5000);
        if (!input) { say('Chaser is still starting. Choose the recent again in a moment.', true); return; }
        const box = new DataTransfer();
        box.items.add(new File([text], (entry.title || 'Chaser project').replace(/[\\/:*?"<>|]+/g, '-') + '.showave-chaser.json', { type: 'application/json' }));
        input.files = box.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
        await mark('chaser', entry, false);
      },
      async newProject(variant) {
        await keeper.flush();
        const button = doc.querySelector('.ch-menu [data-action="' + (variant === 'checkered' ? 'new-checkered' : 'new-map') + '"]');
        if (button && !button.disabled) button.click(); else say('Chaser’s New is not available in this window.', true);
      }
    };
  }

  /* ------------------------------------------------------------------ Encode files */
  /* Encode works on your files: the ones you choose or drop on a tool or the Convert list are its recents. SHOWAVE
     keeps a copy of a file up to 4 MB, so Open Recent puts it back on that tool; a larger file is named and its tool
     opened, and you choose it again (a browser never gets a file's place on disk). */
  function encodeAdapter() {
    const MAX = 4 * 1024 * 1024;
    const toolName = id => { try { const t = (global.OpenLiveTools && global.OpenLiveTools.TOOLS || []).find(x => x.id === id); return t ? t.name : ''; } catch (_) { return ''; } };
    const size = bytes => bytes >= 1048576 ? (bytes / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(bytes / 1024)) + ' KB';
    const TYPES = { mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mkv: 'video/x-matroska', mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4',
      ogg: 'audio/ogg', flac: 'audio/flac', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', pdf: 'application/pdf',
      pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', ppt: 'application/vnd.ms-powerpoint', txt: 'text/plain' };
    const typeOf = name => TYPES[(String(name).split('.').pop() || '').toLowerCase()] || 'application/octet-stream';
    const activeTool = () => { const card = doc.querySelector('.tool-card[aria-pressed="true"]'); return card ? card.dataset.tool || '' : ''; };
    function record(file, input, tool) {
      if (!file || !file.name) return;
      const small = file.size > 0 && file.size <= MAX;
      remember('encode', { kind: 'encode-file', ref: [input, tool, file.name, file.size].join('|').slice(0, 500), title: file.name,
        detail: (tool ? toolName(tool) || 'Tools' : 'Convert') + ' · ' + size(file.size) + (small ? '' : ' · choose it again to reopen') }, small ? file : undefined)
        .catch(error => console.warn('[recents]', error));
    }
    doc.addEventListener('change', event => {
      const input = event.target;
      if (!event.isTrusted || !input || input.type !== 'file' || !input.files || !input.files.length) return;
      if (input.id === 'toolFile') record(input.files[0], 'toolFile', activeTool());
      else if (input.id === 'filePick') [...input.files].slice(0, LIMIT).forEach(file => record(file, 'filePick', ''));
    }, true);
    doc.addEventListener('drop', event => {
      const files = event.isTrusted && event.dataTransfer && event.dataTransfer.files;
      if (!files || !files.length) return;
      if (event.target.closest && event.target.closest('#toolDrop')) record(files[0], 'toolFile', activeTool());
      else [...files].slice(0, LIMIT).forEach(file => record(file, 'filePick', ''));
    }, true);
    return {
      async open(entry) {
        const [input, tool, name] = String(entry.ref).split('|');
        const tab = doc.querySelector('.win-tab[data-pane="' + (input === 'toolFile' ? 'tTools' : 'tConvert') + '"]');
        if (tab && tab.getAttribute('aria-selected') !== 'true') tab.click();
        if (tool) {
          const card = doc.querySelector('.tool-card[data-tool="' + (global.CSS && CSS.escape ? CSS.escape(tool) : tool) + '"]');
          if (card && card.getAttribute('aria-pressed') !== 'true') card.click();
        }
        const target = await until(() => doc.getElementById(input), 4000);
        if (!target) { say('Encode could not show where “' + name + '” goes.', true); return; }
        if (!entry.copy) { say('Choose “' + name + '” again' + (tool ? ' for ' + (toolName(tool) || 'this tool') : '') + ': SHOWAVE keeps copies of files up to 4 MB only.'); return; }
        let blob;
        try { blob = await keptBlob(entry.copy); }
        catch (_) { await mark('encode', entry, true); say('“' + name + '” is no longer on this PC.', true); return; }
        const box = new DataTransfer();
        box.items.add(new File([blob], name, { type: typeOf(name) }));
        target.files = box.files;
        target.dispatchEvent(new Event('change', { bubbles: true }));
        await mark('encode', entry, false);
        say(input === 'toolFile' ? 'Ready: ' + name + '. Press Run.' : 'Added ' + name + '.');
      }
    };
  }

  /* ------------------------------------------------------------------ Sign projects */
  function signAdapter() {
    const studio = () => { const S = global.ShowaveSigningStudio; return S && typeof S.openProject === 'function' && typeof S.on === 'function' ? S : null; };
    let last = '';
    const name = p => String(p && (p.name || p.title) || '').trim();
    async function projects() { const S = await until(studio, 20000); return S ? S.listProjects() : []; }
    until(studio, 30000).then(S => {
      if (!S) return;
      S.on('project', project => {
        if (!project || !project.id || project.id === last) return;
        last = project.id;
        projects().then(all => {
          const found = (all || []).find(p => p.id === project.id) || project;
          return remember('signing', { kind: 'sign-project', ref: String(project.id), title: name(found) || 'Untitled project',
            detail: found.event || found.venue || '' });
        }).catch(error => console.warn('[recents]', error));
      });
      S.on('projects', all => {
        const ids = new Set((all || []).map(p => p.id));
        list('signing').forEach(entry => { if (entry.kind === 'sign-project') mark('signing', entry, !ids.has(entry.ref)); });
      });
    });
    return {
      canNew: true,
      async open(entry) {
        const S = await until(studio, 20000);
        if (!S) { say('Sign is still starting. Choose the recent again in a moment.', true); return; }
        const all = await S.listProjects();
        if (!(all || []).some(p => p.id === entry.ref)) { await mark('signing', entry, true); say('“' + entry.title + '” is no longer in Sign (archived or removed).', true); return; }
        await mark('signing', entry, false);
        S.openProject(entry.ref);
      },
      async newProject() { const S = await until(studio, 20000); if (S && typeof S.newProject === 'function') S.newProject(); }
    };
  }

  /* ------------------------------------------------------------------ Book Studio projects */
  function bookAdapter() {
    const frame = () => doc.getElementById('bksFrame');
    const origin = () => { const f = frame(); try { const url = new URL(f && f.src || '', global.location.href); return url.origin !== global.location.origin && /^https?:$/.test(url.protocol) ? url.origin : null; } catch (_) { return null; } };
    let ready = false, last = '', pending = null, started = false, api = null;
    /* Where you left off: the studio opens its own last project, which a desktop restart forgets; once per window
       session, if your most recent Book Studio project is another one, it is opened instead. */
    async function firstProject(project) {
      await load().catch(() => null);
      const newest = list('book-studio').find(entry => !entry.missing);
      let first = true;
      try { first = !global.sessionStorage.getItem('showave.recents.reopened.book-studio'); global.sessionStorage.setItem('showave.recents.reopened.book-studio', '1'); } catch (_) {}
      if (first && newest && newest.ref !== project && api) { say('Reopening “' + newest.title + '”, where you left off.'); await api.open(newest); return; }
      last = project;
      remember('book-studio', { kind: 'book-project', ref: project.slice(0, 200), title: project.slice(0, 160) }).catch(error => console.warn('[recents]', error));
    }
    global.addEventListener('message', event => {
      const f = frame(), data = event.data;
      if (!f || event.source !== f.contentWindow || event.origin !== origin() || !data || typeof data !== 'object') return;
      if (data.type === 'bookflipfilms:ready') ready = true;
      else if (data.type === 'bookflipfilms:linked' && typeof data.project === 'string' && data.project && data.project !== last) {
        ready = true;
        if (!started) { started = true; firstProject(data.project); return; }
        last = data.project;
        remember('book-studio', { kind: 'book-project', ref: data.project.slice(0, 200), title: data.project.slice(0, 160) }).catch(error => console.warn('[recents]', error));
      } else if (data.type === 'bookflipfilms:opened' && pending && data.project === pending.name) { pending.resolve(data); pending = null; }
    });
    async function studioWindow() {
      if (!origin() || !ready) {
        const start = doc.getElementById('bksStart');
        if (!origin() && start && !start.disabled && start.offsetParent) start.click();
        await until(() => origin() && ready, 90000);
      }
      const f = frame();
      return origin() && f && f.contentWindow ? f.contentWindow : null;
    }
    return (api = {
      canNew: true,
      async open(entry) {
        const target = await studioWindow();
        if (!target) { say('Book Studio is not running. Start it, then choose the recent again.', true); return; }
        const answer = new Promise(resolve => { pending = { name: entry.ref, resolve }; setTimeout(() => resolve(null), 8000); });
        target.postMessage({ type: 'showave:open-project', version: 1, name: entry.ref }, origin());
        const reply = await answer;
        if (!reply) { say('Book Studio did not answer. It may need the recents update; pick “' + entry.title + '” in its project list.', true); return; }
        await mark('book-studio', entry, !reply.found);
        if (!reply.found) say('“' + entry.title + '” is no longer in Book Studio’s projects folder.', true);
      },
      async newProject() {
        const target = await studioWindow();
        if (!target) { say('Book Studio is not running. Start it first.', true); return; }
        target.postMessage({ type: 'showave:new-project', version: 1 }, origin());
      }
    });
  }

  /* ------------------------------------------------------------------ Shows (the host window) */
  function showAdapter() {
    const projects = () => global.OpenLiveProjects && typeof global.OpenLiveProjects.list === 'function' ? global.OpenLiveProjects : null;
    let syncing = null;
    function sync() {
      if (syncing) return syncing;
      syncing = (async () => {
        const P = projects(); if (!P) return;
        const records = await P.list().catch(() => null);
        if (!Array.isArray(records)) return;
        await load();
        const entries = records.filter(r => r && r.id && r.recentSaved !== false).slice(0, LIMIT).map(r => ({
          kind: 'show', ref: String(r.id), title: String(r.name || 'Untitled Show').replace(/\.openlive\.json$/i, ''),
          detail: r.copyOnly ? 'Saved copy' : '', at: Number(r.recentAt || r.updatedAt) || 0 }));
        const now = list('show').map(e => e.ref + '\u0000' + e.title).join('\u0001');
        if (now === entries.map(e => e.ref + '\u0000' + e.title).join('\u0001')) return;
        await change({ op: 'sync', workspace: 'show', entries });
      })().catch(error => console.warn('[recents]', error)).finally(() => { syncing = null; });
      return syncing;
    }
    /* A Show opens through Home's own recent row, so it takes the same path (unsaved-changes question, live or
       offline session, errors) as a click there; New Show is the Show menu's own Ctrl+N. */
    const row = id => [...doc.querySelectorAll('#showave-start-recent-list [data-recent-id]')].find(item => item.dataset.recentId === id) || null;
    return {
      sync,
      canNew: true,
      async open(entry) {
        const splash = global.OpenLiveStartSplash;
        if (!splash || typeof splash.showSplash !== 'function') { say('Shows open from Home; Home is not ready yet.', true); return; }
        splash.showSplash();
        let target = await until(() => row(entry.ref), 6000);
        const more = doc.getElementById('showave-start-more');
        if (!target && more && !more.hidden) { more.click(); target = await until(() => row(entry.ref), 3000); }
        if (!target) { await mark('show', entry, true); say('“' + entry.title + '” is no longer in SHOWAVE’s recent Shows. Use Open… to find it.', true); return; }
        const status = doc.getElementById('showave-start-status'), backdrop = doc.getElementById('showave-start-backdrop');
        if (status) status.textContent = '';
        target.click();
        const outcome = await until(() => status && status.classList.contains('is-error') && status.textContent ? status.textContent
          : backdrop && backdrop.hidden ? 'opened' : null, 20000);
        if (outcome === 'opened') await mark('show', entry, false);
        else if (outcome && /(could not be read|not found|no longer|ENOENT|cannot find|does not exist|no such file|unavailable)/i.test(outcome)) await mark('show', entry, true);
        sync();
      },
      async newProject() {
        const target = doc.activeElement && doc.activeElement !== doc.body ? doc.activeElement : doc.body;
        target.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', code: 'KeyN', ctrlKey: true, bubbles: true, cancelable: true }));
      }
    };
  }

  const ADAPTERS = {};
  function adapterFor(ws) {
    if (ADAPTERS[ws]) return ADAPTERS[ws];
    if (ws === 'show' && isHost) return (ADAPTERS.show = showAdapter());
    if (ws !== here) return null;
    if (ws === 'grid') return (ADAPTERS[ws] = gridAdapter());
    if (ws === 'broadcast') return (ADAPTERS[ws] = broadcastAdapter());
    if (ws === 'chaser') return (ADAPTERS[ws] = chaserAdapter());
    if (ws === 'encode') return (ADAPTERS[ws] = encodeAdapter());
    if (ws === 'timeline') return (ADAPTERS[ws] = timelineAdapter());
    if (SNAPSHOTS[ws]) return (ADAPTERS[ws] = snapshotWatcher(ws));
    if (ws === 'signing') return (ADAPTERS[ws] = signAdapter());
    if (ws === 'book-studio') return (ADAPTERS[ws] = bookAdapter());
    return null;
  }
  const SUPPORTED = new Set(['show', 'signing', 'book-studio', 'grid', 'map', 'broadcast', 'chaser', 'encode', 'timeline']);
  const NEW_LABEL = { show: 'New Show', signing: 'New Sign project…', 'book-studio': 'New Book Studio project…', grid: 'New layout…', map: 'New setup…', broadcast: 'New studio…', timeline: 'New Timeline' };

  /* ------------------------------------------------------------------ open and new requests */
  /* The File menu and Home live in the host window; the workspace runs in its own frame or window. A request
     goes through window storage, so the workspace takes it whether it is open already or opens because of it. */
  async function run(request) {
    const adapter = adapterFor(request.ws);
    if (!adapter) return;
    try {
      if (/^new(?::|$)/.test(request.action)) { if (adapter.newProject) await adapter.newProject(request.action.split(':')[1] || ''); return; }
      await load(true);
      const entry = find(request.ws, request.id);
      if (!entry) { say('That recent is no longer in the list.', true); return; }
      await adapter.open(entry);
    } catch (error) { say((error && error.message) || 'The recent could not be opened.', true); }
  }
  function takeRequest() {
    if (!here || isHost) return;
    let request = null;
    try { request = JSON.parse(global.localStorage.getItem(REQUEST_KEY) || 'null'); } catch (_) {}
    if (!request || request.ws !== here || !(Date.now() - request.at < 120000)) return;
    try { global.localStorage.removeItem(REQUEST_KEY); } catch (_) {}
    run(request);
  }
  async function request(ws, entry, action) {
    const host = global.OpenLiveWorkspaceHost;
    if (ws === 'show') { try { if (host && host.current() !== 'show') await host.activate('show'); } catch (_) {} return run({ ws, action, id: entry && entry.id }); }
    try { global.localStorage.setItem(REQUEST_KEY, JSON.stringify({ ws, action, id: entry ? entry.id : null, at: Date.now() })); }
    catch (_) { say('SHOWAVE could not pass the request to ' + TITLES[ws] + '.', true); return; }
    if (host) {
      try { await host.activate(ws); } catch (error) { say((error && error.message) || TITLES[ws] + ' could not be opened.', true); return; }
      const frame = host.getFrame && host.getFrame(ws);
      /* An open workspace hears the storage event; one that was asleep reads the request when it starts. */
      try { if (frame && frame.contentWindow && frame.contentWindow.ShowaveRecents) frame.contentWindow.ShowaveRecents.takeRequest(); } catch (_) {}
    }
  }

  /* ------------------------------------------------------------------ File menu (host top bar) */
  function entryLabel(entry) { return entry.title + (entry.missing ? '  (missing)' : ''); }
  function recentItems(ws) {
    const entries = shownList(ws);   // without what Home has just taken off (showave-recents-clear-2026-11-30)
    if (!entries.length) return [{ l: 'Nothing yet', dis: 1, title: 'Open or save something in ' + TITLES[ws] + ' and it appears here.' }];
    const removable = ws !== 'show' || showsOneByOne();
    const items = entries.map(entry => entry.missing
      ? { l: entryLabel(entry), title: 'Not found where SHOWAVE last saw it.', sub: [
          { l: 'Try to Open', fn: () => request(ws, entry, 'open') }].concat(removable ? [
          { l: 'Remove from List', fn: () => forgetNow(ws, entry).catch(error => say(error.message, true)) }] : []) }
      : { l: entryLabel(entry), title: [entry.detail, when(entry.at)].filter(Boolean).join(' · '), fn: () => request(ws, entry, 'open') });
    items.push({ sep: 1 }, { l: 'Clear Recent', fn: () => { if (global.confirm(clearQuestion(ws))) clearNow(ws).catch(error => say(error.message, true)); } });
    return items;
  }
  function allItems() {
    const all = [];
    Object.keys(TITLES).forEach(ws => shownList(ws).forEach(entry => all.push({ ws, entry })));
    all.sort((a, b) => (b.entry.at || 0) - (a.entry.at || 0));
    if (!all.length) return [{ l: 'Nothing yet', dis: 1 }];
    return all.slice(0, 10).map(({ ws, entry }) => ({ l: entryLabel(entry) + '  ·  ' + TITLES[ws],
      title: [entry.detail, when(entry.at)].filter(Boolean).join(' · '), fn: () => request(ws, entry, 'open') }));
  }
  function fileItems() {
    const host = global.OpenLiveWorkspaceHost, active = (host && host.current && host.current()) || 'show';
    const ws = LIST_OF[active] || active, items = [{ l: TITLES[active] || 'SHOWAVE', dis: 1 }];
    if (SUPPORTED.has(ws)) {
      if (ws === 'chaser') items.push({ l: 'New from SHOWAVE Map', fn: () => request(ws, null, 'new') },
        { l: 'New Checkered Starter', fn: () => request(ws, null, 'new:checkered') });
      else if (NEW_LABEL[ws]) items.push({ l: NEW_LABEL[ws], fn: () => request(ws, null, 'new') });
      items.push({ l: LIST_OF[active] ? 'Open Recent Show' : 'Open Recent', sub: recentItems(ws) });
      if (LIST_OF[active]) items.push({ l: TITLES[active] + ' is saved inside the Show.', dis: 1 });
    } else if (active === 'forge') items.push({ l: 'Forge (Preview) cannot save patches yet, so it has nothing to reopen.', dis: 1 });
    else items.push({ l: 'No recents for ' + (TITLES[active] || 'this window') + '.', dis: 1 });
    items.push({ sep: 1 }, { l: 'Recent in All Workspaces', sub: allItems() });
    return items;
  }
  /* The File menu is drawn with the markup and classes of SHOWAVE's own menus (.dropdown, .dd-item, .dd-sep), so it
     looks and reads like them; app.js keeps its menu builder private. */
  const openMenus = [];
  function closeMenus(level) {
    while (openMenus.length > level) { const menu = openMenus.pop(); if (menu._opener) menu._opener.setAttribute('aria-expanded', 'false'); menu.remove(); }
    const top = doc.getElementById('showave-recents-file');
    if (!level && top) { top.classList.remove('open'); top.setAttribute('aria-expanded', 'false'); }
  }
  /* Closes these menus on a press elsewhere, on Escape (a menu opened with the mouse has no focus inside it) and when
     the window loses focus (a press in a workspace frame), and gives focus back to what opened them. */
  let closerReady = false;
  function ensureCloser() {
    if (closerReady) return;
    closerReady = true;
    doc.addEventListener('mousedown', event => {
      const opener = openMenus[0] && openMenus[0]._opener;
      if (!openMenus.length || openMenus.some(menu => menu.contains(event.target)) || (opener && opener.contains(event.target))) return;
      closeMenus(0);
    }, true);
    global.addEventListener('blur', () => closeMenus(0));
    doc.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || !openMenus.length || openMenus.some(menu => menu.contains(doc.activeElement))) return;
      const back = openMenus[0]._opener;
      event.preventDefault(); event.stopPropagation(); closeMenus(0);
      if (back) back.focus({ preventScroll: true });
    }, true);
  }
  function drawMenu(items, x, y, level, opener) {
    ensureCloser();
    closeMenus(level);
    const menu = doc.createElement('div');
    menu.className = 'dropdown showave-recents-menu'; menu.setAttribute('role', 'menu'); menu._opener = opener;
    menu.style.left = Math.round(x) + 'px'; menu.style.top = Math.round(y) + 'px'; menu.style.zIndex = String(2147482000 + level);
    const first = () => menu.querySelector('.dd-item:not(.disabled)');
    items.forEach(item => {
      if (item.sep) { const sep = doc.createElement('div'); sep.className = 'dd-sep'; sep.setAttribute('role', 'separator'); menu.appendChild(sep); return; }
      const row = doc.createElement('div');
      row.className = 'dd-item' + (item.dis ? ' disabled' : ''); row.setAttribute('role', 'menuitem'); row.tabIndex = -1;
      if (item.dis) row.setAttribute('aria-disabled', 'true');
      const check = doc.createElement('span'), label = doc.createElement('span');
      check.className = 'chk'; label.className = 'dd-label'; label.textContent = item.l;
      row.append(check, label);
      if (item.title) row.title = item.title;
      if (item.sub) { const arrow = doc.createElement('span'); arrow.className = 'arrow'; arrow.textContent = '▸'; row.appendChild(arrow); row.setAttribute('aria-haspopup', 'menu'); row.setAttribute('aria-expanded', 'false'); }
      row._open = item.sub && !item.dis ? () => { const r = row.getBoundingClientRect(); row.setAttribute('aria-expanded', 'true'); return drawMenu(item.sub, r.right - 2, r.top - 3, level + 1, row); } : null;
      row._run = item.fn && !item.dis ? () => { closeMenus(0); item.fn(); } : null;
      row.addEventListener('mouseenter', () => { row.focus({ preventScroll: true }); if (row._open) row._open(); else closeMenus(level + 1); });
      row.addEventListener('mousedown', event => { event.preventDefault(); event.stopPropagation(); });
      row.addEventListener('click', event => { event.stopPropagation(); if (row._run) row._run(); else if (row._open) row._open(); });
      menu.appendChild(row);
    });
    menu.addEventListener('keydown', event => {
      const rows = [...menu.querySelectorAll('.dd-item:not(.disabled)')], at = rows.indexOf(doc.activeElement), here = doc.activeElement;
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { const next = rows[(at + (event.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length]; if (next) next.focus(); }
      else if ((event.key === 'Enter' || event.key === ' ') && here && here._run) here._run();
      else if ((event.key === 'Enter' || event.key === ' ' || event.key === 'ArrowRight') && here && here._open) { const sub = here._open(); const f = sub && sub.querySelector('.dd-item:not(.disabled)'); if (f) f.focus(); }
      else if (event.key === 'ArrowLeft' && level > 0) { const back = menu._opener; closeMenus(level); if (back) back.focus(); }
      else if (event.key === 'Escape' || event.key === 'Tab') { const back = level ? menu._opener : doc.getElementById('showave-recents-file'); closeMenus(level); if (back) back.focus(); }
      else return;
      event.preventDefault(); event.stopPropagation();
    });
    doc.body.appendChild(menu); openMenus.push(menu);
    const box = menu.getBoundingClientRect();
    if (box.right > global.innerWidth) menu.style.left = Math.max(0, level && opener ? opener.getBoundingClientRect().left - box.width + 2 : global.innerWidth - box.width - 4) + 'px';
    if (box.bottom > global.innerHeight) menu.style.top = Math.max(0, global.innerHeight - box.height - 4) + 'px';
    menu._first = first;
    return menu;
  }
  function installFileMenu() {
    const menus = doc.getElementById('menus');
    if (!menus) return false;
    let top = doc.getElementById('showave-recents-file');
    const place = () => {
      if (!top) {
        top = doc.createElement('div'); top.id = 'showave-recents-file'; top.className = 'menu-top'; top.textContent = 'File';
        top.dataset.menuLabel = 'File'; top.tabIndex = -1; top.setAttribute('role', 'menuitem'); top.setAttribute('aria-haspopup', 'menu'); top.setAttribute('aria-expanded', 'false');
        const open = async focusFirst => {
          top.classList.add('open'); top.setAttribute('aria-expanded', 'true');
          const draw = () => { const r = top.getBoundingClientRect(), menu = drawMenu(fileItems(), r.left, r.bottom, 0, top); if (focusFirst && menu._first()) menu._first().focus(); };
          draw();
          const before = JSON.stringify(cache || {});
          await Promise.race([Promise.all([load(true), ADAPTERS.show ? ADAPTERS.show.sync() : null]), wait(1500)]).catch(() => {});
          if (top.classList.contains('open') && openMenus.length === 1 && JSON.stringify(cache || {}) !== before) draw();
        };
        // No stopPropagation: SHOWAVE's own menus close on this press like on any other.
        top.addEventListener('mousedown', event => { if (event.button !== 0) return; event.preventDefault(); if (top.classList.contains('open')) closeMenus(0); else open(false); });
        top.addEventListener('keydown', event => {
          if (event.key === 'Enter' || event.key === ' ' || event.key === 'ArrowDown') { event.preventDefault(); event.stopPropagation(); open(true); }
          else if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
            const tops = [top, ...menus.querySelectorAll('.menu-top')], next = tops[event.key === 'ArrowRight' ? 1 : tops.length - 1];
            if (next) { event.preventDefault(); event.stopPropagation(); next.focus({ preventScroll: true }); }
          }
        });
        ensureCloser();
      }
      /* Just before the Show's menu row, not inside it: the workspace host brings Show forward for a press on
         "#menus .menu-top" (those menus act on the Show), and File serves the workspace in front. */
      if (top.parentNode !== menus.parentNode || top.nextSibling !== menus) menus.parentNode.insertBefore(top, menus);
    };
    if (![...menus.querySelectorAll('.menu-top')].length || !menus.parentNode) return false;   // app.js has not drawn the menu bar yet
    place();
    new MutationObserver(() => { if (!top.isConnected || top.nextSibling !== menus) place(); }).observe(menus.parentNode, { childList: true });
    return true;
  }

  /* ------------------------------------------------------------------ Home › Recent Files */
  function installHome() {
    const section = doc.querySelector('.showave-start-recent'), showList = doc.getElementById('showave-start-recent-list');
    if (!section || !showList) return false;
    const box = doc.createElement('div'); box.id = 'showave-recents-home'; box.className = 'showave-recents-home';
    const style = doc.createElement('style'); style.id = 'showave-recents-home-style';
    /* Home's middle band has a fixed height and the footer (What's New, Donate) sits right under it: the whole
       Recent Files column becomes one scrolling list inside the band, so nothing spills over the footer. */
    /* 159px = the band's 186px less its 15px + 12px padding: the height Home's own Recent Files list is designed for. */
    style.textContent = '.showave-start-recent.showave-recents-on{max-height:159px;min-height:0;overflow-y:auto;scrollbar-width:thin}' +
      '.showave-start-recent.showave-recents-on .showave-start-recent-list{max-height:none;overflow:visible}' +
      '.showave-recents-home h3{margin:6px 0 2px;font-size:11px;font-weight:600;letter-spacing:.02em;opacity:.7}' +
      '.showave-recents-home .showave-start-recent-name{flex:1 1 auto;min-width:0}' +
      '.showave-recents-home .showave-start-recent-meta{flex:0 0 auto;white-space:nowrap}' +
      '.showave-recents-home .showave-recents-missing{opacity:.6}.showave-recents-home .showave-recents-missing .showave-start-recent-meta::after{content:" · missing"}' +
      '.showave-start-recent-item.showave-recents-show-missing .showave-start-recent-meta::after{content:" · missing"}';
    doc.head.appendChild(style);
    section.appendChild(box);
    const icon = '<svg class="showave-start-icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M10 2H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h7a1 1 0 0 0 1-1V5ZM10 2v3h3M1.25 8.5H7.5M3 6.75 1.25 8.5 3 10.25" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    /* showave-recents-clear-2026-11-30: Clear beside the heading, a remove (×) on each row, Remove from list on a missing
       item and a note with Undo under the list. What Home takes off a list stays in the store until Home closes. */
    style.textContent +=
      '.showave-recents-head{display:flex;align-items:center;gap:8px;min-width:0;margin:0 0 5px}' +
      '.showave-start-recent .showave-recents-head h2{flex:1 1 auto;min-width:0;margin:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
      '.showave-recents-key{flex:none;min-height:18px;margin:0;padding:0 6px;border:0;border-radius:2px;background:transparent;color:#aaa;font:inherit;font-size:11px;line-height:18px;cursor:pointer}' +
      '.showave-recents-key:hover:not(:disabled){background:#333;color:#fff}' +
      '.showave-recents-key:disabled{opacity:.5;cursor:default}' +
      // A row at rest is exactly as before: the remove key floats over the end of the row only while the row is pointed
      // at or has keyboard focus (always on touch screens).
      '.showave-recents-row{position:relative;min-width:0}' +
      '.showave-recents-row[hidden]{display:none}' +
      '.showave-recents-row:hover>.showave-start-recent-item,.showave-recents-row:has(:focus-visible)>.showave-start-recent-item{background:#333;color:#fff}' +
      '.showave-recents-remove{position:absolute;top:50%;right:2px;display:grid;place-items:center;width:19px;height:19px;margin:-9.5px 0 0;padding:0;border:0;border-radius:2px;background:#333;color:#bbb;box-shadow:-12px 0 8px -4px #333;opacity:0;pointer-events:none;cursor:pointer}' +
      '.showave-recents-row:hover>.showave-recents-remove,.showave-recents-row:has(:focus-visible)>.showave-recents-remove{opacity:1;pointer-events:auto}' +
      '.showave-recents-remove:hover:not(:disabled){background:#4a4a4a;color:#fff}' +
      '.showave-recents-remove:disabled{color:#777;cursor:default}' +
      '.showave-recents-remove svg{display:block;width:10px;height:10px;fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round}' +
      '@media (hover:none),(pointer:coarse){.showave-recents-remove{opacity:1;pointer-events:auto}}' +
      '.showave-recents-row>.showave-start-recent-item[aria-expanded="true"]{box-shadow:inset 0 0 0 999px color-mix(in srgb,var(--color-accent,#4c8dff) 18%,transparent);color:#fff}' +
      '.showave-recents-choice{display:flex;flex-wrap:wrap;align-items:center;gap:2px 4px;margin:2px 0 5px 23px;color:#aaa;font-size:11px;line-height:16px}' +
      '.showave-recents-choice>span{flex:1 0 100%;text-wrap:pretty}' +
      '.showave-recents-note{margin:6px 0 0;color:#aaa;font-size:11px;line-height:16px;text-wrap:pretty}' +
      '.showave-recents-keys{display:inline-flex;gap:4px;white-space:nowrap;vertical-align:baseline}' +
      '#showave-start-shell .showave-recents-note:focus-visible{outline:none}' +
      '.showave-recents-note .showave-recents-key,.showave-recents-choice .showave-recents-key{color:#ddd;background:#ffffff14}' +
      '.showave-recents-note .showave-recents-key:hover:not(:disabled),.showave-recents-choice .showave-recents-key:hover:not(:disabled){background:#3d3d3d;color:#fff}';
    const backdrop = doc.getElementById('showave-start-backdrop'), title = doc.getElementById('showave-start-recent-title');
    const head = doc.createElement('div'); head.className = 'showave-recents-head';
    if (title) { title.before(head); head.appendChild(title); } else section.prepend(head);
    const clearKey = smallKey('Clear'); clearKey.id = 'showave-recents-clear'; clearKey.hidden = true; head.appendChild(clearKey);
    const note = doc.createElement('div'); note.id = 'showave-recents-note'; note.className = 'showave-recents-note';
    note.setAttribute('role', 'status'); note.tabIndex = -1; note.hidden = true; section.appendChild(note);
    let expanded = null, asking = false, watcher = null;
    const toolOf = () => section.closest('[data-welcome-tool]')?.dataset.welcomeTool || 'show';
    const listsHere = ws => ws !== 'show' && !!TITLES[ws];
    const esc = value => global.CSS.escape(String(value));
    function smallKey(label) {
      const key = doc.createElement('button'); key.type = 'button'; key.className = 'showave-recents-key'; key.textContent = label;
      return key;
    }
    function keyGroup(...keys) {   // keys that wrap to the next line together, never one by one
      const group = doc.createElement('span'); group.className = 'showave-recents-keys';
      keys.forEach((key, i) => { if (i) group.append(' '); group.append(key); });
      return group;
    }
    function hideHome() {
      if (global.OpenLiveStartSplash && typeof global.OpenLiveStartSplash.hideSplash === 'function') { try { global.OpenLiveStartSplash.hideSplash(); } catch (_) {} }
    }
    function removeKey(name, run) {
      const key = doc.createElement('button'); key.type = 'button'; key.className = 'showave-recents-remove';
      key.title = 'Remove from list'; key.setAttribute('aria-label', 'Remove “' + name + '” from the list');
      key.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="m4.5 4.5 7 7m0-7-7 7"/></svg>';
      key.addEventListener('click', event => { event.stopPropagation(); if (!key.disabled) run(key); });
      return key;
    }
    function row(ws, entry) {
      const wrap = doc.createElement('div'); wrap.className = 'showave-recents-row'; wrap.dataset.recentsEntry = entry.id;
      const button = doc.createElement('button'); button.type = 'button';
      button.className = 'showave-start-recent-item' + (entry.missing ? ' showave-recents-missing' : '');
      const glyph = doc.createElement('span'); glyph.innerHTML = icon;
      const name = doc.createElement('span'), meta = doc.createElement('span');
      name.className = 'showave-start-recent-name'; name.textContent = entry.title;
      meta.className = 'showave-start-recent-meta'; meta.textContent = TITLES[ws];
      button.title = (entry.missing ? 'Not found where SHOWAVE last saw it. Choose it to try again or to remove it from the list.' : 'Open in ' + TITLES[ws]) +
        (entry.at ? ' · ' + when(entry.at) : '');
      button.append(glyph.firstChild, name, meta);
      const x = removeKey(entry.title, key => take(ws, [[entry.id, entry.at]], 'remove', entry.title, key));
      wrap.append(button, x);
      if (!entry.missing) {
        button.addEventListener('click', () => { hideHome(); request(ws, entry, 'open'); });
        return [wrap];
      }
      /* A missing item says so first and offers its two ways on: try to open it again, or take it off the list. */
      const open = expanded === entry.id;
      button.setAttribute('aria-expanded', String(open));
      button.addEventListener('click', () => { expanded = open ? null : entry.id; render(); focusEntry(entry.id); });
      if (!open) return [wrap];
      const choice = doc.createElement('div'); choice.id = 'showave-recents-choice'; choice.className = 'showave-recents-choice';
      choice.setAttribute('role', 'group'); choice.setAttribute('aria-label', entry.title);
      button.setAttribute('aria-controls', choice.id);
      const text = doc.createElement('span'); text.textContent = 'Not found where SHOWAVE last saw it.';
      const again = smallKey('Try again'), drop = smallKey('Remove from list');
      again.addEventListener('click', () => { expanded = null; hideHome(); request(ws, entry, 'open'); });
      drop.addEventListener('click', () => { expanded = null; take(ws, [[entry.id, entry.at]], 'remove', entry.title, x); });
      choice.append(text, again, drop);
      return [wrap, choice];
    }
    function render() {
      const ws = toolOf();
      if (homeBatch && homeBatch.ws !== ws) commitHome(false);   // another tool's list is shown: the last one's changes are final
      if (asking && ws !== 'show') asking = false;
      const items = listsHere(ws) ? shownList(ws).slice().sort((a, b) => (b.at || 0) - (a.at || 0)) : [];
      if (expanded && !items.some(entry => entry.id === expanded && entry.missing)) expanded = null;
      box.replaceChildren();
      // The column heading identifies the active tool.
      items.slice(0, LIMIT).forEach(entry => row(ws, entry).forEach(node => box.appendChild(node)));
      if (listsHere(ws) && !items.length && !heldIds(ws)) {
        const empty = doc.createElement('p'); empty.className = 'showave-start-empty'; empty.textContent = 'No recent items.'; box.appendChild(empty);
      }
      section.classList.toggle('showave-recents-on', items.length > 0);
      showNote();
      decorate();
    }
    function decorate() {
      const ws = toolOf(), shows = list('show');
      const missing = new Set(shows.filter(entry => entry.missing).map(entry => entry.ref));
      const seen = new Map(shows.map(entry => [entry.ref, entry.at || 0]));
      hiddenShows.forEach((at, id) => { if ((seen.get(id) || 0) > at) hiddenShows.delete(id); });   // opened or saved again since
      const held = heldIds('show'), single = showsOneByOne();
      let shown = 0, busyRows = false, wrapped = false;
      showList.querySelectorAll('[data-recent-id]').forEach(button => {
        const id = button.dataset.recentId;
        button.classList.toggle('showave-recents-show-missing', missing.has(id));
        let wrap = button.parentElement;
        if (!wrap || !wrap.classList.contains('showave-recents-row')) {
          wrap = doc.createElement('div'); wrap.className = 'showave-recents-row'; wrapped = true;
          button.replaceWith(wrap); wrap.appendChild(button);
          if (single) {
            const name = (button.querySelector('.showave-start-recent-name') || button).textContent;
            wrap.appendChild(removeKey(name, key => takeShow(id, name, key)));
          }
        }
        const x = wrap.querySelector('.showave-recents-remove');
        if (x) x.disabled = button.disabled;
        busyRows = busyRows || button.disabled;
        wrap.hidden = !!(held && held.has(id)) || hiddenShows.has(id);
        if (!wrap.hidden) shown++;
      });
      const empty = doc.getElementById('showave-start-recent-empty'), more = doc.getElementById('showave-start-more');
      if (ws === 'show' && showList.children.length && !shown) {   // every Show drawn is one Home has taken off the list
        if (empty) empty.hidden = !!(homeBatch && homeBatch.ws === 'show');
        if (more) more.hidden = true;
      }
      const others = box.querySelector('.showave-start-recent-item');
      if (empty && others && !showList.children.length && empty.textContent !== 'No recent Shows') empty.textContent = 'No recent Shows';
      const count = ws === 'show' ? (showProjects() ? shown : 0) : listsHere(ws) ? shownList(ws).length : 0;
      clearKey.hidden = !count || asking;
      clearKey.disabled = ws === 'show' && busyRows;
      clearKey.setAttribute('aria-label', 'Clear ' + (title && title.textContent ? title.textContent : 'the recent list'));
      clearKey.title = ws === 'show' ? 'Clear the list of recent Shows' : 'Clear the recent list of ' + (TITLES[ws] || 'this tool');
      if (wrapped && watcher) watcher.takeRecords();
    }
    function showNote() {
      if (asking) return;
      const batch = homeBatch, ws = toolOf();
      if (!batch || batch.ws !== ws || !batch.ids.size) { note.hidden = true; note.replaceChildren(); return; }
      const n = batch.ids.size, text = doc.createElement('span');
      text.textContent = (batch.cleared ? 'Cleared ' + (n === 1 ? '1 recent item.' : n + ' recent items.')
        : n === 1 ? 'Removed “' + batch.name + '”.' : 'Removed ' + n + ' recent items.') + ' ' + staysLine(ws, n);
      const back = smallKey('Undo');
      back.title = n === 1 ? 'Put it back on the list' : 'Put them back on the list';
      back.addEventListener('click', undo);
      note.replaceChildren(text, ' ', keyGroup(back));
      note.hidden = false;
    }
    /* The open key of the row next to the one being taken off (else the one before), found again after a redraw. */
    function neighbour(from) {
      const wrap = from && from.closest('.showave-recents-row');
      if (!wrap || !wrap.parentNode) return () => null;
      const rows = [...wrap.parentNode.children].filter(node => node.classList.contains('showave-recents-row') && !node.hidden);
      const at = rows.indexOf(wrap), pick = rows[at + 1] || rows[at - 1];
      if (!pick) return () => null;
      const entry = pick.dataset.recentsEntry;
      return () => entry ? box.querySelector('[data-recents-entry="' + esc(entry) + '"] > .showave-start-recent-item')
        : pick.isConnected && !pick.hidden ? pick.querySelector('.showave-start-recent-item') : null;
    }
    function focusEntry(id) {
      const target = box.querySelector('[data-recents-entry="' + esc(id) + '"] > .showave-start-recent-item');
      if (target) target.focus({ preventScroll: false });
    }
    /* Takes items off the list shown, keeps them in the store until Home closes, and offers Undo. */
    function take(ws, pairs, how, name, from) {
      if (!pairs.length) return;
      const next = neighbour(from);
      if (!homeBatch || homeBatch.ws !== ws) { if (homeBatch) commitHome(false); homeBatch = { ws, ids: new Map(), cleared: false, name: '', lastId: null }; }
      pairs.forEach(([id, at]) => homeBatch.ids.set(id, at));
      if (how === 'clear') homeBatch.cleared = true;
      homeBatch.name = name || '';
      homeBatch.lastId = how === 'clear' ? null : pairs[pairs.length - 1][0];
      expanded = null;
      render();
      const target = next() || note.querySelector('.showave-recents-key');
      if (target) target.focus({ preventScroll: false });
    }
    async function takeShow(id, name, key) {
      const stamps = await showStamps(new Set([id])).catch(() => new Map());
      if (!stamps.has(id)) { decorate(); return; }
      take('show', [[id, stamps.get(id)]], 'remove', name, key);
    }
    function undo() {
      const batch = homeBatch;
      homeBatch = null;
      render();
      if (!batch) return;
      const inShows = batch.ws === 'show', id = batch.lastId;
      const back = id ? (inShows ? showList.querySelector('[data-recent-id="' + esc(id) + '"]')
        : box.querySelector('[data-recents-entry="' + esc(id) + '"] > .showave-start-recent-item')) : null;
      const first = (inShows ? showList : box).querySelector('.showave-recents-row:not([hidden]) > .showave-start-recent-item');
      const target = back && !back.closest('[hidden]') ? back : first || clearKey;
      target.focus({ preventScroll: false });
    }
    /* The desktop app's project service can only clear the whole list of recent Shows and cannot put it back: ask once. */
    function ask() {
      asking = true;
      const text = doc.createElement('span'); text.textContent = 'Clear the list of recent Shows? ' + staysLine('show', 2);
      const yes = smallKey('Clear'), no = smallKey('Cancel');
      yes.addEventListener('click', async () => {
        yes.disabled = no.disabled = true;
        let said = 'Recent Shows cleared. ' + staysLine('show', 2);
        try { await clearNow('show'); } catch (error) { said = (error && error.message) || 'The recent Shows could not be cleared.'; }
        asking = false;
        note.replaceChildren(doc.createTextNode(said));
        note.hidden = false;
        decorate();
        note.focus({ preventScroll: false });
      });
      no.addEventListener('click', () => stopAsking(true));
      note.replaceChildren(text, ' ', keyGroup(yes, no));
      note.hidden = false;
      decorate();
      yes.focus({ preventScroll: false });
    }
    function stopAsking(focus) {
      asking = false; note.hidden = true; note.replaceChildren(); decorate();
      if (focus && !clearKey.hidden) clearKey.focus({ preventScroll: false });
    }
    clearKey.addEventListener('click', async () => {
      const ws = toolOf();
      if (ws !== 'show') { take(ws, shownList(ws).map(entry => [entry.id, entry.at]), 'clear'); return; }
      if (!showProjects()) return;
      if (!showsOneByOne()) { ask(); return; }
      const stamps = await showStamps().catch(() => new Map()), held = heldIds('show');
      take('show', [...stamps].filter(([id]) => !(held && held.has(id)) && !hiddenShows.has(id)), 'clear');
    });
    section.addEventListener('keydown', event => {
      const key = event.target.closest && event.target.closest('.showave-recents-key, .showave-recents-remove');
      if (key && (event.key === 'Enter' || event.key === ' ')) {
        // Home owns these keys on its own controls (as openlive-start-splash.js does); the Show's shortcuts never see them.
        event.preventDefault(); event.stopPropagation();
        if (!event.repeat && !key.disabled) key.click();
        return;
      }
      if (event.key !== 'Escape') return;
      if (expanded) { const id = expanded; expanded = null; event.preventDefault(); event.stopPropagation(); render(); focusEntry(id); }
      else if (asking) { event.preventDefault(); event.stopPropagation(); stopAsking(true); }
    });
    // Home closed (or the page goes away): what it took off its list goes from the store now.
    if (backdrop) new MutationObserver(() => {
      if (!backdrop.hidden) return;
      commitHome(false);
      expanded = null; asking = false; note.hidden = true; note.replaceChildren();
    }).observe(backdrop, { attributes: true, attributeFilter: ['hidden'] });
    global.addEventListener('pagehide', () => { commitHome(true); });
    global.addEventListener('showave:welcome-tool', render);
    listeners.add(render);
    // Home redraws its Show rows and empty text itself; follow it, but never react to this column's own changes.
    const mine = record => [box, note, head].some(node => node.contains(record.target)) ||
      (record.target.classList && record.target.classList.contains('showave-recents-row')) ||
      (record.addedNodes.length > 0 && [...record.addedNodes].every(node => node.classList && node.classList.contains('showave-recents-row')));
    let syncTimer = 0;
    watcher = new MutationObserver(records => {
      if (records.every(mine)) return;
      decorate();
      clearTimeout(syncTimer); syncTimer = setTimeout(() => { if (ADAPTERS.show) ADAPTERS.show.sync(); }, 600);
    });
    watcher.observe(section, { childList: true, subtree: true, characterData: true });
    render();
    return true;
  }

  /* ------------------------------------------------------------------ start */
  const local = ws => ws === here || (ws === 'show' && isHost);
  global.ShowaveRecents = Object.freeze({ limit: LIMIT, workspace: here, load, list, remember, remove, clear, request, takeRequest, menuEntries,
    open: (ws, id) => local(ws) ? run({ ws, action: 'open', id }) : request(ws, find(ws, id), 'open'),
    newProject: ws => local(ws) ? run({ ws, action: 'new' }) : request(ws, null, 'new'),
    fileItems: () => fileItems(),
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); } });
  load().catch(error => console.warn('[recents]', error.message));
  if (here && !isHost) {
    adapterFor(here);
    until(() => installOwnMenu(here), 20000);
    const failed = global.__showaveRecentsReopenFailed;
    if (failed) load(true).then(() => { const entry = find(here, failed); if (entry) { mark(here, entry, true); say('“' + entry.title + '” is no longer on this PC.', true); } }).catch(() => {});
    global.addEventListener('storage', event => { if (event.key === REQUEST_KEY && event.newValue) takeRequest(); });
    takeRequest();
  }
  if (isHost) {
    adapterFor('show');
    until(() => installFileMenu(), 20000);
    until(() => installHome(), 20000);
    until(() => projectsReady(), 20000).then(ok => { if (ok) ADAPTERS.show.sync(); });
  }
  function projectsReady() { return !!(global.OpenLiveProjects && typeof global.OpenLiveProjects.list === 'function'); }
})(window);
