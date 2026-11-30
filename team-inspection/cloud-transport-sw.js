'use strict';
const BACKEND='https://team-inspection-357327-11-1458711699.sh.run.tcloudbase.com';
const ROOT=new URL(self.registration.scope).pathname.replace(/\/$/,'');
let database;
function db(){return database||(database=new Promise((resolve,reject)=>{const r=indexedDB.open('inspection-session:'+ROOT,1);r.onupgradeneeded=()=>r.result.createObjectStore('sessions');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)}))}
async function session(name,value){const d=await db();return new Promise((resolve,reject)=>{const t=d.transaction('sessions',value===undefined?'readonly':'readwrite'),s=t.objectStore('sessions');const r=value===undefined?s.get(name):value==='logout'?s.delete(name):s.put(value,name);let result;r.onsuccess=()=>result=r.result;t.oncomplete=()=>resolve(result);t.onerror=()=>reject(t.error)})}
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
  const headers=new Headers();for(const key of ['Content-Type','X-CSRF-Token'])if(event.request.headers.has(key))headers.set(key,event.request.headers.get(key));
  headers.set('X-Inspection-Client','website-v1');const token=await session(name);if(token)headers.set('X-Inspection-Session',token);
  const route=u.pathname.slice(ROOT.length)+u.search;
  if(!token&&['/api/me','/demo/api/me'].includes(route.split('?')[0]))return new Response(JSON.stringify({error:'请先登录'}),{status:401,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}});
  try{
   const response=await fetch(BACKEND+route,{method:event.request.method,headers,body:['GET','HEAD'].includes(event.request.method)?undefined:await event.request.arrayBuffer(),mode:'cors',credentials:'omit',cache:'no-store',redirect:'error'});
   const next=response.headers.get('X-Inspection-Session');if(next)await session(name,next);
   const output=new Headers(response.headers);output.delete('X-Inspection-Session');output.delete('Access-Control-Expose-Headers');
   return new Response(response.body,{status:response.status,statusText:response.statusText,headers:output});
  }catch{
   return new Response(JSON.stringify({error:'暂时连接不上系统，请检查网络后重试'}),{status:503,headers:{'Content-Type':'application/json; charset=utf-8'}});
  }
 })());
});
