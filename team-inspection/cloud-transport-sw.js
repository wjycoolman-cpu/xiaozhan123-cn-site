'use strict';
importScripts('transport-core.js');
const ROOT=new URL(self.registration.scope).pathname.replace(/\/$/,'');
const transport=createInspectionTransport(ROOT,fetch.bind(self));
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
// The first navigation happens before this worker owns the page. Warm only
// public HTML from the browser HTTP cache, without delaying activation or APIs.
self.addEventListener('message',event=>{
 if(event.data?.type==='inspection-capabilities'){event.ports?.[0]?.postMessage({binaryCapture:true});return}
 const path=event.data?.type==='warm-public-shell'?event.data.path:null;
 if(![ROOT+'/',ROOT+'/demo/'].includes(path))return;
 event.waitUntil((async()=>{
  const cache=await caches.open('inspection-public-shell-v1:'+ROOT),url=new URL(path,self.location.origin).href;
  if(await cache.match(url))return;
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),8000);
  try{const response=await fetch(url,{cache:'force-cache',credentials:'omit',signal:controller.signal});if(response.ok&&response.headers.get('Content-Type')?.includes('text/html'))await cache.put(url,response)}catch{}finally{clearTimeout(timer)}
 })());
});
self.addEventListener('fetch',event=>{
 const u=new URL(event.request.url);if(u.origin!==self.location.origin)return;
 if(transport.matches(u)){event.respondWith(transport.request(event.request));return}
 const CACHE='inspection-public-shell-v1:'+ROOT,shell=[ROOT+'/',ROOT+'/demo/'].includes(u.pathname);
 const asset=u.pathname.startsWith(ROOT+'/assets/')&&(/\/(runtime\.[a-f0-9]+\.js|original-[a-f0-9]+\.(png|jpg|webp))$/.test(u.pathname)||u.pathname.endsWith('/style.css')&&u.searchParams.has('v'))||new RegExp('^'+ROOT+'/cloud-boot\\.[a-f0-9]+\\.js$').test(u.pathname);
 if(event.request.method!=='GET'||!shell&&!asset)return;
 event.respondWith((async()=>{
  const cache=await caches.open(CACHE),key=shell?new URL(u.pathname,u.origin).href:event.request,hit=await cache.match(key);
  const update=async()=>{const r=await fetch(event.request,{cache:'no-cache'});if(r.ok)await cache.put(key,r.clone());return r};
  if(shell&&hit){
   const network=update().then(response=>response.ok?response:hit.clone()).catch(()=>hit.clone());event.waitUntil(network.then(()=>{},()=>{}));
   return Promise.race([network,new Promise(resolve=>setTimeout(()=>resolve(hit.clone()),120))]);
  }
  if(hit)return hit;return update();
 })());
});
