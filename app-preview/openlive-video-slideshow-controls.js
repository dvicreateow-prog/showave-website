/* Playlist controls own UI leases only; Studio owns both playback buses. */
window.OpenLiveVideoSlideshowControls=(()=>{
 'use strict';
 function mount(host,{source,getProgramme=()=>null,initialBus='preview',onBusChange=()=>{},guard=()=>true,enabled=()=>true,save=()=>true,onError=()=>{},document:doc=document}){
  let bus=initialBus,disposed=false,busy=false,lease=null,leaseOwner=null,runtime=null,unsubscribe=null,listSignature='',editId=null,editFields=null,localError='',focusRequest=null;
  const make=(tag,parent,text,cls)=>{const node=doc.createElement(tag);if(text!==undefined)node.textContent=text;if(cls)node.className=cls;parent.append(node);return node;};
  const button=(parent,text,fn)=>{const node=make('button',parent,text,'btn');node.type='button';node.addEventListener('click',()=>act(fn));return node;};
  const current=()=>!disposed&&guard()&&enabled()&&runtime&&(bus==='programme'?getProgramme():source)===runtime;
  async function act(fn){if(busy||!current())return;busy=true;localError='';refresh();try{await fn();}catch(error){localError=error.message||String(error);onError(error);}finally{busy=false;refresh();if(focusRequest){const next=focusRequest;focusRequest=null;focusRow(next.id,next.action);}}}
  const command=(name,value)=>{if(!current())throw Error('The selected playlist changed.');return lease?lease.command(name,value):runtime.transport[name](value);};
  const items=()=>runtime?.config?.items||runtime?.config?.fileNames?.map((fileName,index)=>({id:'legacy-'+index,fileName}))||[];
  const edit=(method,...args)=>{if(!current()||bus!=='preview')throw Error('Edit this playlist in Preview, then Cut/Fade to Programme.');if(typeof runtime.transport[method]!=='function')throw Error('Reconnect this playlist to edit its saved videos.');return runtime.transport[method](...args);};
  const format=seconds=>{const n=Math.floor(Math.max(0,Number(seconds)||0));return Math.floor(n/60)+':'+String(n%60).padStart(2,'0');};
  host.setAttribute('aria-label','Video Slide Show player');
  const header=make('div',host,undefined,'bc-playlist-heading mon-head');make('strong',header,source.label||'Video Slide Show');
  const tabs=make('div',header,undefined,'bc-playlist-buses');tabs.setAttribute('role','group');tabs.setAttribute('aria-label','Playlist playback bus');
  const chooseBus=next=>{closeSettings();bus=next;localError='';onBusChange(next);bind();};
  const preview=button(tabs,'Preview',()=>chooseBus('preview')),programme=button(tabs,'Programme',()=>chooseBus('programme'));
  preview.setAttribute('aria-label','Control Preview playlist');programme.setAttribute('aria-label','Control Programme playlist');
  const now=make('div',host,undefined,'bc-playlist-now'),position=make('strong',now),status=make('span',now);
  const name=make('div',host,undefined,'bc-playlist-name'),seek=make('input',host,undefined,'bc-playlist-seek');seek.type='range';seek.min='0';seek.step='.05';seek.setAttribute('aria-label','Current video position');
  seek.addEventListener('input',()=>{const desired=Number(seek.value);return act(()=>command('seek',desired));});
  const controls=make('div',host,undefined,'bc-playlist-actions');controls.setAttribute('role','group');controls.setAttribute('aria-label','Playlist playback controls');
  const previous=button(controls,'Previous',()=>command('previous')),play=button(controls,'Play',()=>command(runtime.transport.details().playing?'pause':'play')),
   stop=button(controls,'Stop',()=>command('stop')),next=button(controls,'Next',()=>command('next'));
  const restart=button(controls,'Restart list',()=>runtime.transport.restart());
  const time=make('output',controls);time.setAttribute('aria-live','off');
  const loopLabel=make('label',host,undefined,'bc-playlist-loop'),loop=make('input',loopLabel);loop.type='checkbox';make('span',loopLabel,'Loop entire playlist');
  loop.addEventListener('change',()=>{const desired=loop.checked;return act(async()=>{const target=runtime,before=target.config.loop;await command('loop',desired);if(bus==='preview'&&typeof target.transport.setPersistence!=='function'){
   try{if(await save()===false)throw Error('The loop setting could not be saved.');Object.assign(target._sourceConfig||{},target.config);}catch(error){await target.transport.loop(before);throw error;}
  }});});
  const note=make('p',host,undefined,'bc-playlist-note'),warning=make('p',host,undefined,'bc-playlist-warning');warning.setAttribute('role','status');
  const queue=make('section',host,undefined,'bc-playlist-queue'),queueHead=make('div',queue,undefined,'bc-playlist-heading');make('strong',queueHead,'Playlist order');
  const upload=make('input',queue);upload.type='file';upload.multiple=true;upload.accept='video/*,.mp4,.mov,.webm,.mkv,.m4v,.avi,.ogv,.mpeg,.mpg';upload.hidden=true;
  const add=button(queueHead,'Add videos',()=>upload.click());add.setAttribute('aria-label','Add videos to saved playlist');
  upload.addEventListener('change',()=>{const files=Array.from(upload.files);upload.value='';if(files.length)act(()=>edit('appendFiles',files));});
  const list=make('ol',queue);list.setAttribute('aria-label','Editable video playlist');
  const settings=make('section',host,undefined,'bc-playlist-item-settings');settings.hidden=true;
  function focusRow(id,action='settings'){if(busy){focusRequest={id,action};return;}const row=[...list.querySelectorAll('[data-item-id]')].find(row=>row.dataset.itemId===id),target=row?.querySelector('[data-item-action="'+action+'"]:not(:disabled)')||row?.querySelector('button:not(:disabled)');target?.focus();}
  function closeSettings(){const id=editId;editId=null;editFields=null;settings.replaceChildren();settings.hidden=true;focusRow(id);}
  function openSettings(id){
   if(bus!=='preview')return;const item=items().find(item=>item.id===id);if(!item)return;
   editId=id;settings.replaceChildren();settings.hidden=false;make('h4',settings,'Settings · '+item.fileName);
   const fields=make('div',settings,undefined,'bc-playlist-item-fields');editFields={};
   const field=(key,label,type,value,min,max,step)=>{const wrap=make('label',fields);make('span',wrap,label);const input=make('input',wrap);input.type=type;input.setAttribute('aria-label',label);input.dataset.itemField=key;if(type==='checkbox')input.checked=!!value;else input.value=value??'';if(min!==undefined)input.min=min;if(max!==undefined)input.max=max;if(step!==undefined)input.step=step;editFields[key]=input;return input;};
   field('trimIn','In point (seconds)','number',item.trimIn??0,0,undefined,.01);
   const out=field('trimOut','Out point (seconds)','number',item.trimOut??'',0,undefined,.01);out.placeholder='End of video';
   field('rate','Playback speed','number',item.rate??1,.25,2,.05);field('volume','Volume (%)','number',(item.volume??1)*100,0,200,1);field('muted','Mute this video','checkbox',item.muted);
   const label=make('label',fields);make('span',label,'Transition to next video');const transition=make('select',label);transition.setAttribute('aria-label','Transition to next video');editFields.transition=transition;
   for(const value of ['cut','fade']){const option=make('option',transition,value==='cut'?'Cut':'Fade');option.value=value;}transition.value=item.transition||'cut';
   const duration=field('transitionMs','Transition duration (ms)','number',item.transitionMs??300,0,2000,10);transition.addEventListener('change',()=>{duration.disabled=transition.value!=='fade';});duration.disabled=transition.value!=='fade';
   make('p',settings,'Leave Out blank to play to the end. Changes are saved with this playlist.','bc-playlist-note');
   const actions=make('div',settings,undefined,'bc-playlist-actions');
   button(actions,'Save video settings',async()=>{
    const fields=editFields;if(!fields)return;
    for(const [key,input] of Object.entries(fields))if(input.type==='number'&&!(key==='trimOut'&&input.value==='')){
     const value=Number(input.value);if(input.value===''||!Number.isFinite(value)||(input.min!==''&&value<Number(input.min))||(input.max!==''&&value>Number(input.max)))throw Error('Check the video settings: '+input.getAttribute('aria-label')+'.');
    }
    const patch={trimIn:Number(fields.trimIn.value),trimOut:fields.trimOut.value===''?null:Number(fields.trimOut.value),rate:Number(fields.rate.value),volume:Number(fields.volume.value)/100,muted:fields.muted.checked,transition:fields.transition.value,transitionMs:Number(fields.transitionMs.value)};
    if(patch.trimOut!==null&&patch.trimOut<=patch.trimIn)throw Error('Out point must be later than In point.');
    await edit('updateItem',id,patch);closeSettings();
   });button(actions,'Cancel settings',closeSettings);editFields.trimIn.focus();
  }
  function paintList(rows,detail,blocked){
   const signature=JSON.stringify(rows.map(item=>[item.id,item.fileName,item.assetId,item.missing]));
   if(signature!==listSignature){
    const focused=list.contains(doc.activeElement)?{id:doc.activeElement.closest('[data-item-id]')?.dataset.itemId,action:doc.activeElement.dataset.itemAction}:null;
    listSignature=signature;list.replaceChildren();
    rows.forEach((item,index)=>{
     const row=make('li',list);row.dataset.itemId=item.id;
     const playItem=button(row,item.fileName||'Video '+(index+1),()=>runtime.transport.goto(item.id??index));playItem.classList.add('bc-playlist-item-play');playItem.dataset.itemAction='play';playItem.title=item.fileName;playItem.setAttribute('aria-label','Play video '+(index+1)+': '+item.fileName);
     const actions=make('div',row,undefined,'bc-playlist-item-actions');
     for(const [action,label] of [['up','↑'],['down','↓'],['settings','Settings'],['remove','Remove']]){
      const control=button(actions,label,async()=>{
       if(action==='settings'){openSettings(item.id);return;}
       if(action==='remove'){await edit('remove',item.id);if(editId===item.id)closeSettings();}
       else await edit('move',item.id,index+(action==='up'?-1:1));
       refresh();focusRow(action==='remove'?(items()[Math.min(index,items().length-1)]?.id):item.id,action==='remove'?'play':action);
      });control.dataset.itemAction=action;control.setAttribute('aria-label',({up:'Move up',down:'Move down',settings:'Settings for',remove:'Remove'}[action])+' video '+(index+1)+': '+item.fileName);
     }
     if(item.missing)make('p',row,'Saved video is missing. Remove it and add the file again.','bc-playlist-warning');
    });
    if(focused)focusRow(focused.id,focused.action);
   }
   [...list.children].forEach((row,index)=>{
    const item=rows[index],activeId=detail.itemId||detail.currentItemId,active=activeId?item.id===activeId:index===detail.index;row.classList.toggle('is-current',active);if(active)row.setAttribute('aria-current','true');else row.removeAttribute('aria-current');
    row.querySelector('[data-item-action=play]').disabled=blocked||typeof runtime?.transport?.goto!=='function';
    for(const control of row.querySelectorAll('.bc-playlist-item-actions button'))control.disabled=blocked||bus!=='preview'||(control.dataset.itemAction==='up'&&index===0)||(control.dataset.itemAction==='down'&&index===rows.length-1);
   });
   if(editId&&!rows.some(item=>item.id===editId))closeSettings();
   for(const input of settings.querySelectorAll('input,select,button'))input.disabled=blocked||bus!=='preview'||input===editFields?.transitionMs&&editFields.transition.value!=='fade';
  }
  function bind(){
   unsubscribe?.();unsubscribe=null;lease?.release(leaseOwner);lease=null;leaseOwner=null;listSignature='';
   if(bus==='programme'&&!getProgramme()){bus='preview';onBusChange(bus);}
   runtime=bus==='programme'?getProgramme():source;
   if(runtime&&window.OpenLiveBroadcastPlayer?.create){leaseOwner={};lease=window.OpenLiveBroadcastPlayer.create(runtime,{owner:leaseOwner,guard:current});}
   unsubscribe=runtime?.transport?.subscribe?.(()=>Promise.resolve().then(refresh));
  }
  function refresh(){
   if(disposed)return;
   if(runtime!==(bus==='programme'?getProgramme():source)||bus==='programme'&&!getProgramme())bind();
   const detail=runtime?.transport?.details?.()||{},bounds=runtime?.transport?.bounds?.()||{},valid=current(),blocked=busy||!valid,rows=items();
   preview.disabled=blocked;programme.disabled=blocked||!getProgramme();
   preview.setAttribute('aria-pressed',String(bus==='preview'));programme.setAttribute('aria-pressed',String(bus==='programme'));
   host.classList.toggle('is-programme',bus==='programme');
   position.textContent=rows.length?'Video '+(Math.max(0,Number(detail.index)||0)+1)+' of '+rows.length:'No videos';
   status.textContent=runtime?.transport?.state?.()||'Unavailable';name.textContent=detail.fileName||runtime?.config?.fileNames?.[detail.index]||'';name.title=name.textContent;
   play.textContent=detail.playing?'Pause':'Play';play.setAttribute('aria-label',play.textContent+' playlist');
   for(const node of [previous,play,stop,next,restart,loop])node.disabled=blocked;
   for(const node of [play,stop,restart])node.disabled=node.disabled||!rows.length;
   previous.disabled=previous.disabled||rows.length<2;next.disabled=next.disabled||rows.length<2;
   add.disabled=blocked||bus!=='preview'||rows.length>=100||typeof runtime?.transport?.appendFiles!=='function';
   seek.disabled=blocked||!(bounds.duration>0)||runtime?.el?.readyState<2;seek.max=String(bounds.duration||0);if(doc.activeElement!==seek)seek.value=String(runtime?.el?.currentTime||0);
   time.textContent=format(runtime?.el?.currentTime)+' / '+format(bounds.duration);loop.checked=runtime?.config?.loop!==false;
   note.textContent=bus==='programme'?'Controls affect live Programme. Edit the saved list in Preview; Programme keeps its current version until the next Cut/Fade.':'Videos and settings are saved on this device. Preview edits keep the current Programme playlist unchanged.';
   warning.textContent=localError||detail.error||detail.warning||'';warning.hidden=!warning.textContent;paintList(rows,detail,blocked);
   lease?.refresh();
  }
  bind();refresh();
  return {refresh,destroy(){if(disposed)return;disposed=true;unsubscribe?.();lease?.release(leaseOwner);lease=null;host.replaceChildren();}};
 }
 return Object.freeze({mount});
})();
