/* Shared Add Source workflow adapted to real Show Grid clip slots. */
window.OpenLiveShowSources=(()=>{
 'use strict';
 const NAME='SHOWAVE Source',MIME='application/x-showave-source',records=new Map(),runtimes=new Map();
 let picker=null,owner=null,serial=0,controls=null,lastSweep=0;
 const host=()=>window.OpenLiveShowSourceHost,engine=()=>window.ArenaEngine;
 const store=()=>window.OpenLiveShowSourceStore;
 const sourceId=k=>k?.source?.name===NAME?String(engine().val(k.source.params?.[0])||''):'';
 const is=k=>!!sourceId(k),note=text=>host()?.message(text);
 const dimensions=s=>({w:s?.el?.videoWidth||s?.el?.naturalWidth||s?.el?.width||0,h:s?.el?.videoHeight||s?.el?.naturalHeight||s?.el?.height||0});
 const status=s=>store().sourceStatus(s);
 function catalog(){return (window.OpenLiveSourcePicker?.catalog||[]).filter(row=>!row.artworkView).map(row=>{
  const reason=row.unavailable||(row.id==='html'?'Put an HTML file in a clip slot: drop it on the slot or use Add Files. The desktop app plays it as a live Clip.':row.id==='browser'?'Use Window Capture to show a website.':row.id==='live'?'Use the existing Video Router generator to route Show or Layer output.':
   ['lower-third','ticker','qr'].includes(row.sourceType)&&typeof window.OpenLiveTemplateSources?.creativeDefinitions==='function'&&!window.OpenLiveTemplateSources.creativeDefinitions(row.sourceType).length
    ?'No bundled sample designs are included for this source type. Use Text or import your own artwork.':'');
  return {...row,type:row.sourceType,available:!reason,reason};
 });}
 function sourceClock(){
  let active=true,elapsed=0,anchor=performance.now(),disposed=false;const timers=new Map();
  const now=()=>elapsed+(active&&!disposed?performance.now()-anchor:0);
  const setActive=value=>{value=!!value;if(value===active||disposed)return;elapsed=now();anchor=performance.now();active=value;};
  const clock={now,setInterval(fn,ms){const period=Math.max(1,+ms||1);let due=now()+period;const id=setInterval(()=>{if(!active||disposed||now()<due)return;due=now()+period;fn();},Math.min(period,40));timers.set(id,true);return id;},clearInterval(id){clearInterval(id);timers.delete(id);}};
  return {clock,now,setActive,dispose(){elapsed=now();disposed=true;for(const id of timers.keys())clearInterval(id);timers.clear();}};
 }
 async function acquire(type,config,signal){
  if(['browser','html','live','application-audio','game','scene'].includes(type))throw Error(catalog().find(row=>row.id===type)?.reason||'This source is unavailable.');
  const timeline=sourceClock();
  try{const runtime=await window.OpenLiveSourceAcquisition.create({clock:timeline.clock,now:timeline.now})(type,config,signal),dispose=runtime.dispose;
   runtime._showaveClock=timeline;runtime.dispose=()=>{timeline.dispose();dispose?.call(runtime);};return runtime;
  }catch(error){timeline.dispose();throw error;}
 }
 function paused(runtime){runtime?._showaveClock?.setActive(false);try{runtime?.creativeControls?.pause?.();runtime?.transport?.pause?.();runtime?.el?.pause?.();}catch(_){} }
 function release(entry){entry.abort?.abort();entry.runtime?.dispose?.();entry.audioStream?.getTracks?.().forEach(track=>track.stop());}
 function current(k,id){return host()?.contains(k)&&sourceId(k)===id;}
 function attach(k,id,runtime){
  const before=runtimes.get(k);if(before)release(before);
  const entry={id,runtime,playing:false,error:'',audioStream:null};runtimes.set(k,entry);paused(runtime);return entry;
 }
 function ensure(k){
  const id=sourceId(k);if(!id)return null;
  let entry=runtimes.get(k);if(entry?.id===id)return entry;
  if(entry)release(entry);
  entry={id,runtime:null,error:'',playing:false,abort:new AbortController()};runtimes.set(k,entry);
  store().get(id).then(async record=>{
   if(runtimes.get(k)!==entry||!current(k,id))return;
   if(!record)throw Error('This source is saved on another device or its local files are missing. Use Edit source to reconnect it.');
   entry.record=record;
   if(['camera','ndi','screen','window','audio-input','audio-output'].includes(record.type))throw Error('Reconnect this capture with Edit source. Sharing permissions require your click.');
   const runtime=await acquire(record.type,record.config,entry.abort.signal);
   if(runtimes.get(k)!==entry||!current(k,id)){runtime.dispose?.();return;}
   entry.runtime=runtime;paused(runtime);host().refresh();refreshToolbar();
  }).catch(error=>{if(runtimes.get(k)===entry&&!entry.abort.signal.aborted){entry.error=error.message;host()?.refresh();}});
  return entry;
 }
 function draw(ctx,k,w,h,position){
  const entry=ensure(k),runtime=entry?.runtime;if(!runtime)return false;
  try{
   runtime.renderFrame?.(runtime._showaveClock?.now()??performance.now());
   if(!status(runtime).ok||runtime.audioOnly)return false;
   const {w:sw,h:sh}=dimensions(runtime),scale=Math.min(w/sw,h/sh);
   ctx.drawImage(runtime.el,(w-sw*scale)/2,(h-sh*scale)/2,sw*scale,sh*scale);return true;
  }catch(error){entry.error=error.message;return false;}
 }
 function health(k){const entry=ensure(k);return entry?.error?{ok:false,state:'error',why:entry.error}:entry?.runtime?status(entry.runtime):{ok:false,state:'loading',why:'Preparing saved source…'};}
 function audio(k){
  const entry=ensure(k),runtime=entry?.runtime;if(!runtime)return null;
  let stream=runtime.stream;
  if(!stream?.getAudioTracks?.().length){
   if(!entry.audioStream&&runtime.el?.captureStream&&'videoWidth' in runtime.el){try{entry.audioStream=runtime.el.captureStream();}catch(error){entry.error='Audio capture failed: '+error.message;}}
   stream=entry.audioStream;
  }
  const tracks=(stream?.getAudioTracks?.()||[]).filter(track=>track.readyState==='live');
  if(!tracks.length){entry.audioWrapper=null;entry.audioTracks=[];return null;}
  // A playlist keeps its public stream while replacing its decoded clip tracks.
  // WebAudio MediaStreamSource binds to a track at creation, so give the main
  // mixer a new stream identity only when the actual audio track set changes.
  if(!entry.audioWrapper||tracks.length!==entry.audioTracks?.length||tracks.some((track,index)=>entry.audioTracks[index]!==track)){
   entry.audioTracks=tracks;entry.audioWrapper=new MediaStream(tracks);
  }
  return entry.audioWrapper;
 }
 function sync(k,position,options){
  const entry=ensure(k),runtime=entry?.runtime;if(!runtime)return;
  const speed=Number(options.speed??1),requested=options.direction!=='Paused'&&options.direction!=='Stopped'&&speed>0;
  let running=requested;entry.scrubbing=false;
  // Individual Media obeys the Show transport; a playlist owns its item clock.
  if(runtime.sourceType==='media'&&runtime.el&&runtime.transport){
   const transport=runtime.transport,EN=engine(),duration=Number(runtime.el.duration),details=transport.details?.();
   try{
    if(duration>0){const start=Math.min(EN.val(k.transport.inpoint),EN.val(k.transport.outpoint))*duration,end=Math.max(EN.val(k.transport.inpoint),EN.val(k.transport.outpoint))*duration,bounds=transport.bounds();
     if(end-start>=.01&&(Math.abs(bounds.start-start)>.005||Math.abs(bounds.end-end)>.005))transport.trim(start,end);
     const desired=Math.max(start,Math.min(end,Number(position)||0));
     // This is already an absolute source time (engine position × full duration).
     // Adding trimIn here would seek twice into a trimmed clip.
     if(!runtime.el.seeking&&Math.abs(runtime.el.currentTime-desired)>(requested&&speed>=.25&&speed<=2?.35:.02))transport.seek(desired);
    }
    if(requested){const direction=options.direction==='Backwards'?'reverse':'forward';if(details?.direction!==direction)transport.direction(direction);}
    const mode=({'Loop':'loop','Bounce':'pingpong','Play Once & Hold':'hold','Play Once & Clear':'clear'})[EN.val(k.transport.playmode)];
    if(mode&&details?.mode!==mode)transport.mode(mode);
    // Browser-native playback supports 0.25–2× here. Outside that range the
    // engine continues the picture by seeking, with audio explicitly gated.
    entry.scrubbing=requested&&(speed<.25||speed>2);if(entry.scrubbing)running=false;
    else if(requested&&Math.abs((details?.rate??1)-speed)>.001)transport.speed(speed);
   }catch(error){entry.error=error.message;running=false;}
  }
  if(running!==entry.playing){entry.playing=running;
   if(running){runtime._showaveClock?.setActive(true);try{runtime.creativeControls?.start?.();const play=runtime.transport?.play?runtime.transport.play():runtime.el?.play?.();Promise.resolve(play).then(()=>{if(runtimes.get(k)===entry&&entry.playing)entry.error='';},error=>{if(runtimes.get(k)===entry&&entry.playing){entry.playing=false;entry.error=error.message;paused(runtime);}});}catch(error){entry.playing=false;entry.error=error.message;paused(runtime);}}
   else paused(runtime);
  }
 }
 function audioGain(k){const entry=runtimes.get(k);if(!entry?.runtime||entry.scrubbing||!entry.playing)return 0;try{const gain=entry.runtime.transport?.audioGain?.()??entry.runtime.audioGain?.()??1;return Number.isFinite(gain)?Math.max(0,Math.min(2,gain)):0;}catch(_){return 0;}}
 function resetCountdown(k){const entry=runtimes.get(k);if(!current(k,entry?.id)||!entry?.runtime?.creativeControls?.reset)return false;entry.runtime.creativeControls.reset();if(entry.playing)entry.runtime.creativeControls.start();host()?.refresh();return true;}
 function sweep(){
  if(performance.now()-lastSweep<200)return;lastSweep=performance.now();
  for(const [k,entry] of runtimes){if(!current(k,entry.id)){release(entry);runtimes.delete(k);continue;}
   if(!host().playing(k)&&entry.playing){entry.playing=false;paused(entry.runtime);}}
 }
 function sourceRecord(spec){const id=spec._showaveSavedId;if(!id)throw Error('Save source files before placing the source.');const record={...spec,id};records.set(id,record);return record;}
 function place(ids,{visible=true}={}){
  if(!valid())throw Error('The selected clip changed. Open Add Source again.');
  if(ids.length!==1)throw Error('Choose one source for this clip slot. Add other sources to separate clips or layers.');
  const record=records.get(ids[0]);if(!record)throw Error('Choose an available source.');
  const k=owner.clip,EN=engine(),specs=[{n:'Source ID',kind:'string',d:record.id}],source={name:NAME,specs,params:EN.makeParams(k.home+'/source',specs)};
  const size=dimensions(record),audioOnly=record.audioOnly===true;
  EN.transaction('Add '+record.label,()=>{
   EN.replaceClipSource(k,source,{name:record.label,duration:record.sourceType==='media'?record.el?.duration||8:86400,
    info:{...(k.info||{}),codec:record.sourceType,fps:30,keyed:true,hasAudio:record.sourceType==='media'||record.sourceType==='video-slideshow'||!!record.stream?.getAudioTracks?.().length,hasVideo:!audioOnly},
    tracks:{audio:{present:record.sourceType==='media'||record.sourceType==='video-slideshow'||!!record.stream?.getAudioTracks?.().length},video:{present:!audioOnly}},label:'Add source'});
   if(size.w&&size.h){EN.setParam(k.video.width,size.w);EN.setParam(k.video.height,size.h);}
   if(record.sourceType==='media'&&record.transport){const bounds=record.transport.bounds(),details=record.transport.details();
    if(bounds.duration>0){EN.setParam(k.transport.inpoint,bounds.start/bounds.duration);EN.setParam(k.transport.outpoint,bounds.end/bounds.duration);}
    EN.setParam(k.transport.speed,details.rate||1);EN.setParam(k.transport.direction,details.direction==='reverse'?'Backwards':'Forwards');
    EN.setParam(k.transport.playmode,({loop:'Loop',pingpong:'Bounce',hold:'Play Once & Hold',clear:'Play Once & Clear'})[details.mode]||'Loop');
   }
   if(!visible)EN.setParam(k.bypassed,true);
  });
  // Every placement has an independent decoder, including Add existing.
  if(!record._placed){attach(k,record.id,record);record._placed=true;}else ensure(k);
  host().select(k);host().refresh();note(record.label+' added. Click its clip thumbnail to play. Save the Show to keep its placement.');
 }
 function valid(){return !!owner&&(!owner.isCurrent||owner.isCurrent())&&host()?.contains(owner.clip)&&owner.clip.source===owner.source&&owner.clip.media===owner.media&&owner.clip.live===owner.live;}
 function getScene(){return valid()?owner:null;}
 function mountPicker(){
  if(picker)return;
  const studio={sources:records,scenes:()=>valid()?[owner]:[],sourceStatus:status,addSource:sourceRecord,addMediaSource:sourceRecord,
   insertSceneSources:(_scene,ids,options)=>place(ids,options),discardUnplacedSource:id=>records.delete(id),
   replaceSceneSource:(_scene,_index,spec)=>{const result=sourceRecord(spec);place([result.id]);return result;}};
  picker=window.OpenLiveSourcePicker.mount({studio,getScene,context:{target:'clip'},
   acquire:async(type,config,signal)=>{
    const runtime=await acquire(type,config,signal);
    try{const id=await store().save(type,{...config,...(runtime.sourceType==='video-slideshow'?runtime.config:{})});
     if(signal.aborted)throw Error('Source preparation cancelled.');runtime._showaveSavedId=id;return runtime;
    }catch(error){runtime.dispose?.();throw error;}
   },devices:()=>navigator.mediaDevices?.enumerateDevices?.()||Promise.resolve([]),
   requestDeviceAccess:kind=>navigator.mediaDevices.getUserMedia({video:kind==='video',audio:kind!=='video'}),
   onCommitted:()=>{for(const [k,entry] of runtimes)if(!host().playing(k))paused(entry.runtime);host().refresh();},onOpenChange:open=>{if(open)decoratePicker();}});
 }
 function decoratePicker(){
  const dialog=[...document.querySelectorAll('.bc-source-dialog')].find(node=>node.open);if(!dialog)return;
  dialog.classList.add('showave-show-source-dialog');
  // Capability reasons remain visible in the common catalog.
  for(const row of catalog()){if(row.available)continue;const button=dialog.querySelector('[data-source-type="'+row.id+'"]');if(button){button.setAttribute('aria-disabled','true');button.title=row.reason;}}
 }
 async function open(options={}){
  if(options.generator){const k=options.targetClip||host()?.target();if(!k)return note('Select a clip slot first.');return host().generator(k,options.generator);}
  const ticket=++serial,k=options.targetClip||host()?.target();if(!k)return note('Select a clip slot first.');
  if(!host().contains(k))return false;
  if(options.isCurrent&&!options.isCurrent())return false;
  try{
   engine().assertLayerDomain(k.layer,'media','Adding a source');
   mountPicker();picker.close();controls?.close?.();
   owner={id:k.home,name:host().label(k),clip:k,source:k.source,media:k.media,live:k.live,isCurrent:options.isCurrent,sourceWorkflow:'obs',layout:'free',slots:[]};
   let edit=false;
   if(is(k)&&!options.replace){
    const id=sourceId(k),saved=await store().get(id);if(ticket!==serial||!valid())return false;
    if(saved){const entry=ensure(k),record=entry?.runtime||{disconnected:true};records.set(id,{...record,id,label:String(engine().val(k.name)||'Source'),sourceType:saved.type,config:saved.config,_sourceConfig:saved.config,_showaveSavedId:id});owner.slots=[{sourceId:id}];edit=true;}
   }
   return picker.open({type:options.type||'',...(edit?{editIndex:0}:{}),forceNew:!!options.type});
  }catch(error){note(error.message);return false;}
 }
 function dropOnLayer(event,layer){
  const type=event.dataTransfer?.getData(MIME);if(!type)return false;
  event.preventDefault();event.stopPropagation();
  try{
   const EN=engine(),row=catalog().find(entry=>entry.id===type);
   if(!row||!row.available)throw Error(row?.reason||'This source is unavailable.');
   if(!layer||!EN.layers().includes(layer))throw Error('The target layer is unavailable.');
   EN.assertLayerDomain(layer,'media','Adding a source');
   if(!host()?.emptyClipInLayer)throw Error('Select an empty clip slot in this layer to add a source.');
   const bank=EN.deck(),clip=host().emptyClipInLayer(layer);
   if(!clip)throw Error('This layer has no empty clip slots in the current Bank. Add a cue or choose another layer.');
   const ownClip=()=>EN.clipSlot?EN.clipSlot(layer.index,clip.column):EN.clip(layer.index,clip.column);
   const isCurrent=()=>EN.deck()===bank&&EN.layers().includes(layer)&&host().contains(clip)&&
    clip.layer===layer.index&&ownClip()===clip&&EN.clip(layer.index,clip.column)===clip&&!clip.filled;
   if(!isCurrent())throw Error('Choose an empty clip slot in this layer. Existing clips will be kept.');
   open({type,targetClip:clip,replace:true,isCurrent});
  }catch(error){note(error.message);}
  return true;
 }
 function refreshToolbar(){
  const toolbar=document.getElementById('showave-show-source-actions');if(!toolbar)return;
  const selected=host()?.target(),ready=selected&&host().contains(selected);
  toolbar.querySelector('[data-show-source-edit]').disabled=!ready||!is(selected);
  toolbar.querySelector('[data-show-source-add]').disabled=!ready;
  const reset=toolbar.querySelector('[data-show-source-reset]');if(reset)reset.hidden=!ready||!runtimes.get(selected)?.runtime?.creativeControls?.reset;
 }
 function install(){
  const bar=document.createElement('div');bar.id='showave-show-source-actions';bar.setAttribute('role','group');bar.setAttribute('aria-label','Show Grid sources');
  for(const [name,edit] of [['Add Source',false],['Edit source',true]]){const button=document.createElement('button');button.type='button';button.textContent=name;button.dataset[edit?'showSourceEdit':'showSourceAdd']='';button.onclick=()=>open({replace:!edit});window.OpenLiveSourceIcons?.prepend(button,edit?'edit':'plus');bar.append(button);}
  const reset=document.createElement('button');reset.type='button';reset.textContent='Reset timer';reset.dataset.showSourceReset='';reset.hidden=true;reset.onclick=()=>resetCountdown(host()?.target());bar.append(reset);
  const browser=document.getElementById('brTabs');browser?.parentElement.insertBefore(bar,browser.nextSibling);
  refreshToolbar();engine().subscribe(()=>{refreshToolbar();});
  // The shared catalog uses the native browser's existing drag/drop vocabulary.
  const shelf=document.createElement('div');shelf.id='showave-show-source-shelf';shelf.hidden=true;
  shelf.setAttribute('aria-label','Drag sources onto clip slots or layers');bar.after(shelf);
  const browse=document.createElement('button');browse.type='button';browse.textContent='Browse sources';browse.setAttribute('aria-expanded','false');browse.onclick=()=>{shelf.hidden=!shelf.hidden;browse.setAttribute('aria-expanded',String(!shelf.hidden));};bar.append(browse);
  for(const row of catalog()){const button=document.createElement('button');button.type='button';button.textContent=row.label;button.title=row.reason||row.help;button.draggable=row.available;button.setAttribute('aria-disabled',String(!row.available));window.OpenLiveSourceIcons?.prepend(button,row.icon);button.onclick=()=>row.available?open({type:row.id,replace:true}):note(row.reason);button.ondragstart=event=>{event.dataTransfer.setData(MIME,row.id);event.dataTransfer.effectAllowed='copy';};shelf.append(button);}
  window.addEventListener('pagehide',()=>{picker?.close();for(const entry of runtimes.values())release(entry);runtimes.clear();});
 }
 return Object.freeze({NAME,MIME,catalog,open,replaceClip:(targetClip,options={})=>open({...options,targetClip,replace:true}),is,draw,health,audio,audioGain,sync,sweep,install,sourceId,refreshToolbar,resetCountdown,dropOnLayer,
  drop(event,k){const type=event.dataTransfer?.getData(MIME);if(!type)return false;event.preventDefault();event.stopPropagation();open({type,targetClip:k,replace:true});return true;}});
})();
