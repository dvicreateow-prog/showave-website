/* Local workspace font library. No remote fonts or changes to Home typography. */
(function installWorkspaceFonts(global) {
  'use strict';
  if (global.OpenLiveWorkspaceFonts) return;
  const doc=global.document, script=doc.currentScript?.src||doc.baseURI;
  const base=new URL('.',script), DB='showave-workspace-fonts-v1', STORE='fonts', MAX_BYTES=10*1024*1024;
  const presets=Object.freeze([
    {id:'league-spartan',label:'League Spartan',bundled:true},
    {id:'poppins',label:'Poppins',bundled:true},
    {id:'hk-modular',label:'HK Modular',local:'HK Modular'},
    {id:'tt-octosquares',label:'TT Octosquares',local:'TT Octosquares'}
  ]);
  const entries=new Map(), loaded=new Map(), pending=new Map(), listeners=new Set();let database=null, loading=null;
  const validId=id=>presets.some(item=>item.id===id)||typeof id==='string'&&/^custom-[a-f0-9]{64}$/.test(id);
  const safeLabel=value=>String(value||'Imported font').replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,100)||'Imported font';
  const changed=()=>listeners.forEach(listener=>{try{listener();}catch(_){}});
  const preset=id=>presets.find(item=>item.id===id);
  function openDatabase(){
    if(database)return database;
    database=new Promise((resolve,reject)=>{
      if(!global.indexedDB){reject(Error('Local font storage is unavailable.'));return;}
      const request=global.indexedDB.open(DB,1);
      request.onupgradeneeded=()=>{if(!request.result.objectStoreNames.contains(STORE))request.result.createObjectStore(STORE,{keyPath:'id'});};
      request.onerror=()=>reject(Error('Local font storage could not be opened.'));
      request.onblocked=()=>reject(Error('Close other SHOWAVE windows and try adding the font again.'));
      request.onsuccess=()=>{const db=request.result;db.onversionchange=()=>{db.close();database=null;};resolve(db);};
    }).catch(error=>{database=null;throw error;});return database;
  }
  async function load(){
    if(loading)return loading;
    loading=(async()=>{
      const db=await openDatabase();
      const records=await new Promise((resolve,reject)=>{
        const tx=db.transaction(STORE,'readonly'),request=tx.objectStore(STORE).getAll();
        let result=[];request.onsuccess=()=>{result=request.result;};
        tx.oncomplete=()=>resolve(result);tx.onerror=tx.onabort=()=>reject(Error('Saved font files could not be read.'));
      });
      for(const item of records)if(validId(item.id)&&item.blob instanceof Blob&&item.blob.size>0&&item.blob.size<=MAX_BYTES&&/^[a-f0-9]{64}$/.test(item.hash))entries.set(item.id,item);
      return catalog();
    })().catch(error=>{loading=null;throw error;});return loading;
  }
  function catalog(){return [...presets.map(item=>({...item,imported:entries.has(item.id)})),...Array.from(entries.values()).filter(item=>!preset(item.id)).map(item=>({id:item.id,label:item.label,imported:true}))];}
  function family(id){return loaded.get(id)?.family||null;}
  function bounded(promise){let timer;return Promise.race([promise,new Promise((_,reject)=>{timer=global.setTimeout(()=>reject(Error('The font did not finish loading. Try another font file.')),12000);})]).finally(()=>global.clearTimeout(timer));}
  function face(name,source,weight='400'){return new global.FontFace(name,source,{weight,style:'normal',display:'swap'});}
  async function ensure(id,weight=700){
    if(!validId(id)||![400,700].includes(Number(weight)))throw Error('Choose a supported workspace font and weight.');
    if(!global.FontFace||!doc.fonts)throw Error('Font files cannot be loaded in this browser.');
    // Bundled fonts remain usable when optional custom-font storage is blocked.
    if(preset(id)?.local)await load().catch(()=>{});
    else if(!preset(id)?.bundled)await load();
    if(loaded.has(id))return {...loaded.get(id),weight:Number(weight)};
    if(pending.has(id))return pending.get(id);
    const work=(async()=>{
      const item=entries.get(id),definition=preset(id),name='SHOWAVE Workspace '+id+(item?' '+item.hash.slice(0,12):'');let faces;
      if(item)faces=[face(name,await item.blob.arrayBuffer())];
      else if(id==='league-spartan')faces=[face(name,'url("'+new URL('assets/fonts/league-spartan-latin.woff2',base).href+'") format("woff2")','100 900')];
      else if(id==='poppins')faces=[face(name,'url("'+new URL('assets/fonts/workspace-branding/Poppins-Regular.ttf',base).href+'") format("truetype")','400'),face(name,'url("'+new URL('assets/fonts/workspace-branding/Poppins-Bold.ttf',base).href+'") format("truetype")','700')];
      else if(definition?.local)faces=[face(name,'local("'+definition.local+'")')];
      else throw Error('The saved font file is missing. Add its font file again.');
      try{await bounded(Promise.all(faces.map(value=>value.load())));}
      catch(error){throw Error(definition?.local&&!item?definition.label+' is not installed here. Add its font file to use it.':'This font could not be loaded. Choose a valid font file.');}
      if(entries.get(id)!==item){if(loaded.has(id))return {...loaded.get(id),weight:Number(weight)};throw Error('This font changed while loading. Choose it again.');}
      const result={id,family:'"'+name+'", Arial, sans-serif',name,faces,weight:Number(weight)};
      faces.forEach(value=>doc.fonts.add(value));loaded.set(id,result);return {...result};
    })();pending.set(id,work);
    try{return await work;}finally{if(pending.get(id)===work)pending.delete(id);}
  }
  async function importFile(file,{presetId}={}){
    if(!file||!/^.+\.(woff2?|ttf|otf)$/i.test(file.name||''))throw Error('Choose a WOFF, WOFF2, TTF or OTF font file.');
    if(!file.size||file.size>MAX_BYTES)throw Error('Choose a font file smaller than 10 MB.');
    if(presetId!==undefined&&!['hk-modular','tt-octosquares'].includes(presetId))throw Error('Choose a supported font preset.');
    if(!global.FontFace||!doc.fonts)throw Error('Font files cannot be loaded in this browser.');
    await load();const bytes=await file.arrayBuffer();
    const hash=Array.from(new Uint8Array(await global.crypto.subtle.digest('SHA-256',bytes)),value=>value.toString(16).padStart(2,'0')).join('');
    const id=presetId||'custom-'+hash,name='SHOWAVE Workspace '+id+' '+hash.slice(0,12),candidate=face(name,bytes);
    try{await bounded(candidate.load());}catch(_){throw Error('This file is not a readable font. Your saved layout is unchanged.');}
    const record={id,hash,label:safeLabel(file.name),blob:new Blob([bytes],{type:file.type||'application/octet-stream'})};
    const db=await openDatabase();
    await new Promise((resolve,reject)=>{
      let tx;try{tx=db.transaction(STORE,'readwrite');tx.objectStore(STORE).put(record);}catch(_){reject(Error('The font file could not be saved locally. Your previous choice is unchanged.'));return;}
      tx.oncomplete=()=>resolve();tx.onabort=tx.onerror=()=>reject(Error('The font file could not be saved locally. Storage may be full. Your previous choice is unchanged.'));
    });
    const previous=loaded.get(id);previous?.faces.forEach(value=>doc.fonts.delete(value));
    entries.set(id,record);doc.fonts.add(candidate);loaded.set(id,{id,family:'"'+name+'", Arial, sans-serif',name,faces:[candidate],weight:400});
    changed();return {id,label:preset(id)?.label||record.label};
  }
  global.OpenLiveWorkspaceFonts=Object.freeze({catalog,load,ensure,family,validId,importFile,subscribe(listener){listeners.add(listener);return()=>listeners.delete(listener);},MAX_BYTES});
})(window);
