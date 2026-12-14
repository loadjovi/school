import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";

const read=name=>readFileSync(new URL("../app/"+name,import.meta.url),"utf8");
const shellSource=read("parent-activity-session.js"),childSource=read("parent-uniform-events.js"),appSource=read("app-v3.js");
const origin="https://school.test",school="school-a",activity="calendarActivity:concert";
const reply=(status=200,data={items:[]})=>({ok:status>=200&&status<300,status,json:async()=>data});
function shell({token="fresh-parent-token",fetchImpl}={}){
 const storage=new Map([["google_id_token",token],["school_context_id",school],["role_context","parent"]]);
 const state={token,me:{role:"parent",email:"parent@example.test",schoolId:school},page:"home"};
 const child={location:new URL("/parent-uniform-events.html?embedded=1&view=performance&activity="+encodeURIComponent(activity),origin)};
 let frame={contentWindow:child};const calls=[],logins=[],routes=[],events={};
 const context={URL,URLSearchParams,location:{origin},state,console,
  sessionStorage:{getItem:key=>storage.get(key)||null,setItem:(key,value)=>storage.set(key,value),removeItem:key=>storage.delete(key)},
  document:{getElementById:id=>id==="parentUniformFrame"?frame:null,addEventListener:(name,fn)=>events[name]=fn},
  render:()=>state.page,renderLogin:message=>{logins.push(message);frame=null},
  logout:()=>{state.me=null;state.token="";for(const key of ["google_id_token","school_context_id","role_context"])storage.delete(key)},
  go:page=>{routes.push(page);state.page=page},
  fetch:async(path,options)=>{calls.push({path,options});return fetchImpl?fetchImpl(path,options,context):reply()}
 };context.window=context;
 runInNewContext(appSource.slice(appSource.indexOf("const pendingApiGets="),appSource.indexOf("function logout(")),context);
 runInNewContext(shellSource,context);
 return {context,storage,state,child,calls,logins,routes,events,setFrame:value=>frame=value,
  request:(path,options)=>context.parentUniformWorkspaceRequest(child,path,options)};
}
function click(h,href,extra={}){
 const dialog={closed:false,close(){this.closed=true}};
 const link={href:new URL(href,origin).href,hasAttribute:()=>false,target:"",closest:()=>dialog};
 const event={button:0,defaultPrevented:false,preventDefault(){this.defaultPrevented=true},target:{closest:()=>link},...extra};
 h.events.click(event);return {event,dialog,link};
}

test("home activity links stay inside the authenticated shell and retain the exact event on mobile and desktop",()=>{
 for(const view of ["performance","events","history"]){
  const h=shell(),r=click(h,"/parent-uniform-events.html?view="+view+"&activity="+encodeURIComponent(activity));
  assert.equal(r.event.defaultPrevented,true);assert.equal(r.dialog.closed,true);assert.deepEqual(h.routes,["uniformEvents"]);
  const url=new URL(h.context.parentUniformFrameUrl(),origin);
  assert.equal(url.searchParams.get("activity"),activity);assert.equal(url.searchParams.get("view"),view);assert.equal(url.searchParams.get("embedded"),"1");
 }
 const h=shell();click(h,"/parent-uniform-events.html?focus=tshirt-size&studentId=123");
 const url=new URL(h.context.parentUniformFrameUrl(),origin);assert.equal(url.searchParams.get("focus"),"tshirt-size");assert.equal(url.searchParams.get("studentId"),"123");
 click(h,"/parent-uniform-events.html?view=performance&activity="+encodeURIComponent(activity));h.state.parentUniformFocus="tshirt-size";
 const sizes=new URL(h.context.parentUniformFrameUrl(),origin);assert.equal(sizes.searchParams.get("focus"),"tshirt-size");assert.equal(sizes.searchParams.has("activity"),false);assert.equal(sizes.searchParams.has("view"),false);
});

test("external, invalid, modified and non-parent links keep their normal navigation",()=>{
 for(const href of ["https://other.test/parent-uniform-events.html?view=performance","/other.html","/parent-uniform-events.html?view=admin","/parent-uniform-events.html?view=events&view=history","/parent-uniform-events.html?activity=unsafe:123"]){
  const h=shell();assert.equal(click(h,href).event.defaultPrevented,false);assert.equal(h.routes.length,0);
 }
 for(const extra of [{ctrlKey:true},{metaKey:true},{shiftKey:true},{altKey:true},{button:1},{defaultPrevented:true}]){
  const h=shell();click(h,"/parent-uniform-events.html?view=performance",extra);assert.equal(h.routes.length,0);
 }
 const h=shell();h.state.me.role="admin";click(h,"/parent-uniform-events.html");assert.equal(h.routes.length,0);
});

test("both failing sections use the live parent's Google, iPhone cookie or LINE identity even when child credentials are absent",async()=>{
 for(const token of ["fresh-parent-token","cookie-session","line-session"]){
  const h=shell({token});h.storage.delete("google_id_token");
  const paths=["/api/me","/api/uniform-events/config","/api/uniform-events/family-registration","/api/uniform-events/payment-resolution"];
  await Promise.all(paths.map(path=>h.request(path,{headers:{"X-Google-ID-Token":"stale-child-token","X-School-Id":"other-school","X-Role-Context":"schoolAdmin"},credentials:"omit"})));
  assert.equal(h.calls.length,paths.length);
  for(const {options} of h.calls){
   assert.equal(options.headers["X-Google-ID-Token"],token);assert.equal(options.headers["X-School-Id"],school);assert.equal(options.headers["X-Role-Context"],"parent");
   assert.equal(options.credentials,"same-origin");assert.equal(options.cache,"no-store");assert.equal(options.redirect,"error");
  }
 }
});

test("a different frame, school or role cannot borrow the parent's session",async()=>{
 const foreign=shell();await assert.rejects(foreign.context.parentUniformWorkspaceRequest({},"/api/me"),{status:403});assert.equal(foreign.calls.length,0);
 for(const alter of [h=>h.state.me.role="admin",h=>h.storage.set("school_context_id","school-b"),h=>h.storage.set("role_context","teacher"),
  h=>h.child.location=new URL("https://other.test/parent-uniform-events.html?embedded=1"),h=>h.child.location=new URL("/other.html?embedded=1",origin),
  h=>h.child.location=new URL("/parent-uniform-events.html?embedded=1&embedded=1",origin),h=>h.setFrame({contentWindow:{}})]){
  const h=shell();alter(h);await assert.rejects(h.request("/api/me"),{status:403});assert.equal(h.calls.length,0);
 }
});

test("only parent activity requests are accepted and caller-controlled headers are discarded",async()=>{
 const h=shell();
 for(const [path,options] of [["https://other.test/api/me",{}],["/api/constructor",{}],["/api/constructor",{method:"POST",body:"{}"}],["/api/student-master",{}],["/api/../api/me",{}],["/api/me?extra=1",{}],["/api/me",{method:"POST",body:"{}"}],["/api/me",{body:"{}"}],
  ["/api/uniform-events/config",{method:"DELETE",body:"{}"}],["/api/uniform-events/requests",{method:"PATCH",body:"[]"}],
  ["/api/uniform-events/dinner-payment-account?activityId=x&activityId=y",{}]])await assert.rejects(h.request(path,options),{status:403});
 assert.equal(h.calls.length,0);
 await h.request("/api/uniform-events/uniform-payment-account?kind=regularUniform&requestId=request-1");
 await h.request("/api/uniform-events/family-registration",{method:"POST",body:'{"studentIds":["test"]}',headers:{"X-School-Id":"school-b"}});
 assert.equal(h.calls.length,2);assert.equal(h.calls[1].options.headers["X-School-Id"],school);
});

test("late results cannot enter a replacement frame, identity or school",async()=>{
 for(const alter of [h=>h.state.me.email="next@example.test",h=>h.state.me.schoolId="school-b",h=>h.state.token="replacement-token",h=>h.setFrame({contentWindow:h.child})]){
  let complete;const h=shell({fetchImpl:()=>new Promise(resolve=>complete=resolve)}),request=h.request("/api/me");
  alter(h);complete(reply());await assert.rejects(request,{status:403});assert.equal(h.logins.length,0);
 }
});

test("expired auth opens one login screen and saves only the activity destination for return",async()=>{
 const h=shell({fetchImpl:async()=>reply(401,{error:"Unauthorized"})});
 click(h,"/parent-uniform-events.html?view=performance&activity="+encodeURIComponent(activity));
 const results=await Promise.allSettled([h.request("/api/me"),h.request("/api/uniform-events/payment-resolution")]);
 assert.ok(results.every(result=>result.status==="rejected"));assert.equal(h.logins.length,1);assert.match(h.logins[0],/重新登入/);
 const saved=JSON.parse(h.storage.get("parent_activity_return"));assert.equal(saved.schoolId,school);assert.equal(new URLSearchParams(saved.query).get("activity"),activity);
 assert.doesNotMatch(JSON.stringify(saved),/token|email|credential/);
 h.state.me={role:"parent",schoolId:school};h.state.page="home";h.context.render();
 assert.equal(h.state.page,"uniformEvents");assert.equal(h.storage.has("parent_activity_return"),false);
});

test("permission and network failures do not log out a valid parent; stale 401s cannot log out a new account",async()=>{
 for(const response of [()=>reply(403,{error:"Forbidden"}),()=>{throw Error("offline")}]){
  const h=shell({fetchImpl:response});await assert.rejects(h.request("/api/me"));assert.equal(h.state.me.role,"parent");assert.equal(h.logins.length,0);
 }
 let complete;const h=shell({fetchImpl:()=>new Promise(resolve=>complete=resolve)}),pending=h.request("/api/me");
 h.state.me.email="new@example.test";h.state.token="new-token";complete(reply(401,{error:"Unauthorized"}));await assert.rejects(pending);
 assert.equal(h.state.me.email,"new@example.test");assert.equal(h.logins.length,0);assert.equal(h.storage.has("parent_activity_return"),false);
});

test("return destinations cannot cross schools or inject other routes, roles or credentials",()=>{
 for(const pending of [{schoolId:"school-b",query:"view=performance"},{schoolId:school,query:"view=admin"},{schoolId:school,query:"activity=unsafe:1"}]){
  const h=shell();h.storage.set("parent_activity_return",JSON.stringify(pending));h.context.render();assert.equal(h.state.page,"home");assert.equal(h.storage.has("parent_activity_return"),false);
 }
 const h=shell();h.storage.set("parent_activity_return",JSON.stringify({schoolId:school,query:"view=performance&activity="+encodeURIComponent(activity)+"&token=secret&schoolId=school-b"}));h.context.render();
 const url=new URL(h.context.parentUniformFrameUrl(),origin);assert.equal(url.searchParams.get("activity"),activity);assert.equal(url.searchParams.has("token"),false);assert.equal(url.searchParams.has("schoolId"),false);
});

class Node{
 constructor(tag){this.tag=tag;this.children=[];this.textContent="";this.classList={add:()=>{}}}
 append(...items){this.children.push(...items)}prepend(item){this.children.unshift(item)}setAttribute(){}
}
function standalone({token="cookie-session",status=200,embedded}={}){
 const storage=new Map([["google_id_token",token],["school_context_id",school],["role_context","parent"]]);
 const main=new Node("main"),calls=[];
 const context={URLSearchParams,Response,location:{origin,search:"?view=performance&activity="+encodeURIComponent(activity)},
  sessionStorage:{getItem:key=>storage.get(key),setItem:(key,value)=>storage.set(key,value)},
  document:{getElementById:id=>main.children.find(node=>node.id===id),querySelector:()=>main,documentElement:new Node("html"),createElement:tag=>new Node(tag)},
  fetch:async(path,options)=>{calls.push({path,options});return reply(status,{error:"Unauthorized"})}
 };context.window=context;context.parent=embedded||context;context.frameElement=embedded?{id:"parentUniformFrame"}:null;
 runInNewContext(childSource.slice(childSource.indexOf("function parentAuthHeaders(){"),childSource.indexOf("let growthStudents=")),context);
 runInNewContext(childSource.slice(childSource.indexOf("function element("),childSource.indexOf("const uniformRequestStage=")),context);
 return {context,storage,main,calls};
}

test("standalone requests preserve explicit Google cookie and LINE selection and never let options change the signed-in context",async()=>{
 for(const token of ["valid-token","cookie-session","line-session"]){
  const h=standalone({token});await h.context.parentFetch("/api/me",{headers:{"X-Google-ID-Token":"forged","X-School-Id":"school-b"}});
  assert.equal(h.calls[0].options.headers["X-Google-ID-Token"],token);assert.equal(h.calls[0].options.headers["X-School-Id"],school);assert.equal(h.calls[0].options.credentials,"same-origin");
 }
});

test("the real child request adapter uses the outer session without an independent fetch",async()=>{
 const h=shell(),child=standalone({embedded:h.context}),childWindow=runInNewContext("window",child.context);h.setFrame({contentWindow:childWindow});child.context.location.href=h.child.location.href;
 const value=await child.context.parentApi("uniform-events/payment-resolution");assert.equal(Array.isArray(value.items),true);assert.equal(child.calls.length,0);assert.equal(h.calls.length,1);
});

test("standalone 401s show one recovery action with the selected event and hide raw API errors",async()=>{
 const h=standalone({status:401});
 await assert.rejects(h.context.parentApi("uniform-events/payment-resolution"),/重新登入/);
 await assert.rejects(h.context.parentApi("uniform-events/config"),/重新登入/);
 assert.equal(h.main.children.length,1);assert.equal(h.main.children[0].id,"parentSessionNotice");
 assert.equal(h.main.children[0].children.at(-1).href,"/");
 assert.equal(h.main.children[0].children.at(-1).target,"_top");
 const saved=JSON.parse(h.storage.get("parent_activity_return"));assert.equal(new URLSearchParams(saved.query).get("activity"),activity);
 assert.match(read("parent-uniform-events.html"),/parent-session-expired main>\.card:not\(#parentSessionNotice\)/);
});

test("production entry points load the session module and versioned activity page",()=>{
 assert.match(read("webview-guard.js"),/if\(role==="parent"\)return \[\s*"\/parent-activity-session.js\?v=20261214-parent-activity-session"/);
 assert.match(appSource,/window\.parentUniformFrameUrl\?\.\(\)/);
 assert.match(read("index.html"),/webview-guard.js\?v=[^"]*20261214-parent-activity-session/);
 assert.match(read("parent-uniform-events.html"),/parent-uniform-events.js\?v=[^"]*20261214-parent-activity-session/);
});
