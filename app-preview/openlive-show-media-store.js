/* Original video bytes selected by the user, retained locally for saved Shows. */
(function installShowMediaStore(global){
  'use strict';
  if(global.OpenLiveShowMediaStore)return;
  const DB='showave-show-media-v1',STORE='media',SCHEMA=1,MAX_BYTES=2*1024*1024*1024;
  const validId=id=>typeof id==='string'&&/^show-media-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id);
  let database=null;
  const pending=new WeakMap();
  function db(){
    if(database)return database;
    database=new Promise((resolve,reject)=>{
      if(!global.indexedDB){reject(Error('Local video storage is unavailable.'));return;}
      const request=global.indexedDB.open(DB,1);let blocked=false;
      request.onupgradeneeded=()=>{if(!request.result.objectStoreNames.contains(STORE))request.result.createObjectStore(STORE,{keyPath:'id'});};
      request.onblocked=()=>{blocked=true;reject(Error('Close other SHOWAVE windows and try importing this video again.'));};
      request.onerror=()=>reject(request.error||Error('Local video storage could not open.'));
      request.onsuccess=()=>{const value=request.result;if(blocked){value.close();return;}value.onversionchange=()=>{value.close();database=null;};resolve(value);};
    }).catch(error=>{database=null;throw error;});return database;
  }
  async function fileRecord(file){
    const name=String(file?.name||''),size=Number(file?.size);
    if(!name||name.length>1024||/[\u0000-\u001f\u007f]/.test(name)||!Number.isSafeInteger(size)||size<=0||size>MAX_BYTES)
      throw Error('Choose a video file no larger than 2 GB to retain in a saved Show.');
    const blob=file instanceof global.Blob?file:new global.Blob([await file.arrayBuffer()],{type:String(file.type||'')});
    if(blob.size!==size)throw Error('The original video changed while it was being saved. Import it again.');
    return {name,blob,lastModified:Number.isFinite(Number(file.lastModified))?Number(file.lastModified):0};
  }
  function readFile(record){
    if(!record||!(record.blob instanceof global.Blob)||typeof record.name!=='string'||!record.name||record.name.length>1024||/[\u0000-\u001f\u007f]/.test(record.name)||!Number.isFinite(record.lastModified)||record.blob.size<=0||record.blob.size>MAX_BYTES)
      throw Error('Saved video bytes are invalid. Import the original file again.');
    return new global.File([record.blob],record.name,{type:record.blob.type,lastModified:record.lastModified});
  }
  async function save(file,audio=null){
    if(!file||typeof file!=='object')throw Error('The original video is unavailable.');
    const existing=pending.get(file);if(existing&&existing.audio===audio)return existing.promise;
    const promise=(async()=>{
      const record={id:'show-media-'+global.crypto.randomUUID(),schema:SCHEMA,file:await fileRecord(file),audio:audio?await fileRecord(audio):null,savedAt:Date.now()};
      const database=await db();
      await new Promise((resolve,reject)=>{const transaction=database.transaction(STORE,'readwrite');try{transaction.objectStore(STORE).add(record);}catch(error){reject(error);return;}transaction.oncomplete=resolve;transaction.onabort=transaction.onerror=()=>reject(transaction.error||Error('Video storage was interrupted.'));});
      return record.id;
    })().catch(error=>{pending.delete(file);throw Error('Video could not be kept for reopening: '+(error?.message||error)+'. Free local storage and import it again.');});
    pending.set(file,{audio,promise});return promise;
  }
  async function get(id){
    if(!validId(id))throw Error('Invalid saved-video reference.');
    const database=await db();const record=await new Promise((resolve,reject)=>{const transaction=database.transaction(STORE,'readonly'),request=transaction.objectStore(STORE).get(id);request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error||Error('Saved video could not be read.'));});
    if(!record)throw Error('A saved video is missing from this device. Import the original file again.');
    if(record.schema!==SCHEMA||record.id!==id)throw Error('Saved video metadata is invalid.');
    return {id,file:readFile(record.file),audio:record.audio?readFile(record.audio):null};
  }
  Object.defineProperty(global,'OpenLiveShowMediaStore',{value:Object.freeze({save,get,validId})});
})(window);
