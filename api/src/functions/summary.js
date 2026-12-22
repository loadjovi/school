import { app } from "@azure/functions";
import { getTenantContext, ensureStudentAccess, getStudentIdAliases, json } from "../lib/auth.js";
import { listByStudent, getStudentMaster, activityStudentId } from "../lib/storage.js";
import { uniquePracticeRows, qualifiedPracticeDates, PRACTICE_QUALIFIED_MINUTES } from "../lib/practiceRecords.js";
import { resolveSchoolCourses, ensembleRecordMatchesCourse } from "./schoolSchedule.js";
function taipeiDate(){return new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Taipei",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date())}
function latestForDate(rows,date){return [...(rows||[])].filter(x=>String(x.eventDate||"").slice(0,10)===date).sort((a,b)=>String(b.createdAt||"").localeCompare(String(a.createdAt||"")))[0]||null}
async function todayCoursesFor(schoolId,student,date,sectionRows,ensembleRows,comprehensiveRows){
  const schedules=await resolveSchoolCourses(schoolId,date,student),rowMap={section:sectionRows,ensemble:ensembleRows,comprehensive:comprehensiveRows};
  return schedules.map(x=>{
    const rows=rowMap[x.courseType]||[];
    const candidates=x.courseType==="ensemble"?rows.filter(row=>ensembleRecordMatchesCourse(row,x,schedules,student?.groupName)):rows;
    const r=latestForDate(candidates,date),ex=x.exception||null,cancelled=x.effectiveStatus==="cancelled";
    return {key:x.courseType,label:x.courseName,time:`${x.startTime}–${x.endTime}`,location:String(x.location||""),status:cancelled?"cancelled":r?String(r.status||""):"",recorded:cancelled||!!r,cancelled,reason:ex?.reason||"",scheduleId:x.scheduleId};
  });
}

async function rowsForAliases(key,aliases,start,end,schoolId){
  const sets=await Promise.all(aliases.map(id=>listByStudent(key,id,start,end,schoolId))),latest=new Map();
  for(const row of sets.flat()){
    const studentId=activityStudentId(row),classType=String(row.classType||key),sessionId=String(row.sessionId||"");
    const dedupe=key==="practice"
      ?[studentId,String(row.rowKey||"")].join("|")
      :key==="privateLesson"
        ?[studentId,String(row.eventDate||""),classType,sessionId||String(row.rowKey||"")].join("|")
        :[String(row.eventDate||""),classType,String(row.groupName||""),String(row.section||""),key==="ensemble"?sessionId:""].join("|");
    const old=latest.get(dedupe),stamp=`${String(row.createdAt||"")}|${String(row.rowKey||"")}`,oldStamp=old?`${String(old.createdAt||"")}|${String(old.rowKey||"")}`:"";
    if(!old||stamp>=oldStamp)latest.set(dedupe,row);
  }
  const rows=[...latest.values()];
  return key==="practice"?uniquePracticeRows(rows):rows;
}
app.http("summary",{methods:["GET"],authLevel:"anonymous",route:"summary",handler:async(request)=>{
  const context=await getTenantContext(request);if(context.error)return context.error;
  const {access:a,schoolId}=context;
  const studentId=request.query.get("studentId"),month=request.query.get("month")||new Date().toISOString().slice(0,7);
  if(!studentId||!ensureStudentAccess(a,studentId))return json({error:"Forbidden"},403);
  const start=`${month}-01`,end=`${month}-31`,aliases=await getStudentIdAliases(studentId,schoolId),today=taipeiDate();
  const [p,s,e,c,i]=await Promise.all([
    rowsForAliases("practice",aliases,start,end,schoolId),
    rowsForAliases("section",aliases,start,end,schoolId),
    rowsForAliases("ensemble",aliases,start,end,schoolId),
    rowsForAliases("comprehensive",aliases,start,end,schoolId),
    rowsForAliases("privateLesson",aliases,start,end,schoolId)
  ]);
  const qualifiedMinutes=PRACTICE_QUALIFIED_MINUTES;
  const qualifiedDays=qualifiedPracticeDates(p).size;
  const practiceMinutes=p.reduce((n,x)=>n+Number(x.minutes||0),0);
  const targetDays=Number(process.env.PRACTICE_TARGET_DAYS||30);
  const currentMonth=today.slice(0,7);
  const dayOfMonth=Number(today.slice(8,10));
  const daysInMonth=new Date(Number(month.slice(0,4)),Number(month.slice(5,7)),0).getDate();
  const elapsedDays=month<currentMonth?daysInMonth:(month===currentMonth?dayOfMonth:0);
  const effectiveTargetDays=Math.max(1,Math.min(targetDays,elapsedDays||targetDays));
  const sectionEffective=s.filter(x=>!["cancelled"].includes(x.status));
  const ensembleEffective=e.filter(x=>!["cancelled"].includes(x.status));
  const comprehensiveEffective=c.filter(x=>!["cancelled"].includes(x.status));
  // 預約、老師已完課待家長確認與爭議中的資料都不是正式出勤；家長確認後才會轉為 present／late。
  const privateEffective=i.filter(x=>["present","late","leave","absent"].includes(String(x.status||"")));
  const sectionPresent=sectionEffective.filter(x=>["present","late"].includes(x.status)).length;
  const ensemblePresent=ensembleEffective.filter(x=>["present","late"].includes(x.status)).length;
  const comprehensivePresent=comprehensiveEffective.filter(x=>["present","late"].includes(x.status)).length;
  const privatePresent=privateEffective.filter(x=>["present","late"].includes(x.status)).length;
  const sectionLeave=sectionEffective.filter(x=>x.status==="leave").length,sectionAbsent=sectionEffective.filter(x=>x.status==="absent").length;
  const ensembleLeave=ensembleEffective.filter(x=>x.status==="leave").length,ensembleAbsent=ensembleEffective.filter(x=>x.status==="absent").length;
  const comprehensiveLeave=comprehensiveEffective.filter(x=>x.status==="leave").length,comprehensiveAbsent=comprehensiveEffective.filter(x=>x.status==="absent").length;
  const privateLeave=privateEffective.filter(x=>x.status==="leave").length,privateAbsent=privateEffective.filter(x=>x.status==="absent").length;
  // 課程點名期末 5%：只採分部、合奏、綜合課；個別課不納入此 5%。
  // 停課與核准請假不列入計分分母；遲到仍視為到課；無故缺席才影響分數。
  const groupCourseEffective=[...sectionEffective,...ensembleEffective,...comprehensiveEffective];
  const attendanceEligible=groupCourseEffective.filter(x=>String(x.status||"")!=="leave");
  const attendancePresent=attendanceEligible.filter(x=>["present","late"].includes(String(x.status||""))).length;
  const attendanceLeave=groupCourseEffective.filter(x=>String(x.status||"")==="leave").length;
  const attendanceAbsent=attendanceEligible.filter(x=>String(x.status||"")==="absent").length;
  const attendanceTotal=attendanceEligible.length;
  const attendanceRate=attendanceTotal?Math.min(attendancePresent/attendanceTotal,1):null;
  const attendanceScore5=attendanceRate==null?null:Math.round(attendanceRate*500)/100;
  const privateCompletedForScore=i.filter(x=>["teacher_completed","present","late"].includes(String(x.status||""))).length;
  const privateMonthlyTarget=4;
  const privateMonthlyScore5=Math.round(Math.min(privateCompletedForScore/privateMonthlyTarget,1)*500)/100;
  const master=await getStudentMaster(studentId,schoolId);
  const todayCourses=await todayCoursesFor(schoolId,master,today,s,e,c);
  return json({
    month,practiceQualifiedDays:qualifiedDays,practiceMinutes,practiceRate:Math.min(qualifiedDays/Math.max(effectiveTargetDays,1),1),practiceTargetDays:targetDays,practiceEffectiveTargetDays:effectiveTargetDays,practiceQualifiedMinutes:qualifiedMinutes,
    sectionPresent,sectionTotal:sectionEffective.length,sectionLeave,sectionAbsent,
    ensemblePresent,ensembleTotal:ensembleEffective.length,ensembleLeave,ensembleAbsent,
    comprehensivePresent,comprehensiveTotal:comprehensiveEffective.length,comprehensiveLeave,comprehensiveAbsent,
    privatePresent,privateTotal:privateEffective.length,privateLeave,privateAbsent,
    attendancePresent,attendanceTotal,attendanceLeave,attendanceAbsent,attendanceRate:attendanceRate==null?null:Math.round(attendanceRate*1000)/10,attendanceScore5,
    privateCompletedForScore,privateMonthlyTarget,privateMonthlyScore5,
    today,todayCourses,
    weightedScore:null
  });
}});
