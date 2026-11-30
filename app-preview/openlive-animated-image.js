/* ===========================================================================
   openlive-animated-image.js — animated GIF, APNG, WebP and AVIF as moving media
   ---------------------------------------------------------------------------
   UNDOCUMENTED — inferring. manual/stills.htm names PNG, JPEG and TIFF as stills
   and says nothing about animated images. A canvas may only draw the first frame
   of an animated <img>, so an animated image was either frozen (Broadcast image
   sources) or sent to the native FFmpeg tier, which needs an original path and
   an installed FFmpeg (Show Clips).

   This module decodes them with the engine's own WebCodecs ImageDecoder: no
   helper, no original path and no replacement media. Every frame keeps its own
   duration, so playback follows the file's timing rather than an average rate.

   Memory follows stills.htm's deferred loading. Decoded frames are kept only
   while a Clip or source uses the image, inside the two fixed budgets below, and
   are released shortly after the last user detaches. An image too large for its
   budget is decoded as it plays: forwards is smooth, backwards costs a re-decode.

   Loaded on demand by arena-files.js and openlive-source-acquisition.js.
   =========================================================================== */
(() => {
'use strict';
if(window.OpenLiveAnimatedImage) return;

const MB = 1048576;
/* navigator.deviceMemory is capped at 8 by the platform; absent means desktop. */
const memoryGB = Number(navigator.deviceMemory) || 8;
const SOURCE_BYTES = (memoryGB >= 8 ? 512 : memoryGB >= 4 ? 256 : 128) * MB;  // decoded frames of one image
const TOTAL_BYTES = (memoryGB >= 8 ? 1536 : memoryGB >= 4 ? 768 : 256) * MB;  // decoded frames of all images
const MIN_FRAMES = 3;               // always kept, so a just-decoded frame can be painted
const IDLE_MS = 20000;              // frames outlive their last user by this long
const FILL_RETRY_MS = 10000;
const SCAN_PARALLEL = 2;
/* Chromium and Firefox <img>, and FFmpeg's GIF demuxer, play a frame of 10 ms or
   less for 100 ms; WebCodecs reports the raw delay, so the same rule is applied here. */
const MIN_FRAME_US = 10000;
const DEFAULT_FRAME_US = 100000;
const MAX_DIMENSION = 32768;
const MAX_FRAME_BYTES = 1024 * MB;
const TAGS = {'image/gif':'gif', 'image/png':'apng', 'image/webp':'webp', 'image/avif':'avif'};

const supported = () => typeof ImageDecoder === 'function';
const failure = (message, status) => Object.assign(new Error(message), {status: status || 0, verbatim: true});
const released = () => failure('The animated image was released.');

/* --------------------------------------------------------------------------
   Recognition: file signature first, never the extension alone.
   -------------------------------------------------------------------------- */
const ascii = (bytes, offset, length) => {
  let text = '';
  for(let i = 0; i < length; i++) text += String.fromCharCode(bytes[offset + i]);
  return text;
};
const u32 = (bytes, offset) =>
  ((bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0;

async function bytesAt(file, start, length){
  const end = Math.min(Number(file.size) || 0, start + length);
  if(end <= start) return new Uint8Array(0);
  return new Uint8Array(await file.slice(start, end).arrayBuffer());
}

function candidate(file){
  if(!file) return false;
  return /\.(?:gif|a?png|webp|avif)$/i.test(String(file.name || '')) ||
    /^image\/(?:gif|a?png|webp|avif)$/i.test(String(file.type || ''));
}

/* An APNG announces itself with an acTL chunk before the first IDAT. */
async function pngAnimated(file, head){
  let offset = 8;
  for(let chunk = 0; chunk < 512; chunk++){
    let view = head, at = offset;
    if(offset + 8 > head.length){
      view = await bytesAt(file, offset, 8); at = 0;
      if(view.length < 8) return false;
    }
    const length = u32(view, at), type = ascii(view, at + 4, 4);
    if(type === 'acTL') return true;
    if(type === 'IDAT' || type === 'IEND') return false;
    offset += 12 + length;
  }
  return false;
}

/* animated: true/false when the header settles it, null when only the decoder can. */
async function signature(file){
  const head = await bytesAt(file, 0, 4096);
  if(head.length >= 6 && ascii(head, 0, 3) === 'GIF') return {type:'image/gif', animated:null};
  if(head.length >= 8 && head[0] === 0x89 && ascii(head, 1, 3) === 'PNG')
    return {type:'image/png', animated:(await pngAnimated(file, head)) ? null : false};
  if(head.length >= 21 && ascii(head, 0, 4) === 'RIFF' && ascii(head, 8, 4) === 'WEBP')
    return {type:'image/webp', animated:ascii(head, 12, 4) === 'VP8X' && (head[20] & 0x02) ? null : false};
  if(head.length >= 16 && ascii(head, 4, 4) === 'ftyp'){
    const end = Math.min(head.length, u32(head, 0)), brands = [ascii(head, 8, 4)];
    for(let offset = 16; offset + 4 <= end; offset += 4) brands.push(ascii(head, offset, 4));
    if(brands.includes('avis')) return {type:'image/avif', animated:null};
    if(brands.includes('avif')) return {type:'image/avif', animated:false};
  }
  return null;
}

/* A browser File streams itself. A verified original (desktop app, Add Files)
   is read through its session URL; a restarted helper gets one reconnect. */
async function encodedData(file){
  if(typeof file.stream === 'function') return file.stream();
  if(file._openliveURL){
    let response = await fetch(file._openliveURL, {cache:'no-store'});
    if(!response.ok && typeof window.ArenaFiles?.refreshOriginal === 'function'){
      await window.ArenaFiles.refreshOriginal(file);
      response = await fetch(file._openliveURL, {cache:'no-store'});
    }
    if(!response.ok || !response.body) throw failure('The selected file is no longer available.');
    return response.body;
  }
  return new Uint8Array(await file.arrayBuffer());
}

async function openDecoder(file, type){
  const decoder = new ImageDecoder({data: await encodedData(file), type, preferAnimation: true});
  try { await decoder.completed; }
  catch(error){
    try { decoder.close(); } catch(ignored){}
    throw failure('This image could not be read: ' + (error && error.message || error), 415);
  }
  return decoder;
}

async function inspect(file){
  const found = await signature(file);
  if(!found || !(await ImageDecoder.isTypeSupported(found.type))) return null;
  if(found.animated === false) return {animated:false, type:found.type, frames:1};
  const decoder = await openDecoder(file, found.type);
  try {
    const track = decoder.tracks.selectedTrack, frames = track ? track.frameCount : 0;
    return {animated: !!(track && track.animated && frames > 1), type: found.type, frames};
  } finally { try { decoder.close(); } catch(ignored){} }
}

/* null means "not ours": no decoder here, or not a GIF/PNG/WebP/AVIF by content.
   Callers then keep whatever routing they had before this module existed. */
const sniffed = new WeakMap();
function sniff(file){
  if(!supported() || !file || typeof file !== 'object' || typeof file.slice !== 'function')
    return Promise.resolve(null);
  let task = sniffed.get(file);
  if(!task){
    task = inspect(file).catch(() => { sniffed.delete(file); return null; });
    sniffed.set(file, task);
  }
  return task;
}

/* --------------------------------------------------------------------------
   Decoded-frame budget, shared by every image.
   -------------------------------------------------------------------------- */
let totalBytes = 0;
const holding = new Set();          // sources currently holding decoded frames

const byAge = (a, b) => a.lastUsed - b.lastUsed;

/* Images nobody is showing give their frames back first, oldest first. */
function releaseIdle(except, need){
  for(const source of [...holding].filter(item => item !== except && !item.players.size).sort(byAge)){
    if(totalBytes + need <= TOTAL_BYTES) return;
    source.releaseFrames();
  }
}

/* Over the shared budget, the image that is adding frames sheds its own oldest
   ones before it takes frames another playing image is about to show. */
function relieve(current){
  releaseIdle(current, 0);
  for(const source of [current].concat([...holding].filter(item => item !== current).sort(byAge))){
    while(totalBytes > TOTAL_BYTES && source.cache.size > MIN_FRAMES) source.evict();
    if(totalBytes <= TOTAL_BYTES) return;
  }
}

/* At most SCAN_PARALLEL full-frame scans at once. An aborted wait leaves the queue. */
let scansRunning = 0;
const scansWaiting = [];
function scanTurn(signal){
  return new Promise((resolve, reject) => {
    if(signal?.aborted){ reject(released()); return; }
    let start = null;
    const cancel = () => {
      const at = scansWaiting.indexOf(start);
      if(at >= 0){ scansWaiting.splice(at, 1); reject(released()); }
    };
    start = () => {
      signal?.removeEventListener('abort', cancel);
      scansRunning++;
      let done = false;
      resolve(() => {
        if(done) return;
        done = true; scansRunning--;
        const next = scansWaiting.shift(); if(next) next();
      });
    };
    if(scansRunning < SCAN_PARALLEL) start();
    else { scansWaiting.push(start); signal?.addEventListener('abort', cancel, {once: true}); }
  });
}

function checkGeometry(width, height){
  if(!(width > 0 && height > 0)) throw failure('This image reported no picture size.', 415);
  if(width > MAX_DIMENSION || height > MAX_DIMENSION)
    throw failure(`This image is ${width}x${height}; the safe dimension limit is ${MAX_DIMENSION}.`, 415);
  if(width * height * 4 > MAX_FRAME_BYTES)
    throw failure(`This image needs more than ${MAX_FRAME_BYTES} bytes for one frame.`, 415);
}

/* --------------------------------------------------------------------------
   One opened image: its timing table, its decoder and its kept frames.
   -------------------------------------------------------------------------- */
class Source {
  constructor(file, type){
    this.file = file; this.type = type; this.tag = TAGS[type] || 'image';
    this.width = 0; this.height = 0; this.frames = 0; this.format = null; this.hasAlpha = false;
    this.starts = []; this.total = 0; this.repetitions = Infinity; this.frameBytes = 0;
    this.cache = new Map();          // frame index -> VideoFrame, least recently used first
    this.pending = new Map();        // frame index -> decode promise
    this.chain = Promise.resolve();  // decodes and decoder open/close run one at a time
    this.decoder = null; this.opening = null; this.scanning = null;
    this.players = new Set(); this.idleTimer = 0; this.lastUsed = 0;
    this.filling = false; this.fillAfter = 0;
    this.ready = false; this.disposed = false;
  }

  enqueue(task){
    const run = this.chain.then(task, task);
    this.chain = run.then(() => {}, () => {});
    return run;
  }

  decoderReady(){
    if(this.disposed) return Promise.reject(released());
    if(this.decoder) return Promise.resolve(this.decoder);
    if(!this.opening) this.opening = openDecoder(this.file, this.type).then(decoder => {
      this.opening = null;
      if(this.disposed){ try { decoder.close(); } catch(ignored){} throw released(); }
      this.decoder = decoder;
      return decoder;
    }, error => { this.opening = null; throw error; });
    return this.opening;
  }

  /* Only ever called from inside the chain, so no decode is in flight. */
  closeDecoder(){
    const decoder = this.decoder; this.decoder = null;
    if(decoder) try { decoder.close(); } catch(ignored){}
  }

  capacity(){ return Math.max(MIN_FRAMES, Math.floor(SOURCE_BYTES / Math.max(1, this.frameBytes))); }

  keep(index, frame, noEvict){
    if(this.disposed){ frame.close(); return null; }
    const existing = this.cache.get(index);
    if(existing){ frame.close(); return existing; }
    const capacity = this.capacity();
    if(noEvict && this.cache.size >= capacity){ frame.close(); return null; }
    while(this.cache.size >= capacity) this.evict();
    this.cache.set(index, frame); totalBytes += this.frameBytes; holding.add(this);
    if(totalBytes > TOTAL_BYTES) relieve(this);
    this.rest();
    return this.cache.get(index) || null;
  }

  evict(){
    const oldest = this.cache.keys().next();
    if(oldest.done) return;
    const frame = this.cache.get(oldest.value);
    this.cache.delete(oldest.value); totalBytes -= this.frameBytes;
    try { frame.close(); } catch(ignored){}
    if(!this.cache.size) holding.delete(this);
  }

  /* Synchronous. Callers draw at once and never hold the frame. */
  frame(index){
    const frame = this.cache.get(index);
    if(!frame) return null;
    this.cache.delete(index); this.cache.set(index, frame);
    return frame;
  }

  request(index){
    const cached = this.cache.get(index);
    if(cached) return Promise.resolve(cached);
    let task = this.pending.get(index);
    if(task) return task;
    task = this.enqueue(async () => {
      const kept = this.cache.get(index);
      if(kept) return kept;
      const decoder = await this.decoderReady();
      let result;
      try { result = await decoder.decode({frameIndex: index}); }
      catch(error){
        throw failure('Frame ' + (index + 1) + ' could not be decoded: ' + (error && error.message || error), 415);
      }
      return this.keep(index, result.image, false);
    });
    this.pending.set(index, task);
    const clear = () => { if(this.pending.get(index) === task) this.pending.delete(index); };
    task.then(clear, clear);
    return task;
  }

  /* One pass over every frame: the timing table cannot be read any other way,
     and it proves each frame decodes before a Clip is allowed to trigger. */
  scan(onProgress){
    /* dispose() (from an aborted import or a released Clip) stops the loop after
       the frame in flight. */
    if(!this.scanning) this.scanning = this.enqueue(async () => {
      const decoder = await this.decoderReady();
      const track = decoder.tracks.selectedTrack, count = track ? track.frameCount : 0;
      if(!(count > 0)) throw failure('This image has no decodable frame.', 415);
      this.repetitions = track.repetitionCount;
      let starts = new Array(count), total = 0, frames = count;
      for(let index = 0; index < count; index++){
        if(this.disposed) throw released();
        let result;
        try { result = await decoder.decode({frameIndex: index}); }
        catch(error){
          if(this.disposed) throw released();
          /* A damaged or cut-off file plays the frames before the damage, as a browser
             <img> does. Only an image whose first frame fails is rejected. */
          if(index > 0){
            frames = index; starts = starts.slice(0, index);
            this.truncated = {decodedFrames: index, declaredFrames: count, reason: String(error && error.message || error)};
            break;
          }
          throw failure('This image could not be decoded: ' + (error && error.message || error), 415);
        }
        const frame = result.image;
        if(index === 0){
          const width = frame.displayWidth, height = frame.displayHeight;
          try { checkGeometry(width, height); } catch(error){ frame.close(); throw error; }
          this.width = width; this.height = height; this.frameBytes = width * height * 4;
          this.format = frame.format || null;
        }
        if(/A$/.test(String(frame.format || ''))) this.hasAlpha = true;
        starts[index] = total;
        total += frame.duration > MIN_FRAME_US ? frame.duration : DEFAULT_FRAME_US;
        this.keep(index, frame, true);
        if(onProgress) try { onProgress(index + 1, count, 'decode'); } catch(ignored){}
      }
      this.frames = frames; this.starts = starts; this.total = total;
      this.ready = true; this.lastUsed = performance.now();
      if(this.cache.size === frames) this.closeDecoder();
      this.rest();
      return this;
    }).catch(error => { this.scanning = null; throw error; });
    return this.scanning;
  }

  indexAt(time){
    const starts = this.starts;
    let low = 0, high = starts.length - 1;
    if(!(time > 0)) return 0;
    if(time >= this.total) return high;
    while(low < high){
      const middle = (low + high + 1) >> 1;
      if(starts[middle] <= time) low = middle; else high = middle - 1;
    }
    return low;
  }

  /* An image that fits its own and the shared budget is decoded completely once
     it starts moving, so looping, scrubbing and reverse play cost nothing
     afterwards. One that does not fit decodes as it plays and never fills. The
     decoder stays open while the image is shown, so a later miss never re-reads
     the file; it closes when the frames are released after the idle period. */
  fill(){
    if(this.filling || this.disposed || !this.ready || this.cache.size >= this.frames ||
       this.capacity() < this.frames || performance.now() < this.fillAfter) return;
    const need = (this.frames - this.cache.size) * this.frameBytes;
    if(totalBytes + need > TOTAL_BYTES) releaseIdle(this, need);
    if(totalBytes + need > TOTAL_BYTES){ this.fillAfter = performance.now() + FILL_RETRY_MS; return; }
    this.filling = true;
    (async () => {
      for(let index = 0; index < this.frames; index++){
        if(this.disposed || !this.players.size) return;
        if(!this.cache.has(index)) await this.request(index);
      }
      if(this.cache.size < this.frames) this.fillAfter = performance.now() + FILL_RETRY_MS;
    })().catch(() => { this.fillAfter = performance.now() + FILL_RETRY_MS; })
      .finally(() => { this.filling = false; });
  }

  retain(player){
    this.players.add(player); this.lastUsed = performance.now();
    if(this.idleTimer){ clearTimeout(this.idleTimer); this.idleTimer = 0; }
  }

  drop(player){ this.players.delete(player); this.rest(); }

  /* Arms the idle release whenever frames or an open decoder (which holds the
     encoded file) are left with no Player, including after a failed decode. */
  rest(){
    if(this.players.size || this.idleTimer || this.disposed ||
       !this.cache.size && !this.decoder && !this.opening) return;
    this.idleTimer = setTimeout(() => {
      this.idleTimer = 0;
      if(!this.players.size) this.releaseFrames();
    }, IDLE_MS);
  }

  releaseFrames(){
    for(const frame of this.cache.values()){ try { frame.close(); } catch(ignored){} }
    totalBytes -= this.cache.size * this.frameBytes;
    this.cache.clear(); holding.delete(this);
    this.enqueue(() => this.closeDecoder());
  }

  dispose(){
    if(this.disposed) return;
    this.disposed = true;
    if(this.idleTimer){ clearTimeout(this.idleTimer); this.idleTimer = 0; }
    this.releaseFrames();
    for(const player of [...this.players]) player.dispose();
  }
}

/* --------------------------------------------------------------------------
   One playhead. Field for field the surface ArenaMedia and the performance
   scanner read from openlive-dxv.js's DirectDecoder.
   -------------------------------------------------------------------------- */
class Player {
  constructor(media, record, options){
    options = options || {};
    this.media = media; this.record = record; this.source = record.source;
    this.width = media.width; this.height = media.height;
    this.frames = media.frames; this.fps = +record.fps || 0;
    this.transport = 'animated-image';
    this.free = !!options.free; this.started = performance.now();
    this.lastFrame = -1; this.desiredFrame = 0; this.pending = false;
    this.disposed = false; this.failed = null;
    this.onError = typeof options.onError === 'function' ? options.onError : null;
    this.onReady = typeof options.onReady === 'function' ? options.onReady : null;
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.width; this.canvas.height = this.height;
    this.ctx = this.canvas.getContext('2d', {alpha: true, willReadFrequently: false});
    if(!this.ctx){ this.failed = 'The browser cannot allocate the animated image canvas.'; return; }
    /* Each frame replaces the canvas, transparent pixels included. */
    this.ctx.globalCompositeOperation = 'copy';
    media.retain(this);
    /* A caller normally sets the first position right after attaching. */
    queueMicrotask(() => this.pull());
  }

  target(frame){
    this.desiredFrame = Math.max(0, Math.min(this.frames - 1, Math.round(+frame || 0)));
    this.pull();
  }

  /* position is 0..1 of the image's own duration; frames may differ in length. */
  sync(position){
    this.free = false;
    const p = Math.max(0, Math.min(1, +position || 0));
    this.desiredFrame = p >= 1 ? this.frames - 1 : this.media.indexAt(p * this.media.total);
    this.pull();
  }

  tick(){
    if(this.disposed) return null;
    if(this.free && this.media.total > 0){
      const elapsed = (performance.now() - this.started) * 1000;
      this.desiredFrame = this.media.indexAt(elapsed % this.media.total);
    }
    this.pull();
    return this.lastFrame >= 0 ? this.canvas : null;
  }

  pull(){
    if(this.disposed || this.failed || this.desiredFrame === this.lastFrame) return;
    const index = this.desiredFrame, frame = this.media.frame(index);
    if(frame){ this.paint(index, frame); return; }
    if(this.pending) return;
    this.pending = true;
    this.media.request(index).then(() => {
      this.pending = false;
      if(this.disposed) return;
      const wanted = this.desiredFrame;
      const decoded = this.media.frame(wanted) ? wanted : index, picture = this.media.frame(decoded);
      if(picture) this.paint(decoded, picture);
      if(this.desiredFrame !== this.lastFrame) this.pull();
    }, error => {
      this.pending = false;
      if(!this.disposed) this.fail(error);
    });
  }

  paint(index, frame){
    try { this.ctx.drawImage(frame, 0, 0, this.width, this.height); }
    catch(error){ this.fail(error); return; }
    const previous = this.lastFrame;
    this.lastFrame = index; this.media.lastUsed = performance.now();
    if(previous < 0 && this.onReady) try { this.onReady(); } catch(ignored){}
    if(previous < 0 || previous === index) return;
    const media = this.media;
    media.fill();
    if(media.cache.size < media.frames){
      /* Not everything is kept: decode one frame ahead in the direction of travel. */
      const count = this.frames, forward = ((index - previous + count) % count) <= count / 2;
      const next = (index + (forward ? 1 : count - 1)) % count;
      if(!media.cache.has(next)) media.request(next).catch(() => {});
    }
  }

  fail(error){
    if(this.disposed) return;
    this.failed = String(error && error.message || error);
    if(this.onError) try { this.onError(this.failed); } catch(ignored){}
  }

  dispose(){
    if(this.disposed) return;
    this.disposed = true;
    this.media.drop(this);
  }
}

function failedPlayer(record, reason){
  return {record, source: record && record.source, width: +(record && record.width) || 0,
    height: +(record && record.height) || 0, frames: +(record && record.frames) || 0, fps: +(record && record.fps) || 0,
    transport: 'animated-image', free: false, lastFrame: -1, desiredFrame: 0, failed: reason, disposed: false,
    canvas: null, onError: null, onReady: null,
    target(){}, sync(){}, tick(){ return null; }, dispose(){ this.disposed = true; }};
}

/* The record ArenaFiles stores as clip.nativeRecord: the native tier's shape. */
function describe(media, key, file){
  const duration = media.total / 1e6;
  return {state:'ready', transport:'raw-rgba', transports:['raw-rgba'], animatedImage:true,
    source:'animated-image:' + key, key:'animated-image:' + key, mediaKey:key,
    codecTag:media.tag, codecName:media.tag, nativeDecoder:'browser-image',
    width:media.width, height:media.height, codedWidth:media.width, codedHeight:media.height,
    displayWidth:media.width, displayHeight:media.height,
    cleanApertureWidth:media.width, cleanApertureHeight:media.height,
    cleanApertureOffsetX:0, cleanApertureOffsetY:0, pixelAspectRatio:1, rotation:0,
    frames:media.frames, duration:Math.round(duration * 1e6) / 1e6,
    fps:duration > 0 ? Math.round(media.frames / duration * 1e6) / 1e6 : 0,
    texture:null, decodedPixelFormat:media.format, pixelFormat:'RGBA8', alphaMode:'straight',
    hasAlpha:media.hasAlpha, hasAudio:false, embeddedAudio:false, audioPlayback:false,
    audioUnsupportedReason:null, alphaPacked:false, sourceBytes:Number(file && file.size) || 0,
    repetitionCount:Number.isFinite(media.repetitions) ? media.repetitions : null,
    truncated:media.truncated || null};
}

/* allowStill: a Show Clip routed here by its .gif name may hold one frame; it
   still opens, and ArenaFiles gives it a still's Timeline duration.
   signal: an aborted import stops waiting for a scan turn, or stops the scan
   after the frame in flight, and releases everything it decoded. */
async function openMedia(file, onProgress, allowStill, signal){
  if(!supported()) throw failure('This build has no animated image decoder.', 415);
  const info = await sniff(file);
  if(signal?.aborted) throw released();
  if(!info) throw failure('This file is not a readable GIF, PNG, WebP or AVIF image.', 415);
  if(!info.animated && !allowStill) throw failure('This image has only one frame.', 415);
  const media = new Source(file, info.type), abort = () => media.dispose();
  signal?.addEventListener('abort', abort, {once: true});
  let done = null;
  try {
    done = await scanTurn(signal);
    if(signal?.aborted) throw released();
    await media.scan(onProgress);
  } catch(error){ media.dispose(); throw error; }
  finally { signal?.removeEventListener('abort', abort); if(done) done(); }
  return media;
}

/* --------------------------------------------------------------------------
   Show Clips: prepare once per media key, then one Player per attachment.
   -------------------------------------------------------------------------- */
const prepared = new Map();         // media key -> {file, media, record, task}

function prepare(file, mediaKey, onProgress){
  const key = String(mediaKey || '');
  const existing = prepared.get(key);
  if(existing && existing.file === file) return existing.task;
  if(existing) release(key);
  const entry = {file, media: null, record: null, task: null};
  entry.task = openMedia(file, onProgress, true).then(media => {
    if(prepared.get(key) !== entry){ media.dispose(); throw released(); }
    entry.media = media; entry.record = describe(media, key, file);
    return entry.record;
  });
  entry.task.catch(() => { if(prepared.get(key) === entry) prepared.delete(key); });
  prepared.set(key, entry);
  return entry.task;
}

function release(mediaKey){
  const key = String(mediaKey || ''), entry = prepared.get(key);
  if(!entry) return;
  prepared.delete(key);
  if(entry.media) entry.media.dispose();
}

function createDecoder(record, options){
  const entry = record && prepared.get(String(record.mediaKey || ''));
  if(!entry || !entry.media || !entry.media.ready || entry.media.disposed)
    return failedPlayer(record, 'This animated image is no longer open. Add the file again.');
  return new Player(entry.media, record, options);
}

/* --------------------------------------------------------------------------
   Image sources (Broadcast, and Show's Add Source): one looping picture.
   renderFrame(timeMs) shows the frame for the caller's clock, in milliseconds:
   Broadcast's compositor time keeps it moving, a paused Show clock holds it and
   0 shows the first frame. Without a caller (the Add Source preview) the canvas
   animates itself while it is in the document.
   Resolves null when the file is not animated, so the still path is unchanged.
   The animation always loops; a play-once count in the file is not applied.
   -------------------------------------------------------------------------- */
const SELF_DRIVE_AFTER_MS = 250;
async function openSource(file, options){
  const signal = options && options.signal;
  const info = await sniff(file);
  if(!info || !info.animated || signal?.aborted) return null;
  const media = await openMedia(file, null, false, signal);
  if(signal?.aborted){ media.dispose(); return null; }
  const player = new Player(media, describe(media, 'source', file), {free: true});
  try {
    if(player.failed) throw failure(player.failed);
    await media.request(0);
    player.tick();
  } catch(error){ player.dispose(); media.dispose(); throw error; }
  if(signal?.aborted){ player.dispose(); media.dispose(); return null; }
  let drivenAt = -Infinity, loop = 0;
  const selfDrive = () => {
    loop = 0;
    if(player.disposed || media.disposed) return;
    if(player.canvas.isConnected && performance.now() - drivenAt > SELF_DRIVE_AFTER_MS){
      player.free = true; player.tick();
    }
    loop = requestAnimationFrame(selfDrive);
  };
  loop = requestAnimationFrame(selfDrive);
  return {animated: true, type: info.type, width: media.width, height: media.height,
    frames: media.frames, duration: media.total / 1e6, hasAlpha: media.hasAlpha, el: player.canvas,
    renderFrame(timeMs){
      drivenAt = performance.now();
      if(Number.isFinite(timeMs) && media.total > 0){
        const time = (timeMs * 1000) % media.total;
        player.free = false;
        player.desiredFrame = media.indexAt(time < 0 ? time + media.total : time);
        player.pull();
      } else { player.free = true; player.tick(); }
    },
    runtimeStatus(){
      if(media.disposed) return {ok:false, state:'ended', why:'The animated image was released.'};
      if(player.failed) return {ok:false, state:'failed', why:player.failed};
      return player.lastFrame < 0
        ? {ok:false, state:'loading', why:'Waiting for a decoded source frame.'} : {ok:true, state:'ready'};
    },
    dispose(){
      if(loop){ cancelAnimationFrame(loop); loop = 0; }
      player.dispose(); media.dispose();
    }};
}

function stats(){
  return {supported: supported(), prepared: prepared.size, holding: holding.size, decodedBytes: totalBytes,
    budget: {sourceBytes: SOURCE_BYTES, totalBytes: TOTAL_BYTES, idleMs: IDLE_MS}};
}

window.OpenLiveAnimatedImage = {supported, candidate, sniff, prepare, release, createDecoder, openSource, stats};
})();
