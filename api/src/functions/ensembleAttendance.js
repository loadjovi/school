import { app } from "@azure/functions";
import { createHash } from "node:crypto";
import { getTenantContext, ensureEnsembleAccess, ensureTemporaryCourseAccess, json } from "../lib/auth.js";
import { ensureTenantTables, table, getStudentMaster, tenantStudentPartition, listActivityRange, activityStudentId } from "../lib/storage.js";
import { enforceScheduledCourse, ensembleSessionsForGroup, ensembleRecordMatchesCourse } from "./schoolSchedule.js";
import { dispatchSchoolAbsenceEmails } from "../lib/schoolAbsenceMail.mjs";
import { dispatchLineAbsenceNotifications } from "../lib/lineAbsenceNotification.mjs";

const attendanceDate=value=>{
  const timestamp=Date.parse(value+"T00:00:00Z");
  return /^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(timestamp)&&new Date(timestamp).toISOString().slice(0,10)===value;
};
const latestFirst=(a,b)=>`${b.createdAt||""}|${b.rowKey||""}`.localeCompare(`${a.createdAt||""}|${a.rowKey||""}`);

app.http("ensembleAttendance",{
  methods:["GET","POST"],authLevel:"anonymous",route:"ensemble-attendance",
  handler:async(request)=>{
    const context=await getTenantContext(request);if(context.error)return context.error;
    const {access:a,schoolId}=context;
    if(!(a.role==="admin"||a.capabilities?.ensemble))return json({error:"Forbidden"},403);
    await ensureTenantTables();

    const reading=request.method==="GET";
    const body=reading?Object.fromEntries(request.query):await request.json();
    const sessionDate=String(body.sessionDate||"").trim(),groupName=String(body.groupName||"").trim();
    const requestedSessionId=String(body.sessionId||"").trim();
    if(!attendanceDate(sessionDate)||!groupName)return json({error:"缺少有效日期或團別"},400);
    if(!ensureTemporaryCourseAccess(a,"ensemble",sessionDate))return json({error:"此日期不在短期代課期間"},403);
    if(!["A","B"].includes(groupName)&&a.role!=="admin")return json({error:"目前團體課僅開放 A、B 團"},400);
    if(!ensureEnsembleAccess(a,{groupName}))return json({error:"無此團體課權限"},403);

    const schedulePolicy=await enforceScheduledCourse(schoolId,sessionDate,"ensemble",groupName);
    if(schedulePolicy.enforced&&!schedulePolicy.allowed)return json({error:schedulePolicy.reason,scheduleBlocked:true},409);
    const courses=ensembleSessionsForGroup(schedulePolicy.courses||[],groupName);
    const available=courses.filter(course=>!["cancelled","rescheduled"].includes(course.effectiveStatus));
    const sessions=available.map(course=>({sessionId:course.scheduleId,name:course.courseName,
      startTime:course.startTime,endTime:course.endTime,location:course.location}));
    const selected=requestedSessionId?available.find(course=>course.scheduleId===requestedSessionId):
      available.length===1?available[0]:null;
    if(requestedSessionId&&!selected)return json({error:"所選合奏課已變更，請重新選擇上課時段",sessions},409);
    if(available.length>1&&!selected){
      if(reading)return json({sessionDate,groupName,sessions,requiresSessionSelection:true,items:[]});
      return json({error:"這一天有多堂合奏課，請先選擇要點名的時段",sessions},409);
    }
    const sessionId=selected?.scheduleId||"";
    const startTime=selected?.startTime||"",endTime=selected?.endTime||"";
    const existing=(await listActivityRange("ensemble",schoolId,"","",sessionDate)).filter(row=>
      String(row.classType||"ensemble")==="ensemble"&&String(row.groupName||"")===groupName&&
      (selected?ensembleRecordMatchesCourse(row,selected,courses,groupName):!row.sessionId));
    const existingByStudent=new Map();
    for(const row of existing.sort(latestFirst)){
      const id=activityStudentId(row);
      if(!existingByStudent.has(id))existingByStudent.set(id,[]);
      existingByStudent.get(id).push(row);
    }
    if(reading){
      const rows=[...existingByStudent.values()].map(r=>r[0]).sort(latestFirst),last=rows[0];
      return json({sessionDate,groupName,sessionId,sessions,startTime,endTime,recordedBy:String(last?.teacherName||last?.teacher||""),
        recordedByEmail:String(last?.teacher||""),recordedByRole:String(last?.actorRole||"teacher"),lastSavedAt:String(last?.createdAt||""),
        items:rows.map(e=>({studentId:activityStudentId(e),status:String(e.status||"present"),minutes:Number(e.minutes||0),teacher:String(e.teacher||""),
          teacherName:String(e.teacherName||e.teacher||""),actorRole:String(e.actorRole||"teacher"),createdAt:String(e.createdAt||"")}))});
    }

    const items=Array.isArray(body.items)?body.items:[];
    if(!items.length||new Set(items.map(item=>String(item.studentId))).size!==items.length)return json({error:"缺少點名資料或學生重複"},400);
    const registrations=await Promise.all(items.map(async item=>({item,master:await getStudentMaster(item.studentId,schoolId)})));
    for(const {item,master} of registrations){
      if(!master)return json({error:`找不到學生 ${item.studentId}`},404);
      const view={studentId:master.rowKey,groupName:master.groupName,section:master.section||"待確認"};
      if(master.groupName!==groupName||!ensureEnsembleAccess(a,view))return json({error:`無此團體課權限：${master.studentName}`},403);
    }
    const client=table("tenantEnsemble"),now=new Date().toISOString(),newAbsences=[];
    const recordKey="e_session_"+createHash("sha256").update(JSON.stringify([sessionDate,groupName,sessionId])).digest("hex");
    for(const {item,master} of registrations){
      const studentId=String(item.studentId),section=String(master.section||"");
      const oldRows=existingByStudent.get(studentId)||[],sameRow=oldRows.find(row=>row.rowKey===recordKey);
      const entity={partitionKey:tenantStudentPartition(schoolId,studentId),rowKey:recordKey,schoolId,studentId,eventDate:sessionDate,
        sessionId,startTime,endTime,groupName,section:section||"待確認",
        status:String(item.status||"present"),minutes:Number(item.minutes||0),teacher:a.email,teacherName:String(a.displayName||a.email||""),
        actorRole:a.role==="admin"?"admin":"teacher",classType:"ensemble",createdAt:now};
      const save=sameRow?["update",entity,"Replace",{etag:sameRow.etag}]:["create",entity];
      const replaced=oldRows.filter(row=>row.rowKey!==recordKey).map(row=>["delete",{partitionKey:row.partitionKey,rowKey:row.rowKey}]);
      try{await client.submitTransaction([save,...replaced])}
      catch(error){
        if([404,409,412].includes(error.statusCode))return json({error:"點名紀錄已變更，請重新載入目前時段後確認"},409);
        throw error;
      }
      if(entity.status==="absent"&&!oldRows.some(row=>row.status==="absent"))newAbsences.push({date:sessionDate,classType:"ensemble",
        studentId,name:String(master.studentName||""),groupName,section,sessionId,eventId:sessionId,startTime,endTime,status:"absent"});
    }
    let lineNotification;try{lineNotification=await dispatchLineAbsenceNotifications({schoolId,date:sessionDate,items:newAbsences,actorName:String(a.displayName||a.email||"")})}
    catch(error){console.error("LINE absence notification failed",{schoolId,sessionDate,error:String(error?.message||error)})}
    try{await dispatchSchoolAbsenceEmails({schoolId,date:sessionDate,items:newAbsences,lineNotification,actor:a.email})}
    catch(error){console.error("school absence mail audit failed",{schoolId,sessionDate,error:String(error?.message||error)})}
    return json({ok:true,count:items.length,sessionDate,groupName,sessionId},200);
  }
});
