import { app } from "@azure/functions";
import { getTenantContext, json } from "../lib/auth.js";
import { ensureTenantTables, table, tenantSchoolPartition, rowKey } from "../lib/storage.js";
import { auditSaved } from "../lib/adminAudit.js";

const safe=v=>String(v||"").replaceAll("'","''");
const normGroup=v=>String(v||"").trim().replace(/團$/,"");
const validDate=value=>{
  const date=String(value||"");
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return false;
  const timestamp=Date.parse(`${date}T00:00:00Z`);
  return Number.isFinite(timestamp)&&new Date(timestamp).toISOString().slice(0,10)===date;
};
const weeklyDayMatches=(course,date)=>course.recurrence==="weekly"&&course.weekday===new Date(`${date}T00:00:00Z`).getUTCDay();
const scheduledOn=(course,date)=>course.recurrence==="date"?course.sessionDate===date:
  weeklyDayMatches(course,date)&&(!course.startDate||date>=course.startDate)&&(!course.endDate||date<=course.endDate);
const validTime=v=>/^([01]\d|2[0-3]):[0-5]\d$/.test(String(v||""));
const scheduleKey=x=>{
  const raw=[
    String(x.courseType||"other"),
    String(x.groupName||""),
    String(x.recurrence||"weekly"),
    String(x.weekday??""),
    String(x.sessionDate||""),
    String(x.startDate||""),
    String(x.endDate||""),
    String(x.startTime||""),
    String(x.endTime||"")
  ].join("|");
  return "sch_"+Buffer.from(raw,"utf8").toString("base64url").slice(0,220);
};
const scheduleView=e=>({
  scheduleId:String(e.rowKey||""),courseType:String(e.courseType||""),courseName:String(e.courseName||""),
  groupName:String(e.groupName||""),section:String(e.section||""),recurrence:String(e.recurrence||"weekly"),
  weekday:Number(e.weekday||0),startDate:String(e.startDate||""),endDate:String(e.endDate||""),
  sessionDate:String(e.sessionDate||""),startTime:String(e.startTime||""),endTime:String(e.endTime||""),
  location:String(e.location||""),status:String(e.status||"active"),note:String(e.note||"")
});
const exceptionView=e=>({
  exceptionId:String(e.rowKey||""),scheduleId:String(e.scheduleId||""),sessionDate:String(e.sessionDate||""),
  status:String(e.status||"cancelled"),newDate:String(e.newDate||""),newStartTime:String(e.newStartTime||""),
  newEndTime:String(e.newEndTime||""),reason:String(e.reason||""),updatedAt:String(e.updatedAt||""),
  cancelledReason:String(e.cancelledReason||""),cancelledAt:String(e.cancelledAt||""),
  restoredAt:String(e.restoredAt||""),restoredBy:String(e.restoredBy||""),
  standaloneCancellation:e.standaloneCancellation===true
});
async function getScheduleState(schoolId){
  const sid=tenantSchoolPartition(schoolId);
  try{
    const e=await table("tenantScheduleState").getEntity(sid,"current");
    return {status:String(e.status||"draft"),activatedAt:String(e.activatedAt||""),activatedBy:String(e.activatedBy||""),updatedAt:String(e.updatedAt||""),updatedBy:String(e.updatedBy||"")};
  }catch(e){
    if(e.statusCode!==404)throw e;
    return {status:"draft",activatedAt:"",activatedBy:"",updatedAt:"",updatedBy:""};
  }
}
async function saveScheduleState(schoolId,status,updatedBy){
  const sid=tenantSchoolPartition(schoolId),now=new Date().toISOString(),old=await getScheduleState(schoolId);
  const entity={partitionKey:sid,rowKey:"current",schoolId:sid,status:status==="active"?"active":"draft",activatedAt:status==="active"?(old.activatedAt||now):"",activatedBy:status==="active"?(old.activatedBy||String(updatedBy||"")):"",updatedAt:now,updatedBy:String(updatedBy||"")};
  await table("tenantScheduleState").upsertEntity(entity,"Replace");
  return {status:entity.status,activatedAt:entity.activatedAt,activatedBy:entity.activatedBy,updatedAt:entity.updatedAt,updatedBy:entity.updatedBy};
}
async function listSchedules(schoolId){
  const sid=tenantSchoolPartition(schoolId),items=[];
  for await(const e of table("tenantSchedule").listEntities({queryOptions:{filter:`PartitionKey eq '${safe(sid)}'`}}))items.push(scheduleView(e));
  return items.sort((a,b)=>(a.startDate||a.sessionDate).localeCompare(b.startDate||b.sessionDate)||a.startTime.localeCompare(b.startTime));
}
async function listExceptions(schoolId,date=""){
  const sid=tenantSchoolPartition(schoolId),parts=[`PartitionKey eq '${safe(sid)}'`];
  if(date)parts.push(`sessionDate eq '${safe(date)}'`);
  const items=[];for await(const e of table("tenantScheduleException").listEntities({queryOptions:{filter:parts.join(" and ")}}))items.push(exceptionView(e));
  return items;
}
export async function resolveSchoolCourses(schoolId,date,student=null,options={}){
  await ensureTenantTables();
  const state=await getScheduleState(schoolId);
  if(state.status!=="active"&&!options.includeDraft)return [];
  const schedules=await listSchedules(schoolId),exceptions=await listExceptions(schoolId,date);
  const exMap=new Map(exceptions.map(x=>[`${x.scheduleId}|${x.sessionDate}`,x]));
  const group=normGroup(student?.groupName||"");
  const result=[];
  for(const s of schedules){
    if(s.status!=="active")continue;
    const ex=exMap.get(`${s.scheduleId}|${date}`);
    if(!scheduledOn(s,date)&&!(ex?.standaloneCancellation&&ex.status==="cancelled"))continue;
    const target=normGroup(s.groupName);
    if(student&&target&&target!=="ALL"&&!target.split(",").map(normGroup).includes(group))continue;
    result.push({...s,sessionDate:date,exception:ex||null,effectiveStatus:ex?.status||"active"});
  }
  return result;
}
const targetsGroup=(course,groupName)=>{
  const group=normGroup(groupName),targets=String(course.groupName||"").split(",").map(normGroup);
  return !group||!course.groupName||targets.includes("ALL")||targets.includes(group);
};
export function ensembleSessionsForGroup(courses,groupName){
  return courses.filter(course=>course.courseType==="ensemble"&&targetsGroup(course,groupName))
    .sort((a,b)=>a.startTime.localeCompare(b.startTime)||a.scheduleId.localeCompare(b.scheduleId));
}
export function ensembleRecordMatchesCourse(row,course,courses,groupName=row.groupName){
  if(row.sessionId)return row.sessionId===course.scheduleId;
  if(row.startTime)return row.startTime===course.startTime&&row.endTime===course.endTime;
  return ensembleSessionsForGroup(courses,groupName)[0]?.scheduleId===course.scheduleId;
}
export async function enforceScheduledCourse(schoolId,date,courseType,groupName=""){
  await ensureTenantTables();
  const state=await getScheduleState(schoolId);
  if(state.status!=="active")return {enforced:false,allowed:true,state};
  const courses=await resolveSchoolCourses(schoolId,date,null,{includeDraft:true});
  const candidates=courses.filter(x=>x.courseType===courseType&&targetsGroup(x,groupName));
  if(!candidates.length)return {enforced:true,allowed:false,state,reason:"此日期不是已啟用課表的上課日"};
  const available=candidates.find(x=>!["cancelled","rescheduled"].includes(String(x.effectiveStatus||"active")));
  if(available)return {enforced:true,allowed:true,state,course:available,courses:candidates};
  const cancelled=candidates.find(x=>String(x.effectiveStatus||"")==="cancelled");
  if(cancelled)return {enforced:true,allowed:false,state,reason:cancelled.exception?.reason?("本課程已停課："+cancelled.exception.reason):"本課程已停課"};
  return {enforced:true,allowed:false,state,reason:"本課程已改期，原日期不可點名"};
}
async function convertSectionsToEnsemble({body,schoolId,sid,now,actor}){
  const {fromDate,throughDate}=body;
  const ids=Array.isArray(body.scheduleIds)?[...new Set(body.scheduleIds)]:[];
  if(!body.templateId||!ids.length||ids.length>50||!validDate(fromDate)||!validDate(throughDate)||fromDate>throughDate){
    return json({error:"請選擇分部課、合奏課及有效的改課起訖日期"},400);
  }
  const client=table("tenantSchedule");
  const read=id=>client.getEntity(sid,String(id)).catch(error=>{
    if(error.statusCode===404)return null;
    throw error;
  });
  const [templateRow,...sourceRows]=await Promise.all([read(body.templateId),...ids.map(read)]);
  if(!templateRow||sourceRows.some(row=>!row))return json({error:"找不到指定課程，請重新讀取課表"},404);
  const template=scheduleView(templateRow),sections=sourceRows.map(scheduleView);
  if(template.courseType!=="ensemble"||template.status!=="active"||sections.some(course=>
    course.courseType!=="section"||course.recurrence!=="weekly"||course.status!=="active"||
    course.startDate&&course.startDate>=fromDate||!targetsGroup(template,course.groupName))){
    return json({error:"請選擇有效的每週分部課及適用團別的合奏課"},409);
  }

  const previousDay=new Date(Date.parse(fromDate+"T00:00:00Z")-86400000).toISOString().slice(0,10);
  const replacements=sections.map(section=>{
    const course={courseType:"ensemble",courseName:template.courseName,groupName:template.groupName,section:"",
      recurrence:"weekly",weekday:section.weekday,startDate:fromDate,endDate:throughDate,sessionDate:"",
      startTime:section.startTime,endTime:section.endTime,location:template.location,status:"active",note:""};
    return {...course,partitionKey:sid,rowKey:scheduleKey(course),schoolId:sid,updatedAt:now,updatedBy:actor};
  });
  const schedules=await listSchedules(schoolId);
  const createdByKey=new Map(schedules.map(course=>[course.scheduleId,course]));
  if(sections.every(course=>course.endDate===previousDay)&&replacements.every(row=>{
    const existing=createdByKey.get(row.rowKey);
    return existing?.status==="active"&&existing.courseName===row.courseName&&existing.location===row.location;
  }))return json({ok:true,count:replacements.length,items:replacements.map(scheduleView)});
  if(new Set(replacements.map(row=>row.rowKey)).size!==replacements.length||
    sections.some(course=>course.endDate!==throughDate)){
    return json({error:"所選課程的原定結束日須與改課迄日一致，且時段不能重複"},409);
  }

  const changes=await listExceptions(schoolId);
  if(changes.some(change=>ids.includes(change.scheduleId)&&change.sessionDate>=fromDate&&change.sessionDate<=throughDate&&
    ["cancelled","rescheduled"].includes(change.status))){
    return json({error:"所選區間已有分部課停課或改期紀錄，請先核對這些日期"},409);
  }
  const groups=template.groupName.split(",").map(normGroup);
  const otherCourses=schedules.filter(course=>course.status==="active"&&!ids.includes(course.scheduleId)&&
    (groups.includes("ALL")||groups.some(group=>targetsGroup(course,group))));
  const timingConflicts=replacements.some(row=>otherCourses.some(course=>{
    if(row.startTime>=course.endTime||row.endTime<=course.startTime)return false;
    if(course.recurrence==="date")return scheduledOn(row,course.sessionDate);
    if(row.weekday!==course.weekday)return false;
    const start=[row.startDate,course.startDate].sort().at(-1);
    const end=[row.endDate,course.endDate||row.endDate].sort()[0];
    if(start>end)return false;
    const day=new Date(start+"T00:00:00Z").getUTCDay();
    const first=new Date(Date.parse(start+"T00:00:00Z")+((row.weekday-day+7)%7)*86400000).toISOString().slice(0,10);
    return first<=end;
  }));
  if(timingConflicts)return json({error:"改課時段和其他固定課程重疊，請先核對課表"},409);

  const ops=sourceRows.map(row=>["update",{partitionKey:sid,rowKey:row.rowKey,endDate:previousDay,updatedAt:now,updatedBy:actor},"Merge",{etag:row.etag}]);
  try{
    await client.submitTransaction([...ops,...replacements.map(row=>["create",row])]);
  }catch(error){
    if([404,409,412].includes(error.statusCode))return json({error:"課表已變更，請重新讀取後再確認"},409);
    throw error;
  }
  await auditSaved(schoolId,actor,"schedule_import",{mode:"分部課調整為合奏課",count:replacements.length,
    fromDate,throughDate,scheduleIds:ids,replacementIds:replacements.map(row=>row.rowKey)});
  return json({ok:true,count:replacements.length,items:replacements.map(scheduleView)});
}

app.http("schoolSchedule",{methods:["GET","POST","PATCH"],authLevel:"anonymous",route:"school-schedule",handler:async(request)=>{
  const context=await getTenantContext(request);if(context.error)return context.error;const {access:a,schoolId}=context;
  await ensureTenantTables();
  if(request.method==="GET"){
    const date=String(request.query.get("date")||"").trim(),preview=String(request.query.get("preview")||"")==="1";
    const scheduleState=await getScheduleState(schoolId);
    if(a.capabilities?.privateOnly)return json(date?{date,scheduleState,items:[]}:{scheduleState,items:[],exceptions:[]});
    if(date){
      const includeDraft=preview&&a.role==="admin";
      return json({date,scheduleState,items:await resolveSchoolCourses(schoolId,date,null,{includeDraft})});
    }
    return json({scheduleState,items:await listSchedules(schoolId),exceptions:await listExceptions(schoolId)});
  }
  if(a.role!=="admin")return json({error:"僅學校管理員可維護課表"},403);
  const body=await request.json(),sid=tenantSchoolPartition(schoolId),now=new Date().toISOString();
  if(request.method==="POST"){
    const rows=Array.isArray(body.items)?body.items:[body],prepared=[];
    try{
      for(const x of rows){
        const recurrence=x.recurrence==="date"?"date":"weekly",startTime=String(x.startTime||""),endTime=String(x.endTime||"");
        if(!validTime(startTime)||!validTime(endTime))return json({error:"時間格式需為 HH:mm"},400);
        if(recurrence==="date"&&!validDate(x.sessionDate))return json({error:"指定日期課程需提供 YYYY-MM-DD"},400);
        if(recurrence==="weekly"&&(!Number.isInteger(Number(x.weekday))||Number(x.weekday)<0||Number(x.weekday)>6))return json({error:"每週課程需提供 weekday 0-6"},400);
        if(recurrence==="weekly"&&((x.startDate&&!validDate(x.startDate))||(x.endDate&&!validDate(x.endDate))||(x.startDate&&x.endDate&&x.startDate>x.endDate)))return json({error:"每週課程起訖日期不正確，請使用 YYYY-MM-DD"},400);
        const normalized={...x,recurrence,startTime,endTime};
        const id=String(x.scheduleId||scheduleKey(normalized));
        prepared.push({partitionKey:sid,rowKey:id,schoolId:sid,courseType:String(x.courseType||"other"),courseName:String(x.courseName||"課程").slice(0,100),groupName:String(x.groupName||"").slice(0,40),section:String(x.section||"").slice(0,60),recurrence,weekday:Number(x.weekday||0),startDate:String(x.startDate||""),endDate:String(x.endDate||""),sessionDate:String(x.sessionDate||""),startTime,endTime,location:String(x.location||"").slice(0,200),status:x.status==="inactive"?"inactive":"active",note:String(x.note||"").slice(0,300),updatedAt:now,updatedBy:a.email});
      }

      const scheduleClient=table("tenantSchedule"),exceptionClient=table("tenantScheduleException");
      const replacing=String(body.mode||"")==="replace";
      let oldSchedules=[],oldExceptions=[];
      if(replacing){
        for await(const e of scheduleClient.listEntities({queryOptions:{filter:`PartitionKey eq '${safe(sid)}'`}}))oldSchedules.push({partitionKey:e.partitionKey,rowKey:e.rowKey});
        for await(const e of exceptionClient.listEntities({queryOptions:{filter:`PartitionKey eq '${safe(sid)}'`}}))oldExceptions.push({partitionKey:e.partitionKey,rowKey:e.rowKey});
      }

      for(const entity of prepared)await scheduleClient.upsertEntity(entity,"Replace");

      if(replacing){
        const keep=new Set(prepared.map(x=>x.rowKey));
        for(const e of oldSchedules){
          if(keep.has(String(e.rowKey)))continue;
          try{await scheduleClient.deleteEntity(e.partitionKey,e.rowKey)}catch(err){if(err.statusCode!==404)throw err}
        }
        for(const e of oldExceptions){
          try{await exceptionClient.deleteEntity(e.partitionKey,e.rowKey)}catch(err){if(err.statusCode!==404)throw err}
        }
      }

      const scheduleState=await saveScheduleState(schoolId,"draft",a.email);
      await auditSaved(schoolId,a.email,"schedule_import",{count:prepared.length,mode:replacing?"replace":"append",courses:prepared.slice(0,12).map(x=>({courseName:x.courseName,sessionDate:x.sessionDate,startDate:x.startDate,endDate:x.endDate,startTime:x.startTime,endTime:x.endTime}))});
      return json({ok:true,count:prepared.length,mode:replacing?"replace":"append",scheduleState,items:prepared.map(scheduleView)});
    }catch(e){
      console.error("school schedule import failed",{schoolId:sid,mode:String(body.mode||"append"),count:rows.length,error:e?.message||String(e),statusCode:e?.statusCode||0});
      return json({error:"課表匯入失敗："+String(e?.message||e||"未知錯誤")},500);
    }
  }
  if(body.action==="activate"){
    const active=(await listSchedules(schoolId)).filter(x=>x.status==="active");
    if(!active.length)return json({error:"目前沒有可啟用的課程規則，請先匯入課表"},400);
    const scheduleState=await saveScheduleState(schoolId,"active",a.email);
    return json({ok:true,scheduleState,count:active.length});
  }
  if(body.action==="draft"){
    const scheduleState=await saveScheduleState(schoolId,"draft",a.email);
    return json({ok:true,scheduleState});
  }
  if(body.action==="convertSectionsToEnsemble")return convertSectionsToEnsemble({body,schoolId,sid,now,actor:a.email});
  if(body.action==="setEndDate"){
    const scheduleId=String(body.scheduleId||""),endDate=String(body.endDate||"");
    if(!scheduleId||!validDate(endDate))return json({error:"請選擇課程及有效的結束日期"},400);
    const client=table("tenantSchedule");
    let old;
    try{old=await client.getEntity(sid,scheduleId)}catch(e){if(e.statusCode===404)return json({error:"找不到指定課程"},404);throw e}
    const course=scheduleView(old);
    if(course.status!=="active"||course.recurrence!=="weekly")return json({error:"請選擇使用中的每週課程"},409);
    if(course.startDate&&endDate<course.startDate)return json({error:"結束日期不可早於開始日期"},400);
    if(endDate===course.endDate)return json({ok:true,item:course});
    if(body.expectedEndDate!==course.endDate)return json({error:"課表期限已變更，請重新讀取後再確認"},409);
    // Keep the same schedule ID so every existing cancellation stays linked.
    const update={partitionKey:sid,rowKey:scheduleId,endDate,updatedAt:now,updatedBy:a.email};
    try{await client.updateEntity(update,"Merge",{etag:old.etag})}
    catch(e){if(e.statusCode===412||e.statusCode===404)return json({error:"課表已變更，請重新讀取後再確認"},409);throw e}
    await auditSaved(schoolId,a.email,"schedule_import",{mode:"調整課表結束日",count:1,courseName:course.courseName,scheduleId,previousEndDate:course.endDate,endDate});
    return json({ok:true,item:scheduleView({...old,...update})});
  }
  if(body.action==="addSessionDates"){
    const sourceId=String(body.scheduleId||"");
    const dates=Array.isArray(body.sessionDates)?[...new Set(body.sessionDates)]:[];
    if(!sourceId||!dates.length||dates.length>100||dates.some(date=>typeof date!=="string"||!validDate(date))){
      return json({error:"請選擇課程並填寫 1 至 100 個有效的上課日期（YYYY-MM-DD）"},400);
    }

    const schedules=await listSchedules(schoolId);
    const source=schedules.find(course=>course.scheduleId===sourceId);
    if(!source)return json({error:"找不到指定課程"},404);
    if(source.status!=="active"||source.recurrence!=="date"){
      return json({error:"請選擇使用中的指定日期課程"},409);
    }

    const groupKey=group=>String(group||"").split(",").map(normGroup).filter(Boolean).sort().join(",");
    const targetGroup=groupKey(source.groupName);
    const related=schedules.filter(course=>course.courseType===source.courseType&&groupKey(course.groupName)===targetGroup&&
      course.section===source.section&&course.startTime===source.startTime&&course.endTime===source.endTime);
    const relatedIds=new Set(related.map(course=>course.scheduleId));
    const cancelledDates=new Set((await listExceptions(schoolId))
      .filter(ex=>ex.standaloneCancellation&&ex.status==="cancelled"&&relatedIds.has(ex.scheduleId))
      .map(ex=>ex.sessionDate));
    const {scheduleId:copiedFrom,...details}=source;
    const additions=[];
    for(const date of dates){
      const existing=related.filter(course=>scheduledOn(course,date));
      if(cancelledDates.has(date)||existing.some(course=>course.status!=="active"||
        course.courseName!==source.courseName||course.location!==source.location)){
        return json({error:`${date} 已有同時段課程或停課紀錄，請先核對課表`},409);
      }
      if(existing.length)continue;
      const course={...details,sessionDate:date,startDate:"",endDate:"",weekday:new Date(`${date}T00:00:00Z`).getUTCDay()};
      additions.push({...course,partitionKey:sid,rowKey:scheduleKey(course),schoolId:sid,updatedAt:now,updatedBy:a.email});
    }

    if(additions.length){
      try{
        await table("tenantSchedule").submitTransaction(additions.map(course=>["create",course]));
      }catch(e){
        if([409,412].includes(e.statusCode))return json({error:"課表已變更，請重新讀取後再確認"},409);
        throw e;
      }
      await auditSaved(schoolId,a.email,"schedule_import",{mode:"增列上課日期",count:additions.length,
        scheduleId:copiedFrom,courseName:source.courseName,sessionDates:additions.map(course=>course.sessionDate)});
    }
    return json({ok:true,count:additions.length,items:additions.map(scheduleView)});
  }
  if(body.action==="exception"||body.action==="restore"){
    const scheduleId=String(body.scheduleId||""),sessionDate=String(body.sessionDate||"");
    if(!scheduleId||!validDate(sessionDate))return json({error:"缺少課程或日期"},400);
    let source;
    try{source=scheduleView(await table("tenantSchedule").getEntity(sid,scheduleId))}catch(e){if(e.statusCode===404)return json({error:"找不到指定課程"},404);throw e}
    const scheduled=scheduledOn(source,sessionDate);
    const key=`${scheduleId}|${sessionDate}`,client=table("tenantScheduleException");
    let oldEntity=null;try{oldEntity=await client.getEntity(sid,key)}catch(e){if(e.statusCode!==404)throw e}
    const previous=oldEntity?exceptionView(oldEntity):null;
    const restoring=body.action==="restore"||body.status==="active";
    const reason=String(body.reason||"").trim().slice(0,300);
    // A cancelled lesson beyond the rule's end is a dated notice, never an extension of the weekly rule.
    const standaloneCancellation=!scheduled&&!restoring&&body.standaloneCancellation===true&&body.status==="cancelled"&&source.status==="active"&&
      weeklyDayMatches(source,sessionDate)&&validDate(source.endDate)&&sessionDate>source.endDate;
    if(!scheduled&&!standaloneCancellation&&!(restoring&&previous?.standaloneCancellation)){
      return json({error:"所選日期不是此課程的上課日，請核對星期與課表期限"},400);
    }
    if(standaloneCancellation&&!reason)return json({error:"請填寫停課原因"},400);
    if(standaloneCancellation&&previous?.status==="rescheduled")return json({error:"此日期已有改期紀錄，請先核對課程異動"},409);
    if(standaloneCancellation&&previous?.standaloneCancellation&&previous.status==="cancelled"&&previous.reason===reason)return json({ok:true,item:previous});
    if(restoring){
      if(source.status!=="active")return json({error:"此課程已停用，請先由課務確認原課表"},409);
      if(previous?.status!=="cancelled")return json({error:"此日期目前不是停課狀態，請重新讀取課表"},409);
      if(body.expectedUpdatedAt&&body.expectedUpdatedAt!==previous.updatedAt)return json({error:"停課紀錄已被其他人修改，請重新讀取後再確認"},409);
      if(!reason)return json({error:"請填寫復課原因"},400);
    }
    const entity={partitionKey:sid,rowKey:key,schoolId:sid,scheduleId,sessionDate,status:restoring?"active":["cancelled","rescheduled"].includes(body.status)?body.status:"cancelled",newDate:restoring||standaloneCancellation?"":String(body.newDate||""),newStartTime:restoring||standaloneCancellation?"":String(body.newStartTime||""),newEndTime:restoring||standaloneCancellation?"":String(body.newEndTime||""),reason,updatedAt:now,updatedBy:a.email};
    if(standaloneCancellation||restoring&&previous?.standaloneCancellation)entity.standaloneCancellation=true;
    if(restoring){
      Object.assign(entity,{cancelledReason:previous.reason,cancelledAt:previous.updatedAt,restoredAt:now,restoredBy:a.email});
      try{await client.updateEntity(entity,"Replace",{etag:oldEntity.etag})}
      catch(e){if(e.statusCode===412||e.statusCode===404)return json({error:"停課紀錄已變更，請重新讀取後再確認"},409);throw e}
    }else if(standaloneCancellation){
      try{
        if(oldEntity)await client.updateEntity(entity,"Replace",{etag:oldEntity.etag});
        else await client.createEntity(entity);
      }catch(e){if([404,409,412].includes(e.statusCode))return json({error:"課程異動已變更，請重新讀取後再確認"},409);throw e}
    }else await client.upsertEntity(entity,"Replace");
    await auditSaved(schoolId,a.email,"schedule_exception",{action:restoring?"restore":"exception",scheduleId,courseName:source.courseName,classDate:sessionDate,before:previous,after:exceptionView(entity)});
    return json({ok:true,item:exceptionView(entity)});
  }
  return json({error:"不支援的異動"},400);
}});

export { listSchedules, listExceptions, getScheduleState };
