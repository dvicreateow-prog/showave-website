/* Durable source inputs for the main Show grid. Reading never acquires a device. */
(function installShowSourceStore(global){
  'use strict';
  if(global.OpenLiveShowSourceStore)return;
  const DB='showave-show-source-inputs-v1',STORE='sources',SCHEMA=1,FILE='__showaveSourceFile';
  const types=new Set(['camera','screen','window','live','image','media','video-slideshow','color','text','present','slideshow','browser','ndi','audio-input','audio-output','lower-third','ticker','countdown','qr','product-card','generator','sports','audience','signing','event-slide']);
  const validId=id=>typeof id==='string'&&/^show-source-[a-z0-9-]{1,80}$/.test(id);
  const plain=value=>!!value&&typeof value==='object'&&!Array.isArray(value)&&(Object.getPrototypeOf(value)===Object.prototype||Object.getPrototypeOf(value)===null);
  let database=null;
  function db(){
    if(database)return database;
    database=new Promise((resolve,reject)=>{
      if(!global.indexedDB){reject(Error('Local source storage is unavailable.'));return;}
      const request=global.indexedDB.open(DB,1);let failed=false;
      request.onupgradeneeded=()=>{if(!request.result.objectStoreNames.contains(STORE))request.result.createObjectStore(STORE,{keyPath:'id'});};
      request.onerror=()=>reject(Error('Local source storage could not be opened.'));
      request.onblocked=()=>{failed=true;reject(Error('Close other SHOWAVE windows and retry saving this source.'));};
      request.onsuccess=()=>{const value=request.result;if(failed){value.close();return;}value.onversionchange=()=>{value.close();database=null;};resolve(value);};
    }).catch(error=>{database=null;throw error;});return database;
  }
  function copyConfig(config,decode=false){
    if(!plain(config))throw Error('Source settings must be an object.');
    let nodes=0,characters=0,files=0;const ancestors=new Set(),blobs=new Set();
    function visit(value,depth=0){
      if(++nodes>20000||depth>16)throw Error('Source settings are too complex.');
      if(value===null||typeof value==='boolean')return value;
      if(typeof value==='number'){if(!Number.isFinite(value))throw Error('Source settings contain an invalid number.');return value;}
      if(typeof value==='string'){characters+=value.length;if(characters>2*1024*1024)throw Error('Source settings are too large.');return value;}
      if(value instanceof global.Blob){
        if(decode)throw Error('Saved source file metadata is missing.');
        if(!blobs.has(value)){blobs.add(value);if(++files>100)throw Error('A source supports up to 100 files.');}
        const name=typeof value.name==='string'?value.name:'Local file';
        if(!name||name.length>1024||/[\u0000-\u001f\u007f]/.test(name))throw Error('Choose a file with a valid filename.');
        return {[FILE]:SCHEMA,blob:value,name,lastModified:Number.isFinite(value.lastModified)?value.lastModified:0};
      }
      if(Array.isArray(value)){if(value.length>1024)throw Error('Source settings contain too many entries.');if(ancestors.has(value))throw Error('Source settings contain a circular value.');ancestors.add(value);const result=value.map(item=>{if(typeof item==='function'||item===undefined)throw Error('Source list entries must be serializable.');return visit(item,depth+1);});ancestors.delete(value);return result;}
      if(!plain(value))throw Error('Source settings contain an unsupported value.');
      if(decode&&Object.hasOwn(value,FILE)){
        if(value[FILE]!==SCHEMA||Object.keys(value).some(key=>![FILE,'blob','name','lastModified'].includes(key))||!(value.blob instanceof global.Blob)||typeof value.name!=='string'||value.name.length>1024||/[\u0000-\u001f\u007f]/.test(value.name)||!Number.isFinite(value.lastModified))throw Error('Saved source file metadata is invalid.');
        if(++files>200)throw Error('Saved source contains too many files.');
        return new global.File([value.blob],value.name,{type:value.blob.type,lastModified:value.lastModified});
      }
      if(ancestors.has(value))throw Error('Source settings contain a circular value.');ancestors.add(value);const result={};
      for(const [key,item] of Object.entries(value)){
        characters+=key.length;if(characters>2*1024*1024)throw Error('Source settings are too large.');
        if(['__proto__','constructor','prototype',FILE].includes(key))throw Error('Source settings contain an invalid field.');
        if(key==='_onProgress'||typeof item==='function'||item===undefined)continue;
        if((key==='files'||key==='items')&&Array.isArray(item)&&item.length>100)throw Error('A source supports up to 100 files.');
        Object.defineProperty(result,key,{value:visit(item,depth+1),enumerable:true,writable:true,configurable:true});
      }
      ancestors.delete(value);return result;
    }
    return visit(config);
  }
  async function save(type,config){
    if(!types.has(type))throw Error('Choose a supported source type.');
    const data=copyConfig(config),id='show-source-'+global.crypto.randomUUID(),record={id,type,schema:SCHEMA,config:data};
    const connection=await db();
    await new Promise((resolve,reject)=>{
      let tx;try{tx=connection.transaction(STORE,'readwrite');tx.objectStore(STORE).add(record);}catch(_){reject(Error('This source could not be saved locally. No source was added.'));return;}
      tx.oncomplete=()=>resolve();tx.onerror=tx.onabort=()=>reject(Error('This source could not be saved locally. Storage may be full. No source was added.'));
    });return id;
  }
  async function get(id){
    if(!validId(id))throw Error('Choose a valid saved source.');
    const connection=await db();
    const record=await new Promise((resolve,reject)=>{
      const tx=connection.transaction(STORE,'readonly'),request=tx.objectStore(STORE).get(id);let value;
      request.onsuccess=()=>{value=request.result;};tx.oncomplete=()=>resolve(value);tx.onerror=tx.onabort=()=>reject(Error('This saved source could not be read.'));
    });
    if(!record)return null;
    if(!plain(record)||record.id!==id||record.schema!==SCHEMA||!types.has(record.type)||Object.keys(record).some(key=>!['id','type','schema','config'].includes(key)))throw Error('The saved source record is invalid.');
    return {id,type:record.type,config:copyConfig(record.config,true)};
  }
  function sourceStatus(source){
    if(!source)return {ok:false,state:'missing',why:'The source is unavailable.'};
    if(source.disconnected)return {ok:false,state:'disconnected',why:source.reconnectReason||'Prepare this source again to reconnect it.'};
    try{if(source.transport?.details?.().cleared)return {ok:false,state:'cleared',why:'Playback finished and cleared this source. Play it again.'};
      if(typeof source.runtimeStatus==='function'){const status=source.runtimeStatus();if(!status||typeof status.ok!=='boolean')return {ok:false,state:'failed',why:'The source returned an invalid status.'};if(!status.ok)return status;}}
    catch(error){return {ok:false,state:'failed',why:error.message||'The source provider failed.'};}
    const el=source.el,stream=source.stream,videoTracks=stream?.getVideoTracks?.()||[],audioTracks=stream?.getAudioTracks?.()||[];
    if(source.audioOnly){
      if(el?.error)return {ok:false,state:'error',why:'The audio could not be decoded.'};
      if(['media','video-slideshow'].includes(source.sourceType)&&el?.ended&&el.readyState>=2)return {ok:true,state:'held',audioOnly:true};
      return stream?.active===false||!audioTracks.some(track=>track.readyState==='live')?{ok:false,state:'ended',why:'The audio source has ended.'}:{ok:true,state:'ready',audioOnly:true};
    }
    if(!el)return {ok:false,state:'missing',why:'The source has no drawable element.'};
    if(el.error)return {ok:false,state:'error',why:'The source could not be decoded.'};
    const held=['media','video-slideshow'].includes(source.sourceType)&&el.ended===true;
    if(!held&&(videoTracks.length&&!videoTracks.some(track=>track.readyState==='live')||stream&&'videoWidth'in el&&!source._mediaAudio&&!videoTracks.length||stream?.active===false&&!source._mediaAudio&&source.sourceType!=='present'||el.ended===true))return {ok:false,state:'ended',why:'The source has ended. Prepare or restart it.'};
    const width=Number(el.videoWidth??el.naturalWidth??el.width),height=Number(el.videoHeight??el.naturalHeight??el.height);
    if(!(width>0&&height>0)||!Number.isFinite(width)||!Number.isFinite(height)||'videoWidth'in el&&Number(el.readyState)<2||'naturalWidth'in el&&el.complete===false)return {ok:false,state:'loading',why:'Waiting for a decoded source frame.'};
    if(held)return {ok:true,state:'held'};
    const live=videoTracks.filter(track=>track.readyState==='live');
    if(live.length&&live.every(track=>track.enabled===false))return {ok:true,state:'disabled',warning:'The capture is intentionally disabled.'};
    if(live.length&&!live.some(track=>track.enabled!==false&&track.muted!==true))return {ok:false,state:'waiting',why:'The capture is temporarily not providing frames.'};
    return {ok:true,state:'ready'};
  }
  global.OpenLiveShowSourceStore=Object.freeze({save,get,sourceStatus,validId});
})(window);
