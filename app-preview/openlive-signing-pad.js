/* SHOWAVE Sign - signing pad.

   The guest signs directly on the real document page. The pad zooms the page so the signatory's signing area fills a
   comfortable part of the screen and shows it as a clearly bounded frame. Ink is captured in field coordinates
   (SS.ink.Capture), drawn at once, streamed to the other screens while the guest signs (store.live) and saved stroke
   by stroke in the project's signing session, each change guarded by a precondition that the session still belongs to
   this signatory. Confirm commits the autograph (or, with review: true, hands the ink to a review step); Cancel
   discards the temporary ink without counting it. Touch, pen and mouse all work; once a pen has been used, touches are
   ignored (palm rejection).

   The event's design (sign-positioning-2026-11-14): the pad wears the project's own colours - the first title card's
   glow as the accent on a charcoal of the same hue, gold on charcoal by default (SignPad.palette) - and the project's
   caption font for names. The signing area is one piece: the signature box with its line, printed name and title.

   Ink, pen and place, as the operator allows (M.inkOptions; signatory-ink-2026-11-14, sign-positioning-2026-11-14):
   a small bar floats over the area - Ink (SHOWAVE's six inks and any colour: session.ink, sent with the live ink and
   kept with the signature), Pen (ballpoint, fountain, marker, brush) and Size (fine, medium, bold), which shape each
   point's width as it is captured, so every screen and the export draw the signature as written (session.pen), then
   Undo, Redo and Clear. The bar steps aside while the pen writes. Unless the operator keeps signatories in their
   field, the area moves by its grip: while it is dragged the pad steps back to the whole page, the other places show
   faintly, the area snaps to the page's centre lines and to the other places and never lands on one; let go and it is
   the signatory's place (marker; the operator's is kept as homeMarker, which Back to my place restores and the engine
   puts back when a signing ends unsigned). The ink moves with the area. With "anywhere" (or "Sign somewhere else" on
   the guest screen: session.area) the pad opens on the whole page to place the area first. A tip says when the ink
   will be hard to read on that part of the page.

   new SS.SignPad({store, signerId, mount, review, onReview(strokes), onClose(reason), notify(msg, kind),
                   confirm(title, body, ok, cancel) -> Promise<bool>, device, scene})

   The scene as designed (sign-live-scene-2026-11-28): a signatory whose piece is in a scene the operator designed in
   Sign's Studio signs on that scene, as the Studio paints it now (its pictures, words and places, saved or not), in the
   place their piece holds the signature, in the ink the piece shows; the area follows the piece when it is moved and
   the picture follows every change while they sign, never under a moving pen and without touching their ink (the ink
   stays in the area's own frame, and keeps the colour saved for the page). opts.scene is the scene source
   {find(signerId, state) -> {id, name, field, ink} | null | undefined (not known yet), draw(ctx, rect, id, dpr,
   signerId) -> bool, stamp() optional}; by default the Sign workspace's own (SS.signScene, openlive-signing-studio.js);
   the guest screen passes the one it asks the workspace through. No scene: the page, as before.
   pad.close(reason)
   SS.SignPad.confirmOps(store, signerId, extraStrokes, device) -> {ops, label}
   SS.SignPad.palette(state) -> {custom property: value} · SS.SignPad.applyPalette(node, state)

   Self-contained: the pad brings its own styles (class prefix sgp-), so it looks the same in the Signing
   workspace, on the guest screen and on paired tablets. */
(function (global) {
  'use strict';
  var SS = global.ShowaveSigning;
  if (!SS || !SS.engine) throw new Error('openlive-signing-engine.js must load before openlive-signing-pad.js');
  if (SS.SignPad) return;
  var U = SS.util, M = SS.model, C = SS.compose, OPS = SS.ops;
  // The folder this script is served from: the look's bold face is one of the app's own files, beside it.
  var SCRIPT_BASE = (function () { try { return new URL('./', (document.currentScript && document.currentScript.src) || global.location.href).href; } catch (e) { return './'; } })();

  var CSS = [
    /* The event's design: gold on charcoal until the pad sets its project's palette on its root (SignPad.palette). */
    '.sgp{--sgp-bg:#0E0D0B;--sgp-bg2:#1A1712;--sgp-panel:#17140F;--sgp-panel2:#1E1A14;--sgp-hover:#2B251C;--sgp-edge:#3A3226;--sgp-edge2:rgba(217,164,65,.28);--sgp-bar-bg:rgba(23,20,15,.95);--sgp-glass:rgba(23,20,15,.8);--sgp-text:#F3EFE6;--sgp-text2:#BDB4A3;--sgp-text3:#857B6A;--sgp-accent:#D9A441;--sgp-accent-hi:#E2B45E;--sgp-accent-soft:rgba(217,164,65,.16);--sgp-accent-glow:rgba(217,164,65,.25);--sgp-accent-text:#16120B;--sgp-guide:#D9A441;--sgp-name-font:"SHOWAVE Brand","Segoe UI Variable Display","Segoe UI",system-ui,-apple-system,Arial,sans-serif;--sgp-display:"SHOWAVE Brand","Segoe UI Variable Display","Segoe UI",system-ui,-apple-system,Arial,sans-serif;--sgp-name-weight:700;--sgp-display-weight:800;--sgp-ui:"Segoe UI Variable Text","Segoe UI",system-ui,-apple-system,Roboto,Arial,sans-serif}',
    '.sgp{position:fixed;inset:0;z-index:2147480000;background:var(--sgp-bg);color:var(--sgp-text);font-family:var(--sgp-ui);font-size:16px;line-height:1.35;-webkit-user-select:none;user-select:none;-webkit-tap-highlight-color:transparent;overflow:hidden;opacity:0;transition:opacity .28s ease;contain:strict}',
    '.sgp.sgp-embedded{position:absolute}',
    '.sgp.sgp-in{opacity:1}',
    '.sgp *,.sgp *::before,.sgp *::after{box-sizing:border-box}',
    '.sgp-stage{position:absolute;inset:0;touch-action:none;cursor:crosshair;overflow:hidden;background:radial-gradient(120% 95% at 50% 46%,var(--sgp-bg2) 0%,var(--sgp-bg) 62%)}',
    '.sgp.is-ov .sgp-stage{cursor:pointer}',
    /* the way in: the whole page glides in to the signing area; the header, bars and frame follow */
    '.sgp-intro{position:absolute;left:0;top:0;z-index:1;pointer-events:none;transform-origin:0 0;will-change:transform,opacity}',
    '.sgp-top,.sgp-bar{transition:opacity .5s ease}',
    '.sgp.is-intro .sgp-stage,.sgp.is-intro .sgp-top,.sgp.is-intro .sgp-bar,.sgp.is-intro .sgp-mt,.sgp.is-intro .sgp-frame{opacity:0}',
    '.sgp-stage canvas{position:absolute;left:0;top:0;display:block;pointer-events:none}',
    /* the signing area: the signature box with its line, name and title, framed as one piece */
    '.sgp-frame{position:absolute;z-index:2;pointer-events:none;border-radius:6px;box-shadow:0 0 0 100vmax rgba(12,10,7,.46),0 0 0 1.5px var(--sgp-accent),0 0 30px var(--sgp-accent-glow);transition:box-shadow .3s ease,opacity .5s ease}',
    '.sgp.sgp-has-ink .sgp-frame{box-shadow:0 0 0 100vmax rgba(12,10,7,.46),0 0 0 1.5px var(--sgp-accent),0 0 14px var(--sgp-accent-soft)}',
    '.sgp.sgp-loupe .sgp-frame{box-shadow:0 0 0 100vmax rgba(12,10,7,.16),0 0 0 1.5px var(--sgp-accent),0 0 30px var(--sgp-accent-glow)}',   // sign-polish-2026-11-30 (F)
    '.sgp.sgp-loupe.sgp-has-ink .sgp-frame{box-shadow:0 0 0 100vmax rgba(12,10,7,.16),0 0 0 1.5px var(--sgp-accent),0 0 14px var(--sgp-accent-soft)}',
    '.sgp.is-ov .sgp-frame{pointer-events:auto;cursor:grab;box-shadow:0 0 0 1.5px var(--sgp-accent),0 10px 26px rgba(0,0,0,.3)}',
    '.sgp .sgp-frame.is-lifted{cursor:grabbing;box-shadow:0 0 0 2px var(--sgp-accent),0 0 0 6px var(--sgp-accent-soft);transition:none}',
    '.sgp .sgp-frame.is-blocked{box-shadow:0 0 0 2px #E5534B,0 0 0 6px rgba(229,83,75,.2)}',
    '.sgp-frame.sgp-nudge{animation:sgp-nudge .5s ease}',
    '@keyframes sgp-nudge{0%,100%{translate:0}20%{translate:-9px}40%{translate:8px}60%{translate:-5px}80%{translate:3px}}',
    '.sgp-pill{position:absolute;left:50%;top:0;transform:translate(-50%,-50%);display:inline-flex;align-items:center;gap:8px;height:38px;margin:0;padding:0 16px 0 12px;border-radius:19px;background:var(--sgp-panel);border:1px solid var(--sgp-edge);color:var(--sgp-text);font:600 14px/1 var(--sgp-ui);letter-spacing:.01em;white-space:nowrap;box-shadow:0 8px 22px rgba(0,0,0,.45);transition:opacity .25s ease,border-color .15s ease}',
    '.sgp-pill svg{width:18px;height:18px;flex:none;color:var(--sgp-accent)}',
    '.sgp-pill[hidden]{display:none}',
    '.sgp-frame.sgp-below .sgp-pill{top:100%}',
    '.sgp-label{pointer-events:none;padding:0 16px}',
    '.sgp.sgp-has-ink .sgp-label{opacity:0}',
    '.sgp-grip{-webkit-appearance:none;appearance:none;pointer-events:auto;cursor:grab;touch-action:none}',
    '.sgp-grip:hover{border-color:var(--sgp-accent)}',
    '.sgp-grip:focus-visible{outline:2px solid var(--sgp-accent);outline-offset:2px}',
    '.sgp-frame.is-lifted .sgp-grip{cursor:grabbing;border-color:var(--sgp-accent)}',
    '.sgp.is-writing .sgp-grip{opacity:0;pointer-events:none}',
    /* the whole page while the area is placed: the other places, the signatory's own, guides */
    '.sgp-ov{position:absolute;inset:0;z-index:1;pointer-events:none}',
    '.sgp-ov[hidden]{display:none}',
    '.sgp-o{position:absolute;border:1.5px dashed rgba(27,35,51,.38);border-radius:4px}',
    '.sgp-o span{position:absolute;left:50%;top:100%;transform:translateX(-50%);max-width:260px;margin-top:3px;overflow:hidden;text-overflow:ellipsis;color:rgba(27,35,51,.62);font:600 11px/1.25 var(--sgp-ui);white-space:nowrap}',
    '.sgp-o.is-dark{border-color:rgba(243,239,230,.42)}',
    '.sgp-o.is-dark span{color:rgba(243,239,230,.72)}',
    '.sgp-home{position:absolute;border:1.5px dashed var(--sgp-accent);border-radius:4px;background:var(--sgp-accent-soft)}',
    '.sgp-home span{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);color:var(--sgp-accent);font:700 12px/1 var(--sgp-ui);white-space:nowrap}',
    '.sgp-guide{position:absolute;display:none;background:var(--sgp-guide)}',
    '.sgp-guide.sgp-v{width:1px}',
    '.sgp-guide.sgp-g{height:1px}',
    '.sgp-tag{position:absolute;z-index:4;padding:7px 12px;border-radius:8px;background:var(--sgp-panel);border:1px solid var(--sgp-edge);color:var(--sgp-text);font:600 13px/1.2 var(--sgp-ui);white-space:nowrap;box-shadow:0 8px 20px rgba(0,0,0,.4);pointer-events:none}',
    '.sgp-tag em{font-style:normal;color:var(--sgp-accent)}',
    '.sgp-tag.is-bad em{color:#FF7A70}',
    '.sgp-tag[hidden]{display:none}',
    /* panels, header and the bottom bar */
    '.sgp-glass{background:var(--sgp-panel);border:1px solid var(--sgp-edge);box-shadow:0 12px 34px rgba(0,0,0,.42)}',
    '.sgp-top{position:absolute;left:0;right:0;top:0;z-index:3;display:flex;align-items:flex-start;justify-content:space-between;gap:16px;padding:calc(18px + env(safe-area-inset-top)) 24px 14px;pointer-events:none}',
    '.sgp-who{display:flex;align-items:center;gap:12px;min-width:0;max-width:min(460px,34vw);padding:8px 16px 8px 8px;border-radius:10px}',
    '.sgp-num{flex:none;display:grid;place-items:center;min-width:38px;height:38px;padding:0 8px;border-radius:8px;background:var(--sgp-accent);color:var(--sgp-accent-text);font-weight:700;font-size:16px;font-variant-numeric:tabular-nums}',
    '.sgp-id{min-width:0}',
    '.sgp-name{display:block;font-family:var(--sgp-name-font);font-weight:var(--sgp-name-weight,700);font-size:17px;line-height:1.25;color:var(--sgp-text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.sgp-title{display:block;color:var(--sgp-text2);font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.sgp-title:empty{display:none}',
    '.sgp-count{flex:none;display:flex;align-items:center;height:42px;padding:0 16px;border-radius:10px;color:var(--sgp-text2);font-size:12px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;font-variant-numeric:tabular-nums}',
    '.sgp-count b{margin:0 4px;color:var(--sgp-text);font-weight:700}',
    '.sgp-hint{position:absolute;left:50%;top:calc(20px + env(safe-area-inset-top));transform:translateX(-50%);padding:10px 18px;border-radius:999px;color:var(--sgp-text2);font-size:14px;white-space:nowrap;transition:opacity .3s ease}',
    '.sgp-hint em{font-style:normal;color:var(--sgp-text)}',
    '.sgp.sgp-has-ink:not(.is-ov) .sgp-hint,.sgp-hint.is-tight{opacity:0}',
    '.sgp-bar{position:absolute;left:50%;bottom:calc(22px + env(safe-area-inset-bottom));z-index:3;transform:translateX(-50%);display:flex;align-items:center;gap:10px;width:min(980px,calc(100% - 28px));padding:10px;border-radius:14px}',
    '.sgp-gap{flex:1}',
    '.sgp .sgp-btn{-webkit-appearance:none;appearance:none;display:inline-flex;align-items:center;justify-content:center;gap:10px;height:auto;min-height:54px;margin:0;padding:0 22px;border-radius:10px;border:1px solid var(--sgp-edge);background:var(--sgp-panel2);color:var(--sgp-text);font:600 16px/1.1 var(--sgp-ui);letter-spacing:0;text-transform:none;white-space:nowrap;cursor:pointer;box-shadow:none;transition:background-color .15s ease,border-color .15s ease,opacity .2s ease,transform .12s ease}',
    '.sgp .sgp-btn svg{width:20px;height:20px;flex:none}',
    '.sgp .sgp-btn:hover{background:var(--sgp-hover)}',
    '.sgp .sgp-btn:active{transform:scale(.97)}',
    '.sgp .sgp-btn:focus-visible{outline:2px solid var(--sgp-accent);outline-offset:2px}',
    '.sgp .sgp-btn[disabled]{opacity:.4;cursor:default;transform:none}',
    '.sgp .sgp-btn[hidden]{display:none}',
    '.sgp .sgp-btn.sgp-primary{min-width:260px;font-family:var(--sgp-name-font);font-weight:var(--sgp-name-weight,700);font-size:17px;background:var(--sgp-accent);border-color:var(--sgp-accent);color:var(--sgp-accent-text);box-shadow:0 10px 28px var(--sgp-accent-glow)}',
    '.sgp .sgp-btn.sgp-primary:hover{background:var(--sgp-accent-hi);border-color:var(--sgp-accent-hi)}',
    '.sgp .sgp-btn.sgp-quiet{background:transparent;border-color:transparent;color:var(--sgp-text2)}',
    '.sgp .sgp-btn.sgp-quiet:hover{background:var(--sgp-panel2);color:var(--sgp-text)}',
    '.sgp-done{position:absolute;inset:0;z-index:6;display:grid;place-content:center;justify-items:center;gap:18px;background:rgba(0,0,0,.62);-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px);font-family:var(--sgp-name-font);font-size:26px;font-weight:var(--sgp-name-weight,700);color:var(--sgp-text);opacity:0;pointer-events:none;transition:opacity .25s ease}',
    '.sgp-done.sgp-on{opacity:1;pointer-events:auto}',
    '.sgp-ring{width:104px;height:104px;border-radius:50%;display:grid;place-items:center;background:var(--sgp-accent);color:var(--sgp-accent-text);box-shadow:0 0 0 10px var(--sgp-accent-soft),0 16px 50px var(--sgp-accent-glow)}',
    '.sgp-ring svg{width:54px;height:54px}',
    '.sgp-ring path{stroke-dasharray:60;stroke-dashoffset:60}',
    '.sgp-done.sgp-on .sgp-ring path{animation:sgp-draw .5s .12s ease forwards}',
    '.sgp-done.sgp-on .sgp-ring{animation:sgp-pop .38s ease-out}',
    '@keyframes sgp-draw{to{stroke-dashoffset:0}}',
    '@keyframes sgp-pop{0%{transform:scale(.6);opacity:0}100%{transform:scale(1);opacity:1}}',
    '.sgp-toast{position:absolute;left:50%;top:calc(84px + env(safe-area-inset-top));z-index:6;transform:translate(-50%,-8px);max-width:min(620px,calc(100% - 32px));padding:12px 18px;border-radius:12px;font-size:15px;font-weight:500;color:var(--sgp-text);opacity:0;pointer-events:none;transition:opacity .25s ease,transform .25s ease;text-align:center}',
    '.sgp-toast.sgp-on{opacity:1;transform:translate(-50%,0)}',
    '.sgp-toast.sgp-error{border-color:rgba(255,69,58,.55)}',
    '.sgp-modal{position:absolute;inset:0;z-index:7;display:grid;place-items:center;padding:20px;background:rgba(0,0,0,.6);-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px)}',
    '.sgp-dialog{width:min(460px,100%);padding:26px 24px 20px;border-radius:16px;text-align:left}',
    '.sgp-dialog h2{margin:0 0 8px;font:600 21px/1.25 var(--sgp-ui);color:var(--sgp-text)}',
    '.sgp-dialog p{margin:0 0 22px;color:var(--sgp-text2);font-size:15px}',
    '.sgp-dialog .sgp-row{display:flex;gap:10px;justify-content:flex-end}',
    '.sgp-dialog .sgp-btn{min-height:52px}',
    '.sgp-dialog .sgp-btn.sgp-primary{min-width:0}',
    /* The floating bar, made like the Sign canvas's mini toolbar (the bar over a selected text): a 1 px edge, plain
       buttons, pressed = an accent underline. Outside a pad (the field stage on the operator's monitors) it keeps the
       Studio's own blue look. */
    '.sgp input{-webkit-user-select:text;user-select:text}',
    '.sgp-mt{position:absolute;left:0;top:0;z-index:4;display:flex;align-items:center;gap:2px;padding:4px;box-sizing:border-box;border-radius:9px;background:var(--sgp-bar-bg,rgba(19,20,21,.88));-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px);box-shadow:0 14px 28px -18px rgba(0,0,0,.9),0 3px 12px -6px rgba(0,0,0,.8),inset 0 0 0 1px var(--sgp-edge2,rgba(255,255,255,.15));white-space:nowrap;font-family:var(--sgp-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif);transition:opacity .25s ease}',
    '.sgp-mt.is-quiet{opacity:0;pointer-events:none}',
    '.sgp-mt[hidden],.sgp-mt [hidden],.sgp-pop[hidden],.sgp-menu[hidden]{display:none}',
    '.sgp-mt-btn{-webkit-appearance:none;appearance:none;flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;gap:7px;height:42px;min-width:42px;margin:0;padding:0 9px;box-sizing:border-box;border:0;border-radius:6px;background:transparent;color:var(--sgp-text,#DBDCDF);font-family:inherit;font-size:14px;font-weight:600;line-height:1;cursor:pointer;transition:background-color .12s ease,color .12s ease}',
    '.sgp-mt-btn svg{width:18px;height:18px;flex:none}',
    '.sgp-mt-btn svg.sgp-caret{width:10px;height:10px;opacity:.7}',
    '.sgp-mt-btn.has-label{padding:0 11px 0 10px}',
    '.sgp-mt-btn:hover{background:var(--sgp-hover,#2A2A2B)}',
    '.sgp-mt-btn:focus-visible{outline:2px solid var(--sgp-accent,#0A84FF);outline-offset:-2px}',
    '.sgp-mt-btn[aria-pressed="true"],.sgp-mt-btn[aria-expanded="true"]{background:var(--sgp-accent-soft,rgba(10,132,255,.16));color:var(--sgp-text,#B9D9FB);box-shadow:inset 0 -2px 0 var(--sgp-accent,#0A84FF)}',
    '.sgp-mt-btn[disabled]{color:var(--sgp-text3,#6E7074);background:transparent;cursor:default}',
    '.sgp-mt-sep{flex:0 0 1px;width:1px;height:22px;margin:0 4px;background:var(--sgp-edge2,rgba(255,255,255,.15))}',
    '.sgp-sw{display:block;flex:none;width:20px;height:20px;padding:2px;box-sizing:border-box;border:1px solid var(--sgp-edge,#2C2C2D);border-radius:4px;background:#020203}',
    '.sgp-sw i{display:block;width:100%;height:100%;border-radius:2px;box-shadow:inset 0 0 0 1px rgba(0,0,0,.25),inset 0 0 0 1px rgba(255,255,255,.08)}',
    '.sgp-sw.sgp-any{background:repeating-conic-gradient(#d6d6d6 0 25%,#fff 0 50%) 0 0/8px 8px}',
    '.sgp-size{display:inline-flex;align-items:center;gap:5px}',
    '.sgp-size i{display:block;flex:none;border-radius:50%;background:var(--sgp-text3)}',
    '.sgp-size i.on{background:var(--sgp-accent)}',
    /* Ink: SHOWAVE's six inks, then any colour (shade, hue, a colour code, the screen's recent inks) */
    '.sgp-pop{position:absolute;left:0;top:0;z-index:5;width:340px;padding:12px;box-sizing:border-box;border-radius:10px;background:var(--sgp-bar-bg);-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px);box-shadow:0 18px 40px -16px rgba(0,0,0,.85),inset 0 0 0 1px var(--sgp-edge2);color:var(--sgp-text);font-family:var(--sgp-ui)}',
    '.sgp-pop-title{margin:0 0 8px;color:var(--sgp-text2);font-size:12px;font-weight:700;letter-spacing:.04em}',
    '.sgp-pop-title.sgp-sub{margin-top:12px;padding-top:12px;border-top:1px solid var(--sgp-edge)}',
    '.sgp-inks{display:grid;grid-template-columns:repeat(6,1fr);gap:2px}',
    '.sgp-ink-b{-webkit-appearance:none;appearance:none;display:grid;justify-items:center;gap:6px;margin:0;padding:6px 0;border:0;border-radius:6px;background:transparent;color:var(--sgp-text2);font:600 11px/1 var(--sgp-ui);cursor:pointer}',
    '.sgp-ink-b .sgp-sw{width:36px;height:36px;padding:3px}',
    '.sgp-ink-b:hover{background:var(--sgp-hover)}',
    '.sgp-ink-b:focus-visible{outline:2px solid var(--sgp-accent);outline-offset:-2px}',
    '.sgp-ink-b[aria-checked="true"]{color:var(--sgp-text)}',
    '.sgp-ink-b[aria-checked="true"] .sgp-sw{border-color:var(--sgp-accent);box-shadow:0 0 0 1px var(--sgp-accent)}',
    '.sgp-sv{position:relative;height:120px;border-radius:4px;box-shadow:inset 0 0 0 1px rgba(255,255,255,.12);cursor:crosshair;touch-action:none}',
    '.sgp-hue{position:relative;height:24px;margin-top:10px;border-radius:4px;box-shadow:inset 0 0 0 1px rgba(255,255,255,.12);cursor:pointer;touch-action:none;background:linear-gradient(90deg,#f00 0%,#ff0 16.66%,#0f0 33.33%,#0ff 50%,#00f 66.66%,#f0f 83.33%,#f00 100%)}',
    '.sgp-knob{position:absolute;width:20px;height:20px;margin:-10px 0 0 -10px;box-sizing:border-box;border-radius:50%;border:2px solid #fff;box-shadow:0 0 0 1px rgba(0,0,0,.6),0 2px 6px rgba(0,0,0,.5);pointer-events:none}',
    '.sgp-hue .sgp-knob{top:50%}',
    '.sgp-pop-row{display:flex;align-items:center;gap:8px;margin-top:12px}',
    '.sgp-hex{box-sizing:border-box;width:112px;height:40px;margin:0;padding:0 9px;border:1px solid var(--sgp-edge);border-radius:4px;background:var(--sgp-bg);color:var(--sgp-text);font-family:inherit;font-size:16px;font-weight:600;font-variant-numeric:tabular-nums;letter-spacing:.03em;text-transform:uppercase}',
    '.sgp-hex:hover{border-color:var(--sgp-text3)}',
    '.sgp-hex.sgp-bad{border-color:#FF453A}',
    '.sgp-hex:focus-visible,.sgp-sv:focus-visible,.sgp-hue:focus-visible{outline:2px solid var(--sgp-accent);outline-offset:2px}',
    '.sgp-recent{display:flex;gap:2px;margin-left:auto}',
    '.sgp-recent .sgp-ink-b{padding:3px}',
    '.sgp-recent .sgp-sw{width:30px;height:30px}',
    /* Pen and Size */
    '.sgp-menu{position:absolute;left:0;top:0;z-index:5;display:grid;gap:2px;min-width:220px;padding:5px;box-sizing:border-box;border-radius:10px;background:var(--sgp-bar-bg);-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px);box-shadow:0 18px 40px -16px rgba(0,0,0,.85),inset 0 0 0 1px var(--sgp-edge2);font-family:var(--sgp-ui)}',
    '.sgp-menu button{-webkit-appearance:none;appearance:none;display:flex;align-items:center;gap:12px;height:46px;margin:0;padding:0 12px;border:0;border-radius:6px;background:transparent;color:var(--sgp-text2);font:600 15px/1 var(--sgp-ui);text-align:left;white-space:nowrap;cursor:pointer}',
    '.sgp-menu button:hover,.sgp-menu button:focus-visible{background:var(--sgp-hover);color:var(--sgp-text);outline:none}',
    '.sgp-menu button[aria-checked="true"]{color:var(--sgp-text)}',
    '.sgp-menu .sgp-sample{width:46px;height:18px;flex:none;color:var(--sgp-text)}',
    '.sgp-menu .sgp-size{width:46px;justify-content:center}',
    '.sgp-menu .sgp-check{width:16px;height:16px;margin-left:auto;color:var(--sgp-accent);visibility:hidden}',
    '.sgp-menu button[aria-checked="true"] .sgp-check{visibility:visible}',
    /* Field stage (sign-positioning-2026-11-14): signature fields over a page picture, to move and size, with the same
       floating bar. Compact on the operator's monitors (the Studio's blue), finger-sized on the guest screen (the
       event's colours, set there). Never part of the picture. */
    '.sgf{position:absolute;inset:0;z-index:3;pointer-events:none;outline:none;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif}',
    '.sgf-f{position:absolute;box-sizing:border-box;pointer-events:auto;cursor:move;touch-action:none;border:1.5px dashed var(--sgp-accent,rgba(10,132,255,.9));border-radius:3px;background:var(--sgp-accent-soft,rgba(10,132,255,.08));box-shadow:0 0 0 1px rgba(0,0,0,.35)}',
    '.sgf-f.is-sel{border-style:solid;border-color:var(--sgp-accent,#0A84FF);background:var(--sgp-accent-soft,rgba(10,132,255,.16));box-shadow:0 0 0 1px rgba(0,0,0,.45),0 0 14px var(--sgp-accent-glow,rgba(10,132,255,.5))}',
    '.sgf-f.is-signed{border-style:solid;border-color:rgba(48,209,88,.9);background:rgba(48,209,88,.06);cursor:default}',
    '.sgf-f.is-locked{cursor:not-allowed}',
    '.sgf-n{position:absolute;left:0;top:0;transform:translate(-50%,-50%);min-width:20px;height:20px;padding:0 5px;box-sizing:border-box;border-radius:10px;background:var(--sgp-accent,#0A84FF);color:var(--sgp-accent-text,#fff);font-size:11px;font-weight:700;line-height:20px;text-align:center;pointer-events:none}',
    '.sgf-f.is-signed .sgf-n{background:#30D158;color:#04210D}',
    '.sgf-name{position:absolute;left:50%;top:calc(100% + 4px);transform:translateX(-50%);max-width:220px;padding:2px 8px;border-radius:6px;background:var(--sgp-bar-bg,rgba(19,20,21,.86));color:var(--sgp-text,#E7E8EB);font-size:12px;font-weight:600;line-height:18px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;pointer-events:none}',
    '.sgf-h{position:absolute;right:-8px;bottom:-8px;width:16px;height:16px;box-sizing:border-box;border:2px solid var(--sgp-accent,#0A84FF);border-radius:3px;background:#fff;cursor:nwse-resize;pointer-events:auto;touch-action:none}',
    '.sgf-f:not(.is-sel) .sgf-h,.sgf-f.is-signed .sgf-h,.sgf-f.is-locked .sgf-h{display:none}',
    '.sgf-guide{position:absolute;display:none;pointer-events:none;background:var(--sgp-guide,#FF2D9B)}',
    '.sgf-guide.sgf-v{top:0;bottom:0;width:1px}',
    '.sgf-guide.sgf-g{left:0;right:0;height:1px}',
    '.sgf .sgf-bar{z-index:5}',
    '.sgf.is-compact .sgf-bar{padding:3px;gap:2px;border-radius:8px}',
    '.sgf.is-compact .sgp-mt-btn{height:26px;min-width:26px;padding:0 5px;gap:5px;font-size:12px;border-radius:4px}',
    '.sgf.is-compact .sgp-mt-btn.has-label{padding:0 8px 0 6px}',
    '.sgf.is-compact .sgp-mt-btn svg{width:16px;height:16px}',
    '.sgf.is-compact .sgp-mt-sep{height:16px;margin:0 2px}',
    '.sgf.is-compact .sgf-h{width:12px;height:12px;right:-6px;bottom:-6px}',
    '.sgf-menu{position:absolute;z-index:6;display:grid;gap:2px;min-width:210px;padding:5px;box-sizing:border-box;border-radius:10px;background:var(--sgp-bar-bg,rgba(19,20,21,.96));-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px);box-shadow:0 18px 40px -16px rgba(0,0,0,.85),inset 0 0 0 1px var(--sgp-edge2,rgba(255,255,255,.15));pointer-events:auto}',
    '.sgf-menu[hidden]{display:none}',
    '.sgf-menu button{-webkit-appearance:none;appearance:none;height:38px;margin:0;padding:0 12px;border:0;border-radius:6px;background:transparent;color:var(--sgp-text,#DBDCDF);font-family:inherit;font-size:14px;font-weight:600;text-align:left;white-space:nowrap;cursor:pointer}',
    '.sgf.is-compact .sgf-menu button{height:28px;font-size:12px}',
    '.sgf-menu button:hover,.sgf-menu button:focus-visible{background:var(--sgp-hover,#2A2A2B);color:var(--sgp-text,#E7E8EB);outline:none}',
    '.sgf-menu button[disabled]{opacity:.4;cursor:default;background:transparent}',
    '.sgf-menu .sgf-sep{height:1px;margin:3px 4px;background:rgba(255,255,255,.12)}',
    '@media (max-width:900px){.sgp-mt-btn.has-label .sgp-lbl,.sgf .sgp-mt-btn.has-label>span{display:none}.sgp-mt-btn.has-label{padding:0 9px}}',
    '@media (max-width:760px){.sgp .sgp-btn .sgp-txt-opt{display:none}.sgp .sgp-btn{padding:0 16px}.sgp .sgp-btn.sgp-primary{min-width:0;flex:1}.sgp-gap{display:none}.sgp-hint{display:none}}',
    '@media (max-width:520px){.sgp-count{display:none}.sgp-who{max-width:100%}.sgp-mt{gap:1px;padding:3px}.sgp-mt-btn{height:38px;min-width:36px;padding:0 6px}.sgp-mt-sep{margin:0 1px}.sgp-pop{width:calc(100% - 16px)}.sgp-ink-b .sgp-sw{width:30px;height:30px}}',
    '@media (max-width:410px){.sgp-mt{flex-wrap:wrap;justify-content:center;row-gap:3px;width:calc(100% - 16px)}.sgp-mt-sep[data-sep="edit"]{flex:0 0 100%;width:auto;height:0;margin:0;background:none}}',   // sign-polish-2026-11-30 (F)
    '@media (max-height:520px){.sgp .sgp-btn{min-height:46px}.sgp-top{padding-top:8px}.sgp-who{padding:4px 12px 4px 4px}.sgp-num{height:32px;min-width:32px}}',
    '@media (prefers-reduced-motion:reduce){.sgp,.sgp *{transition:none!important;animation:none!important}.sgp-ring path{stroke-dashoffset:0}}'
  ].join('\n');

  var ICON = {
    undo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg>',
    redo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/></svg>',
    clear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/></svg>',
    cancel: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>',
    tick: '<svg class="sgp-check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>',
    next: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
    caret: '<svg class="sgp-caret" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>',
    pen: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19l7-7 3 3-7 7-3-3z"/><path d="M18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5z"/><path d="M2 2l7.586 7.586"/><circle cx="11" cy="11" r="2"/></svg>',
    grip: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/></svg>',
    back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/></svg>',
    zoomOut: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m20 20-4.6-4.6M7.5 10.5h6"/></svg>',
    zoomIn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m20 20-4.6-4.6M7.5 10.5h6M10.5 7.5v6"/></svg>'
  };

  function injectStyle() {
    if (document.getElementById('sgp-style')) return;
    var s = document.createElement('style');
    s.id = 'sgp-style';
    s.textContent = CSS;
    (document.head || document.documentElement).appendChild(s);
  }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function noop() {}
  function reduceMotion() { try { return !!(global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { return false; } }
  function same(a, b) { return !!(a && b) && a.page === b.page && Math.abs(a.cx - b.cx) < 1e-6 && Math.abs(a.cy - b.cy) < 1e-6 && Math.abs(a.h - b.h) < 1e-6; }

  // Inks: SHOWAVE's six (SS.INKS), any #RRGGBB, and the custom ones chosen on this screen (newest first, shared by
  // its pads, so the next signatory sees them under Recent).
  var RECENT = [];
  function presetOf(c) { return (SS.INKS || []).filter(function (i) { return i.color.toUpperCase() === String(c || '').toUpperCase(); })[0] || null; }
  function inkLabel(c) { var p = presetOf(c); return p ? p.label : String(c || '').toUpperCase(); }
  function normHex(s) {
    s = String(s || '').trim().replace(/^#?/, '#');
    if (/^#[0-9a-f]{3}$/i.test(s)) s = '#' + s[1] + s[1] + s[2] + s[2] + s[3] + s[3];
    return /^#[0-9a-f]{6}$/i.test(s) ? s.toUpperCase() : null;
  }
  function hsvToHex(h, s, v) {
    var f = function (n) { var k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
    return ('#' + [f(5), f(3), f(1)].map(function (x) { return ('0' + Math.round(x * 255).toString(16)).slice(-2); }).join('')).toUpperCase();
  }
  function hexToHsv(hex) {
    hex = normHex(hex) || '#000000';
    var n = parseInt(hex.slice(1), 16), r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
    var mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn, h = 0;
    if (d) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return { h: (h * 60 + 360) % 360, s: mx ? d / mx : 0, v: mx };
  }
  // One ink as a swatch button (the Inspector's square swatch), with its name under it in the Ink panel.
  function swatchButton(color, named) {
    var b = el('button', 'sgp-ink-b sgp-ink'), sw = el('span', 'sgp-sw'), i = el('i');
    b.type = 'button';
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', 'false');
    b.setAttribute('aria-label', inkLabel(color));
    b.title = presetOf(color) ? inkLabel(color) + ' · ' + color : color;
    b.dataset.color = color;
    i.style.background = color;
    sw.appendChild(i);
    b.appendChild(sw);
    if (named) b.appendChild(el('span', '', inkLabel(color)));
    return b;
  }

  /* The event's design: colours from the project. The accent is the first title card's glow (SHOWAVE's gold when there
     is none), lifted when it is too dark or too pale to read on charcoal; the panels are a charcoal of the same hue
     (neutral for a grey glow); names are set in the project's caption font. */
  var GLOW = '#D9A441';
  // Bold letters in a corporate face (sign-event-look-2026-11-18; the user, 2026-11-18: "bold letters and corporate
  // fonts"): headings and names are set in SHOWAVE's own bold face, which ships with the app (no download;
  // SignPad.faces registers it), heavy for headings and bold for names. A caption font the project chose on purpose
  // (any but the plain default) is used instead, bold: an event set in a serif keeps its serif.
  var BRAND = '"SHOWAVE Brand", "Segoe UI Variable Display", "Segoe UI", system-ui, -apple-system, Arial, sans-serif';
  function hexToRgb(hex) { var n = parseInt((normHex(hex) || '#000000').slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  function rgba(hex, a) { var c = hexToRgb(hex); return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a + ')'; }
  function hexToHsl(hex) {
    var c = hexToRgb(hex), r = c[0] / 255, g = c[1] / 255, b = c[2] / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    var l = (mx + mn) / 2, d = mx - mn, h = 0, s = 0;
    if (d) {
      s = d / (1 - Math.abs(2 * l - 1));
      h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
      h = (h * 60 + 360) % 360;
    }
    return { h: h, s: Math.min(1, s), l: l };
  }
  function hslHex(h, s, l) {
    var a = s * Math.min(l, 1 - l), f = function (n) { var k = (n + h / 30) % 12; return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
    return ('#' + [f(0), f(8), f(4)].map(function (x) { return ('0' + Math.round(U.clamp(x, 0, 1) * 255).toString(16)).slice(-2); }).join('')).toUpperCase();
  }
  function palette(state) {
    var card = (state && state.scenes || []).filter(function (s) { return s && s.type === 'title' && s.card && s.card.colors && normHex(s.card.colors.glow); })[0];
    var glow = card ? normHex(card.card.colors.glow) : GLOW, c = hexToHsl(glow), h = c.h, k = c.s < 0.08 ? 0 : 1;
    var acc = c.l < 0.42 || c.l > 0.8 ? hslHex(h, Math.max(c.s, 0.5), c.l < 0.42 ? 0.56 : 0.72) : glow, al = hexToHsl(acc).l;
    var font = state ? C.captionFont(state) : null, panel = hslHex(h, 0.21 * k, 0.075);
    var own = !!(font && state.settings && state.settings.captionFont && state.settings.captionFont !== 'sans'), bold = own && font.snap ? font.snap(700) : 700;
    return {
      '--sgp-bg': hslHex(h, 0.12 * k, 0.05), '--sgp-bg2': hslHex(h, 0.18 * k, 0.086), '--sgp-panel': panel, '--sgp-panel2': hslHex(h, 0.2 * k, 0.098),
      '--sgp-hover': hslHex(h, 0.18 * k, 0.14), '--sgp-edge': hslHex(h, 0.21 * k, 0.188), '--sgp-edge2': rgba(acc, 0.28),
      '--sgp-bar-bg': rgba(panel, 0.95), '--sgp-glass': rgba(panel, 0.8),
      '--sgp-text': hslHex(h, 0.41 * k, 0.93), '--sgp-text2': hslHex(h, 0.17 * k, 0.69), '--sgp-text3': hslHex(h, 0.11 * k, 0.47),
      '--sgp-accent': acc, '--sgp-accent-hi': hslHex(hexToHsl(acc).h, Math.max(hexToHsl(acc).s, 0.4), Math.min(0.82, al + 0.07)),
      '--sgp-accent-soft': rgba(acc, 0.16), '--sgp-accent-glow': rgba(acc, 0.25), '--sgp-accent-shadow': rgba(acc, 0.4),
      '--sgp-tint': rgba(acc, 0.1), '--sgp-tint2': rgba(acc, 0.06),
      '--sgp-accent-text': U.luminance(acc) > 0.55 ? hslHex(h, 0.33 * k, 0.065) : '#FFFFFF', '--sgp-guide': acc,
      '--sgp-accent-deep': hslHex(hexToHsl(acc).h, Math.max(hexToHsl(acc).s, 0.4), Math.max(0.2, al - 0.18)),
      '--sgp-name-font': own ? font.family : BRAND,
      '--sgp-display': own ? font.family : BRAND,
      '--sgp-name-weight': String(bold),
      '--sgp-display-weight': String(own ? bold : 800)
    };
  }

  // Pens shape each point's width as it is captured (pts[i][2], a fraction of the box height), so every screen, the
  // programme and the export draw the signature as written. Fountain keeps the capture's own (pressure and speed).
  var W0 = 0.03;
  var PENS = [
    { id: 'ballpoint', label: 'Ballpoint', sample: 1.3, w: function (w) { return W0 * 0.6 * (1 + 0.2 * (w / W0 - 0.85)); } },
    { id: 'fountain', label: 'Fountain', sample: 2.1, w: function (w) { return w; } },
    { id: 'marker', label: 'Marker', sample: 3.6, w: function (w) { return W0 * 1.3 * (1 + 0.1 * (w / W0 - 0.85)); } },
    { id: 'brush', label: 'Brush', sample: 3, w: function (w) { return W0 * Math.max(0.22, 1.12 * Math.pow(w / W0, 2.3)); } }
  ];
  var SIZES = [{ id: 'fine', label: 'Fine', k: 0.7, dot: 6 }, { id: 'medium', label: 'Medium', k: 1, dot: 10 }, { id: 'bold', label: 'Bold', k: 1.45, dot: 14 }];
  function penOf(id) { return PENS.filter(function (p) { return p.id === id; })[0] || PENS[1]; }
  function sizeOf(id) { return SIZES.filter(function (s) { return s.id === id; })[0] || SIZES[1]; }
  function penWidth(pen, size, w) { return Math.round(Math.max(0.004, penOf(pen).w(w) * sizeOf(size).k) * 10000) / 10000; }
  function penSample(w) { return '<svg class="sgp-sample" viewBox="0 0 46 18" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12c3-8 6-8 7-2s3 6 6-1 5-5 7 1 4 4 8-1 6-4 12-2" stroke-width="' + w + '"/></svg>'; }
  function sizeDots(cur) { return SIZES.map(function (s) { return '<i' + (s.id === cur ? ' class="on"' : '') + ' style="width:' + s.dot + 'px;height:' + s.dot + 'px"></i>'; }).join(''); }

  /* The signing area: the signature box and the printed name and title under it. How far the caption reaches below the
     box, in page heights (the line style's hangs under the line at 86 % of the box, the floating one under the box). */
  /* sign-polish-2026-11-30 (F): the spread of the page's light and dark under a rectangle (page fractions) of a
     C.pageLuma map: 0 on a plain colour, more where words and pictures are. A rectangle partly off the page counts the
     off part as busy, so the loupe stays on the page. */
  function lumaVar(L, x, y, w, h) {
    var x0 = Math.floor(x * L.w), y0 = Math.floor(y * L.h), x1 = Math.ceil((x + w) * L.w), y1 = Math.ceil((y + h) * L.h);
    var cx0 = Math.max(0, x0), cy0 = Math.max(0, y0), cx1 = Math.min(L.w, x1), cy1 = Math.min(L.h, y1);
    if (cx1 <= cx0 || cy1 <= cy0) return Infinity;
    var n = 0, s = 0, s2 = 0;
    for (var j = cy0; j < cy1; j += 2) for (var i = cx0; i < cx1; i += 2) { var v = L.y[j * L.w + i]; s += v; s2 += v * v; n++; }
    if (!n) return Infinity;
    var off = 1 - ((cx1 - cx0) * (cy1 - cy0)) / Math.max(1, (x1 - x0) * (y1 - y0));
    return s2 / n - (s / n) * (s / n) + off * 0.05;
  }
  function capBelow(st, s, m) {
    var look = M.pageLook(st, m.page), cap = M.caption(s);
    if (!cap || look.captions === 'none') return 0;
    var D = M.pageDoc(st, m.page) || st.doc, u = Math.min(D.w, D.h) / D.h, titles = look.captions === 'titles' && !!cap.title;   // its page's own size (sign-page-sizes)
    if (look.fieldStyle === 'line') return Math.max(0, u * (titles ? 0.056 : 0.036) - 0.14 * m.h);
    return u * (titles ? 0.068 : 0.042);
  }
  // A signatory's area in page fractions (x in page widths, y in page heights).
  function areaFrac(st, s, m, aspect) {
    var w = m.h * (aspect || m.aspect) / M.docAspect(st, m.page || null);
    return { x: m.cx - w / 2, y: m.cy - m.h / 2, w: w, h: m.h + capBelow(st, s, m) };
  }

  function SignPad(opts) {
    opts = opts || {};
    var store = opts.store;
    if (!store || !store.state) throw new Error('The signing pad needs a connected project.');
    if (!store.state.signers[opts.signerId]) throw new Error('This signatory is not in the project.');
    this.opts = opts;
    this.store = store;
    this.signerId = opts.signerId;
    this.mount = opts.mount || document.body;
    this.review = !!opts.review;
    var session = store.state.session;
    this.device = opts.device || (session && session.signerId === opts.signerId && session.device) || 'studio';
    this.onClose = opts.onClose || noop;
    this.chain = Promise.resolve();
    this.pending = {};          // stroke id -> stroke committed locally, waiting for the service's echo
    this.capture = null;
    this.pointerId = null;
    this.penSeen = false;
    this.liveBuffer = [];
    this.created = Date.now();
    this.sessionSeen = this.mine();
    this.closed = false;
    this.hist = [];             // this pad's ink changes, newest last ({t: 'add', id} | {t: 'clear', strokes}), for Undo
    this.fut = [];              // changes undone here, for Redo
    // Ink, pen and place: what the operator allows, and where this signing stands (a place already chosen and the pen
    // survive a reload and "Sign again" on the guest screen).
    var me = store.state.signers[opts.signerId], opt = M.inkOptions(store.state), own = this.sessionSeen ? session : null;
    var pen = own && own.pen || {};
    this.inkSel = null;              // the ink chosen on this pad (null: the session's, else the project's)
    this.pen = penOf(pen.type).id;
    this.size = sizeOf(pen.size).id;
    this.tipDone = {};
    this.tipShown = {};
    this.optArea = opt.area;
    // "anywhere" (the operator's choice) and "Sign somewhere else" (guest screen: session.area) open on the whole page,
    // to place the signing area first.
    var asked = !!(own && own.area === 'anywhere');
    this.overview = opt.area !== 'field' && (opt.area === 'anywhere' || asked) && !me.homeMarker && !(own && own.strokes && own.strokes.length);
    this.pendingMarker = null;
    this.nudgeM = null;
    this.mv = null;                  // the signing area while it is dragged
    this.zoom = 1;                   // Larger / Smaller on the bar (the view only; the signature keeps its size)
    this.wetAt = {};                 // stroke id -> when it was written: fresh ink shines for a moment
    // The designed scene this signatory signs on (sign-live-scene-2026-11-28).
    this.sceneSrc = opts.scene !== undefined ? opts.scene : (SS.signScene || null);
    this.scene = null; this.sceneSig = ''; this.sceneWait = false; this.sceneStamp = null; this.sceneTimer = 0; this.sceneOk = 0; this.sceneFailed = null;
    this.findScene();
    injectStyle();
    this.build();
    this.bind();
    this.syncBar();
    this.layoutKey = this.geometryKey();
    this.layout();
    if (opt.area === 'field' && me.homeMarker && this.sessionSeen) this.goHome();
    if (opts.intro && !this.usesProgrammeSurface() && !this.overview && !reduceMotion()) this.intro();
    var self = this;
    if (this.sceneSrc) this.sceneTimer = setInterval(function () { self.sceneTick(); }, 250);
    requestAnimationFrame(function () { if (!self.closed) self.root.classList.add('sgp-in'); });
    // A pad opened before its session arrives waits briefly, then gives up rather than hanging.
    this.startTimer = setTimeout(function () {
      if (!self.closed && !self.sessionSeen) { self.notify('The signing session did not start. Please try again.', 'error'); self.close('closed'); }
    }, 12000);
  }
  SignPad.palette = palette;
  // The look's bold face, registered once in this document from the app's own files, for pages and canvases alike.
  // -> a promise: true once the face can be drawn with, false when it could not be loaded (Windows' own bold face
  // is used then). The face's own line metrics set a label high in a button (measured: capitals 0.09 em above the
  // middle); the two overrides put it where Windows' face sits. They move nothing drawn on a canvas.
  var facesReady = null;
  SignPad.faces = function () {
    if (!facesReady) {
      try {
        var face = new FontFace('SHOWAVE Brand', 'url("' + new URL('assets/fonts/league-spartan-latin.woff2', SCRIPT_BASE).href + '") format("woff2")',
          { weight: '100 900', style: 'normal', display: 'swap', ascentOverride: '80%', descentOverride: '22%', lineGapOverride: '0%' });
        document.fonts.add(face);
        facesReady = face.load().then(function () { return true; }, function () { return false; });
      } catch (e) { facesReady = Promise.resolve(false); }
    }
    return facesReady;
  };
  SignPad.applyPalette = function (node, state) {
    SignPad.faces();
    var p = palette(state);
    for (var k in p) node.style.setProperty(k, p[k]);
    return p;
  };

  SignPad.prototype.signer = function () { return this.store.state && this.store.state.signers[this.signerId]; };
  SignPad.prototype.mine = function () {
    var s = this.store.state && this.store.state.session;
    return !!(s && s.signerId === this.signerId);
  };
  // Precondition sent with every ink change: the session still belongs to this signatory.
  SignPad.prototype.guard = function () { return [{ path: ['session', 'signerId'], eq: this.signerId }]; };
  // The signatory may move their area unless the operator keeps them in their field.
  // Never on a designed scene: there the place is the signatory's piece, which the operator places in the Studio.
  SignPad.prototype.movable = function () { return M.inkOptions(this.store.state).area !== 'field' && !this.onScene(); };
  SignPad.prototype.onScene = function () { return !!(this.scene || this.sceneWait); };

  SignPad.prototype.notify = function (msg, kind) {
    if (this.opts.notify) { try { this.opts.notify(msg, kind || 'info'); return; } catch (e) { /* fall back to the pad's own toast */ } }
    var t = this.toastEl;
    if (!t) return;
    t.textContent = msg;
    t.classList.toggle('sgp-error', kind === 'error');
    t.classList.add('sgp-on');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(function () { t.classList.remove('sgp-on'); }, kind === 'error' ? 6000 : 3200);
  };

  SignPad.prototype.ask = function (title, body, ok, cancel) {
    if (this.opts.confirm) return Promise.resolve(this.opts.confirm(title, body, ok, cancel));
    var root = this.root;
    return new Promise(function (resolve) {
      var m = el('div', 'sgp-modal');
      var d = el('div', 'sgp-dialog sgp-glass');
      d.setAttribute('role', 'alertdialog');
      d.setAttribute('aria-modal', 'true');
      d.appendChild(el('h2', '', title));
      d.appendChild(el('p', '', body));
      var row = el('div', 'sgp-row');
      var no = el('button', 'sgp-btn', cancel || 'Cancel'), yes = el('button', 'sgp-btn sgp-primary', ok || 'OK');
      no.type = yes.type = 'button';
      row.appendChild(no); row.appendChild(yes); d.appendChild(row); m.appendChild(d);
      function done(v) { m.remove(); resolve(v); }
      no.addEventListener('click', function () { done(false); });
      yes.addEventListener('click', function () { done(true); });
      m.addEventListener('pointerdown', function (e) { if (e.target === m) done(false); });
      root.appendChild(m);
      no.focus();
    });
  };

  /* sign-polish-2026-11-30 (B): "Signatory k of n" counts the people who sign this signatory's page, as the guest
     screen's card does (it said 1 of 3 while the pad said 1 of 5); the number badge stays their number in the project. */
  function padCount(state, s) {
    var pg = s && s.marker && M.page(state, s.marker.page) ? s.marker.page : null, list = pg && M.signersFor ? M.signersFor(state, pg) : M.list(state), i = -1;
    for (var j = 0; j < list.length; j++) if (list[j] && list[j].id === s.id) { i = j; break; }
    return i >= 0 ? { k: i + 1, n: list.length } : { k: M.number(state, s.id), n: state.order.length };
  }

  SignPad.prototype.build = function () {
    var state = this.store.state, s = this.signer();
    var n = M.number(state, s.id), total = state.order.length, pk = padCount(state, s);
    var root = this.root = el('div', 'sgp' + (this.mount === document.body ? '' : ' sgp-embedded'));
    root.addEventListener('scroll', function () { if (root.scrollLeft || root.scrollTop) { root.scrollLeft = 0; root.scrollTop = 0; } }, { passive: true });   // sign-polish-2026-11-30 (F)
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', 'Signature pad for ' + M.displayName(state, s));
    root.tabIndex = -1;
    var pal = SignPad.applyPalette(root, state);
    this.paletteKey = JSON.stringify(pal);
    this.accent = pal['--sgp-accent'];
    root.innerHTML =
      '<div class="sgp-stage"><canvas class="sgp-bg" data-preserve-typography></canvas><canvas class="sgp-ink" data-preserve-typography></canvas>' +
        '<div class="sgp-ov" hidden></div>' +
        '<div class="sgp-frame"><span class="sgp-pill sgp-label">Sign here</span>' +
          '<button type="button" class="sgp-pill sgp-grip" aria-label="Move your signing area: drag it, or use the arrow keys" title="Drag to move your signing area">' + ICON.grip + '<span>Drag to move</span></button></div>' +
        '<div class="sgp-tag" hidden></div></div>' +
      '<div class="sgp-top">' +
        '<div class="sgp-who sgp-glass"><span class="sgp-num"></span><span class="sgp-id"><b class="sgp-name"></b><small class="sgp-title"></small></span></div>' +
        '<div class="sgp-hint sgp-glass"></div>' +
        '<div class="sgp-count sgp-glass"></div>' +
      '</div>' +
      '<div class="sgp-bar sgp-glass">' +
        '<button type="button" class="sgp-btn" data-act="home" hidden>' + ICON.back + '<span class="sgp-txt-opt">Back to my place</span></button>' +
        '<span class="sgp-gap"></span>' +
        '<button type="button" class="sgp-btn sgp-quiet" data-act="cancel">' + ICON.cancel + '<span class="sgp-txt-opt">Cancel</span></button>' +
        '<button type="button" class="sgp-btn sgp-primary" data-act="here" hidden>' + ICON.check + '<span>Sign here</span></button>' +
        '<button type="button" class="sgp-btn sgp-primary" data-act="confirm">' +
          (this.review ? '<span>Done</span>' + ICON.next : ICON.check + '<span>Confirm signature</span>') + '</button>' +
      '</div>' +
      '<div class="sgp-mt" role="toolbar" aria-label="Pen and ink">' +
        '<button type="button" class="sgp-mt-btn has-label" data-mt="ink" aria-haspopup="dialog" aria-expanded="false"><span class="sgp-sw"><i></i></span><span class="sgp-lbl"></span>' + ICON.caret + '</button>' +
        '<button type="button" class="sgp-mt-btn has-label" data-mt="pen" aria-haspopup="menu" aria-expanded="false">' + ICON.pen + '<span class="sgp-lbl"></span>' + ICON.caret + '</button>' +
        '<button type="button" class="sgp-mt-btn has-label" data-mt="size" aria-haspopup="menu" aria-expanded="false"><span class="sgp-size" aria-hidden="true"></span><span class="sgp-lbl"></span>' + ICON.caret + '</button>' +
        '<span class="sgp-mt-sep" data-sep="edit"></span>' +
        '<button type="button" class="sgp-mt-btn" data-act="undo" aria-label="Undo" title="Undo (Ctrl+Z)" disabled>' + ICON.undo + '</button>' +
        '<button type="button" class="sgp-mt-btn" data-act="redo" aria-label="Redo" title="Redo (Ctrl+Y)" disabled>' + ICON.redo + '</button>' +
        '<button type="button" class="sgp-mt-btn" data-act="clear" aria-label="Clear the signature" title="Clear" disabled>' + ICON.clear + '</button>' +
        '<span class="sgp-mt-sep" data-sep="zoom"></span>' +
        '<button type="button" class="sgp-mt-btn" data-act="zoomOut" aria-label="Smaller" title="Smaller on the screen">' + ICON.zoomOut + '</button>' +
        '<button type="button" class="sgp-mt-btn" data-act="zoomIn" aria-label="Larger" title="Larger on the screen">' + ICON.zoomIn + '</button>' +
      '</div>' +
      '<div class="sgp-pop" role="dialog" aria-label="Ink" hidden>' +
        '<div class="sgp-pop-title">Ink</div>' +
        '<div class="sgp-inks" role="radiogroup" aria-label="Ink"></div>' +
        '<div class="sgp-pop-title sgp-sub">Any colour</div>' +
        '<div class="sgp-sv" role="slider" tabindex="0" aria-label="Shade"><i class="sgp-knob"></i></div>' +
        '<div class="sgp-hue" role="slider" tabindex="0" aria-label="Colour" aria-valuemin="0" aria-valuemax="360"><i class="sgp-knob"></i></div>' +
        '<div class="sgp-pop-row"><span class="sgp-sw sgp-any"><i></i></span>' +
          '<input class="sgp-hex" maxlength="7" spellcheck="false" autocomplete="off" aria-label="Ink colour code, for example #A3122A">' +
          '<div class="sgp-recent" role="radiogroup" aria-label="Recent inks"></div></div>' +
      '</div>' +
      '<div class="sgp-menu" role="menu" hidden></div>' +
      '<div class="sgp-toast sgp-glass" role="status" aria-live="polite"></div>' +
      '<div class="sgp-done" aria-live="assertive"><div class="sgp-ring"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5 10 17.5 19.5 7"/></svg></div><div>Signature confirmed</div></div>';
    root.querySelector('.sgp-num').textContent = String(n);
    root.querySelector('.sgp-name').textContent = M.displayName(state, s);
    root.querySelector('.sgp-title').textContent = [s.title, s.org].filter(function (x) { return x && String(x).trim(); }).join(', ');
    var count = root.querySelector('.sgp-count');
    count.innerHTML = 'Signatory <b></b> of <b></b>';
    count.querySelectorAll('b')[0].textContent = String(pk.k);
    count.querySelectorAll('b')[1].textContent = String(pk.n);
    this.stage = root.querySelector('.sgp-stage');
    this.bg = root.querySelector('.sgp-bg');
    this.ink = root.querySelector('.sgp-ink');
    this.frame = root.querySelector('.sgp-frame');
    this.grip = root.querySelector('.sgp-grip');
    this.ov = root.querySelector('.sgp-ov');
    this.tag = root.querySelector('.sgp-tag');
    this.hint = root.querySelector('.sgp-hint');
    this.toastEl = root.querySelector('.sgp-toast');
    this.mt = root.querySelector('.sgp-mt');
    this.pop = root.querySelector('.sgp-pop');
    this.menu = root.querySelector('.sgp-menu');
    this.gv = el('i', 'sgp-guide sgp-v');
    this.gg = el('i', 'sgp-guide sgp-g');
    this.btn = {};
    var self = this;
    Array.prototype.forEach.call(root.querySelectorAll('[data-act]'), function (b) { self.btn[b.dataset.act] = b; });
    var inks = this.pop.querySelector('.sgp-inks');
    (SS.INKS || []).forEach(function (i) { inks.appendChild(swatchButton(i.color, true)); });
    this.mount.appendChild(root);
    try { root.focus({ preventScroll: true }); } catch (e) { /* focus is a nicety */ }
  };

  SignPad.prototype.bind = function () {
    var self = this;
    var act = function (e) {
      var b = e.target.closest('button[data-act]');
      if (!b || b.disabled || self.closing) return;
      self[b.dataset.act]();
    };
    this.root.querySelector('.sgp-bar').addEventListener('click', act);
    this.mt.addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b || self.closing) return;
      if (b.dataset.act) act(e);
      else if (b.dataset.mt === 'ink') self.toggleInk();
      else if (b.dataset.mt) self.openMenu(b.dataset.mt);
    });
    this.menu.addEventListener('click', function (e) {
      var b = e.target.closest('button[data-val]');
      if (!b) return;
      if (b.dataset.kind === 'pen') self.setPen(b.dataset.val); else self.setSize(b.dataset.val);
      self.closeMenu(true);
    });
    this.menu.addEventListener('keydown', function (e) {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      e.preventDefault();
      var items = Array.prototype.slice.call(self.menu.querySelectorAll('button')), i = items.indexOf(document.activeElement);
      var next = items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length];
      if (next) next.focus();
    });
    this.bindInk();
    // A tap anywhere else closes the Ink panel or a menu (and keeps that tap: it may start the signature).
    this.root.addEventListener('pointerdown', function (e) {
      var t = e.target, mb = self.menuBtn();
      if (!self.pop.hidden && !self.pop.contains(t) && !self.inkBtn().contains(t)) self.closeInk();
      if (!self.menu.hidden && !self.menu.contains(t) && !(mb && mb.contains(t))) self.closeMenu();
    }, true);
    var st = this.stage;
    st.addEventListener('pointerdown', function (e) { self.down(e); });
    st.addEventListener('pointermove', function (e) { self.move(e); });
    st.addEventListener('pointerup', function (e) { self.up(e); });
    st.addEventListener('pointercancel', function (e) { self.up(e, true); });
    st.addEventListener('lostpointercapture', function (e) { if (e.pointerId === self.pointerId) self.up(e, true); });
    // The grip: drag the area, tap it for the whole page; Enter or Space and the arrow keys from the keyboard.
    this.grip.addEventListener('pointerdown', function (e) { self.startMove(e, self.grip); });
    this.grip.addEventListener('click', function (e) { if (e.detail === 0) self.setOverview(!self.overview); });
    this.grip.addEventListener('keydown', function (e) { self.nudgeKey(e); });
    this.root.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    this.root.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        if (!self.pop.hidden) { e.preventDefault(); self.closeInk(); self.inkBtn().focus(); return; }
        if (!self.menu.hidden) { e.preventDefault(); self.closeMenu(true); return; }
        if (self.mv) { e.preventDefault(); self.endMove(true); return; }
        if (self.overview) { e.preventDefault(); self.setOverview(false); return; }
      }
      if (e.target && e.target.tagName === 'INPUT') return;
      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        var k = String(e.key).toLowerCase();
        if (k === 'z' && !e.shiftKey) { e.preventDefault(); if (!self.closing) self.undo(); }
        else if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); if (!self.closing) self.redo(); }
      }
    });
    this.onResize = function () { self.layout(); };
    window.addEventListener('resize', this.onResize);
    if (global.ResizeObserver && this.mount !== document.body) {
      this.ro = new ResizeObserver(function () { self.layout(); });
      this.ro.observe(this.mount);
    }
    this.onState = function () { self.sync(); };
    this.onLive = function () { self.scheduleInk(); };
    this.store.on('state', this.onState).on('live', this.onLive);
  };

  // The signing area's place: while it is dragged, where the finger has it; a place just chosen until the record has
  // it; else the signatory's field.
  SignPad.prototype.marker = function () {
    var s = this.signer();
    return (this.mv && this.mv.moved && this.mv.m) || this.nudgeM || this.pendingMarker || (s && s.marker) || null;
  };
  SignPad.prototype.geometryKey = function () {
    var state = this.store.state, m = this.marker(), s = this.signer();
    if (!m || !s) return '';
    return [this.opts.programmeSurface && state.settings.scene, this.sceneSig, this.overview ? 'page' : 'field', m.page, m.cx, m.cy, m.h, m.aspect, M.docAspect(state, m.page || null), capBelow(state, s, m)].join('|');
  };
  // Everything the page picture depends on (not the in-progress ink, nor the signatory's own area).
  SignPad.prototype.pageKey = function () {
    var state = this.store.state, s = this.signer(), st = state.settings, self = this, page = this.marker().page;
    var others = M.onPage(state, page).filter(function (x) { return x.id !== self.signerId; }).map(function (x) {
      return [x.id, x.name, x.title, x.org, x.placeholder ? 1 : 0, x.marker.cx, x.marker.cy, x.marker.h, x.marker.aspect, x.ink || '', x.signature ? (x.signature.signedAt || 1) : 0].join(',');
    });
    return [JSON.stringify(M.page(state, page)), JSON.stringify(state.event), st.darkness, st.ink, st.ownInk, st.captions, st.captionFont, st.fieldStyle,
      s.name, s.title, s.org, s.placeholder ? 1 : 0, s.ink || '', M.signedCount(state), state.order.length, others.join(';')].join('|');
  };

  // Signing: the area centred in the free space between the header and the controls, as large as comfortably fits.
  // Placing (overview): the whole page, as large as fits.
  SignPad.prototype.layout = function () {
    if (this.closed) return;
    var s = this.signer(), state = this.store.state;
    if (!s || !s.marker) return;
    var r = this.root.getBoundingClientRect();
    var W = Math.max(1, r.width), H = Math.max(1, r.height), m = this.marker();
    var top = this.root.querySelector('.sgp-who').getBoundingClientRect();
    var bar = this.root.querySelector('.sgp-bar').getBoundingClientRect();
    this.topEdge = Math.max(0, top.bottom - r.top);
    this.floorEdge = Math.min(H, bar.top - r.top);
    var y0 = this.topEdge + 46, y1 = this.floorEdge - 26;
    if (y1 - y0 < H * 0.3) { y0 = H * 0.15; y1 = H * 0.85; }
    var SH = y1 - y0, aspect = M.docAspect(state, m && m.page || null), page;   // the signer's page in its own shape (sign-page-sizes)
    const templatePage = this.isTemplatePage();
    this.root.classList.toggle('sgp-template-page', templatePage);
    this.loupe = null;
    if (this.overview) {
      var fh = Math.max(10, Math.min(SH, (W - 56) / aspect)), fw = fh * aspect;
      page = { x: (W - fw) / 2, y: (y0 + y1) / 2 - fh / 2, w: fw, h: fh };
    } else if (!this.scene && !this.sceneWait) {
      // sign-polish-2026-11-30 (F): one rule for every pad (this PC, the guest screen, a tablet): the page whole, and the
      // signing area a loupe on it: the page around the signatory's place, enlarged so the pen has room, over that place
      // or just above or below it where the page is plainer. The ink lands in the place itself, as before; Larger and
      // Smaller change the loupe, never the page. Before, the guest screen showed the page whole with an area about
      // 170 x 90 px, and this PC zoomed the page until its words were cut off. A designed scene keeps its own view.
      var lcap = capBelow(state, s, m), lfit = Math.max(10, Math.min((W - 32) / aspect, SH));
      var whole = { x: (W - lfit * aspect) / 2, y: y0 + (SH - lfit) / 2, w: lfit * aspect, h: lfit };
      var lph = Math.min(0.62 * W / (m.h * m.aspect), 0.4 * SH / (m.h + lcap), 760 / (m.h * m.aspect), 250 / m.h);
      // as large as the screen allows with its margins (a phone with Larger pressed), never less than the page's own size
      var lmost = Math.min(0.94 * W / (m.h * m.aspect + 0.0001), 0.86 * SH / (m.h + lcap), (W - 52) / (m.h * m.aspect + 0.0001), (W - 32) / (m.h * (m.aspect + 0.14) + 0.0001));
      this.zoomMax = lph * this.zoom >= lmost;
      var lfloor = lph * this.zoom <= whole.h + 0.5;
      lph = Math.max(10, Math.min(Math.max(lph * this.zoom, whole.h), lmost));
      var lpw = lph * aspect, spot = this.loupeSpot(state, m, whole, lph, lcap, W, y0, y1);
      page = { x: spot.x - m.cx * lpw, y: spot.y - m.cy * lph, w: lpw, h: lph };
      this.loupe = { whole: whole, over: spot.over, floor: lfloor };
    } else {
      var cap = capBelow(state, s, m);
      // Comfortable, not huge: the page around the area stays readable. Larger / Smaller scale that, up to the screen.
      var ph = Math.min(0.8 * W / (m.h * m.aspect), 0.62 * SH / (m.h + cap), 980 / (m.h * m.aspect), 390 / m.h);
      var fit = Math.min(0.94 * W / (m.h * m.aspect + 0.0001), 0.96 * SH / (m.h + cap));
      this.zoomMax = ph * this.zoom >= fit;
      ph = Math.max(Math.min(ph * this.zoom, fit), 10);
      var pw = ph * aspect;
      page = { x: W / 2 - m.cx * pw, y: (y0 + y1) / 2 - (m.cy + cap / 2) * ph, w: pw, h: ph };
    }
    this.sceneRect = null;
    this.zoomMin = this.zoomTop = 0;
    if (this.loupe && this.loupe.floor) this.zoomMin = this.zoom;   // sign-polish-2026-11-30 (F): the loupe is the page's own size
    // A designed scene (sign-live-scene-2026-11-28). The signing area opens near the size the page view gave it (three
    // quarters of it), up to filling the free space; Smaller goes down to the whole scene. The scene is laid so the
    // signatory's area lands on their piece's place in it and stays on the screen; the page rect follows it.
    const sc = this.scene, fitH = Math.max(1, Math.min(SH, (W - 32) * 9 / 16)), fitW = fitH * 16 / 9;
    if (sc && sc.field) {
      const f = sc.field, fcx = f.x + f.w / 2, fcy = f.y + f.h / 2, bh1 = Math.max(1, f.h * fitH), bw1 = Math.max(1, f.w * fitW);
      const cap = capBelow(state, s, m), comfy = m.h * Math.min(0.8 * W / (m.h * m.aspect), 0.62 * SH / (m.h + cap), 980 / (m.h * m.aspect), 390 / m.h);
      const most = Math.max(1, Math.min(0.94 * W / bw1, 0.96 * SH / bh1)), base = U.clamp(0.75 * comfy / bh1, 1, most);
      this.zoomMin = Math.min(0.7, 1 / base); this.zoomTop = Math.max(1, most / base);
      const k = U.clamp(base * this.zoom, 1, most), h = fitH * k, w = h * 16 / 9;
      const scene = {x:(W - fitW) / 2 + fcx * fitW - fcx * w, y:(y0 + y1 - fitH) / 2 + fcy * fitH - fcy * h, w, h};
      const bx = scene.x + f.x * w, by = scene.y + f.y * h, bw = f.w * w, bh = f.h * h;
      scene.x += bx < 16 ? 16 - bx : bx + bw > W - 16 ? Math.max(16 - bx, W - 16 - bx - bw) : 0;
      scene.y += by < y0 ? y0 - by : by + bh > y1 ? Math.max(y0 - by, y1 - by - bh) : 0;
      this.sceneRect = scene;
      const ph = f.h * h / m.h, pw = ph * aspect;
      page = {x:scene.x + fcx * w - m.cx * pw, y:scene.y + fcy * h - m.cy * ph, w:pw, h:ph};
      this.zoomMax = k >= most - 1e-6;
    } else if (sc) this.sceneRect = {x:(W - fitW) / 2, y:(y0 + y1 - fitH) / 2, w:fitW, h:fitH};
    this.root.dataset.scene = sc ? sc.id : '';
    this.root.dataset.scenePlace = sc ? (sc.field ? 'piece' : 'whole') : this.sceneWait ? 'waiting' : '';
    // sign-polish-2026-11-30 (F): the loupe, for the look and for tests: over the place, or near it (the place outlined)
    this.root.classList.toggle('sgp-loupe', !!this.loupe);
    this.root.dataset.loupe = this.loupe ? (this.loupe.over ? 'over' : 'near') : '';
    this.root.dataset.wholeRect = this.loupe ? [this.loupe.whole.x, this.loupe.whole.y, this.loupe.whole.w, this.loupe.whole.h].map(Math.round).join(',') : '';
    this.root.dataset.sceneRect = this.sceneRect ? [this.sceneRect.x, this.sceneRect.y, this.sceneRect.w, this.sceneRect.h].map(Math.round).join(',') : '';
    this.view = { W: W, H: H, page: page };
    this.box = C.boxRect(m, page);
    var dpr = Math.min(global.devicePixelRatio || 1, 2), maxPx = 9e6;
    if (W * H * dpr * dpr > maxPx) dpr = Math.sqrt(maxPx / (W * H));
    this.dpr = dpr;
    [this.bg, this.ink].forEach(function (c) {
      c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
      c.style.width = W + 'px'; c.style.height = H + 'px';
    });
    this.placeFrame();
    // The hint steps aside when the header has no room for it.
    var hr = this.hint.getBoundingClientRect(), cr = this.root.querySelector('.sgp-count').getBoundingClientRect();
    this.hint.classList.toggle('is-tight', hr.left < top.right + 12 || (cr.width > 0 && hr.right > cr.left - 12));
    this.bgKey = '';
    this.drawBg();
    if (this.overview) this.buildOverview(); else this.clearOverview();
    this.placeBar();
  };
  // The frame around the area: the box with its caption, a little margin, the grip on its top edge.
  SignPad.prototype.areaRect = function (m, page) {
    var st = this.store.state, s = this.signer(), b = C.boxRect(m, page), below = this.scene && this.scene.field ? 0 : capBelow(st, s, m) * page.h;
    var px = Math.max(10, b.h * 0.07), py = Math.max(8, b.h * 0.06);
    return { x: b.x - px, y: b.y - py, w: b.w + 2 * px, h: b.h + below + 2 * py, box: b };
  };
  SignPad.prototype.placeFrame = function () {
    var a = this.areaPx = this.areaRect(this.marker(), this.view.page), f = this.frame.style;
    f.left = a.x + 'px'; f.top = a.y + 'px'; f.width = a.w + 'px'; f.height = a.h + 'px';
    this.frame.classList.toggle('sgp-below', a.y - 24 < this.topEdge);
  };

  /* sign-polish-2026-11-30 (F): where the loupe sits on the whole page (its box centre, px): over the signatory's own
     place, or just above or below it when the page there is clearly plainer (less of the page's words and pictures under
     the loupe); always on the screen, with room above for the grip and exactly the pen and ink bar's room under it (a
     loupe low on the page moves up by that much, no more, so the bar sits under it). */
  SignPad.prototype.loupeSpot = function (st, m, whole, ph, cap, W, y0, y1) {
    var bh = m.h * ph, bw = bh * m.aspect, padX = Math.max(10, bh * 0.07), padY = Math.max(8, bh * 0.06), capH = cap * ph;
    var fw = bw + 2 * padX, fh = bh + capH + 2 * padY, fx = whole.x + m.cx * whole.w, fy = whole.y + m.cy * whole.h, own = m.h * whole.h;
    var barH = (this.mt && this.mt.offsetHeight) || this.barSeen || 50;
    this.loupeBarH = barH;
    var lo = y0 + 26 + padY + bh / 2, hi = (this.floorEdge || y1 + 26) - 8 - 12 - barH - (bh / 2 + capH + padY);
    var fitY = function (y) { return hi < lo ? (lo + hi) / 2 : U.clamp(y, lo, hi); };
    var x = U.clamp(fx, 16 + fw / 2, Math.max(16 + fw / 2, W - 16 - fw / 2));
    var ys = [fitY(fy), fitY(fy - own / 2 - 12 - padY - capH - bh / 2), fitY(fy + own / 2 + 12 + padY + bh / 2)];
    var L = null; try { L = C.pageLuma ? C.pageLuma(st, m.page) : null; } catch (e) { L = null; }
    this.lumaKey = L && L.key || '';                      // the page's pictures it saw (drawBg chooses again once they are in)
    var pick = 0;
    if (L && L.y) {
      var v = ys.map(function (y) { return lumaVar(L, (x - fw / 2 - whole.x) / whole.w, (y - bh / 2 - padY - whole.y) / whole.h, fw / whole.w, fh / whole.h); });
      var alt = v[1] <= v[2] ? 1 : 2;
      if (isFinite(v[alt]) && v[alt] < v[0] * 0.6 - 0.0004) pick = alt;
    }
    return { x: x, y: ys[pick], over: pick === 0 && Math.abs(ys[0] - fy) < 1 && Math.abs(x - fx) < 1 };
  };
  /* The loupe on the whole page: the frame filled with the page around the signatory's place at the loupe's scale (the
     same page, drawn larger and clipped to it), lifted by a shadow. Where it is not over that place, the place itself is
     outlined on the page, so the signatory sees where the signature lands. */
  SignPad.prototype.drawLoupe = function (ctx, st, pageId, p, assets, bgc) {
    var a = this.areaPx, lp = this.loupe;
    if (!a || !lp) return;
    var shape = function () { ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(a.x, a.y, a.w, a.h, 6); else ctx.rect(a.x, a.y, a.w, a.h); };
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,.55)'; ctx.shadowBlur = 28; ctx.shadowOffsetY = 10;
    ctx.fillStyle = bgc; shape(); ctx.fill();
    ctx.restore();
    ctx.save(); shape(); ctx.clip();
    ctx.fillStyle = bgc; ctx.fillRect(a.x, a.y, a.w, a.h);
    C.renderSigned(ctx, st, pageId, p, assets, { skip: this.signerId });
    ctx.restore();
    var b = C.boxRect(this.marker(), lp.whole);
    if (!lp.over && (b.x > a.x + a.w || b.x + b.w < a.x || b.y > a.y + a.h || b.y + b.h < a.y)) {   // only when the loupe is clear of it
      ctx.save(); ctx.setLineDash([5, 4]); ctx.lineWidth = 1.5; ctx.strokeStyle = this.accent || '#D9A441';
      ctx.strokeRect(b.x, b.y, b.w, b.h); ctx.restore();
    }
  };

  SignPad.prototype.isTemplatePage = function () {
    if (!this.opts.programmeSurface || this.scene) return false;
    const scene = M.liveScene(this.store.state);
    return scene?.type === 'signing' && scene.page === this.marker()?.page;
  };

  // The signing view shows a designed scene, or waits a moment to know whether there is one (sign-live-scene-2026-11-28).
  SignPad.prototype.usesProgrammeSurface = function () { return this.onScene(); };

  /* The designed scene this signatory signs on (sign-live-scene-2026-11-28), asked of the scene source at every change
     of the record and four times a second: the Studio changes without telling the record (a picture, words, a piece
     moved), saved or not. undefined from the source = not known yet: the pad waits up to two seconds on an empty stage
     rather than show the page. A scene whose picture does not come within three seconds gives way to the page.
     findScene(true) only answers what would be shown (its signature) and changes nothing. */
  SignPad.prototype.findScene = function (peek) {
    var got = null, src = this.sceneSrc;
    if (src && this.signer()) { try { got = src.find(this.signerId, this.store.state); } catch (e) { got = null; } }
    var wait = got === undefined && Date.now() - this.created < 2000;
    if (!got || !got.id || got.id === this.sceneFailed) got = null;
    else if (got.field && !(got.field.w > 0 && got.field.h > 0)) got = null;
    var f = got && got.field;
    var sig = got ? [got.id, f ? [f.x, f.y, f.w, f.h].map(function (n) { return (+n).toFixed(4); }).join(',') : 'whole', got.name, JSON.stringify(got.ink || null)].join('|')
      : wait ? 'wait' : '';
    if (peek) return sig;
    if (got && (!this.scene || this.scene.id !== got.id)) this.sceneOk = Date.now();
    this.scene = got; this.sceneWait = wait; this.sceneSig = sig;
    if (got && this.overview && !this.mv) this.overview = false;
    return got;
  };
  SignPad.prototype.sceneTick = function () {
    if (this.closed || this.closing || document.hidden) return;
    if (this.findScene(true) !== this.sceneSig) {
      // Another scene, or the piece moved: the area follows it, its ink with it. Never under a moving pen or a dragged
      // area: at the next tick after.
      if (this.capture || this.mv) return;
      this.findScene();
      this.syncBar();
      this.layoutKey = this.geometryKey();
      this.layout();
      return;
    }
    if (!this.scene || !this.sceneRect || this.mv || this.capture) return;       // not while the pen writes
    var stamp = this.sceneSrc && this.sceneSrc.stamp ? this.sceneSrc.stamp(this.scene.id) : null;
    if (stamp != null && stamp === this.sceneStamp && this.sceneDrawn) { this.sceneOk = Date.now(); return; }   // the guest screen's copy has not changed
    this.drawScene();
  };
  // The scene in its place on the stage, as its source paints it now; a quiet card until the picture comes.
  SignPad.prototype.drawScene = function () {
    var ctx = this.bg.getContext('2d'), r = this.sceneRect, sc = this.scene, ok = false;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.bg.width, this.bg.height);
    if (!sc || !r) { this.stage.dataset.scene = this.sceneWait ? 'waiting' : ''; return; }
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,.55)'; ctx.shadowBlur = Math.min(60, r.h * 0.05); ctx.shadowOffsetY = Math.min(18, r.h * 0.012);
    ctx.fillStyle = '#000'; ctx.fillRect(r.x, r.y, r.w, r.h);
    ctx.restore();
    ctx.save();
    ctx.beginPath(); ctx.rect(r.x, r.y, r.w, r.h); ctx.clip();
    try { ok = this.sceneSrc.draw(ctx, r, sc.id, this.dpr, this.signerId) === true; } catch (e) { ok = false; }
    ctx.restore();
    this.sceneStamp = this.sceneSrc && this.sceneSrc.stamp ? this.sceneSrc.stamp(sc.id) : null;
    this.sceneDrawn = ok;
    if (ok) this.sceneOk = Date.now();
    else {
      ctx.save();
      ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = '600 ' + Math.round(Math.max(13, Math.min(22, r.h * 0.035))) + 'px ' + BRAND;
      ctx.fillText('Preparing ' + sc.name + '…', r.x + r.w / 2, r.y + r.h / 2);
      ctx.restore();
      if (Date.now() - this.sceneOk > 3000) this.sceneFailed = sc.id;      // the next tick shows the page
    }
    this.stage.dataset.scene = ok ? 'shown' : 'waiting';    // for whoever looks into the page, and the tests
  };

  SignPad.prototype.drawBg = function () {
    var self = this, s = this.signer();
    if (!s) return;
    if (this.usesProgrammeSurface()) {
      // The designed scene as its source paints it now (sign-live-scene-2026-11-28). Never the signer's page under it,
      // including a page fetch started before.
      this.bgToken = null;
      this.bgKey = 'scene';
      this.drawScene();
      this.drawInk();
      return;
    }
    this.stage.dataset.scene = '';
    var key = this.pageKey();
    if (key === this.bgKey) { this.drawInk(); return; }
    this.bgKey = key;
    var pageId = this.marker().page, token = this.bgToken = {};
    SS.pageAssets(this.store, pageId).then(function (assets) {
      if (token !== self.bgToken || self.closed) return;
      var st = self.store.state;
      if (!st || !st.signers[self.signerId]) return;
      if (self.loupe && C.pageLuma) {   // sign-polish-2026-11-30 (F)
        var lk = self.lumaKey; try { lk = C.pageLuma(st, pageId).key; } catch (e) { /* the place stays */ }
        if (lk !== self.lumaKey) { self.lumaKey = lk; self.layout(); return; }
      }
      var ctx = self.bg.getContext('2d'), p = self.view.page;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, self.bg.width, self.bg.height);
      ctx.setTransform(self.dpr, 0, 0, self.dpr, 0, 0);
      // The page sits on the stage like a sheet under a soft light. sign-polish-2026-11-30 (F): with the loupe the page is
      // drawn whole and the loupe on it.
      var lp = self.loupe, sheet = lp ? lp.whole : p, bgc = (M.page(st, pageId) || {}).bg || '#FFFFFF';
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,.55)'; ctx.shadowBlur = Math.min(60, C.unit(sheet) * 0.05); ctx.shadowOffsetY = Math.min(18, C.unit(sheet) * 0.012);
      ctx.fillStyle = bgc;
      ctx.fillRect(sheet.x, sheet.y, sheet.w, sheet.h);
      ctx.restore();
      C.renderSigned(ctx, st, pageId, sheet, assets, { skip: self.signerId });
      if (lp) self.drawLoupe(ctx, st, pageId, p, assets, bgc);
      self.drawInk();
    });
  };

  SignPad.prototype.strokes = function () {
    var session = this.store.state.session;
    var list = session && session.signerId === this.signerId ? (session.strokes || []).slice() : [];
    var have = {};
    list.forEach(function (s) { have[s.id] = true; });
    for (var id in this.pending) { if (have[id]) delete this.pending[id]; else list.push(this.pending[id]); }
    // While "Signature confirmed" shows, keep the saved autograph on the page instead of an empty field.
    if (!list.length && this.closing) { var me = this.signer(); if (me && me.signature) list = (me.signature.strokes || []).slice(); }
    return list;
  };
  SignPad.prototype.sessionStrokes = function () {
    var s = this.store.state.session;
    return s && s.signerId === this.signerId ? (s.strokes || []) : [];
  };

  SignPad.prototype.scheduleInk = function () {
    var self = this;
    if (this.inkRaf) return;
    this.inkRaf = requestAnimationFrame(function () { self.inkRaf = 0; self.drawInk(); });
  };

  // The ink layer: the signatory's own area (line, name and title, lifted while dragged; a gold start mark until the
  // first stroke) and the ink, on top of the page. Fresh ink has a wet shine that dries in about a second.
  SignPad.prototype.drawInk = function () {
    if (this.closed || !this.box) return;
    var ctx = this.ink.getContext('2d'), ink = this.shownInk(), st = this.store.state, me = this.signer(), self = this;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.ink.width, this.ink.height);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    var list = this.strokes(), mineCount = list.length;
    var live = this.store.liveStrokes || {};
    // Ink sent from this window (local) is this pad's own: it is drawn from the pending strokes and the capture instead.
    for (var sid in live) if (live[sid].signerId === this.signerId && live[sid].pts.length && !live[sid].local) list.push({ pts: live[sid].pts });
    if (this.capture && this.capture.pts.length) list.push({ pts: this.capture.pts });
    if (st && me) {
      var m = this.marker(), pg = M.page(st, m.page), bgc = pg && pg.bg || '#FFFFFF', dark = U.luminance(bgc) < 0.4, a = this.areaPx;
      if (this.mv && this.mv.moved && a && !this.usesProgrammeSurface()) {
        ctx.save();
        ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = 26; ctx.shadowOffsetY = 12;
        ctx.globalAlpha = 0.94;
        ctx.fillStyle = bgc;
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(a.x, a.y, a.w, a.h, 5); else ctx.rect(a.x, a.y, a.w, a.h);
        ctx.fill();
        ctx.restore();
      }
      // The field line and caption in the field's own line colour at this place (sign fields with automatic ink).
      var look = M.pageLook(st, m.page), own = Object.assign({}, me, { marker: m }), color = C.fieldInk(st, own).line;
      // On a designed scene the piece itself shows the line, the name and the title (sign-live-scene-2026-11-28).
      if (this.scene && this.scene.field) { /* the scene's own */ }
      else if (look.fieldStyle === 'line') C.drawFieldLine(ctx, st, own, this.box, this.view.page, { lineColor: color });
      else if (look.captions !== 'none' && M.caption(me)) C.drawCaption(ctx, M.caption(me), this.box, this.view.page, { ink: color, titles: look.captions === 'titles', alpha: 0.55, font: C.captionFont(st) });
      if (!list.length && !this.overview && !this.closing) this.drawStartMark(ctx, look);
    }
    SS.ink.draw(ctx, list, this.box, { color: ink });
    // The shine: a fine light line along the ink just written, fading as it dries.
    var now = performance.now(), wet = [];
    list.forEach(function (k) {
      var t = k.id && self.wetAt[k.id];
      if (t && now - t < 1100) wet.push({ pts: k.pts, a: 1 - (now - t) / 1100 });
      else if (t) delete self.wetAt[k.id];
    });
    if (this.capture && this.capture.pts.length) wet.push({ pts: this.capture.pts, a: 1 });
    var b = this.box;
    wet.forEach(function (w) {
      var thin = w.pts.map(function (p) { return [p[0], p[1], p[2] * 0.3]; });
      SS.ink.draw(ctx, [{ pts: thin }], { x: b.x - 0.8, y: b.y - 1, w: b.w, h: b.h }, { color: 'rgba(255,255,255,' + (0.42 * w.a).toFixed(3) + ')', shadow: false });
    });
    if (wet.length && !this.capture) this.scheduleInk();
    this.root.classList.toggle('sgp-has-ink', list.length > 0);
    var top = this.hist[this.hist.length - 1];
    this.btn.undo.disabled = this.closing || !(mineCount || (top && top.t === 'clear'));
    this.btn.redo.disabled = this.closing || !this.fut.length;
    this.btn.clear.disabled = this.closing || mineCount === 0;
    this.btn.zoomOut.disabled = this.zoom <= (this.zoomMin || 0.7) + 1e-6;
    this.btn.zoomIn.disabled = this.zoom >= (this.zoomTop || 1.75) - 1e-6 || !!this.zoomMax;
  };
  // "×" where a signature starts, as on a paper document: at the start of the line (or of a faint baseline when the
  // field has no line), in the accent, until the first stroke.
  SignPad.prototype.drawStartMark = function (ctx, look) {
    var b = this.box, accent = this.accent || '#D9A441', size = Math.max(14, Math.min(40, b.h * 0.15));
    // On a designed scene the piece draws the line (at 0.86 of the place, openlive-signing-source.js pieceField): no dashed one.
    var line = look.fieldStyle === 'line' || !!(this.scene && this.scene.field), y = b.y + b.h * (line ? 0.86 : 0.8), x = b.x + b.w * (line ? 0.04 : 0.08);
    ctx.save();
    if (!line) {
      ctx.strokeStyle = accent; ctx.globalAlpha = 0.5; ctx.lineWidth = 1; ctx.setLineDash([6, 6]);
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(b.x + b.w * 0.92, y); ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.globalAlpha = 0.95; ctx.fillStyle = accent; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    ctx.font = '500 ' + Math.round(size) + 'px ' + BRAND;
    ctx.fillText('×', x + size * 0.1, y - size * 0.22);
    ctx.restore();
  };
  // Larger / Smaller: the view of the area, never the signature's size on the document.
  SignPad.prototype.zoomBy = function (f) {
    var z = U.clamp(Math.round(this.zoom * f * 100) / 100, this.zoomMin || 0.7, this.zoomTop || 1.75);
    if (z === this.zoom || (f > 1 && this.zoomMax)) return;
    this.zoom = z;
    this.layoutKey = this.geometryKey();
    this.layout();
  };
  SignPad.prototype.zoomIn = function () { this.zoomBy(1.2); };
  SignPad.prototype.zoomOut = function () { this.zoomBy(1 / 1.2); };
  // The way in (guest screen, tablets): the whole page first, then the view glides in to the signing area like a
  // camera pushing in, and the header, the bars and the frame follow. The page is drawn once, on its own canvas, which
  // moves (no redrawing per frame); the signing view takes over as it arrives. Not with Reduce motion.
  SignPad.prototype.intro = function () {
    var self = this, st = this.store.state, m = this.marker(), v = this.view, to = this.areaPx;
    if (!st || !m || !v || !to || !this.root.animate) return;
    var aspect = M.docAspect(st, m.page || null), W = v.W, H = v.H, y0 = this.topEdge + 46, y1 = this.floorEdge - 26;
    if (y1 - y0 < H * 0.3) { y0 = H * 0.15; y1 = H * 0.85; }
    var fh = Math.max(10, Math.min(y1 - y0, (W - 56) / aspect)), fw = fh * aspect;
    var ov = this.loupe ? this.loupe.whole : { x: (W - fw) / 2, y: (y0 + y1) / 2 - fh / 2, w: fw, h: fh }, from = this.areaRect(m, ov), dpr = this.dpr, ring = null;
    var c = el('canvas', 'sgp-intro');
    c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
    c.style.width = W + 'px'; c.style.height = H + 'px';
    this.root.classList.add('is-intro');
    this.stage.parentNode.insertBefore(c, this.stage.nextSibling);
    this.introEl = c;
    var done = function () { self.root.classList.remove('is-intro'); if (c.parentNode) c.remove(); if (ring && ring.parentNode) ring.remove(); if (self.introEl === c) self.introEl = null; };
    SS.pageAssets(this.store, m.page).then(function (assets) {
      if (self.closed || self.introEl !== c) return;
      var g = c.getContext('2d'), now = self.store.state, accent = self.accent || '#D9A441';
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.save();
      g.shadowColor = 'rgba(0,0,0,.55)'; g.shadowBlur = 44; g.shadowOffsetY = 16;
      g.fillStyle = (M.page(now, m.page) || {}).bg || '#FFFFFF';
      g.fillRect(ov.x, ov.y, ov.w, ov.h);
      g.restore();
      C.renderSigned(g, now, m.page, ov, assets, {});
      g.save();
      g.strokeStyle = accent; g.lineWidth = 2; g.shadowColor = accent; g.shadowBlur = 14;
      g.strokeRect(from.x, from.y, from.w, from.h);
      g.restore();
      var k = to.w / from.w, end = 'translate(' + (to.x - from.x * k) + 'px,' + (to.y - from.y * k) + 'px) scale(' + k + ')', dur = 1250, a;
      if (self.loupe) {
        // sign-polish-2026-11-30 (F): the glow on the place opens into the loupe's frame; the loupe shows in it
        ring = el('div', 'sgp-intro-ring');
        ring.style.cssText = 'position:absolute;z-index:2;box-sizing:border-box;border:2px solid ' + accent + ';border-radius:14px;box-shadow:0 0 16px ' + accent + ';pointer-events:none';
        c.parentNode.insertBefore(ring, c.nextSibling);
        var r0 = { left: from.x + 'px', top: from.y + 'px', width: from.w + 'px', height: from.h + 'px' }, r1 = { left: to.x + 'px', top: to.y + 'px', width: to.w + 'px', height: to.h + 'px' };
        ring.animate([Object.assign({ opacity: 1 }, r0), Object.assign({ opacity: 1, offset: 0.16 }, r0), Object.assign({ opacity: 1, offset: 0.62 }, r1), Object.assign({ opacity: 0 }, r1)],
          { duration: dur, easing: 'cubic-bezier(.55,0,.25,1)', fill: 'forwards' });
        a = c.animate([{ opacity: 1 }, { opacity: 1, offset: 0.62 }, { opacity: 0 }], { duration: dur, easing: 'linear', fill: 'forwards' });
      } else a = c.animate([{ transform: 'none', opacity: 1 }, { transform: 'none', opacity: 1, offset: 0.16 }, { transform: end, opacity: 1, offset: 0.8 }, { transform: end, opacity: 0 }],
        { duration: dur, easing: 'cubic-bezier(.55,0,.25,1)', fill: 'forwards' });
      // The signing view is fully there under the moving page before that fades, so the hand-over never dips.
      self.stage.animate([{ opacity: 0 }, { opacity: 0, offset: 0.58 }, { opacity: 1, offset: 0.78 }, { opacity: 1 }], { duration: dur, easing: 'linear' });
      setTimeout(function () { if (!self.closed) self.root.classList.remove('is-intro'); }, dur * 0.72);
      a.onfinish = done;
    }).catch(done);
  };

  SignPad.prototype.toBox = function (e) {
    var r = this.stage.getBoundingClientRect();
    return { x: (e.clientX - r.left - this.box.x) / this.box.w, y: (e.clientY - r.top - this.box.y) / this.box.h };
  };

  SignPad.prototype.down = function (e) {
    if (this.closing || this.closed || !this.box || this.mv) return;
    if (e.pointerType === 'pen') this.penSeen = true;
    if (this.penSeen && e.pointerType === 'touch') return;     // palm rejection
    if (this.pointerId != null) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    var r = this.stage.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, a = this.areaPx;
    var inArea = !!a && x >= a.x && x <= a.x + a.w && y >= a.y && y <= a.y + a.h;
    if (this.overview) {
      // The whole page: the area moves by itself, a tap elsewhere on the page puts it there.
      if (inArea) { this.startMove(e, this.stage); return; }
      e.preventDefault();
      var p = this.view.page;
      if (x >= p.x && x <= p.x + p.w && y >= p.y && y <= p.y + p.h) this.placeAt(x, y);
      return;
    }
    var q = this.toBox(e), tol = 0.04;
    if (!inArea && (q.x < -tol / 2 || q.x > 1 + tol / 2 || q.y < -tol || q.y > 1 + tol)) { this.flashFrame(); return; }
    e.preventDefault();
    try { this.stage.setPointerCapture(e.pointerId); } catch (err) { /* capture is a nicety; ink still records */ }
    this.pointerId = e.pointerId;
    this.capture = new SS.ink.Capture(this.marker().aspect, e.pointerType);
    this.quietBar(true);                // the bar steps aside while the pen writes
    this.addPoint(e);
    this.flushLive();             // the pen-down point reaches the other screens now, not with the first move
    this.drawInk();
    this.tipCheck();
  };

  SignPad.prototype.addPoint = function (e) {
    var p = this.toBox(e);
    var x = U.clamp(p.x, -0.05, 1.05), y = U.clamp(p.y, -0.1, 1.1);
    var pt = this.capture.add(x, y, e.pressure, e.timeStamp || performance.now());
    if (!pt) return;
    // The pen and size shape the width the capture gave this point (the point is the stroke's own, so it keeps it).
    if (M.inkOptions(this.store.state).signerInk) pt[2] = penWidth(this.pen, this.size, pt[2]);
    this.liveBuffer.push(pt.slice());
  };

  SignPad.prototype.move = function (e) {
    if (e.pointerId !== this.pointerId || !this.capture) return;
    e.preventDefault();
    var list = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    if (!list || !list.length) list = [e];
    for (var i = 0; i < list.length; i++) this.addPoint(list[i]);
    this.flushLive();
    this.scheduleInk();
  };

  SignPad.prototype.flushLive = function (force) {
    if (!this.capture || !this.liveBuffer.length) return;
    var self = this, now = performance.now();
    // Once per display frame (pointer events arrive per frame, 120 Hz included), at most about 140 a second. A hidden
    // page's timers run about once a second, so there every point goes out at once.
    var wait = force || !this.lastLive || document.hidden ? 0 : 7 - (now - this.lastLive);
    if (wait > 0) {
      // Points held back go out when the floor has passed, so the line never stops short while the pen rests.
      if (!this.liveTimer) this.liveTimer = setTimeout(function () { self.liveTimer = 0; self.flushLive(); }, wait);
      return;
    }
    clearTimeout(this.liveTimer);
    this.liveTimer = 0;
    this.lastLive = now;
    this.store.live({ type: 'pts', sid: this.capture.id, signerId: this.signerId, pts: this.liveBuffer.splice(0), ink: this.currentInk() });
  };

  SignPad.prototype.up = function (e, cancelled) {
    if (e.pointerId !== this.pointerId) return;
    this.pointerId = null;
    var cap = this.capture;
    if (!cap) return;
    this.quietBar(false, 1100);         // the bar comes back a moment after the pen lifts
    if (!cancelled && e.type === 'pointerup') this.addPoint(e);
    var discard = cancelled && cap.pts.length < 2;
    // Send the stroke's last points (while it is still the capture) so other screens finish it before the saved
    // stroke replaces it.
    if (!discard) this.flushLive(true);
    this.capture = null;
    clearTimeout(this.liveTimer);
    this.liveTimer = 0;
    if (discard) {
      this.liveBuffer.length = 0;
      this.store.live({ type: 'cancel', sid: cap.id, signerId: this.signerId });
      this.drawInk();
      return;
    }
    var stroke = cap.finish();
    this.liveBuffer.length = 0;
    this.pending[stroke.id] = stroke;
    this.wetAt[stroke.id] = performance.now();
    this.hist.push({ t: 'add', id: stroke.id });
    this.fut = [];
    this.drawInk();
    this.queue('Signature stroke', [OPS.push(['session', 'strokes'], stroke)], { require: this.guard() });
    this.store.live({ type: 'end', sid: stroke.id, signerId: this.signerId });
  };

  SignPad.prototype.queue = function (label, ops, opts) {
    var self = this;
    this.chain = this.chain.then(function () { return self.store.commit(label, ops, opts); }).catch(function (err) { self.error(err); });
    return this.chain;
  };

  SignPad.prototype.error = function (err) {
    if (global.console) console.error(err);
    if (this.closed) return;
    this.notify('Not saved: ' + (err && err.message || 'the signing service did not answer') + '. Please check the connection.', 'error');
  };

  SignPad.prototype.flashFrame = function () {
    var f = this.frame;
    f.classList.remove('sgp-nudge'); void f.offsetWidth; f.classList.add('sgp-nudge');
  };

  // Undo takes back this pad's last change (a stroke, or Clear); Redo puts it back. Without a history here (a reload)
  // Undo takes back the last stroke.
  SignPad.prototype.undo = function () {
    var self = this;
    if (this.capture || this.closing) return;
    this.chain = this.chain.then(function () {
      var list = self.strokes(), top = self.hist[self.hist.length - 1];
      if (top && top.t === 'clear' && !list.length) {
        self.hist.pop();
        self.fut.push(top);
        self.drawInk();
        return self.store.commit('Undo clear signature ink', [OPS.set(['session', 'strokes'], top.strokes.slice())], { require: self.guard() });
      }
      if (!list.length) return null;
      var last = list[list.length - 1];
      if (top && top.t === 'add' && top.id === last.id) self.hist.pop();
      delete self.pending[last.id];
      self.fut.push({ t: 'add', stroke: last });
      var kept = self.sessionStrokes().filter(function (s) { return s.id !== last.id; });
      self.drawInk();
      return self.store.commit('Undo signature stroke', [OPS.set(['session', 'strokes'], kept)], { require: self.guard() });
    }).catch(function (e) { self.error(e); });
  };

  SignPad.prototype.redo = function () {
    var self = this;
    if (this.capture || this.closing || !this.fut.length) return;
    var step = this.fut.pop();
    this.chain = this.chain.then(function () {
      if (step.t === 'clear') {
        self.hist.push({ t: 'clear', strokes: self.strokes() });
        self.pending = {};
        self.drawInk();
        return self.store.commit('Redo clear signature ink', [OPS.set(['session', 'strokes'], [])], { require: self.guard() });
      }
      self.hist.push({ t: 'add', id: step.stroke.id });
      self.pending[step.stroke.id] = step.stroke;
      self.drawInk();
      return self.store.commit('Redo signature stroke', [OPS.push(['session', 'strokes'], step.stroke)], { require: self.guard() });
    }).catch(function (e) { self.error(e); });
    this.drawInk();
  };

  SignPad.prototype.clear = function () {
    var self = this;
    if (this.capture || this.closing) return;
    var list = this.strokes();
    if (!list.length) return;
    this.hist.push({ t: 'clear', strokes: list });
    this.fut = [];
    this.chain = this.chain.then(function () {
      self.pending = {};
      self.drawInk();
      return self.store.commit('Clear signature ink', [OPS.set(['session', 'strokes'], [])], { require: self.guard() });
    }).catch(function (e) { self.error(e); });
  };

  SignPad.prototype.cancel = function () {
    var self = this;
    this.closePops();
    var go = function () {
      self.closing = true;
      self.chain = self.chain.then(function () {
        self.pending = {};
        return self.store.commit('Cancel signing', [OPS.set(['session'], null)], { require: self.guard() });
      }).then(function () { self.close('closed'); }, function (e) {
        self.closing = false;
        if (!self.mine()) { self.close('closed'); return; }   // someone else already ended the session
        self.error(e);
      });
    };
    if (this.strokes().length) {
      this.ask('Discard this signature?', 'The ink will be cleared and this signatory will not be counted as signed.', 'Discard', 'Keep signing')
        .then(function (ok) { if (ok && !self.closed) go(); });
    } else go();
  };

  // Ops that confirm a signatory's autograph from the session ink plus strokes not yet echoed by the service.
  // Shared by the pad, the guest screen's review step and the workspace, so all of them commit the same way.
  // When this completes every field on that page, the celebration is added for the programme output.
  // o.ink: the ink the pad shows (else the session's); the signature keeps it (signatory-ink-2026-11-14), and one
  // signed in a place of its own says so (anywhere).
  SignPad.confirmOps = function (store, signerId, extra, device, o) {
    var state = store.state, s = state && state.signers[signerId];
    if (!s) throw new Error('This signatory is no longer in the project.');
    var session = state.session;
    var strokes = ((session && session.signerId === signerId ? session.strokes : null) || []).slice();
    var have = {};
    strokes.forEach(function (x) { if (x && x.id) have[x.id] = true; });
    (extra || []).forEach(function (x) { if (x && x.id && !have[x.id]) { strokes.push(x); have[x.id] = true; } });
    if (!strokes.length) throw new Error('Please sign inside the frame first.');
    var signature = {
      strokes: strokes,
      aspect: s.marker.aspect,
      signedAt: store.now(),
      device: device || (session && session.signerId === signerId && session.device) || store.role,
      inputs: strokes.map(function (x) { return x.input; }).filter(function (v, i, a) { return v && a.indexOf(v) === i; }),
      markerAtSigning: U.clone(s.marker),
      ink: (o && M.validInk(o.ink)) || M.sessionInk(state, s)
    };
    if (s.homeMarker) signature.anywhere = true;
    var ops = [OPS.set(['signers', s.id, 'signature'], signature), OPS.set(['session'], null)];
    var after = U.clone(state);
    after.signers[s.id].signature = signature;
    after.session = null;
    if (M.allSigned(after, s.marker.page)) {
      var c = state.settings.celebration || {};
      ops.push(OPS.set(['celebration'], { id: U.uid('f'), at: store.now(), style: c.style || 'fireworks', scene: state.settings.scene || null }));
    }
    return { ops: ops, label: 'Confirm signature: ' + M.displayName(state, s) };
  };

  SignPad.prototype.confirm = function () {
    var self = this;
    if (this.capture || this.closing || this.mv) return;
    this.closePops();
    if (!this.strokes().length) { this.flashFrame(); this.notify('Please sign inside the frame first.'); return; }
    if (this.review) {
      // The guest screen reviews the ink first; the session stays open until the signatory accepts it.
      this.closing = true;
      this.chain = this.chain.then(function () {
        var list = self.strokes();
        self.close('review');
        if (self.opts.onReview) self.opts.onReview(list);
      }).catch(function (e) { self.closing = false; self.error(e); });
      return;
    }
    this.closing = true;
    this.drawInk();
    this.chain = this.chain.then(function () {
      var c = SignPad.confirmOps(self.store, self.signerId, Object.keys(self.pending).map(function (id) { return self.pending[id]; }), self.device, { ink: self.currentInk() });
      return self.store.commit(c.label, c.ops, { snapshot: true, require: self.guard() });
    }).then(function () {
      self.pending = {};
      self.confirmed = true;
      self.root.querySelector('.sgp-done').classList.add('sgp-on');
      setTimeout(function () { self.close('confirmed'); }, 1100);
    }, function (e) {
      self.closing = false;
      self.drawInk();
      self.error(e);
      if (!self.mine()) self.close('closed');
    });
  };

  // Keep up with changes from other screens: field moved, page redesigned, cancelled or confirmed elsewhere.
  SignPad.prototype.sync = function () {
    if (this.closed) return;
    var state = this.store.state, s = this.signer();
    if (!s) { this.close('closed'); return; }
    if (this.mine()) {
      if (!this.sessionSeen) { this.sessionSeen = true; clearTimeout(this.startTimer); }
    } else if (this.sessionSeen && !this.closing) {
      // Ended elsewhere: confirmed by the operator, cancelled, or handed to another device.
      this.close(s.signature ? 'confirmed' : 'closed');
      return;
    }
    if (!state) return;
    // People can be added (or the order changed) while this person signs: keep "Signatory n of N" and the number current.
    var cb = this.root.querySelectorAll('.sgp-count b'), n = String(M.number(state, s.id)), pk = padCount(state, s), kk = String(pk.k), nn = String(pk.n);
    if (cb.length === 2) { if (cb[0].textContent !== kk) cb[0].textContent = kk; if (cb[1].textContent !== nn) cb[1].textContent = nn; }
    var num = this.root.querySelector('.sgp-num');
    if (num && num.textContent !== n) num.textContent = n;
    var pk = JSON.stringify(palette(state));
    if (pk !== this.paletteKey) { this.paletteKey = pk; this.accent = SignPad.applyPalette(this.root, state)['--sgp-accent']; }
    // The place is in the record now; the operator's options may have changed.
    if (this.pendingMarker && same(this.pendingMarker, s.marker)) this.pendingMarker = null;
    var opt = M.inkOptions(state);
    if (opt.area !== this.optArea) {
      this.optArea = opt.area;
      if (opt.area === 'field') {
        if (this.mv) this.endMove(true);
        this.overview = false;
        if (s.homeMarker) this.goHome();
      }
    }
    if (!this.capture && !this.mv) this.findScene();
    if (this.mv) { this.mv.others = this.others(); this.drawBg(); this.buildOverview(); return; }
    this.syncBar();
    var key = this.geometryKey();
    if (key !== this.layoutKey) { this.layoutKey = key; this.layout(); return; }
    if (this.overview) this.buildOverview();
    this.drawBg();
  };

  SignPad.prototype.close = function (reason) {
    if (this.closed) return;
    this.closed = true;
    this.mv = null;
    this.introEl = null;
    clearTimeout(this.startTimer);
    clearInterval(this.sceneTimer);
    clearTimeout(this.toastTimer);
    clearTimeout(this.saveTimer);
    clearTimeout(this.quietTimer);
    clearTimeout(this.nudgeTimer);
    if (this.inkRaf) cancelAnimationFrame(this.inkRaf);
    window.removeEventListener('resize', this.onResize);
    if (this.ro) this.ro.disconnect();
    this.store.off('state', this.onState).off('live', this.onLive);
    clearTimeout(this.liveTimer);
    if (this.capture) this.store.live({ type: 'cancel', sid: this.capture.id, signerId: this.signerId });
    this.capture = null;
    this.root.remove();
    var why = reason || (this.confirmed ? 'confirmed' : 'closed');
    try { this.onClose(why); } catch (e) { if (global.console) console.error(e); }
  };

  /* ---------------------------------------------------------------- the floating bar: ink, pen, size, undo */
  // The ink this pad writes in: the signatory's choice when the operator allows one, else the project ink.
  SignPad.prototype.currentInk = function () {
    // Unchosen, the ink is the field's own (light on a dark part of the page, dark on a light part) at the place this
    // signatory signs in, as on the output and in exports.
    var st = this.store.state, me = this.signer(), own = me ? Object.assign({}, me, { marker: this.marker() }) : null;
    return M.inkOptions(st).signerInk ? (this.inkSel || M.sessionInk(st, own)) : M.defaultInk(st, own);
  };
  // On a designed scene the ink is drawn as the signatory's piece shows it to the audience (sign-live-scene-2026-11-28,
  // openlive-signing-source.js drawSignatory): the piece's own colour; else this ink where it reads on the piece's tone;
  // else the project ink on a dark-toned piece; else the tone's own (ivory on a light-toned piece, near black on a dark
  // one). Only the picture: the signature keeps the ink above (currentInk), which is what the page and exports show.
  SignPad.prototype.shownInk = function () {
    var c = this.currentInk(), sc = this.scene, k = sc && sc.field && sc.ink;
    if (!k) return c;
    if (k.color) return k.color;
    var reads = function (x) { return typeof x === 'string' && /^#[0-9a-f]{6}$/i.test(x) && (k.dark ? U.luminance(x) <= 0.5 : U.luminance(x) >= 0.42); };
    if (reads(c)) return c;
    var st = this.store.state, proj = st && st.settings && st.settings.ink;
    if (k.dark && reads(proj)) return proj;
    return k.dark ? '#16181D' : '#FFF8EA';
  };
  SignPad.prototype.inkBtn = function () { return this.mt.querySelector('[data-mt="ink"]'); };
  SignPad.prototype.menuBtn = function () { return this.menuKind ? this.mt.querySelector('[data-mt="' + this.menuKind + '"]') : null; };
  // The bar fades while the pen writes and comes back after a pause; an open panel keeps it. The grip goes with it.
  SignPad.prototype.quietBar = function (on, delay) {
    var mt = this.mt, root = this.root, self = this;
    clearTimeout(this.quietTimer);
    if (!mt) return;
    if (on) { root.classList.add('is-writing'); if (this.pop.hidden && this.menu.hidden) mt.classList.add('is-quiet'); return; }
    this.quietTimer = setTimeout(function () { if (!self.capture) { mt.classList.remove('is-quiet'); root.classList.remove('is-writing'); } }, delay || 0);
  };
  // What the bar, the area and the bottom bar offer: Ink, Pen and Size when the operator lets signatories choose their
  // ink; the grip when they may move the area ("Sign here" when not); Back to my place once it has moved; Sign here
  // while the whole page shows.
  SignPad.prototype.syncBar = function () {
    var mt = this.mt, st = this.store.state, s = this.signer(), opt = M.inkOptions(st), c = this.currentInk(), cu = String(c).toUpperCase();
    if (!s) return;
    var tools = opt.signerInk, movable = this.movable(), ov = !!this.overview, moving = !!(this.mv && this.mv.moved), sc = this.scene;
    ['ink', 'pen', 'size'].forEach(function (k) { mt.querySelector('[data-mt="' + k + '"]').hidden = !tools; });
    mt.querySelector('[data-sep="edit"]').hidden = !tools;
    if (!tools || ov) this.closePops();
    var ib = this.inkBtn(), P = penOf(this.pen), Z = sizeOf(this.size);
    ib.querySelector('.sgp-sw i').style.background = c;
    ib.querySelector('.sgp-lbl').textContent = presetOf(c) ? inkLabel(c) : 'Custom';
    ib.setAttribute('aria-label', 'Ink: ' + inkLabel(c));
    ib.title = 'Ink · ' + inkLabel(c);
    Array.prototype.forEach.call(this.pop.querySelectorAll('.sgp-inks .sgp-ink'), function (b) { b.setAttribute('aria-checked', String(b.dataset.color.toUpperCase() === cu)); });
    var pb = mt.querySelector('[data-mt="pen"]'), zb = mt.querySelector('[data-mt="size"]');
    pb.querySelector('.sgp-lbl').textContent = P.label;
    pb.setAttribute('aria-label', 'Pen: ' + P.label);
    pb.title = 'Pen · ' + P.label;
    zb.querySelector('.sgp-size').innerHTML = sizeDots(Z.id);
    zb.querySelector('.sgp-lbl').textContent = Z.label;
    zb.setAttribute('aria-label', 'Size: ' + Z.label);
    zb.title = 'Size · ' + Z.label;
    mt.hidden = ov;
    this.root.classList.toggle('is-ov', ov);
    this.grip.hidden = !movable;
    this.root.querySelector('.sgp-label').hidden = movable || ov || !!(sc && sc.field);
    this.hint.innerHTML = moving ? '<em>Moving your signing area</em> · your name and title move with it'
      : ov ? '<em>Drag your signing area</em> where you want to sign · or tap a spot on the page'
      : sc && sc.field ? 'Sign in your area on <em>' + U.esc(sc.name) + '</em>'
      : sc && this.device === 'studio' ? 'Not in <em>' + U.esc(sc.name) + '</em> yet · add this signatory to it in the Studio'
      : sc ? 'Sign in your area'
      : movable ? 'Sign in your area · <em>drag it anywhere</em> on the page' : 'Please sign inside the frame';
    this.btn.home.hidden = !(movable && (s.homeMarker || (this.pendingMarker && !same(this.pendingMarker, s.marker))));
    this.btn.here.hidden = !ov;
    this.btn.here.disabled = moving;
    this.btn.confirm.hidden = ov;
    this.placeBar();
  };
  // The bar floats over the area, centred above its grip; under the area when there is no room above.
  SignPad.prototype.placeBar = function () {
    var mt = this.mt, a = this.areaPx;
    if (mt.hidden || !a || !this.view || this.closed) return;
    var top = (this.topEdge || 0) + 8, floor = (this.floorEdge || this.view.H) - 8;
    var w = mt.offsetWidth, h = mt.offsetHeight, pill = 19, below = this.frame.classList.contains('sgp-below');
    var y = a.y - (below ? 0 : pill) - 14 - h;
    if (this.loupe) {
      // sign-polish-2026-11-30 (F): with the loupe the pen and ink are under the area (over it when there is no room).
      // The loupe kept room for the bar as it measured it; a taller bar (it was hidden then, or a phone's) lays out again.
      if (h > 0) this.barSeen = h;
      if (h > (this.loupeBarH || 0) + 2 && !this.barAgain) { this.barAgain = true; try { this.layout(); } finally { this.barAgain = false; } return; }
      var under = a.y + a.h + (below ? pill : 0) + 12;
      if (under + h <= floor || y < top) y = Math.min(under, Math.max(top, floor - h));
    } else if (y < top) {
      y = a.y + a.h + (below ? pill : 0) + 14;
      if (y + h > floor) y = Math.max(top, a.y + 12);
    }
    mt.style.left = Math.round(U.clamp(a.x + a.w / 2 - w / 2, 8, Math.max(8, this.view.W - w - 8))) + 'px';
    mt.style.top = Math.round(y) + 'px';
    if (!this.pop.hidden) this.placePop(this.pop, this.inkBtn());
    var mb = this.menuBtn();
    if (!this.menu.hidden && mb) this.placePop(this.menu, mb);
  };
  // A panel opens over the bar (under it when there is no room), lined up with its button.
  SignPad.prototype.placePop = function (node, anchor) {
    var r = this.root.getBoundingClientRect(), a = anchor.getBoundingClientRect(), m = this.mt.getBoundingClientRect();
    // sign-polish-2026-11-30 (F): never off the screen: over the bar, else under it, else as low as it fits, scrolling
    // inside when it is taller than the room (the colour panel ran off the bottom over the signature and Confirm).
    var top = (this.topEdge || 0) + 8, room = r.height - 8;
    node.style.maxHeight = Math.max(140, room - top) + 'px'; node.style.overflowY = 'auto';
    var w = node.offsetWidth, h = node.offsetHeight;
    var y = m.top - r.top - 8 - h;
    if (y < top) y = m.bottom - r.top + 8;
    if (y + h > room) y = Math.max(top, room - h);
    node.style.left = Math.round(U.clamp(a.left - r.left, 8, Math.max(8, r.width - w - 8))) + 'px';
    node.style.top = Math.round(y) + 'px';
  };
  SignPad.prototype.closePops = function () { this.closeInk(); this.closeMenu(); };
  SignPad.prototype.toggleInk = function () { if (this.pop.hidden) this.openInk(); else this.closeInk(); };
  SignPad.prototype.openInk = function () {
    if (this.closing || this.capture) return;
    this.closeMenu();
    this.hsv = hexToHsv(this.currentInk());
    var rec = this.pop.querySelector('.sgp-recent');
    rec.replaceChildren.apply(rec, RECENT.slice(0, 4).map(function (c) { return swatchButton(c, false); }));
    this.pop.hidden = false;
    this.inkBtn().setAttribute('aria-expanded', 'true');
    this.placePop(this.pop, this.inkBtn());
    this.syncAny();
    var on = this.pop.querySelector('.sgp-inks [aria-checked="true"]') || this.pop.querySelector('.sgp-sv');
    try { on.focus({ preventScroll: true }); } catch (e) { /* focus is a nicety */ }
  };
  SignPad.prototype.closeInk = function () {
    if (!this.pop || this.pop.hidden) return;
    this.pop.hidden = true;
    this.inkBtn().setAttribute('aria-expanded', 'false');
    this.saveInk();
  };
  SignPad.prototype.openAny = SignPad.prototype.openInk;
  SignPad.prototype.closeAny = SignPad.prototype.closeInk;
  SignPad.prototype.syncAny = function () {
    var p = this.pop, c = this.currentInk(), cu = String(c).toUpperCase(), hsv = this.hsv || hexToHsv(c);
    p.querySelector('.sgp-pop-row .sgp-sw i').style.background = c;
    var hx = p.querySelector('.sgp-hex');
    if (document.activeElement !== hx) { hx.value = normHex(c) || c; hx.classList.remove('sgp-bad'); }
    Array.prototype.forEach.call(p.querySelectorAll('.sgp-ink'), function (b) { b.setAttribute('aria-checked', String(b.dataset.color.toUpperCase() === cu)); });
    var sv = p.querySelector('.sgp-sv'), hue = p.querySelector('.sgp-hue'), k = sv.firstChild, hk = hue.firstChild;
    sv.style.background = 'linear-gradient(to top,#000,rgba(0,0,0,0)),linear-gradient(to right,#fff,hsl(' + Math.round(hsv.h) + ',100%,50%))';
    k.style.left = (hsv.s * 100) + '%'; k.style.top = ((1 - hsv.v) * 100) + '%'; k.style.background = c;
    hk.style.left = (hsv.h / 360 * 100) + '%'; hk.style.background = 'hsl(' + Math.round(hsv.h) + ',100%,50%)';
    hue.setAttribute('aria-valuenow', String(Math.round(hsv.h)));
    sv.setAttribute('aria-valuetext', inkLabel(c));
  };
  SignPad.prototype.bindInk = function () {
    var self = this, p = this.pop, hx = p.querySelector('.sgp-hex'), sv = p.querySelector('.sgp-sv'), hue = p.querySelector('.sgp-hue');
    // One of the six (or a recent ink) is chosen with a tap, and the panel closes.
    p.addEventListener('click', function (e) {
      var b = e.target.closest('.sgp-ink');
      if (!b) return;
      self.hsv = hexToHsv(b.dataset.color);
      self.setInk(b.dataset.color, false);
      self.closeInk();
      self.inkBtn().focus();
    });
    hx.addEventListener('input', function () {
      var v = normHex(hx.value);
      hx.classList.toggle('sgp-bad', !v && hx.value.replace('#', '').length >= 3);
      if (v) { self.hsv = hexToHsv(v); self.setInk(v, false); self.saveSoon(); }
    });
    hx.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); self.closeInk(); self.inkBtn().focus(); } });
    hx.addEventListener('change', function () { self.saveInk(); });
    function drag(area, onPos) {
      area.addEventListener('pointerdown', function (e) {
        e.preventDefault();
        try { area.setPointerCapture(e.pointerId); } catch (err) { /* the drag still follows inside */ }
        var move = function (ev) { var r = area.getBoundingClientRect(); onPos(U.clamp((ev.clientX - r.left) / r.width, 0, 1), U.clamp((ev.clientY - r.top) / r.height, 0, 1)); };
        var up = function () { area.removeEventListener('pointermove', move); area.removeEventListener('pointerup', up); area.removeEventListener('pointercancel', up); self.saveInk(); };
        move(e);
        area.addEventListener('pointermove', move); area.addEventListener('pointerup', up); area.addEventListener('pointercancel', up);
      });
    }
    drag(sv, function (x, y) { var h = self.hsv; h.s = x; h.v = 1 - y; self.setInk(hsvToHex(h.h, h.s, h.v), false); });
    drag(hue, function (x) { var h = self.hsv; h.h = x * 360; if (h.s < 0.15) h.s = 0.85; if (h.v < 0.15) h.v = 0.85; self.setInk(hsvToHex(h.h, h.s, h.v), false); });
    sv.addEventListener('keydown', function (e) {
      var k = { ArrowLeft: [-0.03, 0], ArrowRight: [0.03, 0], ArrowUp: [0, 0.03], ArrowDown: [0, -0.03] }[e.key];
      if (!k) return;
      e.preventDefault();
      var h = self.hsv; h.s = U.clamp(h.s + k[0], 0, 1); h.v = U.clamp(h.v + k[1], 0, 1);
      self.setInk(hsvToHex(h.h, h.s, h.v), false); self.saveSoon();
    });
    hue.addEventListener('keydown', function (e) {
      var k = { ArrowLeft: -6, ArrowRight: 6 }[e.key];
      if (!k) return;
      e.preventDefault();
      var h = self.hsv; h.h = (h.h + k + 360) % 360;
      self.setInk(hsvToHex(h.h, h.s, h.v), false); self.saveSoon();
    });
  };
  SignPad.prototype.setInk = function (c, save) {
    if (!c || this.closing) return;
    this.inkSel = c;
    if (!this.pop.hidden) this.syncAny();
    this.syncBar();
    this.drawInk();
    if (save) this.saveInk();
  };
  SignPad.prototype.saveSoon = function () { var self = this; clearTimeout(this.saveTimer); this.saveTimer = setTimeout(function () { self.saveInk(); }, 500); };
  // The choice goes into the signing session, so every screen draws this signing in it; a custom ink goes into Recent.
  SignPad.prototype.saveInk = function () {
    clearTimeout(this.saveTimer);
    var c = this.inkSel, st = this.store.state, s = st && st.session;
    if (!c || this.closing || this.closed || !M.inkOptions(st).signerInk) return;
    if (!presetOf(c)) RECENT = [c].concat(RECENT.filter(function (x) { return x !== c; })).slice(0, 6);
    if ((s && s.signerId === this.signerId && s.ink === c) || this.savedInk === c) return;
    this.savedInk = c;
    this.queue('Choose ink: ' + inkLabel(c), [OPS.set(['session', 'ink'], c)], { require: this.guard() });
  };
  // Pen and Size: a small menu each.
  SignPad.prototype.openMenu = function (kind) {
    if (this.closing || this.capture) return;
    if (!this.menu.hidden && this.menuKind === kind) { this.closeMenu(true); return; }
    this.closeInk();
    this.closeMenu();
    var cur = kind === 'pen' ? this.pen : this.size, menu = this.menu;
    var items = (kind === 'pen' ? PENS : SIZES).map(function (it) {
      var b = el('button');
      b.type = 'button';
      b.setAttribute('role', 'menuitemradio');
      b.setAttribute('aria-checked', String(it.id === cur));
      b.dataset.kind = kind;
      b.dataset.val = it.id;
      b.innerHTML = kind === 'pen' ? penSample(it.sample) : '<span class="sgp-size" aria-hidden="true"><i class="on" style="width:' + it.dot + 'px;height:' + it.dot + 'px"></i></span>';
      b.appendChild(el('span', '', it.label));
      b.insertAdjacentHTML('beforeend', ICON.tick);
      return b;
    });
    menu.replaceChildren.apply(menu, items);
    menu.setAttribute('aria-label', kind === 'pen' ? 'Pen' : 'Size');
    menu.hidden = false;
    this.menuKind = kind;
    var btn = this.menuBtn();
    btn.setAttribute('aria-expanded', 'true');
    this.placePop(menu, btn);
    var on = menu.querySelector('[aria-checked="true"]');
    try { on.focus({ preventScroll: true }); } catch (e) { /* focus is a nicety */ }
  };
  SignPad.prototype.closeMenu = function (refocus) {
    if (!this.menu || this.menu.hidden) return;
    var b = this.menuBtn();
    this.menu.hidden = true;
    this.menu.replaceChildren();
    this.menuKind = null;
    if (b) b.setAttribute('aria-expanded', 'false');
    if (refocus && b) try { b.focus({ preventScroll: true }); } catch (e) { /* focus is a nicety */ }
  };
  SignPad.prototype.setPen = function (id) { this.pen = penOf(id).id; this.syncBar(); this.savePen(); };
  SignPad.prototype.setSize = function (id) { this.size = sizeOf(id).id; this.syncBar(); this.savePen(); };
  // Kept in the signing session, so the pen survives a reload of the pad.
  SignPad.prototype.savePen = function () {
    var st = this.store.state, s = st && st.session, v = { type: this.pen, size: this.size };
    if (this.closing || this.closed || !M.inkOptions(st).signerInk) return;
    if (s && s.signerId === this.signerId && s.pen && s.pen.type === v.type && s.pen.size === v.size) return;
    this.queue('Choose pen: ' + penOf(v.type).label + ', ' + sizeOf(v.size).label.toLowerCase(), [OPS.set(['session', 'pen'], v)], { require: this.guard() });
  };
  /* A tip when the ink will be hard to read where the signature goes (Navy on a black area, Ivory on white). The page is
     drawn small on a canvas kept in memory (nothing is read back from the graphics card) and measured under the field. */
  SignPad.prototype.tipCheck = function () {
    var self = this, st = this.store.state, m = this.marker(), ink = this.currentInk(), hex = normHex(ink);
    if (!st || !m || !hex || this.overview || this.onScene()) return;
    var key = hex + '|' + [m.page, m.cx, m.cy].join(',');
    if (this.tipDone[key]) return;
    this.tipDone[key] = true;
    SS.pageAssets(this.store, m.page).then(function (assets) {
      var now = self.store.state, page = now && M.page(now, m.page);
      if (self.closed || !page) return;
      var w = 200, h = Math.max(8, Math.round(w / M.docAspect(now, m.page))), c = document.createElement('canvas');
      c.width = w; c.height = h;
      var g = c.getContext('2d', { willReadFrequently: true });
      C.renderPage(g, now, page, { x: 0, y: 0, w: w, h: h }, assets, {});
      var b = C.boxRect(m, { x: 0, y: 0, w: w, h: h });
      var x0 = U.clamp(Math.floor(b.x), 0, w - 1), y0 = U.clamp(Math.floor(b.y), 0, h - 1);
      var x1 = U.clamp(Math.ceil(b.x + b.w), x0 + 1, w), y1 = U.clamp(Math.ceil(b.y + b.h), y0 + 1, h);
      var d = g.getImageData(x0, y0, x1 - x0, y1 - y0).data, sum = 0, n = 0;
      for (var i = 0; i < d.length; i += 4) { sum += (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255; n++; }
      var L = n ? sum / n : null, dark = L < 0.5, tone = hex + (dark ? '|dark' : '|light');
      if (L == null || Math.abs(L - U.luminance(hex)) > 0.3 || self.tipShown[tone]) return;
      self.tipShown[tone] = true;
      self.notify(inkLabel(ink) + ' is hard to see here.' + (M.inkOptions(now).signerInk ? (dark ? ' Try Gold or White.' : ' Try Navy or Black.') : ''));
    }).catch(function () { /* the tip is a nicety */ });
  };

  /* ---------------------------------------------------------------- the signing area moves (sign-positioning-2026-11-14) */
  // The other places on the page: to snap to, keep clear of and show faintly ({s, m, a: area in page fractions}).
  SignPad.prototype.others = function () {
    var st = this.store.state, self = this, m = this.marker();
    if (!st || !m) return [];
    return M.onPage(st, m.page).filter(function (x) { return x.id !== self.signerId && x.marker; }).map(function (x) {
      return { s: x, m: x.marker, a: areaFrac(st, x, x.marker, x.signature && x.signature.aspect) };
    });
  };
  // The first other place that m's area would touch (null when it is free).
  SignPad.prototype.hitOf = function (m, others) {
    var st = this.store.state, a = areaFrac(st, this.signer(), m), g = 0.006;
    for (var i = 0; i < others.length; i++) {
      var b = others[i].a;
      if (a.x < b.x + b.w + g && b.x < a.x + a.w + g && a.y < b.y + b.h + g && b.y < a.y + a.h + g) return others[i];
    }
    return null;
  };
  // Keeps the whole area - the box and its caption - on the page.
  SignPad.prototype.clampArea = function (m) {
    var st = this.store.state, s = this.signer();
    C.clampMarker(m, M.docAspect(st, m.page || null));
    var g = SS.MARGIN, max = 1 - g - m.h / 2 - capBelow(st, s, m);
    if (m.cy > max) m.cy = Math.max(g + m.h / 2, max);
    return m;
  };
  // m when its area is free, else the nearest free place around it (null when the page has none).
  SignPad.prototype.freeNear = function (m) {
    var others = this.others(), pa = M.docAspect(this.store.state, m.page || null), best = null, bestD = Infinity;
    if (!this.hitOf(m, others)) return m;
    for (var ring = 1; ring <= 30 && !best; ring++) {
      for (var i = -ring; i <= ring; i++) for (var j = -ring; j <= ring; j++) {
        if (Math.max(Math.abs(i), Math.abs(j)) !== ring) continue;
        var c = this.clampArea(Object.assign({}, m, { cx: m.cx + i * 0.015, cy: m.cy + j * 0.015 }));
        if (this.hitOf(c, others)) continue;
        var d = Math.hypot((c.cx - m.cx) * pa, c.cy - m.cy);
        if (d < bestD) { bestD = d; best = c; }
      }
    }
    return best;
  };
  // The whole page (to place the area) or the signing view.
  SignPad.prototype.setOverview = function (on) {
    on = !!on;
    if (this.closed || this.closing || this.capture || this.mv || on === !!this.overview) return;
    if (on && !this.movable()) return;
    this.closePops();
    this.overview = on;
    this.syncBar();
    this.layoutKey = this.geometryKey();
    this.layout();
    if (!on) this.tipCheck();
  };
  SignPad.prototype.here = function () { this.setOverview(false); };
  // The area goes to m: the record keeps it as the signatory's place (the operator's as homeMarker); the operator's place
  // again clears homeMarker. The pad shows the signing view there (or stays on the whole page: o.stay).
  SignPad.prototype.placeArea = function (m, o) {
    var self = this, st = this.store.state, s = this.signer();
    if (!st || !s || this.closed) return;
    this.overview = !!(o && o.stay);
    this.nudgeM = null;
    if (!same(m, this.pendingMarker || s.marker)) {
      this.pendingMarker = U.clone(m);
      this.chain = this.chain.then(function () {
        var now = self.store.state, me = now && now.signers[self.signerId];
        if (!me) return null;
        var back = !!me.homeMarker && same(m, me.homeMarker);
        if (!back && same(m, me.marker)) return null;
        var ops = back ? [OPS.set(['signers', me.id, 'marker'], U.clone(me.homeMarker)), OPS.del(['signers', me.id, 'homeMarker'])]
          : [OPS.set(['signers', me.id, 'marker'], U.clone(m))].concat(me.homeMarker ? [] : [OPS.set(['signers', me.id, 'homeMarker'], U.clone(me.marker))]);
        return self.store.commit((back ? 'Back to the signing place: ' : 'Move the signing area: ') + M.displayName(now, me), ops, { require: self.guard() });
      }).catch(function (e) { self.pendingMarker = null; self.syncBar(); self.layoutKey = self.geometryKey(); self.layout(); self.error(e); });
    }
    this.syncBar();
    this.layoutKey = this.geometryKey();
    this.layout();
    if (!this.overview) this.tipCheck();
  };
  // Back to my place: the place the operator gave the signatory. The ink comes along.
  SignPad.prototype.home = function () { this.goHome(); };
  SignPad.prototype.goHome = function () {
    var s = this.signer();
    if (!s || !s.homeMarker || this.capture || this.closing || this.mv) return;
    this.placeArea(U.clone(s.homeMarker));
  };
  // A tap on the whole page puts the area there (centred on the tap, clear of the other places) and shows it to sign.
  SignPad.prototype.placeAt = function (x, y) {
    var st = this.store.state, s = this.signer(), p = this.view.page;
    if (!st || !s || !this.movable()) return;
    var m = Object.assign({}, this.marker(), { cx: (x - p.x) / p.w, cy: (y - p.y) / p.h });
    m.cy -= capBelow(st, s, m) / 2;
    var free = this.freeNear(this.clampArea(m));
    if (!free) { this.notify('There is no free place there. Please try another spot on the page.'); return; }
    this.placeArea(free);
  };
  // Drag: from the grip (the pad steps back to the whole page) or, on the whole page, the area itself.
  SignPad.prototype.startMove = function (e, target) {
    if (this.closing || this.closed || this.capture || this.mv || !this.movable()) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (e.pointerType === 'pen') this.penSeen = true;
    e.preventDefault();
    e.stopPropagation();
    this.closePops();
    var s = this.signer(), r = this.stage.getBoundingClientRect(), a = this.areaPx;
    if (!s || !a) return;
    var self = this, m0 = U.clone(this.marker());
    var mv = this.mv = {
      pointerId: e.pointerId, target: target, x0: e.clientX, y0: e.clientY, m0: m0, m: U.clone(m0), ok: U.clone(m0), moved: false,
      wasOv: !!this.overview, ox: this.overview ? e.clientX - r.left - a.x : null, oy: this.overview ? e.clientY - r.top - a.y : 0,
      others: this.others(), home: s.homeMarker || s.marker, hit: null
    };
    try { target.setPointerCapture(e.pointerId); } catch (err) { /* the drag still follows over the target */ }
    mv.onMove = function (ev) { if (ev.pointerId === mv.pointerId) self.moveTo(ev); };
    mv.onUp = function (ev) { if (ev.pointerId === mv.pointerId) self.endMove(ev.type !== 'pointerup'); };
    target.addEventListener('pointermove', mv.onMove);
    target.addEventListener('pointerup', mv.onUp);
    target.addEventListener('pointercancel', mv.onUp);
    target.addEventListener('lostpointercapture', mv.onUp);
  };
  SignPad.prototype.moveTo = function (ev) {
    var mv = this.mv, st = this.store.state;
    if (!mv || !st || this.closed) return;
    if (!mv.moved) {
      if (Math.abs(ev.clientX - mv.x0) + Math.abs(ev.clientY - mv.y0) < 6) return;
      mv.moved = true;
      this.root.classList.add('is-moving');
      this.frame.classList.add('is-lifted');
      if (!this.overview) { this.overview = true; this.layoutKey = this.geometryKey(); this.layout(); }
      // From the signing view the area comes along hanging from its grip, under the finger.
      if (mv.ox == null) { mv.ox = this.areaPx.w / 2; mv.oy = 0; }
      this.syncBar();
      this.buildOverview();
    }
    var p = this.view.page, r = this.stage.getBoundingClientRect(), a = this.areaRect(mv.m, p);
    var ax = ev.clientX - r.left - mv.ox, ay = ev.clientY - r.top - mv.oy;
    var m = U.clone(mv.m);
    m.cx = (ax + a.w / 2 - p.x) / p.w;
    m.cy = (ay + (a.box.y - a.y) + a.box.h / 2 - p.y) / p.h;
    // Snapping (Alt: none): the page's centre lines, the other places' centres, the signatory's own place.
    var gx = null, gy = null;
    if (!ev.altKey) {
      var xs = [{ v: 0.5, why: 'centre' }], ys = [{ v: 0.5, why: 'middle' }];
      mv.others.forEach(function (o) { xs.push({ v: o.m.cx, why: o }); ys.push({ v: o.m.cy, why: o }); });
      if (mv.home) { xs.push({ v: mv.home.cx, why: 'home' }); ys.push({ v: mv.home.cy, why: 'home' }); }
      var near = function (v, list, t) { var best = null; list.forEach(function (c) { if (Math.abs(c.v - v) < t && (!best || Math.abs(c.v - v) < Math.abs(best.v - v))) best = c; }); return best; };
      gx = near(m.cx, xs, 10 / p.w);
      gy = near(m.cy, ys, 10 / p.h);
      if (gx) m.cx = gx.v;
      if (gy) m.cy = gy.v;
    }
    this.clampArea(m);
    if (gx && Math.abs(m.cx - gx.v) > 1e-6) gx = null;
    if (gy && Math.abs(m.cy - gy.v) > 1e-6) gy = null;
    var hit = this.hitOf(m, mv.others);
    mv.m = m;
    mv.hit = hit;
    if (!hit) mv.ok = U.clone(m);
    this.box = C.boxRect(m, p);
    this.placeFrame();
    this.frame.classList.toggle('is-blocked', !!hit);
    this.showGuides(gx ? p.x + gx.v * p.w : null, gy ? p.y + gy.v * p.h : null);
    this.showTag(hit, gx, gy);
    this.scheduleInk();
  };
  SignPad.prototype.endMove = function (cancelled) {
    var mv = this.mv, st = this.store.state, t;
    if (!mv) return;
    this.mv = null;
    t = mv.target;
    t.removeEventListener('pointermove', mv.onMove);
    t.removeEventListener('pointerup', mv.onUp);
    t.removeEventListener('pointercancel', mv.onUp);
    t.removeEventListener('lostpointercapture', mv.onUp);
    this.root.classList.remove('is-moving');
    this.frame.classList.remove('is-lifted', 'is-blocked');
    this.showGuides(null, null);
    this.tag.hidden = true;
    if (this.closed) return;
    if (!mv.moved) {
      // A tap: on the grip, the whole page to place the area; on the area on the whole page, sign there.
      if (!cancelled) this.setOverview(!mv.wasOv);
      return;
    }
    if (cancelled || !st) { this.overview = mv.wasOv; this.syncBar(); this.layoutKey = this.geometryKey(); this.layout(); return; }
    if (mv.hit) this.notify('That is ' + M.displayName(st, mv.hit.s) + '’s place. Your signing area stays beside it.');
    this.placeArea(mv.hit ? mv.ok : mv.m);
  };
  // Arrow keys on the grip nudge the area (Shift: further); the record has it when the keys rest.
  SignPad.prototype.nudgeKey = function (e) {
    var k = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!k || !this.movable() || this.capture || this.mv || this.closing) return;
    e.preventDefault();
    e.stopPropagation();
    var self = this, step = e.shiftKey ? 0.05 : 0.01, m = U.clone(this.marker());
    m.cx += k[0] * step;
    m.cy += k[1] * step;
    this.clampArea(m);
    var hit = this.hitOf(m, this.others());
    if (hit) { this.notify('That is ' + M.displayName(this.store.state, hit.s) + '’s place.'); return; }
    this.nudgeM = m;
    this.layoutKey = this.geometryKey();
    this.layout();
    clearTimeout(this.nudgeTimer);
    this.nudgeTimer = setTimeout(function () { if (self.nudgeM && !self.closed) self.placeArea(U.clone(self.nudgeM), { stay: self.overview }); }, 450);
  };
  // The whole page: the other places faintly, with names; the place the operator gave the signatory ("Your place").
  SignPad.prototype.buildOverview = function () {
    var ov = this.ov, st = this.store.state, s = this.signer(), p = this.view && this.view.page;
    if (!this.overview || !st || !s || !p) { this.clearOverview(); return; }
    var m = this.marker(), pg = M.page(st, m.page), dark = U.luminance(pg && pg.bg || '#FFFFFF') < 0.4, kids = [];
    this.others().forEach(function (o) {
      var b = C.boxRect(o.m, p, o.s.signature && o.s.signature.aspect), d = el('div', 'sgp-o' + (dark ? ' is-dark' : ''));
      var t = [o.s.title, o.s.org].filter(function (x) { return x && String(x).trim(); }).join(', ');
      d.style.cssText = 'left:' + b.x + 'px;top:' + b.y + 'px;width:' + b.w + 'px;height:' + b.h + 'px';
      d.appendChild(el('span', '', M.displayName(st, o.s) + (t ? ' · ' + t : '')));
      kids.push(d);
    });
    var home = s.homeMarker || (this.mv && this.mv.moved ? s.marker : null);
    if (home && home.page === m.page) {
      var hb = C.boxRect(home, p), h = el('div', 'sgp-home');
      h.style.cssText = 'left:' + hb.x + 'px;top:' + hb.y + 'px;width:' + hb.w + 'px;height:' + hb.h + 'px';
      h.appendChild(el('span', '', 'Your place'));
      kids.push(h);
    }
    kids.push(this.gv, this.gg);
    ov.replaceChildren.apply(ov, kids);
    ov.hidden = false;
  };
  SignPad.prototype.clearOverview = function () { if (this.ov && !this.ov.hidden) { this.ov.hidden = true; this.ov.replaceChildren(); } };
  SignPad.prototype.showGuides = function (x, y) {
    var p = this.view && this.view.page, v = this.gv.style, g = this.gg.style;
    if (p && x != null) { v.display = 'block'; v.left = Math.round(x) + 'px'; v.top = p.y + 'px'; v.height = p.h + 'px'; } else v.display = 'none';
    if (p && y != null) { g.display = 'block'; g.top = Math.round(y) + 'px'; g.left = p.x + 'px'; g.width = p.w + 'px'; } else g.display = 'none';
  };
  // A word beside the lifted area: what it lines up with, or whose place it is over.
  SignPad.prototype.showTag = function (hit, gx, gy) {
    var t = this.tag, a = this.areaPx, st = this.store.state, em = el('em'), lead = '';
    if (!t || !a || !st) return;
    var other = gy && typeof gy.why === 'object' ? gy.why : gx && typeof gx.why === 'object' ? gx.why : null;
    if (hit) { lead = M.displayName(st, hit.s) + '’s place · '; em.textContent = 'move a little further'; }
    else if (gx && gx.why === 'home' && gy && gy.why === 'home') { lead = 'Your place · '; em.textContent = 'let go to put it back'; }
    else if (gx && gx.why === 'centre') { lead = 'Centred on the page · '; em.textContent = 'let go to place it'; }
    else if (other) { lead = 'In line with ' + M.displayName(st, other.s) + ' · '; em.textContent = 'let go to place it'; }
    else em.textContent = 'Let go to place it';
    t.replaceChildren(document.createTextNode(lead), em);
    t.classList.toggle('is-bad', !!hit);
    t.hidden = false;
    var W = this.view.W, w = t.offsetWidth, x = a.x + a.w + 14;
    if (x + w > W - 8) x = Math.max(8, a.x - 14 - w);
    t.style.left = Math.round(x) + 'px';
    t.style.top = Math.round(a.y + Math.max(0, Math.min(18, a.h / 2 - 14))) + 'px';
  };

  /* ================================================================ field stage (sign-positioning-2026-11-14)
     Signature fields drawn over a page picture, to place them: tap a field to select it (Shift or Ctrl for more), drag
     to move, its corner to size it, arrow keys to nudge (Shift: 10 mm). A moving field snaps to the other fields and
     to the page's centre lines (Alt: no snapping), with guides. A small bar floats over the selection, made like the
     Sign canvas's mini toolbar: Align, Arrange (the page's unsigned fields in a region) and Swap (two fields). Signed
     fields and the one being signed stay where they are. The stage is for the operator's and staff's screens only: it
     is never drawn into a picture, so nothing of it reaches the audience, and a drag changes the record once, when it
     ends.
       new SS.FieldStage({host, state(), pageId(), pageRect() -> {x, y, w, h} in host px, commit(label, ops) ->
         Promise({ok}), lock(state, signer) -> reason | '', arrange(state, signers, pageId, region), select: [ids],
         onSelect(ids), notify(msg, kind), compact, subscribe(fn) -> off})
       stage.layout() · stage.select(ids) · stage.dispose() */
  var SF_ICON = {
    align: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 3v18"/><rect x="7" y="6" width="12" height="4" rx="1"/><rect x="7" y="14" width="7" height="4" rx="1"/></svg>',
    arrange: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="5" width="7" height="5" rx="1"/><rect x="14" y="5" width="7" height="5" rx="1"/><rect x="3" y="14" width="7" height="5" rx="1"/><rect x="14" y="14" width="7" height="5" rx="1"/></svg>',
    swap: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 7h13l-3.5-3.5M17 17H4l3.5 3.5"/></svg>'
  };
  var SF_REGIONS = { band: { x: 0.08, y: 0.62, w: 0.84, h: 0.3 }, cols: [{ x: 0.06, y: 0.14, w: 0.42, h: 0.78 }, { x: 0.52, y: 0.14, w: 0.42, h: 0.78 }] };

  function FieldStage(o) {
    injectStyle();
    var self = this, host = o.host;
    this.o = o;
    this.sel = (o.select || []).slice();
    this.frames = {};
    this.pending = {};
    if (global.getComputedStyle && getComputedStyle(host).position === 'static') host.style.position = 'relative';
    var root = this.root = el('div', 'sgf' + (o.compact ? ' is-compact' : ''));
    root.tabIndex = -1;
    root.setAttribute('role', 'group');
    root.setAttribute('aria-label', 'Signature fields: drag to move, the corner to size');
    this.gv = el('i', 'sgf-guide sgf-v');
    this.gg = el('i', 'sgf-guide sgf-g');
    root.appendChild(this.gv);
    root.appendChild(this.gg);
    var bar = this.bar = el('div', 'sgp-mt sgf-bar');
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', 'Position the selected fields');
    bar.hidden = true;
    bar.innerHTML =
      '<button type="button" class="sgp-mt-btn has-label" data-sf="align" aria-haspopup="menu">' + SF_ICON.align + '<span>Align</span>' + ICON.caret + '</button>' +
      '<button type="button" class="sgp-mt-btn has-label" data-sf="arrange" aria-haspopup="menu">' + SF_ICON.arrange + '<span>Arrange</span>' + ICON.caret + '</button>' +
      '<span class="sgp-mt-sep" data-sep="swap"></span>' +
      '<button type="button" class="sgp-mt-btn has-label" data-sf="swap" title="Swap the places of the two selected fields">' + SF_ICON.swap + '<span>Swap</span></button>';
    root.appendChild(bar);
    var menu = this.menu = el('div', 'sgf-menu');
    menu.setAttribute('role', 'menu');
    menu.hidden = true;
    root.appendChild(menu);
    host.appendChild(root);
    bar.addEventListener('click', function (e) { var b = e.target.closest('button[data-sf]'); if (b) self.tool(b.dataset.sf, b); });
    menu.addEventListener('click', function (e) { var b = e.target.closest('button'); if (b && !b.disabled && b._run) { var run = b._run; self.closeMenu(); run(); } });
    [bar, menu].forEach(function (n) {
      n.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
      n.addEventListener('dblclick', function (e) { e.stopPropagation(); });
    });
    // A tap beside the fields clears the selection and goes on to whatever is under it (the monitor keeps its clicks).
    this.onHostDown = function (e) {
      var t = e.target;
      if (t && t.closest && (t.closest('.sgf-f') || t.closest('.sgf-bar') || t.closest('.sgf-menu'))) return;
      self.closeMenu();
      if (self.sel.length) self.select([]);
    };
    host.addEventListener('pointerdown', this.onHostDown, true);
    // The bar fades after a few idle seconds and comes back on the next pointer move over the host.
    this.onHostMove = function () { if (!self.bar.hidden) self.wake(); };
    host.addEventListener('pointermove', this.onHostMove);
    root.addEventListener('keydown', function (e) { self.key(e); });
    this.off = o.subscribe ? o.subscribe(function () { self.layout(); }) : null;
    this.layout();
  }
  FieldStage.prototype.say = function (msg, kind) { if (this.o.notify) try { this.o.notify(msg, kind || 'warn'); } catch (e) { /* the message is a nicety */ } };
  FieldStage.prototype.lockOf = function (st, s) {
    if (!s) return 'This signatory is no longer in the project.';
    if (s.signature) return 'Signed fields stay where they are.';
    if (st.session && st.session.signerId === s.id) return M.displayName(st, s) + ' is signing now.';
    return (this.o.lock && this.o.lock(st, s)) || '';
  };
  // A field just moved shows where it was put until the record has it (or 4 s have passed).
  FieldStage.prototype.markerOf = function (st, s) {
    var p = this.pending[s.id];
    if (p && (Date.now() - p.at > 4000 || (s.marker.cx === p.m.cx && s.marker.cy === p.m.cy && s.marker.h === p.m.h))) { delete this.pending[s.id]; p = null; }
    return p ? p.m : s.marker;
  };
  FieldStage.prototype.layout = function () {
    if (this.disposed) return;
    var o = this.o, st = o.state(), pid = st && o.pageId(), pr = st && pid ? o.pageRect() : null, self = this, seen = {};
    if (!st || !pid || !pr || !(pr.w > 0 && pr.h > 0)) {
      Object.keys(this.frames).forEach(function (id) { self.frames[id].el.remove(); });
      this.frames = {};
      this.bar.hidden = true;
      this.closeMenu();
      return;
    }
    this.pr = pr;
    M.onPage(st, pid).forEach(function (s) {
      seen[s.id] = true;
      var f = self.frames[s.id] || (self.frames[s.id] = self.makeFrame(s.id));
      if (self.drag && self.drag.ids.indexOf(s.id) >= 0) return;        // the pointer has it
      var b = C.boxRect(self.markerOf(st, s), pr, s.signature && s.signature.aspect), why = self.lockOf(st, s), e = f.el.style;
      e.left = b.x + 'px'; e.top = b.y + 'px'; e.width = b.w + 'px'; e.height = b.h + 'px'; e.transform = '';
      f.el.classList.toggle('is-signed', !!s.signature);
      f.el.classList.toggle('is-locked', !!why && !s.signature);
      f.el.classList.toggle('is-sel', self.sel.indexOf(s.id) >= 0);
      f.el.title = M.displayName(st, s) + (why ? ' · ' + why : '');
      f.num.textContent = String(M.number(st, s.id));
      f.name.textContent = M.displayName(st, s);
    });
    Object.keys(this.frames).forEach(function (id) { if (!seen[id]) { self.frames[id].el.remove(); delete self.frames[id]; } });
    var kept = this.sel.filter(function (id) { return seen[id]; });
    if (kept.length !== this.sel.length) { this.sel = kept; if (o.onSelect) o.onSelect(kept.slice()); }
    this.placeBar();
  };
  FieldStage.prototype.makeFrame = function (id) {
    var self = this, f = { el: el('div', 'sgf-f'), num: el('span', 'sgf-n'), name: el('span', 'sgf-name'), handle: el('i', 'sgf-h') };
    f.el.dataset.id = id;
    f.el.appendChild(f.num);
    f.el.appendChild(f.name);
    f.el.appendChild(f.handle);
    f.el.addEventListener('pointerdown', function (e) { self.down(e, id, e.target === f.handle ? 'size' : 'move'); });
    f.el.addEventListener('dblclick', function (e) { e.stopPropagation(); });
    this.root.insertBefore(f.el, this.bar);
    return f;
  };
  FieldStage.prototype.select = function (ids) {
    var self = this;
    this.sel = (ids || []).slice();
    Object.keys(this.frames).forEach(function (id) { self.frames[id].el.classList.toggle('is-sel', self.sel.indexOf(id) >= 0); });
    this.placeBar();
    if (this.o.onSelect) this.o.onSelect(this.sel.slice());
  };
  FieldStage.prototype.down = function (e, id, mode) {
    if ((e.pointerType === 'mouse' && e.button !== 0) || this.drag) return;
    e.preventDefault();
    e.stopPropagation();
    this.closeMenu();
    var st = this.o.state(), self = this;
    if (!st) return;
    if (e.shiftKey || e.ctrlKey || e.metaKey) {
      var next = this.sel.slice(), i = next.indexOf(id);
      if (i >= 0) next.splice(i, 1); else next.push(id);
      this.select(next);
      return;
    }
    if (this.sel.indexOf(id) < 0) this.select([id]);
    try { this.root.focus({ preventScroll: true }); } catch (err) { /* focus is a nicety */ }
    var ids = mode === 'size' ? [id] : this.sel.filter(function (x) { return self.frames[x]; });
    var why = ids.map(function (x) { return self.lockOf(st, st.signers[x]); }).filter(Boolean)[0];
    if (why) { this.say(why, 'info'); return; }
    var frames = ids.map(function (x) { var n = self.frames[x].el; return { id: x, el: n, x: n.offsetLeft, y: n.offsetTop, w: n.offsetWidth, h: n.offsetHeight }; });
    var d = this.drag = { mode: mode, id: id, ids: ids, frames: frames, x0: e.clientX, y0: e.clientY, dx: 0, dy: 0, moved: false, target: e.currentTarget, pointerId: e.pointerId };
    try { d.target.setPointerCapture(e.pointerId); } catch (err) { /* the drag still follows the pointer over the field */ }
    d.move = function (ev) { if (ev.pointerId === d.pointerId) self.dragMove(ev); };
    d.up = function (ev) { if (ev.pointerId === d.pointerId) self.dragEnd(ev.type === 'pointercancel'); };
    d.target.addEventListener('pointermove', d.move);
    d.target.addEventListener('pointerup', d.up);
    d.target.addEventListener('pointercancel', d.up);
  };
  FieldStage.prototype.dragMove = function (ev) {
    var d = this.drag, pr = this.pr, self = this;
    if (!d) return;
    var dx = ev.clientX - d.x0, dy = ev.clientY - d.y0;
    if (!d.moved && Math.abs(dx) + Math.abs(dy) < 3) return;
    d.moved = true;
    this.bar.hidden = true;
    var main = d.frames.filter(function (f) { return f.id === d.id; })[0] || d.frames[0];
    this.gv.style.display = this.gg.style.display = 'none';
    if (d.mode === 'move') {
      if (!ev.altKey) {
        var snap = 6, xs = [pr.x + pr.w / 2], ys = [pr.y + pr.h / 2], bx = null, by = null;
        Object.keys(this.frames).forEach(function (id) {
          if (d.ids.indexOf(id) >= 0) return;
          var n = self.frames[id].el;
          xs.push(n.offsetLeft + n.offsetWidth / 2); ys.push(n.offsetTop + n.offsetHeight / 2);
        });
        var cx = main.x + main.w / 2 + dx, cy = main.y + main.h / 2 + dy;
        xs.forEach(function (x) { if (Math.abs(x - cx) < snap && (bx == null || Math.abs(x - cx) < Math.abs(bx - cx))) bx = x; });
        ys.forEach(function (y) { if (Math.abs(y - cy) < snap && (by == null || Math.abs(y - cy) < Math.abs(by - cy))) by = y; });
        if (bx != null) { dx += bx - cx; this.gv.style.left = Math.round(bx) + 'px'; this.gv.style.display = 'block'; }
        if (by != null) { dy += by - cy; this.gg.style.top = Math.round(by) + 'px'; this.gg.style.display = 'block'; }
      }
      d.frames.forEach(function (f) { f.el.style.transform = 'translate(' + dx + 'px,' + dy + 'px)'; });
    } else {
      var a = main.w / Math.max(1, main.h), nh = Math.max(12, main.h + Math.max(dy, dx / a)), nw = nh * a;
      main.el.style.width = nw + 'px';
      main.el.style.height = nh + 'px';
      d.nh = nh; d.nw = nw;
    }
    d.dx = dx; d.dy = dy;
  };
  FieldStage.prototype.dragEnd = function (cancelled) {
    var d = this.drag, self = this;
    if (!d) return;
    this.drag = null;
    d.target.removeEventListener('pointermove', d.move);
    d.target.removeEventListener('pointerup', d.up);
    d.target.removeEventListener('pointercancel', d.up);
    this.gv.style.display = this.gg.style.display = 'none';
    var st = this.o.state(), pr = this.pr;
    if (cancelled || !d.moved || !st || !pr) { this.layout(); return; }
    var pa = M.docAspect(st, this.o.pageId ? this.o.pageId() : null), ops = [], label;   // the page's own shape (sign-page-sizes)
    if (d.mode === 'move') {
      d.ids.forEach(function (id) {
        var s = st.signers[id];
        if (!s) return;
        var m0 = self.markerOf(st, s);
        ops.push(SS.ops.set(['signers', id, 'marker'], C.clampMarker(Object.assign({}, m0, { cx: m0.cx + d.dx / pr.w, cy: m0.cy + d.dy / pr.h }), pa)));
      });
      label = d.ids.length === 1 && st.signers[d.id] ? 'Move field: ' + M.displayName(st, st.signers[d.id]) : 'Move ' + d.ids.length + ' fields';
    } else {
      var s = st.signers[d.id], f = d.frames[0];
      if (s) ops.push(SS.ops.set(['signers', d.id, 'marker'], C.clampMarker({ page: s.marker.page, cx: (f.x + d.nw / 2 - pr.x) / pr.w, cy: (f.y + d.nh / 2 - pr.y) / pr.h, h: d.nh / pr.h, aspect: s.marker.aspect }, pa)));
      label = 'Size field: ' + (s ? M.displayName(st, s) : '');
    }
    this.apply(label, ops);
  };
  FieldStage.prototype.apply = function (label, ops) {
    var self = this, now = Date.now();
    if (!ops.length) { this.layout(); return Promise.resolve({ ok: false }); }
    ops.forEach(function (op) { self.pending[op.path[1]] = { m: op.value, at: now }; });
    this.layout();
    var undo = function (msg) { ops.forEach(function (op) { delete self.pending[op.path[1]]; }); self.layout(); if (msg) self.say(msg); };
    return Promise.resolve(this.o.commit(label, ops)).then(function (r) {
      if (!r || r.ok === false) undo(r && (r.reason || r.error));
      return r;
    }, function (e) { undo((e && e.message) || 'The change was not saved.'); return { ok: false }; });
  };
  FieldStage.prototype.placeBar = function () {
    var bar = this.bar, self = this, st = this.o.state();
    var sel = this.sel.filter(function (id) { return self.frames[id]; });
    if (!sel.length || this.drag || !st) { bar.hidden = true; this.closeMenu(); return; }
    var free = sel.filter(function (id) { return !self.lockOf(st, st.signers[id]); });
    bar.querySelector('[data-sf="swap"]').hidden = bar.querySelector('[data-sep="swap"]').hidden = !(sel.length === 2 && free.length === 2);
    bar.hidden = false;
    var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    sel.forEach(function (id) { var n = self.frames[id].el; x0 = Math.min(x0, n.offsetLeft); y0 = Math.min(y0, n.offsetTop); x1 = Math.max(x1, n.offsetLeft + n.offsetWidth); y1 = Math.max(y1, n.offsetTop + n.offsetHeight); });
    var W = this.root.clientWidth, H = this.root.clientHeight, w = bar.offsetWidth, h = bar.offsetHeight, gap = this.o.compact ? 8 : 14;
    var y = y0 - gap - h;
    if (y < 4) y = Math.min(H - h - 4, y1 + gap + 24);
    bar.style.left = Math.round(Math.max(4, Math.min(W - w - 4, (x0 + x1) / 2 - w / 2))) + 'px';
    bar.style.top = Math.round(Math.max(4, y)) + 'px';
    this.wake();
  };
  FieldStage.prototype.wake = function () {
    var self = this;
    clearTimeout(this.idle);
    this.bar.classList.remove('is-quiet');
    if (this.o.autoHide === false) return;
    this.idle = setTimeout(function () { if (!self.disposed && self.menu.hidden && !self.drag) self.bar.classList.add('is-quiet'); }, this.o.idleMs || 4000);
  };
  FieldStage.prototype.closeMenu = function () { if (this.menu && !this.menu.hidden) { this.menu.hidden = true; this.menu.replaceChildren(); this.menu._anchor = null; } };
  FieldStage.prototype.openMenu = function (anchor, items) {
    var m = this.menu;
    if (!m.hidden && m._anchor === anchor) { this.closeMenu(); return; }
    m.replaceChildren();
    m._anchor = anchor;
    items.forEach(function (it) {
      if (!it) { m.appendChild(el('div', 'sgf-sep')); return; }
      var b = el('button', '', it.label);
      b.type = 'button';
      b.setAttribute('role', 'menuitem');
      b.disabled = !!it.disabled;
      if (it.title) b.title = it.title;
      b._run = it.run;
      m.appendChild(b);
    });
    m.hidden = false;
    var a = anchor.getBoundingClientRect(), r = this.root.getBoundingClientRect(), W = this.root.clientWidth, H = this.root.clientHeight;
    var x = a.left - r.left, y = a.bottom - r.top + 6;
    if (y + m.offsetHeight > H - 4) y = a.top - r.top - 6 - m.offsetHeight;
    m.style.left = Math.round(Math.max(4, Math.min(W - m.offsetWidth - 4, x))) + 'px';
    m.style.top = Math.round(Math.max(4, y)) + 'px';
    var first = m.querySelector('button:not([disabled])');
    if (first) try { first.focus({ preventScroll: true }); } catch (e) { /* focus is a nicety */ }
  };
  FieldStage.prototype.tool = function (name, anchor) {
    var st = this.o.state(), self = this, pid = this.o.pageId();
    if (!st || !pid) return;
    st = M.pageState(st, pid);   // the page's own size (sign-page-sizes)
    var pa = M.docAspect(st), D = st.doc, R = { x: 0, y: 0, w: D.w, h: D.h };
    var free = this.sel.filter(function (id) { return st.signers[id] && !self.lockOf(st, st.signers[id]); });
    if (name === 'swap') {
      if (free.length !== 2) return;
      var a = st.signers[free[0]].marker, b = st.signers[free[1]].marker;
      this.apply('Swap places', [SS.ops.set(['signers', free[0], 'marker'], C.clampMarker(Object.assign({}, a, { cx: b.cx, cy: b.cy }), pa)),
        SS.ops.set(['signers', free[1], 'marker'], C.clampMarker(Object.assign({}, b, { cx: a.cx, cy: a.cy }), pa))]);
      return;
    }
    if (name === 'align') {
      var items = free.map(function (id) { var s = st.signers[id]; return { id: id, s: s, b: C.boxRect(s.marker, R) }; }), n = items.length;
      var L = Math.min.apply(null, items.map(function (t) { return t.b.x; })), Rt = Math.max.apply(null, items.map(function (t) { return t.b.x + t.b.w; }));
      var T = Math.min.apply(null, items.map(function (t) { return t.b.y; })), B = Math.max.apply(null, items.map(function (t) { return t.b.y + t.b.h; }));
      var to = function (label, fn, need) {
        return { label: label, disabled: n < (need || 1), title: n ? '' : 'Signed fields stay where they are.', run: function () {
          self.apply(label, items.map(function (t, i) { var p = fn(t, i); return SS.ops.set(['signers', t.id, 'marker'], C.clampMarker(Object.assign({}, t.s.marker, { cx: (p.x + t.b.w / 2) / D.w, cy: (p.y + t.b.h / 2) / D.h }), pa)); }));
        } };
      };
      var spread = function (axis) {
        var order = items.slice().sort(function (p, q) { return axis === 'x' ? p.b.x + p.b.w / 2 - (q.b.x + q.b.w / 2) : p.b.y + p.b.h / 2 - (q.b.y + q.b.h / 2); });
        var c0 = axis === 'x' ? order[0].b.x + order[0].b.w / 2 : order[0].b.y + order[0].b.h / 2, last = order[order.length - 1];
        var c1 = axis === 'x' ? last.b.x + last.b.w / 2 : last.b.y + last.b.h / 2, at = {};
        order.forEach(function (t, i) { at[t.id] = c0 + (c1 - c0) * (order.length > 1 ? i / (order.length - 1) : 0); });
        return function (t) { return axis === 'x' ? { x: at[t.id] - t.b.w / 2, y: t.b.y } : { x: t.b.x, y: at[t.id] - t.b.h / 2 }; };
      };
      var list = n <= 1 ? [to('Centre across the page', function (t) { return { x: D.w / 2 - t.b.w / 2, y: t.b.y }; }), to('Middle of the page', function (t) { return { x: t.b.x, y: D.h / 2 - t.b.h / 2 }; })]
        : [to('Align left edges', function (t) { return { x: L, y: t.b.y }; }), to('Align centres', function (t) { return { x: (L + Rt) / 2 - t.b.w / 2, y: t.b.y }; }), to('Align right edges', function (t) { return { x: Rt - t.b.w, y: t.b.y }; }), null,
          to('Align tops', function (t) { return { x: t.b.x, y: T }; }), to('Align middles', function (t) { return { x: t.b.x, y: (T + B) / 2 - t.b.h / 2 }; }), to('Align bottoms', function (t) { return { x: t.b.x, y: B - t.b.h }; }), null,
          to('Spread evenly across', spread('x'), 3), to('Spread evenly down', spread('y'), 3)];
      this.openMenu(anchor, list);
      return;
    }
    if (name === 'arrange') {
      var movable = M.onPage(st, pid).filter(function (s) { return !self.lockOf(st, s); }), arrange = this.o.arrange || M.arrange;
      var page = M.page(st, pid), r0 = page && page.signRegion, region = r0 && r0.w > 0 && r0.h > 0 ? r0 : SF_REGIONS.band;
      var go = function (label, regions) {
        return { label: label, disabled: !movable.length, title: movable.length ? '' : 'There are no unsigned fields to arrange.', run: function () {
          var markers = {};
          if (regions.length === 2) { var half = Math.ceil(movable.length / 2); Object.assign(markers, arrange(st, movable.slice(0, half), pid, regions[0]), arrange(st, movable.slice(half), pid, regions[1])); }
          else markers = arrange(st, movable, pid, regions[0]);
          self.apply('Arrange ' + movable.length + (movable.length === 1 ? ' field' : ' fields'), movable.map(function (s) { return SS.ops.set(['signers', s.id, 'marker'], markers[s.id]); }));
        } };
      };
      this.openMenu(anchor, [{ label: 'Arrange the unsigned fields', disabled: true }, go('In the signing region', [region]), go('Across the bottom', [SF_REGIONS.band]),
        go('In two columns', SF_REGIONS.cols), go('Over the whole page', [M.FULL_REGION || { x: 0.06, y: 0.08, w: 0.88, h: 0.84 }])]);
    }
  };
  FieldStage.prototype.key = function (e) {
    if (e.key === 'Escape') { if (!this.menu.hidden) this.closeMenu(); else if (this.sel.length) this.select([]); return; }
    var k = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key], st = this.o.state(), self = this;
    if (!k || !st || !this.sel.length || (e.target && e.target.closest && e.target.closest('.sgf-menu'))) return;
    e.preventDefault();
    st = M.pageState(st, this.o.pageId());   // the page's own size (sign-page-sizes)
    var step = e.shiftKey ? 10 : 1, pa = M.docAspect(st);
    var ops = this.sel.filter(function (id) { return st.signers[id] && !self.lockOf(st, st.signers[id]); }).map(function (id) {
      var m = self.markerOf(st, st.signers[id]);
      return SS.ops.set(['signers', id, 'marker'], C.clampMarker(Object.assign({}, m, { cx: m.cx + k[0] * step / st.doc.w, cy: m.cy + k[1] * step / st.doc.h }), pa));
    });
    if (ops.length) this.apply(ops.length === 1 ? 'Nudge field' : 'Nudge ' + ops.length + ' fields', ops);
  };
  FieldStage.prototype.dispose = function () {
    if (this.disposed) return;
    if (this.drag) this.dragEnd(true);
    this.disposed = true;
    clearTimeout(this.idle);
    if (this.off) try { this.off(); } catch (e) { /* already off */ }
    this.o.host.removeEventListener('pointerdown', this.onHostDown, true);
    this.o.host.removeEventListener('pointermove', this.onHostMove);
    this.root.remove();
  };
  SS.FieldStage = FieldStage;

  SS.SignPad = SignPad;
})(window);
