'use strict';
// 每个账号、每个任务单独存储；原图只来自现场相机，不接受相册文件。
window.DraftStore=(()=>{
 let dbPromise;
 const base=typeof document==='undefined'?'':document.body?.dataset?.appBase||'';
 if(!['','/demo'].includes(base)||typeof document!=='undefined'&&document.body?.dataset?.demo==='true'&&base!=='/demo')throw Error('草稿入口配置不正确');
 const databaseName=base==='/demo'?'team-inspection-demo-drafts':'team-inspection-drafts';
 const key=(user,instance)=>JSON.stringify([user,instance]);
 const blank=(user,instance)=>({key:key(user,instance),user,instance,note:'',photos:[],removed:[],updated_at:0,note_dirty:false,note_base:'',note_revision:0});
 function prepare(d){if(typeof d.note_dirty!=='boolean')d.note_dirty=!!String(d.note||'').trim();if(typeof d.note_base!=='string')d.note_base='';if(!Number.isSafeInteger(d.note_revision))d.note_revision=0;return d}
 function database(){if(!dbPromise)dbPromise=new Promise((resolve,reject)=>{if(!window.indexedDB)return reject(Error('浏览器不支持草稿保存'));const r=indexedDB.open(databaseName,1);r.onupgradeneeded=()=>r.result.createObjectStore('drafts',{keyPath:'key'});r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(Error('无法打开草稿存储，请检查浏览器存储设置'))});return dbPromise}
 async function get(user,instance){const db=await database();return new Promise((resolve,reject)=>{const tx=db.transaction('drafts','readonly'),r=tx.objectStore('drafts').get(key(user,instance));r.onsuccess=()=>resolve(prepare(r.result||blank(user,instance)));r.onerror=()=>reject(Error('草稿读取失败'))})}
 async function mutate(user,instance,fn){const db=await database();return new Promise((resolve,reject)=>{const tx=db.transaction('drafts','readwrite'),store=tx.objectStore('drafts'),r=store.get(key(user,instance));let out;r.onsuccess=()=>{try{out=prepare(r.result||blank(user,instance));fn(out);out.updated_at=Date.now();store.put(out)}catch(e){tx.abort();reject(e)}};tx.oncomplete=()=>resolve(out);tx.onerror=()=>reject(Error('草稿保存失败，请检查手机剩余空间'));tx.onabort=()=>reject(Error('草稿未能保存，请重试'))})}
 async function remove(user,instance){const db=await database();return new Promise((resolve,reject)=>{const tx=db.transaction('drafts','readwrite');tx.objectStore('drafts').delete(key(user,instance));tx.oncomplete=resolve;tx.onerror=()=>reject(Error('草稿清理失败'))})}
 async function list(user){const db=await database();return new Promise((resolve,reject)=>{const tx=db.transaction('drafts','readonly'),out=[],r=tx.objectStore('drafts').openCursor();r.onsuccess=()=>{const cursor=r.result;if(!cursor)return;const d=cursor.value,photos=Array.isArray(d.photos)?d.photos:[],pending=!!d.submission_photos,hasNote=!!String(d.note||'').trim(),noteDirty=d.note_dirty===true,heldCount=Array.isArray(d.held_photos)?d.held_photos.length:0;if(d.user===user&&(photos.length||hasNote||pending||noteDirty||heldCount))out.push({instance:d.instance,task_name:d.task_name||d.instance,photo_count:photos.length,held_photo_count:heldCount,needs_upload:photos.some(p=>!p.id),pending,has_note:hasNote,note_dirty:noteDirty,updated_at:d.updated_at||0});cursor.continue()};tx.oncomplete=()=>resolve(out.sort((a,b)=>b.updated_at-a.updated_at));tx.onerror=()=>reject(Error('草稿清单读取失败'));tx.onabort=()=>reject(Error('草稿清单读取失败'))})}
 return {get,mutate,remove,list};
})();
