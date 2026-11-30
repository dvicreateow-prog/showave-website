(function installWorkspaceTools(global) {
  'use strict';
  if (global.OpenLiveWorkspaceTools || !document.getElementById('menubar')) return;
  const host = global.OpenLiveWorkspaceHost;
  const catalog = [
    ['show','Show Grid','Clips, layers and live Show output','layers',true],
    ['broadcast','Broadcast','Scenes, cameras and streaming','camera',true],
    ['timeline','Timeline','Arrange media over time','timeline',true],
    ['forge','Forge','Build effects and generators','nodes',true],
    ['map','Map','Map your Show onto displays','map',true],
    ['grid','Grid Tool','Plan LED walls, signal routes and power','gridwall',true],
    ['stage','Stage','Build stages, venues and lighting in 3D','stage',true],
    ['book-studio','Book Studio','Design and present books','book',true],
    ['encode','Encode','Convert and prepare media','film',true],
    ['signing','Sign','Certificates, signing ceremonies and launches','signing',true],
    ['chaser','Chaser','Build and play lighting and screen sequences','animate'],
    ['gsl5','GSL5 Lighting Library','Lighting fixtures and output in its own window','lighting',false,'gsl5.html'],
    ['media-manager','Media Manager','Find and manage the media in your Show','folder'],
    ['fixture-editor','Fixture Editor','Create and edit lighting fixtures','edit'],
    ['encoder-editor','Encoder Editor','Configure encoding profiles','sliders'],
    ['presets','Presets','Manage reusable settings','playlist'],
    ['envelope-editor','Envelope Editor','Edit animation envelopes','performance'],
    ['shortcuts','Shortcuts','Keyboard, MIDI and OSC shortcuts','keyboard'],
    ['preferences','Preferences','Audio, video and system settings','gear']
  ].map(([id,title,description,icon,fixed=false,file=null]) => Object.freeze({id,title,description,icon,fixed,file}));
  const byId = new Map(catalog.map(item => [item.id,item]));
  const menu = document.getElementById('menubar'), tabs = document.getElementById('showave-workspace-tabs');
  const icons = name => {
    const api=global.OpenLiveControlIcons, key=api?.has(name)?name:'grid';
    if (!api?.has(key)) return null;
    const svg=api.create(key,document);svg.setAttribute('aria-hidden','true');return svg;
  };
  function renderTabIcons() {
    for (const tab of tabs.querySelectorAll('button[data-workspace]')) {
      const tool = byId.get(tab.dataset.workspace);
      if (!tool || tab.querySelector('.showave-control-icon')) continue;
      const glyph = icons(tool.icon);
      if (glyph) {
        tab.setAttribute('aria-label', tool.title);
        const label = document.createElement('span');
        label.className = 'showave-workspace-tab-label'; label.textContent = tool.title;
        tab.replaceChildren(glyph, label);
      }
    }
  }
  /* Workspace names. Only the workspace in use shows its name; the others are pictures, and pointing at one
     shows its name as a tip. When even that one name does not fit, the row is pictures only. This is the same
     in every workspace (the user, 2026-11-26). A first version also showed every name on a wide row; in tools
     with a short menu bar that widened the row into the tool's own title, so it is gone. */
  let fitQueued = false, showRowLeft = 0;
  /* The row starts where it starts in Show Grid, in every workspace. A tool whose own menus are lifted into the
     bar has a shorter menu zone, so the row used to jump sideways from app to app. The tool's slot is widened to
     match: --showave-row-slot is the slot width that puts the row at its Show Grid place. */
  function placeRow() {
    const root = document.documentElement, slot = document.getElementById('showave-tool-slot');
    const lifted = root.hasAttribute('data-showave-tool-bar'), left = Math.round(tabs.getBoundingClientRect().left);
    if (global.innerWidth <= 840) return;
    if (!lifted) { showRowLeft = left; return; }
    if (!showRowLeft || !slot) return;
    const want = Math.max(0, Math.round(showRowLeft - left + slot.getBoundingClientRect().width));
    if (Math.abs(want - (parseFloat(root.style.getPropertyValue('--showave-row-slot')) || 0)) >= 1) root.style.setProperty('--showave-row-slot', want + 'px');
  }
  function fitTabLabels() {
    if (fitQueued) return;
    fitQueued = true;
    requestAnimationFrame(() => {
      fitQueued = false;
      placeRow();
      for (const mode of ['current','none']) {
        if (tabs.dataset.labels !== mode) tabs.dataset.labels = mode;
        if (mode === 'none' || tabs.scrollWidth <= tabs.clientWidth + 1) break;
      }
      /* A lifted tool's own title sits after the row: let the tool bar hide it if the named tab now reaches it. */
      try { global.OpenLiveToolBar?.apply?.(); } catch (_) {}
    });
  }
  function refreshTabs() { renderTabIcons(); fitTabLabels(); }
  global.addEventListener('showave:workspace-tabs-changed', refreshTabs);
  global.addEventListener('showave:workspace-ready', fitTabLabels);
  if (global.ResizeObserver) new ResizeObserver(fitTabLabels).observe(tabs);
  new MutationObserver(fitTabLabels).observe(tabs, { subtree:true, attributes:true, attributeFilter:['aria-current'] });
  new MutationObserver(fitTabLabels).observe(document.documentElement, { attributes:true, attributeFilter:['data-showave-tool-bar'] });
  refreshTabs();
  tabs.addEventListener('wheel', event => {
    if (event.ctrlKey || event.shiftKey || event.deltaX || !event.deltaY || tabs.scrollWidth <= tabs.clientWidth) return;
    const before = tabs.scrollLeft;
    tabs.scrollLeft += event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? tabs.clientWidth : 1);
    if (tabs.scrollLeft !== before) event.preventDefault();
  }, { passive:false });
  function button(text, icon) {
    const element=document.createElement('button');element.type='button';
    for(const type of ['keydown','keyup'])element.addEventListener(type,event=>{if(event.key===' '||event.key==='Enter')event.stopPropagation();});
    const svg=icon&&icons(icon);if(svg)element.append(svg);
    const label=document.createElement('span');label.textContent=text;element.append(label);return element;
  }
  const pinnedTools=document.createElement('nav');pinnedTools.id='showave-pinned-tools';pinnedTools.setAttribute('aria-label','Pinned tools');pinnedTools.hidden=true;
  const browse=button('Tools','grid');browse.id='showave-workspace-tools-button';browse.title='Browse all tools and pin them to the top bar';browse.setAttribute('aria-label','Browse all tools');browse.setAttribute('aria-haspopup','dialog');browse.setAttribute('aria-expanded','false');
  const anchor=document.getElementById('showave-panels-button')||menu.querySelector('.mb-right');menu.insertBefore(pinnedTools,anchor);menu.insertBefore(browse,anchor);
  const status=document.createElement('p');status.id='showave-workspace-tools-status';status.setAttribute('role','status');status.hidden=true;menu.append(status);
  let pins=[],storageError='',dbPromise=null,queue=Promise.resolve(),dialog=null;
  function announce(text){status.textContent=text;status.hidden=!text;}
  function database(){
    if(dbPromise)return dbPromise;
    dbPromise=new Promise((resolve,reject)=>{
      if(!global.indexedDB){reject(Error('This device cannot save pinned tools.'));return;}
      let settled=false;
      const done=(error,db)=>{if(settled){db?.close();return;}settled=true;clearTimeout(timer);error?reject(error):resolve(db);};
      const timer=setTimeout(()=>done(Error('Tool preferences are busy. Close another settings window and retry.')),5000);
      try{const request=global.indexedDB.open('showave-workspace-tools-v1',1);request.onupgradeneeded=()=>request.result.createObjectStore('preferences');request.onsuccess=()=>{const db=request.result;db.onversionchange=()=>{db.close();dbPromise=null;};done(null,db);};request.onerror=()=>done(Error('Saved tools could not be opened.'));}catch(_){done(Error('Saved tools could not be opened.'));}
    }).catch(error=>{dbPromise=null;throw error;});return dbPromise;
  }
  async function storage(value){
    const db=await database(),writing=value!==undefined;
    return new Promise((resolve,reject)=>{let result,tx;try{
      tx=db.transaction('preferences',writing?'readwrite':'readonly');const store=tx.objectStore('preferences');const request=writing?store.put(value,'tools'):store.get('tools');request.onsuccess=()=>result=request.result;
      tx.oncomplete=()=>resolve(writing?value:result);tx.onabort=()=>reject(Error(writing?'Pinned tools could not be saved. Your previous choices are unchanged.':'Pinned tools could not be read.'));tx.onerror=()=>{};
    }catch(_){try{tx?.abort();}catch(_){}reject(Error('Pinned tools could not be saved. Your previous choices are unchanged.'));}});
  }
  function valid(ids){return Array.isArray(ids)&&ids.length<=catalog.length&&new Set(ids).size===ids.length&&ids.every(id=>byId.has(id)&&!byId.get(id).fixed);}
  function renderPins(){
    for(const route of (host?.routes||[]).filter(route=>route.utility))host?.setPinned?.(route.id,pins.includes(route.id));
    pinnedTools.replaceChildren();
    for(const id of pins){const item=byId.get(id);if(!item.file)continue;
      const control=button(item.title,item.icon);control.dataset.showaveTool=id;control.title=item.title;control.setAttribute('aria-label',item.title);control.addEventListener('click',()=>void open(id).catch(error=>announce(error.message)));pinnedTools.append(control);
    }
    pinnedTools.hidden=!pinnedTools.children.length;renderPanelPin();
    global.dispatchEvent(new CustomEvent('showave:tool-pins-changed',{detail:{pins:pins.slice()}}));
  }
  async function load(){try{const saved=await storage(),kept=saved&&Array.isArray(saved.pins)?saved.pins.filter(id=>!byId.get(id)?.fixed):saved?.pins;if(saved!==undefined&&(!saved||saved.version!==1||!valid(kept)))throw Error('Saved tool pins are unreadable. Use Reset pins in Tools to restore the defaults.');pins=kept?.slice()||[];storageError='';renderPins();}catch(error){storageError=error.message;announce(storageError);}return pins.slice();}
  const ready=load();
  function change(update,reset=false){const work=queue.catch(()=>{}).then(async()=>{await ready;if(storageError&&!reset)throw Error(storageError);const next=update(pins.slice());if(!valid(next))throw Error('Choose a tool from this list.');await storage({version:1,pins:next});pins=next;storageError='';renderPins();announce('');return pins.slice();});queue=work;return work;}
  const pin=id=>byId.get(id)?.fixed?Promise.resolve(pins.slice()):change(ids=>ids.includes(id)?ids:[...ids,id]);
  const unpin=id=>change(ids=>ids.filter(value=>value!==id));
  const reset=()=>change(()=>[],true);
  async function open(id){
    const item=byId.get(id);if(!item)throw Error('Choose a tool from this list.');
    dialog?.close();global.OpenLiveStartSplash?.hideSplash();
    if(!item.file){if(!host)throw Error('The workspace is still starting.');return host.activate(id);}
    if(typeof global.__openliveOpenPanel!=='function')throw Error('The tools are still starting.');
    // Keep GSL5's existing single external owner and its click gesture.
    if(id!=='gsl5')void host?.activate('show');
    return global.__openliveOpenPanel(item.file);
  }
  let panelPin=null;
  function panelItem(){const file=document.querySelector('#dlgPanel .panel-dialog')?.dataset.panel;return catalog.find(item=>(item.file||host?.routes.find(route=>route.id===item.id)?.route)===file);}
  function renderPanelPin(){
    const bar=document.querySelector('#dlgPanel .fw-title');if(!bar)return;
    if(!panelPin){panelPin=button('Pin to top bar','pin');panelPin.id='showave-panel-pin';panelPin.className='panel-pop';bar.insertBefore(panelPin,document.getElementById('panelPop'));panelPin.addEventListener('click',()=>{const item=panelItem();if(!item||panelPin.disabled)return;panelPin.disabled=true;(pins.includes(item.id)?unpin(item.id):pin(item.id)).catch(error=>announce(error.message)).finally(renderPanelPin);});}
    const item=panelItem();panelPin.hidden=!item||item.fixed;panelPin.disabled=false;
    const selected=item&&pins.includes(item.id),label=selected?'Unpin from top bar':'Pin to top bar';panelPin.querySelector('span').textContent=label;panelPin.setAttribute('aria-label',label);panelPin.setAttribute('aria-pressed',String(!!selected));panelPin.title=selected?'Keep this tool available in Tools':'Remember this tool in the top bar';
    const svg=icons(selected?'pin-off':'pin');if(svg){panelPin.querySelector('svg')?.remove();panelPin.prepend(svg);}
  }
  function show(opener=browse){
    if(dialog?.open){dialog.querySelector('input').focus();return;}
    const surface=document.createElement('dialog');dialog=surface;surface.id='showave-workspace-tools-dialog';surface.setAttribute('aria-labelledby','showave-workspace-tools-title');
    const node=(tag,parent,text)=>{const el=document.createElement(tag);if(text)el.textContent=text;parent.append(el);return el;};
    const header=node('header',surface),title=node('h2',header,'Tools');title.id='showave-workspace-tools-title';const close=button('Close');header.append(close);close.onclick=()=>surface.close();
    node('p',surface,'Open a workspace or utility, or pin it to the top bar for next time. The main workspaces stay available.');
    const search=node('input',surface);search.type='search';search.placeholder='Find a tool';search.setAttribute('aria-label','Find tools');
    const list=node('div',surface);list.className='showave-tools-list';const feedback=node('p',surface);feedback.className='showave-tools-feedback';feedback.setAttribute('role','status');feedback.textContent=storageError;
    const footer=node('footer',surface),restore=button('Reset pins','reset'),done=button('Done');footer.append(restore,done);done.onclick=()=>surface.close();let busy=false;
    async function run(work){if(busy)return;busy=true;feedback.textContent='Saving pins…';surface.setAttribute('aria-busy','true');render();try{await work();feedback.textContent='Pinned tools saved on this device.';}catch(error){feedback.textContent=error.message;}finally{busy=false;surface.removeAttribute('aria-busy');if(dialog===surface){render();search.focus();}}}
    function render(){
      list.replaceChildren();const query=search.value.trim().toLowerCase();let count=0;
      for(const item of catalog){if(![item.title,item.description].join(' ').toLowerCase().includes(query))continue;count++;
        const row=node('div',list);row.className='showave-tool-row';row.dataset.toolId=item.id;const svg=icons(item.icon);if(svg)row.append(svg);
        const info=node('div',row);info.className='showave-tool-info';node('strong',info,item.title);node('span',info,item.description);
        const launch=button('Open');launch.setAttribute('aria-label','Open '+item.title);launch.disabled=busy;launch.onclick=()=>void open(item.id).catch(error=>announce(error.message));row.append(launch);
        const selected=item.fixed||pins.includes(item.id),toggle=button(item.fixed?'Always shown':selected?'Pinned':'Pin',item.fixed?null:selected?'pin-off':'pin');toggle.className='showave-tool-pin';toggle.disabled=busy||item.fixed;toggle.setAttribute('aria-label',item.fixed?item.title+' is always available':(selected?'Unpin ':'Pin ')+item.title+(selected?' from top bar':' to top bar'));toggle.setAttribute('aria-pressed',String(selected));toggle.onclick=()=>void run(()=>selected?unpin(item.id):pin(item.id));row.append(toggle);
      }
      if(!count)node('p',list,'No matching tools. Try another search.');restore.disabled=busy||!pins.length&&!storageError;
    }
    search.oninput=render;restore.onclick=()=>void run(reset);
    const onPins=()=>{if(dialog===surface)render();};global.addEventListener('showave:tool-pins-changed',onPins);
    surface.addEventListener('close',()=>{global.removeEventListener('showave:tool-pins-changed',onPins);surface.remove();if(dialog===surface)dialog=null;browse.setAttribute('aria-expanded','false');(opener?.isConnected?opener:browse).focus();});
    for(const type of ['keydown','keyup','keypress'])surface.addEventListener(type,event=>event.stopPropagation());
    menu.append(surface);browse.setAttribute('aria-expanded','true');render();surface.showModal();search.focus();ready.then(()=>{if(dialog===surface){feedback.textContent=storageError;render();}});
  }
  browse.addEventListener('click',()=>show(browse));
  for(const type of ['keydown','keyup'])browse.addEventListener(type,event=>{if(event.key===' '||event.key==='Enter')event.stopPropagation();});
  global.addEventListener('showave:workspace-pin-request',event=>{const {id,pinned}=event.detail||{};if(!byId.has(id)||byId.get(id).fixed)return;void(pinned?pin(id):unpin(id)).catch(error=>announce(error.message));});
  const panel=document.querySelector('#dlgPanel .panel-dialog');if(panel)new MutationObserver(renderPanelPin).observe(panel,{attributes:true,attributeFilter:['data-panel']});
  renderPanelPin();
  global.OpenLiveWorkspaceTools=Object.freeze({ready,pins:()=>pins.slice(),pin,unpin,reset,open,show,catalog:()=>catalog.slice()});
})(window);
