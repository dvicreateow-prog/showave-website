/* One compact editing surface for the authoritative active Show. It owns no
   document, Hub topic or storage; detached tools use OpenLiveShowInfo receipts. */
(function(root){
  'use strict';
  const doc=root.document,views=new WeakMap();let serial=0;
  function stylesheet(){
    if(!doc||doc.getElementById('showave-show-header-style'))return;
    const style=doc.createElement('style');style.id='showave-show-header-style';style.textContent=`
[data-showave-show-header]{flex:0 0 auto;min-width:0}.sw-show-header{font:inherit;line-height:1.35;color:var(--txt);background:var(--panel,var(--inset));border-bottom:1px solid var(--line2,var(--line));min-width:0}
.sw-show-summary{box-sizing:border-box;display:flex;align-items:center;gap:7px;min-height:25px;padding:2px 8px;min-width:0}
.sw-show-label,.sw-show-theme,.sw-show-note{color:var(--txt-dim,var(--txt));font-weight:400}
.sw-show-label{flex:none}.sw-show-title{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}
.sw-show-theme{min-width:0;max-width:35%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;margin-left:auto}
.sw-show-header button{font:inherit;color:inherit;cursor:pointer;border:1px solid transparent;background:transparent;padding:2px 5px;border-radius:var(--radius-sm,2px);min-height:20px}
.sw-show-header .sw-show-edit{margin-left:auto;flex:none;color:var(--txt-dim,var(--txt))}.sw-show-theme:not([hidden])+.sw-show-edit{margin-left:0}
.sw-show-header button:hover{color:var(--txt);background:var(--inset);border-color:var(--line2,var(--line))}
.sw-show-header button:focus-visible,.sw-show-header input:focus-visible,.sw-show-header textarea:focus-visible{outline:1px solid var(--color-accent,var(--mint));outline-offset:1px}
.sw-show-editor{padding:4px 8px 7px;border-top:1px solid var(--line2,var(--line))}.sw-show-editor[hidden],.sw-show-header [hidden]{display:none!important}
.sw-show-fields{display:flex;gap:8px;flex-wrap:wrap}.sw-show-field{display:flex;gap:6px;align-items:center;min-width:160px;flex:1;margin:3px 0}.sw-show-field span{flex:0 0 65px;color:var(--txt-dim,var(--txt))}
.sw-show-field input,.sw-show-field textarea{box-sizing:border-box;min-width:0;width:100%;min-height:21px;font:inherit;color:var(--txt);background:var(--inset);border:1px solid var(--line2,var(--line));border-radius:var(--radius-sm,2px);padding:2px 5px;user-select:text}
.sw-show-field-description{align-items:flex-start}.sw-show-field-description span{padding-top:3px}.sw-show-field textarea{resize:vertical;height:40px;max-height:100px}
.sw-show-header input:disabled,.sw-show-header textarea:disabled{opacity:.6;cursor:not-allowed}.sw-show-status,.sw-show-note{margin:3px 0 0;font-size:inherit}.sw-show-status:empty{display:none}.sw-show-status{color:var(--txt-hi,var(--txt))}
`;doc.head.appendChild(style);
  }
  const FIELD_MARKUP={
    title:'<label class="sw-show-field"><span>Show name</span><input type="text" autocomplete="off" data-show-field="title"></label>',
    eventTheme:'<label class="sw-show-field"><span>Event theme</span><input type="text" autocomplete="off" data-show-field="eventTheme" placeholder="Production theme"></label>',
    description:'<label class="sw-show-field sw-show-field-description"><span>Description</span><textarea rows="2" data-show-field="description"></textarea></label>'
  };
  function mount(options={}){
    const host=options.host,info=options.info||root.OpenLiveShowInfo;
    if(!host||!doc)throw new TypeError('A Show header host is required.');
    if(views.has(host))return views.get(host);stylesheet();
    // inline: the editor alone and always open, for panels that show Show fields as rows.
    const inline=options.inline===true,only=inline&&Array.isArray(options.fields)?options.fields.filter(key=>FIELD_MARKUP[key]):[];
    const uid='sw-show-'+(++serial),node=doc.createElement('section');node.className=inline?'sw-show-header sw-show-inline':'sw-show-header';node.setAttribute('aria-label',options.label||'Shared Show information');
    node.innerHTML=inline?`<div class="sw-show-editor" id="${uid}-editor">${(only.length?only:Object.keys(FIELD_MARKUP)).map(key=>FIELD_MARKUP[key]).join('')}<p class="sw-show-note"></p><p class="sw-show-status" role="status" aria-live="polite"></p></div>`:`<div class="sw-show-summary"><span class="sw-show-label">Show</span><strong class="sw-show-title"></strong><span class="sw-show-theme" hidden></span><button type="button" class="sw-show-edit" aria-expanded="false" aria-controls="${uid}-editor" title="Edit shared Show information">Edit Show</button></div><div class="sw-show-editor" id="${uid}-editor" hidden><div class="sw-show-fields"><label class="sw-show-field"><span>Show name</span><input type="text" autocomplete="off" data-show-field="title"></label><label class="sw-show-field"><span>Event theme</span><input type="text" autocomplete="off" data-show-field="eventTheme" placeholder="Production theme"></label></div><label class="sw-show-field sw-show-field-description"><span>Description</span><textarea rows="2" data-show-field="description"></textarea></label><p class="sw-show-note"></p><p class="sw-show-status" role="status" aria-live="polite"></p></div>`;
    host.appendChild(node);
    const summary=node.querySelector('.sw-show-title'),theme=node.querySelector('.sw-show-theme'),button=node.querySelector('.sw-show-edit'),editor=node.querySelector('.sw-show-editor'),note=node.querySelector('.sw-show-note'),status=node.querySelector('.sw-show-status');
    const fields=new Map(Array.from(node.querySelectorAll('[data-show-field]'),field=>[field.dataset.showField,field])),drafts=new Map(),removers=[];
    let snapshot=null,closed=false;
    const listen=(target,event,fn)=>{target.addEventListener(event,fn);removers.push(()=>target.removeEventListener(event,fn));};
    const value=(record,key)=>typeof record?.[key]==='string'?record[key]:'';
    function render(next){
      snapshot=next&&typeof next.owner==='string'?next:null;
      if(summary){summary.textContent=snapshot?(snapshot.title||'Untitled Show'):'No active Show';summary.title=summary.textContent;
      theme.textContent=value(snapshot,'eventTheme');theme.title=theme.textContent;theme.hidden=!theme.textContent;}
      const available=!!snapshot;
      note.textContent=!available?'Open a Show in SHOWAVE Live to edit shared information.':!fields.has('eventTheme')?'Shared with Show Settings, Map and Chaser.':Object.prototype.hasOwnProperty.call(snapshot,'eventTheme')?'Shared with Show Settings, Map and Chaser. Event theme describes the production.':'Name and description are shared. Save your Show and reopen SHOWAVE to enable Event theme.';
      for(const [key,field]of fields){
        const supported=available&&(key!=='eventTheme'||Object.prototype.hasOwnProperty.call(snapshot,key));field.disabled=!supported;
        field.title=key==='eventTheme'&&!supported&&available?'This running Show host does not expose Event theme. Save your Show before reopening SHOWAVE.':'';
        const draft=drafts.get(key),focused=doc.activeElement===field;
        // Preserve a live draft/caret. A replacement Show still invalidates its
        // captured owner, so its later change/IME event cannot rename the new Show.
        if(!focused||!draft||!draft.dirty&&!draft.composing)field.value=value(snapshot,key);
      }
    }
    function begin(key){const field=fields.get(key);if(!field||field.disabled)return null;const draft={owner:snapshot?.owner,baseline:value(snapshot,key),dirty:false,composing:false};drafts.set(key,draft);return draft;}
    function cancel(key){const field=fields.get(key);if(field)field.value=value(snapshot,key);drafts.delete(key);status.textContent='';}
    function commit(key){
      const field=fields.get(key),draft=drafts.get(key);if(!field||field.disabled||!draft||draft.composing)return false;
      if(!draft.dirty||field.value===value(snapshot,key)){drafts.delete(key);return true;}
      if(!snapshot||draft.owner!==snapshot.owner||draft.baseline!==value(snapshot,key)){
        status.textContent='Show information changed elsewhere. Review the current Show before editing.';field.value=value(snapshot,key);drafts.delete(key);return false;
      }
      const text=field.value;let accepted=false;try{accepted=info?.patch?.({[key]:text},draft.owner)===true;}catch(_){}
      if(!accepted){status.textContent='Show information could not be saved. Review the active Show and try again.';render(info?.read?.()||snapshot);return false;}
      drafts.delete(key);status.textContent='';render(info?.read?.()||snapshot);return true;
    }
    function toggle(){editor.hidden=!editor.hidden;button.setAttribute('aria-expanded',String(!editor.hidden));if(!editor.hidden)fields.get('title').focus();else button.focus();}
    if(button)listen(button,'click',toggle);
    for(const [key,field]of fields){
      listen(field,'focus',()=>begin(key));
      listen(field,'input',event=>{const draft=drafts.get(key)||begin(key);if(draft){draft.dirty=true;if(event.isComposing)draft.composing=true;}});
      listen(field,'compositionstart',()=>{const draft=drafts.get(key)||begin(key);if(draft)draft.composing=true;});
      listen(field,'compositionend',()=>{const draft=drafts.get(key);if(draft){draft.composing=false;draft.dirty=true;}if(doc.activeElement!==field)commit(key);});
      listen(field,'change',()=>commit(key));
      listen(field,'blur',()=>{const draft=drafts.get(key);if(!draft?.composing){if(draft?.dirty)commit(key);drafts.delete(key);field.value=value(snapshot,key);}});
      listen(field,'keydown',event=>{event.stopPropagation();if(event.isComposing||drafts.get(key)?.composing||event.keyCode===229)return;if(event.key==='Escape'){event.preventDefault();cancel(key);field.blur();button?.focus();}else if(event.key==='Enter'&&field.tagName!=='TEXTAREA'){event.preventDefault();if(commit(key))begin(key);}});
    }
    const off=typeof info?.subscribe==='function'?info.subscribe(render):null;if(!off)render(info?.read?.()||null);
    const api=Object.freeze({refresh(){render(info?.read?.()||null);},destroy(){if(closed)return;closed=true;off?.();removers.forEach(fn=>fn());node.remove();views.delete(host);}});views.set(host,api);return api;
  }
  function mountAll(){doc?.querySelectorAll('[data-showave-show-header]').forEach(host=>mount({host}));}
  root.ShowaveShowHeader=Object.freeze({mount,mountAll});
  if(doc){if(doc.readyState==='loading')doc.addEventListener('DOMContentLoaded',mountAll,{once:true});else mountAll();}
})(typeof window==='object'?window:globalThis);
