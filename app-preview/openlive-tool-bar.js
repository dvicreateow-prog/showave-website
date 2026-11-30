/* One top bar for every hosted tool (2026-11-02).
 * When a hosted tool is the active tab, its own menu bar slides under SHOWAVE's
 * top bar: the tool's menus (File, Edit, View…) take the place of Show's menus,
 * the workspace tabs follow them, and the tool's document title sits before
 * Tools. The tool's old SHOWAVE logo row disappears, so only the SHOWAVE icon
 * remains at the top left. The menus are the tool's real elements, so their
 * dropdowns, shortcuts and focus order are unchanged.
 * Every hosted page also drops its old logo lockup, its "back to SHOWAVE" link
 * and its duplicate light/dark toggle (the top bar keeps one). Preferences, a
 * small form, sits in a Home-sized card in the middle of its tab. Show Grid,
 * undocked windows and tools without a menu bar keep their normal layout.
 * Nothing here reloads a tool or touches Show, Clip, Layer or output state. */
(function installToolBar(global) {
  'use strict';
  if (global.OpenLiveToolBar || global.parent !== global || !global.document) return;
  const doc = global.document;
  // Tools whose menu bar moves up, by route id: the bar element and the menus it carries up.
  const LIFT = Object.freeze({
    timeline: { bar: '#menubar', menus: '#menus' },
    chaser: { bar: '#menubar', menus: '#menus' },
    forge: { bar: '#menubar', menus: '#menubarMenus' },
    map: { bar: '#menubar', menus: '#menus' },
    encode: { bar: '#menubar', menus: '#menubarMenus' },
    shortcuts: { bar: '.win-title', menus: '#mShortcuts,#modeChip' }
  });
  const BAR = 28;
  let slot = null, hostObserver = null, applying = false, liftedId = '';

  const parentStyle = doc.createElement('style');
  parentStyle.id = 'showave-tool-bar-style';
  parentStyle.textContent = `
html[data-showave-tool-bar]:root body #menubar#menubar{ background:transparent !important; background-image:none !important;
  box-shadow:none !important; border-bottom-color:transparent !important; pointer-events:none; }
html[data-showave-tool-bar] #menubar > *:not(#showave-tool-slot){ pointer-events:auto; }
html[data-showave-tool-bar] #menubar::before{ content:''; position:absolute; z-index:0; left:0; top:0; bottom:0;
  width:var(--showave-rail-width,28px); background:var(--showave-tool-bar-bg,#151515); pointer-events:none; }
html[data-showave-tool-bar] #menubar > #menus{ display:none !important; }
html[data-showave-tool-bar] #showave-workspace-tabs{ pointer-events:none; }
html[data-showave-tool-bar] #showave-workspace-tabs > *{ pointer-events:auto; }
#showave-tool-slot{ flex:0 0 var(--showave-tool-slot,0px); height:${BAR}px; pointer-events:none; }
html:not([data-showave-tool-bar]) #showave-tool-slot{ display:none; }
html[data-showave-tool-bar][data-showave-tool-file="host"] #showave-recents-file{ transform:translateX(calc(-1 * var(--showave-file-shift,0px))); }`;

  // Injected into every hosted tool. The lift rules apply only while the parent
  // marks that document as the lifted one; repeating the selector raises
  // specificity above each page's own bar rules (and the host's .win-title rule).
  const childStyle = lift => `
html[data-showave-hosted] :is([data-showave-brand],.showave-brand-lockup,.showave-about-lockup,.showave-brand-kicker):not(#showaveHomeButton),
html[data-showave-hosted] :is(.appearance-mode-divider,.appearance-mode-toggle),
html[data-showave-hosted] :is(a.plainlink[href="index.html"],a.plainlink[href="advanced-output.html"],a.plainlink[href="presets.html"]),
html[data-showave-hosted] body.showave-grid #menubar :is(.brand,.grid-product-title){ display:none !important; }
html[data-showave-hosted] body.showave-grid .grid-section-nav{ margin-left:0; border-left:0; }
html[data-showave-hosted="preferences"]:not([data-showave-detached]) body.showave-settings-window{
  display:grid !important; place-items:center; height:100vh; margin:0; overflow:auto;
  background:color-mix(in srgb,var(--showave-card-bg,#181818) 55%,#000) !important; }
html[data-showave-hosted="preferences"]:not([data-showave-detached]) body.showave-settings-window > .win-root{
  box-sizing:border-box; width:min(var(--showave-card-width,500px),calc(100vw - 24px)) !important;
  height:min(var(--showave-card-height,601px),calc(100vh - 24px)) !important;
  border:1px solid var(--showave-card-edge,#111); border-radius:2px; overflow:hidden;
  box-shadow:var(--showave-card-shadow,0 0 0 1px rgba(0,0,0,.5),0 30px 70px -20px rgba(0,0,0,.85),0 12px 28px -14px rgba(0,0,0,.7)); }
${lift ? `html[data-showave-hosted-bar="lift"]:root body ${lift.bar}${lift.bar}{
  display:flex !important; box-sizing:border-box !important; height:${BAR}px !important; min-height:${BAR}px !important; flex:0 0 ${BAR}px !important; margin-bottom:var(--showave-host-bar-extra,0px) !important;
  padding:0 var(--showave-host-bar-right,220px) 0 var(--showave-host-bar-left,37px) !important; gap:4px !important;
  align-items:center !important; background:var(--showave-host-bar-bg,#151515) !important; background-image:none !important;
  border-bottom:1px solid var(--showave-host-bar-line,#030405) !important; box-shadow:none !important; }
html[data-showave-hosted-bar="lift"] ${lift.bar}::before{ display:none !important; }
html[data-showave-hosted-bar="lift"] ${lift.bar} :is(${lift.menus}){ margin:0 !important; }
html[data-showave-hosted-bar="lift"] ${lift.bar} :is(#menus,#menubarMenus){ padding:0 !important; flex-shrink:0 !important; }
html[data-showave-hosted-bar="lift"] ${lift.bar} :is(#menus,#menubarMenus) > *{ flex-shrink:0 !important; }
html[data-showave-hosted-bar="lift"][data-showave-hosted-bar-compact] ${lift.bar} .mb-right{ visibility:hidden; }` : ''}`;

  const host = () => doc.getElementById('showave-workspace-host');
  const frameOf = id => doc.querySelector(`#showave-workspace-host iframe[data-showave-workspace-frame="${CSS.escape(id)}"]`);
  const frameDoc = frame => { try { return frame && frame.contentDocument; } catch (_) { return null; } };

  // Old logo, back link and duplicate toggle go in every hosted document, lifted or not.
  function prepare(frame) {
    const child = frameDoc(frame);
    if (!child || !child.documentElement) return null;
    const id = frame.dataset.showaveWorkspaceFrame, root = child.documentElement;
    root.setAttribute('data-showave-hosted', id || 'tool');
    // An undocked tool is a window of its own: no card, no lifted bar.
    if (frame.hasAttribute('data-detached-owner')) root.setAttribute('data-showave-detached', '');
    else root.removeAttribute('data-showave-detached');
    if (!child.getElementById('showave-tool-bar-child-style')) {
      const style = child.createElement('style');
      style.id = 'showave-tool-bar-child-style';
      style.textContent = childStyle(LIFT[id] || null);
      (child.head || child.documentElement).appendChild(style);
    }
    return child;
  }

  function release(frame) {
    const child = frameDoc(frame);
    if (!child) return;
    const root = child.documentElement;
    root.removeAttribute('data-showave-hosted-bar');
    root.removeAttribute('data-showave-hosted-bar-compact');
  }

  function unlift() {
    doc.documentElement.removeAttribute('data-showave-tool-bar');
    doc.documentElement.removeAttribute('data-showave-tool-file');
    if (liftedId) release(frameOf(liftedId));
    liftedId = '';
    const box = host(), bar = doc.getElementById('menubar');
    if (box && bar && box.style.top === '0px') box.style.top = Math.max(0, bar.getBoundingClientRect().bottom) + 'px';
  }

  // The width the tool's menus need in the top bar: from the first to the last of them.
  function menusWidth(toolBar, lift) {
    const items = [...toolBar.querySelectorAll(lift.menus)].filter(el => el.getClientRects().length);
    if (!items.length) return 0;
    const rects = items.map(el => el.getBoundingClientRect());
    return Math.ceil(Math.max(...rects.map(r => r.right)) - Math.min(...rects.map(r => r.left)));
  }

  function apply() {
    if (applying) return;
    applying = true;
    try {
      const bar = doc.getElementById('menubar'), home = doc.getElementById('showaveHomeButton'), box = host();
      if (!bar || !home || !box) return;
      if (!slot) { slot = doc.createElement('div'); slot.id = 'showave-tool-slot'; slot.setAttribute('aria-hidden', 'true'); home.after(slot); }
      doc.querySelectorAll('#showave-workspace-host iframe[data-showave-workspace-frame]').forEach(prepare);
      const id = doc.body.dataset.showaveWorkspace || 'show', lift = LIFT[id], frame = lift && frameOf(id);
      const child = frame && !frame.hidden && !frame.hasAttribute('data-detached-owner') ? prepare(frame) : null;
      const toolBar = child && child.querySelector(lift.bar);
      if (!toolBar) { unlift(); return; }
      if (liftedId && liftedId !== id) release(frameOf(liftedId));
      const shell = global.getComputedStyle(bar), left = box.getBoundingClientRect().left;
      const tools = doc.getElementById('showave-workspace-tools-button') || doc.getElementById('showave-panels-button') || bar.querySelector('.mb-right');
      const rightEdge = tools ? tools.getBoundingClientRect().left : global.innerWidth;
      const root = child.documentElement;
      root.setAttribute('data-showave-hosted-bar', 'lift');
      /* A tool with no File menu of its own (data-showave-file="host" on its bar) lets SHOWAVE's File lead the bar:
         File slides to the front of the tool's slot and the tool's menus start after it. */
      const hostFile = toolBar.dataset.showaveFile === 'host' ? doc.getElementById('showave-recents-file') : null;
      const fileWidth = hostFile && hostFile.getClientRects().length ? Math.ceil(hostFile.getBoundingClientRect().width) : 0;
      root.style.setProperty('--showave-host-bar-left', Math.max(0, Math.round(home.getBoundingClientRect().right + 4 - left)) + fileWidth + 'px');
      root.style.setProperty('--showave-host-bar-right', Math.max(0, Math.round(global.innerWidth - rightEdge + 10)) + 'px');
      root.style.setProperty('--showave-host-bar-bg', shell.backgroundColor);
      const secondRow = Math.round(bar.getBoundingClientRect().height) - BAR;
      root.style.setProperty('--showave-host-bar-extra', (secondRow > 8 ? secondRow : 0) + 'px');
      root.style.setProperty('--showave-host-bar-line', shell.borderBottomColor);
      const width = menusWidth(toolBar, lift);
      if (!width) { release(frame); unlift(); return; }
      doc.documentElement.style.setProperty('--showave-tool-bar-bg', shell.backgroundColor);
      doc.documentElement.style.setProperty('--showave-tool-slot', width + 10 + 'px');
      doc.documentElement.setAttribute('data-showave-tool-bar', id);
      if (fileWidth) {
        const top = doc.documentElement, shifted = top.getAttribute('data-showave-tool-file') === 'host' ? parseFloat(top.style.getPropertyValue('--showave-file-shift')) || 0 : 0;
        top.style.setProperty('--showave-file-shift', Math.max(0, Math.round(hostFile.getBoundingClientRect().left + shifted - home.getBoundingClientRect().right - 2)) + 'px');
        top.setAttribute('data-showave-tool-file', 'host');
      } else doc.documentElement.removeAttribute('data-showave-tool-file');
      liftedId = id;
      box.style.top = '0px';
      const settled = tools ? tools.getBoundingClientRect().left : global.innerWidth;
      if (Math.abs(settled - rightEdge) >= 1) root.style.setProperty('--showave-host-bar-right', Math.max(0, Math.round(global.innerWidth - settled + 10)) + 'px');
      // The tool's document title sits after the tabs; hide it when the tabs reach it.
      const meta = toolBar.querySelector('.mb-right'), tabs = doc.getElementById('showave-workspace-tabs');
      const lastTab = tabs && [...tabs.children].filter(el => el.offsetParent).pop();
      root.removeAttribute('data-showave-hosted-bar-compact');
      const tabsBelow = tabs && tabs.getBoundingClientRect().top >= BAR - 2;
      if (meta && (tabsBelow || (lastTab && meta.getBoundingClientRect().left + left < lastTab.getBoundingClientRect().right + 12)))
        root.setAttribute('data-showave-hosted-bar-compact', '');
    } finally { applying = false; }
  }

  function watchHost() {
    const box = host();
    if (!box || hostObserver) return;
    // The host repositions itself below the bar on resize; keep a lifted tool under it.
    hostObserver = new MutationObserver(() => {
      if (doc.documentElement.hasAttribute('data-showave-tool-bar') && box.style.top !== '0px') apply();
    });
    hostObserver.observe(box, { attributes: true, attributeFilter: ['style'] });
    // An undocked tool leaves the bar; a re-docked one may lift again; new tool frames get prepared.
    new MutationObserver(() => global.requestAnimationFrame(apply))
      .observe(box, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-detached-owner', 'hidden'] });
  }

  doc.head.appendChild(parentStyle);
  const schedule = () => global.requestAnimationFrame(() => { watchHost(); apply(); });
  global.addEventListener('showave:workspace-changed', schedule);
  global.addEventListener('showave:workspace-ready', schedule);
  global.addEventListener('showave:workspace-tabs-changed', schedule);
  global.addEventListener('openlive:appearancechange', schedule);
  global.addEventListener('resize', schedule, { passive: true });
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', schedule, { once: true }); else schedule();
  global.OpenLiveToolBar = Object.freeze({ apply, lifted: () => liftedId });
})(window);
