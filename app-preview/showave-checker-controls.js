/* Shared, persistent checker controls. Changing a pattern never changes cabinets or routes. */
(function(global){
'use strict';
// Field shorthands. `on(v)` enables a row; `get`/`set` make computed rows that
// write ordinary v1/v2 fields, so older builds keep reading the same document.
const sel=(path,label,options,x)=>({path,label,type:'select',options,...x}),seg=(path,label,options,x)=>({path,label,type:'segmented',options,...x});
const chk=(path,label,x)=>({path,label,type:'checkbox',...x}),col=(path,label,x)=>({path,label,type:'color',...x}),txt=(path,label,x)=>({path,label,type:'text',...x});
const num=(path,label,min,max,step,x)=>({path,label,type:'number',min,max,step,...x}),rng=(path,label,min,max,step,fmt,x)=>({path,label,type:'range',min,max,step,fmt,...x});
const pair=(label,parts,min,max,step,x)=>({label,type:'pair',parts,min,max,step,...x});
const PX=[-8192,8192,1],ALIGN=[['center','Center'],['top','Top'],['bottom','Bottom'],['left','Left'],['right','Right'],['top-left','Top left'],['top-right','Top right'],['bottom-left','Bottom left'],['bottom-right','Bottom right']];
const textOn=v=>v.overlays.text!==false&&v.text.mode!=='none',sizeOn=v=>v.tile.mode==='custom'||v.tile.mode==='auto'&&v.tile.fallback==='preset';
const guideOn=v=>v.overlays.axis||v.overlays.corners||v.overlays.circle||v.overlays.diagonals,custom=v=>v.palette==='custom',ring=v=>v.overlays.hex&&v.text.hexStyle==='ring';
const label=(list,key,fallback='')=>(list.find(item=>item[0]===key)||[])[1]||fallback;
const MODES=[['single','One'],['dual','Two'],['triple','Three']],TILE_MODES=[['auto','Fit automatically'],['cabinets','Actual cabinets'],['custom','Visual tiles']];
const STYLES=[['led','LED template'],['bar-b','Bar style B'],['bar-a','Bar style A'],['plain','Plain']],DISPLAY=[['name-size','Name + size'],['name','Name'],['size','Size'],['coordinates','Coordinates'],['none','Off'],['custom','Custom text (Text source)',true]];
const DIRECTIONS=[['row','Normal'],['snake','Snake rows'],['column','Columns'],['column-snake','Snake columns']];
const CANVAS_FILLS=[['checks','Small checks'],['modules','Modules'],['cabinets','Cabinets'],['mask','Panel mask'],['plain','Plain']];
// Badge designs and rims (2026-11-18): the same lists, in the same order, as the checker's sealDesigns and sealRims.
const SEAL_SHAPES=[['round','Round'],['corner','ID corner'],['square','Square'],['arch','Arch'],['plaque','Plaque'],['hexagon','Hexagon'],['octagon','Octagon'],['diamond','Diamond'],['shield','Shield'],['seal','Seal'],['starburst','Starburst'],['gear','Gear'],
 ['medal','Medal'],['crown','Crown'],['rosette','Rosette'],['pin','Pin'],['compass','Compass'],['sun','Sun'],['chip','Chip'],['stamp','Stamp'],['wax','Wax seal'],['bloom','Bloom'],['clover','Clover'],['tag','Tag']];
const SEAL_RIM_LIST=[['silver','Silver'],['gold','Gold'],['rose','Rose gold'],['bronze','Bronze'],['black','Black']];
const FALLBACK_PRESETS=[{id:'preset-1',label:'Preset 1 · LED template'},{id:'appearance',label:'Appearance per screen'}];
function presetName(v,presets){const p=presets.find(item=>item.id===v.colorPreset);if(p)return p.id==='appearance'?'Appearance':p.label.split(' · ')[0];return v.palette==='appearance'?'Appearance':v.palette==='warm'?'Warm':'Custom';}
function buildGroups(checker){
 const presets=Array.isArray(checker?.colorPresets)&&checker.colorPresets.length?checker.colorPresets:FALLBACK_PRESETS;
 const tiles=Array.isArray(checker?.tilePresets)?checker.tilePresets.map(p=>[p.id,p.label]):[['40x40','40 x 40']];
 const features=[['axis','Axis'],['border','Border'],['corners','Corners'],['circle','Dotted circle'],['diagonals','Dotted lines'],['grid','Grid'],['hex','Hexagon'],['text','Text'],['cellX','X'],['texture','Facets']];
 const thick=(key,text,on)=>num('thickness.'+key,'Th. '+text,0,20,.05,{on});
 return [
  {title:'Look',summary:v=>v.look==='canvas'?'Canvas · '+label(CANVAS_FILLS,v.canvas.fill)+(v.canvas.seal?' · seal':''):'LED template',fields:[
   seg('look','Look',[['canvas','Canvas (Grid Tool)'],['led','LED template']]),sel('canvas.fill','Checker',CANVAS_FILLS,{on:v=>v.look==='canvas'}),chk('canvas.seal','Seal (DVI badge)',{on:v=>v.look==='canvas'}),
   // Seal name (2026-11-18): the user's own name on the seal's ribbon; empty is Godrick. A computed row, because the
   // document only holds the name once one is set.
   txt('@sealName','Seal name',{publish:'canvas.ribbon',max:24,placeholder:'Godrick',get:v=>v.canvas.ribbon||'',set:(c,next)=>{c.canvas.ribbon=next;return c;},on:v=>v.look==='canvas'&&v.canvas.seal}),
   // Badge design, rim and the makers' line (2026-11-18): the seal as the user picks it, as in the DVI Badge Maker.
   // Computed rows, because the document holds each choice only when it is not Round, Silver or Automatic.
   sel('@sealShape','Badge design',SEAL_SHAPES,{publish:'canvas.shape',get:v=>v.canvas.shape||'round',set:(c,next)=>{c.canvas.shape=next;return c;},on:v=>v.look==='canvas'&&v.canvas.seal}),
   sel('@sealRim','Badge rim',SEAL_RIM_LIST,{publish:'canvas.rim',get:v=>v.canvas.rim||'silver',set:(c,next)=>{c.canvas.rim=next;return c;},on:v=>v.look==='canvas'&&v.canvas.seal}),
   sel('@sealCredit','Afro Unity Group line',[['auto','Automatic'],['on','On'],['off','Off']],{publish:'canvas.credit',get:v=>v.canvas.credit||'auto',set:(c,next)=>{c.canvas.credit=next;return c;},on:v=>v.look==='canvas'&&v.canvas.seal})]},
  {title:'Color Settings',summary:v=>presetName(v,presets)+(v.palette==='appearance'?'':' · '+label(MODES,v.colorMode)+' colors'),fields:[
   sel('@colorPreset','Color preset',[...presets.map(p=>[p.id,p.label]),['warm','Warm colors (classic)'],['custom','Custom colors']],{publish:'colorPreset',
    get:v=>v.colorPreset||(v.palette==='custom'?'custom':v.palette),
    set:(c,next)=>{if(next==='custom'||next==='warm'){c.palette=next;c.colorPreset='';return c;}return typeof checker?.applyPreset==='function'?checker.applyPreset(c,next):c;}}),
   seg('colorMode','Color mode',MODES,{on:v=>v.palette!=='appearance'}),
   seg('identity','Screen colors',[['order','By order'],['stable','Stable per screen']],{on:v=>v.palette==='appearance'}),
   sel('lines.blend','Grid blending mode',[['normal','Normal'],['multiply','Multiply'],['screen','Screen'],['overlay','Overlay'],['lighter','Add'],['difference','Difference']]),
   rng('hue.rotate','HUE rotate',-180,180,1,'deg')],
   groups:[
   {title:'Border',fields:[col('lines.borderColor','Border color',{on:v=>v.overlays.border}),rng('lines.borderOpacity','Border opacity',0,1,.05,'pct',{on:v=>v.overlays.border}),
    col('lines.gridColor','Grid line color',{on:v=>v.overlays.grid}),rng('lines.gridOpacity','Grid line opacity',0,1,.01,'pct',{on:v=>v.overlays.grid}),
    col('lines.xColor','X color',{on:v=>v.overlays.cellX}),rng('lines.xOpacity','X opacity',0,1,.01,'pct',{on:v=>v.overlays.cellX}),
    col('lines.guideColor','Guide color',{on:guideOn}),rng('lines.guideOpacity','Guide opacity',0,1,.05,'pct',{on:guideOn}),
    rng('lines.axisOpacity','Axis opacity',0,1,.01,'pct',{on:v=>v.overlays.axis}),rng('lines.diagonalOpacity','Dotted lines opacity',0,1,.01,'pct',{on:v=>v.overlays.diagonals})]},
   {title:'Color',summary:v=>custom(v)?'Custom':'From preset',fields:[col('colors.0','Color 1',{on:custom}),col('colors.1','Color 2',{on:v=>custom(v)&&v.colorMode!=='single'}),col('colors.2','Color 3',{on:v=>custom(v)&&v.colorMode==='triple'})],
    note:'Choose Custom colors in Color preset to edit the swatches.'},
   {title:'Gradient',summary:v=>Math.round(v.gradient.strength*100)+'%',fields:[rng('gradient.hue','G. HUE rotate',-180,180,1,'deg'),
    sel('gradient.axis','G. orientation',[['horizontal','Left to right'],['vertical','Top to bottom'],['diagonal','Diagonal'],['radial','From center']]),
    seg('gradient.sides','G. sides',[['full','Full'],['both','Both'],['start','Start'],['end','End']]),
    rng('gradient.thickness','G. thickness',.05,1,.05,'pct',{on:v=>v.gradient.sides!=='full'}),rng('gradient.feather','G. feather',0,1,.05,'pct'),
    rng('gradient.strength','G. amount',0,1,.01,'pct'),chk('gradient.reverse','G. reverse')]},
   {title:'HUE Shift Options',summary:v=>v.hue.shiftMode==='off'?'Off':label([['columns','Columns'],['rows','Rows'],['diagonal','Diagonal'],['screens','Screens']],v.hue.shiftMode),fields:[
    sel('hue.shiftMode','Shift',[['off','Off'],['columns','Columns'],['rows','Rows'],['diagonal','Diagonal'],['screens','Screens']]),rng('hue.shift','Step',-180,180,1,'deg',{on:v=>v.hue.shiftMode!=='off'})]}]},
  {title:'Tile Settings',summary:v=>label(TILE_MODES,v.tile.mode)+(sizeOn(v)?' · '+(v.tile.sizeMode==='preset'?label(tiles,v.tile.preset,v.tile.preset):v.tile.width+' x '+v.tile.height):''),fields:[
   sel('tile.mode','Tile source',TILE_MODES),seg('tile.sizeMode','Tile mode',[['preset','Preset'],['custom','Custom']],{on:sizeOn}),
   sel('tile.preset','Tile preset',tiles,{on:v=>sizeOn(v)&&v.tile.sizeMode==='preset'})],
   groups:[
   {title:'Custom Size',fields:[pair('Custom size (px)',[['tile.width','Custom width (px)'],['tile.height','Custom height (px)']],4,8192,1,{on:v=>sizeOn(v)&&v.tile.sizeMode==='custom'})]},
   {title:'Tiles Options',fields:[sel('tile.fallback','Fit fallback',[['fit96','96 px fit'],['preset','Tile size']],{on:v=>v.tile.mode==='auto'}),
    sel('tile.origin','Origin',[['top-left','Top left'],['center','Center']]),num('tile.gap','Gap (px)',0,64,1),chk('tile.invert','Invert colors')]}],
   note:'Visual tiles are a calibration pattern. Cabinet measurements and cable routes stay unchanged.'},
  {title:'Text Settings',summary:v=>!textOn(v)?'Off':label(STYLES,v.text.style)+' · '+label(DISPLAY,v.text.mode),fields:[
   sel('@textSource','Text source',[['auto','Composition name (auto)'],['screen','Screen name'],['slice','Slice name'],['show','Show name'],['custom','Custom text']],{publish:'text.source',on:v=>v.overlays.text!==false,
    get:v=>v.text.mode==='custom'?'custom':v.text.source,set:(c,next)=>{if(next==='custom')c.text.mode='custom';else{c.text.source=next;if(c.text.mode==='custom')c.text.mode='name-size';}return c;}}),
   txt('text.value','Custom text',{on:v=>v.overlays.text!==false&&v.text.mode==='custom'}),
   sel('text.style','Text mode',STYLES,{on:textOn}),sel('text.hexStyle','Hexagon style',[['ring','Ring (LED template)'],['double','Double outline']],{on:v=>textOn(v)&&v.overlays.hex}),sel('text.align','Text alignment',ALIGN,{on:textOn}),
   rng('text.scale','Text scale',.25,4,.05,'pct',{on:textOn}),rng('text.rotation','Text rotate',-180,180,1,'deg',{on:textOn}),
   pair('Text move X / Y (px)',[['text.offsetX','Text move X (px)'],['text.offsetY','Text move Y (px)']],...PX,{on:textOn}),
   sel('text.mode','Display text',DISPLAY,{on:v=>v.overlays.text!==false}),
   sel('coordinates.mode','Bar content',[['size','Size'],['xy','Position'],['both','Size + position'],['none','Off']]),
   sel('text.nameDecor','Name decoration',[['none','NAME'],['dashes','- NAME -']],{on:textOn}),
   sel('text.sizeFormat','Size format',[['compact','W800 × H400'],['spaced','W 800 X H 400']],{on:textOn})],
   groups:[{title:'Background Options',fields:[col('text.color','Text color',{on:textOn}),
    col('text.plateColor','Plate / ring color',{on:v=>textOn(v)&&(v.text.background||v.text.style==='plain'||ring(v))}),rng('text.plateOpacity','Plate opacity',0,1,.05,'pct',{on:v=>textOn(v)&&(v.text.background||v.text.style==='plain'||ring(v))}),
    col('text.barColor','Bar color',{on:v=>textOn(v)&&v.text.background&&v.text.style!=='plain'}),col('text.barTextColor','Bar text color',{on:v=>textOn(v)&&v.text.background&&v.text.style!=='plain'})]}]},
  {title:'Tiles Numbering',summary:v=>v.numbering.enabled?label(DIRECTIONS,v.numbering.direction)+' from '+v.numbering.start:'Off',fields:[
   chk('numbering.enabled','N. enable'),sel('numbering.direction','N. direction',DIRECTIONS),num('numbering.start','N. start',-999999,999999,1),
   seg('numbering.colorMode','N. color',[['white','White'],['black','Black'],['manual','Manual']],{set:(c,next)=>{c.numbering.colorMode=next;if(next==='white')c.numbering.color='#ffffff';else if(next==='black')c.numbering.color='#000000';return c;}}),
   col('numbering.color','N. manual color',{on:v=>v.numbering.enabled&&v.numbering.colorMode==='manual'}),
   sel('@numberStroke','N. stroke',[['black','Black stroke'],['white','White stroke'],['none','No stroke']],{publish:'numbering.stroke',
    get:v=>!v.numbering.stroke?'none':v.numbering.strokeColor==='#ffffff'?'white':'black',
    set:(c,next)=>{const n=c.numbering;n.stroke=next!=='none';if(next==='white')n.strokeColor='#ffffff';else if(next==='black'&&n.strokeColor==='#ffffff')n.strokeColor='#000000';return c;}}),
   rng('numbering.scale','N. scale',.25,3,.05,'pct'),pair('N. move X / Y (px)',[['numbering.offsetX','N. move X (px)'],['numbering.offsetY','N. move Y (px)']],...PX),
   rng('numbering.opacity','N. opacity',0,1,.05,'pct')],enable:'numbering.enabled'},
  {title:'Extra Settings',summary:v=>features.filter(([key])=>v.overlays[key]).length+' of '+features.length+' features on',fields:[],groups:[
   {title:'Features',className:'sw-checker-features',fields:[...features.map(([key,text])=>chk('overlays.'+key,text)),chk('text.background','Text background',{on:textOn})]},
   {title:'Thickness',fields:[thick('axis','axis',v=>v.overlays.axis),thick('background','background',v=>textOn(v)&&v.text.background),thick('border','border',v=>v.overlays.border),
    thick('corners','corners',v=>v.overlays.corners),thick('circle','dotted circle',v=>v.overlays.circle),thick('diagonals','dotted lines',v=>v.overlays.diagonals),
    thick('grid','grid',v=>v.overlays.grid),thick('hex','hexagon',v=>v.overlays.hex),thick('cellX','X',v=>v.overlays.cellX),thick('numbering','numbers stroke',v=>v.numbering.enabled&&v.numbering.stroke)],
    note:'0 hides that line.'},
   {title:'Guides',fields:[rng('geometry.circleRadius','Circle radius',.05,.5,.01,'pct',{on:v=>v.overlays.circle}),sel('geometry.circleDash','Circle pattern',[['dashes','Dashes'],['dots','Dots']],{on:v=>v.overlays.circle}),
    chk('geometry.diagonalsToCircle','Dotted lines stop at circle',{on:v=>v.overlays.diagonals&&v.overlays.circle})]}]},
  {title:'Virtual groups',summary:v=>v.virtual.enabled?v.virtual.columns+' × '+v.virtual.rows:'Off',fields:[
   chk('virtual.enabled','Show virtual groups'),num('virtual.columns','Groups across',1,4,1),num('virtual.rows','Groups down',1,4,1),num('virtual.offsetX','Group X offset (px)',...PX),num('virtual.offsetY','Group Y offset (px)',...PX),
   chk('virtual.mirrorX','Mirror horizontally'),chk('virtual.mirrorY','Mirror vertically'),rng('virtual.opacity','Opacity',0,1,.05,'pct')],enable:'virtual.enabled',
   note:'Virtual groups add a calibration overlay. They do not create physical panels or chase targets.'},
  {title:'Coordinates v1.0',summary:v=>v.coordinates.label?coordPlace(v.coordinates):'Off',fields:[
   chk('coordinates.label','Show coordinates'),sel('coordinates.sample','Sample from',[['output','Output position'],['input','Composition input']]),
   sel('coordinates.alignV','Align vertical',[['top-inside','Top inside'],['top-outside','Top outside'],['center','Center'],['bottom-inside','Bottom inside'],['bottom-outside','Bottom outside']]),
   sel('coordinates.alignH','Align horizontal',[['left-inside','Left inside'],['left-outside','Left outside'],['center','Center'],['right-inside','Right inside'],['right-outside','Right outside']]),
   pair('Offset X / Y (px)',[['coordinates.offsetX','Coordinates offset X (px)'],['coordinates.offsetY','Coordinates offset Y (px)']],...PX),
   col('coordinates.color','Text color'),rng('coordinates.scale','Text scale',.25,4,.05,'pct'),rng('coordinates.rotation','Text rotation',-180,180,1,'deg'),
   sel('coordinates.background','Background mode',[['none','None'],['shadow','Drop shadow'],['box','Box'],['outline','Outline']]),
   chk('coordinates.showName','Display name'),chk('coordinates.showSize','Display size'),chk('coordinates.showPosition','Display position'),
   chk('coordinates.together','Size / position together',{on:v=>v.coordinates.label&&v.coordinates.showSize&&v.coordinates.showPosition}),
   chk('coordinates.corners','Corner labels',{on:v=>v.coordinates.mode!=='none',always:true})],enable:'coordinates.label'}];
}
function coordPlace(c){const v=c.alignV.split('-')[0],h=c.alignH.split('-')[0],key=v==='center'?h:h==='center'?v:v+'-'+h;
 return label(ALIGN,key,'Center')+(/outside/.test(c.alignV+c.alignH)?' outside':'');}
const TABS=[['global','GLOBAL'],['ledscreen','LEDSCREEN'],['canvas','CANVAS']],TAB_KEY='showave.checkerControls.tab',SCREEN_ROWS=200;
const copy=value=>JSON.parse(JSON.stringify(value));
function get(value,path){return path.split('.').reduce((part,key)=>part?.[key],value);}
function set(value,path,next){const keys=path.split('.'),last=keys.pop();let part=value;for(const key of keys)part=part[key];part[last]=next;}
const format=(fmt,n)=>fmt==='deg'?Math.round(n)+'°':Math.round(n*100)+'%';
let mounts=0;
function mount(options){
 const opts=options||{},host=opts.host,doc=host?.ownerDocument||global.document;
 if(!host||!doc)throw new TypeError('A checker controls host is required.');
 const checker=()=>global.ShowaveOutputChecker;
 const normalize=(raw,extra)=>{const fn=checker()?.normalizeSettings;if(typeof fn!=='function')throw new Error('Checker settings are still loading.');return extra?fn(raw,extra):fn(raw);};
 let value=normalize(opts.value),destroyed=false,lastEmitted=JSON.stringify(value),publishedValue=copy(value),identities=opts.identities,armTimer=0;
 const controls=new Map(),summaries=[],uid=(()=>{const base='sw-checker-'+(++mounts)+'-';let n=0;return()=>base+(++n);})();
 if(!doc.getElementById('showave-checker-controls-style')){const style=doc.createElement('style');style.id='showave-checker-controls-style';style.textContent=`
 .sw-checker-controls{font:inherit;font-size:10px;color:var(--txt,var(--ink,inherit));min-width:0;border:0;margin:5px 0;background:transparent}
 .sw-checker-controls *{box-sizing:border-box}.sw-checker-controls [hidden]{display:none!important}.sw-checker-controls summary{display:flex;align-items:center;gap:6px;min-height:26px;padding:4px 2px;cursor:pointer;font:inherit;font-weight:600;position:static;background:transparent;list-style:none}.sw-checker-controls summary::-webkit-details-marker{display:none}.sw-checker-controls summary::before{content:'›';font-size:13px;width:8px;flex:none;transform-origin:center}.sw-checker-controls details[open]>summary::before,.sw-checker-controls[open]>summary::before{transform:rotate(90deg)}
 .sw-checker-controls summary:focus-visible,.sw-checker-controls :is(input,select,button):focus-visible{outline:2px solid var(--color-accent,var(--accent,currentColor));outline-offset:1px}.sw-checker-controls .sw-checker-summary{font-weight:400;font-size:9px;color:var(--txt-dim,var(--muted,inherit));margin-left:auto;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:55%}
 .sw-checker-controls .sw-checker-group{border-top:1px solid var(--line2,var(--line,currentColor));margin:0;padding:0}.sw-checker-controls .sw-checker-group .sw-checker-group>summary{font-weight:500;padding-left:8px}.sw-checker-controls .sw-checker-fields{display:grid;gap:4px;padding:2px 0 8px}.sw-checker-controls .sw-checker-field{display:grid;grid-template-columns:minmax(86px,1fr)minmax(0,1fr);align-items:center;gap:6px;min-width:0;margin:0;font:inherit;line-height:1.3}.sw-checker-controls .sw-checker-field>span{min-width:0;color:var(--txt-dim,var(--muted,inherit))}
 .sw-checker-controls :is(input,select,button){font:inherit;font-size:10px;color:inherit;border:1px solid var(--line2,var(--line,currentColor));border-radius:2px;background:var(--inset,var(--head,transparent));min-width:0;max-width:100%;min-height:23px;padding:2px 5px}.sw-checker-controls input[type=checkbox]{appearance:auto;justify-self:start;width:17px;height:17px;min-height:17px;padding:0;margin:2px 0;accent-color:var(--color-accent,var(--accent))}.sw-checker-controls input[type=color]{width:100%;padding:2px;cursor:pointer}.sw-checker-controls input[type=range]{width:100%;min-height:23px;padding:0;border:0;accent-color:var(--color-accent,var(--accent));background:transparent}.sw-checker-controls :disabled{opacity:.45;cursor:default}.sw-checker-controls button{cursor:pointer}.sw-checker-controls button:hover{border-color:var(--color-accent,var(--accent,currentColor))}
 .sw-checker-controls .sw-checker-range{display:flex;align-items:center;gap:5px;min-width:0}.sw-checker-controls output{font:inherit;font-size:9px;font-variant-numeric:tabular-nums;min-width:26px;text-align:right}.sw-checker-controls .sw-checker-note{font-size:9px;line-height:1.45;color:var(--txt-dim,var(--muted,inherit));margin:2px 0 0}.sw-checker-controls .sw-checker-reset{margin-top:6px;min-height:24px}.sw-checker-controls .sw-checker-status{font-size:10px;line-height:1.4;color:var(--danger,inherit);margin:6px 0 0}
 .sw-checker-controls .sw-checker-tabs{display:flex;gap:0;margin:2px 0 4px;min-width:0}.sw-checker-controls .sw-checker-tab{flex:1 1 0;min-width:0;border-radius:0;font-size:9px;letter-spacing:.04em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.sw-checker-controls .sw-checker-tab+.sw-checker-tab{border-left-width:0}.sw-checker-controls .sw-checker-tab[aria-selected=true]{border-color:var(--color-accent,var(--accent,currentColor));box-shadow:inset 0 -2px 0 var(--color-accent,var(--accent,currentColor));font-weight:600}
 .sw-checker-controls .sw-seg{display:flex;min-width:0}.sw-checker-controls .sw-seg>button{flex:1 1 0;min-width:0;padding:2px 3px;border-radius:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.sw-checker-controls .sw-seg>button+button{border-left-width:0}.sw-checker-controls .sw-seg>button:first-child{border-radius:2px 0 0 2px}.sw-checker-controls .sw-seg>button:last-child{border-radius:0 2px 2px 0}.sw-checker-controls .sw-seg>button[aria-checked=true]{background:var(--color-accent,var(--accent,currentColor));border-color:var(--color-accent,var(--accent,currentColor));color:var(--mint-t,var(--bg,#05060a));font-weight:600}
 .sw-checker-controls .sw-checker-pair{display:grid;grid-template-columns:minmax(0,1fr)minmax(0,1fr);gap:4px;min-width:0}.sw-checker-controls .sw-checker-features{grid-template-columns:minmax(0,1fr)minmax(0,1fr);column-gap:10px}
 .sw-checker-controls .sw-checker-screens{list-style:none;margin:0;padding:0;display:grid;gap:4px}.sw-checker-controls .sw-checker-screens>li{display:grid;gap:1px;padding:4px 2px;border-top:1px solid var(--line2,var(--line,currentColor));min-width:0}.sw-checker-controls .sw-checker-screens strong{font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.sw-checker-controls .sw-checker-screens span{font-size:9px;color:var(--txt-dim,var(--muted,inherit));overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
 `;doc.head.append(style);}
 const make=(tag,className,text)=>{const node=doc.createElement(tag);if(className)node.className=className;if(text!=null)node.textContent=text;return node;};
 const root=make('details','sw-checker-controls'),summary=make('summary',null,'Checker settings'),overview=make('span','sw-checker-summary');summary.append(overview);root.append(summary);
 // GLOBAL / LEDSCREEN / CANVAS tabs with a roving tabindex.
 const tablist=make('div','sw-checker-tabs');tablist.setAttribute('role','tablist');tablist.setAttribute('aria-label','Pixel map scope');
 const tabs=[],panels={};let activeTab='global';try{const saved=global.localStorage?.getItem(TAB_KEY);if(TABS.some(([key])=>key===saved))activeTab=saved;}catch(error){}
 for(const [key,text]of TABS){const tab=make('button','sw-checker-tab',text),panel=make('div','sw-checker-panel'),tabId=uid(),panelId=uid();tab.type='button';tab.id=tabId;tab.dataset.checkerTab=key;tab.setAttribute('role','tab');tab.setAttribute('aria-controls',panelId);
  panel.id=panelId;panel.dataset.checkerPanel=key;panel.setAttribute('role','tabpanel');panel.setAttribute('aria-labelledby',tabId);panel.tabIndex=key==='global'?-1:0;tabs.push(tab);panels[key]=panel;tablist.append(tab);}
 root.append(tablist,...TABS.map(([key])=>panels[key]));
 function register(field,parts){controls.set(field.path,{...field,...parts});}
 function row(field){
  if(field.type==='segmented'||field.type==='pair'){
   const box=make('div','sw-checker-field'),caption=make('span',null,field.label),id=uid();caption.id=id;box.setAttribute('role',field.type==='segmented'?'radiogroup':'group');box.setAttribute('aria-labelledby',id);box.append(caption);
   if(field.type==='segmented'){const group=make('div','sw-seg'),buttons=field.options.map(([key,text])=>{const button=make('button',null,text);button.type='button';button.setAttribute('role','radio');button.dataset.checkerPath=field.path;button.dataset.checkerValue=key;group.append(button);return button;});box.append(group);register(field,{row:box,buttons});}
   else{const group=make('div','sw-checker-pair');for(const [path,aria]of field.parts){const input=make('input');input.type='number';input.min=String(field.min);input.max=String(field.max);input.step=String(field.step);input.dataset.checkerPath=path;input.setAttribute('aria-label',aria);group.append(input);register({...field,path,type:'number'},{row:box,node:input});}box.append(group);}
   return box;}
  const box=make('label','sw-checker-field'),caption=make('span',null,field.label),input=make(field.type==='select'?'select':'input');input.dataset.checkerPath=field.path;
  if(field.type==='select')for(const [key,text,off]of field.options){const option=make('option',null,text);option.value=key;if(off)option.disabled=true;input.append(option);}
  else{input.type=field.type;if(field.type==='text'){input.maxLength=field.max||256;if(field.placeholder)input.placeholder=field.placeholder;}if(field.type==='number'||field.type==='range'){input.min=String(field.min);input.max=String(field.max);input.step=String(field.step);}}
  box.append(caption);let output=null;if(field.type==='range'){const line=make('div','sw-checker-range');output=make('output');line.append(input,output);box.append(line);}else box.append(input);
  register(field,{row:box,node:input,output});return box;}
 function group(spec,parent){const node=make('details','sw-checker-group'),heading=make('summary',null,spec.title),body=make('div','sw-checker-fields'+(spec.className?' '+spec.className:''));
  if(spec.summary){const span=make('span','sw-checker-summary');heading.append(span);summaries.push([span,spec.summary]);}
  node.append(heading,body);for(const field of spec.fields)body.append(row(spec.enable?{enable:spec.enable,...field}:field));for(const child of spec.groups||[])group(child,body);
  if(spec.note)body.append(make('p','sw-checker-note',spec.note));parent.append(node);}
 for(const spec of buildGroups(checker()))group(spec,panels.global);
 const screenList=make('ul','sw-checker-screens'),screenNote=make('p','sw-checker-note');screenList.setAttribute('aria-label','Resolved screen labels');
 panels.ledscreen.append(screenList,screenNote,make('p','sw-checker-note','Rename screens in SHOWAVE Map or Grid screen cards.'));
 panels.canvas.append(make('p','sw-checker-note','Arrives with live output.'));
 const reset=make('button','sw-checker-reset','Reset to LED template');reset.type='button';const status=make('p','sw-checker-status');status.setAttribute('role','status');status.hidden=true;root.append(reset,status);host.append(root);
 const enabled=field=>(!field.enable||field.path===field.enable||field.always||!!get(value,field.enable))&&(!field.on||!!field.on(value));
 const read=field=>field.get?field.get(value):get(value,field.path);
 function selectTab(key,focus,remember=true){activeTab=key;for(const tab of tabs){const on=tab.dataset.checkerTab===key;tab.setAttribute('aria-selected',String(on));tab.tabIndex=on?0:-1;if(on&&focus)tab.focus();}
  for(const [name,panel]of Object.entries(panels))panel.hidden=name!==key;if(remember)try{global.localStorage?.setItem(TAB_KEY,key);}catch(error){}if(key==='ledscreen')renderScreens();}
 function screenRows(){let list=identities;if(typeof list==='function'){try{list=list();}catch(error){list=[];}}return Array.isArray(list)?list:[];}
 function renderScreens(){
  if(activeTab!=='ledscreen'||destroyed)return;const oc=checker(),list=screenRows(),rows=[];
  for(const item of list.slice(0,SCREEN_ROWS)){const width=Math.round(Number(item?.width)||0),height=Math.round(Number(item?.height)||0),name=String(item?.name||item?.label||'Screen');
   const lines=Array.isArray(item?.lines)?item.lines:[name,width+' × '+height+' px'],li=make('li');li.append(make('strong',null,name));
   if(typeof oc?.labelText==='function'){const text=oc.labelText(value,lines,{outputX:item.outputX,outputY:item.outputY,inputX:item.inputX,inputY:item.inputY,nativeWidth:width,nativeHeight:height,names:item.names});
    const badge=textOn(value)?[text.badgeName,text.badgeSize].filter(Boolean).join(' · ')||'No badge text':'Badge text off';
    li.append(make('span',null,badge),make('span',null,value.coordinates.label&&text.coordLines.length?text.coordLines.join(' / '):'Coordinates off'));}
   rows.push(li);}
  screenList.replaceChildren(...rows);
  screenNote.textContent=!list.length?'No screens from this tool yet.':list.length>SCREEN_ROWS?'Showing '+SCREEN_ROWS+' of '+list.length+' screens.':list.length+(list.length===1?' screen':' screens')+' · read only';}
 function render(forceNode,quick){for(const field of controls.values()){const next=read(field),missing=next===undefined&&!field.get;field.row.hidden=missing;if(missing)continue;const off=!enabled(field);
   if(field.type==='segmented'){const current=String(next);let focusable=false;for(const button of field.buttons){const on=button.dataset.checkerValue===current;button.setAttribute('aria-checked',String(on));button.tabIndex=on?0:-1;button.disabled=off;focusable||=on;}if(!focusable)field.buttons[0].tabIndex=0;continue;}
   const node=field.node;if(field.type==='checkbox')node.checked=!!next;else if(doc.activeElement!==node||forceNode===node)node.value=String(next??'');node.disabled=off;
   if(field.output)field.output.textContent=format(field.fmt,Number(next));}
  for(const [span,fn]of summaries){try{span.textContent=fn(value);}catch(error){span.textContent='';}}
  const tile=value.tile||{};overview.textContent=presetName(value,checker()?.colorPresets||FALLBACK_PRESETS)+' · '+({auto:'Auto tiles',cabinets:'Cabinets',custom:'Custom tiles'}[tile.mode]||'Auto tiles');
  if(!quick)renderScreens();
 }
 function publish(path,forceNode){const previous=copy(publishedValue),signature=JSON.stringify(value);if(signature===lastEmitted){status.textContent='';status.hidden=true;return;}
  try{opts.onChange?.(copy(value),{path});lastEmitted=JSON.stringify(value);publishedValue=copy(value);status.textContent='';status.hidden=true;}
  catch(error){value=previous;publishedValue=copy(previous);lastEmitted=JSON.stringify(previous);render(forceNode);status.textContent=error?.message||'Choose a larger tile size.';status.hidden=false;}
 }
 function apply(field,next,node,commit){let candidate=copy(value);if(field.set)candidate=field.set(candidate,next)||candidate;else set(candidate,field.path,next);
  value=normalize(candidate);render(commit?node:null,!commit);
  // Range/color drags and numeric typing stay local until the gesture commits.
  // A 546-target chase must not serialize and publish on every input event.
  if(commit)publish(field.publish||field.path,node);
 }
 function changed(event){const node=event.target,path=node?.dataset?.checkerPath,field=controls.get(path);if(!field||field.type==='segmented'||destroyed||node.disabled)return;
  if(event.type==='input'&&(field.type==='checkbox'||field.type==='select'))return;
  const next=field.type==='checkbox'?node.checked:field.type==='number'||field.type==='range'?Number(node.value):node.value;
  if((field.type==='number'||field.type==='range')&&(node.value===''||!Number.isFinite(next))){if(event.type==='change')render(node);return;}
  apply(field,next,node,event.type==='change');
 }
 function segment(button){const field=controls.get(button?.dataset?.checkerPath);if(!field||field.type!=='segmented'||destroyed||button.disabled)return;apply(field,button.dataset.checkerValue,button,true);}
 function keys(event){const target=event.target;if(destroyed||!target)return;const step={ArrowLeft:-1,ArrowUp:-1,ArrowRight:1,ArrowDown:1}[event.key],edge=event.key==='Home'||event.key==='End';if(!step&&!edge)return;
  if(target.dataset?.checkerTab){if(event.key==='ArrowUp'||event.key==='ArrowDown')return;event.preventDefault();const index=tabs.indexOf(target),next=edge?(event.key==='Home'?0:tabs.length-1):(index+step+tabs.length)%tabs.length;selectTab(tabs[next].dataset.checkerTab,true);return;}
  if(target.dataset?.checkerValue!=null){const field=controls.get(target.dataset.checkerPath);if(!field||field.type!=='segmented')return;const list=field.buttons.filter(button=>!button.disabled);if(!list.length)return;event.preventDefault();
   const index=list.indexOf(target),next=list[edge?(event.key==='Home'?0:list.length-1):(index+step+list.length)%list.length];segment(next);next.focus();}
 }
 function disarm(){if(!armTimer)return;global.clearTimeout?.(armTimer);armTimer=0;reset.textContent='Reset to LED template';reset.removeAttribute('aria-describedby');if(status.dataset.confirm){status.textContent='';status.hidden=true;delete status.dataset.confirm;}}
 root.addEventListener('input',changed);root.addEventListener('change',changed);root.addEventListener('keydown',keys);
 root.addEventListener('click',event=>{const button=event.target?.closest?.('button');if(!button||!root.contains(button))return;if(button.dataset.checkerTab)selectTab(button.dataset.checkerTab,false);else if(button.dataset.checkerValue!=null)segment(button);});
 // Reset asks once: the first press arms it, the second publishes the LED template.
 reset.addEventListener('click',()=>{if(destroyed)return;const oc=checker();
  if(!armTimer){armTimer=global.setTimeout?.(disarm,6000)||1;reset.textContent='Confirm reset to LED template';status.id||=uid();reset.setAttribute('aria-describedby',status.id);status.dataset.confirm='1';status.textContent='Press again to replace the current look with the LED template.';status.hidden=false;return;}
  disarm();{const keep={};for(const key of ['ribbon','shape','rim','credit'])if(value.canvas?.[key])keep[key]=value.canvas[key];const next=typeof oc?.templateSettings==='function'?oc.templateSettings():oc?.defaultSettings?.()||{};value=normalize({...next,canvas:{...next.canvas,...keep}});}render();publish('reset');}); // the look goes back to the template; the user's own seal name stays
 reset.addEventListener('blur',disarm);reset.addEventListener('keydown',event=>{if(event.key==='Escape'&&armTimer){event.preventDefault();disarm();}});
 selectTab(activeTab,false,false);
 render();return{update(next){if(destroyed)return;const incoming=normalize(next),signature=JSON.stringify(incoming);if(signature!==lastEmitted||JSON.stringify(value)===lastEmitted){value=incoming;publishedValue=copy(incoming);lastEmitted=signature;}render();},
  setIdentities(list){if(destroyed)return;identities=list;renderScreens();},
  destroy(){if(destroyed)return;destroyed=true;disarm();root.remove();}};
}
global.ShowaveCheckerControls=Object.freeze({mount});
})(typeof window==='undefined'?globalThis:window);
