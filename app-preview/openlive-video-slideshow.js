/* An ordered local-video playlist. Every Preview/Programme runtime owns its
 * decoder, capture tracks and object URL; saved scenes contain stable asset references. */
(function installVideoSlideshow(global) {
  'use strict';
  if (global.OpenLiveVideoSlideshow) return;
  const owners = new WeakMap();
  let idSequence = 0;
  const makeId = () => global.crypto?.randomUUID?.() || 'video-' + Date.now().toString(36) + '-' + (++idSequence).toString(36);
  const aborted = () => Object.assign(Error('Video Slide Show preparation cancelled.'), { name: 'AbortError' });
  const progress = (environment, value) => { try { environment.onProgress?.(value); } catch (_) {} };
  const isVideo = file => {
    const type = String(file?.type || '').toLowerCase();
    return /^video\//.test(type) || (!type || type === 'application/octet-stream') && /\.(mp4|m4v|webm|mov|avi|mkv|ogv|ogg|mpg|mpeg|m2ts|mts|ts|3gp|flv|wmv)$/i.test(String(file?.name || ''));
  };
  function normalize(config = {}) {
    if (config.loop !== undefined && typeof config.loop !== 'boolean') throw Error('Choose whether the Video Slide Show loops.');
    const input = config.files ?? config.fileNames ?? [];
    if (!Array.isArray(input) && typeof input?.[Symbol.iterator] !== 'function') throw Error('Choose an ordered list of local video files.');
    const names = Array.from(input, file => typeof file === 'string' ? file : String(file?.name || 'Video'));
    if (names.length > 100) throw Error('Choose up to 100 videos for the Video Slide Show.');
    const inputItems = config.items === undefined ? names.map(fileName => ({ fileName })) : config.items;
    if (!Array.isArray(inputItems) || inputItems.length > 100) throw Error('Choose up to 100 videos for the Video Slide Show.');
    const ids = new Set();
    const number = (value, fallback, min, max, name) => {
      const result = value == null ? fallback : Number(value);
      if (!Number.isFinite(result) || result < min || result > max) throw Error('Choose a valid ' + name + '.');
      return result;
    };
    const items = inputItems.map((item, index) => {
      if (!item || typeof item !== 'object') throw Error('A playlist item is invalid.');
      const id = item.id === undefined ? makeId() : item.id;
      if (typeof id !== 'string' || !id || id.length > 128 || /[\u0000-\u001f\u007f]/.test(id) || ids.has(id)) throw Error('Each playlist item needs a unique ID.'); ids.add(id);
      const assetId = item.assetId === undefined ? '' : item.assetId;
      if (typeof assetId !== 'string' || assetId !== '' && !/^video-v1-[a-f0-9]{64}$/.test(assetId)) throw Error('This saved video reference is invalid.');
      const fileName = String(item.fileName ?? item.file?.name ?? names[index] ?? 'Video');
      if (!fileName || fileName.length > 1024 || /[\u0000-\u001f\u007f]/.test(fileName)) throw Error('Choose a valid video filename.');
      if (item.muted !== undefined && typeof item.muted !== 'boolean') throw Error('Choose whether the video is muted.');
      const trimIn = number(item.trimIn, 0, 0, 604800, 'trim start');
      const trimOut = item.trimOut == null ? null : number(item.trimOut, null, trimIn + .01, 604800, 'trim end');
      const transition = item.transition || 'cut';
      if (!['cut', 'fade'].includes(transition)) throw Error('Choose Cut or Fade between videos.');
      return { id, assetId, fileName,
        trimIn, trimOut, rate: number(item.rate, 1, .25, 2, 'playback speed'), volume: number(item.volume, 1, 0, 2, 'video volume'), muted: item.muted === true,
        transition, transitionMs: number(item.transitionMs, 500, 0, 2000, 'fade duration') };
    });
    return { version: 2, items, fileNames: items.map(item => item.fileName), loop: config.loop !== false,
      currentItemId: items.some(item => item.id === config.currentItemId) ? config.currentItemId : items[0]?.id || null };
  }
  async function resolvePlaylist(properties, signal, environment) {
    const config = normalize(properties), supplied = Array.from(properties.files || []), store = environment.store || global.OpenLiveVideoPlaylistStore;
    progress(environment, { phase: 'checking', index: 0, count: config.items.length, percent: 0, message: 'Checking ' + config.items.length + ' videos…' });
    const files = config.items.map((item, index) => properties.items?.[index]?.file || supplied[index] || null);
    const imports = [], positions = [];
    for (let index = 0; index < files.length; index++) {
      const file = files[index];
      if (file && (!(file instanceof global.Blob) || !file.size || !isVideo(file))) throw Error('Choose local video files for the Video Slide Show.');
      if (file && !config.items[index].assetId) { imports.push(file); positions.push(index); }
    }
    if (imports.length && store?.importFiles) {
      const refs = await store.importFiles(imports, { signal, onProgress: value => {
        const at = positions[Math.min(value.index, positions.length - 1)] ?? 0;
        const percent = value.phase === 'saved' ? 85 : value.phase === 'saving' ? 70 : value.totalBytes > 0 ? Math.min(70, Math.floor(value.processedBytes / value.totalBytes * 70)) : null;
        const message = value.phase === 'reading' ? 'Reading video ' + (at + 1) + ' of ' + config.items.length + ': ' + config.items[at].fileName : value.phase === 'saving' ? 'Saving videos on this device…' : 'Videos saved. Preparing the first picture…';
        progress(environment, { ...value, index: at, count: config.items.length, percent, message });
      } });
      refs.forEach((ref, i) => { config.items[positions[i]].assetId = ref.assetId; });
    }
    const missing = config.items.map((item, index) => !files[index] ? index : -1).filter(index => index >= 0);
    if (missing.length) {
      if (!store?.getFiles || missing.some(index => !config.items[index].assetId)) throw Error('Choose the missing local videos again.');
      progress(environment, { phase: 'restoring', index: 0, count: config.items.length, percent: imports.length ? 85 : 0, message: 'Opening ' + missing.length + ' saved videos…' });
      const loaded = await store.getFiles(missing.map(index => ({ assetId: config.items[index].assetId, name: config.items[index].fileName })), { signal });
      missing.forEach((index, i) => { files[index] = loaded[i]; });
    }
    if (signal?.aborted) throw aborted();
    if (files.some(file => !(file instanceof global.Blob) || !file.size || !isVideo(file))) throw Error('A saved video is missing or cannot be opened.');
    return { config, files };
  }
  async function acquire(properties = {}, signal, environment = {}) {
    if (signal?.aborted) throw aborted();
    environment = { ...environment, onProgress: environment.onProgress || properties._onProgress };
    const resolved = await resolvePlaylist(properties, signal, environment);
    let files = resolved.files;
    if (!files.length && !(properties.version === 2 && Array.isArray(properties.items) && properties.items.length === 0)) throw Error('Choose 1–100 local video files for the Video Slide Show.');
    const doc = environment.document || global.document, urls = environment.urls || global.URL;
    const clock = environment.clock || global;
    // A partial injected clock (the source adapter supplies interval wrappers)
    // must not become the receiver of native Window timeout functions.
    const timerCall = (name, ...args) => {
      const owner = typeof clock[name] === 'function' ? clock : global;
      return owner[name].apply(owner, args);
    };
    const later = (fn, ms) => timerCall('setTimeout', fn, ms);
    const cancelLater = id => timerCall('clearTimeout', id);
    const interval = (fn, ms) => timerCall('setInterval', fn, ms);
    const cancelInterval = id => timerCall('clearInterval', id);
    const now = environment.now || (() => global.performance?.now?.() ?? Date.now());
    const loadTimeout = Math.max(100, Math.min(60000, Number(environment.loadTimeoutMs) || 20000));
    const stallTimeout = Math.max(100, Math.min(60000, Number(environment.stallTimeoutMs) || 15000));
    const config = resolved.config;
    const el = doc.createElement('video');
    el.muted = true; el.playsInline = true; el.preload = 'auto'; el.autoplay = false; el.loop = false;
    const Stream = environment.MediaStream || global.MediaStream;
    const stream = typeof Stream === 'function' ? new Stream() : null;
    const listeners = new Set(), failed = new Set();
    let disposed = false, preparing = true, serial = 0, playRequest = 0, index = 0, cycles = 0, state = 'Loading', error = '', warning = '', currentURL = null;
    let wanted = environment.autoPlay !== false, loading = null, pending = null, capture = null, detachCapture = null;
    let lastTime = 0, lastProgress = now(), lastGoodIndex = -1, lastGoodPosition = 0, revision = 0, mutationQueue = Promise.resolve();
    let persistConfig = environment.persistConfig || null, fadeStarted = null, fadeDuration = 0, transitionPending = false, gainTimer = null;
    const currentItem = () => config.items[index] || null;
    const check = () => { if (disposed) throw Error('This Video Slide Show has been released.'); };
    const emit = (type, extra = {}) => {
      const event = { type, index, itemId: currentItem()?.id || null, count: files.length, fileName: config.fileNames[index], transition: 'cut', durationMs: 0, revision, ...extra };
      for (const fn of listeners) try { fn(event); } catch (_) {}
    };
    const notifyTrack = (type, track) => {
      if (!stream?.dispatchEvent) return;
      try { stream.dispatchEvent(typeof global.MediaStreamTrackEvent === 'function' ? new global.MediaStreamTrackEvent(type, { track }) : new global.Event(type)); } catch (_) {}
    };
    const removeAudio = track => { try { stream.removeTrack(track); notifyTrack('removetrack', track); } catch (_) {} };
    const clearCapture = () => {
      detachCapture?.(); detachCapture = null;
      for (const track of stream?.getTracks?.() || []) removeAudio(track);
      try { capture?.getTracks().forEach(track => track.stop()); } catch (_) {}
      capture = null;
    };
    const bindCapture = () => {
      clearCapture();
      const method = el.captureStream || el.mozCaptureStream;
      if (!stream || typeof method !== 'function') return;
      try { capture = method.call(el); } catch (_) { return; }
      const owned = capture, endings = new Map();
      const refresh = () => {
        if (disposed || capture !== owned) return;
        const tracks = owned.getAudioTracks().filter(track => track.readyState !== 'ended');
        for (const track of stream.getAudioTracks()) if (!tracks.includes(track)) removeAudio(track);
        for (const track of tracks) {
          if (!stream.getAudioTracks().includes(track)) { stream.addTrack(track); notifyTrack('addtrack', track); }
          if (!endings.has(track)) { const ended = () => refresh(); endings.set(track, ended); track.addEventListener?.('ended', ended); }
        }
      };
      owned.addEventListener?.('addtrack', refresh); owned.addEventListener?.('removetrack', refresh);
      detachCapture = () => {
        owned.removeEventListener?.('addtrack', refresh); owned.removeEventListener?.('removetrack', refresh);
        for (const [track, fn] of endings) track.removeEventListener?.('ended', fn);
      };
      refresh();
    };
    const clearURL = () => {
      if (!currentURL) return;
      const url = currentURL; currentURL = null;
      try { urls.revokeObjectURL(url); } catch (_) {}
    };
    const pauseElement = () => { try { el.pause(); } catch (_) {} };
    const bounds = () => {
      const item = currentItem(), duration = Number.isFinite(el.duration) ? Math.max(0, el.duration) : 0;
      const start = duration ? Math.min(item?.trimIn || 0, Math.max(0, duration - .01)) : item?.trimIn || 0;
      const end = item?.trimOut == null ? duration : duration ? Math.min(duration, item.trimOut) : item.trimOut;
      return { start, end: Math.max(start, end), duration };
    };
    const audioGain = () => {
      const item = currentItem();
      if (!item || item.muted || !wanted || state === 'Failed' || state === 'Stopped' || state === 'Empty') return 0;
      const fade = fadeStarted === null || fadeDuration <= 0 ? 1 : Math.min(1, Math.max(0, (now() - fadeStarted) / fadeDuration));
      return item.volume * fade;
    };
    const notifyGain = () => {
      if (gainTimer !== null) { cancelLater(gainTimer); gainTimer = null; }
      if (disposed) return;
      emit('gain', { gain: audioGain() });
      if (fadeStarted !== null && now() - fadeStarted < fadeDuration) gainTimer = later(notifyGain, 33);
    };
    const cursorChanged = () => {
      config.currentItemId = currentItem()?.id || null; runtime._sourceConfig.currentItemId = config.currentItemId; emit('cursor');
    };
    const details = () => ({ index, count: files.length, fileName: config.fileNames[index], fileNames: config.fileNames.slice(),
      items: config.items.map(item => ({ ...item })), itemId: currentItem()?.id || null, revision,
      loop: config.loop, cycles, skipped: [...failed], error, warning, playing: !disposed && wanted && (state === 'Playing' && !el.paused || state === 'Loading' && transitionPending),
      loading: state === 'Loading', held: state === 'Ended', stopped: state === 'Stopped', direction: 'forward', mode: config.loop ? 'loop' : 'hold',
      rate: currentItem()?.rate || 1, volume: currentItem()?.volume ?? 1, muted: currentItem()?.muted || false,
      transition: currentItem()?.transition || 'cut', transitionMs: currentItem()?.transitionMs || 0, cleared: false, in: bounds().start, out: bounds().end, duration: bounds().duration,
      audioReason: stream?.getAudioTracks().some(track => track.readyState === 'live') ? 'Audio follows the current video through the Studio mixer.' : 'This video has no captured audio track.' });
    const fail = failure => {
      wanted = false; state = 'Failed'; error = failure?.message || String(failure); pauseElement(); emit('error');
    };
    // Each load owns a timeout and listeners. Cancelling a take or changing
    // videos settles its caller immediately and retires the previous decoder.
    const loadOne = own => new Promise((resolve, reject) => {
      let settled = false, timer, decoded = false, playing = false;
      const finish = failure => {
        if (settled) return; settled = true; cancelLater(timer);
        el.removeEventListener('loadeddata', loaded); el.removeEventListener('error', onError);
        if (pending?.cancel === cancel) pending = null;
        failure ? reject(failure) : resolve();
      };
      const cancel = () => finish(aborted());
      const loaded = () => {
        decoded = el.readyState >= 2 && el.videoWidth > 0 && el.videoHeight > 0;
        if (decoded && playing) finish();
      };
      const onError = () => finish(Error('Could not decode ' + config.fileNames[index] + '.'));
      pending = { cancel }; el.addEventListener('loadeddata', loaded); el.addEventListener('error', onError);
      timer = later(() => finish(Error('Video loading timed out: ' + config.fileNames[index] + '.')), loadTimeout);
      try {
        pauseElement(); clearCapture(); el.removeAttribute('src'); el.load?.(); clearURL();
        currentURL = urls.createObjectURL(files[index]); el.src = currentURL; el.load?.(); el.playbackRate = currentItem()?.rate || 1;
        Promise.resolve(el.play()).then(() => {
          if (disposed || !wanted) pauseElement();
          if (own !== serial || disposed) { cancel(); return; }
          playing = true; loaded();
        }, failure => finish(failure));
      } catch (failure) { finish(failure); }
    });
    const seekDecoded = (target, own) => new Promise((resolve, reject) => {
      let settled = false, timer;
      const events = ['seeked', 'loadeddata', 'canplay'];
      const finish = failure => {
        if (settled) return; settled = true; cancelLater(timer);
        for (const event of events) el.removeEventListener(event, ready);
        el.removeEventListener('error', onError);
        if (pending?.cancel === cancel) pending = null;
        failure ? reject(failure) : resolve();
      };
      const cancel = () => finish(aborted());
      const ready = () => {
        if (disposed || own !== serial) { cancel(); return; }
        if (!el.seeking && el.readyState >= 2 && el.videoWidth > 0 && el.videoHeight > 0 && Math.abs(el.currentTime - target) < .02) finish();
      };
      const onError = () => finish(Error('The selected video position could not be decoded.'));
      pending = { cancel };
      for (const event of events) el.addEventListener(event, ready);
      el.addEventListener('error', onError);
      timer = later(() => finish(Error('Video cueing timed out: ' + config.fileNames[index] + '.')), loadTimeout);
      try {
        if (el.seeking || Math.abs(el.currentTime - target) > .001) el.currentTime = target;
        ready();
      } catch (failure) { finish(failure); }
    });
    const resumeDecoded = own => new Promise((resolve, reject) => {
      let settled = false, timer;
      const finish = failure => { if (settled) return; settled = true; cancelLater(timer); if (pending?.cancel === cancel) pending = null; failure ? reject(failure) : resolve(); };
      const cancel = () => finish(aborted()); pending = { cancel };
      timer = later(() => finish(Error('Video playback did not resume after cueing.')), loadTimeout);
      try { Promise.resolve(el.play()).then(() => {
        if (disposed || !wanted) pauseElement();
        if (disposed || own !== serial) cancel(); else finish();
      }, finish); } catch (failure) { finish(failure); }
    });
    const select = (target, { retry = false, keepStopped = false, transition = true } = {}) => {
      check(); const own = ++serial; pending?.cancel();
      if (!files.length) { wanted = false; state = 'Empty'; return Promise.resolve(runtime); }
      if (retry) failed.clear();
      if (index === lastGoodIndex) lastGoodPosition = Number(el.currentTime) || lastGoodPosition;
      const outgoing = currentItem();
      transitionPending = !!(transition && wanted && el.readyState >= 2 && outgoing);
      const range = bounds().end - bounds().start;
      fadeDuration = transitionPending && outgoing.transition === 'fade' ? Math.min(outgoing.transitionMs, range > 0 ? range / outgoing.rate * 500 : 2000) : 0;
      fadeStarted = null;
      if (gainTimer !== null) { cancelLater(gainTimer); gainTimer = null; }
      if (transitionPending) emit('wrap', { transition: fadeDuration ? 'dissolve' : 'cut', durationMs: fadeDuration });
      state = 'Loading'; error = ''; pauseElement();
      const work = (async () => {
        let candidate = config.loop ? ((target % files.length) + files.length) % files.length : Math.max(0, target);
        for (let attempt = 0; attempt < files.length && (config.loop || candidate < files.length); attempt++, candidate++) {
          if (disposed || own !== serial) throw aborted();
          const selected = candidate % files.length;
          if (failed.has(selected)) continue;
          index = selected; emit('loading');
          if (preparing) progress(environment, { phase: 'decoding', index, count: files.length, percent: 85, message: 'Preparing video ' + (index + 1) + ' of ' + files.length + ': ' + config.fileNames[index] });
          try {
            await loadOne(own);
            if (disposed || own !== serial) throw aborted();
            bindCapture(); lastTime = Number(el.currentTime) || 0; lastProgress = now();
            const start = bounds().start;
            if (!wanted || start > 0) { pauseElement(); await seekDecoded(start, own); }
            if (wanted && el.paused) await resumeDecoded(own);
            if (disposed || own !== serial) throw aborted();
            lastGoodIndex = index; lastGoodPosition = Number(el.currentTime) || 0;
            fadeStarted = fadeDuration ? now() : null;
            error = ''; state = keepStopped && !wanted ? 'Stopped' : wanted ? 'Playing' : 'Paused'; cursorChanged(); emit('change'); notifyGain(); return runtime;
          } catch (failure) {
            if (disposed || own !== serial || failure.name === 'AbortError') throw failure;
            if (failure.name === 'NotAllowedError') { fail(Error('Video playback is blocked. Press Play to retry.')); throw failure; }
            failed.add(selected); warning = failure.message || String(failure); clearCapture(); emit('skip');
          }
        }
        // A broken trailing file must not restart a non-looping playlist. Put
        // back the last good decoder and retain its final available picture.
        if (!config.loop && lastGoodIndex >= 0 && !failed.has(lastGoodIndex)) {
          index = lastGoodIndex; wanted = false;
          try {
            await loadOne(own);
            if (disposed || own !== serial) throw aborted();
            bindCapture(); pauseElement();
            const end = bounds().duration || lastGoodPosition;
            await seekDecoded(Math.max(0, Math.min(lastGoodPosition, Math.max(0, end - .001))), own);
            if (disposed || own !== serial) throw aborted();
            state = 'Ended'; error = ''; cursorChanged(); emit('ended'); notifyGain(); return runtime;
          } catch (failure) { if (disposed || own !== serial || failure.name === 'AbortError') throw failure; }
        }
        const failure = Error('None of the selected videos could be played. Choose supported video files or restart to retry.');
        fail(failure); throw failure;
      })();
      loading = work;
      work.then(() => { if (loading === work) loading = null; }, () => { if (loading === work) loading = null; });
      return work;
    };
    const advance = () => {
      if (disposed || state === 'Loading' || state === 'Failed' || !wanted) return;
      if (!config.loop && index >= files.length - 1) { wanted = false; state = 'Ended'; pauseElement(); emit('ended'); notifyGain(); return; }
      if (index >= files.length - 1) cycles++;
      select(index + 1).catch(failure => { if (failure.name !== 'AbortError' && !disposed && state !== 'Failed') fail(failure); });
    };
    const onEnded = () => advance();
    const onError = () => {
      if (disposed || state === 'Loading' || state === 'Failed') return;
      failed.add(index); select(index + 1).catch(failure => { if (failure.name !== 'AbortError' && !disposed) fail(failure); });
    };
    const onProgress = () => {
      const time = Number(el.currentTime) || 0;
      if (Math.abs(time - lastTime) > .01) { lastTime = time; lastProgress = now(); }
      const end = bounds().end;
      if (wanted && state === 'Playing' && end > bounds().start && time >= end - .015) advance();
    };
    el.addEventListener('ended', onEnded); el.addEventListener('error', onError); el.addEventListener('timeupdate', onProgress);
    const watchdog = interval(() => {
      if (disposed || !wanted || state !== 'Playing') { lastProgress = now(); return; }
      onProgress();
      if (el.ended) { advance(); return; }
      if (now() - lastProgress < stallTimeout) return;
      failed.add(index); warning = 'Video playback stalled: ' + config.fileNames[index] + '.'; emit('skip');
      select(index + 1).catch(failure => { if (failure.name !== 'AbortError' && !disposed) fail(failure); });
    }, 50);
    const snapshot = () => normalize(config);
    const mutate = builder => {
      const operation = mutationQueue.then(async () => {
        check(); const nextProperties = await builder(snapshot()); check();
        const existing = new Map(config.items.map((item, at) => [item.id, { item, file: files[at] }]));
        const items = nextProperties.items.map(item => {
          const old = existing.get(item.id);
          return { ...item, ...(item.file ? {} : old && old.item.assetId === (item.assetId || '') ? { file: old.file } : {}) };
        });
        const next = await resolvePlaylist({ ...nextProperties, items }, undefined, environment); check();
        const nextActive = next.config.items.find(item => item.id === currentItem()?.id) || next.config.items[Math.min(index, Math.max(0, next.config.items.length - 1))];
        next.config.currentItemId = nextActive?.id || null;
        if (persistConfig) await persistConfig(normalize(next.config)); check();
        const activeId = currentItem()?.id, oldActive = currentItem(), oldFile = files[index], oldIndex = index;
        const wasLoading = !!loading;
        if (wasLoading) { serial++; pending?.cancel(); }
        files = next.files;
        Object.assign(config, next.config);
        Object.assign(runtime._sourceConfig, normalize(config), { files: files.slice() });
        const retained = config.items.findIndex(item => item.id === activeId);
        index = retained >= 0 ? retained : Math.min(oldIndex, Math.max(0, files.length - 1));
        lastGoodIndex = retained; failed.clear(); revision++;
        owners.set(el, { files, environment, config });
        emit('playlist');
        if (!files.length) {
          serial++; playRequest++; pending?.cancel(); wanted = false; state = 'Empty'; transitionPending = false;
          pauseElement(); clearCapture(); try { el.removeAttribute('src'); el.load?.(); } catch (_) {} clearURL(); return snapshot();
        }
        if (wasLoading || retained < 0 || oldFile !== files[index] || oldActive?.assetId !== currentItem()?.assetId) {
          try { await select(index, { retry: true, transition: false }); }
          catch (failure) { if (disposed || failure.name === 'AbortError') throw failure; warning = failure.message || String(failure); }
        } else {
          el.playbackRate = currentItem().rate;
          const range = bounds();
          if (el.currentTime < range.start || range.end > range.start && el.currentTime > range.end) transport.seek(range.start);
          cursorChanged(); emit('settings'); notifyGain();
        }
        return snapshot();
      });
      mutationQueue = operation.catch(() => {});
      return operation;
    };
    const transport = {
      bounds, details, state: () => disposed ? 'Released' : state,
      async play(options = {}) {
        check(); if (options.signal?.aborted) throw aborted();
        if (!files.length) throw Error('Add videos to this playlist before playing.');
        const request = ++playRequest;
        const cancellable = work => {
          if (!options.signal) return work;
          return new Promise((resolve, reject) => {
            let settled = false;
            const finish = (failure, value) => { if (settled) return; settled = true; options.signal.removeEventListener('abort', cancel); failure ? reject(failure) : resolve(value); };
            const cancel = () => { if (request === playRequest) { wanted = false; pauseElement(); } finish(aborted()); };
            options.signal.addEventListener('abort', cancel, { once: true });
            if (options.signal.aborted) { cancel(); return; }
            work.then(value => finish(null, value), finish);
          });
        };
        if (loading) { wanted = true; return cancellable(loading); }
        pending?.cancel(); wanted = true; lastProgress = now();
        if (state === 'Failed' || state === 'Ended') return cancellable(select(state === 'Ended' ? 0 : index, { retry: true }));
        const own = serial;
        await new Promise((resolve, reject) => {
          let settled = false, timer;
          const finish = failure => { if (settled) return; settled = true; cancelLater(timer); options.signal?.removeEventListener('abort', cancel); if (pending?.cancel === cancel) pending = null; failure ? reject(failure) : resolve(); };
          const cancel = () => { wanted = false; pauseElement(); finish(aborted()); };
          pending = { cancel }; options.signal?.addEventListener('abort', cancel, { once: true });
          timer = later(() => finish(Error('Video playback did not start. Press Play to retry.')), Math.max(100, Math.min(loadTimeout, Number(options.timeoutMs) || loadTimeout)));
          try { Promise.resolve(el.play()).then(() => { if (disposed || !wanted) pauseElement(); if (disposed || own !== serial || !wanted) finish(aborted()); else finish(); }, finish); }
          catch (failure) { finish(failure); }
        }).catch(failure => { if (!disposed && failure.name !== 'AbortError') fail(failure); throw failure; });
        check(); state = 'Playing'; lastProgress = now(); emit('play'); notifyGain();
      },
      pause() { check(); playRequest++; wanted = false; if (state !== 'Loading') { pending?.cancel(); state = 'Paused'; } pauseElement(); emit('pause'); notifyGain(); },
      stop() { check(); playRequest++; wanted = false; pending?.cancel(); pauseElement(); return select(0, { keepStopped: true, transition: false }); },
      restart() { check(); playRequest++; wanted = true; return select(0, { retry: true, transition: false }); },
      next() { check(); if (!config.loop && index === files.length - 1) { wanted = false; state = 'Ended'; pauseElement(); emit('ended'); return Promise.resolve(runtime); } return select(index + 1, { retry: state === 'Failed' }); },
      previous() { check(); return select(index > 0 ? index - 1 : config.loop ? files.length - 1 : 0, { retry: state === 'Failed' }); },
      cue() { return transport.seek(bounds().start); },
      seek(value) { check(); const position = Number(value), range = bounds(); if (!Number.isFinite(position)) throw Error('Choose a valid video position.'); el.currentTime = Math.max(range.start, range.end > range.start ? Math.min(range.end, position) : position); lastTime = el.currentTime; lastProgress = now(); if (state === 'Ended') state = 'Paused'; emit('seek'); return el.currentTime; },
      loop(value) { check(); if (value === undefined) return config.loop; if (typeof value !== 'boolean') throw Error('Choose whether the Video Slide Show loops.'); if (persistConfig) return mutate(next => ({ ...next, loop: value })).then(() => { emit('loop'); return value; }); config.loop = value; runtime._sourceConfig.loop = value; emit('loop'); return Promise.resolve(value); },
      goto(id) { check(); const next = typeof id === 'number' ? id : config.items.findIndex(item => item.id === id); if (!Number.isInteger(next) || next < 0 || next >= files.length) return Promise.reject(Error('Choose a video in the playlist.')); wanted = true; return select(next, { retry: true }); },
      appendFiles(input) { return mutate(next => { const additions = Array.from(input || []); if (!additions.length) throw Error('Choose videos to add.'); return { ...next, items: next.items.concat(additions.map(file => ({ id: makeId(), file, fileName: file.name }))) }; }); },
      remove(id) { return mutate(next => { if (!next.items.some(item => item.id === id)) throw Error('This playlist item no longer exists.'); return { ...next, items: next.items.filter(item => item.id !== id) }; }); },
      move(id, target) { return mutate(next => { const from = next.items.findIndex(item => item.id === id); if (from < 0 || !Number.isInteger(target) || target < 0 || target >= next.items.length) throw Error('Choose a valid playlist position.'); const [item] = next.items.splice(from, 1); next.items.splice(target, 0, item); return next; }); },
      updateItem(id, patch) { return mutate(next => { const item = next.items.find(item => item.id === id); if (!item) throw Error('This playlist item no longer exists.'); for (const key of ['trimIn', 'trimOut', 'rate', 'volume', 'muted', 'transition', 'transitionMs']) if (Object.prototype.hasOwnProperty.call(patch || {}, key)) item[key] = patch[key]; return next; }); },
      replace(items) { return mutate(next => ({ ...next, items })); },
      setPersistence(callback) { runtime.setPersistence(callback); },
      subscribe(listener) { check(); if (typeof listener !== 'function') throw Error('A playlist listener is required.'); listeners.add(listener); return () => listeners.delete(listener); },
      dispose() { runtime.dispose(); }
    };
    const runtime = { kind: 'video', sourceType: 'video-slideshow', el, stream, transport, config,
      _sourceConfig: { ...config, files: files.slice() }, _mediaAudio: true, _managedStreamLifetime: true,
      audio: { included: false, reason: 'Video audio follows the current clip through the Studio mixer.' },
      status: details, audioGain,
      setPersistence(callback) { check(); if (callback !== null && typeof callback !== 'function') throw Error('A playlist save callback is required.'); persistConfig = callback; },
      runtimeStatus() { return disposed ? { ok: false, state: 'ended', why: 'The Video Slide Show has been released.' } :
        state === 'Empty' ? { ok: false, state: 'missing', why: 'Add videos to this playlist.' } : state === 'Failed' ? { ok: false, state: 'failed', why: error } : state === 'Loading' ? { ok: false, state: 'loading', why: 'Loading video ' + (index + 1) + ' of ' + files.length + '.' } : { ok: true, state: state === 'Ended' ? 'held' : 'ready' }; },
      fork(options) { return fork(runtime, options); },
      dispose() {
        if (disposed) return; disposed = true; serial++; playRequest++; wanted = false; pending?.cancel(); pending = null;
        cancelInterval(watchdog); signal?.removeEventListener('abort', cancel);
        if (gainTimer !== null) { cancelLater(gainTimer); gainTimer = null; }
        el.removeEventListener('ended', onEnded); el.removeEventListener('error', onError); el.removeEventListener('timeupdate', onProgress);
        listeners.clear(); pauseElement(); clearCapture();
        try { el.removeAttribute('src'); el.load?.(); el.remove?.(); } catch (_) {} clearURL(); owners.delete(el);
      }
    };
    // Key by the stable decoder: Studio decorates runtime copies with Object.assign.
    owners.set(el, { files, environment, config });
    const cancel = () => runtime.dispose(); signal?.addEventListener('abort', cancel, { once: true });
    try {
      if (signal?.aborted) throw aborted(); await select(Math.max(0, config.items.findIndex(item => item.id === config.currentItemId)), { transition: false }); if (signal?.aborted) throw aborted();
      progress(environment, { phase: 'ready', index, count: files.length, percent: 100, message: files.length + ' videos ready.' });
      return runtime;
    }
    catch (failure) { runtime.dispose(); throw failure; }
    finally { preparing = false; environment.onProgress = null; signal?.removeEventListener('abort', cancel); }
  }
  function fork(source, { signal } = {}) {
    const owner = owners.get(source?.el);
    if (!owner) return Promise.reject(Error('Choose the local videos again before taking this Video Slide Show to Programme.'));
    return acquire({ ...normalize(source.config || owner.config), files: owner.files.slice() }, signal, { ...owner.environment, persistConfig: null, autoPlay: false });
  }
  global.OpenLiveVideoSlideshow = Object.freeze({ acquire, fork, normalize, isVideo });
})(window);
