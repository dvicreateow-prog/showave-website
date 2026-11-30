/* SHOWAVE Sign: the real Broadcast Studio in Show (module 'bcstudio', STUDIO-API.md module contract).

   Show has two views. "Broadcast Studio" is the view Show opens with: SHOWAVE Broadcast itself, shown in place of
   Sign's own Show panels: the same page, in the same frame, that the Broadcast tab opens. "Sign scenes" is Sign's own
   Show panels, one click away (Alt+3), and stays chosen for the SHOWAVE session once chosen. Nothing here imitates
   Broadcast and nothing of it is loaded a second time, so everything Broadcast can do is there, and what is done
   there is done in Broadcast (the Broadcast tab shows the same Studio, the same scenes and the same Programme).

     how        the SHOWAVE window keeps every workspace in its own frame. This module asks the window
                (OpenLiveWorkspaceHost.inset) to show Broadcast's frame over Sign's panel area and reports where that
                area is whenever it moves. Sign's menus, toolbar and status line stay Sign's.
     Sign's     Sign's own panels stay beside the Studio in a column on the right: the Library (Signatories, Pages) over
     panels     Outputs, real panels of Sign's panel manager (openlive-signing-live.js keeps that arrangement, setSide).
                The column can be dragged wider or narrower and hidden with "Sign panels" in the toolbar; it hides by
                itself when the window is too narrow to keep the Studio usable, and says so.
     room       Broadcast's frame is in front of Sign's page there. When Sign opens a menu or a message over that
                place, the frame leaves exactly that rectangle free; while Sign shows a dialog the frame is not drawn
                (it keeps running). A click in the Studio closes Sign's open menu, as a click elsewhere in Sign does.
     paused     Sign's Show panels that are covered stop painting (openlive-signing-live.js asks data-sg-studio and its
                own column), and start again with the Sign scenes view.
     one list   from the first time the Studio is on screen for the open project, Sign's composer
                (openlive-signing-compose.js) lists every scene of that project in Broadcast's Scenes panel, and Broadcast
                is the switcher: a take made there is recorded as the scene on air. It stays so through Design and back
                (the switcher never changes in the middle of a show) until Sign scenes is chosen or another project or
                channel is opened outside Show. Designing in the Design layout before that never starts Broadcast.
                This module only says when that starts or ends (event 'studioview', view()).
     honest     outside the SHOWAVE window (Sign opened alone in a browser tab) there is no Broadcast frame to show: the
                switch says so and stays on Sign scenes. A reason from the window (Broadcast in its own window, a
                window too small) is shown in the panel area with a way back.

   Nothing is written to disk. The chosen view, the column and its width are kept for the SHOWAVE session only. */
(function () {
  'use strict';
  const Studio = window.ShowaveSigningStudio;
  if (!Studio || Studio.failed) return;            // engine missing: the core already shows the error
  const SS = window.ShowaveSigning, U = SS.util;

  const VIEW_KEY = 'showave.sign.show.view', SIDE_KEY = 'showave.sign.show.side', SIDE_W_KEY = 'showave.sign.show.sideWidth';
  // sign-polish-2026-11-30 (E2): the signing desk has the people under the pictures, so the column of Sign's panels starts
  // closed. Its own key, so the column the earlier Show kept open does not come back by itself.
  const SIDE_KEY_DESK = 'showave.sign.show.side.desk';
  const OWNER = 'signing', GUEST = 'broadcast';
  /* Sign's own things that open over the panel area: the Studio leaves their rectangles free ... */
  // sign-polish-2026-11-30 (F): .sg-showpad, the operator's signing pad beside the show, is room the Studio leaves free.
  const POPUPS = '.sg-menu, .sg-pop, .ol-area-menu, .sg-toasts > *, .sg-showpad';
  /* ... and is not drawn at all while one of these is up. */
  // A pad that covers the page (Sign scenes, Design without its Document panel) still hides the Studio. (F)
  const MODALS = '.sg-overlay, dialog[open], body > .sgp';
  const PAD = 6;                                    // room around a menu for its border and shadow, px
  /* The column of Sign's panels: its width in px, and the width the Studio keeps beside it. */
  const SIDE = { min: 260, max: 640, start: 360, studio: 640, gap: 5, step: 16 };
  const TEXT = {
    alone: 'Sign’s Studio shows here when Sign is open inside SHOWAVE.',
    old: 'This SHOWAVE version cannot show Sign’s Studio here.',
    starting: 'Opening Sign’s Studio…',
    detached: 'Broadcast is in its own window. Put it back in the SHOWAVE window to use it here.',
    small: 'This window is too small to hold Sign’s Studio here. Make it larger, or use Sign scenes.',
    failed: 'Sign’s Studio did not open.',
    side: 'Sign panels: Signatories, Pages and Outputs beside the Studio',
    narrow: 'This window is too narrow to show Sign’s panels beside the Studio. Make it wider, or use Sign scenes.',
    noPanels: 'Sign’s panels beside the Studio need the SHOWAVE panel manager.'
  };

  let ctx = null, ui = null;
  const B = {
    want: false,          // the view the operator chose: Broadcast Studio
    state: 'off',         // off | starting | shown | blocked
    cutKey: '',           // the room last asked for, as text
    sideWant: true,       // the operator wants Sign's panels beside the Studio
    sideW: SIDE.start,    // the width they chose for that column
    sideOn: false,        // the column is on screen now
    sideWhy: '',          // why it is not, when they want it
    sideSeen: false,      // the column was shown once this session (its first showing opens Signatories)
    engaged: false,       // the Studio was on screen for the open project: Broadcast is its switcher (view())
    token: 0, raf: 0, watch: 0, seg: null, group: null, sep: null, sideBtn: null, hole: null, split: null, note: null, noteText: null,
    ro: null, bodyWatch: null, rootWatch: null, toastWatch: null, mainInert: null, drag: null,
    noStream: false, prodHidden: null, quick: null,  // Broadcast's streaming parts put away while its Studio is here (inSign)
    // sign-polish-2026-11-30 (E2): the signing desk: the Studio page it is on, its panels, their repaint and timer.
    deskWin: null, deskWait: false, deskIds: null, deskPicked: null, deskOpen: null, deskPanels: new Set(), deskRaf: 0, deskTick: 0,
    padHosts: new Set()   // sign-polish-2026-11-30 (F): panels holding the operator's pad beside the show
  };

  const root = () => Studio.root || document.getElementById('signingRoot');
  const main = () => { const r = root(); return r ? r.querySelector('.sg-main') : null; };
  const live = () => Studio.module('live');
  const layout = () => { const m = live(); return m && typeof m.layout === 'function' ? m.layout() : (root() && root().dataset.sgLayout) || 'design'; };
  // Sign's own Studio answers for 'broadcast' (openlive-signing-ownstudio.js, sign-own-studio-2026-11-22); the rest is the SHOWAVE window's.
  function hostOf() { try { const own = window.ShowaveSigning && window.ShowaveSigning.ownStudio ? window.ShowaveSigning.ownStudio.host() : null; if (own) return own; return window.parent && window.parent !== window ? window.parent.OpenLiveWorkspaceHost || null : null; } catch (e) { return null; } }
  /* -> null when the Studio can show here, or the sentence that says why it cannot */
  function unavailable() {
    const h = hostOf();
    if (!h) return TEXT.alone;
    if (typeof h.inset !== 'function' || typeof h.preload !== 'function') return TEXT.old;
    return null;
  }
  const covering = () => !!(root() && root().dataset.sgStudio);
  /* Sign's Show panels paint or pause by what is on screen now (the live module decides; this only asks it to look). */
  function refreshLive() {
    const lv = live();
    if (lv && typeof lv.visibility === 'function') { try { lv.visibility(Studio.active !== false); } catch (e) { console.error('[Signing] bcstudio: the Show panels could not be refreshed', e); } }
  }

  /* ================================================================ Sign does not stream (sign-signatory-sources-2026-11-22)
     The user, 2026-11-22, on Broadcast's mode strip and its Production dock shown here: "i think we dont need these in our
     showave sign", "we dint need this here within our showave sign". While Broadcast's Studio is shown in Sign, its
     Studio / Destinations / Stream info strip, its Programme, routes and Go Live row, its readiness line and its
     Production panel (Destinations, Guests, Stream info) are put away, and Broadcast shows its Studio. All of them are
     back in Broadcast the moment its Studio leaves Sign (another workspace in front, Sign scenes, Design, Sign closing).
     Nothing of Broadcast's is saved by this: a page style, a class on its page, and the Production panel put back with
     Broadcast's own Panels step. Here Broadcast's scene tiles are quiet too (the user: "these scenes look very ugly in
     here"): the picture with the name under it; Arrange, settings, Duplicate and Delete on the tile pointed at, focused
     or in Preview; no "Full mix" or DEFAULT labels. */
  const IN_SIGN = 'sg-in-sign';
  const IN_SIGN_CSS = [
    // sign-polish-2026-11-30 (C): the Add Source window in Sign's Studio: the signing kinds first under "Signing", each
    // with one line saying what it is for (openlive-source-picker.js), the rest under "More sources".
    'html.sg-in-sign .bc-source-types .bc-source-group{margin:8px 2px 3px;font-size:10.5px;font-weight:700;letter-spacing:.5px;text-transform:uppercase;color:#8f969e}html.sg-in-sign .bc-source-types .bc-source-group:first-child{margin-top:0}html.sg-in-sign .bc-source-types button.sg-sign-kind{flex-wrap:wrap;height:auto;min-height:0;padding-top:5px;padding-bottom:6px;text-align:left;line-height:1.25}html.sg-in-sign .bc-source-types .bc-source-help{display:block;flex:1 0 100%;margin:2px 0 0;padding-left:24px;font-size:11px;font-weight:400;color:#9aa0a7;white-space:normal}',
    'html.sg-in-sign .win-root>.bc-modes,html.sg-in-sign .win-root>.win-toolbar,html.sg-in-sign #outputReadiness,html.sg-in-sign #streamInfoWarning{display:none!important}',
    'html.sg-in-sign .bc-rail .bc-scene-monitor-mode,html.sg-in-sign .bc-rail .bc-scene-default{display:none!important}',
    'html.sg-in-sign .bc-rail .bc-scene .bc-scene-customize,html.sg-in-sign .bc-rail .bc-scene .bc-scene-settings,html.sg-in-sign .bc-rail .bc-scene .nm>button{opacity:0!important;pointer-events:none!important;transition:opacity .12s ease}',
    ['hover', 'focus-within'].map(s => ['.bc-scene-customize', '.bc-scene-settings', '.nm>button'].map(k => 'html.sg-in-sign .bc-rail .bc-scene:' + s + ' ' + k).join(',')).join(',') + ',' +
      ['.bc-scene-customize', '.bc-scene-settings', '.nm>button'].map(k => 'html.sg-in-sign .bc-rail .bc-scene.preview ' + k).join(',') + '{opacity:1!important;pointer-events:auto!important}',
    'html.sg-in-sign .bc-rail .bc-scene .nm input:not(:focus){background:transparent!important;border-color:transparent!important;box-shadow:none!important}',
    // sign-polish-2026-11-30 (A): Programme's flag says what Sign has on air (openlive-signing-console.js sets it), not
    // Broadcast's stream state, which read "Off air" while a Sign scene was on Programme.
    'html.sg-in-sign #liveFlag{font-size:0!important;letter-spacing:0!important}html.sg-in-sign #liveFlag::after{content:attr(data-sg-air);font-size:11px;letter-spacing:.2px}html.sg-in-sign #liveFlag[data-sg-state="on"]{color:#ff9a9a!important}'
  ].join('\n');
  function guestWindow() {
    const h = hostOf();
    try { const f = h && typeof h.getFrame === 'function' ? h.getFrame(GUEST) : null, w = f && f.contentWindow; return w && w.document && w.document.documentElement ? w : null; } catch (e) { return null; }
  }
  /* on: Broadcast's Studio is on screen in Sign now. Safe to call at any time; does something only when it changes. */
  function inSign(on) {
    on = !!on;
    // sign-polish-2026-11-30 (A): after every change of project or channel (Live, Rehearsal) Sign's Studio is a new page.
    // The class, the style and the hidden Production panel belong to the page they were put on, so the page in front
    // now decides, not only the flag: the Studios opened after the first showed Go Live, Destinations and Production.
    const w = guestWindow();
    if (on === B.noStream && (!on || (!!w && w === B.inWin && !B.prodWait && !B.deskWait))) return;
    if (on && w !== B.inWin) { if (B.quick) { try { B.quick.dispose(); } catch (e) { /* its page is gone */ } B.quick = null; } B.prodHidden = null; B.prodTries = 0; }
    B.noStream = on;
    if (!on && B.quick) { try { B.quick.dispose(); } catch (e) { /* its page is gone */ } B.quick = null; }
    B.inWin = on ? w : null;
    if (!w) { B.prodHidden = null; return; }
    const d = w.document;
    try {
      if (on && !d.getElementById('sgInSignCss')) { const s = d.createElement('style'); s.id = 'sgInSignCss'; s.textContent = IN_SIGN_CSS; s.textContent += "\n.sgd .sgd-roster{gap:var(--lc-gap,1px);grid-template-columns:calc(var(--lc-ctl,20px) + 5px) minmax(0,1fr);background:var(--panel);border:1px solid var(--line)}\n.sgd .sgd-rail{padding:4px 2px;gap:var(--lc-gap,1px);background:var(--sw3-plate-light,var(--panel))}\n.sgd .sgd-roster-body{padding:2px 4px 4px}\n.sgd .sgd-entry{border:0;margin-top:var(--lc-gap,1px)}\n.sgd .sgd-entry .bc-source-row{min-height:var(--lc-ctl,20px);padding:0;gap:var(--lc-gap,1px);background:transparent}\n.sgd .sgd-roster .btn{display:inline-flex;justify-content:center;align-items:center;box-sizing:border-box;height:var(--lc-ctl,20px);min-height:0;min-width:var(--lc-ctl,20px);width:var(--lc-ctl,20px);padding:0;flex:none}\n.sgd .sgd-roster .bc-source-name{min-width:0;width:auto;flex:1;gap:5px;justify-content:flex-start;padding:0 5px;overflow:hidden}\n.sgd .bc-source-name .st{width:8px;font-size:9px}\n.sgd .bc-source-name .rt{margin-inline-start:auto;white-space:nowrap;font-variant-numeric:tabular-nums}\n.sgd .sgd-roster .act{height:var(--lc-ctl,20px);margin:0;padding:0 4px;border-radius:0}\n.sgd .bc-source-row:not(:hover):not(:focus-within) .act{position:absolute;clip-path:inset(50%);width:1px;overflow:hidden}\n.sgd .sgd-tool[aria-expanded=true] .bc-source-icon{transform:rotate(180deg)}\n.sgd .sgd-expanded{background:var(--panel);border-inline-start:2px solid var(--color-accent);margin:2px 0;padding:4px 8px}\n"; (d.head || d.documentElement).append(s); }
      d.documentElement.classList.toggle(IN_SIGN, on);
      if (on) { const tab = d.getElementById('workspaceTabStudio'); if (tab && tab.getAttribute('aria-selected') === 'false') tab.click(); }
    } catch (e) { console.error('[Signing] bcstudio: Broadcast’s streaming parts could not be put away or back', e); }
    let m = null;
    try { m = w.OpenLiveAreas && typeof w.OpenLiveAreas.get === 'function' ? w.OpenLiveAreas.get('broadcast') : null; } catch (e) { m = null; }
    B.prodWait = !!on && !(m && typeof m.panels === 'function');   // a page still starting: its panels come a moment later
    if (m && typeof m.panels === 'function') {
      try {
        if (on) {
          const p = m.panels().find(x => x.type === 'production' && x.state === 'docked');
          B.prodHidden = p && m.canHide(p.id) && m.hide(p.id) ? p.id : (B.prodHidden || null);
          if (!p && !B.prodHidden) B.prodWait = true;
        } else if (B.prodHidden && B.deskWin !== w) {     // (E2) Sign's own Studio page keeps it away
          const id = B.prodHidden, p = m.panels().find(x => x.id === id);
          B.prodHidden = null;
          if (p && p.state === 'hidden') m.reopen(id);
        }
      } catch (e) { console.error('[Signing] bcstudio: Broadcast’s Production panel could not be put away or back', e); }
    }
    // sign-polish-2026-11-30 (E2): the signing desk, once per Studio page, as soon as its panels are there.
    if (on && m && typeof m.panels === 'function' && B.deskWin !== w) {
      let ok = true; try { ok = desk(w, m); } catch (e) { ok = true; B.deskWin = w; console.error('[Signing] bcstudio: the signing desk could not be laid out', e); }
      B.deskWait = !ok;
    }
    if (on && (B.prodWait || B.deskWait)) { B.prodTries = (B.prodTries || 0) + 1; if (B.prodTries <= 12) setTimeout(() => { if (B.noStream && B.inWin === w) inSign(true); }, 400); else { B.prodWait = false; if (B.deskWait) { B.deskWait = false; B.deskWin = w; } } }
    if (on && !B.quick) B.quick = quickKey(d, () => d.getElementById('freeSceneFolder'));
  }

  /* ---------------------------------------------------------------- the pencil key
     The user, 2026-11-22, on Broadcast's "Sign · live autograph" and the Sources tool column: "we need to add this icon in
     the quick select window". In the tool column of a Sources dock (Broadcast's, while its Studio is shown here, and the
     one in Sign's own Show panels, openlive-signing-compose.js), right after Add source: one key that adds every
     signatory of the project to the editing scene, as Add sources › Sign · live autograph does. It asks the Add sources
     list of that page (openlive-source-picker.js, event 'showave:quick-source'), so what is added, and where, is that
     list's own step. quickKey(doc, scope) -> {refresh, dispose} | null; scope() -> the dock's root element. */
  const QUICK = { cls: 'sg-quick-sign', label: 'Sign · live autograph', title: 'Sign · live autograph: every signatory of this project in this scene, each a piece to place' };
  function quickKey(doc, scope) {
    const w = doc && doc.defaultView;
    if (!w || typeof w.MutationObserver !== 'function') return null;
    const warn = text => { if (ctx) ctx.toast(text, { kind: 'warn' }); };

    /* Two keys on the row of a signatory's piece, after its Edit key (sign-row-keys-2026-11-22; the user: "i want us to add
       more two icons: clear signature and remove names and [positions], this applies to only the sign source"; asked:
       "Hide name and title"). Clear signature is Sign's own step (it asks first; a copy stays in Record › History). Name
       and title shows or hides them under the signature on this piece only. Rows of other sources get nothing. */
    const svgKey = body => 'url("data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="black" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">' + body + '</svg>') + '")';
    const ICON_CLEAR = svgKey('<path d="M9.2 2.9 13.1 6.8 7.4 12.5H4.6L2.9 10.8Z"/><path d="M6.4 5.7 10.3 9.6"/><path d="M7.6 13.1H13.1"/>');
    const ICON_WORDS = svgKey('<path d="M2.6 6.2c1.2-2.4 2.6-2.4 3.4 0s2.2 2.4 3.4 0 2.4-2.4 3.9-.2"/><path d="M3.5 10h9"/><path d="M5.5 12.6h5"/>');
    if (!doc.getElementById('sgRowSignCss')) {
      const css = doc.createElement('style'); css.id = 'sgRowSignCss';
      css.textContent = '.sg-row-sign[aria-pressed="false"] .bc-source-icon{opacity:.42}.sg-row-sign:disabled .bc-source-icon{opacity:.3}';
      (doc.head || doc.documentElement).append(css);
    }
    const studioOf = () => { try { if (w.OpenLiveStudio && w.OpenLiveStudio.sources) return w.OpenLiveStudio; const g = guestWindow(); return g && g.OpenLiveStudio && g.OpenLiveStudio.sources ? g.OpenLiveStudio : null; } catch (e) { return null; } };
    const sourceOf = label => { const B = studioOf(); if (!B || !label) return null; for (const x of B.sources.values()) if (x && x.label === label) return x; return null; };
    function rowKey(act, label, icon) {
      const b = doc.createElement('button');
      b.type = 'button'; b.className = 'btn sg-row-sign'; b.dataset.act = act; b.setAttribute('aria-label', label);
      const i = doc.createElement('span'); i.className = 'bc-source-icon'; i.setAttribute('aria-hidden', 'true'); i.style.setProperty('--source-icon', act === 'clear' ? ICON_CLEAR : ICON_WORDS);
      b.append(i);
      b.addEventListener('click', e => {
        e.stopPropagation();
        const src = sourceOf(b.dataset.label), cfg = src && src.config;
        if (!cfg || cfg.layer !== 'signatory') return;
        if (act === 'clear') { if (cfg.signer && cfg.signer !== 'session') Promise.resolve(Studio.clearSignature(cfg.signer)).then(() => keep(), () => keep()); return; }
        if (typeof src.setWords !== 'function') { warn('This piece needs the updated Sign source. Add it again from Add sources.'); return; }
        src.setWords(cfg.words === false);
        try { const B = studioOf(); if (B && typeof B.save === 'function') B.save(); } catch (err) { /* saved with Broadcast's next save */ }
        keep();
      });
      return b;
    }
    function paintRow(row, label, cfg) {
      const st = Studio.state, M = SS.model, mine = !cfg.project || !(ctx && ctx.project) || cfg.project === ctx.project.id;
      const who = cfg.signer && cfg.signer !== 'session' && st && st.signers ? st.signers[cfg.signer] : null, name = who ? M.displayName(st, who) : '';
      const clear = row.querySelector('.sg-row-sign[data-act="clear"]'), words = row.querySelector('.sg-row-sign[data-act="words"]');
      if (!clear || !words) return;
      clear.dataset.label = words.dataset.label = label;
      const why = !mine ? 'This piece is of another Sign project: clear the signature there' : cfg.signer === 'session' ? 'This piece shows whoever is signing: clear a signature from the Signatories list'
        : !who ? 'Its signatory is not in this project' : !who.signature ? name + ' has not signed yet' : '';
      clear.disabled = !!why; clear.title = why || 'Clear ' + name + '\'s signature (asks first; a copy stays in Record › History)';
      const on = cfg.words !== false;
      words.setAttribute('aria-pressed', String(on));
      words.title = on ? 'Name and title shown under the signature: click to show the signature alone' : 'The signature alone: click to show the name and title under it';
    }
    function rows() {
      const s = scope();
      if (!s || !studioOf()) return;
      s.querySelectorAll('.bc-source-row').forEach(row => {
        const nameBtn = row.querySelector('.bc-source-name'), label = String((nameBtn && nameBtn.getAttribute('aria-label')) || '').replace(/^Select /, '');
        const src = sourceOf(label), cfg = src && src.sourceType === 'signing' ? (src.config || {}) : null;
        if (!(cfg && cfg.layer === 'signatory')) { row.querySelectorAll('.sg-row-sign').forEach(n => n.remove()); return; }
        if (!row.querySelector('.sg-row-sign')) {
          const clear = rowKey('clear', 'Clear signature'), words = rowKey('words', 'Name and title');
          const edit = row.querySelector('button[aria-label^="Edit "]'), more = row.querySelector('.bc-source-more');
          if (edit) edit.after(clear, words); else if (more) more.before(clear, words); else row.append(clear, words);
        }
        paintRow(row, label, cfg);
      });
    }
    function keep() { pencil(); rows(); }
    // A row's keys follow Sign as well as the list: when someone signs (or a signature is cleared) Clear signature
    // becomes usable (or waits), without the list itself changing. One repaint for a burst of changes.
    let rowsSoon = 0;
    const rowsLater = () => { if (rowsSoon) return; rowsSoon = w.setTimeout(() => { rowsSoon = 0; try { rows(); } catch (e) { /* the next change paints them */ } }, 150); };
    const offRows = ctx && typeof ctx.on === 'function' ? ctx.on('state', rowsLater) : null;
    const dropRows = () => { if (typeof offRows === 'function') offRows(); if (rowsSoon) w.clearTimeout(rowsSoon); rowsSoon = 0; };
    function pencil() {
      const s = scope(), add = s && s.querySelector('.bc-source-toolbar [aria-label="Add source"]');
      if (!add || (add.nextElementSibling && add.nextElementSibling.classList.contains(QUICK.cls))) return;
      const b = doc.createElement('button');
      b.type = 'button'; b.className = QUICK.cls; b.title = QUICK.title; b.setAttribute('aria-label', QUICK.label);
      try { if (w.OpenLiveSourceIcons && typeof w.OpenLiveSourceIcons.prepend === 'function') w.OpenLiveSourceIcons.prepend(b, 'signing'); } catch (e) { /* the sign below stays */ }
      if (!b.firstChild) b.textContent = '✎';
      b.addEventListener('click', () => {
        const detail = { type: 'signing', opener: b, result: undefined, why: '' };
        try { doc.dispatchEvent(new w.CustomEvent('showave:quick-source', { detail })); } catch (e) { detail.result = false; detail.why = (e && e.message) || ''; }
        if (detail.result === undefined) { warn('Add sources is not ready here yet. Use Add source › Sign · live autograph.'); return; }
        if (detail.result === false) { warn(detail.why || 'Sign · live autograph could not be added to this scene.'); return; }
        if (detail.result && typeof detail.result.then === 'function') detail.result.then(v => { if (v === false) warn('Sign · live autograph could not be added to this scene now.'); }, e => warn((e && e.message) || 'Sign · live autograph could not be added.'));
      });
      add.after(b);
    }
    let mo = null, target = null;
    function watch() {
      const s = scope();
      if (s !== target) { if (mo) mo.disconnect(); mo = null; target = s; if (s) { mo = new w.MutationObserver(keep); mo.observe(s, { childList: true, subtree: true }); } }
      keep();
    }
    watch();
    return { refresh: watch, dispose() { if (mo) mo.disconnect(); mo = null; dropRows(); const s = target; target = null; if (s) s.querySelectorAll('.' + QUICK.cls + ', .sg-row-sign').forEach(n => n.remove()); } };
  }
  SS.quickSignKey = quickKey;

  /* ================================================================ the signing desk (sign-polish-2026-11-30, E2)
     The user approved the drawing of step E on 30 Nov 2026 ("Build E1 and E2"). Show is a signing desk: Scenes on the
     left; Preview, the T-fader console and Programme in the middle, with Up next, the signatories and the audio console
     under them; on the right the scene's Sources, Broadcast's source tools (Add sources, Effects & Generators, Programme
     output: folds that open when used) and the layer inspector. Broadcast's Transitions panel is put away: the console's
     time key is the scene's own transition (openlive-signing-console.js). The editing row over the Studio and the layer
     inspector's lines show while a source is picked. Every panel is Broadcast's own except Up next and Signatories,
     which are Sign's, drawn in Broadcast's page as two panel types of its panel manager from Sign's Library
     (SS.signDesk, openlive-signing-library.js). The layout is put on each new Studio page once (another project or
     channel makes a new page); what the operator drags after that stays. Sign's keys pressed in the Studio (Ctrl+Enter,
     F9, Ctrl+P, Ctrl+Shift+E, Alt+N, Alt+1 to Alt+4) reach Sign. Only for Sign's own Studio (SS.ownStudio). */
  const DESK = { next: 'sign-desk-next', people: 'sign-desk-people' };
  const DESK_CSS = [
    'html.sg-in-sign:not(.sg-source-picked) #creativeToolbar{display:none!important}',
    'html.sg-in-sign:not(.sg-source-picked) #layerInspector .bc-layer-identity{display:none!important}',
    'html.sg-in-sign .statusline #stat{display:none!important}',
    'html.sg-in-sign .bc-rail .bc-scene .nm{flex-wrap:wrap;row-gap:0}',
    'html.sg-in-sign .bc-rail .bc-scene.on{border-color:#e5484d!important;box-shadow:0 0 0 1px #e5484d!important}',
    'html.sg-in-sign .bc-rail .bc-scene.preview{border-color:#3fbf6a!important;box-shadow:0 0 0 1px #3fbf6a!important}',
    'html.sg-in-sign .bc-rail .bc-scene.on .nm::before,html.sg-in-sign .bc-rail .bc-scene.preview .nm::before{flex:none;padding:0 6px;border-radius:8px;font-size:8.5px;font-weight:700;letter-spacing:.05em;line-height:15px}',
    'html.sg-in-sign .bc-rail .bc-scene.on .nm::before{content:"ON AIR";background:rgba(229,72,77,.3);color:#ffd0d0}',
    'html.sg-in-sign .bc-rail .bc-scene.preview .nm::before{content:"NEXT";background:rgba(63,191,106,.26);color:#c9f5d7}',
    'html.sg-in-sign .bc-rail .bc-scene.on.preview .nm::before{content:"ON AIR · NEXT";background:rgba(229,72,77,.3);color:#ffd0d0}',
    // Broadcast's source tools as fold rows under Sources (they were four sideways strips): one line each, the open one
    // below its line; the desk gives the panel room while one is open (deskFold).
    'html.sg-in-sign #sourceToolsDock{flex-direction:column!important;min-height:0!important;overflow:auto!important}',
    'html.sg-in-sign #sourceToolsDock>details{flex:0 0 auto!important;width:auto!important;min-width:0!important;border-inline-end:0!important;border-bottom:1px solid var(--line,#2a2c30)!important}',
    'html.sg-in-sign #sourceToolsDock>details>summary{writing-mode:horizontal-tb!important;justify-content:flex-start!important;gap:6px;width:auto!important;height:26px!important;min-height:26px!important;padding:0 10px!important;text-align:left!important}',
    'html.sg-in-sign #sourceToolsDock>details>summary::after{content:"▸";margin-left:auto;color:var(--txt-dim,#8f969e)}',
    'html.sg-in-sign #sourceToolsDock>details[open]>summary::after{content:"▾"}',
    'html.sg-in-sign #sourceToolsDock>details[open]{flex:1 1 auto!important;min-height:140px!important}',
    'html.sg-in-sign #sourceToolsDock:has(>details[open]:not([hidden]))>details:not([open]){flex:0 0 auto!important}',
    // no help paragraphs inside the docks (the Sources line that repeats the scene's name, the idle drop hint; Preview
    // still takes dropped files)
    'html.sg-in-sign .bc-scene-workflow .bc-workflow-note,html.sg-in-sign .bc-source-file-drop-hint,html.sg-in-sign .bc-source-file-drop[data-state="idle"]{display:none!important}',
    '.sgd{height:100%;overflow:auto;padding:8px 9px;box-sizing:border-box;font-size:12px;line-height:1.35;color:var(--txt,#d6d9dd)}',
    '.sgd-empty,.sgd-hint{margin:6px 2px;color:var(--txt-dim,#8f969e);font-size:11.5px}',
    '.sgd-card{padding:10px 12px;border-radius:8px;border:1px solid rgba(212,189,106,.32);background:rgba(212,189,106,.07)}',
    '.sgd-card.is-signing{border-color:rgba(70,196,106,.45);background:rgba(70,196,106,.08)}',
    '.sgd-label{display:block;font-size:10px;font-weight:700;letter-spacing:.06em;color:#d4bd6a}',
    '.sgd-card.is-signing .sgd-label{color:#7fdc98}',
    '.sgd-name{display:block;margin-top:2px;font-size:19px;font-weight:600;color:var(--txt-hi,#f4f5f7);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.sgd-sub{display:block;color:var(--txt-dim,#aab0b7);font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.sgd-keys{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}',
    '.sgd-btn{display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 12px;border:1px solid var(--n700,#3a3d42);border-radius:5px;background:var(--n850,#23252a);color:var(--txt-hi,#e3e5e8);font:inherit;font-size:12.5px;cursor:pointer;white-space:nowrap}',
    '.sgd-btn:hover:not(:disabled){border-color:var(--n500,#6b7178)}',
    '.sgd-btn:focus-visible{outline:2px solid var(--color-accent,#4c9aff);outline-offset:1px}',
    '.sgd-btn:disabled{opacity:.5;cursor:default}',
    '.sgd-btn.sgd-pri{border-color:rgba(76,154,255,.75);background:rgba(76,154,255,.22)}',
    '.sgd-btn kbd{font:inherit;font-size:10px;padding:0 4px;border:1px solid rgba(255,255,255,.22);border-radius:3px;color:var(--txt-dim,#aab0b7)}',
    '.sgd-timer{align-self:center;font-variant-numeric:tabular-nums;color:#7fdc98}',
    '.sgd-then{margin:10px 2px 0;color:var(--txt-dim,#aab0b7)}',
    '.sgd-then b{color:var(--txt-hi,#e3e5e8);font-weight:600}',
    '.sgd-done{margin:6px 2px;font-size:15px;font-weight:600;color:#7fdc98}',
    '.sgd-top{display:flex;align-items:center;gap:10px;margin:0 2px 4px}',
    '.sgd-top b{font-size:13px;color:var(--txt-hi,#e3e5e8);white-space:nowrap}',
    '.sgd-bar{flex:1 1 auto;min-width:40px;height:5px;border-radius:3px;background:rgba(255,255,255,.1);overflow:hidden}',
    '.sgd-bar i{display:block;height:100%;background:var(--color-accent,#4c9aff)}',
    '.sgd-top .sgd-btn{height:24px;padding:0 9px;font-size:11.5px}',
    '.sgd-pg{display:flex;gap:8px;margin:9px 2px 2px;font-size:10px;font-weight:700;letter-spacing:.05em;color:var(--txt-dim,#8f969e)}',
    '.sgd-pg em{font-style:normal;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.sgd-pg span{margin-left:auto;flex:none;font-weight:600;letter-spacing:.02em}',
    '.sgd-pg .is-air{color:#ff9a9a}.sgd-pg .is-next{color:#7fdc98}',
    '.sgd-row{display:flex;align-items:center;gap:8px;min-height:26px;padding:0 4px;border-radius:4px}',
    '.sgd-row:hover{background:rgba(255,255,255,.04)}',
    '.sgd-row .st{flex:none;width:14px;text-align:center;font-weight:700}',
    '.sgd-row.is-signed .st{color:#5fd383}.sgd-row.is-waiting .st{color:var(--txt-dim,#80878e)}.sgd-row.is-next .st,.sgd-row.is-signing .st{color:#f1c84b}',
    '.sgd-row.is-next{background:rgba(212,189,106,.08)}',
    '.sgd-row .nm{flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--txt-hi,#e3e5e8)}',
    '.sgd-row small{flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--txt-dim,#80878e);font-size:11px}',
    '.sgd-row .rt{margin-left:auto;flex:none;color:var(--txt-dim,#80878e);font-size:11px;white-space:nowrap}',
    '.sgd-row.is-next .rt{color:#d4bd6a}',
    '.sgd-row .act{flex:none;height:22px;padding:0 8px;font-size:11px;opacity:0}',
    '.sgd-row:hover .act,.sgd-row:focus-within .act{opacity:1}',
    // sign-polish-2026-11-30 (F): the one up next as a compact card in the Studio's own look. The first card (the event's
    // gold, a 52 px badge, a display font, 38 px keys) was "so off" to the user: "too big" and "unlike the rest"; they chose
    // "B: compact card": the Studio's type, Broadcast's own 20 px keys (tb-btn), its card colour and one accent.
    '.sgd{container-type:inline-size;--sgd-accent:var(--color-accent,#0A84FF)}',
    '.sgd .sgd-bar i{background:var(--sgd-accent)}',
    '.sgd-top.is-done .sgd-bar i{background:#46c46a}',
    '.sgd .sgd-hero{display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;gap:10px;margin:4px 0 8px;padding:7px 8px;border-radius:var(--ui-radius-card,2px);background:var(--showave-card-bg,#181818);border:1px solid var(--line,#030405)}',
    '.sgd .sgd-mono{width:24px;height:24px;border-radius:50%;display:grid;place-items:center;font:600 10px/1 var(--ui-font,inherit);color:var(--txt-hi,#e7e8eb);background:color-mix(in srgb,var(--sgd-accent) 22%,transparent)}',
    '.sgd .sgd-text{min-width:0}',
    '.sgd .sgd-kicker{display:flex;align-items:center;gap:6px;font:600 10px/1.3 var(--ui-font,inherit);letter-spacing:.06em;text-transform:uppercase;color:var(--txt-dim,#a2a3a5)}',
    '.sgd .sgd-who{margin-top:2px;font:600 12px/1.3 var(--ui-font,inherit);color:var(--txt-hi,#e7e8eb);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.sgd .sgd-role{font:400 11px/1.3 var(--ui-font,inherit);color:var(--txt-dim,#a2a3a5);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.sgd .sgd-dots{display:flex;flex-wrap:wrap;gap:3px;margin-top:4px}',
    '.sgd .sgd-dots i{width:5px;height:5px;border-radius:50%;background:rgba(255,255,255,.18)}',
    '.sgd .sgd-dots i.ok{background:#46c46a}',
    '.sgd .sgd-dots i.up{background:var(--sgd-accent)}',
    '.sgd .sgd-split{display:flex;align-items:center;gap:4px;flex:none}',
    '.sgd .sgd-split .tb-btn{height:var(--ui-key-h,20px);padding:0 var(--ui-pad-key,8px);font-size:var(--ui-fs-key,11px);white-space:nowrap}',
    'html body .sgd .sgd-split .tb-btn.sgd-go:not(#_){background-image:none!important;background:color-mix(in srgb,var(--sgd-accent) 44%,#151515)!important;border-color:color-mix(in srgb,var(--sgd-accent) 70%,#000)!important;color:var(--txt-hi,#e7e8eb)!important}',
    'html body .sgd .sgd-split .tb-btn.sgd-go:not(#_):hover:not(:disabled){background:color-mix(in srgb,var(--sgd-accent) 58%,#151515)!important}',
    '.sgd .sgd-split .tb-btn:disabled{opacity:.5;cursor:default}',
    '.sgd .sgd-split kbd{margin-left:6px;padding:0 3px;border-radius:2px;font:400 9.5px var(--ui-font,inherit);background:rgba(0,0,0,.32);color:var(--txt-dim,#a2a3a5)}',
    '.sgd .sgd-timer{font:600 11px var(--ui-font,inherit);font-variant-numeric:tabular-nums;color:#7fdc98;margin-right:4px}',
    '.sgd .sgd-live{display:inline-block;width:6px;height:6px;border-radius:50%;background:#46c46a;animation:sgd-pulse 1.4s ease-out infinite}',
    '@keyframes sgd-pulse{0%{box-shadow:0 0 0 0 rgba(70,196,106,.55)}70%{box-shadow:0 0 0 6px rgba(70,196,106,0)}100%{box-shadow:0 0 0 0 rgba(70,196,106,0)}}',
    '.sgd .sgd-hero.is-signing .sgd-mono,.sgd .sgd-hero.is-done .sgd-mono{background:color-mix(in srgb,#46c46a 26%,transparent)}',
    '.sgd .sgd-hero.is-done .sgd-mono{font-size:12px}',
    '.sgd .sgd-hero.is-signing .sgd-kicker{color:#7fdc98}',
    '.sgd .sgd-hero.is-empty .sgd-mono{background:rgba(255,255,255,.08);color:var(--txt-dim,#a2a3a5)}',
    '.sgd .sgd-row.is-next{background:color-mix(in srgb,var(--sgd-accent) 12%,transparent)}',
    '.sgd .sgd-row.is-next .st{color:var(--sgd-accent)}',
    '.sgd .sgd-row.is-next .rt{color:color-mix(in srgb,var(--sgd-accent) 65%,#fff)}',
    '@container (max-width: 420px){.sgd .sgd-hero{grid-template-columns:auto minmax(0,1fr)}.sgd .sgd-hero .sgd-split{grid-column:1 / -1;justify-content:flex-end}}',
    '@media (prefers-reduced-motion: reduce){.sgd-live{animation:none}}'
  ].join('\n');
  function deskStyle(d) {
    if (d.getElementById('sgDeskCss')) return;
    const s = d.createElement('style'); s.id = 'sgDeskCss'; s.textContent = DESK_CSS + "\n.sgd-entry{border-bottom:1px solid var(--line,#333)}.sgd-entry .sgd-row{gap:4px;min-height:28px}.sgd-row.sgd-selected{outline:1px solid var(--sgd-accent,#488cd2);outline-offset:-1px}.sgd-grip{cursor:grab;color:var(--txt-dim);font-size:16px}.sgd-over{box-shadow:inset 0 -2px var(--sgd-accent,#59a8ea)}.sgd .sgd-tool,.sgd .sgd-rail button{padding:0;width:23px;min-width:23px;height:23px;line-height:1}.sgd-tool[aria-pressed=true]{color:var(--sgd-accent,#72aef0)}.sgd-expanded{padding:5px 22px;color:var(--txt-dim);font-size:11px}.sgd-row-menu{position:fixed;inset:auto;margin:0;padding:4px;background:var(--panel,#222);border:1px solid var(--line,#555);border-radius:4px;color:var(--txt)}.sgd-row-menu:popover-open{display:grid}.sgd-row-menu button{text-align:left}.sgd-roster{display:grid;grid-template-columns:26px minmax(0,1fr);gap:4px}.sgd-rail{display:flex;align-items:center;flex-direction:column;gap:3px;padding-top:3px;border-right:1px solid var(--line,#333)}.sgd-roster-body{min-width:0}.sgd-entry .sgd-row .rt{white-space:normal}.sgd-row-menu button:focus-visible,.sgd-tool:focus-visible{outline:2px solid var(--sgd-accent,#67adeb)}\n"; (d.head || d.documentElement).append(s);
  }
  /* -> true when the desk is on this page (or will not be: Broadcast refused it, its own layout stays), false while the
     page's panels are not there yet (inSign asks again). */
  function desk(w, m) {
    if (!SS.ownStudio || B.deskWin === w) return true;
    let list = null; try { list = m.panels(); } catch (e) { list = null; }
    if (!list) return false;
    if (!m.types || typeof m.restore !== 'function' || typeof m.create !== 'function') { B.deskWin = w; return true; }
    const idOf = type => { const p = list.find(x => x.type === type && x.state !== 'window'); return p ? p.id : null; };
    if (['scenes', 'preview', 'crossfader', 'programme', 'sources', 'layer-inspector'].some(t => !idOf(t))) return false;
    const type = (id, title, kind) => { if (!m.types.has(id)) m.types.set(id, { id, title, minWidth: 200, minHeight: 120, build: host => deskPanel(host, kind) }); };
    // sign-polish-2026-11-30 (F): one Signing panel (who is next on top, everyone by page under it); no Up next panel
    type(DESK.people, 'Signing', 'people');
    const peopleId = idOf(DESK.people) || m.create(DESK.people, idOf('preview'), 'bottom');
    if (!peopleId) { B.deskWin = w; return true; }
    const W = Math.max(900, w.innerWidth || 0), H = Math.max(520, w.innerHeight || 0), big = W >= 1700;
    const scenesW = big ? 214 : 170, rightW = big ? 372 : 292, conW = big ? 168 : 122;
    const centreW = Math.max(420, W - scenesW - rightW), monW = (centreW - conW) / 2;
    const fit = v => Math.min(0.9, Math.max(0.1, v));
    const row = (a, b, ratio) => ({ axis: 'row', children: [a, b], ratio: fit(ratio) });
    const col = (a, b, ratio) => ({ axis: 'column', children: [a, b], ratio: fit(ratio) });
    const leaf = id => ({ id });
    const tools = idOf('source-tools'), audio = idOf('audio-console'), layer = idOf('layer-inspector'), sources = idOf('sources');
    const right = col(leaf(sources), tools ? col(leaf(tools), leaf(layer), 0.5) : leaf(layer), 0.7);
    const top = row(leaf(idOf('preview')), row(leaf(idOf('crossfader')), leaf(idOf('programme')), conW / (conW + monW)), monW / centreW);
    // sign-polish-2026-11-30 (F): the Signing panel ends where Programme begins (deskAlign makes it exact)
    const under = audio ? row(leaf(peopleId), leaf(audio), (monW + conW) / centreW) : leaf(peopleId);
    const centre = col(top, under, 0.5);
    const tree = row(leaf(idOf('scenes')), row(centre, right, centreW / (W - scenesW)), scenesW / W);
    let ok = false; try { ok = m.restore({ tree, maximized: null }) === true; } catch (e) { ok = false; }
    B.deskWin = w;
    if (!ok) { console.warn('[Signing] bcstudio: Broadcast did not take the signing desk layout; its own layout stays.'); return true; }
    B.deskIds = { sources, tools, layer, people: peopleId, audio };          // sign-polish-2026-11-30 (F): + the Signing row
    B.deskUnder = audio ? fit((monW + conW) / centreW) : null;
    B.deskPicked = B.deskOpen = null;
    deskStyle(w.document);
    deskWatch(w, m);
    [80, 450, 1500].forEach(t => w.setTimeout(() => deskAlign(m), t));       // sign-polish-2026-11-30 (F): once the panels are drawn
    deskKeys(w);
    deskPaintSoon();
    return true;
  }
  /* The right column folds: Sources has the room while nothing is picked and no source tool is open; a picked source
     gives the layer inspector its room (and shows the editing row over the Studio and the inspector's name line); an
     open source tool (Add sources, Effects & Generators, Media, Programme output) gives that tool its room. A source
     is picked when Broadcast's layer inspector hides its "Select an object" line. Only while the column is still as the
     desk put it: what the operator rearranged stays theirs. */
  function deskWatch(w, m) {
    const d = w.document, hint = d.getElementById('layerInspectorHint'), docks = d.getElementById('layerDocks');
    const look = () => {
      const picked = hint ? !!hint.hidden : true, open = !!d.querySelector('#sourceToolsDock>details[open]:not([hidden])');
      d.documentElement.classList.toggle('sg-source-picked', picked);
      if (B.deskPicked === picked && B.deskOpen === open) return;
      B.deskPicked = picked; B.deskOpen = open;
      deskFold(m);
    };
    if (typeof w.MutationObserver === 'function') {
      const mo = new w.MutationObserver(look);
      if (hint) mo.observe(hint, { attributes: true, attributeFilter: ['hidden'] });
      if (docks) mo.observe(docks, { attributes: true, attributeFilter: ['class'] });
      d.querySelectorAll('#sourceToolsDock>details').forEach(x => mo.observe(x, { attributes: true, attributeFilter: ['open', 'hidden'] }));
    }
    let later = 0;
    w.addEventListener('resize', () => { if (later) w.clearTimeout(later); later = w.setTimeout(() => { later = 0; if (B.deskWin === w) { deskFold(m); deskAlign(m); } }, 200); });
    look();
  }
  /* sign-polish-2026-11-30 (F): the Signing panel ends exactly where Programme begins, so the row under the pictures
     lines up with the T-fader's edge, and the operator's pad beside the show (which ends there too) covers it whole,
     never half. Only while that row is as the desk last put it: a split the operator dragged stays theirs. */
  function deskAlign(m) {
    const ids = B.deskIds;
    if (!ids || !ids.people || !ids.audio || typeof m.parentOf !== 'function' || !m.root) return;
    let row = null; try { row = m.parentOf(ids.people); } catch (e) { return; }
    if (!row || row.axis !== 'row' || !row.children || row.children.length !== 2 || row.children[0].id !== ids.people || row.children[1].id !== ids.audio) return;
    if (B.deskUnder != null && Math.abs((+row.ratio || 0) - B.deskUnder) > 0.002) return;
    const d = m.root.ownerDocument, slot = d.querySelector('.ol-area-slot[data-area-id="' + ids.people + '"]'), prog = d.querySelector('.ol-area[data-area-type="programme"][data-area-state="docked"]');
    if (!slot || !prog) return;
    const a = slot.getBoundingClientRect(), p = prog.getBoundingClientRect();
    if (a.width < 40 || p.width < 40 || p.left <= a.left) return;
    const r = Math.min(0.9, Math.max(0.1, (+row.ratio || 0.5) * (p.left - 2 - a.left) / a.width));
    if (Math.abs(r - row.ratio) < 0.0005) return;
    row.ratio = r; B.deskUnder = r;
    try { m.restore(m.snapshot()); } catch (e) { /* the next resize tries again */ }
  }
  function deskFold(m) {
    const ids = B.deskIds;
    if (!ids || !ids.sources || typeof m.parentOf !== 'function') return;
    let top = null, low = null;
    try { top = m.parentOf(ids.sources); low = ids.tools ? m.parentOf(ids.tools) : null; } catch (e) { return; }
    if (!top || !top.children || !top.children[0] || top.children[0].id !== ids.sources) return;
    const H = Math.max(300, (m.root && m.root.getBoundingClientRect().height) || 600);
    const picked = !!B.deskPicked, open = !!B.deskOpen;
    const toolsH = !ids.tools ? 0 : open ? Math.max(250, H * 0.42) : 96;
    const inspH = picked ? Math.max(250, H * (open ? 0.3 : 0.46)) : 84;
    const srcH = Math.max(140, H - toolsH - inspH);
    let changed = false;
    const setR = (node, r) => { r = Math.min(0.9, Math.max(0.1, r)); if (Math.abs((+node.ratio || 0) - r) > 0.004) { node.ratio = r; changed = true; } };
    setR(top, srcH / H);
    if (low && low.children && low.children.length === 2 && low.children[0].id === ids.tools && low.children[1].id === ids.layer) setR(low, toolsH / Math.max(1, H - srcH));
    if (changed) { try { m.restore(m.snapshot()); } catch (e) { /* the next change tries again */ } }
  }
  /* Sign's keys pressed while the Studio has the keyboard. Ctrl+Enter takes the scene in Broadcast's Preview with the
     console's Take (its transition is the scene's); typing in a field keeps every other key. */
  function deskKeys(w) {
    w.document.addEventListener('keydown', e => {
      if (e.defaultPrevented || e.isComposing || e.repeat) return;
      const t = e.target, typing = !!(t && t.nodeType === 1 && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)));
      const ctrl = e.ctrlKey || e.metaKey, plain = !e.altKey && !e.shiftKey;
      let go = null;
      if (ctrl && plain && e.key === 'Enter' && e.code !== 'NumpadEnter') go = () => { const k = Studio.module('console'); let shown = false; try { shown = !!(k && typeof k.state === 'function' && k.state().shown); } catch (err) { shown = false; } if (shown && typeof k.take === 'function') k.take(); else Studio.run('show.take'); };
      else if (ctrl && plain && e.code === 'KeyP') go = () => Studio.run('file.print');
      else if (typing) return;
      else if (!ctrl && plain && e.code === 'F9') go = () => Studio.run('signatories.signHere');
      else if (ctrl && e.shiftKey && !e.altKey && e.code === 'KeyE') go = () => Studio.run('file.export');
      else if (e.altKey && !ctrl && !e.shiftKey && e.code === 'KeyN') go = () => Studio.run('signatories.sendNext');
      else if (e.altKey && !ctrl && !e.shiftKey && (e.code === 'Digit1' || e.code === 'Digit2')) go = () => { const lv = live(); if (lv && typeof lv.setLayout === 'function') lv.setLayout(e.code === 'Digit2' ? 'show' : 'design'); };
      else if (e.altKey && !ctrl && !e.shiftKey && e.code === 'Digit4') go = () => setSideWant(!B.sideOn, true);
      if (!go) return;
      e.preventDefault(); e.stopPropagation();
      try { go(); } catch (err) { console.error('[Signing] bcstudio: a Sign key pressed in the Studio did not run', err); }
    }, true);
  }
  function deskPanel(host, kind) {
    const box = host.ownerDocument.createElement('div');
    box.className = 'sgd sgd-' + kind;
    host.append(box);
    const p = { box, kind };
    B.deskPanels.add(p);
    deskPaintSoon();
    return () => { B.deskPanels.delete(p); box.remove(); };
  }
  function deskPaintSoon() {
    if (B.deskRaf || !B.deskPanels.size) return;
    B.deskRaf = setTimeout(() => { B.deskRaf = 0; deskPaint(); }, 30);
  }
  function deskPaint() {
    B.deskPanels.forEach(p => {
      if (!p.box.isConnected) { B.deskPanels.delete(p); return; }
      try { if (p.kind === 'next') paintNext(p.box); else paintPeople(p.box); } catch (e) { console.error('[Signing] bcstudio: the signing desk could not be drawn', e); }
    });
    try { deskTiles(); } catch (e) { console.error('[Signing] bcstudio: the scene tiles could not be named', e); }
    const signing = !!(Studio.state && Studio.state.session);
    if (signing && !B.deskTick) B.deskTick = setInterval(deskPaintSoon, 1000);
    else if (!signing && B.deskTick) { clearInterval(B.deskTick); B.deskTick = 0; }
  }
  const dEl = (d, tag, cls, text) => { const n = d.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  function dBtn(d, cls, text, title, run) {
    const b = dEl(d, 'button', 'sgd-btn' + (cls ? ' ' + cls : ''), text);
    b.type = 'button'; if (title) b.title = title;
    b.addEventListener('click', e => { e.stopPropagation(); try { run(); } catch (err) { console.error('[Signing] bcstudio: a desk key did not run', err); } });
    return b;
  }
  const mmss = ms => { const s = Math.max(0, Math.floor(ms / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  const subOf = s => [s.title, s.org].filter(x => x && String(x).trim()).join(', ');
  /* Where "→ Guest screen" sends: the guest screen open on this PC, else the one tablet when there is only one. */
  function guestTarget() {
    let devs = []; try { devs = Studio.devices() || []; } catch (e) { devs = []; }
    const kiosk = devs.find(x => x.role === 'kiosk' && !x.signing);
    if (kiosk) return kiosk;
    const tablets = devs.filter(x => x.role === 'tablet' && !x.signing);
    return tablets.length === 1 ? tablets[0] : null;
  }
  function toGuest(s, name) {
    const dev = guestTarget();
    if (dev) { SS.signDesk.sendTo(s.id, dev); return; }
    if (Studio.has('show.guest')) Studio.run('show.guest');
    if (ctx) ctx.toast('The guest screen is opening. When it shows, press → Guest screen again to send ' + name + ' there.');
  }
  function thenOf(s) {
    const list = SS.signDesk.everyone(), i = list.findIndex(x => x.id === s.id);
    return list.slice(i + 1).find(x => !x.signature && x.id !== s.id) || list.slice(0, Math.max(0, i)).find(x => !x.signature && x.id !== s.id) || null;
  }
  function paintNext(box) {
    const d = box.ownerDocument, st = Studio.state, D = SS.signDesk, M = SS.model;
    const set = (key, build) => { if (box.dataset.sgdKey === key) return; box.dataset.sgdKey = key; box.replaceChildren(...build()); };
    if (!st) { set('none', () => [dEl(d, 'p', 'sgd-empty', 'Open a project to see who signs next.')]); return; }
    if (!D) { set('nodesk', () => [dEl(d, 'p', 'sgd-empty', 'Up next needs Sign’s Library, which is not loaded.')]); return; }
    const all = M.list(st);
    if (!all.length) { set('nobody', () => [dEl(d, 'p', 'sgd-empty', 'No signatories yet. Add them in Design › Library › Signatories.')]); return; }
    const u = D.upNext();
    if (!u) { set('done|' + all.length, () => [dEl(d, 'div', 'sgd-done', '✓ Everyone has signed.'), dEl(d, 'p', 'sgd-hint', 'All ' + all.length + ' signatories have signed.')]); return; }
    const s = u.s, name = M.displayName(st, s), page = D.pageOf(s), pn = page ? M.pageIndex(st, page) + 1 : 0, sub = subOf(s);
    const session = st.session || null, dev = u.signing ? null : guestTarget(), why = u.signing ? '' : D.sendReason(s.id) || '';
    const then = u.signing ? null : thenOf(s);
    set([u.signing ? 'signing' : 'next', s.id, name, sub, pn, why, dev ? dev.client + dev.name : '', then ? then.id + '=' + M.displayName(st, then) + subOf(then) : '', session ? session.device + '/' + session.client : ''].join('|'), () => {
      const card = dEl(d, 'div', 'sgd-card' + (u.signing ? ' is-signing' : ''));
      card.append(dEl(d, 'small', 'sgd-label', u.signing ? 'SIGNING NOW' + (session ? ' · ON ' + String(D.deviceName(session) || '').toUpperCase() : '') : 'UP NEXT' + (pn ? ' · ON PAGE ' + pn : '')));
      card.append(dEl(d, 'b', 'sgd-name', name));
      if (sub) card.append(dEl(d, 'span', 'sgd-sub', sub));
      const keys = dEl(d, 'div', 'sgd-keys');
      if (u.signing) keys.append(dBtn(d, '', 'Stop', 'Stop ' + name + '’s signature (the ink so far leaves the screen; ' + name + ' can sign again)', () => D.stop(s.id)), dEl(d, 'span', 'sgd-timer', ''));
      else {
        const here = dBtn(d, 'sgd-pri', '✎ Sign here', why || 'Sign here on this PC: ' + name + ' (F9)', () => D.signHere(s.id));
        here.append(dEl(d, 'kbd', '', 'F9')); here.disabled = !!why;
        const send = dBtn(d, '', '→ ' + (dev ? dev.name : 'Guest screen'), why || (dev ? 'Send ' + name + ' to ' + dev.name + ' to sign there' : 'Open the guest screen for ' + name), () => toGuest(s, name));
        send.disabled = !!why;
        keys.append(here, send);
      }
      card.append(keys);
      const out = [card];
      if (then) { const p = dEl(d, 'p', 'sgd-then', 'Then '); p.append(dEl(d, 'b', '', M.displayName(st, then))); const ts = subOf(then); if (ts) p.append(' · ' + ts); out.push(p); }
      return out;
    });
    if (u.signing) { const tm = box.querySelector('.sgd-timer'), txt = mmss((Studio.store && Studio.store.now ? Studio.store.now() : Date.now()) - ((session && session.startedAt) || 0)); if (tm && tm.textContent !== txt) tm.textContent = txt; }
  }
  /* sign-polish-2026-11-30 (F): one Signing panel (the user on step E's Up next panel: "I'm not sure if we need this here,
     but if we need it, then it has to be creative enough, not a draft of such"; asked, they chose "Merge into
     Signatories"). A count line; the one up next as a compact card in the Studio's own look (the user, on the first
     card: "too big", "unlike the rest"; they chose "B: compact card"): initials, the name, the role, the dots of their
     page and Broadcast's own keys, Sign here (F9) and → Guest screen; while someone signs, a live dot, a timer and Stop;
     everyone by page under it. */
  const initialsOf = name => { const w = String(name || '').trim().split(/\s+/).filter(Boolean); return ((w[0] || '?')[0] + (w.length > 1 ? (w[w.length - 1][0] || '') : (w[0] || '').slice(1, 2))).toUpperCase(); };
  function heroCard(d, st, D, M, u) {
    const all = M.list(st), card = dEl(d, 'div', 'sgd-hero');
    const mono = dEl(d, 'span', 'sgd-mono'), text = dEl(d, 'div', 'sgd-text'), kicker = dEl(d, 'div', 'sgd-kicker');
    mono.setAttribute('aria-hidden', 'true');
    card.append(mono, text);
    if (!all.length) {
      card.classList.add('is-empty'); mono.textContent = '+'; kicker.textContent = 'No signatories yet';
      text.append(kicker, dEl(d, 'div', 'sgd-who', 'Add the people who sign'), dEl(d, 'div', 'sgd-role', 'In Design › Library › Signatories'));
      return card;
    }
    if (!u) {
      card.classList.add('is-done'); mono.textContent = '✓'; kicker.textContent = 'All signed';
      text.append(kicker, dEl(d, 'div', 'sgd-who', 'Everyone has signed'), dEl(d, 'div', 'sgd-role', all.length + (all.length === 1 ? ' signature is in.' : ' signatures are in.')));
      return card;
    }
    const s = u.s, name = M.displayName(st, s), page = D.pageOf(s), pn = page ? M.pageIndex(st, page) + 1 : 0, sub = subOf(s), session = st.session || null;
    mono.textContent = initialsOf(name);
    if (u.signing) { card.classList.add('is-signing'); kicker.append(dEl(d, 'i', 'sgd-live'), d.createTextNode('Signing now' + (session ? ' · on ' + String(D.deviceName(session) || '') : ''))); }
    else { card.classList.add('is-next'); kicker.textContent = 'Up next' + (pn ? ' · page ' + pn : ''); }
    text.append(kicker, dEl(d, 'div', 'sgd-who', name));
    if (sub) text.append(dEl(d, 'div', 'sgd-role', sub));
    if (page && M.signersFor) {
      const dots = dEl(d, 'div', 'sgd-dots');
      M.signersFor(st, page).forEach(x => { const i = dEl(d, 'i', x.signature ? 'ok' : x.id === s.id ? 'up' : ''); i.title = M.displayName(st, x) + (x.signature ? ': signed' : x.id === s.id ? (u.signing ? ': signing' : ': up next') : ': waiting'); dots.append(i); });
      text.append(dots);
    }
    const act = dEl(d, 'div', 'sgd-split');
    if (u.signing) {
      act.classList.add('is-live');
      const stop = dEl(d, 'button', 'tb-btn sgd-alt', 'Stop');
      stop.type = 'button'; stop.title = 'Stop ' + name + '’s signature (the ink so far leaves the screen; ' + name + ' can sign again)';
      stop.addEventListener('click', e => { e.stopPropagation(); try { D.stop(s.id); } catch (err) { console.error('[Signing] bcstudio: a desk key did not run', err); } });
      act.append(dEl(d, 'span', 'sgd-timer', ''), stop);
    } else {
      const why = D.sendReason(s.id) || '', dev = guestTarget();
      const go = dEl(d, 'button', 'tb-btn sgd-go', '✎ Sign here');
      go.type = 'button'; go.append(dEl(d, 'kbd', '', 'F9')); go.disabled = !!why; go.title = why || 'Sign here on this PC: ' + name + ' (F9)';
      go.addEventListener('click', e => { e.stopPropagation(); try { D.signHere(s.id); } catch (err) { console.error('[Signing] bcstudio: a desk key did not run', err); } });
      const alt = dEl(d, 'button', 'tb-btn sgd-alt', '→ ' + (dev ? dev.name : 'Guest screen'));
      alt.type = 'button'; alt.disabled = !!why; alt.title = why || (dev ? 'Send ' + name + ' to ' + dev.name + ' to sign there' : 'Open the guest screen for ' + name);
      alt.addEventListener('click', e => { e.stopPropagation(); try { toGuest(s, name); } catch (err) { console.error('[Signing] bcstudio: a desk key did not run', err); } });
      act.append(go, alt);
    }
    card.append(act);
    return card;
  }
  function rosterIcon(d, button, glyph) {
    const shared = d.defaultView.OpenLiveSourceIcons;
    if (shared) return shared.prepend(button, glyph);
    const icon = dEl(d, 'span', 'bc-source-icon');
    const vectors = d.defaultView.OpenLiveControlIcons;
    const asset = {grip:'source-controls/grip',edit:'source-controls/pencil'}[glyph] || 'obs-icons/'+glyph;
    icon.style.setProperty('--source-icon', vectors?.has(glyph) ? vectors.mask(glyph) : 'url("assets/'+asset+'.svg")');
    icon.setAttribute('aria-hidden','true');
    button.prepend(icon);
  }
  function rosterControls(box, row, signer, peers) {
    const d = box.ownerDocument, D = SS.signDesk, id = signer.id;
    const state = box._roster;
    const locked = state.locks.has(id);
    const editing = !D.editBlocked() && Studio.state.session?.signerId !== id;
    const refresh = () => { delete box.dataset.sgdKey; paintPeople(box); };
    const icon = (symbol, label, fn) => {
      const glyph = {'⌄':'down','⋯':'dots','◆':'locked','◇':'unlocked', grip:'grip'}[symbol];
      const b = dBtn(d, '', '', label, fn);
      b.className = 'btn sgd-tool';
      rosterIcon(d,b,glyph);
      b.setAttribute('aria-label',label);
      return b;
    };
    const pick = () => {
      state.selected = id;
      for (const item of box.querySelectorAll('[data-signer]')) {
        const active = item.dataset.signer === id;
        item.classList.toggle('selected',active);
        item.querySelector('.bc-source-name')?.setAttribute('aria-pressed',String(active));
      }
      box._syncRail?.();
    };
    row.dataset.signer = id;
    row.classList.add('bc-source-row');
    row.classList.toggle('selected',state.selected === id);
    const face = dBtn(d,'','','Select '+signer.name,pick);
    face.className = 'btn bc-source-name';
    face.setAttribute('aria-pressed',String(state.selected === id));
    for (const node of row.querySelectorAll('.st,.nm,small,.rt')) face.append(node);
    row.prepend(face);
    row.addEventListener('click',pick);
    row.addEventListener('focusin',pick);
    const grip = icon('grip','Drag to reorder within this page',pick);
    grip.classList.add('bc-source-grip');
    grip.draggable = editing && !locked;
    grip.disabled = !grip.draggable;
    grip.addEventListener('dragstart',e => { pick(); state.drag=id; e.dataTransfer.setData('text/plain',id); e.dataTransfer.effectAllowed='move'; });
    grip.addEventListener('dragend',() => { state.drag=null; row.classList.remove('sgd-over'); });
    const move = (from, to) => {
      if (state.locks.has(from) || state.locks.has(to)) return;
      D.moveOnPage(from, to, [...state.locks]);
    };
    row.addEventListener('dragover', e => { if (editing && !locked && state.drag && peers.includes(state.drag)) { e.preventDefault(); row.classList.add('sgd-over'); } });
    row.addEventListener('dragleave', () => row.classList.remove('sgd-over'));
    row.addEventListener('drop', e => { e.preventDefault(); row.classList.remove('sgd-over'); if (editing && !locked && peers.includes(state.drag)) move(state.drag, id); state.drag = null; });
    row.prepend(grip);
    const wrap = dEl(d, 'div', 'sgd-entry');
    const details = dEl(d, 'div', 'sgd-expanded', [signer.name, signer.title, signer.org, row.querySelector('.rt').textContent].filter(Boolean).join(' · '));
    const expand = icon('⌄', 'Expand signatory details', () => { pick(); details.hidden = !details.hidden; state.expanded = details.hidden ? null : id; for (const other of box.querySelectorAll('.sgd-expanded')) if (other !== details) {other.hidden=true; other.previousElementSibling?.querySelector('[aria-expanded]')?.setAttribute('aria-expanded','false');} expand.setAttribute('aria-expanded', String(!details.hidden)); });
    details.hidden = state.expanded !== id; expand.setAttribute('aria-expanded', String(!details.hidden));
    const lock = icon(locked ? '◆' : '◇', locked ? 'Unlock row on this desk' : 'Lock row on this desk', () => {
      pick(); if (locked) state.locks.delete(id); else state.locks.add(id);
      try { sessionStorage.setItem(state.key, JSON.stringify([...state.locks])); } catch {}
      refresh(); box.querySelector('[data-signer].selected .sgd-lock')?.focus();
    });
    lock.classList.add('sgd-lock'); lock.setAttribute('aria-pressed', String(locked));
    const menu = dEl(d, 'div', 'sgd-row-menu'); menu.popover = 'auto';
    const more = icon('⋯', 'Signatory actions', pick); more.popoverTargetElement = menu;
    const action = (label, fn, disabled) => { const b = dBtn(d, '', label, label, () => { menu.hidePopover(); fn(); }); b.disabled = !!disabled; menu.append(b); };
    const pos = peers.indexOf(id), blocked = locked || !editing;
    action('Edit signatory…', () => D.editPerson(id), blocked);
    action('Move up', () => move(id, peers[pos-1]), blocked || !pos || state.locks.has(peers[pos-1]));
    action('Move down', () => move(id, peers[pos+1]), blocked || pos === peers.length-1 || state.locks.has(peers[pos+1]));
    action('Remove signatory…', () => D.removePerson(id), blocked);
    menu.addEventListener('toggle', () => { if (menu.matches(':popover-open')) { const r=more.getBoundingClientRect(); menu.style.left=Math.max(2,Math.min(r.right-menu.offsetWidth,d.documentElement.clientWidth-menu.offsetWidth-2))+'px'; menu.style.top=Math.max(2,Math.min(r.bottom,d.documentElement.clientHeight-menu.offsetHeight-2))+'px'; } });
    row.append(expand,lock,more); wrap.append(row,details,menu);
    return wrap;
  }


  function paintPeople(box) {
    const d = box.ownerDocument, st = Studio.state, D = SS.signDesk, M = SS.model;
    if (!st || !D) { if (box.dataset.sgdKey !== 'none') { box.dataset.sgdKey = 'none'; box.replaceChildren(dEl(d, 'p', 'sgd-empty', st ? 'The signing list needs Sign’s Library, which is not loaded.' : 'Open a project to see who signs.')); } return; }
    const all = M.list(st), total = all.length, signed = all.filter(s => !!s.signature).length;
    const u = D.upNext(), onAir = M.livePage ? M.livePage(st) : null, nextPage = u && !u.signing ? D.pageOf(u.s) : null;
    const pages = (st.content && st.content.pages) || [];
    const lockKey='showave.sign.roster-locks.'+(ctx?.project?.id || st.id || 'current');
    if (box._roster?.key !== lockKey) {
      let locks=[];try { locks=JSON.parse(sessionStorage.getItem(lockKey)||'[]'); } catch {}
      box._roster={key:lockKey,locks:new Set(locks),selected:null,expanded:null};
      delete box.dataset.sgdKey;
    }
    const groups = pages.map((pg, i) => ({ pg, i, people: M.signersFor ? M.signersFor(st, pg.id) : all.filter(s => D.pageOf(s) === pg.id) })).filter(g => g.people.length);
    const loose = all.filter(s => !D.pageOf(s));
    const stateOf = s => s.signature ? 'signed' : st.session && st.session.signerId === s.id ? 'signing' : u && u.s.id === s.id ? 'next' : 'waiting';
    const session = st.session || null, dev = u && !u.signing ? guestTarget() : null;
    const key = JSON.stringify([total, signed, onAir, nextPage, u ? [u.s.id, u.signing, M.displayName(st, u.s), subOf(u.s), D.sendReason(u.s.id) || ''] : null,
      session ? session.device + '/' + session.client : '', dev ? dev.client + dev.name : '',
      groups.map(g => [g.pg.id, g.pg.name, g.people.map(s => [s.id, M.displayName(st, s), s.title, stateOf(s), s.signature && s.signature.signedAt, D.sendReason(s.id)])]), loose.map(s => [s.id, M.displayName(st, s), stateOf(s)])]);
    if (box.dataset.sgdKey !== key) {
      box.dataset.sgdKey = key;
      const top = dEl(d, 'div', 'sgd-top' + (total && signed === total ? ' is-done' : '')), bar = dEl(d, 'span', 'sgd-bar'), fill = dEl(d, 'i');
      fill.style.width = (total ? Math.round(signed / total * 100) : 0) + '%'; bar.append(fill);
      top.append(dEl(d, 'b', '', total ? signed + ' of ' + total + ' signed' : 'No signatories yet'), bar,
        dBtn(d, '', 'All signatories…', 'Sign’s Library beside the Studio: add, edit and arrange signatories (View › Sign panels beside the Studio, Alt+4)',
          () => { setSideWant(true, true); if (Studio.has('library.show')) Studio.run('library.show', { tab: 'signatories' }); }));
      const out = [top, heroCard(d, st, D, M, u)];
      const line = (s,peers) => {
        const k = stateOf(s), r = dEl(d, 'div', 'sgd-row is-' + k), name = M.displayName(st, s);
        r.append(dEl(d, 'span', 'st', k === 'signed' ? '✓' : k === 'waiting' ? '○' : '●'), dEl(d, 'span', 'nm', name));
        if (s.title) r.append(dEl(d, 'small', '', s.title));
        r.append(dEl(d, 'span', 'rt', k === 'signed' ? 'signed ' + String((U.time && U.time(s.signature.signedAt)) || '').slice(0, 5) : k === 'signing' ? 'signing' : k === 'next' ? 'up next' : 'waiting'));
        if (k === 'waiting' || k === 'next') { const why = D.sendReason(s.id) || ''; const a = dBtn(d, 'act', 'Sign here', why || 'Sign here on this PC: ' + name, () => D.signHere(s.id)); a.disabled = !!why; r.append(a); }
        return rosterControls(box,r,s,peers);
      };
      groups.forEach(g => {
        const n = g.people.filter(s => !!s.signature).length, air = g.pg.id === onAir, nx = !air && g.pg.id === nextPage && n < g.people.length;
        const h = dEl(d, 'div', 'sgd-pg');
        h.append(dEl(d, 'em', '', 'PAGE ' + (g.i + 1) + (g.pg.name ? ' · ' + String(g.pg.name).toUpperCase() : '')), dEl(d, 'span', air ? 'is-air' : nx ? 'is-next' : '', n + ' of ' + g.people.length + (air ? ' · on air' : nx ? ' · next' : '')));
        out.push(h);
        g.people.forEach(s => out.push(line(s,g.people.map(p=>p.id))));
      });
      if (loose.length) { const h = dEl(d, 'div', 'sgd-pg'); h.append(dEl(d, 'em', '', 'NOT ON A PAGE YET')); out.push(h); loose.forEach(s => out.push(line(s,loose.map(p=>p.id)))); out.push(dEl(d, 'p', 'sgd-hint', 'Place their signature field on a page in Design.')); }
      const stack=dEl(d,'div','sgd-roster'), rail=dEl(d,'div','sgd-rail'), body=dEl(d,'div','sgd-roster-body');
      rail.setAttribute('role','toolbar'); rail.setAttribute('aria-label','Signatory controls');
      const selected=()=>box._roster.selected;
      function tool(symbol,label,fn,needsRow){
        const b=dBtn(d,'',symbol,label,fn); b.setAttribute('aria-label',label);
        const glyph={'+':'plus','✎':'edit','−':'minus','↑':'up','↓':'down'}[symbol];
        b.className='btn'; b.replaceChildren(); rosterIcon(d,b,glyph);
        if(needsRow)b.dataset.forRow='true'; rail.append(b); return b;
      }
      const edit=()=>{if(!box._roster.locks.has(selected()) && selected()) D.editPerson(selected());};
      tool('+','Add signatory',()=>D.addPerson(D.pageOf(st.signers[selected()]) || nextPage),false).disabled=!!D.editBlocked();
      tool('✎','Edit selected signatory',edit,true);
      tool('−','Remove selected signatory',()=>{if(selected()&&!box._roster.locks.has(selected()))D.removePerson(selected());},true);
      for (const [delta,symbol,label] of [[-1,'↑','Move selected signatory up'],[1,'↓','Move selected signatory down']]) {
        const b=tool(symbol,label,()=>{const id=selected(),row=[...body.querySelectorAll('[data-signer]')].find(n=>n.dataset.signer===id);
          const adjacent=delta<0?row?.parentElement.previousElementSibling:row?.parentElement.nextElementSibling;
          const to=adjacent?.querySelector('[data-signer]')?.dataset.signer;if(to)D.moveOnPage(id,to,[...box._roster.locks]);},true);b.dataset.delta=String(delta);
      }
      function railState(){const id=selected(); rail.querySelectorAll('[data-for-row]').forEach(b=>b.disabled=!st.signers[id] || box._roster.locks.has(id) || !!D.editBlocked() || st.session?.signerId===id); for(const b of rail.querySelectorAll('[data-delta]')){const row=[...body.querySelectorAll('[data-signer]')].find(n=>n.dataset.signer===id),other=b.dataset.delta==='-1'?row?.parentElement.previousElementSibling:row?.parentElement.nextElementSibling;const to=other?.querySelector('[data-signer]')?.dataset.signer; b.disabled ||= !to || box._roster.locks.has(to) || st.session?.signerId===to;}}
      body.append(...out.slice(2)); stack.append(rail,body); box._syncRail=railState; box.replaceChildren(out[0],out[1],stack); railState();
      body.addEventListener('focusin',railState); body.addEventListener('click',railState);
    }
    if (u && u.signing) { const tm = box.querySelector('.sgd-timer'), txt = mmss((Studio.store && Studio.store.now ? Studio.store.now() : Date.now()) - ((session && session.startedAt) || 0)); if (tm && tm.textContent !== txt) tm.textContent = txt; }
  }
  /* Under the name of each of Sign's scenes in Broadcast's Scenes panel: what it shows. Signing says it follows who
     signs; a page's scene says how many have signed on that page. Broadcast draws its tiles afresh on every change, so
     the words are a style of the page keyed by Broadcast's scene ids (as the hidden starter is, openlive-signing-ownstudio.js). */
  function tileSub(st, sc) {
    const M = SS.model;
    if (sc.type === 'signing' && sc.follow === 'signer') return { text: 'follows who signs', color: '#8fbaff' };
    const page = sc.type === 'signing' || sc.type === 'showcase' ? sc.page : null;
    if (!page || !M.page(st, page)) return null;
    const on = M.signersFor ? M.signersFor(st, page) : [];
    return { text: on.length ? on.filter(s => !!s.signature).length + ' of ' + on.length + ' signed' : 'no signatories on this page', color: '#8f969e' };
  }
  function deskTiles() {
    const w = B.deskWin;
    if (!w || w !== B.inWin) return;
    let d = null; try { d = w.document; } catch (e) { return; }
    if (!d) return;
    const st = Studio.state, M = SS.model;
    let links = {};
    try { const br = w.OpenLiveSignBridge, l = br && ctx && ctx.project ? br.links(ctx.project.id + '|' + ctx.channel + '|') : null; links = l && l.ok && l.links && l.links.scenes ? l.links.scenes : {}; } catch (e) { links = {}; }
    const rules = [];
    if (st) Object.keys(links).forEach(k => {
      const sc = M.scene(st, String(k).split('|').slice(2).join('|')), bid = links[k];
      if (!sc || bid == null) return;
      const t = tileSub(st, sc);
      if (!t) return;
      rules.push('html.sg-in-sign .bc-rail .bc-scene[data-scene-id="' + String(bid).split('"').join('') + '"] .nm::after{content:"' + t.text.split('"').join('') + '";flex:1 0 100%;order:9;padding:0 0 2px 2px;font-size:10px;line-height:1.3;color:' + t.color + '}');
    });
    const css = rules.join('\n');
    let s = d.getElementById('sgDeskTiles');
    if (s && s.textContent === css) return;
    if (!s) { s = d.createElement('style'); s.id = 'sgDeskTiles'; (d.head || d.documentElement).append(s); }
    s.textContent = css;
  }

  /* ================================================================ Sign's panels beside the Studio */
  /* The width the column can have in this window, or 0 when the Studio would be left too narrow. */
  function sideRoom() {
    const r = root();
    const w = r ? r.getBoundingClientRect().width : 0;
    const most = Math.min(SIDE.max, Math.floor(w - SIDE.studio - SIDE.gap));
    return most >= SIDE.min ? Math.max(SIDE.min, Math.min(most, Math.round(B.sideW))) : 0;
  }
  /* Puts the column on screen or takes it away, by what the operator wants and what fits. Safe to call at any time. */
  function syncSide() {
    const r = root(), m = main();
    if (!r || !m) return;
    const lv = live(), can = !!(lv && typeof lv.setSide === 'function');
    const width = covering() && B.sideWant && can ? sideRoom() : 0;
    let on = width > 0;
    if (on !== B.sideOn) {
      if (on) {
        r.style.setProperty('--sg-bcs-side', width + 'px');
        r.dataset.sgStudioSide = 'open';
        m.inert = !!B.mainInert;
        let ok = false;
        try { ok = lv.setSide(true) === true; } catch (e) { console.error('[Signing] bcstudio: Sign’s panels could not be arranged', e); }
        if (!ok) { on = false; r.dataset.sgStudioSide = 'closed'; r.style.removeProperty('--sg-bcs-side'); m.inert = true; }
        else if (!B.sideSeen) { B.sideSeen = true; if (Studio.has('library.show')) { try { Studio.run('library.show', { tab: 'signatories' }); } catch (e) { /* the Library keeps its tab */ } } }
      } else {
        if (covering()) { r.dataset.sgStudioSide = 'closed'; m.inert = true; } else delete r.dataset.sgStudioSide;
        r.style.removeProperty('--sg-bcs-side');
        if (can) { try { lv.setSide(false); } catch (e) { console.error('[Signing] bcstudio: the Show arrangement could not be put back', e); } }
      }
      B.sideOn = on;
      refreshLive();
    } else if (on && r.style.getPropertyValue('--sg-bcs-side') !== width + 'px') r.style.setProperty('--sg-bcs-side', width + 'px');
    B.sideWhy = !covering() || !B.sideWant || on ? '' : (can ? TEXT.narrow : TEXT.noPanels);
    paintSideButton();
  }
  function paintSideButton() {
    if (!B.sideBtn) return;
    B.sideBtn.hidden = true;           // sign-polish-2026-11-30 (E1): View › Sign panels beside the Studio (Alt+4)
    B.sideBtn.setPressed(B.sideOn);
    B.sideBtn.setDisabled(B.sideWhy || null);
    B.sideBtn.title = B.sideWhy || TEXT.side + ' (Alt+4)';
    if (B.split) B.split.setAttribute('aria-valuenow', String(B.sideOn ? sideRoom() : 0));
  }
  function setSideWant(want, user) {
    B.sideWant = !!want;
    if (user) {
      U.store.set(SIDE_KEY_DESK, B.sideWant ? 'open' : 'closed');
      Studio.announce(B.sideWant ? 'Sign panels shown beside the Studio.' : 'Sign panels hidden. The Studio has the whole width.');
    }
    syncSide();
    place();
    if (user && B.sideWant && !B.sideOn && B.sideWhy) ctx.toast(B.sideWhy, { kind: 'warn' });
  }
  function setSideWidth(w, keep) {
    B.sideW = Math.max(SIDE.min, Math.min(SIDE.max, Math.round(w)));
    if (keep) U.store.set(SIDE_W_KEY, B.sideW);
    syncSide();
    queuePlace();
  }
  function buildSplit() {
    if (B.split) return;
    B.split = ui.el('div', 'sg-bcs-split', { role: 'separator', tabindex: '0', 'aria-orientation': 'vertical', 'aria-label': 'Width of Sign’s panels',
      'aria-valuemin': String(SIDE.min), 'aria-valuemax': String(SIDE.max), title: 'Drag to make Sign’s panels wider or narrower (arrow keys also work)' });
    B.split.addEventListener('pointerdown', e => {
      if (e.button !== 0 || !B.sideOn) return;
      e.preventDefault();
      B.drag = { x: e.clientX, w: sideRoom() };
      try { B.split.setPointerCapture(e.pointerId); } catch (err) { /* the drag still follows inside Sign's page */ }
      B.split.dataset.dragging = 'true';
    });
    B.split.addEventListener('pointermove', e => { if (B.drag) setSideWidth(B.drag.w - (e.clientX - B.drag.x), false); });
    const end = e => {
      if (!B.drag) return;
      B.drag = null;
      delete B.split.dataset.dragging;
      try { B.split.releasePointerCapture(e.pointerId); } catch (err) { /* already released */ }
      setSideWidth(sideRoom() || B.sideW, true);
    };
    B.split.addEventListener('pointerup', end);
    B.split.addEventListener('pointercancel', end);
    B.split.addEventListener('keydown', e => {
      if (!B.sideOn || e.altKey || e.ctrlKey || e.metaKey) return;
      const now = sideRoom();
      const to = e.key === 'ArrowLeft' ? now + SIDE.step : e.key === 'ArrowRight' ? now - SIDE.step : e.key === 'Home' ? SIDE.max : e.key === 'End' ? SIDE.min : null;
      if (to == null) return;
      e.preventDefault();
      setSideWidth(to, true);
    });
    root().append(B.split);
  }

  /* ================================================================ the panel area and what covers it */
  function buildHole() {
    if (B.hole) return;
    const back = ui.button({ label: 'Sign scenes', small: true, title: 'Back to Sign’s own Show panels', onClick: () => choose('sign', true) });
    const open = ui.button({ label: 'Open again', small: true, title: 'Open Sign’s Studio again', onClick: () => { try { if (SS.ownStudio) SS.ownStudio.release(); } catch (e) { /* opened afresh below */ } start(); } });
    B.noteText = ui.el('p', 'sg-bcs-note-text', { text: TEXT.starting });
    B.note = ui.el('div', 'sg-bcs-note', { role: 'status' }, [B.noteText, ui.el('div', 'sg-bcs-note-keys', null, [back, open])]);
    // sign-polish-2026-11-30 (D): while no project is open, the Studio's place says how to start. It said "Opening
    // Sign's Studio…" and waited for a project that nothing on screen offered to make.
    const go = (command, args) => { try { if (Studio.has(command)) Studio.run(command, args); } catch (e) { /* Sign says why */ } };
    const tile = (main, title, detail, run) => {
      const b = ui.el('button', 'sg-bcs-start-tile' + (main ? ' is-main' : ''), { type: 'button' }, [ui.el('b', '', { text: title }), ui.el('span', '', { text: detail })]);
      b.addEventListener('click', run);
      return b;
    };
    B.start = ui.el('div', 'sg-bcs-start', { role: 'region', 'aria-label': 'Start a signing' }, [
      ui.el('h2', '', { text: 'Start a signing' }),
      ui.el('p', '', { text: 'Choose where the first page comes from. Signatories, scenes and screens come next.' }),
      ui.el('div', 'sg-bcs-start-tiles', null, [
        tile(true, 'From a template', 'Your templates and SHOWAVE designs, each page its own size.', () => go('project.new', { start: 'gallery' })),
        tile(false, 'Blank page', 'Choose the paper and design it yourself.', () => go('project.new', { start: 'blank' })),
        tile(false, 'Your artwork or PDF', 'An image, a PDF or a PowerPoint becomes the page.', () => go('project.new', { start: 'artwork' }))
      ]),
      ui.el('div', 'sg-bcs-start-foot', null, [ui.el('span', '', { text: 'Made one already?' }),
        ui.button({ label: 'Open a signing…', small: true, title: 'Open a signing project (Ctrl+O)', onClick: () => go('project.open') })])
    ]);
    B.start.style.display = 'none';
    B.hole = ui.el('div', 'sg-bcs-hole', { 'data-state': 'off', 'aria-label': 'SHOWAVE Sign Studio' }, [B.note, B.start]);
    root().append(B.hole);
    buildSplit();
  }
  function say(state, text) {
    B.state = state;
    if (!B.hole) return;
    B.hole.dataset.state = state;
    if (text != null) B.noteText.textContent = text;
    paintStart();
  }
  /* No project open: Start a signing in place of the note (sign-polish-2026-11-30, D). style.display, because the
     note's own display rule would beat [hidden]. */
  function paintStart() {
    if (!B.start || !B.note) return;
    const none = !(ctx && ctx.project);
    B.start.style.display = none ? '' : 'none';
    B.note.style.display = none ? 'none' : '';
  }
  /* Where the Studio goes: Sign's panel area, less the column of Sign's panels when that is on screen. */
  function studioRect() {
    const m = main(), r = root();
    if (!m || !r) return null;
    const a = m.getBoundingClientRect(), b = r.getBoundingClientRect();
    const right = B.sideOn ? Math.max(b.left, a.left - SIDE.gap) : a.right;
    return { left: b.left, top: a.top, right, bottom: a.bottom, width: right - b.left, height: a.height };
  }
  /* The room Sign needs over that place right now: 'all', or rectangles inside it that do not overlap. */
  function cuts(a) {
    if (document.querySelector(MODALS)) return 'all';
    let list = [], pads = [];                             // sign-polish-2026-11-30 (F): the pad's panel apart
    document.querySelectorAll(POPUPS).forEach(n => {
      const r = n.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) return;
      const g = n.classList && n.classList.contains('sg-showpad') ? 0 : PAD;
      const x0 = Math.max(a.left, r.left - g), y0 = Math.max(a.top, r.top - g), x1 = Math.min(a.right, r.right + g), y1 = Math.min(a.bottom, r.bottom + g);
      if (x1 > x0 && y1 > y0) (g ? list : pads).push([x0, y0, x1, y1]);
    });
    const over = (p, q) => p[0] < q[2] && q[0] < p[2] && p[1] < q[3] && q[1] < p[3];
    const minus = (q, p) => {
      if (!over(q, p)) return [q];
      const out = [], t = Math.max(q[1], p[1]), b = Math.min(q[3], p[3]);
      if (q[1] < p[1]) out.push([q[0], q[1], q[2], p[1]]);
      if (q[3] > p[3]) out.push([q[0], p[3], q[2], q[3]]);
      if (q[0] < p[0]) out.push([q[0], t, p[0], b]);
      if (q[2] > p[2]) out.push([p[2], t, q[2], b]);
      return out;
    };
    pads.forEach(p => { list = list.reduce((all, q) => all.concat(minus(q, p)), []); });
    // Two rectangles that touch become the one that holds both, until none touch (an open menu and its submenu).
    for (let merged = true; merged;) {
      merged = false;
      for (let i = 0; i < list.length && !merged; i++) for (let j = i + 1; j < list.length; j++) {
        const p = list[i], q = list[j];
        if (p[0] <= q[2] && q[0] <= p[2] && p[1] <= q[3] && q[1] <= p[3]) {
          const u = [Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[2], q[2]), Math.max(p[3], q[3])];
          if (pads.some(z => over(u, z))) continue;        // sign-polish-2026-11-30 (F): never a box over the pad's panel
          list[i] = u;
          list.splice(j, 1); merged = true; break;
        }
      }
    }
    return pads.concat(list).map(r => [Math.round(r[0] - a.left), Math.round(r[1] - a.top), Math.round(r[2] - r[0]), Math.round(r[3] - r[1])]);
  }
  function box() {
    const r = studioRect();
    return r ? { left: r.left, top: r.top, width: r.width, height: r.height, viewport: [window.innerWidth, window.innerHeight], cut: cuts(r) } : null;
  }
  function placeHole(b) {
    if (!B.hole || !b) return;
    const s = B.hole.style;
    s.left = b.left + 'px'; s.top = b.top + 'px'; s.width = b.width + 'px'; s.height = b.height + 'px';
    if (B.split) { const t = B.split.style; t.left = (b.left + b.width) + 'px'; t.top = b.top + 'px'; t.width = SIDE.gap + 'px'; t.height = b.height + 'px'; }
  }
  /* Tell the window where the Studio goes and what room to leave. Safe to call at any time; does nothing unless the
     Studio view is up. */
  function place() {
    placePadHosts();                                     // sign-polish-2026-11-30 (F)
    const b = box();
    placeHole(b);
    if (B.state !== 'shown' && B.state !== 'blocked') return;
    const h = hostOf();
    if (!h || !b) return;
    let r = null;
    try { r = h.inset(OWNER, GUEST, b); } catch (e) { r = { ok: false, reason: 'unknown' }; }
    if (r && r.ok) { B.cutKey = JSON.stringify(b.cut); if (B.state !== 'shown') say('shown'); inSign(true); return; }
    const why = r && r.reason;
    if (why === 'hidden') return;                              // Sign is not in front: the window shows nothing of it
    if (why === 'loading') { start(); return; }
    say('blocked', why === 'detached' ? TEXT.detached : why === 'small' ? TEXT.small : TEXT.old);
  }
  function queuePlace() {
    if (B.raf) return;
    B.raf = requestAnimationFrame(() => { B.raf = 0; if (covering()) syncSide(); place(); placePadHosts(); });
  }
  /* While something of Sign's is open over the panel area its rectangle is followed frame by frame (a submenu opens,
     a message leaves); with nothing open there is no loop at all. */
  function syncRoom() {
    if (B.state !== 'shown') return;
    const r = studioRect();
    if (!r) return;
    const key = JSON.stringify(cuts(r));
    if (key !== B.cutKey) place();
    const open = !!document.querySelector(POPUPS + ', ' + MODALS);
    if (open && !B.watch) B.watch = requestAnimationFrame(() => { B.watch = 0; syncRoom(); });
  }
  const laterRoom = () => setTimeout(syncRoom, 0);
  function onBodyChange() {
    // Messages are added inside one container that appears with the first message: follow it once it exists.
    if (!B.toastWatch) {
      const t = document.querySelector('.sg-toasts');
      if (t) { B.toastWatch = new MutationObserver(syncRoom); B.toastWatch.observe(t, { childList: true }); }
    }
    syncRoom();
  }
  /* A click in the Studio is a click outside Sign's open menu: close it the way a click elsewhere in Sign does. */
  function onBlur() {
    if (!covering() || !document.querySelector('.sg-menu')) return;
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    laterRoom();
  }

  /* ================================================================ the pad beside the show (sign-polish-2026-11-30, F)
     The user's review (finding 14): the operator's Sign here covered the whole Sign window while someone signed: no
     Programme, no people. While Sign's Studio covers Show, the pad opens in a panel over the left part of the desk
     (Scenes, Preview and the T-fader), up to Programme's left edge, so Programme and the right column stay in sight. The
     panel is above the Studio (1000) and below Sign's dialogs, menus and messages; the Studio leaves its rectangle free.
     padHost() -> a new panel for one pad, or null when the pad should cover the page (no Studio); padHost(false, el)
     takes that panel away. Without the Studio (Design, Sign scenes) a panel left open covers the page, as the pad did. */
  function padHost(open, el) {
    if (open === false) { if (el) { el.remove(); B.padHosts.delete(el); } laterRoom(); return null; }
    if (!covering() || B.state !== 'shown' || !root()) return null;
    const h = ui.el('div', 'sg-showpad', { role: 'region', 'aria-label': 'Signing pad, beside the show' });
    h.style.cssText = 'position:fixed;z-index:1050;overflow:hidden;left:0;top:0;width:0;height:0;';
    root().append(h);
    B.padHosts.add(h);
    placePadHosts();
    laterRoom();
    return h;
  }
  function placePadHosts() {
    B.padHosts.forEach(h => { if (!h.isConnected) B.padHosts.delete(h); });
    if (!B.padHosts.size) return;
    const r = studioRect(), whole = root() ? root().getBoundingClientRect() : null;
    let box = null;
    if (covering() && r && B.state === 'shown') {
      let right = r.left + Math.round(r.width * 0.5);
      try {
        const w = B.inWin, e = w && w.document.querySelector('.ol-area[data-area-type="programme"][data-area-state="docked"]');
        if (e) { const p = e.getBoundingClientRect(); if (p.width > 40) right = r.left + p.left - 2; }
      } catch (e) { /* half the Studio */ }
      right = Math.max(r.left + 420, Math.min(right, r.left + r.width - 300));
      box = { left: r.left, top: r.top, width: right - r.left, height: r.height };
    } else if (whole) box = { left: whole.left, top: whole.top, width: whole.width, height: whole.height };
    if (!box) return;
    const key = [box.left, box.top, Math.round(box.width), Math.round(box.height)].join(',');
    B.padHosts.forEach(h => { if (h.dataset.box === key) return; h.dataset.box = key; const s = h.style; s.left = box.left + 'px'; s.top = box.top + 'px'; s.width = Math.round(box.width) + 'px'; s.height = Math.round(box.height) + 'px'; });
  }

  /* ================================================================ on and off */
  function start() {
    const h = hostOf(), token = ++B.token;
    say('starting', TEXT.starting);
    Promise.resolve().then(() => h.preload(GUEST)).then(() => {
      if (token !== B.token || !covering()) return;
      say('shown');
      place();
      syncRoom();
    }).catch(error => {
      if (token !== B.token) return;
      say('blocked', (error && error.message) || TEXT.failed);
    });
  }
  function cover() {
    const r = root(), m = main();
    if (!r || !m || covering()) return;
    buildHole();
    r.dataset.sgStudio = GUEST;
    r.dataset.sgStudioSide = 'closed';
    B.mainInert = m.inert; m.inert = true;
    B.sideOn = false;
    syncSide();              // the column of Sign's panels, when wanted and it fits
    refreshLive();           // what is covered stops painting
    placeHole(box());
    start();
    // The open project is run from the Studio from now on: Sign's composer lists its scenes in Broadcast.
    if (!B.engaged) { B.engaged = true; ctx.emit('studioview', 'broadcast'); }
  }
  /* Broadcast stops being the switcher: Sign scenes chosen, or another project or channel opened outside Show. */
  function disengage() {
    if (!B.engaged || covering()) return;
    B.engaged = false;
    ctx.emit('studioview', 'sign');
  }
  function uncover() {
    const r = root(), m = main();
    B.token++;
    const h = hostOf();
    if (h && typeof h.inset === 'function') { try { h.inset(OWNER, GUEST, null); } catch (e) { /* the window already let it go */ } }
    inSign(false);              // Broadcast has its streaming parts and its Production panel again
    say('off');
    B.cutKey = '';
    if (!r || !covering()) return;
    delete r.dataset.sgStudio;
    syncSide();              // not covering: the column goes and the Show arrangement comes back
    delete r.dataset.sgStudioSide;
    if (m) m.inert = !!B.mainInert;
    refreshLive();
    placePadHosts();      // sign-polish-2026-11-30 (F): a pad left open covers the page without the Studio
  }
  /* The one place that decides what is on screen: the Studio covers the panels while it is the chosen view, the Show
     layout is up and Sign is the workspace in front. */
  function apply() {
    const show = layout() === 'show';
    if (B.group) { B.group.hidden = !show; if (B.sep) B.sep.hidden = !show; }
    if (B.seg) B.seg.setValue(B.want ? 'broadcast' : 'sign');
    // With Sign's own Studio, Show is the Studio and the switch goes (the user, 2026-11-22, of "Sign scenes | Broadcast
    // Studio": "do we still need it here in our showave sign" -> "Yes, remove it"). It shows only while Sign scenes is in
    // front (the Studio could not open, or Sign is outside SHOWAVE), as the way back.
    if (B.seg) B.seg.style.display = SS.ownStudio && B.want && !unavailable() ? 'none' : '';
    if (B.want && show && !unavailable()) {
      if (!covering()) cover();
      else if (Studio.active !== false && B.state !== 'starting') { if (B.state === 'off') start(); else place(); }
    } else if (covering()) uncover();
    paintSideButton();
  }
  function choose(view, user) {
    const want = view === 'broadcast';
    if (want) {
      const why = unavailable();
      if (why) { if (user) ctx.toast(why, { kind: 'warn' }); B.want = false; apply(); return; }
    }
    B.want = want;
    if (user) {
      U.store.set(VIEW_KEY, want ? 'broadcast' : 'sign');
      Studio.announce(want ? 'Studio: Sign’s own Studio, in Show.' : 'Sign scenes: Sign’s own Show panels.');
    }
    if (want && layout() !== 'show') { const lv = live(); if (lv && typeof lv.setLayout === 'function') lv.setLayout('show'); }
    apply();
    if (!want) disengage();
  }

  /* ================================================================ module */
  function buildSwitch() {
    // sign-polish-2026-11-30 (E1): in the one Sign bar after Design | Show, when the bar has that place.
    const bar = (root() && root().querySelector('#menubar > .sg-bar-mode')) || (root() && root().querySelector('.sg-toolbar'));
    if (!bar || bar.querySelector('.sg-bcs-view')) return;
    const why = unavailable();
    B.seg = ui.seg({ className: 'sg-bcs-view-seg', ariaLabel: 'Show view', value: 'sign', options: [
      { value: 'sign', icon: 'signing', label: 'Sign scenes', title: 'Sign scenes: Sign’s own Show panels (Alt+3 switches)' },
      { value: 'broadcast', icon: 'screen', label: 'Studio', disabled: why || false,
        title: why || 'Studio: Sign’s own Studio, with every Broadcast tool: sources, effects, transitions, the T-fader, sound and outputs; no streaming (Alt+3 switches)' }
    ], onChange: v => choose(v, true) });
    B.sideBtn = ui.button({ icon: 'layers', label: 'Sign panels', toolbar: true, pressed: false, className: 'sg-bcs-side-btn', title: TEXT.side + ' (Alt+4)',
      onClick: () => setSideWant(!B.sideOn, true) });
    B.sideBtn.hidden = true;
    B.group = ui.el('div', 'sg-tb-group sg-bcs-view', { role: 'group', 'aria-label': 'Show view' }, [B.seg, B.sideBtn]);
    B.sep = ui.el('span', 'sg-tb-sep sg-bcs-sep', { role: 'separator', 'aria-orientation': 'vertical' });
    const mode = bar.querySelector('.sg-lv-mode-sep') || bar.querySelector('.sg-lv-mode');
    if (mode) mode.after(B.group, B.sep); else bar.prepend(B.group, B.sep);
  }
  function onKey(e) {
    if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.repeat && !e.defaultPrevented && (e.code === 'Digit3' || e.code === 'Digit4')) {
      const t = e.target;
      if (!(t && t.nodeType === 1 && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) && !document.querySelector('.sg-menu, ' + MODALS)) {
        if (e.code === 'Digit3') { e.preventDefault(); choose(!SS.ownStudio && B.want && layout() === 'show' ? 'sign' : 'broadcast', true); return; }
        if (covering()) { e.preventDefault(); setSideWant(!B.sideOn, true); return; }
      }
    }
    laterRoom();
  }
  function onInsetEnded() { inSign(false); if (covering() && B.state === 'shown' && Studio.active !== false) queuePlace(); }
  function onPageHide() { inSign(false); homeRowsOff(); }

  /* sign-polish-2026-11-30 (D): Sign's own starts on SHOWAVE's Home card while it welcomes Sign, as the Stage has
     its templates there. The card belongs to the SHOWAVE window (openlive-start-splash.js, which the web app always
     serves as installed), so Sign adds its rows to it when the card is for Sign and takes them away for other apps. */
  function homeRows() {
    let top = null, d = null;
    try { top = window.top; d = top && top.document; } catch (e) { return; }
    const panel = d && d.getElementById('showave-start-panel'), enter = d && d.getElementById('showave-start-enter');
    if (!panel || !enter) return;
    const mine = [...d.querySelectorAll('[data-sg-home]')];
    if (panel.dataset.welcomeTool !== 'signing') { mine.forEach(b => b.remove()); return; }
    if (mine.length) return;
    const row = (label, title, svgFrom, command) => {
      const b = d.createElement('button');
      b.type = 'button'; b.title = title; b.dataset.sgHome = command;
      const svg = d.getElementById(svgFrom) && d.getElementById(svgFrom).querySelector('svg');
      if (svg) b.append(svg.cloneNode(true));
      const s = d.createElement('span'); s.textContent = label; b.append(s);
      b.addEventListener('click', () => {
        try { top.OpenLiveStartSplash && top.OpenLiveStartSplash.hideSplash(); } catch (e) { /* the card stays */ }
        setTimeout(() => { try { if (Studio.has(command)) Studio.run(command); } catch (e) { /* Sign says why */ } }, 0);
      });
      return b;
    };
    enter.after(
      row('New signing…', 'Start a new signing: a template, a blank page or your artwork', 'showave-start-new', 'project.new'),
      row('Templates…', 'Your templates and SHOWAVE designs (Ctrl+Shift+G)', 'showave-start-stage-templates', 'gallery.open'),
      row('Open signing…', 'Open a signing project (Ctrl+O)', 'showave-start-open', 'project.open'));
  }
  function homeRowsOff() {
    try {
      window.top.removeEventListener('showave:welcome-tool', homeRows);
      window.top.document.querySelectorAll('[data-sg-home]').forEach(b => b.remove());
    } catch (e) { /* the window is going */ }
  }
  function mount(c) {
    ctx = c; ui = c.ui;
    buildSwitch();
    // Sign's own Studio, always (sign-own-studio-2026-11-22); without one, Broadcast Studio unless Sign scenes was chosen in
    // this SHOWAVE session.
    B.want = (SS.ownStudio ? true : U.store.get(VIEW_KEY, 'broadcast') !== 'sign') && !unavailable();
    B.sideWant = U.store.get(SIDE_KEY_DESK, 'closed') === 'open';     // (E2) closed unless the operator opened it
    const w = +U.store.get(SIDE_W_KEY, SIDE.start);
    B.sideW = w >= SIDE.min && w <= SIDE.max ? w : SIDE.start;
    const r = root(), m = main();
    if (r && typeof MutationObserver === 'function') {
      B.rootWatch = new MutationObserver(apply);
      B.rootWatch.observe(r, { attributes: true, attributeFilter: ['data-sg-layout'] });
      B.bodyWatch = new MutationObserver(onBodyChange);
      B.bodyWatch.observe(document.body, { childList: true });
      B.bodyWatch.observe(r, { childList: true });
    }
    if (m && typeof ResizeObserver === 'function') { B.ro = new ResizeObserver(queuePlace); B.ro.observe(m); }
    window.addEventListener('resize', queuePlace);
    window.addEventListener('blur', onBlur);
    window.addEventListener('showave:workspace-inset-ended', onInsetEnded);
    window.addEventListener('pagehide', onPageHide);
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('keyup', laterRoom, true);
    document.addEventListener('click', laterRoom, true);
    c.on('resize', queuePlace);
    c.on('project', disengage);
    c.on('channel', disengage);
    c.on('project', () => paintStart());
    try { window.top.addEventListener('showave:welcome-tool', homeRows); } catch (e) { /* Sign alone */ }
    homeRows();
    c.on('signpad', syncRoom);
    // sign-polish-2026-11-30 (E2): View › Sign panels beside the Studio; the desk's two panels follow the record.
    c.command('show.signPanels', { needsProject: false, label: 'Sign panels beside the Studio', run: () => setSideWant(!B.sideOn, true), checked: () => !!B.sideOn,
      enabled: () => covering() ? true : 'Sign panels open beside the Studio, in Show.' });
    ['state', 'presence', 'status', 'project', 'channel', 'onair'].forEach(n => c.on(n, deskPaintSoon));
    apply();                 // in Show at start: the Studio covers and Broadcast becomes the switcher (cover)
  }
  function visibility(active) {
    if (!covering() || !active) return;
    syncSide();
    if (B.state === 'shown' || B.state === 'blocked') { place(); syncRoom(); } else if (B.state === 'off') start();
  }
  function dispose() {
    if (covering()) uncover();
    [B.rootWatch, B.bodyWatch, B.toastWatch, B.ro].forEach(o => { if (o) o.disconnect(); });
    if (B.raf) cancelAnimationFrame(B.raf);
    if (B.watch) cancelAnimationFrame(B.watch);
    if (B.deskRaf) clearTimeout(B.deskRaf);
    if (B.deskTick) clearInterval(B.deskTick);
    B.deskRaf = B.deskTick = 0;
    window.removeEventListener('resize', queuePlace);
    window.removeEventListener('blur', onBlur);
    window.removeEventListener('showave:workspace-inset-ended', onInsetEnded);
    window.removeEventListener('pagehide', onPageHide);
    homeRowsOff();
    inSign(false);
    document.removeEventListener('keydown', onKey, true);
    document.removeEventListener('keyup', laterRoom, true);
    document.removeEventListener('click', laterRoom, true);
    [B.group, B.sep, B.hole, B.split].forEach(n => { if (n) n.remove(); });
    B.group = B.sep = B.hole = B.split = B.seg = B.sideBtn = null;
  }

  Studio.register('bcstudio', {
    mount, visibility, dispose,
    update() { /* nothing in the project record decides this view */ },
    select() { /* no selection of its own */ },
    /* Other modules may ask or switch: Studio.module('bcstudio').view() -> 'broadcast' while the open project is run
       from the Studio (Broadcast is its switcher), else 'sign'; .chosen() -> the view chosen in the switch;
       .setView(view); .setSide(true | false) for the column of Sign's panels. */
    view: () => (B.want && B.engaged ? 'broadcast' : 'sign'),
    chosen: () => (B.want ? 'broadcast' : 'sign'),
    setView: v => choose(v === 'broadcast' ? 'broadcast' : 'sign', true),
    setSide: v => setSideWant(!!v, true),
    setSideWidth: w => setSideWidth(+w || SIDE.start, true),
    padHost: (open, el) => padHost(open, el),          // sign-polish-2026-11-30 (F): the operator's pad beside the show
    state: () => ({ view: B.want ? 'broadcast' : 'sign', engaged: B.engaged, state: B.state, room: B.cutKey, unavailable: unavailable(),
      side: B.sideOn ? 'open' : 'closed', sideWant: B.sideWant, sideWidth: B.sideOn ? sideRoom() : 0, sideWhy: B.sideWhy,
      desk: !!(B.deskWin && B.deskWin === B.inWin), deskPanels: B.deskPanels.size, picked: !!B.deskPicked })
  });
})();
