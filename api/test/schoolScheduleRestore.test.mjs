import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

function backend(){
  const rows={tenantSchedule:new Map(),tenantScheduleException:new Map(),tenantScheduleState:new Map()};
  const key=e=>e.partitionKey+"/"+e.rowKey;
  const course={partitionKey:"school-a",rowKey:"course-1",courseType:"section",courseName:"儲備分部課",groupName:"儲備",recurrence:"weekly",weekday:5,startDate:"2026-10-02",endDate:"2026-12-31",startTime:"17:10",endTime:"18:30",status:"active",etag:"c1"};
  const exception={partitionKey:"school-a",rowKey:"course-1|2026-10-30",scheduleId:"course-1",sessionDate:"2026-10-30",status:"cancelled",reason:"學校活動",updatedAt:"2026-10-24T01:00:00Z",etag:"v1"};
  rows.tenantSchedule.set(key(course),course);rows.tenantScheduleException.set(key(exception),exception);
  rows.tenantScheduleState.set("school-a/current",{partitionKey:"school-a",rowKey:"current",status:"active"});
  const audits=[],handlers={};let access={role:"admin",email:"admin@example.org"},schoolId="school-a",conflict=false;
  const context={app:{http:(name,config)=>handlers[name]=config.handler},getTenantContext:async()=>({access,schoolId}),json:(jsonBody,status=200)=>({jsonBody,status}),ensureTenantTables:async()=>{},tenantSchoolPartition:x=>x,Buffer,auditSaved:async(...args)=>audits.push(args),console,
    table:name=>({
      getEntity:async(pk,rk)=>{const e=rows[name].get(pk+"/"+rk);if(!e)throw {statusCode:404};return {...e}},
      listEntities:async function*({queryOptions}){const pk=queryOptions.filter.match(/PartitionKey eq '([^']+)'/)[1];const date=queryOptions.filter.match(/sessionDate eq '([^']+)'/)?.[1];for(const e of rows[name].values())if(e.partitionKey===pk&&(!date||e.sessionDate===date))yield e},
      createEntity:async e=>{if(rows[name].has(key(e)))throw {statusCode:409};rows[name].set(key(e),{...e,etag:"v1"})},
      updateEntity:async(e,mode,options)=>{const old=rows[name].get(key(e));if(conflict||options.etag!==old?.etag)throw {statusCode:412};rows[name].set(key(e),{...(mode==="Merge"?old:{}),...e,etag:"v2"})},
      upsertEntity:async e=>rows[name].set(key(e),e),
      submitTransaction:async actions=>{
        if(conflict)throw {statusCode:409};
        const draft=new Map(rows[name]);
        for(const [operation,e,mode,options] of actions){
          const rowId=key(e),prior=draft.get(rowId);
          if(operation==="create"&&prior)throw {statusCode:409};
          if(operation==="update"&&(!prior||prior.etag!==options?.etag))throw {statusCode:412};
          draft.set(rowId,{...(mode==="Merge"?prior:{}),...e,etag:"changed"});
        }
        rows[name]=draft;
      }
    })};
  const source=readFileSync(new URL("../src/functions/schoolSchedule.js",import.meta.url),"utf8").replace(/^import .*;\n/gm,"").replace(/^export \{.*\};?$/gm,"").replace(/^export /gm,"");
  runInNewContext(source,context);
  const request=body=>handlers.schoolSchedule({method:"PATCH",json:async()=>({action:"restore",scheduleId:"course-1",sessionDate:"2026-10-30",reason:"恢復原課程",expectedUpdatedAt:exception.updatedAt,...body})});
  return {rows,course,exception,audits,context,request,setAccess:a=>access=a,setSchool:s=>schoolId=s,setConflict:()=>conflict=true};
}

test("restoring one cancelled lesson re-enables attendance and keeps cancellation evidence",async()=>{
  const b=backend();
  assert.equal((await b.context.enforceScheduledCourse("school-a","2026-10-30","section","儲備")).allowed,false);
  const other={...b.exception,rowKey:"course-1|2026-11-06",sessionDate:"2026-11-06",reason:"另一堂停課"};b.rows.tenantScheduleException.set("school-a/"+other.rowKey,other);
  const result=await b.request();assert.equal(result.status,200);
  const saved=b.rows.tenantScheduleException.get("school-a/"+b.exception.rowKey);
  assert.equal(saved.status,"active");assert.equal(saved.reason,"恢復原課程");assert.equal(saved.cancelledReason,"學校活動");assert.equal(saved.cancelledAt,b.exception.updatedAt);assert.equal(saved.restoredBy,"admin@example.org");
  assert.equal((await b.context.enforceScheduledCourse("school-a","2026-10-30","section","儲備")).allowed,true);
  assert.equal((await b.context.enforceScheduledCourse("school-a","2026-11-06","section","儲備")).allowed,false);
  assert.equal(b.rows.tenantSchedule.size,1);assert.equal(b.audits.length,1);assert.equal(b.audits[0][3].before.status,"cancelled");assert.equal(b.audits[0][3].after.status,"active");
  assert.equal((await b.request()).status,409);assert.equal(b.audits.length,1);
});

test("restore requires school admin, the same tenant, and a real scheduled day",async()=>{
  const b=backend();b.setAccess({role:"teacher"});assert.equal((await b.request()).status,403);
  b.setAccess({role:"admin"});b.setSchool("school-b");assert.equal((await b.request()).status,404);
  b.setSchool("school-a");assert.equal((await b.request({sessionDate:"2026-10-31"})).status,400);
  assert.equal(b.audits.length,0);
});

test("restore rejects stale, non-cancelled, inactive, or unexplained changes",async()=>{
  for(const scenario of ["stale","missing","rescheduled","inactive","blank","etag"]){
    const b=backend();let body={};
    if(scenario==="stale")body.expectedUpdatedAt="old version";
    if(scenario==="missing")b.rows.tenantScheduleException.clear();
    if(scenario==="rescheduled")b.exception.status="rescheduled";
    if(scenario==="inactive")b.course.status="inactive";
    if(scenario==="blank")body.reason=" ";
    if(scenario==="etag")b.setConflict();
    assert.equal((await b.request(body)).status,scenario==="blank"?400:409,scenario);
    assert.equal(b.audits.length,0,scenario);
  }
});

test("legacy active exception requests cannot bypass restore checks",async()=>{
  const b=backend();b.rows.tenantScheduleException.clear();
  assert.equal((await b.request({action:"exception",status:"active"})).status,409);
});

const newYearCancellation={action:"exception",status:"cancelled",sessionDate:"2027-01-01",reason:"國定假日",standaloneCancellation:true};

test("New Year's Day can be shown as a cancelled reserve class without scheduling any other January class",async()=>{
  const b=backend();
  assert.equal((await b.request({...newYearCancellation,standaloneCancellation:false})).status,400);
  assert.equal((await b.request(newYearCancellation)).status,200);
  const getCourses=(date,groupName)=>b.context.resolveSchoolCourses("school-a",date,{groupName});
  const [holiday]=await getCourses("2027-01-01","儲備");
  assert.equal(holiday.effectiveStatus,"cancelled");
  assert.equal(holiday.exception.reason,"國定假日");
  assert.equal((await getCourses("2027-01-01","A")).length,0);
  assert.equal((await getCourses("2027-01-08","儲備")).length,0);
  assert.equal((await getCourses("2026-12-18","儲備"))[0].effectiveStatus,"active");
  assert.equal(b.rows.tenantSchedule.get("school-a/course-1").endDate,"2026-12-31");
  assert.equal((await b.context.enforceScheduledCourse("school-a","2027-01-01","section","儲備")).reason,"本課程已停課：國定假日");
  assert.equal((await b.request(newYearCancellation)).status,200);
  assert.equal(b.audits.length,1,"retrying the same cancellation does not write another record");

  const restored=await b.request({sessionDate:"2027-01-01",reason:"撤銷單日停課註記",expectedUpdatedAt:holiday.exception.updatedAt});
  assert.equal(restored.status,200);
  assert.equal(restored.jsonBody.item.cancelledReason,"國定假日");
  assert.equal((await getCourses("2027-01-01","儲備")).length,0,"removing the notice does not open a new class");
});

test("cross-term cancellation still requires a matching weekday, a reason, and the same school's administrator",async()=>{
  const b=backend();
  for(const fields of [{sessionDate:"2027-01-02"},{sessionDate:"2026-09-25"},{sessionDate:"2027-02-30"},{reason:" "},{status:"rescheduled"}]){
    assert.equal((await b.request({...newYearCancellation,...fields})).status,400);
  }
  b.setAccess({role:"teacher"});assert.equal((await b.request(newYearCancellation)).status,403);
  b.setAccess({role:"admin"});b.setSchool("school-b");assert.equal((await b.request(newYearCancellation)).status,404);
  assert.equal(b.audits.length,0);
});

test("the weekly end date can be changed into January while keeping the course ID and its existing cancellations",async()=>{
  const b=backend(),update={action:"setEndDate",scheduleId:"course-1",expectedEndDate:"2026-12-31",endDate:"2027-01-15"};
  assert.equal((await b.request(newYearCancellation)).status,200);
  const before=b.rows.tenantScheduleException.size;
  const result=await b.request(update);
  assert.equal(result.status,200);
  assert.equal(result.jsonBody.item.scheduleId,"course-1");
  assert.equal(result.jsonBody.item.endDate,"2027-01-15");
  assert.equal(b.rows.tenantScheduleState.get("school-a/current").status,"active");
  assert.equal(b.rows.tenantScheduleException.size,before);
  const getCourses=date=>b.context.resolveSchoolCourses("school-a",date,{groupName:"儲備"});
  assert.equal((await getCourses("2026-10-30"))[0].effectiveStatus,"cancelled");
  assert.equal((await getCourses("2027-01-01"))[0].exception.reason,"國定假日");
  assert.equal((await getCourses("2027-01-08"))[0].effectiveStatus,"active");
  assert.equal((await getCourses("2027-01-22")).length,0);
  assert.equal((await b.request({...update,endDate:"2027-01-22"})).status,409);
  assert.equal((await b.request({...update,endDate:"2027-02-30"})).status,400);
  b.setConflict();
  assert.equal((await b.request({...update,expectedEndDate:"2027-01-15",endDate:"2027-01-22"})).status,409);
});

test("UI presents a review form and submits only the selected lesson after confirmation",async()=>{
  const sent=[],app={innerHTML:""},course={scheduleId:"one",courseName:"儲備課",groupName:"儲備",status:"active",startTime:"17:10",endTime:"18:30"};
  const state={me:{role:"admin"},page:"schoolSchedule",schoolSchedule:{items:[course],exceptions:[{scheduleId:"one",sessionDate:"2026-10-30",status:"cancelled",updatedAt:"v1"}],scheduleState:{status:"active"}}};
  const context={state,window:null,adminPage:()=>"",render:()=>{},shell:x=>x,esc:x=>String(x??""),$:id=>({value:id==="scheduleChangeReason"?"校方確認復課":"2026-10-30"}),document:{getElementById:id=>id==="app"?app:{scrollIntoView:()=>{}}},requestAnimationFrame:fn=>fn(),toast:()=>{},api:async(url,options)=>{if(options)sent.push(JSON.parse(options.body));return url==="/api/school-schedule"?state.schoolSchedule:{}}};context.window=context;
  runInNewContext(readFileSync(new URL("../../app/schedule-admin.js",import.meta.url),"utf8"),context);
  context.restoreSchedulePrompt("one","2026-10-30");assert.equal(sent.length,0);assert.equal(state.scheduleAdminTask,"exceptions");assert.match(app.innerHTML,/確認恢復這堂課/);assert.match(app.innerHTML,/取消停課並復課/);
  await context.submitScheduleChange();assert.equal(sent.length,1);assert.equal(sent[0].action,"restore");assert.equal(sent[0].sessionDate,"2026-10-30");assert.equal(sent[0].expectedUpdatedAt,"v1");assert.equal(sent[0].reason,"校方確認復課");
});

test("the fixed-schedule editor and cancellation form submit their distinct cross-year changes",async()=>{
  const sent=[],app={innerHTML:""},course={scheduleId:"reserve",courseName:"儲備團分部課",groupName:"儲備",recurrence:"weekly",weekday:5,startDate:"2026-10-02",endDate:"2026-12-31",status:"active",startTime:"17:10",endTime:"18:30"};
  const state={me:{role:"admin",schoolId:"school-a"},page:"schoolSchedule",schoolSchedule:{items:[course],exceptions:[],scheduleState:{status:"active"}}};
  const fields={scheduleChangeDate:{value:"2027-01-15"},scheduleChangeReason:{value:"國定假日"},scheduleChangeDateHint:{hidden:true}};
  const context={state,window:null,adminPage:()=>"",render:()=>{},shell:x=>x,esc:x=>String(x??""),$:id=>fields[id],document:{getElementById:id=>id==="app"?app:{scrollIntoView:()=>{}}},requestAnimationFrame:fn=>fn(),toast:()=>{},api:async(url,options)=>{if(options)sent.push(JSON.parse(options.body));return state.schoolSchedule}};context.window=context;
  runInNewContext(readFileSync(new URL("../../app/schedule-admin.js",import.meta.url),"utf8"),context);
  context.editScheduleEndDate("reserve");
  assert.match(app.innerHTML,/調整課表結束日/);
  await context.submitScheduleChange();
  assert.deepEqual(sent[0],{action:"setEndDate",scheduleId:"reserve",endDate:"2027-01-15",expectedEndDate:"2026-12-31"});
  fields.scheduleChangeDate.value="2027-01-01";
  context.cancelSchedulePrompt("reserve");
  context.updateScheduleChangeDateHint();
  assert.equal(fields.scheduleChangeDateHint.hidden,false);
  await context.submitScheduleChange();
  assert.deepEqual(sent[1],{action:"exception",scheduleId:"reserve",sessionDate:"2027-01-01",status:"cancelled",reason:"國定假日",standaloneCancellation:true});
  state.schoolSchedule.items.push({scheduleId:"ensemble",courseName:"合奏課",groupName:"A,B",
    recurrence:"date",sessionDate:"2031-12-30",status:"active",startTime:"12:30",endTime:"13:20"});
  fields.scheduleChangeDates={value:"2032-01-06\n2032-01-13\n2032-01-20"};
  context.addSchoolSessionDates("ensemble");
  assert.match(app.innerHTML,/確認增列課程/);
  assert.equal(sent.length,2);
  await context.submitScheduleChange();
  assert.deepEqual(sent[2],{action:"addSessionDates",scheduleId:"ensemble",sessionDates:["2032-01-06","2032-01-13","2032-01-20"]});
});

test("dated lessons can be extended across a year without replacing the live schedule or its cancellations",async()=>{
  const b=backend();
  const template={partitionKey:"school-a",rowKey:"ensemble",courseType:"ensemble",courseName:"合奏課",
    groupName:"A,B",recurrence:"date",sessionDate:"2031-12-30",startTime:"12:30",endTime:"13:20",
    location:"團練教室區",note:"每週二",status:"active"};
  b.rows.tenantSchedule.set("school-a/ensemble",template);
  await b.request(newYearCancellation);
  const previousExceptions=new Map(b.rows.tenantScheduleException);
  const previousState=new Map(b.rows.tenantScheduleState);
  const dates=["2032-01-06","2032-01-13","2032-01-20"];
  const add={action:"addSessionDates",scheduleId:"ensemble",sessionDates:dates};

  b.setAccess({role:"teacher"});
  assert.equal((await b.request(add)).status,403);
  b.setAccess({role:"admin"});
  b.setSchool("school-b");
  assert.equal((await b.request(add)).status,404);
  b.setSchool("school-a");
  assert.equal((await b.request({...add,sessionDates:[dates[0],"2032-02-30"]})).status,400);
  assert.equal(b.rows.tenantSchedule.size,2);

  const result=await b.request(add);
  assert.equal(result.status,200);
  assert.equal(result.jsonBody.count,3);
  assert.equal(b.rows.tenantSchedule.get("school-a/ensemble"),template);
  assert.deepEqual(b.rows.tenantScheduleException,previousExceptions);
  assert.deepEqual(b.rows.tenantScheduleState,previousState);
  for(const date of dates){
    for(const groupName of ["A","B"]){
      const [lesson]=await b.context.resolveSchoolCourses("school-a",date,{groupName});
      assert.equal(lesson.location,template.location);
      assert.equal(lesson.startTime,template.startTime);
      assert.equal(lesson.endTime,template.endTime);
      assert.equal((await b.context.enforceScheduledCourse("school-a",date,"ensemble",groupName)).allowed,true);
    }
    assert.equal((await b.context.resolveSchoolCourses("school-a",date,{groupName:"儲備"})).length,0);
  }
  assert.equal((await b.context.resolveSchoolCourses("school-a","2032-01-21",{groupName:"A"})).length,0);
  assert.equal((await b.request(add)).jsonBody.count,0);
  assert.equal(b.audits.length,2,"a duplicate submission does not record another change");
  b.setConflict();
  assert.equal((await b.request({...add,sessionDates:["2032-01-27","2032-02-03"]})).status,409);
  assert.equal(b.rows.tenantSchedule.size,5,"a rejected batch leaves all lessons untouched");
});

function conversionFixture(b){
  const sourceDays=[["A",1],["B",2],["A",3],["B",4]];
  const scheduleIds=sourceDays.map(([group,weekday])=>{
    const id=group+weekday;
    b.rows.tenantSchedule.set("school-a/"+id,{...b.course,rowKey:id,courseName:group+"團分部課",groupName:group,weekday,
      startDate:"2031-09-01",endDate:"2032-01-20",startTime:"17:40",endTime:"18:30"});
    return id;
  });
  const templateId="existing-noon";
  b.rows.tenantSchedule.set("school-a/"+templateId,{...b.course,rowKey:templateId,recurrence:"date",courseType:"ensemble",
    courseName:"A、B團合奏課",groupName:"A,B",sessionDate:"2031-12-23",startDate:"",endDate:"",startTime:"12:30",endTime:"13:20",
    location:"團練教室"});
  return {action:"convertSectionsToEnsemble",templateId,scheduleIds,fromDate:"2031-12-22",throughDate:"2032-01-20"};
}
test("switching four weekly sectional slots preserves historical classes, noon rehearsals, and the active semester",async()=>{
  const b=backend(),change=conversionFixture(b);
  const stateBefore=new Map(b.rows.tenantScheduleState),exceptionsBefore=new Map(b.rows.tenantScheduleException);
  b.setAccess({role:"teacher"});assert.equal((await b.request(change)).status,403);
  b.setAccess({role:"admin",email:"admin@example.org"});
  assert.equal((await b.request({...change,throughDate:"2032-01-21"})).status,409);
  const response=await b.request(change);
  assert.equal(response.status,200);assert.equal(response.jsonBody.count,4);
  const getCourses=(date,group)=>b.context.resolveSchoolCourses("school-a",date,{groupName:group});
  const classes=async(date,group)=>(await getCourses(date,group)).map(row=>[row.courseType,row.startTime]).sort();
  assert.equal(JSON.stringify(await classes("2031-12-15","A")),JSON.stringify([["section","17:40"]]));
  assert.equal(JSON.stringify(await classes("2031-12-23","B")),JSON.stringify([["ensemble","12:30"],["ensemble","17:40"]]));
  assert.equal(JSON.stringify(await classes("2032-01-20","A")),JSON.stringify([["ensemble","17:40"]]));
  assert.equal((await classes("2032-01-21","B")).length,0);
  assert.equal((await classes("2031-12-23","儲備")).length,0);
  assert.deepEqual(b.rows.tenantScheduleState,stateBefore);
  assert.deepEqual(b.rows.tenantScheduleException,exceptionsBefore);
  assert.equal((await b.request(change)).status,200);
  assert.equal(b.audits.length,1,"retrying a committed conversion does not duplicate rules");
});

test("a concurrent schedule update or existing cancellation prevents a partial conversion",async()=>{
  const changing=backend(),change=conversionFixture(changing);
  const original=new Map(changing.rows.tenantSchedule);
  changing.setConflict();
  assert.equal((await changing.request(change)).status,409);
  assert.deepEqual(changing.rows.tenantSchedule,original);
  const cancelled=backend(),input=conversionFixture(cancelled);
  cancelled.rows.tenantScheduleException.set("school-a/A1|2031-12-22",{...cancelled.exception,
    scheduleId:"A1",rowKey:"A1|2031-12-22",sessionDate:"2031-12-22"});
  assert.equal((await cancelled.request(input)).status,409);
  assert.equal(cancelled.rows.tenantSchedule.get("school-a/A1").endDate,"2032-01-20");
});
