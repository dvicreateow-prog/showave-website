/* Reconnect durable playlist documents to the session-only Studio chooser.
 * Only local draft identity is recovered; output routes always start empty. */
(function installPlaylistDraftRecovery(global) {
  'use strict';
  if (global.OpenLiveVideoPlaylistDraftRecovery) return;
  let pending = null;
  async function restore() {
    if (pending) return pending;
    pending = (async () => {
      const assets = global.OpenLiveVideoPlaylistStore, drafts = global.OpenLiveStudioDrafts;
      if (!assets?.listDocuments || !drafts?.createStore) return 0;
      const storage = global.localStorage, catalog = drafts.createStore(storage), documents = await assets.listDocuments();
      let count = 0;
      for (const entry of documents) {
        const match = /^openlive\.studio\.v1:([a-zA-Z0-9_-]{8,80})$/.exec(entry.scope);
        if (!match || !entry.value?.sourceDefinitions?.some(source => source.sourceType === 'video-slideshow' &&
          Array.isArray(source.config?.items) && (source.config.items.length > 0 || source.config.version === 2) && source.config.items.every(item => assets.validAssetId(item.assetId)))) continue;
        const id = match[1], saved = entry.value.playlistDraft || {}, names = catalog.keys(id);
        const title = typeof saved.title === 'string' && saved.title.trim() ? saved.title.trim().slice(0, 200) : 'Recovered video playlist';
        const mode = saved.mode === 'live' ? 'live' : 'record';
        const createdAt = Number.isFinite(saved.createdAt) && saved.createdAt >= 0 ? saved.createdAt : Number.isFinite(entry.savedAt) ? entry.savedAt : Date.now();
        const rows = [
          [names.info, { cardId: id, title, description: '', tags: [], privacy: '', language: '', thumbnail: '', thumbnailName: '', thumbnailWidth: 0, thumbnailHeight: 0, thumbnailBytes: 0, categories: {}, channelDetails: {}, uniqueDetails: false, titleCleared: false }],
          [names.run, { mode, profile: '1080p30', cloud: false, local: mode === 'record', clipping: false }],
          [names.routes, []],
          [names.manifest, { schema: 'openlive.studio-draft/1', id, title, description: '', mode, createdAt }]
        ];
        const written = [];
        try {
          for (const [key, value] of rows) {
            if (storage.getItem(key) !== null) continue;
            const text = JSON.stringify(value); storage.setItem(key, text); written.push({ key, text });
          }
          if (written.length) count++;
        } catch (error) {
          // Keep pre-existing session values and roll back only this helper's
          // newly written identity fields. The durable playlist is untouched.
          for (const { key, text } of written.reverse()) if (storage.getItem(key) === text) storage.removeItem(key);
          throw error;
        }
      }
      return count;
    })().catch(error => { pending = null; throw error; });
    return pending;
  }
  global.OpenLiveVideoPlaylistDraftRecovery = Object.freeze({ restore });
})(window);
