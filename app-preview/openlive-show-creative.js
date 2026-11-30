/* Show Grid creative tools are ordinary engine effects: one history and one
   saved Show graph, shared by Clips, Layers and the programme renderer. */
window.OpenLiveShowCreative=(()=>{
  'use strict';
  const NAME='Creative Tools', MIME='application/x-showave-creative-tool', C=window.OpenLiveCreative, FX=window.ArenaFX;
  const dragTools=new Set(['Stroke','Corners','Crop','Flip','Animate','Transparency','Position','Eraser','BG remover']);
  const defaults=()=>({version:1,creative:C.defaults(),rect:{x:0,y:0,w:1,h:1,rotation:0}});
  const parsed=new Map();let mounted=null;
  function normalize(raw){
    if(typeof raw==='string')raw=JSON.parse(raw);
    raw=raw||defaults();
    if(raw.version!==1)throw Error('This creative effect needs a newer SHOWAVE version.');
    const rect={x:0,y:0,w:1,h:1,rotation:0,...raw.rect};
    for(const [key,min,max] of [['x',-10,10],['y',-10,10],['w',.01,10],['h',.01,10],['rotation',-360,360]])
      if(typeof rect[key]!=='number'||!Number.isFinite(rect[key])||rect[key]<min||rect[key]>max)throw Error('Invalid '+key+' position.');
    return {version:1,creative:C.normalize(raw.creative||{}),rect};
  }
  function decode(raw){
    if(parsed.has(raw))return parsed.get(raw);
    const result=normalize(raw);if(parsed.size>=128)parsed.delete(parsed.keys().next().value);parsed.set(raw,result);return result;
  }
  function paint(ctx,image,state,timeMs){
    const {rect,creative}=state,w=ctx.canvas.width,h=ctx.canvas.height;
    C.paint(ctx,ctx.canvas,rect,creative,timeMs,target=>{
      target.save();try{target.translate((rect.x+rect.w/2)*w,(rect.y+rect.h/2)*h);target.rotate(rect.rotation*Math.PI/180);
        target.drawImage(image,-rect.w*w/2,-rect.h*h/2,rect.w*w,rect.h*h);
      }finally{target.restore();}return true;
    });
  }
  if(!C||!FX?.register)throw Error('The Show creative renderer dependencies are missing.');
  FX.register(NAME,[{n:'Settings',kind:'string',d:JSON.stringify(defaults())}],(ctx,image,params,w,h,time,info)=>{
    const state=decode(params.Settings);paint(ctx,image,state,performance.now());
  });
  const effectOf=scope=>(scope?.video?.effects||[]).find(effect=>effect.name===NAME);
  const relevant=scope=>(scope?.video?.effects||[]).filter(effect=>effect.name===NAME||effect.name==='ChromaKey');
  function preview(ctx,clip,layer,time,engine){
    // The independent Clip preview has its own decoder. Only its selected
    // creative chains run here; explicit Browser previews remain untouched.
    const chain=[...relevant(clip),...relevant(layer)];if(!chain.length)return false;
    FX.apply(ctx,chain,ctx.canvas.width,ctx.canvas.height,time,engine.clock.beats,engine.val);return true;
  }
  function mount(api){
    mounted?.destroy();const EN=api.engine,doc=api.root.ownerDocument;
    let mode='clip',closed=false,customDialog=null;const cache=new WeakMap(),scene={id:'show-grid-creative'};
    api.root.classList.add('show-creative-panel');
    const header=doc.createElement('div');header.className='show-creative-header';
    const label=doc.createElement('label');label.textContent='Creative tools · ';
    const chooser=doc.createElement('select');chooser.setAttribute('aria-label','Creative tools target');
    for(const [value,text] of [['clip','Selected clip'],['layer','Selected layer']]){const option=doc.createElement('option');option.value=value;option.textContent=text;chooser.append(option);}label.append(chooser);header.append(label);api.root.append(header);
    const help=doc.createElement('p');help.className='show-creative-help';help.textContent='Click to edit the selection, or drag a tool onto a clip or layer.';api.root.append(help);
    const host=doc.createElement('div');api.root.append(host);
    const scope=()=>mode==='layer'?api.getSelectedLayer():api.getSelectedClip();
    const exists=node=>node&&(node.kind==='layer'?EN.layers().includes(node):EN.decks().some(deck=>[...deck.clips.values()].includes(node)));
    function selected(){
      const node=scope();if(!exists(node))return null;
      if(node.kind==='clip'&&!node.filled)return null;
      return {scene,key:node.home};
    }
    function target(){
      const s=selected();if(!s)return null;const node=scope(),effect=effectOf(node),raw=effect?EN.val(effect.params[0]):JSON.stringify(defaults());
      let state;try{state=decode(raw);}catch(_){state=defaults();}
      let item=cache.get(node);if(!item||item.raw!==raw||item.effect!==effect||item.media!==node.media||item.source!==node.source||item.live!==node.live){
        item={raw,effect,media:node.media,source:node.source,live:node.live,creative:state.creative};cache.set(node,item);
      }
      return {scene,key:s.key,row:{slot:item},item,creative:state.creative,rect:state.rect,
        label:(node.kind==='layer'?'Layer · ':'Clip · ')+EN.val(node.name),locked:false,
        audioOnly:EN.layerDomain(node.kind==='layer'?node:EN.layer(node.layer))==='lighting'||(node.kind==='clip'&&!EN.hasClipTrack(node,'video')),source:node,node};
    }
    function guard(t){if(closed||!api.isEditable()||!exists(t.node)||scope()!==t.node||target()?.item!==t.item)throw Error('The selection changed. Reopen the tool.');}
    function edit(t,patch){
      guard(t);const previous=normalize(t.item.raw),next=normalize({version:1,
        creative:patch.creative?C.merge(previous.creative,patch.creative):previous.creative,
        rect:patch.transform?{...previous.rect,...patch.transform}:previous.rect});
      EN.transaction('Edit '+(t.node.kind==='layer'?'layer':'clip')+' creative tools',()=>{
        const effect=effectOf(t.node)||EN.addEffect(t.node,NAME);EN.setParam(effect.params[0],JSON.stringify(next));
      });api.onChange?.();refresh();return true;
    }
    function alignRect(rect,axis){const result={...rect};if(axis==='left')result.x=0;if(axis==='center')result.x=(1-result.w)/2;if(axis==='right')result.x=1-result.w;
      if(axis==='top')result.y=0;if(axis==='middle')result.y=(1-result.h)/2;if(axis==='bottom')result.y=1-result.h;return result;}
    function closeCustom(){if(!customDialog)return;const old=customDialog;customDialog=null;old.node.close();old.node.remove();if(old.opener?.isConnected)old.opener.focus();}
    function backgroundRemove(t){
      guard(t);closeCustom();const dialog=doc.createElement('dialog');dialog.className='bc-creative-dialog';dialog.setAttribute('aria-label','Remove a colour background');
      const title=doc.createElement('h3');title.textContent='Remove a colour background';dialog.append(title);
      const note=doc.createElement('p');note.className='bc-creative-note';note.textContent='Remove a green screen or another solid colour with ChromaKey. Use Eraser for manual cleanup around a subject.';dialog.append(note);
      const form=doc.createElement('form');dialog.append(form);const fields=doc.createElement('div');fields.className='bc-creative-fields';form.append(fields);
      const current=(t.node.video.effects||[]).find(e=>e.name==='ChromaKey');const values={};
      for(const [name,text,initial] of [['Key Hue','Background hue (0–360°)',120],['Hue Threshold','Colour tolerance (%)',10],['Hue Softness','Soft edge (%)',25]]){
        const row=doc.createElement('label');row.textContent=text;const input=doc.createElement('input');input.type='number';input.min=0;input.max=name==='Key Hue'?360:100;input.step=1;
        const parameter=current?.params.find(p=>p.name===name);input.value=parameter?EN.val(parameter)*+input.max:initial;input.setAttribute('aria-label',text);row.append(input);fields.append(row);values[name]=input;
      }
      const error=doc.createElement('p');error.className='bc-creative-error';error.setAttribute('role','status');form.append(error);
      const footer=doc.createElement('footer');form.append(footer);const cancel=doc.createElement('button');cancel.type='button';cancel.textContent='Cancel';cancel.onclick=closeCustom;footer.append(cancel);
      const apply=doc.createElement('button');apply.type='submit';apply.textContent='Apply';footer.append(apply);
      form.onsubmit=event=>{event.preventDefault();try{guard(t);const next=Object.fromEntries(Object.entries(values).map(([name,input])=>{const value=+input.value/+input.max;if(!Number.isFinite(value)||value<0||value>1)throw Error('Choose a valid colour range.');return [name,value];}));
        EN.transaction('Remove colour background',()=>{const effect=current||EN.addEffect(t.node,'ChromaKey');for(const [name,value] of Object.entries(next))EN.setParam(effect.params.find(p=>p.name===name),value);});closeCustom();api.onChange?.();refresh();
      }catch(e){error.textContent=e.message;}};
      dialog.oncancel=event=>{event.preventDefault();closeCustom();};customDialog={node:dialog,target:t,opener:doc.activeElement};doc.body.append(dialog);dialog.showModal();values['Key Hue'].focus();
    }
    const adapter={scenes:()=>[scene],creativeLayer:(id,key)=>{const t=target();return t?.key===key?t:null;},creativeHistory:()=>({canUndo:EN.canUndo(),canRedo:EN.canRedo()}),
      stepCreativeHistory:(id,redo,options)=>{if(!options.isCurrent())return false;return redo?EN.redo():EN.undo();},
      editCreativeLayer:(id,key,patch,options)=>{const t=target();if(!options.isCurrent()||t?.key!==key||t.item!==options.expected)throw Error('The selection changed. Reopen the tool.');return edit(t,patch);},
      renderCreativeLayer:(canvas,id,key,patch)=>{const t=target();if(!t||t.key!==key)return false;const state=normalize({version:1,rect:t.rect,creative:{...t.creative,...patch,animation:{preset:'none',seconds:3}}});
        // Render an isolated node without its own creative chain, then apply
        // the draft. No live effect or programme state is temporarily mutated.
        const scratch=doc.createElement('canvas');scratch.width=canvas.width;scratch.height=canvas.height;
        if(!api.drawRaw(scratch,t.node))return false;const ctx=canvas.getContext('2d');ctx.clearRect(0,0,canvas.width,canvas.height);paint(ctx,scratch,state,0);return true;
      }};
    const toolbar=window.OpenLiveCreativeToolbar.mount({root:host,studio:adapter,getSelection:selected,enabled:api.isEditable,visible:api.isVisible,onChange:()=>{api.onChange?.();refresh();},
      context:{noun:'clip or layer',empty:'Select a clip or layer',location:'Show output',disabled:'Disconnect the external Arena host to edit local Show effects.',note:'Changes affect this Show. A playing clip or layer updates immediately.',ordering:false,alignRect,
        replace:t=>{guard(t);const clip=t.node.kind==='clip'?t.node:api.getSelectedClip();if(!clip||clip.layer!==t.node.index&&t.node.kind==='layer')throw Error('Select a clip in this layer to replace its source.');return api.replaceClip(clip,{isCurrent:()=>!closed&&exists(clip)&&api.getSelectedClip()===clip});},
        backgroundRemove}});
    chooser.onchange=()=>{mode=chooser.value;closeCustom();refresh();};
    for(const button of host.querySelectorAll('button[aria-label]'))bindDrag(button,button.getAttribute('aria-label'));
    function refresh(){api.root.hidden=!api.isVisible();if(customDialog){try{guard(customDialog.target);}catch(_){closeCustom();}}toolbar.refresh();
      for(const button of host.querySelectorAll('[data-show-creative-drag]')){
        button.draggable=!closed&&api.isEditable();
        if(!selected()&&api.isEditable()){button.disabled=false;button.title='Select a clip or layer, or drag '+button.dataset.showCreativeDrag+' onto one.';}
      }
    }
    function dropReason(node){
      if(closed||!api.isEditable())return 'Disconnect the external Arena host to edit local Show effects.';
      if(!node||!['clip','layer'].includes(node.kind)||!exists(node))return 'Choose an existing clip or layer.';
      if(node.kind==='clip'&&!node.filled)return 'Add a source to this clip before applying a creative tool.';
      const layer=node.kind==='layer'?node:EN.layer(node.layer);
      if(['lighting','mixed'].includes(EN.layerDomain(layer)))return 'Creative tools need a video clip or layer.';
      if(node.kind==='clip'&&!EN.hasClipTrack(node,'video'))return 'This audio clip has no picture to edit.';
      return '';
    }
    const unsubscribe=EN.subscribe(()=>queueMicrotask(()=>{if(!closed)refresh();}));
    const instance={refresh,canDrag:()=>!closed&&api.isEditable(),dropReason,drop(name,node){
        const reason=dropReason(node);if(reason)throw Error(reason);
        if(!dragTools.has(name))throw Error('Choose a creative tool from Effects.');
        if(typeof api.selectTarget!=='function')throw Error('Selecting the drop target is unavailable.');
        toolbar.close();closeCustom();api.selectTarget(node);
        return instance.open({effect:name,target:node.kind});
      },message:text=>api.message?.(text),open({effect,target:requested,kind}={}){if(requested==='clip'||requested==='layer'){mode=requested;chooser.value=mode;}api.showEffects?.();refresh();
        if(kind==='effect'||effect&&!catalog().some(row=>row.name===effect)){const t=target();if(!t)throw Error('Select a clip or layer first.');guard(t);if(!FX.has(effect))throw Error('This effect is unavailable.');EN.addEffect(t.node,effect);api.onChange?.();refresh();return true;}
        toolbar.open(effect||'Edit');return true;},destroy(){closed=true;unsubscribe();closeCustom();toolbar.destroy();api.root.replaceChildren();if(mounted===instance)mounted=null;},edit, target};
    mounted=instance;refresh();return instance;
  }
  const catalog=()=>['Edit','Replace','Stroke','Corners','Crop','Flip','Animate','Transparency','Position','Eraser','BG remover','Undo','Redo'].map(name=>({name,label:name,kind:'creative',available:true}));
  function bindDrag(button,name){
    if(!dragTools.has(name)||button.dataset.showCreativeDrag)return false;
    button.dataset.showCreativeDrag=name;button.draggable=true;
    button.addEventListener('dragstart',event=>{if(!mounted?.canDrag()||button.disabled){event.preventDefault();return;}
      event.dataTransfer.setData(MIME,name);event.dataTransfer.effectAllowed='copy';});
    return true;
  }
  function dragOver(event,node,surface=event.currentTarget){
    if(!Array.from(event.dataTransfer?.types||[]).includes(MIME))return false;
    event.preventDefault();event.stopPropagation();const invalid=!mounted||!!mounted.dropReason(node);
    event.dataTransfer.dropEffect=invalid?'none':'copy';
    surface?.classList?.toggle('drop',!invalid);surface?.classList?.toggle('drop-invalid',invalid);return true;
  }
  function drop(event,node){const name=event.dataTransfer?.getData(MIME);if(!name)return false;
    event.preventDefault();event.stopPropagation();event.currentTarget?.classList?.remove('drop','drop-invalid');
    try{if(!mounted)throw Error('Creative tools are unavailable.');mounted.drop(name,node);}catch(error){mounted?.message(error.message);}return true;}
  return Object.freeze({MIME,bindDrag,dragOver,drop,mount,normalize,paint,preview,effectName:NAME,catalog,ready:()=>!!mounted,open:options=>mounted?mounted.open(options):false,refresh:()=>mounted?.refresh()});
})();
