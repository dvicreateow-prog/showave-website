/* SHOWAVE Book Studio workspace (showave-book-studio-2026-11-15).
   Shows the Book Flip Films studio, a separate local program on http://127.0.0.1:8796, inside SHOWAVE, and asks
   SHOWAVE's local server to start it when it is not running (devserver /api/book-studio/status|start|stop|open).
   The studio keeps its own look, folder, projects and settings; this page only adds a status bar in the SHOWAVE system
   theme and stores nothing. It starts the studio only while the workspace is shown, never for a background preload.
   Grid Tool layouts (OpenLiveHub grid.screens, showave-book-studio-grid-stages-2026-11-15) are offered to the studio
   page as Book Flip Films stages by postMessage, to the studio's own origin only; the studio adds and saves them itself
   in its "Add this stage" list. A studio page meant for a new tab (the review page) opens here, with Back to studio.
   SHOWAVE's theme (showave-book-studio-look-2026-11-15): the studio page's own colours and font follow SHOWAVE's
   system theme tokens, resolved here and sent the same way whenever the theme changes.
   Send to Book Studio (showave-book-studio-send-2026-11-15): a layout named in the hub domain bookStudioTake (Grid Tool's
   Book Studio key) goes into the project open in the studio as a linked stage, once the studio page is ready and Book
   Studio is shown. The studio page answers with the Grid Tool layouts its open project holds; they go to the Grid Tool's
   Send list as the receipt gridReceiptBookStudio, written only here. A layout without screen cards is one screen.
   Screens view (showave-book-studio-screens-2026-11-17): Films is the studio; Screens is the Grid Tool's own canvas in its
   canvas-only mode (grid-tool.html?embed=canvas), a SHOWAVE page of this origin, so the stage's screens are designed here
   with the same tool. The layouts linked in the open book come first in its Layout list. A Send from it with the Book
   Studio tick reaches the studio at once, because this workspace is on show. The canvas loads on first use. */
(function installBookStudio(global) {
  'use strict';
  const $ = id => document.getElementById(id);
  const root = $('bookStudioRoot');
  if (!root || global.ShowaveBookStudio) return;
  const chip = $('bksStatus'), chipText = chip.querySelector('span'), where = $('bksWhere');
  const frame = $('bksFrame'), panel = $('bksPanel'), heading = $('bksPanelTitle'), message = $('bksPanelText');
  const log = $('bksLog'), start = $('bksStart'), reload = $('bksReload'), browser = $('bksBrowser'), stop = $('bksStop');
  const back = $('bksBack'), Hub = global.OpenLiveHub || null;
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const hosted = (() => { try { return global.parent !== global && !!global.parent.OpenLiveWorkspaceHost; } catch (_) { return false; } })();
  let status = null, shownUrl = '', busy = null, stopTimer = 0, stoppedHere = false, active = !hosted, told = false;
  let layouts = [], studioReady = false, take = null;

  /* Grid Tool layouts -> Book Flip Films stages. Each enabled Grid Tool screen becomes a studio screen: its name, pixel
     size and place in the pixel map (output), its wall (wallName, when two or more screens share it), the main screen
     shows the book, and its place on stage (physical mm, scaled by the book screen's pixels per mm) for the drawing.
     The studio checks and saves the stage itself (stage_of in bookfilm.py); nothing is written from here. */
  const finite = value => value !== null && value !== '' && Number.isFinite(Number(value));
  // A layout without screen cards (one LED wall of cabinets across and down) is one screen, which shows the book.
  function wholeStage(id, record) {
    const w = Math.round(Number(record && record.outputWidthPx)), h = Math.round(Number(record && record.outputHeightPx));
    if (!(w > 0 && h > 0)) return null;
    const name = String(record.name || 'Grid Tool layout').slice(0, 100);
    return { id: String(id).slice(0, 200), name, version: Number(record.send && record.send.version) || 0, screens: [{ name: name.slice(0, 120), w, h, x: 0, y: 0, show: 'book' }] };
  }
  function gridStage(id, record) {
    const cards = (record && record.screenLayout && Array.isArray(record.screenLayout.cards) ? record.screenLayout.cards : [])
      .filter(card => card && card.enabled !== false && card.output && Number(card.output.widthPx) > 0 && Number(card.output.heightPx) > 0)
      .slice(0, 64);
    if (!cards.length) return wholeStage(id, record);
    const wallOf = card => String(card.wallName || '').trim(), shared = new Map();
    cards.forEach(card => { const wall = wallOf(card).toLowerCase(); if (wall) shared.set(wall, (shared.get(wall) || 0) + 1); });
    const main = cards.find(card => card.mainScreen === true) ||
      cards.find(card => /cent(re|er)|main|middle/i.test(wallOf(card) + ' ' + (card.name || '')));
    const area = card => Number(card.output.widthPx) * Number(card.output.heightPx);
    const ref = main || cards.reduce((a, b) => (area(a) >= area(b) ? a : b));
    const physical = cards.every(card => card.physical && finite(card.physical.xMm) && finite(card.physical.yMm) && Number(card.physical.widthMm) > 0);
    const scale = physical ? Number(ref.output.widthPx) / Number(ref.physical.widthMm) : 0;
    const minX = physical ? Math.min(...cards.map(card => Number(card.physical.xMm))) : 0;
    const minY = physical ? Math.min(...cards.map(card => Number(card.physical.yMm))) : 0;
    const shiftX = Math.min(0, ...cards.map(card => Number(card.output.xPx) || 0));
    const shiftY = Math.min(0, ...cards.map(card => Number(card.output.yPx) || 0));
    const turned = cards.some(card => Number(card.output.rotationDeg || 0) % 360 || Number((card.physical && card.physical.rotationDeg) || 0) % 360);
    const screens = cards.map((card, index) => {
      const screen = { name: String(card.name || 'Screen ' + (index + 1)).slice(0, 120),
        w: Math.round(Number(card.output.widthPx)), h: Math.round(Number(card.output.heightPx)),
        x: Math.round((Number(card.output.xPx) || 0) - shiftX), y: Math.round((Number(card.output.yPx) || 0) - shiftY) };
      const wall = wallOf(card);
      if (wall && shared.get(wall.toLowerCase()) > 1) screen.group = wall.slice(0, 120);
      if (card === main) screen.show = 'book';
      if (scale) screen.stage = [Math.round((Number(card.physical.xMm) - minX) * scale), Math.round((Number(card.physical.yMm) - minY) * scale)];
      return screen;
    });
    return { id: String(id).slice(0, 200), name: String(record.name || 'Grid Tool layout').slice(0, 100) + (turned ? ' (rotation not kept)' : ''), version: Number(record.send && record.send.version) || 0, screens };
  }
  function readGrid(value) {
    const records = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    layouts = Object.entries(records).map(([id, record]) => { try { return gridStage(id, record); } catch (_) { return null; } })
      .filter(Boolean).slice(0, 50);
    sendLayouts();
    drawLayoutList();
  }

  /* Screens view: the Grid Tool's canvas for one layout, beside the studio. */
  const viewFilms = $('bksViewFilms'), viewScreens = $('bksViewScreens'), screens = $('bksScreens');
  const layoutWrap = $('bksLayoutWrap'), layoutSelect = $('bksLayout');
  let view = 'films', linked = [], screensLayout = null, screensShown = null;   // screensLayout: a layout id, '' for a new one, null until chosen
  let baseline = new Set();                                                     // the layouts there were when a new one was started
  function defaultLayout() {
    const known = id => layouts.some(layout => layout.id === id);
    const inBook = linked.find(known);
    if (inBook) return inBook;
    let current = '';
    try { current = String((Hub && Hub.get('gridSend', null) || {}).current || ''); } catch (_) { current = ''; }
    return known(current) ? current : layouts.length ? layouts[0].id : '';
  }
  function drawLayoutList() {
    if (!layoutSelect) return;
    if (screensLayout === null || (screensLayout && !layouts.some(layout => layout.id === screensLayout))) screensLayout = defaultLayout();
    else if (screensLayout === '' && screensShown === '') {
      // A new layout was just sent from the canvas: the list names it, and the canvas stays as it is (no reload).
      let current = '';
      try { current = String((Hub && Hub.get('gridSend', null) || {}).current || ''); } catch (_) { current = ''; }
      if (current && !baseline.has(current) && layouts.some(layout => layout.id === current)) screensLayout = screensShown = current;
    }
    layoutSelect.replaceChildren();
    const rows = layouts.slice().sort((a, b) => Number(linked.includes(b.id)) - Number(linked.includes(a.id)));
    for (const layout of rows) {
      const option = document.createElement('option');
      option.value = layout.id;
      option.textContent = layout.name + (linked.includes(layout.id) ? ' · in this book' : '');
      layoutSelect.append(option);
    }
    const fresh = document.createElement('option');
    fresh.value = ''; fresh.textContent = layouts.length ? 'New layout…' : 'New layout';
    layoutSelect.append(fresh);
    layoutSelect.value = screensLayout;
    if (view === 'screens') showScreens();
  }
  function showScreens() {   // loads the canvas for the chosen layout; the same layout is not loaded twice
    if (!screens || screensLayout === null || screensShown === screensLayout) return;
    screensShown = screensLayout;
    if (screensLayout === '') baseline = new Set(layouts.map(layout => layout.id));
    // On the Stage canvas: the stage design every app shows (showave-stage-look-2026-11-22).
    screens.src = 'grid-tool.html?embed=canvas&for=bookStudio&canvas=stage&layout=' + encodeURIComponent(screensLayout || 'new');
  }
  function setView(next) {
    view = next === 'screens' ? 'screens' : 'films';
    root.dataset.view = view;
    const on = view === 'screens';
    if (viewFilms) { viewFilms.setAttribute('aria-selected', String(!on)); viewFilms.tabIndex = on ? -1 : 0; }
    if (viewScreens) { viewScreens.setAttribute('aria-selected', String(on)); viewScreens.tabIndex = on ? 0 : -1; }
    if (layoutWrap) layoutWrap.hidden = !on;
    if (screens) screens.hidden = !on;
    if (on) { if (screensLayout === null) drawLayoutList(); showScreens(); }
  }
  if (viewFilms && viewScreens && screens && layoutSelect) {
    viewFilms.addEventListener('click', () => setView('films'));
    viewScreens.addEventListener('click', () => setView('screens'));
    for (const tab of [viewFilms, viewScreens]) tab.addEventListener('keydown', event => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      const other = tab === viewFilms ? viewScreens : viewFilms;
      setView(other === viewScreens ? 'screens' : 'films'); other.focus();
    });
    layoutSelect.addEventListener('change', () => { screensLayout = layoutSelect.value; showScreens(); });
  }
  function studioOrigin() { try { return status && status.running ? new URL(status.url).origin : null; } catch (_) { return null; } }
  function sendLayouts() {
    const origin = studioOrigin();
    if (!studioReady || !origin || !frame.contentWindow) return;
    try { frame.contentWindow.postMessage({ type: 'showave:grid-layouts', version: 1, layouts }, origin); } catch (_) {}
  }
  function showUrl(url, away) { studioReady = false; frame.src = url; back.hidden = !away; }
  // Send to Book Studio: the layout Grid Tool named, taken once, when the studio page is ready and Book Studio is shown.
  function readTake(value) {
    take = value && typeof value === 'object' && typeof value.layout === 'string' && value.layout.length <= 200 && !value.handledAt &&
      Math.abs(Date.now() - Number(value.at || 0)) < 15 * 60 * 1000 ? value : null;
    sendTake();
  }
  function sendTake() {
    const origin = studioOrigin(), request = take;
    if (!request || !active || !studioReady || !origin || !frame.contentWindow) return;
    take = null;
    sendLayouts();
    try { frame.contentWindow.postMessage({ type: 'showave:take-stage', version: 1, layout: request.layout, layoutVersion: Number(request.version) || 0 }, origin); }
    catch (_) { take = request; return; }
    // handled, with its own updatedAt: the hub's merge keeps the freshest copy, so an older one in another window cannot bring it back
    try { const now = Date.now(); if (Hub && typeof Hub.set === 'function') Hub.set('bookStudioTake', { ...request, handledAt: now, updatedAt: now }, { reason: 'book-studio-take' }); } catch (_) {}
  }
  // The Grid Tool layouts the project open in the studio holds, for the Grid Tool's Send list (hub domain gridReceiptBookStudio).
  function writeReceipt(project, stages) {
    if (!Hub || typeof Hub.get !== 'function' || typeof Hub.set !== 'function') return;
    const name = String(project || '').slice(0, 120), held = {};
    stages.forEach(stage => {
      if (stage && typeof stage.grid === 'string' && stage.grid.length <= 200)
        held[stage.grid] = { version: Number(stage.version) || 0, status: 'ok', note: 'in “' + name + '”', project: name, at: Date.now() };
    });
    const before = Hub.get('gridReceiptBookStudio', null);
    const key = list => JSON.stringify(Object.keys(list || {}).sort().map(id => [id, list[id] && list[id].version, list[id] && list[id].project]));
    if (before && before.project === name && key(before.layouts) === key(held)) return;
    try { Hub.set('gridReceiptBookStudio', { updatedAt: Date.now(), project: name, layouts: held }, { reason: 'grid-receipt:book-studio' }); } catch (_) {}
  }

  /* SHOWAVE system theme -> the studio page's colour variables (its :root). Resolved here from the theme tokens, so the
     studio follows the user's theme, accent and light or dark mode; the studio keeps its stage drawings' own colours. */
  const THEME_TOKENS = {
    bg: 'var(--color-bg, var(--panel))', card: 'var(--panel)', head: 'var(--head, var(--panel))', sub: 'var(--inset)',
    line: 'var(--line)', line2: 'var(--line2)', 'btn-line': 'var(--line2)', ink: 'var(--txt-hi)', text: 'var(--txt)',
    how: 'var(--txt)', dim: 'var(--txt-dim)', field: 'var(--inset)', btn: 'var(--ctl-face, var(--inset))',
    'btn-hover': 'color-mix(in srgb, var(--color-accent) 14%, var(--inset))', hover: 'color-mix(in srgb, var(--color-accent) 10%, var(--panel))',
    acc: 'var(--color-accent)', 'on-acc': 'var(--txt-on-accent, #fff)', focus: 'var(--color-accent)', ok: 'var(--mint, var(--color-accent))',
    bad: 'var(--red)', warn: 'var(--amber)', well: 'var(--inset)',
    wash: 'color-mix(in srgb, var(--color-accent) 12%, var(--panel))', wash2: 'color-mix(in srgb, var(--color-accent) 12%, var(--panel))'
  };
  let themeSent = '';
  function readTheme() {
    const probe = document.createElement('span');
    probe.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;visibility:hidden;pointer-events:none';
    root.append(probe);
    const theme = {};
    for (const [key, expr] of Object.entries(THEME_TOKENS)) { probe.style.color = ''; probe.style.color = expr; theme[key] = getComputedStyle(probe).color; }
    probe.remove();
    theme.font = getComputedStyle(document.body).fontFamily;
    theme.scheme = document.documentElement.getAttribute('data-color-scheme') === 'light' ? 'light' : 'dark';
    return theme;
  }
  function sendTheme(force) {
    const origin = studioOrigin();
    if (!studioReady || !origin || !frame.contentWindow) return;
    const theme = readTheme(), text = JSON.stringify(theme);
    if (!force && text === themeSent) return;
    themeSent = text;
    try { frame.contentWindow.postMessage({ type: 'showave:theme', version: 1, theme }, origin); } catch (_) {}
  }
  let themeTimer = 0;
  const themeChanged = () => { clearTimeout(themeTimer); themeTimer = setTimeout(() => sendTheme(false), 120); };
  new MutationObserver(themeChanged).observe(document.documentElement, { attributes: true, subtree: false });
  new MutationObserver(themeChanged).observe(document.head, { childList: true, subtree: true, characterData: true });
  new MutationObserver(themeChanged).observe(document.body, { attributes: true, attributeFilter: ['class', 'style', 'data-color-scheme'] });
  if (global.matchMedia) global.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', themeChanged);

  async function request(action, post) {
    const init = post ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' } : {};
    const response = await fetch('/api/book-studio/' + action, { ...init, cache: 'no-store', credentials: 'same-origin' });
    let data = null;
    try { data = await response.json(); } catch (_) { data = null; }
    if (!data || typeof data.port !== 'number') {
      throw new Error((data && data.error) || 'SHOWAVE could not reach Book Studio (HTTP ' + response.status + ').');
    }
    return data;
  }
  function chipState(state, label) { chip.dataset.state = state; chipText.textContent = label; }
  function showPanel(kind, title, text, lines, action) {
    panel.dataset.kind = kind;
    heading.textContent = title;
    message.textContent = text || '';
    log.textContent = (lines || []).join('\n');
    log.hidden = !log.textContent;
    start.hidden = !action;
    if (action) start.textContent = action;
    frame.hidden = true;
    panel.hidden = false;
  }
  function disarmStop() {
    clearTimeout(stopTimer); stopTimer = 0;
    stop.removeAttribute('data-armed'); stop.textContent = 'Stop studio';
  }
  function render(next) {
    status = next;
    const running = !!next.running;
    where.textContent = '127.0.0.1:' + next.port +
      (running ? (next.startedBySHOWAVE ? ' · started by SHOWAVE' : ' · started outside SHOWAVE') : '') +
      (next.copy === 'built-in' ? ' · built-in studio' : next.copy === 'folder' ? ' · studio folder' : '');
    reload.disabled = !running;
    browser.disabled = !running;
    stop.hidden = !(running && next.startedBySHOWAVE);
    if (stop.hidden) disarmStop();
    if (running) {
      chipState('live', 'Running');
      if (shownUrl !== next.url) { shownUrl = next.url; showUrl(next.url, false); }
      panel.hidden = true;
      frame.hidden = false;
      return next;
    }
    shownUrl = '';
    back.hidden = true;
    if (next.starting) {
      chipState('rest', 'Starting…');
      showPanel('busy', 'Starting Book Flip Films…', 'SHOWAVE is starting the studio in the background. This takes a few seconds.');
    } else if (!next.found) {
      chipState('off', 'Not found');
      showPanel('error', 'Book Flip Films is not on this computer',
        'SHOWAVE looks for ' + next.script + ', started with ' + next.python + '.', null, 'Look again');
    } else if (next.portBusy) {
      chipState('armed', 'Port in use');
      showPanel('error', 'Another program is using port ' + next.port, next.error ||
        'Close the program that answers on 127.0.0.1:' + next.port + ', then start Book Flip Films again.', null, 'Try again');
    } else if (next.error) {
      chipState('armed', 'Stopped');
      showPanel('error', 'Book Flip Films is not running', next.error, next.log, 'Start Book Flip Films');
    } else {
      chipState('off', 'Stopped');
      showPanel('idle', 'Book Flip Films is not running', stoppedHere
        ? 'You stopped the studio. Start it again when you need it.'
        : 'Start the studio to turn a book into flip films for your LED stages.', null, 'Start Book Flip Films');
    }
    return next;
  }
  function failed(error) {
    chipState('armed', 'Unavailable');
    where.textContent = '';
    showPanel('error', 'Book Studio could not reach SHOWAVE', error && error.message, null, 'Try again');
    return null;
  }
  async function refresh() { return render(await request('status')); }
  // Shows the studio, starting it first when it is not running. auto = the workspace was shown: no start after the
  // user stopped it here, for a studio that is not on this computer, or when another program holds the port.
  function ensure(auto) {
    if (busy) return busy;
    busy = (async () => {
      try {
        let next = await refresh();
        if (next.running || (auto && (stoppedHere || !next.found || next.portBusy))) return next;
        if (!next.starting) next = render(await request('start', true));
        const deadline = Date.now() + 60000;
        while (next.starting && Date.now() < deadline) { await sleep(700); next = await refresh(); }
        if (next.starting) {
          showPanel('error', 'Book Flip Films is taking long to start', 'It is still starting. Wait a moment, then check again.', null, 'Check again');
        }
        return next;
      } catch (error) {
        return failed(error);
      } finally {
        busy = null;
      }
    })();
    return busy;
  }

  start.addEventListener('click', () => { stoppedHere = false; ensure(false); });
  reload.addEventListener('click', () => {
    if (!status || !status.running) return;
    shownUrl = status.url; showUrl(status.url, false);
  });
  back.addEventListener('click', () => { if (status && status.running) showUrl(status.url, false); });
  // Messages from the studio page in the frame: only from that frame and the studio's own origin.
  global.addEventListener('message', event => {
    const origin = studioOrigin();
    if (!origin || event.source !== frame.contentWindow || event.origin !== origin) return;
    const data = event.data;
    if (!data || typeof data !== 'object') return;
    if (data.type === 'bookflipfilms:ready') { studioReady = true; sendTheme(true); sendLayouts(); sendTake(); }
    else if (data.type === 'bookflipfilms:linked' && Array.isArray(data.stages)) {
      writeReceipt(data.project, data.stages.slice(0, 50));
      linked = data.stages.slice(0, 50).map(stage => stage && typeof stage.grid === 'string' ? stage.grid : '').filter(Boolean);
      drawLayoutList();   // the layouts of the open book come first in the Screens view's list
    }
    else if (data.type === 'bookflipfilms:open' && typeof data.url === 'string') {
      let url = null;
      try { url = new URL(data.url); } catch (_) { url = null; }
      if (url && url.origin === origin) showUrl(url.href, true);
    }
  });
  if (Hub && typeof Hub.subscribe === 'function') Hub.subscribe('grid.screens', readGrid, { immediate: true });
  if (Hub && typeof Hub.subscribe === 'function') Hub.subscribe('bookStudioTake', readTake, { immediate: true });
  if (Hub && typeof Hub.subscribe === 'function') Hub.subscribe('gridSend', () => drawLayoutList());   // the Grid Tool's open layout: names a layout just sent from Screens
  browser.addEventListener('click', async () => {
    if (!status || !status.running) return;
    if (!status.desktop) { global.open(status.url, '_blank', 'noopener'); return; }
    // The desktop app opens only https pages in the web browser itself, so SHOWAVE's local server opens this one.
    try { const next = await request('open', true); if (next.error) where.textContent = next.error; }
    catch (error) { where.textContent = error.message; }
  });
  stop.addEventListener('click', async () => {
    if (!stopTimer) {
      stop.dataset.armed = '';
      stop.textContent = 'Stop? A film being made stops too';
      stopTimer = setTimeout(disarmStop, 5000);
      return;
    }
    disarmStop();
    stop.disabled = true; stop.textContent = 'Stopping…'; stoppedHere = true;
    try { render(await request('stop', true)); } catch (error) { failed(error); }
    finally { stop.disabled = false; stop.textContent = 'Stop studio'; }
  });
  global.addEventListener('showave:workspace-visibility', event => {
    told = true;
    active = !!(event.detail && event.detail.active);
    if (active) { ensure(true); sendTake(); }
  });
  // A studio closed or started outside SHOWAVE is noticed while the workspace is shown, without a reload.
  setInterval(() => { if (active && !busy && document.visibilityState === 'visible') refresh().catch(failed); }, 15000);
  if (!hosted) ensure(true);
  else {
    refresh().catch(failed);
    setTimeout(() => { if (!told && global.__showaveWorkspaceActive !== false) { active = true; ensure(true); } }, 1500);
  }
  setView('films');
  global.ShowaveBookStudio = Object.freeze({ refresh, ensure, setView, get view() { return view; }, get status() { return status; }, get layouts() { return layouts; } });
})(window);
