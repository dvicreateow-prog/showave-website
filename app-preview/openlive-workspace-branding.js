/* Independent workspace composition: a stable square logo, flexible text and background. */
(function installWorkspaceLayout(global) {
  'use strict';
  if (global.OpenLiveWorkspaceBrandingLayout) return;
  const doc = global.document, KEY = 'showave-workspace-branding-layout-v1';
  const DATABASE = 'showave-workspace-layout-v1', STORE = 'preferences';
  const DEFAULTS = Object.freeze({ companyName: 'SHOWAVE', tagline: 'Afro Unity Group', backgroundColor: '#111111', textColor: '#ffffff', logoPosition: 'left', fontId: 'league-spartan', fontWeight: 700 });
  const views = new Set();
  let session = null, storageWarning = '', sequence = 0, databasePromise = null, loadPromise = null, channel = null;
  function normalize(value) {
    const item = value && typeof value === 'object' ? value : {};
    const color = (name) => /^#[0-9a-f]{6}$/i.test(item[name]) ? item[name] : DEFAULTS[name];
    return { companyName: typeof item.companyName === 'string' ? item.companyName.trim().slice(0, 100) : DEFAULTS.companyName,
      tagline: typeof item.tagline === 'string' ? item.tagline.trim().slice(0, 140) : DEFAULTS.tagline,
      backgroundColor: color('backgroundColor'), textColor: color('textColor'), logoPosition: item.logoPosition === 'right' ? 'right' : 'left',
      fontId: global.OpenLiveWorkspaceFonts?.validId(item.fontId) ? item.fontId : DEFAULTS.fontId, fontWeight: Number(item.fontWeight) === 400 ? 400 : 700 };
  }
  function legacyLayout() {
    try {
      const text = global.localStorage.getItem(KEY);
      if (!text || text.length > 4096) return null;
      const value = JSON.parse(text);
      return value && typeof value === 'object' && !Array.isArray(value) ? normalize(value) : null;
    } catch (_) { return null; }
  }
  let saved = legacyLayout() || { ...DEFAULTS };
  function database() {
    if (databasePromise) return databasePromise;
    databasePromise = new Promise((resolve, reject) => {
      if (!global.indexedDB) { reject(Error('Workspace layout storage is unavailable.')); return; }
      const request = global.indexedDB.open(DATABASE, 1);
      request.onupgradeneeded = () => { if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE); };
      request.onerror = () => reject(Error('Saved workspace layout could not be opened.'));
      request.onblocked = () => reject(Error('Close other SHOWAVE windows and try saving the layout again.'));
      request.onsuccess = () => { const db = request.result; db.onversionchange = () => { db.close(); databasePromise = null; }; resolve(db); };
    }).catch(error => { databasePromise = null; throw error; });
    return databasePromise;
  }
  async function readPersisted(legacy) {
    const db = await database();
    return new Promise((resolve, reject) => {
      // One transaction preserves an existing durable preference if two tabs
      // migrate their old session layout at the same time.
      const tx = db.transaction(STORE, legacy ? 'readwrite' : 'readonly');
      const store = tx.objectStore(STORE), request = store.get('layout');
      let result = null, invalid = false;
      request.onsuccess = () => {
        const record = request.result;
        const layout = record?.layout;
        const valid = record?.schema === 1 && layout && !Array.isArray(layout) &&
          typeof layout.companyName === 'string' && layout.companyName.length <= 100 &&
          typeof layout.tagline === 'string' && layout.tagline.length <= 140 &&
          /^#[0-9a-f]{6}$/i.test(layout.backgroundColor) && /^#[0-9a-f]{6}$/i.test(layout.textColor) &&
          ['left', 'right'].includes(layout.logoPosition) && typeof layout.fontId === 'string' &&
          global.OpenLiveWorkspaceFonts?.validId(layout.fontId) && [400, 700].includes(layout.fontWeight);
        if (valid) result = normalize(layout);
        else if (legacy && record === undefined) { result = normalize(legacy); store.put({ schema: 1, layout: result }, 'layout'); }
        else if (record !== undefined) invalid = true;
      };
      tx.oncomplete = () => invalid ? reject(Error('Saved workspace layout is not readable. It has been kept unchanged. Save layout to replace it with your chosen settings.')) : resolve(result);
      tx.onerror = tx.onabort = () => reject(Error('Saved workspace layout could not be read.'));
    });
  }
  async function writePersisted(layout, resetArtwork = false) {
    const db = await database();
    await new Promise((resolve, reject) => {
      let tx;
      const fail = () => reject(Error('This branding could not be saved. Your previous details and artwork are unchanged.'));
      try {
        tx = db.transaction(STORE, 'readwrite');
        const store = tx.objectStore(STORE);
        store.put({ schema: 1, layout }, 'layout');
        if (resetArtwork) { store.put(null, 'logo'); store.put(null, 'background'); }
        tx.oncomplete = resolve; tx.onerror = tx.onabort = fail;
      } catch (_) { try { tx?.abort(); } catch (_) {} fail(); }
    }).catch(() => { throw Error('This layout could not be saved. Browser storage may be full or unavailable. Your previous layout is unchanged.'); });
  }
  function mirrorSession(layout) {
    try { global.localStorage.setItem(KEY, JSON.stringify(layout)); } catch (_) {}
  }
  function load() {
    if (loadPromise) return loadPromise;
    loadPromise = (async () => {
      // The old layout lived in the shared session facade. Wait for another
      // open tab to supply it before migrating; never replace custom data.
      await global.OpenLiveSessionPolicy?.ready;
      const legacy = legacyLayout();
      if (legacy) saved = legacy;
      try { const layout = await readPersisted(legacy); if (layout) saved = layout; storageWarning = ''; mirrorSession(saved); }
      catch (error) { storageWarning = error.message || 'Saved workspace layout could not be read.'; }
      refreshAll();
      global.OpenLiveWorkspaceFonts?.ensure(saved.fontId, saved.fontWeight).then(refreshAll).catch(() => {});
      return { ...saved };
    })();
    return loadPromise;
  }
  function node(tag, className, text) {
    const value = doc.createElement(tag);
    if (className) value.className = className;
    if (text !== undefined) value.textContent = text;
    return value;
  }
  function button(text, className) { const value = node('button', className, text); value.type = 'button'; return value; }
  function composition(host) {
    host.classList.add('showave-wb-composition');
    const background = node('img', 'showave-wb-background'); background.alt = '';
    const content = node('span', 'showave-wb-content');
    const logo = node('img', 'showave-wb-logo'); logo.alt = '';
    const copy = node('span', 'showave-wb-copy');
    const company = node('span', 'showave-wb-company'), tagline = node('span', 'showave-wb-tagline');
    copy.append(company, tagline); content.append(logo, copy); host.append(background, content);
    return { host, background, logo, copy, company, tagline };
  }
  function putImage(image, value, stopped) {
    const url = value?.animated && stopped ? value.posterUrl : value?.url;
    image.hidden = !url;
    if (url && image.getAttribute('src') !== url) image.src = url;
    if (!url) image.removeAttribute('src');
  }
  function paint(view, layout, background, logo, stopped) {
    view.host.style.backgroundColor = layout.backgroundColor;
    view.host.style.color = layout.textColor;
    view.host.style.setProperty('--showave-wb-font', global.OpenLiveWorkspaceFonts?.family(layout.fontId) || 'Arial, sans-serif');
    view.host.style.setProperty('--showave-wb-weight', String(layout.fontWeight));
    view.host.dataset.logoPosition = layout.logoPosition;
    putImage(view.background, background, stopped); putImage(view.logo, logo, stopped);
    view.company.textContent = layout.companyName; view.company.hidden = !layout.companyName;
    view.tagline.textContent = layout.tagline; view.tagline.hidden = !layout.tagline;
    view.copy.hidden = !(layout.companyName || layout.tagline);
    view.host.classList.toggle('has-copy', !view.copy.hidden);
  }
  const motion = global.matchMedia('(prefers-reduced-motion: reduce)');
  function refreshAll() { views.forEach(view => view.refresh()); if (session) paintPreviews(); }
  function defaultArtwork(role) {
    return role === 'logo' ? { custom: false, url: 'assets/brand/showave-mark.svg', name: 'SHOWAVE logo' } : { custom: false, url: '' };
  }
  async function reloadArtwork() {
    await Promise.all([global.OpenLiveWorkspaceLogo?.reload(), global.OpenLiveWorkspaceBranding?.reload()]);
  }
  function paintPreviews() {
    if (!session) return;
    const background = global.OpenLiveWorkspaceBranding?.get(), logo = global.OpenLiveWorkspaceLogo?.get();
    session.previews.forEach(view => paint(view, session.draft, session.resetArtwork ? defaultArtwork('background') : background, session.resetArtwork ? defaultArtwork('logo') : logo, true));
  }
  function mount(card) {
    if (card.__showaveWorkspaceLayout) return card.__showaveWorkspaceLayout;
    const brand = button('', 'showave-workspace-brand');
    brand.setAttribute('aria-label', 'Customize workspace branding'); brand.title = 'Customize workspace branding';
    const drawing = composition(brand);
    const hint = node('span', 'showave-wb-edit', 'Customize');
    const empty = node('span', 'showave-wb-empty', 'Add workspace branding'); brand.append(empty, hint);
    const pause = button('Ⅱ', 'showave-workspace-brand-pause'); pause.hidden = true;
    card.replaceChildren(brand, pause);
    let paused = false, visible = true, disposed = false;
    const unsubscriptions = [];
    function refresh() {
      if (disposed) return;
      const background = global.OpenLiveWorkspaceBranding?.get(), logo = global.OpenLiveWorkspaceLogo?.get();
      const stopped = paused || motion.matches || doc.hidden || !visible || !!session;
      paint(drawing, saved, background, logo, stopped);
      const hasArtwork = !!(background?.url || logo?.url || saved.companyName || saved.tagline);
      card.classList.toggle('has-artwork', hasArtwork); empty.hidden = hasArtwork;
      pause.hidden = !(background?.animated || logo?.animated); pause.disabled = motion.matches;
      pause.textContent = stopped ? '▶' : 'Ⅱ';
      pause.title = motion.matches ? 'Animation paused by reduced motion preference' : paused ? 'Play workspace animations' : 'Pause workspace animations';
      pause.setAttribute('aria-label', pause.title); pause.setAttribute('aria-pressed', String(paused));
      brand.disabled = !(global.OpenLiveWorkspaceBranding && global.OpenLiveWorkspaceLogo && global.OpenLiveCoverEditor);
    }
    brand.addEventListener('click', async () => { await load(); if (!disposed) open(card, brand); });
    pause.addEventListener('click', () => { paused = !paused; refresh(); });
    const observer = new global.IntersectionObserver(entries => { visible = entries[0]?.isIntersecting !== false; refresh(); }); observer.observe(card);
    function bind() {
      if (disposed) return;
      load().then(refreshAll);
      [global.OpenLiveWorkspaceBranding, global.OpenLiveWorkspaceLogo].forEach(service => {
        if (!service) return;
        unsubscriptions.push(service.subscribe(refreshAll));
        service.load().then(refreshAll).catch(refreshAll);
      });
      if (global.OpenLiveWorkspaceFonts) {
        unsubscriptions.push(global.OpenLiveWorkspaceFonts.subscribe(() => { refreshAll(); if (session) { populateFonts(session); readyFont(session); } }));
        global.OpenLiveWorkspaceFonts.load().then(() => global.OpenLiveWorkspaceFonts.ensure(saved.fontId, saved.fontWeight)).then(refreshAll).catch(() => {
          global.OpenLiveWorkspaceFonts.ensure(saved.fontId, saved.fontWeight).then(refreshAll).catch(() => {});
        });
      }
      refresh();
    }
    const api = { refresh, destroy() { disposed = true; observer.disconnect(); unsubscriptions.forEach(fn => fn()); views.delete(api); global.removeEventListener('load', bind); delete card.__showaveWorkspaceLayout; } };
    card.__showaveWorkspaceLayout = api; views.add(api);
    if (doc.readyState === 'complete') bind(); else global.addEventListener('load', bind, { once: true });
    refresh(); return api;
  }
  function isolate(state) {
    state.outside = [...doc.body.children].filter(item => item !== state.backdrop).map(item => ({ item, inert: item.inert }));
    state.outside.forEach(({ item }) => { item.inert = true; });
  }
  function restoreOutside(state) { state.outside.forEach(({ item, inert }) => { item.inert = inert; }); state.outside = []; }
  function close() {
    if (!session || session.editingImage || session.saving) return false;
    const ended = session; session = null;
    restoreOutside(ended); ended.backdrop.remove(); ended.upload.remove(); ended.fontUpload.remove();
    if (ended.focus?.isConnected) ended.focus.focus({ preventScroll: true });
    refreshAll(); return true;
  }
  function open(card, focus) {
    if (session || global.OpenLiveCoverEditor?.isOpen()) return;
    const serial = ++sequence;
    const backdrop = node('div', 'showave-wb-backdrop'); backdrop.id = 'showave-workspace-layout-backdrop';
    const dialog = node('section', 'showave-wb-dialog'); dialog.setAttribute('role', 'dialog'); dialog.setAttribute('aria-modal', 'true');
    const headingId = 'showave-workspace-layout-title-' + serial;
    dialog.setAttribute('aria-labelledby', headingId);
    const header = node('header'), heading = node('h2', '', 'Workspace branding'); heading.id = headingId;
    const dismiss = button('×'); dismiss.setAttribute('aria-label', 'Close workspace branding'); header.append(heading, dismiss);
    const explanation = node('p', 'showave-wb-description', 'Keep your logo square while the background and company details adapt to the space. These settings are independent of Home.');
    const previewBox = node('div', 'showave-wb-previews');
    const previewLabel = node('p', 'showave-wb-preview-label', 'Live layout preview · fixed 32 × 32 logo');
    const full = node('div', 'showave-wb-preview'); full.setAttribute('aria-label', 'Wide workspace branding preview');
    const narrow = node('div', 'showave-wb-preview showave-wb-preview-narrow'); narrow.setAttribute('aria-label', 'Narrow workspace branding preview');
    previewBox.append(previewLabel, full, node('p', 'showave-wb-preview-label', 'Narrow panel'), narrow);
    const form = node('div', 'showave-wb-fields');
    const fields = {};
    function field(key, label, type, maximum) {
      const wrap = node('label', 'showave-wb-field'), title = node('span', '', label), input = node(type === 'select' ? 'select' : 'input');
      input.name = key; input.id = 'showave-workspace-' + key;
      if (type !== 'select') input.type = type;
      if (maximum) input.maxLength = maximum;
      if (type === 'select' && key === 'logoPosition') ['left', 'right'].forEach(value => { const option = node('option', '', value === 'left' ? 'Left corner' : 'Right corner'); option.value = value; input.append(option); });
      if (key === 'fontWeight') [[400, 'Regular'], [700, 'Bold']].forEach(([value, label]) => { const option = node('option', '', label); option.value = value; input.append(option); });
      input.value = saved[key]; fields[key] = input; wrap.append(title, input); form.append(wrap);
      input.addEventListener('input', () => { if (session !== owner) return; session.draft[key] = input.value; paintPreviews(); if (key === 'fontId' || key === 'fontWeight') readyFont(owner); });
    }
    field('companyName', 'Company name', 'text', 100); field('tagline', 'Tagline (optional)', 'text', 140);
    field('fontId', 'Font', 'select'); field('fontWeight', 'Company name weight', 'select');
    field('logoPosition', 'Logo corner', 'select'); field('backgroundColor', 'Background colour', 'color'); field('textColor', 'Text colour', 'color');
    const actions = node('div', 'showave-wb-image-actions');
    const editLogo = button('Choose logo / GIF', 'showave-wb-edit-logo'), editBackground = button('Choose background / GIF', 'showave-wb-edit-background'); actions.append(editLogo, editBackground);
    const fontActions = node('div', 'showave-wb-image-actions');
    const addFont = button('Add font file…', 'showave-wb-add-font'); fontActions.append(addFont);
    const fontNote = node('p', 'showave-wb-description', 'Choose a font you have permission to use. Font files stay in your local library, even if you cancel. Select HK Modular or TT Octosquares before adding its file to connect it to that font.');
    const fontStatus = node('p', 'showave-wb-status showave-wb-font-status'); fontStatus.setAttribute('role', 'status'); fontStatus.setAttribute('aria-live', 'polite');
    const explanationSave = node('p', 'showave-wb-description', 'Your saved branding stays on this device after restarting SHOWAVE. Image editor changes save separately. Reset to defaults previews the SHOWAVE logo, company details, font and colours with no background image; Save layout keeps the complete reset, and Cancel keeps your current branding.');
    const status = node('p', 'showave-wb-status', storageWarning); status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
    const footer = node('footer'), reset = button('Reset to defaults', 'showave-wb-reset'), cancel = button('Cancel', 'showave-wb-cancel'), save = button('Save layout', 'showave-wb-save');
    reset.title = 'Preview the default SHOWAVE logo, details and colours. Save layout to keep them, or Cancel to keep your branding.'; footer.append(reset, cancel, save);
    const upload = node('input'); upload.type = 'file'; upload.hidden = true; upload.accept = 'image/png,image/jpeg,image/webp,image/gif';
    const fontUpload = node('input'); fontUpload.type = 'file'; fontUpload.hidden = true; fontUpload.accept = '.woff,.woff2,.ttf,.otf'; fontUpload.id = 'showave-workspace-font-file'; fontUpload.setAttribute('aria-label', 'Workspace font file');
    dialog.append(header, explanation, previewBox, form, fontActions, fontNote, fontStatus, actions, explanationSave, status, footer); backdrop.append(dialog); doc.body.append(backdrop, upload, fontUpload);
    session = { backdrop, dialog, upload, fontUpload, focus, card, fields, draft: { ...saved }, previews: [composition(full), composition(narrow)], outside: [], editingImage: false, fontStatus, save, addFont, fontTicket: 0, fontReady: false, importing: false };
    const owner = session;
    // Keep file input outside hidden layout while the separate image editor is open.
    const cleanupUpload = () => upload.remove();
    dismiss.addEventListener('click', () => { if (close()) cleanupUpload(); }); cancel.addEventListener('click', () => { if (close()) cleanupUpload(); });
    reset.addEventListener('click', () => {
      if (session !== owner || owner.saving) return;
      owner.draft = { ...DEFAULTS }; owner.resetArtwork = true;
      editLogo.disabled = true; editBackground.disabled = true;
      Object.entries(fields).forEach(([key, input]) => { input.value = owner.draft[key]; });
      populateFonts(owner); paintPreviews(); readyFont(owner);
      status.textContent = 'Default SHOWAVE branding preview. Save layout applies the complete reset; Cancel keeps your current branding. Save or Cancel before choosing new artwork.';
    });
    save.addEventListener('click', async () => {
      if (session !== owner || !owner.fontReady || owner.importing || owner.saving) return;
      const next = normalize(owner.draft);
      owner.saving = true; save.disabled = true;
      const controls = [...dialog.querySelectorAll('button,input,select')].map(control => ({ control, disabled: control.disabled }));
      controls.forEach(({ control }) => { control.disabled = true; }); status.textContent = 'Saving workspace layout…';
      try { await writePersisted(next, owner.resetArtwork === true); }
      catch (error) { owner.saving = false; controls.forEach(({ control, disabled }) => { control.disabled = disabled; }); save.disabled = false; status.textContent = error.message || 'This layout could not be saved. Your previous layout is unchanged.'; return; }
      saved = next; storageWarning = ''; mirrorSession(saved);
      if (owner.resetArtwork) {
        try { await reloadArtwork(); }
        catch (_) { storageWarning = 'Defaults were saved. Reopen SHOWAVE to refresh the artwork.'; }
      }
      try { channel?.postMessage(owner.resetArtwork ? 'reset' : 'saved'); } catch (_) {}
      owner.saving = false; if (close()) cleanupUpload();
    });
    upload.addEventListener('change', () => { const file = upload.files[0]; upload.value = ''; if (file) global.OpenLiveCoverEditor.editFile(file); });
    addFont.addEventListener('click', () => fontUpload.click());
    fontUpload.addEventListener('change', async () => {
      const file = fontUpload.files[0]; fontUpload.value = ''; if (!file || session !== owner || owner.importing) return;
      const chosen = owner.draft.fontId;
      let importError = '';
      owner.importing = true; owner.save.disabled = true; addFont.disabled = true; owner.fontTicket++;
      fontStatus.textContent = 'Checking and saving the font file locally…';
      try {
        const item = await global.OpenLiveWorkspaceFonts.importFile(file, { ...(['hk-modular', 'tt-octosquares'].includes(chosen) ? { presetId: chosen } : {}) });
        if (session !== owner) return;
        // A late import cannot replace a newer selection made while it loaded.
        if (owner.draft.fontId === chosen) owner.draft.fontId = item.id;
        populateFonts(owner);
      } catch (error) { importError = error.message || 'The font file could not be saved.'; }
      finally { owner.importing = false; if (session === owner) addFont.disabled = false; }
      if (session === owner) { await readyFont(owner); if (session === owner && importError) fontStatus.textContent = importError; }
    });
    function editImage(role, trigger) {
      if (owner.editingImage || session !== owner) return;
      const service = role === 'logo' ? global.OpenLiveWorkspaceLogo : global.OpenLiveWorkspaceBranding;
      owner.editingImage = true; restoreOutside(owner); backdrop.hidden = true;
      const bounds = card.getBoundingClientRect();
      try {
        global.OpenLiveCoverEditor.open({ cover: service, workspaceBranding: true, workspaceRole: role,
          aspectRatio: role === 'logo' ? 1 : Math.max(.25, Math.min(40, bounds.width / Math.max(1, bounds.height))),
          onUpload: () => upload.click(), onClose: () => {
            owner.editingImage = false; backdrop.hidden = false; isolate(owner); paintPreviews(); refreshAll();
            global.requestAnimationFrame(() => { if (session === owner) trigger.focus({ preventScroll: true }); });
          } });
      } catch (error) { owner.editingImage = false; backdrop.hidden = false; isolate(owner); status.textContent = error.message || 'The image editor could not be opened.'; trigger.focus(); }
    }
    editLogo.addEventListener('click', () => editImage('logo', editLogo)); editBackground.addEventListener('click', () => editImage('background', editBackground));
    backdrop.addEventListener('keydown', event => {
      event.stopPropagation();
      if (event.key === 'Escape') { event.preventDefault(); if (close()) cleanupUpload(); return; }
      if (event.key !== 'Tab') return;
      const items = [...dialog.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled])')].filter(item => item.getClientRects().length);
      const first = items[0], last = items[items.length - 1];
      if (!items.includes(doc.activeElement)) { event.preventDefault(); (event.shiftKey ? last : first)?.focus(); }
      else if (event.shiftKey && doc.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && doc.activeElement === last) { event.preventDefault(); first?.focus(); }
    });
    populateFonts(owner); readyFont(owner); isolate(owner); paintPreviews(); refreshAll(); fields.companyName.focus();
  }
  function populateFonts(owner) {
    const select = owner.fields.fontId; select.replaceChildren();
    for (const font of global.OpenLiveWorkspaceFonts?.catalog() || []) { const option = node('option', '', font.label); option.value = font.id; select.append(option); }
    if (![...select.options].some(option => option.value === owner.draft.fontId)) { const option = node('option', '', 'Saved font · add its file to restore'); option.value = owner.draft.fontId; select.append(option); }
    select.value = owner.draft.fontId;
  }
  async function readyFont(owner) {
    if (session !== owner || owner.importing || owner.saving) return;
    const ticket = ++owner.fontTicket, id = owner.draft.fontId, weight = Number(owner.draft.fontWeight);
    owner.fontReady = false; owner.save.disabled = true; owner.fontStatus.textContent = 'Loading font…';
    try {
      if (!global.OpenLiveWorkspaceFonts) throw Error('Workspace fonts are unavailable. Reopen SHOWAVE and try again.');
      await global.OpenLiveWorkspaceFonts.load().catch(() => {});
      if (session !== owner || ticket !== owner.fontTicket) return;
      populateFonts(owner); await global.OpenLiveWorkspaceFonts.ensure(id, weight);
      if (session !== owner || ticket !== owner.fontTicket) return;
      owner.fontReady = true; owner.save.disabled = false; owner.fontStatus.textContent = 'Font ready. Save layout applies this choice.'; paintPreviews();
    } catch (error) { if (session === owner && ticket === owner.fontTicket) owner.fontStatus.textContent = error.message || 'This font is unavailable. Add a font file to use it.'; }
  }
  motion.addEventListener('change', refreshAll); doc.addEventListener('visibilitychange', refreshAll);
  global.addEventListener('pageshow', refreshAll);
  try {
    channel = new global.BroadcastChannel(DATABASE);
    channel.onmessage = async event => {
      if (!['saved', 'reset'].includes(event.data)) return;
      if (event.data === 'reset') { try { await reloadArtwork(); } catch (_) {} }
      try { const layout = await readPersisted(null); if (layout) { saved = layout; mirrorSession(saved); refreshAll(); global.OpenLiveWorkspaceFonts?.ensure(saved.fontId, saved.fontWeight).then(refreshAll).catch(() => {}); } } catch (_) {}
    };
    global.addEventListener('unload', () => channel?.close(), { once: true });
  } catch (_) {}
  global.OpenLiveWorkspaceBrandingLayout = Object.freeze({ mount, load, ready: load(), isOpen: () => !!session, close, get: () => ({ ...saved }), normalize });
})(window);
