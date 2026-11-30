/* ===========================================================================
   openlive-html-source.js — local HTML files as live pictures
   ---------------------------------------------------------------------------
   UNDOCUMENTED — inferring: Resolume has no HTML source. An HTML file behaves
   like a generator (sources.htm): a live picture that runs on its own clock,
   with no media timeline to seek. Its Clip takes the still Timeline duration.

   The SHOWAVE desktop app renders the chosen .html file (with the CSS, scripts,
   images and fonts in its folder) in its own offscreen Chromium and draws each
   GPU frame into a canvas here, with transparency (desktop/html-source.cjs and
   the htmlSources bridge in desktop/preload.cjs). Nothing is copied or saved.
   A browser cannot do this, so the browser app says so instead of pretending.

   Show Clips: one renderer per Clip, shared by every Slot, Preview and poster
   that shows it; it closes a few seconds after the last one lets go, so
   triggering the Clip again starts the page from the beginning.
   Image sources (Broadcast): one renderer per source, copied into a canvas the
   source owns, so the picture survives a reopen.
   A page that crashes, closes itself or cannot open because all renderers are
   busy is reopened with a growing delay; only a problem with the file itself
   (not chosen here, missing, not .html) makes a Clip unplayable.
   HTML sources are pictures only: page audio is muted, not routed.

   Loaded on demand by arena-files.js and openlive-source-acquisition.js.
   =========================================================================== */
(() => {
'use strict';
if(window.OpenLiveHtmlSource) return;

const HTML_FILE = /\.(?:html?|xhtml)$/i;
const SIZE = {width: 1920, height: 1080, fps: 60};
const FIRST_FRAME_MS = 20000;
const POLL_MS = 30;
const IDLE_MS = 4000;
const RETRY_MIN_MS = 500;
const RETRY_MAX_MS = 8000;
const SELF_DRIVE_AFTER_MS = 250;
/* A hosted workspace whose document changed (a Studio change navigates it) has no desktop bridge until the window reloads. */
const LOST_BRIDGE = 'This workspace is no longer connected to the SHOWAVE desktop app (this happens after changing Studios), so it cannot render HTML files. Use Window > Reload to reconnect.';

/* status: 415/409 describe the file (terminal for a Clip); 503 and 0 are temporary. */
const failure = (message, status, code) => Object.assign(new Error(message), {status: status || 0, verbatim: true, code: code || null});
const temporary = error => !!error && (error.status === 503 || !error.status);
const messageOf = error => String(error && error.message || error)
  .replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '');
const desktop = () => window.OpenLiveDesktop || null;
const bridge = () => desktop()?.htmlSources || null;
const embeddedInDesktop = () => {
  try { return window.parent !== window && !!window.parent.OpenLiveDesktop; } catch(_) { return false; }
};

/* By extension, exactly as the desktop shell accepts it. */
function isHtml(file){ return !!file && HTML_FILE.test(String(file.name || '')); }

function availability(){
  if(bridge()) return {ok: true, reason: ''};
  if(desktop()) return {ok: false, reason: 'This SHOWAVE desktop version cannot render HTML files. Install the latest SHOWAVE release.'};
  if(embeddedInDesktop())
    return {ok: false, reason: LOST_BRIDGE};
  return {ok: false, reason: 'HTML files play in the SHOWAVE desktop app, which renders them on the GPU. The browser app cannot render them.'};
}

/* The shell opens only files the user chose through it (dialog, drop or chosen
   folder). A dropped or picked File gives its path through resolveOriginal. */
async function pathOf(file){
  if(file && typeof file._openlivePath === 'string' && file._openlivePath) return file._openlivePath;
  const resolve = desktop()?.resolveOriginal;
  if(typeof resolve !== 'function') throw failure(availability().reason, 415, 'unavailable');
  let result;
  try { result = await resolve(file); }
  catch(error){ throw failure('Choose the HTML file from this computer: ' + messageOf(error), 409, 'path'); }
  const found = result?.file?.path || result?.path;
  if(typeof found !== 'string' || !found) throw failure('Choose the HTML file from this computer.', 409, 'path');
  return found;
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

/* Every renderer this page opened; all close when the page goes away (a Studio
   switch reloads the hosted Broadcast document while Show keeps running). */
const opened = new Set();
window.addEventListener('pagehide', () => { for(const renderer of [...opened]) renderer.close(); });

/* One open renderer in the shell. */
class Renderer {
  constructor(handle){
    this.id = handle.id; this.canvas = handle.canvas;
    this.width = handle.width; this.height = handle.height; this.fps = handle.fps || SIZE.fps;
    this.closed = false;
    opened.add(this);
  }
  frames(){ if(this.closed) return 0; try { return bridge()?.frames(this.id) || 0; } catch(_) { return 0; } }
  status(){
    if(this.closed) return {state: 'closed', reason: 'The HTML source was closed.', frames: 0};
    try { return bridge()?.status(this.id) || {state: 'closed', reason: availability().reason, frames: 0}; }
    catch(error){ return {state: 'failed', reason: messageOf(error), frames: 0}; }
  }
  reload(){ if(!this.closed) return bridge()?.reload(this.id); }
  close(){
    if(this.closed) return;
    this.closed = true; opened.delete(this);
    try { Promise.resolve(bridge()?.close(this.id)).catch(() => {}); } catch(_) {}
  }
}

const entries = new Map();          // media key -> Entry (Show Clips)

/* Renderers kept only for their idle linger give way when the shell is full. */
function reclaimIdle(){
  let freed = 0;
  for(const entry of entries.values()) if(entry.idle()){ entry.closeRenderer(); freed++; }
  return freed;
}

async function openRenderer(path, options = {}){
  const api = bridge();
  if(!api) throw failure(availability().reason, 415, 'unavailable');
  const request = {path, width: options.width || SIZE.width, height: options.height || SIZE.height, fps: options.fps || SIZE.fps};
  const attempt = async () => new Renderer(await api.open(request));
  try { return await attempt(); }
  catch(error){
    let message = messageOf(error);
    if(/^At most \d+ HTML sources/.test(message)){
      if(reclaimIdle() > 0){
        try { return await attempt(); } catch(second){ message = messageOf(second); }
      }
      if(/^At most \d+ HTML sources/.test(message)) throw failure(message, 503, 'capacity');
    }
    if(/changed while the HTML file was opening|page closed/i.test(message)) throw failure(message, 503, 'owner');
    throw failure(message, 415, 'refused');
  }
}

/* Resolves once the page has painted, so a broken page is reported at import. */
async function firstFrame(renderer, signal){
  const started = performance.now();
  for(;;){
    if(signal?.aborted){ renderer.close(); throw failure('HTML source preparation cancelled.', 0, 'cancelled'); }
    if(renderer.frames() > 0) return renderer;
    const status = renderer.status();
    if(status.state === 'failed' || status.state === 'closed'){
      renderer.close();
      throw failure(status.reason || 'The HTML page stopped before its first picture.', 503, 'page');
    }
    if(performance.now() - started > FIRST_FRAME_MS){
      renderer.close();
      throw failure('The HTML page showed no picture within 20 seconds.', 503, 'timeout');
    }
    await sleep(POLL_MS);
  }
}

/* --------------------------------------------------------------------------
   Show Clips: a record for ArenaFiles and one decoder per attachment.
   -------------------------------------------------------------------------- */
class Entry {
  constructor(key, path){
    this.key = key; this.path = path; this.renderer = null; this.opening = null; this.error = null;
    this.players = new Set(); this.idleTimer = 0; this.released = false;
    this.retryAt = 0; this.retryDelay = RETRY_MIN_MS;
  }
  idle(){ return !this.players.size && !!this.renderer; }
  /* Opens a renderer unless one is open, opening, or the last attempt failed
     too recently (the delay doubles up to RETRY_MAX_MS). */
  ensure(){
    if(this.released || this.renderer || this.opening || performance.now() < this.retryAt) return;
    this.opening = openRenderer(this.path).then(renderer => {
      this.opening = null;
      if(this.released || !this.players.size || this.renderer){ renderer.close(); return; }
      this.renderer = renderer; this.error = null; this.retryDelay = RETRY_MIN_MS;
    }, error => { this.opening = null; this.failed(messageOf(error)); });
  }
  failed(reason){
    this.error = reason;
    this.retryAt = performance.now() + this.retryDelay;
    this.retryDelay = Math.min(RETRY_MAX_MS, this.retryDelay * 2);
  }
  closeRenderer(){
    if(this.idleTimer){ clearTimeout(this.idleTimer); this.idleTimer = 0; }
    if(this.renderer){ this.renderer.close(); this.renderer = null; }
  }
  /* A renderer that failed or closed is dropped, so the next ensure() reopens the page. */
  dropRenderer(renderer, reason){
    if(this.renderer !== renderer) return;
    this.closeRenderer();
    this.failed(reason);
  }
  retain(player){
    this.players.add(player);
    if(this.idleTimer){ clearTimeout(this.idleTimer); this.idleTimer = 0; }
    this.ensure();
  }
  drop(player){
    this.players.delete(player);
    if(this.players.size || this.idleTimer || this.released) return;
    this.idleTimer = setTimeout(() => {
      this.idleTimer = 0;
      if(!this.players.size) this.closeRenderer();
    }, IDLE_MS);
  }
  release(){
    this.released = true;
    this.closeRenderer();
    for(const player of [...this.players]) player.fail?.('The HTML file was removed.');
  }
}

/* Field for field the surface ArenaMedia and the performance scanner read from
   openlive-dxv.js's DirectDecoder. lastFrame counts the pictures the page has
   painted; a live page is always caught up with itself, unless the shell
   reports it unresponsive (pending, so the scanner shows a stall). */
class Player {
  constructor(entry, record, options){
    options = options || {};
    this.entry = entry; this.record = record; this.source = record.source;
    this.width = record.width; this.height = record.height; this.frames = 1; this.fps = record.fps;
    this.transport = 'html'; this.free = !!options.free;
    this.lastFrame = -1; this.desiredFrame = -1; this.pending = false;
    this.failed = null; this.disposed = false; this.canvas = null; this.retryTimer = 0;
    this.onError = typeof options.onError === 'function' ? options.onError : null;
    this.onReady = typeof options.onReady === 'function' ? options.onReady : null;
    entry.retain(this);
  }
  /* The page runs on its own clock; Clip position and direction do not apply. */
  target(){}
  sync(){ this.free = false; }
  tick(){ return this.disposed ? null : this.observe(); }
  observe(){
    const entry = this.entry, renderer = entry.renderer;
    if(!renderer){
      entry.ensure();
      if(entry.error && !entry.opening) this.fail(entry.error);
      return !this.failed && this.lastFrame >= 0 && this.canvas ? this.canvas : null;
    }
    const status = renderer.status();
    if(status.state === 'failed' || status.state === 'closed'){
      entry.dropRenderer(renderer, status.reason || 'The HTML page stopped.');
      this.fail(entry.error);
      return null;
    }
    this.pending = status.state === 'unresponsive';
    const painted = renderer.frames();
    if(painted <= 0) return this.failed || !this.canvas ? null : this.canvas;
    this.canvas = renderer.canvas; this.lastFrame = painted; this.desiredFrame = painted;
    if(this.failed || !this.announced){
      this.failed = null; this.announced = true; this.stopRetry();
      if(this.onReady) try { this.onReady(); } catch(_) {}
    }
    return this.canvas;
  }
  /* ArenaMedia stops drawing a failed decoder, so recovery runs on its own timer
     and announces itself through onReady, as DirectDecoder does. */
  fail(reason){
    if(this.disposed) return;
    const first = !this.failed;
    this.failed = String(reason || 'The HTML page stopped.');
    if(first && this.onError) try { this.onError(this.failed); } catch(_) {}
    this.scheduleRetry();
  }
  scheduleRetry(){
    if(this.retryTimer || this.disposed || this.entry.released) return;
    const wait = Math.max(POLL_MS * 4, this.entry.retryAt - performance.now());
    this.retryTimer = setTimeout(() => {
      this.retryTimer = 0;
      if(this.disposed || !this.failed) return;
      this.observe();
      if(this.failed) this.scheduleRetry();
    }, wait);
  }
  stopRetry(){ if(this.retryTimer){ clearTimeout(this.retryTimer); this.retryTimer = 0; } }
  dispose(){
    if(this.disposed) return;
    this.disposed = true; this.stopRetry();
    this.entry.drop(this);
  }
}

function failedPlayer(record, reason){
  return {record, source: record && record.source, width: +(record && record.width) || 0,
    height: +(record && record.height) || 0, frames: 1, fps: +(record && record.fps) || 0, transport: 'html',
    free: false, lastFrame: -1, desiredFrame: -1, pending: false, failed: reason, disposed: false, canvas: null,
    onError: null, onReady: null, target(){}, sync(){}, tick(){ return null; }, dispose(){ this.disposed = true; }};
}

/* The record ArenaFiles stores as clip.nativeRecord: the native tier's shape. */
function describe(entry, renderer, file){
  const width = renderer ? renderer.width : SIZE.width, height = renderer ? renderer.height : SIZE.height;
  const fps = renderer ? renderer.fps : SIZE.fps;
  return {state: 'ready', transport: 'raw-rgba', transports: ['raw-rgba'], htmlSource: true, live: true,
    source: 'html:' + entry.key, key: 'html:' + entry.key, mediaKey: entry.key,
    codecTag: 'html', codecName: 'html', nativeDecoder: 'desktop-html',
    width, height, codedWidth: width, codedHeight: height, displayWidth: width, displayHeight: height,
    cleanApertureWidth: width, cleanApertureHeight: height, cleanApertureOffsetX: 0, cleanApertureOffsetY: 0,
    pixelAspectRatio: 1, rotation: 0, frames: 1, duration: 0, fps,
    texture: null, decodedPixelFormat: 'bgra', pixelFormat: 'RGBA8', alphaMode: 'straight',
    hasAlpha: true, hasAudio: false, embeddedAudio: false, audioPlayback: false,
    audioUnsupportedReason: null, alphaPacked: false, sourceBytes: Number(file && file.size) || 0};
}

async function prepare(file, mediaKey, onProgress){
  const key = String(mediaKey || '');
  const ready = availability();
  if(!ready.ok) throw failure(ready.reason, 415, 'unavailable');
  if(onProgress) try { onProgress(0, 1, 'open'); } catch(_) {}
  const path = await pathOf(file);
  const existing = entries.get(key);
  if(existing && existing.path !== path) release(key);
  const entry = entries.get(key) || new Entry(key, path);
  entries.set(key, entry);
  /* Prove the page paints, then keep the renderer briefly for the Slot that
     usually attaches right after preparation. A temporary problem (all
     renderers busy, a slow or crashing page) still prepares the Clip; its
     Players reopen the page when it is shown. */
  const probe = {};
  entry.players.add(probe);
  try {
    if(!entry.renderer){
      let renderer = null;
      try { renderer = await firstFrame(await openRenderer(path)); }
      catch(error){ if(!temporary(error)) throw error; entry.failed(messageOf(error)); }
      if(renderer){
        if(entries.get(key) !== entry || entry.released){ renderer.close(); throw failure('The HTML file was removed.', 0, 'removed'); }
        if(entry.renderer) renderer.close();
        else { entry.renderer = renderer; entry.error = null; entry.retryDelay = RETRY_MIN_MS; }
      }
    }
    if(onProgress) try { onProgress(1, 1, 'open'); } catch(_) {}
    return describe(entry, entry.renderer, file);
  } catch(error){
    if(entries.get(key) === entry && !entry.renderer && entry.players.size <= 1) entries.delete(key);
    throw error;
  } finally {
    entry.drop(probe);
  }
}

function release(mediaKey){
  const key = String(mediaKey || ''), entry = entries.get(key);
  if(!entry) return;
  entries.delete(key);
  entry.release();
}

function createDecoder(record, options){
  const entry = record && entries.get(String(record.mediaKey || ''));
  if(!entry || entry.released) return failedPlayer(record, 'This HTML file is no longer open. Add it again.');
  if(!bridge()) return failedPlayer(record, availability().reason);
  return new Player(entry, record, options);
}

/* --------------------------------------------------------------------------
   Image sources (Broadcast): the source owns a canvas and copies each new
   picture into it when the compositor draws, so its element never changes
   even when a crashed or closed page is reopened. Outside a compositor (the
   Add Source preview) it copies on its own while it is in the document.
   -------------------------------------------------------------------------- */
async function openSource(file, options = {}){
  const signal = options.signal;
  const ready = availability();
  if(!ready.ok) throw failure(ready.reason, 415, 'unavailable');
  const path = await pathOf(file);
  if(signal?.aborted) throw failure('HTML source preparation cancelled.', 0, 'cancelled');
  const size = {width: options.width || SIZE.width, height: options.height || SIZE.height};
  let renderer = await firstFrame(await openRenderer(path, size), signal);
  const canvas = document.createElement('canvas');
  canvas.width = renderer.width; canvas.height = renderer.height;
  const context = canvas.getContext('2d', {alpha: true});
  let shown = 0, disposed = false, reopening = null, retryAt = 0, retryDelay = RETRY_MIN_MS, problem = '';
  let drivenAt = -Infinity, loop = 0;
  const copy = () => {
    const painted = renderer ? renderer.frames() : 0;
    if(painted <= 0 || painted === shown) return;
    context.globalCompositeOperation = 'copy';
    context.drawImage(renderer.canvas, 0, 0, canvas.width, canvas.height);
    shown = painted;
  };
  const reopen = () => {
    if(disposed || reopening || performance.now() < retryAt) return;
    reopening = openRenderer(path, size).then(next => {
      reopening = null;
      if(disposed){ next.close(); return; }
      renderer = next; shown = 0; problem = ''; retryDelay = RETRY_MIN_MS;
    }, error => {
      reopening = null; problem = messageOf(error);
      retryAt = performance.now() + retryDelay; retryDelay = Math.min(RETRY_MAX_MS, retryDelay * 2);
    });
  };
  const watch = () => {
    if(disposed) return;
    if(!renderer){ reopen(); return; }
    const status = renderer.status();
    if(status.state === 'failed' || status.state === 'closed'){
      problem = status.reason || 'The HTML page stopped.';
      renderer.close(); renderer = null;
      retryAt = performance.now() + retryDelay; retryDelay = Math.min(RETRY_MAX_MS, retryDelay * 2);
    }
  };
  const selfDrive = () => {
    loop = 0;
    if(disposed) return;
    if(canvas.isConnected && performance.now() - drivenAt > SELF_DRIVE_AFTER_MS){ watch(); copy(); }
    loop = requestAnimationFrame(selfDrive);
  };
  copy();
  loop = requestAnimationFrame(selfDrive);
  return {html: true, width: canvas.width, height: canvas.height, el: canvas,
    renderFrame(){ if(disposed) return; drivenAt = performance.now(); watch(); copy(); },
    reload(){ return renderer?.reload(); },
    runtimeStatus(){
      if(disposed) return {ok: false, state: 'ended', why: 'The HTML source was released.'};
      watch();
      if(!renderer) return shown
        ? {ok: true, state: 'held', warning: 'The HTML page stopped (' + problem + '). Reopening it; showing its last picture.'}
        : {ok: false, state: 'loading', why: problem || 'Reopening the HTML page.'};
      if(renderer.status().state === 'unresponsive')
        return {ok: true, state: 'held', warning: 'The HTML page is not responding; showing its last picture.'};
      return shown || renderer.frames() > 0 ? {ok: true, state: 'ready'} : {ok: false, state: 'loading', why: 'Waiting for the HTML page to paint.'};
    },
    dispose(){
      if(disposed) return;
      disposed = true;
      if(loop){ cancelAnimationFrame(loop); loop = 0; }
      if(renderer){ renderer.close(); renderer = null; }
    }};
}

function stats(){
  return {available: availability().ok, entries: entries.size, open: opened.size,
    lingering: [...entries.values()].filter(entry => entry.idle()).length};
}

window.OpenLiveHtmlSource = {isHtml, availability, prepare, release, createDecoder, openSource, stats};
})();
