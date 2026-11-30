/* SHOWAVE Sign - guest signing screen.

   mode=kiosk (this computer or a touch monitor): Welcome (the real page, the next signatory's field glowing) ->
   Sign (the signing pad) -> Review ("Yes, this is my signature" / "Sign again") -> Thank you (hand the pen to
   the next person) -> All signatures complete. Guests never see host controls. Staff close the screen with the
   PIN: tap the small dot in the top-right corner (or that corner five times), then enter the PIN; the window
   closes, or tells its opener {type: 'showave-signing-exit'}.

   mode=tablet (a paired tablet on the network, ?key=...): waits on the page; when the host sends a signatory to
   a tablet (session.device 'tablet' without a client) the first free tablet claims it and opens the pad.

   Every change goes through the shared project record (SS.Store ops with preconditions), so the workspace,
   the programme output and the other devices always agree about who is signing. */
(function () {
  'use strict';
  var SS = window.ShowaveSigning;
  var U = SS.util, M = SS.model, C = SS.compose, OPS = SS.ops;

  var ICON = {
    pen: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>',
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
    back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 18 9 12l6-6"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>',
    again: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/></svg>',
    link: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5a7 7 0 0 1 14 0"/><path d="M8.5 15.5a3.5 3.5 0 0 1 7 0"/><circle cx="12" cy="19" r="1"/><path d="m3 3 18 18"/></svg>',
    gone: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9Z"/><path d="M14 3v6h6"/><path d="m9.5 13.5 5 5m0-5-5 5"/></svg>',
    doc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9Z"/><path d="M14 3v6h6"/><path d="M8 17c1.4-2 2.4-3 3.2-3 1 0 .3 2.4 1.4 2.4.9 0 1.6-1.6 2.6-1.6"/></svg>',
    people: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.3a6.5 6.5 0 0 1 3.5 5.7"/></svg>',
    door: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5M21 12H9"/></svg>',
    erase: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 4H8l-7 8 7 8h13a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2Z"/><path d="m18 9-6 6m0-6 6 6"/></svg>',
    hand: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/><path d="m15 5 3 3"/></svg>',
    grip: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/></svg>'
  };

  /* ---------------------------------------------------------------- the event's design (sign-positioning-2026-11-14) */
  // The guest screen wears the project's own colours, the signing pad's palette (SS.SignPad.palette: the title card's
  // glow as the accent on a charcoal of its hue, gold on charcoal by default) and its caption font for names. The
  // guest stylesheet's colours are custom properties; the few it writes out are restated here with the palette.
  var EVENT_CSS = [
    /* the room: charcoal under a warm light from above, darker towards the edges */
    'body::before{background:radial-gradient(70% 55% at 50% -8%,var(--sgp-tint),transparent 72%),radial-gradient(130% 120% at 50% 42%,transparent 52%,rgba(0,0,0,.6) 100%)}',
    /* the scene that is live for the audience, out of focus behind every view (softened in the picture itself: no filter
       for the browser to run on every frame), under a shade that keeps the words clear */
    '.sg-scene{position:fixed;left:0;top:0;width:100%;height:100%;object-fit:cover;pointer-events:none;opacity:0;transition:opacity 1s ease}',
    '.sg-scene-shade{position:fixed;inset:0;pointer-events:none;opacity:0;transition:opacity 1s ease;background:radial-gradient(115% 100% at 50% 42%,rgba(0,0,0,.4),rgba(0,0,0,.78) 100%)}',
    '.sg-has-scene .sg-scene,.sg-has-scene .sg-scene-shade{opacity:1}',
    '.sg-ambience{transition:opacity 1s ease}',
    '.sg-has-scene .sg-ambience{opacity:0}',
    /* a sheet that shows the designed scene, where the page was: the screen the audience sees, not a sheet of paper */
    '.sg-sheet.sg-on-scene{background:var(--sgp-bg,#0E0D0B);border-radius:12px;box-shadow:0 44px 110px rgba(0,0,0,.72),0 0 0 1px rgba(255,255,255,.12)}',
    '.sg-sheet.sg-on-scene::after{display:none}',
    '.sg-sheet.sg-on-scene .sg-field{background:transparent}',
    /* headings, names, small capitals */
    /* bold letters in the look's face (sign-event-look-2026-11-18): heavy for the name on stage and the headings */
    '.sg-name,.sg-title,.sg-message h1,.sg-dialog h2,.sg-veil-title,.sg-handover b,.sg-person b{font-family:var(--sgp-name-font);font-weight:var(--sgp-name-weight,700);letter-spacing:-.012em}',
    '.sg-name,.sg-title,.sg-message h1,.sg-veil-title{font-weight:var(--sgp-display-weight,800)}',
    '.sg-name{margin-top:18px;font-size:clamp(36px,3.9vw,58px);line-height:1.04;color:var(--sg-strong)}',
    '.sg-title{font-size:clamp(34px,3.5vw,52px);line-height:1.08}',
    '.sg-kicker{display:inline-flex;align-items:center;gap:14px;color:var(--sg-accent);font-size:12px;font-weight:700;letter-spacing:.26em}',
    '.sg-kicker::after{content:"";width:34px;height:1px;background:linear-gradient(90deg,var(--sg-accent),rgba(0,0,0,0))}',
    '.sg-review-head .sg-kicker::before,.sg-complete .sg-kicker::before,.sg-choose-head .sg-kicker::before{content:"";width:34px;height:1px;background:linear-gradient(90deg,rgba(0,0,0,0),var(--sg-accent))}',
    '.sg-choose-head .sg-kicker::before{display:none}',
    '.sg-step{color:var(--sg-faint);font-size:11px;font-weight:700;letter-spacing:.2em;text-transform:uppercase}',
    '.sg-role{margin-top:12px;color:var(--sg-muted);font-size:13px;font-weight:700;letter-spacing:.22em;text-transform:uppercase}',
    /* a gold rule with a diamond: the card's flourish */
    '.sg-orn{position:relative;height:1px;margin:26px 0 4px 5px;background:linear-gradient(90deg,var(--sg-accent),rgba(0,0,0,0) 80%)}',
    '.sg-orn::before{content:"";position:absolute;left:-5px;top:-3.5px;width:8px;height:8px;transform:rotate(45deg);background:var(--sg-accent);box-shadow:0 0 12px var(--sgp-accent-shadow)}',
    /* the header: a gold seal, the event in the serif, its line in small capitals */
    '.sg-mark{border-radius:50%;background:radial-gradient(circle at 32% 26%,var(--sgp-accent-hi),var(--sgp-accent) 58%,var(--sgp-accent-deep));box-shadow:inset 0 0 0 1px rgba(255,255,255,.28),0 0 0 4px var(--sgp-accent-soft),0 8px 22px var(--sgp-accent-shadow)}',
    '.sg-mark svg{stroke:var(--sgp-accent-text)}',
    '.sg-brand b{font-family:var(--sgp-display);font-weight:var(--sgp-name-weight,700);font-size:20px;letter-spacing:0}',
    '.sg-brand small{margin-top:2px;color:var(--sg-accent);font-size:11px;font-weight:700;letter-spacing:.2em;text-transform:uppercase}',
    '.sg-dots i{background:rgba(255,255,255,.12)}',
    '.sg-dots i.on{box-shadow:0 0 10px var(--sgp-accent-shadow)}',
    '.sg-count{font-size:11px;letter-spacing:.18em;text-transform:uppercase}',
    '.sg-icon-btn{border-radius:10px;background:rgba(255,255,255,.03)}',
    /* the card: an invitation - a gold hairline, a fine inner frame, a soft top light */
    '.sg-card{position:relative;border-radius:18px;padding:clamp(30px,3.1vw,46px);background:linear-gradient(180deg,rgba(255,255,255,.04),rgba(255,255,255,0) 38%),var(--sgp-panel);border:1px solid var(--sgp-edge2);box-shadow:0 34px 90px rgba(0,0,0,.6),inset 0 1px 0 rgba(255,255,255,.06);-webkit-backdrop-filter:none;backdrop-filter:none}',
    '.sg-card::before{content:"";position:absolute;inset:9px;border:1px solid var(--sgp-tint);border-radius:11px;pointer-events:none}',
    '.sg-card > *{position:relative}',
    '.sg-card .sg-btn-big{margin-top:30px}',
    /* buttons: gold for the one thing to do, quiet outlines for the rest */
    '.sg-btn{border-radius:12px;border-color:var(--sg-line);background:rgba(255,255,255,.03);letter-spacing:.01em}',
    '.sg-btn:hover{background:rgba(255,255,255,.07);border-color:var(--sgp-edge2)}',
    '.sg-btn-primary{background:linear-gradient(180deg,var(--sgp-accent-hi),var(--sgp-accent));border-color:var(--sg-accent);color:var(--sgp-accent-text);box-shadow:0 16px 38px var(--sgp-accent-shadow),inset 0 1px 0 rgba(255,255,255,.35)}',
    '.sg-btn-primary:hover{background:var(--sgp-accent-hi)}',
    '.sg-btn-big{min-height:68px;border-radius:14px;font-family:var(--sgp-name-font);font-weight:var(--sgp-name-weight,700);font-size:21px;letter-spacing:.005em}',
    '.sg-link{color:var(--sg-muted);text-decoration-color:var(--sgp-edge2)}',
    '.sg-link:hover{color:var(--sg-accent)}',
    '.sg-key-ok{background:var(--sg-accent);border-color:var(--sg-accent);color:var(--sgp-accent-text)}',
    '.sg-key-ok:hover{background:var(--sg-accent-hi)}',
    '.sg-key{border-radius:14px}',
    '.sg-dialog,.sg-pin-box{border-radius:18px;background:var(--sgp-panel);border:1px solid var(--sgp-edge2)}',
    /* the document under a spotlight; the signatory's place glows gold with a small label */
    '.sg-art::before{content:"";position:absolute;left:50%;top:50%;width:118%;height:118%;transform:translate(-50%,-50%);background:radial-gradient(closest-side,var(--sgp-tint),rgba(0,0,0,0));pointer-events:none}',
    '.sg-sheet{border-radius:2px;box-shadow:0 44px 110px rgba(0,0,0,.72),0 0 0 1px rgba(255,255,255,.05)}',
    '.sg-field{border-radius:5px;box-shadow:0 0 0 2px var(--sg-accent),0 0 26px 4px var(--sgp-accent-shadow);background:var(--sgp-tint);animation-name:sg-glow-ev}',
    '.sg-field-tag{padding:7px 14px;border-radius:8px;background:var(--sgp-panel);border:1px solid var(--sg-accent);color:var(--sg-accent);font-size:11px;font-weight:700;letter-spacing:.18em;text-transform:uppercase;box-shadow:0 10px 26px rgba(0,0,0,.45)}',
    '.sg-field-tag::after{content:"";position:absolute;left:50%;top:100%;width:8px;height:8px;margin:-4px 0 0 -4px;transform:rotate(45deg);background:var(--sgp-panel);border-right:1px solid var(--sg-accent);border-bottom:1px solid var(--sg-accent)}',
    '.sg-field.sg-below .sg-field-tag::after{top:auto;bottom:100%;margin:0 0 -4px -4px;transform:rotate(225deg)}',
    '.sg-page-label{font-size:11px;letter-spacing:.2em;text-transform:uppercase}',
    /* the note that the signing area moves */
    '.sg-move{display:flex;align-items:center;gap:14px;margin-top:18px;padding:14px 16px;border-radius:12px;border:1px solid var(--sg-line);background:rgba(255,255,255,.025);color:var(--sg-muted);font-size:14px;line-height:1.45;text-align:left}',
    '.sg-move svg{flex:none;box-sizing:content-box;width:16px;height:16px;padding:8px;border-radius:50%;border:1px solid var(--sgp-edge2);color:var(--sg-accent)}',
    '.sg-move b{display:block;color:var(--sg-text);font-weight:600}',
    '.sg-wait{border-radius:12px;border:1px solid var(--sg-line);background:rgba(255,255,255,.025)}',
    '.sg-pulse{box-shadow:0 0 0 0 var(--sgp-accent-shadow);animation-name:sg-ping-ev}',
    /* review: the signature on paper in a gold frame, the page beside it */
    '.sg-review-head .sg-title{margin-top:14px}',
    '.sg-review-head .sg-sub{margin-top:10px}',
    '.sg-figure .sg-zoom{border-radius:10px;box-shadow:0 0 0 1px var(--sgp-edge2),0 0 0 9px rgba(255,255,255,.025),0 0 0 10px var(--sgp-tint),0 44px 100px rgba(0,0,0,.7),0 0 80px var(--sgp-tint)}',
    '.sg-figure .sg-full{border-radius:3px;box-shadow:0 22px 60px rgba(0,0,0,.65),0 0 0 1px rgba(255,255,255,.06)}',
    '.sg-figure .sg-full-wrap span{color:var(--sg-faint);font-size:11px;font-weight:700;letter-spacing:.2em;text-transform:uppercase}',
    '.sg-actions .sg-btn{min-width:230px}',
    '.sg-actions .sg-btn-primary{min-width:360px}',
    /* thanks: a gold seal, the name in the serif */
    '.sg-ring{width:124px;height:124px;background:radial-gradient(circle at 32% 26%,var(--sgp-accent-hi),var(--sgp-accent) 58%,var(--sgp-accent-deep));color:var(--sgp-accent-text);box-shadow:inset 0 0 0 1px rgba(255,255,255,.3),0 0 0 10px var(--sgp-accent-soft),0 0 0 11px var(--sgp-edge2),0 26px 70px var(--sgp-accent-shadow)}',
    '.sg-ring svg{stroke:currentColor}',
    '.sg-center .sg-title{margin-top:6px}',
    '.sg-handover{border-radius:14px;background:var(--sgp-panel);border:1px solid var(--sgp-edge2)}',
    '.sg-handover svg{color:var(--sg-accent)}',
    '.sg-handover span{font-size:11px;font-weight:700;letter-spacing:.2em;text-transform:uppercase}',
    '.sg-handover b{margin-top:4px;font-size:32px}',
    '.sg-person{border-radius:12px}',
    '.sg-initials{border-radius:50%;background:transparent;border:1px solid var(--sgp-edge2);color:var(--sg-accent);font-family:var(--sgp-name-font);font-weight:var(--sgp-name-weight,700);font-size:17px}',
    '.sg-person[disabled] .sg-initials{background:var(--sgp-accent-soft);color:var(--sg-accent)}',
    '.sg-message-icon{border-radius:50%;border-color:var(--sgp-edge2);color:var(--sg-accent)}',
    '.sg-veil{background:radial-gradient(80% 70% at 50% 40%,var(--sgp-accent-soft),rgba(0,0,0,.94) 70%),rgba(0,0,0,.9)}',
    /* moments: each view's words rise in one after another, a name settles like a title card, the gold rule draws
       itself, a soft light passes over the page; the seal stamps down with gold sparks (Reduce motion: all still) */
    '.sg-card > *,.sg-review-head > *,.sg-center > *,.sg-choose-head > *,.sg-message > :not(.sg-spinner){animation:sg-rise .75s cubic-bezier(.2,.8,.2,1) backwards}',
    '.sg-card > :nth-child(2),.sg-review-head > :nth-child(2),.sg-center > :nth-child(2),.sg-message > :nth-child(2){animation-delay:.08s}',
    '.sg-card > :nth-child(3),.sg-review-head > :nth-child(3),.sg-center > :nth-child(3),.sg-message > :nth-child(3){animation-delay:.18s}',
    '.sg-card > :nth-child(4),.sg-center > :nth-child(4),.sg-message > :nth-child(4){animation-delay:.28s}',
    '.sg-card > :nth-child(5),.sg-center > :nth-child(5){animation-delay:.38s}',
    '.sg-card > :nth-child(6),.sg-center > :nth-child(6){animation-delay:.46s}',
    '.sg-card > :nth-child(n+7){animation-delay:.54s}',
    '.sg-card .sg-name,.sg-center > .sg-title{animation:sg-name-in 1.15s .1s cubic-bezier(.2,.8,.2,1) backwards}',
    '.sg-card > .sg-orn{transform-origin:0 50%;animation:sg-rule 1.1s .3s cubic-bezier(.2,.8,.2,1) backwards}',
    '.sg-figure,.sg-review-foot{animation:sg-rise .8s .2s cubic-bezier(.2,.8,.2,1) backwards}',
    '.sg-review-foot{animation-delay:.35s}',
    '.sg-sheet::after{content:"";position:absolute;inset:0;z-index:1;pointer-events:none;background:linear-gradient(105deg,rgba(0,0,0,0) 38%,var(--sgp-accent-glow) 50%,rgba(0,0,0,0) 62%) no-repeat;background-size:260% 100%;mix-blend-mode:multiply;animation:sg-sweep 1.9s .6s ease-in-out both}',
    '.sg-sheet::before{content:"";position:absolute;left:7%;right:7%;bottom:-50px;height:52px;z-index:-1;pointer-events:none;background:radial-gradient(closest-side,rgba(0,0,0,.72),rgba(0,0,0,0))}',
    '.sg-ring{position:relative;animation:sg-stamp .8s cubic-bezier(.2,1.25,.35,1) backwards}',
    '.sg-burst{position:absolute;left:50%;top:50%;width:0;height:0;pointer-events:none}',
    '.sg-burst i{position:absolute;left:-1.5px;top:-7px;width:3px;height:14px;border-radius:2px;background:var(--sg-accent);box-shadow:0 0 8px var(--sgp-accent-shadow);opacity:0;transform:rotate(var(--a)) translateY(-60px) scaleY(.3);animation:sg-spark 1.05s .38s cubic-bezier(.15,.75,.25,1) both}',
    '.sg-ambience{position:fixed;inset:0;overflow:hidden;pointer-events:none}',
    '.sg-ambience i{position:absolute;left:var(--x);top:var(--y);width:var(--s);height:var(--s);margin:calc(var(--s) / -2) 0 0 calc(var(--s) / -2);border-radius:50%;background:radial-gradient(circle,var(--sgp-accent-glow),rgba(0,0,0,0) 68%);opacity:var(--o);animation:sg-drift var(--d) ease-in-out var(--dl) infinite alternate}',
    /* the welcome (and Now signing): no box - the name stands on the stage like a title card, a gold pen swash writes
       itself in under it, a fine gold line at the left holds the block together, the gold button catches the light once */
    '@media (min-width:921px) and (min-aspect-ratio:1/1){.sg-stagewrap{grid-template-columns:minmax(0,1fr) minmax(380px,520px);gap:clamp(30px,4vw,72px)}}',
    '.sg-stagewrap > .sg-card{background:none;border:0;border-radius:0;box-shadow:none;padding:12px 0 12px clamp(28px,2.6vw,44px);overflow:visible}',
    '.sg-stagewrap > .sg-card::before{inset:6% auto 6% 0;width:1px;border:0;border-radius:0;background:linear-gradient(180deg,rgba(0,0,0,0),var(--sgp-accent-shadow) 18%,var(--sgp-accent-shadow) 82%,rgba(0,0,0,0))}',
    '.sg-stagewrap .sg-name{margin-top:20px;font-size:clamp(46px,4.5vw,76px);line-height:1.02}',
    '.sg-swash{display:block;width:min(100%,420px);height:24px;margin:12px 0 0 -2px;overflow:visible;clip-path:inset(-30% 100% -30% 0);filter:drop-shadow(0 0 8px var(--sgp-accent-shadow))}',
    '.sg-card > .sg-swash{animation:sg-ink 1.25s .5s cubic-bezier(.6,0,.25,1) forwards}',
    '.sg-stagewrap .sg-role{margin-top:16px}',
    '.sg-stagewrap .sg-btn-big{margin-top:34px}',
    '.sg-stagewrap .sg-btn-primary{position:relative;overflow:hidden}',
    '.sg-stagewrap .sg-btn-primary::after{content:"";position:absolute;inset:0;pointer-events:none;background:linear-gradient(105deg,rgba(255,255,255,0) 38%,rgba(255,255,255,.5) 50%,rgba(255,255,255,0) 62%) no-repeat;background-size:260% 100%;background-position:135% 0;animation:sg-sheen 1.5s 1.5s ease-in-out both}',
    '.sg-stagewrap .sg-move{margin-top:24px;padding:0;border:0;border-radius:0;background:none;gap:12px;font-size:14px;color:var(--sg-muted)}',
    '.sg-stagewrap .sg-move svg{padding:7px}',
    '.sg-move b{display:inline;margin-right:4px}',
    '.sg-links{display:flex;flex-wrap:wrap;align-items:center;gap:6px 16px;margin-top:22px}',
    '.sg-links .sg-link{margin:0;padding:6px 0;min-height:0;font-size:15px}',
    '.sg-dotsep{display:block;width:4px;height:4px;border-radius:50%;background:var(--sg-accent);opacity:.6}',
    '.sg-stagewrap .sg-wait{margin-top:28px}',
    '@keyframes sg-ink{to{clip-path:inset(-30% 0 -30% 0)}}',
    '@keyframes sg-sheen{from{background-position:135% 0}to{background-position:-35% 0}}',
    '@keyframes sg-rise{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:none}}',
    '@keyframes sg-name-in{from{opacity:0;letter-spacing:.08em;filter:blur(6px)}to{opacity:1;letter-spacing:0;filter:blur(0)}}',
    '@keyframes sg-rule{from{opacity:0;transform:scaleX(0)}to{opacity:1;transform:scaleX(1)}}',
    '@keyframes sg-sweep{from{background-position:135% 0}to{background-position:-35% 0}}',
    '@keyframes sg-stamp{0%{opacity:0;transform:scale(1.7)}55%{opacity:1;transform:scale(.93)}78%{transform:scale(1.03)}100%{opacity:1;transform:scale(1)}}',
    '@keyframes sg-spark{0%{opacity:0;transform:rotate(var(--a)) translateY(-62px) scaleY(.3)}22%{opacity:1}100%{opacity:0;transform:rotate(var(--a)) translateY(-124px) scaleY(1)}}',
    '@keyframes sg-drift{from{transform:translate3d(0,0,0)}to{transform:translate3d(var(--dx),var(--dy),0)}}',
    '@keyframes sg-ping-ev{0%{box-shadow:0 0 0 0 var(--sgp-accent-shadow)}80%,100%{box-shadow:0 0 0 12px rgba(0,0,0,0)}}',
    '@keyframes sg-glow-ev{0%,100%{box-shadow:0 0 0 2px var(--sg-accent),0 0 18px 2px var(--sgp-accent-glow)}50%{box-shadow:0 0 0 2px var(--sg-accent-hi),0 0 34px 8px var(--sgp-accent-shadow)}}'
  ].join('\n');
  var SG_FROM_SGP = { '--sg-bg': '--sgp-bg', '--sg-panel': '--sgp-panel', '--sg-panel-2': '--sgp-panel2', '--sg-glass': '--sgp-glass', '--sg-glass-strong': '--sgp-bar-bg',
    '--sg-line': '--sgp-edge', '--sg-line-2': '--sgp-edge2', '--sg-text': '--sgp-text', '--sg-strong': '--sgp-text', '--sg-muted': '--sgp-text2', '--sg-faint': '--sgp-text3',
    '--sg-accent': '--sgp-accent', '--sg-accent-hi': '--sgp-accent-hi', '--sg-accent-soft': '--sgp-accent-soft' };
  var paletteKey = '';
  function wearPalette(st) {
    var P = SS.SignPad && SS.SignPad.palette;
    if (!st || !P) return;
    if (SS.SignPad.faces) SS.SignPad.faces();          // the look's bold face, from the app's own files
    var p = P(st), key = JSON.stringify(p), r = document.documentElement.style;
    if (key === paletteKey) return;
    paletteKey = key;
    Object.keys(p).forEach(function (k) { r.setProperty(k, p[k]); });          // the field stage and the rules above
    Object.keys(SG_FROM_SGP).forEach(function (k) { r.setProperty(k, p[SG_FROM_SGP[k]]); });
    if (!document.getElementById('sg-event-style')) {
      var s = document.createElement('style');
      s.id = 'sg-event-style';
      s.textContent = EVENT_CSS;
      (document.head || document.documentElement).appendChild(s);
      ambience();
    }
  }
  // A few soft pools of the accent drifting slowly behind everything, like stage light (transforms only, so the
  // graphics card moves them; still with Reduce motion).
  function ambience() {
    if (document.querySelector('.sg-ambience')) return;
    var a = el('div', 'sg-ambience');
    a.setAttribute('aria-hidden', 'true');
    [[8, 18, 340], [22, 74, 240], [41, 8, 170], [58, 86, 400], [74, 26, 280], [88, 64, 210], [95, 10, 150], [33, 46, 130], [66, 52, 190]].forEach(function (p, i) {
      var s = el('i');
      s.style.cssText = '--x:' + p[0] + '%;--y:' + p[1] + '%;--s:' + p[2] + 'px;--o:' + (0.26 + (i % 3) * 0.11).toFixed(2) + ';--d:' + (19 + i * 3) + 's;--dl:-' + (i * 2.3).toFixed(1) +
        's;--dx:' + ((i % 2 ? 1 : -1) * (30 + i * 6)) + 'px;--dy:' + ((i % 3 ? -1 : 1) * (24 + i * 5)) + 'px';
      a.appendChild(s);
    });
    document.body.insertBefore(a, document.body.firstChild);
  }

  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function button(cls, label, icon, onClick) {
    var b = el('button', cls);
    b.type = 'button';
    if (icon) b.insertAdjacentHTML('beforeend', ICON[icon]);
    b.appendChild(el('span', '', label));
    if (onClick) b.addEventListener('click', onClick);
    return b;
  }
  function trim(x) { return x == null ? '' : String(x).trim(); }
  function titleOf(s) { return [s.title, s.org].map(trim).filter(Boolean).join(', '); }
  function initials(name) {
    var p = trim(name).split(/\s+/).filter(function (w) { return /^\p{L}/u.test(w); });
    if (!p.length) return '?';
    return ((p[0][0] || '') + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase();
  }
  function unsigned(st) { return M.signingList(st).filter(function (s) { return !s.signature; }); }
  function docWord(st) { return st.event && st.event.kind === 'certificate' ? 'certificate' : 'document'; }
  // sign-polish-2026-11-30 (B): people on other pages still to sign: the page is complete, not the signing.
  function othersWait(st) { var on = M.signingList(st); return M.list(st).some(function (s) { return !s.signature && on.indexOf(s) < 0; }); }

  var project = U.qs('project', '');
  var channel = U.qs('channel', 'live') === 'rehearsal' ? 'rehearsal' : 'live';
  var mode = U.qs('mode', 'kiosk') === 'tablet' ? 'tablet' : 'kiosk';
  var KIOSK = mode === 'kiosk';
  document.documentElement.classList.add('sg-mode-' + mode);
  var bodyEl = $('sg-body');

  var v = {
    step: '', key: '', pad: null, review: null, thanks: null, chooser: false, query: '',
    starting: null, startTimer: 0, claiming: null, keypad: null, exited: false, taps: [], thanksTimer: 0
  };
  var store = null;

  function mountProgramme() {
    const picture = document.createElement('section');
    picture.className = 'sg-programme';
    picture.setAttribute('aria-label', 'Programme');
    const canvas = document.createElement('canvas');
    const status = el('span', 'sg-programme-status', 'Waiting for Sign Programme');
    status.setAttribute('role', 'status');
    picture.append(canvas, status);
    document.body.prepend(picture);
    // sign-polish-2026-11-30 (F): the guest screen's CSS lays the scene beside the card on a landscape screen; this
    // class tells it the Programme monitor is here (no :has() on the page root).
    document.documentElement.classList.add('sg-programme-on');
    const bus = window.BroadcastChannel && new BroadcastChannel('showave-sign-programme-v2:' + project + ':' + channel);
    const ctx = canvas.getContext('2d', {alpha:false});
    let source = null, stamp = null, pending = null, sent = 0, last = 0;
    let native = null, sceneId = null, displayed = false;
    // While the pad is open it shows the signatory's own scene (sign-live-scene-2026-11-28): the monitor under it is
    // asked for a new frame once a second only, so it is current when the pad closes.
    function releaseNative() {
      if (native) native.dispose();
      native = null;
    }
    function draw(frame) {
      if (canvas.width !== frame.width || canvas.height !== frame.height) {
        canvas.width = frame.width; canvas.height = frame.height;
      }
      ctx.drawImage(frame, 0, 0);
      status.hidden = displayed = true;
    }
    function clear() {
      if (displayed) ctx.clearRect(0, 0, canvas.width, canvas.height);
      source = stamp = null;
      displayed = false;
      status.hidden = false;
    }
    function request() {
      if (document.hidden) return;
      const now = performance.now();
      const state = store?.state, scene = state && M.liveScene(state);
      if (sceneId !== (scene?.id || null)) {
        clear(); releaseNative(); last = 0; pending = null; sceneId = scene?.id || null;
      }
      if (!last || now - last > 2500) {
        if (source !== null) clear();
        if (scene?.type === 'signing') {
          if (!native) native = new SS.Programme({store, follow:'scene', scene:scene.id, audio:false, advance:false});
          if (native.render(now) || !displayed) draw(native.el);
        } else if (displayed) clear();
      }
      if (!bus || !scene) return;
      if (pending && now - sent < 1500) return;
      if (v.pad && now - sent < 1000) return;
      sent = now;
      pending = U.uid('frame');
      bus.postMessage({type:'request', request:pending, source, stamp});
    }
    if (bus) bus.onmessage = ({data}) => {
      if (data?.type !== 'programme') return;
      const bitmap = data.bitmap;
      try {
        if (data.request !== pending || data.offline || data.scene !== store?.state?.settings.scene) return;
        if (!bitmap && (!source || data.source !== source)) return;
        pending = null;
        if (bitmap) {
          draw(bitmap); releaseNative();
          source = data.source; stamp = data.stamp;
        }
        last = performance.now();
        status.hidden = source !== null;
      } finally { bitmap?.close(); }
    };
    const timer = setInterval(request, 66);
    document.addEventListener('visibilitychange', request);
    window.addEventListener('pagehide', event => {
      if (event.persisted) return;
      clearInterval(timer);
      bus?.close(); releaseNative();
    }, {once:false});
    request();
  }
  if (KIOSK && project) mountProgramme();


  /* ---------------------------------------------------------------- the scene the signatory signs on
     (sign-live-scene-2026-11-28) The Sign workspace on this computer says which designed scene the signatory signs on
     and where (openlive-signing-studio.js serveKioskScene) and, while the pad is open, sends the picture of that scene
     as Sign's Studio paints it now (when it changed, up to five times a second): the pad draws it behind the ink
     (SignPad opts.scene). Asked ahead for the person about to sign, so the pad opens on the scene. An answer is kept
     until a newer one comes. Nothing answering on this computer (another computer, the workspace closed): the page. */
  var padScene = (function () {
    if (!KIOSK || !project || !window.BroadcastChannel) return null;
    var bus = new BroadcastChannel('showave-sign-scene-v1:' + project + ':' + channel), me = U.uid('guest');
    var pic = document.createElement('canvas'), pctx = pic.getContext('2d'), known = {}, picFor = '', stamp = 0, pending = null, sent = 0, firstAsk = 0, heard = false;
    bus.onmessage = function (e) {
      var d = e.data;
      if (!d || d.type !== 'scene' || d.request !== pending) { if (d && d.bitmap) d.bitmap.close(); return; }
      pending = null; heard = true;
      var info = d.info && d.info.id && !d.noPicture ? d.info : null;     // a scene whose picture cannot come here: the page
      known[d.signer] = info;
      if (d.bitmap) {
        if (pic.width !== d.bitmap.width || pic.height !== d.bitmap.height) { pic.width = d.bitmap.width; pic.height = d.bitmap.height; }
        pctx.drawImage(d.bitmap, 0, 0);
        d.bitmap.close();
        picFor = d.signer + '|' + (info && info.id); stamp++;
      }
    };
    function ask() {
      var st = store && store.state;
      if (!st || document.hidden) return;
      var who = v.pad ? v.pad.signerId : st.session ? st.session.signerId : (unsigned(st)[0] || {}).id;
      if (!who) return;
      var now = performance.now();
      if (pending && now - sent < 1500) return;
      if (now - sent < (v.pad ? 200 : 1000)) return;
      pending = U.uid('scene'); sent = now; firstAsk = firstAsk || now;
      try { bus.postMessage({ type: 'scene-request', request: pending, signer: who, picture: !!v.pad, from: me }); } catch (e) { pending = null; }
    }
    var timer = setInterval(ask, 100);
    window.addEventListener('pagehide', function (e) { if (e.persisted) return; clearInterval(timer); try { bus.close(); } catch (x) { /* closed */ } });
    return {
      // undefined: not known yet; null: no designed scene (the page)
      find: function (signerId) {
        if (Object.prototype.hasOwnProperty.call(known, signerId)) return known[signerId];
        return !heard && firstAsk && performance.now() - firstAsk > 3000 ? null : undefined;
      },
      draw: function (ctx, r, id, dpr, signerId) { if (picFor !== signerId + '|' + id || !pic.width) return false; ctx.drawImage(pic, r.x, r.y, r.w, r.h); return true; },
      stamp: function () { return stamp; }
    };
  })();


  /* ---------------------------------------------------------------- the scene on the guest screen
     (sign-event-look-2026-11-18. The user, 2026-11-18: "the background blur of the guest screen should be the scene
     itself", and, after seeing their own pictures as scenes: "what ever the user designs, should also reflect to the
     guest screen window".)

     The picture of the scene that is live for the audience:
       from Broadcast itself, where this window can reach it: a guest window opened from Sign inside SHOWAVE on the
         same computer takes Broadcast's own Programme picture, the way the audience window does (signing-output.html).
         It holds everything the operator put in the scene: their pictures, cameras and films too;
       from the project's record otherwise (a tablet on the network): the scene's Sign layers (backdrop, event title,
         signatories, page), each where the operator placed it, on the look's charcoal; one of Sign's own scenes as the
         Sign programme draws it. What Sign cannot draw there (the operator's own picture, a camera, a film, the motion
         of the celebration) is left out.

     Two uses:
       behind every view, out of focus and held down (a white page comes out as a dim one, what is dark stays as it
         is), in place of the look's own pools of light, so the words of the guest screen read over any scene. It is
         out of focus in the picture itself, once per painting, not by a filter the browser would run on every frame;
       in focus, where the guest screen used to show the document's page (the welcome card, the wait, the review's
         small picture), when the scene on air is one the operator designed in Broadcast and holds the signatory's
         piece: the signatory sees the screen the audience sees, with "Your signature goes here" on their own piece.
         With one of Sign's own scenes on air, or a designed scene without their piece, the page is shown as before.
         The signature is still written into the signatory's own field of the document: the record is unchanged.

     The picture is painted again only when it changed, four times a second at most (with live ink on a sheet: as the
     ink arrives), and not at all while the signing pad covers the screen or the page is hidden. It reads the
     connection this screen already has. */
  var sceneBack = (function () {
    var W = 640, H = 360, FW = 1280, FH = 720, SOFT = 6, canvas = null, ctx = null, sharp = null, sctx = null, hold = null, hctx = null, steps = [], focus = '';
    var want = null, layers = [], built = '', loading = null, asking = false, timer = 0, shown = false, designed = false, wasDesigned = false;
    var stale = true, softStale = false, stamp = -1, paints = 0;
    function sourceReady() {
      if (window.OpenLiveSigningSource && window.OpenLiveSigningSource.useStore) return Promise.resolve(true);
      if (!loading) loading = new Promise(function (resolve) {
        var s = document.createElement('script');
        s.src = 'openlive-signing-source.js';
        s.onload = function () { resolve(!!(window.OpenLiveSigningSource && window.OpenLiveSigningSource.useStore)); };
        s.onerror = function () { loading = null; resolve(false); };
        (document.head || document.documentElement).appendChild(s);
      });
      return loading;
    }
    // The Sign layers of the live scene, from the bottom of the stack to the top: [{config, t, fit}].
    function wanted(st) {
      var sc = st && st.settings && st.settings.scene ? M.scene(st, st.settings.scene) : null, out = [];
      var whole = { x: 0, y: 0, w: 1, h: 1, rotation: 0 };
      if (!sc) return out;
      if (sc.type !== 'composed') {
        if (sc.type === 'title' || sc.type === 'signing' || sc.type === 'showcase') out.push({ config: { follow: 'scene', scene: sc.id }, t: whole, fit: 'contain' });
        return out;
      }
      var scene = (sc.compose && sc.compose.scene) || {}, slots = scene.slots || [], bind = (sc.compose && sc.compose.bind) || [];
      var table = (st.settings.compose && st.settings.compose.sources) || {};
      var order = (scene.freeOrder || []).filter(function (k) { return /^source:\d+$/.test(k); }).map(function (k) { return +k.slice(7); });
      slots.forEach(function (_, i) { if (order.indexOf(i) < 0) order.push(i); });
      order.forEach(function (i) {
        var slot = slots[i], src = slot && table[bind[i]], cfg = src && src.type === 'signing' && src.config;
        if (!cfg || slot.hidden || cfg.layer === 'celebration') return;
        // A scene never shows itself: a layer that follows the live Sign scene would be this very scene again.
        if ((cfg.layer || 'programme') === 'programme' && !(cfg.follow === 'scene' && cfg.scene)) return;
        var t = slot.transform || whole;
        out.push({ config: cfg, t: { x: +t.x || 0, y: +t.y || 0, w: +t.w || 1, h: +t.h || 1, rotation: +t.rotation || 0 }, fit: slot.outputFit || 'contain' });
      });
      return out;
    }
    // Broadcast's own Programme picture, where this window was opened from Sign inside SHOWAVE on the same computer
    // (the audience window takes it the same way). -> {canvas, width, height, stamp} or null.
    function onAir() {
      try {
        // Sign's own Studio when Sign runs one (sign-own-studio-2026-11-22); else the SHOWAVE window's Broadcast.
        var o = window.opener, os = null;
        try { os = o && !o.closed && o.ShowaveSigning && o.ShowaveSigning.ownStudio ? o.ShowaveSigning.ownStudio.host() : null; } catch (e) { os = null; }
        var h = os || (o && !o.closed && o.parent ? o.parent.OpenLiveWorkspaceHost : null);
        if (!h || typeof h.getFrame !== 'function') return null;
        var f = h.getFrame('broadcast'), b = f && f.contentWindow && f.contentWindow.OpenLiveSignBridge, info = b && b.version === 1 ? b.frameInfo() : null;
        return info && info.canvas && info.width > 0 && info.height > 0 ? info : null;
      } catch (e) { return null; }
    }
    function drop() { layers.forEach(function (l) { try { l.rt.dispose(); } catch (e) { /* released */ } }); layers = []; built = ''; }
    // A layer whose settings did not change keeps its picture; only its place is taken anew.
    function build(list) {
      var SG = window.OpenLiveSigningSource, old = layers, next = [];
      SG.useStore(store);
      list.forEach(function (item) {
        var l = { config: item.config, t: item.t, fit: item.fit, key: JSON.stringify(item.config) }, at = -1;
        old.some(function (o, i) { if (o && o.key === l.key) { at = i; return true; } return false; });
        if (at >= 0) { l.rt = old[at].rt; old[at] = null; }
        else { try { l.rt = SG.create(Object.assign({}, l.config, { project: project, channel: channel })); } catch (e) { return; } }
        next.push(l);
      });
      old.forEach(function (o) { if (o) { try { o.rt.dispose(); } catch (e) { /* released */ } } });
      layers = next;
      stale = true;
    }
    function sheet(w, h) { var c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
    // The picture behind the views, from the scene in focus. Out of focus: by the canvas's own filter or, where a
    // canvas has none, by halving the picture three times and doubling it back. It is drawn a little over the edges,
    // so no edge of the picture fades. Then the bright parts are held down: out = in - 0.6 x in x in, which brings
    // white out at 0.4 of itself and leaves what is dark as it is.
    function soften(bg) {
      var ox = W * 0.06, oy = H * 0.06, from = sharp, i, s;
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
      if (focus === 'filter') {
        ctx.filter = 'blur(' + SOFT + 'px) saturate(1.06)';
        ctx.drawImage(sharp, -ox, -oy, W + 2 * ox, H + 2 * oy);
        ctx.filter = 'none';
      } else {
        for (i = 0; i < 3; i++) { s = steps[i] || (steps[i] = sheet(W >> (i + 1), H >> (i + 1))); s.getContext('2d').drawImage(from, 0, 0, s.width, s.height); from = s; }
        for (i = 1; i >= 0; i--) { steps[i].getContext('2d').drawImage(from, 0, 0, steps[i].width, steps[i].height); from = steps[i]; }
        ctx.drawImage(from, -ox, -oy, W + 2 * ox, H + 2 * oy);
      }
      hctx.globalCompositeOperation = 'copy'; hctx.drawImage(canvas, 0, 0);
      hctx.globalCompositeOperation = 'multiply'; hctx.drawImage(canvas, 0, 0);
      hctx.fillStyle = 'rgb(153,153,153)'; hctx.fillRect(0, 0, W, H);
      ctx.globalCompositeOperation = 'difference';
      if (ctx.globalCompositeOperation === 'difference') ctx.drawImage(hold, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
    }
    // info: Broadcast's own picture, or null to draw the scene's Sign layers from the record. quick: only the scene in
    // focus and the sheets that show it (live ink); the picture behind the views follows at the next full painting.
    function paint(info, quick) {
      if (!canvas) {
        canvas = sheet(W, H);
        canvas.className = 'sg-scene'; canvas.setAttribute('aria-hidden', 'true');
        var shade = el('div', 'sg-scene-shade');
        shade.setAttribute('aria-hidden', 'true');
        document.body.insertBefore(shade, document.body.firstChild);
        document.body.insertBefore(canvas, shade);
        ctx = canvas.getContext('2d');
        sharp = canvas.sharp = sheet(FW, FH); sctx = sharp.getContext('2d');   // the scene in focus (the sheets show it; the tests read it)
        hold = sheet(W, H); hctx = hold.getContext('2d');
        focus = typeof ctx.filter === 'string' ? 'filter' : 'steps';
        canvas.setAttribute('data-focus', focus);
      }
      var bg = getComputedStyle(document.documentElement).getPropertyValue('--sgp-bg').trim() || '#0E0D0B';
      sctx.setTransform(1, 0, 0, 1, 0, 0); sctx.globalAlpha = 1;
      sctx.fillStyle = bg;
      sctx.fillRect(0, 0, FW, FH);
      var any = false;
      if (info) {
        var fill = Math.max(FW / info.width, FH / info.height), iw = info.width * fill, ih = info.height * fill;
        try { sctx.drawImage(info.canvas, (FW - iw) / 2, (FH - ih) / 2, iw, ih); any = true; } catch (e) { /* not drawable yet */ }
      } else layers.forEach(function (l) {
        var pic = l.rt.el;
        if (!pic || pic.width < 8 || pic.height < 8) return;
        var bw = l.t.w * FW, bh = l.t.h * FH;
        var k = l.fit === 'stretch' ? 0 : l.fit === 'cover' ? Math.max(bw / pic.width, bh / pic.height) : Math.min(bw / pic.width, bh / pic.height);
        var dw = k ? pic.width * k : bw, dh = k ? pic.height * k : bh;
        sctx.save();
        sctx.translate(l.t.x * FW + bw / 2, l.t.y * FH + bh / 2);
        if (l.t.rotation) sctx.rotate(l.t.rotation * Math.PI / 180);
        if (l.fit === 'cover') { sctx.beginPath(); sctx.rect(-bw / 2, -bh / 2, bw, bh); sctx.clip(); }
        try { sctx.drawImage(pic, -dw / 2, -dh / 2, dw, dh); any = true; } catch (e) { /* not drawable yet */ }
        sctx.restore();
      });
      if (quick) softStale = true; else { soften(bg); softStale = false; }
      designed = any && !!want && want.composed;
      if (any !== shown) { shown = any; document.documentElement.classList.toggle('sg-has-scene', any); }
      stale = false;
      // For whoever looks into the page (and the tests): what the picture holds, where it came from, how often it was painted.
      canvas.setAttribute('data-layers', info ? 'broadcast' : layers.map(function (l) { return l.config.layer || 'programme'; }).join(' '));
      canvas.setAttribute('data-from', any ? (info ? 'broadcast' : 'record') : '');
      canvas.setAttribute('data-paints', String(++paints));
      sheets();
    }
    function hide() {
      if (shown) { shown = false; document.documentElement.classList.remove('sg-has-scene'); }
      designed = false;
      sheets();
    }
    function tick(quick) {
      if (!want || document.hidden || v.pad) return;
      var info = want.air ? onAir() : null;
      if (info) { if (stale || info.stamp !== stamp || (softStale && !quick)) { stamp = info.stamp; paint(info, quick); } return; }
      if (!want.list.length) { if (shown || designed) hide(); return; }
      if (built !== want.sig) {
        if (!(window.OpenLiveSigningSource && window.OpenLiveSigningSource.useStore)) {
          if (!asking) { asking = true; sourceReady().then(function (ok) { asking = false; if (ok) tick(); }); }
          return;
        }
        build(want.list); built = want.sig;
      }
      var changed = stale || (softStale && !quick);
      layers.forEach(function (l) { try { if (l.rt.renderFrame() === true) changed = true; } catch (e) { /* a layer that fails is left as it was */ } });
      if (changed) paint(null, quick);
    }
    function update(st) {
      var sc = st && st.settings && st.settings.scene ? M.scene(st, st.settings.scene) : null, list = wanted(st), cue = st && st.cue;
      var next = { sig: JSON.stringify(list), list: list, composed: !!(sc && sc.type === 'composed'),
        // Broadcast runs the picture (its Linked Take marks the cue): what is on its Programme is this scene.
        air: !!(sc && cue && cue.via === 'broadcast' && (cue.scene || null) === (st.settings.scene || null)) };
      if (want && want.sig === next.sig && want.air === next.air && want.composed === next.composed) return;
      var moved = !!want && want.sig !== next.sig;
      want = next; stale = true;
      if (!list.length && !next.air) { drop(); hide(); return; }
      // Another scene, or the same one with a piece moved: the place to sign moves with it.
      if (moved && designed) { try { drawSheets(); } catch (e) { /* no view yet */ } }
      // The place of a signature on a piece is the Sign source's own arithmetic: have it at hand, then lay the sheets out again.
      if (next.composed && !(window.OpenLiveSigningSource && window.OpenLiveSigningSource.pieceField)) sourceReady().then(function () { try { drawSheets(); } catch (e) { /* no view yet */ } });
      if (!timer) timer = setInterval(tick, 250);
      tick();
    }
    /* ---- the scene in focus, on the sheets ---- */
    // The place for a signatory's signature in the designed scene, in parts of the frame: on their own piece, else on
    // the piece for "whoever is signing". null when the scene on air holds no piece of theirs.
    function fieldOf(signerId, st) {
      var SG = window.OpenLiveSigningSource, s = st && st.signers && st.signers[signerId], own = null, any = null;
      if (!SG || !SG.pieceField || !s || !s.marker) return null;
      const list = KIOSK ? (M.liveScene(st)?.type === 'composed' ? wanted(st) : []) : (want?.composed ? want.list : []);
      list.forEach(function (l) { if (l.config.layer !== 'signatory') return; if (l.config.signer === signerId) own = own || l; else if (l.config.signer === 'session') any = any || l; });
      var l = own || any;
      if (!l) return null;
      var f = SG.pieceField(l.config.shape, (s.signature && s.signature.aspect) || s.marker.aspect || 3);
      // The frame is 16 wide and 9 high; a piece keeps its own shape inside its box.
      var bw = l.t.w * 16, bh = l.t.h * 9, ph = l.fit === 'stretch' ? bh : l.fit === 'cover' ? Math.max(bh, bw / f.aspect) : Math.min(bh, bw / f.aspect), pw = l.fit === 'stretch' ? bw : ph * f.aspect;
      var px = l.t.x * 16 + (bw - pw) / 2, py = l.t.y * 9 + (bh - ph) / 2;
      return { x: (px + f.x * pw) / 16, y: (py + f.y * ph) / 9, w: f.w * pw / 16, h: f.h * ph / 9 };
    }
    // Does this sheet show the scene (and not the page)? A designed scene is on air and, where the sheet is about one
    // signatory (the next to sign, or whoever is signing), it holds their piece.
    function onSheet(o, st) {
      var who = o.highlight || (o.ink && st && st.session ? st.session.signerId : null);
      o.scene = designed && (!who || !!fieldOf(who, st));
      return o.scene;
    }
    function paintSheet(o) {
      var c = o.canvas, g = c.getContext('2d');
      g.setTransform(1, 0, 0, 1, 0, 0);
      try { g.drawImage(sharp, 0, 0, c.width, c.height); } catch (e) { return; }
      o.sheet.classList.remove('sg-loading');
    }
    function fieldRect(signerId, rect, st) {
      var f = fieldOf(signerId, st);
      return f ? { x: rect.x + f.x * rect.w, y: rect.y + f.y * rect.h, w: f.w * rect.w, h: f.h * rect.h } : null;
    }
    // The review's small picture: the scene, with the signatory's piece framed in the accent.
    function paintFull(full) {
      var g = full.getContext('2d'), b = full._piece, accent = getComputedStyle(document.documentElement).getPropertyValue('--sg-accent').trim() || '#D9A441';
      g.setTransform(1, 0, 0, 1, 0, 0);
      try { g.drawImage(sharp, 0, 0, full.width, full.height); } catch (e) { return; }
      if (!b) return;
      var line = Math.max(2, full.width / 320);
      g.save(); g.strokeStyle = accent; g.lineWidth = line; g.shadowColor = accent; g.shadowBlur = line * 5;
      g.strokeRect((b.x - b.w * 0.06) * full.width, (b.y - b.h * 0.2) * full.height, b.w * 1.12 * full.width, b.h * 1.75 * full.height);
      g.restore();
    }
    // The sheets follow every painting; when a designed scene comes or goes they are laid out again (a scene is 16:9,
    // a page has the document's shape).
    function sheets() {
      if (designed !== wasDesigned) { wasDesigned = designed; try { drawSheets(); } catch (e) { /* no view yet */ } return; }
      if (!designed) return;
      Array.prototype.forEach.call(document.querySelectorAll('.sg-art'), function (a) { var o = a._sheet; if (o && o.scene) paintSheet(o); });
      var full = document.querySelector('.sg-full');
      if (full && full._scene) paintFull(full);
    }
    // Live ink arrived: a sheet that shows the scene follows it, once per frame of the screen.
    var liveRaf = 0;
    function live() {
      if (liveRaf || !designed || !document.querySelector('.sg-art')) return;
      liveRaf = requestAnimationFrame(function () { liveRaf = 0; tick(true); });
    }
    window.addEventListener('pagehide', function () { clearInterval(timer); timer = 0; drop(); });
    return { fieldOf: fieldOf, update: update, onSheet: onSheet, paintSheet: paintSheet, fieldRect: fieldRect, paintFull: paintFull, live: live, designed: function () { return designed; } };
  })();

  /* ---------------------------------------------------------------- feedback */
  var toastTimer = 0;
  function toast(msg, kind) {
    var t = $('sg-toast');
    t.textContent = msg;
    t.className = 'sg-toast sg-on' + (kind === 'error' ? ' sg-error' : kind === 'warn' ? ' sg-warn' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('sg-on'); }, kind === 'error' ? 6500 : 3800);
  }
  function confirmDialog(title, body, ok, cancel) {
    return new Promise(function (resolve) {
      var o = el('div', 'sg-overlay');
      var d = el('div', 'sg-dialog sg-glass');
      d.setAttribute('role', 'alertdialog');
      d.setAttribute('aria-modal', 'true');
      d.appendChild(el('h2', '', title));
      d.appendChild(el('p', '', body));
      var row = el('div', 'sg-dialog-row');
      var no = button('sg-btn', cancel || 'Cancel'), yes = button('sg-btn sg-btn-primary', ok || 'OK');
      row.appendChild(no); row.appendChild(yes); d.appendChild(row); o.appendChild(d);
      var done = function (val) { o.remove(); resolve(val); };
      no.addEventListener('click', function () { done(false); });
      yes.addEventListener('click', function () { done(true); });
      document.body.appendChild(o);
      no.focus();
    });
  }

  /* ---------------------------------------------------------------- the document sheet */
  // A page preview that fits its container; optional glowing field (highlight) and live ink (busy view).
  function sheetArt(pageId, opts) {
    opts = opts || {};
    var art = el('div', 'sg-art');
    var sheet = el('div', 'sg-sheet sg-loading');
    var c = el('canvas');
    c.setAttribute('role', 'img');
    c.setAttribute('aria-label', opts.alt || 'The document page');
    sheet.appendChild(c);
    var o = { pageId: pageId, sheet: sheet, canvas: c, highlight: opts.highlight || null, label: opts.label || '', alt: opts.alt || '' };
    if (opts.ink) { o.ink = el('canvas'); o.ink.setAttribute('aria-hidden', 'true'); sheet.appendChild(o.ink); }
    if (o.highlight) {
      o.glow = el('div', 'sg-field');
      o.glow.appendChild(el('span', 'sg-field-tag', opts.tag || 'Your signature goes here'));
      o.glow.hidden = true;
      sheet.appendChild(o.glow);
    }
    if (o.label) sheet.appendChild(el('div', 'sg-page-label', o.label));
    art.appendChild(sheet);
    art._sheet = o;
    return art;
  }
  function drawSheet(art) {
    var o = art._sheet, st = store && store.state;
    if (!o || !st || !M.page(st, o.pageId)) return;
    var r = art.getBoundingClientRect(), labelRoom = o.label ? 36 : 0;
    var aw = Math.max(80, r.width), ah = Math.max(60, r.height - labelRoom * 2);
    var onScene = sceneBack.onSheet(o, st), aspect = onScene ? 16 / 9 : M.docAspect(st, o.pageId), ph = Math.min(ah, aw / aspect), pw = ph * aspect;   // the page's own shape (sign-page-sizes)
    pw = Math.floor(pw); ph = Math.floor(ph);
    var sheet = o.sheet, dpr = Math.min(window.devicePixelRatio || 1, 2);
    sheet.style.width = pw + 'px';
    sheet.style.height = ph + 'px';
    var c = o.canvas;
    c.width = Math.max(1, Math.round(pw * dpr)); c.height = Math.max(1, Math.round(ph * dpr));
    o.rect = { x: 0, y: 0, w: pw, h: ph };
    o.dpr = dpr;
    var token = o.token = {};
    sheet.classList.toggle('sg-on-scene', !!onScene);
    c.setAttribute('aria-label', onScene ? 'The screen the audience sees' : o.alt || 'The document page');
    if (onScene) sceneBack.paintSheet(o);
    else SS.pageAssets(store, o.pageId).then(function (assets) {
      if (o.token !== token || !store.state) return;
      var ctx = c.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      C.renderSigned(ctx, store.state, o.pageId, o.rect, assets);
      sheet.classList.remove('sg-loading');
    });
    if (o.glow) {
      var s = st.signers[o.highlight];
      if (s && !s.signature && s.marker && s.marker.page === o.pageId) {
        var b = (onScene && sceneBack.fieldRect(o.highlight, o.rect, st)) || C.boxRect(s.marker, o.rect), g = o.glow.style;
        g.left = b.x + 'px'; g.top = b.y + 'px'; g.width = b.w + 'px'; g.height = b.h + 'px';
        o.glow.classList.toggle('sg-below', b.y < 46);
        o.glow.hidden = false;
      } else o.glow.hidden = true;
    }
    if (o.ink) {
      o.ink.width = c.width; o.ink.height = c.height;
      drawSheetInk(o);
    }
  }
  function drawSheetInk(o) {
    var st = store.state, ctx = o.ink.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, o.ink.width, o.ink.height);
    if (!st || !st.session || !o.rect || o.scene) return;
    ctx.setTransform(o.dpr, 0, 0, o.dpr, 0, 0);
    C.drawAutographs(ctx, st, o.pageId, o.rect, { confirmed: false, session: true, live: store.liveStrokes, lines: false });
  }
  function drawSheets() { Array.prototype.forEach.call(bodyEl.querySelectorAll('.sg-art'), drawSheet); }
  var inkRaf = 0;
  function redrawLiveInk() {
    if (inkRaf) return;
    inkRaf = requestAnimationFrame(function () {
      inkRaf = 0;
      Array.prototype.forEach.call(bodyEl.querySelectorAll('.sg-art'), function (a) { if (a._sheet && a._sheet.ink) drawSheetInk(a._sheet); });
    });
  }
  function pageLabel(st, pageId) {
    var pages = st.content.pages;
    if (pages.length < 2) return '';
    var i = M.pageIndex(st, pageId), p = pages[i];
    return (p && p.name ? p.name + ' · ' : '') + 'page ' + (i + 1) + ' of ' + pages.length;
  }
  // Everything a page preview depends on (not in-progress ink).
  function sheetKey(st, pageId) {
    var s = st.settings;
    return [JSON.stringify(M.page(st, pageId)), JSON.stringify(st.doc), JSON.stringify(st.event), s.darkness, s.ink, s.ownInk, s.captions, s.captionFont, s.fieldStyle,
      M.onPage(st, pageId).map(function (x) { var m = x.marker; return [x.id, x.name, x.title, x.org, x.placeholder ? 1 : 0, m.cx, m.cy, m.h, m.aspect, x.ink || '', x.signature ? x.signature.signedAt || 1 : 0].join(','); }).join(';')].join('|');
  }

  /* ---------------------------------------------------------------- views */
  function card(kicker, step) {
    var c = el('section', 'sg-card sg-glass');
    var meta = el('div', 'sg-card-meta');
    meta.appendChild(el('span', 'sg-kicker', kicker));
    if (step) meta.appendChild(el('span', 'sg-step', step));
    c.appendChild(meta);
    return c;
  }
  function message(kind, title, text, action) {
    var w = el('div', 'sg-message');
    if (kind === 'spinner') w.appendChild(el('div', 'sg-spinner'));
    else {
      var ic = el('div', 'sg-message-icon' + (kind === 'link' || kind === 'gone' ? ' sg-warn' : ''));
      ic.innerHTML = ICON[kind] || ICON.doc;
      w.appendChild(ic);
    }
    w.appendChild(el('h1', '', title));
    if (text) w.appendChild(el('p', '', text));
    if (action) w.appendChild(action);
    return w;
  }

  function viewWelcome(st, next) {
    var wrap = el('div', 'sg-stagewrap');
    wrap.appendChild(sheetArt(next.marker.page, { highlight: next.id, label: pageLabel(st, next.marker.page), alt: 'The document, with the place for ' + M.displayName(st, next) + ' highlighted' }));
    var here = M.signingList(st);
    var c = card('Next to sign', 'Signatory ' + (here.indexOf(next) + 1) + ' of ' + here.length);
    c.appendChild(el('h1', 'sg-name', M.displayName(st, next)));
    c.appendChild(swash());
    var t = titleOf(next);
    if (t) c.appendChild(el('p', 'sg-sub sg-role', t));
    c.appendChild(button('sg-btn sg-btn-primary sg-btn-big sg-btn-block', 'Begin signing', 'pen', function () { begin(next.id); }));
    // The signing area moves when the operator allows it (sign-positioning-2026-11-14): one quiet line says so, and "Choose
    // where to sign" opens the pad on the whole page to place it first (Cancel puts it back).
    var area = M.inkOptions ? M.inkOptions(st).area : 'field', links = el('div', 'sg-links');
    if (area !== 'field') {
      var note = el('div', 'sg-move'), say = el('div');
      note.innerHTML = ICON.grip;
      say.appendChild(el('b', '', area === 'anywhere' ? 'You choose where to sign.' : 'Sign anywhere on the page.'));
      say.appendChild(document.createTextNode(area === 'anywhere' ? ' Place your signing area on the page, then sign.' : ' Drag your signing area by its handle.'));
      note.appendChild(say);
      c.appendChild(note);
      if (area === 'choose') links.appendChild(button('sg-link sg-elsewhere', 'Choose where to sign', null, function () { begin(next.id, { anywhere: true }); }));
    }
    if (unsigned(st).length > 1) {
      if (links.firstChild) links.appendChild(el('i', 'sg-dotsep'));
      links.appendChild(button('sg-link', 'Not you? Choose your name', null, function () { v.chooser = true; v.query = ''; render(); }));
    }
    if (links.firstChild) c.appendChild(links);
    wrap.appendChild(c);
    return wrap;
  }
  // A gold pen swash under the name that writes itself in, as if signed (the event's design).
  var swashN = 0;
  function swash() {
    var id = 'sg-swash-' + (++swashN), s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('class', 'sg-swash');
    s.setAttribute('viewBox', '0 0 420 30');
    s.setAttribute('preserveAspectRatio', 'none');
    s.setAttribute('aria-hidden', 'true');
    s.innerHTML = '<defs><linearGradient id="' + id + '" x1="0" x2="1" y1="0" y2="0"><stop offset="0" style="stop-color:var(--sg-accent);stop-opacity:.15"/>' +
      '<stop offset=".22" style="stop-color:var(--sg-accent)"/><stop offset="1" style="stop-color:var(--sg-accent-hi)"/></linearGradient></defs>' +
      '<path fill="url(#' + id + ')" d="M4 21C70 19 140 13 220 13S352 16 388 11C402 9 410 5 416 1C411 9 402 15 388 18C350 24 300 22 220 22S70 25 4 24Z"/>';
    return s;
  }

  function viewChoose(st) {
    var wrap = el('div', 'sg-choose');
    var head = el('div', 'sg-choose-head');
    var hl = el('div');
    hl.appendChild(el('div', 'sg-kicker', 'Choose your name'));
    hl.appendChild(el('h1', 'sg-title', 'Who is signing?'));
    head.appendChild(hl);
    var waiting = unsigned(st).length;
    head.appendChild(el('div', 'sg-step', waiting + (waiting === 1 ? ' signatory' : ' signatories') + ' still to sign'));
    wrap.appendChild(head);
    var all = M.signingList(st), list = all.filter(function (s) { return !s.signature; }).concat(all.filter(function (s) { return !!s.signature; }));
    var search = el('label', 'sg-search');
    search.innerHTML = ICON.search;
    var input = el('input');
    input.type = 'search';
    input.placeholder = 'Search by name, title or organisation';
    input.setAttribute('aria-label', 'Search for your name');
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.value = v.query;
    search.appendChild(input);
    wrap.appendChild(search);
    if (all.length <= 6) search.hidden = true;
    var grid = el('div', 'sg-names');
    grid.setAttribute('role', 'list');
    var none = el('div', 'sg-none', 'No names match your search.');
    list.forEach(function (s) {
      var b = el('button', 'sg-person');
      b.type = 'button';
      b.setAttribute('role', 'listitem');
      var name = M.displayName(st, s), t = titleOf(s);
      b.appendChild(el('span', 'sg-initials', s.signature ? '✓' : initials(name)));
      var tx = el('span', 'sg-person-text');
      tx.appendChild(el('b', '', name));
      tx.appendChild(el('small', '', s.signature ? 'Signed' + (t ? ' · ' + t : '') : t || ('Signatory ' + M.number(st, s.id))));
      b.appendChild(tx);
      b.dataset.search = (name + ' ' + t).toLowerCase();
      if (s.signature) { b.disabled = true; b.setAttribute('aria-label', name + ', already signed'); }
      else b.addEventListener('click', function () { v.chooser = false; begin(s.id); });
      grid.appendChild(b);
    });
    grid.appendChild(none);
    function filter() {
      var q = v.query = input.value.trim().toLowerCase(), shown = 0;
      Array.prototype.forEach.call(grid.querySelectorAll('.sg-person'), function (b) {
        var hit = !q || q.split(/\s+/).every(function (w) { return b.dataset.search.indexOf(w) >= 0; });
        b.hidden = !hit;
        if (hit) shown++;
      });
      none.hidden = shown > 0;
    }
    input.addEventListener('input', filter);
    filter();
    wrap.appendChild(grid);
    var foot = el('div', 'sg-choose-foot');
    foot.appendChild(button('sg-btn', 'Back', 'back', function () { v.chooser = false; v.query = ''; render(); }));
    wrap.appendChild(foot);
    return wrap;
  }

  function viewBusy(st, session) {
    var who = st.signers[session.signerId];
    var wrap = el('div', 'sg-stagewrap');
    if (!who) return message('spinner', 'Please wait', 'A signature is in progress.');
    wrap.appendChild(sheetArt(who.marker.page, { ink: true, label: pageLabel(st, who.marker.page) }));
    var c = card('Now signing');
    c.appendChild(el('h1', 'sg-name', M.displayName(st, who)));
    c.appendChild(swash());
    var t = titleOf(who);
    if (t) c.appendChild(el('p', 'sg-sub sg-role', t));
    var where = session.device === 'tablet' ? (!KIOSK && session.client ? 'Signing on another tablet.' : 'Signing on the tablet.')
      : session.device === 'kiosk' ? 'Signing on the guest screen.' : 'Signing with the host.';
    var w = el('div', 'sg-wait');
    w.appendChild(el('span', 'sg-pulse'));
    w.appendChild(el('span', '', where + ' Please wait a moment.'));
    c.appendChild(w);
    wrap.appendChild(c);
    return wrap;
  }

  function viewWaiting(st, claiming) {
    var next = unsigned(st)[0];
    var page = next ? next.marker.page : st.settings.page;
    var wrap = el('div', 'sg-stagewrap');
    wrap.appendChild(page && M.page(st, page) ? sheetArt(page, { label: pageLabel(st, page) }) : el('div', 'sg-art'));
    var c = card('Signing tablet');
    c.appendChild(el('h1', 'sg-name', claiming ? 'Opening the signing pad' : 'Waiting for the next signatory'));
    c.appendChild(el('p', 'sg-sub', claiming ? 'One moment...' : 'The host will send the next person to this tablet.'));
    if (next && !claiming) {
      var w = el('div', 'sg-wait');
      w.appendChild(el('span', 'sg-pulse'));
      w.appendChild(el('span', '', 'Next: ' + M.displayName(st, next)));
      c.appendChild(w);
    }
    wrap.appendChild(c);
    return wrap;
  }

  function viewReview(st, rv) {
    var s = st.signers[rv.signerId];
    var wrap = el('div', 'sg-review');
    var head = el('div', 'sg-review-head');
    head.appendChild(el('div', 'sg-kicker', 'Please check'));
    head.appendChild(el('h1', 'sg-title', 'Is this your signature?'));
    var cap = st.settings.captions !== 'none' ? M.caption(s) : null;
    var capText = cap ? cap.name + (st.settings.captions === 'titles' && cap.title ? ', ' + cap.title : '') : '';
    head.appendChild(el('p', 'sg-sub', capText ? 'It will appear on the ' + docWord(st) + ' with your name: ' + capText + '.' : 'It will appear on the ' + docWord(st) + ' exactly like this.'));
    wrap.appendChild(head);
    var fig = el('div', 'sg-figure');
    var zoom = el('canvas', 'sg-zoom');
    zoom.setAttribute('role', 'img');
    zoom.setAttribute('aria-label', 'Close-up of your signature');
    var fullWrap = el('div', 'sg-full-wrap');
    var full = el('canvas', 'sg-full');
    full.setAttribute('role', 'img');
    full.setAttribute('aria-label', 'Your signature on the whole page');
    fullWrap.appendChild(full);
    fullWrap.appendChild(el('span', '', 'On the page'));
    fig.appendChild(zoom); fig.appendChild(fullWrap);
    wrap.appendChild(fig);
    var actions = el('div', 'sg-actions');
    var again = button('sg-btn sg-btn-big', 'Sign again', 'again');
    var yes = button('sg-btn sg-btn-primary sg-btn-big', 'Yes, this is my signature', 'check');
    actions.appendChild(again); actions.appendChild(yes);
    var foot = el('div', 'sg-review-foot');
    foot.appendChild(actions);
    var wrong = button('sg-link', 'Not ' + M.displayName(st, s) + '? Go back');
    foot.appendChild(wrong);
    wrap.appendChild(foot);
    var guard = [{ path: ['session', 'signerId'], eq: rv.signerId }];
    function busy(on) { again.disabled = yes.disabled = wrong.disabled = on; }
    wrong.addEventListener('click', function () {
      busy(true);
      store.commit('Guest screen: wrong person, back', [OPS.set(['session'], null)], { require: guard })
        .then(function () { v.review = null; v.chooser = true; render(); })
        .catch(function (e) { busy(false); toast('Not saved: ' + e.message, 'error'); if (!mine()) { v.review = null; render(); } });
    });
    again.addEventListener('click', function () {
      busy(true);
      store.commit('Guest screen: sign again', [OPS.set(['session', 'strokes'], [])], { require: guard })
        .then(function () { v.review = null; render(); })
        .catch(function (e) { busy(false); toast('Not saved: ' + e.message, 'error'); if (!mine()) { v.review = null; render(); } });
    });
    yes.addEventListener('click', function () {
      busy(true);
      var now = store.state, c;
      try { c = SS.SignPad.confirmOps(store, rv.signerId, rv.strokes, mode); } catch (e) { busy(false); toast(e.message, 'error'); return; }
      var name = M.displayName(now, s);
      var after = U.clone(now);
      c.ops.forEach(function (op) { OPS.apply(after, op); });
      store.commit(c.label, c.ops, { snapshot: true, require: guard }).then(function () {
        var nxt = unsigned(after)[0];
        v.review = null;
        showThanks(name, nxt ? M.displayName(after, nxt) : null);
      }).catch(function (e) {
        busy(false);
        toast('Not saved: ' + e.message + '. Please try again.', 'error');
        if (!mine()) { v.review = null; render(); }
      });
    });
    return wrap;
  }
  // Exactly as it will be printed (same compositor), then a close-up of the autograph. The close-up shows this
  // signatory's place alone on the page (the neighbours' lines and ink stay out of it) and writes the signature in
  // again, stroke by stroke, before it settles (sign-positioning-2026-11-14: the event's design).
  function drawReview(view, st, rv) {
    var s = st.signers[rv.signerId];
    if (!s) return;
    var pageId = s.marker.page, temp = U.clone(st);
    temp.signers[rv.signerId].signature = { strokes: rv.strokes, aspect: s.marker.aspect, ink: M.sessionInk(st, s) };   // the ink chosen on the pad
    temp.session = null;
    var solo = U.clone(temp);
    Object.keys(solo.signers).forEach(function (id) { if (id !== rv.signerId) delete solo.signers[id]; });
    solo.order = [rv.signerId];
    var bare = U.clone(solo);
    bare.signers[rv.signerId].signature = null;
    var aspect = M.docAspect(st, pageId), long = 2400;   // the page's own shape (sign-page-sizes)
    var bw = aspect >= 1 ? long : Math.round(long * aspect), bh = aspect >= 1 ? Math.round(long / aspect) : long;
    var token = view._token = {};
    SS.pageAssets(store, pageId).then(function (assets) {
      if (view._token !== token || !view.isConnected) return;
      var R = { x: 0, y: 0, w: bw, h: bh };
      var paint = function (state) { var c = document.createElement('canvas'); c.width = bw; c.height = bh; C.renderSigned(c.getContext('2d'), state, pageId, R, assets); return c; };
      var base = paint(temp), alone = paint(solo), empty = paint(bare);
      var box = C.boxRect(s.marker, R);
      var sx = Math.max(0, box.x - box.w * 0.3), sy = Math.max(0, box.y - box.h * 0.45);
      var ex = Math.min(bw, box.x + box.w * 1.3), ey = Math.min(bh, box.y + box.h * 1.95);
      var sw = ex - sx, sh = ey - sy;
      var fig = view.querySelector('.sg-figure'), area = fig.getBoundingClientRect();
      var column = getComputedStyle(fig).flexDirection === 'column', gap = 28;
      var zw, zh, fw, fh;
      if (!column) {
        var aw = area.width - gap;
        zw = Math.min(aw * 0.64, 1150); zh = zw * sh / sw;
        if (zh > area.height) { zh = area.height; zw = zh * sw / sh; }
        fw = Math.min(aw - zw, 560); fh = fw / aspect;
        if (fh > area.height - 30) { fh = area.height - 30; fw = fh * aspect; }
      } else {
        var ah = area.height - gap - 30;
        zh = ah * 0.56; zw = zh * sw / sh;
        if (zw > area.width) { zw = area.width; zh = zw * sh / sw; }
        fh = Math.min(ah - zh, 420); fw = fh * aspect;
        if (fw > area.width) { fw = area.width; fh = fw / aspect; }
      }
      // With a designed scene on air the small picture is the screen the audience sees (16:9), not the page.
      var piece = sceneBack.designed() ? sceneBack.fieldRect(rv.signerId, { x: 0, y: 0, w: 1, h: 1 }, st) : null;
      if (piece) { fh = Math.min(fh, fw * 9 / 16); fw = fh * 16 / 9; }
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      var zoom = view.querySelector('.sg-zoom'), full = view.querySelector('.sg-full');
      zoom.width = Math.max(1, Math.round(zw * dpr)); zoom.height = Math.max(1, Math.round(zh * dpr));
      zoom.style.width = Math.round(zw) + 'px'; zoom.style.height = Math.round(zh) + 'px';
      var zc = zoom.getContext('2d');
      zc.imageSmoothingQuality = 'high';
      var settle = function () { zc.setTransform(1, 0, 0, 1, 0, 0); zc.clearRect(0, 0, zoom.width, zoom.height); zc.drawImage(alone, sx, sy, sw, sh, 0, 0, zoom.width, zoom.height); };
      var strokes = rv.strokes || [], total = 0;
      strokes.forEach(function (x) { total += (x.pts || []).length; });
      var still = !total || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
      if (still) settle();
      else {
        // The ink is written in again at a calm, even pace, then the finished page (with its caption) takes over.
        var kz = zoom.width / sw, bz = { x: (box.x - sx) * kz, y: (box.y - sy) * kz, w: box.w * kz, h: box.h * kz };
        var color = M.signatureInk(temp, temp.signers[rv.signerId].signature, temp.signers[rv.signerId]), dur = Math.max(900, Math.min(2200, total * 9)), t0 = 0;
        var step = function (now) {
          if (view._token !== token || !view.isConnected) return;
          if (!t0) t0 = now;
          var p = Math.min(1, (now - t0) / dur), e = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2, left = Math.round(e * total), list = [];
          for (var i = 0; i < strokes.length && left > 0; i++) { var pts = strokes[i].pts || []; list.push({ pts: pts.slice(0, left) }); left -= pts.length; }
          zc.setTransform(1, 0, 0, 1, 0, 0);
          zc.clearRect(0, 0, zoom.width, zoom.height);
          zc.drawImage(empty, sx, sy, sw, sh, 0, 0, zoom.width, zoom.height);
          if (list.length) SS.ink.draw(zc, list, bz, { color: color });
          if (p < 1) requestAnimationFrame(step); else settle();
        };
        zc.drawImage(empty, sx, sy, sw, sh, 0, 0, zoom.width, zoom.height);
        setTimeout(function () { requestAnimationFrame(step); }, 350);
      }
      full.width = Math.max(1, Math.round(fw * dpr)); full.height = Math.max(1, Math.round(fh * dpr));
      full.style.width = Math.round(fw) + 'px'; full.style.height = Math.round(fh) + 'px';
      full._scene = !!piece; full._piece = piece;
      full.setAttribute('aria-label', piece ? 'Your signature on the screen the audience sees' : 'Your signature on the whole page');
      if (full.nextSibling) full.nextSibling.textContent = piece ? 'On the screen' : 'On the page';
      if (piece) { sceneBack.paintFull(full); return; }
      var fc = full.getContext('2d');
      fc.imageSmoothingQuality = 'high';
      fc.drawImage(base, 0, 0, full.width, full.height);
      var k = full.width / bw, accent = getComputedStyle(document.documentElement).getPropertyValue('--sg-accent').trim() || '#0A84FF';
      fc.save();
      fc.strokeStyle = accent; fc.lineWidth = Math.max(2, 2 * dpr);
      fc.shadowColor = accent; fc.shadowBlur = 10 * dpr;
      fc.strokeRect(sx * k, sy * k, sw * k, sh * k);
      fc.restore();
    });
  }

  function viewThanks(t) {
    var w = el('div', 'sg-center');
    var ring = el('div', 'sg-ring');
    ring.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5 10 17.5 19.5 7"/></svg>';
    // The seal stamps down and throws a ring of gold sparks (the event's design).
    var burst = el('div', 'sg-burst');
    burst.setAttribute('aria-hidden', 'true');
    for (var i = 0; i < 16; i++) { var sp = el('i'); sp.style.setProperty('--a', (i * 22.5) + 'deg'); sp.style.animationDelay = (0.38 + (i % 2) * 0.07) + 's'; burst.appendChild(sp); }
    ring.appendChild(burst);
    w.appendChild(ring);
    w.appendChild(el('h1', 'sg-title', 'Thank you, ' + t.name));
    w.appendChild(el('p', 'sg-sub', 'Your signature is now on the ' + docWord(store.state) + '.'));
    if (t.next) {
      var h = el('div', 'sg-handover sg-glass');
      h.insertAdjacentHTML('beforeend', ICON.hand);
      var tx = el('div');
      tx.appendChild(el('span', '', 'Please hand the pen to'));
      tx.appendChild(el('b', '', t.next));
      h.appendChild(tx);
      w.appendChild(h);
    } else w.appendChild(el('p', 'sg-sub', othersWait(store.state) ? 'That was the last signature on this page.' : 'That was the final signature.'));
    w.appendChild(button('sg-btn', 'Continue', null, function () { clearTimeout(v.thanksTimer); v.thanks = null; render(); }));
    return w;
  }

  function viewComplete(st) {
    var wrap = el('div', 'sg-complete');
    var head = el('div');
    head.appendChild(el('div', 'sg-kicker', othersWait(st) ? 'This page is complete' : 'All signatures complete'));
    head.appendChild(el('h1', 'sg-title', 'Thank you'));
    wrap.appendChild(head);
    // The page that received the last autograph.
    var last = null;
    M.signingList(st).forEach(function (s) { if (s.signature && M.page(st, s.marker.page) && (!last || (s.signature.signedAt || 0) >= (last.signature.signedAt || 0))) last = s; });
    var page = last ? last.marker.page : st.settings.page;
    wrap.appendChild(page && M.page(st, page) ? sheetArt(page, { alt: 'The signed document' }) : el('div', 'sg-art'));
    var n = M.signingList(st).length;
    wrap.appendChild(el('p', 'sg-sub', othersWait(st) ? (n === 1 ? 'This page has been signed.' : 'All ' + n + ' signatories of this page have signed.') : n === 1 ? 'The ' + docWord(st) + ' has been signed.' : 'All ' + n + ' signatories have signed the ' + docWord(st) + '.'));
    return wrap;
  }

  /* ---------------------------------------------------------------- flow */
  function mine() {
    var s = store && store.state && store.state.session;
    return !!(s && s.client === store.client && s.device === mode);
  }

  function decide(st) {
    if (v.exited) return 'exited';
    var status = store.status || {};
    if (status.unpaired) return 'unpaired';
    if (status.gone) return 'gone';
    if (!st) return 'loading';
    if (v.positioning && !mine()) return 'position';        // staff, after the PIN (sign-positioning-2026-11-14)
    var session = st.session, isMine = mine();
    if (session && M.livePage(st) && !M.signsOn(st, st.signers[session.signerId], M.livePage(st))) return 'otherPage';
    if (v.thanks) return 'thanks';
    if (v.review) {
      if (isMine && session.signerId === v.review.signerId) return 'review';
      v.review = null;
    }
    if (isMine) return 'sign';
    if (v.starting) { if (!session) return 'starting'; v.starting = null; }
    if (session) return !KIOSK && session.device === 'tablet' && !session.client ? 'claiming' : 'busy';
    if (!M.signingList(st).length) return 'empty';
    if (!unsigned(st)[0]) return 'complete';
    if (KIOSK) return v.chooser ? 'choose' : 'welcome';
    return 'waiting';
  }

  function paint(step, st) {
    var key = step, build;
    switch (step) {
      case 'loading':
        build = function () { return message('spinner', 'Connecting', 'Opening SHOWAVE Sign...'); }; break;
      case 'unpaired':
        build = function () {
          return message('link', 'This device is not paired', 'On the SHOWAVE computer, open Signing, then Devices, and scan the pairing code with this device.',
            button('sg-btn sg-btn-primary', 'Try again', 'again', function () { location.reload(); }));
        }; break;
      case 'gone':
        build = function () { return message('gone', 'This project is no longer available', 'Ask the host to open the guest screen again from the Sign workspace.'); }; break;
      case 'exited':
        build = function () { return message('door', 'Guest screen closed', 'You can close this window now.'); }; break;
      case 'empty':
        build = function () { return message('people', 'Getting ready', 'The host is adding the signatories. This screen updates by itself.'); }; break;
      case 'otherPage':
        build = function () { return message('spinner', 'Please wait', 'The host has a signing session open on another page.'); }; break;
      case 'starting':
        build = function () { return message('spinner', 'Opening the signing pad', 'One moment...'); }; break;
      case 'sign':
        build = function () { return message('spinner', 'Signing', ''); }; break;
      case 'thanks':
        key += '|' + v.thanks.id;
        build = function () { return viewThanks(v.thanks); }; break;
      case 'review':
        key += '|' + v.review.signerId + '|' + v.review.strokes.length + '|' + sheetKey(st, st.signers[v.review.signerId].marker.page);
        build = function () { return viewReview(st, v.review); }; break;
      case 'busy':
        var who = st.signers[st.session.signerId];
        key += '|' + st.session.signerId + '|' + st.session.device + '|' + (st.session.client ? 1 : 0) + '|' + (who ? sheetKey(st, who.marker.page) : '');
        build = function () { return viewBusy(st, st.session); }; break;
      case 'claiming':
      case 'waiting':
        var nx = unsigned(st)[0], pg = nx ? nx.marker.page : st.settings.page;
        key += '|' + (nx ? nx.id + nx.name : '') + '|' + (pg ? sheetKey(st, pg) : '');
        build = function () { return viewWaiting(st, step === 'claiming'); }; break;
      case 'complete':
        key += '|' + M.livePage(st) + '|' + M.signingList(st).length + '|' + M.signedCount(st) + '|' + st.content.pages.map(function (p) { return sheetKey(st, p.id); }).join('#');
        build = function () { return viewComplete(st); }; break;
      case 'choose':
        key += '|' + M.signingList(st).map(function (s) { return [s.id, s.name, s.title, s.org, s.signature ? 1 : 0].join(','); }).join(';');
        build = function () { return viewChoose(st); }; break;
      default: // welcome
        var next = unsigned(st)[0];
        key += '|' + next.id + '|' + next.name + '|' + next.title + '|' + next.org + '|' + unsigned(st).length + '|' + st.order.length + '|' + (M.livePage ? M.livePage(st) || '' : '') + '|' + sheetKey(st, next.marker.page) + '|' + (M.inkOptions ? M.inkOptions(st).area : '');
        build = function () { return viewWelcome(st, next); };
        break;
      case 'position':
        // Only the page's design: the fields move on the stage, so a move must not rebuild the view.
        key += '|' + v.posPage + '|' + JSON.stringify(M.page(st, v.posPage)) + '|' + JSON.stringify(st.doc) + '|' + st.content.pages.length;
        build = function () { return viewPosition(st); };
    }
    if (step === v.step && key === v.key) {
      if (step === 'busy') redrawLiveInk();
      return;
    }
    var focusSearch = step === 'choose' && v.step === 'choose' && document.activeElement && document.activeElement.type === 'search';
    v.step = step;
    v.key = key;
    if (v.posStage) { v.posStage.dispose(); v.posStage = null; }
    var view = build();
    view.classList.add('sg-view');
    bodyEl.replaceChildren(view);
    if (focusSearch) { var inp = view.querySelector('input[type=search]'); if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); } }
    requestAnimationFrame(function () {
      if (!view.isConnected) return;
      drawSheets();
      if (step === 'review') drawReview(view, store.state, v.review);
      if (step === 'position') attachPosition(view);
    });
  }

  function render() {
    var st = store && store.state;
    wearPalette(st);
    if (!KIOSK) sceneBack.update(st);
    header(st);
    var step = decide(st);
    if (step === 'otherPage' && v.pad) v.pad.close('page changed');
    if (step === 'sign') ensurePad();
    if (step === 'claiming') claim(st);
    paint(step, st);
    chrome(step);
  }

  function header(st) {
    $('sg-rehearsal').hidden = channel !== 'rehearsal';
    if (!st) { $('sg-progress').hidden = true; return; }
    var e = st.event || {};
    var kinds = { certificate: 'Certificate signing', ceremony: 'Signing ceremony', launch: 'Launch signing' };
    $('sg-event').textContent = trim(e.title) || 'SHOWAVE Sign';
    $('sg-event-sub').textContent = [trim(e.org), trim(e.subtitle) || kinds[e.kind] || ''].filter(Boolean).join(' · ');
    $('sg-veil-sub').textContent = trim(e.title) || 'Signing';
    document.title = (trim(e.title) ? trim(e.title) + ' - ' : '') + 'SHOWAVE Sign';
    // The progress of the Signing page on air: a page from a template has its own signatories (sign-template-people).
    var list = M.signingList ? M.signingList(st) : M.list(st), signed = list.filter(function (s) { return !!s.signature; }).length;
    $('sg-progress').hidden = !list.length;
    var dots = $('sg-dots'), bar = $('sg-bar');
    var few = list.length <= 24;
    dots.hidden = !few; bar.hidden = few;
    if (few) {
      var sig = list.map(function (s) { return s.signature ? 1 : 0; }).join('');
      if (dots.dataset.sig !== sig) {
        dots.dataset.sig = sig;
        dots.replaceChildren.apply(dots, list.map(function (s) { return el('i', s.signature ? 'on' : ''); }));
      }
    } else bar.firstElementChild.style.width = (list.length ? Math.round(signed / list.length * 1000) / 10 : 0) + '%';
    $('sg-count').textContent = signed + ' of ' + list.length + ' signed';
  }

  function chrome(step) {
    var blocked = step === 'unpaired' || step === 'gone' || step === 'exited';
    $('sg-corner').hidden = !KIOSK || v.exited;
    $('sg-fullscreen').hidden = blocked || !document.fullscreenEnabled;   // optional in every mode (updateVeil)
  }

  /* ---------------------------------------------------------------- actions */
  function begin(signerId, o) {
    var st = store.state, s = st && st.signers[signerId];
    if (!s || s.signature || !M.signingList(st).includes(s)) { render(); return; }
    if (st.session) { toast('A signature is already in progress.', 'warn'); render(); return; }
    var now = store.now();
    var sess = { signerId: signerId, device: mode, client: store.client, startedAt: now, strokes: [] };
    if (o && o.anywhere) sess.area = 'anywhere';             // the pad opens on the whole page (sign-positioning)
    var list = [OPS.set(['session'], sess)];
    // The audience follows the signing: take a signing scene of this page when the output shows something else.
    var live = M.liveScene(st);
    // The guest signs the page the audience sees (sign-guest-onair-2026-11-22): with a Signing scene of another page on
    // air, the signatory's field moves onto that page (as the Take of that scene does) and the scene stays on air.
    // A page from a template has its own signatories (sign-template-people-2026-11-23): only they sign it and they sign
    // no other page, so they are not moved across; the Signing scene of their own page is taken below instead.
    // A Signing scene that follows the signer (sign-scenes-pages-2026-11-23) moves nobody: it turns to their page (M.followOps).
    var follow = live && live.type === 'signing' && live.follow !== 'signer' && live.page && live.page !== s.marker.page && !s.signature && M.page(st, live.page) && M.placeOnPage
      && (!M.signsOn || M.signsOn(st, s, live.page))
      ? M.placeOnPage(st, live.page, [signerId]) : null;
    if (follow && follow.length) list = list.concat(follow);
    // A scene the operator composed in Broadcast and took to air stays on air (sign-pieces-2026-11-18): its own
    // signatory pieces show the signing, and the operator directs the cuts.
    else if (!(live && (live.type === 'composed' || live.type === 'signing' && (live.page === s.marker.page || live.follow === 'signer')))) {
      var scene = st.scenes.filter(function (x) { return x.type === 'signing' && x.page === s.marker.page; })[0];
      if (scene) list.push(OPS.set(['settings', 'scene'], scene.id), OPS.set(['cue'], { id: U.uid('q'), scene: scene.id, at: now }));
    }
    v.starting = signerId;
    v.chooser = false;
    clearTimeout(v.startTimer);
    v.startTimer = setTimeout(function () { if (v.starting === signerId) { v.starting = null; render(); } }, 10000);
    render();
    var guard = [{ path: ['session'], eq: null }, { path: ['settings', 'scene'], eq: st.settings.scene },
      { path: ['signers', signerId], eq: s }];
    if (live && live.type === 'signing') {
      guard.push({ path: ['scenes', st.scenes.indexOf(live)], eq: live });
      var pi = M.pageIndex(st, live.page);
      if (pi >= 0) guard.push({ path: ['content', 'pages', pi, 'people'], eq: st.content.pages[pi].people || null });
    }
    store.commit('Guest screen: ' + M.displayName(st, s) + ' starts signing', list, { require: guard }).catch(function (e) {
      v.starting = null;
      toast(e.status === 409 ? 'The signing session or Programme changed. Please choose again.' : 'Could not start: ' + e.message, 'error');
      render();
    });
  }

  function ensurePad() {
    if (v.pad) return;
    var session = store.state.session, signerId = session.signerId;
    v.starting = null;
    try {
      v.pad = new SS.SignPad({
        store: store, signerId: signerId, mount: document.body, review: false, device: mode, programmeSurface: KIOSK, scene: padScene, intro: !KIOSK,   // one step (sign-guest-onair)
        notify: toast, confirm: confirmDialog,
        onReview: function (strokes) { v.review = { signerId: signerId, strokes: strokes }; render(); },
        onClose: function (reason) {
          v.pad = null;
          if (reason === 'review') return;            // onReview follows at once
          if (reason === 'confirmed') {
            var st = store.state, s = st.signers[signerId];
            // Hand the pen to the next of the Signing page on air first (sign-template-people-2026-11-23), then anyone left.
            var next = unsigned(st).find(function (x) { return x.id !== signerId; });
            showThanks(s ? M.displayName(st, s) : '', next ? M.displayName(st, next) : null);
            return;
          }
          render();
        }
      });
    } catch (e) {
      v.pad = null;
      toast('The signing pad could not open: ' + e.message, 'error');
    }
  }

  function showThanks(name, next) {
    v.thanks = { id: U.uid('t'), name: name, next: next };
    render();
    clearTimeout(v.thanksTimer);
    v.thanksTimer = setTimeout(function () { v.thanks = null; render(); }, KIOSK ? 9000 : 6000);
  }

  // Tablet: claim a signing the host sent to "a tablet" - the first free tablet wins (precondition).
  function claim(st) {
    var s = st.session;
    if (!s || v.claiming === s.startedAt) return;
    v.claiming = s.startedAt;
    store.commit('Signing tablet takes the signing', [OPS.set(['session', 'client'], store.client)],
      { require: [{ path: ['session', 'client'], eq: null }, { path: ['session', 'startedAt'], eq: s.startedAt }] })
      .catch(function () { setTimeout(function () { v.claiming = null; if (store.state) render(); }, 1500); });
  }

  /* ---------------------------------------------------------------- kiosk: hardening, full screen, staff exit */
  var guards = [];
  function on(target, type, fn, opts) { target.addEventListener(type, fn, opts); guards.push(function () { target.removeEventListener(type, fn, opts); }); }
  function harden() {
    var block = function (e) { if (!(e.target && e.target.closest && e.target.closest('input, textarea'))) e.preventDefault(); };
    on(document, 'contextmenu', block, true);
    on(document, 'selectstart', block, true);
    on(document, 'dragstart', block, true);
    on(document, 'gesturestart', function (e) { e.preventDefault(); }, true);
    on(document, 'touchmove', function (e) { if (e.touches && e.touches.length > 1) e.preventDefault(); }, { passive: false, capture: true });
    on(window, 'wheel', function (e) { if (e.ctrlKey) e.preventDefault(); }, { passive: false });
    if (!KIOSK) return;
    try { history.pushState({ showaveSigningKiosk: 1 }, ''); } catch (e) { /* sandboxed */ }
    on(window, 'popstate', function () { try { history.pushState({ showaveSigningKiosk: 1 }, ''); } catch (e) { /* sandboxed */ } });
    on(window, 'keydown', function (e) {
      var k = (e.key || '').toLowerCase();
      if (e.key === 'F5' || (e.ctrlKey && (k === 'r' || k === 'w' || k === 'p' || k === 's' || k === 'o' || k === '+' || k === '-' || k === '=')) || (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight'))) e.preventDefault();
    }, true);
    // Asks before the window is closed by accident (browsers show it only after the first tap).
    on(window, 'beforeunload', function (e) { if (v.exited) return undefined; e.preventDefault(); e.returnValue = ''; return ''; });
  }
  function unharden() { guards.splice(0).forEach(function (f) { f(); }); }

  var wakeLock = null;
  function keepAwake() {
    if (!navigator.wakeLock || !navigator.wakeLock.request || document.hidden || wakeLock) return;
    navigator.wakeLock.request('screen').then(function (l) { wakeLock = l; l.addEventListener('release', function () { wakeLock = null; }); }).catch(function () {});
  }
  document.addEventListener('visibilitychange', function () { if (!document.hidden) keepAwake(); });
  document.addEventListener('pointerdown', keepAwake, { once: true });

  var veilDismissed = false, fsSince = 0;
  function coversScreen() {
    // A window that already fills the display (F11, or a full-screen app window) needs no invitation.
    return window.innerWidth >= screen.width - 2 && window.innerHeight >= screen.height - 2;
  }
  /* The guest screen works in any window: a normal window, a second display, a touch monitor or full screen. Full
     screen is optional (the header key, or F11) and never blocks signing, so the "Tap to begin" veil stays hidden and
     the key says which way it goes. */
  function updateVeil() {
    $('sg-veil').hidden = true;
    var fs = !!document.fullscreenElement, key = $('sg-fullscreen');
    key.setAttribute('aria-label', fs ? 'Leave full screen' : 'Full screen');
    key.title = fs ? 'Leave full screen' : 'Full screen: hides the desktop and the taskbar';
    key.setAttribute('aria-pressed', String(fs));
  }
  function goFullscreen() {
    veilDismissed = true;   // even if the browser refuses full screen (or never answers), the kiosk stays usable
    updateVeil();
    var de = document.documentElement, p;
    try { p = de.requestFullscreen ? de.requestFullscreen({ navigationUI: 'hide' }) : null; } catch (e) { p = null; }
    Promise.resolve(p).then(function () {
      if (KIOSK && navigator.keyboard && navigator.keyboard.lock) navigator.keyboard.lock(['Escape', 'Tab', 'AltLeft', 'MetaLeft', 'MetaRight']).catch(function () {});
    }).catch(function () {}).then(function () { updateVeil(); });
    keepAwake();
  }
  $('sg-veil').addEventListener('click', goFullscreen);
  $('sg-veil').addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); goFullscreen(); } });
  $('sg-fullscreen').addEventListener('click', function () {
    if (document.fullscreenElement) document.exitFullscreen().catch(function () {});
    else goFullscreen();
  });
  document.addEventListener('fullscreenchange', updateVeil);
  window.addEventListener('resize', function () { updateVeil(); });

  // Staff exit: the dot (one tap), or five taps in the corner within three seconds.
  $('sg-corner').addEventListener('pointerdown', function (e) {
    if (e.target.closest('.sg-dot')) return;
    e.preventDefault();
    var now = Date.now();
    v.taps = v.taps.filter(function (t) { return now - t < 3000; });
    v.taps.push(now);
    if (v.taps.length >= 5) { v.taps = []; askPin(); }
  });
  $('sg-dot').addEventListener('click', function () { v.taps = []; askPin(); });

  function askPin() {
    if (v.keypad || v.exited) return;
    var o = v.keypad = el('div', 'sg-overlay');
    var box = el('div', 'sg-pin-box sg-glass');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-label', 'Staff PIN');
    box.appendChild(el('div', 'sg-pin-title', 'Staff - enter PIN'));
    var dots = el('div', 'sg-pin-dots');
    dots.setAttribute('aria-hidden', 'true');
    var msg = el('div', 'sg-pin-msg');
    msg.setAttribute('role', 'status');
    var keys = el('div', 'sg-pin-keys');
    box.appendChild(dots); box.appendChild(msg); box.appendChild(keys);
    var pin = '', idle = 0, okBtn = null;
    function close() { clearTimeout(idle); document.removeEventListener('keydown', onKey, true); o.remove(); v.keypad = null; }
    function arm() { clearTimeout(idle); idle = setTimeout(close, 20000); }
    function show() {
      var n = Math.max(4, pin.length);
      dots.replaceChildren.apply(dots, Array.apply(null, Array(n)).map(function (_, i) { return el('i', i < pin.length ? 'on' : ''); }));
    }
    function info(text, kind) { msg.textContent = text; msg.classList.toggle('sg-info', kind === 'info'); }
    function press(k) {
      arm();
      if (k === 'back') { pin = pin.slice(0, -1); show(); return; }
      if (k === 'ok') { submit(); return; }
      if (pin.length < 12) { pin += k; show(); info(''); }
    }
    function submit() {
      if (okBtn.disabled) return;
      okBtn.disabled = true;
      SS.postJSON('unlock', store.params(), { pin: pin }).then(function () {
        close();
        staffMenu();
      }).catch(function (e) {
        okBtn.disabled = false;
        pin = ''; show();
        info((e.body && e.body.error) || e.message || 'Wrong PIN.');
        box.classList.remove('sg-shake'); void box.offsetWidth; box.classList.add('sg-shake');
      });
    }
    ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'back', '0', 'ok'].forEach(function (k) {
      var b = el('button', 'sg-key' + (k === 'ok' ? ' sg-key-ok' : ''));
      b.type = 'button';
      if (k === 'back') { b.innerHTML = ICON.erase; b.setAttribute('aria-label', 'Delete'); }
      else b.textContent = k === 'ok' ? 'OK' : k;
      if (k === 'ok') okBtn = b;
      b.addEventListener('click', function () { press(k); });
      keys.appendChild(b);
    });
    var cancel = button('sg-link', 'Cancel', null, close);
    box.appendChild(cancel);
    function onKey(e) {
      if (/^[0-9]$/.test(e.key)) { e.preventDefault(); press(e.key); }
      else if (e.key === 'Backspace') { e.preventDefault(); press('back'); }
      else if (e.key === 'Enter') { e.preventDefault(); press('ok'); }
      else if (e.key === 'Escape') { e.preventDefault(); close(); }
    }
    document.addEventListener('keydown', onKey, true);
    o.appendChild(box);
    o.addEventListener('pointerdown', function (e) { if (e.target === o) close(); });
    document.body.appendChild(o);
    show(); arm();
    okBtn.focus();
    // Rehearsal without a PIN: say so (OK closes the screen).
    if (channel === 'rehearsal') {
      SS.getJSON('pin', store.params()).then(function (r) { if (!r.set && !pin && v.keypad === o) info('Rehearsal without a PIN: press OK.', 'info'); }).catch(function () {});
    }
  }

  /* ---------------------------------------------------------------- staff: position the signatories (sign-positioning-2026-11-14)
     After the staff PIN: close the guest screen, or position the signatories on the page here (drag, size, Align,
     Arrange, Swap with SS.FieldStage) without going back to the operator's computer. Moves go into the shared record. */
  function staffMenu() {
    var o = el('div', 'sg-overlay');
    var d = el('div', 'sg-dialog sg-glass');
    d.setAttribute('role', 'dialog');
    d.setAttribute('aria-modal', 'true');
    d.appendChild(el('h2', '', 'Staff'));
    d.appendChild(el('p', '', 'Position the signatories on the page, or close the guest screen.'));
    var row = el('div', 'sg-dialog-row');
    var done = function () { o.remove(); };
    var back = button('sg-btn', 'Back', null, done);
    var exit = button('sg-btn', 'Close the guest screen', 'door', function () { done(); leave(); });
    var pos = button('sg-btn sg-btn-primary', 'Position signatories', null, function () {
      done();
      var st = store.state, nx = st && unsigned(st)[0];
      v.posPage = (nx && nx.marker && nx.marker.page) || (st && st.settings.page) || null;
      v.positioning = true;
      render();
    });
    row.appendChild(back); row.appendChild(exit); row.appendChild(pos);
    d.appendChild(row);
    o.appendChild(d);
    o.addEventListener('pointerdown', function (e) { if (e.target === o) done(); });
    document.body.appendChild(o);
    pos.focus();
  }
  function viewPosition(st) {
    var pages = st.content.pages;
    if (!v.posPage || !M.page(st, v.posPage)) v.posPage = pages[0] ? pages[0].id : null;
    var wrap = el('div', 'sg-review sg-position');
    var head = el('div', 'sg-review-head');
    head.appendChild(el('div', 'sg-kicker', 'Staff'));
    head.appendChild(el('h1', 'sg-title', 'Position the signatories'));
    head.appendChild(el('p', 'sg-sub', 'Drag a field to move it and its corner to size it. Tap a field for Align, Arrange and Swap. Signed fields stay where they are.'));
    if (pages.length > 1) {
      var tabs = el('div', 'sg-actions');
      pages.forEach(function (p, i) {
        var b = button('sg-btn' + (p.id === v.posPage ? ' sg-btn-primary' : ''), (p.name || 'Page') + ' · ' + (i + 1));
        b.setAttribute('aria-pressed', String(p.id === v.posPage));
        b.addEventListener('click', function () { v.posPage = p.id; render(); });
        tabs.appendChild(b);
      });
      head.appendChild(tabs);
    }
    var art = el('div', 'sg-art');
    var sheet = el('div', 'sg-sheet');
    var c = el('canvas');
    c.setAttribute('aria-hidden', 'true');
    sheet.appendChild(c);
    art.appendChild(sheet);
    var foot = el('div', 'sg-review-foot');
    foot.appendChild(button('sg-btn sg-btn-primary sg-btn-big', 'Done', 'check', function () {
      v.positioning = false;
      if (v.posStage) { v.posStage.dispose(); v.posStage = null; }
      render();
    }));
    wrap.appendChild(head); wrap.appendChild(art); wrap.appendChild(foot);
    wrap._pos = { art: art, sheet: sheet, canvas: c, pageId: v.posPage };
    return wrap;
  }
  function attachPosition(view) {
    var o = view._pos, st = store && store.state;
    if (!o || !st || !M.page(st, o.pageId) || !SS.FieldStage) return;
    var r = o.art.getBoundingClientRect(), aspect = M.docAspect(st, o.pageId);   // the page's own shape (sign-page-sizes)
    var ph = Math.floor(Math.max(60, Math.min(r.height - 8, (r.width - 8) / aspect))), pw = Math.floor(ph * aspect), dpr = Math.min(window.devicePixelRatio || 1, 2);
    o.sheet.style.width = pw + 'px'; o.sheet.style.height = ph + 'px';
    o.canvas.width = Math.round(pw * dpr); o.canvas.height = Math.round(ph * dpr);
    o.canvas.style.width = pw + 'px'; o.canvas.style.height = ph + 'px';
    SS.pageAssets(store, o.pageId).then(function (assets) {
      var now = store.state, p = now && M.page(now, o.pageId);
      if (!p || !o.canvas.isConnected) return;
      var g = o.canvas.getContext('2d');
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.fillStyle = p.bg || '#FFFFFF'; g.fillRect(0, 0, pw, ph);
      C.renderPage(g, now, p, { x: 0, y: 0, w: pw, h: ph }, assets, {});
    });
    if (v.posStage) v.posStage.dispose();
    v.posStage = new SS.FieldStage({ host: o.sheet,
      state: function () { return store.state; }, pageId: function () { return o.pageId; },
      pageRect: function () { return { x: 0, y: 0, w: pw, h: ph }; },
      commit: function (label, ops) { return store.commit('Guest screen: ' + label, ops).then(function () { return { ok: true }; }); },
      arrange: function (s, list, pid, region) { return M.arrange(s, list, pid, region); },
      notify: function (m, kind) { toast(m, kind === 'warn' ? 'warn' : null); },
      subscribe: function (fn) { store.on('state', fn); return function () { store.off('state', fn); }; } });
  }
  window.addEventListener('resize', function () {
    if (v.step !== 'position') return;
    var view = bodyEl.firstElementChild;
    if (view && view._pos) attachPosition(view);
  });

  // Closes the guest screen: tells the window that opened it, then closes (or says it can be closed).
  function leave() {
    v.exited = true;
    clearTimeout(v.thanksTimer);
    if (v.pad) { var p = v.pad; v.pad = null; p.close('exit'); }
    unharden();
    if (navigator.keyboard && navigator.keyboard.unlock) { try { navigator.keyboard.unlock(); } catch (e) { /* not locked */ } }
    if (wakeLock) wakeLock.release().catch(function () {});
    var msg = { type: 'showave-signing-exit', project: project, channel: channel, mode: mode };
    try { if (window.opener && !window.opener.closed) window.opener.postMessage(msg, '*'); } catch (e) { /* opener gone */ }
    try { if (window.parent && window.parent !== window) window.parent.postMessage(msg, '*'); } catch (e) { /* not framed */ }
    if (document.fullscreenElement) document.exitFullscreen().catch(function () {});
    render();
    updateVeil();
    // The screen leaves presence now, even when the browser keeps the window open (one not opened by the workspace):
    // the studio must never send a signatory to a guest screen that staff closed.
    setTimeout(function () { try { store.close(); } catch (e) { /* closing */ } try { window.close(); } catch (e) { /* not script-closable */ } }, 60);
  }
  // The workspace that opened this window may close it cleanly.
  window.addEventListener('message', function (e) {
    if (e.source !== window.opener || e.origin !== location.origin || !e.data || e.data.type !== 'showave-signing-close') return;
    leave();
  });

  /* ---------------------------------------------------------------- start */
  if (!/^[a-z0-9-]{3,40}$/.test(project)) {
    bodyEl.replaceChildren(message('doc', 'No signing project selected', 'Open the guest screen from the Sign workspace.'));
    bodyEl.firstChild.classList.add('sg-view');
    $('sg-rehearsal').hidden = channel !== 'rehearsal';
    return;
  }

  store = new SS.Store({ project: project, channel: channel, role: mode, label: KIOSK ? 'Guest screen' : 'Signing tablet' });
  // The window's name tells the studio its own guest screen from other guest screens of this computer.
  if (store.setExtra && window.name) store.setExtra({ win: window.name });
  var connTimer = 0;
  store.on('state', function () { render(); });
  store.on('live', function () { if (v.step === 'busy') { redrawLiveInk(); sceneBack.live(); } });
  store.on('status', function (s) {
    var conn = $('sg-conn');
    clearTimeout(connTimer);
    if (s.ok || s.unpaired || s.gone) conn.hidden = true;
    else connTimer = setTimeout(function () {
      if (store.status.ok || !store.state) return;
      conn.querySelector('span').textContent = 'Reconnecting';
      conn.hidden = false;
    }, 1500);
    render();
  });
  var resizeTimer = 0;
  window.addEventListener('resize', function () {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () {
      if (v.step === 'review') { v.key = ''; render(); }
      else drawSheets();
    }, 120);
  });

  harden();
  render();
  updateVeil();
  store.start();
  window.__showaveSigningGuest = { store: store, view: v };
})();
