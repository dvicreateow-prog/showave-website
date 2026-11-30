/* Durable local video bytes. Content addressing reuses imports without copying
 * entire videos into JavaScript memory. No network or automatic deletion. */
(function installVideoPlaylistStore(global) {
  'use strict';
  if (global.OpenLiveVideoPlaylistStore) return;
  const DATABASE = 'showave-video-playlist-assets-v1', STORE = 'assets', DOCUMENTS = 'documents';
  const CHUNK = 4 * 1024 * 1024, ID = /^video-v1-[a-f0-9]{64}$/;
  const cache = new WeakMap();
  let opening = null, database = null, persistenceRequested = false;
  const abortError = () => Object.assign(new Error('Saving the local videos was cancelled.'), { name: 'AbortError' });
  const check = signal => { if (signal?.aborted) throw abortError(); };
  function storageError(error) {
    if (error?.name === 'AbortError') return error;
    const quota = error?.name === 'QuotaExceededError';
    return Object.assign(new Error(quota
      ? 'There is not enough local browser storage to save these videos. Free storage or choose fewer videos; this import was not saved.'
      : 'These videos could not be saved locally. Browser storage may be unavailable or full. This import was not saved.'),
    { name: quota ? 'QuotaExceededError' : 'VideoStorageError', cause: error });
  }
  function open() {
    if (database) return Promise.resolve(database);
    if (opening) return opening;
    opening = new Promise((resolve, reject) => {
      if (!global.indexedDB) { reject(storageError(new Error('IndexedDB is unavailable.'))); return; }
      let request, settled = false;
      const timer = global.setTimeout(() => finish(null, new Error('Local video storage did not open. Close older SHOWAVE windows and retry.')), 10000);
      function finish(value, error) {
        if (settled) { value?.close(); return; } settled = true; global.clearTimeout(timer);
        if (error) reject(storageError(error)); else { database = value; value.onversionchange = () => { value.close(); if (database === value) database = null; }; resolve(value); }
      }
      try { request = global.indexedDB.open(DATABASE, 2); }
      catch (error) { finish(null, error); return; }
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE, { keyPath: 'assetId' });
        if (!request.result.objectStoreNames.contains(DOCUMENTS)) request.result.createObjectStore(DOCUMENTS, { keyPath: 'scope' });
      };
      request.onsuccess = () => finish(request.result);
      request.onerror = () => finish(null, request.error);
      request.onblocked = () => finish(null, new Error('An older SHOWAVE window is holding local video storage open.'));
    }).finally(() => { opening = null; });
    return opening;
  }
  function validName(value) { return typeof value === 'string' && value.length > 0 && value.length <= 1024 && !/[\u0000-\u001f\u007f]/.test(value); }
  function fileInfo(file) {
    if (!(file instanceof global.Blob) || !file.size || !Number.isSafeInteger(file.size)) throw new TypeError('Choose a non-empty local video file.');
    const name = validName(file.name) ? file.name : 'Video';
    const type = typeof file.type === 'string' ? file.type : '';
    if (!/^video\//i.test(type) && !((!type || type === 'application/octet-stream') && /\.(mp4|m4v|webm|mov|avi|mkv|ogv|ogg|mpg|mpeg|m2ts|mts|ts|3gp|flv|wmv)$/i.test(name)))
      throw new TypeError('Choose local video files for the playlist.');
    return { name, type, size: file.size, lastModified: Number.isSafeInteger(file.lastModified) && file.lastModified >= 0 ? file.lastModified : 0 };
  }
  const hex = bytes => Array.from(new Uint8Array(bytes), value => value.toString(16).padStart(2, '0')).join('');
  async function assetId(file, signal, onBytes) {
    check(signal);
    const prior = cache.get(file);
    if (prior) { onBytes?.(file.size); return prior; }
    if (!global.crypto?.subtle?.digest) throw storageError(new Error('Secure local video identification is unavailable.'));
    const hashes = [];
    for (let offset = 0; offset < file.size; offset += CHUNK) {
      check(signal);
      const slice = file.slice(offset, Math.min(file.size, offset + CHUNK));
      const bytes = await slice.arrayBuffer(); check(signal);
      hashes.push(hex(await global.crypto.subtle.digest('SHA-256', bytes))); check(signal); onBytes?.(slice.size);
    }
    // The chunk size and length are part of the content identity. Names, MIME
    // declarations and modification dates cannot accidentally deduplicate bytes.
    const manifest = 'SHOWAVE video asset v1\n' + CHUNK + '\n' + file.size + '\n' + hashes.join('\n');
    const id = 'video-v1-' + hex(await global.crypto.subtle.digest('SHA-256', new global.TextEncoder().encode(manifest)));
    check(signal); cache.set(file, id); return id;
  }
  function validRecord(record, id) {
    return record?.schema === 1 && record.assetId === id && ID.test(id) && record.blob instanceof global.Blob &&
      record.blob.size === record.size && Number.isSafeInteger(record.size) && record.size > 0 && validName(record.name) && typeof record.type === 'string';
  }
  async function importFiles(input, options = {}) {
    const files = Array.from(input || []), { signal, onProgress } = options;
    if (!files.length || files.length > 100) throw new RangeError('Choose between 1 and 100 videos.');
    check(signal); const info = files.map(fileInfo), totalBytes = files.reduce((sum, file) => sum + file.size, 0);
    let processedBytes = 0;
    const progress = (phase, index) => { try { onProgress?.({ phase, index, count: files.length, processedBytes, totalBytes }); } catch (_) {} };
    const refs = [];
    for (let index = 0; index < files.length; index++) {
      progress('reading', index);
      const id = await assetId(files[index], signal, count => { processedBytes += count; progress('reading', index); });
      refs.push({ assetId: id, ...info[index] });
    }
    check(signal); const db = await open(); check(signal); progress('saving', files.length);
    await new Promise((resolve, reject) => {
      let transaction, error = null, settled = false;
      const abort = () => { if (settled) return; error = abortError(); try { transaction?.abort(); } catch (_) {} };
      const finish = failure => { if (settled) return; settled = true; signal?.removeEventListener('abort', abort); failure ? reject(storageError(failure)) : resolve(); };
      try {
        transaction = db.transaction(STORE, 'readwrite');
        transaction.oncomplete = () => finish(); transaction.onabort = () => finish(error || transaction.error || new Error('Local import aborted.'));
        transaction.onerror = event => { if (!error) error = event.target?.error || transaction.error; };
        signal?.addEventListener('abort', abort, { once: true });
        const store = transaction.objectStore(STORE), seen = new Set();
        refs.forEach((ref, index) => {
          if (seen.has(ref.assetId)) return; seen.add(ref.assetId);
          const request = store.get(ref.assetId);
          request.onsuccess = () => {
            try { if (!validRecord(request.result, ref.assetId)) store.put({ schema: 1, ...ref, blob: files[index], savedAt: Date.now() }); }
            catch (failure) { error = failure; try { transaction.abort(); } catch (_) {} }
          };
        });
        if (signal?.aborted) abort();
      } catch (failure) { error = failure; try { transaction?.abort(); } catch (_) {} finish(failure); }
    });
    // Browser durability preference is best effort. The committed IndexedDB
    // transaction, never this preference request, determines import success.
    if (!persistenceRequested) {
      persistenceRequested = true;
      try { Promise.resolve(global.navigator?.storage?.persist?.()).catch(() => {}); } catch (_) {}
    }
    progress('saved', files.length); return refs;
  }
  async function records(ids, signal) {
    check(signal);
    if (ids.some(id => typeof id !== 'string' || !ID.test(id))) throw new TypeError('The saved video reference is invalid. Choose the video again.');
    const db = await open(); check(signal);
    return new Promise((resolve, reject) => {
      let tx, failure = null, settled = false; const values = [];
      const finish = error => { if (settled) return; settled = true; signal?.removeEventListener('abort', abort); error ? reject(error) : resolve(values); };
      const abort = () => { failure = abortError(); try { tx?.abort(); } catch (_) {} };
      try {
        tx = db.transaction(STORE, 'readonly');
        tx.oncomplete = () => finish(failure); tx.onabort = () => finish(failure || storageError(tx.error));
        tx.onerror = event => { failure = storageError(event.target?.error || tx.error); };
        signal?.addEventListener('abort', abort, { once: true });
        ids.forEach((id, index) => { const request = tx.objectStore(STORE).get(id); request.onsuccess = () => {
          if (!validRecord(request.result, id)) failure = Object.assign(new Error('A saved video is no longer available in this app’s local storage. Choose that video again.'), { name: 'MissingVideoAssetError', assetId: id });
          else values[index] = request.result;
        }; });
        if (signal?.aborted) abort();
      } catch (error) { finish(error); }
    });
  }
  async function read(id, options = {}) { return (await records([id], options.signal))[0]; }
  async function getFiles(input, options = {}) {
    const refs = Array.from(input || []);
    if (!refs.length || refs.length > 100) throw new RangeError('A saved playlist needs between 1 and 100 video references.');
    const values = await records(refs.map(ref => typeof ref === 'string' ? ref : ref?.assetId), options.signal);
    check(options.signal);
    return values.map((value, index) => {
      const ref = refs[index], name = typeof ref === 'object' && validName(ref.name) ? ref.name : value.name;
      return new global.File([value.blob], name, { type: value.type, lastModified: value.lastModified || 0 });
    });
  }
  function documentScope(scope) {
    if (typeof scope !== 'string' || !/^openlive\.studio\.v1(?::[a-zA-Z0-9_-]{1,160})?$/.test(scope)) throw new TypeError('Choose a valid Studio recovery scope.');
    return scope;
  }
  function documentJSON(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError('The playlist recovery document must be an object.');
    const text = JSON.stringify(value, (_key, item) => {
      if (item === undefined || typeof item === 'function' || typeof item === 'symbol' || typeof item === 'bigint') throw new TypeError('Playlist recovery accepts only ordinary JSON values.');
      if (item && typeof item === 'object' && !Array.isArray(item) && Object.getPrototypeOf(item) !== Object.prototype && Object.getPrototypeOf(item) !== null) throw new TypeError('Video bytes and browser handles belong in the media store, not the recovery document.');
      return item;
    });
    if (new global.TextEncoder().encode(text).byteLength > 8 * 1024 * 1024) throw new RangeError('The playlist recovery document is too large to save.');
    return text;
  }
  async function documentOperation(scope, action, value, options = {}) {
    documentScope(scope); check(options.signal);
    const json = action === 'save' ? documentJSON(value) : null;
    const db = await open(); check(options.signal);
    return new Promise((resolve, reject) => {
      let tx, result = null, failure = null, settled = false;
      const finish = error => {
        if (settled) return; settled = true; options.signal?.removeEventListener('abort', abort);
        if (error) reject(error.name === 'AbortError' ? error : Object.assign(new Error('The playlist recovery document could not be ' + (action === 'read' ? 'read' : 'saved') + ' in local storage. ' + (action === 'read' ? 'Try reopening SHOWAVE.' : 'The previous saved document is unchanged.')), { name: error.name || 'VideoStorageError', cause: error }));
        else resolve(result);
      };
      const abort = () => { failure = abortError(); try { tx?.abort(); } catch (_) {} };
      try {
        tx = db.transaction(DOCUMENTS, action === 'read' ? 'readonly' : 'readwrite');
        tx.oncomplete = () => finish(); tx.onabort = () => finish(failure || tx.error || new Error('Recovery storage aborted.'));
        tx.onerror = event => { if (!failure) failure = event.target?.error || tx.error; };
        options.signal?.addEventListener('abort', abort, { once: true }); const store = tx.objectStore(DOCUMENTS);
        if (action === 'save') { store.put({ schema: 1, scope, json, savedAt: Date.now() }); result = JSON.parse(json); }
        else if (action === 'remove') store.delete(scope);
        else { const request = store.get(scope); request.onsuccess = () => {
          if (!request.result) return;
          try { if (request.result.schema !== 1 || typeof request.result.json !== 'string') throw new Error('Invalid saved playlist recovery document.'); result = JSON.parse(request.result.json); }
          catch (error) { failure = error; try { tx.abort(); } catch (_) {} }
        }; }
        if (options.signal?.aborted) abort();
      } catch (error) { failure = error; try { tx?.abort(); } catch (_) {} finish(error); }
    });
  }
  async function listDocuments(options = {}) {
    check(options.signal); const db = await open(); check(options.signal);
    return new Promise((resolve, reject) => {
      let tx, failure = null, settled = false; const documents = [];
      const finish = error => { if (settled) return; settled = true; options.signal?.removeEventListener('abort', abort); error ? reject(error) : resolve(documents); };
      const abort = () => { failure = abortError(); try { tx?.abort(); } catch (_) {} };
      try {
        tx = db.transaction(DOCUMENTS, 'readonly');
        tx.oncomplete = () => finish(); tx.onabort = () => finish(failure || storageError(tx.error));
        tx.onerror = event => { if (!failure) failure = storageError(event.target?.error || tx.error); };
        options.signal?.addEventListener('abort', abort, { once: true });
        const request = tx.objectStore(DOCUMENTS).openCursor(); request.onsuccess = () => {
          const cursor = request.result; if (!cursor) return; const record = cursor.value;
          try { documentScope(record.scope); if (record.schema === 1 && typeof record.json === 'string') documents.push({ scope: record.scope, value: JSON.parse(record.json), savedAt: record.savedAt }); } catch (_) { /* Ignore one damaged recovery document; preserve its bytes. */ }
          cursor.continue();
        };
        if (options.signal?.aborted) abort();
      } catch (error) { finish(error); }
    });
  }
  global.OpenLiveVideoPlaylistStore = Object.freeze({ importFiles, read, get: read, getFiles,
    saveDocument: (scope, value, options) => documentOperation(scope, 'save', value, options),
    readDocument: (scope, options) => documentOperation(scope, 'read', null, options),
    removeDocument: (scope, options) => documentOperation(scope, 'remove', null, options),
    listDocuments,
    databaseName: DATABASE, validAssetId: id => typeof id === 'string' && ID.test(id) });
})(window);
