(function(global){
'use strict';
const positive=v=>Number.isFinite(Number(v))&&Number(v)>0;
const SCHEMA=2,VISUAL_LIMIT=4096,REAL_LIMIT=65536;
const freeze=value=>{if(value&&typeof value==='object'&&!Object.isFrozen(value)){Object.freeze(value);for(const key of Object.keys(value))freeze(value[key]);}return value;};
const clone=value=>JSON.parse(JSON.stringify(value));
function merge(base,patch){const out=clone(base);(function apply(target,part){for(const [key,value]of Object.entries(part)){if(value&&typeof value==='object'&&!Array.isArray(value)&&target[key]&&typeof target[key]==='object')apply(target[key],value);else target[key]=Array.isArray(value)?value.slice():value;}})(out,patch);return out;}
// Schema v1 is kept verbatim. Saved v1 looks migrate to v2 with exactly these values.
const V1_DEFAULTS=freeze({version:1,palette:'appearance',colorMode:'dual',colors:['#ffb900','#ef6124','#f12f38'],
 gradient:{axis:'horizontal',strength:.24,reverse:false,feather:0},tile:{mode:'auto',width:96,height:96},
 text:{mode:'name-size',value:'',align:'center',rotation:0,scale:1,offsetX:0,offsetY:0,color:'#ffffff',background:true},
 numbering:{enabled:false,direction:'row',start:1,color:'#ffffff',scale:1,offsetX:0,offsetY:0,opacity:1,stroke:true},
 overlays:{axis:true,border:false,corners:true,circle:false,diagonals:true,grid:true,hex:true,cellX:true,texture:true},
 virtual:{enabled:false,columns:4,rows:4,offsetX:0,offsetY:0,mirrorX:false,mirrorY:false},coordinates:{mode:'size',corners:false}});
const SETTINGS_DEFAULTS=V1_DEFAULTS;
// Colour presets are actions: they write palette/colours, never a new palette value.
// Preset 1 is the whole LED template (see applyPreset); its colours are the
// flat AE tile colours measured from the reference (yellow, orange, deep red).
const LED_COLORS=['#fbd706','#f97802','#e11416'];
const COLOR_PRESETS=freeze([
 {id:'preset-1',label:'Preset 1 · LED template',palette:'custom',colorMode:'triple',colors:LED_COLORS,template:true},
 {id:'preset-2',label:'Preset 2 · Cool',palette:'custom',colors:['#00d1ff','#2f7bff','#7b3cff']},
 {id:'preset-3',label:'Preset 3 · Neon',palette:'custom',colors:['#39ff14','#00e5ff','#ff2bd6']},
 {id:'preset-4',label:'Preset 4 · Forest',palette:'custom',colors:['#b3d520','#2fbf71','#0f8a7a']},
 {id:'preset-5',label:'Preset 5 · Mono',palette:'custom',colors:['#f2f2f2','#9a9a9a','#4a4a4a']},
 {id:'appearance',label:'Appearance per screen',palette:'appearance'}]);
const TILE_PRESETS=freeze(['32x32','40x40','48x48','50x50','64x64','80x80','96x96','100x100','112x112','120x120','128x128','144x144','160x160','168x168','192x192','200x200','256x256','128x256','168x336','192x384']
 .map(id=>{const [width,height]=id.split('x').map(Number);return {id,label:width+' x '+height,width,height};}));
// Every v2-only field at the value that reproduces the v1 picture. Also used to
// fill fields missing from partial v2 documents, so {} never becomes the template.
const V1_EQUIVALENT=freeze({version:SCHEMA,colorPreset:'',palette:'appearance',colorMode:'dual',colors:['#ffb900','#ef6124','#f12f38'],identity:'order',look:'led',canvas:{fill:'checks',seal:true},
 hue:{rotate:0,shiftMode:'off',shift:12},
 lines:{blend:'normal',borderColor:'#ffffff',borderOpacity:1,gridColor:'#f0f7ff',gridOpacity:.46,xColor:'#020810',xOpacity:.42,guideColor:'#ffffff',guideOpacity:1,axisOpacity:.72,diagonalOpacity:.84},
 gradient:{axis:'horizontal',strength:.24,reverse:false,feather:0,sides:'full',thickness:1,hue:0},
 tile:{mode:'auto',sizeMode:'custom',preset:'40x40',width:96,height:96,fallback:'fit96',origin:'top-left',gap:0,invert:false},
 text:{source:'auto',mode:'name-size',value:'',style:'bar-b',hexStyle:'double',nameDecor:'none',sizeFormat:'compact',align:'center',rotation:0,scale:1,offsetX:0,offsetY:0,color:'#ffffff',plateColor:'#080d14',plateOpacity:1,barColor:'#f3f5f7',barTextColor:'#080d14',background:true},
 numbering:{enabled:false,direction:'row',start:1,colorMode:'white',color:'#ffffff',scale:1,offsetX:0,offsetY:0,opacity:1,stroke:true,strokeColor:'#050609'},
 overlays:{axis:true,border:false,corners:true,circle:false,diagonals:true,grid:true,hex:true,cellX:true,texture:true,text:true},
 thickness:{axis:.8,background:1,border:1,corners:1,circle:1,diagonals:1,grid:1,hex:1,cellX:.65,numbering:.12},
 geometry:{circleRadius:.42,circleDash:'dots',diagonalsToCircle:false},
 virtual:{enabled:false,columns:4,rows:4,offsetX:0,offsetY:0,mirrorX:false,mirrorY:false,opacity:.92},
 coordinates:{mode:'size',corners:false,label:false,sample:'output',alignV:'top-inside',alignH:'left-inside',offsetX:0,offsetY:0,color:'#ffffff',scale:1,rotation:0,background:'shadow',showName:true,showSize:true,showPosition:true,together:false}});
// The After Effects LEDSCREEN template. Only Reset to LED template and Preset 1 use it.
// Auto tiles use the 40 px preset but merge k×k when a slice would exceed 4096 cells.
// Values measured from reference-ledscreen.png: flat tiles (no gradient), solid white
// ~2.5-3 px guides, bold [10,10] circle dashes at r = .40, diagonals that stop at the
// circle, a single dark ring with a white inner edge, abutting trapezoid plates.
const TEMPLATE_DEFAULTS=freeze(merge(V1_EQUIVALENT,{colorPreset:'preset-1',palette:'custom',colorMode:'triple',colors:LED_COLORS,identity:'stable',
 lines:{gridColor:'#020810',gridOpacity:.5,axisOpacity:1,diagonalOpacity:1},gradient:{axis:'vertical',sides:'both',strength:0},
 tile:{sizeMode:'preset',preset:'40x40',width:40,height:40,fallback:'preset'},
 text:{style:'led',hexStyle:'ring',nameDecor:'dashes',sizeFormat:'spaced',plateColor:'#2a2727',barColor:'#b3b1ae'},numbering:{strokeColor:'#000000'},
 overlays:{border:true,circle:true,texture:false},thickness:{axis:2.75,circle:2.1,diagonals:2.5},
 geometry:{circleRadius:.4,circleDash:'dashes',diagonalsToCircle:true},coordinates:{label:true}}));
// Badge designs (2026-11-18; the user: "where does the user select their preffered Badge design in the grid tool"). The
// seal takes the outline, the rim and the makers' line the user picks, as in the DVI Badge Maker. settings.canvas.shape,
// .rim and .credit hold the choices, and only when they are not Round, Silver and Automatic, so a document without them
// stays exactly as it was. Outlines are written in the maker's 1240 square (the seal's middle is 620,620). scale and down
// draw everything inside the rings smaller and lower where the outline is tighter; under lists the parts behind the body
// and over the accents on its bare parts, each with the colour it takes (accent, body, disc, white, or stud = a quiet
// lighter mark); overCredit takes over's place while the makers' line shows; credit is the radius that line is written on
// (567 on the round seal, nearer the rings where the outline comes closer; measured by the maker).
const SEAL_RIMS={silver:['Silver','#dadde2','#ffffff'],gold:['Gold','#b89230','#ecc955'],rose:['Rose gold','#bd8a7b','#efc6b9'],bronze:['Bronze','#8a5a34','#d19f74'],black:['Black','#101114','#3c3f46']};
const SEAL_DESIGNS=(()=>{
 const C=620,at=(r,deg,cy)=>(C+r*Math.sin(deg*Math.PI/180)).toFixed(1)+','+((cy||C)-r*Math.cos(deg*Math.PI/180)).toFixed(1);
 const around=(n,part)=>Array.from({length:n},(_,i)=>part(i*360/n,360/n)).join(' ');
 const roundPoly=(n,R,rho,turned=0)=>{const corner=i=>{const a=i*2*Math.PI/n+turned*Math.PI/180;return [C+R*Math.sin(a),C-R*Math.cos(a)];};
  const cut=rho/Math.tan(Math.PI*(n-2)/(2*n))/(2*R*Math.sin(Math.PI/n)),towards=(p,q)=>(p[0]+(q[0]-p[0])*cut).toFixed(1)+','+(p[1]+(q[1]-p[1])*cut).toFixed(1);
  return Array.from({length:n},(_,i)=>(i?'L':'M')+towards(corner(i),corner(i-1))+' A'+rho+','+rho+' 0 0 1 '+towards(corner(i),corner(i+1))).join(' ')+' Z';};
 const lobes=(n,D,rho)=>{const b=180/n,meet=D*Math.cos(b*Math.PI/180)+Math.sqrt(rho*rho-(D*Math.sin(b*Math.PI/180))**2);return 'M'+at(meet,-b)+' '+around(n,a=>'A'+rho+','+rho+' 0 0 1 '+at(meet,a+b))+' Z';};
 const turn=(x,y,k)=>[[x,y],[1240-y,x],[1240-x,1240-y],[y,1240-x]][k].join(','),sides=side=>[0,1,2,3].map(k=>side((x,y)=>turn(x,y,k))).join(' ');
 const dot=(x,y,r)=>'M'+(x-r)+','+y+' a'+r+','+r+' 0 1 0 '+2*r+',0 a'+r+','+r+' 0 1 0 '+-2*r+',0 Z',stud=(x,y,r)=>[dot(x,y,r),'stud'];
 const star5=(x,y,r)=>'M'+Array.from({length:10},(_,i)=>{const a=i*36*Math.PI/180,q=i%2?r*0.42:r;return (x+q*Math.sin(a)).toFixed(1)+','+(y-q*Math.cos(a)).toFixed(1);}).join(' L')+' Z';
 const DISC='M620,240 A480,480 0 1 1 620,1200 A480,480 0 1 1 620,240 Z';
 // the small ID card of the ID-corner design: a white card; its hole, head and shoulders and three lines in the badge colour
 const CARD=[['M96,90 H222 A12,12 0 0 1 234,102 V195 A12,12 0 0 1 222,207 H96 A12,12 0 0 1 84,195 V102 A12,12 0 0 1 96,90 Z','white'],
  [dot(163,110,7)+' '+dot(131.5,152,10.5)+' M108,183 '+Array.from({length:11},(_,k)=>'L'+(131.5-23.5*Math.cos(Math.PI*(k+1)/12)).toFixed(1)+','+(183-15*Math.sin(Math.PI*(k+1)/12)).toFixed(1)).join(' ')+' L155,183 Z M168,137 H209 V146 H168 Z M168,156 H209 V165 H168 Z M168,175 H209 V184 H168 Z','body']];
 return {
  round:{name:'Round',d:'M620,28 A592,592 0 1 1 620,1212 A592,592 0 1 1 620,28 Z'},
  corner:{name:'ID corner',d:'M34,28 H620 A592,592 0 0 1 1212,620 A592,592 0 0 1 620,1212 A592,592 0 0 1 28,620 V34 Q28,28 34,28 Z',over:CARD},
  square:{name:'Square',d:'M208,28 H1032 A180,180 0 0 1 1212,208 V1032 A180,180 0 0 1 1032,1212 H208 A180,180 0 0 1 28,1032 V208 A180,180 0 0 1 208,28 Z',over:[stud(112,112,20),stud(1128,112,20),stud(112,1128,20),stud(1128,1128,20)]},
  arch:{name:'Arch',d:'M28,620 A592,592 0 0 1 1212,620 V1032 A180,180 0 0 1 1032,1212 H208 A180,180 0 0 1 28,1032 Z',over:[stud(112,1128,20),stud(1128,1128,20)]},
  plaque:{name:'Plaque',d:'M148,28 H1092 A120,120 0 0 0 1212,148 V1092 A120,120 0 0 0 1092,1212 H148 A120,120 0 0 0 28,1092 V148 A120,120 0 0 0 148,28 Z'},
  hexagon:{name:'Hexagon',scale:.92,d:roundPoly(6,632,260)},
  octagon:{name:'Octagon',credit:566.6,d:roundPoly(8,640,120,22.5)},
  diamond:{name:'Diamond',scale:.86,credit:566.4,d:roundPoly(4,720,310),over:[stud(620,105,18),stud(1135,620,18),stud(105,620,18),stud(620,1135,18)],overCredit:[stud(620,105,18),stud(1135,620,18),stud(105,620,18)]},
  shield:{name:'Shield',scale:.88,down:-60,d:'M160,40 H1080 Q1140,40 1140,100 V560 C1140,900 860,1110 620,1212 C380,1110 100,900 100,560 V100 Q100,40 160,40 Z',over:[[star5(620,1094,62),'stud']],overCredit:[[star5(620,1130,38),'stud']]},
  seal:{name:'Seal',scale:.95,credit:565,d:'M'+at(559,0)+' '+around(24,(a,p)=>'A90.5,90.5 0 0 1 '+at(559,a+p))+' Z'},
  starburst:{name:'Starburst',scale:.95,credit:556.4,d:'M'+Array.from({length:40},(_,i)=>at(i%2?542:592,i*9)).join(' L')+' Z'},
  gear:{name:'Gear',scale:.94,credit:561.2,d:'M'+at(546,-8.1)+' '+around(12,a=>'L'+at(592,a-5.1)+' A592,592 0 0 1 '+at(592,a+5.1)+' L'+at(546,a+8.1)+' A546,546 0 0 1 '+at(546,a+21.9))+' Z'},
  medal:{name:'Medal',scale:.82,down:100,credit:562.9,d:DISC,under:[['M410,28 H830 L760,330 H480 Z','accent'],['M560,28 H680 L665,330 H575 Z','body']]},
  crown:{name:'Crown',scale:.82,down:100,credit:562.9,d:DISC,under:[['M370,330 L330,95 L470,215 L620,60 L770,215 L910,95 L870,330 Z','accent'],[dot(330,95,27)+' '+dot(620,60,31)+' '+dot(910,95,27),'disc']]},
  rosette:{name:'Rosette',scale:.78,down:-100,credit:561.7,d:'M'+at(455,0,520)+' '+around(22,(a,p)=>'A80.3,80.3 0 0 1 '+at(455,a+p,520))+' Z',under:[['M400,800 L290,1200 L392,1140 L494,1200 L580,860 Z','accent'],['M840,800 L950,1200 L848,1140 L746,1200 L660,860 Z','accent']]},
  pin:{name:'Pin',scale:.8,down:-120,credit:563.9,d:'M620,1210 L267.7,811.1 A470,470 0 1 1 972.3,811.1 Z',over:[stud(620,1105,16)]},
  compass:{name:'Compass',scale:.75,credit:563.2,d:'M'+at(440,-12)+' '+around(8,a=>{const long=a%90===0;return 'L'+at(long?592:510,a)+' L'+at(440,a+(long?12:9))+' A440,440 0 0 1 '+at(440,a+45-(long?9:12));})+' Z'},
  sun:{name:'Sun',scale:.75,credit:563.2,d:'M620,180 A440,440 0 1 1 620,1060 A440,440 0 1 1 620,180 Z '+around(16,a=>'M'+at(478,a-6.5)+' L'+at(592,a)+' L'+at(478,a+6.5)+' Z')},
  chip:{name:'Chip',scale:.84,credit:562,d:'M'+turn(200,130,0)+' '+sides(pt=>Array.from({length:6},(_,i)=>'L'+pt(239+140*i,130)+' L'+pt(239+140*i,34)+' L'+pt(301+140*i,34)+' L'+pt(301+140*i,130)).join(' ')+' L'+pt(1040,130)+' A70,70 0 0 1 '+pt(1110,200))+' Z',over:[stud(222,222,17)]},
  stamp:{name:'Stamp',scale:.93,d:'M28,28 '+sides(pt=>Array.from({length:16},(_,i)=>'L'+pt(39+74*i,28)+' A26,26 0 0 0 '+pt(91+74*i,28)).join(' ')+' L'+pt(1212,28))+' Z'},
  wax:{name:'Wax seal',scale:.86,credit:561.7,d:'M'+Array.from({length:180},(_,i)=>{const t=i*Math.PI/90;return at(540+22*Math.sin(3*t+.6)+14*Math.sin(5*t+2.1)+9*Math.sin(8*t+4)+6*Math.sin(13*t+1.3),i*2);}).join(' L')+' Z'},
  bloom:{name:'Bloom',scale:.86,credit:564.3,d:lobes(8,380,212)},
  clover:{name:'Clover',scale:.8,credit:563.6,d:lobes(4,250,342)},
  tag:{name:'Tag',scale:.88,down:70,d:'M300,28 H940 L1212,300 V1132 A80,80 0 0 1 1132,1212 H108 A80,80 0 0 1 28,1132 V300 Z M620,76 A44,44 0 1 0 620,164 A44,44 0 1 0 620,76 Z',over:[stud(118,1122,20),stud(1122,1122,20)]}};
})();
// What the Grid Tool and the controls read: each design with its paths, measures and the colour every part takes.
const SEAL_PUBLIC=Object.fromEntries(Object.keys(SEAL_DESIGNS).map(key=>{const v=SEAL_DESIGNS[key],parts=list=>(list||[]).map(([d,paint])=>({d,paint}));
 return [key,{key,name:v.name,d:v.d,scale:v.scale||1,down:v.down||0,credit:v.credit||567,under:parts(v.under),over:parts(v.over),overCredit:v.overCredit?parts(v.overCredit):null}];}));
// The same outlines as straight runs, for a canvas that draws lines only (a warped output maps every point). Arcs are
// circles here; they and the curves are stepped finely enough to stay within a quarter of a unit of the true line.
function sealRuns(d){const runs=[],t=d.match(/[MLHVCQAZ]|-?\d*\.?\d+/gi)||[];let i=0,x=0,y=0,run=null;const n=()=>Number(t[i++]);
 while(i<t.length){const c=t[i++];
  if(c==='M'){x=n();y=n();run=[[x,y]];runs.push(run);}
  else if(c==='L'){x=n();y=n();run.push([x,y]);}
  else if(c==='H'){x=n();run.push([x,y]);}
  else if(c==='V'){y=n();run.push([x,y]);}
  else if(c==='Q'){const a=n(),b=n(),e=n(),f=n();for(let k=1;k<=8;k++){const u=k/8,w=1-u;run.push([w*w*x+2*w*u*a+u*u*e,w*w*y+2*w*u*b+u*u*f]);}x=e;y=f;}
  else if(c==='C'){const a=n(),b=n(),g=n(),h=n(),e=n(),f=n();for(let k=1;k<=24;k++){const u=k/24,w=1-u;run.push([w*w*w*x+3*w*w*u*a+3*w*u*u*g+u*u*u*e,w*w*w*y+3*w*w*u*b+3*w*u*u*h+u*u*u*f]);}x=e;y=f;}
  else if(c==='A'||c==='a'){const r0=n();n();n();const large=n(),sweep=n();let e=n(),f=n();if(c==='a'){e+=x;f+=y;}
   const hx=(x-e)/2,hy=(y-f)/2,half=Math.hypot(hx,hy);
   if(half>1e-9){const r=Math.max(r0,half),k=Math.sqrt(Math.max(0,r*r-half*half))/half*(large!==sweep?1:-1),cx=(x+e)/2+k*hy,cy=(y+f)/2-k*hx,a0=Math.atan2(y-cy,x-cx);
    let da=Math.atan2(f-cy,e-cx)-a0;if(sweep&&da<0)da+=2*Math.PI;if(!sweep&&da>0)da-=2*Math.PI;
    const steps=Math.max(2,Math.ceil(Math.abs(da)/(2*Math.acos(1-Math.min(.9,.25/r)))));for(let s=1;s<=steps;s++){const a=a0+da*s/steps;run.push([cx+r*Math.cos(a),cy+r*Math.sin(a)]);}}
   x=e;y=f;}
 }
 return runs;}
const SEAL_RUNS={};
function sealPolys(key){if(!SEAL_RUNS[key]){const v=SEAL_DESIGNS[key],parts=list=>(list||[]).map(([d,paint])=>({paint,polys:sealRuns(d)}));
 SEAL_RUNS[key]={outline:sealRuns(v.d),under:parts(v.under),over:parts(v.over),overCredit:v.overCredit?parts(v.overCredit):null};}return SEAL_RUNS[key];}
// The seal as the settings ask for it: {design, rim:[edge, face], rimKey, credit} (credit: auto, on or off).
function sealLook(settings){const c=settings&&settings.canvas||{},own=(o,k)=>typeof k==='string'&&Object.prototype.hasOwnProperty.call(o,k),key=own(SEAL_DESIGNS,c.shape)?c.shape:'round',rimKey=own(SEAL_RIMS,c.rim)?c.rim:'silver';
 return {design:SEAL_PUBLIC[key],rim:SEAL_RIMS[rimKey].slice(1),rimKey,credit:c.credit==='on'||c.credit==='off'?c.credit:'auto'};}
const en=(...values)=>({t:'e',values}),nm=(min,max,round)=>({t:'n',min,max,round}),bo={t:'b'},co={t:'c'};
const PX=nm(-8192,8192),DEG=nm(-180,180),UNIT=nm(0,1),TH=nm(0,20);
const RULES={colorPreset:en('',...COLOR_PRESETS.map(p=>p.id)),palette:en('appearance','warm','custom'),colorMode:en('single','dual','triple'),colors:{t:'colors'},identity:en('order','stable'),look:en('led','canvas'),canvas:{fill:en('checks','modules','cabinets','mask','plain'),seal:bo,ribbon:{t:'s',max:64},shape:en(...Object.keys(SEAL_DESIGNS)),rim:en(...Object.keys(SEAL_RIMS)),credit:en('auto','on','off')},
 hue:{rotate:DEG,shiftMode:en('off','columns','rows','diagonal','screens'),shift:DEG},
 lines:{blend:en('normal','multiply','screen','overlay','lighter','difference'),borderColor:co,borderOpacity:UNIT,gridColor:co,gridOpacity:UNIT,xColor:co,xOpacity:UNIT,guideColor:co,guideOpacity:UNIT,axisOpacity:UNIT,diagonalOpacity:UNIT},
 gradient:{axis:en('horizontal','vertical','diagonal','radial'),strength:UNIT,reverse:bo,feather:UNIT,sides:en('full','both','start','end'),thickness:nm(.05,1),hue:DEG},
 tile:{mode:en('auto','cabinets','custom'),sizeMode:en('preset','custom'),preset:en(...TILE_PRESETS.map(p=>p.id)),width:nm(4,8192),height:nm(4,8192),fallback:en('fit96','preset'),origin:en('top-left','center'),gap:nm(0,64),invert:bo},
 text:{source:en('auto','screen','slice','show'),mode:en('name-size','name','size','coordinates','custom','none'),value:{t:'s',max:256},style:en('bar-b','bar-a','plain','led'),hexStyle:en('double','ring'),nameDecor:en('none','dashes'),sizeFormat:en('compact','spaced'),
  align:en('center','top','bottom','left','right','top-left','top-right','bottom-left','bottom-right'),rotation:DEG,scale:nm(.25,4),offsetX:PX,offsetY:PX,color:co,plateColor:co,plateOpacity:UNIT,barColor:co,barTextColor:co,background:bo},
 numbering:{enabled:bo,direction:en('row','snake','column','column-snake'),start:nm(-999999,999999,true),colorMode:en('white','black','manual'),color:co,scale:nm(.25,3),offsetX:PX,offsetY:PX,opacity:UNIT,stroke:bo,strokeColor:co},
 overlays:{axis:bo,border:bo,corners:bo,circle:bo,diagonals:bo,grid:bo,hex:bo,cellX:bo,texture:bo,text:bo},
 thickness:{axis:TH,background:TH,border:TH,corners:TH,circle:TH,diagonals:TH,grid:TH,hex:TH,cellX:TH,numbering:TH},
 geometry:{circleRadius:nm(.05,.5),circleDash:en('dots','dashes'),diagonalsToCircle:bo},
 virtual:{enabled:bo,columns:nm(1,4,true),rows:nm(1,4,true),offsetX:PX,offsetY:PX,mirrorX:bo,mirrorY:bo,opacity:UNIT},
 coordinates:{mode:en('size','xy','both','none'),corners:bo,label:bo,sample:en('output','input'),alignV:en('top-inside','top-outside','center','bottom-inside','bottom-outside'),alignH:en('left-inside','left-outside','center','right-inside','right-outside'),
  offsetX:PX,offsetY:PX,color:co,scale:nm(.25,4),rotation:DEG,background:en('none','shadow','box','outline'),showName:bo,showSize:bo,showPosition:bo,together:bo}};
const hexColor=(v,f)=>/^#[0-9a-f]{6}$/i.test(String(v||''))?String(v).toLowerCase():f;
function walk(rules,raw,fallback){const r=raw&&typeof raw==='object'?raw:{},out={};
 for(const key of Object.keys(rules)){const rule=rules[key],v=r[key],f=fallback[key];
  if(rule.t==='e')out[key]=rule.values.includes(v)?v:f;
  else if(rule.t==='n'){const n=Number.isFinite(Number(v))&&v!==null&&v!==''?Math.max(rule.min,Math.min(rule.max,Number(v))):f;out[key]=rule.round?Math.round(n):n;}
  else if(rule.t==='b')out[key]=typeof v==='boolean'?v:f;
  else if(rule.t==='c')out[key]=hexColor(v,f);
  else if(rule.t==='s')out[key]=v==null?f:String(v).slice(0,rule.max);
  else if(rule.t==='colors')out[key]=f.map((c,i)=>hexColor(v?.[i],c));
  else out[key]=walk(rule,v,f);}
 return out;}
function normalizeV1(raw){
 const r=raw&&typeof raw==='object'?raw:{},d=SETTINGS_DEFAULTS;
 const num=(v,f,min,max)=>Number.isFinite(Number(v))&&v!==null&&v!==''?Math.max(min,Math.min(max,Number(v))):f;
 const one=(v,list,f)=>list.includes(v)?v:f,bool=(v,f)=>typeof v==='boolean'?v:f;
 const color=(v,f)=>/^#[0-9a-f]{6}$/i.test(String(v||''))?String(v).toLowerCase():f;
 const g=r.gradient||{},t=r.tile||{},n=r.numbering||{},x=r.text||{},v=r.virtual||{},o=r.overlays||{},c=r.coordinates||{};
 return {version:1,palette:one(r.palette,['appearance','warm','custom'],d.palette),colorMode:one(r.colorMode,['dual','triple'],d.colorMode),
  colors:d.colors.map((f,i)=>color(r.colors?.[i],f)),
  gradient:{axis:one(g.axis,['horizontal','vertical','diagonal','radial'],d.gradient.axis),strength:num(g.strength,d.gradient.strength,0,1),reverse:bool(g.reverse,false),feather:num(g.feather,0,0,1)},
  tile:{mode:one(t.mode,['auto','cabinets','custom'],d.tile.mode),width:num(t.width,96,4,8192),height:num(t.height,96,4,8192)},
  text:{mode:one(x.mode,['name-size','name','size','coordinates','custom','none'],d.text.mode),value:String(x.value??'').slice(0,256),align:one(x.align,['center','top-left','top-right','bottom-left','bottom-right'],'center'),rotation:num(x.rotation,0,-180,180),scale:num(x.scale,1,.25,3),offsetX:num(x.offsetX,0,-8192,8192),offsetY:num(x.offsetY,0,-8192,8192),color:color(x.color,'#ffffff'),background:bool(x.background,true)},
  numbering:{enabled:bool(n.enabled,false),direction:one(n.direction,['row','snake','column'],'row'),start:Math.round(num(n.start,1,-999999,999999)),color:color(n.color,'#ffffff'),scale:num(n.scale,1,.25,3),offsetX:num(n.offsetX,0,-8192,8192),offsetY:num(n.offsetY,0,-8192,8192),opacity:num(n.opacity,1,0,1),stroke:bool(n.stroke,true)},
  overlays:Object.fromEntries(Object.entries(d.overlays).map(([key,f])=>[key,bool(o[key],f)])),
  virtual:{enabled:bool(v.enabled,false),columns:Math.round(num(v.columns,4,1,4)),rows:Math.round(num(v.rows,4,1,4)),offsetX:num(v.offsetX,0,-8192,8192),offsetY:num(v.offsetY,0,-8192,8192),mirrorX:bool(v.mirrorX,false),mirrorY:bool(v.mirrorY,false)},
  coordinates:{mode:one(c.mode,['size','xy','both','none'],'size'),corners:bool(c.corners,false)}};
}
function normalizeV2(raw){
 const out={version:SCHEMA,...walk(RULES,raw,V1_EQUIVALENT)},preset=COLOR_PRESETS.find(p=>p.id===out.colorPreset);
 // A preset label stays only while palette and colours still match it.
 if(out.colorPreset&&(!preset||preset.palette!==out.palette||preset.palette==='custom'&&preset.colors.some((c,i)=>c!==out.colors[i])))out.colorPreset='';
 if(out.tile.sizeMode==='preset'){const p=TILE_PRESETS.find(t=>t.id===out.tile.preset);out.tile.width=p.width;out.tile.height=p.height;}
 // Seal name (2026-11-18): the user's own name for the seal's ribbon. Held only when one is set, so every document without
 // one stays exactly as it was.
 {const name=sealName(out.canvas.ribbon);if(name)out.canvas.ribbon=name;else delete out.canvas.ribbon;}
 // Badge design, rim and makers' line (2026-11-18): held only when they are not Round, Silver and Automatic.
 {const c=out.canvas;for(const [key,usual] of [['shape','round'],['rim','silver'],['credit','auto']])if(c[key]===undefined||c[key]===usual)delete c[key];}
 return out;}
// v1 fields come from the incoming document; v2-only fields from `base` (a stale
// v1 writer cannot wipe the template) or from V1_EQUIVALENT.
function migrateV1(v1,base){
 const from=base&&typeof base==='object'&&Number(base.version)>=SCHEMA?normalizeV2(base):null,doc=clone(from||V1_EQUIVALENT);
 for(const key of Object.keys(V1_DEFAULTS)){if(key==='version')continue;const value=v1[key];
  if(value&&typeof value==='object'&&!Array.isArray(value))Object.assign(doc[key],value);else doc[key]=Array.isArray(value)?value.slice():value;}
 const derive=c=>c==='#ffffff'?'white':c==='#000000'?'black':'manual';
 if(!from){doc.numbering.colorMode=derive(v1.numbering.color);doc.coordinates.color=v1.text.color;}
 else{
  if(v1.numbering.color!==from.numbering.color)doc.numbering.colorMode=derive(v1.numbering.color);
  if(v1.tile.width!==from.tile.width||v1.tile.height!==from.tile.height)doc.tile.sizeMode='custom';
  // Values an older build had to degrade come back from the v2 base.
  if(from.colorMode==='single'&&v1.colorMode==='dual')doc.colorMode='single';
  if(['top','bottom','left','right'].includes(from.text.align)&&v1.text.align==='center')doc.text.align=from.text.align;
  if(from.text.scale>3&&v1.text.scale===3)doc.text.scale=from.text.scale;
  if(from.numbering.direction==='column-snake'&&v1.numbering.direction==='row')doc.numbering.direction='column-snake';
 }
 doc.version=SCHEMA;return normalizeV2(doc);}
function normalizeSettings(raw,options){const r=raw&&typeof raw==='object'?raw:{};return Number(r.version)>=SCHEMA?normalizeV2(r):migrateV1(normalizeV1(r),options?.base);}
function defaultSettings(){return normalizeSettings({});}
function templateSettings(){return normalizeV2(clone(TEMPLATE_DEFAULTS));}
// Preset 1 draws the whole LED template and keeps only the user's identity choices
// (text source/mode/value, actual cabinets, numbering order). Presets 2-5 recolour.
function applyPreset(raw,id){const settings=normalizeSettings(raw),preset=COLOR_PRESETS.find(p=>p.id===id);if(!preset)return settings;
 if(preset.template){const t=templateSettings(),x=settings.text,n=settings.numbering;Object.assign(t.text,{source:x.source,mode:x.mode,value:x.value});
  if(settings.tile.mode==='cabinets')t.tile.mode='cabinets';Object.assign(t.numbering,{enabled:n.enabled,direction:n.direction,start:n.start});for(const key of ['ribbon','shape','rim','credit'])if(settings.canvas[key])t.canvas[key]=settings.canvas[key];return normalizeV2(t);}
 settings.palette=preset.palette;if(preset.colors)settings.colors=preset.colors.slice();if(preset.colorMode)settings.colorMode=preset.colorMode;settings.colorPreset=preset.id;return normalizeV2(settings);}
// paint() normalises once; helpers receive that frozen object and skip re-normalising.
const INTERNAL=new WeakSet();
function internal(raw){if(raw&&typeof raw==='object'&&INTERNAL.has(raw))return raw;const value=freeze(normalizeSettings(raw));INTERNAL.add(value);return value;}
function withSettings(options){const o=options||{},settings=internal(o.settings);return o.settings===settings?o:{...o,settings};}
// Smallest m in [lo, hi] with fits(m), for a fits() that stays true once true.
function firstFit(lo,hi,fits){while(lo<hi){const mid=Math.floor((lo+hi)/2);if(fits(mid))hi=mid;else lo=mid+1;}return lo;}
const MAX_SIDE=1e6;
function autoGrid(settings,width,height){const t=settings.tile;
 if(t.fallback!=='preset')return {columns:Math.max(1,Math.round(width/96)),rows:Math.max(1,Math.round(height/96)),merge:1};
 const grid=k=>({columns:Math.max(1,Math.round(width/(t.width*k))),rows:Math.max(1,Math.round(height/(t.height*k))),merge:k});
 // NaN, Infinity and absurd sizes are not merged: they keep the unmerged count, so
 // panelGrid returns as in v1 and validateSettings throws its RangeError.
 if(!(width>0&&height>0&&width<=MAX_SIDE&&height<=MAX_SIDE))return grid(1);
 return grid(firstFit(1,Math.max(1,Math.ceil(Math.max(width/t.width,height/t.height))),k=>{const g=grid(k);return g.columns*g.rows<=VISUAL_LIMIT;}));}
function outputCount(settings,output){
 const width=Math.max(1,Number(output.width)||1),height=Math.max(1,Number(output.height)||1),custom=settings.tile.mode==='custom';
 const hasCabinets=output.cabinetCount!=null&&Number.isFinite(Number(output.cabinetCount))&&Number(output.cabinetCount)>=0;
 let columns=null,rows=null,count;
 if(custom){columns=Math.ceil(width/settings.tile.width);rows=Math.ceil(height/settings.tile.height);count=columns*rows;}
 else if(hasCabinets)count=Number(output.cabinetCount);
 else{const auto=Number(output.columns)&&Number(output.rows)?null:autoGrid(settings,width,height);columns=Math.ceil(Number(output.columns)||auto.columns);rows=Math.ceil(Number(output.rows)||auto.rows);count=columns*rows;}
 return {width,height,count,columns,rows,real:!custom&&(hasCabinets||!!output.realCabinets)};}
function checkDensity(settings,outputs){
 for(const output of outputs||[]){const {width,height,count,real}=outputCount(settings,output);
  if(count>(real?REAL_LIMIT:VISUAL_LIMIT))throw new RangeError('Visual tile grid for '+Math.round(width)+' × '+Math.round(height)+' exceeds '+(real?REAL_LIMIT:VISUAL_LIMIT)+' cells. Choose a larger tile size.');
  if(settings.numbering.enabled&&count>VISUAL_LIMIT)throw new RangeError('Numbering supports up to 4096 visible cells. Choose a larger visual tile size.');
 }}
function validateSettings(raw,outputs){const settings=normalizeSettings(raw);checkDensity(settings,outputs);return settings;}
function validateSettingsForSize(raw,width,height,options){return validateSettings(raw,[{...options,width,height}]);}
// Never throws: how coarse a look must be drawn to stay within the cell caps.
function densityPlan(raw,output){
 const settings=internal(raw),{count,columns,rows,real}=outputCount(settings,output||{}),limit=real?REAL_LIMIT:VISUAL_LIMIT,warnings=[];let merge=1;
 const finite=Number.isFinite(columns)&&Number.isFinite(rows);
 if(count>limit&&columns&&finite)merge=firstFit(1,Math.ceil(Math.max(1,columns,rows)),m=>Math.ceil(columns/m)*Math.ceil(rows/m)<=limit);
 const shown=columns?Math.ceil(columns/merge)*Math.ceil(rows/merge):count,numbering=settings.numbering.enabled&&shown<=VISUAL_LIMIT;
 if(merge>1)warnings.push('Shown coarser: '+merge+' × '+merge+' tiles merged.');
 if(count>limit&&!columns)warnings.push(count+' cabinets exceed the '+limit+' cell limit.');
 if(count>limit&&columns&&!finite)warnings.push('The output size is not finite; the tile grid cannot be drawn.');
 if(settings.numbering.enabled&&!numbering)warnings.push('Numbering hidden above 4096 cells.');
 return {count,limit,merge,numbering,warnings};}
function cabinet(raw){const r=raw||{};return {widthMm:positive(r.widthMm)?+r.widthMm:500,heightMm:positive(r.heightMm)?+r.heightMm:500,pixelsW:positive(r.pixelsW)?Math.round(r.pixelsW):0,pixelsH:positive(r.pixelsH)?Math.round(r.pixelsH):0};}
function metrics(raw,width,height){const p=cabinet(raw);return {...p,configured:p.pixelsW>0&&p.pixelsH>0,columns:p.pixelsW?width/p.pixelsW:null,rows:p.pixelsH?height/p.pixelsH:null,widthMetres:p.pixelsW?width/p.pixelsW*p.widthMm/1000:null,heightMetres:p.pixelsH?height/p.pixelsH*p.heightMm/1000:null};}
function rgb(value,fallback='#526174'){
 const match=/^#([0-9a-f]{6})$/i.exec(String(value||''));
 return (match?match[1]:fallback.slice(1)).match(/../g).map(v=>parseInt(v,16));
}
function hex(values){return '#'+values.map(v=>Math.max(0,Math.min(255,Math.round(v))).toString(16).padStart(2,'0')).join('');}
function mix(a,b,amount){const x=rgb(a),y=rgb(b);return hex(x.map((v,i)=>v+(y[i]-v)*amount));}
// Opaque colours stay '#rrggbb' and alphas drop the leading zero, so v1 strings
// such as 'rgba(240,247,255,.46)' are reproduced byte for byte.
function rgba(value,alpha){const a=Math.max(0,Math.min(1,Number(alpha)));if(!(a<1))return String(value).toLowerCase();return 'rgba('+rgb(value).join(',')+','+String(+a.toFixed(3)).replace(/^0\./,'.')+')';}
function hueRotate(value,deg){
 const turn=Number(deg)||0;if(!turn||!/^#[0-9a-f]{6}$/i.test(String(value||'')))return value;
 const [r,g,b]=rgb(value).map(v=>v/255),max=Math.max(r,g,b),min=Math.min(r,g,b),l=(max+min)/2;let h=0,s=0;
 if(max!==min){const d=max-min;s=l>.5?d/(2-max-min):d/(max+min);h=(max===r?(g-b)/d+(g<b?6:0):max===g?(b-r)/d+2:(r-g)/d+4)*60;}
 h=((h+turn)%360+360)%360;const a=s*Math.min(l,1-l),f=n=>{const k=(n+h/30)%12;return l-a*Math.max(-1,Math.min(k-3,9-k,1));};
 return hex([f(0),f(8),f(4)].map(v=>v*255));}
function fnv(key){let h=0x811c9dc5;const text=String(key);for(let i=0;i<text.length;i++){h^=text.charCodeAt(i);h=Math.imul(h,0x01000193)>>>0;}return h;}
function screenStyle(key,index=0,options){
 const palette=global.OpenLiveAppearance?.fixedThemes||[];
 const fallback=['#ed4264','#8d5af5','#4e83f2','#ed7954','#13b895','#f0b543','#20acd1','#dc5b9d'];
 const slot=options?.stable===true||options?.identity==='stable'?fnv(key):index;
 const selected=palette.length?palette[Math.abs(slot)%palette.length]?.dark?.accent:fallback[Math.abs(slot)%fallback.length];
 const accent=/^#[0-9a-f]{6}$/i.test(selected||'')?selected:fallback[0];
 return {accent,backgroundA:mix('#080e17',accent,.28),backgroundB:mix('#101927',accent,.48)};
}
function cellColors(options){
 const o=options||{},backgroundA=o.backgroundA||'#272037',backgroundB=o.backgroundB||'#46385e';
 const settings=internal(o.settings),L=settings.lines,hue=settings.hue,deg=hue.rotate+(hue.shiftMode==='screens'?(Number(o.screenIndex)||0)*hue.shift:0),rot=c=>deg?hueRotate(c,deg):c;
 const lines={grid:rgba(L.gridColor,L.gridOpacity),registration:'rgba(250,252,255,.78)',partial:'#ffc766',x:rgba(L.xColor,L.xOpacity),guide:L.guideColor,guideAlpha:L.guideOpacity,border:rgba(L.borderColor,L.borderOpacity)};
 if(settings.palette!=='appearance'){
  const colors=(settings.palette==='warm'?SETTINGS_DEFAULTS.colors:settings.colors).map(rot),count=settings.colorMode==='triple'?3:settings.colorMode==='single'?1:2;
  return {backgroundA:mix('#080e17',colors[0],.45),backgroundB:mix('#080e17',colors[count>1?1:0],.65),tile:colors[0],tiles:colors.slice(0,count),...lines};
 }
 return {backgroundA:rot(backgroundA),backgroundB:rot(backgroundB),tile:rot(o.accent?mix('#182435',o.accent,.82):mix(backgroundB,o.color||'#b3d520',.8)),...lines};
}
function panelGrid(width,height,linked,fallback={}){
 const settings=internal(fallback.settings);
 if(settings.tile.mode==='custom')return{kind:'calibration',columns:width/settings.tile.width,rows:height/settings.tile.height,partial:false};
 const known=!!(linked&&positive(linked.pixelsW)&&positive(linked.pixelsH)),auto=!known&&fallback.auto?autoGrid(settings,width,height):null;
 const columns=known?width/Number(linked.pixelsW):auto?auto.columns:Math.max(1,Math.round(Number(fallback.columns)||8));
 const rows=known?height/Number(linked.pixelsH):auto?auto.rows:Math.max(1,Math.round(Number(fallback.rows)||8));
 return {kind:known?'cabinets':'calibration',columns,rows,partial:known&&(Math.abs(columns-Math.round(columns))>1e-7||Math.abs(rows-Math.round(rows))>1e-7)};
}
// One builder for every name, size and coordinate string on every surface.
function labelText(raw,lines,options){
 const settings=internal(raw),text=settings.text,c=settings.coordinates,o=options||{},names=o.names||{};
 const values=(lines||[]).map(String),resolutionIndex=values.findIndex(v=>/\bpx\b/.test(v));
 const list=values.slice(0,resolutionIndex<0?1:resolutionIndex).filter((v,i,a)=>v&&a.indexOf(v)===i);
 const primary=list[0]||'Display',qualifier=list[1],usefulQualifier=qualifier&&!/^Slice(?:\s+\d+)?$/i.test(qualifier);
 let name=usefulQualifier&&/^Screen\s*\d+$/i.test(primary)?qualifier:usefulQualifier?primary+' · '+qualifier:primary;
 if(text.source==='screen')name=String(names.screen||primary);else if(text.source==='slice')name=String(names.slice||(usefulQualifier?qualifier:primary));else if(text.source==='show')name=String(names.show||primary);
 const resolution=resolutionIndex>=0?values[resolutionIndex]:values[1]||'',size=/(\d+(?:\.\d+)?)\s*[×x]\s*(\d+(?:\.\d+)?)/.exec(resolution),spaced=text.sizeFormat==='spaced';
 let sizeText=size?(spaced?'W '+size[1]+' X H '+size[2]:'W'+size[1]+' × H'+size[2]):resolution;
 const x=Math.round(Number(o.outputX)||0),y=Math.round(Number(o.outputY)||0),xy=spaced?'X '+x+' · Y '+y:'X'+x+' · Y'+y;
 if(c.mode==='xy')sizeText=xy;else if(c.mode==='both')sizeText+=' · '+xy;else if(c.mode==='none')sizeText='';
 const resolved=text.mode==='custom'&&text.value?text.value:name;
 if(text.mode==='custom')name=text.value;else if(text.mode==='size'||text.mode==='coordinates')name='';
 if(text.mode==='name'||text.mode==='custom')sizeText='';
 if(text.mode==='coordinates'&&c.mode==='size')sizeText=xy;
 const input=c.sample==='input',px=Math.round(Number(input&&Number.isFinite(Number(o.inputX))?o.inputX:o.outputX)||0),py=Math.round(Number(input&&Number.isFinite(Number(o.inputY))?o.inputY:o.outputY)||0);
 const W=size?Math.round(Number(size[1])):Math.round(Number(o.nativeWidth)||0),H=size?Math.round(Number(size[2])):Math.round(Number(o.nativeHeight)||0);
 const coordLines=[],sizeLine='W: '+W+' - H: '+H,positionLine='X: '+px+' - Y: '+py;
 if(c.showName&&resolved)coordLines.push('- '+resolved+' -');
 if(c.together&&c.showSize&&c.showPosition)coordLines.push(sizeLine+' / '+positionLine);else{if(c.showSize)coordLines.push(sizeLine);if(c.showPosition)coordLines.push(positionLine);}
 return {name,badgeName:name&&text.nameDecor==='dashes'?'- '+name+' -':name,badgeSize:sizeText,coordLines};
}
// The supplied Virtual Tiles reference uses a double outlined identity hexagon.
// Keep its artwork, names and rules as vectors at every preview/output scale.
const ready=Promise.resolve(true);
const warpedPoints=(box,points)=>points.some((p,i)=>Math.abs(p.x-(box.x+(i===1||i===2?box.w:0)))>1e-7||Math.abs(p.y-(box.y+(i>=2?box.h:0)))>1e-7);
// AE ring hexagon in badge units (200 wide, centre 100,95): flatter than the v1 hexagon.
const HEX_RING=freeze([[100,10],[173,52],[173,138],[100,180],[27,138],[27,52]]);
// Offsets a convex polygon outward by d with mitred corners (each vertex is the
// intersection of its two shifted edges).
function offsetPolygon(points,d){const n=points.length,cx=points.reduce((a,p)=>a+p[0],0)/n,cy=points.reduce((a,p)=>a+p[1],0)/n;
 const edges=points.map((p,i)=>{const q=points[(i+1)%n],dx=q[0]-p[0],dy=q[1]-p[1],len=Math.hypot(dx,dy)||1;let nx=dy/len,ny=-dx/len;
  if(nx*((p[0]+q[0])/2-cx)+ny*((p[1]+q[1])/2-cy)<0){nx=-nx;ny=-ny;}return [p[0]+nx*d,p[1]+ny*d,dx,dy];});
 return edges.map((e,i)=>{const m=edges[(i+n-1)%n],det=m[2]*e[3]-m[3]*e[2];if(Math.abs(det)<1e-12)return [e[0],e[1]];const t=((e[0]-m[0])*e[3]-(e[1]-m[1])*e[2])/det;return [m[0]+m[2]*t,m[1]+m[3]*t];});}
// Draws the identity badge, then the Coordinates v1.0 block (unless coordinateLabel:false).
function badge(ctx,box,lines,options){const o=withSettings(options);if(o.settings.look==='canvas')canvasSeal(ctx,box,lines,o);else drawBadge(ctx,box,lines,o);if(o.coordinateLabel!==false)coordinateLabel(ctx,box,lines,o);}
function drawBadge(ctx,box,lines,options){
 const settings=internal(options?.settings),text=settings.text,T=settings.thickness;
 if(text.mode==='none'||!settings.overlays.text)return;
 if(options?.points?.length===4&&warpedPoints(box,options.points))return drawBadge(projectedContext(ctx,box,options.points),box,lines,{...options,points:null});
 if(box.w<64||box.h<35)return;
 // The LED style has the AE badge size (85 % of v1) built in, so Text scale 100 % matches AE.
 const led=text.style==='led',scale=Math.max(.01,Number(options?.scale)||1)*text.scale*(led?.85:1),w=Math.min(260*scale,box.w*.72,box.h),h=w*.95;
 if(w<46)return;
 let x=box.x+(box.w-w)/2,y=box.y+(box.h-h)/2;const s=w/200;
 const inset=Math.max(4,w*.04);if(text.align.endsWith('left'))x=box.x+inset;else if(text.align.endsWith('right'))x=box.x+box.w-w-inset;
 if(text.align.startsWith('top'))y=box.y+inset;else if(text.align.startsWith('bottom'))y=box.y+box.h-h-inset;
 x+=text.offsetX*box.w/Math.max(1,Number(options?.nativeWidth)||box.w);y+=text.offsetY*box.h/Math.max(1,Number(options?.nativeHeight)||box.h);
 const label=labelText(settings,lines,options),name=label.badgeName,sizeText=label.badgeSize,style=text.style,plain=style==='plain';
 const plate=rgba(text.plateColor,text.plateOpacity),band=(top,height)=>T.background===1?[y+top*s,height*s]:[y+top*s+height*s*(1-T.background)/2,height*s*T.background];
 ctx.save();ctx.shadowBlur=0;ctx.shadowOffsetX=0;ctx.shadowOffsetY=0;ctx.lineJoin='miter';
 clipCabinets(ctx,box,options);
 if(text.rotation&&ctx.translate&&ctx.rotate){ctx.translate(x+w/2,y+h/2);ctx.rotate(text.rotation*Math.PI/180);ctx.translate(-x-w/2,-y-h/2);}
 const hexagon=(inset)=>{const cx=x+100*s,cy=y+95*s,k=1-inset;ctx.beginPath();[[100,5],[173,48],[173,142],[100,185],[27,142],[27,48]].forEach(([a,b],i)=>{const px=cx+(a-100)*s*k,py=cy+(b-95)*s*k;if(i)ctx.lineTo(px,py);else ctx.moveTo(px,py);});ctx.closePath();};
 const poly=list=>{ctx.beginPath();list.forEach(([a,b],i)=>{if(i)ctx.lineTo(x+a*s,y+b*s);else ctx.moveTo(x+a*s,y+b*s);});ctx.closePath();};
 if(settings.overlays.hex&&text.hexStyle==='ring'){
  // AE ring: one dark band outside a thin white inner edge; the interior stays clear.
  if(T.hex>0){const white=Math.max(1,1.5*s)*T.hex,dark=Math.max(2,8.8*s)*T.hex;
   poly(offsetPolygon(HEX_RING,(white+dark)/2/s));ctx.strokeStyle=plate;ctx.lineWidth=dark;ctx.stroke();
   poly(HEX_RING);ctx.strokeStyle='#ffffff';ctx.lineWidth=white;ctx.stroke();}}
 else if(settings.overlays.hex){hexagon(0);if(text.background){ctx.fillStyle=text.plateOpacity===1&&text.plateColor==='#080d14'?'rgba(4,8,13,.35)':rgba(text.plateColor,.35*text.plateOpacity);ctx.fill();}
  if(T.hex>0){ctx.strokeStyle='#070b10';ctx.lineWidth=Math.max(2,10*s)*T.hex;ctx.stroke();ctx.strokeStyle='#ffffff';ctx.lineWidth=Math.max(1,2.2*s)*T.hex;ctx.stroke();
   hexagon(.11);ctx.strokeStyle='#080d14';ctx.lineWidth=Math.max(1,2.6*s)*T.hex;ctx.stroke();}}
 const combined=style==='bar-a'?[name,sizeText].filter(Boolean).join(' · '):'';
 // LED style plates: a dark ribbon widening downward, ending on the badge centre
 // line, and a silver bar narrowing downward directly below it (badge units).
 const trapezoid=(top,height,topWidth,bottomWidth)=>{const [t,hh]=band(top,height),f=(t-y-top*s)/(height*s),g=f+hh/(height*s),at=v=>(topWidth+(bottomWidth-topWidth)*v)*s/2,cx=x+100*s;
  ctx.beginPath();ctx.moveTo(cx-at(f),t);ctx.lineTo(cx+at(f),t);ctx.lineTo(cx+at(g),t+hh);ctx.lineTo(cx-at(g),t+hh);ctx.closePath();ctx.fill();};
 if(text.background&&T.background>0){
  if(led){if(name){ctx.fillStyle=plate;trapezoid(56,39,172,215);}if(sizeText){ctx.fillStyle=text.barColor;trapezoid(95,29,157,132);}}
  else if(style==='bar-b'){if(name){const [top,height]=band(67,44);ctx.fillStyle=plate;ctx.fillRect(x+6*s,top,188*s,height);}if(sizeText){const [top,height]=band(115,28);ctx.fillStyle=text.barColor;ctx.fillRect(x+21*s,top,158*s,height);}}
  else if(style==='bar-a'&&combined){const [top,height]=band(115,28);ctx.fillStyle=text.barColor;ctx.fillRect(x+6*s,top,188*s,height);}
 }
 ctx.textAlign='center';ctx.textBaseline='alphabetic';ctx.fillStyle=text.color;
 const base=w*.086,max=w*.86,measure=(text,size)=>{ctx.font='700 '+size+'px Arial,sans-serif';return ctx.measureText?ctx.measureText(text).width:String(text).length*size*.55;};
 const fit=(text,size,width)=>{const length=measure(text,size);ctx.font='700 '+Math.min(size,size*width/Math.max(1,length))+'px Arial,sans-serif';};
 // Plain style: no plates, a plate-coloured outline under each string.
 if(plain){ctx.strokeStyle=plate;ctx.lineWidth=3*s;ctx.lineJoin='round';}
 const put=(value,px,py,width)=>{if(plain&&ctx.strokeText)ctx.strokeText(value,px,py,width);ctx.fillText(value,px,py,width);};
 if(style==='bar-a'){if(combined){ctx.fillStyle=text.background?text.barTextColor:text.color;fit(combined,w*.079,w*.86);put(combined,x+w/2,y+136*s,w*.86);}ctx.restore();return;}
 if(led){
  // Condensed bold type: Arial Bold drawn at 68 % (name) and 82 % (size) width.
  const squeeze=ctx.translate&&ctx.scale,putC=(value,py,width,k)=>{if(!squeeze)return put(value,x+w/2,py,width);ctx.save();ctx.translate(x+w/2,py);ctx.scale(k,1);put(value,0,0,width/k);ctx.restore();};
  const fitC=(value,size,width,k)=>fit(value,size,squeeze?width/k:width),nameSize=w*.16,nameMax=w*.84,nk=.68;
  if(name&&measure(name,nameSize)*nk<=nameMax*1.3){fitC(name,nameSize,nameMax,nk);putC(name,y+86*s,nameMax,nk);}
  else if(name){const words=name.split(/\s+/);let first='',second='',score=Infinity;
   if(words.length>1)for(let i=1;i<words.length;i++){const a=words.slice(0,i).join(' '),b=words.slice(i).join(' '),length=Math.max(measure(a,nameSize),measure(b,nameSize));if(length<score){score=length;first=a;second=b;}}
   else{const at=Math.ceil(name.length/2);first=name.slice(0,at);second=name.slice(at);}
   const size=nameSize*.58,length=Math.max(measure(first,size),measure(second,size))*nk;ctx.font='700 '+Math.min(size,size*nameMax/Math.max(1,length))+'px Arial,sans-serif';
   putC(first,y+74*s,nameMax,nk);putC(second,y+91*s,nameMax,nk);}
  if(sizeText){ctx.fillStyle=text.background?text.barTextColor:text.color;fitC(sizeText,w*.098,w*.68,.82);putC(sizeText,y+117*s,w*.68,.82);}
  ctx.restore();return;}
 if(name&&measure(name,base)<=max*1.22){fit(name,base,max);put(name,x+w/2,y+97*s,max);}
 else if(name) {
   const words=name.split(/\s+/);let first='',second='',score=Infinity;
   if(words.length>1)for(let i=1;i<words.length;i++){const a=words.slice(0,i).join(' '),b=words.slice(i).join(' '),length=Math.max(measure(a,base),measure(b,base));if(length<score){score=length;first=a;second=b;}}
   else {const at=Math.ceil(name.length/2);first=name.slice(0,at);second=name.slice(at);}
   const font=base*.79,length=Math.max(measure(first,font),measure(second,font));ctx.font='700 '+Math.min(font,font*max/Math.max(1,length))+'px Arial,sans-serif';
   put(first,x+w/2,y+84*s,max);put(second,x+w/2,y+103*s,max);
 }
 if(sizeText){ctx.fillStyle=text.background&&!plain?text.barTextColor:text.color;fit(sizeText,w*.079,w*.75);put(sizeText,x+w/2,y+136*s,w*.75);}
 ctx.restore();
}
// Coordinates v1.0: "- NAME -" / "W: 800 - H: 400" / "X: 1592 - Y: 1843".
// Independent of the text mode and of the badge size guards.
function coordinateLabel(ctx,box,lines,options){
 const o=withSettings(options),settings=o.settings,c=settings.coordinates;
 if(!c.label||!ctx.fillText||!(box.w>0&&box.h>0))return;
 if(o.points?.length===4&&warpedPoints(box,o.points))return coordinateLabel(projectedContext(ctx,box,o.points),box,lines,{...o,points:null});
 const rows=labelText(settings,lines,o).coordLines;if(!rows.length)return;
 const density=Math.max(.5,Number(o.density)||1),size=Math.max(7*density,Math.min(box.w,box.h)*.035)*c.scale,pad=6*density,lineHeight=size*1.25;
 const nw=Math.max(1,Number(o.nativeWidth)||box.w),nh=Math.max(1,Number(o.nativeHeight)||box.h),inside=!c.alignV.endsWith('outside')&&!c.alignH.endsWith('outside');
 ctx.save();ctx.shadowBlur=0;ctx.shadowOffsetX=0;ctx.shadowOffsetY=0;
 if(inside){ctx.beginPath();ctx.rect(box.x,box.y,box.w,box.h);ctx.clip();clipCabinets(ctx,box,o);}
 ctx.font='600 '+size+'px Arial,sans-serif';ctx.textBaseline='top';
 const bw=Math.max(...rows.map(t=>ctx.measureText?ctx.measureText(t).width:t.length*size*.55)),bh=rows.length*lineHeight;
 let x={'left-inside':box.x+pad,'left-outside':box.x-pad-bw,center:box.x+(box.w-bw)/2,'right-inside':box.x+box.w-pad-bw,'right-outside':box.x+box.w+pad}[c.alignH];
 let y={'top-inside':box.y+pad,'top-outside':box.y-pad-bh,center:box.y+(box.h-bh)/2,'bottom-inside':box.y+box.h-pad-bh,'bottom-outside':box.y+box.h+pad}[c.alignV];
 x+=c.offsetX*box.w/nw;y+=c.offsetY*box.h/nh;
 const align=c.alignH.startsWith('right')?'right':c.alignH==='center'?'center':'left',tx=align==='right'?x+bw:align==='center'?x+bw/2:x;
 if(c.rotation&&ctx.translate&&ctx.rotate){ctx.translate(x,y);ctx.rotate(c.rotation*Math.PI/180);ctx.translate(-x,-y);}
 if(c.background==='box'){ctx.fillStyle=rgba(settings.text.plateColor,.75*settings.text.plateOpacity);ctx.fillRect(x-4*density,y-4*density,bw+8*density,bh+8*density);}
 else if(c.background==='shadow'){ctx.shadowColor='rgba(0,0,0,.85)';ctx.shadowBlur=4*density;ctx.shadowOffsetX=1.5*density;ctx.shadowOffsetY=1.5*density;}
 ctx.textAlign=align;
 if(c.background==='outline'&&ctx.strokeText){ctx.strokeStyle=settings.text.plateColor;ctx.lineWidth=3*density;ctx.lineJoin='round';rows.forEach((t,i)=>ctx.strokeText(t,tx,y+i*lineHeight));}
 ctx.fillStyle=c.color;rows.forEach((t,i)=>ctx.fillText(t,tx,y+i*lineHeight));
 ctx.restore();
}
// Decorations share the cabinet union mask; an omitted cabinet stays black.
function clipCabinets(ctx,box,options){
 if(!Array.isArray(options?.cabinetRects))return;
 const nw=Math.max(1,Number(options.maskWidth)||Number(options.nativeWidth)||box.w),nh=Math.max(1,Number(options.maskHeight)||Number(options.nativeHeight)||box.h);
 ctx.beginPath();for(const r of options.cabinetRects)if([r.x,r.y,r.w,r.h].every(Number.isFinite)&&r.w>0&&r.h>0){
  const x=Math.max(0,r.x),y=Math.max(0,r.y),w=Math.min(nw,r.x+r.w)-x,h=Math.min(nh,r.y+r.h)-y;
  if(w>0&&h>0)ctx.rect(box.x+x/nw*box.w,box.y+y/nh*box.h,w/nw*box.w,h/nh*box.h);
 }ctx.clip();
}
// Canvas paths remain vector geometry on warped outputs. Text receives the
// local affine tangent of the same bilinear map instead of a blurred bitmap.
function projectedContext(ctx,box,points){
 const map=(x,y)=>{const u=(x-box.x)/Math.max(.001,box.w),v=(y-box.y)/Math.max(.001,box.h);return{x:points[0].x*(1-u)*(1-v)+points[1].x*u*(1-v)+points[2].x*u*v+points[3].x*(1-u)*v,y:points[0].y*(1-u)*(1-v)+points[1].y*u*(1-v)+points[2].y*u*v+points[3].y*(1-u)*v};};
 let matrix=[1,0,0,1,0,0];const saved=[],transform=(x,y)=>map(matrix[0]*x+matrix[2]*y+matrix[4],matrix[1]*x+matrix[3]*y+matrix[5]);
 const multiply=(a,b,c,d,e,f)=>{const m=matrix;matrix=[m[0]*a+m[2]*b,m[1]*a+m[3]*b,m[0]*c+m[2]*d,m[1]*c+m[3]*d,m[0]*e+m[2]*f+m[4],m[1]*e+m[3]*f+m[5]];};
 const point=(method,x,y)=>{const p=transform(x,y);ctx[method](p.x,p.y);};
 const rectangle=(x,y,w,h)=>{point('moveTo',x,y);point('lineTo',x+w,y);point('lineTo',x+w,y+h);point('lineTo',x,y+h);ctx.closePath();};
 const text=(method,value,x,y,max)=>{const p=transform(x,y),a=transform(x+1,y),b=transform(x,y+1);ctx.save();try{
  if(ctx.transform&&ctx.translate){ctx.translate(p.x,p.y);ctx.transform(a.x-p.x,a.y-p.y,b.x-p.x,b.y-p.y,0,0);ctx[method](value,0,0,max);}
  else ctx[method](value,p.x,p.y,max);
 }finally{ctx.restore();}};
 const api={save(){saved.push(matrix.slice());ctx.save();},restore(){matrix=saved.pop()||[1,0,0,1,0,0];ctx.restore();},
  translate(x,y){multiply(1,0,0,1,x,y);},scale(x,y){multiply(x,0,0,y,0,0);},rotate(a){multiply(Math.cos(a),Math.sin(a),-Math.sin(a),Math.cos(a),0,0);},
  moveTo(x,y){point('moveTo',x,y);},lineTo(x,y){point('lineTo',x,y);},rect:rectangle,
  fillRect(x,y,w,h){ctx.beginPath();rectangle(x,y,w,h);ctx.fill();},strokeRect(x,y,w,h){ctx.beginPath();rectangle(x,y,w,h);ctx.stroke();},
  fillText(...args){text('fillText',...args);},
  createLinearGradient(x1,y1,x2,y2){const a=transform(x1,y1),b=transform(x2,y2);return ctx.createLinearGradient(a.x,a.y,b.x,b.y);},
  ellipse(x,y,rx,ry,rotation,start,end){const count=64;for(let i=0;i<=count;i++){const a=start+(end-start)*i/count,px=x+Math.cos(a)*rx*Math.cos(rotation)-Math.sin(a)*ry*Math.sin(rotation),py=y+Math.cos(a)*rx*Math.sin(rotation)+Math.sin(a)*ry*Math.cos(rotation);point(i?'lineTo':'moveTo',px,py);}},
  arc(x,y,r,start,end){api.ellipse(x,y,r,r,0,start,end);}};
 if(typeof ctx.strokeText==='function')api.strokeText=(...args)=>text('strokeText',...args);
 if(typeof ctx.createRadialGradient==='function')api.createRadialGradient=(x0,y0,r0,x1,y1,r1)=>{const a=transform(x0,y0),b=transform(x1,y1),edge=transform(x1+r1,y1);return ctx.createRadialGradient(a.x,a.y,r0,b.x,b.y,Math.hypot(edge.x-b.x,edge.y-b.y));};
 return new Proxy(ctx,{get(target,key){return key in api?api[key]:typeof target[key]==='function'?target[key].bind(target):target[key];},set(target,key,value){target[key]=value;return true;}});
}
// Sides: full = v1 ramp; both = first at both edges; start/end = ramp over `thickness`.
function background(ctx,box,a,b,options){
 const settings=internal(options?.settings),g=settings.gradient;let first=a||'#272037',last=b||'#46385e';
 if(g.hue)last=hueRotate(last,g.hue);
 if(g.reverse)[first,last]=[last,first];
 const vertical=g.axis==='vertical',diagonal=g.axis==='diagonal',t=g.thickness;
 const fill=g.axis==='radial'&&ctx.createRadialGradient?ctx.createRadialGradient(box.x+box.w/2,box.y+box.h/2,0,box.x+box.w/2,box.y+box.h/2,Math.hypot(box.w,box.h)/2*t):ctx.createLinearGradient(box.x,box.y,box.x+(vertical?0:box.w),box.y+(vertical||diagonal?box.h:0));
 if(g.sides==='both'){fill.addColorStop(0,first);fill.addColorStop(t/2,last);fill.addColorStop(1-t/2,last);fill.addColorStop(1,first);}
 else if(g.sides==='start'){fill.addColorStop(0,first);fill.addColorStop(t,last);if(t<1)fill.addColorStop(1,last);}
 else if(g.sides==='end'){fill.addColorStop(0,last);if(t<1)fill.addColorStop(1-t,last);fill.addColorStop(1,first);}
 else{fill.addColorStop(0,first);fill.addColorStop(1,last);}
 return fill;
}
// Per-feature width: max(v1 floor × th/legacy, th × density); 0 hides. The
// defaults equal the legacy values, so v1 widths are reproduced exactly.
const lineWidth=(th,floor,legacy,density)=>th>0?Math.max(floor*(th/legacy),th*density):0;
function calibrationMarks(ctx,box,options={}){
 if(options.registration===false||!ctx.moveTo||!ctx.lineTo||!ctx.stroke)return;
 const settings=internal(options.settings),o=settings.overlays,T=settings.thickness,L=settings.lines,density=Math.max(.5,Number(options.density)||1),length=Math.min(18*density,box.w/8,box.h/8);
 if(length<3)return;
 const guide=alpha=>rgba(L.guideColor,alpha*L.guideOpacity),diagonal=lineWidth(T.diagonals,1,1,density),axis=lineWidth(T.axis,.8,.8,density),corner=lineWidth(T.corners,1.2,1,density),border=lineWidth(T.border,1.2,1,density),circle=lineWidth(T.circle,1.2,1,density);
 const G=settings.geometry,nw=Math.max(1,Number(options.nativeWidth)||box.w),nh=Math.max(1,Number(options.nativeHeight)||box.h),radius=Math.min(nw,nh)*G.circleRadius;
 const showCircle=o.circle&&circle&&ctx.ellipse;
 ctx.save();ctx.lineWidth=diagonal||Math.max(1,density);ctx.strokeStyle=guide(L.diagonalOpacity);
 if(o.diagonals&&diagonal){if(ctx.setLineDash)ctx.setLineDash([10*density,7*density]);
 ctx.beginPath();
 if(G.diagonalsToCircle&&showCircle){
  // Each dashed diagonal runs from its corner and stops on the circle.
  const cx=box.x+box.w/2,cy=box.y+box.h/2,keep=1-radius/(Math.hypot(nw,nh)/2);
  for(const [x,y]of [[box.x,box.y],[box.x+box.w,box.y+box.h],[box.x+box.w,box.y],[box.x,box.y+box.h]]){ctx.moveTo(x,y);ctx.lineTo(x+(cx-x)*keep,y+(cy-y)*keep);}}
 else{ctx.moveTo(box.x,box.y);ctx.lineTo(box.x+box.w,box.y+box.h);ctx.moveTo(box.x+box.w,box.y);ctx.lineTo(box.x,box.y+box.h);}
 ctx.stroke();}
 if(ctx.setLineDash)ctx.setLineDash([]);
 if(o.axis&&axis){ctx.lineWidth=axis;ctx.strokeStyle=guide(L.axisOpacity);ctx.beginPath();ctx.moveTo(box.x,box.y+box.h/2);ctx.lineTo(box.x+box.w,box.y+box.h/2);ctx.moveTo(box.x+box.w/2,box.y);ctx.lineTo(box.x+box.w/2,box.y+box.h);ctx.stroke();}
 let style=guide(1),width=corner||Math.max(1.2,density);const use=(s,w)=>{if(s!==style)ctx.strokeStyle=style=s;if(w!==width)ctx.lineWidth=width=w;};
 ctx.strokeStyle=style;ctx.lineWidth=width;ctx.beginPath();
 if(o.corners&&corner){for(const [x,y,dx,dy]of [[box.x,box.y,1,1],[box.x+box.w,box.y,-1,1],[box.x,box.y+box.h,1,-1],[box.x+box.w,box.y+box.h,-1,-1]]){ctx.moveTo(x+dx*length,y+dy*3*density);ctx.lineTo(x+dx*3*density,y+dy*3*density);ctx.lineTo(x+dx*3*density,y+dy*length);}ctx.stroke();}
 if(o.border&&border&&ctx.strokeRect){use(rgba(L.borderColor,L.borderOpacity),border);const inset=T.border===1?density:border/2;ctx.strokeRect(box.x+inset,box.y+inset,Math.max(0,box.w-2*inset),Math.max(0,box.h-2*inset));}
 if(showCircle){use(guide(1),circle);if(ctx.setLineDash)ctx.setLineDash(G.circleDash==='dashes'?[10*density,10*density]:[3*density,5*density]);ctx.beginPath();ctx.ellipse(box.x+box.w/2,box.y+box.h/2,radius*box.w/nw,radius*box.h/nh,0,0,Math.PI*2);ctx.stroke();}
 if(ctx.setLineDash)ctx.setLineDash([]);ctx.restore();
}
// Canvas look (2026-11-15, the user's rule: what they pick on the Grid Tool canvas is the output too). Each screen as on
// that canvas: its own colour, the checker picked there (small checks, LED modules, cabinets, the panel's LED dots or
// plain), a thin outline, and the user's DVI badge as the seal. Sizes are output pixels, as in the canvas download:
// 10 px checks, 8 px dots, 250 mm modules, cabinet numbers from 18 px, the seal from 120 px across. Warped outputs stay
// vector (at most 4096 checks or dots, merged on large screens); flat ones fill the checks and dots with one pattern.
const CANVAS_INSET='#020203',CANVAS_TEXT='#e7e8eb',SEAL_GOLD='#dc9a10',SEAL_WARM_RING='#e8022e',/* a gold, yellow or orange centre takes DVI red, as in the Grid Tool (2026-11-15) */SEAL_FONT="Montserrat,'Segoe UI',Arial,sans-serif",SEAL_RIBBON='Godrick',SEAL_CREDIT=['Afro Unity Group','Godrick'];
// Seal name (the user, 2026-11-18: Godrick by default, "but i think it would be better if the user or client is able to" put
// "their preferred name", and then "we still need the Godrick or afro unity Group some where"). settings.canvas.ribbon holds
// their name; empty is Godrick. With their own name on the ribbon the seal keeps Afro Unity Group · Godrick in small type in
// its outer band, under the ribbon (a name of theirs that already says one of the two leaves that one out).
function sealName(value){return String(value==null?'':value).replace(/\s+/g,' ').trim().slice(0,24).trim();}
function sealNames(settings){const own=sealName(settings?.canvas?.ribbon),mine=!own||own.toLowerCase()===SEAL_RIBBON.toLowerCase(),ribbon=mine?SEAL_RIBBON:own,low=ribbon.toLowerCase(),mode=settings?.canvas?.credit;
 // the makers' line (settings.canvas.credit): Automatic shows it only under someone else's name, on shows it on every seal
 // (under Godrick it reads Afro Unity Group), off never
 if(mode==='off'||(mine&&mode!=='on'))return {ribbon,credit:'',own:mine?'':own};
 return {ribbon,credit:SEAL_CREDIT.filter(name=>!low.includes(name.toLowerCase())).join(' · '),own:mine?'':own};}
const SEAL_BODIES={'#e8022e':'#3e3f47','#d41367':'#3e3f47','#e02927':'#54565a','#0067c8':'#3e3f47','#17458f':'#54565a','#009739':'#275d38','#00adbb':'#006271','#901f93':'#572c5f'};
function screenOf(linked){ // a Grid card as Chaser knows it (ShowaveGridLayout.projectCabinetsBySlice) → the screen this look draws
 if(!linked||typeof linked!=='object')return null;
 return {name:String(linked.name||''),main:linked.mainScreen===true,wall:String(linked.wallName||''),color:hexColor(linked.color,''),cols:Number(linked.cols)||0,rows:Number(linked.rows)||0,panels:Array.isArray(linked.cabinetRects)?linked.cabinetRects.length:0,
  cabinet:{widthMm:Number(linked.cabinetW)||0,heightMm:Number(linked.cabinetH)||0,pixelsW:Number(linked.pixelsW)||0,pixelsH:Number(linked.pixelsH)||0}};}
function inkOn(hex){const [r,g,b]=rgb(hex);return .299*r+.587*g+.114*b>150?'#14161a':'#ffffff';}
function warmColour(hex){const [r,g,b]=rgb(hex).map(v=>v/255),mx=Math.max(r,g,b),mn=Math.min(r,g,b),d=mx-mn,l=(mx+mn)/2;if(d<.2)return false;
 let h=mx===r?((g-b)/d)%6:mx===g?(b-r)/d+2:(r-g)/d+4;h*=60;if(h<0)h+=360;return d/(1-Math.abs(2*l-1))>=.35&&h>=18&&h<=65;}
function canvasColour(o){return hexColor(o.screen?.color,'')||hexColor(o.accent,'')||'#0a84ff';}
function canvasCells(o,nw,nh){ // the cabinets in output pixels: the Grid card's own rectangles, else an even columns × rows grid
 const mw=Math.max(1,Number(o.maskWidth)||nw),mh=Math.max(1,Number(o.maskHeight)||nh),kx=nw/mw,ky=nh/mh;
 if(Array.isArray(o.cabinetRects)&&o.cabinetRects.length)return o.cabinetRects.filter(r=>[r.x,r.y,r.w,r.h].every(Number.isFinite)&&r.w>0&&r.h>0)
  .map(r=>({x:r.x*kx,y:r.y*ky,w:r.w*kx,h:r.h*ky,column:r.column||0,row:r.row||0,number:Number.isFinite(r.number)?r.number:null}));
 const cols=Math.max(1,Math.round(Number(o.columns)||Number(o.screen?.cols)||8)),rows=Math.max(1,Math.round(Number(o.rows)||Number(o.screen?.rows)||8)),out=[];
 for(let r=0;r<rows;r++)for(let c=0;c<cols;c++)out.push({x:c*nw/cols,y:r*nh/rows,w:nw/cols,h:nh/rows,column:c,row:r,number:null});
 return out;}
function canvasLook(ctx,box,o){
 const fill=o.settings.canvas.fill,colour=canvasColour(o),main=!!o.screen?.main;
 const nw=Math.max(1,Number(o.nativeWidth)||box.w),nh=Math.max(1,Number(o.nativeHeight)||box.h),kx=box.w/nw,ky=box.h/nh,X=v=>box.x+v*kx,Y=v=>box.y+v*ky;
 const base=mix(CANVAS_INSET,colour,fill==='mask'?.07:main?.28:.2),tone=mix(base,colour,.24),dot=mix(colour,CANVAS_TEXT,.2);
 ctx.save();ctx.beginPath();ctx.rect(box.x,box.y,box.w,box.h);ctx.clip();clipCabinets(ctx,box,o);
 ctx.fillStyle=base;ctx.fillRect(box.x,box.y,box.w,box.h);
 if(fill==='checks'||fill==='mask'){
  const cell=fill==='checks'?10:8,doc=global.document;
  if(!o._projected&&ctx.createPattern&&doc?.createElement){
   const tile=doc.createElement('canvas'),t=tile.getContext('2d'),n=fill==='checks'?cell*2:cell;tile.width=tile.height=n;
   if(fill==='checks'){t.fillStyle=tone;t.fillRect(0,0,cell,cell);t.fillRect(cell,cell,cell,cell);}else{t.fillStyle=dot;t.beginPath();t.arc(cell/2,cell/2,1.6,0,Math.PI*2);t.fill();}
   const pattern=ctx.createPattern(tile,'repeat');
   if(pattern){if(pattern.setTransform&&typeof DOMMatrix==='function')pattern.setTransform(new DOMMatrix().translate(box.x,box.y).scale(kx,ky));ctx.fillStyle=pattern;ctx.fillRect(box.x,box.y,box.w,box.h);}
  }else{
   const merge=Math.max(1,Math.ceil(Math.sqrt(nw*nh/(cell*cell)/VISUAL_LIMIT))),step=cell*merge,cols=Math.ceil(nw/step),rows=Math.ceil(nh/step),r0=1.6*merge;
   ctx.fillStyle=fill==='checks'?tone:dot;
   for(let r=0;r<rows;r++)for(let c=0;c<cols;c++){
    if(fill==='checks'){if((r+c)%2===0)ctx.fillRect(X(c*step),Y(r*step),step*kx,step*ky);}
    else ctx.fillRect(X((c+.5)*step-r0),Y((r+.5)*step-r0),2*r0*kx,2*r0*ky);}
  }
 }else if(fill==='modules'||fill==='cabinets'){
  const cells=canvasCells(o,nw,nh),cab=o.screen?.cabinet||{},nx=cab.widthMm/250,ny=cab.heightMm/250,whole=v=>v>=1&&Math.abs(v-Math.round(v))<1e-6;
  const split=fill==='modules'&&whole(nx)&&whole(ny)&&cells.length*Math.round(nx)*Math.round(ny)<=VISUAL_LIMIT?[Math.round(nx),Math.round(ny)]:[1,1];
  const cols=Math.max(1,Number(o.screen?.cols)||Math.max(0,...cells.map(c=>c.column))+1);
  for(const c of cells){
   if(fill==='cabinets'){ctx.fillStyle=mix(CANVAS_INSET,colour,(c.row+c.column)%2?.15:.3);ctx.fillRect(X(c.x),Y(c.y),c.w*kx,c.h*ky);continue;}
   const mw=c.w/split[0],mh=c.h/split[1];ctx.fillStyle=tone;
   for(let j=0;j<split[1];j++)for(let i=0;i<split[0];i++)if((c.column*split[0]+i+c.row*split[1]+j)%2===0)ctx.fillRect(X(c.x+i*mw),Y(c.y+j*mh),mw*kx,mh*ky);
  }
  if(fill==='modules'&&ctx.strokeRect){ctx.strokeStyle=rgba(colour,.65);ctx.lineWidth=1;for(const c of cells)ctx.strokeRect(X(c.x),Y(c.y),c.w*kx,c.h*ky);}
  if(fill==='cabinets'&&ctx.fillText){ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle=rgba(CANVAS_TEXT,.62);
   for(const c of cells){const w=c.w*kx,h=c.h*ky;if(Math.min(w,h)<18)continue;ctx.font='600 '+Math.min(w,h)*.3+'px '+SEAL_FONT;
    ctx.fillText(String(c.number||c.row*cols+c.column+1).padStart(2,'0'),X(c.x)+w/2,Y(c.y)+h/2);}}
 }
 const edge=Math.max(1,(main?2.5:1.5)*Math.min(1,Math.max(kx,ky)));
 if(ctx.strokeRect){ctx.strokeStyle=colour;ctx.lineWidth=edge;ctx.strokeRect(box.x+edge/2,box.y+edge/2,Math.max(0,box.w-edge),Math.max(0,box.h-edge));}
 if(o.label)badge(ctx,box,o.label,o);
 ctx.restore();
 return {kind:fill==='cabinets'?'cabinets':'calibration',columns:Number(o.columns)||0,rows:Number(o.rows)||0,look:'canvas'};
}
function sealWords(label,name,res){ // the centre: MAIN SCREEN or the wall, the name (two balanced lines once long), the resolution
 const words=name.trim().split(/\s+/),two=name.length>12&&words.length>1;let names=[name];
 if(two){let best=1,gap=Infinity;for(let k=1;k<words.length;k++){const d=Math.abs(words.slice(0,k).join(' ').length-words.slice(k).join(' ').length);if(d<gap){gap=d;best=k;}}names=[words.slice(0,best).join(' '),words.slice(best).join(' ')];}
 return [[label,68,480],...names.map(t=>[t,two?150:254,600]),[res,68,480]].filter(l=>l[0]);}
function panelWords(screen,o){ // "20 × 3 panels", or the real number once panels are left out (the Grid Tool's Blank panels): "58 panels (20 × 3, 2 blank)"
 const cols=Number(screen.cols)||0,rows=Number(screen.rows)||0,total=cols*rows;if(!total)return '';
 const given=Number(screen.panels),drawn=Array.isArray(o?.cabinetRects)?o.cabinetRects.length:0,real=given>0&&given<total?given:drawn>0&&drawn<total?drawn:total;
 return real<total?real+' panels ('+cols+' × '+rows+', '+(total-real)+' blank)':cols+' × '+rows+' panels';}
function canvasSeal(ctx,box,lines,o){
 if(!o.settings.canvas.seal||!ctx.fillText||!ctx.measureText)return;
 if(o.points?.length===4&&warpedPoints(box,o.points))return canvasSeal(projectedContext(ctx,box,o.points),box,lines,{...o,points:null});
 const nw=Math.max(1,Number(o.nativeWidth)||box.w),nh=Math.max(1,Number(o.nativeHeight)||box.h),k=Math.min(box.w/nw,box.h/nh);
 const d=Math.min(Math.min(box.w,box.h)*.62,Math.max(box.w,box.h)*.5);if(!(d>=Math.max(40,120*Math.min(1,k))))return;
 const screen=o.screen||{},colour=canvasColour(o),body=SEAL_BODIES[colour]||'#3e3f47',accent=warmColour(colour)?SEAL_WARM_RING:SEAL_GOLD,ribInk='#ffffff',ink=inkOn(colour);
 const look=sealLook(o.settings),design=look.design,names=sealNames(o.settings),S=d/1184,CX=box.x+box.w/2,CY=box.y+box.h/2,s=S*design.scale,cx=CX,cy=CY+design.down*S,up=t=>String(t||'').toLocaleUpperCase(),num=v=>Math.round(v).toLocaleString('en-US'),res=num(nw)+' × '+num(nh)+' px';
 const cab=screen.cabinet||{},round=v=>Math.round(v*10)/10,px=cab.widthMm>0&&cab.pixelsW>0?round(cab.widthMm/cab.pixelsW):0,py=cab.heightMm>0&&cab.pixelsH>0?round(cab.heightMm/cab.pixelsH):0;
 const spec=[panelWords(screen,o),px?'P'+px+(py&&Math.abs(px-py)>.05?' × '+py:'')+' · '+round(cab.widthMm)+' × '+round(cab.heightMm)+' mm':''].filter(Boolean).join(' · ');
 const name=String(screen.name||(lines||[])[0]||'Display'),label=screen.main?'Main screen':screen.wall||'LED screen';
 const at=(x,y)=>[cx+x*s,cy+y*s],ang=(x,y)=>Math.atan2(y,x);
 const arc=(r,a0,a1,n=40)=>{for(let i=0;i<=n;i++){const a=a0+(a1-a0)*i/n;ctx.lineTo(cx+r*s*Math.cos(a),cy+r*s*Math.sin(a));}};
 const ring=r=>{ctx.beginPath();ctx.moveTo(cx+r*s,cy);arc(r,0,Math.PI*2,96);ctx.closePath();};
 ctx.save();ctx.shadowBlur=0;ctx.shadowOffsetX=0;ctx.shadowOffsetY=0;ctx.lineJoin='round';
 if(design.key==='round'){ring(592);ctx.lineWidth=14*s;ctx.strokeStyle=look.rim[0];ctx.stroke();ctx.fillStyle=body;ctx.fill();ctx.lineWidth=11*s;ctx.strokeStyle=look.rim[1];ctx.stroke();}
 else{ // another outline, as in the Badge Maker: the parts behind it, the body with its rim, then the accents on its bare parts
  const inner=sealPolys(design.key),tint=p=>p==='body'?body:p==='disc'?colour:p==='white'?'#ffffff':p==='stud'?'rgba(255,255,255,.38)':accent;
  const trace=polys=>{ctx.beginPath();for(const poly of polys){poly.forEach((p,i)=>ctx[i?'lineTo':'moveTo'](CX+(p[0]-620)*S,CY+(p[1]-620)*S));ctx.closePath();}};
  for(const part of inner.under){trace(part.polys);ctx.fillStyle=tint(part.paint);ctx.fill();}
  trace(inner.outline);ctx.lineWidth=14*S;ctx.strokeStyle=look.rim[0];ctx.stroke();ctx.fillStyle=body;ctx.fill();ctx.lineWidth=11*S;ctx.strokeStyle=look.rim[1];ctx.stroke();
  for(const part of names.credit&&inner.overCredit||inner.over){trace(part.polys);ctx.fillStyle=tint(part.paint);ctx.fill();}}
 ctx.strokeStyle='#ffffff';
 ring(509);ctx.lineWidth=18*s;ctx.stroke();ring(482);ctx.lineWidth=34*s;ctx.strokeStyle=accent;ctx.stroke();
 ring(364);ctx.fillStyle=colour;ctx.fill();
 ctx.fillStyle='#ffffff';ctx.beginPath();ctx.moveTo(...at(-34.6,-226));ctx.lineTo(...at(-104,-348.8));arc(364,ang(-104,-348.8),ang(285.4,-226));ctx.closePath();ctx.fill();
 ctx.beginPath();ctx.moveTo(...at(37,222.5));ctx.lineTo(...at(103.7,348.9));arc(364,ang(103.7,348.9),ang(-288.1,222.5));ctx.closePath();ctx.fill();
 ctx.fillStyle=accent;ctx.beginPath();ctx.moveTo(...at(-162.7,327.8));arc(366,ang(-162.7,327.8),ang(162.7,327.8));ctx.lineTo(...at(221.9,447));arc(499,ang(221.9,447),ang(-221.9,447));ctx.closePath();ctx.fill();
 ctx.textAlign='center';ctx.textBaseline='alphabetic';
 const along=(text,size,radius,centre,dir,maxLen)=>{ // glyph by glyph round the circle: dir 1 over the top (tops outward), -1 under the bottom (tops inward)
  const font=v=>'600 '+v*s+'px '+SEAL_FONT,chars=[...text];ctx.font=font(size);let widths=chars.map(ch=>ctx.measureText(ch).width),total=widths.reduce((a,b)=>a+b,0);
  if(total>maxLen*s){const f=maxLen*s/total;ctx.font=font(size*f);widths=widths.map(w=>w*f);total=maxLen*s;}
  let x=-total/2;const R=radius*s;
  chars.forEach((ch,i)=>{const a=centre+dir*(x+widths[i]/2)/R;ctx.save();ctx.translate(cx,cy);ctx.rotate(dir>0?a+Math.PI/2:a-Math.PI/2);ctx.fillText(ch,0,dir>0?-R:R);ctx.restore();x+=widths[i];});};
 ctx.fillStyle='#ffffff';along(up([res,spec].filter(Boolean).join(' · ')),70,388,-Math.PI/2,1,1900);
 ctx.fillStyle=ribInk;along(up(names.ribbon),66,441,Math.PI/2,-1,380);
 if(names.credit){ctx.fillStyle='rgba(255,255,255,.9)';along(up(names.credit),42,design.credit,Math.PI/2,-1,900*design.credit/567);} // their own name is on the ribbon: the makers stay on the seal
 // the centre words, fitted as the badge maker does (condensed up to 20 %, then smaller), stacked by capital height with
 // even gaps and centred between the two white cuts
 const words=sealWords(up(label),up(name),up(res)).map(([text,size,max])=>{ctx.font='700 '+size*s+'px '+SEAL_FONT;const w=ctx.measureText(text).width/s;
  if(w<=max)return {text,size,sx:1};if(w*.8<=max)return {text,size,sx:max/w};return {text,size:size*max/(w*.8),sx:.8};});
 const gap=words.length>3?32:44;let y=-2-(words.reduce((a,w)=>a+.7*w.size,0)+gap*(words.length-1))/2;ctx.fillStyle=ink;
 for(const w of words){y+=.7*w.size;ctx.save();ctx.translate(cx,cy+y*s);ctx.scale(w.sx,1);ctx.font='700 '+w.size*s+'px '+SEAL_FONT;ctx.fillText(w.text,0,0);ctx.restore();y+=gap;}
 ctx.restore();
}
function paint(ctx,box,options){
 const o=withSettings(options),settings=o.settings,custom=settings.tile.mode==='custom',real=!!o.realCabinets||Array.isArray(o.cabinetRects),rects=Array.isArray(o.cabinetRects)?o.cabinetRects:null;
 if(o.points?.length===4)return paint(projectedContext(ctx,box,o.points),box,{...o,points:null,_projected:true});
 if(settings.look==='canvas')return canvasLook(ctx,box,o);
 const nativeW=Math.max(1,Number(o.nativeWidth)||box.w),nativeH=Math.max(1,Number(o.nativeHeight)||box.h);
 const maskW=Math.max(1,Number(o.maskWidth)||nativeW),maskH=Math.max(1,Number(o.maskHeight)||nativeH);
 let cols=custom?nativeW/settings.tile.width:real?Math.max(.001,+o.columns||8):Math.max(1,Math.round(+o.columns||8)),rows=custom?nativeH/settings.tile.height:real?Math.max(.001,+o.rows||8):Math.max(1,Math.round(+o.rows||8));
 const sizing={columns:cols,rows,cabinetCount:rects&&!custom?rects.length:undefined,realCabinets:real&&!custom,width:nativeW,height:nativeH};
 let plan=null,numberingOn=settings.numbering.enabled;
 // strict (default) keeps the v1 throw; strict:false draws merged k×k tiles instead.
 if(o.strict!==false)checkDensity(settings,[sizing]);
 else{plan=densityPlan(settings,sizing);numberingOn=plan.numbering;if(plan.merge>1&&!(rects&&!custom)){const k=plan.merge;cols=custom||real?cols/k:Math.max(1,Math.round(cols/k));rows=custom||real?rows/k:Math.max(1,Math.round(rows/k));}
  if(!(rects&&!custom)&&!Number.isFinite(cols*rows))throw new RangeError('Visual tile grid for '+nativeW+' × '+nativeH+' cannot be drawn. Choose a finite output size.');}
 const colors=cellColors(o),gradient=settings.gradient;let a=colors.backgroundA,b=colors.backgroundB;
 if(gradient.strength!==.24){const mid=mix(a,b,.5);a=mix(mid,'#000000',gradient.strength);b=mix(mid,'#ffffff',gradient.strength*.4);}
 const fill=background(ctx,box,a,b,o),cw=box.w/cols,ch=box.h/rows,density=Math.max(.5,Number(o.density)||1),palCount=settings.colorMode==='triple'?3:settings.colorMode==='single'?1:2;
 const makeFills=deg=>{const rot=c=>deg?hueRotate(c,deg):c;
  if(colors.tiles)return colors.tiles.map(color=>background(ctx,box,mix(rot(color),'#000000',gradient.strength),mix(rot(color),'#ffffff',gradient.strength*.25),o));
  const tile=rot(colors.tile);return [gradient.strength===.24?tile:background(ctx,box,mix(tile,'#000000',gradient.strength),tile,o),deg?background(ctx,box,rot(a),rot(b),o):fill,mix(tile,'#ffffff',.28)];};
 const tileFills=makeFills(0),fillCache=new Map([[0,tileFills]]),hue=settings.hue,shifted=['columns','rows','diagonal'].includes(hue.shiftMode)&&hue.shift!==0;
 const fillsAt=(col,r)=>{if(!shifted)return tileFills;const step=hue.shiftMode==='columns'?col:hue.shiftMode==='rows'?r:col+r,deg=Math.round(((step*hue.shift)%360+360)%360*100)/100%360;
  let found=fillCache.get(deg);if(!found){found=makeFills(deg);fillCache.set(deg,found);}return found;};
 const T=settings.thickness,blend=settings.lines.blend!=='normal'?settings.lines.blend:null,xWidth=lineWidth(T.cellX,.65,.65,density),gridWidth=lineWidth(T.grid,1,1,density);
 const gapX=settings.tile.gap?settings.tile.gap/nativeW*box.w:0,gapY=settings.tile.gap?settings.tile.gap/nativeH*box.h:0,invert=settings.tile.invert?1:0;
 const center=settings.tile.origin==='center'&&!real&&!(rects&&!custom),ox=center?-(Math.ceil(cols)-cols)/2:0,oy=center?-(Math.ceil(rows)-rows)/2:0;
 const drawCols=center?Math.ceil(cols-ox-1e-9):cols,drawRows=center?Math.ceil(rows-oy-1e-9):rows,numCols=Math.ceil(drawCols),numRows=Math.ceil(drawRows);
 ctx.save();ctx.beginPath();ctx.rect(box.x,box.y,box.w,box.h);ctx.clip();ctx.fillStyle=rects?'#050609':fill;ctx.fillRect(box.x,box.y,box.w,box.h);
 clipCabinets(ctx,box,o);
 const draw=(x,y,w,h,column,row,partial,number)=>{
   if(![x,y,w,h].every(Number.isFinite)||w<=0||h<=0)return;
   let col=column,r=row;const virtual=settings.virtual;
   if(virtual.enabled){const groupW=Math.max(1,Math.ceil(cols/virtual.columns)),groupH=Math.max(1,Math.ceil(rows/virtual.rows));
    const shiftedCol=column-Math.round(virtual.offsetX/nativeW*cols),shiftedRow=row-Math.round(virtual.offsetY/nativeH*rows),mod=(v,m)=>(v%m+m)%m;
    if(virtual.mirrorX)col=shiftedCol+groupW-1-2*mod(shiftedCol,groupW);
    if(virtual.mirrorY)r=shiftedRow+groupH-1-2*mod(shiftedRow,groupH);
   }
   const parity=col+r+(o.parityOffset||0)+invert;ctx.fillStyle=fillsAt(col,r)[(parity%palCount+palCount)%palCount];
   const fx=gapX?x+gapX/2:x,fy=gapY?y+gapY/2:y,fw=gapX?Math.max(0,w-gapX):w,fh=gapY?Math.max(0,h-gapY):h;
   if(o._projected){const left=Math.max(fx,box.x),top=Math.max(fy,box.y),right=Math.min(fx+fw,box.x+box.w),bottom=Math.min(fy+fh,box.y+box.h);if(right>left&&bottom>top)ctx.fillRect(left,top,right-left,bottom-top);}
   else ctx.fillRect(fx,fy,fw,fh);
   const lined=(settings.overlays.cellX||settings.overlays.texture)&&w>=5&&h>=5&&ctx.moveTo&&ctx.lineTo&&ctx.fill&&ctx.stroke,gridded=settings.overlays.grid&&gridWidth>0&&w>=4&&h>=4&&ctx.strokeRect;
   let previous=null;if(blend&&(lined||gridded)){previous={value:ctx.globalCompositeOperation};ctx.globalCompositeOperation=blend;}
   // The Virtual Tiles reference uses four triangular facets and a fine X in
   // each tile. They remain vector geometry, including exact edge cabinets.
   if(lined){
    if(settings.overlays.texture){
     ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+w,y);ctx.lineTo(x+w/2,y+h/2);ctx.closePath();ctx.fillStyle='rgba(255,255,255,.12)';ctx.fill();
     ctx.beginPath();ctx.moveTo(x,y+h);ctx.lineTo(x+w,y+h);ctx.lineTo(x+w/2,y+h/2);ctx.closePath();ctx.fillStyle='rgba(1,5,12,.16)';ctx.fill();
    }
    if(settings.overlays.cellX&&xWidth){ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+w,y+h);ctx.moveTo(x+w,y);ctx.lineTo(x,y+h);ctx.strokeStyle=colors.x;ctx.lineWidth=xWidth;ctx.stroke();}
   }
   if(gridded){ctx.strokeStyle=colors.grid;ctx.lineWidth=gridWidth;ctx.strokeRect(x,y,w,h);}
   if(previous)ctx.globalCompositeOperation=previous.value||'source-over';
   if(partial){const right=Math.min(x+w,box.x+box.w),bottom=Math.min(y+h,box.y+box.h);ctx.strokeStyle=colors.partial;ctx.lineWidth=Math.max(1.5,density);if(ctx.strokeRect)ctx.strokeRect(x,y,right-x,bottom-y);if(ctx.moveTo&&ctx.lineTo&&ctx.stroke){const d=Math.min(12*density,right-x,bottom-y);ctx.beginPath();ctx.moveTo(right-d,bottom);ctx.lineTo(right,bottom-d);ctx.stroke();}}
   const n=settings.numbering,size=Math.min(64*density,Math.min(w,h)*.2*n.scale);
   if(numberingOn&&size>=4&&ctx.fillText){const columns=numCols,rowsCount=numRows;
    const index=Number.isFinite(number)?number-1:n.direction==='column'?col*rowsCount+r:n.direction==='column-snake'?col*rowsCount+(col%2?rowsCount-1-r:r):r*columns+(n.direction==='snake'&&r%2?columns-1-col:col);
    const label=String(n.start+index),tx=x+w/2+n.offsetX/nativeW*box.w,ty=y+h/2+n.offsetY/nativeH*box.h;
    ctx.save();ctx.globalAlpha=(Number.isFinite(ctx.globalAlpha)?ctx.globalAlpha:1)*n.opacity;ctx.textAlign='center';ctx.textBaseline='middle';ctx.font='700 '+size+'px Arial,sans-serif';ctx.fillStyle=n.colorMode==='white'?'#ffffff':n.colorMode==='black'?'#000000':n.color;
    if(n.stroke&&ctx.strokeText&&T.numbering>0){ctx.strokeStyle=n.strokeColor;ctx.lineWidth=Math.max(T.numbering/.12,size*T.numbering);ctx.strokeText(label,tx,ty,w*.88);}ctx.fillText(label,tx,ty,w*.88);ctx.restore();
   }
 };
 if(rects&&!custom){for(const r of rects)draw(box.x+r.x/maskW*box.w,box.y+r.y/maskH*box.h,r.w/maskW*box.w,r.h/maskH*box.h,r.column||0,r.row||0,r.x+r.w>maskW+1e-7||r.y+r.h>maskH+1e-7,r.number);}
 else if(center){for(let y=0;y<drawRows;y++)for(let x=0;x<drawCols;x++)draw(box.x+(x+ox)*cw,box.y+(y+oy)*ch,cw,ch,x,y,false);}
 else for(let y=0;y<rows;y++)for(let x=0;x<cols;x++)draw(box.x+x*cw,box.y+y*ch,cw,ch,x,y,!custom&&real&&(x+1>cols+1e-7||y+1>rows+1e-7));
 if(gradient.feather>0){const feather=gradient.feather*.49;for(const vertical of [false,true]){const f=ctx.createLinearGradient(box.x,box.y,box.x+(vertical?0:box.w),box.y+(vertical?box.h:0));f.addColorStop(0,'rgba(0,0,0,.78)');f.addColorStop(feather,'rgba(0,0,0,0)');f.addColorStop(1-feather,'rgba(0,0,0,0)');f.addColorStop(1,'rgba(0,0,0,.78)');ctx.fillStyle=f;ctx.fillRect(box.x,box.y,box.w,box.h);}}
 if(settings.overlays.texture&&o.texture!==false&&o.registration!==false&&ctx.moveTo&&ctx.lineTo&&ctx.stroke){ctx.save();if(blend)ctx.globalCompositeOperation=blend;ctx.strokeStyle='rgba(245,250,255,.055)';ctx.lineWidth=Math.max(.7,density*.7);ctx.beginPath();const step=Math.max(24*density,Math.min(box.w,box.h)/10);for(let d=-box.h;d<box.w;d+=step){ctx.moveTo(box.x+d,box.y);ctx.lineTo(box.x+d+box.h,box.y+box.h);}ctx.stroke();ctx.restore();}
 if(settings.virtual.enabled){const v=settings.virtual,gw=box.w/v.columns,gh=box.h/v.rows,dx=v.offsetX/nativeW*box.w,dy=v.offsetY/nativeH*box.h;ctx.save();ctx.strokeStyle=rgba(settings.lines.guideColor,v.opacity*settings.lines.guideOpacity);ctx.lineWidth=Math.max(1.5,density*1.5);if(ctx.setLineDash)ctx.setLineDash([6*density,4*density]);for(let row=0;row<v.rows;row++)for(let col=0;col<v.columns;col++)ctx.strokeRect(box.x+col*gw+dx,box.y+row*gh+dy,gw,gh);ctx.restore();}
 calibrationMarks(ctx,box,o);if(o.label)badge(ctx,box,o.label,o);ctx.restore();
 if(settings.coordinates.corners&&o.registration!==false){ctx.save();ctx.beginPath();ctx.rect(box.x,box.y,box.w,box.h);ctx.clip();clipCabinets(ctx,box,o);ctx.font='600 '+Math.max(6,10*density)+'px Arial,sans-serif';ctx.fillStyle=settings.coordinates.color;ctx.textBaseline='top';
  const ox=Number(o.outputX)||0,oy=Number(o.outputY)||0,pad=4*density;
  for(const [rx,ry]of [[0,0],[1,0],[0,1],[1,1]]){ctx.textAlign=rx?'right':'left';ctx.textBaseline=ry?'bottom':'top';ctx.fillText('X'+Math.round(ox+rx*nativeW)+' Y'+Math.round(oy+ry*nativeH),box.x+(rx?box.w-pad:pad),box.y+(ry?box.h-pad:pad),box.w*.47);}ctx.restore();}
 const result={kind:real&&!custom?'cabinets':'calibration',columns:cols,rows};
 if(plan){result.merged=plan.merge;result.numbered=numberingOn;result.warnings=plan.warnings;}
 return result;
}
function paintQuad(ctx,points,options){const xs=points.map(p=>p.x),ys=points.map(p=>p.y),box={x:Math.min(...xs),y:Math.min(...ys),w:Math.max(...xs)-Math.min(...xs),h:Math.max(...ys)-Math.min(...ys)};return paint(ctx,box,{...options,points});}
function csv(text){const rows=[];let row=[],field='',quoted=false;for(let i=0;i<text.length;i++){const c=text[i];if(c==='"'){if(quoted&&text[i+1]==='"'){field+='"';i++;}else quoted=!quoted;}else if(c===','&&!quoted){row.push(field);field='';}else if((c==='\n'||c==='\r')&&!quoted){if(c==='\r'&&text[i+1]==='\n')i++;row.push(field);if(row.some(v=>v.trim()))rows.push(row);row=[];field='';}else field+=c;}if(quoted)throw Error('Unclosed CSV quote.');row.push(field);if(row.some(v=>v.trim()))rows.push(row);const head=(rows.shift()||[]).map(s=>s.trim());return rows.map(r=>Object.fromEntries(head.map((h,i)=>[h,r[i]||''])));}
function library(text){if(text.length>2000000)throw Error('Library limit is 2 MB.');let data;const clean=text.replace(/^﻿/,'').trim();if(clean.startsWith('{')||clean.startsWith('[')){data=JSON.parse(clean);data=Array.isArray(data)?data:data.cabinets;}else data=csv(clean);if(!Array.isArray(data)||!data.length||data.length>2000)throw Error('Use a cabinet array with 1–2000 records.');return data.map((r,i)=>{for(const k of ['manufacturer','model','source'])if(!String(r[k]||'').trim())throw Error('Row '+(i+1)+': '+k+' is required.');for(const k of ['widthMm','heightMm','pixelsW','pixelsH'])if(!positive(r[k])||+r[k]>100000||(k.startsWith('pixels')&&!Number.isInteger(+r[k])))throw Error('Row '+(i+1)+': invalid '+k);const out={};for(const k of ['manufacturer','model','source','description'])out[k]=String(r[k]||'').trim().slice(0,1000);for(const k of ['widthMm','heightMm','pixelsW','pixelsH'])out[k]=+r[k];for(const k of ['weightKg','powerMaxW','powerAverageW']){out[k]=r[k]==null||r[k]===''?null:+r[k];if(out[k]!=null&&(!Number.isFinite(out[k])||out[k]<0||out[k]>100000))throw Error('Row '+(i+1)+': invalid '+k);}if(out.powerAverageW!=null&&out.powerMaxW!=null&&out.powerAverageW>out.powerMaxW)throw Error('Row '+(i+1)+': average power exceeds maximum.');return out;});}

function balanceRuns(weights,limit,maxItems=Infinity){
 if(!Array.isArray(weights)||!weights.length)return [];
 if(!Number.isFinite(limit)||limit<=0)throw Error('A positive port pixel limit is required.');
 const values=weights.map(v=>{if(!Number.isFinite(v)||v<=0)throw Error('Invalid panel pixel load');return v;});
 // Oversize individual cabinets stay visible to the planner's overload checks.
 const pack=cap=>{const out=[];let run=[],sum=0;for(let i=0;i<values.length;i++){if(run.length&&(sum+values[i]>cap || run.length>=Math.max(1,maxItems))){out.push(run);run=[];sum=0;}run.push(i);sum+=values[i];}if(run.length)out.push(run);return out;};
 const count=pack(limit).length;
 let lo=Math.max(...values),hi=Math.max(lo,limit);
 while(lo<hi){const mid=Math.floor((lo+hi)/2);if(pack(mid).length<=count)hi=mid;else lo=mid+1;}
 return pack(lo);
}

global.ShowaveOutputChecker=Object.freeze({cabinet,screenOf,metrics,badge,background,paint,paintQuad,library,balanceRuns,screenStyle,cellColors,panelGrid,calibrationMarks,defaultSettings,normalizeSettings,validateSettings,validateSettingsForSize,ready,
 SCHEMA,templateSettings,colorPresets:COLOR_PRESETS,tilePresets:TILE_PRESETS,applyPreset,labelText,coordinateLabel,densityPlan,hueRotate,sealName,sealNames,sealLook,sealDesigns:Object.keys(SEAL_PUBLIC).map(key=>SEAL_PUBLIC[key]),sealRims:Object.keys(SEAL_RIMS).map(key=>[key,SEAL_RIMS[key][0]])});
})(typeof window==='undefined'?globalThis:window);
