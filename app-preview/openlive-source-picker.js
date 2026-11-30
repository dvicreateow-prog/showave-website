/* Add Source workflow. Legacy scenes opt in only through the Assets layer action. */
window.OpenLiveSourcePicker=(()=>{
  'use strict';
  const types=Object.freeze([
    {id:'application-audio',label:'Application Audio Capture',help:'Capture audio from a chosen application window or browser tab via the sharing chooser, routed into the Programme mixer as an audio-only source.'},
    {id:'audio-input',label:'Audio Input Capture',help:'A standalone microphone or audio interface, routed through SHOWAVE’s own Programme mixer. No OBS connection is used.'},
    {id:'audio-output',label:'Audio Output Capture · shared audio',help:'Choose a tab or screen and enable Share audio. Availability depends on this browser/OS. This is shared audio, not a native output-device selector. No audio track means preparation fails.'},
    {id:'browser',label:'Browser / widget',help:'A website or browser widget as a video-only source. Public HTTP(S) URLs only; browser audio and local/private pages are not supported.'},
    {id:'color',label:'Color',help:'A solid-color source, useful for backgrounds and panels.'},
    {id:'screen',label:'Display Capture',help:'The browser asks which display, window or tab to share. Audio depends on the selected surface.'},
    {id:'game',label:'Game Capture',help:'Capture a running game window or fullscreen surface at up to 60 fps via the sharing chooser, with optional game audio.'},
    {id:'image',label:'Image / graphic / logo',help:'Choose a local image, graphic or logo. It stays on this computer; no upload is required.'},
    {id:'html',label:'HTML graphic',help:'A local .html graphic or animation, with the CSS, scripts, images and fonts in its folder, rendered by the SHOWAVE desktop app on the GPU with transparency. Pictures only; page audio is muted.'},
    {id:'slideshow',label:'Image Slide Show',help:'Play local images in selection order, with configurable timing and looping. Rendered directly by SHOWAVE.'},
    {id:'video-slideshow',label:'Video Slide Show',help:'Play an ordered playlist of local videos, one after another. Add, reorder or remove videos and choose whether the playlist loops. Audio uses the Programme mixer.'},
    {id:'media',label:'Media',help:'Choose a local video or audio file. Decode support depends on this browser’s codecs. Audio uses the Programme mixer.'},
    {id:'present',label:'Present · PowerPoint / PDF',help:'Open an original PowerPoint or PDF in OpenLive. No Office installation or window capture is required. Present controls navigate independent Preview and Programme slides through the usual effects and transforms.'},
    {id:'ndi',label:'NDI® Source · Webcam Input',help:'Capture NDI video like a capture card, using an installed NDI Webcam Input device. Select the network feed in NDI Webcam Input first. No OBS connection; direct network discovery and PTZ are not implemented here.'},
    {id:'scene',label:'Scene',help:'Embed another Studio scene as a live composited layer inside the current scene.'},
    {id:'text',label:'Text',help:'Create a transparent text layer and customise its wording, colour and size.'},
    {id:'lower-third',label:'Lower third / captions',help:'A name and title card. Add, move and edit it like any other source.'},
    {id:'ticker',label:'Ticker',help:'A scrolling text source with its own wording, colours and speed.'},
    {id:'countdown',label:'Countdown timer',help:'A timer source. Start, pause and reset it from its source controls.'},
    {id:'qr',label:'QR code',help:'A scannable link with an optional label, rendered locally.'},
    {id:'product-card',label:'Product / live sales',help:'A product card with a price, description and scannable link.'},
    {id:'event-slide',label:'Event slide',help:'A full-screen holding or title slide in your event’s own look: its name, logo, partner logos, colours, typeface and picture. Ten looks, for a wide screen, an LED wall or a portrait display.'},
    {id:'signing',label:'Sign · live autograph',help:'Every signatory of your Sign project as a piece of this scene: the live signature, the name and the title. Place each one where you want. The same signature shows live in every scene it is in.'},
    {id:'camera',label:'Video Capture Device',help:'Select a camera and requested resolution. Camera permission is requested only when you prepare the preview.'},
    {id:'window',label:'Window Capture',help:'Uses the browser’s sharing chooser. Select a window there; the browser makes the final surface choice.'},
    {id:'live',label:'SHOWAVE Live',help:'Choose one connected Show, Layer or Map output. Other live inputs remain unchanged.'}
  ]);
  const categories=Object.freeze([['all','All sources'],['capture','Capture'],['media','Media'],['graphics','Graphics'],['files','Files'],['video','Video sources'],['audio','Audio sources']]);
  const categoryTypes={files:new Set(['image','slideshow','video-slideshow','media','present']),video:new Set(['image','slideshow','video-slideshow','media','present','camera','screen','window','ndi','browser','live']),audio:new Set(['application-audio','audio-input','audio-output','media'])};
  const matchesCategory=(entry,category)=>category==='all'||(categoryTypes[category]?categoryTypes[category].has(entry.sourceType):entry.category===category);
  categoryTypes.video.add('game');categoryTypes.video.add('scene');categoryTypes.video.add('html');categoryTypes.files.add('html');
  const graphicIds=new Set(['color','image','html','slideshow','text','lower-third','ticker','countdown','qr','product-card','scene','signing','event-slide']);
  // SHOWAVE Sign pieces (sign-pieces-2026-11-18): the other things Sign can put in a scene, each added in one click.
  // sign-polish-2026-11-30 (C): one line for each signing kind, shown under it inside Sign's own Studio, where the
  // signing kinds come first (Broadcast itself lists them as before).
  const SIGN_HELP=Object.freeze({'signing':'Each signatory: live signature, name and title, for your own scenes.','signing-stage':'A ready signing screen: backdrop, title, signatories and celebration.','signing-document':'The page being signed, with its signatures as they are written.','signing-plate':'The name and title of whoever is signing, as a lower third.','signing-celebration':'Plays over the scene when a page is fully signed.','signing-scene':'The Sign picture itself, following the scene on air.'});
  const signStudio=()=>{try{return /[?&]signStudio=1(&|$)/.test(location.search)||document.documentElement.classList.contains('sg-in-sign');}catch(_){return false;}};
  const signPresets=Object.freeze([
    ['signing-stage','Sign · signing stage','stage','A ready-made signing screen in one click: the event’s backdrop, its title, every signatory and the celebration. Each is its own layer: move, resize, hide or replace any of them. On an empty scene the backdrop is the event’s own room. On a scene that already shows a picture or a camera it is a shade over it, so your picture stays the backdrop.'],
    ['signing-document','Sign · document','document','The page being signed, with every signature on it as it is written.'],
    ['signing-plate','Sign · name plate','plate','The name and title of whoever is signing, as a lower third over this scene.'],
    ['signing-celebration','Sign · celebration','celebration','The celebration that plays when the last signature on a page is confirmed, see-through over this scene.'],
    ['signing-scene','Sign · full scene','scene','The Sign workspace’s own picture (its stage, the page and the celebration), following its live scene.']
  ].map(([id,label,signPreset,help])=>Object.freeze({id,label,help,category:'graphics',sourceType:'signing',signPreset,icon:'signing'})));
  const catalog=Object.freeze(types.map(type=>Object.freeze({...type,category:graphicIds.has(type.id)?'graphics':['media','video-slideshow','present'].includes(type.id)?'media':'capture',sourceType:type.id,icon:type.id==='video-slideshow'?'media':['lower-third','ticker','countdown'].includes(type.id)?'text':['qr','product-card','event-slide'].includes(type.id)?'image':type.id})).flatMap(entry=>entry.id==='signing'?[entry].concat(signPresets):[entry]).concat([
    Object.freeze({id:'artwork-pieces',label:'Artwork pieces',category:'graphics',artworkView:'pieces',icon:'artwork',help:'Choose native artwork, customise it and add it as an independent layer.'})
  ]));
  const creativeIds=new Set(['lower-third','ticker','countdown','qr','product-card','event-slide']);
  function nativeCandidates(studio,scene,type){
    if(!['lower-third','ticker','qr'].includes(type)||typeof studio.sceneContents!=='function')return [];
    return studio.sceneContents(scene).filter(row=>{
      const component=row.component;if(!['part','template'].includes(row.kind)||!component)return false;
      if(type==='qr')return component.editableQr===true;
      if(component.category==='qr'||component.categories?.includes('qr'))return false;
      return component.editableText===true&&(type==='ticker'?component.type==='ticker':['headline','lower-third'].includes(component.type));
    });
  }
  function preferredNative(rows,scene,getSelection){
    const selection=getSelection?.();return rows.find(row=>selection?.scene===scene&&selection.key===row.key)||(rows.length===1?rows[0]:null);
  }
  const htmlUnavailable=entry=>{
    if(entry.sourceType!=='html'||window.OpenLiveDesktop?.htmlSources)return '';
    if(window.OpenLiveDesktop)return 'This SHOWAVE desktop version cannot render HTML files. Install the latest SHOWAVE release.';
    let embedded=false;try{embedded=window.parent!==window&&!!window.parent.OpenLiveDesktop;}catch(_){}
    return embedded?'This workspace is no longer connected to the SHOWAVE desktop app (this happens after changing Studios), so it cannot render HTML files. Use Window > Reload to reconnect.'
      :'HTML files play in the SHOWAVE desktop app, which renders them on the GPU. The browser app cannot render them.';
  };
  const unavailable=entry=>entry.unavailable||htmlUnavailable(entry)||(
    ['lower-third','ticker','qr'].includes(entry.sourceType)&&typeof window.OpenLiveTemplateSources?.creativeDefinitions==='function'&&
      !window.OpenLiveTemplateSources.creativeDefinitions(entry.sourceType).length
      ?'No bundled sample designs are included for this source type. Use Text or import your own artwork.':'');
  const compositionSignature=scene=>JSON.stringify([scene?.slots,scene?.fullTemplateId,scene?.fullTemplateStyle,scene?.fullTemplateExtras,scene?.svgParts,scene?.svgPartsMode,scene?.svgPartsExtras,scene?.freeOrder,scene?.sourceWorkflow,scene?.layoutPending]);
  function renderCatalog({doc,parent,category='all',query='',artwork=false,active=true,isCurrent,onFilter,onChoose,onError}){
    const node=(tag,owner,text)=>{const element=doc.createElement(tag);if(text!==undefined)element.textContent=text;owner.append(element);return element;};
    const controls=node('div',parent);controls.className='bc-source-filters';
    const categoryLabel=node('label',controls,'Category'),categoryInput=node('select',categoryLabel);categoryInput.setAttribute('aria-label','Source category');
    for(const [value,label] of categories){const option=node('option',categoryInput,label);option.value=value;}categoryInput.value=category;categoryInput.disabled=!active;
    const searchLabel=node('label',controls,'Search'),search=node('input',searchLabel);search.type='search';search.value=query;search.placeholder='Search sources';search.setAttribute('aria-label','Search sources');search.disabled=!active;
    const list=node('div',parent);list.className='bc-source-types';list.setAttribute('role','group');list.setAttribute('aria-label','Source types');
    function current(){if(isCurrent())return true;onError('The editing scene changed. Choose a source again.');return false;}
    function paint(){
      list.replaceChildren();
      const words=query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean),entries=catalog.filter(entry=>(artwork||!entry.artworkView)&&matchesCategory(entry,category)&&words.every(word=>(entry.label+' '+entry.help+' '+entry.sourceType).toLocaleLowerCase().includes(word)));
      const signKind=entry=>/^signing(-|$)/.test(String(entry.id||'')),inSign=signStudio();
      if(inSign){const sign=entries.filter(signKind),rest=entries.filter(entry=>!signKind(entry));entries.length=0;entries.push(...sign,...rest);}
      let group='';
      for(const entry of entries){
        if(inSign){const g=signKind(entry)?'Signing':'More sources';if(g!==group){group=g;const h=node('p',list,g);h.className='bc-source-group';}}
        const reason=unavailable(entry),button=node('button',list,entry.label+(reason?' · unavailable':''));button.type='button';button.className='btn';button.disabled=!active;
        button.setAttribute('data-source-choice',entry.id);if(entry.sourceType)button.setAttribute('data-source-type',entry.sourceType);if(entry.artworkView)button.setAttribute('data-artwork-view',entry.artworkView);
        button.title=reason||entry.help||'';button.setAttribute('aria-description',button.title);if(reason)button.setAttribute('aria-disabled','true');window.OpenLiveSourceIcons?.prepend(button,entry.icon);
        if(inSign&&signKind(entry)&&SIGN_HELP[entry.id]){const line=document.createElement('small');line.className='bc-source-help';line.textContent=SIGN_HELP[entry.id];button.append(line);button.classList.add('sg-sign-kind');}
        button.onclick=()=>{if(!current())return false;if(!list.contains(button)){onError('The source choices changed. Choose a source again.');return false;}const why=unavailable(entry);if(why){onError(why);return false;}return onChoose(entry,button);};
      }
      if(!entries.length)node('p',list,'No sources match. Try another search or category.').className='bc-source-empty';
    }
    const filter=()=>{if(!current())return;category=categoryInput.value;query=search.value;onFilter({category,query});paint();};
    categoryInput.onchange=filter;search.oninput=filter;paint();return {categoryInput,search,list};
  }
  const enabled=scene=>scene?.sourceWorkflow==='obs';
  const nameKey=name=>name.trim().toLocaleLowerCase();
  function validateName(studio,name){
    if(typeof name!=='string'||!name.trim()||name.trim().length>120||/[\u0000-\u001f]/.test(name))throw Error('Use a source name of 1–120 characters.');
    if([...studio.sources.values()].some(s=>nameKey(s.label)===nameKey(name)))throw Error('That name is already in use. Choose Add existing or use a different name.');
    return name.trim();
  }
  function uniqueName(studio,base){base=String(base).slice(0,120);let name=base,n=2;while([...studio.sources.values()].some(s=>nameKey(s.label)===nameKey(name))){const suffix=' '+n++;name=base.slice(0,120-suffix.length)+suffix;}return name;}
  function session({studio,scene,isCurrent=()=>true,acquire,slotIndex,independent=false,editIndex}){
    if(!enabled(scene)&&!independent)throw Error('The new source workflow applies only to new blank scenes.');
    if(!scene||scene.layoutPending)throw Error('Choose a scene and layout before adding sources.');
    const editing=editIndex!==undefined,originalSlot=editing?scene.slots[editIndex]:null;
    if(editing&&(!Number.isInteger(editIndex)||!originalSlot||!studio.sources.get(originalSlot.sourceId)?.sourceType))throw Error('Select an editable source.');
    let ended=false,revision=0,prepared=null,preparedPlayback=null,abort=null;
    const layout=scene.layout,slots=JSON.stringify(scene.slots);
    const composition=()=>compositionSignature(scene);
    const originalComposition=composition();
    const valid=()=>!ended&&isCurrent()&&studio.scenes().includes(scene)&&scene.layout===layout&&JSON.stringify(scene.slots)===slots&&composition()===originalComposition;
    const check=()=>{if(!valid())throw Error('The target scene changed. Cancel and open Add Source again.');};
    function release(){abort?.abort();abort=null;preparedPlayback=null;if(prepared){prepared.dispose?.();prepared=null;}}
    function reset(){revision++;release();}
    function waitForMediaFrame(result,signal,ticket){
      return new Promise((resolve,reject)=>{
        let timer=null,poll=null,settled=false;const el=result.el;
        const events=['seeked','loadeddata','canplay','error','emptied'];
        const finish=error=>{if(settled)return;settled=true;clearTimeout(timer);clearInterval(poll);
          for(const event of events)el.removeEventListener(event,sample);signal.removeEventListener('abort',cancel);error?reject(error):resolve();};
        const cancel=()=>finish(Error('Source preparation cancelled. Nothing was added.'));
        const sample=()=>{if(ticket!==revision||prepared!==result||signal.aborted||!valid()){cancel();return;}
          const health=studio.sourceStatus(result);if(health.ok&&!el.seeking){finish();return;}
          if(!health.ok&&health.state!=='loading')finish(Error(health.why||'This media source could not be decoded.'));};
        for(const event of events)el.addEventListener(event,sample);signal.addEventListener('abort',cancel,{once:true});
        timer=setTimeout(()=>finish(Error('A decoded media frame did not become ready within 5 seconds. Choose the file again or try another format.')),5000);
        poll=setInterval(sample,50);sample();
      });
    }
    function resumeCommittedMedia(spec){
      const playback=preparedPlayback;preparedPlayback=null;
      if(playback?.spec===spec&&playback.playing)try{Promise.resolve(spec.transport.play()).catch(()=>{});}catch(_){}
      // A failed browser Play remains visible in the transport's real status;
      // it must not undo a successfully admitted and saved source placement.
    }
    async function prepare(type,config,name){
      check();validateName(studio,name);reset();const ticket=revision;abort=new AbortController();const signal=abort.signal;
      const result=await acquire(type,config,signal);
      if(ticket!==revision||!valid()){result.dispose?.();throw Error('Source preparation cancelled. Nothing was added.');}
      prepared=result;
      try{
        // A short loop can be seeking exactly when Add/Save is pressed. Freeze
        // the dialog-owned decoder, finish that seek, and retain a stable real
        // frame until commit. Only a successfully committed Preview resumes it.
        if(['media','video-slideshow'].includes(result.sourceType)&&!result.el?.srcObject&&typeof result.transport?.pause==='function'&&typeof result.transport?.play==='function'){
          preparedPlayback={spec:result,playing:result.transport.details?.().playing??!result.el.paused};result.transport.pause();
          const health=studio.sourceStatus(result);
          if(result.el.seeking||!health.ok&&health.state==='loading')await waitForMediaFrame(result,signal,ticket);
          else if(!health.ok)throw Error(health.why||'This media source could not be decoded.');
        }
        if(ticket!==revision||prepared!==result||!valid())throw Error('Source preparation cancelled. Nothing was added.');
        return result;
      }catch(error){if(prepared===result)release();throw error;}
    }
    function finishNew(name,visible,place){
      check();name=validateName(studio,name);if(!prepared)throw Error('Prepare the source preview first.');
      const health=studio.sourceStatus(prepared);if(!health.ok)throw Error(health.why||'This source is no longer ready. Prepare it again.');
      const spec=prepared;let record;
      try{
        record=spec.kind==='video'?studio.addMediaSource({...spec,label:name}):studio.addSource({...spec,label:name});
        place([record.id],{visible,slotIndex});
      }catch(error){if(record){studio.discardUnplacedSource(record.id);prepared=null;}throw error;}
      prepared=null;ended=true;resumeCommittedMedia(spec);return [record];
    }
    function commitNew(name,visible=true){
      check();
      if(editing){
        name=validateName(studio,name);if(!prepared)throw Error('Prepare the source preview first.');
        const health=studio.sourceStatus(prepared);if(!health.ok)throw Error(health.why||'This source is no longer ready. Prepare it again.');
        const spec=prepared;prepared=null;
        const record=studio.replaceSceneSource(scene,editIndex,{...spec,label:name},{expected:originalSlot,isCurrent:valid});
        ended=true;resumeCommittedMedia(spec);return [record];
      }
      if(!independent)return finishNew(name,visible,(ids,options)=>studio.insertSceneSources(scene,ids,options));
      const ticket=revision;
      return studio.prepareSourceLayerPlacement(scene,{isCurrent:()=>valid()&&revision===ticket})
        .then(place=>finishNew(name,visible,place));
    }
    function commitExisting(ids,visible=true){
      check();if(editing)throw Error('Use source properties to update this placement.');
      if(new Set(ids).size!==ids.length)throw Error('Choose each existing source once.');
      if(independent){const ticket=revision;return studio.prepareSourceLayerPlacement(scene,{isCurrent:()=>valid()&&revision===ticket}).then(place=>{
        check();place(ids,{visible});ended=true;release();return ids.map(id=>studio.sources.get(id));
      });}
      studio.insertSceneSources(scene,ids,{visible,slotIndex});ended=true;release();return ids.map(id=>studio.sources.get(id));
    }
    return {prepare,commitNew,commitExisting,reset,cancel(){ended=true;reset();},valid};
  }
  function mount({studio,getScene,acquire,devices=async()=>[],liveInputs=()=>[],requestDeviceAccess,onCommitted,openArtwork,onSelectTemplateSource,getSelection,onOpenChange,context={},document:doc=document}){
    const dialog=doc.createElement('dialog');dialog.className='bc-source-dialog';dialog.setAttribute('aria-label','Add Source');doc.body.append(dialog);
    const hasArtwork=typeof openArtwork==='function';
    let flow=null,owner=null,opener=null,step=0,type='',mode='new',preferExisting=false,name='',visible=true,chosen=[],config={},ready=null,busy=false,status='',serial=0,independent=false,editing=false,editingSource=null,category='all',query='',embeddedTarget=null,nativeChoices=[],propertiesView=null,pendingCommit=null;
    const node=(tag,parent,text)=>{const n=doc.createElement(tag);if(text!==undefined)n.textContent=text;parent.append(n);return n;};
    const button=(parent,text,fn)=>{const b=node('button',parent,text);b.className='btn';b.type='button';b.onclick=fn;return b;};
    const close=({focus=true}={})=>{
      const placed=pendingCommit;pendingCommit=null;
      const wasOpen=!!dialog.open;serial++;propertiesView?.destroy();propertiesView=null;flow?.cancel();flow=null;ready=null;busy=false;
      if(dialog.open)dialog.close();
      if(embeddedTarget){doc.body.append(dialog);embeddedTarget=null;dialog.classList.toggle('bc-source-embedded',false);}
      if(wasOpen)onOpenChange?.(false,{scene:owner,embedded:false,opener,focus});
      if(focus&&opener?.isConnected&&!opener.closest?.('[hidden]'))opener.focus();
      if(placed)onCommitted?.(placed.records,{updated:placed.updated,persistenceError:placed.error||'Playlist save has not finished.'});
    };
    dialog.addEventListener('cancel',e=>{e.preventDefault();close();});
    const embeddedEscape=event=>{
      if(event.key!=='Escape'||event.defaultPrevented||!dialog.open||!embeddedTarget||!dialog.contains(doc.activeElement))return;
      event.preventDefault();event.stopPropagation();close();
    };
    dialog.addEventListener('keydown',embeddedEscape);
    const tell=error=>{status=error.message||String(error);render();};
    function attempt(fn){try{return fn();}catch(error){tell(error);}}
    function launchArtwork(view){
      if(!flow?.valid()||getScene()!==owner)throw Error('The target scene changed. Open Add Source again.');
      if(!hasArtwork||view!=='pieces')throw Error('This artwork view is unavailable.');
      const context={scene:owner,opener};close();return openArtwork(view,context);
    }
    function launchNative(row){
      if(!flow?.valid()||getScene()!==owner)throw Error('The target scene changed. Open Add Source again.');
      const current=nativeCandidates(studio,owner,type).find(candidate=>candidate.key===row.key);
      if(!current||row.kind==='part'&&current.part!==row.part)throw Error('This template source changed. Choose its current layer again.');
      const context={scene:owner,opener};close({focus:false});return onSelectTemplateSource(current,context);
    }
    function chooseType(value,label,{forceNew=false}={}){
      type=value;name=uniqueName(studio,label);config={};chosen=[];nativeChoices=typeof onSelectTemplateSource==='function'?nativeCandidates(studio,owner,type):[];
      if(!forceNew){const target=preferredNative(nativeChoices,owner,getSelection);if(target)return launchNative(target);}
      const placed=creativeIds.has(type)?[...new Set(owner.slots.map(slot=>slot.sourceId).filter(id=>studio.sources.get(id)?.sourceType===type))]:[];
      const selection=getSelection?.(),selectedSource=selection?.scene===owner?studio.sceneContents?.(owner).find(row=>row.key===selection.key&&row.kind==='source')?.sourceId:null;
      mode=forceNew?'new':nativeChoices.length?'native':preferExisting||placed.length?'existing':'new';
      chosen=forceNew?[]:placed.includes(selectedSource)?[selectedSource]:placed.length===1?placed:[];step=1;status='';render();return true;
    }
    // SHOWAVE Sign pieces (sign-pieces-2026-11-18). A Sign source is added in one click: no Create / reuse step and
    // no Properties step. "Sign · live autograph" places every signatory of the Sign project as its own piece (the
    // live signature, the name and the title). A signatory already placed in another scene is the same source here,
    // at the same place, so one signature shows live in every scene. Settings stay editable in source properties.
    const signJSON=async path=>{const response=await fetch(path,{cache:'no-store'}),body=await response.json().catch(()=>({}));
      if(!response.ok||body.ok===false)throw Error(body.error||'the Signing service answered '+response.status);return body;};
    // Which Sign project: the one open in the Sign workspace of this window, else the one opened last on this
    // computer, else the one changed last (the same order the source itself follows when it has no project).
    async function signTarget(){
      const projects=((await signJSON('api/signing/projects')).projects||[]).filter(item=>item&&typeof item.id==='string');
      if(!projects.length)throw Error('There is no Sign project yet. Create one in the Sign workspace, then add it here.');
      const known=id=>projects.some(item=>item.id===id),channel=value=>value==='rehearsal'?'rehearsal':'live';
      try{
        const S=window.parent?.OpenLiveWorkspaceHost?.getFrame?.('signing')?.contentWindow?.ShowaveSigningStudio||window.parent?.ShowaveSigningStudio;   // in Sign's own Studio, Sign is the parent (sign-own-studio-2026-11-22)
        if(S&&!S.failed&&known(S.project?.id))return {project:S.project.id,channel:channel(S.channel)};
      }catch(_){}
      try{
        const last=JSON.parse(localStorage.getItem('showave.signing.last')||'null');
        if(known(last?.project))return {project:last.project,channel:channel(last.channel)};
      }catch(_){}
      return {project:projects.slice().sort((a,b)=>(+b.updatedAt||0)-(+a.updatedAt||0))[0].id,channel:'live'};
    }
    // Places for count pieces: tidy rows along the bottom of the frame, never one on another.
    function signTidy(count){
      // A large piece is 16:9 (sign-event-look-2026-11-18), so in parts of a 16:9 frame it is as tall as it is wide.
      // One signatory or two get larger pieces (the user's own pictures, 2026-11-18: small for a venue screen).
      const ratio=1,rows=count>10?3:count>5?2:1,per=Math.ceil(count/rows),gap=0.02,w=Math.min(rows>1?0.2:count===1?0.44:count===2?0.4:0.32,(0.94-gap*(per-1))/per),h=w*ratio,out=[];
      for(let index=0;index<count;index++){
        const row=Math.floor(index/per),inRow=row===rows-1?count-per*(rows-1):per,left=0.5-(inRow*w+(inRow-1)*gap)/2;
        out.push({x:left+(index-row*per)*(w+gap),y:0.95-(rows-row)*h-(rows-row-1)*gap,w,h,rotation:0});
      }
      return out;
    }
    // The signing stage (sign-event-look-2026-11-18): where the event title and count large pieces go. A large piece is
    // 16:9, so in parts of a 16:9 frame it is as tall as it is wide. Whichever of one, two or three rows gives the
    // largest pieces is used (three in a row, four as two and two, five as three and two); the title takes the
    // room the rows leave above them. One signatory or two get larger pieces.
    function signStage(count){
      const gap=0.02,foot=0.95,tops=[0.5,0.385,0.275],widths=[0.8,0.62,0.46];let best=null;
      for(let rows=1;rows<=3;rows++){
        const per=Math.ceil(count/rows),w=Math.min(count===1?0.44:count===2?0.4:0.32,(0.94-gap*(per-1))/per,(foot-tops[rows-1]-gap*(rows-1))/rows);
        if(!best||w>best.w+0.0005)best={rows,per,w};
      }
      const {rows,per,w}=best,top=tops[rows-1],start=top+(foot-top-rows*w-(rows-1)*gap)/2,pieces=[];
      for(let index=0;index<count;index++){
        const row=Math.floor(index/per),inRow=row===rows-1?count-per*(rows-1):per,left=0.5-(inRow*w+(inRow-1)*gap)/2;
        pieces.push({x:left+(index-row*per)*(w+gap),y:start+row*(w+gap),w,h:w,rotation:0});
      }
      // The title's own picture is 1600 by 420.
      const tw=widths[rows-1],th=tw*(16/9)*420/1600,room=start-0.02-0.04;
      return {pieces,title:{x:(1-tw)/2,y:0.04+Math.max(0,(room-th)/2),w:tw,h:th,rotation:0}};
    }
    // What the scene already shows, seen small (sign-event-look-2026-11-18; the user's own pictures, 2026-11-18: one
    // click put the row of signatories on the busiest part of each picture and left the calm part empty). -> null for
    // a scene that shows nothing yet; else how bright the picture is (mean, and lum point by point) and how busy
    // (busy: the step from each point to its neighbours, less the little a smooth sky has), with over(box, map): the
    // mean of a map inside a box given in parts of the frame. Broadcast draws the scene itself, as it does for its
    // own small monitors.
    function signGround(scene){
      try{
        const w=192,h=108,small=document.createElement('canvas');small.width=w;small.height=h;
        studio.renderSceneMonitor(small,scene.id);
        const data=small.getContext('2d',{willReadFrequently:true}).getImageData(0,0,w,h).data,lum=new Float32Array(w*h),busy=new Float32Array(w*h);let sum=0,lit=0;
        for(let i=0,p=0;i<lum.length;i++,p+=4){const v=(0.2126*data[p]+0.7152*data[p+1]+0.0722*data[p+2])/255*(data[p+3]/255);lum[i]=v;sum+=v;if(v>0.06)lit++;}
        if(lit<lum.length*0.2)return null;
        for(let y=0;y<h-1;y++)for(let x=0;x<w-1;x++){const i=y*w+x;busy[i]=Math.max(0,Math.abs(lum[i]-lum[i+1])+Math.abs(lum[i]-lum[i+w])-0.006);}
        const over=(box,map)=>{
          const x0=Math.max(0,Math.floor(box.x*w)),x1=Math.min(w,Math.ceil((box.x+box.w)*w)),y0=Math.max(0,Math.floor(box.y*h)),y1=Math.min(h,Math.ceil((box.y+box.h)*h));let total=0,n=0;
          for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){total+=map[y*w+x];n++;}
          return n?total/n:0;
        };
        return {mean:sum/lum.length,lum,busy,over};
      }catch(_){return null;}       // a picture Broadcast may not read back (another site's): the usual places are kept
    }
    // How busy the picture is behind a piece's wording (the lower part of its place).
    const signWording=(ground,place)=>ground.over({x:place.x,y:place.y+place.h*0.62,w:place.w,h:place.h*0.38},ground.busy);
    // The same places, moved up or down as one block to where the picture behind is calm. The wording of a piece
    // counts double; all else equal the block sits a little under the middle of the frame, never against an edge. The
    // usual places along the foot of the frame are kept unless another band is clearly calmer.
    function signCalm(ground,places){
      if(!ground||!places.length)return places;
      const top=Math.min(...places.map(place=>place.y)),tall=Math.max(...places.map(place=>place.y+place.h))-top;
      const busyAt=y=>{
        let busy=0;
        for(const place of places){const at={...place,y:place.y-top+y};busy+=ground.over({x:at.x,y:at.y,w:at.w,h:at.h*0.62},ground.busy)+2*signWording(ground,at);}
        return busy/(3*places.length);
      };
      const here=busyAt(top);let best=null;
      for(let y=0.08;y<=0.92-tall+1e-6;y+=0.01){const busy=busyAt(y),score=busy+0.02*Math.abs(y+tall/2-0.58);if(!best||score<best.score-1e-7)best={y,score,busy};}
      // Nothing clearly calmer (a plain wall, an even texture): the usual places.
      if(!best||here-best.busy<0.004)return places;
      return places.map(place=>({...place,y:+(place.y-top+best.y).toFixed(4)}));
    }
    // Where a source already sits in another scene (Programme's scene first): a new scene starts as its mirror.
    function signElsewhere(id,scene){
      const active=studio.active?.();
      for(const other of [...studio.scenes()].sort((a,b)=>(b===active||b.id===active)-(a===active||a.id===active))){
        if(other===scene||other.layout!=='free')continue;
        const slot=other.slots.find(item=>item.sourceId===id&&item.transform);if(slot)return {...slot.transform};
      }
      return null;
    }
    async function quickSign(preset,{target=null}={}){
      if(busy)return false;
      const request=serial,scene=owner,records=[];let already=0,left=0,onPage=0;
      const live=()=>request===serial&&getScene()===scene&&studio.scenes().includes(scene);
      const show=()=>{
        if(!flow?.valid()){flow?.cancel();flow=session({studio,scene,isCurrent:()=>getScene()===scene,acquire,independent:scene.sourceWorkflow!=='obs'});}
        if(dialog.open){render();return;}
        step=0;type='';render();
        if(target){embeddedTarget=target;target.append(dialog);dialog.classList.toggle('bc-source-embedded',true);dialog.show();}else dialog.showModal();
        onOpenChange?.(true,{scene,embedded:!!embeddedTarget});
      };
      const addOne=async(config,label,place,{own=false}={})=>{
        const wanted=window.OpenLiveSigningSource.normalize(config),want=JSON.stringify(wanted);let found=null;
        // A signatory's piece, the event title and the backdrop are the same thing whatever look they were given in
        // Properties (sign-event-look-2026-11-18): a scene has one of each, and the one in use is the one reused.
        const same=['signatory','title','backdrop'].includes(wanted.layer)
          ?other=>!!other&&other.layer===wanted.layer&&other.project===wanted.project&&other.channel===wanted.channel&&(wanted.layer!=='signatory'||other.signer===wanted.signer)
          :other=>JSON.stringify(other)===want;
        // A source made for another scene is used again only when it is dressed the same way for what lies behind it
        // (tone, plate, the backdrop's kind): a scene with another picture behind gets its own.
        const dressed=['signatory','title','backdrop'].includes(wanted.layer);
        const dressOf=made=>[made?.tone==='dark'?'dark':'light',made?.plate===true?1:0,['light','shade','deep'].includes(made?.fill)?made.fill:'room'].join('|');
        for(const [id,source] of studio.sources){
          const made=source._sourceConfig||source.config;
          if(source.sourceType!=='signing'||source.disconnected||!same(made))continue;
          if(scene.slots.some(slot=>slot.sourceId===id)){already++;return;}
          if(found==null&&(!dressed||dressOf(made)===dressOf(wanted)))found=id;
        }
        const one=session({studio,scene,isCurrent:live,acquire,independent:scene.sourceWorkflow!=='obs'});
        if(found!=null){
          const source=studio.sources.get(found),keep=source.initialTransform,mirror=(own?null:signElsewhere(found,scene))||place;
          if(mirror)source.initialTransform=mirror;
          try{records.push(...await one.commitExisting([found],true));}finally{source.initialTransform=keep;}
          return;
        }
        const title=uniqueName(studio,label),prepared=await one.prepare('signing',config,title);
        if(!live()){one.cancel();throw Error('The Preview scene changed. Nothing more was added.');}
        if(place)prepared.initialTransform=place;
        records.push(...await one.commitNew(title,true));
      };
      busy=true;status=preset==='signatories'?'Adding the signatories…':preset==='stage'?'Setting the signing stage…':'Adding…';if(dialog.open)render();
      try{
        const base=await signTarget();if(!live())return false;
        if(preset==='signatories'||preset==='stage'){
          const stage=preset==='stage';
          const state=(await signJSON('api/signing/state?project='+encodeURIComponent(base.project)+'&channel='+encodeURIComponent(base.channel))).state||{};
          if(!live())return false;
          // A page from a template has its own signatories (sign-template-people-2026-11-23): a scene of that page gets its
          // own people, a scene of any other page the project's people (not another template's); a scene that shows no
          // page of the project, everyone.
          const everyone=(Array.isArray(state.order)?state.order:[]).map(id=>state.signers?.[id]).filter(person=>person&&typeof person.id==='string');
          const pageById=id=>(Array.isArray(state.content?.pages)?state.content.pages:[]).find(p=>p&&p.id===id)||null,ownPage=id=>!!id&&pageById(id)?.people==='own';
          const shownPage=(()=>{try{
            const bridge=window.OpenLiveSignBridge;
            for(const f of ['preview','programme']){const r=bridge?.[f]?.();if(r&&r.ok&&r.sceneId===scene.id&&typeof r.key==='string'){const sc=(state.scenes||[]).find(x=>x&&x.id===r.key.split('|')[2]);if(sc&&sc.page&&pageById(sc.page))return sc.page;}}
            for(const slot of scene.slots||[]){const source=slot&&studio.sources.get(slot.sourceId),made=source&&source.sourceType==='signing'&&(source._sourceConfig||source.config);if(made&&made.layer==='page'&&pageById(made.page))return made.page;}
          }catch(_){}return null;})();
          // A template's own signatory on a page shared with the project's people (own: true) signs that page only (sign-template-lines-2026-11-23).
          let people=!shownPage?everyone:everyone.filter(person=>ownPage(shownPage)?person.marker?.page===shownPage:!(person.marker&&(ownPage(person.marker.page)||(person.own===true&&person.marker.page!==shownPage&&!!pageById(person.marker.page)))));
          // What the scene already shows decides how the signing is dressed (the user's own pictures, 2026-11-18):
          // the pieces of "live autograph" go to the calm part of the picture, each on a soft plate and in the tone
          // that reads on what lies behind its wording; the stage keeps the picture and lays a shade over it, deep
          // enough for the picture's brightness, where an empty scene gets the event's own room.
          // A scene that already wears the event's room has no picture of its own to go by.
          // sign-polish-2026-11-30 (C): when this scene's own Sign layer draws the page with its signature fields, each
          // signatory with a place on that page already shows there, name and signature: live autograph adds pieces
          // only for people without one there. Before, every name and every signature showed twice on air.
          if(preset==='signatories'&&shownPage){
            const signScene=(()=>{try{const bridge=window.OpenLiveSignBridge;for(const f of ['preview','programme']){const r=bridge?.[f]?.();if(r&&r.ok&&r.sceneId===scene.id&&typeof r.key==='string')return (state.scenes||[]).find(x=>x&&x.id===r.key.split('|')[2])||null;}}catch(_){}return null;})();
            const pieceLayers=['signatory','title','backdrop','celebration','plate'];
            const drawn=(scene.slots||[]).some(slot=>{if(!slot||slot.hidden)return false;const source=studio.sources.get(slot.sourceId),made=source&&source.sourceType==='signing'&&(source._sourceConfig||source.config);if(!made)return false;if(made.layer==='page')return made.page===shownPage;return !pieceLayers.includes(made.layer)&&!!signScene&&signScene.page===shownPage&&signScene.look?.paper!==false;});
            if(drawn){const before=people.length;people=people.filter(person=>!(person.marker?.page===shownPage||(person.places&&person.places[shownPage])));onPage=before-people.length;}
          }
          const madeOf=slot=>{const source=slot&&studio.sources.get(slot.sourceId);return source&&source.sourceType==='signing'&&(source._sourceConfig||source.config)||null;};
          const roomHere=scene.slots.some(slot=>{const made=madeOf(slot);return !!made&&made.layer==='backdrop'&&!slot.hidden&&!['light','shade','deep'].includes(made.fill);});
          const ground=roomHere?null:signGround(scene),plan=stage?signStage(Math.max(1,people.length)):null;
          const places=plan?plan.pieces:signCalm(ground,signTidy(Math.max(1,people.length)));
          const fill=!ground?'room':ground.mean<0.16?'light':ground.mean<0.42?'shade':'deep';
          // A soft plate under every piece of the row where the picture is busy behind any of their wordings (under
          // the stage's shade a picture is calmer by as much as the shade is deep); none on a calm sky.
          const calmer=stage?1-({light:0.34,shade:0.52,deep:0.7}[fill]||0):1;
          const plate=!!ground&&places.some(place=>signWording(ground,place)*calmer>0.006);
          const dress=place=>!ground?{}:stage?{plate}:{plate,tone:ground.over({x:place.x,y:place.y+place.h*0.6,w:place.w,h:place.h*0.4},ground.lum)>0.5?'dark':'light'};
          // The signing stage (sign-event-look-2026-11-18): the backdrop, the celebration, the event title, then the
          // signatories where the stage has them.
          const put=async(...args)=>{const had=records.length;await addOne(...args);return records.length>had?records[records.length-1].id:null;};
          let backdrop=null,party=null;
          if(stage){
            backdrop=await put({...base,layer:'backdrop',fill},'Sign · backdrop',null,{own:true});
            if(live())party=await put({...base,layer:'celebration'},'Sign · celebration');
            if(live())await addOne({...base,layer:'title'},'Sign · event title',plan.title,{own:true});
          }
          if(!live()){/* the scene changed: what was added stays, nothing more is */}
          else if(!people.length&&!onPage)await addOne({...base,layer:'signatory',signer:'session',shape:'large',...dress(places[0])},'Sign · whoever is signing',places[0],{own:stage||!!ground});
          else{
            for(const [index,person] of people.entries()){
              if(scene.slots.length>=32&&!scene.slots.some(slot=>slot.sourceId==null&&!slot.locked)){left=people.length-index;break;}
              await addOne({...base,layer:'signatory',signer:person.id,shape:'large',...dress(places[index])},'Sign · '+(String(person.name||'').trim()||'Signatory '+(index+1)).slice(0,100),places[index],{own:stage||!!ground});
              if(!live())break;
            }
            // The piece for "whoever is signing" that an earlier click put here, while the project had no signatories,
            // gives way to their own pieces: it is hidden (not removed), so no piece lies on another.
            if(live()&&records.some(record=>{const made=record._sourceConfig||record.config||{};return made.layer==='signatory'&&made.signer!=='session';}))
              scene.slots.forEach((slot,index)=>{
                const made=madeOf(slot);
                if(made&&made.layer==='signatory'&&made.signer==='session'&&!slot.hidden&&/^Sign · whoever is signing( \d+)?$/.test(studio.sources.get(slot.sourceId).label||''))
                  try{studio.updateFreeSource(scene.id,index,{hidden:true});}catch(_){/* it stays visible */}
              });
          }
          if(stage&&live()){
            // The backdrop covers what the scene held before (a camera, the Show: hide the backdrop to see it again)
            // and lies under the signing's own layers. The celebration plays behind the wording: both go just under the
            // lowest title or signatory of the scene, so the names stay sharp and a click in Preview takes hold of a
            // piece, not of a layer over the whole frame. Both are locked, as whole-frame layers are not meant to be
            // moved by accident; Sources unlocks them.
            const slotAt=key=>key.startsWith('source:')?scene.slots[Number(key.slice(7))]:null,keyOf=id=>id==null?null:order.find(key=>slotAt(key)?.sourceId===id);
            const order=studio.freeLayers(scene).map(row=>row.key),mine=[keyOf(backdrop),keyOf(party)].filter(Boolean);
            const first=order.find(key=>['title','signatory'].includes((madeOf(slotAt(key))||{}).layer));
            if(first&&mine.some(key=>order.indexOf(key)>order.indexOf(first))){
              const next=order.filter(key=>!mine.includes(key));next.splice(next.indexOf(first),0,...mine);
              try{studio.reorderSourceItems(scene.id,next);}catch(_){/* a locked layer is in the way: they stay where Broadcast put them */}
            }
            for(const id of [backdrop,party]){
              const index=id==null?-1:scene.slots.findIndex(slot=>slot.sourceId===id);
              if(index>=0&&!scene.slots[index].locked)try{studio.updateSourceItem(scene.id,index,{locked:true});}catch(_){/* it stays unlocked */}
            }
          }
          // Broadcast selects the last thing added: on a stage that is the first signatory.
          if(stage){const first=records.findIndex(record=>(record._sourceConfig||record.config||{}).layer==='signatory');if(first>=0)records.push(...records.splice(first,1));}
        }else if(preset==='document')await addOne({...base,layer:'page',background:'paper'},'Sign · document');
        else if(preset==='plate')await addOne({...base,layer:'plate'},'Sign · name plate');
        else if(preset==='celebration')await addOne({...base,layer:'celebration'},'Sign · celebration');
        else await addOne(base,'Sign · full scene');
        busy=false;
        if(request!==serial){if(records.length)onCommitted?.(records,{updated:false});return records.length>0;}
        if(!records.length){status=onPage&&!already?(onPage===1?'This signatory already shows on the page in this scene, with name and signature. Nothing was added.':'These '+onPage+' signatories already show on the page in this scene, with names and signatures. Nothing was added.'):already?(preset==='signatories'?'Every signatory is already in this scene.':preset==='stage'?'The signing stage is already in this scene.':'This is already in this scene.'):'Nothing was added.';show();return false;}
        if(left){status='Added '+records.length+'. A scene holds 32 layers, so '+left+' more '+(left===1?'signatory was':'signatories were')+' left out.';if(!dialog.open)onOpenChange?.(false,{scene,embedded:false,opener,focus:false});onCommitted?.(records,{updated:false});show();return true;}
        const shown=dialog.open;close();if(!shown)onOpenChange?.(false,{scene,embedded:false,opener,focus:false});
        onCommitted?.(records,{updated:false});return true;
      }catch(error){
        busy=false;if(records.length)onCommitted?.(records,{updated:false});
        if(request!==serial)return false;
        status=String(error?.message||error);show();return false;
      }
    }
    function commit(fn){
      if(busy)return;const request=serial;
      const done=records=>{if(request!==serial)return;if(type==='video-slideshow'&&typeof studio.persistPlaylists==='function'){pendingCommit={records,updated:editing,error:''};return persistCommitted();}const updated=editing;close();onCommitted?.(records,{updated});};
      const fail=error=>{if(request!==serial)return;busy=false;flow.reset();ready=null;tell(error);};
      try{
        const result=fn();
        if(!result?.then){done(result);return;}
        busy=true;status='Preparing scene layers…';render();return result.then(done,fail);
      }catch(error){fail(error);}
    }
    async function persistCommitted(){
      if(!pendingCommit||busy&&pendingCommit.saving)return;
      const placed=pendingCommit;placed.saving=true;busy=true;status='Saving playlist for reopening…';render();
      try{
        if(await studio.persistPlaylists()===false)throw Error('The playlist could not be saved.');
        if(pendingCommit!==placed)return;
        pendingCommit=null;close();onCommitted?.(placed.records,{updated:placed.updated});
      }catch(error){if(pendingCommit!==placed)return;placed.error=error.message||String(error);status=placed.error;busy=false;placed.saving=false;render();}
    }
    function field(parent,label,key,kind='text',value=''){
      const wrap=node('label',parent,label),input=node(kind==='textarea'?'textarea':'input',wrap);if(kind!=='textarea')input.type=kind;input.setAttribute('aria-label',label);
      // A browser file input cannot be repopulated with its displayed path.
      // Keep the chosen File in config.file/files and leave this control empty.
      if(kind==='file')return input;
      input.value=config[key]??value;
      if(kind==='checkbox')input.checked=config[key]??value;
      config[key]=kind==='checkbox'?input.checked:input.value;
      input.oninput=()=>{config[key]=kind==='checkbox'?input.checked:input.value;};return input;
    }
    function select(parent,label,key,options){
      const wrap=node('label',parent,label),input=node('select',wrap);input.setAttribute('aria-label',label);
      for(const [value,text] of options){const opt=node('option',input,text);opt.value=value;}
      const value=config[key]??options[0]?.[0]??'';input.value=value;
      // Device options arrive asynchronously. Keep the saved exact device id
      // instead of silently replacing it with the default while they load.
      config[key]=String(value);input.onchange=()=>config[key]=input.value;return input;
    }
    function videoSlideshowControls(parent){
      const newId=()=>window.crypto?.randomUUID?.()||'video-'+Date.now()+'-'+Math.random().toString(36).slice(2);
      // Draft descriptors may reference saved assets or newly selected Files.
      // Only acquisition imports new Files; Cancel never edits the active source.
      const pending=Array.isArray(config.files)?config.files:[];
      config.items=Array.isArray(config.items)?config.items.map((item,index)=>({...item,...(item.file||pending[index]?{file:item.file||pending[index]}:{})})):pending.map(file=>({id:newId(),file,fileName:file.name}));
      delete config.files;
      let reconnectItems=config.items.length&&config.items.every(item=>!item.assetId&&!item.file)?config.items:[];
      if(reconnectItems.length){config.fileNames=reconnectItems.map(item=>item.fileName);config.items=[];}
      let reconnectNames=config.items.length?[]:(config.fileNames||[]).slice();
      const input=field(parent,'Add video files','fileInput','file');input.multiple=true;input.accept='video/*,.mp4,.mov,.webm,.mkv,.m4v,.avi,.ogv,.mpeg,.mpg';
      const note=node('p',parent);note.className='bc-video-playlist-note';note.setAttribute('role','status');
      const list=node('ol',parent);list.className='bc-video-playlist';list.setAttribute('aria-label','Video playback order');
      const restart=button(parent,'Start a new playlist',()=>{config.items=[];persistOrder();paint();input.focus();});
      function persistOrder(){config.version=2;config.fileNames=config.items.map(item=>item.fileName);reconnectNames=[];reconnectItems=[];}
      function paint(focusIndex,action){
        list.replaceChildren();const entries=config.items.length?config.items:reconnectNames.map(fileName=>({fileName}));restart.hidden=!reconnectNames.length;
        input.setAttribute('aria-label',config.items.length?'Add more video files':'Add video files');input.parentNode.firstChild.textContent=config.items.length?'Add more video files':'Add video files';
        note.textContent=config.items.length?config.items.length+' of 100 videos · saved videos remain available on this device.':reconnectNames.length?'This older playlist saved names only. Reselect its files once to save them on this device.':'Choose 1–100 videos to save in this playlist on this device.';
        entries.forEach((item,index)=>{
          const row=node('li',list);row.className='bc-video-playlist-row';const label=node('span',row,item.fileName);label.className='bc-video-playlist-name';label.title=item.fileName;
          if(!config.items.length){row.classList.add('needs-reconnect');return;}
          if(!item.assetId&&!item.file){row.classList.add('needs-reconnect');label.textContent+=' · missing file: remove and add again';}
          const actions=node('span',row);actions.className='bc-video-playlist-actions';
          for(const [key,title,delta] of [['up','Move up',-1],['down','Move down',1],['remove','Remove',0]]){
            const control=button(actions,key==='up'?'↑':key==='down'?'↓':'Remove',()=>{
              if(key==='remove')config.items.splice(index,1);else {const to=index+delta;[config.items[index],config.items[to]]=[config.items[to],config.items[index]];}
              persistOrder();paint(Math.max(0,Math.min(config.items.length-1,index+delta)),key);
            });control.dataset.playlistAction=key;control.setAttribute('aria-label',title+' video '+(index+1)+': '+item.fileName);control.title=title;control.disabled=key==='up'&&index===0||key==='down'&&index===entries.length-1;
          }
        });
        if(Number.isInteger(focusIndex)){const row=list.children[focusIndex],target=row?.querySelector('[data-playlist-action="'+action+'"]:not(:disabled)')||row?.querySelector('button:not(:disabled)');(target||input).focus();}
      }
      input.onchange=()=>{
        let chosen=Array.from(input.files);input.value='';if(!chosen.length)return;
        if(config.items.length+chosen.length>100){note.textContent='A Video Slide Show can contain up to 100 videos. Remove an item before adding more.';return;}
        if(chosen.some(file=>!file.type.startsWith('video/')&&!/\.(mp4|mov|webm|mkv|m4v|avi|ogv|mpeg|mpg)$/i.test(file.name))){note.textContent='Choose video files for this playlist. Use Media for an individual audio file.';return;}
        if(reconnectNames.length){
          const used=new Set(),ordered=[],missing=[];for(const name of reconnectNames){const index=chosen.findIndex((file,index)=>!used.has(index)&&file.name===name);if(index<0)missing.push(name);else {used.add(index);ordered.push(chosen[index]);}}
          if(missing.length){note.textContent='Reselect all '+reconnectNames.length+' saved videos together to keep their order. Missing: '+missing.join(', ')+'. Choose Start a new playlist to replace the saved list.';return;}
          chosen=[...ordered,...chosen.filter((file,index)=>!used.has(index))];
        }
        config.items.push(...chosen.map((file,index)=>({...reconnectItems[index],id:reconnectItems[index]?.id||newId(),file,fileName:file.name})));persistOrder();paint();
      };
      field(parent,'Loop video slide show','loop','checkbox',true);
      node('p',parent,'Videos are saved on this device so the playlist can reopen without choosing the files again. Each video plays to its end before the next. Edit individual video settings or add more videos from the playlist player.');paint();
    }
    // SHOWAVE event look: the brand a slide or a lower third is drawn from. Pictures are read once into the local
    // picture store this window already uses for artwork (held for the session, by the app's own policy) and the source keeps their reference.
    function eventLookFields(parent,definition){
      const slide=definition.eventLook==='slide',images=window.OpenLiveSvgImages,d=definition.defaults;
      const picture=(label,key,hint)=>{
        const input=field(parent,label,key+'File','file');input.accept='image/png,image/jpeg,image/webp';
        const note=node('p',parent,config[key]?'A picture is chosen. It is held for this session.':hint||'');note.setAttribute('role','status');
        if(typeof images?.importFile!=='function'||typeof images?.load!=='function'){input.disabled=true;note.textContent='Pictures cannot be chosen in this window.';return;}
        if(config[key])images.load(config[key]).then(record=>{if(note.isConnected)note.textContent='Chosen: '+record.name+'. Held for this session, on this computer only.';},
          ()=>{if(note.isConnected)note.textContent='This picture is no longer held: pictures are kept for the session only. Choose it again.';});
        input.onchange=()=>{const file=input.files[0];if(!file)return;note.textContent='Reading the picture…';
          images.importFile(file).then(saved=>{config[key]=saved.id;if(note.isConnected)note.textContent='Chosen: '+saved.name+'. Held for this session, on this computer only.';},
            error=>{if(note.isConnected)note.textContent=error.message||'This picture could not be read.';});};
        if(config[key]){const clear=button(parent,'Remove this picture',()=>{config[key]='';render();});clear.setAttribute('aria-label','Remove: '+label);}
      };
      if(slide){
        select(parent,'Look','look',[['colour','Flat colour'],['scrim','Photo and scrim · picture'],['sweep','White sweep · picture'],['deep','Deep · picture'],['window','Round window · picture'],
          ['shade','Shaded plane · picture'],['bands','Depth bands · picture'],['texture','Texture · picture'],['editorial','Editorial · picture'],['glass','Glass · picture']]);
        select(parent,'Screen shape','shape',[['16x9','16 : 9 · TVs and stream (1920 × 1080)'],['5x3','5 : 3 · LED wall (1280 × 768)'],['9x16','9 : 16 · portrait display (1080 × 1920)']]);
        const title=field(parent,'Event name','title','text',d.title);title.maxLength=160;
        const light=field(parent,'After the name, in the lighter weight (a year, a number)','light','text',d.light);light.maxLength=40;
        const line=field(parent,'Second line','line','text',d.line);line.maxLength=240;
        field(parent,'Accent full stop after the name','stop','checkbox',true);
      }else{
        const name=field(parent,'Name','line1','text',d.line1);name.maxLength=160;
        const title=field(parent,'Title','line2','text',d.line2);title.maxLength=200;
      }
      field(parent,'Dark colour','ink','color',d.ink);
      field(parent,'Accent colour','accent','color',d.accent);
      if(slide)field(parent,'Light colour','paper','color',d.paper);
      const font=field(parent,'Typeface','font','text',d.font);font.maxLength=80;font.placeholder='Empty: SHOWAVE’s own. Or the name of a typeface on this computer';
      if(slide)picture('Picture','picture','A look marked “picture” shows Flat colour until a picture is chosen.');
      else if(definition.eventLook==='picture')picture('Picture for the bar','picture','Without a picture the bar is the dark colour.');
      if(slide){
        picture('Logo','logo','');
        select(parent,'Logo position','logoPlace',[['inset','Set in from the corner'],['flush','Flush in the corner']]);
        select(parent,'Logo plate','logoPlate',[['none','None'],['white','White plate']]);
        picture('Partner logo 1','partner1','Partner logos stand side by side on white.');picture('Partner logo 2','partner2','');picture('Partner logo 3','partner3','');
        node('p',parent,'One heavy weight beside a regular one, left-aligned, with one accent full stop. Text and logos keep 5 % clear of every edge.');
      }else node('p',parent,'The bar sits 5 % from the left and 7.5 % from the foot of the frame, with a see-through background. A long title wraps into two even lines.');
    }
    function overflowControls(parent){
      const overflow=select(parent,'Overflow','overflow',[['scroll','Scroll'],['clip','Clip at fixed size']]);
      overflow.onchange=()=>{config.overflow=overflow.value;render();};
      if(config.overflow==='scroll'){
        const speed=field(parent,'Scroll speed (HD px/sec)','overflowSpeed','number',config.speed??80);speed.min='1';speed.max='600';
      }
      node('p',parent,'Scroll moves text that exceeds its box. Clip keeps the chosen font size and hides text outside the box.');
    }
    function matching(source){return source.sourceType?source.sourceType===type:({camera:['camera'],screen:['screen'],window:['screen'],game:['screen'],scene:['scene'],image:['image'],media:['video'],live:['showave'],color:['color'],text:['text'],slideshow:['slideshow'],'audio-input':['audio'],'application-audio':['audio']}[type]||[]).includes(source.kind);}
    function render(){
      const hadFocus=dialog.contains(doc.activeElement);propertiesView?.destroy();propertiesView=null;dialog.replaceChildren();
      const title=editing?'Source properties':'Add Source';dialog.setAttribute('aria-label',title);
      const head=node('header',dialog);head.className='mon-head';node('h2',head,title);button(head,'×',close).setAttribute('aria-label','Close '+title);
      if(pendingCommit){
        node('p',dialog,'The playlist is in Preview. It must finish saving to be available when SHOWAVE reopens.');
        const message=node('p',dialog,status);message.className='bc-source-status';message.setAttribute('role','status');message.setAttribute('aria-live','polite');
        const foot=node('footer',dialog),retry=button(foot,busy?'Saving…':'Retry save',persistCommitted);retry.disabled=busy;
        button(foot,'Done for now',close);return;
      }
      node('p',dialog,context.target==='clip'?(owner?.name||'Clip')+' · Adds to this Show Grid clip. Click its thumbnail to play.':(owner?.name||'Scene')+' · Preview only. Programme changes only with Cut/Fade.');
      if(editing)node('p',dialog,context.target==='clip'?'Editing this clip source. Save updates the chosen clip; Undo restores its previous source.':'Editing '+(owner.slots[flow.editIndex]?.label||editingSource.label)+'. Save replaces this Preview placement; reuse the updated source in other scenes with Add existing.');
      if(independent&&step>0&&mode!=='native')node('p',dialog,owner?.layout!=='free'||owner?.fullTemplateId||owner?.svgPartsMode==='parts-only'
        ?'Add creates a free canvas with the template artwork and bound frames kept as layers, starting a new layer undo history. The new source goes on top; move it in Sources. Cancel keeps the current layout.'
        :'Adds an independent layer above the artwork. Move, resize, rotate or reorder it in Sources. Folder uploads stay separate.');
      node('p',dialog,editing?'Properties & preview':['1 · Choose what to add','2 · Create / reuse','3 · Properties & preview'][step]).className='bc-source-step mon-head';
      let firstChoice=null;
      const body=node('div',dialog);body.className='bc-source-body';
      body.inert=busy;
      if(step===0){
        const shortcuts=node('div',body);shortcuts.className='bc-source-shortcuts';
        const reuse=button(shortcuts,'Reuse existing source',()=>attempt(()=>{
          if(!flow?.valid())throw Error('The target scene changed. Open Add Source again.');
          preferExisting=!preferExisting;status='';render();
        }));reuse.setAttribute('aria-pressed',String(preferExisting));reuse.classList.toggle('on',preferExisting);
        window.OpenLiveSourceIcons?.prepend(reuse,'plus');
        if(preferExisting)node('p',body,'Reuse mode · choose a source type below, then select a source from this session.');
        const chooser=renderCatalog({doc,parent:body,category,query,artwork:hasArtwork,
          isCurrent:()=>!!flow?.valid()&&getScene()===owner,
          onFilter:state=>{category=state.category;query=state.query;},onError:error=>tell(error),
          onChoose:entry=>attempt(()=>{
            if(entry.artworkView)return launchArtwork(entry.artworkView);
            if(entry.sourceType==='signing'&&!preferExisting&&context.target!=='clip')return quickSign(entry.signPreset||'signatories');
            return chooseType(entry.sourceType,entry.label);
          })});
        firstChoice=chooser.search;
      }else{
        const t=types.find(t=>t.id===type);node('h3',body,t.label).className='mon-head';node('p',body,t.help);
        if(step===1){
          const modes=node('div',body);modes.className='bc-source-modes';
          for(const [key,label] of [...(nativeChoices.length?[['native','Existing template']]:[]),['new','Create new'],['existing','Add existing']]){const b=button(modes,label,()=>{mode=key;status='';render();});b.setAttribute('aria-pressed',String(mode===key));b.classList.toggle('on',mode===key);}
          if(mode==='native'){
            node('p',body,'These template sources are already in this scene. Choose the exact layer to edit.');
            const list=node('div',body);list.className='bc-source-types';list.setAttribute('aria-label','Existing template sources');
            for(const [index,row] of nativeChoices.entries()){
              const entry=button(list,row.label+' · '+(index+1),()=>attempt(()=>launchNative(row)));entry.setAttribute('data-native-source-key',row.key);
              entry.setAttribute('aria-label','Edit '+row.label+' · '+row.key);
            }
          }else if(mode==='new'){
            const label=node('label',body,'Source name'),input=node('input',label);input.setAttribute('aria-label','Source name');input.maxLength=120;input.value=name;input.oninput=()=>name=input.value;
          }else{
            const items=[...studio.sources.values()].filter(matching);node('p',body,'Reuses the same capture. Visibility, position and layer order belong to this scene.');
            if(!items.length)node('p',body,'No existing sources of this type. Choose Create new.');
            for(const source of items){
              const health=studio.sourceStatus(source),label=node('label',body,source.label+(!health.ok?' · '+health.state:'')),input=node('input',label);
              input.type='checkbox';input.checked=chosen.includes(source.id);input.setAttribute('aria-label','Reuse '+source.label);
              input.onchange=()=>{chosen=input.checked?[...chosen,source.id]:chosen.filter(id=>id!==source.id);};
              if(studio.removeUnusedSource){
                const remove=button(body,'Remove unused source',()=>attempt(()=>{studio.removeUnusedSource(source.id);chosen=chosen.filter(id=>id!==source.id);status='Removed unused source: '+source.label;render();}));
                remove.setAttribute('aria-label','Remove unused '+source.label);remove.disabled=studio.sourceInUse(source.id);
                remove.title=remove.disabled?'Used by a scene, Programme or undo history. Remove its placements first.':'Releases this unused capture and its saved source settings.';
              }
            }
          }
          if(mode!=='native'&&context.target!=='clip'){const label=node('label',body,'Make source visible'),input=node('input',label);input.type='checkbox';input.checked=visible;input.setAttribute('aria-label','Make source visible');input.onchange=()=>visible=input.checked;}
        }else if(ready){
          const preview=node('div',body);preview.className='bc-source-preview';
          if(ready.audioOnly){node('p',preview,'Audio capture is ready. Local monitoring is off to prevent feedback.');}
          else if(['media','video-slideshow'].includes(ready.sourceType)){
            // Keep the decoder off-DOM: removing a playing video when this dialog
            // closes queues a native pause after the source has been added.
            const frame=node('canvas',preview),width=ready.el.videoWidth||ready.el.width||640,height=ready.el.videoHeight||ready.el.height||360;
            frame.width=Math.min(640,width);frame.height=Math.max(1,Math.round(height*frame.width/width));
            frame.setAttribute('role','img');frame.setAttribute('aria-label','Prepared video preview');
            try{frame.getContext('2d').drawImage(ready.el,0,0,frame.width,frame.height);}
            catch(_){frame.remove();node('p',preview,'Video is prepared and ready to add.');}
          }else preview.append(ready.el);
          if(type==='ndi'){
            const actual=ready.stream?.getVideoTracks?.()[0]?.getSettings?.()||{};
            node('p',body,'NDI capture device frames received. Verify the intended feed in this preview; a device picture alone does not confirm a live NDI sender.');
            if(actual.width&&actual.height)node('p',body,'Device format: '+actual.width+' × '+actual.height+(actual.frameRate?' · '+Math.round(actual.frameRate*100)/100+' fps':''));
          }
          if(['media','video-slideshow'].includes(ready.sourceType))node('p',body,'Media preview is paused here to keep a decoded frame ready. Add or Save restores its playback in Preview.');
          node('p',body,context.target==='clip'?'Prepared source. Add or Save places it into this clip. Local files are kept on this device; save the Show to preserve the clip placement. Cancel keeps the current clip.':editing?'Prepared changes. Save to Preview keeps the placement and layer settings for this session. Preview audio is muted.':'Prepared, not added yet. Preview audio is muted. Add to scene places this layer in Preview for this session; Cancel releases only this new source.');
        }else{
          const props=node('fieldset',body);props.disabled=busy;node('legend',props,'Properties').className='mon-head';
          const definitions=creativeIds.has(type)&&typeof window.OpenLiveTemplateSources?.creativeDefinitions==='function'?window.OpenLiveTemplateSources.creativeDefinitions(type):[];
          let definition=null;
          if(definitions.length){
            const definitionId=item=>item.templateId||item.id;
            if(typeof window.OpenLiveCreativeSources?.normalize==='function')config=window.OpenLiveCreativeSources.normalize(type,config);
            if(!config.templateId)config.templateId=definitionId(definitions.find(item=>item.templateId==='svg-4')||definitions[0]);
            const template=select(props,'Template','templateId',definitions.map(item=>[definitionId(item),item.label]));
            definition=definitions.find(item=>definitionId(item)===config.templateId)||definitions[0];
            template.onchange=()=>{
              const next=definitions.find(item=>definitionId(item)===template.value);
              if(next&&Number(config.size)===Number(definition.defaultFontSize))config.size=next.defaultFontSize;
              if(next&&config.color===definition.defaultTextColor)config.color=next.defaultTextColor;
              config.templateId=template.value;render();
            };
            node('p',props,definition?.eventLook?'Drawn by SHOWAVE in your event’s look, from the details below. It stays a layer you can move and resize.':'Uses this template’s original artwork, size and placement. Text and links change in Preview.');
          }
          if(type==='ndi'){
            const camera=select(props,'NDI video device','device',[['','Select NDI video device…']]);
            const audio=select(props,'NDI audio device','audioDevice',[['','Video only']]);
            const deviceNote=node('p',props,'Checking installed NDI capture devices…');deviceNote.setAttribute('role','status');
            let scan=0;
            const refresh=async()=>{
              const request=serial,ticket=++scan;
              deviceNote.textContent='Checking installed NDI capture devices…';
              try{
                const items=await devices();if(request!==serial||ticket!==scan||!camera.isConnected)return;
                const found=items.filter(d=>window.OpenLiveSourceAcquisition?.isNDIDevice(d));
                for(const [input,key,kind,placeholder] of [[camera,'device','videoinput','Select NDI video device…'],[audio,'audioDevice','audioinput','Video only']]){
                  input.replaceChildren();const empty=node('option',input,placeholder);empty.value='';
                  const matches=found.filter(d=>d.kind===kind);
                  for(const d of matches){const option=node('option',input,d.label);option.value=d.deviceId;}
                  if(!matches.some(d=>d.deviceId===config[key]))config[key]='';
                  input.value=config[key]||'';
                }
                deviceNote.textContent=found.some(d=>d.kind==='videoinput')
                  ?'Select a video device and its matching audio device, or Video only. Preview audio stays muted.'
                  :'No named NDI video device is visible. Start NDI Webcam Input and allow camera access for SHOWAVE in browser site settings, then Refresh devices. Device names can stay hidden until permission is granted.';
              }catch(error){if(request===serial&&ticket===scan&&camera.isConnected)deviceNote.textContent='Could not list capture devices: '+(error.message||String(error));}
            };
            button(props,'Refresh devices',refresh);void refresh();
            if(requestDeviceAccess){
              const allow=async kind=>{const request=serial;let capture;try{deviceNote.textContent='Allow '+(kind==='video'?'camera':'microphone')+' access in the browser prompt to show device names.';capture=await requestDeviceAccess(kind);}
                catch(error){if(request===serial&&deviceNote.isConnected)deviceNote.textContent='Device access was not granted: '+(error.message||String(error));return;}
                finally{capture?.getTracks?.().forEach(track=>track.stop());}
                if(request===serial&&deviceNote.isConnected)await refresh();};
              button(props,'Allow camera device names',()=>allow('video'));button(props,'Allow audio device names',()=>allow('audio'));
              node('p',props,'Device-name access briefly opens a camera or microphone and releases it. Prepare then opens your selected NDI devices.');
            }
            select(props,'Requested resolution','resolution',[['1920x1080','1920 × 1080'],['1280x720','1280 × 720'],['640x480','640 × 480']]);
            select(props,'Requested frame rate','fps',[[30,'30 fps'],[60,'60 fps'],[25,'25 fps'],[50,'50 fps']]);
            node('p',props,'Prepare opens only the selected NDI devices. Requested formats depend on the device. Cancel releases only this new capture. Reconnect after reload.');
          }else if(type==='browser'){
            const pageUrl=field(props,'Page URL','url','text','');pageUrl.inputMode='url';pageUrl.placeholder='example.com/page';pageUrl.spellcheck=false;pageUrl.autocapitalize='none';
            pageUrl.addEventListener('blur',()=>{try{
              if(window.OpenLiveWidgets&&pageUrl.value.trim())config.url=pageUrl.value=window.OpenLiveWidgets.cleanUrl(pageUrl.value);
            }catch(_){/* Prepare reports an invalid address. */}});
            node('p',props,'Enter a website or widget page address. HTTPS is added automatically when omitted.');
            for(const [key,label,value] of [['width','Viewport width',1280],['height','Viewport height',720]]){const input=field(props,label,key,'number',value);input.min='160';input.max='1920';input.step='1';}
            node('p',props,'Video only, at the local renderer’s refresh rate; 30/60 fps is not guaranteed. Preparation waits for the first decoded page frame. Cancel closes only this renderer; Add existing reuses it. Browser sources must be reconnected after reload.');
          }else if(type==='signing'){
            // SHOWAVE Sign: projects, pages, signatories and scenes come from the local Signing service.
            const activeStudio=[window,window.parent,window.top].map(owner=>{try{return owner?.ShowaveSigningStudio;}catch(_){return null;}}).find(s=>s&&!s.failed);
            if(!config.project&&activeStudio?.project?.id){
              config.project=activeStudio.project.id;
              if(!config.channel)config.channel=activeStudio.channel==='rehearsal'?'rehearsal':'live';
            }
            if(!config.project){
              try{
                const last=JSON.parse(localStorage.getItem('showave.signing.last')||'null');
                if(last?.project&&/^[a-z0-9-]{3,40}$/.test(last.project)){
                  config.project=last.project;
                  if(!config.channel&&last.channel==='rehearsal')config.channel='rehearsal';
                }
              }catch(_){}
            }
            config.channel=config.channel==='rehearsal'?'rehearsal':'live';
            config.layer=['programme','page','signature','signatory','plate','celebration','backdrop','title'].includes(config.layer)?config.layer:'programme';
            config.scene=typeof config.scene==='string'?config.scene:'';
            config.follow=config.scene&&config.follow!=='live'?'scene':'live';
            if(config.follow==='live')config.scene='';
            config.page=typeof config.page==='string'&&config.page?config.page:(config.layer==='celebration'?'any':'session');
            config.signer=typeof config.signer==='string'&&config.signer?config.signer:'session';
            config.background=config.background==='paper'||config.background==='clear'?config.background:(config.layer==='page'?'paper':'clear');
            config.signatures=['all','confirmed','none'].includes(config.signatures)?config.signatures:'all';
            config.hold=Number.isInteger(Number(config.hold))&&Number(config.hold)>=0?Number(config.hold):0;
            config.inkColor=typeof config.inkColor==='string'?config.inkColor:'';
            config.outline=config.outline===true;
            config.tone=config.tone==='dark'?'dark':'light';config.shape=config.shape==='strip'?'strip':'large';
            config.plate=config.plate===true;config.fill=['light','shade','deep'].includes(config.fill)?config.fill:'room';
            const project=select(props,'Signing project','project',[['','Choose a project…']]),
              channel=select(props,'Channel','channel',[['live','Live event'],['rehearsal','Rehearsal']]),
              layerSel=select(props,'What to show','layer',[
                ['programme','Full Sign scene (stage & page)'],
                ['page','Signing page (document & live signatures)'],
                ['signature','Live signature only (see-through autograph)'],
                ['signatory','One signatory (signature, name and title)'],
                ['plate','Signer name plate (lower third)'],
                ['celebration','Celebration overlay'],
                ['backdrop','Backdrop (the event’s design, whole frame)'],
                ['title','Event title (headline, title and line)']
              ]),
              show=select(props,'Show','scene',[['','Follow the live scene (Signing page)']]),
              pageSel=select(props,'Page','page',[['session','The page being signed / selected in Library']]),
              signerSel=select(props,'Signer','signer',[['session','Whoever is signing']]),
              bgSel=select(props,'Background','background',[['paper','The page on its paper'],['clear','See-through (transparent)']]),
              sigModeSel=select(props,'Signatures','signatures',[['all','Signed and live ink'],['confirmed','Signed only'],['none','None']]),
              holdSel=select(props,'Keep after signing','hold',[[0,'Until the next signer'],[5,'5 seconds'],[10,'10 seconds'],[30,'30 seconds'],[60,'1 minute'],[300,'5 minutes']]),
              inkSel=select(props,'Ink colour','inkColor',[['','The project’s ink'],['#FFFFFF','White'],['#F2C14E','Gold'],['#14264A','Navy'],['#0B0C10','Black']]),
              outlineChk=field(props,'Dark outline (for camera / LED shots)','outline','checkbox',config.outline),
              toneSel=select(props,'Look','tone',[['light','Light, for dark scenes'],['dark','Dark, for bright scenes']]),
              shapeSel=select(props,'Size','shape',[['large','Large, for a signing screen'],['strip','Strip, for the foot of a camera picture']]),
              plateChk=field(props,'Soft plate behind it (for a picture or a camera shot)','plate','checkbox',config.plate),
              fillSel=select(props,'Backdrop','fill',[['room','The event’s room (covers the scene)'],['light','A light shade over the scene’s own picture'],['shade','A shade over the scene’s own picture'],['deep','A deep shade, for a bright picture']]),
              signingNote=node('p',props,'Checking SHOWAVE Sign projects…'),request=serial;
            signingNote.setAttribute('role','status');let projects=[],sceneTicket=0;
            const syncVisibility=()=>{
              const l=config.layer||'programme';
              show.parentElement.hidden=l!=='programme';
              pageSel.parentElement.hidden=l!=='page'&&l!=='celebration';
              signerSel.parentElement.hidden=l!=='signature'&&l!=='plate'&&l!=='signatory';
              bgSel.parentElement.hidden=l!=='page'&&l!=='signature';
              sigModeSel.parentElement.hidden=l!=='page';
              holdSel.parentElement.hidden=l!=='signature'&&l!=='plate';
              inkSel.parentElement.hidden=l!=='page'&&l!=='signature'&&l!=='signatory';
              outlineChk.parentElement.hidden=l!=='page'&&l!=='signature'&&l!=='signatory'&&l!=='title';
              toneSel.parentElement.hidden=l!=='signatory'&&l!=='title';
              shapeSel.parentElement.hidden=l!=='signatory';
              plateChk.parentElement.hidden=l!=='signatory';
              fillSel.parentElement.hidden=l!=='backdrop';
            };
            syncVisibility();
            const fill=(input,rows,value,missing)=>{input.replaceChildren();for(const [key,label] of rows){const option=node('option',input,label);option.value=String(key);}
              if(value!==undefined&&value!==null&&value!==''&&!rows.some(row=>String(row[0])===String(value))){const option=node('option',input,missing);option.value=String(value);}input.value=String(value??'');};
            const signingJSON=async path=>{const response=await fetch(path,{cache:'no-store'}),body=await response.json().catch(()=>({}));
              if(!response.ok||body.ok===false)throw Error(body.error||'the Signing service answered '+response.status);return body;};
            const scenes=async()=>{
              const ticket=++sceneTicket;show.disabled=!config.project;pageSel.disabled=!config.project;signerSel.disabled=!config.project;
              if(!config.project){
                fill(show,[['','Follow the live scene (Signing page)']],'','');
                fill(pageSel,[[config.layer==='celebration'?'any':'session',config.layer==='celebration'?'Any page that is completed':'The page being signed / selected in Library']],config.page,'Saved page');
                fill(signerSel,[['session','Whoever is signing']],config.signer,'Saved signer');
                return;
              }
              try{
                const body=await signingJSON('api/signing/state?project='+encodeURIComponent(config.project)+'&channel='+encodeURIComponent(config.channel));
                if(ticket!==sceneTicket||request!==serial||!show.isConnected)return;
                const st=body.state||{},list=Array.isArray(st.scenes)?st.scenes.filter(item=>item&&typeof item.id==='string'&&item.type!=='composed'):[],output=st.settings?.output;
                const pages=Array.isArray(st.content?.pages)?st.content.pages.filter(p=>p&&typeof p.id==='string'):[];
                const signers=(Array.isArray(st.order)?st.order:Object.keys(st.signers||{})).map((id,idx)=>{
                  const s=st.signers?.[id];if(!s)return null;
                  const nm=String(s.name||'').trim()||('Signatory '+(idx+1));
                  return [id,String(idx+1).padStart(2,'0')+' '+nm+(s.signature?' · Signed':'')];
                }).filter(Boolean);
                fill(show,[['','Follow the live scene (Signing page)'],...list.map((item,index)=>[item.id,String(item.name||'Scene '+(index+1))])],config.scene,'Saved scene · unavailable');
                const pageDefault=config.layer==='celebration'?['any','Any page that is completed']:['session','The page being signed / selected in Library'];
                fill(pageSel,[pageDefault,...pages.map((p,i)=>[p.id,'Page '+(i+1)+' · '+String(p.name||'Page '+(i+1))])],config.page,'Saved page · unavailable');
                fill(signerSel,[['session','Whoever is signing'],...signers],config.signer,'Saved signer · unavailable');
                signingNote.textContent=pages.length+(pages.length===1?' page':' pages')+' · '+signers.length+(signers.length===1?' signatory':' signatories')+' · '+list.length+(list.length===1?' scene':' scenes')+(output?.w&&output?.h?' · output '+output.w+' × '+output.h+' px':'')+'. Source name: '+name+'.';
              }catch(error){if(ticket===sceneTicket&&request===serial&&show.isConnected){fill(show,[['','Follow the live scene (Signing page)']],config.scene,'Saved scene');signingNote.textContent='Project details could not be listed: '+String(error.message||error).replace(/\.$/,'')+'.';}}
            };
            project.onchange=()=>{config.project=project.value;config.scene='';config.follow='live';const chosen=projects.find(item=>item.id===config.project);
              if(chosen&&/^Sign · /.test(name))name=uniqueName(studio,'Sign · '+String(chosen.title||chosen.id).slice(0,100));void scenes();};
            channel.onchange=()=>{config.channel=channel.value;void scenes();};
            layerSel.onchange=()=>{
              config.layer=layerSel.value;
              if(config.layer==='celebration'&&config.page==='session')config.page='any';
              else if(config.layer==='page'&&config.page==='any')config.page='session';
              if(config.layer==='page')config.background=bgSel.value='paper';
              else if(config.layer==='signature')config.background=bgSel.value='clear';
              syncVisibility();void scenes();
            };
            show.onchange=()=>{config.scene=show.value;config.follow=show.value?'scene':'live';};
            pageSel.onchange=()=>{config.page=pageSel.value;};
            signerSel.onchange=()=>{config.signer=signerSel.value;};
            bgSel.onchange=()=>{config.background=bgSel.value;};
            sigModeSel.onchange=()=>{config.signatures=sigModeSel.value;};
            holdSel.onchange=()=>{config.hold=Number(holdSel.value)||0;};
            inkSel.onchange=()=>{config.inkColor=inkSel.value;};
            outlineChk.onchange=()=>{config.outline=outlineChk.checked;};
            (async()=>{
              try{
                const body=await signingJSON('api/signing/projects');if(request!==serial||!project.isConnected)return;
                projects=(Array.isArray(body.projects)?body.projects:[]).filter(item=>item&&typeof item.id==='string');
                if(!config.project&&projects.length)config.project=projects[0].id;
                fill(project,[['','Choose a project…'],...projects.map(item=>[item.id,String(item.title||item.id)+(Number.isFinite(item.total)&&item.total>0?' · '+(item.signed||0)+' of '+item.total+' signed':'')])],config.project,'Saved project · unavailable');
                signingNote.textContent=projects.length?'Choose the project and what this source shows.':'No Sign projects yet. Create one in the Sign workspace, then reopen these properties.';
              }catch(error){if(request!==serial||!project.isConnected)return;fill(project,[['','Choose a project…']],config.project,'Saved project · '+config.project);
                signingNote.textContent='SHOWAVE Sign is not available here yet ('+String(error.message||error).replace(/\.$/,'')+'). You can still add this source; it shows a standby card until signing starts.';}
              void scenes();
            })();
            const workspaceHost=[window,window.parent,window.top].map(owner=>{try{return owner?.OpenLiveWorkspaceHost;}catch(_){return null;}}).find(item=>typeof item?.activate==='function');
            const workspace=button(props,'Open Sign workspace',()=>{const failed=error=>{signingNote.textContent='The Sign workspace could not open: '+(error?.message||String(error));};
              try{Promise.resolve(workspaceHost.activate('signing')).catch(failed);}catch(error){failed(error);}});
            workspace.disabled=!workspaceHost;if(!workspaceHost)workspace.title='Open the Sign workspace from the SHOWAVE workspace tabs.';
            node('p',props,'Design pages, signatories and scenes, and run the ceremony, in the Sign workspace. This source shows its programme at the project output resolution: the document, live handwriting, captions and celebration. In a Show Grid cue or Broadcast scene it reaches Map outputs, projectors, streams and recordings.');
          }else if(type==='application-audio'){
            field(props,'Suppress local playback','suppressLocalAudioPlayback','checkbox',false);
            node('p',props,'Prepare opens the sharing chooser. Select the application window or tab and enable Share audio. Only the captured audio track enters the Programme mixer.');
          }else if(type==='audio-output'){
            node('p',props,'Prepare opens the browser sharing chooser. Select Share audio. The shared picture is not added to your scene. Stop sharing to end capture. Audio enters Programme only on Cut/Fade.');
          }else if(type==='audio-input'){
            const audio=select(props,'Audio device','device',[['','Default audio input']]);
            const request=serial;Promise.resolve(devices()).then(items=>{if(request!==serial||!audio.isConnected)return;for(const d of items.filter(d=>d.kind==='audioinput')){const o=node('option',audio,d.label||'Audio input '+audio.options.length);o.value=d.deviceId;}
              if(config.device&&!items.some(d=>d.kind==='audioinput'&&d.deviceId===config.device)){const o=node('option',audio,'Saved audio device · unavailable');o.value=config.device;}
              audio.value=config.device||'';}).catch(()=>{});
            field(props,'Echo cancellation','echoCancellation','checkbox',false);field(props,'Noise suppression','noiseSuppression','checkbox',false);field(props,'Automatic gain','autoGainControl','checkbox',false);
            node('p',props,'Permission is requested when you prepare. Audio reaches Programme only after Cut/Fade; it is never played through local speakers here.');
          }else if(type==='present'){
            config.mode=['powerpoint','pdf'].includes(config.mode)?config.mode:
              /\.pdf$/i.test(String(config.file?.name||config.fileName||''))?'pdf':'powerpoint';
            const path=select(props,'Presentation input','mode',[['powerpoint','Imported PowerPoint'],['pdf','Imported PDF']]);
            path.onchange=()=>{flow.reset();config={mode:path.value};status='';render();};
            const input=field(props,config.mode==='pdf'?'PDF file':'PowerPoint file','fileInput','file');
            input.accept=config.mode==='pdf'?'application/pdf,.pdf':'.pptx,.pptm,.ppsx,.ppsm,application/vnd.openxmlformats-officedocument.presentationml.presentation';
            input.onchange=()=>{config.file=input.files[0];};
            if(config.file||config.fileName)node('p',props,(config.file?'Selected: ':'Reconnect file: ')+(config.file?.name||config.fileName));
            node('p',props,'OpenLive plays the original file in memory without an Office installation or saved document copy. Preview and Programme slide positions remain separate.');
            if(config.mode==='powerpoint')node('p',props,'Supported slide content is rendered by OpenLive. Unsupported PowerPoint features are reported by the player. For an external running slideshow, use Window Capture as a separate live source.');
          }else if(type==='video-slideshow'){
            videoSlideshowControls(props);
          }else if(type==='slideshow'){
            const input=field(props,'Image files','fileInput','file');input.accept='image/*';input.multiple=true;input.onchange=()=>{config.files=Array.from(input.files);};
            if(config.files)node('p',props,config.files.length+' images selected');
            else if(config.fileNames?.length)node('p',props,'Reconnect images: '+config.fileNames.join(', '));
            const duration=field(props,'Seconds per slide','seconds','number',5);duration.min='1';duration.max='3600';
            field(props,'Loop slide show','loop','checkbox',true);
            node('p',props,context.target==='clip'?'1–32 images in selection order. Images are kept on this device; save the Show to preserve this clip.':'1–32 images in selection order. Playback starts on preparation and continues when reused. Reconnect local files after reloading.');
          }else if(type==='camera'){
            const camera=select(props,'Camera','device',[['','Default camera']]);
            const request=serial;Promise.resolve(devices()).then(items=>{if(request!==serial||!camera.isConnected)return;for(const d of items.filter(d=>d.kind==='videoinput')){const o=node('option',camera,d.label||'Camera '+(camera.options.length));o.value=d.deviceId;}
              if(config.device&&!items.some(d=>d.kind==='videoinput'&&d.deviceId===config.device)){const o=node('option',camera,'Saved camera · unavailable');o.value=config.device;}
              camera.value=config.device||'';}).catch(()=>{});
            select(props,'Requested resolution','resolution',[['1920x1080','1920 × 1080'],['1280x720','1280 × 720'],['640x480','640 × 480']]);
            select(props,'Requested frame rate','fps',[[30,'30 fps'],[60,'60 fps'],[25,'25 fps'],[50,'50 fps']]);
            field(props,'Include microphone audio','audio','checkbox',false);
            node('p',props,'Actual device capabilities may differ. If permission is denied, change the browser permission and retry.');
          }else if(type==='game'){
            select(props,'Requested frame rate','fps',[[60,'60 fps'],[30,'30 fps'],[50,'50 fps'],[25,'25 fps']]);
            field(props,'Capture game audio','audio','checkbox',true);
            node('p',props,'Prepare opens the sharing chooser. Select your game window or full screen and enable Share audio if desired.');
          }else if(type==='scene'){
            const scenes=(studio.scenes?.()||[]).filter(sc=>sc&&sc.id!==owner?.id);
            select(props,'Target scene','sceneId',scenes.length?scenes.map(sc=>[sc.id,sc.name||sc.id]):[['','Current scene composition']]);
            node('p',props,scenes.length?'Renders the selected Studio scene as a live layer inside the current scene.':'Embeds a live nested Studio scene layer. Add more scenes in the Scenes panel to switch targets.');
          }else if(type==='screen'||type==='window'){
            field(props,'Request shared audio','audio','checkbox',true);node('p',props,'Choose the surface and audio in the browser prompt. A website cannot bypass that chooser.');
          }else if(type==='image'||type==='media'||type==='html'){
            const input=field(props,'Local file','fileInput','file');input.accept=type==='html'?'.html,.htm,.xhtml,text/html':type==='image'?'image/*':'video/*,audio/*,.mp4,.mov,.webm,.mkv,.mp3,.wav,.m4a,.ogg,.flac';
            // The file's state in colour (sign-signatory-sources-2026-11-22; the user: "add color red and green"): red while no
            // file is connected (none chosen yet, or one to reconnect after reloading), green once one is; the words say which.
            const fileRow=input.closest('label')||input.parentElement,fileState=node('p',props);fileState.className='bc-file-state';fileState.setAttribute('role','status');
            const paintFile=()=>{
              const ok=!!config.file,color=ok?'#2FB463':'#E5484D';
              fileState.dataset.state=ok?'connected':'missing';
              fileState.textContent=ok?'● Connected: '+config.file.name:config.fileName?'● Not connected: reconnect '+config.fileName:'● No file connected yet';
              fileState.style.color=color;fileState.style.fontWeight='600';
              if(fileRow){fileRow.dataset.fileState=fileState.dataset.state;fileRow.style.boxShadow='inset 3px 0 0 '+color;fileRow.style.paddingLeft='8px';}
            };
            input.onchange=()=>{config.file=input.files[0];paintFile();};
            paintFile();
            if(type==='media'){
              config.mode=config.mode??(config.loop===false?'hold':'loop');
              const playmode=select(props,'Media playmode','mode',[['loop','Loop'],['pingpong','Ping Pong'],['hold','Play Once and Hold'],['clear','Play Once and Eject']]);
              playmode.onchange=()=>{config.mode=playmode.value;config.loop=['loop','pingpong'].includes(config.mode);};
              select(props,'Playback direction','direction',[['forward','Forward'],['reverse','Reverse · video only, audio muted']]);
              const speed=field(props,'Playback speed','rate','number',1);speed.min='.25';speed.max='2';speed.step='.05';
              node('p',props,'Use Media controls for In/Out points and video loop transitions. Reverse playback seeks video frames and mutes audio.');
            }
            node('p',props,context.target==='clip'?'This local file is kept on this device. Save the Show to preserve its clip placement and settings.':'This is a session-local source, not an Assets-folder upload. Reconnect local files after reloading.');
          }else if(type==='live'){
            const inputs=liveInputs();select(props,'SHOWAVE output','input',inputs.map(i=>[i.id,i.label]));if(!inputs.length)node('p',props,'No SHOWAVE outputs connected. Open SHOWAVE Live, then retry.');
          }else if(type==='color')field(props,'Color','color','color','#164a8a');
          else if(type==='text'){
            const text=field(props,'Text','text','textarea','Your text');text.maxLength=1000;text.rows=3;field(props,'Text color','color','color','#ffffff');field(props,'Font size (px)','size','number',96);
            const searchLabel=node('label',props,'Find a font'),search=node('input',searchLabel);search.type='search';search.placeholder='Search font families';search.setAttribute('aria-label','Find a text font');
            const fonts=select(props,'Font family','fontFamily',[[config.fontFamily||'sans-serif',config.fontFamily||'Default · sans-serif']]);
            const note=node('p',props,'Default preserves the current text style. Online fonts load when you prepare Preview; device fonts use fonts installed on this computer.');
            const renderFonts=()=>{
              const selected=config.fontFamily||'sans-serif',provider=window.OpenLiveSourceAcquisition;
              if(typeof provider?.textFonts!=='function'){search.disabled=true;return;}
              const choices=provider.textFonts(search.value,selected);fonts.replaceChildren();
              for(const item of choices){const option=node('option',fonts,item.label+(item.source==='fontsource'?' · online':item.source==='bundled'?' · bundled':''));option.value=item.name;option.style.fontFamily=item.family;}
              fonts.value=selected;note.textContent=choices.length+' fonts shown. Search to find more. Online fonts load before Preview; device fonts depend on this computer.';
            };
            search.oninput=renderFonts;renderFonts();
          }else if(definition?.eventLook&&(type==='lower-third'||type==='event-slide')){
            eventLookFields(props,definition);
          }else if(type==='lower-third'||type==='ticker'){
            if(type==='lower-third'){
              const line1=field(props,'Name / headline','line1','text','Your name');line1.maxLength=160;
              const line2=field(props,'Title / subtitle','line2','text','Your title');line2.maxLength=200;
              if(!definition||definition.authoredExtension)field(props,'Accent color','accent','color','#38bdf8');
            }else{
              const text=field(props,'Ticker text','text','textarea','Your ticker text');text.maxLength=definition&&!definition.authoredExtension?500:1000;text.rows=3;
            }
            field(props,'Text color','color','color',definition?.defaultTextColor||'#ffffff');
            if(type!=='lower-third'||!definition||definition.authoredExtension)field(props,'Background color','background','color','#15325b');
            const native=definition&&!definition.authoredExtension,size=field(props,native?'Font size (template units)':'Font size (px)','size','number',definition?.defaultFontSize||64);size.min=native?'4':'12';size.max=native?'120':'180';size.step='0.01';
            if(native){
              const restore=button(props,'Restore template size',()=>{config.size=definition.defaultFontSize;size.value=String(config.size);});
              restore.title='Use the original template font size: '+definition.defaultFontSize;
              node('p',props,'Template size: '+definition.defaultFontSize+'. Reduce the size manually when needed. Long text never shrinks automatically.');
            }
            overflowControls(props);
          }else if(type==='countdown'){
            const duration=field(props,'Duration (seconds)','duration','number',300);duration.min='1';duration.max='3600';duration.step='1';
            field(props,'Text color','color','color','#ffffff');const size=field(props,'Font size (px)','size','number',150);size.min='36';size.max='200';
            const stored=config.background??'transparent',transparentLabel=node('label',props,'Transparent background'),transparent=node('input',transparentLabel);
            transparent.type='checkbox';transparent.checked=stored==='transparent';transparent.setAttribute('aria-label','Transparent background');
            config.background=transparent.checked?'#15325b':stored;const background=field(props,'Background color','background','color','#15325b');config.background=stored;background.disabled=transparent.checked;
            transparent.onchange=()=>{background.disabled=transparent.checked;config.background=transparent.checked?'transparent':background.value;};
            background.oninput=()=>{if(!transparent.checked)config.background=background.value;};
            node('p',props,'Starts paused. After adding, use this source’s Start, Pause and Reset controls.');
          }else if(type==='qr'||type==='product-card'){
            if(type==='product-card'){
              const title=field(props,'Product title','title','text','Product name');title.maxLength=160;
              const price=field(props,'Price','price','text','');price.maxLength=80;
              const description=field(props,'Description','description','textarea','');description.maxLength=600;description.rows=3;
              field(props,'Accent color','accent','color','#38bdf8');
            }else{const label=field(props,'Label','label','text','Scan to open');label.maxLength=120;}
            const url=field(props,'Link URL','url','text','https://example.com');url.inputMode='url';url.maxLength=1024;
            field(props,type==='qr'?(definition&&!definition.authoredExtension?'Lettering color':'QR color'):'Text color','foreground','color',type==='qr'?'#111827':'#ffffff');
            field(props,type==='qr'&&definition&&!definition.authoredExtension?'Frame color':'Background color','background','color',type==='qr'?'#ffffff':'#15325b');
            if(type==='qr')overflowControls(props);
            node('p',props,'Use an HTTP or HTTPS link. Check the prepared code with a phone before taking the scene live.');
          }
        }
      }
      const message=node('p',dialog,status);message.setAttribute('role','status');message.setAttribute('aria-live','polite');message.className='bc-source-status';
      if(busy&&['present','video-slideshow'].includes(type)){const progress=node('progress',dialog);progress.className='bc-source-progress';progress.max=100;progress.setAttribute('aria-label',type==='video-slideshow'?'Video playlist preparation progress':'Presentation preparation progress');}
      const foot=node('footer',dialog);
      if(step>0&&(!editing||ready)){const wasReady=!!ready;const back=button(foot,ready?'Change properties':'Back',()=>{flow.reset();ready=null;status='';if(!wasReady)step--;render();});back.disabled=busy;}
      button(foot,'Cancel',close);
      if(step===1&&mode!=='native'){const next=button(foot,mode==='new'?'Next · Properties':context.target==='clip'?'Add to clip':'Add to scene',()=>attempt(()=>{
        if(mode==='new'){validateName(studio,name);step=2;status='';render();}
        else return commit(()=>flow.commitExisting(chosen,visible));
      }));next.className='btn on primary';next.disabled=busy;}
      if(step===2){
        const primary=button(foot,ready?(context.target==='clip'?(editing?'Save to clip':'Add to clip'):(editing?'Save to Preview':'Add to scene')):busy?'Preparing…':'Prepare preview',async()=>{
          if(busy)return;
          if(ready)return commit(()=>flow.commitNew(name,visible));
          busy=true;status='Preparing source…';const request=++serial;
          // Acquire before rendering/awaiting: Display Capture must retain this user gesture.
          const report=value=>{
            if(request!==serial||!dialog.open)return;
            const percent=Number.isFinite(value.percent)?Math.round(value.percent):null;
            status=(value.message||'Preparing presentation')+(percent===null?'…':' · '+percent+'%');
            const message=dialog.querySelector('.bc-source-status');if(message)message.textContent=status;
            const progress=dialog.querySelector('.bc-source-progress');if(progress){if(percent===null)progress.removeAttribute('value');else progress.value=percent;}
          };
          const pending=flow.prepare(type,{...config,...(['present','video-slideshow'].includes(type)?{_onProgress:report}:{})},name);render();
          try{const result=await pending;if(request!==serial)return;ready=result;status='Ready to add.';}
          catch(error){if(request!==serial)return;status=error.name==='NotAllowedError'?'Permission refused or sharing cancelled. Nothing was added. You can retry.':error.message||String(error);}
          finally{if(request===serial){busy=false;render();}}
        });primary.classList.add('on','primary');primary.disabled=busy;
      }
      if(hadFocus||dialog.open)(step===0?firstChoice:dialog.querySelector('input:not([type=checkbox]), textarea, footer button:not(:disabled)')||dialog)?.focus();
    }
    function open({type:initial='',category:initialCategory='all',existing=false,forceNew=false,slotIndex,independent:asLayer=false,editIndex,opener:requestOpener=doc.activeElement,target:requestTarget=null,scene:requestScene,isCurrent:requestCurrent=()=>true,preset:requestPreset=''}={}){
      close();owner=getScene();independent=asLayer;
      if(!owner||requestScene&&requestScene!==owner||owner.layoutPending||!enabled(owner)&&!independent||!requestCurrent())return false;
      if(requestTarget&&(!requestTarget.append||requestTarget.isConnected===false))return false;opener=requestOpener;
      editing=editIndex!==undefined;editingSource=editing?studio.sources.get(owner.slots[editIndex]?.sourceId):null;
      if(editing&&!types.some(t=>t.id===editingSource?.sourceType&&!unavailable({...t,sourceType:t.id})))return false;
      flow=session({studio,scene:owner,isCurrent:()=>getScene()===owner&&requestCurrent(),acquire,slotIndex,independent,editIndex});flow.editIndex=editIndex;
      if(initial==='graphic-logo')initial='image';
      {const entry=signPresets.find(item=>item.id===initial);if(entry){initial='signing';if(!requestPreset)requestPreset=entry.signPreset;}}
      type=editing?editingSource.sourceType:types.some(t=>t.id===initial&&!unavailable({...t,sourceType:t.id}))?initial:'';
      step=editing?2:type?1:0;category=categories.some(row=>row[0]===initialCategory)?initialCategory:'all';query='';preferExisting=existing;mode=existing?'existing':'new';
      name=uniqueName(studio,editing?editingSource.label:types.find(t=>t.id===type)?.label||'Source');
      config=editing?{...(editingSource._sourceConfig||editingSource.config||{})}:{};chosen=[];visible=true;nativeChoices=[];
      status=editing&&editingSource.disconnected?(studio.sourceStatus(editingSource).why||'Reconnect this source and prepare its preview.') : '';
      ready=null;
      if(type==='signing'&&!editing&&!existing&&!forceNew&&context.target!=='clip'){quickSign(requestPreset||'signatories',{target:requestTarget});return true;}
      if(type&&!editing){const selected=chooseType(type,types.find(t=>t.id===type).label,{forceNew});if(!flow)return selected!==false;}
      else render();
      if(requestTarget){embeddedTarget=requestTarget;requestTarget.append(dialog);dialog.classList.toggle('bc-source-embedded',true);dialog.show();}
      else dialog.showModal();
      dialog.querySelector('input, textarea, .bc-source-types button:not([aria-disabled])')?.focus();
      onOpenChange?.(true,{scene:owner,embedded:!!embeddedTarget});return true;
    }
    return {open,close,isOpen:()=>!!dialog.open,isEmbedded:()=>!!dialog.open&&!!embeddedTarget,owner:()=>dialog.open?owner:null,destroy(){close();dialog.removeEventListener?.('keydown',embeddedEscape);dialog.remove();}};
  }
  function mountLauncher({studio,root,getScene,enabled:canEdit=()=>true,openPicker,openArtwork,onSelectTemplateSource,getSelection,document:doc=root.ownerDocument||document}){
    let owner=null,signature='',category='all',query='',reuse=false,generation=0,destroyed=false,message=null;
    root.classList.add('bc-source-launcher');
    const node=(tag,parent,text)=>{const item=doc.createElement(tag);if(text!==undefined)item.textContent=text;parent.append(item);return item;};
    const ready=scene=>!!scene&&!scene.layoutPending&&studio.scenes().includes(scene)&&!!canEdit();
    const stateSignature=scene=>JSON.stringify([scene?.id,scene?.layout,compositionSignature(scene),ready(scene),category,query,reuse,typeof openArtwork,typeof openPicker,!!window.OpenLiveSessionPolicy?.sessionOnly]);
    function tell(error){if(message)message.textContent=error?.message||String(error);}
    function refresh(){
      if(destroyed)return;
      const scene=getScene(),active=ready(scene),next=stateSignature(scene);
      if(scene===owner&&next===signature)return;
      if(scene!==owner){reuse=false;owner=scene;}
      signature=stateSignature(scene);
      const ticket=++generation,layout=scene?.layout,composition=compositionSignature(scene);
      const current=item=>!destroyed&&root.isConnected!==false&&ticket===generation&&getScene()===scene&&scene?.layout===layout&&compositionSignature(scene)===composition&&ready(scene)&&(!item||root.contains(item));
      const run=(item,action)=>{
        if(!current(item)){tell('The editing scene changed. Choose a source again.');return false;}
        try{const result=action();if(result?.then)return result.then(value=>{if(value===false&&current(item))tell('This source is unavailable for the current scene.');return value;},error=>{if(current(item))tell(error);});if(result===false&&current(item))tell('This source is unavailable for the current scene.');return result;}
        catch(error){if(current(item))tell(error);return false;}
      };
      root.replaceChildren();
      renderCatalog({doc,parent:root,category,query,artwork:typeof openArtwork==='function',active,
        isCurrent:()=>current(),onError:tell,onFilter:state=>{category=state.category;query=state.query;signature=stateSignature(scene);},
        onChoose:(entry,item)=>run(item,()=>{
          if(entry.artworkView)return openArtwork(entry.artworkView,{scene,opener:item});
          const target=typeof onSelectTemplateSource==='function'?preferredNative(nativeCandidates(studio,scene,entry.sourceType),scene,getSelection):null;
          return target?onSelectTemplateSource(target,{scene,opener:item}):openPicker?.({type:entry.signPreset?entry.id:entry.sourceType,existing:reuse,scene,opener:item,preset:entry.signPreset});
        })});
      const reuseButton=node('button',root,'Reuse existing source');reuseButton.type='button';reuseButton.className='btn';
      reuseButton.onclick=()=>run(reuseButton,()=>{reuse=!reuse;refresh();root.querySelector('[data-source-reuse]')?.focus({preventScroll:true});});
      reuseButton.setAttribute('data-source-reuse','');reuseButton.setAttribute('aria-pressed',String(reuse));reuseButton.classList.toggle('on',reuse);reuseButton.disabled=!active;window.OpenLiveSourceIcons?.prepend(reuseButton,'plus');
      message=node('p',root,active?'':'Choose an editable Preview scene to add sources.');message.className='bc-source-status';message.setAttribute('role','status');message.setAttribute('aria-live','polite');
    }
    refresh();
    // SHOWAVE Sign's pencil key in the Sources tool column (sign-signatory-sources-2026-11-22) asks for "Sign · live
    // autograph" on the editing scene through this event: the same step as that entry in this list.
    const quick=event=>{
      const d=event.detail;if(destroyed||!d||d.type!=='signing'||d.result!==undefined)return;
      const scene=getScene();
      if(!ready(scene)){d.result=false;d.why='Choose an editable Preview scene to add sources.';return;}
      try{d.result=typeof openPicker==='function'?openPicker({type:'signing',existing:false,scene,opener:d.opener}):false;if(d.result===false)d.why='Sign · live autograph is not available for this scene.';}
      catch(error){d.result=false;d.why=error?.message||String(error);}
    };
    doc.addEventListener('showave:quick-source',quick);
    return {refresh,destroy(){destroyed=true;generation++;doc.removeEventListener('showave:quick-source',quick);root.replaceChildren();}};
  }
  return Object.freeze({types,catalog,categories,matchesCategory,availability:unavailable,nativeCandidates,enabled,uniqueName,validateName,session,mount,mountLauncher});
})();
