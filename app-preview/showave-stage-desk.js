/* The production desk edits the saved Stage layout. Its fixtures and soundtrack are local to this view. */
window.ShowaveStageDesk = function createStageDesk({state, write, dinner, cues, redraw, show, recall, world, beamLength, body}) {
  const id = key => document.getElementById(key);
  const panel=id('stageProductionDesk'), picker=id('deskFixture'), player=id('deskAudio');
  const source='showave-venue-models/serena-victoria-hall/dinner.m4a';
  const current = () => state() || {};
  let selected='', transient=null, audioCue=-1;
  const presets=() => dinner() ? (cues() || []) : [];
  const original=()=>new Map(presets().flatMap(c=>c.lights.map(l=>[l.id,l])));
  const isRemoved=key=>(current().removed||[]).includes(key);
  function edit(reason,fn) { transient=null;write(reason,fn);refresh(); }
  function removeOrRestore(key,remove) {
    edit(remove?'Remove Stage component':'Restore Stage component',s=>{
      const removed=new Set(s.removed||[]);if(remove)removed.add(key);else removed.delete(key);s.removed=[...removed];
    });
  }
  function settings(key) {return {...(current().settings?.[key]||{}),...(transient?.key===key?transient.value:{})};}
  const defaults={level:100,pan:0,tilt:0,zoom:1};
  function refresh() {
    const s=current(),all=new Map([...original()].map(([k])=>[k,k]));
    for(const l of s.added||[])all.set(l.id,l.name);
    if(!all.has(selected))selected=all.keys().next().value||'';
    if(!panel.hidden){
      picker.replaceChildren(...[...all].map(([k,n])=>new Option(n+(isRemoved(k)?' · removed':''),k)));
      picker.value=selected;
      const o=settings(selected);for(const k of Object.keys(defaults)) {
        id('desk-'+k).value=o[k]??defaults[k];id('desk-value-'+k).value=id('desk-'+k).value;
      }
      const native=original().get(selected);
      const colour=native?'#'+native.rgb.map(v=>Math.round(Math.min(1,v)*255).toString(16).padStart(2,'0')).join(''):'#ffe4c2';
      id('desk-color').value=o.color||colour;
      id('deskChannels').disabled=!selected||isRemoved(selected);
      id('deskRemove').disabled=!selected;id('deskRemove').textContent=isRemoved(selected)?'Restore light':'Remove light';
      for(const el of panel.querySelectorAll('[data-component]'))el.checked=!isRemoved(el.dataset.component);
    }
    const mute=isRemoved('sound');
    id('deskTransport').hidden=mute;
    if(mute)player.pause();
  }
  function open(){panel.hidden=false;id('stageDeskToggle').setAttribute('aria-expanded','true');refresh();}
  id('stageDeskToggle').onclick=()=>{if(panel.hidden)open();else id('deskClose').click();};
  id('deskClose').onclick=()=>{panel.hidden=true;id('stageDeskToggle').setAttribute('aria-expanded','false');};
  picker.onchange=()=>{selected=picker.value;transient=null;refresh();};
  id('deskAdd').onclick=()=>{const key='spot-'+crypto.randomUUID();selected=key;show();
    edit('Add Stage spotlight',s=>{const added=s.added||=[];const n=added.length;added.push({id:key,name:'Stage spot '+(n+1),pos:[(n%5-2)*1.3,-3,5]});});
  };
  id('deskRemove').onclick=()=>{if(selected)removeOrRestore(selected,!isRemoved(selected));};
  id('deskReset').onclick=()=>edit('Restore fixture cue values',s=>{if(s.settings)delete s.settings[selected];});
  for(const k of [...Object.keys(defaults),'color']){
    const el=id('desk-'+k);
    function value(){return k==='color'?el.value:Number(el.value);}
    el.oninput=()=>{if(!selected)return;transient={key:selected,value:{[k]:value()}};if(k!=='color')id('desk-value-'+k).value=el.value;show();redraw();};
    el.onchange=()=>{if(!selected)return;const v=value();edit('Change Stage light '+k,s=>{const bank=s.settings||={};bank[selected]={...bank[selected],[k]:v};});};
  }
  for(const el of panel.querySelectorAll('[data-component]'))el.onchange=()=>removeOrRestore(el.dataset.component,!el.checked);
  function audioTime(){
    if(player.paused||!dinner())return;
    const cue=Math.min(3,Math.floor(player.currentTime/1.6));if(cue!==audioCue){audioCue=cue;recall(cue);}
  }
  player.addEventListener('play',()=>{audioCue=-1;audioTime();});player.addEventListener('timeupdate',audioTime);
  player.addEventListener('ended',()=>{audioCue=-1;});
  window.addEventListener('pagehide',()=>player.pause());document.addEventListener('visibilitychange',()=>{if(document.hidden)player.pause();});
  player.src=window.showaveDinnerAudio || source;
  function light(dynamic,key,pos,d,colour,angle,level,soft) {
    if(isRemoved(key))return;
    const s=settings(key),p=(s.pan||0)*Math.PI/180,t=(s.tilt||0)*Math.PI/180;
    const yaw=Math.atan2(d[1],d[0])+p,el=Math.max(-Math.PI/2,Math.min(Math.PI/2,Math.asin(Math.max(-1,Math.min(1,d[2])))+t));
    const dir=[Math.cos(el)*Math.cos(yaw),Math.cos(el)*Math.sin(yaw),Math.sin(el)];
    const rgb=s.color?[1,3,5].map(i=>parseInt(s.color.slice(i,i+2),16)/255):colour;
    const power=level*(s.level??100)/100;if(power<=0)return;
    const half=Math.min(1.15,angle*(s.zoom||1)/2);
    dynamic.beams.push({apex:pos,dir,length:beamLength(pos,dir),tanHalf:Math.tan(half),color:rgb,intensity:power*.52,frost:soft});
    dynamic.lights.push({pos,dir,cosOuter:Math.cos(half),cosInner:Math.cos(half*(1-soft)),color:rgb,intensity:power*26,falloff:.012});
  }
  function added(dynamic,lit) {
    for(const l of current().added||[]){
      if(isRemoved(l.id))continue;
      const pos=dinner()?world(dinner(),l.pos):l.pos;
      body(dynamic,pos);
      if(lit)light(dynamic,l.id,pos,[0,.60,-.80],[1,.8,.6],.22,1,.18);
    }
  }
  return {refresh,open,light,added,isRemoved,pause:()=>player.pause()};
};
