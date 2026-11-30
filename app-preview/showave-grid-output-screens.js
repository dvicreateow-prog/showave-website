/* SHOWAVE Grid Tool: Displays (2026-11-17).
   Screens grouped as one Display, each screen a Slice of it, matching Resolume's Advanced Output (manual/screens.htm: "Each screen
   represents an output going out of Resolume"; manual/input-selection.htm: "Each screen can have one or more slices" and
   "you can move slices between screens. Simply drag and drop them to the desired screen").
     Display  = one signal leaving the computer: one output to one LED processor, with its own resolution (the user's word, 2026-11-17: "the grouped slices or screens should be called Display"; in Mapper it is one Mapper Screen).
     Screen   = one LED screen; grouped in a Display it is one Slice, its rectangle inside that signal.
     Cabinets = the panels that make up that screen.
   The groups live in the layout (screenLayout.outputScreens); ShowaveGridLayout.outputScreens(record) derives every Display
   and what it needs. This file draws the Display rows in Screens & Cabinets and the Display frames on the Pixel map and
   Stage canvases, and carries the grouping actions with Undo and Redo. It reads and commits through the functions the Grid
   Tool hands to attach(). A layout with no groups keeps its canvas exactly as it was. */
(function(global){
'use strict';
const doc=global.document;
// Standard video formats an LED processor takes on one input (not equipment data: the names of the signal formats).
const SIZES=[[1280,720,'HD 720p'],[1920,1080,'Full HD'],[1920,1200,'WUXGA'],[2560,1440,'QHD'],[3840,2160,'4K UHD'],[4096,2160,'4K DCI']];
const EDGE=32768,AREA=67108864; // Mapper's limit for one Screen
let bridge=null,queued=false,stale=true,stateFor=null,last=null,lastModel=null,dragIds=null,sendObserver=null;
const picks=new Set(),folded=new Set(),customSize=new Set(),undo=[],redo=[];
const $=selector=>doc.querySelector(selector);
const api=()=>global.ShowaveGridLayout;
const esc=value=>String(value==null?'':value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const num=value=>Math.round(Number(value)||0).toLocaleString('en-US');
const plural=(n,word)=>n+' '+word+(n===1?'':'s');
const percent=share=>share<0.01?'under 1%':Math.round(share*100)+'%';
const newId=()=>'out-'+(global.crypto?.randomUUID?.()||Date.now().toString(36)+'-'+Math.random().toString(36).slice(2));
const box4=text=>{const b=String(text||'').split(' ').map(Number);return b.length===4&&b.every(Number.isFinite)?b:null;};

/* ---- reading ---------------------------------------------------------------------------------------------------------- */
function read(){
  const L=api();if(!bridge||!L?.outputScreens)return null;
  const record=bridge.readRecord();if(!record?.screenLayout)return null;
  if(!String(record.name||'').trim())record.name=bridge.layoutName();
  const screens=L.outputScreens(record),groups=L.outputGroups(record.screenLayout.outputScreens,record.screenLayout.cards),byCard=new Map();
  for(const screen of screens)for(const slice of screen.slices)byCard.set(slice.card.id,{screen,slice});
  return{record,screens,groups,byCard};
}
function safeRead(){try{return read();}catch(error){return null;}}
function cardName(state,cardId){return state.byCard.get(cardId)?.slice.card.name||'Screen';}
function nameList(state,ids){const names=ids.map(cardId=>cardName(state,cardId));return names.length<=3?names.join(', '):names.slice(0,2).join(', ')+' and '+(names.length-2)+' more';}
function screenWords(screen,state){ // "Display 1", the name the user gave it, or "Display 2 · <layout>" for a Display that is not a group
  if(screen.kind==='group')return screen.label;
  const extra=screen.kind==='own'?screen.cards[0].name:String(state.record.name||'');
  return screen.label+(extra?' · '+extra:'');
}
function capacity(screen){ // the plain capacity line of a Display: {text,bad}
  const need=num(screen.need.widthPx)+' × '+num(screen.need.heightPx)+' px',count=plural(screen.active,'Slice');
  if(!screen.active)return{text:'No screen of this Display is shown, so nothing goes out on it.',bad:false};
  if(screen.tooLarge)return{text:'Too large for one Display: its Slices span '+need+'. One Display carries up to '+num(EDGE)+' px a side and '+num(AREA)+' px in all. Move screens to another Display.',bad:true};
  if(screen.kind==='own')return{text:'Needs '+need+': this screen fills its own Display.',bad:false};
  if(screen.kind==='layout'){ // screens in no group keep their place in the pixel map, so this Display still starts at its 0,0
    const x=Math.min(...screen.slices.filter(slice=>slice.on).map(slice=>slice.box.x)),y=Math.min(...screen.slices.filter(slice=>slice.on).map(slice=>slice.box.y));
    return{text:'Needs '+need+' for '+count+'. Mapper sizes this Display to fit, as before.'+(x>0||y>0?' It starts at 0,0 of the Pixel map, so the '+(x>0?num(x)+' px left of':num(y)+' px above')+' its first screen are part of it. Group these screens to start their Display at the first screen.':''),bad:false};}
  if(!screen.capacity)return{text:'Needs '+need+' for '+count+' ('+num(screen.pixels)+' px). Choose the output resolution to check that they fit.',bad:false};
  const out=num(screen.widthPx)+' × '+num(screen.heightPx)+' px';
  if(screen.fits)return{text:'Fits: '+count+' need '+need+' of '+out+', '+percent(screen.pixels/screen.capacity)+' of its pixels.',bad:false};
  if(screen.pixelsFit)return{text:'Does not fit as arranged: the Slices span '+need+' and this output is '+out+'. Their '+num(screen.pixels)+' px would fit in its '+num(screen.capacity)+' px: move the screens closer together on the Pixel map, or choose a larger output.',bad:true};
  return{text:'Does not fit: '+count+' are '+num(screen.pixels)+' px and this output carries '+num(screen.capacity)+' px ('+out+'). Move a screen to another Display or choose a larger output.',bad:true};
}

/* ---- status, Undo and Redo -------------------------------------------------------------------------------------------- */
function say(text,bad){for(const node of [$('#gridOutStatus'),$('#gridOutAddStatus')]){if(!node)continue;node.textContent=text||'';node.classList.toggle('gout-bad',!!bad&&!!text);}}
function commit(nextGroups,message,history){ // one change of the groups; message is text or a function of the new state
  const state=safeRead(),L=api();if(!state||!L){say('The screen layout is still loading. Try again in a moment.',true);return false;}
  const before=state.groups,after=L.outputGroups(nextGroups,state.record.screenLayout.cards);
  if(JSON.stringify(before)===JSON.stringify(after)){say('Nothing to change.');return false;}
  const ok=bridge.commit(record=>{const clean=L.outputGroups(after,record.screenLayout.cards);if(clean.length)record.screenLayout.outputScreens=clean;else delete record.screenLayout.outputScreens;return record;},'grid-output-screens');
  if(!ok){say('That change was not made. The note under the canvas says why.',true);return false;}
  const now=safeRead(),text=typeof message==='function'?message(now||state):String(message||'');
  if(history!==false){undo.push({groups:before,label:text});if(undo.length>60)undo.shift();redo.length=0;}
  stale=true;say(text);schedule();return true;
}
function undoLast(){
  const entry=undo.pop(),state=safeRead();if(!entry||!state){if(entry)undo.push(entry);say('Nothing to undo here.');toolbar();return;}
  const now=state.groups;
  if(commit(entry.groups,'Undone: '+entry.label,false))redo.push({groups:now,label:entry.label});
  toolbar();
}
function redoLast(){
  const entry=redo.pop(),state=safeRead();if(!entry||!state){if(entry)redo.push(entry);say('Nothing to redo here.');toolbar();return;}
  const now=state.groups;
  if(commit(entry.groups,'Redone: '+entry.label,false))undo.push({groups:now,label:entry.label});
  toolbar();
}

/* ---- the grouping actions --------------------------------------------------------------------------------------------- */
function without(groups,ids){const drop=new Set(ids);return groups.map(group=>({...group,cards:group.cards.filter(cardId=>!drop.has(cardId))})).filter(group=>group.cards.length);}
function emptied(state,next){ // the Displays a change leaves without a Slice (they are removed, and the message says so)
  const kept=new Set(next.map(group=>group.id));return state.screens.filter(screen=>screen.kind==='group'&&!kept.has(screen.id)).map(screen=>screen.label);
}
function pickedIds(state){return state.record.screenLayout.cards.map(card=>card.id).filter(cardId=>picks.has(cardId));}
function groupPicked(){
  const state=safeRead();if(!state)return;const ids=pickedIds(state);
  if(!ids.length){say('Tick the screens that go out together first, then press Group as one Display.',true);return;}
  const home=state.byCard.get(ids[0]).screen;
  if(home.kind==='group'&&home.cards.length===ids.length&&ids.every(cardId=>state.byCard.get(cardId).screen===home)){say((ids.length===1?'This screen is':'These screens are')+' already '+home.label+'.');return;}
  const group={id:newId(),cards:ids},rest=without(state.groups,ids),gone=emptied(state,rest);
  const done=commit([...rest,group],now=>{const screen=now.screens.find(item=>item.kind==='group'&&item.id===group.id),n=screen?screen.number:'';
    return nameList(state,ids)+' grouped as '+(screen?screen.label:'one Display')+': one output, '+plural(ids.length,'Slice')+' ('+n+'.1'+(ids.length>1?' to '+n+'.'+ids.length:'')+').'+(gone.length?' '+gone.join(', ')+' had no Slice left and '+(gone.length===1?'was':'were')+' removed.':'');});
  if(done){picks.clear();paintPicks();syncPickBoxes();toolbar();}
}
function ungroup(groupIds){
  const state=safeRead();if(!state)return;const drop=new Set(groupIds),gone=state.screens.filter(screen=>screen.kind==='group'&&drop.has(screen.id));
  if(!gone.length){say('Tick a screen of a grouped Display first, or press Ungroup on the Display’s own row.',true);return;}
  const walls=gone.reduce((sum,screen)=>sum+screen.cards.length,0);
  commit(state.groups.filter(group=>!drop.has(group.id)),gone.map(screen=>screen.label).join(', ')+' ungrouped: '+plural(walls,'screen')+(walls===1?' is':' are')+' no longer grouped.');
}
function ungroupPicked(){
  const state=safeRead();if(!state)return;
  ungroup([...new Set(pickedIds(state).map(cardId=>state.byCard.get(cardId).screen).filter(screen=>screen.kind==='group').map(screen=>screen.id))]);
}
function move(ids,target){ // screens to another Display: 'group:<id>', 'own:<cardId>' (joins that screen), 'new' or 'layout'
  const state=safeRead();if(!state)return;ids=ids.filter(cardId=>state.byCard.has(cardId));if(!ids.length||!target)return;
  const order=state.record.screenLayout.cards.map(card=>card.id),sorted=list=>list.slice().sort((a,b)=>order.indexOf(a)-order.indexOf(b));
  if(ids.every(cardId=>state.byCard.get(cardId).screen.key===target)){stale=true;schedule();return;}
  let next=without(state.groups,ids),joined='';
  if(target==='new')next.push({id:joined=newId(),cards:sorted(ids)});
  else if(target.startsWith('own:')){const other=target.slice(4);next=without(next,[other]);next.push({id:joined=newId(),cards:sorted([other,...ids.filter(cardId=>cardId!==other)])});}
  else if(target.startsWith('group:')){const group=next.find(item=>item.id===target.slice(6));
    if(!group){say('That Display has no other Slice, so there is nothing to join. Choose another Display.',true);stale=true;schedule();return;}
    group.cards=sorted([...group.cards,...ids]);joined=group.id;}
  else if(target!=='layout'){stale=true;schedule();return;}
  const gone=emptied(state,next),tail=gone.length?' '+gone.join(', ')+' had no Slice left and '+(gone.length===1?'was':'were')+' removed.':'';
  // A screen whose send role is Own Screen goes back to the layout's own Display through that same setting.
  const owned=target==='layout'?ids.filter(cardId=>state.record.sendSetup?.screens?.[cardId]?.mapper==='screen'):[];
  const words=now=>{const first=now.byCard.get(ids[0]),screen=first?.screen;
    if(!screen)return 'Moved.'+tail;
    return (ids.length===1?cardName(state,ids[0])+' is now Slice '+first.slice.label+' of '+screenWords(screen,now):plural(ids.length,'screen')+' moved to '+screenWords(screen,now))+'.'+tail;};
  const changed=JSON.stringify(api().outputGroups(next,state.record.screenLayout.cards))!==JSON.stringify(state.groups);
  if(changed&&!commit(next,words)){stale=true;schedule();return;}
  if(owned.length){let done=0;for(const cardId of owned)if(bridge.setRole?.(cardId,'slice'))done++;
    stale=true;schedule();
    if(done){const now=safeRead();say(now?words(now)+' Its Own Screen setting in the Send list is now Slice.':'Moved.');}
    else if(!changed)say('This screen is an Own Screen in the Send list. Change it to Slice there.',true);}
  else if(!changed){stale=true;schedule();}
}
/* ---- Add display, and adding the ticked screens to a Display (2026-11-17). The user, pointing at Add screen: "we might add
   something like add display", then "lets say i have selected my screens how do we add them to display". So the actions sit
   right under the list, where the ticks are: Add display (a new Display with one new screen, or a new Display from the ticked
   screens), Add to (the ticked screens join any Display) and + Screen on a Display's own row. */
function addDisplay(){
  const state=safeRead();if(!state){say('The screen layout is still loading. Try again in a moment.',true);return;}
  if(pickedIds(state).length){groupPicked();return;}
  if(typeof bridge.addScreen!=='function'){say('Add a screen, tick it, then choose A new Display in Add to.',true);return;}
  const cardId=bridge.addScreen(),now=safeRead();
  if(!cardId||!now?.byCard.has(cardId)){stale=true;schedule();say('No screen was added, so no Display was made. The note above the list says why.',true);return;}
  const group={id:newId(),cards:[cardId]};
  commit([...now.groups,group],after=>{const screen=after.screens.find(item=>item.kind==='group'&&item.id===group.id),label=screen?screen.label:'A new Display';
    return label+' added with '+cardName(after,cardId)+' as its first screen (Slice '+(screen?screen.number+'.1':'1')+'). To add more screens to it, press + Screen on its row, or tick screens and choose '+label+' in Add to.';});
  toolbar();
}
function addPickedTo(target){
  const state=safeRead();if(!state||!target)return;const ids=pickedIds(state);
  if(!ids.length){say('Tick the screens to add first, then choose their Display.',true);return;}
  const before=JSON.stringify(state.groups);move(ids,target);
  const now=safeRead();if(now&&JSON.stringify(now.groups)!==before){picks.clear();paintPicks();syncPickBoxes();}
  toolbar();
}
function addScreenTo(key){ // + Screen on a Display row: a new screen straight into that Display
  if(typeof bridge.addScreen!=='function')return;
  const cardId=bridge.addScreen(),now=safeRead();
  if(!cardId||!now?.byCard.has(cardId)){stale=true;schedule();say('No screen was added. The note above the list says why.',true);return;}
  const where=info=>info?screenWords(info.screen,now)+' as Slice '+info.slice.label:'the layout’s own Display';
  if(key==='layout'){stale=true;schedule();say(cardName(now,cardId)+' added to '+where(now.byCard.get(cardId))+'.');return;}
  const group=now.groups.find(item=>'group:'+item.id===key);
  if(!group){stale=true;schedule();say('That Display was removed, so '+cardName(now,cardId)+' went to '+where(now.byCard.get(cardId))+'.',true);return;}
  commit(now.groups.map(item=>item===group?{...item,cards:[...item.cards,cardId]}:item),after=>{const info=after.byCard.get(cardId);return cardName(after,cardId)+' added to '+(info?screenWords(info.screen,after)+' as Slice '+info.slice.label:'that Display')+'.';});
}
function clearPicks(){picks.clear();paintPicks();syncPickBoxes();toolbar();say('');}
function addBar(state,ids){ // the labels and the Add to list follow the ticks and the Displays
  const add=$('#gridOutAddDisplay'),to=$('#gridOutAddTo'),clear=$('#gridOutClearTicks'),n=ids.length;
  if(add){const span=add.querySelector('span')||add;span.textContent=n?'New Display from '+n:'Add display';
    add.title=n?'Make a new Display from the '+plural(n,'ticked screen')+': one output, each screen a Slice (Ctrl+G).':'Add a new Display with one new screen in it. Tick screens first to make a Display from them instead.';}
  if(clear)clear.disabled=!n;
  if(!to)return;
  let html='<option value="">'+esc(n?'Add '+n+' to…':'Add to…')+'</option>';
  if(state&&n){for(const screen of state.screens)html+='<option value="'+esc(screen.key)+'">'+esc(screenWords(screen,state)+(screen.kind==='layout'?' (not grouped)':''))+'</option>';
    if(!state.screens.some(screen=>screen.kind==='layout'))html+='<option value="layout">Not grouped (the layout’s own Display)</option>';
    html+='<option value="new">A new Display</option>';}
  if(to.dataset.goutHtml!==html){to.innerHTML=html;to.dataset.goutHtml=html;}
  to.value='';to.disabled=!(state&&n);
  to.title=n?'Choose the Display the '+plural(n,'ticked screen')+' join. Each becomes a Slice of it.':'Tick screens in the list (or Shift+click them on the canvas), then choose their Display here.';
}
function setGroup(groupId,patch,message){
  const state=safeRead();if(!state)return false;
  return commit(state.groups.map(group=>group.id===groupId?{...group,...patch}:group),message);
}

/* ---- Screens & Cabinets: Display rows, Slice numbers, ticks ------------------------------------------------------------ */
function sizeHtml(screen){
  const sized=!!screen.capacity,preset=sized&&SIZES.find(([w,h])=>w===screen.widthPx&&h===screen.heightPx),custom=customSize.has(screen.id)||(sized&&!preset),value=custom?'custom':preset?preset[0]+'x'+preset[1]:'';
  const options='<option value=""'+(value===''?' selected':'')+'>As needed ('+num(screen.need.widthPx)+' × '+num(screen.need.heightPx)+' px)</option>'
    +SIZES.map(([w,h,name])=>'<option value="'+w+'x'+h+'"'+(value===w+'x'+h?' selected':'')+'>'+num(w)+' × '+num(h)+' · '+name+'</option>').join('')
    +'<option value="custom"'+(custom?' selected':'')+'>Custom size…</option>';
  const w=sized?screen.widthPx:screen.need.widthPx||'',h=sized?screen.heightPx:screen.need.heightPx||'';
  return '<div class="gout-size"><label>Output resolution <select data-gout-size="'+esc(screen.id)+'" aria-label="Output resolution of Display '+screen.number+'">'+options+'</select></label>'
    +'<span class="gout-custom"'+(custom?'':' hidden')+'><input type="number" min="1" max="'+EDGE+'" step="1" data-gout-w="'+esc(screen.id)+'" value="'+esc(w)+'" aria-label="Output width of Display '+screen.number+' in pixels"> × <input type="number" min="1" max="'+EDGE+'" step="1" data-gout-h="'+esc(screen.id)+'" value="'+esc(h)+'" aria-label="Output height of Display '+screen.number+' in pixels"> px</span></div>';
}
function headHtml(screen,state){
  const label=screen.label,usual='Display '+screen.number,open=!folded.has(screen.key),cap=capacity(screen),group=screen.kind==='group',only=state.screens.length===1;
  const fixed=screen.kind==='own'?screen.cards[0].name:String(state.record.name||'');
  const why=group?'One signal to one LED processor. Each screen under it is a Slice inside that signal.'
    :screen.kind==='own'?'A Display of its own: this screen alone on one output (Own Screen in the Send list).'
    :only?'The layout’s own Display: all screens go out together on one output, each a Slice. To send some screens on another output, tick them and press Group as one Display.'
    :'The layout’s own Display: the screens that are not grouped go out here together. Group them to name their Display.';
  return '<div class="gout-top"><button type="button" class="gout-fold" data-gout-act="fold" aria-expanded="'+open+'" aria-label="'+(open?'Fold ':'Unfold ')+esc(label)+'" title="'+(open?'Fold: hide the Slices of this Display in the list. The output does not change.':'Unfold: show the Slices of this Display')+'"><span aria-hidden="true">▾</span></button>'
    +'<span class="gout-dot" aria-hidden="true"></span><span class="gout-no" title="Its Slices are numbered '+screen.number+'.1, '+screen.number+'.2 and so on">'+screen.number+'</span>'
    +(group?'<input class="gout-name" type="text" maxlength="120" data-gout-name="'+esc(screen.id)+'" data-gout-usual="'+esc(usual)+'" value="'+esc(label)+'" aria-label="Name of '+esc(usual)+'" title="Type the name you prefer. Clear it to call it '+esc(usual)+' again.">':'<strong class="gout-title">'+esc(usual)+'</strong><span class="gout-fixed" title="'+esc(fixed)+'">'+esc(fixed)+'</span>')
    +'<span class="gout-count">'+plural(screen.cards.length,'Slice')+'</span>'
    +(group||screen.kind==='layout'?'<button type="button" class="gout-act" data-gout-act="add" data-gout-key="'+esc(screen.key)+'" title="Add a new screen to '+esc(label)+'" aria-label="Add a screen to '+esc(screenWords(screen,state))+'">+ Screen</button>':'')
    +(group?'<button type="button" class="gout-act" data-gout-act="ungroup" data-gout-id="'+esc(screen.id)+'" title="Ungroup '+esc(label)+': its screens are no longer grouped">Ungroup</button>':'')
    +'</div>'+(group?sizeHtml(screen):'')
    +'<p class="gout-cap'+(cap.bad?' gout-bad':'')+'">'+esc(cap.text)+'</p><p class="gout-why-screen">'+esc(why)+'</p>';
}
function rowWhy(screen,slice,state){
  const where=screenWords(screen,state);
  if(!slice.on)return 'Hidden, so it is not sent. It keeps its place as Slice '+slice.label+' of '+where+'.';
  if(screen.kind==='own')return 'Slice '+slice.label+' of '+where+': this screen alone on its own output.';
  const at='X '+num(slice.box.x-screen.origin.x)+', Y '+num(slice.box.y-screen.origin.y)+' px';
  if(screen.kind==='group')return 'Slice '+slice.label+' of '+where+': this screen is one rectangle inside that Display’s signal, at '+at+' of its raster.';
  return 'Slice '+slice.label+' of '+where+', the layout’s own Display: it goes out with the other screens that are not grouped, at '+at+'.';
}
function moveOptions(screen,state){
  let html='';
  for(const other of state.screens)html+='<option value="'+esc(other.key)+'"'+(other===screen?' selected':'')+'>'+esc(screenWords(other,state))+'</option>';
  if(!state.screens.some(other=>other.kind==='layout'))html+='<option value="layout">Not grouped (the layout’s own Display)</option>';
  if(!(screen.kind!=='layout'&&screen.cards.length===1))html+='<option value="new">A new Display of its own</option>';
  return html;
}
function colourOf(screen){const first=screen.slices.find(slice=>slice.on)||screen.slices[0];return first&&lastModel?.colours?.get(first.card.id)||'';}
function decorateList(list,state){
  for(const node of list.querySelectorAll('.gout-screen,.gout-mark,.gout-pick,.gout-num,.gout-why'))node.remove();
  const rows=new Map();
  for(const child of list.children){child.style.order='';
    if(!child.matches('[data-mixed-zone-row]'))continue;
    child.classList.remove('gout-folded','gout-drop');delete child.dataset.goutScreen;child.querySelector(':scope > summary')?.removeAttribute('draggable');rows.set(child.dataset.zoneId,child);}
  const mark=doc.createElement('i');mark.className='gout-mark';mark.hidden=true;
  if(!state||!rows.size){list.append(mark);return;}
  let order=0;
  for(const screen of state.screens){
    const members=screen.slices.filter(slice=>rows.has(slice.card.id));if(!members.length)continue;
    const head=doc.createElement('div'),colour=colourOf(screen);
    head.className='gout-screen gout-kind-'+screen.kind;head.dataset.goutScreen=screen.key;head.dataset.goutNumber=String(screen.number);head.dataset.goutLabel=screen.label;head.setAttribute('role','group');head.setAttribute('aria-label',screenWords(screen,state)+', '+plural(screen.cards.length,'Slice'));
    if(colour)head.style.setProperty('--gout-colour',colour);
    head.style.order=String(++order);head.innerHTML=headHtml(screen,state);
    list.insertBefore(head,rows.get(members[0].card.id));
    for(const slice of members){
      const row=rows.get(slice.card.id),summary=row.querySelector(':scope > summary'),cardId=slice.card.id;rows.delete(cardId);
      row.style.order=String(++order);row.dataset.goutScreen=screen.key;row.classList.toggle('gout-folded',folded.has(screen.key));
      if(!summary)continue;
      summary.draggable=true;
      const pick=doc.createElement('input');pick.type='checkbox';pick.className='gout-pick';pick.dataset.goutPick=cardId;pick.checked=picks.has(cardId);
      pick.title='Tick screens, then press Group as one Display (Ctrl+G)';pick.setAttribute('aria-label','Tick '+slice.card.name+' for grouping');
      const badge=doc.createElement('span');badge.className='gout-num';badge.textContent=slice.label;badge.title='Slice '+slice.label+' of '+screenWords(screen,state);
      summary.prepend(pick,badge);
      const why=doc.createElement('div');why.className='gout-why';
      why.innerHTML='<p>'+esc(rowWhy(screen,slice,state))+'</p><label>Goes out on <select data-gout-move="'+esc(cardId)+'" aria-label="Display that '+esc(slice.card.name)+' goes out on">'+moveOptions(screen,state)+'</select></label>';
      summary.after(why);
    }
  }
  for(const row of rows.values())row.style.order=String(++order);
  for(const child of list.children)if(!child.style.order)child.style.order=String(order+1000); // notices stay under the list
  mark.style.order=String(order+2000);list.append(mark);
}
function syncPickBoxes(){for(const box of doc.querySelectorAll('#mixedZoneEditor .gout-pick'))box.checked=picks.has(box.dataset.goutPick);}
function toolbar(){
  const group=$('#gridOutGroup'),un=$('#gridOutUngroup'),back=$('#gridOutUndo'),again=$('#gridOutRedo');if(!group)return;
  const state=last;if(state)for(const cardId of [...picks])if(!state.byCard.has(cardId))picks.delete(cardId);
  const ids=state?[...picks]:[];
  group.disabled=!ids.length;group.textContent=ids.length?'Group '+plural(ids.length,'screen')+' as one Display':'Group as one Display';
  if(un)un.disabled=!ids.some(cardId=>state.byCard.get(cardId)?.screen.kind==='group');
  if(back){back.disabled=!undo.length;back.title=undo.length?'Undo (Ctrl+Z): '+undo.at(-1).label:'Undo the last grouping change (Ctrl+Z)';}
  addBar(state,ids);
  if(again){again.disabled=!redo.length;again.title=redo.length?'Redo (Ctrl+Y): '+redo.at(-1).label:'Redo the grouping change (Ctrl+Y)';}
}

/* ---- canvas: Display frames and ticked screens --------------------------------------------------------------------------- */
function cardsOfWall(g){ // the wall cards a canvas box stands for (Stage: every section of a wall)
  const key=g.dataset.k||'';if(g.dataset.view!=='stage')return last?.byCard.has(key)?[key]:[];
  return (lastModel?.walls.find(wall=>wall.k===key)?.cards||[]).map(card=>card.id);
}
function paintPicks(){
  for(const g of doc.querySelectorAll('#gridScreensCanvas svg.gs-svg > g.gs-mv')){const ids=cardsOfWall(g);g.classList.toggle('gout-picked',ids.length>0&&ids.every(cardId=>picks.has(cardId)));}
}
function decorateCanvas(svg,state){
  for(const node of svg.querySelectorAll(':scope > .gout-frames'))node.remove();
  svg.dataset.gout='1';paintPicks();
  if(!state||!state.groups.length||!lastModel)return; // a layout with no groups keeps its canvas as it was
  const view=svg.dataset.view==='stage'?'stage':'map',base=box4(svg.dataset.base);if(!base)return;
  const unit=Math.max(base[2],base[3])/270,pad=unit*3,band=unit*6,boxes=new Map();
  if(view==='map')for(const card of lastModel.on)boxes.set(card.id,{x:card.output.xPx,y:card.output.yPx,w:card.output.widthPx,h:card.output.heightPx});
  else for(const wall of lastModel.walls)for(const card of wall.cards)boxes.set(card.id,wall.cards.length===1?{x:wall.ax,y:wall.ay,w:wall.aw,h:wall.ah}:{x:card.physical.xMm,y:card.physical.yMm,w:card.physical.widthMm,h:card.physical.heightMm});
  let html='',x0=base[0],y0=base[1],x1=base[0]+base[2],y1=base[1]+base[3];const placed=[];
  for(const screen of state.screens){
    const own=screen.slices.map(slice=>boxes.get(slice.card.id)).filter(Boolean);if(!own.length)continue;
    const ax=Math.min(...own.map(b=>b.x)),ay=Math.min(...own.map(b=>b.y)),bx=Math.max(...own.map(b=>b.x+b.w)),by=Math.max(...own.map(b=>b.y+b.h));
    // Displays whose screens sit among another Display's screens: each frame takes its own label row, the later one outside
    let level=0;while(placed.some(p=>p.level===level&&p.ax<bx-1e-6&&ax<p.bx-1e-6&&Math.abs(p.ay-ay)<band*1.5))level++; // screens that only touch do not count: side-by-side Displays share one label row
    placed.push({ax,ay,bx,by,level});
    const grow=pad*(1+level*0.7),fx=ax-grow,fy=ay-grow-band*(1+level),fw=bx-ax+2*grow,fh=by-ay+2*grow+band*(1+level),cap=capacity(screen),colour=colourOf(screen);
    // the Display's own raster at its chosen resolution, from its top-left Slice (Pixel map only: it is in pixels)
    const raster=view==='map'&&screen.kind==='group'&&screen.capacity?'<rect class="gout-raster" x="'+screen.origin.x+'" y="'+screen.origin.y+'" width="'+screen.widthPx+'" height="'+screen.heightPx+'"/>':'';
    const size=num(screen.need.widthPx)+' × '+num(screen.need.heightPx)+' px'+(screen.capacity?' of '+num(screen.widthPx)+' × '+num(screen.heightPx):''),warn=cap.bad?' · does not fit':'';
    const long=screenWords(screen,state)+' · '+size+warn,short=screen.label+warn,room=fw-2*pad,wide=(text,font)=>text.length*font*0.56;
    let font=unit*3.3,words=long;
    if(wide(long,font)>room){const fit=room/(long.length*0.56);if(fit>=font*0.6)font=fit;else{words=short;font=Math.max(unit*1.6,Math.min(font,room/(short.length*0.56)));}}
    html+='<g class="gout-frame gout-kind-'+screen.kind+(cap.bad?' gout-bad':'')+'" data-gout-screen="'+esc(screen.key)+'"'+(colour?' style="--gout-colour:'+esc(colour)+'"':'')+'>'
      +'<rect class="gout-box" x="'+fx+'" y="'+fy+'" width="'+fw+'" height="'+fh+'" rx="'+unit+'"/>'+raster
      +'<text class="gout-label" x="'+(fx+pad)+'" y="'+(fy+band*0.72)+'" font-size="'+font+'">'+esc(words)+'</text></g>';
    x0=Math.min(x0,fx-unit);y0=Math.min(y0,fy-unit);x1=Math.max(x1,fx+fw+unit);y1=Math.max(y1,fy+fh+unit);
  }
  if(!html)return;
  const layer=doc.createElementNS('http://www.w3.org/2000/svg','g');layer.setAttribute('class','gout-frames');layer.setAttribute('aria-hidden','true');layer.innerHTML=html;
  svg.insertBefore(layer,svg.querySelector(':scope > g.gs-mv')); // under the screens
  // The frames sit just outside the screens: the fitted view grows to hold them, and a view the user zoomed stays theirs.
  if(x0<base[0]-1e-6||y0<base[1]-1e-6||x1>base[0]+base[2]+1e-6||y1>base[1]+base[3]+1e-6){
    const grown=[x0,y0,x1-x0,y1-y0].join(' '),fitted=svg.getAttribute('viewBox')===svg.dataset.base;
    svg.dataset.base=grown;if(fitted)svg.setAttribute('viewBox',grown);
    try{bridge.refit?.();}catch(error){}
  }
}

/* ---- Send list: a grouped screen's role is the result of its grouping --------------------------------------------------- */
function sendSync(){
  const panel=$('#gridSendPanel');if(!panel||panel.hidden||!bridge)return;const state=safeRead();
  panel.querySelector('.gout-send-note')?.remove();
  if(state){
    for(const row of panel.querySelectorAll('.grid-send-screen[data-card]')){
      const info=state.byCard.get(row.dataset.card),select=row.querySelector('select[data-send-role]');if(!info||!select||info.screen.kind!=='group')continue;
      select.innerHTML='<option value="slice" selected>Slice of '+esc(info.screen.label)+'</option>';select.disabled=true;
      select.title='Slice '+info.slice.label+' of '+screenWords(info.screen,state)+', set by grouping in Screens & Cabinets. Ungroup it there to change this.';}
    const count=state.screens.filter(screen=>screen.kind==='group').length,host=panel.querySelector('.grid-send-screens');
    if(count&&host){const note=doc.createElement('p');note.className='grid-send-help gout-send-note';
      note.textContent=plural(count,'Display')+' grouped in Screens & Cabinets: Mapper adds one Mapper Screen for each, with its screens as Slices.'+(panel.dataset.mode==='confirm'?' They show in Mapper after Split and send.':'');host.after(note);}
  }
  sendObserver?.takeRecords();
}

/* ---- keeping the page in step ----------------------------------------------------------------------------------------- */
function sync(){
  queued=false;if(!bridge)return;
  const list=$('#mixedZoneEditor'),svg=$('#gridScreensCanvas svg.gs-svg'),key=bridge.layoutKey();
  if(key!==stateFor){stateFor=key;picks.clear();folded.clear();customSize.clear();undo.length=0;redo.length=0;stale=true;say('');}
  const listStale=!!list&&!list.querySelector(':scope > .gout-mark'),canvasStale=!!svg&&svg.dataset.gout===undefined;
  if(!stale&&!listStale&&!canvasStale)return;
  stale=false;last=safeRead();
  try{lastModel=bridge.model();}catch(error){lastModel=null;}
  if(list)decorateList(list,last);
  if(svg)decorateCanvas(svg,last);
  toolbar();
}
function schedule(){if(queued)return;queued=true;queueMicrotask(sync);}
function afterRender(){if(bridge)schedule();}

/* ---- events ----------------------------------------------------------------------------------------------------------- */
function onPanelChange(event){
  const t=event.target;if(!t?.matches)return;
  if(t.matches('.gout-pick')){if(t.checked)picks.add(t.dataset.goutPick);else picks.delete(t.dataset.goutPick);paintPicks();toolbar();return;}
  if(t.matches('[data-gout-move]')){event.stopPropagation();move([t.dataset.goutMove],t.value);return;}
  if(t.id==='gridOutAddTo'){event.stopPropagation();const value=t.value;t.value='';if(value)addPickedTo(value);return;}
  if(t.matches('[data-gout-name]')){event.stopPropagation();const usual=t.dataset.goutUsual||'Display',typed=t.value.trim().slice(0,120),name=/^display(?: screen)? \d+$/i.test(typed)?'':typed;
    if(!setGroup(t.dataset.goutName,{name},name?usual+' is now named '+name+'.':'It is called '+usual+' again.')){stale=true;schedule();}return;}
  if(t.matches('[data-gout-size]')){event.stopPropagation();const id=t.dataset.goutSize,n=t.closest('.gout-screen')?.dataset.goutLabel||'This Display';
    if(t.value==='custom'){customSize.add(id);const custom=t.closest('.gout-size')?.querySelector('.gout-custom');if(custom){custom.hidden=false;custom.querySelector('input')?.focus();}return;}
    customSize.delete(id);
    if(!t.value){if(!setGroup(id,{widthPx:null,heightPx:null},n+' is sized as its Slices need.')){stale=true;schedule();}return;}
    const [w,h]=t.value.split('x').map(Number);if(!setGroup(id,{widthPx:w,heightPx:h},n+' goes out at '+num(w)+' × '+num(h)+' px.')){stale=true;schedule();}return;}
  if(t.matches('[data-gout-w],[data-gout-h]')){event.stopPropagation();const wrap=t.closest('.gout-custom'),id=t.dataset.goutW||t.dataset.goutH,w=Number(wrap?.querySelector('[data-gout-w]')?.value),h=Number(wrap?.querySelector('[data-gout-h]')?.value);
    const n=t.closest('.gout-screen')?.dataset.goutLabel||'This Display';
    if(!Number.isInteger(w)||!Number.isInteger(h)||w<1||h<1||w>EDGE||h>EDGE||w*h>AREA){say('Enter the output width and height as whole pixels, up to '+num(EDGE)+' a side and '+num(AREA)+' px in all.',true);return;}
    customSize.add(id);setGroup(id,{widthPx:w,heightPx:h},n+' goes out at '+num(w)+' × '+num(h)+' px.');}
}
function onPanelClick(event){
  const button=event.target.closest?.('[data-gout-act]');if(!button)return;event.preventDefault();event.stopPropagation();
  const act=button.dataset.goutAct,head=button.closest('.gout-screen'),key=head?.dataset.goutScreen||'';
  if(act==='ungroup')ungroup([button.dataset.goutId]);
  else if(act==='add')addScreenTo(button.dataset.goutKey||'');
  else if(act==='fold'&&key){const open=folded.has(key);if(open)folded.delete(key);else folded.add(key);
    for(const row of doc.querySelectorAll('#mixedZoneEditor [data-mixed-zone-row]'))if(row.dataset.goutScreen===key)row.classList.toggle('gout-folded',!open);
    button.setAttribute('aria-expanded',String(open));button.setAttribute('aria-label',(open?'Fold ':'Unfold ')+(head.dataset.goutLabel||'Display'));}
}
function onPanelKey(event){ // the list's own keys (Enter saves a screen, Escape cancels its edits) do not belong to these controls
  const t=event.target;if(!t?.matches?.('.gout-pick,[data-gout-move]'))return;
  if(event.key==='Enter'&&t.matches('.gout-pick')){event.preventDefault();event.stopPropagation();t.click();}
  else if(event.key==='Escape')event.stopPropagation();
}
function dropTarget(node){const el=node?.closest?.('#mixedZoneEditor .gout-screen, #mixedZoneEditor [data-mixed-zone-row]');return el&&el.dataset.goutScreen?el:null;}
function clearDrop(){for(const node of doc.querySelectorAll('#mixedZoneEditor .gout-drop'))node.classList.remove('gout-drop');}
function onDragStart(event){
  const summary=event.target.closest?.('#mixedZoneEditor [data-mixed-zone-row] > summary');if(!summary)return;
  if(event.target.closest?.('input,select,textarea')){event.preventDefault();return;}
  const cardId=summary.parentElement.dataset.zoneId;dragIds=picks.has(cardId)?[...picks]:[cardId];
  try{event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('text/plain',summary.querySelector('[data-screen-title]')?.textContent||'Screen');}catch(error){}
}
function onDragOver(event){if(!dragIds)return;const target=dropTarget(event.target);clearDrop();if(!target)return;event.preventDefault();try{event.dataTransfer.dropEffect='move';}catch(error){}target.classList.add('gout-drop');}
function onDrop(event){if(!dragIds)return;const target=dropTarget(event.target),ids=dragIds;dragIds=null;clearDrop();if(!target)return;event.preventDefault();move(ids,target.dataset.goutScreen);}
function onDragEnd(){dragIds=null;clearDrop();}
function onCanvasPointer(event){ // Shift+click a screen on the canvas: tick it for grouping (no drag)
  if(!event.shiftKey||event.button!==0||!bridge)return;const g=event.target.closest?.('g.gs-mv');if(!g)return;
  const ids=cardsOfWall(g);if(!ids.length)return;event.preventDefault();event.stopPropagation();
  const all=ids.every(cardId=>picks.has(cardId));for(const cardId of ids){if(all)picks.delete(cardId);else picks.add(cardId);}
  syncPickBoxes();paintPicks();toolbar();
  say(picks.size?plural(picks.size,'screen')+' ticked. Press New Display from '+picks.size+' or choose a Display in Add to, under the list (or Shift+click more).':'');
}
function onKey(event){
  if(!bridge||event.defaultPrevented||event.altKey||!(event.ctrlKey||event.metaKey))return;
  const key=String(event.key||'').toLowerCase();if(key!=='g'&&key!=='z'&&key!=='y')return;
  const t=event.target;if(doc.querySelector('dialog[open]'))return;
  if(t?.closest?.('input:not(.gout-pick),textarea,select,[contenteditable]:not([contenteditable="false"])'))return;
  if(!(t===doc.body||t===doc.documentElement||t?.closest?.('#mixedConfigPanel,#gridViewport')))return;
  const panel=$('#mixedConfigPanel'),view=bridge.view();if(!(view==='map'||view==='stage'||(panel&&!panel.hidden&&panel.contains(t))))return;
  if(key==='g'){event.preventDefault();event.stopPropagation();if(event.shiftKey)ungroupPicked();else groupPicked();}
  else if(key==='z'&&!event.shiftKey){if(!undo.length)return;event.preventDefault();event.stopPropagation();undoLast();}
  else if(redo.length){event.preventDefault();event.stopPropagation();redoLast();}
}
function attach(next){
  if(bridge||!next||typeof next.readRecord!=='function'||typeof next.commit!=='function')return false;
  bridge=next;
  const panel=$('#mixedConfigPanel'),canvas=$('#gridScreensCanvas'),send=$('#gridSendPanel');
  if(panel){
    panel.addEventListener('change',onPanelChange,true);panel.addEventListener('click',onPanelClick,true);panel.addEventListener('keydown',onPanelKey,true);
    panel.addEventListener('dragstart',onDragStart);panel.addEventListener('dragover',onDragOver);panel.addEventListener('drop',onDrop);panel.addEventListener('dragend',onDragEnd);
  }
  $('#gridOutGroup')?.addEventListener('click',groupPicked);$('#gridOutUngroup')?.addEventListener('click',ungroupPicked);
  $('#gridOutAddDisplay')?.addEventListener('click',addDisplay);$('#gridOutClearTicks')?.addEventListener('click',clearPicks);
  $('#gridOutUndo')?.addEventListener('click',undoLast);$('#gridOutRedo')?.addEventListener('click',redoLast);
  canvas?.addEventListener('pointerdown',onCanvasPointer,true);
  doc.addEventListener('keydown',onKey,true);
  if(send&&typeof global.MutationObserver==='function'){sendObserver=new global.MutationObserver(sendSync);sendObserver.observe(send,{childList:true});}
  try{global.OpenLiveHub?.subscribe?.('grid.screens',()=>{stale=true;schedule();},{immediate:false});}catch(error){}
  schedule();return true;
}
global.ShowaveGridOutputs=Object.freeze({attach,afterRender,
  // for tests and other workspaces: the Displays of the layout on the canvas, as plain data
  screens(){const state=safeRead();return state?state.screens.map(screen=>({number:screen.number,kind:screen.kind,id:screen.id,name:screen.name,label:screen.label,title:screen.title,widthPx:screen.widthPx,heightPx:screen.heightPx,need:{...screen.need},pixels:screen.pixels,fits:screen.fits,pixelsFit:screen.pixelsFit,origin:{...screen.origin},slices:screen.slices.map(slice=>({label:slice.label,cardId:slice.card.id,name:slice.card.name,on:slice.on}))})):[];},
  picked:()=>[...picks]});
})(window);
