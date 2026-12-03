'use strict';
// Shared auth and request logic for the worker and the online fallback.
function createInspectionTransport(root,nativeFetch,origin=location.origin){
 const backend='https://team-inspection-357327-11-1458711699.sh.run.tcloudbase.com';let database;
 function open(){return database||(database=new Promise((resolve,reject)=>{
  if(typeof indexedDB==='undefined'){reject(Error('浏览器无法保存登录和草稿，请换用普通浏览模式'));return}
  const timer=setTimeout(()=>{database=null;reject(Error('登录记录读取超时，请重新打开页面'))},4000),r=indexedDB.open('inspection-session:'+root,1);
  r.onupgradeneeded=()=>r.result.createObjectStore('sessions');
  r.onsuccess=()=>{clearTimeout(timer);r.result.onversionchange=()=>{r.result.close();database=null};resolve(r.result)};
  r.onerror=r.onblocked=()=>{clearTimeout(timer);database=null;reject(Error('浏览器无法读取登录记录，请关闭旧标签后重试'))};
 }))}
 async function session(name,value){const d=await open();return new Promise((resolve,reject)=>{
  const t=d.transaction('sessions',value===undefined?'readonly':'readwrite'),s=t.objectStore('sessions'),timer=setTimeout(()=>{try{t.abort()}catch{}reject(Error('本机登录记录暂时无法访问'))},4000);
  const r=value===undefined?s.get(name):value==='logout'?s.delete(name):s.put(value,name);let result;
  r.onsuccess=()=>result=r.result;t.oncomplete=()=>{clearTimeout(timer);resolve(result)};t.onerror=t.onabort=()=>{clearTimeout(timer);reject(t.error||Error('登录记录操作未完成'))};
 })}
 const nameFor=u=>u.pathname.startsWith(root+'/demo/api/')?'demo':u.pathname.startsWith(root+'/api/')?'formal':null;
 const matches=u=>u.origin===origin&&!!nameFor(u);
 function reply(status,error){return new Response(JSON.stringify({error}),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}})}
 const delay=()=>new Promise(resolve=>setTimeout(resolve,800));
 async function request(input){const u=new URL(input.url),name=nameFor(u),route=u.pathname.slice(root.length)+u.search;
  try{
   const headers=new Headers();for(const k of ['Content-Type','X-CSRF-Token','X-Inspection-Capture'])if(input.headers.has(k))headers.set(k,input.headers.get(k));
   headers.set('X-Inspection-Client','website-v1');const token=await session(name);if(token)headers.set('X-Inspection-Session',token);
   if(!token&&['/api/me','/demo/api/me'].includes(route.split('?')[0]))return reply(401,'请先登录');
   const body=['GET','HEAD'].includes(input.method)?undefined:await input.arrayBuffer(),retry=input.method==='GET'||/\/api\/login$/.test(u.pathname);let response,raw;
   for(let attempt=0;attempt<(retry?2:1);attempt++){
    const controller=new AbortController(),abort=()=>controller.abort(),timer=setTimeout(abort,retry?15000:120000);
    input.signal.addEventListener('abort',abort,{once:true});if(input.signal.aborted)abort();
    try{response=await nativeFetch(backend+route,{method:input.method,headers,body,signal:controller.signal,mode:'cors',credentials:'omit',cache:'no-store',redirect:'error'});raw=await response.arrayBuffer();if(retry&&attempt===0&&[502,503,504].includes(response.status)){await delay();continue}break}
    catch(error){if(input.signal.aborted||!retry||attempt>0)throw error;await delay()}
    finally{clearTimeout(timer);input.signal.removeEventListener('abort',abort)}
   }
   const next=response.headers.get('X-Inspection-Session');if(next)await session(name,next);
   if(response.status===401&&!/\/api\/login$/.test(u.pathname))await session(name,'logout');
   const output=new Headers(response.headers);output.delete('X-Inspection-Session');output.delete('Access-Control-Expose-Headers');
   return new Response(raw,{status:response.status,statusText:response.statusText,headers:output});
  }catch(error){return reply(503,error.name==='AbortError'?'系统连接超时，请稍后重试；登录记录会保留':error.message&&/浏览器|登录记录/.test(error.message)?error.message:'暂时连接不上系统，请稍后重试；登录记录会保留')}
 }
 return {matches,request};
}

;
'use strict';
function installInspectionPageTransport(root){
 if(window.__inspectionPageTransport)return;
 const nativeFetch=window.fetch.bind(window),transport=createInspectionTransport(root.pathname.replace(/\/$/,''),nativeFetch,root.origin);
 window.fetch=(input,options)=>{const url=new URL(typeof input==='string'||input instanceof URL?input:input.url,root);return transport.matches(url)?transport.request(new Request(url,input instanceof Request?input:options)):nativeFetch(input,options)};
 window.__inspectionPageTransport=true;window.__inspectionBinaryTransport=true;
 const images=new Map(),queue=[];let activeImages=0;
 const workerOwnsImages=()=>navigator.serviceWorker?.controller?.scriptURL===new URL('cloud-transport-sw.js',root).href;
 function handImagesToWorker(){
  if(!workerOwnsImages())return;
  queue.length=0;
  for(const [img,state] of images)if(!state.blob){observer?.unobserve(img);state.controller.abort();images.delete(img);if(img.isConnected)img.src=state.source}
 }
 function pump(){
  while(activeImages<3&&queue.length){
   const [img,state]=queue.shift();
   if(!img.isConnected||images.get(img)!==state||state.controller.signal.aborted)continue;
   activeImages++;
   window.fetch(state.source,{signal:state.controller.signal}).then(r=>{if(!r.ok)throw Error('照片读取失败');return r.blob()}).then(blob=>{if(!img.isConnected||images.get(img)!==state)return;state.blob=URL.createObjectURL(blob);img.src=state.blob}).catch(()=>{if(img.isConnected&&images.get(img)===state&&!state.controller.signal.aborted)img.alt=(img.alt||'照片')+'（读取失败，重新打开可重试）'}).finally(()=>{activeImages--;pump()});
  }
 }
 const observer=typeof IntersectionObserver==='function'?new IntersectionObserver(entries=>{
  for(const entry of entries)if(entry.isIntersecting){observer.unobserve(entry.target);const state=images.get(entry.target);if(state&&!state.queued){state.queued=true;queue.push([entry.target,state])}}
  pump();
 },{rootMargin:'200px'}):null;
 function scan(){
  for(const [img,state] of images)if(!img.isConnected){observer?.unobserve(img);state.controller.abort();if(state.blob)URL.revokeObjectURL(state.blob);images.delete(img)}
  if(workerOwnsImages()){handImagesToWorker();return}
  document.querySelectorAll('img[src]').forEach(img=>{
   const url=new URL(img.getAttribute('src'),root);if(!transport.matches(url))return;
   const old=images.get(img);if(old&&old.source===url.href){
    if(img.loading!=='lazy'&&!old.queued){observer?.unobserve(img);old.queued=true;queue.push([img,old])}
    return;
   }
   if(old){observer?.unobserve(img);old.controller.abort();if(old.blob)URL.revokeObjectURL(old.blob)}
   const state={source:url.href,controller:new AbortController()};images.set(img,state);
   if(img.loading==='lazy'&&observer)observer.observe(img);else{state.queued=true;queue.push([img,state])}
  });
  pump();
 }
 new MutationObserver(scan).observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['src','loading']});
 navigator.serviceWorker?.addEventListener('controllerchange',handImagesToWorker);
 window.addEventListener('pagehide',event=>{if(event.persisted)return;observer?.disconnect();queue.length=0;for(const state of images.values()){state.controller.abort();if(state.blob)URL.revokeObjectURL(state.blob)}images.clear()});scan();
}

;
'use strict';
(async()=>{
 const config=document.currentScript,root=new URL(config.dataset.root||'.',config.src||location.href),runtime=config.dataset.runtime;
 document.addEventListener('click',async event=>{
  const link=event.target.closest?.('a[download]');if(!link)return;
  const url=new URL(link.href,location.href);
  if(url.origin!==location.origin||!url.pathname.startsWith(root.pathname)||!url.pathname.includes('/api/'))return;
  event.preventDefault();
  try{
   const response=await fetch(url,{cache:'no-store'});if(!response.ok)throw Error('下载失败，请稍后重试');
   const blob=await response.blob(),object=URL.createObjectURL(blob),a=document.createElement('a');
   a.href=object;a.download=link.download;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(object),60000);
  }catch(error){if(typeof toast==='function')toast(error.message)}
 },true);
 function inspectTransportCapabilities(){
  const worker=navigator.serviceWorker?.controller;if(!worker)return;window.__inspectionBinaryTransport=false;if(typeof MessageChannel==='undefined')return;
  const channel=new MessageChannel(),timer=setTimeout(()=>channel.port1.close(),1500);
  channel.port1.onmessage=event=>{clearTimeout(timer);window.__inspectionBinaryTransport=event.data?.binaryCapture===true;channel.port1.close()};
  worker.postMessage({type:'inspection-capabilities'},[channel.port2]);
 }
 navigator.serviceWorker?.addEventListener('controllerchange',inspectTransportCapabilities);inspectTransportCapabilities();
 let loading=false,loaded=false;
 async function start(){
 if(loading||loaded)return;loading=true;
 try{
  if(typeof indexedDB==='undefined')throw Error('当前浏览器无法保存登录和草稿，请使用系统浏览器的普通模式打开。');
  if(typeof document.createElement('dialog').showModal!=='function')throw Error('当前浏览器版本过旧，请更新浏览器后打开点检系统。');
  // Online requests must not wait for service-worker installation/activation.
  const expectedWorker=new URL('cloud-transport-sw.js',root).href;
  if(navigator.serviceWorker?.controller?.scriptURL!==expectedWorker)installInspectionPageTransport(root);
  try{navigator.serviceWorker?.register(new URL('cloud-transport-sw.js',root),{scope:root.pathname,updateViaCache:'none'}).catch(()=>{})}catch{}
  navigator.serviceWorker?.ready.then(reg=>reg.active?.postMessage({type:'warm-public-shell',path:root.pathname+(document.body.dataset.demo==='true'?'demo/':'')})).catch(()=>{});
  const inline=document.getElementById('inspection-runtime');
  if(inline){const script=document.createElement('script');script.textContent=inline.textContent;document.body.appendChild(script);inline.remove()}
  else await new Promise((resolve,reject)=>{const s=document.createElement('script'),timer=setTimeout(()=>{s.remove();reject(Error('页面加载超时，请点击重试'))},20000);s.src=new URL('assets/'+runtime,root);s.onload=()=>{clearTimeout(timer);resolve()};s.onerror=()=>{clearTimeout(timer);s.remove();reject(Error('页面加载失败，请点击重试'))};document.body.appendChild(s)});
  loaded=true;
 }catch(error){const e=document.getElementById('loginerror'),b=document.getElementById('loginbutton'),f=document.getElementById('login');if(f)f.hidden=false;const h=document.querySelector('.login h1');if(h)h.textContent='连接未完成';if(e)e.textContent=error.message||'连接未完成，请点击重试';if(b){b.disabled=false;b.textContent='重试连接'}}
 finally{loading=false}
 }
 window.__inspectionRetry=start;start();
})();
