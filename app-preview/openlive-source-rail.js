(function installSourceRail(global) {
  'use strict';
  if (global.OpenLiveSourceRail || !document.getElementById('app')) return;
  const rail = document.createElement('aside');
  rail.id = 'showave-source-rail';
  rail.setAttribute('aria-label', 'Sources and system');
  rail.dataset.expanded = 'false';
  const toggle = document.createElement('button');
  toggle.type = 'button'; toggle.id = 'showave-source-rail-toggle';
  toggle.className = 'showave-source-rail-action';
  toggle.setAttribute('aria-expanded', 'false');
  toggle.setAttribute('aria-controls', 'showave-source-rail-tools');
  toggle.innerHTML = '<svg class="showave-rail-chevron" viewBox="0 0 20 20" aria-hidden="true"><path d="M7 5l5 5-5 5"/></svg><span class="showave-rail-label">Sources</span>';
  const vector = (name, className = 'showave-rail-chevron') => {
    if (!global.OpenLiveControlIcons?.has(name)) return null;
    const icon = global.OpenLiveControlIcons.create(name, document);
    icon.classList.add(className);
    return icon;
  };
  const toggleVector = vector('right');
  if (toggleVector) toggle.querySelector('svg').replaceWith(toggleVector);
  const visibility = document.createElement('button');
  visibility.type = 'button'; visibility.id = 'showave-source-rail-visibility';
  visibility.setAttribute('aria-controls', rail.id);
  visibility.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><rect x="2" y="2" width="12" height="12" rx="1.5"/><path d="M6 2v12"/><path class="showave-rail-toggle-indicator" d="M4 5v6"/></svg>';
  const menubar = document.getElementById('menubar');
  if (menubar) menubar.prepend(visibility);
  const tools = document.createElement('nav');
  tools.id = 'showave-source-rail-tools'; tools.setAttribute('aria-label', 'Source shortcuts');
  const status = document.createElement('p');
  status.className = 'showave-source-rail-status'; status.setAttribute('role', 'status');
  status.hidden = true;
  const controlName = type => ({folder:'folder',scene:'layers',camera:'camera',video:'playback',
    'audio-input':'microphone',color:'brush',plus:'plus',screen:'screen',phone:'phone',cogs:'gear',
    effect:'sliders',creative:'sliders',customize:'pin',generator:'brush',up:'up',down:'down',remove:'pin-off',close:'close'}[type] || type);
  const creativeIcons = Object.freeze({Edit:'edit',Replace:'swap',Stroke:'frame',Corners:'round-corner',Crop:'crop',
    Flip:'flip',Animate:'animate',Transparency:'transparency',Position:'move',Eraser:'eraser','BG remover':'chroma-key',Undo:'undo',Redo:'redo'});
  const sourceIcons = Object.freeze({media:'film','video-slideshow':'playlist',present:'playback',presentation:'playback',
    slideshow:'slideshow',text:'text','lower-third':'lower-third',ticker:'ticker',countdown:'timer',qr:'qr','product-card':'tag','event-slide':'image',
    'application-audio':'audio','audio-output':'volume',browser:'globe',game:'gamepad',window:'window',ndi:'nodes',live:'layers',artwork:'image',signing:'edit'});
  function effectIcon(name) {
    if (creativeIcons[name]) return creativeIcons[name];
    if (/chroma|key|green.?screen/i.test(name)) return 'chroma-key';
    if (/blur|glow|bloom|soft|focus/i.test(name)) return 'blur';
    if (/color|colour|hue|saturat|tint|rgb|sepia|gradient|channel|poster/i.test(name)) return 'palette';
    if (/brightness|contrast|exposure|gamma|levels|threshold/i.test(name)) return 'sliders';
    if (/crop|mask|vignette/i.test(name)) return 'crop';
    if (/mirror|flip|kaleid/i.test(name)) return 'flip';
    if (/transform|position|zoom|scale|perspect|keystone/i.test(name)) return 'move';
    if (/rotate|spin/i.test(name)) return 'reset';
    if (/pixel|mosaic|tile|grid|checker|dither/i.test(name)) return 'grid';
    if (/wave|ripple|distort|twirl|turbul|noise|glitch|displace/i.test(name)) return 'distort';
    if (/strobe|trail|delay|echo|time|speed|motion/i.test(name)) return 'animate';
    if (/edge|outline|stroke|border/i.test(name)) return 'frame';
    if (/alpha|opacity|blend|transparent/i.test(name)) return 'transparency';
    return 'sliders';
  }
  const label = (node, text, type) => {
    const span = document.createElement('span'); span.className = 'showave-rail-label'; span.textContent = text;
    node.append(span);
    const controlIcon = vector(controlName(type));
    if (controlIcon) node.prepend(controlIcon);
    else if (type === 'folder') {
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', '0 0 20 20'); svg.setAttribute('aria-hidden', 'true');
      svg.classList.add('showave-rail-file');
      svg.innerHTML = '<path d="M2 4h6l2 2h8v10H2z"/>';
      node.prepend(svg);
    } else global.OpenLiveSourceIcons?.prepend(node, type);
    node.setAttribute('aria-label', text);
  };
  const action = (text, type, title) => {
    const button = document.createElement('button'); button.type = 'button';
    button.className = 'showave-source-rail-action'; button.title = title || text;
    label(button, text, type); return button;
  };
  const categories = [
    ['files', 'Files', 'folder', 'Browse files and import media'],
    ['sources', 'All sources', 'scene', 'Browse the existing source library'],
    ['capture', 'Capture', 'camera', 'Browse capture device inputs'],
    ['video', 'Video sources', 'video', 'Browse video sources'],
    ['audio', 'Audio sources', 'audio-input', 'Browse audio sources'],
    ['generators', 'Generators', 'color', 'Browse video generators']
  ];
  let selection = 0;
  function announce(text) { status.textContent = text; status.hidden = !text; }
  function workspaceContext() {
    const host = global.OpenLiveWorkspaceHost, id = host ? host.current() : 'show';
    const name = host?.routes?.find(route => route.id === id)?.title || ({show:'Show Grid',broadcast:'Broadcast',timeline:'Timeline',forge:'Forge',map:'Map',encode:'Encode',grid:'Grid Tool',chaser:'Chaser'}[id]) || 'this workspace';
    let adapter = null;
    try { if (id && id !== 'show') adapter = host?.getFrame(id)?.contentWindow?.OpenLiveWorkspaceActions || null; } catch (_) {}
    return {id, name:id === 'show' ? 'Show Grid' : name, adapter,
      reason:id === 'broadcast' && !adapter ? 'Broadcast sources are still loading. Wait for the Studio, then try again.'
        : 'Sources and effects are not available in '+name+'. Use this workspace’s own controls.'};
  }
  const contextCurrent = context => { const current = workspaceContext(); return current.id === context.id && current.adapter === context.adapter; };
  function categoryCapability(id, context=workspaceContext()) {
    if (context.id === 'show') return {available:typeof global.OpenLiveSourceBrowser?.open === 'function',reason:'The Show Grid source browser is unavailable.'};
    return context.adapter?.capability?.('category',id) || {available:false,reason:context.reason};
  }
  const browsedCategories = new Map();
  async function browse(id) {
    const request = ++selection, context = workspaceContext(), capability = categoryCapability(id,context);
    announce('');
    try {
      if (!capability.available) { announce(capability.reason); return null; }
      if (context.id !== 'show') {
        const result = await context.adapter.browse(id,{isCurrent:()=>request === selection && contextCurrent(context)});
        if (request !== selection || !contextCurrent(context)) return null;
        if (result === false || result === null) announce('Choose an editable '+context.name+' target, then try again.');
        else { browsedCategories.set(context.id,id); refreshContext(); }
        return result;
      }
      const manager = global.OpenLiveAreas?.get('show');
      const libraries = manager?.panels().filter(panel => panel.type === 'library') || [];
      let library = libraries.find(panel => panel.state !== 'hidden') || libraries[0];
      if (manager && !library) {
        const id = manager.create('library');
        library = manager.panels().find(panel => panel.id === id);
      }
      if (library?.state === 'hidden') manager.reopen(library.id);
      // Reuse the original browser even when its panel is detached. Its mirror
      // forwards the same controls; no extra preview, decoder or source exists.
      const result = global.OpenLiveSourceBrowser?.open(id);
      if (!result) { announce('The source browser is unavailable.'); return null; }
      tools.querySelectorAll('[data-source-category]').forEach(button =>
        button.setAttribute('aria-pressed', String(button.dataset.sourceCategory === id)));
      browsedCategories.set(context.id,id);
      const record = library && manager.records.get(library.id);
      if (library?.state === 'window' && record?.popup && !record.popup.closed) record.popup.focus();
      return result;
    } catch (_) { announce('Could not open the source browser.'); return null; }
  }
  categories.forEach(([id, text, type, title]) => {
    const button = action(text, type, title);
    button.dataset.sourceCategory = id; button.setAttribute('aria-pressed', 'false');
    button.addEventListener('click', () => void browse(id)); tools.append(button);
  });
  // Favorites are an explicit, independently saved preference. The session
  // policy keeps ordinary localStorage transient, so this small IndexedDB
  // document owns only ordered shortcut identities, never source parameters.
  const SHORTCUT_LIMIT = 24, SHORTCUT_DATABASE = 'showave-source-rail-shortcuts-v1';
  const DEFAULT_SHORTCUTS = Object.freeze(['creative:Stroke', 'creative:Crop']);
  const validShortcutId = value => typeof value === 'string' && value.length <= 180 &&
    /^(category|source|generator|effect|creative):[^\u0000-\u001f\u007f]+$/.test(value);
  let pinned = [], databasePromise = null, loadError = '', mutationQueue = Promise.resolve(), dialog = null;
  const favorites = document.createElement('nav'); favorites.id = 'showave-source-rail-favorites';
  favorites.setAttribute('aria-label', 'Favorite shortcuts'); favorites.hidden = true;
  function shortcutDatabase() {
    if (databasePromise) return databasePromise;
    databasePromise = new Promise((resolve, reject) => {
      if (!global.indexedDB) { reject(Error('This browser cannot save shortcuts on this device.')); return; }
      let settled = false;
      const finish = (error, db) => { if (settled) { db?.close(); return; } settled = true; clearTimeout(timer); error ? reject(error) : resolve(db); };
      const timer = setTimeout(() => finish(Error('Shortcut storage is busy. Close another settings window and retry.')), 5000);
      try {
        const request = global.indexedDB.open(SHORTCUT_DATABASE, 1);
        request.onupgradeneeded = () => request.result.createObjectStore('preferences');
        request.onsuccess = () => { const db = request.result; db.onversionchange = () => { db.close(); databasePromise = null; }; finish(null, db); };
        request.onerror = () => finish(Error('Shortcuts could not be opened on this device.'));
      } catch (_) { finish(Error('Shortcuts could not be opened on this device.')); }
    }).catch(error => { databasePromise = null; throw error; });
    return databasePromise;
  }
  async function shortcutStorage(value) {
    const db = await shortcutDatabase(), writing = value !== undefined;
    return new Promise((resolve, reject) => {
      let result, tx;
      try {
        tx = db.transaction('preferences', writing ? 'readwrite' : 'readonly');
        const request = writing ? tx.objectStore('preferences').put(value, 'shortcuts') : tx.objectStore('preferences').get('shortcuts');
        request.onsuccess = () => { result = request.result; };
        tx.oncomplete = () => resolve(writing ? value : result);
        tx.onabort = () => reject(Error(writing ? 'Shortcuts could not be saved. Your previous favorites are unchanged.' : 'Saved shortcuts could not be read.'));
        tx.onerror = () => {};
      } catch (_) { try { tx?.abort(); } catch (_) {} reject(Error(writing ? 'Shortcuts could not be saved. Your previous favorites are unchanged.' : 'Saved shortcuts could not be read.')); }
    });
  }
  function shortcutCatalog() {
    const context = workspaceContext(), show = context.id === 'show', adapter = context.adapter;
    const result = categories.map(([id, text, icon, description]) => ({id:'category:'+id, label:text, icon, description,
      kind:'category', ...categoryCapability(id,context)}));
    const sources = show ? global.OpenLiveShowSources : adapter && {catalog:adapter.sourceCatalog, generatorCatalog:adapter.generatorCatalog, open:adapter.open};
    let sourceRows = [];
    try { sourceRows = sources?.catalog?.() || []; } catch (_) {}
    for (const item of Array.isArray(sourceRows) ? sourceRows : []) {
      const type = item.type || item.sourceType || item.id;
      if (typeof type !== 'string' || type === 'generator') continue;
      result.push({id:'source:'+type, label:item.label || item.name || type, icon:sourceIcons[type] || item.icon || type, description:item.help || item.description || '',
        kind:'source', available:item.available !== false && typeof sources?.open === 'function', reason:item.reason || item.why || ''});
    }
    let generators = [];
    try { generators = sources?.generatorCatalog?.() || (show ? global.ArenaSources?.allImplemented?.() || [] : []).map(name => ({name})); } catch (_) {}
    for (const item of Array.isArray(generators) ? generators : []) {
      const name = typeof item === 'string' ? item : item.name || item.id;
      result.push({id:'generator:'+name, label:item.label || name, icon:'generator', kind:'generator',
        description:item.description || global.ArenaCatalog?.videoSources?.[name]?.d || 'Open this generator.',
        available:item.available !== false && typeof sources?.open === 'function', reason:item.reason || ''});
    }
    const creative = show ? global.OpenLiveShowCreative : adapter && {catalog:adapter.creativeCatalog,open:adapter.open};
    let effects = [];
    try { effects = creative?.catalog?.() || (creative?.open ? ['Crop','Stroke','Flip','Animate','Transparency','Position','Eraser','Edit','Replace','BG remover','Undo','Redo'].map(name => ({name})) : []); } catch (_) {}
    for (const item of Array.isArray(effects) ? effects : []) {
      const name = typeof item === 'string' ? item : item.name || item.id;
      result.push({id:'creative:'+name, label:item.label || name, icon:creativeIcons[name] || item.icon || 'creative', kind:'creative',
        description:item.description || 'Open this tool for the selected clip or layer.', available:item.available !== false && typeof creative?.open === 'function', reason:item.reason || ''});
    }
    let nativeEffects=[];
    try { nativeEffects=show ? (global.ArenaFX?.implemented?.() || []).map(name=>({name})) : adapter?.effectCatalog?.() || []; } catch (_) {}
    for(const item of nativeEffects){const name=item.name;if(typeof name==='string' && name!==creative?.effectName)result.push({id:'effect:'+name,label:item.label||name,icon:effectIcon(name),kind:'effect',
      description:item.description || global.ArenaCatalog?.videoEffects?.[name]?.d || 'Add this effect to the selected clip or layer.',available:item.available!==false&&typeof creative?.open==='function',reason:item.reason||''});}
    const seen = new Set();
    return result.filter(item => validShortcutId(item.id) && typeof item.label === 'string' && !seen.has(item.id) && seen.add(item.id))
      .map(item => ({...item, label:item.label.slice(0,120), description:String(item.description || '').slice(0,500)}));
  }
  const missingShortcut = id => ({id, label:id.slice(id.indexOf(':') + 1), kind:id.split(':')[0], icon:creativeIcons[id.slice(id.indexOf(':') + 1)] || sourceIcons[id.slice(id.indexOf(':') + 1)] || 'effect', available:false, reason:'This shortcut is not available in '+workspaceContext().name+'.'});
  function bindShortcutDrag(button, item) {
    const context = workspaceContext();
    // Broadcast's source drag payload reorders an existing scene placement;
    // it cannot accept a Show Grid source/effect creation payload.
    if (!item.available || context.id !== 'show') return;
    const name = item.id.slice(item.id.indexOf(':') + 1);
    if (item.kind === 'creative') {
      if (!['Stroke','Corners','Crop','Flip','Animate','Transparency','Position','Eraser','BG remover'].includes(name)) return;
      global.OpenLiveShowCreative?.bindDrag?.(button, name);
    } else if (item.kind === 'source' && global.OpenLiveShowSources?.MIME) {
      button.draggable = true;
      button.addEventListener('dragstart', event => {
        const mime = global.OpenLiveShowSources?.MIME;
        if (!mime || !event.dataTransfer) { event.preventDefault(); return; }
        event.dataTransfer.setData(mime, name);
        event.dataTransfer.effectAllowed = 'copy';
      });
    } else if (item.kind === 'effect') {
      button.draggable = true;
      button.addEventListener('dragstart', event => {
        if (!event.dataTransfer) { event.preventDefault(); return; }
        event.dataTransfer.setData('text/plain', JSON.stringify({kind:'effect',name,track:'video'}));
        event.dataTransfer.effectAllowed = 'copy';
      });
    }
    if (!button.draggable) return;
    button.title += ' Drag onto a Show Grid clip or layer.';
    // Capabilities may change after these saved shortcuts were rendered.
    // Cancel before a delegated drag handler can publish an unavailable item.
    button.addEventListener('dragstart', event => {
      if (!contextCurrent(context) || button.disabled || button.getAttribute('aria-disabled') === 'true' || !shortcutCatalog().find(row => row.id === item.id)?.available) {
        event.preventDefault(); event.stopImmediatePropagation();
      }
    }, true);
  }
  function renderFavorites() {
    const catalog = new Map(shortcutCatalog().map(item => [item.id,item])); favorites.replaceChildren(); favorites.hidden = !pinned.length;
    for (const id of pinned) {
      const item = catalog.get(id) || missingShortcut(id), button = action(item.label, item.icon, item.description || item.label);
      button.dataset.shortcutId = id; button.setAttribute('aria-disabled', String(!item.available));
      if (!item.available) button.title = item.reason || 'This shortcut is unavailable.';
      else button.title = item.label+' · '+workspaceContext().name+'. '+button.title;
      bindShortcutDrag(button, item);
      button.addEventListener('click', () => void openShortcut(id)); favorites.append(button);
    }
  }
  async function loadShortcuts() {
    try {
      const saved = await shortcutStorage();
      if (saved !== undefined && (!saved || saved.version !== 1 || !Array.isArray(saved.pins) || saved.pins.length > SHORTCUT_LIMIT || saved.pins.some(id => !validShortcutId(id)) || new Set(saved.pins).size !== saved.pins.length))
        throw Error('Saved shortcuts are not readable. Choose Reset to defaults to restore Stroke and Crop.');
      // An intentionally empty saved list stays empty. Defaults apply only to
      // a new preference, never as a replacement for the user's saved choices.
      pinned = saved === undefined ? DEFAULT_SHORTCUTS.slice() : saved.pins.slice();
      loadError = ''; renderFavorites(); return pinned.slice();
    } catch (error) { loadError = error.message; announce(loadError); return pinned.slice(); }
  }
  const shortcutsReady = loadShortcuts();
  function changeShortcuts(change, {reset=false}={}) {
    const operation = mutationQueue.catch(() => {}).then(async () => {
      await shortcutsReady;
      if (loadError && !reset) throw Error(loadError);
      const next = change(pinned.slice());
      if (!Array.isArray(next) || next.length > SHORTCUT_LIMIT || next.some(id => !validShortcutId(id)) || new Set(next).size !== next.length)
        throw Error('Choose up to '+SHORTCUT_LIMIT+' different shortcuts.');
      await shortcutStorage({version:1,pins:next});
      pinned = next; loadError = ''; renderFavorites(); announce('');
      global.dispatchEvent(new CustomEvent('showave:rail-shortcuts-changed',{detail:{pins:pinned.slice()}}));
      return pinned.slice();
    });
    mutationQueue = operation; return operation;
  }
  function pinShortcut(id) {
    const item = shortcutCatalog().find(row => row.id === id);
    if (!item?.available) return Promise.reject(Error(item?.reason || 'This shortcut is unavailable.'));
    return changeShortcuts(ids => ids.includes(id) ? ids : [...ids,id]);
  }
  const removeShortcut = id => changeShortcuts(ids => ids.filter(item => item !== id));
  const resetShortcuts = () => changeShortcuts(() => DEFAULT_SHORTCUTS.slice(), {reset:true});
  const moveShortcut = (id, delta) => changeShortcuts(ids => {
    const index = ids.indexOf(id), target = index + delta;
    if (index < 0 || ![-1,1].includes(delta) || target < 0 || target >= ids.length) return ids;
    ids.splice(index,1); ids.splice(target,0,id); return ids;
  });
  async function openShortcut(id) {
    const item = shortcutCatalog().find(row => row.id === id);
    if (!item?.available) { announce(item?.reason || 'This shortcut is unavailable. Open Customize shortcuts to choose another.'); return null; }
    const name = id.slice(id.indexOf(':') + 1);
    if (item.kind === 'category') return browse(name);
    const request = ++selection, context = workspaceContext(); announce('');
    try {
      const isCurrent=()=>request === selection && contextCurrent(context);
      const result = await (context.id !== 'show' ? context.adapter.open({kind:item.kind,name,isCurrent})
        : ['effect','creative'].includes(item.kind) ? global.OpenLiveShowCreative.open({effect:name,kind:item.kind})
          : global.OpenLiveShowSources.open(item.kind === 'generator' ? {generator:name,replace:true,isCurrent} : {type:name,replace:true,isCurrent}));
      if (!isCurrent()) return null;
      if (result === false || result === null) announce('This shortcut could not be opened. Select an editable target in '+context.name+' and retry.');
      return result;
    } catch (error) { announce(error.message || 'This shortcut could not be opened.'); return null; }
  }
  const customize = action('Customize shortcuts', 'customize', 'Pin favorite sources, generators and effects');
  customize.id = 'showave-source-rail-customize'; customize.setAttribute('aria-haspopup','dialog'); customize.setAttribute('aria-expanded','false');
  customize.setAttribute('aria-controls','showave-source-rail-customizer'); customize.addEventListener('click', openCustomizer);
  let refreshCustomizer = null;
  function openCustomizer() {
    if (dialog && !dialog.open) { dialog.remove(); dialog = null; }
    if (dialog) { dialog.querySelector('input')?.focus(); return; }
    const opener = document.activeElement; dialog = document.createElement('dialog'); dialog.id = 'showave-source-rail-customizer';
    const surface=dialog;
    dialog.setAttribute('aria-labelledby','showave-source-rail-customizer-title'); dialog.setAttribute('aria-describedby','showave-source-rail-customizer-help');
    const node = (tag,parent,text,className) => { const el=document.createElement(tag); if(text)el.textContent=text;if(className)el.className=className;parent.append(el);return el; };
    const header=node('header',dialog),heading=node('h2',header,'Customize shortcuts'); heading.id='showave-source-rail-customizer-title';
    const close=node('button',header,'Close');close.type='button';close.className='showave-rail-close';close.addEventListener('click',()=>dialog?.close());
    const help=node('p',dialog,'Keep your favorite sources and effects in the sidebar. Core source controls always stay in place. Reset to defaults restores Stroke and Crop as your pinned tools.','showave-rail-help');help.id='showave-source-rail-customizer-help';
    const search=node('input',dialog);search.type='search';search.placeholder='Find a source or effect';search.setAttribute('aria-label','Find shortcuts');
    const filters=node('div',dialog,null,'showave-rail-shortcut-filters');filters.setAttribute('role','group');filters.setAttribute('aria-label','Shortcut type');
    let filter='all',busy=false;
    for(const [id,text] of [['all','All'],['source','Sources'],['generator','Generators'],['effect','Effects']]){const b=node('button',filters,text);b.type='button';b.dataset.filter=id;b.setAttribute('aria-pressed',String(id===filter));b.addEventListener('click',()=>{filter=id;for(const item of filters.children)item.setAttribute('aria-pressed',String(item===b));renderCatalog();});}
    const scroll=node('div',dialog,null,'showave-rail-shortcut-scroll'),pinnedHeading=node('h3',scroll,'Pinned shortcuts'),pinnedList=node('div',scroll,null,'showave-rail-pinned-list');
    const resultsHeading=node('h3',scroll,'Available shortcuts'),results=node('div',scroll,null,'showave-rail-shortcut-results');
    const message=node('p',dialog,null,'showave-rail-shortcut-message');message.setAttribute('role','status');message.textContent=loadError;
    const footer=node('footer',dialog),reset=node('button',footer,'Reset to defaults'),done=node('button',footer,'Done');reset.type=done.type='button';done.className='showave-rail-done';done.addEventListener('click',()=>dialog?.close());
    reset.className='showave-rail-reset';reset.title='Restore Stroke and Crop as your pinned tools. Core source controls stay in place.';
    const resetIcon=vector('reset');if(resetIcon)reset.prepend(resetIcon);
    const kindLabel=item=>({category:'Library',source:'Source',generator:'Generator',effect:'Video effect',creative:'Creative tool'})[item.kind];
    const rowInfo=(row,item)=>{const icon=vector(controlName(item.icon))||vector(({effect:'sliders',creative:'sliders',generator:'brush'})[item.kind]);if(icon)row.append(icon);else global.OpenLiveSourceIcons?.prepend(row,item.icon);const info=node('div',row,null,'showave-rail-shortcut-info');node('strong',info,item.label);node('span',info,kindLabel(item)+(item.available?'':' · Unavailable'));return info;};
    const run=async(work,focusId,actionName)=>{
      if(busy)return;busy=true;message.textContent='Saving shortcuts…';dialog?.setAttribute('aria-busy','true');render();message.tabIndex=-1;message.focus({preventScroll:true});
      try {await work();if(dialog!==surface)return;message.textContent='Shortcuts saved on this device.';}catch(error){if(dialog!==surface)return;message.textContent=error.message||'Shortcuts could not be saved.';}
      finally {busy=false;if(dialog===surface){dialog.removeAttribute('aria-busy');render();const controls=[...dialog.querySelectorAll('button[data-shortcut]')].filter(button=>!button.disabled),control=controls.find(button=>button.dataset.shortcut===focusId&&button.dataset.action===actionName)||controls.find(button=>button.dataset.shortcut===focusId)||controls[0]||search;control.focus({preventScroll:true});}}
    };
    function renderPinned(){
      pinnedHeading.textContent='Pinned shortcuts · '+pinned.length+'/'+SHORTCUT_LIMIT;pinnedList.replaceChildren();
      const catalog=new Map(shortcutCatalog().map(item=>[item.id,item]));
      if(!pinned.length)node('p',pinnedList,'Pin a shortcut below to keep it close at hand.','showave-rail-help');
      pinned.forEach((id,index)=>{const item=catalog.get(id)||missingShortcut(id),row=node('div',pinnedList,null,'showave-rail-shortcut-row');rowInfo(row,item);
        for(const [name,text,disabled,callback] of [['up','Move '+item.label+' up',index===0,()=>moveShortcut(id,-1)],['down','Move '+item.label+' down',index===pinned.length-1,()=>moveShortcut(id,1)],['remove','Unpin '+item.label,false,()=>removeShortcut(id)]]){
          const b=node('button',row);b.type='button';b.setAttribute('aria-label',text);b.title=text;b.dataset.shortcut=id;b.dataset.action=name;b.disabled=busy||disabled;const icon=vector(controlName(name));if(icon)b.append(icon);else b.textContent=name==='up'?'↑':name==='down'?'↓':'×';b.addEventListener('click',()=>void run(callback,id,name));
        }
      });reset.disabled=busy||!loadError&&pinned.length===DEFAULT_SHORTCUTS.length&&pinned.every((id,index)=>id===DEFAULT_SHORTCUTS[index]);
    }
    function renderCatalog(){
      results.replaceChildren();const query=search.value.trim().toLocaleLowerCase();
      const items=shortcutCatalog().filter(item=>(filter==='all'||item.kind===filter||filter==='source'&&item.kind==='category'||filter==='effect'&&item.kind==='creative')&&[item.label,item.description].join(' ').toLocaleLowerCase().includes(query));
      resultsHeading.textContent='Available shortcuts · '+items.length;
      if(!items.length)node('p',results,'No matching shortcuts. Try another search.','showave-rail-help');
      for(const item of items){const row=node('div',results,null,'showave-rail-shortcut-row'),info=rowInfo(row,item);if(item.reason&&!item.available)node('small',info,item.reason);
        const selected=pinned.includes(item.id),b=node('button',row);b.type='button';b.className='showave-rail-pin';b.setAttribute('aria-label',(selected?'Unpin ':'Pin ')+item.label);b.title=(selected?'Unpin ':'Pin ')+item.label;b.setAttribute('aria-pressed',String(selected));b.dataset.shortcut=item.id;b.dataset.action='pin';b.disabled=busy||!selected&&(!item.available||pinned.length>=SHORTCUT_LIMIT);
        const pinIcon=vector(selected?'pin-off':'pin');if(pinIcon)b.append(pinIcon);node('span',b,selected?'Pinned':'Pin');
        b.addEventListener('click',()=>void run(()=>selected?removeShortcut(item.id):pinShortcut(item.id),item.id,'pin'));
      }
    }
    function render(){heading.textContent='Customize shortcuts · '+workspaceContext().name;renderPinned();renderCatalog();}
    refreshCustomizer=render;
    search.addEventListener('input',renderCatalog);reset.addEventListener('click',()=>void run(resetShortcuts));
    surface.addEventListener('close',()=>{surface.remove();if(dialog!==surface)return;dialog=null;refreshCustomizer=null;customize.setAttribute('aria-expanded','false');(rail.hidden?visibility:opener?.isConnected?opener:customize).focus({preventScroll:true});});
    // The Show listens for keyboard transport actions at window level.
    for(const type of ['keydown','keyup','keypress'])surface.addEventListener(type,event=>event.stopPropagation());
    surface.addEventListener('click',event=>{if(event.target===surface){const r=surface.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)surface.close();}});
    document.body.append(surface);customize.setAttribute('aria-expanded','true');render();surface.showModal();search.focus();
    shortcutsReady.then(()=>{if(dialog===surface)render();});
    // Retry storage reads in the same queue as edits so a slow retry cannot
    // replace favorites just saved by Reset to defaults or another action.
    if(loadError){const retry=mutationQueue.catch(()=>{}).then(loadShortcuts);mutationQueue=retry;retry.then(()=>{if(dialog===surface){message.textContent=loadError;render();}});}
  }
  const add = action('Add source', 'plus', 'Add source to the current workspace');
  add.id = 'showave-source-rail-add';
  add.addEventListener('click', async () => {
    const request = ++selection, context = workspaceContext();
    announce('');
    try {
      const isCurrent=()=>request === selection && contextCurrent(context);
      if (context.id !== 'show' && !context.adapter) { announce(context.reason); return; }
      if (context.id === 'show' && !global.OpenLiveShowSources?.open) { announce('The source chooser is unavailable.'); return; }
      const result = await (context.id === 'show' ? global.OpenLiveShowSources.open({replace:true,isCurrent}) : context.adapter.open({kind:'add',isCurrent}));
      if (isCurrent() && (result === false || result === null)) announce('Select an editable target in '+context.name+' to add a source.');
    } catch (error) { announce(error.message || 'Could not open sources.'); }
  });
  const auxiliary = document.createElement('div'); auxiliary.className = 'showave-source-rail-auxiliary';
  auxiliary.append(add);
  const mirror = action('Mirror Display', 'screen', 'Open the remote display QR code and Copy Link in Home');
  mirror.id = 'showave-source-rail-mirror';
  mirror.setAttribute('aria-haspopup', 'dialog');
  mirror.setAttribute('aria-expanded', 'false');
  mirror.setAttribute('aria-controls', 'showave-start-mirror-content');
  mirror.querySelector('.bc-source-icon')?.remove();
  const mirrorIcon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  mirrorIcon.setAttribute('viewBox', '0 0 20 20'); mirrorIcon.setAttribute('aria-hidden', 'true');
  mirrorIcon.classList.add('showave-rail-chevron');
  mirrorIcon.innerHTML = '<rect x="1.5" y="2.5" width="12" height="10" rx="1"/><path d="M5 16h5M7.5 12.5V16"/><rect x="13" y="7" width="5.5" height="10.5" rx="1"/>';
  mirror.querySelector('svg')?.remove();
  mirror.prepend(vector('mirror') || mirrorIcon);
  mirror.addEventListener('click', () => global.OpenLiveStartSplash?.openMirror());
  global.addEventListener('showave:home-mirror-changed', event => mirror.setAttribute('aria-expanded', String(event.detail?.open === true)));
  auxiliary.append(mirror);
  const phone = document.getElementById('showavePhoneMirrorButton');
  if (phone) {
    phone.replaceChildren(); phone.classList.add('showave-source-rail-action');
    label(phone, 'Phone Mirror', 'phone'); auxiliary.append(phone);
  }
  auxiliary.append(customize);
  const systemSlot = document.createElement('div'); systemSlot.id = 'showave-source-system';
  systemSlot.setAttribute('role', 'menubar'); systemSlot.setAttribute('aria-label', 'System');
  const system = document.querySelector('#menus .menu-top[data-menu-label="Arena"]');
  if (system) {
    system.replaceChildren(); label(system, 'System', 'cogs');
    system.classList.add('showave-source-rail-action'); system.title = 'System menu'; systemSlot.append(system);
    // The remaining horizontal menubar needs an initial keyboard entry after
    // moving its original first item. Keep both real menu openers reachable.
    system.tabIndex = 0;
    const first = document.querySelector('#menus .menu-top'); if (first) first.tabIndex = 0;
  }
  rail.append(toggle, tools, favorites, auxiliary, systemSlot, status);
  document.body.append(rail);
  function updateRail() {
    const expanded = rail.dataset.expanded === 'true';
    document.body.dataset.showaveSourceRail = rail.hidden ? 'hidden' : expanded ? 'expanded' : 'compact';
    toggle.setAttribute('aria-expanded', String(expanded));
    toggle.setAttribute('aria-label', expanded ? 'Collapse source rail' : 'Expand source rail');
    toggle.title = expanded ? 'Collapse source rail' : 'Expand source rail';
    visibility.setAttribute('aria-expanded', String(!rail.hidden));
    visibility.setAttribute('aria-label', rail.hidden ? 'Show source sidebar' : 'Hide source sidebar');
    visibility.title = rail.hidden ? 'Show source sidebar' : 'Hide source sidebar';
    global.dispatchEvent(new CustomEvent('showave:rail-changed'));
  }
  function expand(value, focus = false) {
    rail.dataset.expanded = String(!!value);
    updateRail();
    if (focus && !rail.hidden) toggle.focus({ preventScroll: true });
  }
  function setVisible(value) {
    // The System menu is mounted outside the rail. Use its own Escape handler
    // to close it and restore focus before hiding its opener.
    if (!value && dialog) dialog.close();
    if (!value && system?.getAttribute('aria-expanded') === 'true') {
      const menu = document.getElementById(system.getAttribute('aria-controls'));
      menu?.dispatchEvent(new KeyboardEvent('keydown', { key:'Escape', bubbles:true, cancelable:true }));
    }
    if (!value && rail.contains(document.activeElement)) visibility.focus({ preventScroll: true });
    rail.hidden = !value;
    if (rail.hidden) announce('');
    updateRail();
  }
  visibility.addEventListener('click', () => setVisible(rail.hidden));
  toggle.addEventListener('click', () => expand(rail.dataset.expanded !== 'true'));
  // Focused sidebar controls keep native button activation instead of
  // bubbling Enter/Space into the Show's transport shortcuts.
  for (const button of [visibility, toggle]) {
    for (const type of ['keydown', 'keyup']) button.addEventListener(type, event => {
      if (event.key === 'Enter' || event.key === ' ') event.stopPropagation();
    });
  }
  rail.addEventListener('keydown', event => {
    if(event.key==='Enter'||event.key===' ')event.stopPropagation();
    if (event.key === 'Escape' && rail.dataset.expanded === 'true') {
      event.preventDefault(); event.stopPropagation(); expand(false, true);
    }
  });
  expand(false);
  function refreshContext() {
    const context=workspaceContext();rail.dataset.workspace=context.id||'';
    rail.setAttribute('aria-label','Sources and system · '+context.name);
    tools.setAttribute('aria-label',context.name+' source shortcuts');
    for(const button of tools.querySelectorAll('[data-source-category]')){
      const id=button.dataset.sourceCategory,capability=categoryCapability(id,context);
      button.setAttribute('aria-disabled',String(!capability.available));
      button.setAttribute('aria-pressed',String(browsedCategories.get(context.id)===id));
      button.title=capability.available?button.getAttribute('aria-label')+' · '+context.name:capability.reason;
    }
    const capability=context.id==='show'?{available:!!global.OpenLiveShowSources?.open}:context.adapter?.capability?.('add')||{available:false,reason:context.reason};
    add.setAttribute('aria-disabled',String(!capability.available));add.title=capability.available?'Add source to '+context.name:capability.reason;
    renderFavorites();refreshCustomizer?.();
  }
  global.addEventListener('showave:workspace-changed',()=>{selection++;announce('');refreshContext();});
  for(const event of ['showave:workspace-ready','showave:workspace-actions-changed','showave:sources-ready','showave:creative-ready'])global.addEventListener(event,refreshContext);
  refreshContext();
  global.OpenLiveSourceRail = Object.freeze({ browse, expand, setVisible, isVisible: () => !rail.hidden,
    width: () => rail.getBoundingClientRect().width, shortcuts:()=>pinned.slice(), catalog:shortcutCatalog,
    defaultShortcuts:()=>DEFAULT_SHORTCUTS.slice(), pinShortcut, removeShortcut, resetShortcuts, moveShortcut, openShortcut, customize:openCustomizer, ready:shortcutsReady });
})(window);
