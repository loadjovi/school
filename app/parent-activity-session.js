// Keep activity navigation and requests in the signed-in parent's workspace.
(()=>{
 if(window.__parentActivitySessionReady)return;
 window.__parentActivitySessionReady=true;
 const returnKey="parent_activity_return",version="20261214-parent-activity-session";
 const views=new Set(["uniform","events","performance","history"]);
 function activityQuery(value){
  let url;try{url=new URL(value,location.origin)}catch{return null}
  if(url.origin!==location.origin||url.pathname!=="/parent-uniform-events.html")return null;
  const query=new URLSearchParams();
  for(const key of ["view","activity","focus","studentId"]){
   if(url.searchParams.getAll(key).length>1)return null;
   const item=url.searchParams.get(key);if(!item)continue;
   if(key==="view"&&!views.has(item)||key==="activity"&&!/^(calendarActivity|fieldTrip|yearEndDinner):[A-Za-z0-9_-]{1,80}$/.test(item)||key==="focus"&&item!=="tshirt-size"||key==="studentId"&&!/^[A-Za-z0-9_-]{1,80}$/.test(item))return null;
   query.set(key,item);
  }
  return query.toString();
 }
 function entry(){return {schoolId:state.me.schoolId,query:state.parentUniformFocus==="tshirt-size"?"focus=tshirt-size":state.parentUniformEntry?.schoolId===state.me.schoolId?state.parentUniformEntry.query:""}}
 window.parentUniformFrameUrl=function(){
  const query=new URLSearchParams(entry().query);
  query.set("embedded","1");query.set("v",version);
  if(state.parentUniformFocus==="tshirt-size")query.set("focus","tshirt-size");
  return "/parent-uniform-events.html?"+query;
 };
 document.addEventListener("click",event=>{
  if(state.me?.role!=="parent"||event.defaultPrevented||event.button!=null&&event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
  const link=event.target.closest?.("a[href]");
  if(!link||link.hasAttribute("download")||link.target&&link.target!=="_self")return;
  const query=activityQuery(link.href);if(query===null)return;
  event.preventDefault();
  link.closest("dialog[open]")?.close();
  state.parentUniformEntry={schoolId:state.me.schoolId,query};state.parentUniformFocus="";
  go("uniformEvents");
 });
 const reads=new Set(["me","students","uniform-events/config","uniform-events/prices","uniform-events/requests","uniform-events/tshirt-historical-size","uniform-events/family-registration","uniform-events/payment-resolution"]);
 const identityScope=()=>JSON.stringify([state.token,state.me?.identityId||state.me?.email||"",state.me?.authSessionId||"",state.me?.schoolId||"",state.me?.role||"",sessionStorage.getItem("school_context_id")||"",sessionStorage.getItem("role_context")||""]);
 const writes={"uniform-events/requests":["POST","PATCH"],"uniform-events/tshirt-historical-size":["PATCH"],"uniform-events/family-registration":["POST","PATCH"],"uniform-events/payment-resolution":["PATCH"]};
 function allowed(path,method,body){
  if(typeof path!=="string"||!/^\/api\/[a-z-]+(?:\/[a-z-]+)?(?:\?[^#]*)?$/.test(path))return false;
  const url=new URL(path,location.origin),route=url.pathname.slice(5);
  if(method!=="GET"){
   if(url.search||!Array.isArray(writes[route])||!writes[route].includes(method)||typeof body!=="string"||body.length>1000000)return false;
   try{const data=JSON.parse(body);return data!==null&&typeof data==="object"&&!Array.isArray(data)}catch{return false}
  }
  if(body!==undefined&&body!==null)return false;
  if(reads.has(route))return !url.search;
  const accounts={"uniform-events/dinner-payment-account":["activityId"],"uniform-events/field-trip-payment-account":["activityId"],"uniform-events/uniform-payment-account":["kind","requestId"]};
  const keys=accounts[route];
  return Array.isArray(keys)&&keys.every(key=>url.searchParams.getAll(key).length===1&&/^[A-Za-z0-9_-]{1,80}$/.test(url.searchParams.get(key)||""))&&[...url.searchParams.keys()].every(key=>keys.includes(key));
 }
 window.parentUniformWorkspaceRequest=async function(frameWindow,path,options={}){
  const deny=()=>{throw Object.assign(Error("活動頁面的登入身分已變更，請重新開啟。"),{status:403})};
  const frame=document.getElementById("parentUniformFrame"),school=state.me?.schoolId;
  const current=()=>{
   try{
    const url=new URL(frameWindow.location.href),savedSchool=sessionStorage.getItem("school_context_id"),savedRole=sessionStorage.getItem("role_context");
    return state.me?.role==="parent"&&state.me.schoolId===school&&!!school&&frame===document.getElementById("parentUniformFrame")&&frame?.contentWindow===frameWindow&&url.origin===location.origin&&url.pathname==="/parent-uniform-events.html"&&url.searchParams.getAll("embedded").length===1&&url.searchParams.get("embedded")==="1"&&(!savedSchool||savedSchool===school)&&(!savedRole||savedRole==="parent");
   }catch{return false}
  };
  const method=String(options.method||"GET").toUpperCase();
  if(!current()||!allowed(path,method,options.body))return deny();
  const scope=identityScope(),pending=entry();
  try{
   // Credentials, school and role come exclusively from the authenticated shell.
   const data=await api(path,{method,...(method==="GET"?{}:{body:options.body}),credentials:"same-origin",cache:"no-store",redirect:"error"});
   if(!current()||identityScope()!==scope)return deny();
   return data;
  }catch(error){
   if(!state.me&&!state.token&&frame===document.getElementById("parentUniformFrame")&&error.message==="登入已失效，請重新登入"){
    try{sessionStorage.setItem(returnKey,JSON.stringify(pending))}catch{}
    renderLogin("登入已失效，請重新登入後繼續查看活動。");
   }
   throw error;
  }
 };
 const baseRender=render;
 render=function(){
  if(state.me?.role==="parent"&&state.page==="home"){
   try{
    const pending=JSON.parse(sessionStorage.getItem(returnKey)||"null");
    if(pending){
     sessionStorage.removeItem(returnKey);
     const query=typeof pending.query==="string"?activityQuery("/parent-uniform-events.html?"+pending.query):null;
     if(pending.schoolId===state.me.schoolId&&query!==null){state.parentUniformEntry={schoolId:pending.schoolId,query};state.parentUniformFocus="";state.page="uniformEvents"}
    }
   }catch{sessionStorage.removeItem(returnKey)}
  }
  return baseRender();
 };
})();
