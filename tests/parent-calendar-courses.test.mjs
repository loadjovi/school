import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {buildActivityCalendarCards} from "../api/src/lib/lineReplyCards.mjs";
import {formatLineActivityCalendar,uniqueActivityEvents} from "../api/src/lib/lineActivityCalendarFormat.mjs";

const source=readFileSync(new URL("../api/src/lib/lineParentCalendarCourses.mjs",import.meta.url),"utf8").replace(/^import .*;\r?\n/gm,"").replace(/^export /gm,"");
const students=[{studentId:"a-one",name:"甲同學",groupName:"A",section:"小提一部"},{studentId:"a-two",name:"乙同學",groupName:"A",section:"小提一部"},{studentId:"reserve",name:"儲備同學",groupName:"儲備",section:"小提二部"}];
const course={scheduleId:"weekly",courseName:"A 團分部課",courseType:"section",groupName:"A",section:"小提一部",status:"active",recurrence:"weekly",weekday:1,startDate:"2026-11-01",endDate:"2026-12-31",startTime:"17:40",endTime:"18:30",location:"音樂教室"};
const span={schoolId:"school-a",students,fromDate:"2026-12-01",toDate:"2026-12-31"};
function fixture({active=true,schedules=[course],exceptions=[]}={}){
 const reads=[],scope={
  ensureTenantTables:async()=>reads.push({type:"ensure"}),
  getScheduleState:async schoolId=>{reads.push({type:"state",schoolId});return {status:active?"active":"draft"}},
  listSchedules:async schoolId=>{reads.push({type:"schedules",schoolId});return schedules},
  listExceptions:async schoolId=>{reads.push({type:"exceptions",schoolId});return exceptions}
 };
 const api=runInNewContext(source+";({projectParentCalendarCourses,parentCalendarCourses})",scope);
 return {...api,reads};
}
const plain=value=>JSON.parse(JSON.stringify(value));

test("parent calendar expands the active timetable once, with sibling names and course term bounds",async()=>{
 const h=fixture(),rows=await h.parentCalendarCourses(span.schoolId,students,span.fromDate,span.toDate);
 assert.deepEqual(plain(rows.map(row=>row.eventDate)),["2026-12-07","2026-12-14","2026-12-21","2026-12-28"]);
 assert.equal(rows.length,4,"siblings in the same class share a single occurrence");
 assert.deepEqual(plain(rows[0].studentNames),["甲同學","乙同學"]);assert.equal(rows[0].targetGroups,"A");
 assert.equal(rows[0].location,"音樂教室");assert.equal(rows[0].startTime,"17:40");
 assert.equal(h.reads.filter(row=>row.type==="schedules").length,1);assert.equal(h.reads.filter(row=>row.type==="exceptions").length,1);
 assert.equal(h.reads.every(row=>!row.schoolId||row.schoolId==="school-a"),true);
});

test("group, section, inactive and draft rules cannot leak unrelated general courses",async()=>{
 const h=fixture();
 const schedules=[course,{...course,scheduleId:"other-section",section:"小提二部",courseName:"不同分部"},{...course,scheduleId:"b",groupName:"B",courseName:"B 團課程"},{...course,scheduleId:"inactive",status:"inactive",courseName:"停用課程"},
  {...course,scheduleId:"ended",endDate:"2026-11-30",courseName:"已結束課程"},{...course,scheduleId:"c",groupName:"C",section:"",courseName:"儲備團課程"},
  {...course,scheduleId:"all",groupName:"ALL",section:"",courseName:"全團綜合課"}];
 const rows=h.projectParentCalendarCourses({...span,students:[students[0],students[2],{studentId:"unknown",name:"未分團學生"}],schedules});
 assert.doesNotMatch(JSON.stringify(rows),/不同分部|B 團課程|停用課程|已結束課程|未分團學生/);
 assert.match(JSON.stringify(rows),/儲備團課程/);assert.match(JSON.stringify(rows),/全團綜合課/);
 const unknownSection=h.projectParentCalendarCourses({...span,students:[{...students[0],section:""}],schedules:[course]});assert.equal(unknownSection.length,0);
 const draft=fixture({active:false});assert.equal((await draft.parentCalendarCourses("school-a",students,span.fromDate,span.toDate)).length,0);
 assert.deepEqual(draft.reads.map(row=>row.type),["ensure","state"]);
});

test("dated classes, cancellations and rescheduled classes retain the original notice and the actual new date",()=>{
 const h=fixture(),schedules=[{...course,recurrence:"date",sessionDate:"2026-12-02"}],exceptions=[{scheduleId:"weekly",sessionDate:"2026-12-02",status:"rescheduled",newDate:"2026-12-05",newStartTime:"09:00",newEndTime:"10:00",reason:"老師行程調整"}];
 const rows=h.projectParentCalendarCourses({...span,schedules,exceptions});
 assert.deepEqual(plain(rows.map(row=>[row.eventDate,row.startTime,row.effectiveStatus])),[["2026-12-02","17:40","rescheduled"],["2026-12-05","09:00","active"]]);
 assert.match(rows[0].note,/改至 2026-12-05 09:00–10:00/);assert.match(rows[1].note,/原上課日：2026-12-02/);
 const text=formatLineActivityCalendar({...span,groups:["A"],events:rows,includesRegularCourses:true});assert.match(text,/已改期/);assert.match(text,/甲同學、乙同學/);
 const cancelled=h.projectParentCalendarCourses({...span,schedules,exceptions:[{...exceptions[0],status:"cancelled",reason:"校內活動"}]});
 assert.equal(cancelled.length,1);assert.equal(cancelled[0].effectiveStatus,"cancelled");assert.match(formatLineActivityCalendar({...span,events:cancelled,includesRegularCourses:true}),/停課/);
 const restored=h.projectParentCalendarCourses({...span,schedules,exceptions:[{...exceptions[0],status:"active",reason:"恢復上課"}]});
 assert.equal(restored.length,1);assert.equal(restored[0].effectiveStatus,"active");
});

test("a class moved into the query window is included even when its original day is before the window",()=>{
 const h=fixture();const rows=h.projectParentCalendarCourses({...span,schedules:[{...course,recurrence:"date",sessionDate:"2026-11-30"}],exceptions:[{scheduleId:"weekly",sessionDate:"2026-11-30",status:"rescheduled",newDate:"2026-12-05"}]});
 assert.equal(rows.length,1);assert.equal(rows[0].eventDate,"2026-12-05");assert.match(rows[0].note,/2026-11-30/);
 for(const input of [{fromDate:"2026-02-30"},{toDate:"2026-11-01"},{toDate:"2027-02-01"}])assert.throws(()=>h.projectParentCalendarCourses({...span,schedules:[course],...input}),/區間/);
});

test("the parent calendar shows the reserve group's cross-year holiday cancellation and reason only to that group",()=>{
 const h=fixture(),reserve={...course,scheduleId:"reserve",courseName:"儲備團分部課",groupName:"儲備",section:"",weekday:5};
 const args={...span,fromDate:"2026-12-28",toDate:"2027-01-09",schedules:[reserve],students:[students[2]],exceptions:[
   {scheduleId:"reserve",sessionDate:"2027-01-01",status:"cancelled",reason:"國定假日",standaloneCancellation:true}
 ]};
 const rows=h.projectParentCalendarCourses(args);
 assert.deepEqual(plain(rows.map(row=>[row.eventDate,row.effectiveStatus,row.note])),[["2027-01-01","cancelled","國定假日"]]);
 const message=buildActivityCalendarCards({...args,groups:["儲備"],events:rows,includesRegularCourses:true});
 assert.match(JSON.stringify(message.contents),/儲備團分部課/);assert.match(JSON.stringify(message.contents),/停課/);assert.match(JSON.stringify(message.contents),/國定假日/);
 assert.equal(h.projectParentCalendarCourses({...args,students:[students[0]]}).length,0);
 const extended=h.projectParentCalendarCourses({...args,schedules:[{...reserve,endDate:"2027-01-08"}]});
 assert.deepEqual(plain(extended.map(row=>[row.eventDate,row.effectiveStatus])),[["2027-01-01","cancelled"],["2027-01-08","active"]]);
});

test("distinct classes at the same time are retained and parent course cards show children, cancellation and the full list count",()=>{
 const h=fixture(),rows=h.projectParentCalendarCourses({...span,schedules:[course,{...course,scheduleId:"another"}],exceptions:[{scheduleId:"weekly",sessionDate:"2026-12-07",status:"cancelled",reason:"停課提醒"}]});
 assert.equal(uniqueActivityEvents(rows).length,8);
 const message=buildActivityCalendarCards({...span,groups:["A"],events:rows,includesRegularCourses:true});
 assert.match(JSON.stringify(message.contents),/甲同學、乙同學｜A團/);assert.match(JSON.stringify(message.contents),/停課/);assert.match(message.altText,/活動行事曆/);
 const many=buildActivityCalendarCards({...span,groups:["A"],includesRegularCourses:true,events:Array.from({length:15},(_,i)=>({...rows[0],title:"課程"+i,occurrenceId:"id"+i}))});
 assert.equal(many.contents.contents.length,12);assert.match(JSON.stringify(many.contents),/顯示 12 \/ 15/);
 const staff=buildActivityCalendarCards({...span,schoolWide:true,events:[]});assert.match(staff.altText,/近期行程/);assert.match(staff.fallbackText,/近期行程/);
});
