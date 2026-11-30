'use strict';
const BACKEND='https://team-inspection-357327-11-1458711699.sh.run.tcloudbase.com';
const ROOT=new URL(self.registration.scope).pathname.replace(/\/$/,'');
let database;
function db(){return database||(database=new Promise((resolve,reject)=>{const timer=setTimeout(()=>{database=null;reject(Error('本机登录记录读取超时，请重新打开页面'))},4000),r=indexedDB.open('inspection-session:'+ROOT,1);r.onupgradeneeded=()=>r.result.createObjectStore('sessions');r.onsuccess=()=>{clearTimeout(timer);resolve(r.result)};r.onerror=()=>{clearTimeout(timer);database=null;reject(r.error)};r.onblocked=()=>{clearTimeout(timer);database=null;reject(Error('请关闭旧的点检标签页后重试'))}}))}
async function session(name,value){const d=await db();return new Promise((resolve,reject)=>{const t=d.transaction('sessions',value===undefined?'readonly':'readwrite'),s=t.objectStore('sessions'),timer=setTimeout(()=>{try{t.abort()}catch{}reject(Error('本机登录记录暂时无法访问'))},4000);const r=value===undefined?s.get(name):value==='logout'?s.delete(name):s.put(value,name);let result;r.onsuccess=()=>result=r.result;t.oncomplete=()=>{clearTimeout(timer);resolve(result)};t.onerror=t.onabort=()=>{clearTimeout(timer);reject(t.error||Error('登录记录操作未完成'))}})}
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('fetch',event=>{
 const u=new URL(event.request.url);
 if(u.origin!==self.location.origin)return;
 const CACHE='inspection-public-shell-v1:'+ROOT;
 const shell=[ROOT+'/',ROOT+'/demo/'].includes(u.pathname);
 const staticAsset=u.pathname.startsWith(ROOT+'/assets/')&&(/\/(runtime\.[a-f0-9]+\.js|original-[a-f0-9]+\.(png|jpg))$/.test(u.pathname)||u.pathname.endsWith('/style.css')&&u.searchParams.has('v'))||new RegExp('^'+ROOT+'/cloud-boot\\.[a-f0-9]+\\.js$').test(u.pathname);
 if(event.request.method==='GET'&&(shell||staticAsset)){
  event.respondWith((async()=>{
   const cache=await caches.open(CACHE),key=shell?new URL(u.pathname,u.origin).href:event.request,hit=await cache.match(key);
   const update=async()=>{const r=await fetch(event.request);if(r.ok)await cache.put(key,r.clone());return r};
   if(hit){if(shell)event.waitUntil(update().catch(()=>{}));return hit}
   return update();
  })());return;
 }
 const formal=ROOT+'/api/',demo=ROOT+'/demo/api/';
 const name=u.pathname.startsWith(demo)?'demo':u.pathname.startsWith(formal)?'formal':null;
 if(!name)return;
 event.respondWith((async()=>{
  try{
  const headers=new Headers();for(const key of ['Content-Type','X-CSRF-Token'])if(event.request.headers.has(key))headers.set(key,event.request.headers.get(key));
  headers.set('X-Inspection-Client','website-v1');const token=await session(name);if(token)headers.set('X-Inspection-Session',token);
  const route=u.pathname.slice(ROOT.length)+u.search;
  if(!token&&['/api/me','/demo/api/me'].includes(route.split('?')[0]))return new Response(JSON.stringify({error:'请先登录'}),{status:401,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}});
   const body=['GET','HEAD'].includes(event.request.method)?undefined:await event.request.arrayBuffer();
   const canRetry=event.request.method==='GET'||/\/api\/login$/.test(u.pathname);
   let response,raw;
   for(let attempt=0;attempt<(canRetry?2:1);attempt++){
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),canRetry?15000:120000);
    try{
     response=await fetch(BACKEND+route,{method:event.request.method,headers,body,signal:controller.signal,mode:'cors',credentials:'omit',cache:'no-store',redirect:'error'});
     raw=await response.arrayBuffer();
     if(canRetry&&attempt===0&&[502,503,504].includes(response.status)){await new Promise(r=>setTimeout(r,800));continue}
     break;
    }catch(error){if(!canRetry||attempt>0)throw error;await new Promise(r=>setTimeout(r,800))}
    finally{clearTimeout(timer)}
   }
   const next=response.headers.get('X-Inspection-Session');if(next)await session(name,next);
   if(response.status===401&&!/\/api\/login$/.test(u.pathname))await session(name,'logout');
   const output=new Headers(response.headers);output.delete('X-Inspection-Session');output.delete('Access-Control-Expose-Headers');
   return new Response(raw,{status:response.status,statusText:response.statusText,headers:output});
  }catch(error){
   return new Response(JSON.stringify({error:error.name==='AbortError'?'系统连接超时，请稍后重试；登录记录会保留':'暂时连接不上系统，请稍后重试；登录记录会保留',code:'connection_unavailable'}),{status:503,headers:{'Content-Type':'application/json; charset=utf-8'}});
  }
 })());
});
