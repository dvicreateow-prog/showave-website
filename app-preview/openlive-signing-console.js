/* SHOWAVE Sign: the signing console (module 'console'; showave-sign-console-2026-11-18).

   While Show is in the Broadcast Studio view, Broadcast's own T-fader console (the panel Broadcast's panel manager
   builds: a sound strip, the T-bar, a sound strip) is given a signing face, in place and at the same width:

     Next       the scene in Preview, and who signs next
     people     one mark for each signatory: signed, signing now, still to come; the count over them
     T-bar      Broadcast's own bar, untouched; its index wears Sign's gold and the ticks light behind it as it travels
     ink        the pen's signal, where a sound meter was: it moves while the signatory writes, a light says the pen
                is down. It answers "is the pad sending ink?" without a look away from the hand on the bar
     On air     the scene on Programme, who is signing and what they are doing
     Cut, Take  Broadcast's own takes of the scene in Preview; Take says the transition it will use
     sound      Broadcast's own two meters, listen keys and listening levels, laid out as two thin rows

   Nothing of Broadcast's is replaced or copied. The bar, the meters, the listen keys and the level popups are the same
   elements with the same ids, listeners and keyboard behaviour; only where they sit is restyled, by one style sheet
   this module adds to Broadcast's page and every rule of which needs the class this module puts on the console. The
   face is there while Sign is in front with the Studio on screen and a project open; in the Broadcast tab and after Sign is
   closed, the console is Broadcast's own again (detach puts every bit back).

   In the Sign scenes view Sign has its own copy of that console (openlive-signing-compose.js builds it and Broadcast
   runs its meters): it gets the same face, without the two keys, because TAKE there is Sign's own key under the console
   and each scene carries its own Cut or Fade (showave-sign-console-scenes-2026-11-18).

   Nothing runs while nothing moves: the ink meter is animated only while ink arrives, and stops by itself. */
(function () {
  'use strict';
  const Studio = window.ShowaveSigningStudio;
  if (!Studio || Studio.failed) return;            // engine missing: the core already shows the error
  const SS = window.ShowaveSigning, M = SS.model;

  const MARK = 'sgc', STYLE_ID = 'showave-sign-console-style', SCOPE = '.ol-broadcast-crossfader .bc-transition-console.sgc';
  const FULL = 2.4;        // pen travel, in widths of the signing box a second, that fills the ink meter
  const QUIET = 3000;      // a stroke that sends nothing for this long is taken as lifted, ms
  const TEXT = {
    noPreview: 'No scene in Preview', noProgramme: 'Nothing on Programme', none: 'No signatories yet', idle: 'No one is signing',
    all: 'All have signed', pen: 'pen down · writing', wait: 'waiting for the pen',
    refused: 'Broadcast did not take the scene. Programme is unchanged.'
  };

  /* Every rule starts at the console with this module's class on it ("&"). Broadcast's own sheets use !important
     freely for this panel, so the rules that move its parts do too; they are more specific, and they go with the class. */
  const CSS = `
& { --sgc-gold:#d9b25f; --sgc-gold-hi:#f3d58e; --sgc-gold-lo:#8f7436; --sgc-side:clamp(22px,24%,30px); --cx-index:var(--sgc-gold);
  grid-template-columns:var(--sgc-side) minmax(0,1fr) var(--sgc-side) !important;
  grid-template-rows:var(--cx-head) auto minmax(92px,1fr) auto auto auto auto !important;
  min-height:330px !important;
  background:
    linear-gradient(var(--cx-edge),var(--cx-edge)) no-repeat 0 var(--cx-head) / 100% 1px,
    linear-gradient(var(--cx-groove),var(--cx-groove)) no-repeat 0 calc(var(--cx-head) - 1px) / 100% 1px,
    linear-gradient(var(--cx-face-lo),var(--cx-face-lo)) no-repeat 0 0 / 100% var(--cx-head),
    linear-gradient(180deg,var(--cx-sheen),transparent 46%),
    repeating-linear-gradient(90deg,transparent 0 2px,color-mix(in srgb,var(--txt-hi,#fff) 1.5%,transparent) 2px 3px),
    var(--cx-face) !important; }

/* head: the two buses and the mix */
& > .sgc-head { grid-row:1; grid-column:1 / -1; display:grid; grid-template-columns:minmax(0,1fr) auto minmax(0,1fr); align-items:center; gap:4px; min-width:0; padding:0 6px; }
& .sgc-bus { display:inline-flex; align-items:center; gap:3px; color:var(--txt-hi,#eee); font-size:9px; font-weight:650; letter-spacing:.06em; line-height:1; white-space:nowrap; text-shadow:0 1px 0 var(--cx-groove); }
& .sgc-bus::before { content:""; flex:none; width:5px; height:5px; border-radius:50%; background:radial-gradient(circle at 35% 35%,color-mix(in srgb,#fff 55%,var(--sgc-bus)),var(--sgc-bus) 60%); box-shadow:0 0 0 1px var(--cx-groove),0 0 6px color-mix(in srgb,var(--sgc-bus) 70%,transparent); }
& .sgc-pvw { --sgc-bus:var(--cx-green); justify-self:start; }
& .sgc-pgm { --sgc-bus:var(--cx-red); justify-self:end; flex-direction:row-reverse; }
& .sgc-mix { display:flex; flex-direction:column; align-items:center; gap:1px; }
& .sgc-mix small { font-size:var(--cx-legend-size,7px); font-weight:600; letter-spacing:.14em; line-height:8px; color:var(--cx-legend); }
& .sgc-mix b { min-width:34px; height:15px; padding:0 3px; box-sizing:border-box; border:1px solid var(--cx-groove); border-radius:3px; background:var(--cx-well); box-shadow:inset 0 1px 2px var(--cx-shadow),0 1px 0 var(--cx-sheen); color:var(--txt-hi,#eee); font-size:10px; font-weight:600; line-height:13px; text-align:center; }

/* the two plates */
& > .sgc-plate { grid-column:1 / -1; display:flex; flex-direction:column; gap:1px; min-width:0; margin:5px 4px 0; padding:4px 6px 5px; box-sizing:border-box; border:1px solid var(--cx-groove); border-left:2px solid var(--sgc-bus); border-radius:4px; background:linear-gradient(180deg,var(--cx-well),color-mix(in srgb,var(--cx-well) 72%,var(--cx-face))); box-shadow:inset 0 1px 2px var(--cx-shadow),0 1px 0 var(--cx-sheen); }
& > .sgc-next { grid-row:2; --sgc-bus:var(--cx-green); }
& > .sgc-air { grid-row:4; --sgc-bus:var(--cx-red); margin-top:0; }
& .sgc-plate em { font-style:normal; font-size:7px; font-weight:700; letter-spacing:.16em; line-height:10px; text-transform:uppercase; color:var(--sgc-bus); }
& .sgc-plate strong { font-size:10.5px; font-weight:600; line-height:13px; color:var(--txt-hi,#eee); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
& .sgc-plate .sgc-who { display:flex; align-items:center; gap:4px; min-width:0; font-size:9.5px; line-height:12px; color:var(--txt,#ccc); }
& .sgc-plate .sgc-who[hidden] { display:none; }
& .sgc-plate .sgc-who b { min-width:0; font-weight:inherit; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
& .sgc-plate small { font-size:8px; line-height:11px; color:var(--txt-dim,#aaa); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
& .sgc-plate small:empty { display:none; }
& .sgc-air[data-live] small { color:var(--sgc-gold-hi); }
& .sgc-air[data-live] small::before { content:""; display:inline-block; width:5px; height:5px; margin:0 4px 1px 0; border-radius:50%; background:color-mix(in srgb,var(--sgc-gold) 35%,var(--cx-well)); box-shadow:0 0 0 1px var(--cx-groove); }
& .sgc-air[data-live="pen"] small::before { background:var(--sgc-gold-hi); box-shadow:0 0 0 1px var(--cx-groove),0 0 6px var(--sgc-gold); }

/* beside the bar: the people on the left, the ink on the right */
& > .sgc-people, & > .sgc-ink { grid-row:3; display:flex; flex-direction:column; align-items:center; gap:3px; min-width:0; min-height:0; padding:7px 0 6px; box-sizing:border-box; }
& > .sgc-people { grid-column:1; }
& > .sgc-ink { grid-column:3; }
& .sgc-people em, & .sgc-ink em, & .sgc-people > span, & .sgc-pen { font-style:normal; font-size:var(--cx-legend-size,7px); font-weight:600; letter-spacing:.05em; line-height:9px; color:var(--cx-legend); white-space:nowrap; }
& .sgc-people em { font-size:9px; letter-spacing:0; color:var(--sgc-gold-hi); }
& .sgc-pips { flex:1; min-height:0; position:relative; display:flex; flex-direction:column; justify-content:space-around; align-items:center; width:100%; }
& .sgc-pips::before { content:""; position:absolute; left:50%; top:8px; bottom:8px; width:1px; margin-left:-.5px; background:var(--cx-edge); }
& .sgc-pip { position:relative; flex:none; display:flex; align-items:center; justify-content:center; width:13px; height:13px; box-sizing:border-box; border-radius:50%; border:1.5px solid color-mix(in srgb,var(--txt-dim,#aaa) 55%,var(--cx-well)); background:var(--cx-face); }
& .sgc-pip.sgc-done { border-color:var(--sgc-gold); background:var(--sgc-gold); }
& .sgc-pip.sgc-done::after { content:""; width:3px; height:6px; margin-top:-2px; border:solid #1b1710; border-width:0 1.6px 1.6px 0; transform:rotate(45deg); }
& .sgc-pip.sgc-now { border-color:var(--sgc-gold-hi); box-shadow:0 0 0 2.5px color-mix(in srgb,var(--sgc-gold) 22%,transparent),0 0 9px color-mix(in srgb,var(--sgc-gold) 75%,transparent); }
& .sgc-pip.sgc-now::after { content:""; width:5px; height:5px; border-radius:50%; background:var(--sgc-gold-hi); }
& .sgc-pip.sgc-mini { width:8px; height:8px; border-width:1.2px; }
& .sgc-pip.sgc-mini.sgc-now { box-shadow:0 0 0 1.5px color-mix(in srgb,var(--sgc-gold) 22%,transparent),0 0 6px color-mix(in srgb,var(--sgc-gold) 75%,transparent); }
& .sgc-pip.sgc-mini.sgc-now::after { width:3px; height:3px; }
& .sgc-pips.sgc-some .sgc-pip { width:10px; height:10px; }
& .sgc-pips.sgc-some .sgc-pip.sgc-done::after { width:2px; height:4px; margin-top:-1px; border-width:0 1.4px 1.4px 0; }
& .sgc-pips.sgc-some .sgc-pip.sgc-now::after { width:4px; height:4px; }
& .sgc-pips.sgc-many { justify-content:flex-start; gap:1px; padding:2px 0; box-sizing:border-box; }
& .sgc-pips.sgc-many::before { content:none; }
& .sgc-pips.sgc-many .sgc-pip { flex:1 1 0; width:9px; height:auto; min-height:1px; border:0; border-radius:1px; background:color-mix(in srgb,var(--txt-dim,#aaa) 30%,var(--cx-well)); box-shadow:none; }
& .sgc-pips.sgc-many .sgc-pip::after { content:none; }
& .sgc-pips.sgc-many .sgc-pip.sgc-done { background:var(--sgc-gold); }
& .sgc-pips.sgc-many .sgc-pip.sgc-now { background:var(--sgc-gold-hi); box-shadow:0 0 6px var(--sgc-gold); }
& .sgc-ink-well { flex:1; min-height:0; position:relative; width:9px; padding:1px; box-sizing:border-box; border-radius:1.5px;
  background:repeating-linear-gradient(0deg,transparent 0 3px,var(--cx-well) 3px 4px) content-box,color-mix(in srgb,var(--sgc-gold) 22%,var(--cx-well)) content-box,var(--cx-well);
  box-shadow:inset 0 0 0 1px var(--cx-groove),0 1px 0 var(--cx-sheen); }
& .sgc-ink-fill { position:absolute; inset:1px; background:linear-gradient(0deg,var(--sgc-gold-lo),var(--sgc-gold) 45%,var(--sgc-gold-hi)); clip-path:inset(calc(100% - var(--sgc-ink,0%)) 0 0 0);
  -webkit-mask:repeating-linear-gradient(0deg,#000 0 3px,transparent 3px 4px); mask:repeating-linear-gradient(0deg,#000 0 3px,transparent 3px 4px); }
& .sgc-pen { display:flex; flex-direction:column; align-items:center; gap:2px; }
& .sgc-pen i { width:6px; height:6px; border-radius:50%; background:color-mix(in srgb,var(--sgc-gold) 25%,var(--cx-well)); box-shadow:0 0 0 1px var(--cx-groove); }
&.sgc-pen-on .sgc-pen i { background:radial-gradient(circle at 35% 35%,#fff,var(--sgc-gold-hi) 60%); box-shadow:0 0 0 1px var(--cx-groove),0 0 7px var(--sgc-gold); }

/* Broadcast's T-bar, between them: the bar and Reset only */
& > .bc-crossfader-rail.bc-crossfader-centred { grid-row:3 !important; grid-column:2 !important; padding:7px 0 5px !important; }
& .bc-crossfader-centred .bc-tbar { grid-template-rows:minmax(60px,1fr) auto !important; gap:4px !important; }
& .bc-crossfader-centred .bc-tbar::after { content:none !important; }
& .bc-crossfader-centred .bc-tbar-title { position:absolute !important; width:1px !important; height:1px !important; margin:-1px !important; padding:0 !important; overflow:hidden !important; clip-path:inset(50%) !important; white-space:nowrap !important; }
& .bc-crossfader-centred .bc-tbar-ends > span { display:none !important; }
& .bc-crossfader-centred .bc-tbar input[type="range"] { grid-row:1 !important; grid-column:1 !important; }
& .bc-crossfader-centred .bc-tbar-reset { grid-row:2 !important; align-self:center !important; width:calc(100% - 12px) !important; height:18px !important; min-height:18px !important; margin:0 !important; }
& .sgc-lit { grid-row:1; grid-column:1; align-self:stretch; justify-self:center; width:var(--cx-input,36px); pointer-events:none; z-index:1;
  --sgc-t:var(--cx-thumb-h,22px);
  background:
    repeating-linear-gradient(to bottom,var(--sgc-gold-hi) 0 1px,transparent 1px calc((100% - 1px) / 10)) no-repeat calc(50% - 12.5px) calc(var(--sgc-t) / 2) / 5px calc(100% - var(--sgc-t) + 1px),
    repeating-linear-gradient(to bottom,var(--sgc-gold-hi) 0 1px,transparent 1px calc((100% - 1px) / 10)) no-repeat calc(50% + 12.5px) calc(var(--sgc-t) / 2) / 5px calc(100% - var(--sgc-t) + 1px);
  clip-path:inset(calc((1 - var(--sgc-pos,0)) * (100% - var(--sgc-t)) + var(--sgc-t)) 0 0 0); }
& .sgc-lit.sgc-from-top { clip-path:inset(0 0 calc(100% - (1 - var(--sgc-pos,1)) * (100% - var(--sgc-t))) 0); }

/* Cut and Take */
& > .sgc-keys { grid-row:5; grid-column:1 / -1; display:grid; grid-template-columns:minmax(0,1fr) minmax(0,1fr); gap:4px; margin:5px 4px 0; }
& .sgc-keys button { display:flex; flex-direction:column; align-items:center; justify-content:center; gap:1px; height:28px; min-width:0; margin:0; padding:0; box-sizing:border-box; border:1px solid var(--cx-groove); border-radius:4px; background:linear-gradient(180deg,var(--cx-key-hi),var(--cx-key-lo)); box-shadow:inset 0 1px 0 var(--cx-sheen),0 2px 3px -1px var(--cx-shadow); color:var(--txt-hi,#eee); font:inherit; font-size:9px; font-weight:700; letter-spacing:.1em; line-height:1; text-transform:uppercase; cursor:pointer; }
& .sgc-keys button small { font-size:7px; font-weight:500; letter-spacing:.02em; line-height:1; text-transform:none; color:var(--txt-dim,#aaa); }
& .sgc-keys button:hover:not(:disabled) { border-color:color-mix(in srgb,var(--txt-dim,#aaa) 45%,var(--cx-groove)); }
& .sgc-keys button:active:not(:disabled) { box-shadow:inset 0 1px 3px var(--cx-shadow); transform:translateY(1px); }
& .sgc-keys .sgc-take.sgc-ready { border-color:color-mix(in srgb,var(--cx-green) 70%,var(--cx-groove)); box-shadow:inset 0 1px 0 var(--cx-sheen),0 0 0 1px color-mix(in srgb,var(--cx-green) 26%,transparent),0 0 9px color-mix(in srgb,var(--cx-green) 32%,transparent); }

/* the time key (sign-polish-2026-11-30, E2) */
& .sgc-keys .sgc-time { grid-column:1 / -1; height:20px; min-width:0; margin:0; padding:0 4px; box-sizing:border-box; border:1px solid var(--cx-groove); border-radius:4px; background:var(--cx-face-lo); color:var(--txt-hi,#eee); font:inherit; font-size:10px; text-align:center; text-align-last:center; cursor:pointer; }
& .sgc-keys .sgc-time:disabled { opacity:.5; cursor:default; }

/* Broadcast's sound strips, as two rows: listen key, bus, meter, listening level */
& > .bc-monitor-audio:not([hidden]) { grid-column:1 / -1 !important; display:grid !important; grid-template-columns:20px 22px minmax(0,1fr) 28px !important; grid-template-rows:16px !important; align-items:center !important; gap:0 4px !important; padding:0 5px !important; position:static !important; }
& > .bc-monitor-audio[data-monitor-audio="preview"] { grid-row:6 !important; margin:6px 0 0 !important; padding-top:5px !important; border-top:1px solid var(--cx-edge) !important; box-shadow:0 -1px 0 var(--cx-groove) !important; }
& > .bc-monitor-audio[data-monitor-audio="programme"] { grid-row:7 !important; margin:2px 0 5px !important; }
& .bc-monitor-audio .bc-console-bus-name { grid-column:2 !important; grid-row:1 !important; justify-self:start !important; height:auto !important; padding:0 !important; border:0 !important; background:none !important; box-shadow:none !important; font-size:8px !important; letter-spacing:.06em !important; color:var(--txt-dim,#aaa) !important; }
& .bc-monitor-audio .bc-console-bus-name::before { content:none !important; }
& .bc-monitor-audio :is(.bc-audio-identity,.bc-audio-footer,.bc-audio-scale,.bc-audio-lane > span) { display:none !important; }
& .bc-monitor-audio .bc-audio-meter-panel { grid-column:3 !important; grid-row:1 !important; display:block !important; height:9px; min-height:0; margin:0 !important; padding:0 !important; border:0 !important; border-radius:0; background:none !important; box-shadow:none !important; }
& .bc-monitor-audio .bc-audio-meter-panel::after { content:none !important; }
& .bc-monitor-audio .bc-stereo-meter { display:flex !important; flex-direction:column !important; gap:1px !important; height:100%; padding:0 !important; }
& .bc-monitor-audio .bc-audio-lane { display:block !important; flex:1 1 0; min-height:0; height:auto; }
& .bc-monitor-audio .bc-audio-track { --cx-zones:linear-gradient(90deg,var(--cx-green) 0 70%,var(--cx-amber) 70% 90%,var(--cx-red) 90% 100%); --cx-segments:repeating-linear-gradient(90deg,#000 0 3px,transparent 3px 4px);
  display:block; width:100% !important; height:100% !important; min-height:0 !important; padding:0 !important; border-radius:1px;
  background:repeating-linear-gradient(90deg,transparent 0 3px,var(--cx-well) 3px 4px),linear-gradient(90deg,color-mix(in srgb,var(--cx-green) 27%,var(--cx-well)) 0 70%,color-mix(in srgb,var(--cx-amber) 29%,var(--cx-well)) 70% 90%,color-mix(in srgb,var(--cx-red) 32%,var(--cx-well)) 90% 100%),var(--cx-well) !important;
  box-shadow:none !important; }
& .bc-monitor-audio .bc-audio-track::before, & .bc-monitor-audio .bc-audio-track::after { content:none !important; }
& .bc-monitor-audio .bc-audio-fill { inset:0 !important; clip-path:inset(0 calc(100% - var(--audio-level,0%)) 0 0) !important; }
& .bc-monitor-audio .bc-audio-peak { top:0 !important; bottom:0 !important; right:auto !important; width:2px !important; height:auto !important; left:clamp(0px,calc(var(--audio-peak,0%) - 2px),calc(100% - 2px)) !important; }
& .bc-monitor-audio .bc-console-listen-controls { display:contents !important; }
& .bc-monitor-audio .bc-listen-button { grid-column:1 !important; grid-row:1 !important; flex:none !important; width:20px !important; height:16px !important; min-height:16px !important; border-radius:3px !important; }
& .bc-monitor-audio .bc-listen-button svg { width:10px !important; height:10px !important; }
& .bc-monitor-audio .bc-listen-light { top:2px !important; right:2px !important; width:3px !important; height:3px !important; }
& .bc-monitor-audio .bc-audio-listening { grid-column:4 !important; grid-row:1 !important; display:block !important; width:auto !important; min-width:0 !important; }
& .bc-monitor-audio .bc-console-level > summary { justify-content:flex-end !important; height:16px !important; min-height:16px !important; padding:0 !important; border:0 !important; background:none !important; box-shadow:none !important; }
& .bc-monitor-audio .bc-console-level > summary::before { content:none !important; }
& .bc-monitor-audio .bc-volume-value { font-size:9px !important; line-height:16px !important; text-align:right !important; }
& .bc-console-level-controls { bottom:46px !important; }

/* a short panel keeps the bar: the small print goes first */
@container bc-console (max-height:380px) {
  &:not(.sgc-nokeys) > .sgc-plate > small { display:none; }
  &:not(.sgc-nokeys) > .sgc-plate { padding:3px 6px 4px; }
}
@container bc-console (max-height:340px) {
  &:not(.sgc-nokeys) > .sgc-next > .sgc-who, &:not(.sgc-nokeys) > .sgc-people > span, &:not(.sgc-nokeys) .sgc-pen { display:none; }
}
/* without the keys (the Sign scenes view) their room is to spare */
&.sgc-nokeys { min-height:296px !important; }
@container bc-console (max-height:346px) {
  &.sgc-nokeys > .sgc-plate > small { display:none; }
  &.sgc-nokeys > .sgc-plate { padding:3px 6px 4px; }
}
@container bc-console (max-height:306px) {
  &.sgc-nokeys > .sgc-next > .sgc-who, &.sgc-nokeys > .sgc-people > span, &.sgc-nokeys .sgc-pen { display:none; }
}
@container bc-console (max-width:112px) {
  & > .sgc-people > span, & .sgc-pen { display:none; }
}
& .sgc-ink-well { width:9px; border-radius:3px; border:1px solid var(--cx-groove); background:repeating-linear-gradient(0deg,transparent 0 4px,var(--cx-well) 4px 6px),color-mix(in srgb,var(--sgc-gold) 23%,var(--cx-well)); }
& .sgc-ink-fill { mask:repeating-linear-gradient(0deg,#000 0 4px,transparent 4px 6px); }
& .sgc-air {position:relative;}
& .sgc-progress { position:absolute; bottom:0; inset-inline:5px; height:2px; border-radius:1px; background:linear-gradient(to right,var(--sgc-gold) var(--signed,0%),var(--cx-edge) 0); }
& .sgc-keys .sgc-take.sgc-ready { background:color-mix(in srgb,var(--cx-green) 22%,var(--cx-key-lo)); }

@media (forced-colors:active) {
  & :is(.sgc-plate,.sgc-mix b,.sgc-keys button) { background:Canvas !important; color:CanvasText !important; border:1px solid CanvasText !important; box-shadow:none !important; }
  & .sgc-ink-fill, & .sgc-pip.sgc-done { background:Highlight !important; -webkit-mask:none; mask:none; }
}
`.replace(/&/g, SCOPE);

  let ctx = null;
  const C = { kind: '', doc: null, win: null, root: null, el: null, mine: [], bridge: null, frame: null, watch: [], undo: [], rootWatch: null,
    retry: 0, tries: 0, later: 0, soon: 0, raf: 0, last: {},
    ink: { burst: 0, speed: 0, level: 0, at: 0, last: 0, down: new Set(), tail: new Map() } };

  const signRoot = () => Studio.root || document.getElementById('signingRoot');
  // Sign's own Studio answers for 'broadcast' (openlive-signing-ownstudio.js, sign-own-studio-2026-11-22); the rest is the SHOWAVE window's.
  function hostOf() { try { const own = window.ShowaveSigning && window.ShowaveSigning.ownStudio ? window.ShowaveSigning.ownStudio.host() : null; if (own) return own; return window.parent && window.parent !== window ? window.parent.OpenLiveWorkspaceHost || null : null; } catch (e) { return null; } }
  function frameOf() { try { const h = hostOf(); return h && typeof h.getFrame === 'function' ? h.getFrame('broadcast') : null; } catch (e) { return null; } }
  function bridgeOf(win) {
    try { const b = win && win.OpenLiveSignBridge; if (!b || b.version !== 1) return null; const s = b.status(); return s && s.ready && !s.failed ? b : null; } catch (e) { return null; }
  }
  /* Where the console is on screen now, if anywhere:
       'studio'  Broadcast's own console, in Broadcast's page, while the Broadcast Studio view shows it
       'scenes'  Sign's copy of it in the Sign scenes view's T-fader panel (the composer's tfader), once Broadcast runs
                 its meters there. TAKE stays Sign's own key under it, so the face has no keys of its own there.
     -> {kind, doc, win, root, bridge, frame}, {pending: true} (expected, not ready yet) or null */
  function place() {
    if (Studio.active === false || !ctx || !ctx.state) return null;
    const r = signRoot();
    if (r && r.dataset.sgStudio) {
      let s = null;
      try { const b = Studio.module('bcstudio'); s = b && typeof b.state === 'function' ? b.state() : null; } catch (e) { s = null; }
      if (!(s && s.view === 'broadcast' && s.state === 'shown')) return { pending: true };       // Broadcast is being put on screen
      const frame = frameOf(); let win = null, doc = null;
      try { win = frame && frame.contentWindow; doc = win && win.document; } catch (e) { doc = null; }
      const root = doc && doc.querySelector('.ol-broadcast-crossfader .bc-transition-console'), bridge = bridgeOf(win);
      // Not there yet: Broadcast is still building its panels, or reloading.
      return root && bridge && root.querySelector('#transitionTbar') ? { kind: 'studio', doc, win, root, bridge, frame } : { pending: true };
    }
    if (!r || r.dataset.sgLayout !== 'show') return null;
    const root = r.querySelector('.sg-lv-tf > .sg-tf > .bc-transition-console');
    if (!root || !root.isConnected || !root.offsetParent || !root.querySelector('#transitionTbar')) return null;
    let t = null, bridge = null;
    try { const c = Studio.module('compose'); t = c && typeof c.tfaderState === 'function' ? c.tfaderState() : null; bridge = c && typeof c.bridge === 'function' ? c.bridge() : null; } catch (e) { t = null; }
    // Without Broadcast's meters the copy is Sign's plain greyed bar with its note: that is left as it is.
    return t && t.mounted ? { kind: 'scenes', doc: document, win: window, root, bridge: bridge || null, frame: null } : { pending: true };
  }
  const set = (node, text) => { if (node && node.textContent !== text) node.textContent = text; };
  /* A person line on a plate: the same mark as in the column (still to sign, signing now), then the name. */
  function who(node, mark, text) {
    const key = mark + '|' + text;
    if (!node || node.dataset.k === key) return;
    node.dataset.k = key; node.textContent = ''; node.hidden = !text;
    if (!text) return;
    if (mark) { const i = C.doc.createElement('i'); i.className = 'sgc-pip sgc-mini sgc-' + mark; node.append(i); }
    const b = C.doc.createElement('b'); b.textContent = text; node.append(b);
  }
  const later = () => { clearTimeout(C.later); C.later = setTimeout(sync, 60); };
  const paintSoon = () => { clearTimeout(C.soon); C.soon = setTimeout(paint, 70); };

  /* ================================================================ on and off */
  function sync() {
    clearTimeout(C.retry); C.retry = 0;
    const p = place();
    if (!p || p.pending) {
      detach();
      // Expected but not ready (Broadcast starting, its panels being built, its meters not running here yet): look
      // again shortly, a bounded number of times. Any change in Sign looks again too (update, pvw, view).
      if (p && C.tries++ < 60) C.retry = setTimeout(sync, 400); else C.tries = 0;
      return;
    }
    C.tries = 0;
    if (C.root !== p.root || C.kind !== p.kind || !p.root.classList.contains(MARK) || !C.el || !C.el.head.isConnected) {
      detach();
      try { attach(p); } catch (e) { console.error('[Signing] console: the signing console could not be shown', e); detach(); return; }
    }
    paint(); paintMix(); paintBar();
  }

  function attach(p) {
    const doc = p.doc, win = p.win, root = p.root, bridge = p.bridge, frame = p.frame, studio = p.kind === 'studio';
    const h = (tag, cls, text) => { const n = doc.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
    const group = (node, label) => { node.setAttribute('role', 'group'); node.setAttribute('aria-label', label); return node; };
    if (!doc.getElementById(STYLE_ID)) { const s = h('style'); s.id = STYLE_ID; s.textContent = CSS; doc.head.append(s); }
    const el = {};
    // Broadcast's own controls: found, never moved, never copied.
    el.input = root.querySelector('#transitionTbar'); el.start = root.querySelector('#transitionTbarStart'); el.out = root.querySelector('#transitionTbarValue');
    if (studio) { el.bcTake = doc.getElementById('takeScene'); el.type = doc.getElementById('transitionType'); el.ms = doc.getElementById('transitionMs'); }

    el.head = h('div', 'sgc-head'); el.head.setAttribute('aria-hidden', 'true');       // Broadcast's own label reads the mix
    el.mix = h('b', null, '0%');
    const mix = h('span', 'sgc-mix'); mix.append(h('small', null, 'MIX'), el.mix);
    el.head.append(h('span', 'sgc-bus sgc-pvw', 'PVW'), mix, h('span', 'sgc-bus sgc-pgm', 'PGM'));

    el.next = group(h('div', 'sgc-plate sgc-next'), 'Next, in Preview');
    el.nextScene = h('strong'); el.nextWho = h('span', 'sgc-who');
    el.next.append(h('em', null, 'Next'), el.nextScene, el.nextWho);

    el.people = h('div', 'sgc-people'); el.people.setAttribute('role', 'img');
    el.count = h('em', null, '0'); el.pips = h('div', 'sgc-pips');
    el.people.append(el.count, el.pips, h('span', null, 'SIGNED'));

    el.ink = h('div', 'sgc-ink'); el.ink.setAttribute('aria-hidden', 'true');           // the On air plate says it in words
    const well = h('div', 'sgc-ink-well'); well.append(h('i', 'sgc-ink-fill'));
    const pen = h('span', 'sgc-pen'); pen.append(h('i'), doc.createTextNode('PEN'));
    el.ink.append(h('em', null, 'INK'), well, pen);

    el.air = group(h('div', 'sgc-plate sgc-air'), 'On air, on Programme');
    el.airScene = h('strong'); el.airWho = h('span', 'sgc-who'); el.airState = h('small');
    el.progress = h('i', 'sgc-progress'); el.progress.setAttribute('aria-hidden','true');
    el.air.append(h('em', null, 'On air'), el.airScene, el.airWho, el.airState, el.progress);

    if (studio) {                                   // in the Sign scenes view TAKE is Sign's own key, under the console
      el.keys = group(h('div', 'sgc-keys'), 'Take the scene in Preview');
      el.cut = h('button', 'sgc-cut', 'Cut'); el.cut.type = 'button'; el.cut.title = 'Cut Preview to Programme, at once';
      el.take = h('button', 'sgc-take'); el.take.type = 'button'; el.takeHow = h('small');
      el.take.append(doc.createTextNode('Take'), el.takeHow);
      // sign-polish-2026-11-30 (E2): the time key: the transition of the scene in Preview (Cut, or Fade and its time).
      el.time = h('select', 'sgc-time'); el.time.setAttribute('aria-label', 'Transition of the scene in Preview');
      el.keys.append(el.cut, el.take, el.time);
    }

    el.lit = h('i', 'sgc-lit'); el.lit.setAttribute('aria-hidden', 'true');
    const tbar = el.input.closest('.bc-tbar');
    if (tbar) tbar.append(el.lit);
    root.prepend(el.head);
    root.append(el.next, el.people, el.ink, el.air);
    if (el.keys) root.append(el.keys);
    root.classList.add(MARK);
    root.classList.toggle('sgc-nokeys', !studio);
    C.kind = p.kind; C.doc = doc; C.win = win; C.root = root; C.el = el; C.bridge = bridge; C.frame = frame; C.last = {};
    C.mine = [el.head, el.next, el.people, el.ink, el.air, el.keys, el.lit].filter(Boolean);

    const MO = win.MutationObserver || window.MutationObserver;
    const watch = (node, opts, fn) => { if (!node || typeof MO !== 'function') return; const o = new MO(fn); o.observe(node, opts); C.watch.push(o); };
    const listen = (node, type, fn, capture) => { if (!node) return; node.addEventListener(type, fn, !!capture); C.undo.push(() => node.removeEventListener(type, fn, !!capture)); };
    watch(el.out, { childList: true, characterData: true, subtree: true }, paintMix);
    watch(el.input, { attributes: true, attributeFilter: ['style', 'disabled'] }, paintBar);
    watch(el.start, { attributes: true, attributeFilter: ['data-short'] }, paintBar);
    watch(el.bcTake, { attributes: true, attributeFilter: ['disabled'] }, () => paintKeys());
    listen(el.input, 'input', paintBar);
    listen(el.type, 'change', () => paintKeys()); listen(el.ms, 'input', () => paintKeys()); listen(el.ms, 'change', () => paintKeys());
    listen(el.cut, 'click', doCut); listen(el.take, 'click', doTake);
    if (el.time) listen(el.time, 'change', () => setTime(el.time.value));          // sign-polish-2026-11-30 (E2)
    // Whatever is done in the Studio (a scene card clicked, a key pressed) may change Preview: look again just after.
    listen(doc, 'pointerup', paintSoon, true); listen(doc, 'keyup', paintSoon, true);
    listen(frame, 'load', later);                   // Broadcast reloaded: its page, and so this face, is new
    if (bridge) for (const name of ['programme', 'preview', 'transition', 'changed']) {
      const fn = name === 'transition' ? () => { paintBar(); paintSoon(); } : paintSoon;
      try { bridge.on(name, fn); C.undo.push(() => { try { bridge.off(name, fn); } catch (e) { /* its page has gone */ } }); } catch (e) { /* an older bridge: the clicks above still repaint */ }
    }
  }

  /* Puts the console back exactly as Broadcast built it. Safe to call at any time. */
  function detach() {
    C.watch.splice(0).forEach(o => { try { o.disconnect(); } catch (e) { /* its page has gone */ } });
    C.undo.splice(0).forEach(u => { try { u(); } catch (e) { /* its page has gone */ } });
    if (C.raf) cancelAnimationFrame(C.raf);
    C.raf = 0; clearTimeout(C.soon);
    C.mine.splice(0).forEach(n => { try { n.remove(); } catch (e) { /* gone with its page */ } });
    try { if (C.root) { C.root.classList.remove(MARK, 'sgc-pen-on', 'sgc-nokeys'); C.root.style.removeProperty('--sgc-ink'); } } catch (e) { /* gone */ }
    try { const s = C.doc && C.doc.getElementById(STYLE_ID); if (s) s.remove(); } catch (e) { /* gone */ }
    try { const f = C.doc && C.doc.getElementById('liveFlag'); if (f) { delete f.dataset.sgAir; delete f.dataset.sgState; } } catch (e) { /* gone */ }
    C.kind = ''; C.doc = C.win = C.root = C.el = C.bridge = C.frame = null; C.last = {};
    const ink = C.ink; ink.burst = ink.speed = ink.level = 0; ink.down.clear(); ink.tail.clear();
  }

  /* ================================================================ what it says */
  /* The scene on Programme and the scene in Preview, as Broadcast names them. */
  function scenes() {
    const out = { pgm: '', pvw: '', pgmId: null, pvwId: null, pvwKey: null };
    if (C.kind === 'scenes') {
      // Sign's own Preview and the scene on air by Sign's record, named as Sign's Scenes list names them.
      const st = ctx.state, name = sc => (sc && (sc.name || (SS.SCENE_TYPES && SS.SCENE_TYPES[sc.type] || {}).label)) || '';
      let pv = null, pg = null;
      try { const a = Studio.module('scenes'); pv = st && a && typeof a.pvw === 'function' ? M.scene(st, a.pvw()) : null; } catch (e) { pv = null; }
      try { pg = st ? M.liveScene(st) : null; } catch (e) { pg = null; }
      out.pvw = name(pv); out.pvwId = pv ? pv.id : null; out.pgm = name(pg); out.pgmId = pg ? pg.id : null;
      return out;
    }
    try { const p = C.bridge.programme(); if (p && p.ok) { out.pgm = p.name || ''; out.pgmId = p.sceneId == null ? null : p.sceneId; } } catch (e) { /* Broadcast is reloading */ }
    try {
      const p = C.bridge.preview();
      if (p && p.ok) {
        out.pvwId = p.sceneId == null ? null : p.sceneId; out.pvwKey = p.key || null;
        const ST = C.win.OpenLiveStudio, sc = out.pvwId != null && ST ? ST.scenes().find(s => s.id === out.pvwId) : null;
        out.pvw = (sc && (sc.programmeLabel || sc.name)) || '';
      }
    } catch (e) { /* the same */ }
    // sign-polish-2026-11-30 (A): Broadcast's blank starter ("Default", nothing in it, not one of Sign's scenes) on
    // Programme or in Preview means nothing is on air or in Preview, as Sign's bar says; it was named as a scene.
    try {
      const ST = C.win && C.win.OpenLiveStudio, all = ST && typeof ST.scenes === 'function' ? ST.scenes() || [] : [];
      let linked = [];
      try { const l = ctx.project ? C.bridge.links(ctx.project.id + '|' + ctx.channel + '|') : null; linked = l && l.ok && l.links && l.links.scenes ? Object.values(l.links.scenes) : []; } catch (e) { linked = []; }
      const blank = id => { const s = id == null ? null : all.find(x => x && x.id === id); return !!s && s.name === 'Default' && !linked.includes(s.id) && !(s.slots || []).some(x => x && x.sourceId) && !(s.svgParts || []).length && !(s.contentItems || []).length; };
      if (blank(out.pgmId)) { out.pgm = ''; out.pgmId = null; }
      if (blank(out.pvwId)) { out.pvw = ''; out.pvwId = null; out.pvwKey = null; }
    } catch (e) { /* Broadcast is reloading */ }
    return out;
  }
  function paint() {
    if (!C.root || !C.el) return;
    // The marks: the people of the Signing page on air (a page from a template has its own signatories,
    // sign-template-people-2026-11-23); everyone when no Signing scene is on air.
    const el = C.el, st = ctx.state, list = st ? (M.signingList ? M.signingList(st) : M.list(st)) : [];
    const session = st && st.session && st.signers && st.signers[st.session.signerId] ? st.session : null, nowId = session ? session.signerId : '';
    const signed = list.filter(s => !!s.signature).length, done = list.length > 0 && signed === list.length && !session;
    const sc = scenes(), pen = C.ink.down.size > 0;
    // Next: who signs first when the Preview scene is taken (its page's people), then anyone left (sign-template-people).
    const pvPage = (() => { try { const id = sc.pvwKey ? String(sc.pvwKey).split('|')[2] : sc.pvwId, s = st && id ? M.scene(st, id) : null; return s && s.type === 'signing' && s.page && M.page(st, s.page) ? s.page : null; } catch (e) { return null; } })();
    const lineUp = st && pvPage && M.signersFor ? M.signersFor(st, pvPage) : list;
    const next = lineUp.find(s => !s.signature && s.id !== nowId) || list.find(s => !s.signature && s.id !== nowId) || (st ? M.list(st).find(s => !s.signature && s.id !== nowId) : null) || null;

    set(el.nextScene, sc.pvw || TEXT.noPreview);
    who(el.nextWho, next ? 'next' : '', next ? M.displayName(st, next) : done ? TEXT.all : '');
    el.next.title = (sc.pvw ? 'In Preview: ' + sc.pvw : TEXT.noPreview) + (next ? '. Next to sign: ' + M.displayName(st, next) : '');

    set(el.airScene, sc.pgm || TEXT.noProgramme);
    if (C.kind === 'studio') { try { const f = C.doc.getElementById('liveFlag'), v = sc.pgm ? 'On air' : 'Nothing on air'; if (f && f.dataset.sgAir !== v) { f.dataset.sgAir = v; f.dataset.sgState = sc.pgm ? 'on' : 'off'; } } catch (e) { /* its page is going */ } }
    who(el.airWho, session ? 'now' : '', session ? M.displayName(st, st.signers[nowId]) : !list.length ? TEXT.none : done ? TEXT.all : TEXT.idle);
    set(el.airState, session ? (pen ? TEXT.pen : TEXT.wait) : list.length ? signed + ' of ' + list.length + ' signed' : '');
    if (session) el.air.dataset.live = pen ? 'pen' : 'wait'; else delete el.air.dataset.live;
    el.air.title = (sc.pgm ? 'On Programme: ' + sc.pgm : TEXT.noProgramme) + (session ? '. Signing now: ' + M.displayName(st, st.signers[nowId]) : '');
    C.root.classList.toggle('sgc-pen-on', pen);

    const key = list.map(s => s.id + (s.id === nowId ? ':now:' : s.signature ? ':done:' : ':next:') + M.displayName(st, s)).join('|');
    if (key !== C.last.people) {
      C.last.people = key;
      el.pips.textContent = '';
      el.pips.className = 'sgc-pips' + (list.length > 12 ? ' sgc-many' : list.length > 6 ? ' sgc-some' : '');
      for (const s of list) {
        const state = s.id === nowId ? 'now' : s.signature ? 'done' : 'next';
        const pip = C.doc.createElement('i'); pip.className = 'sgc-pip sgc-' + state;
        pip.title = M.displayName(st, s) + (state === 'now' ? ' · signing now' : state === 'done' ? ' · signed' : ' · still to sign');
        el.pips.append(pip);
      }
      const label = !list.length ? TEXT.none : signed + ' of ' + list.length + ' signed' + (session ? '. Signing now: ' + M.displayName(st, st.signers[nowId]) : '') + (next ? '. Next: ' + M.displayName(st, next) : '');
      el.people.setAttribute('aria-label', label); el.people.title = label;
    }
    set(el.count, signed + '/' + list.length);
    el.progress.style.setProperty('--signed', (list.length ? signed / list.length * 100 : 0) + '%');
    paintKeys(sc);
  }
  function paintMix() { if (C.el && C.el.out) set(C.el.mix, (C.el.out.textContent || '0%').trim() || '0%'); }
  /* The ticks behind the bar: lit from the end the bar rests at, as far as the bar has travelled. */
  function paintBar() {
    const el = C.el; if (!el || !el.input) return;
    const v = Math.max(0, Math.min(100, Number(el.input.value) || 0)) / 100;
    const fromTop = !!el.start && (el.start.getAttribute('data-short') || 'PGM') !== 'PGM';
    const text = String(Math.round(v * 1000) / 1000);
    if (el.lit.style.getPropertyValue('--sgc-pos') !== text) el.lit.style.setProperty('--sgc-pos', text);
    el.lit.classList.toggle('sgc-from-top', fromTop);
  }
  function paintKeys(sc) {
    const el = C.el; if (!el || !el.keys) return;
    sc = sc || scenes();
    const off = !el.bcTake || el.bcTake.disabled;
    if (el.cut.disabled !== off) el.cut.disabled = off;
    if (el.take.disabled !== off) el.take.disabled = off;
    // sign-polish-2026-11-30 (E2): Take says the transition it makes: the scene's own (takeHow).
    const how = takeHow(), secs = how.mode === 'cut' ? '' : String(Math.round(how.ms / 100) / 10);
    set(el.takeHow, how.mode === 'cut' ? 'Cut' : secs + ' s');
    el.take.title = (how.mode === 'cut' ? 'Take: cut Preview to Programme' : 'Take: fade Preview to Programme in ' + secs + ' s') + ' (Ctrl+Enter; the time key under it changes it)';
    paintTime(how);
    el.take.classList.toggle('sgc-ready', !off && sc.pvwId != null && sc.pvwId !== sc.pgmId);
  }

  /* ================================================================ Cut and Take */
  function refuse(text) { try { ctx.toast(text || TEXT.refused, { kind: 'warn' }); } catch (e) { /* the studio is closing */ } }
  /* The fade the Take key makes: Broadcast's own Fade ms (300 unless the operator set another), within its limits. */
  function fadeMs() { const el = C.el, v = Number(el && el.ms && el.ms.value); return Math.max(50, Math.min(5000, v || 300)); }
  /* The two keys of a vision mixer: Cut is at once, Take fades. Both are Broadcast's own take of the scene in Preview
     (the bridge's take, the one Sign's Take has always used), whatever Broadcast's Transition choice says; that choice
     still rules Broadcast's own Take button and is never changed here. */
  async function go(mode) {
    const el = C.el, b = C.bridge; if (!el || !b || !el.bcTake || el.bcTake.disabled) return;
    let p = null; try { p = b.preview(); } catch (e) { p = null; }
    if (p && p.ok && p.key) {
      const how = mode === 'cut' ? { mode: 'cut' } : takeHow();          // sign-polish-2026-11-30 (E2): the scene's own transition
      let r = null; try { r = await b.take(p.key, how.mode === 'cut' ? { mode: 'cut' } : { mode: 'fade', ms: how.ms }); } catch (e) { r = null; }
      if (!r || !r.ok) refuse(r && r.message);
    } else if (el.type) {
      // A scene Sign has not listed yet: Broadcast's own Take reads its Transition choice at the click, so for this
      // one click the choice is the key's, and it is put back before anything else can read it.
      const keep = el.type.value; el.type.value = mode === 'cut' ? '0' : '300';
      try { el.bcTake.click(); } finally { el.type.value = keep; }
    }
    paintSoon();
  }
  /* sign-polish-2026-11-30 (E2): one time. Take takes the scene in Preview with that scene's own transition: Cut, or Fade
     and its time, the one Design's Take uses and the scene's settings show. A scene of Broadcast's own (not one of Sign's)
     keeps Broadcast's Transition and Fade ms. The time key under Cut and Take shows it and changes it. */
  const TIMES = [['cut', 'Cut'], [300, 'Fade 0.3 s'], [500, 'Fade 0.5 s'], [800, 'Fade 0.8 s'], [1000, 'Fade 1 s'], [1500, 'Fade 1.5 s'], [2000, 'Fade 2 s'], [3000, 'Fade 3 s'], [5000, 'Fade 5 s']];
  function pvwScene() {
    const st = ctx && ctx.state, b = C.bridge;
    if (!st || !b || C.kind !== 'studio' || !ctx.project) return null;
    let p = null; try { p = b.preview(); } catch (e) { p = null; }
    const parts = String((p && p.ok && p.key) || '').split('|');
    if (parts.length < 3 || parts[0] !== ctx.project.id || parts[1] !== ctx.channel) return null;
    return M.scene(st, parts.slice(2).join('|')) || null;
  }
  function takeHow() {
    const sc = pvwScene();
    if (sc) {
      const ms = sc.transition === 'cut' ? 0 : Math.round(Math.max(0, +(sc.fade == null ? 0.8 : sc.fade) || 0) * 1000);
      return ms < 20 ? { mode: 'cut', ms: 0, sc } : { mode: 'fade', ms: Math.min(5000, ms), sc };
    }
    const el = C.el;
    return el && el.type && el.type.value === '0' ? { mode: 'cut', ms: 0, sc: null } : { mode: 'fade', ms: fadeMs(), sc: null };
  }
  function paintTime(how) {
    const el = C.el; if (!el || !el.time) return;
    const cur = how.mode === 'cut' ? 'cut' : String(how.ms), opts = TIMES.map(t => [String(t[0]), t[1]]);
    if (!opts.some(o => o[0] === cur)) opts.push([cur, 'Fade ' + Math.round(how.ms / 100) / 10 + ' s']);
    const sig = opts.map(o => o.join('=')).join(';');
    if (el.time.dataset.sig !== sig) { el.time.replaceChildren(...opts.map(o => { const n = C.doc.createElement('option'); n.value = o[0]; n.textContent = o[1]; return n; })); el.time.dataset.sig = sig; }
    if (el.time.value !== cur) el.time.value = cur;
    // The scene on air may be locked (Show › Show settings › Lock on air): then the key says so instead of failing.
    let lock = null;
    if (how.sc && typeof Studio.lockReason === 'function' && SS.ops) {
      const st = ctx && ctx.state, i = st ? st.scenes.findIndex(x => x && x.id === how.sc.id) : -1;
      if (i >= 0) { try { lock = Studio.lockReason([SS.ops.set(['scenes', i, 'transition'], how.sc.transition || 'fade')]); } catch (e) { lock = null; } }
    }
    el.time.disabled = !!lock || !!(el.take && el.take.disabled && !how.sc);
    el.time.title = lock ? String(lock) : how.sc ? 'The transition of ' + (how.sc.name || 'the scene in Preview') + ': its Take, here and in Design' : 'Broadcast’s Transition and Fade ms, for a scene of its own';
  }
  function setTime(v) {
    const how = takeHow(), sc = how.sc, st = ctx && ctx.state, OPS = SS.ops;
    if (sc && st && OPS) {
      const i = st.scenes.findIndex(x => x && x.id === sc.id);
      if (i < 0) { paintKeys(); return; }
      const cut = v === 'cut', ms = cut ? 0 : Math.max(100, Math.min(5000, +v || 300)), secs = Math.round(ms / 100) / 10;
      const ops = cut ? [OPS.set(['scenes', i, 'transition'], 'cut')] : [OPS.set(['scenes', i, 'transition'], 'fade'), OPS.set(['scenes', i, 'fade'], secs)];
      Promise.resolve(ctx.commit(cut ? 'Set transition: Cut' : 'Set fade: ' + secs + ' s', ops, { require: [{ path: ['scenes', i, 'id'], eq: sc.id }] }))
        .then(r => { if (!r || !r.ok) paintKeys(); else paintSoon(); }, () => paintKeys());
      return;
    }
    const el = C.el; if (!el || !el.type) return;
    const write = (n, val) => { if (!n || n.disabled) return; n.value = val; n.dispatchEvent(new C.win.Event('input', { bubbles: true })); n.dispatchEvent(new C.win.Event('change', { bubbles: true })); };
    write(el.type, v === 'cut' ? '0' : '300');
    if (v !== 'cut') write(el.ms, String(v));
    paintKeys();
  }
  const doCut = () => go('cut'), doTake = () => go('fade');

  /* ================================================================ the ink meter */
  function onLive(msg) {
    if (!C.root || !msg) return;
    const ink = C.ink;
    if (msg.type === 'pts') {
      let prev = ink.tail.get(msg.sid) || null, d = 0;
      for (const p of msg.pts || []) { if (prev) d += Math.hypot(p[0] - prev[0], p[1] - prev[1]); prev = p; }
      if (prev) ink.tail.set(msg.sid, [prev[0], prev[1]]);
      if (isFinite(d)) ink.burst += d;
      ink.at = performance.now();
      if (!ink.down.has(msg.sid)) { ink.down.add(msg.sid); paint(); }
      run();
    } else if (msg.type === 'end' || msg.type === 'cancel') {
      ink.tail.delete(msg.sid);
      if (ink.down.delete(msg.sid)) paint();
      run();
    }
  }
  function run() { if (!C.raf && C.root) { C.ink.last = performance.now(); C.raf = requestAnimationFrame(step); } }
  function step(now) {
    C.raf = 0;
    if (!C.root) return;
    const ink = C.ink, dt = Math.max(0.008, Math.min(0.25, (now - ink.last) / 1000));
    ink.last = now;
    if (ink.down.size && now - ink.at > QUIET) { ink.down.clear(); ink.tail.clear(); paint(); }     // an end that never came
    const inst = ink.burst / dt; ink.burst = 0;
    ink.speed += (inst - ink.speed) * Math.min(1, dt * 9);            // follows the pen in about a tenth of a second
    let level = Math.min(1, ink.speed / FULL);
    if (ink.down.size) level = Math.max(level, 0.1);                   // the pen is down: the signal is there
    else if (level < 0.012) { level = 0; ink.speed = 0; }
    if (level !== ink.level) { ink.level = level; C.root.style.setProperty('--sgc-ink', (level * 100).toFixed(1) + '%'); }
    if (level > 0 || ink.down.size) C.raf = requestAnimationFrame(step);     // else it stops: nothing runs while nothing moves
  }

  /* ================================================================ module */
  Studio.register('console', {
    mount(c) {
      ctx = c;
      c.on('live', onLive);
      c.on('studioview', later); c.on('project', later); c.on('channel', later); c.on('signpad', later); c.on('view', later);
      c.on('pvw', paintSoon);                       // Sign's own Preview changed (the Sign scenes view)
      const r = signRoot();
      if (r && typeof MutationObserver === 'function') {
        C.rootWatch = new MutationObserver(later);
        C.rootWatch.observe(r, { attributes: true, attributeFilter: ['data-sg-studio', 'data-sg-layout'] });
      }
      later();
    },
    update() { if (C.root) paint(); else later(); },
    select() { /* no selection of its own */ },
    visibility() { later(); },
    dispose() {
      clearTimeout(C.retry); clearTimeout(C.later);
      if (C.rootWatch) { C.rootWatch.disconnect(); C.rootWatch = null; }
      detach();
    },
    /* Other modules and tests may ask: shown (the face is on Broadcast's console now), ink 0..1, pen (down), running
       (the ink meter is animating). refresh() looks again at once. */
    state: () => ({ shown: !!C.root, kind: C.kind, ink: C.ink.level, pen: C.ink.down.size > 0, running: !!C.raf }),
    refresh: () => { sync(); return !!C.root; },
    // sign-polish-2026-11-30 (E2): Ctrl+Enter pressed in the Studio takes with the console's Take (openlive-signing-bcstudio.js).
    take: () => go('fade'), cut: () => go('cut'), how: () => { const h = takeHow(); return { mode: h.mode, ms: h.ms, scene: h.sc ? h.sc.id : null }; }
  });
})();
