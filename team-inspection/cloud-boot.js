'use strict';
(async()=>{
 const root=new URL('.',document.currentScript.src);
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
 try{
  if(!('serviceWorker' in navigator))throw Error('当前浏览器不支持安全连接，请使用最新版浏览器打开。');
  await navigator.serviceWorker.register(new URL('cloud-transport-sw.js',root),{scope:root.pathname,updateViaCache:'none'});
  await navigator.serviceWorker.ready;
  if(!navigator.serviceWorker.controller)await new Promise(resolve=>navigator.serviceWorker.addEventListener('controllerchange',resolve,{once:true}));
  for(const name of ['drafts.js','tool-expiry.js','inspection-invites.js','daily-confirmation.js','app.js'])await new Promise((resolve,reject)=>{const s=document.createElement('script');s.src=new URL('assets/'+name,root);s.onload=resolve;s.onerror=reject;document.body.appendChild(s)});
 }catch(error){document.getElementById('root').textContent=error.message||'系统加载失败，请刷新重试。'}
})();
