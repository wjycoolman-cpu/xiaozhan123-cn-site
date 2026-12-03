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
