// Bound browser permission waits; a late camera result must not stay active.
async function openInspectionCamera(constraints) {
 if(!navigator.mediaDevices?.getUserMedia)throw Error('当前浏览器不支持相机，请使用支持相机的浏览器打开');
 return new Promise((resolve,reject)=>{
  let finished=false;
  const timer=setTimeout(()=>{finished=true;reject(Error('相机等待超时，请允许相机权限后点“重新开启相机”'))},12000);
  navigator.mediaDevices.getUserMedia(constraints).then(media=>{
   if(finished){media.getTracks().forEach(track=>track.stop());return}
   finished=true;clearTimeout(timer);resolve(media);
  },error=>{if(finished)return;finished=true;clearTimeout(timer);reject(error)});
 });
}

'use strict';
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)], esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const APP_BASE=document.body?.dataset?.appBase||'';
if(!['','/demo'].includes(APP_BASE)||document.body?.dataset?.demo==='true'&&APP_BASE!=='/demo')throw Error('应用入口配置不正确，请重新打开演示入口');
const DEMO_MODE=APP_BASE==='/demo';
const APP_ROUTES=new Set(['/api/overdue-export','/api/daily-confirmation','/api/daily-confirmation/revoke','/api/visit-inspection/create','/api/visit-inspection/cancel','/api/personal-inspections','/api/personal-inspections/save','/api/personal-inspections/stop','/api/personal-inspections/supervisor','/api/personal-inspections/history','/api/daily-confirmation-images','/api/daily-confirmation-image','/api/health','/api/login','/api/logout','/api/me','/api/names','/api/tasks','/api/password','/api/draft','/api/draft-save','/api/camera/start','/api/capture','/api/submit','/api/revoke-submission','/api/inspection-invites','/api/inspection-invites/candidates','/api/inspection-invites/send','/api/inspection-invites/respond','/api/inspection-invites/read','/api/photo','/api/report-images','/api/report.jpg','/api/report.svg','/api/admin','/api/admin/person','/api/admin/person-assign','/api/admin/person-remove','/api/admin/person-restore','/api/admin/calendar-update','/api/admin/account','/api/admin/calendar','/api/admin/task','/api/admin/audit','/api/tool-expiry','/api/tool-expiry/save','/api/tool-expiry/take','/api/tool-expiry/untake','/api/tool-expiry/delete','/api/tool-expiry/restore']);
function appURL(path){if(typeof path!=='string'||/[\\#\u0000-\u0020\u007f]/.test(path)||!APP_ROUTES.has(path.split('?')[0]))throw Error('接口地址不正确');return (document.body.dataset.webBase||APP_BASE)+path}
function appStorageKey(key){return DEMO_MODE?'team-inspection-demo:'+key:key}
function downloadName(name){return DEMO_MODE?'演示-'+name:name}
function canManageVisit(user){return DEMO_MODE?user==='张铮':['黄帅','陈尹之'].includes(user)}
function demoBanner(){return DEMO_MODE?'<section class="demo-banner" aria-label="演示环境说明"><b>演示环境 · 独立数据</b><p>这里的账号、照片与记录均为演示数据，不连接正式班组。演示主账号900001，密码123456保持不变。</p></section>':''}
let me=null,day='',page='tasks',rows=[],calendarInfo={},filter='all',search='',stream=null,captures=[],refreshBusy=false,csrf='',requestSerial=0,dialogSerial=0;
let reportFilter='all',reportSearch='';
let authVersion=0,bootstrapSerial=0,lastLoadedView='',lastLoadedAt='',toastTimer=null,toastRevealTimer=null,localDrafts=[],taskLoadFailure=null;
let taskDataStale=false,lastProgressRead=0,lastProgressInput=-Infinity;
document.addEventListener('input',event=>{if(event.target.closest?.('.main'))lastProgressInput=performance.now()},true);
document.addEventListener('change',event=>{if(event.target.closest?.('.main'))lastProgressInput=performance.now()},true);
function markProgressStale(){
 taskDataStale=true;
 document.querySelectorAll('#content [data-progress-state]').forEach(node=>{node.textContent='待同步';node.className='badge gray';node.title='尚未取得最新记录，不能据此判断是否超时'});
 document.querySelectorAll('#content .tasktile').forEach(node=>{node.classList.remove('task-state-done','task-state-late');node.classList.add('task-state-pending')});
}

const title={tasks:'我的每日点检',overview:'全员点检进度',report:'每日图片与清单',settings:'班组设置',people:'人员管理'};
const pageIntro={tasks:'按截止时间查看安排，进入项目现场拍照。',overview:'查看班组待办，点击统计可筛选任务。',report:'查找现场照片、提交记录和当天完整清单。',settings:'维护项目、排班和班组规则。',people:'管理人员账号，按实际安排分配项目。'};
function navigationIcon(name){const paths={tasks:'<rect x="5" y="4" width="14" height="17" rx="3"/><path d="M9 4V2h6v2M8 11l2 2 5-5M8 17h8"/>',overview:'<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>',report:'<rect x="4" y="3" width="16" height="18" rx="3"/><path d="M8 7h8M8 11h8M8 15h4"/>',people:'<circle cx="9" cy="7" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2M16 4a3 3 0 0 1 0 6M17 14a5 5 0 0 1 4 5v1"/>',settings:'<path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="3"/><circle cx="15" cy="17" r="3"/>',more:'<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>'};return `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${paths[name]||paths.tasks}</svg>`}
function sessionChanged(){const error=Error('账号已切换，请用原账号恢复草稿');error.code='session_changed';error.obsolete=true;return error}
function assertSession(ctx){if(!ctx||me?.user_key!==ctx.user||authVersion!==ctx.authVersion)throw sessionChanged()}
function connectionNotice(message){
 const notice=$('#connectionnotice');if(!notice)return;
 const view=me?me.user_key+':'+page+':'+day:'',warning=taskLoadFailure?.generation===authVersion&&taskLoadFailure.view===view?taskLoadFailure.message:'';
 const text=String(message||'');notice.textContent=warning&&!text.includes(warning)?[text,warning].filter(Boolean).join(' '):text;notice.hidden=!notice.textContent;
}
function syncStatus(message){const node=$('#syncstatus');if(node)node.textContent=message}
async function api(path,body,ctx){
 if(ctx)assertSession(ctx);
 const url=appURL(path);
 const generation=authVersion,controller=typeof AbortController==='function'?new AbortController():null;
 const timeout=controller?setTimeout(()=>controller.abort(),body===undefined?40000:path==='/api/login'?40000:path==='/api/capture'?120000:90000):null;
 try{
  let requestBody,requestHeaders=body===undefined?{}:{'Content-Type':'application/json','X-CSRF-Token':csrf};
  if(path==='/api/capture'&&typeof body?.jpeg==='string'&&me?.binary_capture&&window.__inspectionBinaryTransport){
   const metadata={...body};delete metadata.jpeg;
   const packed=new TextEncoder().encode(JSON.stringify(metadata));
   const binary=atob(body.jpeg),bytes=new Uint8Array(binary.length);
   for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
   requestBody=bytes;requestHeaders={'Content-Type':'image/jpeg','X-CSRF-Token':csrf,'X-Inspection-Capture':btoa(String.fromCharCode(...packed))};
  }
  if(requestBody===undefined&&body!==undefined)requestBody=JSON.stringify(body);
  const res=await fetch(url,{cache:'no-store',method:body===undefined?'GET':'POST',headers:requestHeaders,body:requestBody,...(controller?{signal:controller.signal}:{})});
  let data;try{data=await res.json()}catch{const error=Error('服务暂时没有返回有效内容，请重试');error.code='network_error';throw error}
  if(generation!==authVersion)throw sessionChanged();if(ctx)assertSession(ctx);
  if(!res.ok){const error=Error(typeof data.error==='string'?data.error.replace(/Mac/g,'云端'):'请求失败');error.status=res.status;error.code=data.code;error.data=data;error.draft=data.draft;
   if(res.status===401&&path!='/api/login'){stopCamera();loginPage()}
   throw error;
  }
  connectionNotice('');return data;
 }catch(error){
  if(generation!==authVersion)throw sessionChanged();if(ctx)assertSession(ctx);
  if(error.obsolete||error.status)throw error;
  const failure=Error(error.name==='AbortError'?'连接超时，请检查网络后重试':'暂时连接不上系统，请检查网络后重试');
  failure.code=error.name==='AbortError'?'request_timeout':'network_error';
  if(generation===authVersion)connectionNotice(failure.message+'。已保存的照片草稿会保留。');
  throw failure;
 }finally{if(timeout!==null)clearTimeout(timeout)}
}
function positionToast(){const node=$('#toast'),dialog=$('#dialog'),target=dialog?.open?dialog:document.body;if(node&&target&&node.parentElement!==target)target.prepend?.(node)}
function dismissToast(){clearTimeout(toastTimer);clearTimeout(toastRevealTimer);const node=$('#toast');if(node){node.hidden=true;node.textContent=''}}
function toast(s){const node=$('#toast'),message=String(s),repeating=!node.hidden&&node.textContent===message;clearTimeout(toastTimer);clearTimeout(toastRevealTimer);positionToast();node.hidden=false;if(repeating){node.textContent='';toastRevealTimer=setTimeout(()=>node.textContent=message,0)}else node.textContent=message;toastTimer=setTimeout(()=>node.hidden=true,4300)}
function dateShift(d,k){const x=new Date(d+'T12:00:00+08:00');x.setUTCDate(x.getUTCDate()+k);return x.toISOString().slice(0,10)}
function hm(s){return s?.slice(11,19)||''}function stamp(s){return s?`${s.slice(0,10)} ${s.slice(11,19)}`:''}
function statusBadge(r){const cls=r.status==='已超时'?'red':r.status==='超时完成'?'amber':r.completed_at?'success':'amber';return `<span class="badge ${taskDataStale?'gray':cls}" data-progress-state>${taskDataStale?'待同步':r.status}</span>`}
function ruleText(t){const r=t.rule;return r==='visit_once'?'临时参观点检':r==='daily'?(t.exclude_weekends===true?'周一至周五':'每天'):r==='workday'?'仅工作日':r==='semimonthly'?'每月上、下半月各一次':r==='weekly'?'每周'+t.weekdays.map(d=>'一二三四五六日'[d]).join('、')+(t.shift==='previous'?' · 休息日提前':' · 休息日顺延'):r==='monthly'?'每月'+t.days.join('、')+'日 · 休息日顺延':`每${t.cycle}周轮值 · ${r==='rotation_clean'?'工作日打扫':'最后工作日交接'}`}
function requiredPhotoCategories(task){
 if(task?.rule==='visit_once')return Array.isArray(task.required_categories)?task.required_categories.filter(x=>typeof x==='string'&&x):[];
 return task?.rule==='rotation_clean'?['打扫记录','门口6S责任卡']:[];
}
function photoCategories(task){
 const required=requiredPhotoCategories(task);
 return required.length?required:task?.rule==='rotation_handover'?['交接确认']:['现场照片'];
}
function stopCamera(){
 if(draftContext){
  clearTimeout(draftContext.noteTimer);stopCameraStreams(draftContext);
  const list=$('#capturelist');if(list)list.innerHTML='';
  for(const id of draftContext.localPreviews?.keys()||[])forgetCameraPreview(draftContext,id);
 }
 draftContext=null;captures=[];
 if(stream){stream.getTracks().forEach(t=>t.stop());stream=null}
}
function closeDialog(){dialogSerial++;stopCamera();$('#dialog').close();$('#dialog').className='';positionToast()}
function showDialog(html,wide=false){dialogSerial++;stopCamera();const d=$('#dialog'),notice=$('#toast');dismissToast();if(notice?.parentElement===d)document.body.appendChild(notice);d.className=wide?'wide':'';d.innerHTML=demoBanner()+html;d.showModal();positionToast();$$('[data-close]').forEach(b=>b.onclick=closeDialog)}
$('#dialog').addEventListener('cancel',()=>{stopCamera()});$('#dialog').addEventListener('close',()=>{stopCamera();positionToast()});
const inspectionInvitesUI=typeof InspectionInvitesUI==='undefined'?null:InspectionInvitesUI.create({api,getSession:()=>({user:me,authVersion}),showDialog,closeDialog,toast,reloadTasks:showAcceptedInviteTasks,storageKey:appStorageKey});
const dailyConfirmationUI=typeof DailyConfirmationUI==='undefined'?null:DailyConfirmationUI.create({api,getSession:()=>({user:me,authVersion}),exportReport:exportDailyReport});
function updateToolShortcut(summary){
 const shortcut=$('#toolshort');
 if(!shortcut)return;
 shortcut.hidden=!summary;
 if(!summary)return;
 shortcut.textContent=summary.error?'工具到期提醒 · 读取失败，点击查看':summary.loading?'工具到期提醒 · 正在读取':summary.count?'工具到期提醒 · '+summary.count+' 项需关注':'工具到期提醒 · 暂无临期';
 shortcut.classList.toggle('needs-attention',!!summary.count||!!summary.error);
}
const toolExpiryUI=typeof ToolExpiryUI==='undefined'?null:ToolExpiryUI.create({api,getSession:()=>({user:me,authVersion}),showDialog,closeDialog,toast,onSummary:updateToolShortcut});
function syncToolExpiry(){
 if(!toolExpiryUI)return;
 if(me&&!me.force_change&&['tasks','overview'].includes(page)){
  toolExpiryUI.mount('#toolexpiry');
  Promise.resolve(toolExpiryUI.refresh()).catch(()=>{});
 }else toolExpiryUI.unmount();
}
async function loginPage(){
 try{localStorage.removeItem('inspection-active:'+(document.body.dataset.webBase||APP_BASE))}catch{}
 const initial=document.body.dataset.initialLogin==='true'&&$('#login')?{username:$('#username')?.value||'',password:$('#password')?.value||'',queued:document.body.dataset.loginQueued==='true',focus:document.activeElement?.id}:null;
 delete document.body.dataset.initialLogin;delete document.body.dataset.loginQueued;

 taskLoadFailure=null;connectionNotice('');
 authVersion++;resetBackgroundStatus();dailyConfirmationUI?.reset();requestSerial++;bootstrapSerial++;toolExpiryUI?.reset();closeDialog();$('#dialog').innerHTML='';$('#dialog').oncancel=null;me=null;csrf='';rows=[];localDrafts=[];lastLoadedView='';
 $('#root').innerHTML=`<div class="login">${demoBanner()}<div class="brand"><span class="brand-logo" role="img" aria-label="生产准备组班组标识"></span><span>班组点检</span></div><section class="panel"><h1>${DEMO_MODE?'登录演示系统':'登录你的点检账号'}</h1><p class="muted login-lead">${DEMO_MODE?'使用演示账号体验完整点检与管理流程。':'输入本人工号，查看点检安排和记录。'}</p><form id="login"><label for="username">工号</label><input id="username" name="username" type="text" inputmode="numeric" pattern="[0-9]+" maxlength="32" required autocomplete="${DEMO_MODE?'off':'username'}"${DEMO_MODE?' value="900001"':''} placeholder="${DEMO_MODE?'演示工号900001':'请输入工号'}"><label for="password">密码</label><div class="password-field"><input id="password" name="password" type="password" required autocomplete="${DEMO_MODE?'off':'current-password'}"><button type="button" id="togglepassword" aria-controls="password" aria-pressed="false">显示</button></div><div id="loginerror" class="error small stack" role="alert"></div><button class="primary" id="loginbutton">登录</button></form><p class="small muted login-footnote">${DEMO_MODE?'演示主账号：900001，密码：123456。只操作独立演示数据。':'初始密码：123456。照片和提交记录显示本人姓名，登录后可在“改密码”设置自己的密码。'}</p></section></div>`;
 $('#togglepassword').onclick=()=>{const password=$('#password'),button=$('#togglepassword'),show=password.type==='password';password.type=show?'text':'password';button.textContent=show?'隐藏':'显示';button.setAttribute('aria-pressed',String(show))};
 $('#login').onsubmit=async e=>{e.preventDefault();const button=$('#loginbutton');if(button.disabled)return;button.disabled=true;button.textContent='正在登录…';$('#loginerror').textContent='';try{await api('/api/login',{employee_no:$('#username').value.trim(),password:$('#password').value});await bootstrap()}catch(error){if(!error.obsolete&&$('#loginerror'))$('#loginerror').textContent=error.message}finally{button.disabled=false;button.textContent='登录'}};
 if(initial){$('#username').value=initial.username;$('#password').value=initial.password;if(initial.focus==='username'||initial.focus==='password')document.getElementById(initial.focus)?.focus();if(initial.queued)queueMicrotask(()=>$('#login')?.requestSubmit())}

}
let bootstrapRetryTimer;
async function bootstrap(attempt=0){
 clearTimeout(bootstrapRetryTimer);
 const serial=++bootstrapSerial;
 const reconnect=$('#reconnect');if(reconnect){reconnect.disabled=true;reconnect.textContent='正在连接…'}
 try{const user=await api('/api/me?bootstrap=1');if(serial!==bootstrapSerial)return;delete document.body.dataset.initialLogin;delete document.body.dataset.loginQueued;try{localStorage.setItem('inspection-active:'+(document.body.dataset.webBase||APP_BASE),'1')}catch{}authVersion++;resetBackgroundStatus();taskLoadFailure=null;toolExpiryUI?.reset();me=user;csrf=user.csrf;day=user.today;page=user.admin||user.observer?'overview':'tasks';filter='pending';search='';localDrafts=[];lastLoadedView='';shell();if(user.force_change)return changePassword(true);await load()}
 catch(error){if(error.obsolete||serial!==bootstrapSerial)return;if(error.status===401)return;if(me){connectionNotice(error.message);return}
  $('#root').innerHTML=`<div class="login connection-card">${demoBanner()}<div class="brand"><span class="brand-logo" role="img" aria-label="生产准备组班组标识"></span><span>班组点检</span></div><section class="panel"><h1>连接暂时中断</h1><p class="muted">登录和草稿已保留。</p><div class="connection-actions"><span class="small muted" role="status">${attempt<2?'稍后自动重试…':'请检查网络后重试'}</span><button id="reconnect" class="primary">重新连接</button></div></section></div>`;
  $('#reconnect').onclick=()=>bootstrap();
  if(attempt<2)bootstrapRetryTimer=setTimeout(()=>{if(serial===bootstrapSerial&&!me&&$('#reconnect'))bootstrap(attempt+1)},attempt===0?1500:4000);
 }
}
function secondaryNavigation(){return !me?[]:[...(me.admin||me.people_manager?[{page:'people',name:'人员管理',symbol:'♙'}]:[]),...(me.admin?[{page:'settings',name:'班组设置',symbol:'⚙'}]:[])]}
function shell(){
 const elevated=me.admin||me.observer,secondary=secondaryNavigation();
 $('#root').innerHTML=`<aside class="sidebar"><div class="brand"><span class="brand-logo" role="img" aria-label="生产准备组班组标识"></span><span>班组点检</span></div><nav class="nav" aria-label="主导航"><button type="button" data-page="tasks"><span class="nav-symbol" aria-hidden="true">${navigationIcon('tasks')}</span><span>我的点检</span></button>${elevated?`<button type="button" data-page="overview"><span class="nav-symbol" aria-hidden="true">${navigationIcon('overview')}</span><span>全员进度</span></button><button type="button" data-page="report"><span class="nav-symbol" aria-hidden="true">${navigationIcon('report')}</span><span>每日汇总</span></button>`:''}${secondary.map(n=>`<button type="button" data-page="${n.page}" data-nav-tier="secondary"><span class="nav-symbol" aria-hidden="true">${navigationIcon(n.page)}</span><span>${n.name}</span></button>`).join('')}${secondary.length?`<button type="button" class="nav-more" aria-haspopup="dialog"><span class="nav-symbol" aria-hidden="true">${navigationIcon('more')}</span><span>更多</span></button>`:''}</nav><div class="profile"><div><b>${esc(me.name)}</b><div class="small muted">工号 ${esc(me.employee_no)}</div><div class="small muted stack">${me.admin?'管理员':me.people_manager?'人员管理':me.observer?'点检负责人':'点检操作人员'}</div></div><div><button type="button" id="changepwd">改密码</button> <button type="button" id="logout">退出</button></div></div></aside><main class="main" data-view="${page}">${demoBanner()}<header class="header row"><div><h1 id="pagetitle"></h1><span class="muted small pageintro" id="pageintro"></span></div><div class="datebar"><button type="button" id="prevday" aria-label="前一天">←</button><input id="date" type="date" value="${esc(day)}" aria-label="查看点检日期"><button type="button" id="nextday" aria-label="后一天">→</button><button type="button" id="today">今天</button>${me.advance_days?'<button type="button" id="tomorrow">明天点检</button>':''}</div></header><div id="connectionnotice" class="banner" role="status" hidden></div><div id="backgrounduploads" class="banner no-print" role="status" hidden></div><div id="daymetrics"></div><button type="button" id="toolshort" class="tool-shortcut no-print" hidden></button><div class="workbench"><div class="workbench-notices"><div id="toolexpiry" class="no-print"></div><div id="dailyconfirmation" class="no-print" hidden></div></div><div class="workbench-tasks"><div id="week" class="week"></div><div class="syncbar"><span id="syncstatus" role="status" aria-live="polite" aria-atomic="true">正在连接点检服务…</span><div class="sync-actions"><button type="button" id="refreshprogress">↻ 刷新</button></div></div><div id="content"></div></div></div><div class="footer">时间按北京时间显示。工作日包含调休，休息日按班组排班。</div></main>`;
 $$('[data-page]').forEach(b=>b.onclick=()=>go(b.dataset.page));
 const more=$('.nav-more');if(more)more.onclick=showMore;
 $('#toolshort').onclick=()=>$('#toolexpiry')?.scrollIntoView?.({block:'start'});
 $('#refreshprogress').onclick=()=>load().catch(e=>toast(e.message));
 $('#date').onchange=()=>selectDay($('#date').value);$('#prevday').onclick=()=>selectDay(dateShift(day,-1));$('#nextday').onclick=()=>selectDay(dateShift(day,1));$('#today').onclick=()=>selectDay(me.today);
 if($('#tomorrow'))$('#tomorrow').onclick=()=>{page='tasks';filter='pending';search='';selectDay(dateShift(me.today,1))};
 $('#logout').onclick=async()=>{resetBackgroundStatus();try{await api('/api/logout',{});closeDialog();loginPage()}catch(e){toast(e.message);refreshBackgroundStatus().catch(()=>{})}};
 $('#changepwd').onclick=()=>changePassword(false);refreshBackgroundStatus().catch(()=>{});dailyConfirmationUI?.mount('#dailyconfirmation');
 if(DEMO_MODE&&String(me.employee_no)==='900001'){$('#changepwd').disabled=true;$('#changepwd').title='演示主账号固定密码123456，其他演示账号可正常管理';$('#changepwd').setAttribute('aria-label','演示主账号密码受保护，固定为123456')}
}
function showMore(){
 const items=secondaryNavigation();if(!items.length)return;
 showDialog(`<h2>更多功能</h2><div class="management-grid">${items.map(n=>`<button type="button" data-more-page="${n.page}"><span class="menu-icon" aria-hidden="true">${navigationIcon(n.page)}</span><span class="menu-copy"><b>${n.name}</b><span class="small muted">${esc(pageIntro[n.page])}</span></span><span class="menu-arrow" aria-hidden="true">→</span></button>`).join('')}</div><button type="button" data-close>返回</button>`);
 $$('[data-more-page]').forEach(b=>b.onclick=()=>{if(!secondaryNavigation().some(n=>n.page===b.dataset.morePage))return;closeDialog();go(b.dataset.morePage)});
}
function changePassword(force){if(DEMO_MODE&&String(me?.employee_no)==='900001')return showDialog('<h2>演示主账号保护</h2><p>演示主账号900001的密码固定为123456，供体验使用。其他演示人员的账号仍可正常管理。</p><button type="button" data-close>关闭</button>');showDialog(`<form id="pwdform"><h2>${force?'请修改初始密码':'修改个人密码'}</h2><p class="muted small">至少6位，请勿与他人共用。</p><label>新密码</label><input id="newpwd" type="password" minlength="6" maxlength="128" required autocomplete="new-password"><label>再次输入</label><input id="repeatpwd" type="password" minlength="6" required autocomplete="new-password"><div class="row stack">${force?'':'<button type="button" data-close>取消</button>'}<button class="primary">保存密码</button></div></form>`);if(force)$('#dialog').oncancel=e=>e.preventDefault();$('#pwdform').onsubmit=async e=>{e.preventDefault();if($('#newpwd').value!==$('#repeatpwd').value)return toast('两次输入不一致');try{await api('/api/password',{password:$('#newpwd').value});me.force_change=0;$('#dialog').oncancel=null;closeDialog();toast('密码已修改');await load()}catch(e){toast(e.message)}}}
function selectDay(d){if(!/^\d{4}-\d{2}-\d{2}$/.test(d))return;dialogSerial++;day=d;$('#date').value=d;return load()}
function showAcceptedInviteTasks(){
 if(!me)return;
 if($('#dialog')?.open)return load(true);
 page='tasks';filter='all';search='';return selectDay(me.today);
}
function go(p){
 if(!me)return;
 const allowed=['tasks',...(me.admin||me.observer?['overview','report']:[]),...(me.admin||me.people_manager?['people']:[]),...(me.admin?['settings']:[])];
 if(!allowed.includes(p))return;
 dialogSerial++;page=p;filter=p==='tasks'||p==='overview'?'pending':'all';search='';return load();
}
function isEditing(){const active=document.activeElement;if(!/^(INPUT|TEXTAREA|SELECT)$/.test(active?.tagName||'')&&!active?.isContentEditable)return false;return !!active.closest?.('#dialog')||['settings','people'].includes(page)||performance.now()-lastProgressInput<2000}
let currentLoad=null;
function load(silent=false){
 const key=authVersion+':'+(me?.user_key||'')+':'+page+':'+day;
 if(currentLoad?.key===key&&currentLoad.serial===requestSerial)return currentLoad.promise;
 const promise=loadView(silent),flight={key,serial:requestSerial,promise};currentLoad=flight;
 const clear=()=>{if(currentLoad===flight)currentLoad=null};promise.then(clear,clear);return promise;
}
async function loadView(silent=false){
 if(!me||me.force_change||silent&&isEditing())return false;
 if(!['tasks','overview'].includes(page)){syncToolExpiry();dailyConfirmationUI?.reset()}
 const serial=++requestSerial,generation=authVersion,requestedDay=day,requestedPage=page,previousToday=me.today;
 const view=me.user_key+':'+requestedPage+':'+requestedDay,refresh=$('#refreshprogress');
 if(taskLoadFailure&&(taskLoadFailure.view!==view||taskLoadFailure.generation!==generation)){taskLoadFailure=null;connectionNotice('')}
 if($('.main'))$('.main').setAttribute('data-view',requestedPage);$('#pagetitle').textContent=title[requestedPage];if($('#pageintro'))$('#pageintro').textContent=pageIntro[requestedPage]||'';$$('[data-page]').forEach(button=>{button.classList.toggle('active',button.dataset.page===requestedPage);button.setAttribute('aria-current',button.dataset.page===requestedPage?'page':'false')});
 const more=$('.nav-more');if(more)more.classList.toggle('active',['people','settings'].includes(requestedPage));
 renderWeek();syncStatus('正在更新…');if(refresh){refresh.disabled=true;refresh.textContent='更新中…'}
 if(lastLoadedView!==view)$('#daymetrics').innerHTML='';
 if(!silent&&lastLoadedView!==view)$('#content').innerHTML='<div class="empty" role="status">正在加载点检任务…</div>';
 try{
  if(requestedPage==='settings'||requestedPage==='people'){
   const data=await api('/api/admin');if(serial!==requestSerial||generation!==authVersion)return false;
   (requestedPage==='people'?renderPeople:renderSettings)(data);
  }else{
   const initial=me.initial_tasks;delete me.initial_tasks;
   const data=initial&&requestedDay===me.today&&requestedPage===(me.admin||me.observer?'overview':'tasks')?initial:await api('/api/tasks?date='+requestedDay+(requestedPage==='tasks'?'&scope=mine':''));if(serial!==requestSerial||generation!==authVersion)return false;
   const serverToday=data.server_time.slice(0,10);me.today=serverToday;
   if(requestedDay===previousToday&&serverToday!==previousToday){day=serverToday;$('#date').value=day;return await load(silent)}
   const previousRows=rows,wasStale=taskDataStale,calendarState=x=>JSON.stringify([x.workday,x.calendar_verified,x.next_calendar_year,x.next_calendar_ready]);
   const previousCalendar=calendarState(calendarInfo);
   rows=requestedPage==='tasks'?data.tasks.filter(row=>row.worker_ids.includes(me.user_key)||row.delegated||(row.rule==='visit_once'&&canManageVisit(me.user_key))):data.tasks;calendarInfo=data;
   const contentChanged=lastLoadedView!==view||wasStale||previousCalendar!==calendarState(data)||JSON.stringify(previousRows)!==JSON.stringify(rows);
   if(serial!==requestSerial||generation!==authVersion)return false;taskDataStale=false;lastProgressRead=performance.now();
   if(typeof DraftStore.list==='function')DraftStore.list(me.user_key).then(drafts=>{if(serial===requestSerial&&generation===authVersion){localDrafts=drafts;renderDraftResume()}}).catch(()=>{});
   const active=silent?document.activeElement:null,focus=active?.id&&active.closest?.('.main')?{id:active.id,start:active.selectionStart,end:active.selectionEnd}:null;
   if(contentChanged)renderContent();
   if(focus){const restored=document.getElementById(focus.id);restored?.focus({preventScroll:true});if(restored&&Number.isInteger(focus.start))try{restored.setSelectionRange(focus.start,focus.end)}catch{}}
   lastLoadedAt=data.server_time.slice(11,19);
  }
  lastLoadedView=view;if(!['tasks','overview','report'].includes(requestedPage))lastLoadedAt=new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).format(new Date());
  if(['tasks','overview','report'].includes(requestedPage))taskLoadFailure=null;
  syncStatus('已更新 '+lastLoadedAt+(requestedDay<me.today?' · 历史日期':requestedDay>me.today?' · 次日安排':''));connectionNotice('');setTimeout(()=>{if(serial===requestSerial&&generation===authVersion){syncToolExpiry();if(['tasks','overview'].includes(page))dailyConfirmationUI?.refresh()}},0);return true;
 }catch(error){
  if(error.obsolete||serial!==requestSerial||generation!==authVersion||!me)return false;
  const message=error.message+(lastLoadedView===view?'，正在显示上次成功加载的记录。':'');
  if(['tasks','overview','report'].includes(requestedPage)){taskLoadFailure={view,generation,message};markProgressStale()}
  syncStatus(lastLoadedAt?'上次更新 '+lastLoadedAt+' · 待同步':'尚未连接成功');connectionNotice(message);
  if(lastLoadedView!==view){$('#content').innerHTML=`<div class="empty"><p class="error" role="status">${esc(error.message)}</p><div class="task-empty-actions"><button type="button" id="retryload" class="primary">重新加载</button></div></div>`;$('#retryload').onclick=()=>load()}
  return false;
 }finally{if(serial===requestSerial&&generation===authVersion&&refresh){refresh.disabled=false;refresh.textContent='刷新'}}
}
function renderDraftResume(){
 const node=$('#draftresume');if(!node||!me||!['tasks','overview'].includes(page))return;
 const ctx={user:me.user_key,authVersion}, noAdditions=pendingNoAdditionReceipts(ctx.user);
 const drafts=localDrafts.filter(d=>d.pending||d.photo_count||d.has_note||d.note_dirty||d.held_photo_count).sort((a,b)=>Number(b.pending)-Number(a.pending)),hasHeld=drafts.some(d=>d.held_photo_count);
 const draftButton=d=>`<button type="button" data-resume="${esc(d.instance)}">${d.pending?'确认上次提交':d.photo_count||d.has_note||d.note_dirty?'继续点检':'查看保留旧选片'} · ${esc((d.task_name!==d.instance?d.task_name:'')||rows.find(r=>r.instance_id===d.instance)?.name||'点检草稿')} · ${esc(d.instance.slice(-10))} · ${d.photo_count||0}张${d.held_photo_count?' · 保留旧选片'+d.held_photo_count+'张':''}</button>`;
 node.innerHTML=drafts.length?`<section class="banner"><b>你有 ${drafts.length} 份${hasHeld?'本机草稿或保留旧选片':'本机草稿尚未确认完成'}</b><p class="small">${hasHeld?'草稿与保留旧选片只属于当前账号。旧选片不会自动提交；恢复前需明确确认，已完成任务仅供查看。':'拍照核对后点“提交并后台上传”。草稿只属于当前账号。'}</p><div class="task-empty-actions">${drafts.slice(0,4).map(draftButton).join('')}</div>${drafts.length>4?`<details><summary>查看其余 ${drafts.length-4} 份草稿</summary><div class="task-empty-actions">${drafts.slice(4).map(draftButton).join('')}</div></details>`:''}</section>`:'';
 if(noAdditions.length)node.innerHTML+=`<section class="banner"><b>无添加提交结果待确认</b><div class="task-empty-actions">${noAdditions.map(({id},i)=>`<button type="button" data-noaddition-receipt="${i}">确认无添加 · ${esc(id)}</button>`).join('')}</div></section>`;
 $$('[data-noaddition-receipt]').forEach(button=>button.onclick=()=>{
  if(me?.user_key!==ctx.user||authVersion!==ctx.authVersion)return;
  const request=noAdditions[Number(button.dataset.noadditionReceipt)];if(!request)return;
  const visible=rows.find(r=>r.instance_id===request.id);
  if(visible?.can_submit)return confirmNoAddition(visible,ctx,request.key);
  confirmSubmissionReceipt(ctx,{instance:request.id,client_id:request.clientId,mode:'no_addition'},()=>clearNoAdditionRequest(request.key,request.clientId));
 });
 $$('[data-resume]').forEach(button=>button.onclick=async()=>{
  if(button.disabled||me?.user_key!==ctx.user||authVersion!==ctx.authVersion)return;
  const id=button.dataset.resume, draft=drafts.find(item=>item.instance===id);
  const visible=rows.find(r=>r.instance_id===id),date=visible?.day||id.match(/:(\d{4}-\d{2}-\d{2})(?::|$)/)?.[1];
  button.disabled=true;try{
   if(draft?.pending&&date!==me.today)return await confirmPhotoReceipt(ctx,id);
   if(!date)return toast('这份草稿的日期无法识别，现有内容已保留');
   page=me.admin||me.observer?'overview':'tasks';filter='all';search='';day=date;$('#date').value=date;const loaded=await load();assertSession(ctx);if(!loaded)return;
   const task=rows.find(r=>r.instance_id===id);
   if(!task&&draft?.pending)return await confirmPhotoReceipt(ctx,id);
   if(!task)return toast('当前账号无法查看该项目，草稿仍已保留');
   await openCamera(id,!task.can_submit);
  }catch(error){if(!error.obsolete)toast(error.message)}finally{button.disabled=false}
 });
}
function renderWeek(){const weekday=(new Date(day+'T12:00:00+08:00').getUTCDay()+6)%7,mon=dateShift(day,-weekday);$('#week').innerHTML=Array.from({length:7},(_,i)=>{const d=dateShift(mon,i);return `<button data-day="${d}" class="${d===day?'current':''}" aria-label="${d}，周${'一二三四五六日'[i]}" aria-pressed="${d===day}"><span class="small">周${'一二三四五六日'[i]}</span><span class="week-date">${Number(d.slice(8))}</span></button>`}).join('');$$('[data-day]').forEach(b=>b.onclick=()=>selectDay(b.dataset.day))}
function summary(){const complete=rows.filter(r=>r.completed_at).length,late=rows.filter(r=>!r.completed_at&&r.status==='已超时').length;return {complete,late,pending:rows.length-complete,total:rows.length}}
function focusTaskList(){
 const list=$('#tasklist');
 list?.focus?.({preventScroll:true});
 list?.scrollIntoView?.({block:'start'});
}
function viewCompletedRecords(){
 if(me?.admin||me?.observer){reportFilter='all';reportSearch='';go('report');return}
 filter='done';search='';if($('#filter'))$('#filter').value=filter;if($('#search'))$('#search').value='';renderTaskList();focusTaskList();
}
function canExportOverdue(){
 return !DEMO_MODE&&!!me&&['左传','蔡金良','陈尹之','黄帅'].includes(me.user_key);
}
function overdueExportButton(){
 return canExportOverdue()?'<button type="button" id="overdueexport">导出超时及未完成</button>':'';
}
function bindOverdueExport(){
 const button=$('#overdueexport');
 if(!button)return;
 button.onclick=()=>{
  if(!canExportOverdue())return;
  const owner=me.user_key,generation=authVersion,today=me.today;
  showDialog(`<form id="overdueform"><h2>导出超时及未完成</h2><p class="small muted">按任务安排日期筛选，包含超时完成和未完成的项目，仅统计截至当前已产生的任务。文件可用 Excel 打开。</p><label for="overduestart">开始日期</label><input id="overduestart" type="date" required value="${esc(dateShift(today,-29))}"><label for="overdueend">结束日期</label><input id="overdueend" type="date" required value="${esc(today)}"><p id="overdueerror" class="error small" role="alert"></p><div class="row"><button type="button" data-close>取消</button><button type="submit" class="primary" id="overduesubmit">下载 CSV</button></div></form>`);
  const form=$('#overdueform'),submit=$('#overduesubmit'),error=$('#overdueerror'),dialog=$('#dialog');
  const current=()=>me?.user_key===owner&&authVersion===generation&&dialog.open&&$('#overdueform')===form;
  form.onsubmit=async event=>{
   event.preventDefault();
   if(submit.disabled||!current())return;
   const start=$('#overduestart').value,end=$('#overdueend').value;
   error.textContent='';
   if(!/^\d{4}-\d{2}-\d{2}$/.test(start)||!/^\d{4}-\d{2}-\d{2}$/.test(end)||start>end){
    error.textContent='请检查日期范围，结束日期不能早于开始日期。';return;
   }
   submit.disabled=true;submit.textContent='正在生成…';
   const controller=typeof AbortController==='function'?new AbortController():null;
   const timer=controller?setTimeout(()=>controller.abort(),90000):null;
   try{
    const url=appURL('/api/overdue-export?start='+encodeURIComponent(start)+'&end='+encodeURIComponent(end));
    const response=await fetch(url,{credentials:'same-origin',...(controller?{signal:controller.signal}:{})});
    if(!response.ok){let message='导出失败，请重试';try{message=(await response.json()).error||message}catch{}throw Error(message)}
    const file=await response.blob();
    if(!current())return;
    download(downloadName('点检超时与未完成-'+start+'至'+end+'.csv'),file,'text/csv;charset=utf-8');
    closeDialog();toast('已下载超时与未完成清单');
   }catch(e){if(current())error.textContent=e.name==='AbortError'?'导出超时，请缩短日期范围后重试':e.message||'导出失败，请重试'}
   finally{if(timer!==null)clearTimeout(timer);if(current()){submit.disabled=false;submit.textContent='下载 CSV'}}
  };
 };
}
function renderContent(){
 if(page==='report')return renderReport();
 const s=summary();
 $('#daymetrics').innerHTML=` <div class="cards">
  <button type="button" class="card card-total" data-task-filter="all" aria-label="应检${s.total}项，查看${page==='overview'?'全天完整清单':'全部项目'}"><span class="muted cardlabel">应检项目</span><div class="number">${s.total}</div><span class="small">当天完整安排</span></button>
  <button type="button" class="card card-complete" id="completedcard" aria-label="已完成${s.complete}项，查看完成记录"><span class="muted cardlabel">已完成</span><div class="number">${s.complete}</div><span class="small">查看照片与记录</span></button>
  <button type="button" class="card card-pending" data-task-filter="pending" aria-label="未完成${s.pending}项，筛选未完成"><span class="muted cardlabel">未完成</span><div class="number">${s.pending}</div><span class="small">查看待执行项目</span></button>
  <button type="button" class="card card-late" data-task-filter="late" aria-label="超时未完成${s.late}项，筛选超时"><span class="muted cardlabel">超时未完成</span><div class="number">${s.late}</div><span class="small">优先跟进</span></button>
 </div>
 <div class="day-progress"><div class="row small"><span>已完成 ${s.complete} / ${s.total} 项</span><b>${s.total?Math.round(s.complete/s.total*100):0}%</b></div><progress class="day-progressbar" value="${s.complete}" max="${Math.max(s.total,1)}" aria-label="当天点检完成进度">${s.complete} / ${s.total}</progress></div>`;
 $('#content').innerHTML=`<div id="inspection-invites"></div><div id="draftresume"></div>
 ${page==='tasks'?overdueExportButton():''}
 ${page==='tasks'?'<button type="button" id="personalmanage">管理个人点检</button>':''}
 ${page==='tasks'&&canManageVisit(me.user_key)?'<button type="button" id="personalsupervisor">查看全员个人点检</button>':''}
 ${page==='tasks'&&canManageVisit(me.user_key)?'<button type="button" id="visitcreate" class="primary">发起参观点检</button>':''}
 ${calendarInfo.calendar_verified?'':`<div class="banner">${esc(day.slice(0,4))}年的节假日日历尚未加载，暂按周一至周五及管理员手动排班生成。请先核对排班。</div>`}

 ${s.late?`<details class="banner overdue-banner"><summary><b>${s.late}项任务已超时，尚未完成</b><span>展开查看</span></summary><div class="overdue-list">${rows.filter(r=>!r.completed_at&&r.status==='已超时').slice(0,5).map(r=>`<p>${esc(r.area)} · ${esc(r.name)}<br><span class="small">待执行人员：${esc(r.workers.join('、'))}</span></p>`).join('')}${s.late>5?'<p>其余项目可用“超时未完成”筛选查看。</p>':''}</div></details>`:''}
 <div class="toolbar"><select id="filter" aria-label="筛选任务状态">${page==='overview'?'<option value="pending">全部未完成</option><option value="late">超时未完成</option>':'<option value="all">全部项目</option><option value="pending">未完成</option><option value="late">超时未完成</option><option value="done">已完成</option>'}</select><input id="search" type="search" aria-label="搜索区域、项目或姓名" placeholder="搜索区域、项目、姓名" value="${esc(search)}"><button type="button" id="notify">开启浏览器提醒</button></div><div id="tasklist" class="taskgrid" tabindex="-1" role="region" aria-label="筛选后的点检项目"></div>
 ${s.complete?`<div class="records-link"><span>${s.pending?'已完成项目的照片与提交记录':page==='overview'?'当天点检已全部完成。':'你的点检已全部完成。'}</span><button type="button" id="completedrecords">查看已完成记录 →</button></div>`:''}
 ${me.admin&&calendarInfo.next_calendar_ready===false?`<details class="banner calendar-notice"><summary>${esc(calendarInfo.next_calendar_year)}年度日历待更新</summary><p>系统每天检查更新，公告数据可用后自动加载；管理员可在班组设置查看同步结果。</p></details>`:''}`;
 bindOverdueExport();
 const visitButton=$('#visitcreate');if(visitButton)visitButton.onclick=openVisitCreate;
 const personalButton=$('#personalmanage');if(personalButton)personalButton.onclick=openPersonalManager;
 const personalSupervisor=$('#personalsupervisor');if(personalSupervisor)personalSupervisor.onclick=openPersonalSupervisor;
 if(['tasks','overview'].includes(page)&&inspectionInvitesUI){inspectionInvitesUI.mount($('#inspection-invites'));void inspectionInvitesUI.refresh()}
 if(page==='overview'&&!['pending','late'].includes(filter))filter='pending';
 $('#filter').value=filter;
 $('#filter').onchange=()=>{filter=$('#filter').value;renderTaskList()};
 $('#search').oninput=()=>{search=$('#search').value;renderTaskList()};
 $$('[data-task-filter]').forEach(b=>{b.setAttribute('aria-pressed',String(b.dataset.taskFilter===filter&&(page!=='overview'||b.dataset.taskFilter!=='all')));b.onclick=()=>{if(page==='overview'&&b.dataset.taskFilter==='all'){reportFilter='all';reportSearch='';go('report');return}filter=b.dataset.taskFilter;search='';$('#filter').value=filter;$('#search').value='';renderTaskList();focusTaskList()}});
 $('#completedcard').onclick=viewCompletedRecords;
 const records=$('#completedrecords');if(records)records.onclick=viewCompletedRecords;
 $('#notify').onclick=async()=>{if(DEMO_MODE)return toast('演示环境仅显示页面内提醒，不申请系统通知权限');if(!('Notification' in window))return toast('此浏览器不支持系统通知，页面内仍会提示');const result=await Notification.requestPermission();toast(result==='granted'?'已启用，保持系统页面打开即可提醒':'未开启通知，页面内仍会提示')};
 renderTaskList();if(typeof renderDraftResume==='function')renderDraftResume();
}
function personalNoPhotoKey(user,instance){return appStorageKey('personal-nophoto:'+JSON.stringify([user,instance]))}
function readPersonalNoPhoto(key){try{const value=localStorage.getItem(key);return value&&/^[A-Za-z0-9_-]{8,100}$/.test(value)?value:null}catch{return null}}
function confirmPersonalNoPhoto(task,ctx,key){
 if(me?.user_key!==ctx.user||authVersion!==ctx.authVersion)return;
 const pending=readPersonalNoPhoto(key),id=task.instance_id;
 showDialog(`<form id="personalnoform"><h2>${pending?'确认上次提交':'不拍照完成'}</h2><p>${esc(task.name)}</p><p>${pending?'上次提交结果尚未确认，重试会核对同一条记录。':'确认直接完成此项个人点检？已有照片和备注草稿会保留。'}</p><div class="row"><button type="button" data-close>返回</button><button type="submit" class="primary" id="personalnosubmit">${pending?'重试确认':'确认完成'}</button></div><p id="personalnoerror" role="status"></p></form>`);
 const serial=dialogSerial,button=$('#personalnosubmit');const current=()=>serial===dialogSerial&&$('#dialog').open&&me?.user_key===ctx.user&&authVersion===ctx.authVersion;
 $('#personalnoform').onsubmit=async event=>{
  event.preventDefault();if(!current()||button.disabled)return;button.disabled=true;let clientId;
  try{
   const localDraft=await DraftStore.get(ctx.user,id);assertSession(ctx);if(!current())return;
   if(localDraft?.submission_photos||localDraft?.background_submission)throw Error('请先确认上次照片提交的结果，本机草稿仍保留');
   clientId=readPersonalNoPhoto(key)||draftID();
   try{localStorage.setItem(key,clientId);if(localStorage.getItem(key)!==clientId)throw Error()}catch{throw Error('浏览器无法保存重试状态，请启用本地存储后重试')}
   button.textContent='正在提交…';
   const result=await api('/api/submit',{instance:id,photos:[],client_id:clientId,mode:'personal_no_photo'},ctx);assertSession(ctx);
   if(result?.ok!==true||result.mode!=='personal_no_photo'||!result.submission_id)throw Error('提交结果尚未确认，请重试同一条记录');
   if(readPersonalNoPhoto(key)===clientId)localStorage.removeItem(key);
   if(current()){closeDialog();toast(result.revoked?'原提交已撤销，草稿仍保留':'已完成个人点检，草稿仍保留');await load(true)}
  }catch(error){
   if(error.obsolete)return;
   if(error.status===400&&clientId&&readPersonalNoPhoto(key)===clientId)localStorage.removeItem(key);
   if(current())$('#personalnoerror').textContent=error.message||'结果尚未确认，请重试同一条记录。';
  }finally{if(current()){button.disabled=false;button.textContent=readPersonalNoPhoto(key)?'重试确认':'确认完成'}}
 };
}

function personalPendingKey(user){return appStorageKey('personal-project-request:'+user)}
function getPersonalPending(ctx){try{const p=JSON.parse(localStorage.getItem(personalPendingKey(ctx.user))||'null');return p&&['/api/personal-inspections/save','/api/personal-inspections/stop'].includes(p.path)&&p.data?.client_id?p:null}catch{return null}}
let personalWriteBusy=false;
async function sendPersonalWrite(ctx,operation){
 assertSession(ctx);if(personalWriteBusy)throw Error('正在保存，请稍候');
 const key=personalPendingKey(ctx.user),pending=getPersonalPending(ctx),request=pending||operation;
 if(pending){const withoutId=x=>{const y={...x};delete y.client_id;return JSON.stringify(y)};if(pending.path!==operation.path||withoutId(pending.data)!==withoutId(operation.data))throw Error('上次保存结果尚未确认，请先返回管理页面重试原请求')}
 try{localStorage.setItem(key,JSON.stringify(request));if(localStorage.getItem(key)!==JSON.stringify(request))throw Error()}catch{throw Error('无法保存重试状态，请检查浏览器本地存储')}
 personalWriteBusy=true;
 try{
  const result=await api(request.path,request.data,ctx);assertSession(ctx);
  if(result?.ok!==true||!result.project)throw Error('保存结果尚未确认，请重试原请求');
  localStorage.removeItem(key);return result;
 }catch(error){if(!error.obsolete&&[400,403,404,409,422].includes(error.status))localStorage.removeItem(key);throw error}
 finally{personalWriteBusy=false}
}
function personalEffectiveLabel(p,today){return p.effective_from&&p.effective_from>today?(p.enabled?'调整从 '+p.effective_from+' 起生效':'停用从 '+p.effective_from+' 起生效'):(p.enabled?'使用中':'已停用')}
function personalRuleLabel(p){
 if(p.rule==='once')return '一次性 '+(p.once_date||'');
 const anchored={quarterly:'每季度',semiannual:'每半年',annual:'每年',interval_weeks:'每 '+p.interval+' 周',interval_months:'每 '+p.interval+' 个月'};if(anchored[p.rule])return anchored[p.rule]+'，从 '+(p.anchor||'')+' 开始';
 if(p.rule==='weekly')return '每周 '+(p.weekdays||[]).map(i=>'一二三四五六日'[i]).join('、');
 if(p.rule==='monthly')return '每月 '+(p.days||[]).join('、')+' 日';
 return p.rule==='workday'?'每个工作日':'每天';
}
async function openPersonalManager(){
 if(!me)return;const ctx={user:me.user_key,authVersion};
 showDialog('<h2>管理个人点检</h2><p id="personalmanagerstatus" role="status">正在读取…</p><div id="personalmanagerlist"></div><button type="button" data-close>关闭</button>');
 const serial=dialogSerial,current=()=>serial===dialogSerial&&$('#dialog')?.open&&me?.user_key===ctx.user&&authVersion===ctx.authVersion;
 try{
  const result=await api('/api/personal-inspections',undefined,ctx);if(!current())return;
  const projects=Array.isArray(result?.projects)?result.projects:[],pending=getPersonalPending(ctx),panel=$('#personalmanagerlist');
  $('#personalmanagerstatus').textContent='新项目从今天起按所选周期安排；修改或停用从明天开始，今日安排、历史记录和照片保留。';
  panel.innerHTML=`${pending?'<p class="banner">上次保存结果尚未确认，请先重试原请求。</p><button type="button" id="personalretry">重试上次保存</button>':'<button type="button" class="primary" id="personaladd">＋ 新增个人点检</button>'}<div class="stack">${projects.map(p=>`<article class="task"><h3>${esc(p.name)}</h3><p>${esc(personalRuleLabel(p))} · ${esc(p.deadline)} · ${esc(personalEffectiveLabel(p,me.today))}</p><p>${esc(p.area||'')}</p><div class="row"><button type="button" data-personal-history="${esc(p.id)}">查看记录</button>${!pending&&p.enabled?`<button type="button" data-personal-edit="${esc(p.id)}">编辑</button><button type="button" data-personal-stop="${esc(p.id)}">停用</button>`:''}</div></article>`).join('')||'<p>还没有个人点检项目。</p>'}</div>`;
  if($('#personaladd'))$('#personaladd').onclick=()=>editPersonalProject(ctx,null);
  if($('#personalretry'))$('#personalretry').onclick=async()=>{try{await sendPersonalWrite(ctx,pending);if(current()){toast('已确认上次保存');openPersonalManager()}}catch(e){if(current())$('#personalmanagerstatus').textContent=e.message}};
  panel.querySelectorAll('[data-personal-edit]').forEach(b=>b.onclick=()=>editPersonalProject(ctx,projects.find(p=>String(p.id)===b.dataset.personalEdit)));
  panel.querySelectorAll('[data-personal-stop]').forEach(b=>b.onclick=()=>confirmPersonalStop(ctx,projects.find(p=>String(p.id)===b.dataset.personalStop)));
  panel.querySelectorAll('[data-personal-history]').forEach(b=>b.onclick=()=>showPersonalHistory(ctx,b.dataset.personalHistory,false));
 }catch(e){if(current())$('#personalmanagerstatus').textContent=e.message||'读取失败，请关闭后重试。'}
}
function validPersonalDate(value){if(!/^\d{4}-\d{2}-\d{2}$/.test(value)||value<'2026-01-01'||value>'2035-12-31')return false;const d=new Date(value+'T00:00:00Z');return !Number.isNaN(d.getTime())&&d.toISOString().slice(0,10)===value}
function editPersonalProject(ctx,p){
 if(me?.user_key!==ctx.user||authVersion!==ctx.authVersion||getPersonalPending(ctx))return;
 showDialog(`<form id="personalform"><h2>${p?'编辑个人点检':'新增个人点检'}</h2><p class="small">${p?'修改从明天起生效；今日安排和既有记录保留。':'创建后按所选周期安排；请自行选择是否必须拍照。'}</p><label for="personalname">项目名称</label><input id="personalname" required maxlength="100" value="${esc(p?.name||'')}"><label for="personalarea">点检内容 / 说明</label><textarea id="personalarea" maxlength="300">${esc(p?.area||'')}</textarea><label for="personalrule">点检周期</label><select id="personalrule">${[['daily','每天'],['workday','工作日'],['weekly','每周'],['monthly','每月'],['quarterly','每季度'],['semiannual','每半年'],['annual','每年'],['interval_weeks','自定义每 N 周'],['interval_months','自定义每 N 个月'],['once','一次性']].map(([v,label])=>`<option value="${v}" ${(p?.rule||'daily')===v?'selected':''}>${label}</option>`).join('')}</select><div id="personalperiod"></div><label for="personalphoto">照片要求</label><select id="personalphoto" required><option value="" ${!p?'selected':''}>请选择是否必须拍照</option><option value="required" ${p?.photo_required===true?'selected':''}>必须拍照</option><option value="optional" ${p?.photo_required===false?'selected':''}>照片可选</option></select><label for="personaltime">完成时间（北京时间）</label><input id="personaltime" type="time" required value="${esc(p?.deadline||'09:30')}"><p id="personalreview" role="status" class="banner" hidden></p><p id="personalformerror" role="status" class="small"></p><div class="row"><button type="button" data-close>取消</button><button type="submit" id="personalsave" class="primary">保存</button></div></form>`,true);
 let confirmedValues=null;const serial=dialogSerial,form=$('#personalform'),current=()=>serial===dialogSerial&&$('#dialog')?.open&&me?.user_key===ctx.user&&authVersion===ctx.authVersion;
 const renderPeriod=()=>{const rule=$('#personalrule').value;$('#personalperiod').innerHTML=rule==='weekly'?`<label for="personalweek">每周星期（1=周一，7=周日，可用逗号分隔）</label><input id="personalweek" value="${esc((p?.weekdays||[0]).map(i=>i+1).join(','))}" required><p class="small muted">按自然日期安排，休息日不自动顺延。</p>`:rule==='monthly'?`<label for="personalmonth">每月日期（1—31，可用逗号分隔）</label><input id="personalmonth" value="${esc((p?.days||[1]).join(','))}" required><p class="small muted">按自然日期安排，休息日不自动顺延；当月没有所选日期时安排在当月最后一天；多个日期落在同一天时只安排一项。</p>`:rule==='once'?`<label for="personaldate">点检日期</label><input id="personaldate" type="date" min="2026-01-01" max="2035-12-31" value="${esc(p?.once_date||me.today)}" required>`:['quarterly','semiannual','annual','interval_weeks','interval_months'].includes(rule)?`<label for="personalanchor">首次点检日期</label><input id="personalanchor" type="date" min="2026-01-01" max="2035-12-31" value="${esc(p?.anchor||me.today)}" required>${['interval_weeks','interval_months'].includes(rule)?`<label for="personalinterval">每隔几个${rule==='interval_weeks'?'星期':'月'}</label><input id="personalinterval" type="number" min="1" max="${rule==='interval_weeks'?52:120}" value="${esc(p?.interval||1)}" required>`:''}<p class="small muted">按自然日期安排，不因休息日顺延。按月计算时，如当月没有首次日期的日数，则安排在当月最后一天；下月恢复原日数。</p>`:''};
 $('#personalrule').onchange=renderPeriod;renderPeriod();
 form.onsubmit=async event=>{
  event.preventDefault();if(!current()||$('#personalsave').disabled)return;
  const rule=$('#personalrule').value,body={name:$('#personalname').value.trim(),area:$('#personalarea').value.trim(),rule,deadline:$('#personaltime').value,photo_required:$('#personalphoto').value==='required'};
  if(p){body.id=p.id;body.version=p.version}
  const parse=(value,min,max)=>{const pieces=value.split(/[,，\s]+/).filter(Boolean);if(!pieces.length||pieces.some(x=>!/^\d+$/.test(x)||+x<min||+x>max))throw Error('请选择正确的周期日期');return [...new Set(pieces.map(Number))]};
  try{const photo=$('#personalphoto').value;if(!['required','optional'].includes(photo))throw Error('请选择是否必须拍照');if(!body.name)throw Error('请填写项目名称');if(!/^\d{2}:\d{2}$/.test(body.deadline))throw Error('请选择完成时间');if(rule==='weekly')body.weekdays=parse($('#personalweek').value,1,7).map(n=>n-1);if(rule==='monthly')body.days=parse($('#personalmonth').value,1,31);if(rule==='once'){body.once_date=$('#personaldate').value;if(!validPersonalDate(body.once_date))throw Error('点检日期需在 2026 年至 2035 年内')}if(['quarterly','semiannual','annual','interval_weeks','interval_months'].includes(rule)){body.anchor=$('#personalanchor').value;if(!validPersonalDate(body.anchor))throw Error('首次点检日期需在 2026 年至 2035 年内');if(['interval_weeks','interval_months'].includes(rule)){body.interval=Number($('#personalinterval').value);if(!Number.isInteger(body.interval)||body.interval<1||body.interval>(rule==='interval_weeks'?52:120))throw Error('请输入有效的周期间隔')}}
   const selected=JSON.stringify(body);if(confirmedValues!==selected){confirmedValues=selected;const review=$('#personalreview');review.hidden=false;review.textContent='请核对：'+body.name+' · '+personalRuleLabel(body)+' · 北京时间 '+body.deadline+' 前完成 · '+(body.photo_required?'必须拍照':'照片可选')+'。'+(p?'修改明天起生效。':'创建后按所选周期安排。');$('#personalformerror').textContent='';$('#personalsave').textContent='确认保存';return}body.client_id=draftID();
   $('#personalsave').disabled=true;const result=await sendPersonalWrite(ctx,{path:'/api/personal-inspections/save',data:body});if(current()){closeDialog();toast(p?'已保存，明天起生效':'个人点检已创建');await load(true)}
  }catch(e){if(!e.obsolete&&current())$('#personalformerror').textContent=e.message+(getPersonalPending(ctx)?'；请返回管理页面重试上次保存。':'')}
  finally{if(current())$('#personalsave').disabled=false}
 };
}
function confirmPersonalStop(ctx,p){
 if(!p||me?.user_key!==ctx.user||authVersion!==ctx.authVersion)return;
 showDialog(`<h2>停用个人点检</h2><p>确定停用“${esc(p.name)}”？从明天起不再安排，今日任务、记录和照片会保留。</p><div class="row"><button type="button" data-close>取消</button><button type="button" id="personalstopconfirm" class="primary">确认停用</button></div><p id="personalstoperror" role="status"></p>`);
 const serial=dialogSerial,current=()=>serial===dialogSerial&&$('#dialog')?.open&&me?.user_key===ctx.user&&authVersion===ctx.authVersion,button=$('#personalstopconfirm');
 button.onclick=async()=>{if(!current()||button.disabled)return;button.disabled=true;try{await sendPersonalWrite(ctx,{path:'/api/personal-inspections/stop',data:{client_id:draftID(),id:p.id,version:p.version}});if(current()){closeDialog();toast('已停用，明天起生效');await load(true)}}catch(e){if(!e.obsolete&&current())$('#personalstoperror').textContent=e.message+(getPersonalPending(ctx)?'；请返回管理页面重试上次保存。':'')}finally{if(current())button.disabled=false}};
}
async function openPersonalSupervisor(){
 if(!me||!canManageVisit(me.user_key))return;const ctx={user:me.user_key,authVersion};
 showDialog('<h2>全员个人点检</h2><p class="small">仅查看各人项目和已提交记录，不计入班组点检统计。</p><p id="personalsupervisorstatus" role="status">正在读取…</p><div id="personalsupervisorlist"></div><button type="button" data-close>关闭</button>',true);
 const serial=dialogSerial,current=()=>serial===dialogSerial&&$('#dialog')?.open&&me?.user_key===ctx.user&&authVersion===ctx.authVersion;
 try{const result=await api('/api/personal-inspections/supervisor',undefined,ctx);if(!current())return;const panel=$('#personalsupervisorlist');$('#personalsupervisorstatus').textContent='';panel.innerHTML=(result.projects||[]).map(p=>`<article class="task"><h3>${esc(p.name)}</h3><p>${esc(p.owner_name||p.owner||'')} · ${esc(personalRuleLabel(p))} · ${esc(p.deadline)} · ${esc(personalEffectiveLabel(p,me.today))}</p><p>${esc(p.area||'')}</p><button type="button" data-supervisor-history="${esc(p.id)}">查看完成记录和照片</button></article>`).join('')||'<p>暂无个人点检项目。</p>';panel.querySelectorAll('[data-supervisor-history]').forEach(b=>b.onclick=()=>showPersonalHistory(ctx,b.dataset.supervisorHistory,true))}catch(e){if(current())$('#personalsupervisorstatus').textContent=e.message||'读取失败，请关闭后重试。'}
}
async function showPersonalHistory(ctx,id,supervisor){
 if(me?.user_key!==ctx.user||authVersion!==ctx.authVersion)return;
 showDialog('<h2>个人点检记录</h2><p id="personalhistorystatus" role="status">正在读取…</p><div id="personalhistorylist"></div><button type="button" data-close>关闭</button>',true);
 const serial=dialogSerial,current=()=>serial===dialogSerial&&$('#dialog')?.open&&me?.user_key===ctx.user&&authVersion===ctx.authVersion;
 try{const result=await api('/api/personal-inspections/history?id='+encodeURIComponent(id),undefined,ctx);if(!current())return;$('#personalhistorystatus').textContent=(result.project?.name||'个人点检')+' · 已提交记录';const panel=$('#personalhistorylist');panel.innerHTML=(result.instances||[]).map(r=>`<article class="task"><h3>${esc(r.day)} · ${r.completed_at?'已完成':'未完成'}</h3><p>截止 ${esc(stamp(r.due))}</p>${(r.submissions||[]).map(s=>`<p>${esc(s.user)} · ${esc(stamp(s.at))}${s.late?' · 超时完成':''}<br>${esc(s.note||'')}</p>`).join('')}<div class="photos">${(r.photos||[]).map(p=>`<img src="${esc(appURL('/api/photo?id='+encodeURIComponent(p.id)+'&thumbnail=1'))}" alt="${esc(p.category||'点检照片')}" data-personal-photo="${esc(p.id)}">`).join('')}</div></article>`).join('')||'<p>暂无记录。</p>';panel.querySelectorAll('[data-personal-photo]').forEach(img=>img.onclick=()=>showPhoto(img.dataset.personalPhoto))}catch(e){if(current())$('#personalhistorystatus').textContent=e.message||'读取失败，请关闭后重试。'}
}

let visitSending=false;
function visitStorageKey(user){return appStorageKey('visit-create:'+user)}
function openVisitCreate(){
 if(!me||!canManageVisit(me.user_key))return;
 const ctx={user:me.user_key,authVersion},key=visitStorageKey(me.user_key);
 let pending=null;
 try{const value=JSON.parse(localStorage.getItem(key)||'null');if(value&&typeof value.due==='string'&&typeof value.client_id==='string')pending=value}catch{}
 const pendingText=pending?`<p class="banner">上次发起结果尚未确认。请先重试原请求（完成时间 ${esc(pending.due.replace('T',' '))}），避免重复发起。</p>`:'';
 showDialog(`<form id="visitform"><h2>发起参观点检</h2><p>执行人：${DEMO_MODE?'演示操作员、演示人员管理员':'毕小龙、曾建森'}；任意一人完成。请设置北京时间的最晚完成时间。</p>${pendingText}<label for="visitdue">完成日期和时间（北京时间）</label><input id="visitdue" type="datetime-local" required ${pending?'readonly':''} value="${esc(pending?.due||'')}"><p id="visitfeedback" role="status" class="small"></p><div class="row"><button type="button" data-close>取消</button><button type="submit" id="visitsubmit" class="primary">${pending?'重试原请求':'发起点检'}</button></div></form>`);
 const form=$('#visitform');form.onsubmit=async event=>{
  event.preventDefault();if(visitSending)return;try{assertSession(ctx)}catch{return}
  const due=$('#visitdue').value;if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(due)){$('#visitfeedback').textContent='请选择完整的日期和时间。';return}
  const payload=pending||{due,client_id:draftID()};
  try{localStorage.setItem(key,JSON.stringify(payload));if(localStorage.getItem(key)!==JSON.stringify(payload))throw Error()}catch{$('#visitfeedback').textContent='无法保存请求，请检查浏览器存储后重试。';return}
  pending=payload;$('#visitdue').readOnly=true;visitSending=true;const btn=$('#visitsubmit');btn.disabled=true;btn.textContent='正在发起…';
  try{const result=await api('/api/visit-inspection/create',payload,ctx);assertSession(ctx);if(!result?.ok||!result.instance)throw Error('未收到发起结果，请重试原请求');localStorage.removeItem(key);if($('#visitform')===form)closeDialog();toast(result.cancelled?'原参观点检已撤回':'参观点检已发起');await load()}
  catch(error){if(error.obsolete)return;if([400,403,404,409,422].includes(error.status)){try{localStorage.removeItem(key)}catch{}pending=null;if($('#visitform')===form)$('#visitdue').readOnly=false}if($('#visitform')===form)$('#visitfeedback').textContent=error.message||'结果尚未确认，请重试原请求。'}
  finally{visitSending=false;if($('#visitform')===form){btn.disabled=false;btn.textContent=pending?'重试原请求':'发起点检'}}
 };
}
function taskIcon(r){const body=r.rule==='rotation_clean'?'<path d="m5 15 9-9 4 4-9 9H5v-4Z"/><path d="m14 6 2-2 4 4-2 2M5 19h14"/>':r.rule==='rotation_handover'?'<path d="M4 8h15m-4-4 4 4-4 4M20 16H5m4-4-4 4 4 4"/>':r.name.includes('拍照')?'<path d="M4 7h4l2-3h4l2 3h4v13H4V7Z"/><circle cx="12" cy="13" r="3"/>':'<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V2h6v2M8 12l2 2 5-5M8 17h8"/>';return `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`}
function taskDeadlineLabel(due){
 const date=due.slice(0,10);
 return date===day?hm(due):date.slice(5)+' '+hm(due);
}
function taskTimeGroups(visible){
 const prioritize=page==='tasks'&&day===me.today&&filter==='all'&&visible.some(r=>r.completed_at)&&visible.some(r=>!r.completed_at);
 const ordered=visible.sort((a,b)=>{
  if(prioritize&&Boolean(a.completed_at)!==Boolean(b.completed_at))return a.completed_at?1:-1;
  return a.due.localeCompare(b.due);
 });
 const groups=[];
 for(const row of ordered){
  const section=prioritize?(row.completed_at?'已完成':'未完成'):'';
  const minute=row.due.slice(0,16);
  let group=groups[groups.length-1];
  if(!group||group.minute!==minute||group.section!==section){
   group={minute,section,tasks:[]};
   groups.push(group);
  }
  group.tasks.push(row);
 }
 return groups;
}
function renderTaskTile(r){
 return `<button type="button" class="tasktile ${r.completed_at?'task-state-done':r.status==='已超时'?'task-state-late':'task-state-pending'}" data-detail="${esc(r.instance_id)}" aria-label="${esc(r.name)}，${esc(r.status)}，截止${esc(taskDeadlineLabel(r.due))}，进入项目详情"><span class="tilehead"><span class="taskicon">${taskIcon(r)}</span>${statusBadge({...r,status:esc(r.status)})}</span><span class="tilename" title="${esc(r.name)}">${esc(r.name)}</span><span class="tilemeta"><span class="tilepeople">${page==='overview'?esc(r.workers.length>2?r.workers.slice(0,2).join('、')+' 等'+r.workers.length+'人':r.workers.join('、')):esc(r.area)}</span></span>${r.continuous&&r.completed_at&&r.can_submit?'<span class="tilehint notice">可继续现场补拍</span>':''}</button>`;
}
function renderTaskList(){
 const query=search.trim().toLowerCase();
 const show=rows.filter(r=>(page!=='overview'||!r.completed_at)&&(filter==='all'||filter==='pending'&&!r.completed_at||filter==='late'&&!r.completed_at&&r.status==='已超时'||filter==='done'&&r.completed_at)&&(!query||`${r.name} ${r.area} ${r.workers.join(' ')}`.toLowerCase().includes(query)));
 const s=summary(),list=$('#tasklist');list.classList.add('compact');
 if(show.length){
  list.innerHTML=taskTimeGroups(show).map(group=>{
   const deadline=taskDeadlineLabel(group.minute);
   const label=group.section?group.section+' · '+deadline:deadline;
   return `<div class="task-group"><span class="deadline-time">${esc(label)} 前</span><span class="deadline-count">${group.tasks.length}项</span></div>`+group.tasks.map(renderTaskTile).join('');
  }).join('');
 }else{
  let message,actions='<button type="button" id="emptyrefresh">刷新进度</button>';
  if(!rows.length)message=page==='tasks'?'当天没有分配给你的点检任务。':'当天没有应检任务。';
  else if(query){message=`没有找到“${esc(search.trim())}”对应的任务。`;actions='<button type="button" id="cleartaskfilters" class="primary">清除搜索和筛选</button>'+actions}
  else if(s.pending===0&&(page==='overview'||filter==='pending'||filter==='late')){message=`${page==='overview'?'当天全员':'你的'} ${s.complete} 项点检已全部完成，照片和提交记录已保存。`;actions='<button type="button" id="viewcompletedrecords" class="primary">查看已完成记录</button>'+actions}
  else{message=filter==='late'?'没有超时未完成的任务。':filter==='done'?'当天还没有已完成的项目。':'当前筛选下没有任务。';actions='<button type="button" id="cleartaskfilters" class="primary">查看全部'+(page==='overview'?'未完成任务':'项目')+'</button>'+actions}
  list.innerHTML=`<div class="empty"><p>${message}</p><div class="task-empty-actions">${actions}</div></div>`;
 }
 bindDetails();
 const records=$('#viewcompletedrecords');if(records)records.onclick=viewCompletedRecords;
 const clear=$('#cleartaskfilters');if(clear)clear.onclick=()=>{filter=page==='overview'?'pending':'all';search='';$('#filter').value=filter;$('#search').value='';renderTaskList()};
 const refresh=$('#emptyrefresh');if(refresh)refresh.onclick=()=>load().catch(e=>toast(e.message));
 $$('[data-task-filter]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.taskFilter===filter&&(page!=='overview'||b.dataset.taskFilter!=='all'))));
 const completed=$('#completedcard');if(completed)completed.setAttribute('aria-pressed',String(filter==='done'));
}

function bindDetails(){$$('[data-detail]').forEach(b=>b.onclick=()=>detail(b.dataset.detail));$$('[data-photo]').forEach(img=>img.onclick=()=>showPhoto(img.dataset.photo))}
function showPhoto(id){const url=esc(appURL('/api/photo?id='+encodeURIComponent(id)));showDialog(`<h2>现场照片 · 日期水印</h2><img class="fullphoto" src="${url}" alt="带日期水印的点检照片"><div class="row"><a href="${url}" download="${esc(downloadName('点检照片-'+day+'.jpg'))}"><button>下载照片</button></a><button data-close>关闭</button></div>`,true)}
function readNoAdditionRequestId(key){
 try{const id=localStorage.getItem(key);return id&&/^[A-Za-z0-9_-]{8,100}$/.test(id)?id:null}catch{return null}
}
const noAdditionRequestKey=(user,id)=>appStorageKey('team-inspection-chemical-no-addition:'+JSON.stringify([user,id]));
function clearNoAdditionRequest(key,id){
 try{if(readNoAdditionRequestId(key)===id)localStorage.removeItem(key)}catch{}
}
function pendingNoAdditionReceipts(user){
 const prefix=appStorageKey('team-inspection-chemical-no-addition:'), pending=[];
 try{
  for(let i=0;i<localStorage.length;i++){
   const key=localStorage.key(i);
   if(!key?.startsWith(prefix))continue;
   let identity;try{identity=JSON.parse(key.slice(prefix.length))}catch{continue}
   if(!Array.isArray(identity)||identity.length!==2||identity[0]!==user)continue;
   const id=identity[1],clientId=readNoAdditionRequestId(key);
   if(typeof id==='string'&&id.startsWith('t44:')&&id.length<=256&&clientId)pending.push({id,key,clientId});
  }
 }catch{}
 return pending;
}

function sameBackgroundSnapshot(draft,snapshot){
 return !!draft.background_submission&&!!snapshot.background_submission&&draft.submission_id===snapshot.submission_id
  &&JSON.stringify(draft.submission_photos)===JSON.stringify(snapshot.submission_photos)&&draft.submission_note===snapshot.submission_note
  &&draft.submission_photo_version===snapshot.submission_photo_version&&draft.submission_note_version===snapshot.submission_note_version;
}
function finalBackgroundConflict(draft){
 return !!draft?.submission_photos?.length&&['draft_conflict','draft_photo_conflict'].includes(draft.background_submission?.final_conflict);
}
function settlePhotoDraft(ctx,id,snapshot,receipt,releaseId){
 return DraftStore.mutate(ctx.user,id,draft=>{
  assertSession(ctx);
  if(draft.submission_id!==snapshot.submission_id)return;
  if(receipt?.ok===true&&snapshot.background_submission){
   if(!sameBackgroundSnapshot(draft,snapshot)||releaseId&&draft.background_submission.release_id!==releaseId)return;
   draft.background_receipt={requestId:snapshot.submission_id,state:receipt.revoked?'revoked':'completed',name:snapshot.task_name||'点检项目'};
  }
  draft.photos=draft.photos.filter(photo=>!snapshot.submission_photos.includes(photo.id));
  if(draft.note===snapshot.submission_note){draft.note='';draft.note_dirty=false}
  else draft.note_dirty=!!String(draft.note||'').trim();
  draft.note_base='';delete draft.note_version;
  delete draft.submission_photos;delete draft.submission_note;delete draft.submission_note_version;
  delete draft.submission_photo_version;delete draft.submission_id;delete draft.background_submission;
 });
}

function confirmSubmissionReceipt(ctx,request,settle){
 if(me?.user_key!==ctx.user||authVersion!==ctx.authVersion)return;
 const label=request.mode==='no_addition'?'无添加':'照片';
 showDialog(`<h2>确认上次${label}提交</h2><p>查询上次提交结果。已提交或已撤销的记录会返回确认结果，本机尚未提交的草稿仍可保留。</p><div class="row"><button type="button" data-close>取消</button><button type="button" id="confirmsubmissionreceipt" class="primary">确认上次提交</button></div>`);
 const button=$('#confirmsubmissionreceipt'), serial=dialogSerial;
 const current=()=>serial===dialogSerial&&$('#dialog').open&&me?.user_key===ctx.user&&authVersion===ctx.authVersion;
 button.onclick=async()=>{
  if(button.disabled||!current())return;
  button.disabled=true;
  try{
   const receipt=await api('/api/submit',{...request,confirm_only:true},ctx);
   assertSession(ctx);
   if(receipt?.ok!==true||receipt.already_submitted!==true)throw Error('尚未确认上次提交，本机内容仍保留');
   await settle(receipt);assertSession(ctx);refreshBackgroundStatus().catch(()=>{});
   if(current()){closeDialog();toast(receipt.revoked?'原提交已撤销，本机未提交的草稿仍保留':'已确认上次提交，本机未提交的草稿仍保留')}
   await load(true);
  }catch(error){
   if(!error.obsolete&&current())toast(error.code==='submission_not_found'?'尚未查到上次提交，本机内容仍保留':error.message);
  }finally{button.disabled=false}
 };
}

async function confirmPhotoReceipt(ctx,id){
 const serial=dialogSerial, snapshot=await DraftStore.get(ctx.user,id);
 assertSession(ctx);
 if(serial!==dialogSerial)return;
 if(finalBackgroundConflict(snapshot))return confirmBackgroundConflict(ctx,id,snapshot);
 if(snapshot.background_submission&&!snapshot.submission_photos?.length)return toast('这批照片尚未提交到云端，当前无法继续这项任务，本机原照片和备注仍保留。');
 if(!Array.isArray(snapshot.submission_photos)||!snapshot.submission_photos.length||typeof snapshot.submission_id!=='string'||!/^[A-Za-z0-9_-]{8,100}$/.test(snapshot.submission_id))return toast('这份草稿没有可核对的提交标识，原内容仍保留');
 confirmSubmissionReceipt(ctx,{instance:id,client_id:snapshot.submission_id},receipt=>settlePhotoDraft(ctx,id,snapshot,receipt));
}
function confirmBackgroundConflict(ctx,id,snapshot){
 if(me?.user_key!==ctx.user||authVersion!==ctx.authVersion||!finalBackgroundConflict(snapshot))return;
 showDialog('<h2>核对后台提交冲突</h2><p>云端 上的草稿已变化。系统会先核对原提交编号。如果已落账，会显示原提交结果；如果尚未落账，会请 云端 作废旧编号，再解除本机锁定。照片和备注会保留，供你重新核对。</p><div class="row"><button type="button" data-close>返回</button><button type="button" id="confirmbackgroundrelease" class="primary">核对并解除锁定</button></div><p id="backgroundreleasestatus" role="status"></p>');
 const serial=dialogSerial,button=$('#confirmbackgroundrelease'),key=draftSyncKey({user:ctx.user,id});
 const current=()=>serial===dialogSerial&&$('#dialog').open&&me?.user_key===ctx.user&&authVersion===ctx.authVersion;
 button.onclick=async()=>{
  if(!current()||button.disabled||backgroundSubmissions.get(key)?.busy)return;
  button.disabled=true;
  const releaseId=draftID(),request={instance:id,client_id:snapshot.submission_id};
  try{
   const locked=await DraftStore.mutate(ctx.user,id,draft=>{
    assertSession(ctx);
    if(sameBackgroundSnapshot(draft,snapshot)&&finalBackgroundConflict(draft))draft.background_submission.release_id=releaseId;
   });
   assertSession(ctx);
   if(locked.background_submission?.release_id!==releaseId)throw Error('这份冻结提交已变化，请重新打开草稿核对。');
   let receipt,cancelled=false;
   try{
    receipt=await api('/api/submit',{...request,confirm_only:true},ctx);
    if(receipt?.ok!==true||receipt.already_submitted!==true||'cancelled' in receipt||typeof receipt.revoked!=='boolean'
     ||'client_id' in receipt&&receipt.client_id!==request.client_id)throw Error('尚未确认原提交结果。');
   }catch(error){
    if(error.status!==404||error.code!=='submission_not_found')throw error;
    assertSession(ctx);
    const latest=await DraftStore.get(ctx.user,id);assertSession(ctx);
    if(!sameBackgroundSnapshot(latest,snapshot)||latest.background_submission.release_id!==releaseId)throw Error('这份冻结提交已变化，请重新打开草稿核对。');
    receipt=await api('/api/submit',{...request,cancel_only:true},ctx);
    if(receipt?.ok!==true||receipt.client_id!==request.client_id)throw Error('尚未确认 云端 作废了原提交编号。');
    cancelled=receipt.cancelled===true&&!('already_submitted' in receipt)&&!('revoked' in receipt);
    if(!cancelled&&(receipt.already_submitted!==true||'cancelled' in receipt||typeof receipt.revoked!=='boolean'))throw Error('尚未确认原提交结果。');
   }
   assertSession(ctx);
   if(cancelled){
    const draft=await DraftStore.mutate(ctx.user,id,draft=>{
     assertSession(ctx);
     if(!sameBackgroundSnapshot(draft,snapshot)||draft.background_submission.release_id!==releaseId)return;
     // Preserve both draft content and any changes from a newer local request.
     if(draft.note!==snapshot.submission_note)throw Error('本机备注已变化，原内容仍保留，请重新核对。');
     draft.note_dirty=true;
     delete draft.background_submission;delete draft.submission_id;delete draft.submission_photos;delete draft.submission_note;
     delete draft.submission_note_version;delete draft.submission_photo_version;
    });
    assertSession(ctx);
    if(draft.submission_photos)throw Error('这份冻结提交已变化，请重新打开草稿核对。');
   }else{
    const draft=await settlePhotoDraft(ctx,id,snapshot,receipt,releaseId);assertSession(ctx);
    if(draft.background_receipt?.requestId!==request.client_id||draft.submission_photos)throw Error('这份冻结提交已变化，请重新打开草稿核对。');
   }
   if(backgroundSubmissions.get(key)?.requestId===request.client_id)backgroundSubmissions.delete(key);
   await refreshBackgroundStatus().catch(()=>{});assertSession(ctx);
   if(!current())return;
   closeDialog();
   const task=rows.find(row=>row.instance_id===id);
   if(cancelled&&task?.can_submit&&(task.can_submit)){
    const reopening=openCamera(id);
    toast('原提交编号已作废。照片和备注仍保留，请核对后重新提交。');
    await reopening;
   }else{
    toast(cancelled?'原提交编号已作废，照片和备注仍保留。':receipt.revoked?'原提交已撤销，本机未提交的草稿仍保留':'已确认原提交，任务已完成。');
    load(true).catch(()=>{});
   }
  }catch(error){if(!error.obsolete&&current())$('#backgroundreleasestatus').textContent=`暂未解除锁定。${error.message}本机原内容仍保留。`}
  finally{button.disabled=false}
 };
}

function confirmNoAddition(task,ctx,key){
 if(me?.user_key!==ctx.user||authVersion!==ctx.authVersion)return;
 const id=task.instance_id, pending=readNoAdditionRequestId(key);
 showDialog(`<form id="noadditionform"><h2>${pending?'确认上次无添加提交':'登记无添加'}</h2><p>${esc(task.name)}</p>
  <p class="small">${pending?'上次提交结果尚未确认。重试会核对同一条记录。':'确认所选点检日期确实没有添加化学品。系统会记录提交人和时间，并将本项标为完成。'}</p>
  <p class="small muted">照片和备注草稿仍保留。完成后可继续拍照补充。</p>
  <div class="row stack"><button type="button" data-close>取消</button><button type="submit" id="confirmnoaddition" class="primary">${pending?'重试确认无添加':'确认提交无添加'}</button></div></form>`);
 const serial=dialogSerial, button=$('#confirmnoaddition');
 const current=()=>serial===dialogSerial&&$('#dialog').open&&me?.user_key===ctx.user&&authVersion===ctx.authVersion;
 $('#noadditionform').onsubmit=async event=>{
  event.preventDefault();
  if(!current()||button.disabled)return;
  button.disabled=true;
  let clientId, posted=false;
  try{
   const draft=await DraftStore.get(ctx.user,id);
   assertSession(ctx);
   if(!current())return;
   if(draft.submission_photos)throw Error('请先确认上次照片提交的结果，再登记无添加');
   clientId=readNoAdditionRequestId(key);
   if(!clientId){
    clientId=draftID();
    try{localStorage.setItem(key,clientId)}catch{throw Error('浏览器无法保存重试状态，请启用本地存储后再提交')}
   }
   posted=true;
   button.textContent='正在提交…';
   const result=await api('/api/submit',{instance:id,photos:[],client_id:clientId,mode:'no_addition'},ctx);
   assertSession(ctx);
   if(result.ok!==true||result.mode!=='no_addition'||typeof result.submission_id!=='string'||!result.submission_id)throw Error('未收到有效提交结果');
   clearNoAdditionRequest(key,clientId);
   if(current()){
    closeDialog();
    toast(result.revoked===true?'上次无添加提交已撤销，照片草稿仍保留':'已登记无添加，照片草稿仍保留');
    await load();
   }
  }catch(error){
   if(error.obsolete)return;
   if(posted&&error.status===400)clearNoAdditionRequest(key,clientId);
   if(current())toast(posted&&error.status!==400?'提交结果尚未确认，请点“重试确认无添加”。':error.message);
  }finally{
   if(current()){
    button.disabled=false;
    button.textContent=readNoAdditionRequestId(key)?'重试确认无添加':'确认提交无添加';
   }
  }
 };
}

async function detail(id){
 const r=rows.find(r=>r.instance_id===id);
 if(!r||!me)return;
 const ctx={user:me.user_key,authVersion}, serial=++dialogSerial;
 let draft=null,localDraftKnown=true;
 try{draft=await DraftStore.get(ctx.user,id)}catch{localDraftKnown=false}
 if(serial!==dialogSerial||me?.user_key!==ctx.user||authVersion!==ctx.authVersion||!rows.includes(r))return;
 const pending=!!draft?.submission_photos;
 const chemical=r.task_id==='t44'&&r.continuous===true;
 const noAdditionKey=noAdditionRequestKey(ctx.user,id);
 const retryNoAddition=chemical&&(r.worker_ids?.includes(ctx.user)||r.delegated===true)&&!!readNoAdditionRequestId(noAdditionKey);
 const canNoAddition=chemical&&!!draft&&!pending&&(retryNoAddition||r.can_submit&&r.completed_at==null);
 const personalKey=personalNoPhotoKey(ctx.user,id), personalRetry=!!readPersonalNoPhoto(personalKey);
 const canPersonalNoPhoto=r.personal===true&&r.photo_required===false&&(r.can_submit||personalRetry);
 const cameraAction=r.can_submit||pending;
 const canCancelVisit=r.rule==='visit_once'&&!r.completed_at&&canManageVisit(ctx.user);
 showDialog(`<div class="row"><h2>${esc(r.name)}</h2>${statusBadge(r)}</div><p class="muted small">${esc(r.day)} · ${esc(r.area)} · 截止 ${r.rule==='visit_once'?esc(r.due.slice(0,16).replace('T',' ')):hm(r.due)}</p>
  <section class="project-info"><div class="small">${esc(ruleText(r))}${r.source_day!==r.day?' · 原计划 '+esc(r.source_day):''}</div><p class="small">授权人员：${esc(r.workers.join('、'))}<br>任意一名授权人员提交即可完成。</p>
  <p class="small muted">${chemical?'有添加时请现场拍照。当天没有添加时，可在任务完成前登记无添加。':r.rule==='visit_once'?'请按照片类别逐项拍摄，每项至少一张。':r.rule==='rotation_clean'?'需要分别拍摄打扫记录和门口6S责任卡。':r.rule==='rotation_handover'?'交接时现场拍照确认。':'请现场拍照，支持多张照片，自动加上日期水印。'}${r.continuous?' 每天至少提交一次，提交后仍可继续补拍。':''}</p>
  ${cameraAction||canNoAddition||canPersonalNoPhoto||r.can_invite||canCancelVisit?`<div class="row project-actions">
   ${cameraAction?`<button class="primary" id="projectcamera">${pending?'确认上次提交':r.completed_at?'继续现场补拍':'打开相机拍照上传'}</button>`:''}
   ${canPersonalNoPhoto?`<button type="button" id="personalnophoto">${personalRetry?'重试确认完成':'不拍照直接完成'}</button>`:''}${canNoAddition?`<button type="button" id="projectnoaddition">${retryNoAddition?'重试确认无添加':'登记无添加'}</button>`:''}${canCancelVisit?'<button type="button" id="projectcancelvisit">撤回参观点检</button>':''}${r.can_invite&&inspectionInvitesUI?'<button type="button" id="projectinvite">邀请其他人员</button>':''}
   </div>`:`<p class="small muted">${r.completed_at?'本项已完成。':r.day!==me.today?'只能拍摄并提交当天的任务。':'你可查看该项目进度；拍照提交由授权操作人员完成。'}</p>`}</section>
  ${r.rule==='visit_once'?'<section class="stack"><h3>参观点检内容</h3><p class="small muted">逐项点击拍照；每项至少一张，最后统一提交。本机和 云端 可能显示同一张草稿照片。</p><div id="visitcategorylist" role="region" aria-label="参观点检各项照片"></div></section>':''}
  <h3 class="stack">提交记录</h3>${r.submissions.length?r.submissions.map(s=>`<div class="detail-event"><b>${esc(s.user)}</b> · ${stamp(s.at)} ${s.late?'<span class="badge amber">超时提交</span>':''}<br>${esc(s.note||'无备注')}${s.can_revoke?` <button type="button" data-revoke="${esc(s.id)}">撤销完成</button>`:''}</div>`).join(''):'<p class="muted">尚未提交</p>'}
  ${(r.revoked_submissions||[]).map(s=>`<div class="detail-event"><b>${esc(s.user)}</b> · ${stamp(s.at)} · 已撤销<br>${esc(s.note||'无备注')}<div class="photos">${(s.photos||[]).map(p=>`<img src="${esc(appURL('/api/photo?id='+encodeURIComponent(p.id)+'&thumbnail=1'))}" loading="lazy" decoding="async" alt="${esc(p.category)}（已撤销）" data-photo="${esc(p.id)}">`).join('')}</div></div>`).join('')}
  <div class="photos">${r.photos.map(p=>`<img src="${esc(appURL('/api/photo?id='+encodeURIComponent(p.id)+'&thumbnail=1'))}" loading="lazy" decoding="async" alt="${esc(p.category)}" data-photo="${esc(p.id)}">`).join('')}</div>
  <h3 class="stack">延时记录</h3>${r.extensions.length?r.extensions.map(e=>`<div class="detail-event">${esc(e.user)} · ${stamp(e.requested_at)}<br>理由：${esc(e.reason)}<br>${hm(e.old_due)} → ${hm(e.new_due)} · ${e.state==='approved'?'已生效':e.state==='pending'?'审批已停用':e.state==='cancelled'?'任务已完成，申请结束':'已拒绝'}${e.decided_by?' · '+esc(e.decided_by):''}</div>`).join(''):'<p class="muted small">无延时申请</p>'}<button data-close class="stack">返回项目列表</button>`,true);
 if(r.rule==='visit_once'){
  const list=$('#visitcategorylist'), shownSerial=dialogSerial, own=!!(r.worker_ids?.includes(ctx.user)||r.delegated);
  const state={local:localDraftKnown?(draft?.photos||[]):null,remote:null,remoteStatus:own?'loading':'not-owned'};
  const current=()=>shownSerial===dialogSerial&&$('#dialog')?.open&&me?.user_key===ctx.user&&authVersion===ctx.authVersion&&$('#visitcategorylist')===list;
  const draw=()=>{if(!current())return;list.innerHTML=requiredPhotoCategories(r).map((category,index)=>{
   const local=state.local===null?'本机状态不可确认':'本机草稿 '+state.local.filter(p=>p.category===category).length+' 张';
   const remote=state.remoteStatus==='loading'?'云端 草稿读取中':state.remoteStatus==='failed'?'云端 草稿不可确认':state.remoteStatus==='not-owned'?'':'云端 草稿 '+(state.remote||[]).filter(p=>p.category===category).length+' 张';
   const submitted=(r.photos||[]).filter(p=>p.category===category).length;
   const stateText=[own?local:'',remote,submitted?'已提交 '+submitted+' 张':''].filter(Boolean).join(' · ');
   return `<div class="task"><b>${index+1}. ${esc(category)}</b><p class="small muted">${esc(stateText||'尚无提交照片')}</p>${r.can_submit&&!pending?`<button type="button" data-visit-category="${esc(category)}">拍摄此项</button>`:''}</div>`;
  }).join('')||'<p>暂时无法读取点检内容，请刷新后重试。</p>';
  list.querySelectorAll('[data-visit-category]').forEach(button=>button.onclick=()=>{if(current()&&r.can_submit&&!pending)openCamera(id,false,button.dataset.visitCategory)});
  };
  draw();
  if(own)api('/api/draft?instance='+encodeURIComponent(id),undefined,ctx).then(remote=>{if(!current())return;state.remote=Array.isArray(remote?.photos)?remote.photos:[];state.remoteStatus=Array.isArray(remote?.photos)?'ready':'failed';draw()}).catch(error=>{if(!error.obsolete&&current()){state.remoteStatus='failed';draw()}});
 }
 if(cameraAction)$('#projectcamera').onclick=()=>openCamera(id,pending||!r.can_submit);
 if(canNoAddition)$('#projectnoaddition').onclick=()=>confirmNoAddition(r,ctx,noAdditionKey);
 if(canPersonalNoPhoto)$('#personalnophoto').onclick=()=>confirmPersonalNoPhoto(r,ctx,personalKey);
 if(canCancelVisit)$('#projectcancelvisit').onclick=()=>confirmVisitCancellation(ctx,id);
 if($('#projectinvite'))$('#projectinvite').onclick=()=>inspectionInvitesUI.invite(id,r.name);
 $$('#dialog [data-revoke]').forEach(button=>button.onclick=()=>confirmSubmissionRevocation(ctx,id,button.dataset.revoke));
 $$('#dialog [data-photo]').forEach(img=>img.onclick=()=>showPhoto(img.dataset.photo));
}

function confirmVisitCancellation(ctx,id){
 if(me?.user_key!==ctx.user||authVersion!==ctx.authVersion)return;
 showDialog('<h2>撤回参观点检</h2><p>撤回后，执行人不能继续拍照或提交此任务。已保存的照片和草稿会保留。</p><p>确定要撤回这项参观点检吗？</p><div class="row"><button type="button" data-close>暂不撤回</button><button type="button" class="primary" id="visitcancelconfirm">确认撤回</button></div><p id="visitcancelerror" role="status" class="small"></p>');
 const button=$('#visitcancelconfirm'),serial=dialogSerial;
 const current=()=>serial===dialogSerial&&$('#dialog').open&&me?.user_key===ctx.user&&authVersion===ctx.authVersion;
 button.onclick=async()=>{
  if(button.disabled||!current())return;button.disabled=true;button.textContent='正在撤回…';
  try{
   const result=await api('/api/visit-inspection/cancel',{instance:id},ctx);assertSession(ctx);
   if(result?.ok!==true||result.instance!==id)throw Error('撤回结果尚未确认，请重试同一任务');
   if(current()){closeDialog();toast(result.already_cancelled?'该参观点检已撤回':'参观点检已撤回，照片和草稿保留')}
   await load(true);
  }catch(error){if(!error.obsolete&&current())$('#visitcancelerror').textContent=(error.message||'暂时无法确认结果')+'，可重试或刷新查看。'}
  finally{if(current()){button.disabled=false;button.textContent='确认撤回'}}
 };
}

function confirmSubmissionRevocation(ctx,id,sid){
 if(me?.user_key!==ctx.user||authVersion!==ctx.authVersion)return;
 showDialog('<h2>撤销完成</h2><p>确认撤销这条提交？原照片与记录会保留并标记为已撤销。</p><div class="row"><button type="button" data-close>取消</button><button type="button" class="primary" id="confirmrevoke">确认撤销</button></div>');
 const button=$('#confirmrevoke'), serial=dialogSerial;
 const current=()=>serial===dialogSerial&&$('#dialog').open&&me?.user_key===ctx.user&&authVersion===ctx.authVersion;
 button.onclick=async()=>{
  if(button.disabled||!current())return;
  button.disabled=true;
  try{
   const result=await api('/api/revoke-submission',{instance:id,submission:sid},ctx);
   assertSession(ctx);
   if(result?.ok!==true)throw Error('尚未确认撤销结果，请重试同一条记录');
   if(current()){closeDialog();toast('已撤销，记录和照片保留')}
   await load(true);
  }catch(error){if(!error.obsolete&&current())toast(error.message)}
  finally{button.disabled=false}
 };
}

let draftContext=null;
const draftSyncs=new Map();
const backgroundSubmissions=new Map();
const backgroundStatusKey='@background-submission-status';
let backgroundStatusRows=[],backgroundStatusSerial=0;
const draftSyncKey=ctx=>JSON.stringify([ctx.user,ctx.id]);
const draftID=()=>crypto.randomUUID?crypto.randomUUID():Date.now().toString(36)+'_'+Math.random().toString(36).slice(2);
const selectedPhotoIDs=photos=>[...new Set((photos||[]).filter(p=>p.id).map(p=>p.id))].sort();
const samePhotoIDs=(left,right)=>JSON.stringify([...new Set(left)].sort())===JSON.stringify([...new Set(right)].sort());
const cameraInterruptionText='相机画面已中断，请重新开启相机；已保存的照片和备注仍已保留，也可继续提交。';
function draftLocked(ctx){return ctx.pending||ctx.submitting||ctx.readOnly}
function stopCameraStreams(ctx){ctx.cameraVersion=(ctx.cameraVersion||0)+1;ctx.cameraReady=false;ctx.cameraStarting=false;ctx.cameraIssue='';ctx.nextCaptureTicket=null;ctx.releaseCameraListeners?.();ctx.releaseCameraListeners=null;ctx.activeCamera=null;for(const active of ctx.mediaStreams||[]){active.getTracks().forEach(t=>t.stop());if(stream===active)stream=null}ctx.mediaStreams?.clear()}
function cameraFrameReady(ctx){const active=ctx.activeCamera,video=$('#video'),tracks=active?.getVideoTracks?.()||[];return !!(active&&video?.srcObject===active&&tracks.length&&tracks.every(track=>track.readyState==='live'&&!track.muted&&track.enabled!==false)&&!video.paused&&!video.ended&&!video.error&&video.readyState>=2&&video.videoWidth>0&&video.videoHeight>0)}
function cameraInterrupted(ctx){if(draftContext!==ctx)return;ctx.cameraReady=false;ctx.cameraIssue=cameraInterruptionText;cameraControls(ctx)}
function renderVisitCameraOptions(ctx,photos,disabled){
 const panel=$('#visitcameraoptions'),current=$('#currentcategory'),select=$('#category');if(!panel||!current||!select)return;
 current.textContent='当前拍摄：'+select.value;
 panel.innerHTML=requiredPhotoCategories(ctx.task).map((category,index)=>{
  const items=photos.filter(p=>p.category===category),uploaded=items.filter(p=>p.id).length,waiting=items.length-uploaded;
  const status=ctx.initializing?'读取草稿中':ctx.photoConflict?'选片待核对':items.length?'云端 '+uploaded+' 张'+(waiting?' · 本机待上传 '+waiting+' 张':''):'待拍';
  return `<button type="button" data-camera-category="${esc(category)}" aria-pressed="${String(select.value===category)}" ${disabled?'disabled':''}>${index+1}. ${esc(category)} · ${esc(status)}</button>`;
 }).join('');
 panel.querySelectorAll('[data-camera-category]').forEach(button=>button.onclick=()=>{
  if(disabled||draftContext!==ctx||draftLocked(ctx)||ctx.captureBusy||ctx.photoConflict||ctx.resolvingPhotos)return;
  select.value=button.dataset.cameraCategory;cameraControls(ctx);
 });
}
function cameraControls(ctx){
 if(draftContext!==ctx)return;const locked=draftLocked(ctx)||ctx.initializing||ctx.resolvingNote||ctx.resolvingPhotos||ctx.photoConflict,d=ctx.stateDraft||{photos:captures,note:''},photos=d.photos||[],uploaded=photos.filter(p=>p.id).length;
 const background=d.background_submission,job=background?backgroundSubmissions.get(draftSyncKey(ctx)):null;
 const finalConflict=finalBackgroundConflict(d);
 if(ctx.cameraReady&&!cameraFrameReady(ctx)){ctx.cameraReady=false;ctx.cameraIssue=cameraInterruptionText}
 const missing=requiredPhotoCategories(ctx.task).filter(category=>!photos.some(p=>p.category===category));
 const requirementsUnavailable=ctx.task?.rule==='visit_once'&&!requiredPhotoCategories(ctx.task).length;
 for(const id of ['category','submitnote'])$('#'+id).disabled=!!(locked||ctx.captureBusy);
 if(ctx.task?.rule==='visit_once')renderVisitCameraOptions(ctx,photos,!!(locked||ctx.captureBusy||ctx.readOnly||ctx.pending));
 $('#retrydraft').disabled=!!(locked||ctx.busy);
 $('#shutter').textContent=ctx.captureBusy?'正在保存…':'拍照';
 $('#shutter').disabled=!!(locked||ctx.captureBusy||ctx.cameraStarting||!ctx.cameraReady);
 $('#switchcamera').disabled=!!(locked||ctx.captureBusy||ctx.cameraStarting);
 $('#restartcamera').hidden=!ctx.cameraIssue||!!locked;
 $('#restartcamera').disabled=!!(locked||ctx.captureBusy||ctx.cameraStarting);
 $('#cameraerror').textContent=ctx.cameraStarting?'正在开启相机，请在浏览器提示中允许相机权限…':ctx.cameraIssue||'';
 $('#submitphotos').disabled=!!(finalConflict||ctx.initializing||ctx.resolvingNote||ctx.resolvingPhotos||ctx.photoConflict||ctx.submitting||job?.busy||ctx.captureBusy||ctx.readOnly||ctx.noteConflict||!ctx.pending&&(requirementsUnavailable||!photos.length||photos.length>30||missing.length));
 $('#submitphotos').textContent=ctx.pending?(background&&!d.submission_photos?.length?'继续后台提交':'重试确认提交'):ctx.readOnly?'仅查看草稿':'提交并后台上传';
 $('#closecamera').textContent=background?'返回系统':'稍后再做';
 $('#cancelbackground').hidden=!background||!!d.submission_photos?.length||!!job?.busy||ctx.submitting;
 $('#resolvebackgroundconflict').hidden=!finalConflict||!!job?.busy||ctx.submitting;
 $$('[data-remove]').forEach(b=>b.disabled=!!(locked||ctx.captureBusy));
 $('#submissionstatus').hidden=!draftLocked(ctx);
 $('#submissionstatus').textContent=finalConflict?'云端 上的草稿已变化。请点“核对冲突”，系统会先确认原提交结果，再决定能否解锁。':background?(job?.busy?'已锁定本次照片和备注。上传完会自动提交，可以返回系统继续操作。锁屏或关闭浏览器可能暂停，重新打开可从本机草稿继续。':job?.error||'上次后台提交尚未确认，原照片和备注仍保留，可继续核对。'):ctx.pending?'提交结果尚未确认。请点“重试确认提交”，确认前暂不能修改照片和备注。':ctx.readOnly?(ctx.completed?'本项任务已完成，本机尚未提交的照片和备注仍已保留。':'当前任务不能拍摄或提交，本机草稿仍已保留。'):'正在锁定本次照片和备注，请稍候。';
 $('#draftstatus').classList.toggle('error',!!ctx.saveError);
 $('#draftstatus').textContent=`已拍 ${photos.length} 张 · 已上传 ${uploaded} 张${photos.length>uploaded?' · '+(photos.length-uploaded)+'张待上传':''} · ${ctx.initializing?'正在读取草稿':ctx.captureBusy?'正在保存照片到本机':ctx.busy?'正在同步到云端':ctx.noteConflict?'备注有更新，请选择保留哪份':ctx.saveError||ctx.saveState||'照片和备注已保存在本机草稿'}${requirementsUnavailable?' · 无法读取必拍项目，请刷新后重试。':missing.length?' · 还需拍摄：'+missing.join('、'):''}${photos.length>30?' · 一次最多30张，请移除多余照片':''}`;
 $('#camerastep').textContent=ctx.pending?'③ 确认提交结果':ctx.photoConflict?'② 先确认本次提交哪些照片':ctx.noteConflict?'② 确认备注后再提交':photos.length?'② 核对照片和备注 → ③ 提交并后台上传':'① 现场拍照 → ② 核对照片和备注 → ③ 提交并后台上传';
 const photoBanner=$('#photoconflict'),held=d.held_photos||[];photoBanner.hidden=!!ctx.pending||!(ctx.photoConflict||held.length);
 if(!photoBanner.hidden){const conflict=ctx.photoConflict,remote=conflict?.remote,versionReady=!!remote&&/^[a-f0-9]{64}$/i.test(remote.photo_version||''),choosing=!!(draftLocked(ctx)||ctx.initializing||ctx.resolvingPhotos||ctx.resolvingNote);photoBanner.innerHTML=conflict?`${versionReady?'<b>另一台设备调整了照片选片</b>':'<b>暂时无法确认云端照片清单</b><p>请刷新页面后重新读取；若仍未恢复，请联系管理员更新服务。本机草稿均已保留。</p>'}<p>本机照片和备注均已保留，暂不自动上传或提交。云端当前选中 ${remote?.photos?.length||0} 张，本机选中 ${photos.length} 张。请确认使用哪份选片；本机待上传照片不会被删除。</p>${ctx.resolvingPhotos?'<p>正在核对照片，请稍候。</p>':ctx.photoRestorePending?'<p>上次恢复结果尚未确认，请重试同一次恢复。</p>':''}<div class="task-empty-actions"><button type="button" id="usemacphotos">采用云端当前选片</button><button type="button" id="restorelocalphotos">${ctx.photoRestorePending?'重试确认恢复':'保留云端照片并找回本机旧选片'}</button><button type="button" id="reloadphotos">重新读取照片清单</button></div>`:`<p>本机保留 ${held.length} 张未选中的旧照片记录，未加入本次提交。</p><div class="task-empty-actions"><button type="button" id="reviewheldphotos">查看并找回旧选片</button></div>`;if(conflict){$('#usemacphotos').disabled=choosing||!versionReady||!!ctx.photoRestorePending;$('#restorelocalphotos').disabled=choosing||!versionReady;$('#reloadphotos').disabled=choosing;$('#usemacphotos').onclick=()=>ctx.choosePhotos(false);$('#restorelocalphotos').onclick=()=>ctx.choosePhotos(true);$('#reloadphotos').onclick=()=>ctx.reloadPhotos()}else{$('#reviewheldphotos').disabled=choosing;$('#reviewheldphotos').onclick=()=>ctx.reloadPhotos(true)}}
 const banner=$('#noteconflict');banner.hidden=!ctx.noteConflict;
 if(ctx.noteConflict){banner.innerHTML=`<b>另一部设备更新了备注</b><p>云端 上的备注：${esc(ctx.noteConflict.note||'（空备注）')}</p><p class="small">照片均已保留。选择后才能保存备注和提交。</p><button type="button" id="keepnote">保留本机备注</button><button type="button" id="useremotenote">使用 云端 备注</button>`;for(const [id,keep] of [['keepnote',true],['useremotenote',false]]){const button=$('#'+id);button.disabled=!!locked;button.onclick=()=>ctx.chooseNote(keep)}}
}
async function persistDraftSelection(ctx,d){
 const revision=d.note_revision||0,note=String(d.note||'').trim(),payload={instance:ctx.id,photos:selectedPhotoIDs(d.photos),note:d.note,expected_photo_version:ctx.expectedPhotoVersion};if(ctx.expectedNoteVersion)payload.expected_note_version=ctx.expectedNoteVersion;
 const result=await api('/api/draft-save',payload,ctx);assertSession(ctx);if(!/^[a-f0-9]{64}$/i.test(result.photo_version||''))throw Error('暂时无法确认云端照片清单，请重新读取后重试');
 const saved=await DraftStore.mutate(ctx.user,ctx.id,x=>{x.note_base=note;if(result.note_version)x.note_version=result.note_version;if((x.note_revision||0)===revision&&String(x.note||'').trim()===note)x.note_dirty=false;else{x.note_dirty=true;ctx.resync=true}x.photo_version=result.photo_version;x.photo_base_ids=payload.photos;if(x.photos.length!==d.photos.length||x.photos.some((p,i)=>p.local_id!==d.photos[i]?.local_id||p.id!==d.photos[i]?.id))ctx.resync=true});assertSession(ctx);
 ctx.expectedNoteVersion=saved.note_version;ctx.expectedPhotoVersion=saved.photo_version;ctx.stateDraft=saved;ctx.saveError='';ctx.saveState='草稿已同步到云端';if(saved.submission_photos)ctx.restorePending(saved);if(draftContext===ctx){captures=saved.photos;renderCaptures()}return saved;
}
function draftMatchesMac(ctx,d,remote){
 if(ctx.resolvingNote||!Array.isArray(d.removed)||d.removed.length||d.held_photos?.length||d.note_dirty!==false)return false;
 if(typeof remote?.note!=='string'||typeof d.note!=='string'||d.note.trim()!==remote.note.trim()||d.note_base!==remote.note.trim())return false;
 if(![[remote.photo_version,d.photo_version,ctx.expectedPhotoVersion],[remote.note_version,d.note_version,ctx.expectedNoteVersion]]
  .every(([mac,local,expected])=>typeof mac==='string'&&/^[a-f0-9]{64}$/i.test(mac)&&mac.toLowerCase()===local&&local===expected))return false;
 if(!Array.isArray(remote.photos)||!Array.isArray(d.photo_base_ids))return false;
 const ids=selectedPhotoIDs(d.photos),macIDs=selectedPhotoIDs(remote.photos);
 return ids.length===d.photos.length&&macIDs.length===remote.photos.length&&samePhotoIDs(ids,macIDs)&&samePhotoIDs(ids,d.photo_base_ids);
}
function captureTicketUsable(ticket){
 const now=Date.now()/1000;
 return !!ticket&&typeof ticket.token==='string'&&/^[A-Za-z0-9_-]{16,256}$/.test(ticket.token)
  &&Number.isFinite(ticket.expires_at)&&ticket.expires_at>now+3&&ticket.expires_at<=now+300;
}
function verifyCaptureReceipt(photo,clientId){
 const remote=photo?.draft,photos=remote?.photos;
 const related=Array.isArray(photos)?photos.filter(entry=>entry&&(entry.id===photo.id||entry.client_id===clientId)):[];
 const matches=photo?.selected?related.length===1&&related[0].id===photo.id&&related[0].client_id===clientId:related.length===0;
 if(typeof photo?.id!=='string'||!photo.id.trim()||photo.id!==photo.id.trim()||photo.client_id!==clientId||typeof photo.selected!=='boolean'
  ||!Array.isArray(photos)||!photos.every(entry=>typeof entry?.id==='string'&&entry.id.trim()===entry.id&&entry.id.length)
  ||typeof remote.photo_version!=='string'||!/^[a-f0-9]{64}$/i.test(remote.photo_version)||!matches){
  throw Object.assign(Error('尚未确认照片上传结果，原照片仍在本机；请重试上传'),{code:'capture_unconfirmed'});
 }
 return remote;
}
function backgroundCurrent(job){
 return me?.user_key===job.user&&authVersion===job.authVersion&&backgroundSubmissions.get(draftSyncKey(job))===job;
}
function assertBackground(job,draft){
 if(!backgroundCurrent(job)||draft&&(draft.submission_id!==job.requestId||!draft.background_submission||!Array.isArray(draft.submission_photos)))throw sessionChanged();
}
function resetBackgroundStatus(){
 backgroundSubmissions.clear();backgroundStatusRows=[];backgroundStatusSerial++;renderBackgroundStatus();
}
function renderBackgroundStatus(){
 const node=$('#backgrounduploads');if(!node)return;
 const records=new Map(backgroundStatusRows.map(record=>[record.instance,record]));
 for(const job of backgroundSubmissions.values())if(backgroundCurrent(job))records.set(job.id,{instance:job.id,name:job.name,state:job.busy?job.stage:job.stage==='completed'||job.stage==='revoked'?job.stage:'paused',done:job.uploadDone,total:job.uploadTotal});
 const labels={uploading:'照片上传中',confirming:'提交确认中',paused:'失败待处理 · 从本机草稿继续或核对',completed:'服务器确认完成',revoked:'服务器确认已撤销'};
 for(const [id,record] of records)if(['completed','revoked'].includes(record.state))records.delete(id);node.hidden=!records.size;
 node.innerHTML=records.size?`<b>你的后台提交</b><ul>${[...records.values()].map(record=>`<li class="upload-${esc(record.state)}">${esc(record.name||'点检项目')} ${esc(record.instance.match(/:(\d{4}-\d{2}-\d{2})(?::|$)/)?.[1]||'')} · ${labels[record.state]||labels.paused}${record.state==='uploading'&&record.total?' '+(record.done||0)+' / '+record.total+' 张':''}</li>`).join('')}</ul><p class="small">可以在系统内继续操作。锁屏或关闭浏览器可能暂停，重新打开后可从本机草稿继续。</p>`:'';
}
async function refreshBackgroundStatus(){
 if(!me||me.force_change||!$('#backgrounduploads'))return;
 const ctx={user:me.user_key,authVersion},serial=++backgroundStatusSerial;
 const index=await DraftStore.get(ctx.user,backgroundStatusKey);assertSession(ctx);
 const entries=Array.isArray(index.background_jobs)?index.background_jobs.filter(record=>typeof record?.instance==='string'):[];
 const drafts=typeof DraftStore.list==='function'?await DraftStore.list(ctx.user):[];assertSession(ctx);
 for(const draft of drafts)if(draft.pending&&!entries.some(record=>record.instance===draft.instance))entries.push({instance:draft.instance,name:draft.task_name});
 const records=await Promise.all(entries.map(async record=>{
  const draft=await DraftStore.get(ctx.user,record.instance);
  if(draft.background_submission)return {...record,requestId:draft.submission_id,name:draft.task_name||record.name,state:'paused'};
  const receipt=draft.background_receipt;
  if(receipt?.requestId===record.requestId)return {...record,...receipt};
  return null;
 }));
 assertSession(ctx);if(serial!==backgroundStatusSerial)return;
 backgroundStatusRows=records.filter(Boolean);renderBackgroundStatus();
}
async function saveBackgroundStatus(job,state,replace=false){
 assertBackground(job);job.stage=state;
 const index=await DraftStore.mutate(job.user,backgroundStatusKey,draft=>{
  assertBackground(job);
  const entries=Array.isArray(draft.background_jobs)?draft.background_jobs:[];
  const previous=entries.find(record=>record.instance===job.id);
  if(!replace&&previous?.requestId!==job.requestId)return;
  const remaining=entries.filter(record=>record.instance!==job.id);
  const terminal=remaining.filter(record=>['completed','revoked'].includes(record.state)).slice(0,19);
  draft.background_jobs=[{instance:job.id,requestId:job.requestId,name:job.name,state},...remaining.filter(record=>!['completed','revoked'].includes(record.state)),...terminal];
 });
 assertBackground(job);
 backgroundStatusSerial++;backgroundStatusRows=index.background_jobs||[];renderBackgroundStatus();
}
async function readBackgroundDraft(job){
 assertBackground(job);const draft=await DraftStore.get(job.user,job.id);assertBackground(job,draft);return draft;
}
function frozenPhotoMatches(draft,remote){
 const plan=draft.background_submission,note=typeof remote?.note==='string'?remote.note.trim():null;
 if(!Array.isArray(remote?.photos)||!['photo_version','note_version'].every(key=>typeof remote[key]==='string'&&/^[a-f0-9]{64}$/i.test(remote[key])))throw Error('暂时无法核对 云端 草稿版本，本机内容仍保留');
 if(remote.completed&&!remote.continuous)throw Error('项目已完成，本机未提交的照片和备注仍保留');
 if(note!==plan.baseNote&&note!==draft.submission_note.trim())throw Error('另一台设备修改了备注，本机冻结内容仍保留');
 const matches=plan.photos.map(photo=>{
  const local=draft.photos.find(p=>p.local_id===photo.key);
  if(!local||local.category!==photo.category||photo.id&&local.id!==photo.id)throw Error('本机选片已变化，冻结提交仍保留');
  const known=photo.id||local.id;
  const found=remote.photos.filter(p=>p&&(known&&p.id===known||p.client_id===photo.key));
  if(found.length>1||known&&found[0]?.id!==known||found[0]&&photo.category&&found[0].category!==photo.category)throw Error('另一台设备修改了选片，本机冻结内容仍保留');
  return found[0]?.id||null;
 });
 if(remote.photos.some(p=>!p?.id||!matches.includes(p.id)&&!plan.basePhotos.includes(p.id)))throw Error('另一台设备新增或修改了选片，本机冻结内容仍保留');
 return matches;
}
async function finishBackgroundSubmission(job){
 const prior=draftSyncs.get(draftSyncKey(job));if(prior)await prior.catch(()=>{});
 let draft=await readBackgroundDraft(job);
 if(finalBackgroundConflict(draft))throw Error('云端 已拒绝这次提交，请先核对冲突。');
 await saveBackgroundStatus(job,draft.submission_photos.length?'confirming':'uploading',true);
 if(!draft.submission_photos.length){
  const plan=draft.background_submission;
  let remote=await api('/api/draft?instance='+encodeURIComponent(job.id),undefined,job),nextTicket=null;
  draft=await readBackgroundDraft(job);let matches=frozenPhotoMatches(draft,remote);job.uploadTotal=plan.photos.length;job.uploadDone=matches.filter(Boolean).length;renderBackgroundStatus();
  for(let i=0;i<plan.photos.length;i++){
   if(matches[i])continue;
   let chained=captureTicketUsable(nextTicket)?nextTicket:null;nextTicket=null;
   for(;;){
    assertBackground(job);const ticket=chained||await api('/api/camera/start',{instance:job.id},job);
    draft=await readBackgroundDraft(job);
    if(draft.submission_photos.length)break;
    const local=draft.photos.find(p=>p.local_id===plan.photos[i].key);
    if(!local?.jpeg||local.category!==plan.photos[i].category)throw Error('本机原图暂时无法核对，冻结提交仍保留');
    let photo;
    try{photo=await api('/api/capture',{instance:job.id,token:ticket.token,category:local.category,jpeg:local.jpeg,client_id:local.local_id,want_chain:true,expected_photo_version:remote.photo_version},job)}
    catch(e){if(!chained||e.status!==400||e.code!=='camera_token_expired')throw e;chained=null;continue}
    draft=await readBackgroundDraft(job);
    if(draft.submission_photos.length)break;
    remote=verifyCaptureReceipt(photo,local.local_id);
    matches=frozenPhotoMatches(draft,remote);job.uploadDone=matches.filter(Boolean).length;renderBackgroundStatus();
    if(!photo.selected||matches[i]!==photo.id)throw Error('云端 选片发生变化，本机原照片仍保留');
    if(captureTicketUsable(photo.next_ticket)&&photo.next_ticket.token!==ticket.token)nextTicket=photo.next_ticket;
    break;
   }
   if(draft.submission_photos.length)break;
  }
  draft=await DraftStore.mutate(job.user,job.id,current=>{
   assertBackground(job,current);if(current.submission_photos.length)return;
   const ids=frozenPhotoMatches(current,remote);
   if(ids.some(id=>!id)||new Set(ids).size!==ids.length)throw Error('部分照片尚未确认上传，本机原图仍保留');
   plan.photos.forEach((photo,i)=>{current.photos.find(p=>p.local_id===photo.key).id=ids[i]});
   current.submission_photos=ids;
   current.submission_photo_version=remote.photo_version;current.submission_note_version=remote.note_version;
  });
 }
 assertBackground(job,draft);
 if(job.stage!=='confirming')await saveBackgroundStatus(job,'confirming');
 draft=await readBackgroundDraft(job);
 if(finalBackgroundConflict(draft))throw Error('云端 已拒绝这次提交，请先核对冲突。');
 const approved=draft.background_submission.photos.map(photo=>draft.photos.find(local=>local.local_id===photo.key)?.id);
 if(!approved.length||approved.some(id=>!id)||JSON.stringify(approved)!==JSON.stringify(draft.submission_photos))throw Error('本机冻结的照片清单无法核对，原内容仍保留');
 if(draftContext?.id===job.id&&draftContext.stateDraft?.submission_id===job.requestId)draftContext.restorePending(draft);
 const payload={instance:job.id,photos:draft.submission_photos,note:draft.submission_note,client_id:draft.submission_id,expected_note_version:draft.submission_note_version,expected_photo_version:draft.submission_photo_version};
 let result;
 try{result=await api('/api/submit',payload,job)}
 catch(error){
  if(error.status===409&&['draft_conflict','draft_photo_conflict'].includes(error.code)){
   await DraftStore.mutate(job.user,job.id,current=>{
    assertBackground(job);
    if(sameBackgroundSnapshot(current,draft))current.background_submission.final_conflict=error.code;
   });
  }
  throw error;
 }
 assertBackground(job);
 if(result?.ok!==true)throw Error('尚未收到有效提交结果，本机草稿仍保留');
 const saved=await settlePhotoDraft(job,job.id,draft,result);assertBackground(job);
 if(saved.background_receipt?.requestId!==job.requestId||saved.submission_photos)throw sessionChanged();
 await saveBackgroundStatus(job,result.revoked?'revoked':'completed').catch(()=>{});assertBackground(job);
 if(draftContext?.id===job.id&&draftContext.stateDraft?.submission_id===job.requestId&&saved.submission_id!==job.requestId)closeDialog();
 toast(result.revoked?'原照片提交已撤销，本机未提交的草稿仍保留':saved.photos.length||saved.note?'提交成功，新增草稿已保留':'提交成功，任务已完成');
 if(!$('#dialog').open)load(true).catch(()=>{});
 return true;
}
function runBackgroundSubmission(ctx,draft){
 assertSession(ctx);
 const key=draftSyncKey(ctx);
 let job=backgroundSubmissions.get(key);
 if(!job||job.authVersion!==ctx.authVersion||job.requestId!==draft.submission_id){
  job={user:ctx.user,authVersion:ctx.authVersion,id:ctx.id,requestId:draft.submission_id,name:draft.task_name||ctx.task?.name||'点检项目',retries:0};
  backgroundSubmissions.set(key,job);
 }
 if(job.busy)return job.busy;
 job.error='';job.stage=draft.submission_photos?.length?'confirming':'uploading';
 job.busy=finishBackgroundSubmission(job).then(()=>{
  if(backgroundCurrent(job))backgroundSubmissions.delete(key);
 }).catch(async error=>{
  if(!backgroundCurrent(job))return;
  const latest=await DraftStore.get(job.user,job.id).catch(()=>null);
  if(!backgroundCurrent(job))return;
  if(error.obsolete||latest&&latest.submission_id!==job.requestId){
   backgroundSubmissions.delete(key);
   if(latest?.submission_photos&&draftContext?.id===job.id)draftContext.restorePending(latest);
   await refreshBackgroundStatus().catch(()=>{});
   return;
  }
  job.error=`提交结果尚未确认。${error.message}；本机照片和备注仍保留。`;
  job.retryable=['network_error','request_timeout'].includes(error.code);
  if(finalBackgroundConflict(latest)&&draftContext?.id===job.id)draftContext.restorePending(latest);
  await saveBackgroundStatus(job,'paused').catch(()=>{});
  if(!backgroundCurrent(job))return;
  if(draftContext?.id===job.id)toast(job.error);
 }).finally(()=>{
  job.busy=null;renderBackgroundStatus();
  if(backgroundCurrent(job)&&draftContext?.id===job.id)cameraControls(draftContext);
 });
 renderBackgroundStatus();
 return job.busy;
}
function resumeBackgroundSubmissions(){
 for(const job of backgroundSubmissions.values()){
  if(!backgroundCurrent(job)||job.busy||!job.retryable||job.retries>=2)continue;
  job.retries++;
  runBackgroundSubmission(job,{submission_id:job.requestId}).catch(()=>{});
 }
}
async function syncDraft(ctx){
 assertSession(ctx);if(draftContext!==ctx||ctx.initializing)return;if(ctx.busy){ctx.resync=true;return ctx.busy}
 const key=draftSyncKey(ctx),previous=draftSyncs.get(key);
 const work=(async()=>{
  // Join only the previous dialog's upload for this account and instance.
  await previous?.catch(()=>{});
  try{let d;do{
  ctx.resync=false;assertSession(ctx);d=await DraftStore.get(ctx.user,ctx.id);assertSession(ctx);
  if(draftContext!==ctx)return d;
  if(d.submission_photos){ctx.restorePending(d);return d}if(ctx.pending||ctx.readOnly||ctx.photoConflict||ctx.resolvingPhotos)return d;
  let verified=await api('/api/draft?instance='+encodeURIComponent(ctx.id),undefined,ctx);
  d=await ctx.mergeRemote(verified);assertSession(ctx);
  if(draftContext!==ctx||ctx.pending||ctx.readOnly||d.submission_photos||ctx.noteConflict||ctx.photoConflict)return d;
  if(d.photos.length>30)throw Error('云端与本机合计超过30张，请先移除多余照片；本机待上传照片仍已保留');
  if(d.photos.some(p=>!p.id)&&d.photo_base_ids?.some(id=>!selectedPhotoIDs(d.photos).includes(id))){d=await persistDraftSelection(ctx,d);if(ctx.pending||ctx.photoConflict||ctx.noteConflict)return d}
  for(const p of d.photos.filter(p=>!p.id)){
   if(draftContext!==ctx)return d;
   let chained=captureTicketUsable(ctx.nextCaptureTicket)?ctx.nextCaptureTicket:null;
   ctx.nextCaptureTicket=null; // Never reuse a cached ticket after sending or an unknown result.
   let queued,photo,usedToken;
   for(;;){
    assertSession(ctx);const ticket=chained||await api('/api/camera/start',{instance:ctx.id},ctx);assertSession(ctx);
    const latest=await DraftStore.get(ctx.user,ctx.id);assertSession(ctx);
    if(latest.submission_photos){ctx.restorePending(latest);return latest}
    if(draftContext!==ctx||ctx.pending||ctx.readOnly||ctx.noteConflict||ctx.photoConflict||ctx.resolvingPhotos)return latest;
    queued=latest.photos.find(q=>q.local_id===p.local_id&&!q.id);
    if(!queued)break;
    if(chained&&!captureTicketUsable(chained)){chained=null;continue}
    usedToken=ticket.token;
    try{
     const version=ctx.expectedPhotoVersion;
     photo=await api('/api/capture',{instance:ctx.id,token:usedToken,category:queued.category,jpeg:queued.jpeg,client_id:queued.local_id,want_chain:true,...(typeof version==='string'&&/^[a-f0-9]{64}$/i.test(version)?{expected_photo_version:version}:{})},ctx);assertSession(ctx);
     break;
    }catch(e){
     if(!chained||e.status!==400||e.code!=='camera_token_expired')throw e;
     chained=null;
    }
   }
   if(!queued)continue;
   const remote=verifyCaptureReceipt(photo,queued.local_id);
   d=await DraftStore.mutate(ctx.user,ctx.id,x=>{const target=x.photos.find(q=>q.local_id===p.local_id);if(target){Object.assign(target,{id:photo.id,at:photo.at,category:photo.category||target.category,client_id:photo.client_id});if(photo.selected&&!x.background_submission)delete target.jpeg}else if(!x.removed.includes(photo.id))x.removed.push(photo.id)});assertSession(ctx);ctx.stateDraft=d;if(d.submission_photos){ctx.restorePending(d);return d}
   verified=remote;
   d=await ctx.mergeRemote(verified);assertSession(ctx);if(ctx.pending||ctx.noteConflict||ctx.photoConflict||ctx.readOnly)return d;
   if(draftContext===ctx){
    const next=photo.next_ticket;
    if(photo.selected&&captureTicketUsable(next)&&next.token!==usedToken)ctx.nextCaptureTicket={token:next.token,expires_at:next.expires_at};
    captures=d.photos;renderCaptures();
   }
  }
  d=await DraftStore.get(ctx.user,ctx.id);assertSession(ctx);if(d.submission_photos){ctx.restorePending(d);return d}if(draftContext!==ctx||ctx.pending||ctx.readOnly||ctx.noteConflict||ctx.photoConflict||ctx.resolvingPhotos||ctx.photoRestorePending)return d;
  if(d.photos.some(p=>!p.id)){ctx.resync=true;continue}
  if(draftMatchesMac(ctx,d,verified)){ctx.stateDraft=d;ctx.saveError='';ctx.saveState='草稿已同步到云端'}
  else{d=await persistDraftSelection(ctx,d);if(d.submission_photos)return d}
  }while(ctx.resync);return d}
  catch(e){
   ctx.nextCaptureTicket=null;
   if(e.status===409&&['draft_conflict','draft_photo_conflict'].includes(e.code)&&e.draft)await ctx.mergeRemote(e.draft);
   ctx.saveError=e.obsolete?'':e.status===409&&e.code==='draft_conflict'?'备注冲突，照片已保留':e.status===409&&e.code==='draft_photo_conflict'?'照片选片已变化，请先确认，草稿均已保留':e.message||'同步未完成，草稿仍在本机';
   throw e;
  }finally{if(draftSyncs.get(key)===work)draftSyncs.delete(key);ctx.busy=null;cameraControls(ctx)}
 })();
 ctx.busy=work;draftSyncs.set(key,work);cameraControls(ctx);return work;
}
async function openCamera(id,confirmOnly=false,initialCategory=null){
 const r=rows.find(r=>r.instance_id===id);if(!r||!me)return;
 const selectedCategory=photoCategories(r).includes(initialCategory)?initialCategory:null;
 showDialog(`<h2>${esc(r.name)}</h2><div class="camera-step"><p id="camerastep">① 现场拍照 → ② 核对照片和备注 → ③ 提交完成</p></div><p class="muted small">核对照片和备注后点“提交并后台上传”。上传完会自动提交，收到云端 确认后才算点检完成。</p><video id="video" autoplay playsinline muted></video><div id="cameraerror" class="error small" role="status"></div><div id="submissionstatus" class="banner small" role="status" hidden></div><div class="camera-controls"><label for="category">照片类别</label><select id="category" aria-label="照片类别">${photoCategories(r).map(name=>`<option value="${esc(name)}" ${name===selectedCategory?'selected':''}>${esc(name)}</option>`).join('')}</select><button id="shutter" class="primary" disabled>● 拍摄照片</button><button id="switchcamera" disabled>切换镜头</button><button type="button" id="restartcamera" hidden>重新开启相机</button></div>${r.rule==='visit_once'?'<p id="currentcategory" role="status" aria-live="polite"></p><details><summary>切换点检项目</summary><div id="visitcameraoptions" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(135px,1fr));gap:6px;max-height:38vh;overflow:auto"></div></details>':''}<div id="draftstatus" role="status" aria-live="polite">正在读取草稿…</div><div id="photoconflict" class="banner small" role="alert" hidden></div><div id="capturelist" class="capture-list"></div><label for="submitnote">备注（可选）</label><textarea id="submitnote" maxlength="1000"></textarea><div id="noteconflict" class="banner small" role="status" hidden></div><div class="camera-footer"><button id="closecamera" data-close>稍后再做</button><button id="retrydraft">重试上传</button><button id="cancelbackground" type="button" hidden>取消后台提交并保留草稿</button><button id="resolvebackgroundconflict" type="button" hidden>核对冲突</button><button id="submitphotos" class="primary" disabled>提交并后台上传</button></div>`,true);$('#dialog').className='wide camera-dialog';
 const ctx={user:me.user_key,authVersion,id,task:r,mediaStreams:new Set(),localPreviews:new Map(),initializing:true,inputRevision:0};draftContext=ctx;
 if(selectedCategory)$('#category').value=selectedCategory;
 $('#category').onchange=()=>cameraControls(ctx);
 const normalize=value=>String(value||'').trim(),validVersion=value=>typeof value==='string'&&/^[a-f0-9]{64}$/i.test(value),prepare=x=>{if(typeof x.note_dirty!=='boolean')x.note_dirty=!!normalize(x.note);if(typeof x.note_base!=='string')x.note_base='';if(!Number.isSafeInteger(x.note_revision))x.note_revision=0;if(!Array.isArray(x.held_photos))x.held_photos=[];x.task_name=r.name;return x};
 ctx.restorePending=d=>{ctx.pending=true;ctx.readOnly=false;ctx.noteConflict=null;ctx.photoConflict=null;ctx.stateDraft=d;clearTimeout(ctx.noteTimer);stopCameraStreams(ctx);if(draftContext===ctx){captures=d.photos;$('#submitnote').value=d.submission_note;renderCaptures()}};
 ctx.mergeRemote=async(remote,choices={})=>{
  assertSession(ctx);const revision=ctx.inputRevision;ctx.completed=remote.completed&&!remote.continuous;let conflict=null,photoConflict=false,confirmedRestore=false;
  const d=await DraftStore.mutate(ctx.user,id,x=>{
   prepare(x);if(x.submission_photos||ctx.completed)return;
   const remoteIDs=selectedPhotoIDs(remote.photos),localIDs=selectedPhotoIDs(x.photos),base=x.photo_base_ids,request=ctx.photoRestorePending;
   confirmedRestore=!!request&&samePhotoIDs(request.payload.photos,remoteIDs)&&normalize(request.payload.note)===normalize(remote.note)&&(x.note_revision||0)===request.noteRevision&&samePhotoIDs(localIDs,request.localIds)&&samePhotoIDs(x.removed,request.removed);
   const explicit=choices.explicitPhotos||confirmedRestore,localChanged=Array.isArray(base)&&!samePhotoIDs(localIDs,base),remoteChanged=Array.isArray(base)&&!samePhotoIDs(remoteIDs,base),legacyRemoved=!Array.isArray(base)&&(remote.photos||[]).some(p=>(x.removed.includes(p.id)||x.removed.includes(p.client_id))&&!localIDs.includes(p.id));
   const selectionChanged=choices.selectionSnapshot&&(!samePhotoIDs(localIDs,choices.selectionSnapshot.localIds)||!samePhotoIDs(x.removed,choices.selectionSnapshot.removed));
   photoConflict=!validVersion(remote.photo_version)||localIDs.some(pid=>!remoteIDs.includes(pid))||!explicit&&(localChanged&&remoteChanged&&!samePhotoIDs(localIDs,remoteIDs)||legacyRemoved)||!!request&&!confirmedRestore||!!choices.reviewHeld&&x.held_photos.length>0||selectionChanged;
   if(!photoConflict){if(explicit)x.removed=x.removed.filter(pid=>!(remote.photos||[]).some(p=>p.id===pid||p.client_id===pid));for(const p of remote.photos||[]){if(x.removed.includes(p.id)||x.removed.includes(p.client_id))continue;const local=x.photos.find(q=>q.id===p.id||p.client_id&&q.local_id===p.client_id);if(local){if(!local.id){Object.assign(local,p);delete local.jpeg}}else x.photos.push({...p,local_id:p.client_id||p.id})}x.photo_version=remote.photo_version.toLowerCase();x.photo_base_ids=remoteIDs;x.held_photos=x.held_photos.filter(p=>!remoteIDs.includes(p.id))}
   const note=normalize(remote.note),version=validVersion(remote.note_version)?remote.note_version.toLowerCase():undefined;
   if(!x.note_dirty){x.note=remote.note||'';x.note_base=note;x.note_version=version}
   else if(normalize(x.note)===note){x.note_dirty=false;x.note_base=note;x.note_version=version}
   else if(normalize(x.note_base)===note){x.note_version=version}
   else conflict={note:remote.note||'',note_version:version};
  });assertSession(ctx);if(d.submission_photos){ctx.restorePending(d);return d}if(confirmedRestore)ctx.photoRestorePending=null;ctx.expectedNoteVersion=validVersion(d.note_version)?d.note_version.toLowerCase():undefined;ctx.expectedPhotoVersion=validVersion(d.photo_version)?d.photo_version.toLowerCase():undefined;ctx.photoConflict=photoConflict?{remote}:null;ctx.noteConflict=conflict;ctx.stateDraft=d;if(conflict)ctx.nextCaptureTicket=null;if(photoConflict){clearTimeout(ctx.noteTimer);stopCameraStreams(ctx);ctx.saveError='照片选片已变化，请先确认，所有本机草稿仍已保留'}if(ctx.completed&&!ctx.pending){ctx.readOnly=true;ctx.nextCaptureTicket=null}
  if(draftContext===ctx){captures=d.photos;if(revision===ctx.inputRevision&&!d.submission_photos)$('#submitnote').value=d.note;renderCaptures()}return d;
 };
 ctx.reloadPhotos=async(reviewHeld=false)=>{
  if(ctx.resolvingPhotos||draftLocked(ctx))return;ctx.resolvingPhotos=true;cameraControls(ctx);
  try{assertSession(ctx);await ctx.mergeRemote(await api('/api/draft?instance='+encodeURIComponent(id),undefined,ctx),{reviewHeld});assertSession(ctx);if(!ctx.photoConflict){ctx.saveError='';if(!ctx.cameraReady)await start()}}catch(e){if(!e.obsolete)ctx.saveError=e.message}finally{ctx.resolvingPhotos=false;cameraControls(ctx)}
 };
 ctx.choosePhotos=async restore=>{
  if(!ctx.photoConflict||ctx.resolvingPhotos||draftLocked(ctx)||!validVersion(ctx.photoConflict.remote.photo_version))return;
  const remote=ctx.photoConflict.remote;ctx.resolvingPhotos=true;cameraControls(ctx);
  try{
   assertSession(ctx);
   if(!restore){
    if(ctx.photoRestorePending)return;
    const d=await DraftStore.mutate(ctx.user,id,x=>{prepare(x);if(x.submission_photos)return;const selected=selectedPhotoIDs(remote.photos),old=x.photos.filter(p=>p.id&&!selected.includes(p.id));for(const p of old)if(!x.held_photos.some(q=>q.id===p.id))x.held_photos.push({...p});x.photos=x.photos.filter(p=>!p.id||selected.includes(p.id));x.removed=x.removed.filter(pid=>!(remote.photos||[]).some(p=>p.id===pid||p.client_id===pid));x.photo_version=remote.photo_version;x.photo_base_ids=selected});assertSession(ctx);if(d.submission_photos){ctx.restorePending(d);return}ctx.photoConflict=null;await ctx.mergeRemote(remote,{explicitPhotos:true});
   }else{
    const d=await DraftStore.get(ctx.user,id);assertSession(ctx);if(d.submission_photos){ctx.restorePending(d);return}
    if(!ctx.photoRestorePending){const selected=selectedPhotoIDs(remote.photos),desired=[...new Set([...selected,...selectedPhotoIDs(d.photos),...selectedPhotoIDs(d.held_photos)])].sort();ctx.photoRestorePending={noteRevision:d.note_revision||0,localIds:selectedPhotoIDs(d.photos),removed:[...d.removed],payload:{instance:id,photos:desired,note:remote.note||'',expected_photo_version:remote.photo_version,restore_photo_ids:desired.filter(pid=>!selected.includes(pid)),...(validVersion(remote.note_version)?{expected_note_version:remote.note_version}:{})}}}
    const request=ctx.photoRestorePending,result=await api('/api/draft-save',request.payload,ctx);assertSession(ctx);if(result.ok!==true||!result.draft)throw Error('恢复结果尚未确认，请重试确认恢复');ctx.photoRestorePending=null;await ctx.mergeRemote(result.draft,{explicitPhotos:true,selectionSnapshot:request});
   }
   assertSession(ctx);if(!ctx.photoConflict){ctx.saveError='';ctx.saveState='照片选片已确认，本机待上传照片和备注仍已保留';if(!ctx.cameraReady)await start()}
  }catch(e){if(!e.obsolete){if(e.status){ctx.photoRestorePending=null;if(e.draft){await ctx.mergeRemote(e.draft);ctx.photoConflict={remote:e.draft};stopCameraStreams(ctx)}}ctx.saveError=e.message||'恢复未完成，本机草稿仍已保留'}}finally{ctx.resolvingPhotos=false;cameraControls(ctx)}
 };
 ctx.chooseNote=async keep=>{
  if(!ctx.noteConflict||ctx.resolvingNote||draftLocked(ctx))return;ctx.resolvingNote=true;cameraControls(ctx);const remote=ctx.noteConflict,note=$('#submitnote').value;
  try{assertSession(ctx);const d=await DraftStore.mutate(ctx.user,id,x=>{prepare(x);x.note=keep?note:remote.note;x.note_base=normalize(remote.note);x.note_version=remote.note_version;x.note_dirty=normalize(x.note)!==x.note_base;x.note_revision++});assertSession(ctx);ctx.noteConflict=null;ctx.expectedNoteVersion=d.note_version;ctx.stateDraft=d;ctx.saveError='';if(draftContext===ctx){$('#submitnote').value=d.note;captures=d.photos;renderCaptures()}if(ctx.busy)await ctx.busy.catch(()=>{});assertSession(ctx);await syncDraft(ctx)}catch(e){if(!e.obsolete)toast(e.message)}finally{ctx.resolvingNote=false;cameraControls(ctx)}
 };
 try{
  assertSession(ctx);let d=await DraftStore.mutate(ctx.user,id,prepare);assertSession(ctx);ctx.pending=!!d.submission_photos;ctx.readOnly=!ctx.pending&&(confirmOnly||!r.can_submit);ctx.completed=!!r.completed_at;ctx.stateDraft=d;ctx.expectedNoteVersion=validVersion(d.note_version)?d.note_version:undefined;
  if(draftContext!==ctx)return;
  captures=d.photos;renderCaptures();
  if(!ctx.pending)try{const previous=draftSyncs.get(draftSyncKey(ctx));if(previous)await previous.catch(()=>{});assertSession(ctx);if(draftContext!==ctx)return;d=await ctx.mergeRemote(await api('/api/draft?instance='+encodeURIComponent(id),undefined,ctx));assertSession(ctx)}catch(e){if(e.obsolete)throw e;ctx.saveError='未能连接 云端，本机草稿仍已保留'}
  if(draftContext!==ctx)return;ctx.readOnly=!ctx.pending&&(confirmOnly||!r.can_submit||ctx.completed&&!r.continuous);captures=d.photos;$('#submitnote').value=ctx.pending?d.submission_note:d.note;ctx.initializing=false;renderCaptures();
  $('#submitnote').oninput=()=>{
   if(draftLocked(ctx)||ctx.resolvingNote)return;const note=$('#submitnote').value;ctx.inputRevision++;ctx.saveState='正在保存备注';cameraControls(ctx);
   DraftStore.mutate(ctx.user,id,x=>{prepare(x);if(!x.submission_photos){x.note=note;x.note_dirty=normalize(note)!==normalize(x.note_base);x.note_revision++}}).then(d=>{assertSession(ctx);if(d.submission_photos){ctx.restorePending(d);return}ctx.stateDraft=d;ctx.saveError='';ctx.saveState='备注已保存在本机，等待同步';clearTimeout(ctx.noteTimer);ctx.noteTimer=setTimeout(()=>syncDraft(ctx).catch(()=>{}),700);if(ctx.busy)ctx.resync=true;cameraControls(ctx)}).catch(e=>{if(!e.obsolete&&draftContext===ctx){ctx.saveError=e.message||'备注未能保存在本机，请重试';cameraControls(ctx);toast(ctx.saveError)}});
  };
  $('#retrydraft').onclick=()=>{if(!draftLocked(ctx)&&!ctx.resolvingNote)return syncDraft(ctx).then(()=>{if(draftContext===ctx&&!draftLocked(ctx)&&!ctx.noteConflict&&!ctx.photoConflict)toast('草稿已同步到云端')}).catch(e=>{if(draftContext===ctx&&!e.obsolete)toast(e.message)})};
 }catch(e){ctx.initializing=false;ctx.readOnly=true;ctx.saveError=e.message;cameraControls(ctx);if(!e.obsolete)toast(e.message);return}
 let facing='environment';async function start(){
  if(draftContext!==ctx||draftLocked(ctx)||ctx.photoConflict||ctx.cameraStarting)return;stopCameraStreams(ctx);const version=ctx.cameraVersion;ctx.cameraStarting=true;cameraControls(ctx);let active,release;
  try{
   assertSession(ctx);active=await openInspectionCamera({video:{facingMode:{ideal:facing},width:{ideal:1600},height:{ideal:1200}},audio:false});assertSession(ctx);if(draftContext!==ctx||!$('#dialog').open||ctx.cameraVersion!==version||draftLocked(ctx)){active.getTracks().forEach(t=>t.stop());return}
   ctx.mediaStreams.add(active);ctx.activeCamera=active;stream=active;const video=$('#video');video.srcObject=active;
   const current=()=>draftContext===ctx&&ctx.cameraVersion===version&&ctx.activeCamera===active&&me?.user_key===ctx.user&&authVersion===ctx.authVersion&&$('#dialog').open&&!draftLocked(ctx)&&!ctx.photoConflict;
   const interrupted=()=>{if(current()){ctx.cameraStarting=false;cameraInterrupted(ctx)}},ready=()=>{if(current()&&cameraFrameReady(ctx)){ctx.cameraReady=true;ctx.cameraIssue='';cameraControls(ctx)}};
   const listeners=[],listen=(target,name,handler)=>{target.addEventListener(name,handler);listeners.push(()=>target.removeEventListener(name,handler))};release=()=>listeners.splice(0).forEach(remove=>remove());ctx.releaseCameraListeners=release;
   for(const track of active.getVideoTracks()){listen(track,'ended',interrupted);listen(track,'mute',interrupted);listen(track,'unmute',ready)}
   for(const name of ['pause','waiting','stalled','emptied','error','ended'])listen(video,name,interrupted);
   for(const name of ['playing','loadeddata','canplay'])listen(video,name,ready);
   await video.play();assertSession(ctx);if(current()){if(cameraFrameReady(ctx))ready();else interrupted()}
  }
  catch(e){release?.();if(active){active.getTracks().forEach(t=>t.stop());ctx.mediaStreams.delete(active);if(ctx.activeCamera===active)ctx.activeCamera=null;if(stream===active)stream=null}if(draftContext===ctx&&ctx.cameraVersion===version){ctx.cameraReady=false;ctx.cameraIssue=e.obsolete?'账号已切换，请用原账号恢复草稿。':e.message?.includes('相机等待超时')?e.message:e.name==='NotAllowedError'?'相机权限未开启，请在浏览器网站设置中允许后重试；草稿已保留。':e.name==='NotFoundError'?'未找到可用相机，请换用带相机的设备；草稿已保留。':'未能开启相机，请检查相机权限后重新开启；已保存的照片和备注仍已保留，可继续提交。'}}
  finally{if(draftContext===ctx&&ctx.cameraVersion===version){ctx.cameraStarting=false;cameraControls(ctx)}}
 }
 $('#switchcamera').onclick=async()=>{if(draftLocked(ctx)||ctx.cameraStarting||ctx.captureBusy)return;facing=facing==='environment'?'user':'environment';await start()};
 $('#restartcamera').onclick=()=>{if(!draftLocked(ctx)&&!ctx.photoConflict&&!ctx.resolvingPhotos&&!ctx.captureBusy&&!ctx.cameraStarting)return start()};
 $('#shutter').onclick=async()=>{
  if(draftLocked(ctx)||ctx.photoConflict||ctx.resolvingPhotos||ctx.captureBusy||ctx.cameraStarting||!ctx.cameraReady)return;if(!cameraFrameReady(ctx)){cameraInterrupted(ctx);return}const captureCategory=$('#category').value;ctx.captureBusy=true;cameraControls(ctx);
  try{
   assertSession(ctx);const d=await DraftStore.get(ctx.user,id);assertSession(ctx);
   if(d.submission_photos){ctx.restorePending(d);return}
   if(draftContext!==ctx||draftLocked(ctx)||ctx.photoConflict||ctx.resolvingPhotos)return;
   if(d.photos.length>=30)throw Error('一次最多提交30张照片');
   if(!ctx.cameraReady||!cameraFrameReady(ctx)){cameraInterrupted(ctx);return}
   const encoded=await PhotoEncode.encode($('#video'));assertSession(ctx);
   const p={local_id:draftID(),jpeg:encoded.jpeg,category:captureCategory};
   const saved=await DraftStore.mutate(ctx.user,id,x=>{
    assertSession(ctx);if(x.submission_photos)return;
    if(x.photos.length>=30)throw Error('一次最多提交30张照片');
    x.photos.push(p);
   });assertSession(ctx);
   if(saved.submission_photos){ctx.restorePending(saved);return}
   ctx.stateDraft=saved;ctx.saveError='';ctx.saveState='照片已保存在本机，等待上传';
   if(draftContext===ctx){captures=saved.photos;renderCaptures()}
  }catch(e){if(!e.obsolete&&draftContext===ctx){ctx.saveError=e.message;toast(e.message)}return}
  finally{ctx.captureBusy=false;cameraControls(ctx)}
  if(draftContext!==ctx)return;
  if(ctx.busy)ctx.resync=true;
  else syncDraft(ctx).catch(e=>{if(draftContext===ctx&&!ctx.submitting&&!e.obsolete&&!ctx.noteConflict&&!ctx.photoConflict)toast('上传未完成，照片已保留；联网后点重试上传')});
 };
 $('#submitphotos').onclick=async()=>{
  if(draftContext!==ctx||ctx.submitting||ctx.captureBusy||ctx.readOnly||ctx.noteConflict||ctx.photoConflict||ctx.resolvingPhotos||finalBackgroundConflict(ctx.stateDraft))return;const note=$('#submitnote').value,reviewed=captures.map(p=>p.local_id);ctx.submitting=true;clearTimeout(ctx.noteTimer);cameraControls(ctx);let snapshot;
  try{assertSession(ctx);let d=await DraftStore.get(ctx.user,id);assertSession(ctx);
   if(!d.submission_photos){
    d=await DraftStore.mutate(ctx.user,id,x=>{
     assertSession(ctx);prepare(x);if(x.submission_photos)return;
     if(!x.photos.length||x.photos.length>30)throw Error('请先拍摄1至30张现场照片');
     const ids=x.photos.map(p=>p.local_id);
     if(ids.some(key=>typeof key!=='string'||!key)||new Set(ids).size!==ids.length||!samePhotoIDs(ids,reviewed))throw Error('本机选片已变化，请重新打开相机核对后再提交');
     if(r.rule==='visit_once'&&!requiredPhotoCategories(r).length)throw Error('无法读取必拍项目，请刷新后重试');const missing=requiredPhotoCategories(r).filter(category=>!x.photos.some(p=>p.category===category));if(missing.length)throw Error('请补拍：'+missing.join('、'));
     if(x.note!==note){x.note=note;x.note_dirty=normalize(note)!==normalize(x.note_base);x.note_revision++}
     x.submission_id=draftID();x.submission_photos=[];x.submission_note=note;
     x.background_submission={photos:x.photos.map(p=>({key:p.local_id,id:p.id||null,category:p.category})),basePhotos:Array.isArray(x.photo_base_ids)?[...x.photo_base_ids]:[],baseNote:validVersion(x.note_version)?normalize(x.note_base):''};
    });assertSession(ctx);
   }
   if(d.background_submission){ctx.restorePending(d);await runBackgroundSubmission(ctx,d);return}
   snapshot=d;ctx.pending=true;ctx.stateDraft=d;stopCameraStreams(ctx);cameraControls(ctx);const payload={instance:id,photos:d.submission_photos,note:d.submission_note,client_id:d.submission_id};if(validVersion(d.submission_note_version))payload.expected_note_version=d.submission_note_version;if(validVersion(d.submission_photo_version))payload.expected_photo_version=d.submission_photo_version;
   const result=await api('/api/submit',payload,ctx);assertSession(ctx);
   if(result?.ok!==true)throw Error('未收到有效提交结果');
   const saved=await settlePhotoDraft(ctx,id,snapshot);assertSession(ctx);ctx.stateDraft=saved;
   if(draftContext===ctx){captures=saved.photos;closeDialog();toast(result.revoked?'原照片提交已撤销，本机未提交的草稿仍保留':saved.photos.length||saved.note?'提交成功，新增草稿已保留':'提交成功，任务已完成')}
   await load(true);
  }catch(e){
   if(!e.obsolete&&(e.status===400||e.status===409&&['draft_conflict','draft_photo_conflict'].includes(e.code))){
    assertSession(ctx);
    const attemptedId=snapshot?.submission_id;
    const latest=attemptedId?await DraftStore.mutate(ctx.user,id,draft=>{
     assertSession(ctx);
     if(draft.submission_id!==attemptedId)return;
     delete draft.submission_photos;delete draft.submission_note;delete draft.submission_note_version;
     delete draft.submission_photo_version;delete draft.submission_id;
     if(['draft_conflict','draft_photo_conflict'].includes(e.code))draft.note_dirty=true;
    }):await DraftStore.get(ctx.user,id);
    assertSession(ctx);
    if(latest.submission_photos)ctx.restorePending(latest);
    else{
     ctx.pending=false;ctx.stateDraft=latest;
     if(e.draft)await ctx.mergeRemote(e.draft);
    }
   }
   if(!e.obsolete){ctx.saveError=ctx.pending?'提交结果尚未确认，草稿已保留；请重试确认提交':e.message;toast(ctx.saveError)}
  }finally{ctx.submitting=false;cameraControls(ctx);if(draftContext===ctx&&!ctx.pending&&!ctx.readOnly&&!ctx.cameraReady)await start()}
 };
 $('#cancelbackground').onclick=async()=>{
  const snapshot=ctx.stateDraft,key=draftSyncKey(ctx);
  if(draftContext!==ctx||ctx.submitting||!snapshot?.background_submission||snapshot.submission_photos?.length||backgroundSubmissions.get(key)?.busy)return;
  try{
   assertSession(ctx);backgroundSubmissions.delete(key);renderBackgroundStatus();
   const saved=await DraftStore.mutate(ctx.user,id,x=>{
    assertSession(ctx);
    if(x.submission_id!==snapshot.submission_id||!x.background_submission||x.submission_photos?.length)return;
    delete x.background_submission;delete x.submission_id;delete x.submission_photos;delete x.submission_note;
   });assertSession(ctx);
   await refreshBackgroundStatus().catch(()=>{});
   if(draftContext===ctx){
    if(saved.submission_photos)ctx.restorePending(saved);
    else{closeDialog();toast('已取消后台提交，本机照片和备注仍保留，可重新核对。')}
   }
  }catch(error){if(!error.obsolete&&draftContext===ctx)toast(error.message)}
 };
 $('#resolvebackgroundconflict').onclick=()=>{if(draftContext===ctx&&!ctx.submitting)confirmBackgroundConflict(ctx,id,ctx.stateDraft)};
 cameraControls(ctx);if(!ctx.pending&&!ctx.readOnly&&!ctx.photoConflict){syncDraft(ctx).catch(()=>{});await start()}
}
function forgetCameraPreview(ctx,id){
 const preview=ctx.localPreviews.get(id);
 if(preview?.objectURL)URL.revokeObjectURL(preview.src);
 ctx.localPreviews.delete(id);
}
function cameraPreviewSrc(ctx,photo){
 const existing=ctx.localPreviews?.get(photo.local_id);
 if(existing)return existing.src;
 if(!photo.jpeg)return !ctx.initializing&&photo.id?appURL('/api/photo?id='+encodeURIComponent(photo.id)+'&thumbnail=1'):'';
 const preview={src:'data:image/jpeg;base64,'+photo.jpeg,objectURL:false};
 if(photo.local_id&&ctx.localPreviews&&typeof URL!=='undefined'&&URL.createObjectURL&&URL.revokeObjectURL&&typeof atob==='function'){
  try{
   const decoded=atob(photo.jpeg),bytes=new Uint8Array(decoded.length);
   for(let i=0;i<bytes.length;i++)bytes[i]=decoded.charCodeAt(i);
   preview.src=URL.createObjectURL(new Blob([bytes],{type:'image/jpeg'}));preview.objectURL=true;
  }catch{} // The original local data URL remains available if object URLs fail.
 }
 if(photo.local_id)ctx.localPreviews?.set(photo.local_id,preview);
 return preview.src;
}
function renderCaptures(){
 const ctx=draftContext,list=$('#capturelist');if(!ctx||!list)return;
 const visibleIDs=new Set(captures.map(p=>p.local_id));
 const nodes=new Map([...list.children].map(node=>[node.dataset.localId,node]));
 captures.forEach((p,i)=>{
  let figure=nodes.get(p.local_id);
  if(!figure){figure=document.createElement('figure');figure.dataset.localId=p.local_id;figure.innerHTML='<img decoding="async"><figcaption></figcaption><button>移除，不提交</button>'}
  const src=cameraPreviewSrc(ctx,p),img=figure.querySelector('img');img.hidden=!src;
  if(src&&img.getAttribute('src')!==src)img.src=src;img.alt=p.category;
  figure.querySelector('figcaption').textContent=p.category+' · '+(p.id?'已上传到云端':'本机草稿待上传');
  const button=figure.querySelector('button');button.dataset.remove=i;button.setAttribute('aria-label','移除第'+(i+1)+'张'+p.category+'照片，不提交');
  if(list.children[i]!==figure)list.insertBefore(figure,list.children[i]||null);
 });
 for(const node of [...list.children])if(!visibleIDs.has(node.dataset.localId))node.remove();
 for(const id of ctx.localPreviews?.keys()||[])if(!visibleIDs.has(id))forgetCameraPreview(ctx,id);
 $$('[data-remove]').forEach(b=>b.onclick=async()=>{
  if(draftContext!==ctx||ctx.initializing||draftLocked(ctx)||ctx.photoConflict||ctx.resolvingPhotos||ctx.captureBusy||ctx.resolvingNote)return;
  const p=captures[Number(b.dataset.remove)];if(!p)return;
  try{assertSession(ctx);const d=await DraftStore.mutate(ctx.user,ctx.id,x=>{if(x.submission_photos)throw Error('请先重试确认上次提交');x.photos=x.photos.filter(q=>q.local_id!==p.local_id);x.removed.push(p.id||p.local_id)});assertSession(ctx);ctx.stateDraft=d;if(draftContext===ctx){captures=d.photos;renderCaptures()}await syncDraft(ctx)}catch(e){if(!e.obsolete)toast(e.message||'本机移除已保存，联网后请重试上传')}
 });cameraControls(ctx)
}
window.addEventListener('online',()=>{resumeBackgroundSubmissions();if(draftContext&&!draftContext.pending)syncDraft(draftContext).catch(e=>{if(!e.obsolete)toast(e.message)})});
function renderReport(){if(renderReport.loadedDay!==day){reportFilter='all';reportSearch='';renderReport.loadedDay=day}
 if(!me?.admin&&!me?.observer){$('#content').innerHTML='<div class="empty">你的账号可在“我的点检”查看本人项目记录。</div>';return}
 if(!['photos','all','pending'].includes(reportFilter))reportFilter='all';
 const s=summary(),allPhotos=rows.reduce((n,r)=>n+r.photos.length,0);
 const recordHTML=(r,print=false)=>`<article class="report-item"><div class="row"><h3>${esc(r.name)}</h3>${statusBadge({...r,status:esc(r.status)})}</div><p class="muted small">${esc(r.area)} · 截止 ${esc(taskDeadlineLabel(r.due))} · 授权人员：${esc(r.workers.join('、'))}</p><div class="small">${r.submissions.length?r.submissions.map(sub=>`<p>提交人：${esc(sub.user)} · ${esc(stamp(sub.at))}${sub.late?' · 超时提交':''}<br>${esc(sub.note||'')}</p>`).join(''):'<p>尚未提交</p>'}</div>${r.extensions.length?`<p class="small">延时记录：${r.extensions.map(e=>`${esc(e.user)} / ${esc(e.reason)} / ${e.state==='approved'?'已生效':e.state==='pending'?'审批已停用':e.state==='cancelled'?'任务已完成，申请结束':'已拒绝'}`).join('；')}</p>`:''}<div class="report-photos">${r.photos.map(p=>`<figure><img src="${esc(appURL('/api/photo?id='+encodeURIComponent(p.id)+(print?'':'&thumbnail=1')))}" alt="${esc(r.name+' · '+p.category+' · '+p.user)}" loading="lazy" decoding="async"${print?'':` data-photo="${esc(p.id)}"`}>${print?'':`<button type="button" data-retry-photo="${esc(p.id)}" hidden>照片加载失败，点此重试</button>`}<figcaption>${esc(p.user)} · ${esc(p.category)} · ${esc(stamp(p.captured_at))}${print?'':' · 点图查看大图'}</figcaption></figure>`).join('')}</div></article>`;
 $('#content').innerHTML=`<div class="records-link no-print"><span><b>${esc(day)} · 已完成 ${s.complete} / ${s.total} 项</b><br>${allPhotos} 张现场照片 · ${s.pending?'尚有 '+s.pending+' 项未完成':s.total?'当天任务已全部完成':'当天没有应检任务'}</span></div>${overdueExportButton()}<div class="record-controls no-print"><input id="reportsearch" type="search" value="${esc(reportSearch)}" placeholder="搜索项目、区域、提交人" aria-label="搜索汇总项目、区域或提交人"><select id="reportfilter" aria-label="筛选汇总记录"><option value="photos">照片或无添加</option><option value="all">全部清单</option><option value="pending">未完成项目</option></select></div><p id="reportresult" class="small muted no-print" role="status" aria-live="polite"></p><section id="reportlist" class="panel report-list no-print"></section><details class="report-export no-print"><summary>导出当天完整清单</summary><p class="small muted">导出包含当天全部项目和照片，不受上面的搜索、筛选影响。</p><div class="toolbar no-print"><button type="button" id="jpgexport" class="primary">下载全部汇总图片 ZIP</button><button type="button" id="svgexport">下载完整长图 SVG</button><button type="button" id="csvexport">导出检查清单 CSV</button><button type="button" id="printreport">打印 / 保存 PDF</button></div></details><div class="print-only"><h1>每日点检完整清单 · ${esc(day)}</h1><p>应检 ${s.total} 项 · 已完成 ${s.complete} 项 · 未完成 ${s.pending} 项</p><section class="panel report-list">${rows.length?rows.map(r=>recordHTML(r,true)).join(''):'<div class="empty">当天没有应检任务。</div>'}</section></div>`;
 bindOverdueExport();
 const renderRecords=()=>{
  const query=reportSearch.trim().toLowerCase();
  const matchesFilter=row=>reportFilter==='all'||(reportFilter==='pending'?!row.completed_at:
   row.photos.length>0||row.submissions.some(sub=>sub.mode==='no_addition'));
  const visible=rows.filter(r=>matchesFilter(r)&&(!query||`${r.name} ${r.area} ${r.workers.join(' ')} ${r.submissions.map(sub=>sub.user).join(' ')} ${r.photos.map(p=>p.user).join(' ')}`.toLowerCase().includes(query)));
  const canViewPhotos=reportFilter==='photos'&&visible.some(row=>row.photos.length);
  $('#reportresult').textContent=`当前显示 ${visible.length} / ${rows.length} 项${canViewPhotos?' · 点击照片可查看大图':''}`;
  const empty=!rows.length?'当天没有应检任务。':query?`没有找到“${esc(reportSearch.trim())}”对应的记录。`:reportFilter==='photos'?'当天暂无现场照片或无添加记录。':reportFilter==='pending'?'当天没有未完成项目。':'当天没有应检任务。';
  $('#reportlist').innerHTML=visible.length?visible.map(r=>recordHTML(r)).join(''):`<div class="empty"><p>${empty}</p>${rows.length?'<div class="task-empty-actions"><button type="button" id="reportshowall" class="primary">查看全部清单</button></div>':''}</div>`;
  const all=$('#reportshowall');if(all)all.onclick=()=>{reportFilter='all';reportSearch='';$('#reportfilter').value=reportFilter;$('#reportsearch').value='';renderRecords()};
  bindDetails();
  $$('#reportlist [data-retry-photo]').forEach(button=>{
   const image=button.parentElement?.querySelector('[data-photo]');
   if(!image)return;
   image.onerror=()=>{button.hidden=false;button.textContent='照片加载失败，点此重试'};
   image.onload=()=>{button.hidden=true;button.textContent='照片加载失败，点此重试'};
   if(image.complete&&image.naturalWidth===0)button.hidden=false;
   button.onclick=async()=>{
    if(button.disabled)return;
    const generation=authVersion,viewer=me?.user_key,photoId=button.dataset.retryPhoto;
    const active=()=>((typeof image.isConnected==='boolean'?image.isConnected:document.documentElement?.contains(image))&&generation===authVersion&&viewer===me?.user_key);
    const controller=typeof AbortController==='function'?new AbortController():null;
    const timeout=controller?setTimeout(()=>controller.abort(),20000):null;
    button.disabled=true;button.textContent='正在重新加载照片…';
    try{
     const url=appURL('/api/photo?id='+encodeURIComponent(photoId)+'&thumbnail=1');
     const response=await fetch(url,{credentials:'same-origin',cache:'no-store',...(controller?{signal:controller.signal}:{})});
     if(!response.ok)throw Error(response.status===401?'登录已过期，请重新登录':response.status===403?'当前账号无权查看这张照片':'照片读取失败，请检查网络后重试');
     const blob=await response.blob();
     if(blob.type.toLowerCase()!=='image/jpeg'||!blob.size||blob.size>8000000)throw Error('收到的照片格式不正确，请稍后重试');
     const data=await new Promise((resolve,reject)=>{
      const reader=new FileReader();
      reader.onload=()=>resolve(reader.result);
      reader.onerror=reader.onabort=()=>reject(Error('照片读取失败，请重试'));
      reader.readAsDataURL(blob);
     });
     if(typeof data!=='string'||!data.startsWith('data:image/jpeg;base64,/9j/'))throw Error('收到的照片格式不正确，请稍后重试');
     if(!active())return;
     image.src=data;
    }catch(error){
     if(!active())return;
     button.hidden=false;
     button.textContent=error.name==='AbortError'?'照片加载超时，点此重试':(error.message||'照片加载失败，点此重试');
    }finally{
     if(timeout!==null)clearTimeout(timeout);
     if(active())button.disabled=false;
    }
   };
  });
 };
 $('#reportfilter').value=reportFilter;
 $('#reportfilter').onchange=()=>{reportFilter=$('#reportfilter').value;renderRecords()};
 $('#reportsearch').oninput=()=>{reportSearch=$('#reportsearch').value;renderRecords()};
 renderRecords();
 const jpg=$('#jpgexport');jpg.disabled=!!renderReport.exportBusy;
 jpg.onclick=async()=>{
  if(renderReport.exportBusy)return toast('正在导出完整清单，请稍候');
  const exportDay=day,exportUser=me?.user_key,exportVersion=typeof authVersion==='undefined'?0:authVersion,b=jpg;
  const checkSession=()=>{if(!me||me.user_key!==exportUser||(typeof authVersion!=='undefined'&&authVersion!==exportVersion))throw Error('登录状态已变化，请重新导出')};
  let archive;renderReport.exportBusy=true;b.disabled=true;b.textContent='正在生成完整图片…';
  try{
   checkSession();const manifest=await api('/api/report-images?date='+encodeURIComponent(exportDay));checkSession();
   if(!Number.isInteger(manifest.pages)||manifest.pages<1||manifest.pages>500)throw Error('汇总页数异常，请刷新后重试');
   archive=createInspectionArchive();for(let i=1;i<=manifest.pages;i++){
    checkSession();b.textContent=`正在下载 ${i} / ${manifest.pages}…`;
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),45000);
    let blob;try{const revision=typeof manifest.revision==='string'&&/^[a-f0-9]{64}$/.test(manifest.revision)?'&revision='+encodeURIComponent(manifest.revision):'';const res=await fetch(appURL('/api/report.jpg?date='+encodeURIComponent(exportDay)+'&page='+i+revision),{signal:controller.signal});if(!res.ok)throw Error(res.status===409?'点检内容已变化，请重新生成全部图片':'图片生成失败，请稍后重试');blob=await res.blob()}finally{clearTimeout(timer)}
    checkSession();archive.add('点检汇总-'+exportDay+'-'+String(i).padStart(3,'0')+'.jpg',new Uint8Array(await blob.arrayBuffer()));
   }
   const packed=archive.finish();download('点检汇总-'+exportDay+'-全部'+manifest.pages+'页.zip',packed,'application/zip');toast('已生成包含'+manifest.pages+'页JPG的压缩包，请保存后解压查看全部图片');
  }catch(e){toast(e.name==='AbortError'?'下载等待超时，请重新导出完整清单':e.message)}
  finally{archive?.cancel();renderReport.exportBusy=false;b.disabled=false;b.textContent='下载全部汇总图片 ZIP';const current=$('#jpgexport');if(current)current.disabled=false}
 };
 $('#svgexport').onclick=()=>{const exportDay=day,a=document.createElement('a');a.href=appURL('/api/report.svg?date='+encodeURIComponent(exportDay));a.download=downloadName('点检汇总-'+exportDay+'.svg');document.body.append(a);a.click();a.remove();toast('汇总图片包含当日清单和全部照片')};
 $('#printreport').onclick=async()=>{
  const button=$('#printreport'),generation=authVersion,exportDay=day;
  if(button.disabled)return;button.disabled=true;renderReport.printBusy=true;
  const images=[...document.querySelectorAll('.print-only img')],started=performance.now();
  try{
   images.forEach(image=>{image.loading='eager'});
   while(true){
    if(generation!==authVersion||day!==exportDay||!button.isConnected)return;
    const ready=images.filter(image=>image.complete&&image.naturalWidth>0).length;
    if(ready===images.length)break;
    button.textContent='准备打印照片 '+ready+'/'+images.length;
    if(performance.now()-started>45000)throw Error('部分照片暂未加载完成，请网络恢复后重试打印');
    await new Promise(resolve=>setTimeout(resolve,150));
   }
   window.print();
  }catch(error){toast(error.message)}finally{renderReport.printBusy=false;button.disabled=false;button.textContent='打印 / 保存 PDF'}
 };
 $('#csvexport').onclick=exportCSV;
}
async function exportDailyReport(exportDay){
 const ctx={user:me?.user_key,authVersion};assertSession(ctx);
 const manifest=await api('/api/daily-confirmation-images?date='+encodeURIComponent(exportDay),undefined,ctx);assertSession(ctx);
 if(!Number.isInteger(manifest.pages)||manifest.pages<1||manifest.pages>500||typeof manifest.revision!=='string'||!/^[a-f0-9]{64}$/.test(manifest.revision))throw Error('图片信息异常，请刷新后重试');
 return Array.from({length:manifest.pages},(_,index)=>appURL('/api/daily-confirmation-image?date='+encodeURIComponent(exportDay)+'&page='+(index+1)+'&revision='+encodeURIComponent(manifest.revision)));
}
function download(name,content,type){const url=URL.createObjectURL(new Blob([content],{type}));const a=document.createElement('a');a.href=url;a.download=downloadName(name);a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
function exportCSV(){const cell=s=>'"'+String(s??'').replace(/^[=+@-]/,"'$&").replace(/"/g,'""')+'"',data=[['日期','区域','项目','截止时间','状态','授权人员','实际提交人员','提交时间','照片张数','提交说明','延时申请记录'],...rows.map(r=>[day,r.area,r.name,stamp(r.due),r.status,r.workers.join('、'),r.submissions.map(s=>s.user).join('、'),r.submissions.map(s=>stamp(s.at)).join('；'),r.photos.length,r.submissions.map(s=>s.note||'').join('；'),r.extensions.map(e=>`${e.user}:${e.reason}:${e.state}`).join('；')])];download('点检检查清单-'+day+'.csv','\uFEFF'+data.map(r=>r.map(cell).join(',')).join('\r\n'),'text/csv;charset=utf-8')}
function renderSettings(x){$('#content').innerHTML=`<div class="hero"><h2>班组规则与人员账号</h2><p class="muted small">完整管理：${esc(x.users.filter(u=>u.active&&u.admin).map(u=>u.name).join("、"))}。负责人只查看进度，提交无需审核。</p></div><div class="settingsgrid"><section class="panel"><h2>工作日 / 休息日调整</h2><p class="muted small">已加载${x.calendar_years.join("、")}年节假日及调休日历；系统每天检查当年和下一年度的公告数据，班组手动排班优先。</p><button id="calendarupdate">立即检查年度日历更新</button><div class="small muted stack">${x.calendar_update?"最近检查："+stamp(x.calendar_update.checked_at)+"<br>"+x.calendar_update.results.map(r=>r.year+"年："+esc(r.message)).join("<br>"):"年度日历尚未同步，服务启动后自动检查。"}</div><form id="calendarform"><label>日期</label><input id="caldate" type="date" required value="${day}"><label>当天安排</label><select id="calwork"><option value="true">工作日（含调休上班）</option><option value="false">休息日 / 放假</option><option value="default">恢复国家日历默认安排</option></select><label>调整说明</label><input id="calnote" maxlength="200" placeholder="如：班组周六临时上班"><button class="primary stack">保存排班</button></form><p class="small muted">已有拍照、提交或延时的任务保留原安排；未执行任务按新日历重新生成。</p><div class="small stack">${x.calendar.map(d=>`<p>${esc(d.day)} · ${d.work?'工作日':'休息日'} · ${esc(d.note)}</p>`).join('')||'<span class="muted">暂无手动调整</span>'}</div></section><section class="panel"><h2>启用 / 重置人员账号</h2><p class="muted small">管理员设置临时密码。本人可随时修改个人密码。</p><form id="accountform"><label>人员</label><select id="accountname">${x.users.filter(u=>u.active&&u.key!==me.user_key).map(u=>`<option value="${esc(u.key)}">${esc(u.name)} · ${u.enabled?'已启用':'未启用'}</option>`).join('')}</select><label>临时密码（至少6位）</label><input id="accountpassword" type="password" minlength="6" maxlength="128" required autocomplete="new-password"><button class="primary stack">保存账号密码</button></form><p class="small muted">初始密码按班组要求设置为123456。重置后该人员原有登录会话失效。</p><h3 class="stack">权限名单</h3><p class="small">查看全员进度：${esc(x.users.filter(u=>u.active&&u.observer).map(u=>u.name).join("、"))}<br>管理员：${esc(x.users.filter(u=>u.active&&u.admin).map(u=>u.name).join("、"))}</p></section></div><section class="panel stack"><div class="row"><h2>已确认点检项目 · ${x.tasks.length}项</h2><button id="auditbtn">查看操作日志</button></div><p class="muted small">轮值起点：2026年10月5日至11日；休息室每3周，更衣室每4周。编辑后保留历史记录。</p><div class="tablewrap"><table><thead><tr><th>项目 / 区域</th><th>频率</th><th>截止</th><th>工作日人员</th><th>休息日人员</th><th>操作</th></tr></thead><tbody>${x.tasks.map(t=>`<tr><td>${esc(t.name)}${t.enabled===false?' <span class="badge gray">停用</span>':''}<br><span class="muted small">${esc(t.area)}</span></td><td>${esc(ruleText(t))}</td><td>${t.deadline}</td><td>${esc(personNames(t.workers,x.users))}</td><td>${['workday','rotation_clean','rotation_handover'].includes(t.rule)?'不生成常规休息日任务':esc(personNames(t.off_workers,x.users))}</td><td><button data-edit="${t.id}">编辑</button></td></tr>`).join('')}</tbody></table></div></section>`;$('#calendarupdate').onclick=async()=>{try{const r=await api('/api/admin/calendar-update',{});toast(r.message)}catch(e){toast(e.message)}};$('#calendarform').onsubmit=async e=>{e.preventDefault();try{await api('/api/admin/calendar',{date:$('#caldate').value,work:$('#calwork').value==='default'?null:$('#calwork').value==='true',note:$('#calnote').value});toast('排班已保存');await load()}catch(e){toast(e.message)}};$('#accountform').onsubmit=async e=>{e.preventDefault();try{await api('/api/admin/account',{name:$('#accountname').value,password:$('#accountpassword').value});toast('账号已启用，本人可自行修改密码');await load()}catch(e){toast(e.message)}};$$('[data-edit]').forEach(b=>b.onclick=()=>editTask(x.tasks.find(t=>t.id===b.dataset.edit),x.users));$('#auditbtn').onclick=async()=>{try{const x=await api('/api/admin/audit');showDialog(`<h2>操作日志</h2>${x.events.map(e=>`<div class="detail-event">${stamp(e.at)} · ${esc(e.actor)} · ${esc(e.action)}<br>${esc(e.detail)}</div>`).join('')||'<p class="muted">暂无记录</p>'}<button data-close class="stack">关闭</button>`,true)}catch(e){toast(e.message)}}}
function editTask(t,users){
 const activeRule=t.rule==='daily'&&t.exclude_weekends===true?'daily-weekdays':t.rule;
 const choices=(names,key)=>`<div class="checklist">${users.filter(u=>u.active).map(u=>`<label><input type="checkbox" name="${key}" value="${esc(u.key)}" ${names.includes(u.key)?'checked':''}>${esc(u.name)}</label>`).join('')}</div>`;showDialog(`<form id="taskform"><h2>编辑点检项目</h2><label>项目名称</label><input id="taskname" required maxlength="100" value="${esc(t.name)}"><div class="formgrid"><div><label>区域</label><input id="taskarea" value="${esc(t.area)}" required></div><div><label>最晚完成时间</label><input id="taskdeadline" type="time" required value="${t.deadline}"></div></div><label>启用状态</label><select id="taskenabled"><option value="true" ${t.enabled!==false?'selected':''}>启用</option><option value="false" ${t.enabled===false?'selected':''}>停用</option></select><label>点检频率</label><select id="taskrule">${[['daily','每天'],['daily-weekdays','周一至周五'],['workday','仅工作日'],['semimonthly','每月上、下半月各一次'],['weekly','每周固定日期'],['monthly','每月固定日期'],['rotation_clean','轮值工作日打扫'],['rotation_handover','轮值交接']].map(([v,n])=>`<option value="${v}" ${activeRule===v?'selected':''}>${n}</option>`).join('')}</select><p class="small muted">周一至周五按自然星期生成，遇节假日不顺延。</p><div class="formgrid"><div><label>每周日期（1=周一，7=周日）</label><input id="taskweekdays" placeholder="如：2,4" value="${(t.weekdays||[0]).map(x=>x+1).join(',')}"></div><div><label>每月日期（逗号分隔）</label><input id="taskdays" placeholder="如：1,15" value="${(t.days||[1]).join(',')}"></div><div><label>轮值周期（周）</label><input id="taskcycle" type="number" min="1" max="52" value="${t.cycle||3}"></div><div><label>轮值起点（周一）</label><input id="taskanchor" type="date" value="${t.anchor||'2026-10-05'}"></div></div><label>周检 / 月检遇休息日处理</label><select id="taskshift"><option value="next" ${t.shift!=='previous'?'selected':''}>顺延至下一个工作日</option><option value="previous" ${t.shift==='previous'?'selected':''}>提前至前一个工作日</option></select><p class="small muted">半月任务在每月上、下半月各完成一次，完成前每天显示。周日期、月日期、轮值参数，仅在对应频率下使用。</p><label>工作日授权人员（任意一人提交即可）</label>${choices(t.workers,'workers')}<label>休息日授权人员</label>${choices(t.off_workers,'off_workers')}<div class="row stack"><button type="button" data-close>取消</button><button class="primary">保存项目</button></div></form>`,true);$('#taskform').onsubmit=async e=>{e.preventDefault();
  const frequency=$('#taskrule').value,weekdaysOnly=frequency==='daily-weekdays';
  try{await api('/api/admin/task',{id:t.id,name:$('#taskname').value,area:$('#taskarea').value,deadline:$('#taskdeadline').value,enabled:$('#taskenabled').value==='true',rule:weekdaysOnly?'daily':frequency,...(weekdaysOnly||t.exclude_weekends===true?{exclude_weekends:weekdaysOnly}:{}),weekdays:$('#taskweekdays').value.split(/[,，]/).map(x=>Number(x.trim())-1),days:$('#taskdays').value.split(/[,，]/).map(x=>Number(x.trim())),cycle:Number($('#taskcycle').value),anchor:$('#taskanchor').value,shift:$('#taskshift').value,workers:$$('input[name=workers]:checked').map(c=>c.value),off_workers:$$('input[name=off_workers]:checked').map(c=>c.value)});closeDialog();toast('项目已保存，历史记录保持原内容');await load()}catch(e){toast(e.message)}
 };
}
async function autoRefresh(){
 if(!me||me.force_change||document.hidden||!['tasks','overview','report'].includes(page))return;
 if(lastProgressRead&&performance.now()-lastProgressRead>90000){markProgressStale();syncStatus('上次更新 '+lastLoadedAt+' · 待同步')}
 if($('#dialog').open||refreshBusy||isEditing()||renderReport.exportBusy||renderReport.printBusy)return;
 refreshBusy=true;
 try{const loaded=await load(true);if(!loaded)return;if(!DEMO_MODE&&'Notification' in window&&Notification.permission==='granted'){
  for(const row of rows.filter(r=>r.status==='已超时')){const key=appStorageKey('notified:'+me.user_key+':'+row.instance_id+':'+row.due);if(!sessionStorage.getItem(key)){new Notification('点检超时未完成',{body:`${row.area} · ${row.name}\n待执行人员：${row.workers.join('、')}`});sessionStorage.setItem(key,'1')}}
 }}catch{}finally{refreshBusy=false}
}
setInterval(autoRefresh,30000);
window.addEventListener('pageshow',event=>{if(event.persisted){markProgressStale();autoRefresh()}});
window.addEventListener('offline',()=>{markProgressStale();connectionNotice('网络可能已断开，列表为上次记录，状态待同步。照片草稿保留，网络恢复后会重新读取。')});
window.addEventListener('online',()=>{if(!me&&$('#reconnect')){bootstrap();return}connectionNotice('检测到网络变化，可以刷新进度；照片草稿仍保留。');autoRefresh()});
if(typeof document.addEventListener==='function')document.addEventListener('visibilitychange',()=>{if(!document.hidden){if(!me&&$('#reconnect')){bootstrap();return}refreshBackgroundStatus().catch(()=>{});resumeBackgroundSubmissions();autoRefresh()}});
bootstrap();

function personNames(keys,users){return keys.map(k=>users.find(u=>u.key===k)?.name||k).join('、')}
function roleLabel(u){return [u.admin?'管理员':'',u.observer?'全员进度查看':'',u.people_manager?'人员管理':''].filter(Boolean).join(' / ')||'点检操作人员'}
function renderPeople(x){const active=x.users.filter(u=>u.active);$('#content').innerHTML=`<div class="hero row personnel-hero"><div><h2>班组人员由你维护</h2><p class="muted small">新增、改姓名、重置密码、调整查看权限和任务分配。移除账号后保留历史照片及点检记录。</p></div><button id="addperson" class="primary">＋ 新增人员</button></div><div class="toolbar"><input id="personsearch" placeholder="搜索姓名、工号、部门"><select id="personstatus"><option value="active">在岗人员 · ${active.length}人</option><option value="all">全部人员（含已移除）</option><option value="removed">已移除人员</option></select></div><section class="panel tablewrap"><table><thead><tr><th>姓名 / 工号</th><th>权限</th><th>负责项目</th><th>状态</th><th>操作</th></tr></thead><tbody id="personlist"></tbody></table></section><div class="footer">使用工号登录，新增人员必须填写唯一工号。初始密码默认为123456，可另行设置。恢复人员后，按实际需要重新分配点检任务。</div>`;function render(){const query=$('#personsearch').value.trim(),state=$('#personstatus').value,users=x.users.filter(u=>(!query||`${u.name} ${u.employee_no} ${u.department}`.includes(query))&&(state==='all'||(state==='active'?u.active:!u.active)));$('#personlist').innerHTML=users.map(u=>{const count=x.tasks.filter(t=>t.enabled!==false&&(t.workers.includes(u.key)||t.off_workers.includes(u.key))).length;const protectedAccount=!me.admin&&u.key!==me.user_key&&(u.admin||u.approver||u.people_manager);return `<tr><td><b>${esc(u.name)}</b><div class="small muted">${esc(u.employee_no||"未提供工号")} ${u.department?"· "+esc(u.department):""}</div></td><td>${esc(roleLabel(u))}</td><td>${count}项</td><td><span class="badge ${u.active?'':'gray'}">${u.active?'在岗':'已移除'}</span></td><td><div class="personbuttons">${protectedAccount?'<span class="muted small">由全部权限管理员维护</span>':`<button data-personedit="${u.key}">编辑</button>${u.active?`<button data-personassign="${u.key}">分配项目</button><button class="danger" data-personremove="${u.key}" ${u.key===me.user_key?'disabled':''}>删除</button>`:`<button data-personrestore="${u.key}">恢复账号</button>`}`}</div></td></tr>`}).join('')||'<tr><td colspan="5" class="muted">没有符合条件的人员。</td></tr>';$$('[data-personedit]').forEach(b=>b.onclick=()=>editPerson(x.users.find(u=>u.key===b.dataset.personedit)));$$('[data-personassign]').forEach(b=>b.onclick=()=>assignPerson(x.users.find(u=>u.key===b.dataset.personassign),x));$$('[data-personremove]').forEach(b=>b.onclick=()=>removePerson(x.users.find(u=>u.key===b.dataset.personremove),x));$$('[data-personrestore]').forEach(b=>b.onclick=async()=>{try{await api('/api/admin/person-restore',{key:b.dataset.personrestore});toast('人员已恢复，请按需分配任务');await load()}catch(e){toast(e.message)}})}$('#personsearch').oninput=render;$('#personstatus').onchange=render;$('#addperson').onclick=()=>editPerson(null);render()}
function editPerson(u){showDialog(`<form id="personform"><h2>${u?'编辑人员':'新增人员'}</h2><label>姓名 *</label><input id="personname" required maxlength="30" value="${esc(u?.name||'')}" placeholder="请输入人员姓名"><div class="formgrid"><div><label for="personempno">工号 / 登录账号 *</label><input id="personempno" required inputmode="numeric" pattern="[0-9]+" maxlength="32" value="${esc(u?.employee_no||'')}"></div><div><label>部门（可选）</label><input id="persondept" maxlength="60" value="${esc(u?.department||'')}"></div></div><label>${u?'重置密码（留空保持原密码）':'初始密码'}</label><input id="personpassword" type="password" minlength="6" maxlength="128" value="${u?'':'123456'}" autocomplete="new-password"><div class="checklist stack"><label><input id="personadmin" type="checkbox" ${u?.admin?'checked':''} ${me.admin?'':'disabled'}>全部管理权限</label><label><input id="personobserver" type="checkbox" ${u?.observer?'checked':''} ${me.admin?'':'disabled'}>查看全员点检进度</label><label><input id="personmanager" type="checkbox" ${u?.people_manager?'checked':''} ${me.admin?'':'disabled'}>人员管理权限</label></div><p class="muted small">未勾选权限也可以完成分配给自己的点检。</p><div class="row stack"><button type="button" data-close>取消</button><button class="primary">保存人员</button></div></form>`);$('#personform').onsubmit=async e=>{e.preventDefault();const button=e.target.querySelector('.primary');button.disabled=true;try{const result=await api('/api/admin/person',{key:u?.key,name:$('#personname').value,employee_no:$('#personempno').value,department:$('#persondept').value,password:$('#personpassword').value,admin:$('#personadmin').checked,observer:$('#personobserver').checked,people_manager:$('#personmanager').checked});closeDialog();toast('人员已保存');if(result.self_changed){me=await api('/api/me');shell();page=me.admin||me.people_manager?'people':'tasks'}await load()}catch(e){toast(e.message)}finally{button.disabled=false}}}
function removePerson(u,x){const affected=x.tasks.filter(t=>t.workers.includes(u.key)||t.off_workers.includes(u.key));showDialog(`<form id="removeform"><h2>删除人员：${esc(u.name)}</h2><p>删除后该人员不能登录，历史点检记录、照片和原署名仍保留。</p><p class="muted small">涉及 ${affected.length}个项目。多人共用的项目可以由其他原有人员继续负责；只有此人负责的项目必须指定接替人。</p><label>接替人员</label><select id="replacement"><option value="">不新增接替人，保留其他原有人员</option>${x.users.filter(p=>p.active&&p.key!==u.key).map(p=>`<option value="${p.key}">${esc(p.name)}</option>`).join('')}</select>${affected.length?`<div class="affected-list">${affected.map(t=>`<div>${esc(t.name)}</div>`).join('')}</div>`:''}<div class="row stack"><button type="button" data-close>取消</button><button class="primary danger">确认删除人员</button></div></form>`);$('#removeform').onsubmit=async e=>{e.preventDefault();try{await api('/api/admin/person-remove',{key:u.key,replacement:$('#replacement').value});closeDialog();toast('人员已移除，历史记录保留');await load()}catch(e){toast(e.message)}}}
function assignPerson(u,x){const ts=x.tasks.filter(t=>t.enabled!==false);showDialog(`<form id="assignform"><h2>分配点检项目 · ${esc(u.name)}</h2><p class="muted small">勾选后加入该项目的授权人员，多人共用的任务仍由任意一人完成即可。工作日任务不在休息日生成。</p><div class="tablewrap"><table><thead><tr><th>项目</th><th>工作日</th><th>休息日</th></tr></thead><tbody>${ts.map(t=>`<tr><td>${esc(t.name)}</td><td><input class="assigncheck" type="checkbox" data-assign-id="${t.id}" data-group="workers" ${t.workers.includes(u.key)?'checked':''}></td><td><input class="assigncheck" type="checkbox" data-assign-id="${t.id}" data-group="off_workers" ${t.off_workers.includes(u.key)?'checked':''}></td></tr>`).join('')}</tbody></table></div><div class="row stack"><button type="button" data-close>取消</button><button class="primary">保存项目分配</button></div></form>`,true);$('#assignform').onsubmit=async e=>{e.preventDefault();const assignments=ts.map(t=>{const out={id:t.id};for(const group of ['workers','off_workers']){const selected=$(`#assignform input[data-assign-id="${t.id}"][data-group="${group}"]`).checked;out[group]=t[group].filter(k=>k!==u.key);if(selected)out[group].push(u.key)}return out});const b=e.target.querySelector('.primary');b.disabled=true;try{await api('/api/admin/person-assign',{key:u.key,assignments});closeDialog();toast('项目分配已保存');await load()}catch(e){toast(e.message)}finally{b.disabled=false}}}

