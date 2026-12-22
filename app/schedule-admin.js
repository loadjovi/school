(()=>{
  const isAdmin=()=>state.me?.role==="admin";
  state.schoolSchedule=state.schoolSchedule||null;
  state.schedulePreview=state.schedulePreview||null;
  state.sectionMerges=state.sectionMerges||[];
  state.mergeTeachers=state.mergeTeachers||[];
  state.scheduleExceptionDate=state.scheduleExceptionDate||"";
  state.scheduleAdminTask=state.scheduleAdminTask||"fixed";
  const encodeId=id=>encodeURIComponent(id).replaceAll("'","%27");

  const weekdayText=n=>["週日","週一","週二","週三","週四","週五","週六"][Number(n)]||"";
  const typeText=t=>({section:"分部課",ensemble:"合奏課",comprehensive:"綜合課"}[t]||"課程");
  const escCsv=v=>String(v??"").replaceAll('"','""');
  const afterWeeklyEnd=(course,date)=>course?.recurrence==="weekly"&&!!course.endDate&&date>course.endDate&&
    Number(course.weekday)===new Date(`${date}T00:00:00Z`).getUTCDay();

  async function loadSchedule(){state.schoolSchedule=await api("/api/school-schedule")}
  async function loadMergeData(){
    const [merges,teachers]=await Promise.all([api("/api/section-merge"),api("/api/teacher-directory")]);
    state.sectionMerges=merges.items||[];state.mergeTeachers=teachers.items||[];
  }
  window.openScheduleAdmin=async function(task="fixed"){
    state.scheduleAdminTask=["fixed","exceptions","merge"].includes(task)?task:"fixed";
    state.page="schoolSchedule";render();
    try{await Promise.all([loadSchedule(),loadMergeData()]);render()}catch(e){toast("❌ 課程資料讀取失敗："+e.message)}
  };
  window.closeScheduleAdmin=function(){state.page="admin";state.adminWorkspaceSection="courses";render()};
  window.activateSchoolSchedule=async function(){
    const count=(state.schoolSchedule?.items||[]).filter(x=>x.status==="active").length;
    if(!count){toast("❌ 請先匯入課表");return}
    if(!confirm(`確定正式啟用目前 ${count} 筆課程規則？\n\n啟用後：\n• 家長首頁依課表顯示今日課程\n• 老師只能在有效上課日點名\n• 已設定停課的日期不可點名`))return;
    try{await api("/api/school-schedule",{method:"PATCH",body:JSON.stringify({action:"activate"})});toast("✅ 課表已正式啟用");state.schedulePreview=null;await loadSchedule();render()}catch(e){toast("❌ "+e.message)}
  };
  window.setScheduleDraft=async function(){
    if(!confirm("切回草稿後，家長首頁將暫停套用此課表，老師點名也不再受課表限制。\n\n確定繼續？"))return;
    try{await api("/api/school-schedule",{method:"PATCH",body:JSON.stringify({action:"draft"})});toast("🟡 已切回草稿");await loadSchedule();render()}catch(e){toast("❌ "+e.message)}
  };
  window.previewScheduleDate=async function(){
    const date=prompt("輸入要預覽的日期（YYYY-MM-DD）",new Date().toLocaleDateString("sv-SE"));if(!date)return;
    try{state.schedulePreview=await api("/api/school-schedule?date="+encodeURIComponent(date)+"&preview=1");render()}catch(e){toast("❌ "+e.message)}
  };
  window.clearSchedulePreview=function(){state.schedulePreview=null;render()};

  const mergeClasses=()=>{
    const map=new Map();
    for(const t of state.mergeTeachers.filter(x=>x.status==="active"))for(const a of t.sectionAssignments||[]){
      const groupName=String(a.groupName||a.group||""),section=String(a.section||"");
      if(groupName&&section)map.set([groupName,section].join("|"),{groupName,section});
    }
    return [...map.values()].sort((a,b)=>a.groupName.localeCompare(b.groupName)||a.section.localeCompare(b.section,"zh-Hant"));
  };
  const mergeAssigned=(c)=>state.mergeTeachers.filter(x=>x.status==="active"&&(x.sectionAssignments||[]).some(a=>String(a.groupName||a.group||"")===c?.groupName&&String(a.section||"")===c?.section));
  const teacherOptions=c=>mergeAssigned(c).map(t=>`<option value="${esc(t.email)}">${esc(t.teacherName||t.email)}｜${esc(t.email)}</option>`).join("");
  const targetOptions=(classes,source)=>classes.filter(x=>x.groupName===source?.groupName&&x.section!==source.section).map(x=>`<option value="${esc(x.section)}">${esc(x.section)}</option>`).join("");
  window.changeSectionMergeSource=function(){
    const classes=mergeClasses(),source=classes[Number($("mergeSource")?.value)||0],targets=$("mergeTarget"),absent=$("mergeAbsent");
    if(targets)targets.innerHTML=targetOptions(classes,source);
    if(absent)absent.innerHTML=teacherOptions(source);
    window.changeSectionMergeTarget();
  };
  window.changeSectionMergeTarget=function(){
    const classes=mergeClasses(),source=classes[Number($("mergeSource")?.value)||0],target=classes.find(x=>x.groupName===source?.groupName&&x.section===$("mergeTarget")?.value);
    const receiver=$("mergeReceiver");if(receiver)receiver.innerHTML=teacherOptions(target);
  };
  window.createSectionMerge=async function(){
    const source=mergeClasses()[Number($("mergeSource")?.value)||0];
    if(!source){toast("請先在老師教學設定中建立分部授課範圍");return}
    const body={sessionDate:$("mergeDate")?.value,groupName:source.groupName,sourceSection:source.section,targetSection:$("mergeTarget")?.value,absentTeacherEmail:$("mergeAbsent")?.value,receivingTeacherEmail:$("mergeReceiver")?.value,reason:$("mergeReason")?.value};
    try{await api("/api/section-merge",{method:"POST",body:JSON.stringify(body)});toast("✅ 已安排單日併班，接課老師可統一點名");state.sectionMerges=(await api("/api/section-merge")).items||[];render()}catch(e){toast("❌ "+e.message)}
  };
  window.cancelSectionMerge=async function(id){
    if(!confirm("確定取消此併班安排？已完成的點名與工時稽核紀錄會保留。"))return;
    try{await api("/api/section-merge",{method:"PATCH",body:JSON.stringify({action:"cancel",mergeId:id})});state.sectionMerges=(await api("/api/section-merge")).items||[];toast("✅ 已取消併班安排");render()}catch(e){toast("❌ "+e.message)}
  };

  function sectionMergeCard(){
    const classes=mergeClasses(),source=classes.find(c=>classes.some(x=>x.groupName===c.groupName&&x.section!==c.section)),targets=classes.filter(x=>x.groupName===source?.groupName&&x.section!==source?.section),receiver=targets[0];
    const items=state.sectionMerges.slice().sort((a,b)=>String(b.sessionDate).localeCompare(String(a.sessionDate))).slice(0,20);
    return `<div class="card"><h2>🎼 單日分部併班</h2><div class="notice">分部老師請假時，由同校另一分部老師接課。只在指定日期生效；接課老師會看到兩個分部的學生並統一點名。學生仍屬原分部，月報按一堂課計算接課老師工時。先由兩位老師在「我的教學設定」設定各自授課分部。</div>
      ${source?`<div class="row2"><div><label>併班日期</label><input id="mergeDate" type="date" value="${new Date().toLocaleDateString("sv-SE")}"></div><div><label>老師請假的原分部</label><select id="mergeSource" onchange="changeSectionMergeSource()">${classes.map((x,i)=>`<option value="${i}" ${x===source?"selected":""}>${esc(x.groupName)}團｜${esc(x.section)}</option>`).join("")}</select></div></div>
      <div class="row2"><div><label>請假老師</label><select id="mergeAbsent">${teacherOptions(source)}</select></div><div><label>接課分部（同一團）</label><select id="mergeTarget" onchange="changeSectionMergeTarget()">${targetOptions(classes,source)}</select></div></div>
      <label>接課老師</label><select id="mergeReceiver">${teacherOptions(receiver)}</select><label>原因／備註</label><input id="mergeReason" maxlength="180" placeholder="例：原分部老師請假，當天併入小提二部"><button class="primary" onclick="createSectionMerge()">確認單日併班</button>`:'<div class="notice" style="margin-top:10px">至少需有同一團的兩個分部與各自的老師授課設定，才能安排併班。</div>'}
      <h3 style="margin-top:18px">近期併班安排</h3>${items.length?items.map(x=>`<div class="item"><div><b>${esc(x.sessionDate)}｜${esc(x.groupName)}團 ${esc(x.sourceSection)} → ${esc(x.targetSection)}</b><small>請假：${esc(x.absentTeacherName)}｜接課：${esc(x.receivingTeacherName)}<br>${esc(x.reason)}｜建立者：${esc(x.createdBy)}${x.cancelledAt?`｜取消：${esc(x.cancelledAt)}`:""}</small></div>${x.status==="active"?`<button class="secondary" style="width:auto;margin:0;padding:8px 10px" onclick="cancelSectionMerge('${esc(x.mergeId)}')">取消</button>`:'<span class="badge warn">已取消</span>'}</div>`).join(""):'<div class="notice">尚無併班安排。</div>'}</div>`;
  }


  function scheduleChangeForm(){
    const change=state.scheduleChange;if(!change)return "";
    const fixed=["setEndDate","addSessionDates"].includes(change.action);
    if(state.scheduleAdminTask!==(fixed?"fixed":"exceptions"))return "";
    const course=(state.schoolSchedule?.items||[]).find(x=>x.scheduleId===change.scheduleId);if(!course)return "";
    const saving=state.savingScheduleChange?"disabled":"";
    const courseDetails=`<p><b>${esc(course.courseName)}</b>｜${esc(course.groupName)}｜${esc(course.startTime)}–${esc(course.endTime)}</p>`;

    if(change.action==="addSessionDates")return `<section class="card" id="scheduleChangeForm"><h2>增列上課日期</h2>
      ${courseDetails}${course.location?`<p>${esc(course.location)}</p>`:""}
      <label for="scheduleChangeDates">上課日期（每行填一個 YYYY-MM-DD）</label>
      <textarea id="scheduleChangeDates" rows="4" placeholder="YYYY-MM-DD" ${saving}>${esc(change.dates)}</textarea>
      <p>新增的課程沿用所選課程的團別、時段與地點。既有課表和停課紀錄會保留。</p>
      <div class="row2"><button class="primary" onclick="submitScheduleChange()" ${saving}>${saving?"正在儲存…":"確認增列課程"}</button><button class="secondary" onclick="closeScheduleChange()" ${saving}>取消</button></div></section>`;
    if(change.action==="setEndDate")return `<section class="card" id="scheduleChangeForm"><h2>調整課表結束日</h2>
      ${courseDetails}<p>${esc(weekdayText(course.weekday))}｜目前期限：${esc(course.startDate||"未設定")} 至 ${esc(course.endDate||"未設定")}</p>
      <label for="scheduleChangeDate">課表結束日</label><input id="scheduleChangeDate" type="date" value="${esc(change.date)}" ${course.startDate?`min="${esc(course.startDate)}"`:""}>
      <p>請填入本課程最後的有效日期，日期可跨年。原有停課紀錄會保留。</p>
      <div class="row2"><button class="primary" onclick="submitScheduleChange()" ${saving}>${saving?"正在儲存…":"儲存課表結束日"}</button><button class="secondary" onclick="closeScheduleChange()" ${saving}>返回不變更</button></div></section>`;
    const restore=change.action==="restore";
    const undoNotice=restore&&change.standaloneCancellation;
    return `<section class="card" id="scheduleChangeForm"><h2>${undoNotice?"撤銷單日停課註記":restore?"確認恢復這堂課":"設定單日停課"}</h2>
      ${courseDetails}
      <label for="scheduleChangeDate">上課日期</label><input id="scheduleChangeDate" type="date" value="${esc(change.date)}" ${restore?"readonly":'onchange="updateScheduleChangeDateHint()"'}>
      ${restore?"":`<p id="scheduleChangeDateHint" class="notice" ${afterWeeklyEnd(course,change.date)?"":"hidden"}>所選日期已超過課表結束日，將補登這一天的停課註記給家長。</p>`}
      <label for="scheduleChangeReason">${undoNotice?"撤銷原因":restore?"復課原因":"停課原因"}</label><textarea id="scheduleChangeReason" maxlength="300" rows="2">${esc(change.reason)}</textarea>
      <p>${undoNotice?"撤銷後依固定課表顯示，原停課原因與操作紀錄會保留。":restore?"只恢復這堂課原訂的日期與時間，保留原停課與操作紀錄。":"只停所選日期這一堂課，其他上課日維持原安排。"}</p>
      <div class="row2"><button class="primary" onclick="submitScheduleChange()" ${saving}>${saving?"正在儲存…":undoNotice?"確認撤銷停課註記":restore?"確認取消停課並復課":"確認停課"}</button><button class="secondary" onclick="closeScheduleChange()" ${saving}>返回不變更</button></div></section>`;
  }

  function exceptionHistory(exceptions,scheduleById,exceptionLabel){
    const rows=exceptions.filter(x=>!state.scheduleExceptionDate||x.sessionDate===state.scheduleExceptionDate).slice().sort((a,b)=>String(b.sessionDate).localeCompare(String(a.sessionDate)));
    const items=rows.map(x=>{
      const course=scheduleById.get(String(x.scheduleId));
      const restore=x.status==="cancelled"&&course?.status==="active";
      const restored=x.standaloneCancellation?"已撤銷註記":"已復課";
      return `<div class="item" style="flex-wrap:wrap;gap:10px"><div style="flex:1 1 240px;min-width:0">
        <b>${esc(x.sessionDate)}｜${esc(exceptionLabel(x))}｜${x.status==="cancelled"?"停課":x.status==="rescheduled"?"改期":restored}</b>
        <small>${esc(x.reason||"未填原因")}${x.newDate?`<br>新日期：${esc(x.newDate)} ${esc(x.newStartTime||"")}${x.newEndTime?`–${esc(x.newEndTime)}`:""}`:""}${x.restoredAt?`<br>原停課原因：${esc(x.cancelledReason||"未填原因")}<br>復課操作人：${esc(x.restoredBy||"—")}`:""}</small>
        </div>${restore?`<button class="secondary" style="width:auto;margin:0;padding:8px 10px" onclick="restoreSchedulePrompt('${encodeId(x.scheduleId)}','${esc(x.sessionDate)}')">${x.standaloneCancellation?"撤銷停課註記":"取消停課／恢復上課"}</button>`:`<span class="badge ${x.status==="active"?"ok":"warn"}">${x.status==="active"?restored:"異動已保存"}</span>`}</div>`;
    }).join("");
    return `<div class="card" id="scheduleExceptionHistory"><h2>停課與復課紀錄</h2>
      <label for="scheduleExceptionDate">上課日期</label><input id="scheduleExceptionDate" type="date" value="${esc(state.scheduleExceptionDate)}">
      <div class="row2"><button class="secondary" onclick="filterScheduleExceptions()">查詢指定日期</button><button class="secondary" onclick="clearScheduleExceptionFilter()">顯示全部異動</button></div>
      <p>復課只恢復這一堂原訂課程。其他日期、原停課原因與操作紀錄會保留。</p>
      ${items||'<div class="notice">此條件沒有課程異動。</div>'}</div>`;
  }

  function scheduleTaskHeading(task,count){
    const meta={
      fixed:{icon:"📅",title:"固定課表",description:"匯入、預覽並啟用學期課表。",steps:["下載／編輯","匯入並預覽","正式啟用"]},
      exceptions:{icon:"🛑",title:"停課／復課",description:"只調整指定日期的一堂課，其他上課日不受影響。",steps:["選擇課程","填日期與原因","確認停課／復課"]},
      merge:{icon:"🎼",title:"單日分部併班",description:"分部老師請假時，安排同團另一分部老師接課。",steps:["選日期與分部","選接課老師","儲存安排"]}
    }[task];
    return `<section class="card course-workflow-heading"><button class="secondary" style="width:auto;margin:0 0 12px;padding:8px 12px" onclick="closeScheduleAdmin()">← 返回課表與行事曆</button><small>課表與行事曆</small><div class="student"><div><h1>${meta.icon} ${meta.title}</h1><p>${meta.description}</p></div><span class="badge ok">${count} 個課程規則</span></div><div class="course-workflow-steps" aria-label="操作步驟">${meta.steps.map((step,index)=>`<span><b>${index+1}</b>${step}</span>`).join("")}</div></section>`;
  }

  function sectionConversionForm(active){
    const change=state.sectionCourseConversion;
    if(!change)return "";
    const sections=active.filter(x=>x.courseType==="section"&&x.recurrence==="weekly");
    const ensembles=[...new Map(active.filter(x=>x.courseType==="ensemble").map(x=>
      [[x.groupName,x.courseName,x.location].join("|"),x])).values()];
    const saving=state.savingScheduleChange?"disabled":"";
    return `<section class="card" id="sectionCourseConversion">
      <h2>分部課調整為合奏課</h2>
      <label for="conversionFromDate">改課起日</label><input id="conversionFromDate" type="date" value="${esc(change.fromDate)}" ${saving}>
      <label for="conversionThroughDate">改課迄日</label><input id="conversionThroughDate" type="date" value="${esc(change.throughDate)}" ${saving}>
      <label for="conversionTemplate">合奏課</label><select id="conversionTemplate" ${saving}>
        ${ensembles.map(x=>`<option value="${esc(x.scheduleId)}" ${change.templateId===x.scheduleId?"selected":""}>${esc(x.courseName)}｜${esc(x.groupName)}${x.location?`｜${esc(x.location)}`:""}</option>`).join("")}
      </select>
      <fieldset><legend>選擇要調整的每週分部課</legend>
        ${sections.map(x=>`<label style="display:block;margin:8px 0"><input type="checkbox" name="conversionSection" value="${esc(x.scheduleId)}" ${change.scheduleIds.includes(x.scheduleId)?"checked":""} ${saving}> ${esc(x.courseName)}｜${esc(weekdayText(x.weekday))}｜${esc(x.startTime)}–${esc(x.endTime)}｜至 ${esc(x.endDate||"未設定")}</label>`).join("")}
      </fieldset>
      <p>沿用分部課的星期及時段，套用所選合奏課的團別與地點。改課迄日使用原課表的結束日。</p>
      <div class="row2"><button class="primary" onclick="submitSectionCourseConversion()" ${saving}>${saving?"正在儲存…":"確認改為合奏課"}</button><button class="secondary" onclick="closeSectionCourseConversion()" ${saving}>取消</button></div>
    </section>`;
  }

  window.openSectionCourseConversion=function(){
    if(state.savingScheduleChange||!isAdmin())return;
    state.scheduleChange=null;
    state.sectionCourseConversion={fromDate:"",throughDate:"",templateId:"",scheduleIds:[],schoolId:state.me.schoolId};
    render();
    requestAnimationFrame(()=>$("sectionCourseConversion")?.scrollIntoView({block:"start",behavior:"smooth"}));
  };
  window.closeSectionCourseConversion=function(){
    if(state.savingScheduleChange)return;
    state.sectionCourseConversion=null;
    render();
  };
  window.submitSectionCourseConversion=async function(){
    const change=state.sectionCourseConversion;
    if(!change||state.savingScheduleChange||!isAdmin()||change.schoolId!==state.me.schoolId)return;
    const scheduleIds=[...document.querySelectorAll("#sectionCourseConversion input[name='conversionSection']:checked")].map(input=>input.value);
    const fromDate=$("conversionFromDate")?.value,throughDate=$("conversionThroughDate")?.value,templateId=$("conversionTemplate")?.value;
    if(!fromDate||!throughDate||!templateId||!scheduleIds.length){toast("請選擇改課日期、分部課與合奏課");return}
    const body={action:"convertSectionsToEnsemble",fromDate,throughDate,templateId,scheduleIds};
    Object.assign(change,body);
    state.savingScheduleChange=true;
    render();
    try{
      const result=await api("/api/school-schedule",{method:"PATCH",body:JSON.stringify(body)});
      await loadSchedule();
      state.sectionCourseConversion=null;
      state.schedulePreview=null;
      toast(`✅ 已調整 ${result.count} 個分部課時段為合奏課`);
    }catch(error){toast("❌ "+error.message)}
    finally{state.savingScheduleChange=false;render()}
  };

  function scheduleAdmin(){
    const data=state.schoolSchedule||{items:[],exceptions:[],scheduleState:{status:"draft"}},items=data.items||[],exceptions=data.exceptions||[],scheduleState=data.scheduleState||{status:"draft"};
    const active=items.filter(x=>x.status==="active"),isLive=scheduleState.status==="active",preview=state.schedulePreview;
    const scheduleById=new Map(items.map(x=>[String(x.scheduleId),x]));
    const groupLabel=group=>{
      const names=String(group||"").split(",").map(x=>x.trim()).filter(Boolean);
      return names.length?names.map(x=>x==="ALL"?"全團":x.endsWith("團")?x:`${x}團`).join("、"):"全團";
    };
    const exceptionLabel=x=>{
      const course=scheduleById.get(String(x.scheduleId||""));
      return course?`${groupLabel(course.groupName)}｜${course.courseName||typeText(course.courseType)}`:"課程已不在目前課表（請核對原紀錄）";
    };
    const legacyWarning=active.length===14?`<div class="notice" style="margin-top:10px;border:1px solid #f59e0b"><b>⚠️ 偵測到舊版 14 筆課表</b><br>舊版課表可能包含不正確的固定規則。請下載「本校課表範本」確認後，再用「匯入並取代」修正。</div>`:"";
    const statePanel=isLive
      ?`<div class="notice" style="margin-top:12px;border:1px solid #16a34a"><b>🟢 課表已正式啟用</b><br>家長首頁與老師點名都會依此課表執行；非上課日、停課日不可點名。<br><small>啟用時間：${esc(scheduleState.activatedAt||"—")}</small></div><button class="secondary" style="width:100%;margin-top:8px" onclick="setScheduleDraft()">暫停正式課表／切回草稿</button>`
      :`<div class="notice" style="margin-top:12px;border:1px solid #f59e0b"><b>🟡 課表目前為草稿</b><br>可先預覽與核對；尚未套用到家長首頁，也不限制老師點名。確認無誤後再正式啟用。</div><button class="secondary" style="width:100%;margin-top:8px" onclick="previewScheduleDate()">👀 預覽指定日期</button><button class="primary" style="margin-top:8px" onclick="activateSchoolSchedule()">✅ 正式啟用課表</button>`;
    const previewPanel=preview?`<div class="card"><div class="student"><div><h2 style="margin:0">👀 課表預覽｜${esc(preview.date)}</h2><div class="muted">預覽草稿，不影響家長與老師</div></div><button class="secondary" style="width:auto;margin:0;padding:8px 10px" onclick="clearSchedulePreview()">關閉</button></div>${preview.items?.length?preview.items.map(x=>`<div class="item"><div><b>${esc(x.courseName)}</b><small>${esc(x.groupName||"全團")}｜${esc(x.startTime)}–${esc(x.endTime)}${x.location?`｜📍 ${esc(x.location)}`:""}</small></div><span class="badge ${x.effectiveStatus==="cancelled"?"bad":"ok"}">${x.effectiveStatus==="cancelled"?"停課":"上課"}</span></div>`).join(""):'<div class="notice" style="margin-top:10px">此日期沒有排定固定課程。</div>'}</div>`:"";
    const task=["fixed","exceptions","merge"].includes(state.scheduleAdminTask)?state.scheduleAdminTask:"fixed";
    const heading=scheduleTaskHeading(task,active.length);
    const scheduleList=`<div class="card" id="schoolScheduleList"><h2>${task==="exceptions"?"選擇要停課的課程":"目前固定課表"}</h2>${task==="exceptions"?'<p>先找到課程並按「設定停課」，下一步再選擇實際停課日期。</p>':""}${active.length?active.map(x=>{
      const weekly=x.recurrence==="weekly",id=encodeId(x.scheduleId);
      const action=task==="exceptions"?`<button class="secondary" style="width:auto;margin:0;padding:8px 10px" onclick="cancelSchedulePrompt('${id}')">設定停課</button>`:
        weekly?`<button class="secondary" style="width:auto;margin:0;padding:8px 10px" onclick="editScheduleEndDate('${id}')">調整結束日</button>`:`<button class="secondary" style="width:auto;margin:0;padding:8px 10px" onclick="addSchoolSessionDates('${id}')">增列上課日期</button>`;
      return `<div class="item"><div><b>${esc(x.courseName)}</b><small>${esc(typeText(x.courseType))}｜${esc(x.groupName||"全團")}｜${weekly?esc(weekdayText(x.weekday)):esc(x.sessionDate)}｜${esc(x.startTime)}–${esc(x.endTime)}${x.location?`｜📍 ${esc(x.location)}`:""}${weekly?`<br>課表期限：${esc(x.startDate||"未設定")} 至 ${esc(x.endDate||"未設定")}`:""}</small></div>${action}</div>`;
    }).join(""):'<div class="notice">尚未建立課表，請先回到「固定課表」匯入並啟用。</div>'}</div>`;
    if(task==="merge")return heading+sectionMergeCard();
    if(task==="exceptions")return heading+scheduleList+scheduleChangeForm()+exceptionHistory(exceptions,scheduleById,exceptionLabel);
    return `${heading}<div class="card hero"><h2>固定課表設定</h2><div class="notice">上學期的每週課程可設定到隔年。請用下方「調整結束日」選擇實際課表期限。整份課表也可下載後以 Excel 編輯並重新匯入。<details style="margin-top:8px"><summary>查看 CSV 星期代碼</summary>weekday：1=週一、2=週二、3=週三、4=週四、5=週五、6=週六、0=週日。上學期的 endDate 可填隔年日期，例如 2027-01-08。</details></div>${statePanel}${legacyWarning}${active.some(x=>x.recurrence==="weekly"&&x.courseType==="section")&&active.some(x=>x.courseType==="ensemble")?'<button class="secondary" style="width:100%;margin-top:8px" onclick="openSectionCourseConversion()">分部課調整為合奏課</button>':""}<button class="primary" onclick="downloadSchoolScheduleTemplate()">📥 下載本校課表範本</button><button class="secondary" style="width:100%;margin-top:8px" onclick="document.getElementById('scheduleCsv').click()">📤 匯入課表並預覽</button><input id="scheduleCsv" type="file" accept=".csv,text/csv" style="display:none" onchange="importScheduleCsv(this.files[0])"></div>${sectionConversionForm(active)}${previewPanel}${scheduleList}${scheduleChangeForm()}`;
  }

  function showScheduleChange(){
    render();requestAnimationFrame(()=>document.getElementById("scheduleChangeForm")?.scrollIntoView({block:"start",behavior:"smooth"}));
  }
  window.editScheduleEndDate=function(encodedId){
    if(state.savingScheduleChange)return;
    const scheduleId=decodeURIComponent(encodedId),course=(state.schoolSchedule?.items||[]).find(x=>x.scheduleId===scheduleId);
    if(course?.status!=="active"||course.recurrence!=="weekly"){toast("請選擇使用中的每週課程");return}
    state.scheduleAdminTask="fixed";
    state.scheduleChange={action:"setEndDate",scheduleId,date:course.endDate||"",expectedEndDate:course.endDate||"",schoolId:state.me?.schoolId};
    showScheduleChange();
  };
  window.addSchoolSessionDates=function(encodedId){
    if(state.savingScheduleChange)return;
    const scheduleId=decodeURIComponent(encodedId);
    const course=(state.schoolSchedule?.items||[]).find(x=>x.scheduleId===scheduleId);
    if(course?.status!=="active"||course.recurrence!=="date"){toast("請選擇使用中的指定日期課程");return}
    state.scheduleAdminTask="fixed";
    state.scheduleChange={action:"addSessionDates",scheduleId,dates:"",schoolId:state.me?.schoolId};
    showScheduleChange();
  };
  window.updateScheduleChangeDateHint=function(){
    const change=state.scheduleChange,hint=$("scheduleChangeDateHint");
    if(!change||!hint)return;
    const course=(state.schoolSchedule?.items||[]).find(x=>x.scheduleId===change.scheduleId);
    hint.hidden=!afterWeeklyEnd(course,String($("scheduleChangeDate")?.value||""));
  };
  window.cancelSchedulePrompt=function(encodedId){
    if(state.savingScheduleChange)return;
    const scheduleId=decodeURIComponent(encodedId);
    if(!(state.schoolSchedule?.items||[]).some(x=>x.scheduleId===scheduleId)){toast("請重新讀取課表");return}
    state.scheduleAdminTask="exceptions";
    state.scheduleChange={action:"exception",scheduleId,date:new Date().toLocaleDateString("sv-SE"),reason:"學校行程調整",schoolId:state.me?.schoolId};showScheduleChange();
  };
  window.filterScheduleExceptions=function(){state.scheduleExceptionDate=String($("scheduleExceptionDate")?.value||"");render()};
  window.clearScheduleExceptionFilter=function(){state.scheduleExceptionDate="";render()};
  window.closeScheduleChange=function(){if(state.savingScheduleChange)return;state.scheduleChange=null;render()};
  window.restoreSchedulePrompt=function(encodedId,date){
    if(state.savingScheduleChange)return;
    const scheduleId=decodeURIComponent(encodedId),course=(state.schoolSchedule?.items||[]).find(x=>x.scheduleId===scheduleId);
    const previous=(state.schoolSchedule?.exceptions||[]).find(x=>x.scheduleId===scheduleId&&x.sessionDate===date);
    if(!course||previous?.status!=="cancelled"){toast("請重新讀取課表後再操作");return}
    state.scheduleAdminTask="exceptions";
    state.scheduleChange={action:"restore",scheduleId,date,reason:previous.standaloneCancellation?"撤銷單日停課註記":"原停課安排取消，恢復原訂上課",expectedUpdatedAt:previous.updatedAt,standaloneCancellation:previous.standaloneCancellation===true,schoolId:state.me?.schoolId};showScheduleChange();
  };
  window.submitScheduleChange=async function(){
    const change=state.scheduleChange;if(!change||state.savingScheduleChange)return;
    if(!isAdmin()||change.schoolId!==state.me?.schoolId){toast("學校已切換，請重新讀取課表");return}
    const editing=change.action==="setEndDate",adding=change.action==="addSessionDates";
    const date=change.action==="restore"?change.date:String($("scheduleChangeDate")?.value||"");
    const reason=String($("scheduleChangeReason")?.value||"").trim();
    const dateFormat=/^\d{4}-\d{2}-\d{2}$/;
    let body;
    if(adding){
      const dates=String($("scheduleChangeDates")?.value||"").trim();
      const sessionDates=[...new Set(dates.split(/\s+/).filter(Boolean))];
      if(!sessionDates.length||sessionDates.length>100||sessionDates.some(value=>!dateFormat.test(value))){
        toast("請填寫 1 至 100 個上課日期（YYYY-MM-DD）");return;
      }
      change.dates=dates;
      body={action:change.action,scheduleId:change.scheduleId,sessionDates};
    }else{
      if(!dateFormat.test(date)||!editing&&!reason){toast(editing?"請選擇課表結束日":"請選擇上課日期並填寫原因");return}
      const course=(state.schoolSchedule?.items||[]).find(x=>x.scheduleId===change.scheduleId);
      const standaloneCancellation=change.action==="exception"&&afterWeeklyEnd(course,date);
      body=editing?{action:change.action,scheduleId:change.scheduleId,endDate:date,expectedEndDate:change.expectedEndDate}:
        {action:change.action,scheduleId:change.scheduleId,sessionDate:date,status:"cancelled",reason,expectedUpdatedAt:change.expectedUpdatedAt,...(standaloneCancellation?{standaloneCancellation:true}:{})};
      Object.assign(change,{date,reason});
    }
    state.savingScheduleChange=true;render();
    try{
      const result=await api("/api/school-schedule",{method:"PATCH",body:JSON.stringify(body)});
      state.schedulePreview=null;await loadSchedule();state.scheduleChange=null;
      if(adding){
        toast(result.count?`✅ 已新增 ${result.count} 堂固定課程`:"所選日期已有相同課程");
      }else{
        if(!editing)state.scheduleExceptionDate=date;
        toast(editing?"✅ 已更新課表結束日":change.action==="restore"?(change.standaloneCancellation?"✅ 已撤銷停課註記":"✅ 已取消停課，恢復原訂上課"):"✅ 已設定單日停課，家長可查詢停課原因");
      }
    }catch(e){toast("❌ "+e.message)}
    finally{state.savingScheduleChange=false;render();requestAnimationFrame(()=>document.getElementById(state.scheduleChange?"scheduleChangeForm":editing||adding?"schoolScheduleList":"scheduleExceptionHistory")?.scrollIntoView({block:"start",behavior:"smooth"}))}
  };

  const scheduleHeaders=["courseType","courseName","groupName","recurrence","weekday","startDate","endDate","sessionDate","startTime","endTime","location","note"];
  const requiredScheduleHeaders=["courseType","courseName","groupName","recurrence","weekday","startDate","endDate","sessionDate","startTime","endTime","note"];
  const sacredEnsembleDates=["2026-09-08","2026-09-15","2026-09-22","2026-09-29","2026-10-06","2026-10-13","2026-10-20","2026-10-27","2026-11-03","2026-11-10","2026-11-17","2026-11-24","2026-12-01","2026-12-08","2026-12-15","2026-12-22","2026-12-29"];
  const sacredComprehensiveDates=["2026-09-18","2026-10-02","2026-10-16","2026-10-30","2026-11-20","2026-11-27","2026-12-04"];

  function sacredHeartTemplate(){
    return [
      ["section","A團分部課","A","weekly","1","2026-09-01","2026-12-31","","17:40","18:30","音樂教室1/2、A／B團練教室區","週一"],
      ["section","A團分部課","A","weekly","3","2026-09-01","2026-12-31","","17:40","18:30","音樂教室1/2、A／B團練教室區","週三"],
      ["section","B團分部課","B","weekly","2","2026-09-01","2026-12-31","","17:40","18:30","音樂教室1/2、A／B團練教室區","週二"],
      ["section","B團分部課","B","weekly","4","2026-09-01","2026-12-31","","17:40","18:30","音樂教室1/2、A／B團練教室區","週四"],
      ["section","儲備團分部課","儲備","weekly","5","2026-10-02","2026-12-31","","17:10","18:30","音樂教室1/2、A／B團練教室區","10/2 起"],
      ...sacredEnsembleDates.map(d=>[
        "ensemble","A、B團合奏課","A,B","date","","","",d,"12:30","13:20",
        "A／B團練教室區","指定日期"
      ]),
      ...sacredComprehensiveDates.map(d=>["comprehensive","弦樂團體活動","A,B,儲備","date","","","",d,"08:45","10:15","音樂教室1/2、A／B團練教室區","固定日期"])
    ];
  }

  function starterTemplate(){
    const school=String(state.me?.schoolName||"");
    if(school.includes("聖心"))return sacredHeartTemplate();
    if(school.includes("忠義")){
      return [
        ["section","A團分部課","A","weekly","2","","","","","","","週二；請補上學期日期、上課時間與地點"],
        ["section","A團分部課","A","weekly","4","","","","","","","週四；請補上學期日期、上課時間與地點"]
      ];
    }
    return [
      ["section","A團分部課","A","weekly","","","","","","","","請填 weekday、學期起訖、時間與地點"],
      ["section","B團分部課","B","weekly","","","","","","","","請填 weekday、學期起訖、時間與地點"],
      ["section","儲備團分部課","儲備","weekly","","","","","","","","不需要的列可刪除"]
    ];
  }

  function exportRowsFromCurrent(){
    const items=(state.schoolSchedule?.items||[]).filter(x=>x.status==="active");
    if(!items.length)return starterTemplate();
    return items.map(x=>[
      x.courseType||"",
      x.courseName||"",
      x.groupName||"",
      x.recurrence||"weekly",
      x.recurrence==="weekly"?String(x.weekday??""):"",
      x.startDate||"",
      x.endDate||"",
      x.recurrence==="date"?(x.sessionDate||""):"",
      x.startTime||"",
      x.endTime||"",
      x.location||"",
      x.note||""
    ]);
  }

  window.downloadSchoolScheduleTemplate=function(){
    const school=String(state.me?.schoolName||"本校").replace(/[\\/:*?"<>|]/g,"_");
    const rows=[scheduleHeaders,...exportRowsFromCurrent()];
    const csv="\uFEFF"+rows.map(r=>r.map(v=>`"${escCsv(v)}"`).join(",")).join("\r\n");
    const blob=new Blob([csv],{type:"text/csv;charset=utf-8"}),a=document.createElement("a");
    a.href=URL.createObjectURL(blob);
    a.download=school+"_課表匯入範本.csv";
    a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),500);
    toast("✅ 已下載本校課表範本，可用 Excel 編輯");
  };
  function parseCsv(text){const rows=[];let row=[],cell="",quote=false;for(let i=0;i<text.length;i++){const ch=text[i];if(ch==='"'&&quote&&text[i+1]==='"'){cell+='"';i++}else if(ch==='"')quote=!quote;else if(ch===","&&!quote){row.push(cell);cell=""}else if((ch==="\n"||ch==="\r")&&!quote){if(ch==="\r"&&text[i+1]==="\n")i++;row.push(cell);if(row.some(x=>x.trim()))rows.push(row);row=[];cell=""}else cell+=ch}row.push(cell);if(row.some(x=>x.trim()))rows.push(row);return rows}
  window.importScheduleCsv=async function(file){
    if(!file)return;
    try{
      const rows=parseCsv((await file.text()).replace(/^\uFEFF/,""));
      if(rows.length<2)throw new Error("CSV 沒有課程資料");
      const head=rows[0].map(x=>x.trim());
      const missing=requiredScheduleHeaders.filter(h=>!head.includes(h));
      if(missing.length)throw new Error("CSV 缺少欄位："+missing.join("、"));
      const items=rows.slice(1).map(r=>Object.fromEntries(head.map((h,i)=>[h,(r[i]||"").trim()])));
      const normalizeTime=v=>{
        const s=String(v||"").trim();
        const m=s.match(/^([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/);
        return m?String(m[1]).padStart(2,"0")+":"+m[2]:"";
      };
      const validDate=v=>/^\d{4}-\d{2}-\d{2}$/.test(String(v||""));
      items.forEach((x,i)=>{
        const row=i+2;
        if(!x.courseType||!x.courseName||!x.groupName)throw new Error(`第 ${row} 列缺少課程類型、名稱或團別`);
        x.startTime=normalizeTime(x.startTime);x.endTime=normalizeTime(x.endTime);
        if(!x.startTime||!x.endTime)throw new Error(`第 ${row} 列上課時間格式不正確，請使用 HH:mm（例如 17:40）`);
        if(x.recurrence==="weekly"){
          const wd=Number(x.weekday);
          if(x.weekday===""||!Number.isInteger(wd)||wd<0||wd>6)throw new Error(`第 ${row} 列 weekday 請填 0–6（1=週一、2=週二…）`);
          x.weekday=wd;
        }else if(x.recurrence==="date"){
          if(!validDate(x.sessionDate))throw new Error(`第 ${row} 列指定日期請填 YYYY-MM-DD`);
          x.weekday=0;
        }else throw new Error(`第 ${row} 列 recurrence 只能是 weekly 或 date`);
      });
      const school=String(state.me?.schoolName||"本校");
      const warning=`準備將「${school}」課表匯入 ${items.length} 筆並取代目前設定。\n\n各學校課表互相獨立；現有課程規則與停課異動會被新版取代。\n\n確認繼續？`;
      if(!confirm(warning))return;
      await api("/api/school-schedule",{method:"POST",body:JSON.stringify({mode:"replace",items})});
      toast(`✅ 已匯入 ${items.length} 筆課表，目前為草稿，請預覽後正式啟用`);
      await loadSchedule();render();
    }catch(e){toast("❌ "+e.message)}
    finally{const i=document.getElementById("scheduleCsv");if(i)i.value=""}
  };

  const baseAdmin=typeof adminPage==="function"?adminPage:null;
  if(baseAdmin)adminPage=function(){const html=baseAdmin();return html.replace("</div>",'</div><div class="card"><h2>📅 課程管理</h2><div class="notice">統一維護固定課表、指定日期課程與臨時停課。</div><button class="primary" onclick="openScheduleAdmin()">開啟課表管理</button></div>')};

  const baseRender=render;
  render=function(){if(isAdmin()&&state.page==="schoolSchedule"){document.getElementById("app").innerHTML=shell(scheduleAdmin());return}return baseRender()};
})();
