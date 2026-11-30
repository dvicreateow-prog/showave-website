/* SHOWAVE Stage Media & Audio Engine (showave-stage-phase-c, 2026-11-16)
   ==========================================================================
   Drives live video textures on Stage LED screens and optional live audio
   reactivity for the Stage workspace:
   - Live SHOWAVE Show / Preview output via OpenLiveProgrammeCapture (direct
     canvas handle, zero extra copies, audio:false) with fallback to #monComp.
   - Local Video / Image file playback (MP4, WebM, PNG, JPG, SVG, drop or pick).
   - Built-in BPM / audio-reactive concert visuals (Prism Pulse, Spectrum,
     Neon Flow, Show Slate) driven by the active brand colour palette.
   - 4x4 fast RGB spill sampler so screens cast live light onto deck & crowd.
   - Opt-in WebAudio microphone FFT envelope for live beat reactivity. */
(function installShowaveStageMedia(global) {
  'use strict';
  if (global.ShowaveStageMedia) return;

  const MODES = Object.freeze([
    { id: 'test', label: 'Test card', texture: false },
    { id: 'show', label: 'Live SHOWAVE Show', texture: true },
    { id: 'preview', label: 'Live SHOWAVE Preview', texture: true },
    { id: 'visual-prism', label: 'Visual · Prism pulse', texture: true, animated: true },
    { id: 'visual-spectrum', label: 'Visual · Audio spectrum', texture: true, animated: true },
    { id: 'visual-plasma', label: 'Visual · Neon flow', texture: true, animated: true },
    { id: 'visual-banner', label: 'Visual · Show slate', texture: true, animated: true },
    { id: 'file', label: 'Video / image file…', texture: true },
    { id: 'colour', label: 'Screen colours', texture: false },
    { id: 'off', label: 'Off', texture: false }
  ]);

  function create(options) {
    const opts = options || {};
    const doc = global.document;
    const hostWindow = opts.hostWindow || (() => { try { return global.parent && global.parent !== global ? global.parent : null; } catch (_) { return null; } });
    const onStatus = opts.onStatus || (() => {});

    const canvas = doc.createElement('canvas');
    canvas.width = 960; canvas.height = 540;
    const ctx = canvas.getContext('2d', { alpha: false });
    const spillCanvas = doc.createElement('canvas');
    spillCanvas.width = 4; spillCanvas.height = 4;
    const spillCtx = spillCanvas.getContext('2d', { willReadFrequently: true });

    let mode = 'test';
    let lease = null;
    let leaseSource = '';
    let leaseRefreshAt = 0;
    let fileKind = '';
    let fileName = '';
    let fileUrl = '';
    let videoEl = null;
    let imageEl = null;
    let lastSpill = [0.65, 0.72, 0.85];
    let lastSpillAt = 0;
    let lastDrawAt = 0;

    /* Optional Microphone FFT */
    let micStream = null, micCtx = null, micAnalyser = null, micBins = null, micActive = false;
    let beatEnergy = 0, lastPeakAt = 0, beatPulse = 0;

    function releaseLease() {
      if (lease && typeof lease.release === 'function') { try { lease.release(); } catch (_) {} }
      lease = null; leaseSource = '';
    }
    function acquireLease(source) {
      if (lease && leaseSource === source) {
        const now = performance.now();
        if (now - leaseRefreshAt > 2500 && typeof lease.refresh === 'function') {
          leaseRefreshAt = now;
          try { if (!lease.refresh()) { lease = null; leaseSource = ''; } } catch (_) { lease = null; leaseSource = ''; }
        }
        return lease;
      }
      releaseLease();
      const host = hostWindow();
      const cap = host && host.OpenLiveProgrammeCapture;
      if (!cap || typeof cap.acquire !== 'function') return null;
      try {
        lease = cap.acquire({ owner: global, source, audio: false });
        leaseSource = source;
        leaseRefreshAt = performance.now();
        return lease;
      } catch (_) {
        lease = null; leaseSource = '';
        return null;
      }
    }

    function clearFile() {
      if (videoEl) { try { videoEl.pause(); videoEl.removeAttribute('src'); videoEl.load(); } catch (_) {} videoEl = null; }
      imageEl = null;
      if (fileUrl) { try { URL.revokeObjectURL(fileUrl); } catch (_) {} fileUrl = ''; }
      fileKind = ''; fileName = '';
    }

    function loadFile(file) {
      if (!file) return false;
      const type = String(file.type || '');
      const name = String(file.name || 'Media');
      const isVideo = /^video\//i.test(type) || /\.(mp4|webm|mov|m4v|ogv)$/i.test(name);
      const isImage = /^image\//i.test(type) || /\.(png|jpe?g|webp|gif|svg|bmp)$/i.test(name);
      if (!isVideo && !isImage) {
        onStatus('Choose a video (MP4/WebM) or image (PNG/JPG/SVG) file for the LED screens.', 'bad');
        return false;
      }
      clearFile();
      fileUrl = URL.createObjectURL(file);
      fileName = name;
      if (isVideo) {
        fileKind = 'video';
        const v = doc.createElement('video');
        v.muted = true; v.loop = true; v.playsInline = true; v.autoplay = true; v.crossOrigin = 'anonymous';
        v.src = fileUrl;
        v.addEventListener('loadeddata', () => { v.play().catch(() => {}); onStatus(`Playing ${name} on stage LED screens.`, 'good'); });
        v.addEventListener('error', () => onStatus(`Could not decode ${name} in this browser.`, 'bad'));
        videoEl = v;
      } else {
        fileKind = 'image';
        const img = new Image();
        img.onload = () => onStatus(`Showing ${name} on stage LED screens.`, 'good');
        img.onerror = () => onStatus(`Could not read ${name}.`, 'bad');
        img.src = fileUrl;
        imageEl = img;
      }
      mode = 'file';
      return true;
    }

    function setMode(next) {
      const m = MODES.find(x => x.id === next) ? next : 'test';
      if (m !== 'show' && m !== 'preview') releaseLease();
      mode = m;
      return mode;
    }

    async function toggleMic() {
      if (micActive) { stopMic(); return false; }
      if (!global.navigator || !global.navigator.mediaDevices || !global.navigator.mediaDevices.getUserMedia) {
        onStatus('Microphone input is not available in this context.', 'bad');
        return false;
      }
      try {
        micStream = await global.navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
        const Ctx = global.AudioContext || global.webkitAudioContext;
        micCtx = new Ctx();
        const src = micCtx.createMediaStreamSource(micStream);
        micAnalyser = micCtx.createAnalyser();
        micAnalyser.fftSize = 256;
        micAnalyser.smoothingTimeConstant = 0.72;
        src.connect(micAnalyser);
        micBins = new Uint8Array(micAnalyser.frequencyBinCount);
        micActive = true;
        onStatus('Mic beat reactive enabled: visuals & stage pulse to live audio.', 'good');
        return true;
      } catch (err) {
        stopMic();
        onStatus(err && err.message ? `Mic unavailable: ${err.message}` : 'Microphone permission declined.', 'bad');
        return false;
      }
    }
    function stopMic() {
      micActive = false;
      if (micStream) { try { micStream.getTracks().forEach(t => t.stop()); } catch (_) {} micStream = null; }
      if (micCtx) { try { micCtx.close(); } catch (_) {} micCtx = null; }
      micAnalyser = null; micBins = null; beatEnergy = 0; beatPulse = 0;
    }
    function audioEnvelope(t, bpm) {
      if (micActive && micAnalyser && micBins) {
        micAnalyser.getByteFrequencyData(micBins);
        let bass = 0, mid = 0, high = 0;
        for (let i = 0; i < 8; i++) bass += micBins[i];
        for (let i = 8; i < 32; i++) mid += micBins[i];
        for (let i = 32; i < 80; i++) high += micBins[i];
        bass /= 8 * 255; mid /= 24 * 255; high /= 48 * 255;
        const avg = bass * 0.65 + mid * 0.25 + high * 0.1;
        if (bass > beatEnergy * 1.25 && bass > 0.22 && t - lastPeakAt > 0.22) { beatPulse = 1; lastPeakAt = t; }
        else beatPulse = Math.max(0, beatPulse * 0.88);
        beatEnergy = beatEnergy * 0.85 + bass * 0.15;
        return { active: true, bass, mid, high, avg, pulse: beatPulse, bins: micBins };
      }
      const beat = (t * (bpm || 120) / 60);
      const frac = beat - Math.floor(beat);
      const pulse = Math.pow(Math.max(0, 1 - frac * 2.8), 2);
      return { active: false, bass: 0.35 + 0.55 * pulse, mid: 0.4 + 0.3 * Math.sin(beat * Math.PI), high: 0.3 + 0.3 * Math.cos(beat * Math.PI * 2), avg: 0.4 + 0.4 * pulse, pulse, bins: null };
    }

    function sampleSpill(source) {
      const now = performance.now();
      if (now - lastSpillAt < 65 || !spillCtx || !source) return lastSpill;
      lastSpillAt = now;
      try {
        spillCtx.drawImage(source, 0, 0, 4, 4);
        const d = spillCtx.getImageData(0, 0, 4, 4).data;
        let r = 0, g = 0, b = 0;
        for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; }
        const n = (d.length / 4) * 255;
        lastSpill = [r / n, g / n, b / n];
      } catch (_) {}
      return lastSpill;
    }

    function drawStandby(title, subtitle) {
      const w = canvas.width, h = canvas.height;
      ctx.fillStyle = '#090c14';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = 'rgba(0, 162, 224, 0.28)';
      ctx.lineWidth = 2;
      ctx.strokeRect(24, 24, w - 48, h - 48);
      ctx.fillStyle = '#d4dde8';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = '700 34px system-ui, sans-serif';
      ctx.fillText(title, w / 2, h / 2 - 20);
      ctx.fillStyle = '#7e90a8';
      ctx.font = '500 20px system-ui, sans-serif';
      ctx.fillText(subtitle, w / 2, h / 2 + 24);
    }

    function drawVisual(kind, t, state) {
      const w = canvas.width, h = canvas.height;
      const pal = (state.colours && state.colours.length ? state.colours : ['#d41367', '#0067c8', '#f7a81b', '#00a2e0']).slice(0, 6);
      const env = state.audio || audioEnvelope(t, state.bpm);
      const bpm = state.bpm || 120, beat = t * bpm / 60;

      if (kind === 'visual-prism') {
        ctx.fillStyle = '#05070c';
        ctx.fillRect(0, 0, w, h);
        ctx.save();
        ctx.translate(w / 2, h / 2);
        const rings = 7;
        for (let r = rings; r >= 1; r--) {
          const phase = (beat * 0.25 + r / rings) % 1;
          const rad = (0.12 + phase * 0.95) * Math.max(w, h) * 0.6;
          const col = pal[r % pal.length];
          ctx.save();
          ctx.rotate(t * 0.45 * (r % 2 ? 1 : -1) + r * 0.35);
          ctx.strokeStyle = col;
          ctx.globalAlpha = (1 - phase) * (0.45 + 0.5 * env.pulse);
          ctx.lineWidth = 4 + env.bass * 12;
          ctx.beginPath();
          for (let k = 0; k <= 6; k++) {
            const a = k / 6 * Math.PI * 2;
            const px = Math.cos(a) * rad, py = Math.sin(a) * rad;
            if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
          }
          ctx.stroke();
          ctx.restore();
        }
        const g = ctx.createRadialGradient(0, 0, 10, 0, 0, w * 0.45);
        g.addColorStop(0, pal[Math.floor(beat) % pal.length]);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.globalAlpha = 0.25 + 0.35 * env.pulse;
        ctx.fillStyle = g;
        ctx.fillRect(-w / 2, -h / 2, w, h);
        ctx.restore();
      } else if (kind === 'visual-spectrum') {
        ctx.fillStyle = '#05070b';
        ctx.fillRect(0, 0, w, h);
        const bars = 48, bw = w / bars;
        for (let i = 0; i < bars; i++) {
          const u = i / (bars - 1);
          let val;
          if (env.bins) {
            const idx = Math.min(env.bins.length - 1, Math.floor(u * 48));
            val = env.bins[idx] / 255;
          } else {
            val = 0.2 + 0.72 * Math.abs(Math.sin(beat * Math.PI + i * 0.28)) * (0.45 + 0.55 * Math.cos(t * 2.1 + u * 5));
          }
          const bh = Math.max(8, val * h * 0.78);
          const col = pal[Math.floor(u * pal.length) % pal.length];
          ctx.fillStyle = col;
          ctx.globalAlpha = 0.88;
          ctx.fillRect(i * bw + 3, h / 2 - bh / 2, bw - 6, bh);
          ctx.fillStyle = '#ffffff';
          ctx.globalAlpha = 0.75;
          ctx.fillRect(i * bw + 3, h / 2 - bh / 2 - 4, bw - 6, 3);
        }
        ctx.globalAlpha = 1;
      } else if (kind === 'visual-plasma') {
        const g = ctx.createLinearGradient(0, 0, w, h);
        const c0 = pal[Math.floor(beat * 0.25) % pal.length];
        const c1 = pal[(Math.floor(beat * 0.25) + 1) % pal.length];
        const c2 = pal[(Math.floor(beat * 0.25) + 2) % pal.length];
        g.addColorStop(0, c0); g.addColorStop(0.5, c1); g.addColorStop(1, c2);
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
        for (let k = 0; k < 5; k++) {
          const cx = w * (0.5 + 0.36 * Math.sin(t * 0.7 + k * 1.4));
          const cy = h * (0.5 + 0.36 * Math.cos(t * 0.55 + k * 1.9));
          const rg = ctx.createRadialGradient(cx, cy, 10, cx, cy, w * (0.28 + 0.1 * env.pulse));
          rg.addColorStop(0, pal[(k + 1) % pal.length]);
          rg.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.globalCompositeOperation = 'screen';
          ctx.fillStyle = rg;
          ctx.fillRect(0, 0, w, h);
        }
        ctx.globalCompositeOperation = 'source-over';
      } else {
        /* visual-banner: Show slate */
        const grad = ctx.createLinearGradient(0, 0, w, h);
        grad.addColorStop(0, '#090c16');
        grad.addColorStop(1, '#10182b');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);
        const accent = pal[0] || '#00a2e0';
        ctx.fillStyle = accent;
        ctx.fillRect(0, 0, w, 10);
        ctx.fillRect(0, h - 10, w, 10);
        ctx.strokeStyle = accent;
        ctx.globalAlpha = 0.28 + 0.4 * env.pulse;
        ctx.lineWidth = 3;
        ctx.strokeRect(36, 36, w - 72, h - 72);
        ctx.globalAlpha = 1;
        const showName = String(state.showName || 'SHOWAVE LIVE').toUpperCase();
        ctx.fillStyle = '#f2f6fb';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.font = '800 64px system-ui, sans-serif';
        ctx.fillText(showName.slice(0, 28), w / 2, h / 2 - 26);
        ctx.fillStyle = accent;
        ctx.font = '700 28px ui-monospace, monospace';
        const sec = Math.floor(t), mm = String(Math.floor(sec / 60)).padStart(2, '0'), ss = String(sec % 60).padStart(2, '0');
        ctx.fillText(`${Math.round(bpm)} BPM  ·  ${mm}:${ss}  ·  STAGE PREVIEW`, w / 2, h / 2 + 44);
      }
    }

    function updateTexture(renderer, t, state) {
      const def = MODES.find(m => m.id === mode);
      if (!def || !def.texture) {
        if (renderer) renderer.setScreenTexture(null);
        return { animated: false, spill: null };
      }
      let source = null, animated = !!def.animated;
      if (mode === 'show' || mode === 'preview') {
        const srcName = mode === 'show' ? 'composition' : 'preview';
        const l = acquireLease(srcName);
        if (l && l.canvas && l.canvas.width > 1 && l.canvas.height > 1) {
          source = l.canvas;
          animated = true;
        } else {
          const host = hostWindow();
          const fallbackId = mode === 'show' ? 'monComp' : 'monPreview';
          const mon = host && host.document && host.document.getElementById(fallbackId);
          if (mon && mon.width > 1 && mon.height > 1) { source = mon; animated = true; }
          else {
            drawStandby(mode === 'show' ? 'SHOWAVE Live Show' : 'SHOWAVE Live Preview', 'Open this Stage inside SHOWAVE and play a clip to see it here');
            source = canvas;
          }
        }
      } else if (mode === 'file') {
        if (fileKind === 'video' && videoEl && videoEl.readyState >= 2) {
          source = videoEl;
          animated = !videoEl.paused;
        } else if (fileKind === 'image' && imageEl && imageEl.complete && imageEl.naturalWidth > 0) {
          source = imageEl;
          animated = false;
        } else {
          drawStandby('Drop a video or image onto the stage', fileName ? `Loading ${fileName}…` : 'MP4, WebM, PNG, JPG or SVG');
          source = canvas;
        }
      } else {
        const now = performance.now();
        if (now - lastDrawAt >= 14) { drawVisual(mode, t, state); lastDrawAt = now; }
        source = canvas;
        animated = true;
      }
      if (renderer && source) renderer.setScreenTexture(source);
      const spill = source ? sampleSpill(source) : null;
      return { animated, spill };
    }

    /* ------------------------------------------------------------------ live sources for single screens
       The Screens menu drives picture slot 0. A screen can instead choose one of these live sources, each with its own
       slot: the Show output, the Show preview, the Broadcast programme and the Sign programme. A source is read only
       while a screen asks for it, a picture is sent to the graphics card only when it changed, and a slow machine gets
       fewer sends a second. A source that is not ready shows a plain card that says what to do. */
    const FEEDS = Object.freeze({
      show: Object.freeze({ slot: 1, label: 'SHOWAVE Show' }), preview: Object.freeze({ slot: 2, label: 'Show preview' }),
      broadcast: Object.freeze({ slot: 3, label: 'Broadcast programme' }), sign: Object.freeze({ slot: 4, label: 'Sign' })
    });
    const feeds = new Map();
    function feedEntry(id) {
      let f = feeds.get(id);
      if (!f) { f = { id, lease: null, leaseAt: 0, triedAt: 0, stamp: null, sentAt: 0, text: '', action: '', live: false, card: null, cardKey: '', sign: null, signKey: '', signTick: 0, project: '' }; feeds.set(id, f); }
      return f;
    }
    function workspaceFrame(id) {
      try {
        const host = hostWindow(), hub = host && host.OpenLiveWorkspaceHost, frame = hub && typeof hub.getFrame === 'function' ? hub.getFrame(id) : null;
        return frame && frame.contentWindow ? frame.contentWindow : null;
      } catch (_) { return null; }
    }
    function feedCard(f, title, line) {
      const key = title + '|' + line;
      if (!f.card) { f.card = doc.createElement('canvas'); f.card.width = 640; f.card.height = 360; }
      if (f.cardKey === key) return false;
      const c = f.card.getContext('2d', { alpha: false }), w = 640, h = 360;
      c.fillStyle = '#090c14'; c.fillRect(0, 0, w, h);
      c.strokeStyle = 'rgba(0, 162, 224, 0.28)'; c.lineWidth = 2; c.strokeRect(16, 16, w - 32, h - 32);
      c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillStyle = '#d4dde8'; c.font = '700 30px system-ui, sans-serif'; c.fillText(title, w / 2, h / 2 - 22);
      c.fillStyle = '#7e90a8'; c.font = '500 16px system-ui, sans-serif'; c.fillText(line, w / 2, h / 2 + 20, w - 60);
      f.cardKey = key;
      return true;
    }
    function releaseFeed(f) {
      if (f.lease && typeof f.lease.release === 'function') { try { f.lease.release(); } catch (_) {} }
      f.lease = null;
      if (f.sign) { try { f.sign.dispose(); } catch (_) {} }
      f.sign = null; f.signKey = ''; f.stamp = null; f.live = false; f.text = ''; f.action = ''; f.cardKey = '';
    }
    /* The picture of one source when it is live: { source, stamp }. Otherwise null, with f.text saying why. */
    function feedPicture(f, now) {
      f.action = ''; f.ok = true;
      if (f.id === 'show' || f.id === 'preview') {
        const host = hostWindow(), cap = host && host.OpenLiveProgrammeCapture;
        if (f.lease && now - f.leaseAt > 2500 && typeof f.lease.refresh === 'function') {
          f.leaseAt = now;
          try { if (!f.lease.refresh()) f.lease = null; } catch (_) { f.lease = null; }
        }
        if (!f.lease && cap && typeof cap.acquire === 'function' && now - f.triedAt > 1500) {
          f.triedAt = now;
          try { f.lease = cap.acquire({ owner: global, source: f.id === 'show' ? 'composition' : 'preview', audio: false }); f.leaseAt = now; } catch (_) { f.lease = null; }
        }
        const canvas = f.lease && f.lease.canvas && f.lease.canvas.width > 1 && f.lease.canvas.height > 1 ? f.lease.canvas : null;
        let monitor = null;
        if (!canvas) { try { monitor = host && host.document ? host.document.getElementById(f.id === 'show' ? 'monComp' : 'monPreview') : null; } catch (_) { monitor = null; } }
        const source = canvas || (monitor && monitor.width > 1 && monitor.height > 1 ? monitor : null);
        if (source) { f.text = canvas ? 'Live from the Show.' : 'Live from the Show monitor, at lower detail.'; return { source, stamp: null }; }
        f.text = 'Open this Stage inside SHOWAVE and play a clip in the Show.';
        return null;
      }
      if (f.id === 'broadcast') {
        const win = workspaceFrame('broadcast');
        let info = null;
        try { info = win && win.OpenLiveStudio && typeof win.OpenLiveStudio.frameInfo === 'function' ? win.OpenLiveStudio.frameInfo('16x9') : null; } catch (_) { info = null; }
        if (info && info.canvas && info.canvas.width > 1 && info.canvas.height > 1) { f.text = 'Live from the Broadcast programme.'; return { source: info.canvas, stamp: info.stamp == null ? null : info.stamp }; }
        let hosted = false;
        try { const host = hostWindow(); hosted = !!(host && host.OpenLiveWorkspaceHost); } catch (_) {}
        if (!hosted) { f.text = 'Open this Stage inside SHOWAVE to see Broadcast.'; return null; }
        if (win) { f.text = 'Broadcast is starting.'; return null; }
        f.text = 'Broadcast has not been opened yet.'; f.action = 'Start Broadcast in the background';
        return null;
      }
      if (f.id === 'sign') {
        const api = global.OpenLiveSigningSource, win = workspaceFrame('signing');
        try {
          const studio = win && win.ShowaveSigningStudio, p = studio && studio.project, project = typeof p === 'string' ? p : p && typeof p.id === 'string' ? p.id : '';
          if (/^[a-z0-9-]{3,40}$/.test(project)) f.project = project + '|' + (studio.channel === 'rehearsal' ? 'rehearsal' : 'live');
        } catch (_) {}
        if (!api || typeof api.create !== 'function') { f.text = 'The Sign source is not part of this copy of SHOWAVE.'; return null; }
        if (!f.project) { f.text = 'Open your signing project in Sign once.'; return null; }
        if (f.signKey !== f.project) {
          if (f.sign) { try { f.sign.dispose(); } catch (_) {} f.sign = null; }
          const parts = f.project.split('|');
          try { f.sign = api.create({ project: parts[0], channel: parts[1], follow: 'live' }, { document: doc }); f.signKey = f.project; f.signTick = 0; }
          catch (error) { f.sign = null; f.signKey = ''; f.text = 'Sign could not start: ' + (error && error.message ? error.message : 'no reason given'); return null; }
        }
        try { if (f.sign.renderFrame() === true) f.signTick++; } catch (_) {}
        let status = null;
        try { status = f.sign.runtimeStatus(); } catch (_) { status = null; }
        f.ok = !!(status && status.state === 'ready' && !status.warning);
        f.text = f.ok ? 'Live from Sign.' : status && status.warning ? String(status.warning) : 'Preparing Sign.';
        return f.sign.el && f.sign.el.width > 1 ? { source: f.sign.el, stamp: f.signTick } : null;
      }
      return null;
    }
    /* Called every frame with the sources the screens ask for. Returns whether a live picture is running and a note
       that changes when a source starts, stops or changes its message. */
    function updateFeeds(renderer, wanted, options) {
      const now = performance.now(), slow = !!(options && options.slow);
      let animated = false, note = '';
      Object.keys(FEEDS).forEach(id => {
        const def = FEEDS[id], f = feedEntry(id);
        if (!wanted || !wanted.has(id)) {
          if (f.lease || f.sign || f.live || f.cardKey) { releaseFeed(f); if (renderer) renderer.setScreenTexture(null, def.slot); }
          return;
        }
        const picture = feedPicture(f, now);
        const ready = !!(renderer && renderer.screenSlotReady && renderer.screenSlotReady(def.slot));
        if (picture) {
          const gap = slow ? 90 : picture.stamp == null ? 30 : 0, fresh = picture.stamp == null || picture.stamp !== f.stamp;
          if (renderer && (!ready || !f.live || (fresh && now - f.sentAt >= gap))) { renderer.setScreenTexture(picture.source, def.slot); f.stamp = picture.stamp; f.sentAt = now; }
          f.live = true; f.cardKey = ''; if (f.ok) animated = true;
          if ((id === 'show' || id === 'preview') && now - (f.litAt || 0) > 1000) { f.litAt = now; f.lit = pictureLit(picture.source); }
        } else {
          f.lit = false;
          const drawn = feedCard(f, def.label, f.text);
          if (renderer && (drawn || !ready || f.live)) renderer.setScreenTexture(f.card, def.slot);
          f.live = false;
        }
        note += id + ':' + (f.live && f.ok ? 1 : 0) + ':' + f.text + ';';
      });
      return { animated, note };
    }
    function feedStatus(id) { const f = feeds.get(id); return f ? { live: !!(f.live && f.ok), lit: !!(f.live && f.lit), text: f.text, action: f.action } : { live: false, lit: false, text: '', action: '' }; }
    /* Whether a picture shows anything at all: the brightest of 16 samples. Used to switch automatic walls. */
    let litCanvas = null, litCtx = null;
    function pictureLit(source) {
      try {
        if (!litCanvas) { litCanvas = doc.createElement('canvas'); litCanvas.width = 4; litCanvas.height = 4; litCtx = litCanvas.getContext('2d', { willReadFrequently: true }); }
        litCtx.clearRect(0, 0, 4, 4); litCtx.drawImage(source, 0, 0, 4, 4);
        const d = litCtx.getImageData(0, 0, 4, 4).data;
        let peak = 0; for (let i = 0; i < d.length; i += 4) peak = Math.max(peak, d[i], d[i + 1], d[i + 2]);
        return peak > 10;
      } catch (_) { return false; }
    }
    function feedReport() { const out = {}; Object.keys(FEEDS).forEach(id => { const f = feeds.get(id); out[id] = { slot: FEEDS[id].slot, live: !!(f && f.live && f.ok), text: f ? f.text : '', project: f ? f.project : '' }; }); return out; }
    /* Starts a workspace in the background so its picture can play on a screen. Only Broadcast needs this. */
    function openFeed(id) {
      if (id !== 'broadcast') return false;
      try { const host = hostWindow(), hub = host && host.OpenLiveWorkspaceHost; if (hub && typeof hub.preload === 'function') { hub.preload('broadcast'); return true; } } catch (_) {}
      return false;
    }

    /* ------------------------------------------------------------------ Grid Tool pictures
       One atlas canvas, in picture slot 5, holds the pixel-map picture of every Grid Tool layout a screen asks for: the
       Grid Tool's own picture when it published one (hub gridWall, written when a layout is sent with the Broadcast
       tick), otherwise SHOWAVE's own drawing of the layout's screens and cabinets. Redrawn only when a layout changes. */
    const GRID_SLOT = 5, ATLAS_W = 2048;
    let atlas = null, atlasKey = '', atlasRects = new Map();
    const pictureImages = new Map();
    function drawPixelMap(c, x, y, w, h, pic) {
      c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip();
      c.fillStyle = '#0b0e14'; c.fillRect(x, y, w, h);
      const sx = w / pic.width, sy = h / pic.height;
      (pic.cards || []).forEach((card, ci) => {
        const o = card.output || {}, ox = +o.xPx || 0, oy = +o.yPx || 0, ow = +o.widthPx || 0, oh = +o.heightPx || 0;
        if (ow <= 0 || oh <= 0) return;
        const cx = x + ox * sx, cy = y + oy * sy, cw = ow * sx, ch = oh * sy, hue = (ci * 67 + 205) % 360;
        const cols = Math.max(1, +card.cols || 1), rows = Math.max(1, +card.rows || 1);
        let cells = (Array.isArray(card.cabinetRects) ? card.cabinetRects : []).map(r => ({ c: +r.column || 0, r: +r.row || 0, x: +r.x || 0, y: +r.y || 0, w: +r.w || 0, h: +r.h || 0 })).filter(r => r.w > 0 && r.h > 0);
        if (!cells.length) { cells = []; for (let r = 0; r < rows; r++) for (let k = 0; k < cols; k++) cells.push({ c: k, r, x: k * ow / cols, y: r * oh / rows, w: ow / cols, h: oh / rows }); }
        const labels = Math.min(cw / cols, ch / rows) > 24;
        cells.forEach(cell => {
          const px = cx + cell.x * sx, py = cy + cell.y * sy, pw = cell.w * sx, ph = cell.h * sy;
          c.fillStyle = `hsl(${hue}, 58%, ${(cell.c + cell.r) % 2 ? 28 : 40}%)`; c.fillRect(px, py, pw, ph);
          c.strokeStyle = 'rgba(255,255,255,0.32)'; c.lineWidth = 1; c.strokeRect(px + 0.5, py + 0.5, Math.max(0, pw - 1), Math.max(0, ph - 1));
          if (labels) { c.fillStyle = 'rgba(255,255,255,0.7)'; c.font = `600 ${Math.max(8, Math.min(16, ph * 0.22))}px system-ui, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(String.fromCharCode(65 + (cell.c % 26)) + (cell.r + 1), px + pw / 2, py + ph / 2); }
        });
        c.strokeStyle = '#ffffff'; c.lineWidth = 2; c.strokeRect(cx + 1, cy + 1, Math.max(0, cw - 2), Math.max(0, ch - 2));
        const t = Math.max(10, Math.min(30, ch * 0.12)), bw = Math.min(cw * 0.9, 440);
        c.fillStyle = 'rgba(0,0,0,0.55)'; c.fillRect(cx + (cw - bw) / 2, cy + ch / 2 - t * 1.1, bw, t * 2.4);
        c.fillStyle = '#ffffff'; c.textAlign = 'center'; c.textBaseline = 'middle';
        c.font = `700 ${t}px system-ui, sans-serif`; c.fillText(String(card.name || 'Screen'), cx + cw / 2, cy + ch / 2 - t * 0.35, cw * 0.86);
        c.font = `500 ${Math.round(t * 0.62)}px system-ui, sans-serif`; c.fillText(`${Math.round(ow)} × ${Math.round(oh)} px`, cx + cw / 2, cy + ch / 2 + t * 0.62, cw * 0.86);
      });
      c.restore();
    }
    /* pictures: [{ id, key, width, height, svg, svgKey, cards }]. Returns { rects: Map(id -> [u0, v0, u1, v1]), changed }. */
    function gridAtlas(renderer, pictures) {
      const list = (Array.isArray(pictures) ? pictures : []).filter(p => p && p.width > 0 && p.height > 0);
      if (!list.length) {
        if (atlas && renderer) renderer.setScreenTexture(null, GRID_SLOT);
        const had = atlasRects.size > 0; atlas = null; atlasKey = ''; atlasRects = new Map();
        return { rects: atlasRects, changed: had };
      }
      list.forEach(p => {
        if (!p.svg) return;
        const k = p.id + '|' + (p.svgKey || p.svg.length), have = pictureImages.get(p.id);
        if (have && have.key === k) return;
        if (have && have.url) { try { URL.revokeObjectURL(have.url); } catch (_) {} }
        const entry = { key: k, img: new Image(), ready: false, failed: false, url: '' };
        pictureImages.set(p.id, entry);
        entry.img.onload = () => { entry.ready = true; atlasKey = ''; };
        entry.img.onerror = () => { entry.failed = true; atlasKey = ''; };
        try { entry.url = URL.createObjectURL(new Blob([p.svg], { type: 'image/svg+xml' })); entry.img.src = entry.url; } catch (_) { entry.failed = true; }
      });
      const key = list.map(p => { const e = pictureImages.get(p.id); return `${p.id}:${p.key}:${p.width}x${p.height}:${p.svg ? (e && e.ready ? 'svg' : e && e.failed ? 'own' : 'wait') : 'own'}`; }).join(';');
      if (atlas && key === atlasKey) return { rects: atlasRects, changed: false };
      const cells = [];
      let x = 0, y = 0, rowH = 0;
      list.forEach(p => {
        const s = Math.min(1, 1024 / p.width, 512 / p.height), w = Math.max(16, Math.round(p.width * s)), h = Math.max(16, Math.round(p.height * s));
        if (x + w > ATLAS_W) { x = 0; y += rowH + 4; rowH = 0; }
        cells.push({ p, x, y, w, h }); x += w + 4; rowH = Math.max(rowH, h);
      });
      const H = Math.min(2048, Math.max(16, Math.pow(2, Math.ceil(Math.log2(y + rowH)))));
      if (!atlas) atlas = doc.createElement('canvas');
      atlas.width = ATLAS_W; atlas.height = H;
      const c = atlas.getContext('2d', { alpha: false });
      c.fillStyle = '#000'; c.fillRect(0, 0, ATLAS_W, H);
      const rects = new Map();
      cells.forEach(({ p, x: cx, y: cy, w, h }) => {
        const e = pictureImages.get(p.id);
        if (p.svg && e && e.ready) { try { c.drawImage(e.img, cx, cy, w, h); } catch (_) { drawPixelMap(c, cx, cy, w, h, p); } }
        else drawPixelMap(c, cx, cy, w, h, p);
        rects.set(p.id, [cx / ATLAS_W, 1 - (cy + h) / H, (cx + w) / ATLAS_W, 1 - cy / H]);
      });
      if (renderer) renderer.setScreenTexture(atlas, GRID_SLOT);
      atlasKey = key; atlasRects = rects;
      return { rects, changed: true };
    }
    function gridAtlasReport() { return { layouts: [...atlasRects.keys()], width: atlas ? atlas.width : 0, height: atlas ? atlas.height : 0, published: [...pictureImages.entries()].filter(([, e]) => e.ready).map(([id]) => id) }; }

    /* ------------------------------------------------------------------ Display pictures
       Each display (a screen, a podium or plinth display, a booth front, a Grid Tool layout) can show its own picture: a
       picture or video the user chose on this computer, or a holding slide in the Grid Tool canvas look with the DVI seal
       naming the display, drawn by the Grid Tool's own ShowaveOutputChecker. Still pictures and holding slides share one
       atlas in slot 6, redrawn only when one of them changes; videos share a second, smaller atlas in slot 7, refreshed at
       most 30 times a second while one plays, so a playing video never re-sends the still pictures. Chosen files stay in
       this window's memory only: nothing is written to disk, to the hub or to the layout, and a large photo is kept scaled
       down to 1920 px. A video nobody shows is paused. */
    const STILL_SLOT = 6, VIDEO_SLOT = 7, HOLD_FILLS = Object.freeze(['checks', 'modules', 'cabinets', 'mask', 'plain']);
    const KEEP_MAX = 1920, STILL_AREA = 1024 * 1024, VIDEO_AREA = 512 * 512, ATLAS_MAX = 2048;
    const onChange = typeof opts.onChange === 'function' ? opts.onChange : () => {};
    const pictureStore = new Map();
    let pictureSeq = 0;
    const stills = { canvas: null, key: '', rects: new Map() }, motion = { canvas: null, key: '', rects: new Map(), cells: [], at: 0, times: '' };
    function pictureKind(file) {
      const type = String(file && file.type || ''), name = String(file && file.name || '');
      if (/^video\//i.test(type) || /\.(mp4|webm|mov|m4v|ogv)$/i.test(name)) return 'video';
      if (/^image\//i.test(type) || /\.(png|jpe?g|webp|gif|svg|bmp|avif)$/i.test(name)) return 'image';
      return '';
    }
    /* Keeps a chosen file for this window only. Returns { ok, key, name, kind } or { ok: false, message }. */
    function addPicture(file) {
      const kind = file ? pictureKind(file) : '';
      if (!kind) return { ok: false, message: 'Choose a picture (PNG, JPG, WebP, GIF, SVG) or a video (MP4, WebM, MOV) for this display.' };
      const key = `pic-${++pictureSeq}-${Date.now().toString(36)}`, name = String(file.name || (kind === 'video' ? 'Video' : 'Picture')).slice(0, 120);
      const entry = { key, name, kind, ready: false, failed: false, width: 0, height: 0, canvas: null, video: null, url: '' };
      const changed = () => { stills.key = ''; motion.key = ''; onChange(entry.key); };
      try { entry.url = URL.createObjectURL(file); } catch (_) { return { ok: false, message: `${name} could not be opened in this window.` }; }
      pictureStore.set(key, entry);
      if (kind === 'video') {
        const v = doc.createElement('video');
        v.muted = true; v.loop = true; v.playsInline = true; v.preload = 'auto';
        v.addEventListener('loadeddata', () => { entry.ready = true; entry.width = v.videoWidth; entry.height = v.videoHeight; changed(); }, { once: true });
        v.addEventListener('error', () => { entry.failed = true; changed(); onStatus(`${name} could not be played in this window. Try an MP4 (H.264) or WebM file.`, 'bad'); }, { once: true });
        v.src = entry.url; entry.video = v;
      } else {
        const img = new Image();
        img.onload = () => {
          const w0 = img.naturalWidth || 1024, h0 = img.naturalHeight || 1024, s = Math.min(1, KEEP_MAX / Math.max(w0, h0));
          const c = doc.createElement('canvas'); c.width = Math.max(2, Math.round(w0 * s)); c.height = Math.max(2, Math.round(h0 * s));
          try { c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); entry.canvas = c; entry.width = w0; entry.height = h0; entry.ready = true; } catch (_) { entry.failed = true; }
          try { URL.revokeObjectURL(entry.url); } catch (_) {}
          entry.url = ''; changed();
        };
        img.onerror = () => { entry.failed = true; try { URL.revokeObjectURL(entry.url); } catch (_) {} entry.url = ''; changed(); onStatus(`${name} could not be read as a picture.`, 'bad'); };
        img.src = entry.url;
      }
      return { ok: true, key, name, kind };
    }
    /* A picture that ships with SHOWAVE (the default artwork of the digital podium and plinth), kept under a fixed
       key so a display can name it without a file of the user's. Loaded once; asked for again after a release. */
    function builtinPicture(key, url, name) {
      if (!key || !url || pictureStore.has(key)) return false;
      const entry = { key, name: String(name || 'Artwork').slice(0, 120), kind: 'image', ready: false, failed: false, width: 0, height: 0, canvas: null, video: null, url: '', builtin: true };
      const changed = () => { stills.key = ''; motion.key = ''; onChange(entry.key); };
      pictureStore.set(key, entry);
      const img = new Image();
      img.onload = () => {
        const w0 = img.naturalWidth || 1080, h0 = img.naturalHeight || 1920, s = Math.min(1, KEEP_MAX / Math.max(w0, h0));
        const c = doc.createElement('canvas'); c.width = Math.max(2, Math.round(w0 * s)); c.height = Math.max(2, Math.round(h0 * s));
        try { c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); entry.canvas = c; entry.width = w0; entry.height = h0; entry.ready = true; } catch (_) { entry.failed = true; }
        changed();
      };
      img.onerror = () => { entry.failed = true; changed(); };
      img.src = url;
      return true;
    }
    function pictureInfo(key) {
      const p = pictureStore.get(key);
      return p ? { known: true, name: p.name, kind: p.kind, ready: p.ready, failed: p.failed, width: p.width, height: p.height, playing: !!(p.video && !p.video.paused) } : { known: false };
    }
    function pictureReport() { return [...pictureStore.values()].map(p => ({ key: p.key, name: p.name, kind: p.kind, ready: p.ready, failed: p.failed, width: p.width, height: p.height, playing: !!(p.video && !p.video.paused), kept: p.canvas ? [p.canvas.width, p.canvas.height] : null })); }

    /* The Grid Tool's own checker settings (hub checker.settings) in its canvas look, with the chosen fill and the seal. */
    function holdSettings(fill) {
      const C = global.ShowaveOutputChecker;
      if (!C || typeof C.normalizeSettings !== 'function') return null;
      let base = null;
      try { const hub = global.OpenLiveHub; base = hub && typeof hub.get === 'function' ? hub.get('checker.settings', null) : null; } catch (_) { base = null; }
      try {
        const raw = JSON.parse(JSON.stringify(C.normalizeSettings(base || {})));
        raw.look = 'canvas'; raw.canvas = Object.assign({}, raw.canvas, { fill: HOLD_FILLS.includes(fill) ? fill : 'checks', seal: true });
        return C.normalizeSettings(raw);
      } catch (_) { return null; }
    }
    /* One screen of a holding slide. part: { key, name, label, color, x, y, w, h (pixels), cols, rows, cabinet, cabinetRects, lcd }. */
    function holdPart(c, box, part, settings, index) {
      const C = global.ShowaveOutputChecker, cab = part.cabinet || {};
      const colour = /^#[0-9a-f]{6}$/i.test(part.color || '') ? part.color : C && typeof C.screenStyle === 'function' ? C.screenStyle(part.key || String(index), index).accent : '#0a84ff';
      if (settings && C && typeof C.paint === 'function' && typeof C.screenOf === 'function') {
        try {
          const screen = C.screenOf({ name: part.name, wallName: part.label, color: colour, cols: part.lcd ? 0 : part.cols, rows: part.lcd ? 0 : part.rows,
            cabinetW: part.lcd ? 0 : cab.widthMm, cabinetH: part.lcd ? 0 : cab.heightMm, pixelsW: cab.pixelsW, pixelsH: cab.pixelsH });
          C.paint(c, box, { settings, screen, accent: colour, nativeWidth: part.w, nativeHeight: part.h, columns: part.cols, rows: part.rows,
            cabinetRects: Array.isArray(part.cabinetRects) && part.cabinetRects.length ? part.cabinetRects : undefined, label: [part.name, `${Math.round(part.w)} × ${Math.round(part.h)} px`], coordinateLabel: false });
          return true;
        } catch (_) {}
      }
      /* Without the Grid Tool's drawing: checks in the display colour, its name and size. */
      c.save(); c.beginPath(); c.rect(box.x, box.y, box.w, box.h); c.clip();
      c.fillStyle = '#0b0e14'; c.fillRect(box.x, box.y, box.w, box.h);
      const n = Math.max(2, Math.round(box.w / 24)), cell = box.w / n;
      c.fillStyle = colour; c.globalAlpha = 0.35;
      for (let y = 0; y * cell < box.h; y++) for (let x = 0; x < n; x++) if ((x + y) % 2 === 0) c.fillRect(box.x + x * cell, box.y + y * cell, cell, cell);
      c.globalAlpha = 1; c.strokeStyle = colour; c.lineWidth = 2; c.strokeRect(box.x + 1, box.y + 1, box.w - 2, box.h - 2);
      const t = Math.max(10, Math.min(36, box.h * 0.08));
      c.fillStyle = '#ffffff'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = `700 ${t}px system-ui, sans-serif`;
      c.fillText(String(part.name || 'Display'), box.x + box.w / 2, box.y + box.h / 2 - t * 0.6, box.w * 0.9);
      c.font = `500 ${Math.round(t * 0.6)}px system-ui, sans-serif`; c.fillText(`${Math.round(part.w)} × ${Math.round(part.h)} px`, box.x + box.w / 2, box.y + box.h / 2 + t * 0.6, box.w * 0.9);
      c.restore();
      return false;
    }
    /* hold: { fill, w, h (pixels of the whole slide), parts: [...] }: one part for a display, one per screen for a Grid Tool layout. */
    function drawHold(c, x, y, w, h, hold) {
      const settings = holdSettings(hold.fill), kx = w / Math.max(1, hold.w), ky = h / Math.max(1, hold.h);
      c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip();
      c.fillStyle = '#020203'; c.fillRect(x, y, w, h);
      (hold.parts || []).forEach((part, i) => {
        const box = { x: x + (+part.x || 0) * kx, y: y + (+part.y || 0) * ky, w: (+part.w || 0) * kx, h: (+part.h || 0) * ky };
        if (box.w >= 2 && box.h >= 2) holdPart(c, box, part, settings, i);
      });
      c.restore();
    }
    function wrapText(c, text, maxWidth, maxLines) {
      const words = String(text).split(/\s+/), lines = [];
      let line = '';
      words.forEach(word => { const next = line ? line + ' ' + word : word; if (line && c.measureText(next).width > maxWidth) { lines.push(line); line = word; } else line = next; });
      if (line) lines.push(line);
      return lines.length > maxLines ? lines.slice(0, maxLines - 1).concat(lines.slice(maxLines - 1).join(' ')) : lines;
    }
    function drawNote(c, x, y, w, h, title, line) {
      c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip();
      const g = c.createLinearGradient(x, y, x, y + h); g.addColorStop(0, '#141a26'); g.addColorStop(1, '#07090e');
      c.fillStyle = g; c.fillRect(x, y, w, h);
      const t = Math.max(11, Math.min(44, w * 0.075, h * 0.1));
      c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#ffffff'; c.font = `700 ${t}px system-ui, sans-serif`;
      const head = wrapText(c, title, w * 0.86, 2);
      c.font = `500 ${Math.round(t * 0.58)}px system-ui, sans-serif`;
      const body = wrapText(c, line, w * 0.86, 5), lh = t * 0.78, total = head.length * t * 1.15 + body.length * lh + t * 0.4;
      let yy = y + h / 2 - total / 2 + t * 0.55;
      c.font = `700 ${t}px system-ui, sans-serif`; head.forEach(s => { c.fillText(s, x + w / 2, yy, w * 0.9); yy += t * 1.15; });
      yy += t * 0.3; c.fillStyle = 'rgba(255,255,255,0.74)'; c.font = `500 ${Math.round(t * 0.58)}px system-ui, sans-serif`;
      body.forEach(s => { c.fillText(s, x + w / 2, yy, w * 0.9); yy += lh; });
      c.restore();
    }
    function drawContained(c, x, y, w, h, source, sw, sh) {
      c.fillStyle = '#000'; c.fillRect(x, y, w, h);
      if (!(sw > 0 && sh > 0)) return;
      const s = Math.min(w / sw, h / sh), dw = sw * s, dh = sh * s;
      try { c.drawImage(source, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh); } catch (_) {}
    }
    /* Cells of about `area` pixels in each display's proportions, rows of at most 2048 px; smaller cells when many. */
    function packCells(list, area) {
      let result = null;
      for (let tries = 0, scale = 1; tries < 8 && !result; tries++, scale *= 0.75) {
        const cells = [];
        let x = 0, y = 0, rowH = 0, width = 0;
        list.forEach(e => {
          const a = Math.max(0.05, Math.min(20, +e.aspect || 1)), s = Math.sqrt(area) * scale;
          let w = s * Math.sqrt(a), h = s / Math.sqrt(a);
          const k = Math.min(1, ATLAS_MAX / w, ATLAS_MAX / h); w = Math.max(16, Math.round(w * k)); h = Math.max(16, Math.round(h * k));
          if (x && x + w > ATLAS_MAX) { x = 0; y += rowH + 4; rowH = 0; }
          cells.push({ e, x, y, w, h }); x += w + 4; rowH = Math.max(rowH, h); width = Math.max(width, x - 4);
        });
        if (y + rowH <= ATLAS_MAX || tries === 7) result = { cells, width: Math.max(16, width), height: Math.max(16, Math.min(ATLAS_MAX, y + rowH)) };
      }
      return result;
    }
    const uvOf = (x, y, w, h, W, H) => [x / W, 1 - (y + h) / H, (x + w) / W, 1 - y / H];
    const holdSig = hold => JSON.stringify(hold, (k, v) => k === 'cabinetRects' ? (Array.isArray(v) ? v.length : 0) : v);
    function stillsAtlas(renderer, list, settingsKey) {
      const sig = list.map(e => [e.id, e.kind, e.key || '', e.note || '', e.name || '', (+e.aspect || 1).toFixed(4), e.kind === 'hold' ? holdSig(e.hold) : ''].join('|')).join(';') + '#' + settingsKey;
      if (sig === stills.key) return { rects: stills.rects, changed: false };
      if (!list.length) {
        const had = !!stills.canvas;
        if (had && renderer) renderer.setScreenTexture(null, STILL_SLOT);
        stills.canvas = null; stills.key = sig; stills.rects = new Map();
        return { rects: stills.rects, changed: had };
      }
      const { cells, width, height } = packCells(list, STILL_AREA), atlas = stills.canvas || doc.createElement('canvas');
      atlas.width = width; atlas.height = height;
      const c = atlas.getContext('2d', { alpha: false });
      c.fillStyle = '#000'; c.fillRect(0, 0, width, height);
      const rects = new Map();
      cells.forEach(({ e, x, y, w, h }) => {
        const p = e.key ? pictureStore.get(e.key) : null;
        if (e.kind === 'hold') drawHold(c, x, y, w, h, e.hold);
        else if (e.note === 'missing') drawNote(c, x, y, w, h, 'Choose your picture again', `${e.name ? '“' + e.name + '”' : 'The picture'} was chosen in an earlier session. Pictures stay on this computer, only while SHOWAVE is open.`);
        else if (e.note === 'loading') drawNote(c, x, y, w, h, 'Loading', `“${e.name || 'your picture'}”`);
        else if (e.note === 'failed') drawNote(c, x, y, w, h, 'This file cannot be shown', `“${e.name || 'The file'}” could not be read here. Try a PNG, JPG, MP4 or WebM file.`);
        else if (p && p.canvas) drawContained(c, x, y, w, h, p.canvas, p.canvas.width, p.canvas.height);
        rects.set(e.id, uvOf(x, y, w, h, width, height));
      });
      stills.canvas = atlas; stills.key = sig; stills.rects = rects;
      if (renderer) renderer.setScreenTexture(atlas, STILL_SLOT);
      return { rects, changed: true };
    }
    function drawVideos(renderer, force) {
      if (!motion.canvas) return false;
      const times = motion.cells.map(({ e }) => { const p = pictureStore.get(e.key); return p && p.video ? p.video.currentTime.toFixed(3) : '-'; }).join(',');
      if (!force && times === motion.times) return false;
      const c = motion.canvas.getContext('2d', { alpha: false });
      motion.cells.forEach(({ e, x, y, w, h }) => {
        const p = pictureStore.get(e.key), v = p && p.video;
        if (v && v.readyState >= 2) drawContained(c, x, y, w, h, v, v.videoWidth, v.videoHeight); else { c.fillStyle = '#000'; c.fillRect(x, y, w, h); }
      });
      motion.times = times;
      if (renderer) renderer.setScreenTexture(motion.canvas, VIDEO_SLOT);
      return true;
    }
    function videosAtlas(renderer, list) {
      const sig = list.map(e => [e.id, e.key, (+e.aspect || 1).toFixed(4)].join('|')).join(';');
      if (sig === motion.key) return { rects: motion.rects, changed: false };
      if (!list.length) {
        const had = !!motion.canvas;
        if (had && renderer) renderer.setScreenTexture(null, VIDEO_SLOT);
        motion.canvas = null; motion.key = sig; motion.rects = new Map(); motion.cells = [];
        return { rects: motion.rects, changed: had };
      }
      const { cells, width, height } = packCells(list, VIDEO_AREA), atlas = motion.canvas || doc.createElement('canvas');
      atlas.width = width; atlas.height = height;
      const rects = new Map();
      cells.forEach(({ e, x, y, w, h }) => rects.set(e.id, uvOf(x, y, w, h, width, height)));
      motion.canvas = atlas; motion.key = sig; motion.rects = rects; motion.cells = cells; motion.times = '';
      drawVideos(renderer, true);
      return { rects, changed: true };
    }
    /* entries: [{ id, kind: 'file' | 'hold', key, name, aspect, hold }]. Returns { rects: Map(id -> [u0, v0, u1, v1]),
       slots: Map(id -> 6 | 7), states: { id: 'ready' | 'loading' | 'missing' | 'failed' }, changed, playing }. */
    function displayAtlas(renderer, entries) {
      const list = (Array.isArray(entries) ? entries : []).filter(e => e && e.id && (e.kind === 'hold' || e.kind === 'file'));
      const still = [], moving = [], states = {}, slots = new Map();
      list.forEach(e => {
        if (e.kind === 'hold') { states[e.id] = 'ready'; still.push(e); slots.set(e.id, STILL_SLOT); return; }
        const p = pictureStore.get(e.key), note = !p ? 'missing' : p.failed ? 'failed' : !p.ready ? 'loading' : '';
        states[e.id] = note || 'ready';
        if (!note && p.kind === 'video') { moving.push(e); slots.set(e.id, VIDEO_SLOT); }
        else { still.push(note ? Object.assign({}, e, { note, name: p ? p.name : e.name }) : e); slots.set(e.id, STILL_SLOT); }
      });
      const shown = new Set(moving.map(e => e.key));
      pictureStore.forEach(p => {
        if (!p.video) return;
        if (shown.has(p.key)) { if (p.video.paused) { const run = p.video.play(); if (run && run.catch) run.catch(() => {}); } }
        else if (!p.video.paused) p.video.pause();
      });
      let settingsKey = '';
      if (still.some(e => e.kind === 'hold')) {
        try { const hub = global.OpenLiveHub; settingsKey = JSON.stringify(hub && typeof hub.get === 'function' ? hub.get('checker.settings', null) : null) || ''; } catch (_) {}
        settingsKey += global.ShowaveOutputChecker ? ':grid-look' : ':own-look';
      }
      const a = stillsAtlas(renderer, still, settingsKey), b = videosAtlas(renderer, moving);
      return { rects: new Map([...a.rects, ...b.rects]), slots, states, changed: a.changed || b.changed, playing: moving.length > 0 };
    }
    /* Called every frame while a display plays a video: refreshes the video atlas at most 30 times a second. */
    function displayFrame(renderer, now) {
      if (!motion.canvas || now - motion.at < 33) return false;
      motion.at = now;
      return drawVideos(renderer, false);
    }
    function displayReport() {
      return { stills: stills.canvas ? [stills.canvas.width, stills.canvas.height] : null, videos: motion.canvas ? [motion.canvas.width, motion.canvas.height] : null,
        stillDisplays: [...stills.rects.keys()], videoDisplays: [...motion.rects.keys()], checker: !!global.ShowaveOutputChecker, pictures: pictureReport() };
    }
    function releasePictures() {
      pictureStore.forEach(p => {
        if (p.video) { try { p.video.pause(); p.video.removeAttribute('src'); p.video.load(); } catch (_) {} }
        if (p.url) { try { URL.revokeObjectURL(p.url); } catch (_) {} }
      });
      pictureStore.clear(); stills.canvas = null; stills.key = ''; motion.canvas = null; motion.key = ''; motion.cells = [];
    }

    function destroy() { releaseLease(); clearFile(); stopMic(); feeds.forEach(releaseFeed); releasePictures(); }

    return Object.freeze({
      MODES,
      get mode() { return mode; },
      get micActive() { return micActive; },
      get fileName() { return fileName; },
      get shaderModeIndex() { const d = MODES.find(m => m.id === mode); return d && d.texture ? 3 : mode === 'off' ? 0 : mode === 'colour' ? 2 : 1; },
      setMode, loadFile, toggleMic, stopMic, audioEnvelope, updateTexture, destroy,
      FEEDS, updateFeeds, feedStatus, feedReport, openFeed, gridAtlas, gridAtlasReport,
      HOLD_FILLS, addPicture, builtinPicture, pictureInfo, pictureReport, displayAtlas, displayFrame, displayReport
    });
  }

  global.ShowaveStageMedia = Object.freeze({ create, MODES });
})(typeof window !== 'undefined' ? window : globalThis);
