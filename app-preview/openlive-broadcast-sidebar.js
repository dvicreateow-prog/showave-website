/* The shared sidebar delegates to the active Broadcast scene, never the Show. */
(function installBroadcastSidebar(global) {
  'use strict';
  if (global.OpenLiveBroadcastSidebar) return;
  const creativeNames = ['Edit','Replace','Stroke','Corners','Crop','Flip','Animate','Transparency','Position','Eraser','BG remover','Undo','Redo'];
  function mount({studio, getState, openSource, openArtwork, openLibrary, getCreative, document:doc=global.document}) {
    if (!studio || typeof studio.scenes !== 'function') return null;
    let signature = '', queued = false, destroyed = false;
    const state = () => getState() || {};
    function sceneReason() {
      const current = state();
      if (!current.enabled) return 'Return to Broadcast Studio Preview to add or edit sources.';
      if (!current.scene || !studio.scenes().includes(current.scene)) return 'Select a Broadcast Preview scene first.';
      if (current.scene.layoutPending) return 'Choose a layout for the Broadcast Preview scene first.';
      return '';
    }
    const creativeButton = name => [...(doc.getElementById('creativeToolbar')?.querySelectorAll('button[aria-label]') || [])]
      .find(button => button.getAttribute('aria-label') === name);
    function creativeCatalog() {
      const unavailable = sceneReason(), root = doc.getElementById('creativeToolbar');
      return creativeNames.map(name => {
        const button = creativeButton(name), reason = unavailable || (!getCreative() || !button || root?.hidden
          ? 'Select a picture source or artwork layer in Broadcast Preview.'
          : button.disabled ? button.title || 'This tool is unavailable for the selected Broadcast layer.' : '');
        return {name, available:!reason, reason};
      });
    }
    function sourceCatalog() {
      const reason = sceneReason(), picker = global.OpenLiveSourcePicker;
      return (picker?.catalog || []).map(item => ({...item, type:item.sourceType || item.id,
        available:!reason && !picker.availability?.(item), reason:reason || picker.availability?.(item) || ''}));
    }
    function effectReason() {
      const reason = sceneReason(); if (reason) return reason;
      const current = state(), selected = current.selection, row = selected?.row;
      const index = row?.index ?? (selected?.key?.startsWith('source:') ? Number(selected.key.slice(7)) : null);
      const slot = Number.isInteger(index) ? current.scene?.slots?.[index] : null;
      if (selected?.scene !== current.scene || !slot || row && !row.slot) return 'Select a picture source in Broadcast Preview to edit effects.';
      if (slot.locked) return 'Unlock this Broadcast source to edit its effects.';
      const source = studio.sources.get(slot.sourceId);
      if (!source) return 'The selected Broadcast source is no longer available.';
      if (source.audioOnly) return 'Audio-only sources have no video effects.';
      if (current.scene.fullTemplateId || current.scene.svgParts?.some(part => part.sourceSlot === index))
        return 'Select an independent Broadcast picture source to add this effect.';
      return '';
    }
    function libraryCatalog(kind) {
      const reason = kind === 'effect' ? effectReason() : sceneReason();
      const rows = global.OpenLiveEffects?.[kind === 'effect' ? 'effectCatalog' : 'generatorCatalog']?.() || [];
      return rows.map(item => ({...item, available:item.available !== false && !reason, reason:reason || item.reason || ''}));
    }
    function capability(kind, name) {
      if (kind === 'category' || kind === 'add') {
        const reason = sceneReason(); return {available:!reason, reason};
      }
      const rows = kind === 'source' ? sourceCatalog() : kind === 'creative' ? creativeCatalog() : libraryCatalog(kind);
      return rows.find(item => (item.type || item.name || item.id) === name) || {available:false, reason:'This tool is not available in Broadcast.'};
    }
    function requireCapability(kind, name) {
      const item = capability(kind, name); if (!item.available) throw Error(item.reason); return item;
    }
    async function open({kind='add', name, isCurrent=()=>true}={}) {
      if (!isCurrent()) return false;
      if (kind === 'creative') getCreative()?.refresh();
      const item = requireCapability(kind, name), current = state();
      if (kind === 'source' && item.artworkView) return openArtwork(item.artworkView, {scene:current.scene});
      if (kind === 'source' || kind === 'add') return openSource({type:kind === 'source' ? name : '', scene:current.scene, isCurrent});
      if (kind === 'creative') { getCreative().open(name); return true; }
      if (kind === 'effect' || kind === 'generator') return openLibrary(kind === 'effect' ? 'effects' : 'generators', name);
      return false;
    }
    async function browse(category, {isCurrent=()=>true}={}) {
      if (!isCurrent()) return false;
      requireCapability('category', category);
      if (category === 'generators') return openLibrary('generators');
      const filter = {files:'files', sources:'all', capture:'capture', video:'video', audio:'audio'}[category];
      if (!filter) throw Error('This source category is not available in Broadcast.');
      return openSource({category:filter, scene:state().scene, isCurrent});
    }
    function notify() {
      if (destroyed) return;
      const current = state(), next = JSON.stringify([current.scene?.id, current.selection?.key, sceneReason(), effectReason(), creativeCatalog()]);
      if (next === signature) return;
      signature = next;
      global.dispatchEvent(new CustomEvent('showave:workspace-actions-changed'));
      try { if (global.parent !== global) global.parent.dispatchEvent(new global.parent.CustomEvent('showave:workspace-actions-changed', {detail:{id:'broadcast'}})); } catch (_) {}
    }
    const observer = new MutationObserver(() => {
      if (queued || destroyed) return; queued = true;
      queueMicrotask(() => { queued = false; notify(); });
    });
    for (const id of ['creativeToolbar','workflowSources','sceneWorkflowStatus']) {
      const node = doc.getElementById(id); if (node) observer.observe(node, {attributes:true, childList:true, subtree:true, characterData:true});
    }
    const studioWorkspace = doc.getElementById('workspaceStudio');
    if (studioWorkspace) observer.observe(studioWorkspace, {attributes:true,attributeFilter:['hidden']});
    const api = Object.freeze({label:'Broadcast', browse, open, capability, sourceCatalog, creativeCatalog,
      generatorCatalog:()=>libraryCatalog('generator'), effectCatalog:()=>libraryCatalog('effect')});
    global.OpenLiveWorkspaceActions = api;
    global.addEventListener('pagehide', () => { destroyed = true; observer.disconnect(); if (global.OpenLiveWorkspaceActions === api) delete global.OpenLiveWorkspaceActions; }, {once:true});
    notify(); return api;
  }
  global.OpenLiveBroadcastSidebar = Object.freeze({mount});
})(window);
