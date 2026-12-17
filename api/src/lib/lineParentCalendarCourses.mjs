import {ensureTenantTables} from "./storage.js";
import {getScheduleState,listSchedules,listExceptions} from "../functions/schoolSchedule.js";

const clean=value=>String(value||"").trim();
const group=value=>({C:"儲備",預備:"儲備"})[clean(value).replace(/團$/u,"")]||clean(value).replace(/團$/u,"");
const section=value=>({中提部:"中提",大提部:"大提",低音提部:"低音提"})[clean(value)]||clean(value);
const targets=value=>clean(value).split(/[,、]/u).map(clean).filter(Boolean);
const dateValue=value=>{
  const text=clean(value);
  if(!/^\d{4}-\d{2}-\d{2}$/u.test(text))return "";
  const time=Date.parse(text+"T00:00:00Z");
  return Number.isFinite(time)&&new Date(time).toISOString().slice(0,10)===text?text:"";
};
const matches=(course,student)=>{
  if(!clean(student.studentId)||!group(student.groupName))return false;
  const groups=targets(course.groupName).map(group),sections=targets(course.section).map(section);
  return (!groups.length||groups.includes("ALL")||groups.includes(group(student.groupName)))&&
    (!sections.length||sections.includes("ALL")||sections.includes(section(student.section)));
};
const scheduledOn=(course,date)=>course.recurrence==="date"?course.sessionDate===date:
  Number(course.weekday)===new Date(date+"T00:00:00Z").getUTCDay()&&
    (!course.startDate||date>=course.startDate)&&(!course.endDate||date<=course.endDate);

// Pure projection of an already scoped, active school timetable. The caller
// supplies only students obtained from approved parent relationships.
export function projectParentCalendarCourses({schoolId,students=[],schedules=[],exceptions=[],fromDate,toDate}){
  if(!dateValue(fromDate)||!dateValue(toDate)||fromDate>toDate||Date.parse(toDate)-Date.parse(fromDate)>31*86400000)throw Error("課表查詢區間不正確");
  const courses=schedules.filter(row=>row.status==="active");
  const dates=[];
  for(let time=Date.parse(fromDate+"T00:00:00Z");time<=Date.parse(toDate+"T00:00:00Z");time+=86400000)dates.push(new Date(time).toISOString().slice(0,10));
  const changes=new Map(exceptions.map(row=>[[row.scheduleId,row.sessionDate].join("|"),row]));
  const result=[];
  const add=(course,date,change,{makeup=false}={})=>{
    const applicable=students.filter(student=>matches(course,student));
    if(!applicable.length)return;
    const studentNames=[...new Set(applicable.map(student=>clean(student.name)||"學生"))];
    const moved=change?.status==="rescheduled",time=[change?.newStartTime,change?.newEndTime].filter(Boolean).join("–");
    const note=[makeup?"原上課日："+change.sessionDate:moved?"改至 "+(dateValue(change.newDate)||"日期待確認")+(time?" "+time:""):"",change?.reason||course.note].filter(Boolean).join("；");
    result.push({schoolId,eventType:"regular_course",scheduleId:course.scheduleId,
      occurrenceId:[course.scheduleId,makeup?change.sessionDate:date,makeup?"makeup":"scheduled"].join("|"),
      title:clean(course.courseName)||"一般課程",eventDate:date,
      startTime:makeup?(change.newStartTime||course.startTime):course.startTime,endTime:makeup?(change.newEndTime||course.endTime):course.endTime,
      effectiveStatus:makeup?"active":change?.status||"active",location:course.location||"",note,
      targetGroups:[...new Set(applicable.map(student=>group(student.groupName)))].join(","),studentNames});
  };
  for(const course of courses){
    for(const date of dates){
      const change=changes.get([course.scheduleId,date].join("|"));
      if(scheduledOn(course,date)||(change?.standaloneCancellation===true&&change.status==="cancelled"))add(course,date,change);
    }
    for(const change of exceptions){
      if(change.scheduleId!==course.scheduleId||change.status!=="rescheduled"||!dateValue(change.sessionDate)||!scheduledOn(course,change.sessionDate))continue;
      const date=dateValue(change.newDate);
      if(date&&date>=fromDate&&date<=toDate)add(course,date,change,{makeup:true});
    }
  }
  return result.sort((a,b)=>a.eventDate.localeCompare(b.eventDate)||clean(a.startTime).localeCompare(clean(b.startTime))||a.title.localeCompare(b.title,"zh-Hant"));
}

export async function parentCalendarCourses(schoolId,students,fromDate,toDate){
  await ensureTenantTables();
  if((await getScheduleState(schoolId)).status!=="active")return [];
  const [schedules,exceptions]=await Promise.all([listSchedules(schoolId),listExceptions(schoolId)]);
  return projectParentCalendarCourses({schoolId,students,schedules,exceptions,fromDate,toDate});
}
