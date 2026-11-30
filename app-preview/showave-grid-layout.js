/* Shared screen arrangement. Millimetres, composition pixels and output pixels
   are separate authored spaces. Reading this module never publishes or applies a layout. */
/* Blank panels (2026-11-26). A screen keeps its outer size (cols x rows cabinets) while some of its panels are left
   out: a 20 x 3 screen with one panel out at each end of its top row has 58 panels and is still 20 wide and 3 high.
     card.blanks        [{column,row}]: the cabinet positions with no panel, counted from the top left of the
                        screen, from 0. Kept inside the grid, each once, row by row. Nothing else lists them.
     card.cabinetRects  one entry for each panel that is there, so cabinetRects.length is the real number of panels.
     card.cols, .rows, .raster, .physical, .output   the full grid and the full size; blanks never change them.
   setBlanks(record,cardId,[{column,row}]) writes the list and rebuilds cabinetRects; a screen keeps at least one
   panel. panelCount(card) gives {across,down,total,blank,active}. */
(function(global){
'use strict';
const SCHEMA='showave-grid-layout.v2',MAX_CARDS=128;
const clone=value=>value==null?value:JSON.parse(JSON.stringify(value));
const number=value=>value==null||value===''?null:Number.isFinite(Number(value))?Number(value):null;
const positive=value=>{const n=number(value);return n>0?n:null;};
const integer=(value,fallback=1)=>{const n=number(value);return n>0?Math.max(1,Math.round(n)):fallback;};
const id=value=>String(value==null?'':value).trim();
const parse=value=>{try{return typeof value==='string'?JSON.parse(value):value;}catch(error){return null;}};
const list=value=>Array.isArray(value)?value:[];
const frameVertices=(x,y,w,h,rotation=0)=>{
  if(![x,y,w,h].every(Number.isFinite)||w<=0||h<=0)return null;
  const angle=rotation*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle),cx=x+w/2,cy=y+h/2;
  return [[-w/2,-h/2],[w/2,-h/2],[w/2,h/2],[-w/2,h/2]].map(([dx,dy])=>({x:cx+dx*c-dy*s,y:cy+dx*s+dy*c}));
};
function vertices(value){return Array.isArray(value)&&value.length>=3&&value.length<=256&&value.every(p=>number(p?.x)!=null&&number(p?.y)!=null)?value.map(p=>({x:Number(p.x),y:Number(p.y)})):null;}
function vertexBounds(value){if(!value?.length)return null;const xs=value.map(p=>p.x),ys=value.map(p=>p.y);return{x:Math.min(...xs),y:Math.min(...ys),w:Math.max(...xs)-Math.min(...xs),h:Math.max(...ys)-Math.min(...ys)};}
function placement(raw,raster){
  const value=raw||{},points=vertices(value.vertices),bounds=vertexBounds(points);
  const widthPx=positive(value.widthPx)??bounds?.w??raster?.widthPx??null,heightPx=positive(value.heightPx)??bounds?.h??raster?.heightPx??null;
  const xPx=number(value.xPx)??bounds?.x??0,yPx=number(value.yPx)??bounds?.y??0,rotationDeg=number(value.rotationDeg)??0;
  return{xPx,yPx,widthPx,heightPx,rotationDeg,vertices:points||frameVertices(xPx,yPx,widthPx,heightPx,rotationDeg)};
}
function cleanBlanks(value,cols,rows){ // inside the grid, each position once, row by row
  const seen=new Set(),out=[];for(const p of list(value)){const column=Number(p?.column),row=Number(p?.row),key=column+','+row;
    if(!Number.isInteger(column)||!Number.isInteger(row)||column<0||row<0||column>=cols||row>=rows||seen.has(key))continue;seen.add(key);out.push({column,row});}
  return out.sort((a,b)=>a.row-b.row||a.column-b.column);
}
function normalizeCard(raw,layoutId,index){
  const r=raw||{},cardId=id(r.id||r.screenId)||'manual-'+(index+1),cab=r.cabinet||{};
  const cabinet={widthMm:positive(cab.widthMm??r.cabinetW),heightMm:positive(cab.heightMm??r.cabinetH),pixelsW:positive(cab.pixelsW??r.pixelsW),pixelsH:positive(cab.pixelsH??r.pixelsH)};
  const cols=integer(r.cols),rows=integer(r.rows),gapMm=Math.max(0,number(r.gapMm??r.gap)??0);
  const raster={widthPx:positive(r.raster?.widthPx)??(cabinet.pixelsW?cols*cabinet.pixelsW:null),heightPx:positive(r.raster?.heightPx)??(cabinet.pixelsH?rows*cabinet.pixelsH:null)};
  const physical={xMm:number(r.physical?.xMm),yMm:number(r.physical?.yMm),widthMm:positive(r.physical?.widthMm)??(cabinet.widthMm?cols*cabinet.widthMm+Math.max(0,cols-1)*gapMm:null),heightMm:positive(r.physical?.heightMm)??(cabinet.heightMm?rows*cabinet.heightMm+Math.max(0,rows-1)*gapMm:null),rotationDeg:number(r.physical?.rotationDeg)??0};
  {const tilt=number(r.physical?.tiltDeg);if(tilt)physical.tiltDeg=Math.max(-90,Math.min(90,tilt));} // tilt: kept only when set
  const cabinetRects=list(r.cabinetRects).filter(rect=>[rect.x,rect.y,rect.w,rect.h].every(v=>number(v)!=null)&&rect.w>0&&rect.h>0).slice(0,6400).map(rect=>({...clone(rect),x:Number(rect.x),y:Number(rect.y),w:Number(rect.w),h:Number(rect.h),column:Math.max(0,integer(Number(rect.column)+1)-1),row:Math.max(0,integer(Number(rect.row)+1)-1)}));
  return{...clone(r),id:cardId,mapperSliceId:id(r.mapperSliceId)||layoutId+'::screen:'+cardId,name:String(r.name??r.label??('Screen '+String(index+1).padStart(3,'0'))).trim().slice(0,256)||'Screen',enabled:r.enabled!==false,
    panelType:['standard','mesh','custom'].includes(r.panelType)?r.panelType:r.isTransparent||/mesh|transparent/i.test(r.screenType||'')?'mesh':'standard',description:String(r.description||'').slice(0,1000),
    cabinet,cols,rows,gapMm,raster,physical,input:r.input?placement(r.input):null,output:placement(r.output,raster),cabinetRects,blanks:cleanBlanks(r.blanks,cols,rows)};
}
function normalizeLayout(record,value){
  if(value?.schema!==SCHEMA||Number(value.version)!==2)throw new Error('Unsupported shared screen layout schema.');
  if(!Array.isArray(value.cards)||value.cards.length>MAX_CARDS)throw new RangeError('A layout supports up to '+MAX_CARDS+' screens.');
  const layoutId=id(record.id||value.layoutId);if(!layoutId)throw new Error('A stable layout ID is required.');
  const seen=new Set(),cards=value.cards.map((r,index)=>normalizeCard(r,layoutId,index));for(const card of cards){if(seen.has(card.id))throw new Error('Duplicate screen ID: '+card.id);seen.add(card.id);}
  return{...clone(value),schema:SCHEMA,version:2,layoutId,cards,origin:clone(value.origin)||{kind:'authored'}};
}
function skipCells(layout){
  const set=new Set();for(const text of [layout.virtualTiles,layout.layoutSpacerTiles])for(const token of String(text||'').split(/[\s,;]+/)){
    const match=token.match(/^([a-z]+)(\d+)$/i);if(!match)continue;let column=0;for(const letter of match[1].toUpperCase())column=column*26+letter.charCodeAt(0)-64;set.add((column-1)+','+(Number(match[2])-1));
  }return set;
}
function uniformRects(card,skip=new Set()){
  if(!(card.cabinet.pixelsW>0&&card.cabinet.pixelsH>0)||card.cols*card.rows>6400)return [];
  const blanks=new Set(list(card.blanks).map(p=>p.column+','+p.row)),out=[];
  for(let row=0;row<card.rows;row++)for(let column=0;column<card.cols;column++)if(!blanks.has(column+','+row)&&!skip.has((column+(card.legacy?.xOffset||0))+','+(row+(card.legacy?.yOffset||0))))out.push({column,row,x:column*card.cabinet.pixelsW,y:row*card.cabinet.pixelsH,w:card.cabinet.pixelsW,h:card.cabinet.pixelsH,
    xMm:card.cabinet.widthMm?column*(card.cabinet.widthMm+card.gapMm):null,yMm:card.cabinet.heightMm?row*(card.cabinet.heightMm+card.gapMm):null,widthMm:card.cabinet.widthMm,heightMm:card.cabinet.heightMm,zoneId:card.id,zoneName:card.name,panelType:card.panelType});
  return out;
}
function legacyCard(record,manual,zone,index,rootRects,hasRects,skip){
  const r=manual||{},z=zone||{},cardId=id(z.screenId||r.id||r.screenId)||'manual-'+(index+1),cw=positive(z.panelW??r.cabinetW??record.cabinetW),ch=positive(z.panelH??r.cabinetH??record.cabinetH),pw=positive(z.pixelsW??r.pixelsW??record.pixelsW),ph=positive(z.pixelsH??r.pixelsH??record.pixelsH);
  const cols=integer(z.cols??r.cols??record.cols),rows=integer(z.rows??r.rows??record.rows),gapMm=Math.max(0,number(z.gapMm??r.gap??record.gridLayout?.gap)??0),ox=number(z.xOffset)??0,oy=number(z.yOffset)??0;
  const xMm=number(z.xMm)??(zone&&cw?ox*(cw+gapMm):zone?null:0),yMm=number(z.yMm)??(zone&&ch?oy*(ch+gapMm):zone?null:0),xPx=number(z.xPx)??(pw?ox*pw:0),yPx=number(z.yPx)??(ph?oy*ph:0);
  const card=normalizeCard({id:cardId,mapperSliceId:r.mapperSliceId||z.mapperSliceId,name:z.label??r.label??record.name,enabled:zone?true:r.enabled!==false,panelType:z.panelType??r.panelType,isTransparent:z.isTransparent,screenType:z.screenType,description:z.description??r.description??record.panelDescription,cabinet:{widthMm:cw,heightMm:ch,pixelsW:pw,pixelsH:ph},cols,rows,gapMm,
    physical:{xMm,yMm,widthMm:z.widthMm,heightMm:z.heightMm,rotationDeg:z.rotationDeg||0},output:{xPx,yPx,widthPx:pw?cols*pw:null,heightPx:ph?rows*ph:null},input:r.input||z.input||null,
    legacy:{xOffset:ox,yOffset:oy,position:r.position||z.position||'center',vAlign:r.vAlign||z.vAlign||'center',numberOffset:z.numberOffset??r.offset??0,source:clone(z)},cabinetRects:[]},id(record.id),index);
  if(hasRects){
    const matching=rootRects.filter(rect=>zone?id(rect.zoneId)===id(z.screenId):!id(rect.zoneId)||id(rect.zoneId)===cardId);
    card.cabinetRects=matching.map(rect=>({...clone(rect),x:Number(rect.x)-xPx,y:Number(rect.y)-yPx,column:Number(rect.column)-(zone?ox:0),row:Number(rect.row)-(zone?oy:0),sourceColumn:Number(rect.column),sourceRow:Number(rect.row),xMm:number(rect.xMm)==null?null:Number(rect.xMm)-(xMm||0),yMm:number(rect.yMm)==null?null:Number(rect.yMm)-(yMm||0),zoneId:card.id,zoneName:card.name}));
  }else card.cabinetRects=uniformRects(card,skip);
  const active=new Set(card.cabinetRects.map(rect=>rect.column+','+rect.row));card.blanks=[];
  if(cols*rows<=6400)for(let row=0;row<rows;row++)for(let column=0;column<cols;column++)if(!active.has(column+','+row))card.blanks.push({column,row});
  return card;
}
function read(record){
  if(!record||typeof record!=='object'||!id(record.id))throw new Error('A record with a stable layout ID is required.');
  if(record.screenLayout)return normalizeLayout(record,record.screenLayout);
  const form=record.gridLayout||{},manual=list(parse(form.mixedManualZones)),zones=list(parse(form.mixedZoneData)),rootRects=list(record.cabinetRects),hasRects=Array.isArray(record.cabinetRects),skip=skipCells(form),usedManual=new Set(),cards=[];
  if(zones.length){
    const enabled=manual.map((value,index)=>({value,index})).filter(item=>item.value.enabled!==false);
    zones.forEach((zone,index)=>{const exact=manual.findIndex(value=>id(value.id||value.screenId)&&id(value.id||value.screenId)===id(zone.screenId)),match=exact>=0?{value:manual[exact],index:exact}:enabled[index];if(match)usedManual.add(match.index);cards.push(legacyCard(record,match?.value,zone,index,rootRects,hasRects,skip));});
    manual.forEach((value,index)=>{if(usedManual.has(index))return;const raw={...value,enabled:false};let candidate=id(raw.id||raw.screenId)||'manual-'+(index+1);if(cards.some(card=>card.id===candidate))candidate='legacy-disabled:'+(index+1);raw.id=candidate;const card=legacyCard(record,raw,null,cards.length,[],false,new Set());card.cabinetRects=[];card.origin={kind:value.enabled===false?'legacy-disabled':'legacy-unapplied'};cards.push(card);});
  }else if(form.mixedLayoutOn===true||form.mixedLayoutOn==='true'){
    manual.forEach((value,index)=>cards.push(legacyCard(record,value,null,index,rootRects,hasRects,skip)));
  }else{
    const matches=manual.length===1&&['cols','rows','pixelsW','pixelsH'].every(key=>Number(manual[0][key])===Number(record[key]));
    cards.push(legacyCard(record,matches?manual[0]:{id:'manual-1',label:record.name,enabled:true},null,0,rootRects,hasRects,skip));
  }
  return normalizeLayout(record,{schema:SCHEMA,version:2,layoutId:id(record.id),cards,origin:{kind:'legacy-aggregate',aggregateSliceId:id(record.id),nativeApplied:false}});
}
function importRecord(record){return{...clone(record),screenLayout:read(record)};}
function edit(record,mutator){const next=importRecord(record);mutator(next.screenLayout);next.screenLayout=normalizeLayout(next,next.screenLayout);return next;}
function cardAt(layout,cardId){const card=layout.cards.find(item=>item.id===id(cardId));if(!card)throw new Error('Unknown screen ID: '+cardId);return card;}
function newId(){return 'grid-screen:'+(global.crypto?.randomUUID?.()||Date.now().toString(36)+'-'+Math.random().toString(36).slice(2));}
function add(record,patch={}){return edit(record,layout=>{
  if(layout.cards.length>=MAX_CARDS)throw new RangeError('A layout supports up to '+MAX_CARDS+' screens.');
  const cardId=id(patch.id)||newId();if(layout.cards.some(card=>card.id===cardId))throw new Error('Duplicate screen ID: '+cardId);
  let name=patch.name;if(name==null){let n=1;do{name='Screen '+String(n++).padStart(3,'0');}while(layout.cards.some(card=>card.name.toLowerCase()===name.toLowerCase()));}
  const card=normalizeCard({...clone(patch),id:cardId,name,physical:{xMm:0,yMm:0,...patch.physical}},layout.layoutId,layout.cards.length);if(!Array.isArray(patch.cabinetRects))card.cabinetRects=uniformRects(card);layout.cards.push(card);
});}
const CLIPBOARD_SCHEMA='showave-grid-screen-clipboard';
function copyCards(record,cardIds){
  const layout=read(record),ids=[...new Set(Array.isArray(cardIds)?cardIds:[cardIds])];if(!ids.length)throw new Error('Choose a Screen to copy.');
  const cards=ids.map(cardId=>clone(cardAt(layout,cardId)));const payload={schema:CLIPBOARD_SCHEMA,version:1,sourceLayoutId:layout.layoutId,cards};validateClipboard(payload);return payload;
}
function validateClipboard(payload){
  if(!payload||payload.schema!==CLIPBOARD_SCHEMA||payload.version!==1||!Array.isArray(payload.cards)||!payload.cards.length||payload.cards.length>MAX_CARDS||payload.cards.some(card=>!card||typeof card!=='object'||Array.isArray(card)||!id(card.id)||!id(card.mapperSliceId)))throw new Error('Copy a Screen in Grid Tool or shared Mapper arrangement before pasting.');
  if(payload.cards.reduce((sum,card)=>sum+list(card?.cabinetRects).length,0)>6400||JSON.stringify(payload).length>2000000)throw new RangeError('The copied Screens exceed the supported clipboard size. Copy fewer Screens.');
  return payload;
}
function canPasteCards(payload){try{validateClipboard(payload);return true;}catch(error){return false;}}
function copyName(cards,sourceName){
  const base=String(sourceName||'Screen').trim().replace(/(?: copy)+$/i,'').replace(/\s+\d{3,}$/,'')||'Screen';let n=0;
  for(const card of cards){const name=String(card.name||'');if(name.toLowerCase().startsWith(base.toLowerCase()+' ')){const suffix=name.slice(base.length+1);if(/^\d{3,}$/.test(suffix))n=Math.max(n,Number(suffix));}}
  return base+' '+String(n+1).padStart(3,'0');
}
function pasteCards(record,payload,options={}){
  validateClipboard(payload);const next=importRecord(record),layout=next.screenLayout;if(layout.cards.length+payload.cards.length>MAX_CARDS)throw new RangeError('A layout supports up to '+MAX_CARDS+' Screens.');
  const gapMm=Number(options.gapMm??500),gapPx=Number(options.gapPx??0);if(!Number.isFinite(gapMm)||gapMm<0||!Number.isFinite(gapPx)||gapPx<0)throw new RangeError('Copy spacing must be zero or positive.');
  const existing=layout.cards.slice(),copies=[];
  for(const raw of payload.cards){let cardId;do{cardId=newId();}while(layout.cards.some(card=>card.id===cardId||card.mapperSliceId===layout.layoutId+'::screen:'+cardId));const name=copyName(layout.cards,raw.name),card=normalizeCard({...clone(raw),id:cardId,mapperSliceId:layout.layoutId+'::screen:'+cardId,name,copySourceMapperSliceId:id(raw.mapperSliceId),copySourceLayoutId:id(payload.sourceLayoutId),copySourceCardId:id(raw.id)},layout.layoutId,layout.cards.length);
    card.legacy={...card.legacy};for(const key of ['xOffset','yOffset','logicalCols','logicalRows'])delete card.legacy[key];
    if(card.legacy.source)card.legacy.source={...card.legacy.source,screenId:cardId,label:name};
    for(const rect of card.cabinetRects){rect.zoneId=cardId;rect.zoneName=name;}
    layout.cards.push(card);copies.push(card);
  }
  // Only new Screens move. Their input crop remains identical to the source.
  for(const [space,gap]of [['physical',gapMm],['output',gapPx]]){
    const bounds=card=>{try{return spaceBounds(card,space);}catch(error){return null;}},prior=existing.map(bounds).filter(Boolean),moving=copies.map(bounds).filter(Boolean);if(!moving.length)continue;
    const minX=Math.min(...moving.map(box=>box.x)),minY=Math.min(...moving.map(box=>box.y)),right=prior.length?Math.max(...prior.map(box=>box.x+box.w))+gap:Math.max(0,minX),dx=right-minX,dy=space==='output'?Math.max(0,-minY):0;
    for(const card of copies)if(bounds(card))translatedCard(card,space,dx,dy);
  }
  return next;
}
function duplicate(record,cardIds,options={}){return pasteCards(record,copyCards(record,cardIds),options);}
function rename(record,cardId,name){if(!String(name||'').trim())throw new Error('Enter a screen name.');return edit(record,layout=>{const card=cardAt(layout,cardId);card.name=String(name).trim().slice(0,256);for(const rect of card.cabinetRects)rect.zoneName=card.name;});}
function setEnabled(record,cardId,enabled){return edit(record,layout=>{cardAt(layout,cardId).enabled=!!enabled;});}
function remove(record,cardId){return edit(record,layout=>{cardAt(layout,cardId);layout.cards=layout.cards.filter(card=>card.id!==id(cardId));});}
function requirePositive(value,key,integerOnly=false){const n=Number(value);if(!Number.isFinite(n)||n<=0||(integerOnly&&!Number.isInteger(n)))throw new RangeError('Enter a positive '+(integerOnly?'whole number for ':'value for ')+key+'.');return n;}
function setCabinet(record,cardId,patch={},options={}){return edit(record,layout=>{
  const card=cardAt(layout,cardId),cab=patch.cabinet||{};
  for(const key of ['widthMm','heightMm','pixelsW','pixelsH'])if(Object.prototype.hasOwnProperty.call(cab,key))card.cabinet[key]=requirePositive(cab[key],key,key.startsWith('pixels'));
  for(const key of ['cols','rows'])if(Object.prototype.hasOwnProperty.call(patch,key)){const n=requirePositive(patch[key],key,true);if(n>80)throw new RangeError('At most 80 cabinets fit on either grid axis.');card[key]=n;}
  if(card.cols*card.rows>6400)throw new RangeError('At most 6400 cabinets fit in one screen.');
  if(Object.prototype.hasOwnProperty.call(patch,'gapMm')){const gap=Number(patch.gapMm);if(!Number.isFinite(gap)||gap<0)throw new RangeError('Cabinet gap must be zero or positive millimetres.');card.gapMm=gap;}
  if(patch.panelType!=null){if(!['standard','mesh','custom'].includes(patch.panelType))throw new Error('Choose Standard, Mesh or Custom panels.');card.panelType=patch.panelType;}
  if(patch.description!=null)card.description=String(patch.description).slice(0,1000);
  card.raster={widthPx:card.cabinet.pixelsW?card.cols*card.cabinet.pixelsW:null,heightPx:card.cabinet.pixelsH?card.rows*card.cabinet.pixelsH:null};
  card.physical.widthMm=card.cabinet.widthMm?card.cols*card.cabinet.widthMm+Math.max(0,card.cols-1)*card.gapMm:null;
  card.physical.heightMm=card.cabinet.heightMm?card.rows*card.cabinet.heightMm+Math.max(0,card.rows-1)*card.gapMm:null;
  const oldRects=new Map(card.cabinetRects.map(rect=>[rect.column+','+rect.row,rect]));
  card.cabinetRects=uniformRects(card).map(rect=>({...clone(oldRects.get(rect.column+','+rect.row)),...rect}));
  if(options.fitOutput)card.output=placement({xPx:card.output.xPx,yPx:card.output.yPx,widthPx:card.raster.widthPx,heightPx:card.raster.heightPx,rotationDeg:card.output.rotationDeg},card.raster);
});}
// Blank panels: the screen keeps its size and its other panels; only the list of missing ones and the cabinets drawn from it change.
function setBlanks(record,cardId,blanks){return edit(record,layout=>{
  const card=cardAt(layout,cardId),next=cleanBlanks(blanks,card.cols,card.rows);
  if(next.length>=card.cols*card.rows)throw new RangeError('A screen keeps at least one panel. Remove the screen instead.');
  card.blanks=next;const oldRects=new Map(card.cabinetRects.map(rect=>[rect.column+','+rect.row,rect]));
  card.cabinetRects=uniformRects(card).map(rect=>({...clone(oldRects.get(rect.column+','+rect.row)),...rect}));
});}
function panelCount(card){const total=card.cols*card.rows,blank=cleanBlanks(card.blanks,card.cols,card.rows).length;return{across:card.cols,down:card.rows,total,blank,active:total-blank};}
function rejectUnits(patch,keys){for(const key of keys)if(Object.prototype.hasOwnProperty.call(patch,key))throw new Error('Coordinate spaces are separate; '+key+' is not valid for this placement.');}
function setPhysicalPlacement(record,cardId,patch={}){rejectUnits(patch,['xPx','yPx','widthPx','heightPx','vertices']);return edit(record,layout=>{const card=cardAt(layout,cardId);for(const key of ['xMm','yMm','rotationDeg','tiltDeg'])if(Object.prototype.hasOwnProperty.call(patch,key)){const n=number(patch[key]);if(n==null)throw new Error('Enter a finite value for '+key+'.');
  // Tilt (2026-11-17): how far the screen leans, forward positive, -90 to 90 degrees. Kept only when it is not zero, so layouts without it are unchanged.
  if(key==='tiltDeg'){if(n<-90||n>90)throw new Error('Tilt is between -90 and 90 degrees.');if(n)card.physical.tiltDeg=n;else delete card.physical.tiltDeg;}else card.physical[key]=n;}});}
function setPixelPlacement(record,cardId,patch,space){rejectUnits(patch,['xMm','yMm','widthMm','heightMm']);return edit(record,layout=>{
  const card=cardAt(layout,cardId),old=card[space]||placement({},card.raster),next={...old,...clone(patch)};
  for(const key of ['xPx','yPx','widthPx','heightPx','rotationDeg'])if(Object.prototype.hasOwnProperty.call(patch,key)&&number(patch[key])==null)throw new Error('Enter a finite value for '+key+'.');
  if(Object.prototype.hasOwnProperty.call(patch,'vertices')){if(!vertices(patch.vertices))throw new Error('Mapped vertices must contain finite pixel coordinates.');const bounds=vertexBounds(patch.vertices);Object.assign(next,{xPx:bounds.x,yPx:bounds.y,widthPx:bounds.w,heightPx:bounds.h});}
  else if(Object.keys(patch).some(key=>['widthPx','heightPx','rotationDeg'].includes(key)))next.vertices=null;
  else if(old.vertices&&(Object.prototype.hasOwnProperty.call(patch,'xPx')||Object.prototype.hasOwnProperty.call(patch,'yPx'))){const dx=next.xPx-old.xPx,dy=next.yPx-old.yPx;next.vertices=old.vertices.map(point=>({x:point.x+dx,y:point.y+dy}));}
  if(!(next.widthPx>0&&next.heightPx>0))throw new RangeError('Pixel placement width and height must be positive.');card[space]=placement(next,card.raster);
});}
const setOutputPlacement=(record,cardId,patch)=>setPixelPlacement(record,cardId,patch||{},'output');
const setInputPlacement=(record,cardId,patch)=>setPixelPlacement(record,cardId,patch||{},'input');
function spaceBounds(card,space){
  if(space==='physical'){const p=card.physical;if(![p.xMm,p.yMm,p.widthMm,p.heightMm].every(Number.isFinite))throw new Error('Enter physical cabinet dimensions and placement before arranging millimetres.');return vertexBounds(frameVertices(p.xMm,p.yMm,p.widthMm,p.heightMm,p.rotationDeg));}
  if(space!=='output'&&space!=='input')throw new Error('Choose physical, input or output coordinates.');const p=card[space];if(!p?.vertices)throw new Error('This screen has no '+space+' pixel placement.');return vertexBounds(p.vertices);
}
function translatedCard(card,space,dx,dy){
  if(space==='physical'){card.physical.xMm+=dx;card.physical.yMm+=dy;return;}
  const p=card[space];p.xPx+=dx;p.yPx+=dy;p.vertices=p.vertices.map(point=>({x:point.x+dx,y:point.y+dy}));
}
function align(record,cardIds,options={}){const space=options.space||'physical',edge=options.edge||'left';return edit(record,layout=>{
  const selected=[...new Set(cardIds||[])].map(cardId=>cardAt(layout,cardId));if(selected.length<2)return;
  const boxes=selected.map(card=>spaceBounds(card,space)),minX=Math.min(...boxes.map(b=>b.x)),maxX=Math.max(...boxes.map(b=>b.x+b.w)),minY=Math.min(...boxes.map(b=>b.y)),maxY=Math.max(...boxes.map(b=>b.y+b.h));
  if(!['left','right','top','bottom','centerX','centerY'].includes(edge))throw new Error('Choose an alignment edge or centre.');
  selected.forEach((card,index)=>{const b=boxes[index];const dx=edge==='left'?minX-b.x:edge==='right'?maxX-b.x-b.w:edge==='centerX'?(minX+maxX)/2-b.x-b.w/2:0,dy=edge==='top'?minY-b.y:edge==='bottom'?maxY-b.y-b.h:edge==='centerY'?(minY+maxY)/2-b.y-b.h/2:0;translatedCard(card,space,dx,dy);});
});}
function arrange(record,movingIds,anchorId,options={}){const space=options.space||'physical',side=options.side||'right';if(space==='physical')rejectUnits(options,['gapPx']);else rejectUnits(options,['gapMm']);const gap=Number(space==='physical'?options.gapMm??0:options.gapPx??0);if(!Number.isFinite(gap)||gap<0)throw new Error('Arrangement gap must be zero or positive.');return edit(record,layout=>{
  let anchor=cardAt(layout,anchorId);if(!['left','right','above','below'].includes(side))throw new Error('Choose left, right, above or below.');
  for(const cardId of [...new Set(Array.isArray(movingIds)?movingIds:[movingIds])]){const card=cardAt(layout,cardId);if(card.id===anchor.id)continue;const a=spaceBounds(anchor,space),b=spaceBounds(card,space),alignment=options.align||'start',factor=alignment==='center'?.5:alignment==='end'?1:0;
    const x=side==='right'?a.x+a.w+gap:side==='left'?a.x-b.w-gap:a.x+(a.w-b.w)*factor,y=side==='below'?a.y+a.h+gap:side==='above'?a.y-b.h-gap:a.y+(a.h-b.h)*factor;translatedCard(card,space,x-b.x,y-b.y);anchor=card;
  }
});}
// The main screen as the Grid Tool marks it: the card set as main, else one named centre/main/middle, else the only centred
// screen, else the largest; every section of its wall counts. The output checker's seal labels it MAIN SCREEN.
function mainCards(cards){const on=(cards||[]).filter(c=>c&&c.enabled!==false);let main=on.find(c=>c.mainScreen===true)||on.find(c=>/cent(re|er)|main|middle/i.test(String(c.wallName||'')+' '+c.name));
 if(!main){const centred=on.filter(c=>(c.legacy?.position||'center')==='center');if(centred.length===1)main=centred[0];}
 if(!main&&on.length)main=on.reduce((a,b)=>(b.output?.widthPx||0)*(b.output?.heightPx||0)>(a.output?.widthPx||0)*(a.output?.heightPx||0)?b:a);
 const wall=main?String(main.wallName||'').trim():'';return new Set(on.filter(c=>c===main||wall&&String(c.wallName||'').trim()===wall).map(c=>c.id));}
function projectCabinetsBySlice(records){const out={};for(const [key,record]of Object.entries(records||{})){
  if(!record||typeof record!=='object')continue;const aggregateId=id(record.id||key);out[aggregateId]=clone(record);let layout;try{layout=read({...record,id:aggregateId});}catch(error){continue;}
  // read() keeps the layout fields only; colour, wall and Main come from the stored cards, as the Grid Tool keeps them
  const raws=new Map((record.screenLayout?.cards||record.cards||[]).filter(c=>c&&c.id).map(c=>[c.id,c])),extra=c=>raws.get(c.id)||{};
  const mains=mainCards(layout.cards.map(c=>({...c,mainScreen:extra(c).mainScreen===true,wallName:extra(c).wallName||''})));
  for(const card of layout.cards){if(!card.enabled)continue;const more=extra(card);out[card.mapperSliceId]={color:/^#[0-9a-f]{6}$/i.test(more.color||'')?String(more.color).toLowerCase():'',wallName:String(more.wallName||''),mainScreen:mains.has(card.id),id:card.mapperSliceId,name:card.name,layoutId:layout.layoutId,cardId:card.id,cabinetW:card.cabinet.widthMm,cabinetH:card.cabinet.heightMm,pixelsW:card.cabinet.pixelsW,pixelsH:card.cabinet.pixelsH,cols:card.cols,rows:card.rows,outputWidthPx:card.raster.widthPx,outputHeightPx:card.raster.heightPx,outputWidthMm:card.physical.widthMm,outputHeightMm:card.physical.heightMm,panelType:card.panelType,panelDescription:card.description,cabinetRects:clone(card.cabinetRects)};}
}return out;}
function mount(options){
  const opts=options||{},host=opts.host,doc=host?.ownerDocument||global.document;
  if(!host||!doc)throw new Error('A host element is required for screen arrangement.');
  if(!doc.getElementById('showave-grid-arrangement-style')){
    const style=doc.createElement('style');style.id='showave-grid-arrangement-style';style.textContent=`
      .sgl-view{font:inherit;font-size:11px;color:var(--txt,var(--ink,#d4dbe2));background:var(--bg,#101419);display:grid;gap:7px;min-width:0;padding:9px;box-sizing:border-box}
      .sgl-view *{box-sizing:border-box}.sgl-view button,.sgl-view input,.sgl-view select{font:inherit;font-size:11px;min-width:0;min-height:25px;color:inherit;border:1px solid var(--line2,var(--line,#39434e));border-radius:3px;background:var(--btn,var(--head,var(--surface,#19202a)));padding:3px 6px}
      .sgl-view button{cursor:pointer}.sgl-view button:disabled{opacity:.4;cursor:default}.sgl-view :is(button,input,select,canvas):focus-visible{outline:2px solid var(--color-accent,var(--mint,#1495ff));outline-offset:1px}
      .sgl-toolbar,.sgl-actions{display:flex;gap:5px;align-items:end;flex-wrap:wrap}.sgl-toolbar label{flex:1;min-width:150px}.sgl-view label{display:grid;gap:3px;font-size:10px;color:var(--txt-dim,var(--muted,#8d9ba8))}.sgl-toolbar button{flex:0 0 auto}
      .sgl-body{display:grid;grid-template-columns:minmax(110px,.3fr)minmax(0,1fr);gap:7px;min-width:0}.sgl-list{width:100%;min-height:230px;max-height:340px}.sgl-canvas-wrap{min-height:250px;height:340px;position:relative;border:1px solid var(--line,#35404c);overflow:hidden;background:var(--bg-stage,var(--bg,#090e14))}.sgl-canvas-wrap canvas{display:block;width:100%;height:100%;touch-action:none;cursor:default}
      .sgl-properties{display:grid;grid-template-columns:minmax(100px,1fr)repeat(2,minmax(65px,.35fr));gap:6px}.sgl-properties input{width:100%}.sgl-actions{padding-top:5px;border-top:1px solid var(--line,#35404c)}.sgl-actions label{flex:1;min-width:85px}.sgl-actions input,.sgl-actions select{width:100%}.sgl-align{display:flex;gap:4px;flex-wrap:wrap}.sgl-status{font-size:10px;line-height:1.4;min-height:15px;color:var(--txt-dim,var(--muted,#8d9ba8))}.sgl-status[data-error=true]{color:var(--danger,#ff8b9c)}
      .sgl-view.sgl-compact .sgl-body{grid-template-columns:1fr}.sgl-view.sgl-compact .sgl-list{min-height:70px;height:85px}.sgl-view.sgl-compact .sgl-canvas-wrap{height:230px;min-height:180px}.sgl-view.sgl-compact .sgl-properties{grid-template-columns:1fr 1fr}.sgl-view.sgl-compact .sgl-properties label:first-child{grid-column:1/-1}
    `;doc.head.append(style);
  }
  const root=doc.createElement('section');root.className='sgl-view';root.setAttribute('aria-label','Shared screen arrangement');
  root.innerHTML=`<div class="sgl-toolbar"><label>Arrange screens in<select data-sgl="space"><option value="physical">Physical layout · mm</option><option value="output">Processor layout · px</option></select></label><button type="button" data-sgl="fit" title="Fit all screens">Fit</button><button type="button" data-sgl="zoomOut" aria-label="Zoom out">−</button><button type="button" data-sgl="zoomIn" aria-label="Zoom in">+</button><button type="button" data-sgl="undo">Undo</button><button type="button" data-sgl="redo">Redo</button></div>
    <div class="sgl-body"><select class="sgl-list" data-sgl="cards" multiple size="7" aria-label="Screens to arrange"></select><div class="sgl-canvas-wrap"><canvas data-sgl="canvas" tabindex="0" aria-label="Screen arrangement. Drag screens to move them; Shift selects more screens. Drag empty space to pan, wheel to zoom, F to fit."></canvas></div></div>
    <div class="sgl-properties"><label>Screen name<input data-sgl="name" maxlength="256"></label><label><span data-sgl="xLabel">X · mm</span><input data-sgl="x" type="number" step="any"></label><label><span data-sgl="yLabel">Y · mm</span><input data-sgl="y" type="number" step="any"></label></div>
    <div class="sgl-align" role="group" aria-label="Align selected screens">${[['left','Left'],['centerX','Centre X'],['right','Right'],['top','Top'],['centerY','Centre Y'],['bottom','Bottom']].map(([edge,label])=>`<button type="button" data-align="${edge}">${label}</button>`).join('')}</div>
    <div class="sgl-actions"><label>Reference screen<select data-sgl="anchor"></select></label><label><span data-sgl="gapLabel">Gap · mm</span><input data-sgl="gap" type="number" value="0" min="0" step="any"></label><label>Align<select data-sgl="relativeAlign"><option value="start">Start</option><option value="center" selected>Centre</option><option value="end">End</option></select></label></div>
    <div class="sgl-align" role="group" aria-label="Arrange relative to reference screen">${[['left','← Left'],['above','↑ Above'],['below','↓ Below'],['right','Right →']].map(([side,label])=>`<button type="button" data-arrange="${side}">${label}</button>`).join('')}</div>
    <div class="sgl-status" data-sgl="status" role="status">Drag screens to move · Shift click to select more · Shift drag bypasses snapping</div>`;
  host.append(root);const find=key=>root.querySelector('[data-sgl="'+key+'"]'),canvas=find('canvas'),ctx=canvas.getContext('2d'),hub=opts.hub||null;
  let layoutId=id(opts.layoutId||opts.record?.id),record=clone(opts.record)||null,selected=new Set(),space=opts.space==='output'?'output':'physical',camera={zoom:1,x:20,y:20},drag=null,destroyed=false,unsubscribe=null,resizeObserver=null;
  const undoStack=[],redoStack=[];let cssWidth=500,cssHeight=340,guides=[];
  find('space').value=space;
  function status(message,error=false){find('status').textContent=message;find('status').dataset.error=String(error);}
  function layout(){return record?read(record):{cards:[]};}
  function enabledCards(){return layout().cards;}
  function getBounds(card){try{return spaceBounds(card,space);}catch(error){return null;}}
  function selectedCards(){return enabledCards().filter(card=>selected.has(card.id));}
  function union(cards){const boxes=cards.map(getBounds).filter(Boolean);return boxes.length?{x:Math.min(...boxes.map(b=>b.x)),y:Math.min(...boxes.map(b=>b.y)),w:Math.max(...boxes.map(b=>b.x+b.w))-Math.min(...boxes.map(b=>b.x)),h:Math.max(...boxes.map(b=>b.y+b.h))-Math.min(...boxes.map(b=>b.y))}:null;}
  function select(cardIds,notify=false){selected=new Set(cardIds.filter(cardId=>enabledCards().some(card=>card.id===cardId)));updateForm();draw();if(notify)opts.onSelect?.([...selected]);}
  function refreshList(){const cards=enabledCards(),listNode=find('cards'),anchor=find('anchor'),oldAnchor=anchor.value;listNode.replaceChildren();anchor.replaceChildren();
    for(const card of cards){const item=doc.createElement('option');item.value=card.id;item.textContent=card.name+(card.enabled?'':' · Excluded');item.selected=selected.has(card.id);listNode.append(item);const ref=doc.createElement('option');ref.value=card.id;ref.textContent=card.name;anchor.append(ref);}
    anchor.value=cards.some(card=>card.id===oldAnchor)?oldAnchor:cards.find(card=>!selected.has(card.id))?.id||cards[0]?.id||'';
  }
  function updateForm(){const cards=selectedCards(),single=cards.length===1,bounds=union(cards),unit=space==='physical'?'mm':'px';
    find('name').disabled=!single;find('name').value=single?cards[0].name:cards.length?cards.length+' screens selected':'';
    for(const key of ['x','y']){find(key).disabled=!bounds;const value=single?(space==='physical'?cards[0].physical[key+'Mm']:cards[0].output[key+'Px']):bounds?.[key];find(key).value=Number.isFinite(value)?String(Math.round(value*1000)/1000):'';}
    find('xLabel').textContent='X · '+unit;find('yLabel').textContent='Y · '+unit;find('gapLabel').textContent='Gap · '+unit;
    for(const option of find('cards').options)option.selected=selected.has(option.value);
    find('undo').disabled=!undoStack.length;find('redo').disabled=!redoStack.length;
  }
  function emitCommit(next,reason,before=record,history=true){
    if(!next||JSON.stringify(read(before))===JSON.stringify(read(next)))return false;
    if(hub){const latest=hub.get('grid.screens',{})?.[layoutId];if(latest&&JSON.stringify(read(latest))!==JSON.stringify(read(before))){setRecord(latest);throw new Error('This layout changed in another window. The latest version is loaded; retry your edit.');}}
    opts.validateRecord?.(next);
    if(history){undoStack.push(clone(read(before).cards));if(undoStack.length>20)undoStack.shift();redoStack.length=0;}
    const previous=record;record=clone(next);
    try{if(hub){const records=hub.get('grid.screens',{});writeScreens(hub,{...records,[layoutId]:record},'shared-layout:'+reason);}opts.onCommit?.(clone(record),reason);}catch(error){record=previous;if(history)undoStack.pop();throw error;}
    refreshList();updateForm();draw();status(reason+' · shared screen arrangement updated');return true;
  }
  function safely(operation){try{return operation();}catch(error){status(error.message||String(error),true);return false;}}
  function editSelectedTranslation(dx,dy,base=record){return edit(base,value=>{for(const cardId of selected){const card=cardAt(value,cardId);spaceBounds(card,space);translatedCard(card,space,dx,dy);}});}
  function setRecord(next,fitView=false){if(!next)return;const value=clone(next);read(value);record=value;layoutId=id(value.id);selected=new Set([...selected].filter(cardId=>read(value).cards.some(card=>card.id===cardId)));if(!selected.size&&read(value).cards.length)selected.add(read(value).cards[0].id);refreshList();updateForm();if(fitView)fit();else draw();}
  function fit(){const bounds=union(enabledCards());if(!bounds){camera={zoom:1,x:20,y:20};draw();return;}
    const scale=Math.min(Math.max(20,cssWidth-50)/Math.max(1,bounds.w),Math.max(20,cssHeight-50)/Math.max(1,bounds.h));camera={zoom:Math.max(.00001,Math.min(10000,scale)),x:(cssWidth-bounds.w*scale)/2-bounds.x*scale,y:(cssHeight-bounds.h*scale)/2-bounds.y*scale};draw();}
  function resize(){if(destroyed)return;const rect=canvas.parentElement.getBoundingClientRect();cssWidth=Math.max(180,rect.width||500);cssHeight=Math.max(160,rect.height||340);const dpr=Math.min(2,Math.max(1,global.devicePixelRatio||1));canvas.width=Math.round(cssWidth*dpr);canvas.height=Math.round(cssHeight*dpr);root.classList.toggle('sgl-compact',(host.clientWidth||700)<560);draw();}
  function polygon(card){if(space==='output')return card.output.vertices;const p=card.physical;return frameVertices(p.xMm,p.yMm,p.widthMm,p.heightMm,p.rotationDeg);}
  function draw(){if(!ctx||destroyed)return;const dpr=canvas.width/cssWidth,style=global.getComputedStyle?.(root),bg=style?.getPropertyValue('--bg-stage').trim()||style?.getPropertyValue('--bg').trim()||'#0a1017',ink=style?.getPropertyValue('--txt').trim()||'#dce5ee',accent=style?.getPropertyValue('--color-accent').trim()||style?.getPropertyValue('--mint').trim()||'#1495ff',fontFamily=style?.fontFamily||global.getComputedStyle?.(host)?.fontFamily||'sans-serif';ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,cssWidth,cssHeight);ctx.fillStyle=bg;ctx.fillRect(0,0,cssWidth,cssHeight);
    ctx.save();ctx.translate(camera.x,camera.y);ctx.scale(camera.zoom,camera.zoom);const rawStep=70/camera.zoom,power=Math.pow(10,Math.floor(Math.log10(Math.max(.0001,rawStep)))),step=[1,2,5,10].map(n=>n*power).find(n=>n>=rawStep)||power*10;
    ctx.strokeStyle='#7890aa20';ctx.lineWidth=1/camera.zoom;ctx.beginPath();const left=-camera.x/camera.zoom,top=-camera.y/camera.zoom,right=(cssWidth-camera.x)/camera.zoom,bottom=(cssHeight-camera.y)/camera.zoom;
    for(let x=Math.floor(left/step)*step;x<right;x+=step){ctx.moveTo(x,top);ctx.lineTo(x,bottom);}for(let y=Math.floor(top/step)*step;y<bottom;y+=step){ctx.moveTo(left,y);ctx.lineTo(right,y);}ctx.stroke();
    const cards=enabledCards();cards.forEach((card,index)=>{const points=polygon(card),bounds=getBounds(card);if(!points||!bounds)return;ctx.beginPath();points.forEach((point,i)=>i?ctx.lineTo(point.x,point.y):ctx.moveTo(point.x,point.y));ctx.closePath();const tint=global.ShowaveOutputChecker?.screenStyle(card.id,index)?.backgroundA||['#34202c','#203443','#30344b','#263c32'][index%4];ctx.fillStyle=tint;ctx.globalAlpha=card.enabled?.9:.35;ctx.fill();ctx.globalAlpha=1;ctx.strokeStyle=selected.has(card.id)?accent:'#8dabc0';ctx.lineWidth=(selected.has(card.id)?2:1)/camera.zoom;ctx.setLineDash(card.enabled?[]:[5/camera.zoom,4/camera.zoom]);ctx.stroke();ctx.setLineDash([]);
      if(bounds.w*camera.zoom>=45&&bounds.h*camera.zoom>=24){ctx.fillStyle=ink;ctx.font='600 '+(11/camera.zoom)+'px '+fontFamily;ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(card.name,bounds.x+bounds.w/2,bounds.y+bounds.h/2-6/camera.zoom,Math.max(1,bounds.w-10/camera.zoom));ctx.font=(9/camera.zoom)+'px system-ui,sans-serif';const size=space==='physical'?Math.round(card.physical.widthMm)+' × '+Math.round(card.physical.heightMm)+' mm':Math.round(card.raster.widthPx)+' × '+Math.round(card.raster.heightPx)+' px';ctx.fillText(size,bounds.x+bounds.w/2,bounds.y+bounds.h/2+8/camera.zoom,Math.max(1,bounds.w-10/camera.zoom));}
    });
    ctx.strokeStyle='#ef83ff';ctx.lineWidth=1/camera.zoom;ctx.setLineDash([4/camera.zoom,4/camera.zoom]);ctx.beginPath();for(const guide of guides){if(guide.axis==='x'){ctx.moveTo(guide.value,top);ctx.lineTo(guide.value,bottom);}else{ctx.moveTo(left,guide.value);ctx.lineTo(right,guide.value);}}ctx.stroke();ctx.restore();
    if(!cards.some(card=>getBounds(card))){ctx.fillStyle=ink;ctx.font='11px '+fontFamily;ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(cards.length?'Enter cabinet dimensions to view this coordinate space.':'Add a screen to begin.',cssWidth/2,cssHeight/2);}
  }
  function zoom(factor,x=cssWidth/2,y=cssHeight/2){const old=camera.zoom;camera.zoom=Math.max(.00001,Math.min(10000,old*factor));camera.x=x-(x-camera.x)*camera.zoom/old;camera.y=y-(y-camera.y)*camera.zoom/old;draw();}
  function local(event){const rect=canvas.getBoundingClientRect();return{x:event.clientX-rect.left,y:event.clientY-rect.top};}
  function world(point){return{x:(point.x-camera.x)/camera.zoom,y:(point.y-camera.y)/camera.zoom};}
  function contains(points,point){let inside=false;if(!points)return false;for(let i=0,j=points.length-1;i<points.length;j=i++){const a=points[i],b=points[j];if((a.y>point.y)!==(b.y>point.y)&&point.x<(b.x-a.x)*(point.y-a.y)/(b.y-a.y)+a.x)inside=!inside;}return inside;}
  function snapDelta(base,dx,dy,bypass){guides=[];if(bypass)return{dx,dy};const before=record;record=base;const moving=union(selectedCards()),others=enabledCards().filter(card=>!selected.has(card.id)).map(getBounds).filter(Boolean);record=before;if(!moving)return{dx,dy};
    const tolerance=6/camera.zoom;for(const axis of ['x','y']){const size=axis==='x'?'w':'h',delta=axis==='x'?dx:dy,edges=[moving[axis]+delta,moving[axis]+moving[size]/2+delta,moving[axis]+moving[size]+delta],targets=[0,...others.flatMap(b=>[b[axis],b[axis]+b[size]/2,b[axis]+b[size]])];let best=null;for(const edge of edges)for(const target of targets){const adjustment=target-edge;if(Math.abs(adjustment)<=tolerance&&(!best||Math.abs(adjustment)<Math.abs(best.adjustment)))best={adjustment,target};}if(best){if(axis==='x')dx+=best.adjustment;else dy+=best.adjustment;guides.push({axis,value:best.target});}}
    return{dx,dy};
  }
  canvas.addEventListener('pointerdown',event=>safely(()=>{if(event.button!==0||!record)return;canvas.focus();const point=local(event),where=world(point),hit=enabledCards().slice().reverse().find(card=>contains(polygon(card),where));
    if(hit){if(event.shiftKey){const ids=new Set(selected);if(ids.has(hit.id))ids.delete(hit.id);else ids.add(hit.id);select([...ids],true);if(!ids.has(hit.id))return;}else if(!selected.has(hit.id))select([hit.id],true);drag={kind:'cards',start:point,base:clone(record),moved:false,pointerId:event.pointerId};}
    else drag={kind:'pan',start:point,camera:{...camera},moved:false,pointerId:event.pointerId};canvas.setPointerCapture?.(event.pointerId);event.preventDefault();
  }));
  canvas.addEventListener('pointermove',event=>{if(!drag)return;safely(()=>{const point=local(event),dx=point.x-drag.start.x,dy=point.y-drag.start.y;drag.moved=drag.moved||Math.hypot(dx,dy)>2;if(drag.kind==='pan'){camera.x=drag.camera.x+dx;camera.y=drag.camera.y+dy;draw();return;}const delta=snapDelta(drag.base,dx/camera.zoom,dy/camera.zoom,event.shiftKey);record=editSelectedTranslation(delta.dx,delta.dy,drag.base);updateForm();draw();opts.onPreview?.(clone(record));});});
  function finishDrag(event,cancel=false){if(!drag)return;const active=drag;drag=null;guides=[];try{if(active.pointerId!=null)canvas.releasePointerCapture?.(active.pointerId);}catch(error){}if(active.kind==='cards'){if(cancel||!active.moved){record=active.base;opts.onPreview?.(clone(record));draw();updateForm();}else{const next=record;record=active.base;const ok=safely(()=>emitCommit(next,'Move screens',active.base));if(!ok){opts.onPreview?.(clone(record));draw();updateForm();}}}else draw();}
  canvas.addEventListener('pointerup',event=>finishDrag(event));canvas.addEventListener('pointercancel',event=>finishDrag(event,true));
  canvas.addEventListener('wheel',event=>{event.preventDefault();const point=local(event);zoom(event.deltaY<0?1.15:1/1.15,point.x,point.y);},{passive:false});
  canvas.addEventListener('keydown',event=>{if(event.key==='Escape'){finishDrag(event,true);return;}if(event.key.toLowerCase()==='f'){event.preventDefault();event.stopPropagation();fit();return;}const delta={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[event.key];if(delta&&selected.size){event.preventDefault();event.stopPropagation();const amount=event.shiftKey?10:1;safely(()=>emitCommit(editSelectedTranslation(delta[0]*amount,delta[1]*amount),'Move screens'));}});
  find('cards').addEventListener('change',()=>select(Array.from(find('cards').selectedOptions).map(option=>option.value),true));
  find('space').addEventListener('change',()=>{finishDrag(null,true);space=find('space').value;guides=[];updateForm();fit();status(space==='physical'?'Physical measurements · millimetres':'Processor raster placement · pixels');});
  find('fit').addEventListener('click',fit);find('zoomIn').addEventListener('click',()=>zoom(1.25));find('zoomOut').addEventListener('click',()=>zoom(.8));
  find('name').addEventListener('change',()=>safely(()=>{if(selected.size===1)emitCommit(rename(record,[...selected][0],find('name').value),'Rename screen');}));
  for(const axis of ['x','y'])find(axis).addEventListener('change',()=>safely(()=>{const cards=selectedCards(),bounds=union(cards),value=number(find(axis).value);if(!bounds||value==null)throw new Error('Enter a finite position.');const base=cards.length===1?(space==='physical'?cards[0].physical[axis+'Mm']:cards[0].output[axis+'Px']):bounds[axis];emitCommit(editSelectedTranslation(axis==='x'?value-base:0,axis==='y'?value-base:0),'Position screens');}));
  for(const button of root.querySelectorAll('[data-align]'))button.addEventListener('click',()=>safely(()=>{if(selected.size<2)throw new Error('Select at least two screens to align.');emitCommit(align(record,[...selected],{space,edge:button.dataset.align}),'Align screens');}));
  for(const button of root.querySelectorAll('[data-arrange]'))button.addEventListener('click',()=>safely(()=>{const anchor=find('anchor').value,moving=[...selected].filter(cardId=>cardId!==anchor);if(!moving.length)throw new Error('Select a screen and choose a different reference screen.');const gap=number(find('gap').value);emitCommit(arrange(record,moving,anchor,{space,side:button.dataset.arrange,align:find('relativeAlign').value,...(space==='physical'?{gapMm:gap??0}:{gapPx:gap??0})}),'Arrange screens');}));
  find('undo').addEventListener('click',()=>safely(()=>{const cards=undoStack.pop();if(!cards)return;redoStack.push(clone(read(record).cards));emitCommit({...clone(record),screenLayout:{...read(record),cards}},'Undo arrangement',record,false);updateForm();}));
  find('redo').addEventListener('click',()=>safely(()=>{const cards=redoStack.pop();if(!cards)return;undoStack.push(clone(read(record).cards));emitCommit({...clone(record),screenLayout:{...read(record),cards}},'Redo arrangement',record,false);updateForm();}));
  if(typeof opts.onApplyToMapper==='function'){const button=doc.createElement('button');button.type='button';button.textContent='Apply processor layout to Mapper';button.addEventListener('click',()=>safely(()=>{const result=opts.onApplyToMapper(clone(record));if(result?.record)setRecord(result.record);status(result?.message||'Processor layout applied to Mapper.',result?.ok===false);}));find('status').before(button);}
  if(hub){unsubscribe=hub.subscribe('grid.screens',records=>{if(drag)return;const next=records?.[layoutId];if(next)safely(()=>setRecord(next));},{immediate:false});if(!record)record=hub.get('grid.screens',{})?.[layoutId]||null;}
  if(record)safely(()=>setRecord(record));else status('Choose a linked layout in Grid Tool before arranging screens.',true);
  if(typeof global.ResizeObserver==='function'){resizeObserver=new global.ResizeObserver(resize);resizeObserver.observe(host);}resize();fit();
  return{setLayout(nextId){layoutId=id(nextId);const next=hub?.get('grid.screens',{})?.[layoutId];if(next)setRecord(next,true);},setRecord(next){setRecord(next);},select(cardIds){select(cardIds||[]);},fit,refresh:resize,getRecord:()=>clone(record),getSelection:()=>[...selected],destroy(){destroyed=true;unsubscribe?.();resizeObserver?.disconnect();root.remove();}};
}
/* Send to SHOWAVE (2026-11-15). The Grid Tool sends numbered versions of a layout (record.send.version) through grid.screens.
   Layout writes stamp grid.updatedAt, so the hub keeps the freshest grid domain when several windows answer one Send at once.
   Each system notes the version it took in a hub domain of its own (gridReceiptMapper, gridReceiptChaser, gridReceiptStage):
   one writer per domain, so replies that land together never overwrite each other. */
function sendVersion(record){const v=Number(record?.send?.version);return Number.isInteger(v)&&v>0?v:0;}
function writeScreens(hub,records,reason){if(!hub)return null;const why=String(reason||'grid-screens');
  if(typeof hub.transaction==='function')return hub.transaction(state=>{const grid=state.grid&&typeof state.grid==='object'&&!Array.isArray(state.grid)?state.grid:(state.grid={});grid.screens=records;grid.updatedAt=Date.now();},{changedPath:'grid.screens',reason:why});
  return hub.set('grid.screens',records,{reason:why});}
function receiptKey(system){const name=String(system||'');return /^[a-z][A-Za-z]*$/.test(name)?'gridReceipt'+name[0].toUpperCase()+name.slice(1):'';}
function receipt(hub,system,records,detail){
  const key=receiptKey(system);if(!hub||!key||typeof hub.get!=='function'||typeof hub.set!=='function')return false;
  const current=hub.get(key,null),before=current&&typeof current==='object'&&current.layouts&&typeof current.layouts==='object'?current.layouts:{},layouts={};let changed=!current;
  for(const [layoutId,record]of Object.entries(records&&typeof records==='object'?records:{})){
    if(!record||typeof record!=='object'||Array.isArray(record)||record.sharedLayoutId)continue;
    const info=typeof detail==='function'?detail(layoutId,record):detail;if(info===null)continue;
    const next={version:sendVersion(record),status:['ok','waiting','error'].includes(info?.status)?info.status:'ok',note:String(info?.note||'').slice(0,240)},prev=before[layoutId];
    if(prev&&prev.version===next.version&&prev.status===next.status&&prev.note===next.note)layouts[layoutId]=prev;else{layouts[layoutId]={...next,at:Date.now()};changed=true;}}
  if(Object.keys(before).some(layoutId=>!layouts[layoutId]))changed=true;
  if(changed)hub.set(key,{updatedAt:Date.now(),layouts},{reason:'grid-receipt:'+system});
  return changed;}
/* Output Screens, shown to the user as Displays (2026-11-17: "the grouped slices or screens should be called Display"; the    members are the layout's screens, which the notes below call walls). manual/screens.htm: "Each screen represents an output going out of Resolume."
   manual/input-selection.htm: "Each screen can have one or more slices." Here a Screen is one signal leaving the computer
   (one output to one LED processor, with its own resolution), a Slice is one LED wall's rectangle inside that signal, and
   the cabinets are that wall's panels. screenLayout.outputScreens=[{id,name,cards:[cardId],widthPx,heightPx}] holds the
   walls grouped as one Screen. A wall in no group is as before: a Slice of the layout's own Screen, or a Screen of its own
   when its send role says so (sendSetup.screens[cardId].mapper==='screen'). A layout with no groups reads as it always did. */
const OUTPUT_EDGE=32768,OUTPUT_AREA=67108864; // Mapper's render-target limit for one Screen
function outputGroups(value,cards){ // the stored groups, cleaned: known walls only, a wall in one group, no empty group
  const order=new Map(list(cards).map((card,index)=>[card.id,index])),used=new Set(),ids=new Set(),out=[];
  for(const raw of list(value)){
    if(!raw||typeof raw!=='object'||Array.isArray(raw)||out.length>=MAX_CARDS)continue;
    const groupId=id(raw.id);if(!groupId||groupId.length>120||ids.has(groupId))continue;
    const members=[...new Set(list(raw.cards).map(id))].filter(cardId=>order.has(cardId)&&!used.has(cardId)).sort((a,b)=>order.get(a)-order.get(b));if(!members.length)continue;
    for(const cardId of members)used.add(cardId);ids.add(groupId);
    const w=number(raw.widthPx),h=number(raw.heightPx),sized=Number.isInteger(w)&&Number.isInteger(h)&&w>0&&h>0&&w<=OUTPUT_EDGE&&h<=OUTPUT_EDGE&&w*h<=OUTPUT_AREA;
    let name=String(raw.name??'').trim().slice(0,120);if(/^display(?: screen)? \d+$/i.test(name))name=''; // a default name ("Display 3", or the earlier "Display Screen 3") follows the number
    out.push({id:groupId,...(name?{name}:{}),cards:members,...(sized?{widthPx:w,heightPx:h}:{})});
  }
  return out;
}
function outputScreenId(layoutId,screen){ // the Mapper Screen of a grouped Screen or of a wall on its own Screen (the layout's own Screen keeps Mapper's ID)
  return screen?.kind==='group'?id(layoutId)+'::screen:group:'+screen.id+'::output':screen?.kind==='own'?id(layoutId)+'::screen:'+screen.id+'::output':'';
}
function outputScreens(record){ // every Screen of a layout with its Slices and the raster they need
  const layout=read(record),groups=outputGroups(layout.outputScreens,layout.cards),roles=record.sendSetup?.screens&&typeof record.sendSetup.screens==='object'?record.sendSetup.screens:{};
  const owner=new Map(),layoutName=String(record.name||'').trim()||'Layout';
  const make=(kind,key,group,card)=>({kind,key,id:group?group.id:kind==='own'?card.id:'',name:group?group.name||'':'',cards:[],slices:[],widthPx:group?.widthPx||null,heightPx:group?.heightPx||null});
  // A steady order, so a Screen keeps its number when walls move: the groups as they were made, then the layout's own
  // Screen, then the walls on a Screen of their own. Inside a Screen the Slices follow the order of the walls.
  const grouped=groups.map(group=>{const screen=make('group','group:'+group.id,group);for(const cardId of group.cards)owner.set(cardId,screen);return screen;}),alone=[];let base=null;
  for(const card of layout.cards){
    const screen=owner.get(card.id);
    if(screen)screen.cards.push(card);
    else if(roles[card.id]?.mapper==='screen'){const own=make('own','own:'+card.id,null,card);own.cards.push(card);alone.push(own);}
    else{if(!base)base=make('layout','layout',null,card);base.cards.push(card);}
  }
  const screens=[...grouped,...(base?[base]:[]),...alone];
  screens.forEach((screen,index)=>{
    screen.number=index+1;
    // Each is "Display 1, 2 …" until the user names it (a group's name is theirs to type). title is its name in Mapper.
    screen.label=(screen.kind==='group'&&screen.name)||'Display '+screen.number;
    screen.title=screen.kind==='group'?screen.name||layoutName+' · Display '+screen.number:screen.kind==='own'?screen.cards[0].name:layoutName;
    let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity,pixels=0;
    screen.slices=screen.cards.map((card,at)=>{
      const b=card.enabled?vertexBounds(card.output?.vertices):null,ok=!!b&&[b.x,b.y,b.w,b.h].every(Number.isFinite)&&b.w>0&&b.h>0;
      // a wall on a Screen of its own fills that Screen's raster from 0,0
      const box=!ok?null:screen.kind==='own'?{x:b.x,y:b.y,w:card.raster.widthPx||b.w,h:card.raster.heightPx||b.h}:{x:b.x,y:b.y,w:b.w,h:b.h};
      if(box){x0=Math.min(x0,box.x);y0=Math.min(y0,box.y);x1=Math.max(x1,box.x+box.w);y1=Math.max(y1,box.y+box.h);pixels+=box.w*box.h;}
      return{card,label:screen.number+'.'+(at+1),on:!!box,box};});
    const any=x1>-Infinity;
    // A grouped Screen's raster starts at its top-left Slice. The layout's own Screen starts at 0,0 of the pixel map, as before.
    screen.origin=any&&screen.kind!=='layout'?{x:x0,y:y0}:{x:0,y:0};
    screen.need=any?{widthPx:Math.ceil(x1-screen.origin.x-1e-6),heightPx:Math.ceil(y1-screen.origin.y-1e-6)}:{widthPx:0,heightPx:0};
    screen.pixels=Math.round(pixels);screen.active=screen.slices.filter(slice=>slice.on).length;
    const sized=screen.widthPx>0&&screen.heightPx>0;
    screen.capacity=sized?screen.widthPx*screen.heightPx:null;
    screen.fits=sized&&any?screen.need.widthPx<=screen.widthPx&&screen.need.heightPx<=screen.heightPx:null; // as the Slices are arranged
    screen.pixelsFit=sized&&any?screen.pixels<=screen.capacity:null; // however they are arranged
    screen.tooLarge=screen.need.widthPx>OUTPUT_EDGE||screen.need.heightPx>OUTPUT_EDGE||screen.need.widthPx*screen.need.heightPx>OUTPUT_AREA;
  });
  return screens;
}
global.ShowaveGridLayout=Object.freeze({schema:SCHEMA,version:2,maxCards:MAX_CARDS,read,importRecord,add,copyCards,pasteCards,duplicate,canPasteCards,rename,setCabinet,setBlanks,panelCount,setEnabled,remove,setPhysicalPlacement,setOutputPlacement,setInputPlacement,align,arrange,projectCabinetsBySlice,spaceBounds,mount,sendVersion,writeScreens,receiptKey,receipt,outputGroups,outputScreenId,outputScreens});
})(typeof window==='undefined'?globalThis:window);
