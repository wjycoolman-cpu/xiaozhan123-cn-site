'use strict';
(async()=>{
 const config=document.currentScript,root=new URL('.',config.src),runtime=config.dataset.runtime;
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
 let loading=false,loaded=false;
 const bounded=(promise,ms)=>new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('连接超时，请点击重试')),ms);promise.then(value=>{clearTimeout(timer);resolve(value)},error=>{clearTimeout(timer);reject(error)})});
 async function start(){
 if(loading||loaded)return;loading=true;
 try{
  if(!('serviceWorker' in navigator))throw Error('当前浏览器不支持安全连接，请使用最新版浏览器打开。');
  await bounded(navigator.serviceWorker.register(new URL('cloud-transport-sw.js',root),{scope:root.pathname,updateViaCache:'none'}),15000);
  await bounded(navigator.serviceWorker.ready,15000);
  if(!navigator.serviceWorker.controller)await bounded(new Promise(resolve=>navigator.serviceWorker.addEventListener('controllerchange',resolve,{once:true})),10000);
  await new Promise((resolve,reject)=>{const s=document.createElement('script'),timer=setTimeout(()=>{s.remove();reject(Error('页面加载超时，请点击重试'))},20000);s.src=new URL('assets/'+runtime,root);s.onload=()=>{clearTimeout(timer);resolve()};s.onerror=()=>{clearTimeout(timer);s.remove();reject(Error('页面加载失败，请点击重试'))};document.body.appendChild(s)});
  loaded=true;
 }catch(error){const e=document.getElementById('loginerror'),b=document.getElementById('loginbutton'),f=document.getElementById('login');if(f)f.hidden=false;const h=document.querySelector('.login h1');if(h)h.textContent='连接未完成';if(e)e.textContent=error.message||'连接未完成，请点击重试';if(b){b.disabled=false;b.textContent='重试连接'}}
 finally{loading=false}
 }
 window.__inspectionRetry=start;start();
})();
