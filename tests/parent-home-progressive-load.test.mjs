import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";

const read=name=>readFileSync(new URL("../app/"+name,import.meta.url),"utf8");
const app=read("app-v3.js"),privateSource=read("private-lesson-confirmation.js"),calendar=read("special-calendar.js");
const fragment=(source,start,end)=>{const a=source.indexOf(start),b=source.indexOf(end,a);assert.ok(a>=0&&b>a);return source.slice(a,b)};
const settle=()=>new Promise(setImmediate);

function refreshHarness(focusedHome=true){
 const requests=[],renders=[];
 const state={token:"session-a",me:{role:"parent",email:"parent@example.test",schoolId:"school-a"},student:{studentId:"child-a",groupName:"A"},page:"home",privateLessons:[],specialEvents:[]};
 const context={state,window:{parentHomeFocusReady:focusedHome},console:{warn(){}},Date,
  apiReadScope:()=>JSON.stringify([state.token,state.me?.email,state.me?.schoolId,state.me?.role]),
  api:url=>new Promise((resolve,reject)=>requests.push({url,reply:resolve,reject})),
  render:()=>renders.push({summary:state.summary,privateCount:state.privateLessons.length}),
  today:()=>"2026-12-14",addDays:()=>"2027-01-28",localDate:()=>"2026-12-14",localTime:()=>"01:20"};
 vm.createContext(context);
 vm.runInContext(fragment(app,"async function refreshStudent(){","async function renderLineLogin("),context);
 vm.runInContext("(()=>{"+fragment(privateSource,"  async function loadPrivateLessons(){","  function lessonSignature()")+fragment(privateSource,"  const baseRefreshStudent=refreshStudent;","  const baseGo=go;")+"})();",context);
 vm.runInContext("(()=>{"+fragment(calendar,"  async function loadParentEvents(){","  function parentCalendarCard()")+"})();",context);
 return {context,state,requests,renders};
}

test("summary, practice and private lessons start together, without a duplicate focused-home calendar request",async()=>{
 const h=refreshHarness(),refresh=h.context.refreshStudent();let finished=false;refresh.then(()=>{finished=true});
 assert.equal(h.requests.length,3);
 assert.ok(h.requests.some(r=>r.url.startsWith("/api/summary?")));
 assert.ok(h.requests.some(r=>r.url.startsWith("/api/practice?")));
 assert.ok(h.requests.some(r=>r.url.startsWith("/api/private-lesson?")));
 h.requests.find(r=>r.url.startsWith("/api/summary?")).reply({practiceMinutes:25});
 h.requests.find(r=>r.url.startsWith("/api/practice?")).reply({items:[{minutes:25}]});
 await settle();
 assert.equal(h.state.summary.practiceMinutes,25);
 assert.equal(h.renders.length,1,"the homepage must update before a slow private-lesson response");
 assert.equal(h.renders[0].privateCount,0);assert.equal(finished,false);
 h.requests.find(r=>r.url.startsWith("/api/private-lesson?")).reply({items:[{studentId:"child-a",lessonId:"lesson-a"}],today:"2026-12-14",nowTime:"01:20"});
 await refresh;assert.equal(h.state.privateLessons.length,1);assert.equal(h.requests.length,3);
});

test("the legacy calendar fallback also loads in parallel",async()=>{
 const h=refreshHarness(false),refresh=h.context.refreshStudent();
 assert.equal(h.requests.length,4);
 assert.ok(h.requests.some(r=>r.url.startsWith("/api/calendar-events?")));
 h.requests.forEach(r=>r.reply(r.url.startsWith("/api/summary?")?{practiceMinutes:10}:{items:[]}));
 await refresh;assert.equal(h.state.summary.practiceMinutes,10);
});

test("late private and calendar replies cannot overwrite another child's or school's data",async()=>{
 for(const change of ["child","school","identity"]){
  const h=refreshHarness(false),refresh=h.context.refreshStudent();
  if(change==="child")h.state.student={studentId:"child-b",groupName:"B"};
  if(change==="school")h.state.me.schoolId="school-b";
  if(change==="identity")h.state.me.email="other@example.test";
  h.state.summary={current:true};h.state.privateLessons=[{current:true}];h.state.specialEvents=[{current:true}];
  h.requests.forEach(r=>r.reply(r.url.startsWith("/api/summary?")?{old:true}:{items:[{old:true}]}));
  await refresh;
  assert.equal(h.state.summary.current,true,change);assert.equal(h.state.privateLessons[0].current,true,change);assert.equal(h.state.specialEvents[0].current,true,change);assert.equal(h.renders.length,0,change);
 }
});

test("a failed old private read cannot clear the next account's lessons",async()=>{
 const h=refreshHarness(),refresh=h.context.refreshStudent();
 h.state.me.email="other@example.test";h.state.privateLessons=[{current:true}];
 h.requests.forEach(r=>r.url.startsWith("/api/private-lesson?")?r.reject(Error("old request failed")):r.reply({items:[]}));
 await refresh;assert.equal(h.state.privateLessons[0].current,true);
});

function homeHarness(){
 const state={me:{role:"parent",email:"parent@example.test",schoolId:"school-a"},student:{studentId:"child-a",name:"本次學生",groupName:"A",instrument:"中提琴",grade:"四年級"},students:[],summary:null,practice:[],page:"home"};
 state.students=[state.student];
 const context={state,window:{},home:()=>"legacy home",nav:()=>"",navBtn:()=>"",render:()=>{},refreshStudent:async()=>{},go:()=>{},toast:()=>{},api:async()=>({}),
  esc:x=>String(x??""),Date,console,sessionStorage:{getItem:()=>""},document:{addEventListener(){},getElementById:()=>null},setTimeout:()=>0,clearTimeout(){}};
 context.window=context;context.addEventListener=()=>{};
 vm.runInNewContext(read("parent-home-summary.js"),context);
 return {context,state};
}

test("pending statistics keep parent actions available without displaying invented zeroes or no-course claims",()=>{
 const h=homeHarness(),html=h.context.home();
 for(const id of ["parentTodayCourses","parentPracticeAction","parentUniformEventsEntry","parentUpcomingActivities"])assert.ok(html.includes(id),id);
 assert.match(html,/本次學生|記錄練習/);assert.match(html,/正在讀取課程與學習紀錄/);
 assert.doesNotMatch(html,/今天沒有安排的課程|>0 天<|>0 分鐘<|尚無紀錄/);
});

test("failed statistics show a local retry while the other homepage features remain available",async()=>{
 const h=homeHarness();h.state.summaryLoadError="資料暫時無法讀取";
 const html=h.context.home();assert.match(html,/重新讀取課程與學習紀錄/);assert.match(html,/parentPracticeAction/);
 h.context.refreshStudent=async()=>{h.state.summary={practiceMinutes:25};h.state.practice=[{minutes:25,practiceDate:"2026-12-14"}]};
 await h.context.retryParentHomeSummary();
 assert.equal(h.state.summaryLoadError,"");assert.match(h.context.home(),/25 分鐘/);
});

test("a slow or failed private-lesson read is not reported as a day with no courses",()=>{
 const h=homeHarness();h.state.summary={today:"2026-12-14",todayCourses:[]};
 h.state.privateLessonsLoading=true;
 assert.match(h.context.home(),/正在讀取個課資訊/);assert.doesNotMatch(h.context.home(),/今天沒有安排的課程/);
 h.state.privateLessonsLoading=false;h.state.privateLessonsLoadError="個課資訊暫時無法讀取";
 assert.match(h.context.home(),/個課資訊暫時無法讀取/);assert.doesNotMatch(h.context.home(),/今天沒有安排的課程/);
 h.state.privateLessonsLoadError="";assert.match(h.context.home(),/今天沒有安排的課程/);
});
