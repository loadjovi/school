(()=>{
  state.privateLessons=state.privateLessons||[];
  state.privateLessonToday=state.privateLessonToday||"";
  state.privateLessonNowTime=state.privateLessonNowTime||"";
  state.activePrivateLessonId=state.activePrivateLessonId||"";
  state.privateBookingStudentId=state.privateBookingStudentId||"";
  state.expandedPrivateLessonId=state.expandedPrivateLessonId||"";
  state.showPrivateParentWaiting=Boolean(state.showPrivateParentWaiting);
  state.showPrivateHistory=Boolean(state.showPrivateHistory);
  let privatePoll=null;
  // Local unsent drafts survive redraws; never persist ratings/reviews until confirmation.
  const parentReviewDrafts=new Map();
  const reviewDraftKey=lessonId=>String(lessonId||"");
  function captureParentReviewDraft(lessonId){
    const k=lessonDomKey(lessonId),rating=document.getElementById("rating_"+k),review=document.getElementById("review_"+k);
    const old=parentReviewDrafts.get(reviewDraftKey(lessonId))||{};
    parentReviewDrafts.set(reviewDraftKey(lessonId),{
      rating:rating?Number(rating.value||0):Number(old.rating||0),
      review:review?String(review.value||""):String(old.review||"")
    });
  }
  function isParentReviewEditing(){
    if(state.me?.role!=="parent")return false;
    if(String(document.activeElement?.id||"").startsWith("review_"))return true;
    return (state.privateLessons||[]).some(x=>{
      if(workflow(x)!=="awaiting_parent")return false;
      const k=lessonDomKey(x.lessonId),draft=parentReviewDrafts.get(reviewDraftKey(x.lessonId));
      const rating=Number(document.getElementById("rating_"+k)?.value??draft?.rating??x.teacherRating??0);
      const review=String(document.getElementById("review_"+k)?.value??draft?.review??x.teacherReview??"");
      return rating!==Number(x.teacherRating||0)||review!==String(x.teacherReview||"");
    });
  }

  const workflowText={scheduled:"已預約",awaiting_parent:"待家長確認",issue:"家長回報問題",completed:"流程完成",cancelled:"已停課"};
  const workflowClass={scheduled:"warn",awaiting_parent:"warn",issue:"bad",completed:"ok",cancelled:"bad"};
  const notificationTypeText={scheduled:"預約",rescheduled:"改期",cancelled:"停課",completed:"完課確認",confirmed:"家長確認",issue:"問題回報"};
  const prefersLine=()=>document.documentElement?.dataset?.lineFirstNotifications==="true";
  const emailText={skipped_line_accepted:"LINE 已受理，本次不重複寄 Email",sent:"Email 已寄送",accepted:"Email 已受理發送",partial:"Email 部分寄送",failed:"Email 寄送失敗",unknown:"Email 狀態待確認",not_configured:"Email 尚未設定",no_recipients:"尚無收件人 Email",disabled:"Email 通知已由後台關閉",pending:"Email 準備中",not_required:""};
  function localDate(){const d=new Date(),x=new Date(d.getTime()-d.getTimezoneOffset()*60000);return x.toISOString().slice(0,10)}
  function localTime(){const d=new Date();return `${String(d.getHours()).padStart(2,"0")}:${String(d.getMinutes()).padStart(2,"0")}`}
  function shiftDate(date,days){const d=new Date(`${date}T12:00:00`);d.setDate(d.getDate()+Number(days||0));const x=new Date(d.getTime()-d.getTimezoneOffset()*60000);return x.toISOString().slice(0,10)}
  function today(){return state.privateLessonToday||localDate()}
  function nowTime(){return state.privateLessonNowTime||localTime()}
  function workflow(x){
    if(x?.workflowStatus)return String(x.workflowStatus);
    if(x?.status==="cancelled")return "cancelled";
    if(x?.status==="scheduled")return "scheduled";
    if(x?.status==="completion_issue"||x?.parentConfirmation==="issue")return "issue";
    if(x?.status==="teacher_completed"||x?.parentConfirmation==="pending")return "awaiting_parent";
    return "completed";
  }
  function canChange(x){const date=String(x.lessonDate||""),start=String(x.startTime||"");return workflow(x)==="scheduled"&&(today()<date||today()===date&&start&&nowTime()<start)}
  function canComplete(x){const date=String(x.lessonDate||""),end=String(x.endTime||"");return workflow(x)==="issue"||workflow(x)==="scheduled"&&(date<today()||date===today()&&end&&nowTime()>=end)}
  function teacherAccount(){return state.me?.role!=="admin"&&!!state.me?.capabilities?.private}
  function needsLessonCatchup(x){return workflow(x)==="scheduled"&&String(x.lessonDate||"")<today()}
  function teacherLabel(x){const raw=String(x?.teacherName||"").trim(),name=raw&&!raw.includes("@")?raw:"個別課老師";return /老師$/.test(name)?name:`${name}老師`}
  function currentStudentMeta(id){
    const st=(state.students||[]).find(x=>String(x.studentId)===String(id))||{};
    return {
      name:String(st.name||id||"學生"),
      groupName:String(st.groupName||""),
      section:String(st.section||""),
      instrument:String(st.instrument||""),
      grade:String(st.grade||"")
    };
  }
  function currentStudentName(id){return currentStudentMeta(id).name}
  function studentMetaLine(id){
    const st=currentStudentMeta(id),bits=[];
    if(st.groupName)bits.push(st.groupName+"團");
    if(st.section&&st.section!=="待確認")bits.push(st.section);
    if(st.instrument)bits.push(st.instrument);
    if(st.grade)bits.push(st.grade);
    return bits.join("｜");
  }
  function weeklyGoalEditor(x,scope){
    const goals=Array.isArray(x.weeklyPracticeGoals)?x.weeklyPracticeGoals:[];
    return `<div class="private-weekly-goals" style="margin-top:12px;padding:12px;border-radius:10px;background:#f0f7f5">
      <b>🎯 本週建議練習（選填）</b>
      <div class="muted">最多 3 項；完課送出後，家長會在自主練習看到這些建議。請寫具體曲目、小節或練習方式。</div>
      ${[0,1,2].map(i=>`<label>練習重點 ${i+1}</label><input type="text" maxlength="120" id="${scope}WeeklyGoal_${i}" value="${esc(goals[i]||"")}" placeholder="${["例：降 E 大調音階，慢速 60 BPM","例：第 18～24 小節換把練習","例：注意右手運弓與節奏"][i]}">`).join("")}
    </div>`;
  }
  function weeklyGoalsFromEditor(scope){
    return [0,1,2].map(i=>document.getElementById(scope+"WeeklyGoal_"+i)?.value?.trim()||"").filter(Boolean);
  }
  function teacherGoalPracticePanel(x){
    if(!Array.isArray(x.weeklyPracticeGoals)||!x.weeklyPracticeGoals.some(Boolean))return "";
    return `<details id="goalPractice_${lessonDomKey(x.lessonId)}" style="margin-top:12px;border:1px solid #dce6e2;border-radius:10px;padding:12px" ontoggle="loadPrivateGoalPractice(this,'${esc(x.studentId)}','${esc(x.lessonId)}')"><summary style="cursor:pointer;min-height:44px;align-content:center;font-weight:800">🎯 查看課後練習進度</summary><div data-goal-practice-body><p class="muted">展開後查看家長打卡紀錄。</p></div><button type="button" class="secondary" style="min-height:44px" onclick="loadPrivateGoalPractice(this.closest('details'),'${esc(x.studentId)}','${esc(x.lessonId)}',true)">更新練習進度</button></details>`;
  }
  window.loadPrivateGoalPractice=async function(details,studentId,lessonId,force=false){
    if(!details?.open||details.dataset.loading||details.dataset.loaded&&!force)return;
    const body=details.querySelector("[data-goal-practice-body]");if(!body)return;
    const actor=String(state.me?.schoolId||"")+":"+String(state.me?.email||"");details.dataset.loading="true";body.textContent="正在讀取練習進度…";
    try{
      const result=await api(`/api/private-lesson-practice?studentId=${encodeURIComponent(studentId)}&lessonId=${encodeURIComponent(lessonId)}`);
      if(details.isConnected===false||actor!==String(state.me?.schoolId||"")+":"+String(state.me?.email||""))return;
      body.innerHTML=`<p class="muted">家長已回報 ${Number(result.totalSessions||0)} 次・${Number(result.totalMinutes||0)} 分鐘${result.lastPracticeDate?"・最近 "+esc(result.lastPracticeDate):""}</p>${(result.goals||[]).map(goal=>`<div class="item"><div><b>${esc(goal.text)}</b><small>${Number(goal.practiceCount||0)} 次・${Number(goal.minutes||0)} 分鐘${goal.lastPracticeDate?"｜最近 "+esc(goal.lastPracticeDate):""}</small></div><span class="badge ${goal.practiceCount?"ok":"warn"}">${goal.practiceCount?"有練習紀錄":"尚無紀錄"}</span></div>`).join("")}${result.records?.length?`<details><summary style="cursor:pointer;min-height:44px;align-content:center">查看每次打卡</summary>${result.records.map(row=>`<div class="item" style="display:block"><b>${esc(row.practiceDate)}｜${Number(row.minutes||0)} 分鐘</b><small>有練習：${esc(row.goalText)}</small><small>${esc(row.practiceContent||"")}</small></div>`).join("")}</details>`:""}<p class="muted">僅表示已回報練習，不代表已熟練。</p>`;details.dataset.loaded="true";
    }catch(error){if(details.isConnected!==false&&actor===String(state.me?.schoolId||"")+":"+String(state.me?.email||""))body.textContent="讀取失敗："+error.message+"，請按更新重試。"}
    finally{delete details.dataset.loading}
  };
  function teacherLessonHeader(x,badge){
    const st=currentStudentMeta(x.studentId),meta=studentMetaLine(x.studentId),expanded=String(state.expandedPrivateLessonId||"")===String(x.lessonId);
    return `<div class="private-student-card-head" onclick="toggleTeacherPrivateLesson('${esc(x.lessonId)}')">
      <div class="private-student-card-main">
        <div class="private-student-name">${esc(st.name)}</div>
        ${meta?`<div class="private-student-meta">${esc(meta)}</div>`:""}
        <div class="private-student-time">${esc(x.lessonDate)}｜${esc(x.startTime||"")}～${esc(x.endTime||"")}｜${esc(teacherLabel(x))}</div>
      </div>
      <div class="private-student-card-status">${badge}<span class="private-student-card-arrow">${expanded?"⌃":"⌄"}</span></div>
    </div>`;
  }
  function lessonDomKey(id){return String(id||"").replace(/[^a-zA-Z0-9_-]/g,"_")}
  function ratingStars(value){const n=Math.max(0,Math.min(5,Number(value||0)));return "★".repeat(n)+"☆".repeat(5-n)}
  function fmtEmailAt(v){if(!v)return "";try{return new Intl.DateTimeFormat("zh-TW",{timeZone:"Asia/Taipei",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hour12:false}).format(new Date(v))}catch{return ""}}
  function emailStatusLine(x){
    const label=emailText[x?.emailNotificationStatus]||"";if(!label)return "";
    const type=notificationTypeText[x?.emailNotificationType]||"通知",total=Number(x?.emailNotificationRecipients||0),rawSent=Number(x?.emailNotificationSentCount||0),accepted=Number(x?.emailNotificationAcceptedCount||0),failed=Number(x?.emailNotificationFailedCount||0),processed=x?.emailNotificationStatus==="sent"&&total&&rawSent===0?total:x?.emailNotificationStatus==="accepted"?(accepted||total):rawSent,at=fmtEmailAt(x?.emailNotificationAt),resend=Number(x?.emailNotificationResendCount||0);
    return `📩 ${type}：${label}${total?`｜${processed}/${total} 位${failed?`（失敗 ${failed}）`:""}`:""}${at?`｜${at}`:""}${resend?`｜重寄 ${resend} 次`:""}`;
  }
  function lineStatusLine(x){
    const labels={accepted:"LINE 已受理，實際收件待確認",partial:"部分 LINE 已受理，其餘通知未完成",failed:"LINE 發送失敗",not_bound:"尚無可用的 LINE 收件綁定",not_configured:"LINE 尚未設定",disabled:"LINE 通知未啟用",pending:"LINE 通知待處理，尚未確認受理",unconfirmed:"LINE 發送結果待確認",unknown:"LINE 通知結果待確認",no_recipients:"目前沒有可通知的 LINE 收件人",obsolete:"通知狀態已更新，本次未發送 LINE"};
    const label=labels[x?.lineNotificationStatus]||(x?.lineNotificationStatus?"LINE 通知結果待確認":"");
    if(!label)return "";
    const count=Number(x.lineNotificationResendCount||0),at=fmtEmailAt(x.lineNotificationAt);
    return `💬 ${label}${at?`｜${at}`:""}${count?`｜重發 ${count} 次`:""}`;
  }
  function notifyToast(result,successText,{emailOnly=false}={}){
    const m=result?.emailNotification||{},item=result?.item||{};
    // The lesson can retain an older booking LINE result when the current
    // notification stops before dispatch. Do not label that old receipt as the
    // result of a new completion or confirmation attempt.
    const currentItemLine=!item.emailNotificationAt||!item.lineNotificationAt||item.emailNotificationAt===item.lineNotificationAt;
    const line=emailOnly?"":result?.lineNotification?.status||(currentItemLine?item.lineNotificationStatus:"")||"";
    const lineLabels={accepted:"LINE 已受理，實際收件待確認",partial:"部分 LINE 已受理，其餘通知未完成",failed:"LINE 發送失敗",not_bound:"尚無可用的 LINE 收件綁定",not_configured:"LINE 尚未設定",disabled:"LINE 通知未啟用",pending:"LINE 通知待處理，尚未確認受理",unconfirmed:"LINE 發送結果待確認",unknown:"LINE 通知結果待確認",no_recipients:"目前沒有可通知的 LINE 收件人",obsolete:"通知狀態已更新，本次未發送 LINE"};
    const notes=[];
    if(m.status==="skipped_line_accepted"&&!emailOnly)notes.push("LINE 已受理，實際收件待確認；本次不重複寄 Email");
    else if(line)notes.push(lineLabels[line]||"LINE 通知結果待確認");
    const mailAccepted=Number(m.acceptedCount||m.sentCount||0);
    if(!line||emailOnly||mailAccepted>0){
      if(m.status==="sent"||m.status==="accepted")notes.push(`Email 已受理 ${mailAccepted||m.recipientCount||1} 位，實際收件待確認`);
      else if(m.status==="partial")notes.push(mailAccepted?`Email 已受理 ${mailAccepted} 位，其餘通知未完成`:"Email 通知未完整受理");
      else if(m.status==="no_recipients")notes.push("目前尚無可通知的 Email");
      else if(m.status==="not_configured")notes.push("Email 尚未設定");
      else if(m.status==="disabled")notes.push("Email 通知目前關閉");
      else if(m.status==="failed")notes.push("Email 發送失敗，平台資料已同步");
      else if(["unknown","pending","unconfirmed"].includes(m.status))notes.push("Email 發送結果待確認");
    }
    toast(`✅ ${successText}${notes.length?"；"+notes.join("；"):""}`);
  }
  function sortedLessons(rows=state.privateLessons){
    const rank={awaiting_parent:0,issue:1,scheduled:2,completed:3,cancelled:4};
    return [...(rows||[])].sort((a,b)=>{
      const wa=workflow(a),wb=workflow(b),r=(rank[wa]??9)-(rank[wb]??9);if(r)return r;
      if(wa==="scheduled")return String(a.lessonDate).localeCompare(String(b.lessonDate))||String(a.startTime).localeCompare(String(b.startTime));
      return String(b.lessonDate).localeCompare(String(a.lessonDate))||String(b.startTime).localeCompare(String(a.startTime));
    });
  }
  function scheduleEditor(x,source){
    if(!canChange(x))return "";
    const k=`${source}_${lessonDomKey(x.lessonId)}`;
    return `<details class="private-reschedule"><summary class="private-reschedule-summary"><span class="private-reschedule-icon">📅</span><span><b>改期 / 延期此堂</b><small>調整本堂日期與時間</small></span><span class="private-reschedule-arrow">⌄</span></summary><div class="private-reschedule-body"><label>新日期</label><input id="plDate_${k}" type="date" min="${esc(today())}" value="${esc(x.lessonDate)}"><div class="row2"><div><label>開始時間</label><input id="plStart_${k}" type="time" value="${esc(x.startTime)}"></div><div><label>結束時間</label><input id="plEnd_${k}" type="time" value="${esc(x.endTime)}"></div></div><label>改期原因（選填）</label><input id="plReason_${k}" maxlength="300" placeholder="例：家庭行程調整"><button class="private-reschedule-save" onclick="reschedulePrivateLesson('${esc(x.studentId)}','${esc(x.lessonId)}','${source}')">✅ 儲存改期並同步通知</button></div></details>`;
  }
  function cancelButton(x,source){return canChange(x)?`<button class="secondary" style="width:100%;margin-top:8px;border-color:#c94b4b;color:#a52a2a" onclick="cancelPrivateLesson('${esc(x.studentId)}','${esc(x.lessonId)}','${source}')">⏸️ 停課並同步通知</button>`:""}
  function lessonSummary(x,{showStudent=false}={}){
    const rating=Number(x.teacherRating||0),review=x.teacherReview?`<br>家長評論：${esc(x.teacherReview)}`:"",rated=rating?`<br>師資評價：<span style="color:#d5a100;font-weight:900">${ratingStars(rating)}</span> ${rating}/5`:"",student=showStudent?`${esc(currentStudentName(x.studentId))}｜`:"";
    return `<div><b>${student}${esc(x.lessonDate)}｜${esc(x.startTime||"")}～${esc(x.endTime||"")}</b><small>${esc(teacherLabel(x))}｜${Number(x.minutes||0)} 分鐘${x.actualAttendanceStatus==="late"&&["awaiting_parent","completed","issue"].includes(workflow(x))?"｜遲到後完成":""}${x.lessonContent?`<br>內容：${esc(x.lessonContent)}`:""}${rated}${review}${x.rescheduleCount?`<br>已改期 ${Number(x.rescheduleCount)} 次`:""}${emailStatusLine(x)?`<br>${esc(emailStatusLine(x))}`:""}${lineStatusLine(x)?`<br>${esc(lineStatusLine(x))}`:""}${x.parentConfirmedVia==="line"?"<br>✅ 家長已透過 LINE 確認完成上課":""}${x.parentNote?`<br>家長備註：${esc(x.parentNote)}`:""}${workflow(x)==="cancelled"&&x.cancelReason?`<br>停課原因：${esc(x.cancelReason)}`:""}</small></div>`;
  }
  function parentLessonSummary(x){
    const rating=Number(x.teacherRating||0),goals=Array.isArray(x.weeklyPracticeGoals)?x.weeklyPracticeGoals.filter(g=>String(g||"").trim()).slice(0,3):[];
    const notifications=[emailStatusLine(x),lineStatusLine(x)].filter(Boolean);
    return `<div class="parent-lesson-summary"><b>${esc(x.lessonDate)}</b><small>${esc(x.startTime||"")}～${esc(x.endTime||"")} · ${esc(teacherLabel(x))} · ${Number(x.minutes||0)} 分鐘${x.actualAttendanceStatus==="late"?" · 遲到後完成":""}</small>${x.lessonContent?`<p class="parent-lesson-content"><b>上課內容</b><br>${esc(x.lessonContent)}</p>`:""}${goals.length?`<details class="parent-lesson-details"><summary>本週練習建議（${goals.length} 項）</summary><ol>${goals.map(g=>`<li>${esc(g)}</li>`).join("")}</ol></details>`:""}${rating?`<p>您的評價：<span style="color:#b78000">${ratingStars(rating)}</span> ${rating}/5</p>`:""}${x.teacherReview?`<p class="parent-lesson-content">${esc(x.teacherReview)}</p>`:""}${x.parentNote?`<p class="parent-lesson-content">回報問題：${esc(x.parentNote)}</p>`:""}${workflow(x)==="cancelled"&&x.cancelReason?`<p>停課原因：${esc(x.cancelReason)}</p>`:""}${notifications.length?`<details class="parent-lesson-details"><summary>查看通知紀錄</summary>${notifications.map(text=>`<p>${esc(text)}</p>`).join("")}<p class="muted">通知紀錄為整堂課的彙總，不代表每位收件人皆已收到或閱讀。</p></details>`:""}</div>`;
  }
  function parentReviewControls(x){
    if(workflow(x)!=="awaiting_parent")return "";
    const k=lessonDomKey(x.lessonId),draft=parentReviewDrafts.get(reviewDraftKey(x.lessonId)),rating=Number(draft?.rating??x.teacherRating??0),review=String(draft?.review??x.teacherReview??"");let stars="";
    for(let n=1;n<=5;n++)stars+=`<button type="button" data-star-rating="${esc(k)}" data-star-value="${n}" aria-label="${n} 顆星" aria-pressed="${n<=rating?"true":"false"}" onclick="setPrivateLessonRating('${esc(x.lessonId)}',${n})" style="border:0;background:transparent;padding:2px;font-size:30px;line-height:1;color:#d5a100;cursor:pointer">${n<=rating?"★":"☆"}</button>`;
    return `<div class="notice" style="margin-top:10px"><b>這堂課完成了嗎？</b><br><span class="muted">請核對上課內容，再按下方確認。評價可不填；選星後需寫一句回饋。</span><input id="rating_${esc(k)}" type="hidden" value="${rating}"><label style="margin-top:10px">給老師的星級（選填）</label><div style="display:flex;align-items:center;gap:4px;margin:6px 0 10px">${stars}<button type="button" class="secondary" style="margin:0 0 0 8px;padding:6px 9px" onclick="setPrivateLessonRating('${esc(x.lessonId)}',0)">清除</button></div><label>給老師的回饋（選星後必填）</label><textarea id="review_${esc(k)}" rows="3" maxlength="800" oninput="rememberPrivateLessonReview('${esc(x.lessonId)}')" placeholder="例如：老師說明清楚，孩子知道回家要練什麼。">${esc(review)}</textarea><p class="muted">評價不影響孩子成績。已在 LINE 回覆星級與評語？按上方「重新整理」查看。</p><div class="row2" style="margin-top:10px"><button class="primary" style="margin-top:0" onclick="confirmPrivateLesson('${esc(x.lessonId)}','confirmed')">✅ 確認完成上課</button><button class="secondary" style="margin-top:0" onclick="confirmPrivateLesson('${esc(x.lessonId)}','issue')">⚠️ 回報問題</button></div></div>`;
  }
  function parentLessonRow(x){
    const w=workflow(x),badge=`<span class="badge ${workflowClass[w]||""}">${esc(needsLessonCatchup(x)?"待老師補登":workflowText[w]||w)}</span>`;
    let action="";
    if(w==="scheduled")action=canChange(x)?`${scheduleEditor(x,"parent")}${cancelButton(x,"parent")}`:`<div class="notice" style="margin-top:10px">${String(x.lessonDate)===today()?"今天上課，請等待老師更新上課結果。":"等待老師更新上課結果。"}</div>`;
    else if(w==="awaiting_parent")action=parentReviewControls(x);
    else if(w==="issue")action=`<div class="notice" style="margin-top:10px">問題已送給老師，請等候回覆。</div>`;
    return `<div class="item" style="display:block"><div class="student">${parentLessonSummary(x)}${badge}</div>${action}</div>`;
  }
  function teacherLessonRow(x){
    const w=workflow(x),badge=`<span class="badge ${workflowClass[w]||""}">${esc(needsLessonCatchup(x)?"待補登":workflowText[w]||w)}</span>`;
    const expanded=String(state.expandedPrivateLessonId||"")===String(x.lessonId);
    const lateNote='<div class="muted" style="margin-top:6px">以預約開始時間為準：超過 10 分鐘才到課選「遲到後完成」；10 分鐘內到課選「完成上課」。</div>';
    let action="";
    if(w==="scheduled"){
      if(canChange(x))action=`${scheduleEditor(x,"teacher")}${cancelButton(x,"teacher")}<button class="secondary" style="width:100%;margin-top:8px" onclick="resendPrivateLessonEmail('${esc(x.studentId)}','${esc(x.lessonId)}','teacher')">📨 重寄預約 Email</button>`;
      else if(String(x.lessonDate)===today()){
        const k=lessonDomKey(x.lessonId),ended=canComplete(x);
        action=`<div class="notice" style="margin-top:10px"><b>今天是預約上課日</b><br>上課已開始，原預約時間固定為 ${esc(x.startTime)}～${esc(x.endTime)}；開啟或儲存上課內容都不會改動預約時間。</div><label>實際課程內容（可修正）</label><textarea id="completeContent_${k}" rows="3" maxlength="500">${esc(x.lessonContent||"")}</textarea>${weeklyGoalEditor(x,"complete_"+k)}<button class="secondary" style="width:100%;margin-top:8px" onclick="savePrivateLessonContent('${esc(x.studentId)}','${esc(x.lessonId)}')">💾 儲存上課內容</button>${ended?`<label>實際上課狀態</label><select id="completeAttendance_${k}"><option value="present" ${x.actualAttendanceStatus!=="late"?"selected":""}>完成上課</option><option value="late" ${x.actualAttendanceStatus==="late"?"selected":""}>遲到後完成</option><option value="mistaken_booking">誤約取消（不計差勤）</option></select>${lateNote}<button class="primary" onclick="completePrivateLesson('${esc(x.studentId)}','${esc(x.lessonId)}')">送出上課結果</button>`:`<div class="muted" style="margin-top:8px">預約結束時間 ${esc(x.endTime)} 後，才可送出上課結果。</div>`}`;
      }else if(canComplete(x)){
        const k=lessonDomKey(x.lessonId);
        action=`<div class="notice" style="margin-top:10px"><b>本堂尚未完成老師端登記</b><br>已上課請補登內容；若預約選錯學生，請選「誤約取消（不計差勤）」。新建立的下一堂預約不影響本筆紀錄。</div><label>實際上課狀態</label><select id="completeAttendance_${k}"><option value="present" ${x.actualAttendanceStatus!=="late"?"selected":""}>完成上課</option><option value="late" ${x.actualAttendanceStatus==="late"?"selected":""}>遲到後完成</option><option value="mistaken_booking">誤約取消（不計差勤）</option></select>${lateNote}<label>實際課程內容（可修正）</label><textarea id="completeContent_${k}" rows="2" maxlength="500">${esc(x.lessonContent||"")}</textarea>${weeklyGoalEditor(x,"complete_"+k)}<button class="secondary" style="width:100%;margin-top:8px" onclick="savePrivateLessonContent('${esc(x.studentId)}','${esc(x.lessonId)}')">💾 先儲存上課內容</button><button class="primary" onclick="completePrivateLesson('${esc(x.studentId)}','${esc(x.lessonId)}')">送出上課結果</button>`;
      }else action=`<div class="notice" style="margin-top:10px">預約已同步給家長；預約日期與時間會固定保留。</div>`;
    }else if(w==="awaiting_parent")action=`<div class="notice" style="margin-top:10px">老師已完成上課，等待家長確認；家長可在 LINE 回覆星級與評語，同時確認完課。</div><button class="secondary" style="width:100%;margin-top:8px" onclick="resendPrivateLessonLine('${esc(x.studentId)}','${esc(x.lessonId)}')">💬 重發完課 LINE 通知</button><button class="secondary" style="width:100%;margin-top:8px" onclick="resendPrivateLessonEmail('${esc(x.studentId)}','${esc(x.lessonId)}','teacher')">📨 重寄完課確認 Email</button>`;
    else if(w==="issue"){
      const k=lessonDomKey(x.lessonId);
      action=`<div class="error" style="margin-top:10px"><b>家長回報問題</b><br>${esc(x.parentNote||"請聯繫家長確認")}</div><label>實際上課狀態</label><select id="completeAttendance_${k}"><option value="present" ${x.actualAttendanceStatus!=="late"?"selected":""}>完成上課</option><option value="late" ${x.actualAttendanceStatus==="late"?"selected":""}>遲到後完成</option></select>${lateNote}<label>修正後課程內容（選填）</label><textarea id="completeContent_${k}" rows="2" maxlength="500">${esc(x.lessonContent||"")}</textarea>${weeklyGoalEditor(x,"complete_"+k)}<button class="primary" onclick="completePrivateLesson('${esc(x.studentId)}','${esc(x.lessonId)}')">再次送出完課確認</button>`;
    }else if(w==="completed")action=`<div class="notice private-completed-state" style="margin-top:10px">✅ 已完成上課並經家長確認，紀錄已結案。</div>`;
    else if(w==="cancelled")action=`<div class="notice" style="margin-top:10px">⏸️ 此堂個別課已停課。${x.cancelReason?`<br>${esc(x.cancelReason)}`:""}</div>`;

    if(w==="awaiting_parent"||w==="completed"){
      const k=lessonDomKey(x.lessonId);
      action+=teacherGoalPracticePanel(x)+weeklyGoalEditor(x,"published_"+k)+`<button class="secondary" style="width:100%;margin-top:8px" onclick="savePublishedWeeklyGoals('${esc(x.studentId)}','${esc(x.lessonId)}')">💾 更新本週練習建議</button>`;
    }

    const editBanner=expanded?`<div class="private-editing-banner">✏️ 目前操作：<b>${esc(currentStudentName(x.studentId))}</b>${studentMetaLine(x.studentId)?`｜${esc(studentMetaLine(x.studentId))}`:""}</div>`:"";
    return `<div class="private-student-card ${expanded?"is-expanded":""}" id="privateLesson_${lessonDomKey(x.lessonId)}">
      ${teacherLessonHeader(x,badge)}
      ${expanded?`<div class="private-student-card-body">${editBanner}<div class="private-student-summary">${lessonSummary(x)}</div>${action}</div>`:""}
    </div>`;
  }

  window.toggleTeacherPrivateLesson=function(lessonId){
    const id=String(lessonId||"");
    state.expandedPrivateLessonId=String(state.expandedPrivateLessonId||"")===id?"":id;
    const box=document.getElementById("privateConfirmList");
    if(box)box.innerHTML=teacherHistoryHtml();else render();
    if(state.expandedPrivateLessonId){
      setTimeout(()=>document.getElementById("privateLesson_"+lessonDomKey(id))?.scrollIntoView({behavior:"smooth",block:"center"}),30);
    }
  };

  async function loadPrivateLessons(){
    const scope=JSON.stringify([state.token,state.me?.identityId||state.me?.email,state.me?.schoolId,state.me?.role,state.me?.role==="parent"?state.student?.studentId:""]);
    const current=()=>scope===JSON.stringify([state.token,state.me?.identityId||state.me?.email,state.me?.schoolId,state.me?.role,state.me?.role==="parent"?state.student?.studentId:""]);
    if(state.me?.role==="parent"){state.privateLessonsLoading=true;state.privateLessonsLoadError=""}
    try{
      let d;
      if(state.me?.role==="parent"&&state.student?.studentId)d=await api(`/api/private-lesson?studentId=${encodeURIComponent(state.student.studentId)}`);
      else if(teacherAccount())d=await api("/api/private-lesson");
      else {state.privateLessons=[];return}
      if(!current())return;
      state.privateLessons=d.items||[];state.privateLessonToday=d.today||localDate();state.privateLessonNowTime=d.nowTime||localTime();
    }catch(e){
      console.warn("load private lessons failed",e);
      if(current()){state.privateLessons=[];if(state.me?.role==="parent")state.privateLessonsLoadError="個課資訊暫時無法讀取，請重新整理確認。"}
    }finally{if(current()&&state.me?.role==="parent")state.privateLessonsLoading=false}
  }
  function lessonSignature(){return JSON.stringify((state.privateLessons||[]).map(x=>[x.lessonId,x.updatedAt,x.status,x.parentConfirmation,x.lessonDate,x.startTime,x.endTime]))}
  function startPrivatePoll(){
    if(privatePoll){clearInterval(privatePoll);privatePoll=null}
    // 個課老師在填寫預約／上課內容時，背景更新可能在輸入框短暫失焦或
    // await 請求完成後覆蓋尚未儲存的文字。老師端統一改為手動重新整理；
    // 家長端仍保留 30 秒背景同步，以追蹤老師完課／家長確認狀態。
    if(teacherAccount()||state.me?.role!=="parent")return;
    privatePoll=setInterval(async()=>{
      if(!["home","record"].includes(state.page)||document.hidden||isParentReviewEditing())return;
      const before=lessonSignature();
      await loadPrivateLessons();
      // Recheck: parent may start typing while the 30-second request is pending.
      if(before!==lessonSignature()&&!isParentReviewEditing())render();
    },30000);
  }
  function teacherHistoryHtml(){
    const rows=sortedLessons();
    if(!rows.length)return `<div class="notice">目前尚無個別課預約。</div>`;
    const tasks=rows.filter(x=>["scheduled","issue"].includes(workflow(x)));
    const waiting=rows.filter(x=>workflow(x)==="awaiting_parent");
    const history=rows.filter(x=>["completed","cancelled"].includes(workflow(x)));
    const renderRow=x=>{
      if(state.activePrivateLessonId&&String(x.lessonId)===String(state.activePrivateLessonId)){
        const w=workflow(x),badge=`<span class="badge ${workflowClass[w]||""}">${esc(workflowText[w]||w)}</span>`;
        return `<div class="private-student-card is-active" id="privateLesson_${lessonDomKey(x.lessonId)}">${teacherLessonHeader(x,badge)}<div class="private-student-card-body"><div class="private-editing-banner">🎻 目前正在上方操作：<b>${esc(currentStudentName(x.studentId))}</b>${studentMetaLine(x.studentId)?`｜${esc(studentMetaLine(x.studentId))}`:""}</div><div class="muted" style="margin-top:8px">此堂課正在上方「本次個別課」操作。</div></div></div>`;
      }
      return teacherLessonRow(x);
    };
    const urgent=tasks.filter(x=>needsLessonCatchup(x)||workflow(x)==="issue").length;
    return `<div class="notice" style="margin-bottom:10px">老師只需處理「未完課」及「家長回報問題」。已送出的完課確認交由家長處理，不持續佔據老師待辦清單。</div>
      <h3 style="margin:12px 0">📌 老師需處理（${tasks.length} 筆，${urgent} 筆需補登或回覆）</h3>
      ${tasks.length?tasks.map(renderRow).join(""):'<div class="notice">✅ 目前沒有需要老師處理的個課。</div>'}
      <div class="card" style="margin-top:12px;padding:12px"><button class="secondary" style="width:100%;margin:0" onclick="togglePrivateParentWaiting()">📨 已送出・待家長確認（${waiting.length} 筆） ${state.showPrivateParentWaiting?"▲ 收合":"▼ 查看"}</button>
      <div class="muted" style="margin:6px 0">老師端已完成，不算老師待辦。展開可查詢、重寄通知，家長仍可照常確認。</div>
      ${state.showPrivateParentWaiting?waiting.map(renderRow).join(""):""}</div>
      <div class="card" style="margin-top:12px;padding:12px"><button class="secondary" style="width:100%;margin:0" onclick="togglePrivateHistory()">📚 已結案／已停課（${history.length} 筆） ${state.showPrivateHistory?"▲ 收合":"▼ 查看"}</button>
      ${state.showPrivateHistory?history.map(renderRow).join(""):""}</div>`;
  }
  window.togglePrivateParentWaiting=function(){state.showPrivateParentWaiting=!state.showPrivateParentWaiting;const box=document.getElementById("privateConfirmList");if(box)box.innerHTML=teacherHistoryHtml()};
  window.togglePrivateHistory=function(){state.showPrivateHistory=!state.showPrivateHistory;const box=document.getElementById("privateConfirmList");if(box)box.innerHTML=teacherHistoryHtml()};

  window.reloadPrivateLessons=async function(){await loadPrivateLessons();render();toast("已更新個別課預約與確認狀態")};
  window.reschedulePrivateLesson=async function(studentId,lessonId,source){
    const k=`${source}_${lessonDomKey(lessonId)}`,lessonDate=document.getElementById(`plDate_${k}`)?.value,startTime=document.getElementById(`plStart_${k}`)?.value,endTime=document.getElementById(`plEnd_${k}`)?.value,reason=document.getElementById(`plReason_${k}`)?.value.trim()||"";
    if(!lessonDate||!startTime||!endTime){toast("請填寫新的日期、開始與結束時間");return}
    if(!confirm(`確定改期為 ${lessonDate} ${startTime}～${endTime}？\n\n儲存後會同步更新老師與家長平台。`))return;
    try{const r=await api("/api/private-lesson",{method:"PATCH",body:JSON.stringify({studentId,lessonId,action:"reschedule_lesson",lessonDate,startTime,endTime,reason})});notifyToast(r,"個別課已改期並同步");await loadPrivateLessons();render()}catch(e){toast("❌ "+e.message)}
  };
  window.cancelPrivateLesson=async function(studentId,lessonId,source){
    const x=(state.privateLessons||[]).find(r=>String(r.lessonId)===String(lessonId)),who=currentStudentName(studentId),reason=prompt(`請填寫「${who}」這堂個別課的停課原因（可簡短填寫）`,source==="parent"?"家長提出停課":"老師提出停課");
    if(reason===null)return;if(!String(reason).trim()){toast("請填寫停課原因");return}
    if(!confirm(`確定停課？\n\n${x?`${x.lessonDate} ${x.startTime}～${x.endTime}\n`:""}停課後會同步更新雙方平台。`))return;
    try{const r=await api("/api/private-lesson",{method:"PATCH",body:JSON.stringify({studentId,lessonId,action:"cancel_lesson",reason:String(reason).trim()})});notifyToast(r,"個別課已停課並同步");await loadPrivateLessons();render()}catch(e){toast("❌ "+e.message)}
  };
  window.savePublishedWeeklyGoals=async function(studentId,lessonId){
    const k=lessonDomKey(lessonId),weeklyPracticeGoals=weeklyGoalsFromEditor("published_"+k);
    try{
      await api("/api/private-lesson",{method:"PATCH",body:JSON.stringify({studentId,lessonId,action:"update_weekly_practice_goals",weeklyPracticeGoals})});
      toast("✅ 本週練習建議已更新，家長重新整理即可看到");
      await loadPrivateLessons();render();
    }catch(e){toast("❌ "+e.message)}
  };
  window.savePrivateLessonContent=async function(studentId,lessonId){
    const k=lessonDomKey(lessonId),lessonContent=document.getElementById(`completeContent_${k}`)?.value.trim()||"";
    try{await api("/api/private-lesson",{method:"PATCH",body:JSON.stringify({studentId,lessonId,action:"update_lesson_content",lessonContent,weeklyPracticeGoals:weeklyGoalsFromEditor("complete_"+k)})});toast("✅ 上課內容已儲存；原預約日期與時間保持不變");await loadPrivateLessons();render();setTimeout(()=>document.getElementById("privateLesson_"+k)?.scrollIntoView({behavior:"smooth",block:"center"}),50)}catch(e){toast("❌ "+e.message)}
  };
  async function cancelMistakenBooking(studentId,lessonId){
    const x=(state.privateLessons||[]).find(row=>String(row.lessonId)===String(lessonId)&&String(row.studentId)===String(studentId));
    if(!x||workflow(x)!=="scheduled"||!canComplete(x)){toast("請重新整理，確認這堂課已到結束時間且尚未完課");return}
    const schedule=x.lessonDate+" "+x.startTime+"～"+x.endTime;
    if(!confirm(`確定取消「${currentStudentName(studentId)}」在 ${schedule} 的誤約？\n\n這筆會記為停課，不計入個課差勤，也不需家長確認完課。`))return;
    try{
      const r=await api("/api/private-lesson",{method:"PATCH",body:JSON.stringify({studentId,lessonId,action:"cancel_mistaken_booking"})});
      notifyToast(r,"已取消誤約");
      if(String(state.activePrivateLessonId||"")===String(lessonId)){state.activePrivateLessonId="";state.suppressAutoPrivateLesson=true}
      if(String(state.expandedPrivateLessonId||"")===String(lessonId))state.expandedPrivateLessonId="";
      await loadPrivateLessons();render();
    }catch(e){toast("❌ "+e.message)}
  }
  window.completePrivateLesson=async function(studentId,lessonId){
    const k=lessonDomKey(lessonId),lessonContent=document.getElementById(`completeContent_${k}`)?.value.trim()||"",attendanceStatus=document.getElementById(`completeAttendance_${k}`)?.value||"present";
    if(attendanceStatus==="mistaken_booking")return cancelMistakenBooking(studentId,lessonId);
    if(!confirm("確定本堂已完成上課？\n\n本堂完成紀錄會自動累計個課次數；每月完成 4 次 = 5 分，正式月份再取學期平均。送出後家長平台會出現『待確認』。"))return;
    try{const r=await api("/api/private-lesson",{method:"PATCH",body:JSON.stringify({studentId,lessonId,action:"complete_lesson",lessonContent,attendanceStatus,weeklyPracticeGoals:weeklyGoalsFromEditor("complete_"+k)})});notifyToast(r,"已送出完成上課，等待家長確認");await loadPrivateLessons();render()}catch(e){toast("❌ "+e.message)}
  };
  window.resendPrivateLessonEmail=async function(studentId,lessonId,source="teacher"){
    if(!studentId||!lessonId)return;const x=(state.privateLessons||[]).find(r=>String(r.lessonId)===String(lessonId)),kind=workflow(x)==="scheduled"?"預約":"完課確認";
    if(!confirm(`確定重寄「${currentStudentName(studentId)}」這筆${kind} Email？本次不發送 LINE。`))return;
    try{const r=await api("/api/private-lesson",{method:"PATCH",body:JSON.stringify({studentId,lessonId,action:"resend_email"})});notifyToast(r,`${kind} Email 重寄作業完成`,{emailOnly:true});if(source==="admin"&&typeof refreshAdminFollowup==="function")await refreshAdminFollowup();else{await loadPrivateLessons();render()}}catch(e){toast("❌ "+e.message)}
  };
  const lineResendsInFlight=new Set();
  window.resendPrivateLessonLine=async function(studentId,lessonId){
    if(!studentId||!lessonId||lineResendsInFlight.has(String(lessonId)))return;
    if(!confirm(`確定重發「${currentStudentName(studentId)}」本堂完課 LINE 給已綁定的家長？本次不寄 Email。\n\n家長必須用自己的 LINE 回覆；有效星級與評語會同時確認完成上課。`))return;
    lineResendsInFlight.add(String(lessonId));
    try{
      const r=await api("/api/private-lesson",{method:"PATCH",body:JSON.stringify({studentId,lessonId,action:"resend_line"})});
      const labels={accepted:"LINE 已受理，請在家長自己的 LINE 確認收件",partial:"部分 LINE 已受理，其餘通知未完成",not_bound:"目前沒有可用的 LINE 收件綁定",no_recipients:"目前沒有可通知的 LINE 收件人",not_configured:"學校 LINE 尚未設定完成",disabled:"此環境尚未啟用 LINE 通知",failed:"LINE 發送失敗，請稍後再試",pending:"LINE 通知待處理，尚未確認受理",unconfirmed:"LINE 發送結果待確認，請先查核通知紀錄",unknown:"LINE 通知結果待確認",obsolete:"通知狀態已更新，本次未發送 LINE"};
      toast(labels[r.lineNotification?.status||r.item?.lineNotificationStatus]||"LINE 發送狀態待確認");
      await loadPrivateLessons();render();
    }catch(e){toast("❌ "+e.message)}
    finally{lineResendsInFlight.delete(String(lessonId))}
  };
  window.cancelPrivateLessonTeacher=function(studentId,lessonId){return window.cancelPrivateLesson(studentId,lessonId,"teacher")};
  window.rememberPrivateLessonReview=function(lessonId){captureParentReviewDraft(lessonId)};
  window.setPrivateLessonRating=function(lessonId,value){const k=lessonDomKey(lessonId),n=Math.max(0,Math.min(5,Number(value||0))),input=document.getElementById("rating_"+k);if(input)input.value=String(n);captureParentReviewDraft(lessonId);document.querySelectorAll(`[data-star-rating="${k}"]`).forEach(btn=>{const selected=Number(btn.dataset.starValue||0)<=n;btn.textContent=selected?"★":"☆";btn.setAttribute("aria-pressed",selected?"true":"false")})};
  window.confirmPrivateLesson=async function(lessonId,action){
    if(state.me?.role!=="parent"||!state.student)return;let note="",teacherRating=0,teacherReview="";
    if(action==="issue"){note=prompt("請說明問題，例如：日期或時間不符、當天未完成上課")||"";if(!note.trim()){toast("請填寫問題說明");return}}
    else{const k=lessonDomKey(lessonId),reviewInput=document.getElementById("review_"+k);teacherRating=Number(document.getElementById("rating_"+k)?.value||0);teacherReview=String(reviewInput?.value||"").trim();if(teacherRating&&(!Number.isInteger(teacherRating)||teacherRating<1||teacherRating>5)){toast("老師評價必須為 1～5 顆星");return}if(teacherRating&&!teacherReview){toast("已選擇星等，請填寫老師教學評論後再確認");reviewInput?.focus();return}if(teacherReview&&!teacherRating){toast("若要留下老師教學評論，請先選擇 1～5 顆星");return}}
    try{const r=await api("/api/private-lesson",{method:"PATCH",body:JSON.stringify({studentId:state.student.studentId,lessonId,action,note,teacherRating,teacherReview})});notifyToast(r,action==="confirmed"?"已確認完成上課，個課流程已結案":"問題已同步給老師");parentReviewDrafts.delete(reviewDraftKey(lessonId));await loadPrivateLessons();render()}catch(e){toast("❌ "+e.message)}
  };

  function parentActivePanel(location="home"){
    if(state.me?.role!=="parent"||!state.student)return "";
    const rows=sortedLessons().filter(x=>["scheduled","awaiting_parent","issue"].includes(workflow(x)));
    if(!rows.length)return "";
    const pending=rows.filter(x=>workflow(x)==="awaiting_parent").length,scheduled=rows.filter(x=>workflow(x)==="scheduled").length;
    const title=location==="record"?"⏳ 個課待辦":"🎻 我的個課";
    return `<div class="card record-subcard"><button class="secondary" style="float:right;margin:0" onclick="reloadPrivateLessons()">🔄 重新整理</button><h2>${title} ${pending?`<span class="badge warn">${pending} 待確認</span>`:""}</h2><div class="notice">${pending?"老師已完成上課，請確認下方課程。":scheduled?`有 ${scheduled} 堂預約，請留意上課時間。`:"有問題待老師回覆。"}</div>${rows.map(parentLessonRow).join("")}</div>`;
  }
  function parentHistoryRow(x){
    const w=workflow(x),rating=Number(x.teacherRating||0),isCompleted=w==="completed";
    const ratingText=rating?`<span style="color:#d5a100;font-weight:900">${ratingStars(rating)}</span> ${rating}/5`:"";
    const late=isCompleted&&(x.actualAttendanceStatus==="late"||x.status==="late");
    const statusBadge=`<span class="badge ${workflowClass[w]||""}">${isCompleted?(late?"遲到後完成":"已完成"):"已停課"}</span>`;
    const detailBits=[
      x.lessonContent?`<div><b>上課內容：</b>${esc(x.lessonContent)}</div>`:"",
      rating?`<div><b>家長對師資評價：</b>${ratingText}</div>`:"",
      x.teacherReview?`<div><b>家長評論：</b>${esc(x.teacherReview)}</div>`:"",
      x.parentNote?`<div><b>家長備註：</b>${esc(x.parentNote)}</div>`:"",
      w==="cancelled"&&x.cancelReason?`<div><b>停課原因：</b>${esc(x.cancelReason)}</div>`:"",
      x.rescheduleCount?`<div><b>改期次數：</b>${Number(x.rescheduleCount)} 次</div>`:""
    ].filter(Boolean).join("");
    return `<details class="private-history-row">
      <summary>
        <div style="min-width:0;flex:1">
          <b>${esc(x.lessonDate)}｜${esc(x.startTime||"")}～${esc(x.endTime||"")}</b>
          <small>${esc(teacherLabel(x))}｜${Number(x.minutes||0)} 分鐘${rating?`｜${ratingText}`:""}</small>
        </div>
        ${statusBadge}
      </summary>
      <div class="private-history-detail">${detailBits||'<div class="muted">此筆沒有其他補充內容。</div>'}</div>
    </details>`;
  }
  function parentHistoryPanel(){
    if(state.me?.role!=="parent"||!state.student)return "";
    const all=sortedLessons().filter(x=>["completed","cancelled"].includes(workflow(x)));
    if(!all.length)return "";
    const rows=all.slice(0,24),recent=rows.slice(0,3),older=rows.slice(3),month=today().slice(0,7),monthRows=all.filter(x=>String(x.lessonDate||"").startsWith(month)),completed=monthRows.filter(x=>workflow(x)==="completed"&&["present","late"].includes(String(x.status||""))).length,cancelled=monthRows.filter(x=>workflow(x)==="cancelled").length,monthlyTarget=4,monthlyScore=Math.round(Math.min(completed/monthlyTarget,1)*500)/100,firstTerm=String(state.student?.semester||"1")==="1",formalMonths=firstTerm?"10～12 月":"2～5 月",trial=firstTerm&&/^\d{4}-09$/.test(month);
    return `<div class="card">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap"><h2 style="margin:0">⭐ 個別課課後紀錄與評價</h2><span class="muted">最近 3 筆優先顯示</span></div>
      <div class="private-history-summary">
        <div><b>${completed}</b><span>本月完成</span></div>
        <div><b>${cancelled}</b><span>本月停課</span></div>
        <div><b>${all.length}</b><span>累計紀錄</span></div>
        <div class="private-score-kpi"><b>${monthlyScore}/5</b><span>${trial?"9月試算（不計分）":"本月個課成績"}</span></div>
      </div>
      <details class="parent-lesson-details"><summary>查看個課計分方式</summary><div class="notice" style="margin-top:10px"><b>個別課／期末教師評量占學期成績 5%。</b><br>${firstTerm?"9 月為測試期間，不納入正式成績。":""}${formalMonths}每月完成 4 次個別課為當月 5 分，未滿 4 次依完成次數換算，再取各月平均；若正式計分期間沒有完成任何個課，則由分部老師於期末評分。上課開始後超過 10 分鐘才到課記為遲到，10 分鐘內到課記為出席；遲到後完成仍計入完成次數。家長星級只是對師資的回饋，不會計入學生分數。</div></details>
      <div style="margin-top:10px">${recent.map(parentHistoryRow).join("")}</div>
      ${older.length?`<details class="private-history-older"><summary>查看較早個課紀錄（${older.length} 筆）</summary><div style="margin-top:8px">${older.map(parentHistoryRow).join("")}</div></details>`:""}
      ${all.length>24?`<div class="muted" style="text-align:center;margin-top:10px">目前先顯示最近 24 筆紀錄。</div>`:""}
    </div>`;
  }
  window.privateLessonParentPanels=function(location="home"){
    if(state.me?.role!=="parent"||!state.student)return "";
    if(location!=="record"){
      const recent=sortedLessons().filter(x=>workflow(x)==="completed"&&x.parentConfirmedVia==="line").sort((a,b)=>String(b.parentConfirmedAt||"").localeCompare(String(a.parentConfirmedAt||"")))[0];
      const show=recent&&Number.isFinite(Date.parse(recent.parentConfirmedAt))&&Date.now()-Date.parse(recent.parentConfirmedAt)<7*24*60*60*1000;
      return parentActivePanel("home")+(show?`<div class="card"><h2>✅ 個課已確認</h2><p class="muted">已透過 LINE 完成確認，不需再次操作。</p>${parentLessonSummary(recent)}<button type="button" class="secondary" onclick="go('record')">查看個課紀錄 ›</button></div>`:"");
    }
    const active=parentActivePanel("record"),history=parentHistoryPanel();
    if(!active&&!history)return "";
    return `<section class="record-section record-section-private">
      <div class="record-section-head">
        <div class="record-section-icon">🎻</div>
        <div><b>個別課專區</b><small>預約／待確認／完課內容／家長星級評價</small></div>
      </div>
      ${active}${history}
    </section>`;
  };
  function currentWeeklyLearningGoals(){
    if(state.me?.role!=="parent"||!state.student)return null;
    const day=today(),studentId=String(state.student.studentId);
    const lessons=(state.privateLessons||[]).filter(x=>
      String(x.studentId)===studentId&&
      ["awaiting_parent","completed"].includes(workflow(x))&&
      Array.isArray(x.weeklyPracticeGoals)&&x.weeklyPracticeGoals.some(g=>String(g||"").trim())&&
      /^\d{4}-\d{2}-\d{2}$/.test(String(x.lessonDate||""))&&
      x.lessonDate<=day&&
      Math.floor((Date.parse(day+"T00:00:00Z")-Date.parse(x.lessonDate+"T00:00:00Z"))/86400000)<=14
    );
    lessons.sort((a,b)=>String(b.lessonDate).localeCompare(String(a.lessonDate))||String(b.completedAt||"").localeCompare(String(a.completedAt||"")));
    return lessons[0]||null;
  }
  function weeklyGoalsParentPanel(){
    if(state.me?.role!=="parent")return "";
    const lesson=currentWeeklyLearningGoals();
    if(!lesson)return `<section class="card"><h2>🎯 個課老師本週練習建議</h2><div class="notice">老師尚未設定本週練習建議。仍可正常自主練習、登記時間，不影響成績。</div></section>`;
    const goals=lesson.weeklyPracticeGoals.map((goal,index)=>({goal:String(goal||"").trim(),index})).filter(g=>g.goal);
    return `<section class="card" id="weeklyPracticeGoals"><h2>🎯 個課老師本週建議練什麼？</h2>
      <div class="notice">${esc(teacherLabel(lesson))}｜${esc(lesson.lessonDate)}<br>點選建議，自動帶入下方內容；送出打卡後通知老師。</div>
      ${goals.map(({goal,index})=>{const count=(state.practice||[]).filter(row=>row.weeklyGoalLessonId===lesson.lessonId&&row.weeklyGoalText===goal).length;return `<label class="check" style="margin:10px 0;padding:10px;border:1px solid #dce6e2;border-radius:10px"><input type="radio" name="weeklyGoalChoice" data-goal-lesson="${esc(lesson.lessonId)}" data-goal-index="${index}" data-goal-text="${esc(goal)}" onchange="selectWeeklyPracticeGoal(this)"><span>${esc(goal)}${count?`<small style="display:block">本月已記錄 ${count} 次</small>`:""}</span></label>`}).join("")}
      <label class="check" style="margin:8px 0"><input type="radio" name="weeklyGoalChoice" onchange="selectWeeklyPracticeGoal(this)" checked><span>這次練習其他內容</span></label>
    </section>`;
  }
  window.selectWeeklyPracticeGoal=function(input){
    const content=document.getElementById("pContent"),focus=document.getElementById("pFocus"),hint=document.getElementById("practiceGoalSelection");if(!content)return;
    const previous=content.dataset.goalLine||"",lines=String(content.value||"").split("\n");
    const manual=previous?lines.filter(line=>line!==previous).join("\n"):String(content.value||"");
    const goal=String(input?.dataset?.goalText||"");
    if(goal){
      const line="有練習："+goal;content.value=line+(manual?"\n"+manual:"");content.dataset.goalLine=line;
      if(focus){if(!focus.dataset.goalPreviousFocus)focus.dataset.goalPreviousFocus=focus.value;if(![...focus.options].some(option=>option.value==="個課老師建議")){const option=document.createElement("option");option.value="個課老師建議";option.textContent="個課老師建議";focus.append(option)}focus.value="個課老師建議"}
      if(hint){hint.hidden=false;hint.textContent="已對應老師建議；送出打卡後才記錄並通知老師。"}
    }else{
      content.value=manual;delete content.dataset.goalLine;
      if(focus){if(focus.value==="個課老師建議")focus.value=focus.dataset.goalPreviousFocus||"音階／基本功";delete focus.dataset.goalPreviousFocus}
      if(hint){hint.hidden=true;hint.textContent=""}
    }
  };
  function learningJourneyParentPanel(){
    if(state.me?.role!=="parent"||!state.student)return "";
    const lesson=currentWeeklyLearningGoals();
    const all=(state.practice||[]).filter(x=>x.weeklyGoalText),rows=all.slice(0,12);
    const goals=lesson?.weeklyPracticeGoals||[];
    if(!goals.length&&!rows.length)return "";
    const latest=goals.length?`<div class="notice">最近老師建議：${esc(lesson.lessonDate)}｜${esc(teacherLabel(lesson))}</div>
      ${goals.map(goal=>{const count=all.filter(x=>String(x.weeklyGoalText)===String(goal)&&String(x.weeklyGoalLessonId)===String(lesson.lessonId)).length;
        return `<div class="item"><div><b>${esc(goal)}</b><small>本月已對應練習 ${count} 次</small></div><span class="badge ${count?"ok":"warn"}">${count?"有練習紀錄":"持續練習"}</span></div>`}).join("")}`:"";
    const recent=rows.length?`<details style="margin-top:10px"><summary>📒 查看最近練習歷程（顯示 ${rows.length}／${all.length} 筆）</summary>
      ${rows.map(x=>`<div class="item"><div><b>${esc(x.practiceDate)}｜${esc(x.weeklyGoalText)}</b><small>${Number(x.minutes||0)} 分鐘｜${esc(x.practiceContent||"自主練習")}</small></div></div>`).join("")}</details>`:"";
    return `<section class="card"><h2>🎼 我的音樂學習歷程</h2>
      <div class="muted">將個課老師建議與自主練習紀錄連起來。這是練習追蹤，不代表已達成老師評量或更動學期成績。</div>
      ${latest}${recent}</section>`;
  }
  const basePracticePage=practicePage;practicePage=function(){return weeklyGoalsParentPanel()+basePracticePage().replace('<textarea id="pContent" rows="3"></textarea>','<textarea id="pContent" rows="3" placeholder="選擇上方建議，或填寫今天練習的內容"></textarea><p id="practiceGoalSelection" class="notice" role="status" aria-live="polite" hidden></p>')};
  const baseHome=home;home=function(){return window.privateLessonParentPanels("home")+baseHome()};
  const baseRecordPage=recordPage;recordPage=function(){const html=baseRecordPage();if(state.me?.role!=="parent")return html;const score=typeof window.parentSemesterScorePanel==="function"?window.parentSemesterScorePanel():"";return html+score+window.privateLessonParentPanels("record")+learningJourneyParentPanel()};

  privatePage=function(){
    const d=today(),defaultBookingDate=nowTime()<"18:00"?d:shiftDate(d,1),ids=new Set((state.me.privateStudentIds||[]).map(String)),students=(state.students||[]).filter(s=>ids.has(String(s.studentId)));
    if(!students.length)return `<div class="card"><h2>個別課預約</h2><div class="notice">目前尚未綁定這位老師的個課學生。請到「⚙️ 我的教學」選擇個別課學生。</div></div>`;
    setTimeout(startPrivatePoll,0);
    const rows=state.privateLessons||[],month=d.slice(0,7),monthRows=rows.filter(x=>String(x.lessonDate||"").startsWith(month)),scheduled=rows.filter(x=>workflow(x)==="scheduled"&&String(x.lessonDate)>=d),catchup=rows.filter(needsLessonCatchup),issues=rows.filter(x=>workflow(x)==="issue"),waitingParent=rows.filter(x=>workflow(x)==="awaiting_parent"),completed=monthRows.filter(x=>workflow(x)==="completed"&&["present","late"].includes(String(x.status))),minutes=completed.reduce((n,x)=>n+Number(x.minutes||0),0);
    const latestCompleted=new Map(),nextScheduled=new Map();
    for(const x of rows){
      const id=String(x.studentId),w=workflow(x);
      if(w==="completed"&&(!latestCompleted.has(id)||String(x.lessonDate)>String(latestCompleted.get(id).lessonDate)))latestCompleted.set(id,x);
      // 只要仍是 scheduled，就代表老師尚未完成該堂課，快速清單必須顯示「已約」。
      // 優先顯示今天，其次未來最近一堂；若只有逾期未完課，也保留為「已約」供老師補登完成。
      if(w==="scheduled"){
        const current=nextScheduled.get(id);
        const rank=y=>needsLessonCatchup(y)?0:String(y.lessonDate)===d?1:2;
        if(!current||rank(x)<rank(current)||(rank(x)===rank(current)&&(rank(x)===0?String(x.lessonDate)>String(current.lessonDate):String(x.lessonDate)<String(current.lessonDate)))||String(x.lessonDate)===String(current.lessonDate)&&String(x.startTime||"")<String(current.startTime||""))nextScheduled.set(id,x);
      }
    }
    // 進入個課頁時，若今天已有 scheduled 課程，直接進入本次上課模式，
    // 不要求老師再點一次「快速選擇學生」。
    const todayScheduled=rows.filter(x=>workflow(x)==="scheduled"&&String(x.lessonDate)===d).sort((a,b)=>String(a.startTime||"").localeCompare(String(b.startTime||"")));
    if(todayScheduled.length&&!state.activePrivateLessonId&&!state.suppressAutoPrivateLesson){
      const now=nowTime();
      const current=todayScheduled.find(x=>String(x.startTime||"")<=now&&now<String(x.endTime||""));
      const upcoming=todayScheduled.find(x=>String(x.startTime||"")>now);
      state.activePrivateLessonId=String((current||upcoming||todayScheduled[todayScheduled.length-1]).lessonId);
    }
    const daysSince=date=>date?Math.floor((new Date(d+"T12:00:00")-new Date(date+"T12:00:00"))/86400000):999;
    const sorted=[...students].sort((a,b)=>{const an=nextScheduled.get(String(a.studentId)),bn=nextScheduled.get(String(b.studentId));if(!!an!==!!bn)return an?-1:1;if(an&&bn&&needsLessonCatchup(an)!==needsLessonCatchup(bn))return needsLessonCatchup(an)?-1:1;if(an&&bn)return String(an.lessonDate).localeCompare(String(bn.lessonDate));return daysSince(latestCompleted.get(String(b.studentId))?.lessonDate)-daysSince(latestCompleted.get(String(a.studentId))?.lessonDate)});
    const quick=sorted.map(st=>{const next=nextScheduled.get(String(st.studentId)),last=latestCompleted.get(String(st.studentId)),hint=next?`${String(next.lessonDate)===d?"今日已約":String(next.lessonDate)<d?"尚未完課":"下次"}：${next.lessonDate} ${next.startTime}–${next.endTime}`:last?`最近完成：${last.lessonDate} ${last.startTime}–${last.endTime}`:"尚無預約";return `<button class="item" style="width:100%;text-align:left;background:#fff;cursor:pointer" onclick="${next&&needsLessonCatchup(next)?`openTeacherCatchup('${esc(next.lessonId)}')`:`quickPrivateStudent('${esc(st.studentId)}')`}"><div><b>${esc(st.name)}</b><small>${esc(st.groupName)}團｜${esc(st.instrument)}｜${esc(hint)}</small></div><span>${next&&needsLessonCatchup(next)?"✏️ 補登此堂":next?"＋ 下一堂":"＋ 預約"}</span></button>`}).join("");
    const activeLesson=state.activePrivateLessonId?rows.find(x=>String(x.lessonId)===String(state.activePrivateLessonId)&&workflow(x)==="scheduled"&&String(x.lessonDate)===d):null;
    const bookingOrActive=activeLesson
      ? `<div class="card" id="privateBookingForm">${activeLessonHtml(activeLesson)}</div>`
      : `<div class="card" id="privateBookingForm"><h2>📅 預約個別課</h2><div class="notice">建立後會立即顯示在家長平台，並依後台通知設定寄送預約 Email。</div><label>學生</label><select id="iStudent" onchange="rememberPrivateBookingStudent(this.value)">${students.map(st=>`<option value="${esc(st.studentId)}" ${String(st.studentId)===String(state.privateBookingStudentId||students[0]?.studentId||"")?"selected":""}>${esc(st.name)}｜${esc(st.groupName)}團｜${esc(st.instrument)}</option>`).join("")}</select><label>上課日期</label><input id="iDate" type="date" min="${esc(d)}" value="${esc(defaultBookingDate)}"><div class="row2"><div><label>開始時間</label><input id="iStart" type="time" value="18:00"></div><div><label>結束時間</label><input id="iEnd" type="time" value="18:50"></div></div><label>預約備註／預計內容（選填）</label><textarea id="iContent" rows="3" placeholder="例：預計複習音階、換把、考試曲"></textarea><button class="primary" onclick="savePrivate()">📅 預約上課並通知家長</button></div>`;
    return `<div class="card"><h2>👤 個別課流程</h2><div class="notice"><b>預約 → 上課 → 老師完課 → 家長確認 → 正式完成</b><br>有完成個課的學生，由系統依正式計分月份的個課次數換算期末 5%，每月完成 4 次為 5 分，再取各月平均；沒有完成個課的學生，才由分部老師於學期末評量。<br>遲到標準：以預約開始時間為準，超過 10 分鐘才到課記為遲到；10 分鐘內記為出席，遲到後完成仍計入個課次數。</div><div class="grid"><div class="kpi"><b>${scheduled.length}</b><span>今日／未來預約</span></div><div class="kpi"><b>${catchup.length+issues.length}</b><span>老師待補登／處理</span></div><div class="kpi"><b>${waitingParent.length}</b><span>已交家長確認</span></div><div class="kpi"><b>${completed.length}</b><span>本月完成流程</span></div><div class="kpi"><b>${minutes}</b><span>本月完成分鐘</span></div></div></div>
    <div class="card"><h2>快速選擇學生</h2><div class="notice">已有預約的學生優先顯示；也可直接選擇學生建立下一堂課。</div>${quick}</div>
    ${bookingOrActive}
    <div class="card"><h2>老師個課處理與紀錄</h2><button class="secondary" style="width:100%;margin:0 0 10px" onclick="reloadPrivateLessons()">🔄 重新整理雙方狀態</button><div id="privateConfirmList">${teacherHistoryHtml()}</div></div>`;
  };
  function activeLessonHtml(x){
    const changeable=canChange(x),ended=canComplete(x);
    if(changeable){
      return `<h2>🎻 本次個別課</h2><div class="notice"><b>今天是預約上課日</b><br>目前尚未到 ${esc(x.startTime)} 開始時間，老師仍可改期或停課；開始上課後，原預約日期與時間才會鎖定。</div><label>學生</label><div class="private-active-student"><div><b>${esc(currentStudentName(x.studentId))}</b>${studentMetaLine(x.studentId)?`<small>${esc(studentMetaLine(x.studentId))}</small>`:""}<small>${esc(x.lessonDate)}｜${esc(x.startTime)}～${esc(x.endTime)}</small></div><span class="badge warn">已約</span></div>${scheduleEditor(x,"active")}${cancelButton(x,"active")}<button class="secondary" style="width:100%;margin-top:8px" onclick="showPrivateBookingForm()">＋ 建立下一堂預約</button>`;
    }
    return `<h2>🎻 本次個別課</h2><div class="notice"><b>今天是預約上課日</b><br>上課已開始，原預約日期與時間固定為 ${esc(x.startTime)}～${esc(x.endTime)}；填寫上課內容不會改動預約時間。</div><label>學生</label><div class="item" style="background:#f8fafc"><div><b>${esc(currentStudentName(x.studentId))}</b><small>${esc(x.lessonDate)}｜${esc(x.startTime)}～${esc(x.endTime)}</small></div><span class="badge warn">已約</span></div><label>實際上課內容（可修正）</label><textarea id="activeLessonContent" rows="4" maxlength="500" placeholder="請填寫本次實際上課內容">${esc(x.lessonContent||"")}</textarea>${weeklyGoalEditor(x,"active")}${ended?`<label>實際上課狀態</label><select id="activeLessonAttendance"><option value="present" ${x.actualAttendanceStatus!=="late"?"selected":""}>完成上課</option><option value="late" ${x.actualAttendanceStatus==="late"?"selected":""}>遲到後完成</option><option value="mistaken_booking">誤約取消（不計差勤）</option></select><div class="muted" style="margin-top:6px">以預約開始時間為準，超過 10 分鐘才到課選「遲到後完成」；10 分鐘內選「完成上課」。</div><button class="primary" onclick="completeActivePrivateLesson('${esc(x.studentId)}','${esc(x.lessonId)}')">送出上課結果</button>`:`<button class="secondary" style="width:100%" onclick="saveActivePrivateLessonContent('${esc(x.studentId)}','${esc(x.lessonId)}')">💾 儲存上課內容</button><div class="muted" style="margin-top:8px">預約結束時間 ${esc(x.endTime)} 後，可送出上課結果。</div>`}<button class="secondary" style="width:100%;margin-top:8px" onclick="showPrivateBookingForm()">＋ 建立下一堂預約</button>`;
  }
  window.openPrivateLesson=function(lessonId){
    const x=(state.privateLessons||[]).find(r=>String(r.lessonId)===String(lessonId));
    if(!x)return;
    if(workflow(x)==="scheduled"&&String(x.lessonDate)===today()){
      state.activePrivateLessonId=String(x.lessonId);state.suppressAutoPrivateLesson=false;
      const card=document.getElementById("privateBookingForm");
      if(!card)return;
      card.innerHTML=activeLessonHtml(x);
      const list=document.getElementById("privateConfirmList");if(list)list.innerHTML=teacherHistoryHtml();
      card.scrollIntoView({behavior:"smooth",block:"start"});
      setTimeout(()=>document.getElementById("activeLessonContent")?.focus(),350);
      return;
    }
    const el=document.getElementById("privateLesson_"+lessonDomKey(lessonId));if(el)el.scrollIntoView({behavior:"smooth",block:"center"});
  };
  window.showPrivateBookingForm=function(){
    const current=(state.privateLessons||[]).find(x=>String(x.lessonId)===String(state.activePrivateLessonId||""));
    if(current?.studentId)state.privateBookingStudentId=String(current.studentId);
    state.activePrivateLessonId="";state.suppressAutoPrivateLesson=true;render();
  };
  window.closeActivePrivateLesson=window.showPrivateBookingForm;
  window.saveActivePrivateLessonContent=async function(studentId,lessonId){
    const lessonContent=document.getElementById("activeLessonContent")?.value.trim()||"";
    try{await api("/api/private-lesson",{method:"PATCH",body:JSON.stringify({studentId,lessonId,action:"update_lesson_content",lessonContent,weeklyPracticeGoals:weeklyGoalsFromEditor("active")})});toast("✅ 上課內容已儲存");await loadPrivateLessons();render()}catch(e){toast("❌ "+e.message)}
  };
  window.completeActivePrivateLesson=async function(studentId,lessonId){
    const x=(state.privateLessons||[]).find(r=>String(r.lessonId)===String(lessonId)),lessonContent=document.getElementById("activeLessonContent")?.value.trim()||"",attendanceStatus=document.getElementById("activeLessonAttendance")?.value||"present";
    if(!x)return;
    if(!canComplete(x)){toast(`目前尚未到預約結束時間 ${x.endTime}，請於課程結束後再送出完成上課。`);return}
    if(attendanceStatus==="mistaken_booking")return cancelMistakenBooking(studentId,lessonId);
    if(!confirm("確定本堂已完成上課？\n\n本堂完成紀錄會自動累計個課次數；每月完成 4 次 = 5 分，正式月份再取學期平均。送出後家長平台會出現『待確認』。"))return;
    try{const r=await api("/api/private-lesson",{method:"PATCH",body:JSON.stringify({studentId,lessonId,action:"complete_lesson",lessonContent,attendanceStatus,weeklyPracticeGoals:weeklyGoalsFromEditor("active")})});notifyToast(r,"已完成老師端登記，等待家長確認");state.activePrivateLessonId="";state.suppressAutoPrivateLesson=false;await loadPrivateLessons();render()}catch(e){toast("❌ "+e.message)}
  };
  window.rememberPrivateBookingStudent=function(studentId){state.privateBookingStudentId=String(studentId||"")};
  window.openTeacherCatchup=function(lessonId){
    const x=(state.privateLessons||[]).find(item=>String(item.lessonId)===String(lessonId));
    if(!x||!needsLessonCatchup(x))return;
    state.activePrivateLessonId="";
    state.suppressAutoPrivateLesson=true;
    state.expandedPrivateLessonId=String(lessonId);
    render();
    setTimeout(()=>document.getElementById("privateLesson_"+lessonDomKey(lessonId))?.scrollIntoView({behavior:"smooth",block:"center"}),30);
  };
  window.quickPrivateStudent=function(studentId){
    state.privateBookingStudentId=String(studentId||"");
    state.activePrivateLessonId="";
    state.suppressAutoPrivateLesson=true;
    render();
    setTimeout(()=>document.getElementById("privateBookingForm")?.scrollIntoView({behavior:"smooth",block:"start"}),30);
  };
  savePrivate=async function(){
    const studentId=document.getElementById("iStudent")?.value;if(!studentId)return;state.privateBookingStudentId=String(studentId);
    const body={studentId,lessonDate:document.getElementById("iDate")?.value,startTime:document.getElementById("iStart")?.value,endTime:document.getElementById("iEnd")?.value,lessonContent:document.getElementById("iContent")?.value.trim()||""};
    const existing=(state.privateLessons||[]).find(x=>String(x.studentId)===String(studentId)&&String(x.lessonDate)===String(body.lessonDate)&&workflow(x)!=="cancelled");
    if(existing){toast(`⚠️ ${currentStudentName(studentId)} 當天已有個別課 ${existing.startTime||""}～${existing.endTime||""}`);return}
    try{const r=await api("/api/private-lesson",{method:"POST",body:JSON.stringify(body)});notifyToast(r,"已建立個別課預約並同步家長平台");await loadPrivateLessons();render()}catch(e){toast("❌ "+e.message)}
  };

  const baseRefreshStudent=refreshStudent;refreshStudent=async function(){
    if(state.me?.role==="parent")await Promise.all([baseRefreshStudent(),loadPrivateLessons()]);
    else await baseRefreshStudent();
  };
  const baseGo=go;go=async function(p){if((p==="private"&&teacherAccount())||(state.me?.role==="parent"&&["home","record"].includes(p)))await loadPrivateLessons();const result=await baseGo(p);startPrivatePoll();return result};
  if(state.me?.role==="parent"&&state.student)loadPrivateLessons().then(()=>{
    if(state.me?.role==="parent"&&["home","record"].includes(state.page)&&!isParentReviewEditing())render();
    startPrivatePoll();
  }).catch(()=>{});
  if(teacherAccount())startPrivatePoll();
  if(teacherAccount()&&typeof location!=="undefined"){
    const query=new URLSearchParams(location.search),lessonId=query.get("practiceLesson"),studentId=query.get("practiceStudent");
    if(lessonId&&studentId)(async()=>{
      const actor=String(state.me?.schoolId||"")+":"+String(state.me?.email||"");
      await window.ensureRoleModules?.();
      if(!teacherAccount()||actor!==String(state.me?.schoolId||"")+":"+String(state.me?.email||""))return;
      await go("private");
      if(!teacherAccount()||actor!==String(state.me?.schoolId||"")+":"+String(state.me?.email||""))return;
      const lesson=(state.privateLessons||[]).find(row=>row.lessonId===lessonId&&String(row.studentId)===studentId);if(!lesson)return;
      state.showPrivateHistory=true;state.showPrivateParentWaiting=true;state.expandedPrivateLessonId=lessonId;render();
      setTimeout(()=>{if(actor!==String(state.me?.schoolId||"")+":"+String(state.me?.email||""))return;const detail=document.getElementById("goalPractice_"+lessonDomKey(lessonId));if(detail){detail.open=true;window.loadPrivateGoalPractice(detail,studentId,lessonId);detail.scrollIntoView({block:"start"})}},0);
    })().catch(error=>toast("練習進度暫時無法開啟："+error.message));
  }
})();
