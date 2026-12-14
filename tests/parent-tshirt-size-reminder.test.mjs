import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {readFileSync} from "node:fs";

const source=readFileSync(new URL("../app/parent-home-summary.js",import.meta.url),"utf8");
const admin=readFileSync(new URL("../app/tshirt-admin-shortcuts.js",import.meta.url),"utf8");
const guard=readFileSync(new URL("../app/webview-guard.js",import.meta.url),"utf8");
const index=readFileSync(new URL("../app/index.html",import.meta.url),"utf8");

function harness(){
 const listeners=new Map(),storage=new Map([["school_context_id","sacred-heart"],["role_context","parent"]]),timers=new Map(),renders=[],logins=[];let timerId=0;
 const context={state:{me:{role:"parent",email:"parent@example.com",schoolId:"sacred-heart"},student:{studentId:"1",name:"甲同學"},students:[{studentId:"1",name:"甲同學"}],practice:[],page:"home"},home:()=>"",nav:()=>"",refreshStudent:async()=>{},sessionStorage:{getItem:key=>storage.get(key)||""},fetch:async()=>({ok:true,json:async()=>({items:[]})}),addEventListener:(name,fn)=>listeners.set(name,fn),document:{getElementById:()=>null},location:{origin:"https://example.invalid"},setTimeout:()=>{},render:()=>{},go:()=>{},api:async()=>({}),navBtn:()=>"",esc:value=>String(value??"").replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[char]),Date,console};
 Object.assign(context,{AbortController,clearTimeout:id=>timers.delete(id),setTimeout:(fn,delay)=>{const id=++timerId;timers.set(id,{fn,delay});return id},api:async()=>({items:[]}),render:()=>renders.push(context.parentTshirtSizeReminderHtml?.()),renderLogin:message=>logins.push(message),console:{warn(){}}});
 Object.assign(context.document,{createElement:()=>({open:false,setAttribute(){},querySelector:()=>({innerHTML:""}),showModal(){this.open=true},close(){this.open=false}}),body:{append(){}}});
 context.window=context;vm.runInNewContext(source,context);return Object.assign(context,{testTimers:timers,testRenders:renders,testLogins:logins,testEvents:listeners});
}

test("missing team T size stays visible until every linked child has a size",()=>{
 const ctx=harness();
 assert.equal(ctx.parentTshirtSizeReminderHtml(),"");
 ctx.state.parentTshirtSizes=[{studentId:"1",studentName:"甲同學",size:null}];
 const pending=ctx.parentTshirtSizeReminderHtml();
 assert.match(pending,/請填寫團 T 尺寸/);
 assert.match(pending,/甲同學尚未登錄尺寸/);
 assert.match(pending,/填完後此提醒會自動消失/);
 assert.doesNotMatch(pending,/關閉|稍後提醒|已讀/);
 ctx.state.parentTshirtSizes=[{studentId:"1",studentName:"甲同學",size:"M"}];
 assert.equal(ctx.parentTshirtSizeReminderHtml(),"");
});

test("size reminder is independent from one-time activity seen state and handles read failures",()=>{
 const start=source.indexOf("function tshirtSizeShortcut"),end=source.indexOf("async function loadParentActivityAlerts",start),block=source.slice(start,end);
 assert.doesNotMatch(block,/parentActivityNotice|localStorage|mark\(/);
 const ctx=harness();ctx.state.parentTshirtSizesError="團 T 尺寸狀態暫時無法確認";
 assert.match(ctx.parentTshirtSizeReminderHtml(),/請重新讀取，確認是否需要填寫/);
 assert.match(ctx.parentTshirtSizeReminderHtml(),/重新讀取尺寸狀態/);
 assert.match(source,/parent-tshirt-size-saved[\s\S]*loadParentTshirtSizes\(\{force:true\}\)/);
});

test("retry immediately shows progress, uses the shared signed-in API, and clears a saved child's reminder",async()=>{
 const ctx=harness(),calls=[];let release;
 ctx.state.parentTshirtSizesError="團 T 尺寸狀態暫時無法確認";
 ctx.fetch=()=>{throw Error("Independent authentication must not be used")};
 ctx.api=(path,options)=>{calls.push({path,options});return new Promise(resolve=>release=resolve)};
 const read=ctx.retryParentTshirtSizes();
 assert.equal(ctx.state.parentTshirtSizesLoading,true);assert.match(ctx.testRenders.at(-1),/正在讀取團 T 尺寸狀態/);assert.doesNotMatch(ctx.parentTshirtSizeReminderHtml(),/重新讀取尺寸狀態/);
 assert.equal(calls[0].path,"/api/uniform-events/tshirt-historical-size");assert.equal(calls[0].options.credentials,"same-origin");assert.equal(calls[0].options.cache,"no-store");assert.equal(calls[0].options.signal.aborted,false);
 release({items:[{studentId:"1",studentName:"甲同學",size:"M"}]});await read;
 assert.equal(ctx.state.parentTshirtSizesLoading,false);assert.equal(ctx.parentTshirtSizeReminderHtml(),"");assert.equal(ctx.testTimers.size,0);
});

test("a hanging request times out with a working retry and cannot reintroduce stale missing-size data",async()=>{
 const ctx=harness();let late,signal;
 ctx.api=(_,options)=>{signal=options.signal;return new Promise(resolve=>late=resolve)};
 const read=ctx.retryParentTshirtSizes();const timeout=[...ctx.testTimers.values()].find(timer=>timer.delay===15000);assert.ok(timeout);timeout.fn();await read;
 assert.equal(signal.aborted,true);assert.equal(ctx.state.parentTshirtSizesLoading,false);assert.match(ctx.parentTshirtSizeReminderHtml(),/讀取逾時/);assert.match(ctx.parentTshirtSizeReminderHtml(),/重新讀取尺寸狀態/);
 ctx.api=async()=>({items:[{studentId:"1",studentName:"甲同學",size:"M"}]});await ctx.retryParentTshirtSizes();
 late({items:[{studentId:"1",studentName:"甲同學",size:null}]});await new Promise(setImmediate);
 assert.equal(ctx.parentTshirtSizeReminderHtml(),"");
});

test("a confirmed size save supersedes an older pending read before refreshing the reminder",async()=>{
 const ctx=harness(),calls=[],frame={};let old,current;
 ctx.document.getElementById=id=>id==="parentUniformFrame"?{contentWindow:frame}:null;
 ctx.api=(_,options)=>{calls.push(options);return new Promise(resolve=>calls.length===1?old=resolve:current=resolve)};
 const read=ctx.retryParentTshirtSizes();ctx.testEvents.get("message")({origin:ctx.location.origin,source:frame,data:{type:"parent-tshirt-size-saved"}});
 assert.equal(calls.length,2);assert.equal(calls[0].signal.aborted,true);
 current({items:[{studentId:"1",studentName:"甲同學",size:"M"}]});await new Promise(setImmediate);
 old({items:[{studentId:"1",studentName:"甲同學",size:null}]});await read;
 assert.equal(ctx.state.parentTshirtSizes[0].size,"M");assert.equal(ctx.parentTshirtSizeReminderHtml(),"");
});

test("a renewed login starts a fresh size read and ignores the old login's response",async()=>{
 const ctx=harness();let old;ctx.state.token="old-token";ctx.api=()=>new Promise(resolve=>old=resolve);
 const read=ctx.retryParentTshirtSizes();ctx.state.token="fresh-token";ctx.home();
 ctx.api=async()=>({items:[{studentId:"1",studentName:"甲同學",size:"L"}]});await ctx.retryParentTshirtSizes();
 old({items:[{studentId:"1",studentName:"甲同學",size:null}]});await read;
 assert.equal(ctx.state.parentTshirtSizes[0].size,"L");assert.equal(ctx.state.parentTshirtSizesLoading,false);
});

test("failed reads remain retryable and malformed success responses never hide an unknown size state",async()=>{
 const ctx=harness();
 for(const api of [async()=>{throw Error("offline")},async()=>({})]){
  ctx.api=api;await ctx.retryParentTshirtSizes();assert.equal(ctx.state.parentTshirtSizes,null);assert.equal(ctx.state.parentTshirtSizesLoading,false);assert.match(ctx.parentTshirtSizeReminderHtml(),/重新讀取尺寸狀態/);
 }
 ctx.api=async()=>({items:[{studentId:"1",studentName:"甲同學",size:"M"},{studentId:"2",studentName:"乙同學",size:null}]});await ctx.retryParentTshirtSizes();
 assert.match(ctx.parentTshirtSizeReminderHtml(),/乙同學尚未登錄尺寸/);assert.doesNotMatch(ctx.parentTshirtSizeReminderHtml(),/甲同學尚未登錄尺寸/);
});

test("an expired size-read login opens the normal sign-in screen instead of leaving an inert retry",async()=>{
 const ctx=harness();ctx.state.token="expired-token";
 ctx.api=async()=>{ctx.state.token="";ctx.state.me=null;throw Error("登入已失效，請重新登入")};await ctx.retryParentTshirtSizes();
 assert.equal(ctx.testLogins.length,1);assert.match(ctx.testLogins[0],/重新登入後確認團 T 尺寸/);
});

test("parent reminder is first on home and school roster counts the same missing size records",()=>{
 assert.match(source,/return `\$\{tshirtSizeShortcut\(\)\}\$\{todayCourseReminder\(\)\}/);
 assert.match(admin,/const size=historicalSizes\.get\([\s\S]*?if\(size\)counts\.set\(size,[\s\S]*?else missing\.push/);
 assert.match(admin,/"待填寫 "\)\+missing\.length\+" 人"/);
 assert.match(guard,/parent-home-summary\.js\?v=20261103-tshirt-size-reminder/);
 assert.match(index,/webview-guard\.js\?v=20261107-line-absence-group/);
});
