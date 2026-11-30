/* Read-only Broadcast Multiview. The Studio remains the sole owner of sources,
   Preview, Programme, audio and outputs. This surface only copies their frames. */
(function(root){
  'use strict';
  if(root.OpenLiveBroadcastMultiview)return;
  const scriptURL=root.document?.currentScript?.src||root.location?.href;
  const PAGE_SIZE=8,FRAME_INTERVAL=1000/15;
  let owner=null;
  const closed=win=>{try{return !win||win.closed;}catch(_){return true;}};
  const validCanvas=cv=>cv&&Number(cv.width)>0&&Number(cv.height)>0;

  // Use the same compact window metrics as Home, within the available space.
  function homeWindowSize(){
    let view=root;try{if(root.top?.document)view=root.top;}catch(_){}
    const panel=view.document?.getElementById('showave-start-panel');
    const bounds=panel?.getBoundingClientRect?.();
    let style;try{style=view.getComputedStyle?.(panel||view.document.documentElement);}catch(_){}
    const metric=(name,fallback)=>{const value=parseFloat(style?.getPropertyValue(name));return value>0?value:fallback;};
    const width=bounds?.width>0?bounds.width:metric('--showave-window-width',500);
    const height=bounds?.height>0?bounds.height:metric('--showave-window-height',566);
    const availableWidth=Math.max(280,Math.min(Number(view.innerWidth)||width+24,Number(view.screen?.availWidth)||width+24)-24);
    const availableHeight=Math.max(240,Math.min(Number(view.innerHeight)||height+52,Number(view.screen?.availHeight)||height+52)-52);
    return {width:Math.round(Math.min(width,availableWidth)),height:Math.round(Math.min(height,availableHeight))};
  }

  function mount(options={}){
    if(owner)return owner;
    const doc=options.document||root.document,studio=options.studio;
    const header=doc?.querySelector('#programmeMonitor .bc-monitorhead');
    if(!studio||!header)return null;
    const scope=root.crypto?.randomUUID?.()||Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
    const retention='multiview:'+scope,frames=new Map();
    let current=null,poll=0,disposed=false;
    const button=doc.createElement('button');button.type='button';button.id='broadcastMultiview';
    button.className='bc-multiview-button';button.setAttribute('aria-pressed','false');
    button.innerHTML='<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="1.5" y="2" width="13" height="12" rx="1"/><path d="M1.5 8h13M8 2v6M6 8v6M10 8v6"/></svg>';
    header.insertBefore(button,doc.getElementById('programmeOutputButton')||null);
    const notice=doc.createElement('p');notice.className='bc-multiview-message';notice.setAttribute('role','status');notice.hidden=true;
    header.after(notice);
    function changed(){
      const open=!!current;
      button.setAttribute('aria-pressed',String(open));
      button.setAttribute('aria-label',open?'Close Multiview':'Open Multiview');
      button.title=open?'Close Multiview projector':'Open Multiview · Preview, Programme and scenes';
      root.dispatchEvent?.(new root.CustomEvent('showave:multiview'));
    }
    function clearRetention(){studio.setSceneMonitorScenes?.([],retention);frames.clear();}
    function forget(){current=null;if(poll)root.clearInterval(poll);poll=0;clearRetention();changed();}
    function isOpen(){if(current&&closed(current.win))forget();return !!current;}
    function allowed(session,child){return !disposed&&root.__openliveBroadcastMultiview===bridge&&current&&session===current.session&&child===current.win&&isOpen();}
    function needsFrames(){return isOpen()&&!current.suspended;}
    function fail(message){notice.textContent=message;notice.hidden=false;return {ok:false,error:message};}
    function message(scene){
      const status=studio.visualStatus?.(scene,'16x9');
      if(!status||status.ok)return '';
      return /^Nothing to encode/.test(status.why||'')?'Empty scene':/^Waiting/.test(status.why||'')?'Preparing scene…':status.why||'Scene unavailable';
    }
    const bridge=Object.freeze({
      read(session,child,requested=0){
        if(!allowed(session,child))return null;
        if(current.suspended){current.suspended=false;changed();}
        const scenes=studio.scenes(),last=Math.max(0,Math.ceil(scenes.length/PAGE_SIZE)-1);
        const page=Math.max(0,Math.min(last,Math.floor(Number(requested)||0)));
        const selected=scenes.slice(page*PAGE_SIZE,(page+1)*PAGE_SIZE);
        studio.setSceneMonitorScenes?.(selected.map(sc=>sc.id),retention);
        const keep=new Set(selected.map(sc=>sc.id));for(const id of frames.keys())if(!keep.has(id))frames.delete(id);
        // A visible projector supplies its frame clock when Chromium throttles
        // timers in the hidden Broadcast owner. The owner still paints Preview.
        root.dispatchEvent?.(new root.CustomEvent('showave:multiview-frame'));
        const preview=options.getPreview?.()||{},programme=options.getProgramme?.()||{};
        const now=root.performance.now();
        const thumbnails=selected.map(scene=>{
          if(scene.id===preview.sceneId)return {id:scene.id,name:scene.name,canvas:preview.canvas,status:preview.status||'',tag:'PVW'};
          let canvas=frames.get(scene.id);
          if(!canvas){canvas=doc.createElement('canvas');canvas.width=384;canvas.height=216;frames.set(scene.id,canvas);}
          let status=studio.running?message(scene):'Broadcast is paused';
          try{if(studio.running)studio.renderSceneMonitor(canvas,scene.id,now);else canvas.getContext('2d').clearRect(0,0,canvas.width,canvas.height);}
          catch(_){canvas.getContext('2d').clearRect(0,0,canvas.width,canvas.height);status='Scene unavailable';}
          return {id:scene.id,name:scene.name,canvas,status,tag:scene.id===programme.sceneId?'PGM':''};
        });
        return {preview,programme,scenes:thumbnails,count:scenes.length,page,pages:last+1,running:!!studio.running};
      },
      suspend(session,child){if(allowed(session,child)&&!current.suspended){current.suspended=true;clearRetention();changed();}},
      surfaceClosed(session,child){if(allowed(session,child))forget();}
    });
    root.__openliveBroadcastMultiview=bridge;
    function open(){
      if(disposed)return {ok:false,error:'Broadcast has closed.'};
      if(isOpen()){try{current.win.focus();}catch(_){}return {ok:true};}
      const session=root.crypto?.randomUUID?.()||scope+'-'+Date.now().toString(36);
      const url=new URL('openlive-broadcast-multiview.html',scriptURL||root.location.href);url.searchParams.set('session',session);
      let win;
      const size=homeWindowSize();
      try{win=root.OpenLiveDisplays?.openWindow?root.OpenLiveDisplays.openWindow(url.href,{name:'showave-multiview-'+scope,...size}):root.open(url.href,'showave-multiview-'+scope,'width='+size.width+',height='+size.height+',resizable=yes');}
      catch(error){return fail(error.message||'Multiview could not open.');}
      if(closed(win))return fail('The browser blocked Multiview. Allow popups for SHOWAVE and try again.');
      current={win,session,suspended:false};notice.hidden=true;poll=root.setInterval(isOpen,500);changed();return {ok:true};
    }
    function close(){if(!current)return false;const win=current.win;forget();try{if(!closed(win))win.close();}catch(_){}return true;}
    function toggle(){return isOpen()?close():open();}
    function dispose(){if(disposed)return;close();disposed=true;button.removeEventListener('click',toggle);button.remove();notice.remove();root.removeEventListener('pagehide',dispose);if(root.__openliveBroadcastMultiview===bridge)delete root.__openliveBroadcastMultiview;if(owner===api)owner=null;}
    button.addEventListener('click',toggle);root.addEventListener('pagehide',dispose,{once:true});
    const api=Object.freeze({open,close,toggle,isOpen,needsFrames,dispose});owner=api;changed();return api;
  }

  function mountSurface(host=root){
    const doc=host.document,byId=id=>doc.getElementById(id),status=byId('multiviewStatus');
    if(!status)return null;
    const session=new URLSearchParams(host.location.search).get('session')||'';
    let opener=null,bridge=null,disposed=false,raf=0,timer=0,last=-Infinity,page=0,lastSnapshot=null,surfaceMessage='';
    const tiles=new Map(),listeners=[];
    const on=(target,type,fn)=>{target.addEventListener(type,fn);listeners.push(()=>target.removeEventListener(type,fn));};
    try{opener=host.opener;bridge=opener?.__openliveBroadcastMultiview;}catch(_){}
    function connected(){try{return !!session&&opener&&!opener.closed&&host.opener===opener&&bridge===opener.__openliveBroadcastMultiview;}catch(_){return false;}}
    function tile(id,kind,target){
      let entry=tiles.get(id);if(entry)return entry;
      const article=doc.createElement('article');article.className='bc-mv-tile';article.dataset.kind=kind;
      const head=doc.createElement('header'),label=doc.createElement('strong'),name=doc.createElement('span');head.append(label,name);
      const picture=doc.createElement('div');picture.className='bc-mv-picture';const canvas=doc.createElement('canvas');canvas.width=640;canvas.height=360;canvas.setAttribute('aria-hidden','true');const note=doc.createElement('p');picture.append(canvas,note);article.append(head,picture);target.append(article);
      entry={article,label,name,canvas,note,context:canvas.getContext('2d',{alpha:false})};tiles.set(id,entry);return entry;
    }
    function draw(entry,row,label){
      entry.label.textContent=label;entry.name.textContent=row.name||'No scene';entry.article.setAttribute('aria-label',label+' · '+(row.name||'No scene'));
      const cv=entry.canvas,ctx=entry.context;let text=row.status||'';
      if(ctx){ctx.fillStyle='#080a0c';ctx.fillRect(0,0,cv.width,cv.height);if(validCanvas(row.canvas))try{const scale=Math.min(cv.width/row.canvas.width,cv.height/row.canvas.height),w=row.canvas.width*scale,h=row.canvas.height*scale;ctx.drawImage(row.canvas,(cv.width-w)/2,(cv.height-h)/2,w,h);}catch(_){text='Picture unavailable';}}
      entry.note.textContent=text;entry.note.hidden=!text;
    }
    function disconnected(){
      try{bridge?.suspend(session,host);}catch(_){}
      status.hidden=false;status.textContent='Broadcast was closed or reloaded. Reopen Multiview from Broadcast.';
      for(const entry of tiles.values())draw(entry,{status:'Disconnected'},entry.label.textContent);
    }
    function paint(){
      if(!connected()){disconnected();return false;}
      let snapshot;try{snapshot=bridge.read(session,host,page);}catch(_){}
      if(!snapshot){disconnected();return false;}
      lastSnapshot=snapshot;page=snapshot.page;status.hidden=snapshot.running&&!surfaceMessage;status.textContent=surfaceMessage||(snapshot.running?'':'Waiting for Broadcast…');
      draw(tile('preview','preview',byId('multiviewMasters')),snapshot.preview,'PVW');
      draw(tile('programme','programme',byId('multiviewMasters')),snapshot.programme,'PGM');
      const keep=new Set(['preview','programme']);
      snapshot.scenes.forEach((row,index)=>{const id='scene:'+row.id;keep.add(id);const entry=tile(id,'scene',byId('multiviewScenes'));draw(entry,row,String(page*PAGE_SIZE+index+1).padStart(2,'0')+(row.tag?' · '+row.tag:''));byId('multiviewScenes').append(entry.article);});
      for(const [id,entry]of tiles)if(!keep.has(id)){entry.article.remove();tiles.delete(id);}
      byId('multiviewPrevious').disabled=page===0;byId('multiviewNext').disabled=page+1>=snapshot.pages;
      byId('multiviewPage').textContent=snapshot.count?'Page '+(page+1)+' / '+snapshot.pages+' · '+snapshot.count+' scenes':'No scenes';return true;
    }
    function stop(){if(raf)host.cancelAnimationFrame(raf);if(timer)host.clearTimeout(timer);raf=timer=0;}
    function step(time){raf=0;if(disposed)return;if(doc.hidden){try{bridge?.suspend(session,host);}catch(_){}timer=host.setTimeout(()=>{timer=0;if(!connected())disconnected();else schedule();},500);return;}if(time-last>=FRAME_INTERVAL){last=time;if(!paint())return;}schedule();}
    function schedule(){if(disposed)return;if(doc.hidden)timer=host.setTimeout(()=>{timer=0;step(host.performance.now());},500);else raf=host.requestAnimationFrame(step);}
    function visibility(){stop();last=-Infinity;if(doc.hidden)try{bridge?.suspend(session,host);}catch(_){}schedule();}
    async function fullscreen(){surfaceMessage='';try{if(doc.fullscreenElement)await doc.exitFullscreen();else await doc.documentElement.requestFullscreen();}catch(_){surfaceMessage='Fullscreen is unavailable. You can resize or move this window instead.';status.hidden=false;status.textContent=surfaceMessage;}}
    function fullscreenChanged(){const active=!!doc.fullscreenElement;byId('multiviewFullscreen').setAttribute('aria-pressed',String(active));byId('multiviewFullscreen').textContent=active?'Exit fullscreen':'Fullscreen';}
    function dispose(){if(disposed)return;disposed=true;stop();try{bridge?.surfaceClosed(session,host);}catch(_){}listeners.forEach(off=>off());}
    on(byId('multiviewClose'),'click',()=>host.close());on(byId('multiviewFullscreen'),'click',fullscreen);
    on(byId('multiviewPrevious'),'click',()=>{page=Math.max(0,page-1);last=-Infinity;paint();});
    on(byId('multiviewNext'),'click',()=>{if(lastSnapshot)page=Math.min(lastSnapshot.pages-1,page+1);last=-Infinity;paint();});
    on(doc,'visibilitychange',visibility);on(doc,'fullscreenchange',fullscreenChanged);
    on(doc,'keydown',event=>{if(event.altKey||event.ctrlKey||event.metaKey||/^(INPUT|TEXTAREA|SELECT)$/.test(event.target?.tagName))return;if(event.key==='Escape'&&!doc.fullscreenElement){event.preventDefault();host.close();}else if(event.key.toLowerCase()==='f'){event.preventDefault();fullscreen();}});
    on(host,'pagehide',dispose);fullscreenChanged();paint();schedule();return {dispose};
  }
  root.OpenLiveBroadcastMultiview=Object.freeze({mount,mountSurface,isOpen:()=>!!owner?.isOpen(),needsFrames:()=>!!owner?.needsFrames()});
  if(root.document?.body?.classList.contains('bc-multiview-surface'))mountSurface();
})(typeof window==='object'?window:globalThis);
