/* Native template lettering is already a scene source. These read-only
 * descriptors let Captions inspect that source without creating an overlay. */
window.OpenLiveTemplateSources = (() => {
  'use strict';
  const captionTypes=new Set(['ticker','headline','text','label','lower-third']);
  function captionRows(studio,scene) {
    if(!scene||typeof studio?.sceneContents!=='function')return [];
    const rows=studio.sceneContents(scene);
    if(!Array.isArray(rows))return [];
    return rows.flatMap(row=>{
      const component=row?.component;
      if(!['part','template'].includes(row?.kind)||component?.editableText!==true||!captionTypes.has(component.type))return [];
      // QR instructions and decorative identity lettering retain their native
      // artwork/commerce editor rather than becoming show captions.
      if(component.editableQr||component.category==='qr'||component.categories?.includes('qr')||/^qr(?:-|$)/.test(component.id||''))return [];
      const style=row.kind==='part'?row.part?.style:scene.fullTemplateStyle,
        change=style?.components?.[component.id],
        nativeText=change&&Object.hasOwn(change,'text')?change.text:component.defaultText;
      return [{key:row.key,kind:row.kind,row,component,
        label:row.label||component.label||'Template caption',
        detail:component.type==='ticker'?'Template ticker':component.type==='label'?'Template label':'Template caption',
        text:typeof nativeText==='string'?nativeText:undefined,
        locked:row.kind==='part'&&!!row.part?.locked}];
    });
  }
  function selectedCaption(studio,scene,key) {
    return captionRows(studio,scene).find(row=>row.key===key)||null;
  }
  const nativeGroups=Object.freeze({
    'lower-third':{label:'Lower third / captions',primaryComponentId:'headline',componentIds:['lower-third-backplate','headline']},
    ticker:{label:'Ticker',primaryComponentId:'ticker-text',componentIds:['ticker-backplate','ticker-label-backplate','ticker-text','ticker-label']},
    qr:{label:'QR code',primaryComponentId:'qr',componentIds:['qr-frame','qr-label','qr-arrow','qr','qr-instruction']}
  });
  const freeze=value=>{if(value&&typeof value==='object'&&!Object.isFrozen(value)){Object.values(value).forEach(freeze);Object.freeze(value);}return value;};
  // These two additions are authored SHOWAVE sources, not supplied SVG artwork.
  // Their geometry is shared by the picker, source renderer and template shelf.
  const extensions=freeze({
    countdown:{id:'authored-countdown',label:'Countdown · authored source',type:'countdown',authoredExtension:true,
      provenance:'Authored SHOWAVE extension; not part of the nine supplied SVG designs.',width:600,height:240,
      bounds:{x:.34,y:(1-.32*(240/600)*(16/9))/2,w:.32,h:.32*(240/600)*(16/9)},
      textBox:{x:16,y:120,w:568,h:208},defaults:{duration:300,color:'#ffffff',background:'transparent',size:150}},
    'product-card':{id:'authored-product-card',label:'Product / live sales · authored source',type:'product-card',authoredExtension:true,
      provenance:'Authored SHOWAVE extension; not part of the nine supplied SVG designs.',width:1200,height:540,
      bounds:{x:.48,y:.58,w:.50,h:.40},accentRect:{x:0,y:0,w:16,h:540},
      titleBox:{x:48,y:92,w:704,h:80,size:64},priceBox:{x:48,y:184,w:704,h:84,size:70},
      descriptionBox:{x:48,y:186,priceY:258,w:704,size:34,lineHeight:44,maxLines:5},
      qrBox:{x:784,y:92,w:368,foreground:'#111827',background:'#ffffff'},defaults:{title:'Product name',price:'',description:'',url:'https://example.com',foreground:'#ffffff',background:'#15325b',accent:'#38bdf8'}}
  });
  // SHOWAVE event look (showave-event-look.js): sources drawn in an event's own look from a brand (logo, colours,
  // typeface, picture). Authored SHOWAVE sources; no supplied artwork. A lower third is drawn on a frame of 1920 x 1080
  // and this source is the part of that frame the bar and its shadow can reach (whole pixels, so its edges stay sharp),
  // so it lands 5 % from the left and 7.5 % from the foot.
  const eventDefaults=freeze({ink:'#0B2533',accent:'#D9A441',paper:'#F4F1EC',font:''});
  const eventFrame=freeze({width:1920,height:1080,left:60,top:756,w:1280,h:302});
  const eventLowerThirds=freeze([['dark','Dark bar'],['picture','Picture bar'],['white','White bar']].map(([style,label])=>({
    id:'event-lower-third-'+style,label:'Event look · '+label,type:'lower-third',authoredExtension:true,eventLook:style,
    provenance:'Authored SHOWAVE source in the event look; not part of the nine supplied SVG designs.',
    width:eventFrame.w,height:eventFrame.h,frame:eventFrame,
    bounds:{x:eventFrame.left/eventFrame.width,y:eventFrame.top/eventFrame.height,w:eventFrame.w/eventFrame.width,h:eventFrame.h/eventFrame.height},
    defaults:{line1:'Your name',line2:'Your title',...eventDefaults,picture:''}})));
  const eventSlide=freeze({id:'authored-event-slide',label:'Event slide · event look',type:'event-slide',authoredExtension:true,eventLook:'slide',
    provenance:'Authored SHOWAVE source in the event look; not part of the nine supplied SVG designs.',width:1920,height:1080,bounds:{x:0,y:0,w:1,h:1},
    shapes:{'16x9':[1920,1080],'5x3':[1280,768],'9x16':[1080,1920]},
    defaults:{look:'colour',shape:'16x9',title:'Your event name',light:'',line:'',stop:true,...eventDefaults,picture:'',logo:'',logoPlace:'inset',logoPlate:'none',partner1:'',partner2:'',partner3:''}});
  const authoredFallbacks=freeze({
    'lower-third':{id:'authored-lower-third',label:'Lower third / captions · authored source',type:'lower-third',authoredExtension:true,
      provenance:'Authored SHOWAVE extension; not part of the nine supplied SVG designs.',width:1280,height:240,
      bounds:{x:.04,y:.74,w:.56,h:.18},motion:{frameMs:33},defaultFontSize:64,defaultTextColor:'#ffffff',
      defaults:{line1:'Your name',line2:'Your title',color:'#ffffff',background:'#15325b',accent:'#38bdf8',size:64,overflow:'scroll',overflowSpeed:80}},
    ticker:{id:'authored-ticker',label:'Ticker · authored source',type:'ticker',authoredExtension:true,
      provenance:'Authored SHOWAVE extension; not part of the nine supplied SVG designs.',width:1920,height:120,
      bounds:{x:0,y:.89,w:1,h:.11},motion:{frameMs:33},defaultFontSize:54,defaultTextColor:'#ffffff',
      defaults:{text:'Your ticker text',color:'#ffffff',background:'#15325b',size:54,overflow:'scroll',overflowSpeed:80}},
    qr:{id:'authored-qr',label:'QR code · authored source',type:'qr',authoredExtension:true,
      provenance:'Authored SHOWAVE extension; not part of the nine supplied SVG designs.',width:420,height:480,
      bounds:{x:.76,y:.52,w:.20,h:.40},motion:{frameMs:33},defaultFontSize:36,defaultTextColor:'#111827',
      defaults:{url:'https://example.com',label:'Scan to open',foreground:'#111827',background:'#ffffff',overflow:'scroll',overflowSpeed:80}}
  });
  function creativeDefinitions(type){
    if(type==='event-slide')return [eventSlide];
    if(extensions[type])return [extensions[type]];
    const group=nativeGroups[type];if(!group)return [];
    const catalog=window.OpenLiveFullTemplates?.list?.()||window.OpenLiveFullTemplateCatalog||[];
    const items=catalog.flatMap(template=>{
      const components=group.componentIds.map(id=>template.components?.find(component=>component.id===id));
      if(components.some(component=>!component?.bounds))return [];
      const x=Math.min(...components.map(c=>c.bounds.x)),y=Math.min(...components.map(c=>c.bounds.y)),
        right=Math.max(...components.map(c=>c.bounds.x+c.bounds.w)),bottom=Math.max(...components.map(c=>c.bounds.y+c.bounds.h)),
        primary=components.find(c=>c.id===group.primaryComponentId),qrLabel=components.find(c=>c.id==='qr-label'),
        palette=key=>{const entry=template.palette?.find(p=>p.key===key);return entry?.defaultColor||entry?.paints?.[0];};
      const overflowDefaults={overflow:'scroll',overflowSpeed:80};
      const defaults=type==='lower-third'?{...overflowDefaults,line1:primary.defaultText||'Your name',line2:'',color:primary.defaultTextColor||'#000000',size:primary.defaultFontSize}:
        type==='ticker'?{...overflowDefaults,text:primary.defaultText||'Your ticker text',color:primary.defaultTextColor||'#ffffff',background:palette('ticker')||'#030303',size:primary.defaultFontSize}:
        {...overflowDefaults,url:'https://example.com',label:qrLabel.defaultText||'SCAN HERE',foreground:qrLabel.defaultTextColor||'#ffffff',background:palette('accent')||'#f80a10'};
      return [freeze({id:type+'-'+template.id,label:group.label+' · '+template.name,type,templateId:template.id,
        componentIds:group.componentIds.slice(),primaryComponentId:group.primaryComponentId,authoredExtension:false,
        bounds:{x,y,w:right-x,h:bottom-y},width:template.width,height:template.height,
        motion:{frameMs:33},
        defaultFontSize:primary.defaultFontSize,defaultTextColor:primary.defaultTextColor,defaults:{templateId:template.id,...defaults}})];
    });
    const eventLook=type==='lower-third'?eventLowerThirds:[];
    if(items.length)return items.concat(eventLook);
    return authoredFallbacks[type]?[authoredFallbacks[type]].concat(eventLook):[];
  }
  function resolveCreative(type,templateId){
    const definitions=creativeDefinitions(type);
    if(extensions[type]||definitions.length===1&&definitions[0]?.authoredExtension)return definitions[0];
    // No template named and no supplied designs: the classic authored source, as before the event look was added.
    if(!templateId&&definitions[0]?.authoredExtension)return definitions[0];
    const id=templateId||'svg-4',definition=definitions.find(item=>item.templateId===id||item.id===id);
    if(!definition)throw Error('Choose a template that contains this native source.');return definition;
  }
  return Object.freeze({captionRows,selectedCaption,creativeDefinitions,resolveCreative});
})();
