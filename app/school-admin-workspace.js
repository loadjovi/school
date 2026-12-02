(()=>{
 if(window.__schoolAdminWorkspace)return;
 window.__schoolAdminWorkspace=true;
 const groups={home:['工作首頁','先查看待辦，或選擇要辦理的工作。'],attendance:['出勤與請假','先選擇要處理的工作：一般課程點名、訓練點名、缺席追蹤或紀錄修正。'],accounts:['帳號管理','啟用老師、核准家長綁定，或設定校方查詢帳號。'],courses:['課表與行事曆','管理固定課表、停復課、併班及加練／寒暑訓等訓練課程。'],uniformAdmin:['團服與活動','管理團服，以及演出、比賽、快閃、交流與聯演活動。'],records:['操作紀錄','查詢資料異動及校方帳號使用紀錄。'],settings:['平台設定','調整通知、網站名稱與外觀。'],privateLookup:['個課紀錄查詢','依學生、日期與狀態查詢完整預約及異動紀錄。'],grades:['成績與練習','查看全體學生學期 20 分，或追蹤每月自主練習明細。']};
 Object.assign(groups,{financeAdmin:['財務核帳','核對款項、處理補退款，管理收款帳戶與財務通知。'],lineNotice:['LINE 通知中心','選擇通知對象，預覽後發送訊息。'],feeCollections:['收費與核帳','查看收費專案、繳費進度與核帳紀錄。']});
 const workspaceServices={finance:{group:'financeAdmin',frameId:'awFinanceServiceFrame',path:'/uniform-event-admin.html',title:'財務核帳'},line:{group:'lineNotice',frameId:'awLineServiceFrame',path:'/line-announcement.html',title:'LINE 通知中心'},fees:{group:'feeCollections',frameId:'awFeesServiceFrame',path:'/fee-collections.html',title:'收費與核帳'}};
 const accountTasks={
  pending:{title:'家長申請審核',description:'核對申請人與學生主檔，確認後再核准綁定。',steps:['核對申請','選擇學生','核准或退回']},
  families:{title:'家長綁定查詢／修正',description:'查詢每位學生的家長 Gmail，必要時修正錯誤綁定。',steps:['搜尋學生','核對 Gmail','儲存修正']},
  teachers:{title:'老師帳號',description:'新增、啟用或停用老師，並設定一般老師或個課限定。',steps:['新增或找到老師','設定帳號類型','儲存資料']},
  school:{title:'校方查詢帳號',description:'設定可查看出缺勤與學生資料的學校 Gmail。',steps:['輸入 Gmail','儲存名單','請對方重新登入']}
 };
 const rootGroups={schoolAccessAdmin:'accounts',teacherAdmin:'accounts',parentBindingStats:'accounts',parentBindingCorrection:'accounts',adminAttendanceAssistRoot:'attendance',adminSchoolCorrection:'attendance',schoolAccessAudit:'records',schoolAdminActivity:'records',teacherLoginAudit:'records',brandingAdminPanel:'settings'};
 const shortcuts=[['attendance','出勤與請假','代點名、查看請假與缺席'],['students','學生管理','新增學生、調整團別'],['courses','課表與行事曆','排課、停課與加練'],['privateLookup','個課紀錄查詢','找預約、完課與改期紀錄'],['uniformAdmin','團服與活動','處理團服申請、管理活動'],['accounts','帳號管理','核准家長、管理老師帳號'],['grades','成績與練習','查看成績與自主練習']];
 const jobIcons={attendance:'📋',students:'👥',courses:'📅',privateLookup:'🎻',uniformAdmin:'🎽',accounts:'🔑',grades:'📊',finance:'💰'};
 function homeJobs(primary){
  const jobs=shortcuts.filter(([key])=>['attendance','uniformAdmin'].includes(key)===primary);
  if(primary&&state.me?.capabilities?.financeVerifier===true)jobs.push(['finance','財務核帳','核帳、補退款、帳戶與通知']);
  return jobs.map(([key,title,desc])=>`<button type="button" ${key==='finance'?'data-workspace-tool="finance"':`data-workspace-action="${key}"`}><span class="aw-job-icon" aria-hidden="true">${jobIcons[key]}</span><span class="aw-job-copy"><b>${title}</b><small>${desc}</small></span></button>`).join('');
 }
 const guideTasks={parents:['核准家長帳號','accounts','① 找到待審申請 → ② 核對學生 → ③ 核准綁定'],students:['新增或調整學生','students','① 找到學生或新增資料 → ② 填寫異動內容 → ③ 儲存並核對'],cancel:['設定停課','schoolSchedule','① 選課程並按停課 → ② 選停課日期 → ③ 填寫原因並確認'],uniform:['處理團服申請','uniformAdmin','① 選團 T 或比賽服 → ② 進入家長申請 → ③ 依付款與領取進度處理'],event:['建立活動','activitySettings','① 選活動類型 → ② 填日期、團別與內容 → ③ 核對家長顯示設定']};
 const scopeKey=()=>{let school=state.me?.schoolId||'';try{school=school||sessionStorage.getItem('school_context_id')||''}catch{}return String(state.me?.email||'')+'|'+String(school)};
 const guideKey=()=> 'school-admin-guide:'+scopeKey();
 // Treat the day as Asia/Taipei, regardless of the administrator's device timezone.
 function taipeiClock(now=new Date()){
  const values=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(now).map(part=>[part.type,part.value]));
  return {date:[values.year,values.month,values.day].join('-'),minute:Number(values.hour)*60+Number(values.minute)};
 }
 // Counts are based on the existing daily-followup API, not synthetic alerts.
 // Only school-teacher acknowledgement resolves an absence alert; original attendance remains unchanged.
 function attendanceTodoCounts(report,now=new Date()){
  const clock=taipeiClock(now);
  if(!report||report.date!==clock.date)return {absent:0,unmarked:0};
  const groupTypes=new Set(['section','ensemble','comprehensive']);
  const absent=(Array.isArray(report.items)?report.items:[]).filter(row=>row.status==='absent'&&groupTypes.has(row.classType)&&row.followup?.state!=='acknowledged').length;
  const unmarked=(Array.isArray(report.courseSummary)?report.courseSummary:[]).filter(course=>{
   if(course.scheduleStatus!=='active'||!(Number(course.expected)>0)||Number(course.recorded)>=Number(course.expected))return false;
   // A missing/unspecified lesson end time is not sufficient evidence of lateness.
   const match=String(course.time||'').match(/[–—~～-]\s*(\d{1,2}):(\d{2})\s*$/);
   if(!match)return false;
   const end=Number(match[1])*60+Number(match[2]);
   return Number(match[1])<24&&Number(match[2])<60&&clock.minute>=end;
  }).length;
  return {absent,unmarked};
 }
 const taskScopeKey=()=>scopeKey()+'|'+taipeiClock().date;
 let summary={key:'',loading:false,loadedAt:0,uniform:null,family:null,attendance:null,error:false};
 function guideDismissed(){try{return localStorage.getItem(guideKey())==='done'}catch{return false}}
 async function loadTasks(force=false){
  if(state.me?.role!=='admin'||summary.loading)return;
  const key=taskScopeKey(),date=taipeiClock().date;
  if(!force&&summary.key===key&&Date.now()-summary.loadedAt<60000)return;
  summary={key,loading:true,loadedAt:0,uniform:null,family:null,attendance:null,error:false};organize();
  const sources=[
   ['uniform',api('/api/uniform-events/requests')],
   ...(state.me?.capabilities?.financeVerifier===true?[['family',api('/api/uniform-events/family-registration')]]:[]),
   ['attendance',api('/api/daily-followup?date='+encodeURIComponent(date))]
  ];
  const results=await Promise.allSettled(sources.map(async([name,request])=>{
   const value=await request;
   if(state.me?.role==='admin'&&taskScopeKey()===key){
    if(name==='uniform')summary.uniform=Array.isArray(value?.items)?value.items:null;
    if(name==='family')summary.family=Array.isArray(value?.items)?value.items:null;
    if(name==='attendance')summary.attendance=value?.date===date?value:null;
    organize();
   }
   return value;
  }));
  if(state.me?.role!=='admin'||taskScopeKey()!==key){summary.loading=false;return}
  const values=Object.fromEntries(sources.map(([name],index)=>[name,results[index].status==='fulfilled'?results[index].value:null]));
  summary.uniform=Array.isArray(values.uniform?.items)?values.uniform.items:null;
  summary.family=Array.isArray(values.family?.items)?values.family.items:null;
  summary.attendance=values.attendance?.date===date?values.attendance:null;
  summary.error=results.some(result=>result.status==='rejected')||!summary.attendance||summary.uniform===null||(sources.some(([name])=>name==='family')&&summary.family===null);
  summary.loading=false;summary.loadedAt=Date.now();organize();
 }
 window.refreshSchoolAdminTodos=async function(){await loadTasks(true)};
 function todoHtml(){
  const rows=[],waiting=[],pending=(state.registrations||[]).filter(row=>String(row.status||'pending')==='pending').length;
  if(pending)rows.push(['parents','家長綁定待審',pending,'筆']);
  if(summary.attendance){
   const counts=attendanceTodoCounts(summary.attendance);
   if(counts.absent)rows.push(['absent','學校老師尚未知悉的缺席（今日）',counts.absent,'筆']);
   if(counts.unmarked)rows.push(['unmarked','老師尚未完成點名（今日已下課）',counts.unmarked,'堂']);
  }
  for(const [kind,label,key] of [['regularUniform','團 T 申請待審','tshirt'],['competitionUniform','比賽服申請待審','competition']]){
   const count=summary.uniform?.filter(x=>x.kind===kind&&x.status==='PENDING').length||0;if(count)rows.push([key,label,count,'筆']);
  }
  const competitionPayment=summary.uniform?.filter(x=>x.kind==='competitionUniform'&&x.acquisition==='PURCHASE'&&x.status==='APPROVED'&&['','AWAITING_TRANSFER'].includes(String(x.paymentStatus||''))&&Number.isSafeInteger(x.amount)&&x.amount>0).length||0;
  if(competitionPayment)waiting.push(['competitionPayment','比賽服買斷｜待家長匯款',competitionPayment,'筆']);
  if(state.me?.capabilities?.financeVerifier===true&&summary.uniform!==null&&summary.family!==null){
   const count=(summary.uniform?.filter(x=>!['CANCELLED','FULFILLED'].includes(x.status)&&['REPORTED_UNVERIFIED','ADJUSTMENT_REQUIRED','SUPPLEMENT_REPORTED','REFUND_REQUESTED'].includes(x.paymentStatus)).length||0)+(summary.family?.filter(x=>x.registrationStatus==='REGISTERED'&&['REPORTED_UNVERIFIED','ADJUSTMENT_REQUIRED','SUPPLEMENT_REPORTED','REFUND_REQUESTED'].includes(x.paymentStatus)).length||0);
   if(count)rows.push(['finance','匯款待核帳',count,'筆']);
  }
  const item=([key,label,count,unit],wait=false)=>`<button type="button" class="aw-todo${wait?' aw-todo-waiting':''}" data-admin-todo="${key}"><span>${label}</span><b>${count} ${unit}</b><span aria-hidden="true">›</span></button>`;
  return rows.map(row=>item(row)).join('')+(waiting.length?`<div class="aw-waiting"><h3>等待家長處理</h3>${waiting.map(row=>item(row,true)).join('')}</div>`:'')+(summary.loading?'<p role="status">正在更新待辦，其他功能可先使用。</p>':summary.error?'<p class="notice" role="status">部分待辦暫時無法讀取，請按「更新」重試。</p>':summary.loadedAt&&!rows.length&&!waiting.length?'<p class="notice">目前沒有待處理事項，可從下方選擇工作。</p>':'');
 }
 function mountGuide(main){
  const key=state.adminGuideTask,candidate=guideTasks[key],expected={parents:'admin',students:'students',cancel:'schoolSchedule'}[key],task=candidate&&state.page===expected&&(key!=='parents'||state.adminWorkspaceSection==='accounts')?candidate:null;let panel=document.getElementById('adminTaskGuide');
  if(!task){panel?.remove();return}
  if(!panel){panel=document.createElement('aside');panel.id='adminTaskGuide';panel.className='aw-task-guide';main.prepend(panel)}
  const html=`<div><b>${task[0]}</b><p>${task[2]}</p></div><button type="button" data-admin-guide-close>關閉提示</button>`;if(panel.innerHTML!==html)panel.innerHTML=html;
 }
 const privateLookup={studentId:"",month:"",status:"all",items:[],busy:false,queried:false,error:"",roster:[],rosterLoading:false,rosterLoaded:false,rosterError:""};
 const htmlSafe=value=>String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 function privateLookupHtml(){
   // Admin student roster is loaded into state.master by loadAdmin(); state.students
   // can remain empty when entering the workspace through a different route.
   const students=(privateLookup.roster.length?privateLookup.roster:
     Array.isArray(state.master)&&state.master.length?state.master:
     Array.isArray(state.students)?state.students:[]);
   const select=students.filter(x=>x&&String(x.studentId||x.studentNo||x.rowKey||"").trim()).map(x=>{
     const id=String(x.studentId||x.studentNo||x.rowKey||"").trim();
     return '<option value="'+htmlSafe(id)+'" '+(id===privateLookup.studentId?'selected':'')+'>'+htmlSafe(x.name||x.studentName||id)+'｜'+htmlSafe(id)+'</option>';
   }).join('');
   const rosterNote=privateLookup.rosterLoading?'<p role="status">正在載入學生名單…</p>':
     privateLookup.rosterError?'<p role="alert">學生名單載入失敗：'+htmlSafe(privateLookup.rosterError)+' <button type="button" data-lookup-roster-retry>重新載入學生名單</button></p>':
     '<small>學生名單：'+students.length+' 位'+(students.length?'':'。若仍顯示 0，請按「重新載入學生名單」。')+'</small>';
   const filtered=privateLookup.items.filter(x=>privateLookup.status==="all"||x.workflowStatus===privateLookup.status);
   const rows=filtered.map(x=>{
     const history=Array.isArray(x.scheduleHistory)?x.scheduleHistory:[];
     const steps=history.map(z=>'<li>'+htmlSafe(JSON.stringify(z))+'</li>').join('');
     return '<article class="card" style="margin-top:10px;padding:14px"><b>'+htmlSafe(x.lessonDate)+' '+htmlSafe(x.startTime)+'～'+htmlSafe(x.endTime)+'</b> <span>'+htmlSafe(x.workflowStatus)+'</span>'+
       '<div>授課老師：'+htmlSafe(x.teacherName||"—")+'（'+htmlSafe(x.teacher||"—")+'）</div>'+
       '<div>預約編號：<code>'+htmlSafe(x.lessonId)+'</code></div>'+
       '<div>建立：'+htmlSafe(x.scheduledAt||x.createdAt||"—")+'｜建立者：'+htmlSafe(x.scheduledBy||"—")+'</div>'+
       '<div>改期：'+Number(x.rescheduleCount||0)+' 次｜最後異動：'+htmlSafe(x.rescheduledAt||x.updatedAt||"—")+'</div>'+
       (x.cancelledAt?'<div>取消時間：'+htmlSafe(x.cancelledAt)+'｜原因：'+htmlSafe(x.cancelReason)+'</div>':"")+
       (history.length?'<details><summary>查看原預約／改期紀錄（'+history.length+' 筆）</summary><ol>'+steps+'</ol></details>':"")+'</article>';
   }).join('');
   return '<section class="card" style="margin:12px 0"><h2>🔎 個課紀錄查詢（唯讀）</h2><p>可查所有日期的預約，包括已約、已完課、已改期及已取消。查詢不會更動原始課程，也不會寄送通知。</p>'+
     '<label for="awLessonStudent">學生（必選）</label><div><button type="button" data-lookup-roster-retry>重新載入學生名單</button></div>'+rosterNote+'<select id="awLessonStudent" style="width:100%"><option value="">請選擇學生</option>'+select+'</select>'+
     '<label for="awLessonMonth">月份（可留空查全部）</label><input id="awLessonMonth" type="month" value="'+htmlSafe(privateLookup.month)+'" style="width:100%">'+
     '<label for="awLessonStatus">狀態</label><select id="awLessonStatus" style="width:100%">'+
       [['all','全部'],['scheduled','已預約'],['awaiting_parent','待家長確認'],['completed','已完成'],['cancelled','已取消'],['issue','有問題']].map(([v,n])=>'<option value="'+v+'" '+(privateLookup.status===v?'selected':'')+'>'+n+'</option>').join('')+
     '</select><button type="button" data-lookup-private-run '+(privateLookup.busy?'disabled':'')+'>'+(privateLookup.busy?'查詢中…':'查詢個課紀錄')+'</button>'+
     (privateLookup.error?'<p role="alert">'+htmlSafe(privateLookup.error)+'</p>':"")+
     (privateLookup.queried?'<p>共取得 '+privateLookup.items.length+' 筆紀錄，篩選後 '+filtered.length+' 筆。'+(privateLookup.items.length>=150?'最多顯示 150 筆；建議指定月份縮小範圍。':'')+'</p>'+ (rows||'<p>這個條件查無紀錄；請核對學生或改為「全部月份」。</p>'):'')+
     '</section>';
 }
 async function lookupPrivateLessons(){
   const root=document.getElementById("schoolAdminWorkspace"), studentId=root?.querySelector("#awLessonStudent")?.value||"";
   if(!studentId){privateLookup.error="請先選擇學生，若名單空白請按重新載入。";organize();return;}
   if(state.me?.role!=="admin"||!studentId)return;
   privateLookup.studentId=studentId;privateLookup.month=root.querySelector("#awLessonMonth")?.value||"";
   privateLookup.status=root.querySelector("#awLessonStatus")?.value||"all";
   privateLookup.busy=true;privateLookup.error="";privateLookup.queried=false;organize();
   try{
     const q="?studentId="+encodeURIComponent(studentId)+(privateLookup.month?"&month="+encodeURIComponent(privateLookup.month):"");
     const data=await api("/api/private-lesson"+q);
     if(state.me?.role!=="admin"||privateLookup.studentId!==studentId)return;
     privateLookup.items=Array.isArray(data.items)?data.items:[];privateLookup.queried=true;
   }catch(e){privateLookup.error=e.message||"查詢失敗"}
   finally{privateLookup.busy=false;organize()}
 }
 async function reloadPrivateLookupRoster(){
   if(state.me?.role!=="admin"||privateLookup.rosterLoading)return;
   privateLookup.rosterLoading=true;privateLookup.rosterError="";organize();
   try{
     const data=await api("/api/student-master");
     if(state.me?.role!=="admin")return;
     if(!Array.isArray(data.items))throw Error("學生名單回傳格式異常");
     privateLookup.roster=data.items;privateLookup.rosterLoaded=true;
     state.master=data.items;
     if(!data.items.length)privateLookup.rosterError="後端回傳 0 位學生，請確認目前學校／帳號的資料範圍";
   }catch(err){privateLookup.rosterLoaded=true;privateLookup.rosterError=String(err.message||err)}
   finally{privateLookup.rosterLoading=false;organize()}
 }
 document.addEventListener("click",event=>{
   if(event.target.closest?.("[data-lookup-private-run]")){event.preventDefault();lookupPrivateLessons()}
   if(event.target.closest?.("[data-lookup-roster-retry]")){event.preventDefault();reloadPrivateLookupRoster()}
 });
 document.addEventListener("change",event=>{if(event.target.id==="awLessonStatus"){privateLookup.status=event.target.value;organize()}});
 const previousNav=nav;
 nav=function(){if(state.me?.role!=='admin')return previousNav();const section=({tasks:'home',more:'settings'})[state.adminWorkspaceSection]||state.adminWorkspaceSection||'home',current=state.page==='admin'&&['records','settings'].includes(section)?section:'home';return `<nav class="nav aw-bottom" aria-label="手機後台導覽">${[['home','工作首頁'],['records','操作紀錄'],['settings','平台設定']].map(([key,label])=>`<button type="button" data-workspace-group="${key}" ${current===key?'aria-current="page"':''}>${label}</button>`).join('')}</nav>`};
 const inScope=()=>typeof state!=='undefined'&&state.me?.role==='admin'&&state.page==='admin'&&!state.teacherAdminOpen&&!window.__roleModuleBootstrap&&!(window.__roleLoaderActive&&window.__roleModulesReady!==true);
 function schoolServiceAllowed(service){
  const capabilities=state.me?.capabilities||{};
  return state.me?.role==='admin'&&(service==='finance'?capabilities.financeVerifier===true:service==='fees'?!!capabilities.feeCollections:service==='line'?!!(capabilities.lineRoleMenus||capabilities.lineAccount):false);
 }
 // Make LINE requests with the same credential as the verified top-level shell.
 // Never pass a credential into the embedded page or accept caller-supplied headers.
 window.schoolLineWorkspaceRequest=async function(frameWindow,path,options={}){
  const frame=document.getElementById(workspaceServices.line.frameId);
  const school=state.me?.schoolId,token=state.token,scope=scopeKey();
  const storedSchool=sessionStorage.getItem('school_context_id'),storedRole=sessionStorage.getItem('role_context');
  const matches=()=>frame&&frame.contentWindow===frameWindow&&document.getElementById(workspaceServices.line.frameId)===frame&&frame.dataset.workspaceScope===scope&&scopeKey()===scope&&state.token===token&&state.me?.schoolId===school&&schoolServiceAllowed('line')&&sessionStorage.getItem('school_context_id')===storedSchool&&sessionStorage.getItem('role_context')===storedRole;
  const deny=status=>{throw Object.assign(Error('無法驗證本校 LINE 通知中心'),{status})};
  if(!matches()||!/^[a-z0-9-]{2,60}$/.test(school||'')||storedSchool&&storedSchool!==school||storedRole&&storedRole!=='schoolAdmin')return deny(403);
  let frameUrl;
  try{frameUrl=new URL(frameWindow.location.href)}catch{return deny(403)}
  if(frameUrl.origin!==location.origin||frameUrl.pathname!==workspaceServices.line.path||frameUrl.searchParams.get('workspaceSchool')!==school)return deny(403);
  if(!token)return deny(401);
  const method=options.method||'GET';
  const allowed=path==='/api/me'||path==='/api/config'?['GET']:
    path==='/api/line/announcements'?['GET','POST']:
    path==='/api/line/settings'?['GET','POST','PATCH','DELETE']:
    path==='/api/line/school-account'?['GET','POST','DELETE']:
    path==='/api/line/tenant-login/'+school+'/start'?['POST']:[];
  if(!allowed.includes(method)||options.body!==undefined&&(method==='GET'||typeof options.body!=='string'))return deny(403);
  const browserGoogleProof=path==='/api/me'&&method==='GET'&&options.requireBrowserGoogleSession===true;
  if(browserGoogleProof&&(state.me.authProvider!=='google'||token==='line-session'))return deny(403);
  const headers={'Content-Type':'application/json','X-Google-ID-Token':browserGoogleProof?'cookie-session':token,'X-School-Id':school,'X-Role-Context':'schoolAdmin'};
  const response=await fetch(path==='/api/me'?'/api/me?includeStudentProfiles=1':path,{method,headers,credentials:'same-origin',cache:'no-store',...(options.body===undefined?{}:{body:options.body})});
  const data=await response.json().catch(()=>({}));
  if(!matches()||!frameUrl||frameWindow.location.origin!==location.origin||frameWindow.location.pathname!==frameUrl.pathname)return deny(403);
  if(!response.ok)throw Object.assign(Error(data.error||'LINE 通知中心暫時無法使用'),{status:response.status});
  return data;
 };
 function uniformWorkspaceUrl(parameters={}){
  const query=new URLSearchParams({embedded:'school',workspaceService:'uniform',workspaceSchool:state.me?.schoolId||'',v:'20261201-shell-auth'});
  for(const [key,value] of Object.entries(parameters))if(!['embedded','workspaceService','workspaceSchool','v'].includes(key))query.set(key,String(value));
  return '/uniform-event-admin.html?'+query;
 }
 function uniformWorkspaceRequestAllowed(url,method){
  const plain={
   '/api/me':['GET'],'/api/students':['GET'],'/api/student-master':['GET'],'/api/student-parent-links':['GET'],
   '/api/uniform-events/config':['GET','POST','DELETE'],'/api/uniform-events/requests':['GET','PATCH'],
   '/api/uniform-events/receiving':['GET','POST'],'/api/uniform-events/inventory':['GET','POST'],
   '/api/uniform-events/available-stock':['POST'],'/api/uniform-events/fulfillment':['POST'],
   '/api/uniform-events/competition-direct-issue':['POST'],'/api/uniform-events/competition-master':['GET','POST'],
   '/api/uniform-events/competition-returns':['GET','POST'],'/api/uniform-events/tshirt-historical-size':['GET','PATCH'],
   '/api/uniform-events/tshirt-purchase-orders':['GET','POST']
  };
  const accountAvailability=url.pathname==='/api/uniform-events/uniform-payment-account'&&method==='GET'&&
   url.searchParams.getAll('view').length===1&&url.searchParams.get('view')==='availability'&&url.searchParams.getAll('kind').length===1&&/^(regularUniform|competitionUniform)$/.test(url.searchParams.get('kind')||'')&&[...url.searchParams].length===2;
  const methods=plain[url.pathname];
  if(!methods?.includes(method)){
   if(url.pathname==='/api/uniform-events/family-registration'){
    if(method!=='GET')return false;
   }else if(url.pathname==='/api/uniform-events/parent-loans'){
    if(!['GET','POST'].includes(method))return false;
   }else if(!accountAvailability)return false;
  }
  const entries=[...url.searchParams.entries()];
  if(!entries.length)return true;
  if(method!=='GET')return false;
  if(url.pathname==='/api/uniform-events/parent-loans')return entries.length===1&&url.searchParams.getAll('view').length===1&&url.searchParams.get('view')==='procurement';
  if(accountAvailability)return true;
  return false;
 }
 function financeWorkspaceRequestAllowed(url,method){
  const path=url.pathname,params=[...url.searchParams];
  if(path==='/api/uniform-events/dinner-payment-account'||path==='/api/uniform-events/field-trip-payment-account'){
   if(method==='POST')return params.length===0;
   return method==='GET'&&params.length===1&&params[0][0]==='activityId'&&params[0][1].length>0&&params[0][1].length<=120;
  }
  if(path==='/api/uniform-events/uniform-payment-account'){
   if(method==='POST')return params.length===0;
   return method==='GET'&&params.length===1&&params[0][0]==='kind'&&['regularUniform','competitionUniform'].includes(params[0][1]);
  }
  if(path==='/api/uniform-events/requests'&&method==='GET'&&params.length===1)return url.searchParams.get('view')==='payment-notifications';
  if(path==='/api/uniform-events/parent-loans'&&method==='GET')return params.length===1&&url.searchParams.get('view')==='procurement';
  if(params.length)return false;
  const routes={
   '/api/me':['GET'],'/api/students':['GET'],
   '/api/uniform-events/config':['GET','POST'],'/api/uniform-events/requests':['GET','PATCH'],
   '/api/uniform-events/family-registration':['GET','PATCH'],'/api/uniform-events/parent-loans':['POST'],
   '/api/uniform-events/payment-account-templates':['GET','POST'],'/api/uniform-events/prices':['GET','POST'],
   '/api/uniform-events/payment-resolution':['GET','PATCH'],'/api/uniform-events/uniform-transfer-report':['PATCH']
  };
  return routes[path]?.includes(method)===true;
 }
 // The top-level shell owns the credential. Each embedded workspace only
 // asks for an allowlisted request and never receives or stores the token.
 window.schoolUniformWorkspaceRequest=async function(frameWindow,path,options={}){
  const finance=document.getElementById('awFinanceServiceFrame')?.contentWindow===frameWindow&&!!frameWindow;
  const frameId=finance?'awFinanceServiceFrame':'awUniformFrame';
  const service=finance?'finance':'uniform';
  const frame=document.getElementById(frameId),me=state.me,school=me?.schoolId,token=state.token,scope=scopeKey();
  const identity=[me?.identityId||me?.email||'',me?.role||'',school||'',me?.authProvider||'',me?.activeContextKey||''].join('|');
  const matches=()=>frame&&document.getElementById(frameId)===frame&&frame.contentWindow===frameWindow&&frame.dataset.workspaceScope===scope&&
   (!finance||me?.capabilities?.financeVerifier===true)&&
   scopeKey()===scope&&state.me===me&&state.token===token&&[state.me?.identityId||state.me?.email||'',state.me?.role||'',state.me?.schoolId||'',state.me?.authProvider||'',state.me?.activeContextKey||''].join('|')===identity&&
   (sessionStorage.getItem('google_id_token')||'')===token&&sessionStorage.getItem('school_context_id')===school&&sessionStorage.getItem('role_context')==='schoolAdmin';
  const deny=(status,message='無法驗證本校團服與活動管理頁')=>{throw Object.assign(Error(message),{status})};
  if(!matches()||me?.role!=='admin'||!/^[a-z0-9-]{2,60}$/.test(school||''))return deny(403);
  if(!token){frame.src='about:blank';logout(false);renderLogin('登入已失效，請重新登入');return deny(401,'登入已失效，請重新登入')}
  let frameUrl,url;
  try{frameUrl=new URL(frameWindow.location.href);url=new URL(path,location.origin)}catch{return deny(403)}
  if(frameUrl.origin!==location.origin||frameUrl.pathname!=='/uniform-event-admin.html'||frameUrl.searchParams.getAll('embedded').length!==1||frameUrl.searchParams.get('embedded')!=='school'||
   frameUrl.searchParams.getAll('workspaceService').length!==1||frameUrl.searchParams.get('workspaceService')!==service||frameUrl.searchParams.getAll('workspaceSchool').length!==1||frameUrl.searchParams.get('workspaceSchool')!==school)return deny(403);
  if(typeof path!=='string'||path!==url.pathname+url.search||url.origin!==location.origin||url.hash)return deny(403);
  const method=String(options.method||'GET').toUpperCase();
  if(!(finance?financeWorkspaceRequestAllowed(url,method):uniformWorkspaceRequestAllowed(url,method)))return deny(403);
  if(method==='GET'&&options.body!==undefined)return deny(403);
  if(method!=='GET'){
   if(typeof options.body!=='string'||options.body.length>1000000)return deny(403);
   try{const body=JSON.parse(options.body);if(body===null||typeof body!=='object')return deny(403)}catch{return deny(403)}
  }
  const headers={'Content-Type':'application/json','X-Google-ID-Token':token,'X-School-Id':school,'X-Role-Context':'schoolAdmin'};
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),90000);let response;
  try{response=await fetch(url.pathname+url.search,{method,headers,credentials:'same-origin',cache:'no-store',redirect:'error',signal:controller.signal,...(options.body===undefined?{}:{body:options.body})})}
  finally{clearTimeout(timeout)}
  const data=await response.json().catch(()=>({}));
  let currentFrameUrl;try{currentFrameUrl=new URL(frameWindow.location.href)}catch{return deny(403)}
  if(!matches()||currentFrameUrl.href!==frameUrl.href)return deny(403,'登入範圍已變更；若剛才送出資料，請重新讀取紀錄確認結果');
  if(response.status===401){
   frame.src='about:blank';logout(false);renderLogin('登入已失效，請重新登入');
   return deny(401,'登入已失效，請重新登入');
  }
  if(!response.ok)throw Object.assign(Error(data.error||(finance?'財務資料暫時無法使用':'團服與活動資料暫時無法使用')),{status:response.status,code:data.code||''});
  return data;
 };
 function serviceEntryUrl(service,href){
  const config=workspaceServices[service];if(!config||!schoolServiceAllowed(service))return null;
  const url=new URL(config.path,location.origin),query=new URLSearchParams({embedded:'school',workspaceService:service,workspaceSchool:state.me.schoolId,v:service==='finance'?'20261202-finance-shell-auth':'20261128-admin-line-browser'});
  if(href){
   let source;try{source=new URL(href,location.origin)}catch{return null}
   if(source.origin!==location.origin||source.pathname!==config.path)return null;
   if(service==='line'&&source.searchParams.has('tab')){const tab=source.searchParams.get('tab');if(!['send','settings','account'].includes(tab))return null;query.set('tab',tab);}
   if(service==='line'&&['line_link','line_error','line_friend'].some(name=>source.searchParams.has(name))){
    const link=source.searchParams.get('line_link'),error=source.searchParams.get('line_error'),friend=source.searchParams.get('line_friend');
    if(query.get('tab')!=='account'||['line_link','line_error','line_friend'].some(name=>source.searchParams.getAll(name).length>1)||[link,error,friend].filter(Boolean).length>1)return null;
    if(source.searchParams.has('line_link')){if(link!=='confirm')return null;query.set('line_link',link)}
    if(source.searchParams.has('line_error')){if(!['configuration','authorization','verification','conflict'].includes(error))return null;query.set('line_error',error)}
    if(source.searchParams.has('line_friend')){if(!['checked','unavailable','mismatch'].includes(friend))return null;query.set('line_friend',friend)}
   }
   if(service==='finance'){
    if(source.searchParams.get('workspace')!=='finance')return null;
    const task=source.searchParams.get('task');if(task&&!['finance','accounts','notifications','activity-fees'].includes(task))return null;if(task)query.set('task',task);
   }
   if(source.searchParams.has('fromActivity')){
    const activity=source.searchParams.get('fromActivity');
    if(service!=='line'||!/^(calendarActivity|fieldTrip|yearEndDinner):[A-Za-z0-9_-]{1,80}$/.test(activity||'')||source.searchParams.get('activitySchool')!==state.me.schoolId)return null;
    query.set('fromActivity',activity);query.set('activitySchool',state.me.schoolId);query.set('returnMode','workspace');
   }
  }
  if(service==='finance')query.set('workspace','finance');
  url.search=query;return url;
 }
 function bindSchoolServiceFrame(frame,service){
  if(!frame||frame.dataset.serviceNavigationBound)return;
  frame.dataset.serviceNavigationBound='true';
  frame.addEventListener('load',()=>{
   let url;try{url=new URL(frame.contentWindow.location.href)}catch{return}
   if(url.origin!==location.origin)return;
   frame.dataset.currentPath=url.pathname;
   frame.dataset.serviceLoading='false';
   const indicator=document.querySelector('[data-service-loading="'+service+'"]');if(indicator)indicator.hidden=true;
   if(!['/','/index.html'].includes(url.pathname)||!schoolServiceAllowed(service)||frame.dataset.workspaceScope!==scopeKey())return;
   // Repair old cached root links without leaving a full application inside the tool.
   frame.src='about:blank';frame.dataset.serviceEntry='';
   if(state.adminWorkspaceSection===workspaceServices[service].group)window.openSchoolAdminWorkspace('home').catch(error=>toast('返回工作首頁失敗：'+error.message));
  });
 }
 window.openSchoolAdminService=async function(service,href){
  const url=serviceEntryUrl(service,href);if(!url)return false;
  const storedSchool=sessionStorage.getItem('school_context_id');
  if(storedSchool&&storedSchool!==state.me.schoolId)return false;
  if(!storedSchool)sessionStorage.setItem('school_context_id',state.me.schoolId);
  const config=workspaceServices[service],scope=scopeKey();
  await window.openSchoolAdminWorkspace(config.group);
  if(!schoolServiceAllowed(service)||scopeKey()!==scope||url.searchParams.get('workspaceSchool')!==state.me.schoolId)return false;
  const frame=document.getElementById(config.frameId);if(!frame)return false;
  bindSchoolServiceFrame(frame,service);
  if(frame.dataset.workspaceScope!==scopeKey()||frame.dataset.serviceEntry!==url.href||frame.dataset.currentPath&&frame.dataset.currentPath!==config.path){
   frame.dataset.workspaceScope=scopeKey();frame.dataset.serviceEntry=url.href;frame.dataset.currentPath=config.path;
   frame.dataset.serviceLoading='true';
   const indicator=document.querySelector('[data-service-loading="'+service+'"]');if(indicator)indicator.hidden=false;
   frame.src=url.href;
  }
  return true;
 };
 window.openSchoolAdminWorkspace=async function(group='home'){
  if(state.me?.role!=='admin')return;
  group=({tasks:'home',more:'settings'})[group]||group;
  const service=Object.keys(workspaceServices).find(key=>workspaceServices[key].group===group);if(service&&!schoolServiceAllowed(service))return;
  const alreadyWorkspace=inScope();
  if(group==='attendance'&&state.adminWorkspaceSection!=='attendance')state.adminAttendanceWorkspaceTask='home';
  if(group==='accounts'&&state.adminWorkspaceSection!=='accounts'){state.adminAccountWorkspaceTask='home';state.teacherAdminInlineOpen=false}
  if(group==='grades'&&!['overview','practice'].includes(state.adminLearningWorkspaceTask))state.adminLearningWorkspaceTask='overview';
  state.adminWorkspaceSection=groups[group]?group:'home';state.teacherAdminOpen=false;
  if(alreadyWorkspace)organize();
  else if(state.page!=='admin'){await go('admin');state.adminWorkspaceSection=groups[group]?group:'home';render()}else render();
  requestAnimationFrame(()=>{organize();window.scrollTo(0,0)});
 };
 window.openSchoolAdminActivitySettings=async function(){
  if(state.me?.role!=='admin')return;
  await window.openSchoolAdminWorkspace('uniformAdmin');
  const frame=document.getElementById('awUniformFrame');
  if(frame)frame.src=uniformWorkspaceUrl({task:'activity'});
 };
 function bindUniformFrameNavigation(frame){
  if(!frame)return;
  if(frame.dataset.workspaceScope&&frame.dataset.workspaceScope!==scopeKey())frame.src='about:blank';
  frame.dataset.workspaceScope=scopeKey();
  if(frame.dataset.workspaceNavigationBound)return;
  frame.dataset.workspaceNavigationBound='true';
  frame.addEventListener('load',()=>{
   let route;try{route=new URL(frame.contentWindow.location.href)}catch{return}
   if(route.origin===location.origin&&route.pathname==='/uniform-event-admin.html'){
    let child;try{child=frame.contentDocument}catch{}
    if(child&&!child.__workspaceServiceLinks){
     child.__workspaceServiceLinks=true;
     child.addEventListener('click',event=>{
      if(event.defaultPrevented||event.button>0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
      const link=event.target.closest?.('a[href]');if(!link||link.hasAttribute('download')||link.target==='_blank')return;
      const finance=serviceEntryUrl('finance',link.href);
      if(finance){event.preventDefault();window.openSchoolAdminService('finance',link.href).catch(error=>toast('財務核帳開啟失敗：'+error.message));return}
      const url=serviceEntryUrl('line',link.href);if(!url||!url.searchParams.has('fromActivity'))return;
      event.preventDefault();window.openSchoolAdminService('line',link.href).catch(error=>toast('通知中心開啟失敗：'+error.message));
     },true);
    }
   }
   if(route.origin!==location.origin||!['/','/index.html'].includes(route.pathname))return;
   const activity=String(route.searchParams.get('adminActivity')||'');
   if(/^(calendarActivity|fieldTrip|yearEndDinner):[A-Za-z0-9_-]{1,80}$/.test(activity)&&state.me?.role==='admin'&&route.searchParams.get('activitySchool')===state.me.schoolId){
    frame.src=uniformWorkspaceUrl({task:'activity',activity,activitySchool:state.me.schoolId});
    window.openSchoolAdminWorkspace('uniformAdmin').catch(error=>toast('返回原活動失敗：'+error.message));return;
   }
   // Repair cached links or a native navigation that placed the full application in this frame.
   frame.src='about:blank';
   window.openSchoolAdminWorkspace('home').catch(error=>toast('返回工作首頁失敗：'+error.message));
  });
 }
 const setGroup=(node,group)=>{if(node.dataset.adminGroup!==group)node.dataset.adminGroup=group};
 function classify(main){
  for(const [id,group] of Object.entries(rootGroups)){const node=document.getElementById(id);if(node&&main.contains(node))setGroup(node,group)}
  const ops=document.getElementById('adminOperations');
  if(ops)for(const child of ops.children){
   const operationTitle=child.querySelector('h2')?.textContent||'';
   const isSettings=operationTitle.includes('通知設定');
   setGroup(child,isSettings?'settings':'attendance');
  }
  const content=main.querySelector('.desktop-content')||main;
  for(const node of [...new Set([...main.children,...content.children])]){
   if(node.id==='adminTaskGuide'||node.id==='schoolAdminWorkspace'||node.id==='adminOperations'||node===content||node.dataset.adminGroup)continue;
   if(node.matches('.card.hero')){setGroup(node,'legacy');continue}
   const title=node.querySelector('h2')?.textContent||'';
   const text=node.textContent||'';
   if(node.matches('[data-uniform-event-admin-link]')||/課程管理|行事曆|自主練習月報/.test(title))setGroup(node,'legacy');
   else if(/待審核|沒有待審核/.test(text)||title.includes('家長'))setGroup(node,'accounts');
   else if(node.matches('.card,h2'))setGroup(node,'home');
  }
 }
 function adaptTables(){
  if(typeof state==='undefined'||state.me?.role!=='admin')return;
  for(const table of document.querySelectorAll('.desktop-shell[data-role="admin"] .main table')){
   if(table.closest('.aw-table-scroll'))continue;
   const wrap=document.createElement('div');wrap.className='aw-table-scroll';
   wrap.setAttribute('role','region');wrap.setAttribute('aria-label','資料表格，可左右滑動');wrap.tabIndex=0;
   const columns=table.querySelector('tr')?.children.length||0;
   if(columns>=6){wrap.dataset.wide='true';const hint=document.createElement('small');hint.className='aw-table-hint';hint.textContent='左右滑動查看完整表格';wrap.append(hint)}
   table.before(wrap);wrap.append(table);
  }
 }
 let lineAccountEntryPending='';
 function lineAccountWorkspaceEntry(){
  if(!inScope()||!schoolServiceAllowed('line')||!['/','/index.html'].includes(location.pathname))return null;
  const query=new URLSearchParams(location.search),school=query.get('adminLineAccount');
  if(query.getAll('adminLineAccount').length!==1||!/^[a-z0-9-]{2,60}$/.test(school||'')||school!==state.me.schoolId)return null;
  const target=new URL(workspaceServices.line.path,location.origin);target.searchParams.set('tab','account');
  for(const name of ['line_link','line_error','line_friend'])for(const value of query.getAll(name))target.searchParams.append(name,value);
  const url=serviceEntryUrl('line',target.href);if(!url)return null;
  return {href:url.href,scope:scopeKey(),search:location.search,key:scopeKey()+'|'+location.search};
 }
 async function openLineAccountWorkspaceEntry(entry){
  if(!entry||lineAccountEntryPending===entry.key)return false;
  lineAccountEntryPending=entry.key;
  try{
   // Initial school data can trigger one final shell render. Let that existing
   // read finish so it cannot replace the account frame after consuming return data.
   if(window.__adminInitialDataTask)await window.__adminInitialDataTask;
   if(scopeKey()!==entry.scope||lineAccountWorkspaceEntry()?.key!==entry.key)return false;
   const opened=await window.openSchoolAdminService('line',entry.href);
   // The URL only selects a tool. It never changes the signed-in identity or
   // school, and a context change while opening must leave the return unused.
   if(!opened||scopeKey()!==entry.scope||lineAccountWorkspaceEntry()?.key!==entry.key)return false;
   const url=new URL(location.href);
   for(const name of ['adminLineAccount','line_link','line_error','line_friend'])url.searchParams.delete(name);
   history.replaceState(history.state,'',url.pathname+url.search+url.hash);
   return true;
  }catch(error){toast('LINE 綁定狀態開啟失敗：'+(error?.message||error));return false}
  finally{if(lineAccountEntryPending===entry.key)lineAccountEntryPending=''}
 }
 let activityEntryHandled=false;
 function activityWorkspaceEntry(){
  if(activityEntryHandled||state.me?.role!=='admin'||state.page!=='admin')return null;
  const query=new URLSearchParams(location.search),key=query.get('adminActivity'),school=query.get('activitySchool');
  if(!/^(calendarActivity|fieldTrip|yearEndDinner):[A-Za-z0-9_-]{1,80}$/.test(key||'')||school&&school!==state.me.schoolId)return null;
  return key;
 }
 function organize(){
  adaptTables();
  if(state.me?.role==='admin'){const host=document.querySelector('.main');if(host)mountGuide(host)}
  if(!inScope())return;
  const main=document.querySelector('.main');if(!main)return;
  const lineAccountEntry=lineAccountWorkspaceEntry(),activityEntry=lineAccountEntry?null:activityWorkspaceEntry();
  if(lineAccountEntry)state.adminWorkspaceSection='lineNotice';else if(activityEntry)state.adminWorkspaceSection='uniformAdmin';
  state.adminWorkspaceSection=({tasks:'home',more:'settings'})[state.adminWorkspaceSection]||state.adminWorkspaceSection;
  const requestedService=Object.keys(workspaceServices).find(key=>workspaceServices[key].group===state.adminWorkspaceSection);
  if(requestedService&&!schoolServiceAllowed(requestedService))state.adminWorkspaceSection='home';
  const group=groups[state.adminWorkspaceSection]?state.adminWorkspaceSection:'home';
  main.classList.add('school-admin-workspace');
  let root=document.getElementById('schoolAdminWorkspace');
  if(!root){
   root=document.createElement('section');root.id='schoolAdminWorkspace';root.className='admin-workspace-header';
   root.innerHTML=`<div class="aw-heading"><div><small>學校後台</small><h1></h1><p></p></div><button type="button" class="aw-workspace-back" data-workspace-group="home" hidden>返回工作首頁</button></div>
   <div class="aw-home"><section class="aw-home-section" aria-labelledby="awDailyTitle"><h2 id="awDailyTitle">常用工作</h2><div class="aw-shortcuts aw-primary-jobs">${homeJobs(true)}</div></section><section class="aw-home-section" aria-labelledby="awManagementTitle"><h2 id="awManagementTitle">查詢與管理</h2><div class="aw-shortcuts aw-management-jobs">${homeJobs(false)}</div></section><details class="aw-onboarding"><summary>第一次使用？查看操作引導</summary><p>選一項工作，跟著提示操作。</p><div class="aw-guide-choices">${Object.entries(guideTasks).map(([key,[label]])=>`<button type="button" data-admin-guide="${key}">${label}</button>`).join('')}</div><button type="button" data-admin-guide-skip>收合說明</button></details></div>
   <section class="aw-todos" aria-label="目前待辦"><div class="section-title"><div class="aw-todo-heading"><h2>待辦事項</h2><small>點選一項即可處理</small></div><button type="button" data-admin-todo-reload>更新</button></div><div data-todo-body></div></section>
   <section class="card aw-settings-tools" data-admin-group="settings" hidden><h2>使用協助</h2><div class="aw-choice-list"><button type="button" data-workspace-action="help">使用說明 ›</button><button type="button" data-admin-guide-reopen>重新查看入門引導 ›</button></div></section>
   <section class="aw-courses aw-course-task-picker" aria-labelledby="awCourseTaskTitle"><span class="aw-attendance-kicker">課務工作入口</span><h2 id="awCourseTaskTitle">今天要處理哪一項？</h2><p>選擇工作後，只會顯示需要操作的內容。</p><div class="aw-course-boundary"><b>這裡只管理課程與訓練</b><span>演出日期、比賽當天、快閃、校際交流與聯演，請到「團服與活動 → 活動設定」。</span></div><div class="aw-course-task-grid"><button type="button" data-course-work="fixed"><span class="aw-course-task-icon">📅</span><span><b>固定課表</b><small>匯入、預覽與正式啟用</small></span><span aria-hidden="true">›</span></button><button type="button" data-course-work="exceptions"><span class="aw-course-task-icon">🛑</span><span><b>停課／復課</b><small>選課程與日期，保留異動紀錄</small></span><span aria-hidden="true">›</span></button><button type="button" data-course-work="merge"><span class="aw-course-task-icon">🎼</span><span><b>單日分部併班</b><small>老師請假時安排接課分部</small></span><span aria-hidden="true">›</span></button><button type="button" data-course-work="addEvent"><span class="aw-course-task-icon">➕</span><span><b>新增訓練課程</b><small>比賽加練、寒訓、暑訓（可多天）</small></span><span aria-hidden="true">›</span></button><button type="button" data-course-work="manageEvents"><span class="aw-course-task-icon">🗓️</span><span><b>管理訓練行事曆</b><small>點名、取消／恢復與老師工時</small></span><span aria-hidden="true">›</span></button></div></section>
   ${Object.entries(workspaceServices).map(([service,config])=>`<section class="aw-service" data-workspace-service="${service}" hidden><p class="notice" data-service-loading="${service}" role="status" hidden>正在讀取${config.title}…</p><iframe id="${config.frameId}" title="${config.title}" src="about:blank" loading="lazy" scrolling="no"></iframe></section>`).join('')}
   <section class="aw-uniform" hidden><div class="aw-uniform-frame-wrap"><iframe id="awUniformFrame" title="團服與活動管理" loading="lazy" src="about:blank"></iframe></div></section><section class="aw-learning-workspace" hidden><div class="aw-learning-switcher"><span class="aw-learning-kicker">學習資料入口</span><h2>要查看哪一種資料？</h2><p>學期總覽用來掌握 20 分完成度；月報用來追蹤自主練習天數、分鐘與逐日內容。</p><div class="aw-learning-tabs" role="tablist" aria-label="成績與練習檢視"><button type="button" role="tab" data-learning-work="overview"><span class="aw-learning-icon">📊</span><span><b>學期成績總覽</b><small>自主練習 10＋點名 5＋學習表現 5</small></span></button><button type="button" role="tab" data-learning-work="practice"><span class="aw-learning-icon">📚</span><span><b>自主練習月報</b><small>每月天數、分鐘、未達標與逐日明細</small></span></button></div></div><div class="aw-learning-overview aw-semester-scores"><div class="aw-learning-context"><b>學期 20 分總覽</b><span>適合確認全體學生分數是否完成、篩選待補資料及匯出 CSV。</span></div><iframe id="awSemesterScoresFrame" title="全體學生學期 20 分成績" loading="lazy" src="about:blank"></iframe></div><div class="aw-learning-practice" hidden></div></section><div class="aw-private-lookup" hidden></div>
   <section class="aw-account-task-picker" aria-labelledby="awAccountTaskTitle"><span class="aw-account-kicker">帳號工作入口</span><h2 id="awAccountTaskTitle">今天要處理哪一項？</h2><p>先選擇帳號類型，畫面只會顯示該項工作的資料。</p><div class="aw-account-task-grid"><button type="button" data-account-work="pending"><span class="aw-account-task-icon">✅</span><span><b>家長申請審核</b><small>核對學生後核准或退回</small><em id="awParentPendingCount">讀取中</em></span><span aria-hidden="true">›</span></button><button type="button" data-account-work="families"><span class="aw-account-task-icon">👪</span><span><b>家長綁定查詢／修正</b><small>查看已綁 Gmail、修正綁錯學生</small><em id="awFamilyBindingCount">讀取中</em></span><span aria-hidden="true">›</span></button><button type="button" data-account-work="teachers"><span class="aw-account-task-icon">👩‍🏫</span><span><b>老師帳號</b><small>新增、停用與個課限定設定</small><em id="awTeacherAccountTaskCount">讀取中</em></span><span aria-hidden="true">›</span></button><button type="button" data-account-work="school"><span class="aw-account-task-icon">🏫</span><span><b>校方查詢帳號</b><small>設定可查看出缺勤的學校 Gmail</small><em id="awSchoolAccountTaskCount">讀取中</em></span><span aria-hidden="true">›</span></button></div></section>
   <button type="button" class="aw-account-back" data-account-work="home">← 返回帳號工作選單</button><section class="aw-account-work-heading" hidden></section>
   <div class="aw-account-panels"><div class="aw-account-school"></div><section id="awTeacherAccountCard" class="card" data-admin-group="accounts"><h2>👩‍🏫 老師帳號</h2><div class="notice" id="awTeacherCount"></div><button type="button" class="secondary" data-open-teacher-admin>管理老師 →</button></section><div id="awTeacherAccountDetails" class="aw-teacher-details" hidden></div><div class="aw-account-family"></div></div><div class="aw-account-pending"></div><div class="aw-account-links"><button type="button" data-workspace-action="parentCorrection">✏️ 修正已綁定 Gmail／學生</button></div><div class="aw-attendance-links"><section class="aw-attendance-task-picker" aria-labelledby="awAttendanceTaskTitle"><span class="aw-attendance-kicker">出勤工作入口</span><h2 id="awAttendanceTaskTitle">今天要處理哪一項？</h2><p>選擇工作後，只會顯示需要操作的內容。</p><div class="aw-attendance-task-grid"><button type="button" data-attendance-work="regular"><span class="aw-attendance-task-icon">📋</span><span><b>一般課程代點名</b><small>分部、合奏、綜合課</small></span><span aria-hidden="true">›</span></button><button type="button" data-workspace-action="trainingAttendance"><span class="aw-attendance-task-icon">🏆</span><span><b>加練／訓練點名</b><small>比賽加練、寒訓、暑訓場次</small></span><span aria-hidden="true">›</span></button><button type="button" data-attendance-work="followup"><span class="aw-attendance-task-icon">📣</span><span><b>請假／缺席追蹤</b><small>依日期查看未到學生</small></span><span aria-hidden="true">›</span></button><button type="button" data-workspace-action="attendanceTable"><span class="aw-attendance-task-icon">🔎</span><span><b>查詢／修正紀錄</b><small>月統計、歷史點名、CSV</small></span><span aria-hidden="true">›</span></button></div></section><button type="button" class="aw-attendance-back" data-attendance-work="home">← 返回出勤工作選單</button><div class="aw-attendance-assist-slot"></div></div>`;
   main.prepend(root);root.querySelector('.aw-heading').after(root.querySelector('.aw-todos'));
  }
  const lookupHost=root.querySelector('.aw-private-lookup');
  if(group==='privateLookup'&&lookupHost){
    const markup=privateLookupHtml();
    // Do not replace a focused native select/input on MutationObserver rerenders:
    // replacing its DOM node instantly dismisses the iOS/Android picker.
    if(lookupHost._lastLookupMarkup!==markup){
      const focused=document.activeElement;
      if(!focused||!lookupHost.contains(focused)||privateLookup.queried||privateLookup.rosterLoading){
        lookupHost.innerHTML=markup;
        lookupHost._lastLookupMarkup=markup;
      }
    }
  }
  const guide=document.getElementById('adminTaskGuide');if(guide){if(guide.nextElementSibling!==root)guide.after(root)}else if(main.firstElementChild!==root)main.prepend(root);
  const text=(selector,value)=>{const n=root.querySelector(selector);if(n.textContent!==String(value))n.textContent=String(value)};
  text('h1',groups[group][0]);text('.aw-heading p',groups[group][1]);
  root.querySelector('.aw-workspace-back').hidden=group==='home';
  const financeJob=root.querySelector('[data-workspace-tool="finance"]');if(financeJob)financeJob.hidden=!schoolServiceAllowed('finance');
  const serviceHost=root.querySelector('.aw-primary-jobs');
  for(const service of main.querySelectorAll('[data-admin-service]'))if(service.parentElement!==serviceHost)serviceHost.append(service);
  for(const [selector,visible] of [['.aw-todos',group==='home'],['.aw-courses',group==='courses'],['.aw-uniform',group==='uniformAdmin'],['.aw-learning-workspace',group==='grades'],['.aw-private-lookup',group==='privateLookup']])root.querySelector(selector).hidden=!visible;
  for(const [service,config] of Object.entries(workspaceServices))root.querySelector('[data-workspace-service="'+service+'"]').hidden=group!==config.group||!schoolServiceAllowed(service);
  const todos=todoHtml(),body=root.querySelector('[data-todo-body]');if(body.innerHTML!==todos)body.innerHTML=todos;
  if(group==='home'&&!summary.loading&&(summary.key!==taskScopeKey()||!summary.loadedAt))setTimeout(()=>loadTasks(),0);
  for(const card of main.querySelectorAll('.desktop-content > .card'))if(card.querySelector('h2')?.textContent.includes('待審核')||card.textContent.includes('目前沒有待審核'))root.querySelector('.aw-account-pending').append(card);
  const uniformFrame=root.querySelector('#awUniformFrame');
  bindUniformFrameNavigation(uniformFrame);
  if(activityEntry&&uniformFrame){
   uniformFrame.src=uniformWorkspaceUrl({task:'activity',activity:activityEntry,activitySchool:state.me.schoolId});activityEntryHandled=true;
  }else if(group==='uniformAdmin'&&uniformFrame&&uniformFrame.getAttribute('src')==='about:blank')uniformFrame.src=uniformWorkspaceUrl();
  const learningTask=['overview','practice'].includes(state.adminLearningWorkspaceTask)?state.adminLearningWorkspaceTask:'overview';
  const learningOverview=root.querySelector('.aw-learning-overview'),learningPractice=root.querySelector('.aw-learning-practice');
  learningOverview.hidden=group!=='grades'||learningTask!=='overview';learningPractice.hidden=group!=='grades'||learningTask!=='practice';
  for(const button of root.querySelectorAll('[data-learning-work]')){const selected=group==='grades'&&button.dataset.learningWork===learningTask;button.classList.toggle('is-active',selected);button.setAttribute('aria-selected',selected?'true':'false')}
  const scoresFrame=root.querySelector('#awSemesterScoresFrame');if(group==='grades'&&learningTask==='overview'&&scoresFrame&&scoresFrame.getAttribute('src')==='about:blank')scoresFrame.src='/admin-semester-scores.html?embedded=school&v=20261025-score-quick-filters';
  if(group==='grades'&&learningTask==='practice'){
   const markup=typeof window.adminPracticeProgressHtml==='function'?window.adminPracticeProgressHtml():'<div class="card"><div class="notice">自主練習月報載入中…</div></div>';
   if(learningPractice._lastMarkup!==markup){learningPractice.innerHTML=markup;learningPractice._lastMarkup=markup}
   if(typeof window.loadAdminPracticeProgress==='function'&&!state.practiceProgressData&&!state.adminPracticeProgressLoading&&!state.adminPracticeProgressError)setTimeout(()=>window.loadAdminPracticeProgress(),0);
  }
  root.querySelector('.aw-home').hidden=group!=='home';root.querySelector('.aw-attendance-links').hidden=group!=='attendance';
  if(group==='privateLookup'&&!privateLookup.rosterLoaded&&!privateLookup.rosterLoading){
    setTimeout(()=>reloadPrivateLookupRoster(),0);
  }
  const attendanceTask=state.adminAttendanceWorkspaceTask||'home';
  root.querySelector('.aw-attendance-task-picker').hidden=group!=='attendance'||attendanceTask!=='home';
  root.querySelector('.aw-attendance-back').hidden=group!=='attendance'||attendanceTask==='home';
  root.querySelector('.aw-attendance-assist-slot').hidden=group!=='attendance'||attendanceTask!=='regular';
  if(group==='attendance'&&attendanceTask==='regular'&&typeof window.mountAdminAttendanceAssist==='function')window.mountAdminAttendanceAssist();
  for(const b of document.querySelectorAll('.aw-bottom [data-workspace-group]')){const active=b.dataset.workspaceGroup===(['records','settings'].includes(group)?group:'home');b.classList.toggle('is-active',active);if(active)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current')}
  // Keep all account management cards together in a stable, explicit order.
  const accountPanels=root.querySelector('.aw-account-panels');
  const schoolCard=main.querySelector('#schoolAccessAdmin');
  const familyCard=main.querySelector('#parentBindingStats');
  const correctionCard=main.querySelector('#parentBindingCorrection');
  const schoolSlot=accountPanels.querySelector('.aw-account-school');
  const familySlot=accountPanels.querySelector('.aw-account-family');
  if(schoolCard&&schoolCard.parentElement!==schoolSlot)schoolSlot.append(schoolCard);
  if(familyCard&&familyCard.parentElement!==familySlot)familySlot.append(familyCard);
  if(correctionCard&&correctionCard.parentElement!==familySlot)familySlot.append(correctionCard);
  const teacherCount=root.querySelector('#awTeacherCount');
  const teachers=Array.isArray(state.teachers)?state.teachers:[];
  const active=teachers.filter(t=>t.status!=='inactive').length;
  const countLabel=state.teacherDirectoryLoaded?'啟用 '+active+' 人　停用 '+(teachers.length-active)+' 人':state.teacherDirectoryLoading?'正在讀取老師帳號…':'老師帳號尚未讀取';
  if(teacherCount.textContent!==countLabel)teacherCount.textContent=countLabel;
  const teacherDetails=root.querySelector('#awTeacherAccountDetails');
  const teacherSummary=root.querySelector('#awTeacherAccountCard');
  const accountTask=accountTasks[state.adminAccountWorkspaceTask]?state.adminAccountWorkspaceTask:'home';
  const teacherManagerReady=typeof window.teacherAdminManagementHtml==='function';
  const inlineOpen=group==='accounts'&&accountTask==='teachers'&&state.teacherAdminInlineOpen===true&&teacherManagerReady;
  if(inlineOpen&&typeof window.teacherAdminManagementHtml==='function'){
   const html=state.teacherDirectoryLoaded?window.teacherAdminManagementHtml():`<div class="card"><p role="status">${state.teacherDirectoryError?'老師名單暫時無法讀取，請重試。':'正在讀取老師名單…'}</p>${!state.teacherDirectoryLoading?'<button type="button" data-teacher-directory-retry>重新讀取老師名單</button>':''}</div>`;
   if(teacherDetails._lastMarkup!==html){teacherDetails.innerHTML=html;teacherDetails._lastMarkup=html;}
  }
  classify(main);
  for(const node of main.querySelectorAll('[data-admin-group]')){
   let visible=node.dataset.adminGroup===group;
   if(visible&&group==='attendance'&&node.closest('#adminOperations'))visible=attendanceTask==='followup';
   node.hidden=!visible;
  }
  const accountPicker=root.querySelector('.aw-account-task-picker'),accountBack=root.querySelector('.aw-account-back'),accountHeading=root.querySelector('.aw-account-work-heading');
  accountPicker.hidden=group!=='accounts'||accountTask!=='home';
  accountBack.hidden=group!=='accounts'||accountTask==='home';
  accountHeading.hidden=group!=='accounts'||accountTask==='home';
  if(!accountHeading.hidden){const meta=accountTasks[accountTask],markup=`<span class="aw-account-kicker">帳號工作</span><h2>${meta.title}</h2><p>${meta.description}</p><div class="aw-account-steps">${meta.steps.map((step,index)=>`<span><b>${index+1}</b>${step}</span>`).join('')}</div>`;if(accountHeading.innerHTML!==markup)accountHeading.innerHTML=markup}
  const pendingCount=(state.registrations||[]).filter(x=>String(x.status||'pending')==='pending').length,activeStudentRows=(state.master||[]).filter(s=>s.status!=='inactive'),activeStudentIds=new Set(activeStudentRows.map(s=>String(s.studentId||s.studentNo||'')).filter(Boolean)),activeStudents=activeStudentRows.length,boundStudents=new Set((state.parentLinks||[]).map(x=>String(x.studentId||'')).filter(id=>activeStudentIds.has(id))).size,schoolEmails=state.schoolAccessAdmin?.emails;
  text('#awParentPendingCount',pendingCount?`待審 ${pendingCount} 筆`:'目前無待審');
  text('#awFamilyBindingCount',state.studentLineLoaded?`已綁定 ${boundStudents}／${activeStudents} 位`:'綁定資料待確認');
  text('#awTeacherAccountTaskCount',state.teacherDirectoryLoaded?`啟用 ${active} 人`:state.teacherDirectoryLoading?'讀取中':'尚未讀取');
  text('#awSchoolAccountTaskCount',Array.isArray(schoolEmails)?`已設定 ${schoolEmails.length} 組`:'準備讀取');
  root.querySelector('.aw-account-pending').hidden=group!=='accounts'||accountTask!=='pending';
  accountPanels.hidden=group!=='accounts'||!['families','teachers','school'].includes(accountTask);
  schoolSlot.hidden=accountTask!=='school';familySlot.hidden=accountTask!=='families';
  root.querySelector('.aw-account-links').hidden=group!=='accounts'||accountTask!=='families'||Boolean(correctionCard);
  teacherSummary.hidden=!(group==='accounts'&&accountTask==='teachers'&&!inlineOpen);
  teacherDetails.hidden=!inlineOpen;
  for(const b of document.querySelectorAll('.desktop-menu-item[data-desktop-action]')){
   const selected=b.dataset.desktopAction==='workspace:'+group;b.classList.toggle('is-active',selected);if(selected)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');
  }
  if(lineAccountEntry)void openLineAccountWorkspaceEntry(lineAccountEntry);
 }
 document.addEventListener('click',async e=>{
  const b=e.target.closest?.('[data-admin-todo],[data-admin-todo-reload],[data-admin-guide],[data-admin-guide-skip],[data-admin-guide-reopen],[data-admin-guide-close]');if(!b)return;e.preventDefault();
  try{
   if(b.hasAttribute('data-admin-guide-close')){state.adminGuideTask='';organize();return}
   if(b.hasAttribute('data-admin-guide-skip')){try{localStorage.setItem(guideKey(),'done')}catch{}const d=document.querySelector('.aw-onboarding');if(d)d.open=false;return}
   if(b.hasAttribute('data-admin-guide-reopen')){await window.openSchoolAdminWorkspace('home');document.querySelector('.aw-onboarding').open=true;return}
   if(b.hasAttribute('data-admin-todo-reload')){await loadTasks(true);return}
   if(b.dataset.adminTodo){
    if(['absent','unmarked'].includes(b.dataset.adminTodo)){
     await window.openSchoolAdminWorkspace('attendance');
     state.adminAttendanceWorkspaceTask='followup';organize();
     // The old attendance panel may still be looking at a historical day.
     if(typeof window.todayAdminFollowup==='function')await window.todayAdminFollowup();
     requestAnimationFrame(()=>{const panel=[...document.querySelectorAll('#adminOperations .card')].find(card=>card.querySelector('h2')?.textContent.includes('當日未到／請假追蹤'));panel?.scrollIntoView({block:'start',behavior:'smooth'});});
     return;
    }
    if(b.dataset.adminTodo==='parents'){await window.openSchoolAdminWorkspace('accounts');state.adminAccountWorkspaceTask='pending';organize();requestAnimationFrame(()=>document.querySelector('.aw-account-work-heading')?.scrollIntoView({block:'start',behavior:'smooth'}));return}
    if(b.dataset.adminTodo==='finance'){await window.openSchoolAdminService('finance');return}
    const task={tshirt:'tshirt',competition:'competition',competitionPayment:'competition'}[b.dataset.adminTodo];if(task){await window.openSchoolAdminWorkspace('uniformAdmin');const frame=document.getElementById('awUniformFrame');if(frame)frame.src=uniformWorkspaceUrl({task})}return;
   }
   const task=guideTasks[b.dataset.adminGuide];if(task){
    try{localStorage.setItem(guideKey(),'done')}catch{}const intro=document.querySelector('.aw-onboarding');if(intro)intro.open=false;
    state.adminGuideTask=b.dataset.adminGuide;
    if(groups[task[1]])await window.openSchoolAdminWorkspace(task[1]);
    else if(task[1]==='uniformAdmin'){await window.openSchoolAdminWorkspace('uniformAdmin');document.getElementById('awUniformFrame').src=uniformWorkspaceUrl({task:'guideUniform'})}
    else if(task[1]==='activitySettings'){await window.openSchoolAdminWorkspace('uniformAdmin');document.getElementById('awUniformFrame').src=uniformWorkspaceUrl({task:'activity'})}
    else await window.desktopNavigate(task[1]);
    if(b.dataset.adminGuide==='parents')state.adminAccountWorkspaceTask='pending';organize();
   }
  }catch(error){toast('操作未完成：'+(error?.message||error))}
 });
 document.addEventListener('click',e=>{
  const button=e.target.closest?.('[data-account-work]');if(!button)return;e.preventDefault();
  const task=button.dataset.accountWork;if(task!=='home'&&!accountTasks[task])return;
  state.adminAccountWorkspaceTask=task;state.teacherAdminInlineOpen=task==='teachers';organize();
  requestAnimationFrame(()=>document.querySelector(task==='home'?'.aw-account-task-picker':'.aw-account-work-heading')?.scrollIntoView({block:'start',behavior:'smooth'}));
 });
 document.addEventListener('click',e=>{
  const button=e.target.closest?.('[data-learning-work]');if(!button)return;e.preventDefault();
  const task=button.dataset.learningWork;if(!['overview','practice'].includes(task))return;
  state.adminLearningWorkspaceTask=task;organize();
  requestAnimationFrame(()=>document.querySelector(task==='overview'?'.aw-learning-overview':'.aw-learning-practice')?.scrollIntoView({block:'start',behavior:'smooth'}));
 });
 window.openSchoolAdminAttendanceTask=async function(task){
  if(state.me?.role!=='admin')return;
  if(!['home','regular','followup'].includes(task))return;
  if(!inScope()||state.adminWorkspaceSection!=='attendance')await window.openSchoolAdminWorkspace('attendance');
  state.adminAttendanceWorkspaceTask=task;organize();
  if(task==='regular')requestAnimationFrame(()=>document.getElementById('adminAttendanceAssist')?.scrollIntoView({block:'start',behavior:'smooth'}));
  if(task==='followup'){
   try{if(typeof window.todayAdminFollowup==='function')await window.todayAdminFollowup()}catch(error){toast('追蹤資料讀取失敗：'+(error?.message||error))}
   organize();requestAnimationFrame(()=>{const panel=[...document.querySelectorAll('#adminOperations .card')].find(card=>card.querySelector('h2')?.textContent.includes('當日未到／請假追蹤'));panel?.scrollIntoView({block:'start',behavior:'smooth'});});
  }
  if(task==='home')requestAnimationFrame(()=>document.querySelector('.aw-attendance-task-picker')?.scrollIntoView({block:'start',behavior:'smooth'}));
 };
 document.addEventListener('click',async e=>{
  const button=e.target.closest?.('[data-attendance-work]');if(!button)return;e.preventDefault();
  await window.openSchoolAdminAttendanceTask(button.dataset.attendanceWork);
 });
 document.addEventListener('click',async e=>{
  const button=e.target.closest?.('[data-course-work]');if(!button)return;e.preventDefault();
  const task=button.dataset.courseWork;
  try{
   if(['fixed','exceptions','merge'].includes(task)){
    if(typeof window.openScheduleAdmin!=='function')throw Error('課表功能仍在載入，請稍後再試');
    await window.openScheduleAdmin(task);return;
   }
   if(['addEvent','manageEvents'].includes(task)){
    if(typeof window.openSpecialCalendar!=='function')throw Error('行事曆功能仍在載入，請稍後再試');
    await window.openSpecialCalendar(task==='addEvent'?'add':'manage');
   }
  }catch(error){toast('操作未完成：'+(error?.message||error))}
 });
 document.addEventListener('click',event=>{
  if(event.defaultPrevented||event.button>0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
  const link=event.target.closest?.('[data-admin-service] a[href]');if(!link||link.hasAttribute('download')||link.target==='_blank')return;
  const service=link.closest('[data-admin-service]')?.dataset.adminService;
  if(!serviceEntryUrl(service,link.href))return;
  event.preventDefault();window.openSchoolAdminService(service,link.href).catch(error=>toast('功能開啟失敗：'+error.message));
 });
 document.addEventListener('click',async e=>{
  const button=e.target.closest?.('[data-workspace-group],[data-workspace-action],[data-workspace-tool],[data-open-teacher-admin],[data-teacher-directory-retry]');if(!button)return;
  e.preventDefault();
  try{
   if(button.hasAttribute('data-teacher-directory-retry')){const pending=window.loadTeacherAdminDirectory?.();organize();await pending;organize();return}
   if(button.hasAttribute('data-open-teacher-admin')){state.adminAccountWorkspaceTask='teachers';state.teacherAdminInlineOpen=true;organize();requestAnimationFrame(()=>document.getElementById('awTeacherAccountDetails')?.scrollIntoView({block:'start',behavior:'smooth'}));return}
   if(button.dataset.workspaceTool)return await window.openSchoolAdminService(button.dataset.workspaceTool);
   if(button.dataset.workspaceGroup)return await window.openSchoolAdminWorkspace(button.dataset.workspaceGroup);
   const key=button.dataset.workspaceAction;
   if(groups[key])return await window.openSchoolAdminWorkspace(key);
   if(key==='activitySettings')return await window.openSchoolAdminActivitySettings();
   if(key==='uniformAdmin'){await window.openSchoolAdminWorkspace('uniformAdmin');return}
   if(key==='parentCorrection'){state.adminAccountWorkspaceTask='families';if(typeof window.openParentBindingCorrection==='function')window.openParentBindingCorrection();else document.querySelector('#parentBindingStats button')?.click();organize();return}
   if(key==='attendanceTable')return await window.desktopNavigate('attendance');
   await window.desktopNavigate(key);
  }catch(error){toast('操作未完成：'+(error?.message||error))}
 });
 window.closeInlineTeacherAdmin=function(){state.teacherAdminInlineOpen=false;state.adminAccountWorkspaceTask='home';organize()};
 window.openAdminLearningWorkspace=async function(task='overview'){state.adminLearningWorkspaceTask=['overview','practice'].includes(task)?task:'overview';await window.openSchoolAdminWorkspace('grades')};
 window.addEventListener('message',event=>{
  const frame=document.getElementById('awUniformFrame');
  if(event.origin!==location.origin||!frame||event.source!==frame.contentWindow)return;
  if(event.data?.type==='school-uniform-return'){
   window.openSchoolAdminWorkspace('home').catch(error=>toast('返回工作首頁失敗：'+error.message));return;
  }
  if(event.data?.type==='school-uniform-height'){
   const height=Number(event.data.height);
   if(Number.isFinite(height)&&height>=200&&height<=30000)frame.style.height=Math.ceil(height)+'px';
  }
 });
 window.addEventListener('message',event=>{
   const frame=document.getElementById('awSemesterScoresFrame');
   if(event.origin!==location.origin||!frame||event.source!==frame.contentWindow||event.data?.type!=='school-semester-scores-height')return;
   const height=Number(event.data.height);
   if(Number.isFinite(height)&&height>=250&&height<=50000)frame.style.height=Math.ceil(height)+'px';
 });
 window.addEventListener('message',event=>{
  const data=event.data,config=workspaceServices[data?.service];if(!config||event.origin!==location.origin||!schoolServiceAllowed(data.service))return;
  const frame=document.getElementById(config.frameId);
  if(!frame||event.source!==frame.contentWindow||data.schoolId!==state.me.schoolId||frame.dataset.workspaceScope!==scopeKey())return;
  if(data.type==='school-service-updated'&&data.service==='finance'){
   const operations=document.getElementById('awUniformFrame');if(operations&&operations.dataset.workspaceScope===scopeKey())operations.contentWindow.postMessage({type:'school-finance-updated',schoolId:state.me.schoolId},location.origin);
   summary.loadedAt=0;loadTasks(true);return;
  }
  if(data.type==='school-service-height'){
   const height=Number(data.height);if(Number.isFinite(height)&&height>=200&&height<=50000){frame.style.height=Math.ceil(height)+'px';frame.dataset.serviceLoading='false';const indicator=document.querySelector('[data-service-loading="'+data.service+'"]');if(indicator)indicator.hidden=true}return;
  }
  if(data.type!=='school-service-return'||state.adminWorkspaceSection!==config.group)return;
  if(data.activity!=null){
   let entry;try{entry=new URL(frame.dataset.serviceEntry)}catch{return}
   if(data.service!=='line'||!/^(calendarActivity|fieldTrip|yearEndDinner):[A-Za-z0-9_-]{1,80}$/.test(data.activity)||entry.searchParams.get('fromActivity')!==data.activity)return;
   const uniform=document.getElementById('awUniformFrame');if(!uniform)return;
   let selected;try{const doc=uniform.contentDocument;selected=doc.getElementById('configModule')?.value+':'+doc.getElementById('existingActivity')?.value}catch{}
   if(selected!==data.activity)uniform.src=uniformWorkspaceUrl({task:'activity',activity:data.activity,activitySchool:state.me.schoolId});
   window.openSchoolAdminWorkspace('uniformAdmin').catch(error=>toast('返回原活動失敗：'+error.message));return;
  }
  window.openSchoolAdminWorkspace('home').catch(error=>toast('返回工作首頁失敗：'+error.message));
 });
 window.refreshSchoolAdminWorkspaceView=organize;
 let queued=false;
 new MutationObserver(()=>{if(!queued){queued=true;requestAnimationFrame(()=>{queued=false;organize()})}}).observe(document.getElementById('app'),{childList:true,subtree:true});
 organize();
 window.addEventListener('focus',()=>{if(state.me?.role==='admin')loadTasks(true)});
 setInterval(()=>{if(!document.hidden&&state.me?.role==='admin')loadTasks(true)},60000);
})();
