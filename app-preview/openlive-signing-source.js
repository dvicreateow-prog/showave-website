/* SHOWAVE Sign source. Places the live programme of a Signing project (the document, live handwriting, captions
   and celebration) in Show Grid cues and Broadcast scenes, so it reaches Map outputs, projectors, streams and
   recordings through SHOWAVE's own lanes. The engine, QR encoder and programme compositor load on first use; host
   pages load only this file. One service connection per project and channel is shared by every placement in a page
   (Preview, Programme and Show Grid copies), so sources never exhaust the browser's per-host connection budget.
   Until signing starts, or while no project is chosen, the source draws a standby card and stays placeable. */
window.OpenLiveSigningSource=(()=>{
  'use strict';
  const TYPES=Object.freeze(['signing']);
  const VERSION='signing-source-1';
  const LIMITS=Object.freeze({min:320,max:8192});
  const FONT='"Segoe UI Variable Display","Segoe UI",system-ui,-apple-system,Arial,sans-serif';
  const PALETTE=Object.freeze({base:'#000000',deep:'#06080B',panel:'#121313',line:'rgba(255,255,255,0.09)',accent:'#0A84FF',accent2:'#64D2FF',text:'#E7E8EB',muted:'#A2A3A5',amber:'#FFB340',red:'#FF6961'});
  const base=(()=>{try{return new URL('./',document.currentScript?.src||window.location.href).href;}catch(_){return './';}})();
  const freeze=value=>{if(value&&typeof value==='object'){Object.values(value).forEach(freeze);Object.freeze(value);}return value;};
  const now=()=>window.performance?.now?.()??Date.now();

  /* ---------------------------------------------------------------- settings */
  function plainText(value,label){
    if(value===undefined||value===null)return '';
    if(typeof value!=='string'||value.length>200||/[\u0000-\u001f\u007f]/.test(value))throw Error('Choose a valid Signing '+label+'.');
    return value.trim();
  }
  function size(value,label){
    if(value===undefined||value===null||value===''||value===0||value==='0')return 0;
    const number=Number(value);
    if(!['number','string'].includes(typeof value)||!Number.isInteger(number)||number<LIMITS.min||number>LIMITS.max)
      throw Error('Choose a whole-pixel '+label+' between '+LIMITS.min+' and '+LIMITS.max+', or leave it empty to use the project output size.');
    return number;
  }
  // {project, channel, follow, scene, width?, height?}; unknown keys are ignored so older drafts still restore.
  function normalize(raw={}){
    if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('Choose valid Signing source settings.');
    let project=plainText(raw.project,'project');
    if(project==='@self'||project==='@active')project='';
    if(project&&!/^[a-z0-9-]{3,40}$/.test(project))throw Error('Choose a valid Signing project.');
    const rawCh=raw.channel===undefined||raw.channel===null||raw.channel===''||raw.channel==='@current'?'live':raw.channel;
    const channel=rawCh;
    if(!['live','rehearsal'].includes(channel))throw Error('Choose Live event or Rehearsal for the Signing channel.');
    const scene=plainText(raw.scene,'scene');
    if(scene&&!/^[A-Za-z0-9_-]{1,80}$/.test(scene))throw Error('Choose a valid Signing scene.');
    const follow=raw.follow===undefined||raw.follow===null||raw.follow===''?(scene?'scene':'live'):raw.follow;
    if(!['live','scene'].includes(follow))throw Error('Choose Follow the live scene or a specific Signing scene.');
    if(follow==='scene'&&!scene)throw Error('Choose the Signing scene to show, or follow the live scene.');
    const width=size(raw.width,'width'),height=size(raw.height,'height');
    if(!width!==!height)throw Error('Set both the Signing source width and height, or neither to use the project output size.');
    // What the source shows: the whole Sign picture (today, the default, keys unchanged) or a see-through layer.
    const layer=raw.layer===undefined||raw.layer===null||raw.layer===''?'programme':raw.layer;
    if(!['programme','signature','signatory','page','plate','celebration','backdrop','title'].includes(layer))throw Error('Choose what the Signing source shows.');
    if(layer==='programme')return {project,channel,follow,scene:follow==='scene'?scene:'',...(width?{width,height}:{})};
    const signer=raw.signer===undefined||raw.signer===null||raw.signer===''?'session':plainText(raw.signer,'signer');
    if(signer!=='session'&&!/^[A-Za-z0-9_-]{1,80}$/.test(signer))throw Error('Choose a valid signer.');
    // A Page shows the page being signed ('session') or a chosen page; a Celebration plays for any page ('any') or a chosen one.
    let page=raw.page===undefined||raw.page===null?'':plainText(raw.page,'page');
    if(page&&page!=='session'&&page!=='any'&&!/^[A-Za-z0-9_-]{1,80}$/.test(page))throw Error('Choose a valid page.');
    if(!page||page==='session'||page==='any')page=layer==='celebration'?'any':'session';
    const signatures=raw.signatures===undefined||raw.signatures===null||raw.signatures===''?'all':raw.signatures;
    if(!['all','confirmed','none'].includes(signatures))throw Error('Choose which signatures the page shows: all, confirmed or none.');
    const hold=raw.hold===undefined||raw.hold===null||raw.hold===''?0:Number(raw.hold);
    if(!Number.isInteger(hold)||hold<0||hold>600)throw Error('Keep after signing: choose 0 (until the next signer) to 600 seconds.');
    const inkColor=raw.inkColor===undefined||raw.inkColor===null?'':String(raw.inkColor);
    if(inkColor&&!/^#[0-9a-f]{6}$/i.test(inkColor))throw Error('Choose an ink colour as #RRGGBB, or none for the project ink.');
    const background=raw.background==='paper'||raw.background==='clear'?raw.background:layer==='page'?'paper':'clear';
    return {project,channel,follow:'live',scene:'',layer,signer,page,background,signatures,hold,inkColor,outline:layer==='signatory'?raw.outline!==false:raw.outline===true,...(layer==='signatory'||layer==='title'?{tone:raw.tone==='dark'?'dark':'light'}:{}),
      ...(layer==='signatory'?{shape:raw.shape==='large'?'large':'strip',plate:raw.plate===true,words:raw.words!==false}:{}),
      ...(layer==='backdrop'?{fill:['light','shade','deep'].includes(raw.fill)?raw.fill:'room'}:{})};
  }

  /* ---------------------------------------------------------------- lazy engine */
  let loading=null;
  const ready=()=>!!(window.ShowaveSigning?.engine&&window.ShowaveSigning.Store&&window.ShowaveSigning.Programme);
  function inject(file){
    return new Promise((resolve,reject)=>{
      const script=document.createElement('script');script.async=false;
      script.src=new URL(file,base).href+'?v='+VERSION;
      script.onload=()=>{script.onload=script.onerror=null;resolve();};
      script.onerror=()=>{script.onload=script.onerror=null;script.remove();reject(Error('SHOWAVE could not load '+file+'.'));};
      (document.head||document.documentElement).append(script);
    });
  }
  function ensureEngine(){
    if(ready())return Promise.resolve(window.ShowaveSigning);
    if(loading)return loading;
    const files=[];
    if(typeof window.qrcode!=='function')files.push('openlive-qrcode.js');
    if(!window.ShowaveSigning?.engine)files.push('openlive-signing-engine.js');
    if(!window.ShowaveSigning?.Programme)files.push('openlive-signing-programme.js');
    loading=files.reduce((chain,file)=>chain.then(()=>inject(file)),Promise.resolve()).then(()=>{
      if(!ready())throw Error('The SHOWAVE Sign programme renderer is unavailable.');
      return window.ShowaveSigning;
    }).catch(error=>{loading=null;throw error;});
    return loading;
  }

  /* ---------------------------------------------------------------- shared service connections */
  const pool=new Map();
  function findStudio(){
    const candidates=[window];
    try{if(window.parent&&window.parent!==window)candidates.push(window.parent);}catch(_){}
    try{if(window.top&&!candidates.includes(window.top))candidates.push(window.top);}catch(_){}
    try{
      const top=window.top||window.parent;
      if(top&&top.frames){for(let i=0;i<top.frames.length;i++){try{candidates.push(top.frames[i]);}catch(_){}}}
    }catch(_){}
    for(const w of candidates){
      try{if(w&&w.ShowaveSigningStudio&&!w.ShowaveSigningStudio.failed)return w.ShowaveSigningStudio;}catch(_){}
    }
    return null;
  }
  function resolveTargetSync(config){
    if(config.project)return {project:config.project,channel:config.channel||'live'};
    const S=findStudio();
    if(S&&S.project&&S.project.id){
      return {project:S.project.id,channel:S.channel==='rehearsal'?'rehearsal':(config.channel||'live')};
    }
    try{
      const last=JSON.parse(localStorage.getItem('showave.signing.last')||'null');
      if(last&&last.project&&/^[a-z0-9-]{3,40}$/.test(last.project)){
        return {project:last.project,channel:last.channel==='rehearsal'?'rehearsal':(config.channel||'live')};
      }
    }catch(_){}
    return {project:'',channel:config.channel||'live'};
  }
  function resolveTargetAsync(SS,config){
    const sync=resolveTargetSync(config);
    if(sync.project)return Promise.resolve(sync);
    if(!SS||typeof SS.getJSON!=='function')return Promise.resolve(sync);
    return SS.getJSON('projects').then(m=>{
      const list=Array.isArray(m?.projects)?m.projects.slice().sort((a,b)=>(b.updatedAt||0)-(a.updatedAt||0)):[];
      return list[0]&&list[0].id?{project:list[0].id,channel:sync.channel}:sync;
    }).catch(()=>sync);
  }
  function openStore(SS,project,channel){
    const key=project+'|'+channel;let entry=pool.get(key);
    if(!entry){
      const store=new SS.Store({project,channel,role:'source',label:'SHOWAVE source'});
      // A source never resumes a signing session, so every page connection gets its own client id. The engine's
      // per-tab id would be shared by the Show window and its Broadcast frame and collide on the service.
      store.client=SS.util.uid('src-');
      entry={key,store,refs:0,initial:store.status};pool.set(key,entry);
      store.start();
    }
    entry.refs++;return entry;
  }
  function closeStore(entry){
    if(!entry||--entry.refs>0)return;
    pool.delete(entry.key);
    try{entry.store.close();}catch(_){}
  }
  // A page that already holds a project's connection (the guest screen) lends it to the sources it makes, instead of
  // opening a second one (sign-event-look-2026-11-18). The page keeps it: releasing the sources never closes it.
  function useStore(store){
    if(!store||typeof store.on!=='function'||!store.project)return false;
    const key=store.project+'|'+(store.channel==='rehearsal'?'rehearsal':'live');
    if(!pool.has(key))pool.set(key,{key,store,refs:1,initial:store.status});
    return true;
  }

  /* ---------------------------------------------------------------- standby card */
  function roundRect(ctx,x,y,w,h,r){
    ctx.beginPath();ctx.moveTo(x+r,y);ctx.lineTo(x+w-r,y);ctx.quadraticCurveTo(x+w,y,x+w,y+r);ctx.lineTo(x+w,y+h-r);ctx.quadraticCurveTo(x+w,y+h,x+w-r,y+h);
    ctx.lineTo(x+r,y+h);ctx.quadraticCurveTo(x,y+h,x,y+h-r);ctx.lineTo(x,y+r);ctx.quadraticCurveTo(x,y,x+r,y);ctx.closePath();
  }
  function fit(ctx,value,maxWidth){
    let label=String(value||'').replace(/\s+/g,' ').trim();
    if(ctx.measureText(label).width<=maxWidth)return label;
    let low=0,high=label.length;
    while(low<high){const mid=Math.ceil((low+high)/2);if(ctx.measureText(label.slice(0,mid)+'…').width<=maxWidth)low=mid;else high=mid-1;}
    return label.slice(0,low).trimEnd()+'…';
  }
  function lines(ctx,value,maxWidth,maxLines){
    const words=String(value||'').replace(/\s+/g,' ').trim().split(' ').filter(Boolean),out=[];let line='';
    for(let i=0;i<words.length;i++){
      const next=line?line+' '+words[i]:words[i];
      if(line&&ctx.measureText(next).width>maxWidth){
        if(out.length===maxLines-1){out.push(fit(ctx,words.slice(i).reduce((text,word)=>text+' '+word,line),maxWidth));return out;}
        out.push(line);line=words[i];
      }else line=next;
    }
    if(line)out.push(fit(ctx,line,maxWidth));
    return out;
  }
  function paintStandby(ctx,w,h,card){
    const s=Math.max(0.05,Math.min(w*0.9/1000,h*0.86/560,Math.min(w,h)/1080)),cx=w/2,cw=1000*s,ch=560*s,x=cx-cw/2,y=h/2-ch/2;
    ctx.save();
    try{
      ctx.setTransform(1,0,0,1,0,0);ctx.globalAlpha=1;ctx.globalCompositeOperation='source-over';ctx.clearRect(0,0,w,h);
      const sky=ctx.createLinearGradient(0,0,0,h);sky.addColorStop(0,PALETTE.deep);sky.addColorStop(1,PALETTE.base);ctx.fillStyle=sky;ctx.fillRect(0,0,w,h);
      const glow=ctx.createRadialGradient(cx,h/2,0,cx,h/2,Math.max(w,h)*0.55);glow.addColorStop(0,'rgba(10,132,255,0.12)');glow.addColorStop(1,'rgba(10,132,255,0)');
      ctx.fillStyle=glow;ctx.fillRect(0,0,w,h);
      ctx.shadowColor='rgba(0,0,0,0.55)';ctx.shadowBlur=48*s;ctx.shadowOffsetY=16*s;
      roundRect(ctx,x,y,cw,ch,10*s);ctx.fillStyle=PALETTE.panel;ctx.fill();
      ctx.shadowColor='transparent';ctx.shadowBlur=0;ctx.shadowOffsetY=0;
      ctx.lineWidth=Math.max(1,1.5*s);ctx.strokeStyle=PALETTE.line;ctx.stroke();
      ctx.save();roundRect(ctx,x,y,cw,ch,10*s);ctx.clip();
      const band=ctx.createLinearGradient(x,0,x+cw,0);band.addColorStop(0,PALETTE.accent);band.addColorStop(1,PALETTE.accent2);ctx.fillStyle=band;ctx.fillRect(x,y,cw,5*s);
      ctx.restore();
      ctx.textAlign='center';ctx.textBaseline='middle';
      // Status pill
      const tone=card.tone==='error'?PALETTE.red:card.tone==='live'?PALETTE.accent:PALETTE.amber,badge=String(card.badge||'Standby').toUpperCase();
      ctx.font='600 '+Math.round(19*s)+'px '+FONT;
      if('letterSpacing' in ctx)ctx.letterSpacing=Math.round(2*s)+'px';
      const bw=ctx.measureText(badge).width+64*s,bh=40*s,by=y+64*s;
      roundRect(ctx,cx-bw/2,by-bh/2,bw,bh,bh/2);ctx.fillStyle='rgba(255,255,255,0.05)';ctx.fill();ctx.lineWidth=Math.max(1,s);ctx.strokeStyle='rgba(255,255,255,0.10)';ctx.stroke();
      ctx.beginPath();ctx.arc(cx-bw/2+22*s,by,6*s,0,Math.PI*2);ctx.fillStyle=tone;ctx.fill();
      ctx.fillStyle=PALETTE.text;ctx.fillText(badge,cx+10*s,by+1*s);
      if('letterSpacing' in ctx)ctx.letterSpacing='0px';
      // Title
      ctx.font='600 '+Math.round(68*s)+'px '+FONT;ctx.fillStyle=PALETTE.text;ctx.fillText(fit(ctx,'SHOWAVE Sign',cw-96*s),cx,y+150*s);
      // Autograph flourish over a signing line
      const ox=cx,oy=y+252*s,k=s*1.05;
      ctx.lineCap='round';ctx.lineJoin='round';
      ctx.beginPath();ctx.moveTo(ox-230*k,oy+46*k);ctx.lineTo(ox+230*k,oy+46*k);ctx.lineWidth=Math.max(1,1.5*s);ctx.strokeStyle='rgba(255,255,255,0.16)';ctx.stroke();
      ctx.beginPath();ctx.moveTo(ox-252*k,oy+30*k);ctx.lineTo(ox-238*k,oy+44*k);ctx.moveTo(ox-238*k,oy+30*k);ctx.lineTo(ox-252*k,oy+44*k);ctx.strokeStyle='rgba(255,255,255,0.28)';ctx.lineWidth=Math.max(1,2*s);ctx.stroke();
      const pen=ctx.createLinearGradient(ox-180*k,0,ox+180*k,0);pen.addColorStop(0,PALETTE.accent);pen.addColorStop(1,PALETTE.accent2);
      ctx.beginPath();ctx.moveTo(ox-176*k,oy+28*k);
      ctx.bezierCurveTo(ox-150*k,oy-58*k,ox-112*k,oy-56*k,ox-118*k,oy+6*k);
      ctx.bezierCurveTo(ox-124*k,oy+58*k,ox-82*k,oy+40*k,ox-62*k,oy-8*k);
      ctx.bezierCurveTo(ox-48*k,oy-42*k,ox-30*k,oy-12*k,ox-20*k,oy+18*k);
      ctx.bezierCurveTo(ox-6*k,oy+52*k,ox+18*k,oy-38*k,ox+40*k,oy-18*k);
      ctx.bezierCurveTo(ox+60*k,oy+2*k,ox+54*k,oy+38*k,ox+82*k,oy+18*k);
      ctx.bezierCurveTo(ox+112*k,oy-4*k,ox+136*k,oy-28*k,ox+178*k,oy-24*k);
      ctx.strokeStyle=pen;ctx.lineWidth=Math.max(1.5,5*s);ctx.stroke();
      // Project, message and hint
      ctx.font='600 '+Math.round(29*s)+'px '+FONT;ctx.fillStyle=PALETTE.text;ctx.fillText(fit(ctx,card.detail,cw-120*s),cx,y+360*s);
      ctx.font='400 '+Math.round(25*s)+'px '+FONT;ctx.fillStyle=PALETTE.text;
      const message=lines(ctx,card.message,cw-140*s,2);
      message.forEach((row,index)=>ctx.fillText(row,cx,y+412*s+index*34*s));
      ctx.font='400 '+Math.round(21*s)+'px '+FONT;ctx.fillStyle=PALETTE.muted;
      const hintTop=y+(412+Math.max(1,message.length)*34+24)*s;
      lines(ctx,card.hint,cw-160*s,2).forEach((row,index)=>ctx.fillText(row,cx,hintTop+index*30*s));
    }finally{ctx.restore();}
  }

  /* ---------------------------------------------------------------- the event's design (sign-event-look-2026-11-18) */
  // Signatory pieces, the event title and the backdrop wear the look the guest signing screen has: the signing pad's
  // palette (SS.SignPad.palette: the first title card's glow as the accent on a charcoal of its hue, gold on charcoal
  // by default) and its lettering (SHOWAVE's own bold face, or the caption font a project chose on purpose). The
  // pad's file is fetched once, the first time a layer needs the look. Until it has loaded, or if it cannot, the
  // pad's own default (gold on charcoal) is used, so nothing waits for it; the bold face is drawn with as soon as
  // the pad has registered it (SignPad.faces), and Windows' own bold face until then.
  const UI_FONT='"Segoe UI Variable Text","Segoe UI",system-ui,-apple-system,Arial,sans-serif';
  const BRAND='"SHOWAVE Brand", "Segoe UI Variable Display", "Segoe UI", system-ui, -apple-system, Arial, sans-serif';
  // The pad's palette for a project without a title card (its own arithmetic on its gold, #D9A441), value for value.
  const LOOK=Object.freeze({'--sgp-bg':'#0E0D0B','--sgp-bg2':'#1A1712','--sgp-text':'#F4EFE6','--sgp-text2':'#BDB4A3','--sgp-accent':'#D9A441',
    '--sgp-accent-hi':'#DFB25F','--sgp-accent-deep':'#9F7220','--sgp-accent-text':'#16120B','--sgp-name-font':BRAND,'--sgp-display':BRAND,'--sgp-name-weight':'700','--sgp-display-weight':'800'});
  const SAME=Object.freeze({});      // a layer's answer when the picture on its canvas is already the right one
  let lookLoading=null;
  function ensureLook(){
    if(window.ShowaveSigning?.SignPad?.palette)return Promise.resolve(true);
    if(!lookLoading)lookLoading=ensureEngine().then(SS=>SS.SignPad?.palette?true:inject('openlive-signing-pad.js').then(()=>!!window.ShowaveSigning?.SignPad?.palette))
      .catch(()=>{lookLoading=null;return false;});
    return lookLoading;
  }
  const hexA=(hex,a)=>{const n=parseInt(String(hex||'#000000').slice(1),16)||0;return 'rgba('+((n>>16)&255)+','+((n>>8)&255)+','+(n&255)+','+a+')';};
  // The look's colours and fonts in one tone: light (ivory and the accent, for dark scenes) or dark (charcoal and the
  // deep accent, for bright scenes). key changes when, and only when, a picture drawn with the look would.
  function lookOf(st,tone){
    let p=LOOK;
    try{const made=window.ShowaveSigning?.SignPad?.palette?.(st||null);if(made&&/^#[0-9a-f]{6}$/i.test(made['--sgp-accent']||''))p=made;}catch(_){}
    const get=key=>{const value=p[key];return typeof value==='string'&&value?value:LOOK[key];},dark=tone==='dark';
    const names=['--sgp-bg','--sgp-bg2','--sgp-text','--sgp-text2','--sgp-accent','--sgp-accent-hi','--sgp-accent-deep','--sgp-accent-text','--sgp-name-font','--sgp-display','--sgp-name-weight','--sgp-display-weight'];
    return {dark,key:(dark?'dark|':'light|')+names.map(get).join('|'),bg:get('--sgp-bg'),bg2:get('--sgp-bg2'),
      text:dark?get('--sgp-bg'):get('--sgp-text'),soft:dark?get('--sgp-bg'):get('--sgp-text2'),softAlpha:dark?0.72:1,
      accent:dark?get('--sgp-accent-deep'):get('--sgp-accent'),hi:dark?get('--sgp-accent'):get('--sgp-accent-hi'),onAccent:dark?'#FFFFFF':get('--sgp-accent-text'),
      ink:dark?'#16181D':'#FFF8EA',edge:dark?'#FFFDF6':EDGE,nameFont:get('--sgp-name-font'),display:get('--sgp-display'),
      nameWeight:+get('--sgp-name-weight')||700,displayWeight:+get('--sgp-display-weight')||800};
  }
  // One line of text centred on x, on the baseline y: made smaller to fit o.max, with optional spacing (o.track, in
  // ems) and capitals. -> the size it was drawn at.
  function lookLine(ctx,value,x,y,o){
    let label=String(value==null?'':value).replace(/\s+/g,' ').trim(),size=o.size;
    if(o.caps)label=label.toUpperCase();
    if(!label)return 0;
    const spaced='letterSpacing' in ctx,track=spaced?o.track||0:0;
    const set=()=>{ctx.font=o.weight+' '+size+'px '+o.family;if(spaced)ctx.letterSpacing=(size*track).toFixed(2)+'px';return ctx.measureText(label).width-size*track;};
    const width=set();
    if(width>o.max){size=size*o.max/width;set();}
    ctx.textAlign='center';ctx.textBaseline='alphabetic';ctx.fillStyle=o.color;ctx.globalAlpha=o.alpha==null?1:o.alpha;
    ctx.fillText(label,x+size*track/2,y);
    ctx.globalAlpha=1;if(spaced)ctx.letterSpacing='0px';
    return size;
  }
  // A piece's own measures, in parts of its height: the state line, the top of the place for the signature, the rule,
  // and the name and the title on their lines under the rule. Large (16:9) is made for a signing screen, strip (12:5,
  // the first shape) for the foot of a camera picture. For a venue screen: with three pieces across a 1080 frame the
  // name is 50 px high and the title 25 px (they were 43 and 17 until the user's own pictures showed them small).
  const PIECE=Object.freeze({large:{kick:0.062,kickY:0.085,top:0.15,rule:0.64,span:0.72,name:0.155,nameY:0.185,title:0.078,titleY:0.115},
    strip:{kick:0.066,kickY:0.094,top:0.135,rule:0.63,span:0.56,name:0.15,nameY:0.19,title:0.074,titleY:0.125}});
  // A soft plate under a piece (the user's own pictures, 2026-11-18: a name crossing a strong line of the picture was
  // hard to read, and an edge alone did not fix it): the look's dark behind the light tone, its paper behind the dark
  // tone, fuller under the wording than under the signature, fading out at its edges. Made once per size and colour.
  const plates=new Map();
  function softPlate(doc,W,H,color,top,foot){
    const key=[W,H,color,top,foot].join('|');let plate=plates.get(key);
    if(plate)return plate;
    plate=doc.createElement('canvas');plate.width=W;plate.height=H;
    const g=plate.getContext('2d'),m=Math.round(H*0.075),soft=Math.max(2,Math.round(H*0.03)),fill=g.createLinearGradient(0,m,0,H-m);
    fill.addColorStop(0,hexA(color,top));fill.addColorStop(0.55,hexA(color,(top+foot)/2));fill.addColorStop(1,hexA(color,foot));
    if(typeof g.filter==='string')g.filter='blur('+soft+'px)';
    g.fillStyle=fill;roundRect(g,m,m,W-m*2,H-m*2,H*0.07);g.fill();
    if(plates.size>11)plates.delete(plates.keys().next().value);
    plates.set(key,plate);return plate;
  }
  // The look's rule: a line that fades out at both ends, with a diamond in the middle.
  function lookRule(ctx,x,y,width,thick,color,alpha,diamond){
    const x0=x-width/2,fade=ctx.createLinearGradient(x0,0,x0+width,0);
    fade.addColorStop(0,hexA(color,0));fade.addColorStop(0.2,hexA(color,alpha));fade.addColorStop(0.8,hexA(color,alpha));fade.addColorStop(1,hexA(color,0));
    ctx.fillStyle=fade;ctx.fillRect(x0,y-thick/2,width,thick);
    if(diamond>0){ctx.save();ctx.translate(x,y);ctx.rotate(Math.PI/4);ctx.fillStyle=color;ctx.globalAlpha=Math.min(1,alpha+0.25);ctx.fillRect(-diamond/2,-diamond/2,diamond,diamond);ctx.restore();}
  }

  /* ---------------------------------------------------------------- see-through layers (COMPOSE §5) */
  // Drawn by the engine on a transparent canvas, redrawn only when the record or the live ink changes.
  const LAYERS=Object.freeze({
    signature:{w:1200,h:400,label:'Live signature',t:{x:0.55,y:0.68,w:0.4,h:0.237,rotation:0}},
    page:{w:2048,h:1448,label:'Page',t:{x:0.142,y:0.05,w:0.716,h:0.9,rotation:0}},
    plate:{w:1920,h:200,label:'Signer plate',t:{x:0,y:0.78,w:1,h:0.185,rotation:0}},
    celebration:{w:1920,h:1080,label:'Celebration',t:{x:0,y:0,w:1,h:1,rotation:0}},
    signatory:{w:1200,h:500,label:'Signatory',t:{x:0.36,y:0.74,w:0.28,h:0.2074,rotation:0}},
    backdrop:{w:1920,h:1080,label:'Backdrop',t:{x:0,y:0,w:1,h:1,rotation:0}},
    title:{w:1600,h:420,label:'Event title',t:{x:0.1,y:0.08,w:0.8,h:0.3733,rotation:0}}});
  const PIECE_LARGE=Object.freeze({w:1024,h:576,label:'Signatory',t:{x:0.34,y:0.6,w:0.32,h:0.32,rotation:0}});   // a large piece: 16:9
  // Where a piece holds the signature, in parts of the piece's own picture, for a signature of the given shape; the
  // piece's own shape with it. The guest screen marks the place there when it shows the scene (sign-event-look).
  function pieceField(shape,aspect){
    const large=shape==='large',L=large?PIECE_LARGE:LAYERS.signatory,G=PIECE[large?'large':'strip'],a=aspect>0?+aspect:3;
    const ry=L.h*G.rule,fh=Math.min(L.w*0.92/a,(ry-L.h*G.top)/0.86),fw=fh*a;
    return {x:(L.w-fw)/2/L.w,y:(ry-fh*0.86)/L.h,w:fw/L.w,h:fh/L.h,aspect:L.w/L.h};
  }
  const STALE_MS=20000;   // a celebration older than this never plays (the Sign programme's rule)
  const EDGE='#0B0C10';    // Outline: a dark edge under ink and text, for camera shots
  const edgeSteps=w=>{const o=Math.max(2,Math.round(w/800));return [[-o,0],[o,0],[0,-o],[0,o]];};
  // A page's place in a 16:9 frame: centred at 90 % of the height (of the width for a page wider than the frame).
  function pageBox(pa){let h=0.9,w=h*pa*9/16;if(w>0.9){w=0.9;h=w*16/9/pa;}return {x:(1-w)/2,y:(1-h)/2,w,h,rotation:0};}
  function createLayer(config,options){
    const L=config.layer==='signatory'&&config.shape==='large'?PIECE_LARGE:LAYERS[config.layer],doc=options.document||document,el=doc.createElement('canvas');
    el.width=L.w;el.height=L.h;el.setAttribute('data-preserve-typography','');el.setAttribute('role','img');el.setAttribute('aria-label','SHOWAVE Sign · '+L.label);
    const ctx=el.getContext('2d');if(!ctx)throw Error('The Signing source canvas is unavailable.');
    let disposed=false,entry=null,SSref=null,starting=false,loadError='',dirty=true,drawn='',lastSigner=null,clearAt=0,preparation=null;
    let seen=0,shownPage='',assets=null,assetsKey='',base=null,edge=null,baseKey='',pageAspect=0,motion=null,motionAt=0,motionDrawn=-1,fontsSeen=0,stillKey='';
    let wordsOn=config.words!==false;   // a signatory's name and title under the signature (sign-row-keys-2026-11-22)
    let studioUnsubs=[],resolvedProject=config.project||'',resolvedChannel=config.channel||'live';
    const played=Object.create(null),store=()=>entry?.store||null;
    const onState=(st,meta)=>{seen++;dirty=true;if(config.layer==='celebration'&&meta&&meta.ops&&!meta.full)celebrate(st,meta.ops);};
    // Live ink is redrawn only where it shows (sign-event-look-2026-11-18): the piece of whoever is signing, not the
    // other signatories' pieces, the title or the backdrop, which would each be painted again for every pen movement.
    const onLive=()=>{
      if(config.layer==='backdrop'||config.layer==='title')return;
      if(config.layer==='signatory'&&config.signer!=='session'){const writing=store()?.state?.session;if(!writing||writing.signerId!==config.signer)return;}
      dirty=true;
    },onFonts=()=>{seen++;fontsSeen++;dirty=true;};
    function detachEntry(){
      if(!entry)return;
      try{entry.store.off('state',onState);entry.store.off('live',onLive);entry.store.off('fonts',onFonts);}catch(_){}
      closeStore(entry);entry=null;
    }
    function bindStudio(){
      if(studioUnsubs.length)return;
      const S=findStudio();
      if(!S||typeof S.on!=='function')return;
      try{
        studioUnsubs.push(S.on('page',()=>{seen++;dirty=true;}));
        studioUnsubs.push(S.on('select',()=>{seen++;dirty=true;}));
        if(!config.project){
          const retarget=()=>{if(disposed)return;const t=resolveTargetSync(config);if(t.project&&(t.project!==resolvedProject||t.channel!==resolvedChannel)){detachEntry();start();}};
          studioUnsubs.push(S.on('project',retarget));
          studioUnsubs.push(S.on('channel',retarget));
        }
      }catch(_){}
    }
    function start(){
      if(disposed||entry||starting)return;
      bindStudio();
      starting=true;
      ensureEngine().then(SS=>resolveTargetAsync(SS,config).then(target=>{
        starting=false;if(disposed||entry)return;SSref=SS;
        if(!target.project)return;
        resolvedProject=target.project;resolvedChannel=target.channel||'live';
        loadError='';entry=openStore(SS,resolvedProject,resolvedChannel);
        entry.store.on('state',onState).on('live',onLive);try{entry.store.on('fonts',onFonts);}catch(_){}dirty=true;
      }),error=>{starting=false;if(!disposed)loadError=error.message||String(error);});
    }
    // Whoever is signing; after they confirm, their signature stays until the next signer (hold 0) or for hold seconds.
    function signerOf(st){
      const all=st.signers||{};
      if(config.signer!=='session')return all[config.signer]||null;
      const now_=st.session&&st.session.signerId?all[st.session.signerId]:null;
      if(now_){if(lastSigner!==now_.id){lastSigner=now_.id;}clearAt=0;return now_;}
      const last=lastSigner?all[lastSigner]:null;
      if(last&&last.signature){
        if(config.hold>0){if(!clearAt)clearAt=now()+config.hold*1000;if(now()>=clearAt)return null;}
        return last;
      }
      const M=SSref?.model;
      const S=findStudio();
      if(S&&S.selection&&S.selection.kind==='field'&&all[S.selection.id])return all[S.selection.id];
      const latest=M?.lastSigned?.(st);
      if(latest)return latest;
      return M?.nextUnsigned?.(st)||(st.order&&st.order[0]&&all[st.order[0]])||null;
    }
    function clear(){ctx.setTransform(1,0,0,1,0,0);ctx.globalAlpha=1;ctx.globalCompositeOperation='source-over';ctx.clearRect(0,0,el.width,el.height);stillKey='';}
    function drawSignature(SS,st){
      clear();const s=signerOf(st);if(!s||!s.marker)return 'standby';
      const C=SS.compose,M=SS.model,page=M.page(st,s.marker.page);if(!page)return 'standby';
      const d=(M.pageDoc&&M.pageDoc(st,page))||st.doc||{w:297,h:210},pa=(d.w||297)/(d.h||210),a=(s.signature&&s.signature.aspect)||s.marker.aspect||3;
      const W=el.width,H=el.height,fw=Math.min(W*0.92,H*0.76*a),fh=fw/a,rh=fh/(s.marker.h||0.1),rw=rh*pa;
      const rect={x:W/2-s.marker.cx*rw,y:H*0.44-s.marker.cy*rh,w:rw,h:rh};
      if(config.background==='paper'){ctx.fillStyle=page.bg||'#FFFFFF';ctx.fillRect(0,0,W,H);try{C.renderPage(ctx,st,page,rect,{},{});}catch(_){}}
      // Only this signer: a record view that holds one signatory, with signature line and name caption.
      const one=Object.assign({},st,{order:[s.id],signers:{[s.id]:s}});
      const opts={confirmed:true,session:true,live:store().liveStrokes,lines:true,captions:true,placeholders:false};
      if(config.outline){
        // A dark edge under the ink so it reads over a camera picture: four offset passes, no blur, no readback.
        [[-2,0],[2,0],[0,-2],[0,2]].forEach(([dx,dy])=>{ctx.setTransform(1,0,0,1,dx,dy);C.drawAutographs(ctx,one,page.id,rect,Object.assign({},opts,{ink:EDGE}));});
        ctx.setTransform(1,0,0,1,0,0);
      }
      C.drawAutographs(ctx,one,page.id,rect,config.inkColor?Object.assign({},opts,{ink:config.inkColor}):opts);
      return 'ready';
    }
    // One signatory as a piece of a scene, in the event's design (sign-event-look-2026-11-18; first drawn plain by
    // sign-pieces-2026-11-18): a state line (Signing now, Signed), the live signature, a rule with a diamond, the name
    // in the look's bold face and the title in small capitals, on clear. Two shapes: large (16:9, made for a signing
    // screen) and strip (12:5, the first shape, for the foot of a camera picture). The rule keeps one height
    // whatever the signature's shape, so pieces line up in a row. Its measures are PIECE's, parts of its height.
    // With a plate (config.plate) it lies on a soft plate, so it reads on a picture or a camera shot.
    function drawSignatory(SS,st){
      const s=signerOf(st);if(!s||!s.marker){clear();return 'standby';}
      const C=SS.compose,M=SS.model,page=M.page(st,s.marker.page);if(!page){clear();return 'standby';}
      const G=PIECE[config.shape==='large'?'large':'strip'],K=lookOf(st,config.tone);
      const d=(M.pageDoc&&M.pageDoc(st,page))||st.doc||{w:297,h:210},pa=(d.w||297)/(d.h||210),a=(s.signature&&s.signature.aspect)||s.marker.aspect||3;
      const W=el.width,H=el.height,cx=W/2,ry=H*G.rule,fh=Math.min(W*0.92/a,(ry-H*G.top)/0.86),fw=fh*a,fx=(W-fw)/2,fy=ry-fh*0.86;
      const rh=fh/(s.marker.h||0.1),rw=rh*pa,rect={x:fx+fw/2-s.marker.cx*rw,y:fy+fh/2-s.marker.cy*rh,w:rw,h:rh};
      const signed=!!s.signature,signing=!signed&&!!(st.session&&st.session.signerId===s.id),say=signed?'Signed':signing?'Signing now':'';
      // A piece nobody is signing on looks the same until something it shows changes (its signatory, signature, place
      // or look): until then it is not painted again, however many strokes another signatory saves meanwhile.
      let key='';
      if(config.signer!=='session'&&!signing){
        const g=s.signature,m=s.marker;let ownInks=false;try{ownInks=!!M.inkOptions(st).ownInk;}catch(_){}
        key=['piece',K.key,fontsSeen,config.shape,config.outline?1:0,config.plate?1:0,wordsOn?1:0,config.inkColor,W,H,pa,(st.order||[]).indexOf(s.id),s.name,s.title,s.org,s.placeholder?1:0,m.page,m.cx,m.cy,m.h,m.aspect,
          g?[(g.strokes||[]).length,g.signedAt,g.aspect,g.ink].join(','):'',ownInks?1:0,st.settings&&st.settings.ink].join('\u0001');
        if(key===stillKey)return SAME;
      }
      clear();
      if(config.plate)ctx.drawImage(softPlate(doc,W,H,K.dark?'#FFFDF6':K.bg,K.dark?0.42:0.34,K.dark?0.72:0.62),0,0);
      // The ink: this layer's own colour when one is set; else the signatory's own ink where it reads in this tone
      // (gold, ivory or white on a dark scene; navy, black or blue on a bright one); else the tone's.
      const lum=SS.util.luminance,reads=c=>typeof c==='string'&&/^#[0-9a-f]{6}$/i.test(c)&&(K.dark?lum(c)<=0.5:lum(c)>=0.42);
      let own='';try{own=signed?(M.inkOptions(st).ownInk&&M.validInk(s.signature.ink))||'':signing?M.sessionInk(st,s)||'':'';}catch(_){}
      const projectInk=st.settings&&st.settings.ink,ink=config.inkColor||(reads(own)?own:K.dark&&reads(projectInk)?projectInk:K.ink);
      const one=Object.assign({},st,{order:[s.id],signers:{[s.id]:s}});
      const opts={confirmed:true,session:true,live:store().liveStrokes,lines:false,captions:false,placeholders:false};
      const cap=(typeof M.caption==='function'&&M.caption(s))||{name:String((M.displayName?M.displayName(st,s):s.name)||''),
        title:[s.title,s.org].filter(x=>x&&String(x).trim()).map(x=>String(x).trim()).join(', ')};
      // The state line, the rule and the wording: in the look's colours, or (flat) in one colour for the edge.
      const words=flat=>{
        const accent=flat||(signing?K.hi:K.accent),k=H*G.kick;
        if(say){
          const spaced='letterSpacing' in ctx,label=say.toUpperCase();
          ctx.font='700 '+k+'px '+UI_FONT;if(spaced)ctx.letterSpacing=(k*0.24).toFixed(2)+'px';
          const tw=ctx.measureText(label).width-(spaced?k*0.24:0),mark=k*1.12,gap=k*0.5,x0=cx-(mark+gap+tw)/2,my=H*G.kickY,mx=x0+mark/2;
          ctx.textAlign='left';ctx.textBaseline='middle';ctx.fillStyle=accent;ctx.fillText(label,x0+mark+gap,my+k*0.05);
          if(spaced)ctx.letterSpacing='0px';
          if(signed){    // a small seal with a tick
            ctx.beginPath();ctx.arc(mx,my,mark/2,0,Math.PI*2);ctx.fill();
            if(!flat){ctx.strokeStyle=K.onAccent;ctx.lineWidth=Math.max(1.5,k*0.14);ctx.lineCap='round';ctx.lineJoin='round';
              ctx.beginPath();ctx.moveTo(mx-mark*0.23,my+mark*0.02);ctx.lineTo(mx-mark*0.06,my+mark*0.19);ctx.lineTo(mx+mark*0.24,my-mark*0.17);ctx.stroke();}
          }else{         // a lit dot
            if(!flat){ctx.globalAlpha=0.3;ctx.beginPath();ctx.arc(mx,my,mark*0.5,0,Math.PI*2);ctx.fill();ctx.globalAlpha=1;}
            ctx.beginPath();ctx.arc(mx,my,mark*0.27,0,Math.PI*2);ctx.fill();
          }
        }
        if(signing&&!flat){ctx.save();ctx.shadowColor=hexA(K.hi,0.9);ctx.shadowBlur=H*0.035;lookRule(ctx,cx,ry,W*G.span,Math.max(2,H*0.008),accent,1,H*0.026);ctx.restore();}
        else lookRule(ctx,cx,ry,W*G.span,Math.max(2,H*(signing?0.008:0.0055)),accent,flat||say?1:0.72,H*(say?0.022:0.018));
        if(wordsOn){   // off: the signature alone, for a page that prints the name and title itself (sign-row-keys-2026-11-22)
        lookLine(ctx,cap.name,cx,ry+H*G.nameY,{size:H*G.name,weight:K.nameWeight,family:K.nameFont,max:W*0.95,color:flat||K.text});
        lookLine(ctx,cap.title,cx,ry+H*(G.nameY+G.titleY),{size:H*G.title,weight:600,family:UI_FONT,max:W*0.92,color:flat||K.soft,alpha:flat?1:K.softAlpha,track:0.2,caps:true});
        }
      };
      if(signing){
        // Signing now: a warm light on the place being signed.
        const r=Math.min(fw*0.56,W*0.5),light=ctx.createRadialGradient(0,0,0,0,0,r);
        light.addColorStop(0,hexA(K.hi,K.dark?0.22:0.17));light.addColorStop(1,hexA(K.hi,0));
        ctx.save();ctx.translate(cx,fy+fh*0.52);ctx.scale(1,0.48);ctx.fillStyle=light;ctx.fillRect(-r,-r,r*2,r*2);ctx.restore();
      }
      if(config.outline){
        // An edge under the ink and the wording, so the piece reads over a camera picture: dark under the light tone,
        // pale under the dark one.
        edgeSteps(W).forEach(([dx,dy])=>{ctx.setTransform(1,0,0,1,dx,dy);C.drawAutographs(ctx,one,page.id,rect,Object.assign({},opts,{ink:K.edge}));words(K.edge);});
        ctx.setTransform(1,0,0,1,0,0);
      }
      C.drawAutographs(ctx,one,page.id,rect,Object.assign({},opts,{ink}));words('');
      stillKey=key;return 'ready';
    }
    // The event's backdrop (sign-event-look-2026-11-18): the room of the guest signing screen across the whole frame -
    // a charcoal of the accent's hue, lifted in the middle, under a warm light from above, darker towards the edges,
    // with soft pools of the accent and a fine frame. Painted once, and again only when the project's palette changes.
    // As a shade (config.fill: light, shade or deep) it is see-through instead: the scene's own picture stays the
    // backdrop and is held down under the look's charcoal, deeper towards the edges, inside the same fine frame, so
    // the title and the names read on it (the user's own pictures, 2026-11-18: the room covered them).
    function drawBackdrop(st){
      const K=lookOf(st,'light'),W=el.width,H=el.height,fill=config.fill||'room',key='backdrop|'+fill+'|'+K.key+'|'+W+'x'+H;
      if(key===stillKey)return SAME;
      const u=W/1920,deep={light:0.34,shade:0.52,deep:0.7}[fill]||0;
      const oval=(x,y,rx,ry,stops,all)=>{
        const g=ctx.createRadialGradient(0,0,0,0,0,rx);stops.forEach(([at,color])=>g.addColorStop(at,color));
        ctx.save();ctx.translate(x,y);ctx.scale(1,ry/rx);ctx.fillStyle=g;const far=all?(W+H)*4:rx;ctx.fillRect(-far,-far,far*2,far*2);ctx.restore();
      };
      ctx.setTransform(1,0,0,1,0,0);ctx.globalAlpha=1;ctx.globalCompositeOperation='source-over';
      if(deep){
        ctx.clearRect(0,0,W,H);
        ctx.fillStyle=hexA(K.bg,deep);ctx.fillRect(0,0,W,H);
        oval(W/2,-H*0.08,W*0.7,H*0.55,[[0,hexA(K.accent,0.1)],[0.72,hexA(K.accent,0)]]);
        oval(W/2,H*0.42,W*1.3,H*1.2,[[0,'rgba(0,0,0,0)'],[0.46,'rgba(0,0,0,0)'],[1,'rgba(0,0,0,'+(0.42+deep*0.3).toFixed(2)+')']],true);
      }else{
      ctx.fillStyle=K.bg;ctx.fillRect(0,0,W,H);
      oval(W/2,H*0.46,W*1.2,H*0.95,[[0,K.bg2],[0.62,hexA(K.bg2,0)]]);
      oval(W/2,-H*0.08,W*0.7,H*0.55,[[0,hexA(K.accent,0.2)],[0.72,hexA(K.accent,0)]]);
      // Pools of the accent, like stage light: where the guest screen has them, still.
      [[8,18,340],[22,74,240],[41,8,170],[58,86,400],[74,26,280],[88,64,210],[95,10,150],[33,46,130],[66,52,190]].forEach(([x,y,size],i)=>{
        const r=size*u*0.62;oval(W*x/100,H*y/100,r,r,[[0,hexA(K.accent,0.25*(0.26+(i%3)*0.11))],[0.68,hexA(K.accent,0)]]);
      });
      oval(W/2,H*0.42,W*1.3,H*1.2,[[0,'rgba(0,0,0,0)'],[0.52,'rgba(0,0,0,0)'],[1,'rgba(0,0,0,0.62)']],true);
      }
      // A fine frame: one line of the accent, a fainter one inside it, a diamond at the middle of the top and the foot.
      const m=34*u,inner=m+11*u;
      ctx.lineWidth=Math.max(1,1.5*u);ctx.strokeStyle=hexA(K.accent,0.36);roundRect(ctx,m,m,W-m*2,H-m*2,10*u);ctx.stroke();
      ctx.lineWidth=Math.max(1,u);ctx.strokeStyle=hexA(K.accent,0.13);roundRect(ctx,inner,inner,W-inner*2,H-inner*2,5*u);ctx.stroke();
      [[W/2,m],[W/2,H-m]].forEach(([x,y])=>{ctx.save();ctx.translate(x,y);ctx.rotate(Math.PI/4);ctx.fillStyle=K.accent;ctx.globalAlpha=0.85;ctx.fillRect(-5*u,-5*u,10*u,10*u);ctx.restore();});
      // A grain too faint to see, so the dark gradients do not band on an LED screen or in a stream.
      const tile=doc.createElement('canvas');tile.width=tile.height=128;
      const grain=tile.getContext('2d'),dots=grain.createImageData(128,128);let seed=20261118;
      for(let i=0;i<dots.data.length;i+=4){seed=(Math.imul(seed,1664525)+1013904223)>>>0;const v=seed>>>24;dots.data[i]=dots.data[i+1]=dots.data[i+2]=v>127?255:0;dots.data[i+3]=v&7;}
      grain.putImageData(dots,0,0);ctx.fillStyle=ctx.createPattern(tile,'repeat');ctx.fillRect(0,0,W,H);tile.width=tile.height=1;
      stillKey=key;return 'ready';
    }
    // The event's title (sign-event-look-2026-11-18): what the project's first title card says - its headline as a
    // spaced line of capitals, its title, its line (the event's own title, venue and date when the card has none) -
    // in the event's design, on clear. Painted again only when the words or the look change.
    function drawTitle(SS,st){
      const M=SS.model,K=lookOf(st,config.tone),W=el.width,H=el.height,cx=W/2;
      const e=st.event||{},card=((st.scenes||[]).find(scene=>scene&&scene.type==='title'&&scene.card)||{}).card||{};
      const tidy=value=>{let text=String(value==null?'':value);try{text=M.tokens(st,text);}catch(_){}return text.replace(/\s+/g,' ').trim();};
      let title=tidy(card.title||e.title),head=tidy(card.headline||(e.kind==='launch'?'Official Launch':'Signing Ceremony'));
      const line=tidy(card.line)||[e.venue,e.date].map(tidy).filter(Boolean).join('  ·  ')||tidy(e.subtitle);
      if(!title){title=head;head='';}
      const key=['title',K.key,config.outline?1:0,fontsSeen,W,H,head,title,line].join('\u0001');
      if(key===stillKey)return SAME;
      clear();
      const max=W*0.96,ks=H*0.074,ls=H*0.076,measure=(text,size)=>{ctx.font=K.displayWeight+' '+size+'px '+K.display;return ctx.measureText(text).width;};
      let ts=H*0.34,rows=[title];const wide=measure(title,ts);
      if(wide>max){
        const fitted=ts*max/wide,parts=title.split(' ');
        if(fitted>=H*0.215||parts.length<2)ts=fitted;
        else{          // two lines, as even as the words allow
          let best=null;
          for(let i=1;i<parts.length;i++){const first=parts.slice(0,i).join(' '),second=parts.slice(i).join(' '),w=Math.max(measure(first,100),measure(second,100));if(!best||w<best.w)best={w,rows:[first,second]};}
          rows=best.rows;ts=Math.min(H*0.24,100*max/best.w);
        }
      }
      const block=(head?ks*2:0)+rows.length*ts*1.04+ts*0.34+(line?ls*1.75:0),top=Math.max(0,(H-block)/2);
      const paint=flat=>{
        let y=top;
        if(head){y+=ks;lookLine(ctx,head,cx,y,{size:ks,weight:700,family:UI_FONT,max,color:flat||K.accent,track:0.3,caps:true});y+=ks;}
        rows.forEach(row=>{y+=ts*0.86;lookLine(ctx,row,cx,y,{size:ts,weight:K.displayWeight,family:K.display,max,color:flat||K.text});y+=ts*0.18;});
        y+=ts*0.2;lookRule(ctx,cx,y,W*0.2,Math.max(2,H*0.008),flat||K.accent,1,H*0.036);y+=ts*0.14;
        if(line){y+=ls*1.3;lookLine(ctx,line,cx,y,{size:ls,weight:500,family:UI_FONT,max,color:flat||K.soft,alpha:flat?1:K.softAlpha,track:0.08});}
      };
      if(config.outline){edgeSteps(W).forEach(([dx,dy])=>{ctx.setTransform(1,0,0,1,dx,dy);paint(K.edge);});ctx.setTransform(1,0,0,1,0,0);}
      paint('');
      stillKey=key;return 'ready';
    }
    // The page being signed: the signer's page while they sign, the operator's selected page in Library, or the first page.
    function pageOf(SS,st){
      const M=SS.model;
      if(config.page!=='session')return M.page(st,config.page)||null;
      const all=st.signers||{},now_=st.session&&st.session.signerId?all[st.session.signerId]:null;
      if(now_&&now_.marker&&M.page(st,now_.marker.page)){shownPage=now_.marker.page;return M.page(st,shownPage);}
      const S=findStudio();
      if(S&&S.page&&M.page(st,S.page))return M.page(st,S.page);
      if(st.settings&&st.settings.page&&M.page(st,st.settings.page))return M.page(st,st.settings.page);
      if(shownPage&&M.page(st,shownPage))return M.page(st,shownPage);
      const next=(st.order||[]).map(id=>all[id]).find(s=>s&&s.marker&&!s.signature&&M.page(st,s.marker.page));
      const live=(st.scenes||[]).find(s=>s&&s.id===(st.settings&&st.settings.scene)),first=((st.content&&st.content.pages)||[])[0];
      const id=next?next.marker.page:live&&live.page&&M.page(st,live.page)?live.page:first&&first.id;
      return id?M.page(st,id)||null:null;
    }
    // The page at its own aspect (sign-page-sizes-2026-11-22: a page may have a size of its own, else the document's),
    // long side 2048: the size changes only when the page shown has another shape.
    function fitPage(st){
      const pg=SSref&&SSref.model&&SSref.model.pageDoc?pageOf(SSref,st):null,d=(pg&&SSref.model.pageDoc(st,pg))||st.doc||{},pa=(+d.w||297)/(+d.h||210);
      if(pa===pageAspect)return false;
      pageAspect=pa;runtime.initialTransform=pageBox(pa);
      const w=pa>=1?2048:Math.max(64,Math.round(2048*pa)),h=pa>=1?Math.max(64,Math.round(2048/pa)):2048;
      if(el.width===w&&el.height===h)return false;
      el.width=w;el.height=h;baseKey='';return true;
    }
    function drawPage(SS,st){
      const page=pageOf(SS,st);
      if(!page){clear();return 'standby';}
      const C=SS.compose,W=el.width,H=el.height,rect={x:0,y:0,w:W,h:H};
      // A page's images load once; until they have, the previous picture stays (never a half-drawn page).
      const ids=(page.layers||[]).filter(l=>l&&l.type==='image'&&l.mediaId).map(l=>l.mediaId).join(','),want=page.id+'|'+ids;
      if(want!==assetsKey){
        assetsKey=want;assets=null;
        const done=a=>{if(!disposed&&assetsKey===want){assets=a||{};dirty=true;}};
        SS.pageAssets(store(),page.id).then(done,()=>done({}));
      }
      if(!assets)return drawn||'standby';
      // The designed page with its confirmed signatures, kept while only the live ink changes.
      const key=[want,seen,W,H].join('|');
      if(key!==baseKey){
        if(!base)base=doc.createElement('canvas');
        if(base.width!==W||base.height!==H){base.width=W;base.height=H;}
        const b=base.getContext('2d');b.setTransform(1,0,0,1,0,0);b.globalAlpha=1;b.globalCompositeOperation='source-over';b.clearRect(0,0,W,H);
        // Paper off: the page's text only (no paper colour, artwork or frame), so it reads over a camera picture.
        const paper=config.background==='paper',view=paper?page:Object.assign({},page,{bg:'rgba(0,0,0,0)',frame:'none',layers:(page.layers||[]).filter(l=>l&&l.type==='text')});
        if(!paper&&config.outline){
          // The text's dark edge: its silhouette drawn four times, offset, under it (compositing only, no readback).
          if(!edge)edge=doc.createElement('canvas');
          if(edge.width!==W||edge.height!==H){edge.width=W;edge.height=H;}
          const g=edge.getContext('2d');g.setTransform(1,0,0,1,0,0);g.globalAlpha=1;g.globalCompositeOperation='source-over';g.clearRect(0,0,W,H);
          C.renderPage(g,st,view,rect,assets,{darkness:0});
          g.globalCompositeOperation='source-in';g.fillStyle=EDGE;g.fillRect(0,0,W,H);g.globalCompositeOperation='source-over';
          edgeSteps(W).forEach(([dx,dy])=>b.drawImage(edge,dx,dy));
        }
        C.renderPage(b,st,view,rect,assets,{darkness:0});
        if(config.signatures!=='none')pageInk(C,b,st,page,rect,{confirmed:true,session:false,placeholders:false});
        baseKey=key;
      }
      clear();ctx.drawImage(base,0,0);
      if(config.signatures==='all'&&st.session&&st.session.signerId)
        pageInk(C,ctx,st,page,rect,{confirmed:false,session:true,live:store().liveStrokes,lines:false,captions:false,placeholders:false});
      return 'ready';
    }
    // The page's signatures in the layer's ink colour (the project's ink when none), over a dark edge with Outline.
    function pageInk(C,g,st,page,rect,opts){
      if(config.outline){
        const dark=Object.assign({},opts,{lines:false,ink:EDGE});
        edgeSteps(el.width).forEach(([dx,dy])=>{g.setTransform(1,0,0,1,dx,dy);C.drawAutographs(g,st,page.id,rect,dark);});
        g.setTransform(1,0,0,1,0,0);
      }
      C.drawAutographs(g,st,page.id,rect,config.inkColor?Object.assign({},opts,{ink:config.inkColor}):opts);
    }
    function drawPlate(SS,st){
      clear();const s=signerOf(st);if(!s)return 'standby';
      const M=SS.model,C=SS.compose,name=String((M.displayName?M.displayName(st,s):s.name)||'').trim(),role=String(s.title||s.role||'').trim();
      const W=el.width,H=el.height,face=(C.captionFont&&C.captionFont(st))||FONT,signing=!!(st.session&&st.session.signerId===s.id),bw=Math.min(W-96,W*0.62);
      ctx.fillStyle='rgba(8,10,14,0.74)';roundRect(ctx,48,H*0.1,bw,H*0.8,10);ctx.fill();
      ctx.textBaseline='middle';ctx.textAlign='left';
      ctx.fillStyle='#9FC3FF';ctx.font='600 24px '+FONT;if('letterSpacing' in ctx)ctx.letterSpacing='2px';ctx.fillText(signing?'NOW SIGNING':'SIGNED',80,H*0.28);if('letterSpacing' in ctx)ctx.letterSpacing='0px';
      ctx.fillStyle='#FFFFFF';ctx.font='600 54px '+face;ctx.fillText(fit(ctx,name||'Signatory',bw-64),80,H*0.55);
      if(role){ctx.fillStyle='rgba(255,255,255,0.8)';ctx.font='400 28px '+face;ctx.fillText(fit(ctx,role,bw-64),80,H*0.79);}
      return 'ready';
    }
    // The page a celebration is for: the page of the signature confirmed with it, or (a replay) the live scene's page.
    function pageOfOps(st,ops){
      for(const o of ops){
        const id=o&&o.path&&o.path[0]==='signers'&&(o.op==='set'&&o.path[2]==='signature'||o.op==='merge'&&o.path.length===2&&o.value&&o.value.signature)?o.path[1]:'';
        const s=id&&st.signers&&st.signers[id];if(s&&s.marker)return s.marker.page;
      }
      const live=(st.scenes||[]).find(s=>s&&s.id===(st.settings&&st.settings.scene));
      return live&&live.page||'';
    }
    // A fresh celebration op plays once, whatever the scene (never on a reload, a resync or when older than 20 s);
    // style none and celebration = null stop it on the next frame.
    function celebrate(st,ops){
      for(const o of ops){
        if(!o||!o.path||o.path[0]!=='celebration'||o.path.length!==1||o.op!=='set')continue;
        const c=o.value;
        if(!c){motion=null;continue;}
        if(!c.id||played[c.id])continue;
        played[c.id]=true;
        if(Math.abs(store().now()-(+c.at||0))>STALE_MS)continue;
        const set=(st.settings&&st.settings.celebration)||{},style=c.style||set.style||'fireworks';
        if(style==='none'){motion=null;continue;}
        if(config.page!=='any'&&pageOfOps(st,ops)!==config.page)continue;
        const make=SSref&&SSref.celebrate&&SSref.celebrate.make;
        if(typeof make!=='function'){loadError='Celebration layers need the updated Sign engine.';continue;}
        // The Sign programme's seed, so every screen draws the same celebration.
        let seed=0;for(let i=0;i<c.id.length;i++)seed=(seed*31+c.id.charCodeAt(i))&0x7fffffff;
        motion=make(style,{rect:{w:el.width,h:el.height},seed:seed||7,durationMs:Math.min(60,Math.max(1,+set.seconds||6))*1000})||null;
        motionAt=now();motionDrawn=-1;
      }
    }
    function renderCelebration(){
      if(!motion){if(drawn!=='standby'){clear();drawn='standby';return true;}return false;}
      const t=now()-motionAt;
      if(motionDrawn>=0&&t-motionDrawn<8)return false;   // asked again within the same frame (several monitors)
      motion.freeze(t);clear();motionDrawn=t;
      if(motion.done){motion=null;drawn='standby';return true;}
      motion.draw(ctx);drawn='ready';return true;
    }
    function renderFrame(){
      if(disposed)return false;
      start();
      const st=store()?.state;
      // The backdrop is never empty: until the project answers it wears the default look (sign-event-look-2026-11-18).
      if(config.layer==='backdrop'){if(!dirty&&stillKey)return false;dirty=false;if(drawBackdrop(st||null)===SAME)return false;drawn='ready';return true;}
      if(!SSref||!st){if(drawn!=='standby'){clear();drawn='standby';return true;}return false;}
      if(config.layer==='celebration')return renderCelebration();
      if(config.layer==='page'&&fitPage(st))dirty=true;
      const expired=clearAt&&now()>=clearAt&&drawn==='ready';
      if(!dirty&&!expired)return false;
      dirty=false;
      try{
        const next=config.layer==='signature'?drawSignature(SSref,st):config.layer==='signatory'?drawSignatory(SSref,st):config.layer==='title'?drawTitle(SSref,st):config.layer==='page'?drawPage(SSref,st):drawPlate(SSref,st);
        if(next===SAME)return false;
        drawn=next;
      }
      catch(error){loadError='SHOWAVE Sign could not draw this layer: '+(error.message||String(error));clear();drawn='standby';}
      return true;
    }
    function runtimeStatus(){
      if(disposed)return {ok:false,state:'ended',why:'The Signing source has been released.'};
      if(!resolvedProject&&!config.project)return {ok:true,state:'standby',warning:'SHOWAVE Sign · choose a project in this source’s properties.'};
      if(loadError)return {ok:true,state:'standby',warning:'SHOWAVE Sign · '+loadError};
      if(!store()?.state)return {ok:true,state:'standby',warning:'SHOWAVE Sign · '+friendly(store()?.status?.text)};
      return {ok:true,state:'ready'};
    }
    function prepare(){
      if(preparation)return preparation;
      preparation=new Promise(resolve=>{const t0=now();const check=()=>{if(disposed||(!config.project&&!resolvedProject&&now()-t0>600)||loadError||store()?.state||now()-t0>2500){resolve();return;}setTimeout(check,50);};start();check();})
        .then(()=>{if(disposed)throw Error('Signing source preparation cancelled.');renderFrame();return runtime;});
      return preparation;
    }
    function dispose(){
      if(disposed)return;disposed=true;
      studioUnsubs.splice(0).forEach(u=>{try{if(typeof u==='function')u();}catch(_){}});
      detachEntry();
      motion=null;[base,edge].forEach(c=>{if(c)c.width=c.height=1;});base=edge=null;
      el.width=el.height=1;el.remove?.();
    }
    const runtime={kind:'text',sourceType:'signing',label:'Sign · '+L.label,config,_sourceConfig:freeze(JSON.parse(JSON.stringify(config))),el,
      initialTransform:Object.assign({},L.t),initialOutputFit:config.layer==='backdrop'?'cover':'contain',renderFrame,runtimeStatus,prepare,
      forkProgramme(){if(disposed)throw Error('This Signing source is unavailable.');return createLayer(runtime.config,{...options,onChange:undefined});},
      // A signatory's name and title under the signature, shown or not, on this piece only (sign-row-keys-2026-11-22): its
      // saved properties follow, so the choice is kept with the scene; Programme takes it with the next take. Broadcast
      // keeps its own record of a source (a copy of these fields, openlive-studio.js addSource) and saves from that
      // record: the record this is asked through carries the choice as well.
      setWords(on){if(config.layer!=='signatory'||disposed)return false;wordsOn=!!on;
        const next=freeze(Object.assign(JSON.parse(JSON.stringify(runtime.config)),{words:wordsOn}));
        [runtime,this].forEach(r=>{if(r&&typeof r==='object'&&r.sourceType==='signing'){r.config=next;r._sourceConfig=freeze(JSON.parse(JSON.stringify(next)));}});
        dirty=true;stillKey='';renderFrame();return wordsOn;},
      dispose};
    // The look, then its bold face: each is painted with as soon as it has arrived.
    if(['signatory','title','backdrop'].includes(config.layer))ensureLook().then(()=>{
      if(disposed)return;dirty=true;
      const faces=window.ShowaveSigning?.SignPad?.faces;
      if(typeof faces==='function')Promise.resolve(faces()).then(()=>{if(!disposed){fontsSeen++;dirty=true;}},()=>{});
    });
    return runtime;
  }
  /* ---------------------------------------------------------------- runtime */
  function friendly(text){
    const value=String(text||'');
    if(!value||/^connecting/i.test(value))return 'Connecting to the SHOWAVE Sign service…';
    if(/answered (404|5\d\d)|failed to fetch|networkerror|load failed|not available/i.test(value))return 'The SHOWAVE Sign service is not available yet.';
    return value;
  }
  function create(raw={},options={}){
    {const asked=normalize(raw);if(asked.layer&&asked.layer!=='programme')return createLayer(freeze(asked),options);}
    const config=freeze(normalize(raw)),doc=options.document||document,el=doc.createElement('canvas');
    el.width=config.width||1920;el.height=config.height||1080;
    el.setAttribute('data-preserve-typography','');el.setAttribute('role','img');el.setAttribute('aria-label','SHOWAVE Sign programme');
    const ctx=el.getContext('2d');if(!ctx)throw Error('The Signing source canvas is unavailable.');
    let disposed=false,starting=false,entry=null,programme=null,loadError='',loadFailedAt=0,renderError='',renderFailedAt=0,mode='',standbyKey='',preparation=null,title='',sceneName='';
    let studioUnsubs=[],resolvedProject=config.project||'',resolvedChannel=config.channel||'live';
    const store=()=>entry?.store||null;
    const channelLabel=()=>(resolvedChannel||config.channel)==='rehearsal'?'Rehearsal':'Live event';
    function describe(state){
      title=String(state?.event?.title||'').trim();
      const scene=config.follow==='scene'&&Array.isArray(state?.scenes)?state.scenes.find(item=>item&&item.id===config.scene):null;
      sceneName=scene?String(scene.name||'').trim()||'Scene':'';
      runtime.label=('Sign · '+(title||resolvedProject||config.project||'live autograph')).slice(0,120);
    }
    const onState=state=>{if(!disposed)describe(state);};
    function detachProgramme(){
      try{programme?.dispose?.();}catch(_){}
      programme=null;
      if(entry){try{entry.store.off('state',onState);}catch(_){}closeStore(entry);entry=null;}
    }
    function bindStudio(){
      if(studioUnsubs.length)return;
      const S=findStudio();
      if(!S||typeof S.on!=='function')return;
      try{
        studioUnsubs.push(S.on('page',()=>{if(programme&&store()?.state){programme.stateChanged(store().state,{});}}));
        if(!config.project){
          const retarget=()=>{
            if(disposed)return;
            const t=resolveTargetSync(config);
            if(t.project&&(t.project!==resolvedProject||t.channel!==resolvedChannel)){
              detachProgramme();start();
            }
          };
          studioUnsubs.push(S.on('project',retarget));
          studioUnsubs.push(S.on('channel',retarget));
        }
      }catch(_){}
    }
    function outputSize(){
      if(config.width)return {w:config.width,h:config.height};
      const out=store()?.state?.settings?.output;
      const w=Math.round(+out?.w||0),h=Math.round(+out?.h||0);
      return w>=LIMITS.min&&h>=LIMITS.min&&w<=LIMITS.max&&h<=LIMITS.max?{w,h}:{w:el.width||1920,h:el.height||1080};
    }
    function start(){
      if(disposed||programme||starting)return;
      bindStudio();
      starting=true;
      ensureEngine().then(SS=>resolveTargetAsync(SS,config).then(target=>{
        starting=false;
        if(disposed||programme)return;
        if(!target.project)return;
        resolvedProject=target.project;resolvedChannel=target.channel||'live';
        loadError='';
        if(!entry){entry=openStore(SS,resolvedProject,resolvedChannel);entry.store.on('state',onState);if(entry.store.state)describe(entry.store.state);}
        try{
          // A film's "after" is carried out by whichever screen sees it end first; the cue precondition makes the rest harmless.
          programme=new SS.Programme({store:entry.store,follow:config.follow,scene:config.follow==='scene'?config.scene:null,audio:false,advance:config.follow!=='scene',
            ...(config.width?{width:config.width,height:config.height}:{})});
        }catch(error){renderError='The Signing programme could not start: '+(error.message||String(error));renderFailedAt=now();programme=null;}
      }),error=>{starting=false;if(!disposed){loadError=error.message||String(error);loadFailedAt=now();}});
    }
    function standby(){
      const pid=resolvedProject||config.project;
      const detail=pid?(title||pid)+' · '+channelLabel()+' · '+(config.follow==='scene'?(sceneName||'Chosen scene'):'Follows the live scene'):'No project chosen';
      if(!pid)return {badge:'Standby',tone:'standby',detail,message:'Choose a Signing project in this source’s properties.',
        hint:'Design and run the ceremony in the Sign workspace. The live signing appears here at the project’s output resolution.'};
      if(loadError)return {badge:'Unavailable',tone:'error',detail,message:loadError,hint:'SHOWAVE retries automatically. Reload SHOWAVE if this persists.'};
      const s=store();
      if(!s)return {badge:'Preparing',tone:'standby',detail,message:'Preparing SHOWAVE Sign…',hint:'The live signing appears here when the project is ready.'};
      if(s.status?.gone)return {badge:'Unavailable',tone:'error',detail,message:s.status.text||'This Signing project is no longer available.',hint:'Choose another project in this source’s properties.'};
      if(!s.state){
        const message=friendly(s.status?.text);
        return {badge:s.status?.unpaired?'Not paired':/not available/i.test(message)?'Offline':'Connecting',tone:'standby',detail,message,
          hint:'This source stays placeable. The live signing appears as soon as the Signing service answers.'};
      }
      if(renderError)return {badge:'Error',tone:'error',detail,message:renderError,hint:'SHOWAVE retries the Signing programme automatically.'};
      if(!programme)return {badge:'Preparing',tone:'standby',detail,message:'Preparing the Signing programme…',hint:'The live signing appears here in a moment.'};
      return null;
    }
    function paintCard(card){
      const {w,h}=outputSize(),key=[w,h,card.badge,card.tone,card.detail,card.message,card.hint].join('|');
      if(mode==='standby'&&key===standbyKey)return false;
      if(el.width!==w||el.height!==h){el.width=w;el.height=h;}
      paintStandby(ctx,w,h,card);mode='standby';standbyKey=key;return true;
    }
    function renderFrame(){
      if(disposed)return false;
      const at=now();
      if(renderError&&at-renderFailedAt>2000)renderError='';
      if(loadError&&at-loadFailedAt>15000)loadError='';
      if(!programme&&!loadError&&!renderError)start();
      if(programme&&store()?.state&&!store().status?.gone&&!renderError){
        let changed=false;
        // Live signing follows real time and the service clock, never a host transport clock that can pause.
        try{changed=programme.render(at)===true;}catch(error){renderError='The Signing programme could not draw: '+(error.message||String(error));renderFailedAt=at;}
        const source=programme.el,w=source?.width|0,h=source?.height|0;
        if(!renderError&&w>0&&h>0){
          let force=mode!=='live';
          if(el.width!==w||el.height!==h){el.width=w;el.height=h;force=true;}
          if(!changed&&!force)return false;
          ctx.save();try{ctx.setTransform(1,0,0,1,0,0);ctx.globalAlpha=1;ctx.globalCompositeOperation='copy';ctx.drawImage(source,0,0);}finally{ctx.restore();}
          mode='live';standbyKey='';return true;
        }
      }
      return paintCard(standby()||{badge:'Preparing',tone:'standby',detail:title||resolvedProject||config.project,message:'Preparing the Signing programme…',hint:''});
    }
    function runtimeStatus(){
      if(disposed)return {ok:false,state:'ended',why:'The Signing source has been released.'};
      const card=standby();
      if(card)return {ok:true,state:'standby',warning:'SHOWAVE Sign · '+card.badge+': '+card.message};
      let health=null;try{health=programme.status?.();}catch(error){return {ok:true,state:'standby',warning:'SHOWAVE Sign: '+(error.message||String(error))};}
      return health&&health.ok===false?{ok:true,state:'ready',warning:'SHOWAVE Sign: '+(health.text||'The programme reports a problem.')}:{ok:true,state:'ready'};
    }
    function prepare(){
      if(preparation)return preparation;
      // Wait briefly for the project record so the source is placed at the project output size; a missing service or
      // project still prepares, showing the standby card.
      preparation=new Promise(resolve=>{
        const started=now();
        const check=()=>{
          const s=store();
          if(disposed||(!config.project&&!resolvedProject&&now()-started>600)||loadError||s&&(s.state||s.status?.gone||s.status!==entry.initial)||now()-started>2500){resolve();return;}
          setTimeout(check,50);
        };
        start();check();
      }).then(()=>{if(disposed)throw Error('Signing source preparation cancelled.');renderFrame();return runtime;});
      return preparation;
    }
    function dispose(){
      if(disposed)return;disposed=true;
      studioUnsubs.splice(0).forEach(u=>{try{if(typeof u==='function')u();}catch(_){}});
      detachProgramme();
      el.width=el.height=1;el.remove?.();
    }
    const initTarget=resolveTargetSync(config);
    resolvedProject=initTarget.project||config.project||'';
    resolvedChannel=initTarget.channel||config.channel||'live';
    const runtime={kind:'text',sourceType:'signing',label:resolvedProject?'Sign · '+resolvedProject:'Sign · live autograph',config,_sourceConfig:freeze(JSON.parse(JSON.stringify(config))),el,
      initialTransform:{x:0,y:0,w:1,h:1,rotation:0},renderFrame,runtimeStatus,prepare,
      forkProgramme(){if(disposed)throw Error('This Signing source is unavailable.');return create(config,{...options,onChange:undefined});},
      dispose};
    start();renderFrame();return runtime;
  }
  const acquire=async(config,options)=>{const source=create(config,options);try{await source.prepare();return source;}catch(error){source.dispose();throw error;}};
  return Object.freeze({TYPES,types:TYPES,normalize,create,acquire,useStore,pieceField});
})();
