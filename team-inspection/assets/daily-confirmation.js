'use strict';
const DailyConfirmationUI = (()=>{
 const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const time=s=>s?`${s.slice(0,10)} ${s.slice(11,19)}`:'';
 function create({api,getSession,exportReport}){
  let serial=0,selector='',last=null,busy=false,operation='',imageLinks=[],imageDay='';
  const node=()=>selector?document.querySelector(selector):null;
  const context=()=>{const s=getSession();return s?.user?{user:s.user.user_key,authVersion:s.authVersion}:null};
  const same=ctx=>{const now=context();return !!ctx&&!!now&&now.user===ctx.user&&now.authVersion===ctx.authVersion};
  function reset(){serial++;last=null;busy=false;operation='';imageLinks=[];imageDay='';const el=node();if(el){el.hidden=true;el.innerHTML=''}}
  function render(data,message=''){
   const el=node();if(!el)return;
   if(!data?.can_confirm){el.hidden=true;el.innerHTML='';return}
   if(last?.confirmation?.id!==data.confirmation?.id||imageDay!==data.day){imageLinks=[];imageDay=data.day}
   last=data;el.hidden=false;
   const confirmed=data.confirmation;
   el.innerHTML=`<section class="banner daily-confirmation" aria-label="当日点检情况确认"><b>当日点检情况确认 · ${escape(data.day)}</b><p>当前：应检 ${escape(data.total)} 项 · 已完成 ${escape(data.completed)} 项 · 未完成 ${escape(data.remaining)} 项</p>${confirmed?`<p><strong>已确认</strong>：${escape(confirmed.name)} · ${escape(time(confirmed.at))}<br>确认时：应检 ${escape(confirmed.total)} 项 · 已完成 ${escape(confirmed.completed)} 项 · 未完成 ${escape(confirmed.remaining)} 项</p>`:'<p>确认仅记录核对情况，不会更改任何项目的完成状态。</p>'}<div class="row">${confirmed?'':`<button type="button" id="confirmdaily" class="primary"${busy?' disabled':''}>${busy?'正在确认…':'确认当日点检情况'}</button>`}${confirmed?`<button type="button" id="revokedaily"${busy?' disabled':''}>${operation==='revoke'?'正在撤销…':'撤销确认'}</button>`:''}${confirmed&&exportReport?`<button type="button" id="exportdaily" class="primary"${busy?' disabled':''}>${operation==='export'?'正在生成…':'生成点检长图'}</button>`:''}</div>${imageLinks.length?`<p>请逐张点击下载；点检更新后，原下载链接可能失效，请重新生成全部页面。手机如未自动保存，请在浏览器下载中查看。</p><div class="daily-download-links">${imageLinks.map((url,i)=>`<a href="${escape(url)}" download="点检汇总-${escape(data.day)}-${i+1}.jpg">下载第 ${i+1} 张长图</a>`).join('')}</div>`:''}<p id="dailyconfirmfeedback" class="small" role="status" aria-live="polite">${escape(message)}</p></section>`;
   const button=el.querySelector('#confirmdaily');if(button)button.onclick=confirm;
   const exportButton=el.querySelector('#exportdaily');if(exportButton)exportButton.onclick=generate;
   const revokeButton=el.querySelector('#revokedaily');if(revokeButton)revokeButton.onclick=revoke;
  }
  async function refresh(){
   if(busy)return;
   const ctx=context(),current=++serial;if(!ctx||!node())return;
   try{const data=await api('/api/daily-confirmation',undefined,ctx);if(current!==serial||!same(ctx))return;render(data)}
   catch(e){if(current!==serial||!same(ctx)||e.obsolete)return;if(last?.can_confirm)render(last,'暂时无法更新确认状态，请刷新后重试。')}
  }
  async function generate(){
   const ctx=context(),data=last;if(!ctx||!data?.confirmation||busy||!exportReport)return;
   busy=true;operation='export';const current=++serial;render(data,'正在生成长图，请稍候…');
   try{const links=await exportReport(data.day);if(current!==serial||!same(ctx))return;if(!Array.isArray(links)||!links.length)throw Error('未生成长图，请重试。');imageLinks=links;imageDay=data.day;busy=false;render(data,'长图已生成，请逐张点击下载。')}
   catch(e){if(current!==serial||!same(ctx)||e.obsolete)return;busy=false;render(data,e.message||'长图生成失败，请重试。')}
   finally{if(current===serial&&same(ctx))busy=false}
  }
  async function confirm(){
   const ctx=context(),data=last;if(!ctx||!data?.can_confirm||busy)return;
   busy=true;operation='confirm';const current=++serial;render(data);
   try{const result=await api('/api/daily-confirmation',{day:data.day},ctx);if(current!==serial||!same(ctx))return;if(result?.day!==data.day||!result.confirmation||typeof result.confirmation.name!=='string'||typeof result.confirmation.at!=='string')throw Error('尚未收到确认结果，请刷新核对。');busy=false;render(result,'确认已记录。');if(exportReport)await generate()}
   catch(e){if(current!==serial||!same(ctx)||e.obsolete)return;busy=false;render(data,'确认结果尚未核对，请刷新或重试。'+(e.message||''))}
   finally{if(current===serial&&same(ctx))busy=false}
  }
  async function revoke(){
   const ctx=context(),data=last;if(!ctx||!data?.can_confirm||!data.confirmation||busy)return;
   if(!data.confirmation.id){render(data,'确认信息尚未更新，请刷新后再撤销。');return}
   busy=true;operation='revoke';const current=++serial;render(data,'正在撤销确认，点检记录和照片不会受影响。');
   try{
    const result=await api('/api/daily-confirmation/revoke',{day:data.day,confirmation_id:data.confirmation.id},ctx);
    if(current!==serial||!same(ctx))return;
    if(result?.day!==data.day||result.confirmation)throw Error('尚未收到撤销结果，请刷新核对。');
    imageLinks=[];imageDay=data.day;
    // Refresh after the write so another person's subsequent confirmation is shown.
    let latest=result;
    try{latest=await api('/api/daily-confirmation',undefined,ctx)}catch(e){if(e.obsolete)throw e}
    if(current!==serial||!same(ctx))return;
    if(latest?.day!==data.day||!latest.can_confirm)latest=result;
    busy=false;operation='';render(latest,latest.confirmation?'此前确认已撤销，当前已有新的确认。':'已撤销当日确认，可以重新确认。');
   }catch(e){if(current!==serial||!same(ctx)||e.obsolete)return;busy=false;operation='';render(data,'撤销结果尚未核对，请刷新后重试。'+(e.message||''))}
   finally{if(current===serial&&same(ctx)){busy=false;operation=''}}
  }
  return {mount(value){selector=value},refresh,reset};
 }
 return {create};
})();
