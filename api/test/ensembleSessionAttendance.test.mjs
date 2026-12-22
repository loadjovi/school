import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const source=name=>readFileSync(new URL("../src/functions/"+name+".js",import.meta.url),"utf8")
  .replace(/^import .*;\n/gm,"").replace(/^export \{.*\};?$/gm,"").replace(/^export /gm,"");
const date="2032-01-06";
const slot=(scheduleId,startTime,endTime)=>({scheduleId,courseType:"ensemble",courseName:"A、B團合奏課",
  groupName:"A,B",startTime,endTime,effectiveStatus:"active"});
const midday=slot("midday","12:30","13:20"),evening=slot("evening","17:40","18:30");

function harness(courses=[midday,evening]){
  const handlers={},rows=new Map(),notices=[];
  const key=row=>row.partitionKey+"/"+row.rowKey;
  const partition=(school,id)=>school+"|student|"+id;
  const legacy={partitionKey:partition("school-a","student1"),rowKey:"existing",schoolId:"school-a",
    eventDate:date,studentId:"student1",groupName:"A",section:"小提一部",status:"present",classType:"ensemble",
    createdAt:"2032-01-06T05:00:00Z",etag:"legacy"};
  rows.set(key(legacy),legacy);
  const scope={createHash,app:{http:(name,options)=>handlers[name]=options.handler},
    getTenantContext:async request=>({access:request.access,schoolId:"school-a"}),
    ensureEnsembleAccess:(access,{groupName})=>access.ensembleGroups.includes(groupName),
    ensureTemporaryCourseAccess:()=>true,json:(body,status=200)=>({body,status}),ensureTenantTables:async()=>{},
    enforceScheduledCourse:async()=>({enforced:true,allowed:true,courses}),
    tenantStudentPartition:partition,activityStudentId:row=>row.studentId,
    getStudentMaster:async id=>({rowKey:id,groupName:"A",section:"小提一部",studentName:"學生"}),
    listActivityRange:async(_key,school,_start,_end,day)=>[...rows.values()].filter(row=>row.eventDate===day&&row.schoolId===school),
    table:()=>({async submitTransaction(actions){
      const staged=new Map(rows);
      for(const [operation,entity,_mode,options] of actions){
        const id=key(entity),before=staged.get(id);
        if(operation==="create"&&before)throw {statusCode:409};
        if(operation==="update"&&(!before||before.etag!==options?.etag))throw {statusCode:412};
        if(operation==="delete")staged.delete(id);
        else staged.set(id,{...entity,etag:"updated"});
      }
      rows.clear();
      for(const [id,row] of staged)rows.set(id,row);
    }}),
    dispatchLineAbsenceNotifications:async({items})=>notices.push(...items),
    dispatchSchoolAbsenceEmails:async()=>{},console};
  const rules=source("schoolSchedule");
  const helpers=runInNewContext(rules.slice(rules.indexOf("const normGroup="),rules.indexOf("const validDate="))+
    rules.slice(rules.indexOf("const targetsGroup="),rules.indexOf("async function enforceScheduledCourse"))+
    "\n;({ensembleSessionsForGroup,ensembleRecordMatchesCourse})");
  runInNewContext(source("ensembleAttendance"),{...scope,...helpers});
  const access={role:"teacher",email:"teacher@example.test",capabilities:{ensemble:true},ensembleGroups:["A","B"]};
  const params=sessionId=>({sessionDate:date,groupName:"A",...(sessionId?{sessionId}:{})});
  return {rows,notices,
    get:(sessionId,groupName="A")=>handlers.ensembleAttendance({method:"GET",access,query:new URLSearchParams({...params(sessionId),groupName})}),
    save:(sessionId,status)=>handlers.ensembleAttendance({method:"POST",access,json:async()=>({...params(sessionId),items:[{studentId:"student1",status,minutes:status==="absent"?0:50}]})})};
}

test("same-day ensemble sessions require a slot and preserve legacy midday attendance while saving evening attendance",async()=>{
  const h=harness();
  const pick=await h.get("");
  assert.equal(pick.body.requiresSessionSelection,true);
  assert.deepEqual(Array.from(pick.body.sessions,x=>x.startTime),["12:30","17:40"]);
  assert.equal((await h.save("","present")).status,409);
  assert.equal((await h.get("missing")).status,409);
  assert.equal((await h.get("midday")).body.items[0].status,"present");
  assert.equal((await h.get("evening")).body.items.length,0);
  assert.equal((await h.save("evening","absent")).status,200);
  assert.equal((await h.get("midday")).body.items[0].status,"present");
  assert.equal((await h.get("evening")).body.items[0].status,"absent");
  assert.equal((await h.get("evening","B")).body.items.length,0);
  assert.equal((await h.save("evening","absent")).status,200);
  assert.equal(h.notices.length,1);
  assert.equal(h.notices[0].startTime,"17:40");
  assert.equal((await h.save("midday","late")).status,200);
  assert.equal((await h.get("midday")).body.items[0].status,"late");
  assert.equal((await h.get("evening")).body.items[0].status,"absent");
  assert.equal(h.rows.size,2);
});

test("single-session callers still load and save by day and group",async()=>{
  const h=harness([midday]);
  assert.equal((await h.get("")).body.items[0].status,"present");
  assert.equal((await h.save("","leave")).status,200);
  assert.equal((await h.get("")).body.items[0].status,"leave");
  assert.equal(h.rows.size,1);
});
