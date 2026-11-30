/* SHOWAVE pro shell (pro-shells-2026-11-15)
   -----------------------------------------------------------------------------------------------------------------
   Two pieces of the professional designs' chrome, both read-only:
     - header lamps (ON AIR, REC, CONNECTING) in the menubar, lit only while SHOWAVE's own state says so: the Show's and
       SHOWAVE Broadcast's OpenLiveStream.streaming state (the same state the ON AIR pills use) and their recorders.
       They stay dark otherwise and take no space;
     - a health group in the status bar: dropped frames (OpenLivePerformance), Map outputs actually producing a picture
       out of the screens set up (only while SHOWAVE Map is open), and the stream state. Nothing is shown that was not
       measured.
   Both appear in the interface designs, not in SHOWAVE Studio, whose factory look stays as it is (the stylesheet keys
   on html[data-interface-design]). One 1 s poll while the window is visible, plus the streaming subscriptions. */
(function installProShell(global) {
  'use strict';
  if (global.OpenLiveProShell) return;
  const doc = global.document, POLL_MS = 1000;
  const safe = (fn, fallback) => { try { const value = fn(); return value === undefined ? fallback : value; } catch (_) { return fallback; } };
  const el = (tag, className, text) => { const n = doc.createElement(tag); if (className) n.className = className; if (text != null) n.textContent = text; return n; };
  const setText = (node, text) => { if (node && node.textContent !== text) node.textContent = text; };

  function windows() {
    const list = [global], host = global.OpenLiveWorkspaceHost;
    ['broadcast'].forEach(id => { const w = safe(() => host.getFrame(id).contentWindow, null); if (w && w !== global && !list.includes(w)) list.push(w); });
    return list;
  }
  function mapOutput() {
    for (const frame of [doc.getElementById('advancedOutputFrame'), safe(() => global.OpenLiveWorkspaceHost.getFrame('map'), null)]) {
      const out = safe(() => frame && frame.contentWindow && frame.contentWindow.__openliveOutput, null);
      if (out && typeof out.screens === 'function') return out;
    }
    return null;
  }
  function read() {
    let onAir = false, connecting = false, uncertain = false, recording = false; const routes = new Set(); const subscribed = [];
    windows().forEach(w => {
      const s = safe(() => w.OpenLiveStream.streaming.getState(), null);
      if (s) { if (s.onAir) { onAir = true; (s.sources || []).forEach(r => routes.add(r)); } if (s.connecting) connecting = true; if (s.uncertain) uncertain = true; subscribed.push(w); }
      if (safe(() => !!w.OpenLiveStreamUI.isRecording(), false)) recording = true;
    });
    const live = safe(() => global.OpenLivePerformance.snapshot().live, null);
    const ao = mapOutput();
    let outputs = null;
    if (ao) {
      const screens = (safe(() => ao.screens(), []) || []).filter(s => s && s.capturable !== false && !/dmx/i.test(String(s.type || '')));
      outputs = { total: screens.length, live: screens.filter(s => !!safe(() => ao.frame(s.id), null)).length };
    }
    return { onAir, connecting: connecting && !onAir, uncertain: uncertain && !onAir, recording, routes: [...routes], dropped: live ? live.droppedFrames : null, outputs, windows: subscribed };
  }

  let lamps = null, health = null, last = '';
  const subscriptions = new WeakSet();
  function mount() {
    if (!lamps) {
      const right = doc.querySelector('#menubar .mb-right');
      if (right) {
        lamps = el('div', 'psh-lamps'); lamps.setAttribute('role', 'status'); lamps.setAttribute('aria-live', 'polite'); lamps.hidden = true;
        lamps.air = el('span', 'psh-lamp psh-lamp-air'); lamps.air.append(el('i', 'psh-dot'), el('span', 'psh-text', 'ON AIR'));
        lamps.rec = el('span', 'psh-lamp psh-lamp-rec'); lamps.rec.append(el('i', 'psh-dot'), el('span', 'psh-text', 'REC'));
        lamps.wait = el('span', 'psh-lamp psh-lamp-wait'); lamps.wait.append(el('i', 'psh-dot'), el('span', 'psh-text', 'CONNECTING'));
        lamps.append(lamps.air, lamps.rec, lamps.wait);
        const controls = right.querySelector('.openlive-window-controls');
        right.insertBefore(lamps, controls || null);
      }
    }
    if (!health) {
      const status = doc.getElementById('status'), cpu = status && status.querySelector('[data-s="cpu"]');
      if (status && cpu && cpu.parentElement && cpu.parentElement.parentElement === status) {
        health = el('span', 'psh-health'); health.setAttribute('aria-label', 'Show health');
        const item = (label, key) => { const span = el('span', 'psh-item'); span.dataset.k = key; const v = el('b', 'v psh-v'); span.append(label + ' ', v); health.append(span); return { span, v }; };
        health.dropped = item('Dropped', 'dropped'); health.outputs = item('Outputs', 'outputs'); health.stream = item('Stream', 'stream');
        status.insertBefore(health, cpu.parentElement);
      }
    }
    return !!(lamps && health);
  }
  function render() {
    if (!lamps && !health && !mount()) return;
    mount();
    const s = read();
    s.windows.forEach(w => {
      if (subscriptions.has(w)) return; subscriptions.add(w);
      safe(() => w.OpenLiveStream.streaming.subscribe(() => render()));
    });
    const signature = [s.onAir, s.connecting, s.uncertain, s.recording, s.routes.join(','), s.dropped, s.outputs && s.outputs.live, s.outputs && s.outputs.total].join('|');
    if (signature === last) return; last = signature;
    if (lamps) {
      lamps.air.hidden = !s.onAir; lamps.rec.hidden = !s.recording; lamps.wait.hidden = !(s.connecting || s.uncertain);
      setText(lamps.wait.lastChild, s.uncertain ? 'UNCONFIRMED' : 'CONNECTING');
      lamps.hidden = !(s.onAir || s.recording || s.connecting || s.uncertain);
      lamps.air.title = s.onAir ? 'On air · ' + s.routes.join(' · ') : '';
      lamps.setAttribute('aria-label', [s.onAir ? 'On air' : '', s.recording ? 'Recording' : '', s.connecting ? 'Stream connecting' : '', s.uncertain ? 'Stream state unconfirmed' : ''].filter(Boolean).join(', ') || 'Not on air');
    }
    if (health) {
      setText(health.dropped.v, s.dropped == null ? '—' : String(s.dropped));
      health.dropped.span.classList.toggle('is-warn', !!s.dropped);
      health.outputs.span.hidden = !s.outputs;
      if (s.outputs) setText(health.outputs.v, s.outputs.live + '/' + s.outputs.total);
      setText(health.stream.v, s.onAir ? 'On air' : s.connecting ? 'Connecting' : s.uncertain ? 'Unconfirmed' : 'Off');
      health.stream.span.classList.toggle('is-air', s.onAir);
    }
  }
  let timer = 0;
  const tick = () => { if (!doc.hidden) render(); };
  function start() { render(); if (!timer) timer = global.setInterval(tick, POLL_MS); doc.addEventListener('visibilitychange', tick); }
  global.OpenLiveProShell = Object.freeze({ version: 1, read, render });
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', start, { once: true }); else start();
})(window);
