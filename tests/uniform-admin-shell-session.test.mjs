import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const workspace=readFileSync(new URL('../app/school-admin-workspace.js',import.meta.url),'utf8');
const childSource=readFileSync(new URL('../app/uniform-event-admin.js',import.meta.url),'utf8');
const origin='https://school.test',school='sacred-heart';
const proxySource=workspace.slice(workspace.indexOf(' function uniformWorkspaceRequestAllowed('),workspace.indexOf(' function serviceEntryUrl('));

const response=(status=200,data={ok:true})=>({ok:status>=200&&status<300,status,json:async()=>data});
function fixture({token='verified-google-token',role='admin',frameSchool=school,frameService='uniform',financeFrame=false,financeVerifier=true,fetchImpl}={}){
 const window={},storage=new Map([['google_id_token',token],['school_context_id',school],['role_context','schoolAdmin']]);
 const me={schoolId:school,role,authProvider:'google',email:'admin@example.test',identityId:'identity-a',activeContextKey:'schoolAdmin:'+school,capabilities:{financeVerifier}};
 const state={me,token},calls=[],logouts=[],logins=[];
 const frameWindow={location:new URL('/uniform-event-admin.html?embedded=school&workspaceService='+frameService+'&workspaceSchool='+frameSchool,origin)};
 const frame={contentWindow:frameWindow,dataset:{workspaceScope:'admin@example.test|'+school},src:frameWindow.location.href};
 const context={window,state,URL,AbortController,setTimeout,clearTimeout,location:{origin},
  sessionStorage:{getItem:key=>storage.has(key)?storage.get(key):null,removeItem:key=>storage.delete(key)},
  scopeKey:()=>String(state.me?.email||'')+'|'+String(state.me?.schoolId||''),
  document:{getElementById:id=>id===(financeFrame?'awFinanceServiceFrame':'awUniformFrame')?frame:null},
  logout:reload=>{logouts.push(reload);state.token='';state.me=null;storage.clear()},
  renderLogin:message=>logins.push(message),
  fetch:async(url,options)=>{calls.push({url,options});return fetchImpl?fetchImpl(url,options,{state,frame,storage}):response()}
 };
 runInNewContext(proxySource,context);
 return {window,state,me,storage,frame,frameWindow,calls,logouts,logins,context,request:(path,options)=>window.schoolUniformWorkspaceRequest(frameWindow,path,options)};
}

test('the operations frame uses only parent-owned credentials for every allowlisted route',async()=>{
 const cases=[
  ['/api/me','GET'],['/api/students','GET'],['/api/student-master','GET'],['/api/student-parent-links','GET'],
  ['/api/uniform-events/family-registration','GET'],['/api/uniform-events/config','GET'],['/api/uniform-events/config','POST'],['/api/uniform-events/config','DELETE'],
  ['/api/uniform-events/requests','GET'],['/api/uniform-events/requests','PATCH'],['/api/uniform-events/receiving','GET'],['/api/uniform-events/receiving','POST'],
  ['/api/uniform-events/inventory','GET'],['/api/uniform-events/inventory','POST'],['/api/uniform-events/available-stock','POST'],['/api/uniform-events/fulfillment','POST'],
  ['/api/uniform-events/competition-direct-issue','POST'],['/api/uniform-events/competition-master','GET'],['/api/uniform-events/competition-master','POST'],
  ['/api/uniform-events/competition-returns','GET'],['/api/uniform-events/competition-returns','POST'],['/api/uniform-events/tshirt-historical-size','GET'],
  ['/api/uniform-events/tshirt-historical-size','PATCH'],['/api/uniform-events/tshirt-purchase-orders','GET'],['/api/uniform-events/tshirt-purchase-orders','POST'],
  ['/api/uniform-events/parent-loans','GET'],['/api/uniform-events/parent-loans?view=procurement','GET'],['/api/uniform-events/parent-loans','POST'],
  ['/api/uniform-events/uniform-payment-account?view=availability&kind=regularUniform','GET']
 ];
 for(const [path,method] of cases){
  const h=fixture();await h.request(path,{method,...(method==='GET'?{}:{body:'{}'}),headers:{'X-Google-ID-Token':'forged','X-School-Id':'other'}});
  assert.equal(h.calls.length,1,path);assert.equal(h.calls[0].url,path);assert.equal(h.calls[0].options.method,method);
  assert.equal(h.calls[0].options.headers['X-Google-ID-Token'],'verified-google-token');
  assert.equal(h.calls[0].options.headers['X-School-Id'],school);assert.equal(h.calls[0].options.headers['X-Role-Context'],'schoolAdmin');
  assert.equal(h.calls[0].options.credentials,'same-origin');assert.equal(h.calls[0].options.redirect,'error');
 }
});

test('cookie and LINE session selectors remain parent-owned and use the top-level cookie context',async()=>{
 for(const token of ['cookie-session','line-session']){
  const h=fixture({token});await h.request('/api/me',{headers:{'X-Google-ID-Token':'forged'},credentials:'omit'});
  assert.equal(h.calls.length,1);assert.equal(h.calls[0].options.headers['X-Google-ID-Token'],token);
  assert.equal(h.calls[0].options.credentials,'same-origin');
 }
});

test('finance routes, malformed routes, methods, queries, and bodies never reach fetch',async()=>{
 const attempts=[
  ['https://evil.test/api/me',{}],['/api/../api/me',{}],['/api/me?extra=1',{}],['/api/me',{method:'POST',body:'{}'}],['/api/me',{body:'{}'}],
  ['/api/uniform-events/requests?view=payment-notifications',{}],['/api/uniform-events/payment-resolution',{}],['/api/uniform-events/prices',{}],
  ['/api/uniform-events/dinner-payment-account?activityId=x',{}],['/api/uniform-events/uniform-payment-account?kind=regularUniform',{}],
  ['/api/uniform-events/parent-loans?view=procurement&view=procurement',{}],['/api/uniform-events/parent-loans?view=other',{}],
  ['/api/uniform-events/inventory',{method:'POST'}],['/api/uniform-events/inventory',{method:'POST',body:'not-json'}],
  ['/api/uniform-events/inventory',{method:'POST',body:'1'}],['/api/uniform-events/inventory',{method:'POST',body:'"x"'}],
  ['/api/uniform-events/inventory',{method:'POST',body:'{"value":"'+('x'.repeat(1000001))+'"}'}]
 ];
 const h=fixture();
 for(const [path,options] of attempts)await assert.rejects(h.request(path,options),{status:403},path);
 assert.equal(h.calls.length,0);
});

test('foreign, duplicate, stale, or mismatched frame contexts are rejected before network access',async()=>{
 for(const h of [fixture({role:'parent'}),fixture({frameSchool:'other-school'}),fixture({frameService:'finance'})]){
  await assert.rejects(h.request('/api/me'),{status:403});assert.equal(h.calls.length,0);
 }
 const foreign=fixture();await assert.rejects(foreign.window.schoolUniformWorkspaceRequest({},'/api/me'),{status:403});assert.equal(foreign.calls.length,0);
 const duplicate=fixture();duplicate.frameWindow.location=new URL('/uniform-event-admin.html?embedded=school&embedded=school&workspaceService=uniform&workspaceSchool='+school,origin);
 await assert.rejects(duplicate.request('/api/me'),{status:403});assert.equal(duplicate.calls.length,0);
 const storage=fixture();storage.storage.set('school_context_id','other-school');await assert.rejects(storage.request('/api/me'),{status:403});assert.equal(storage.calls.length,0);
 const credential=fixture();credential.storage.set('google_id_token','replacement-token');await assert.rejects(credential.request('/api/me'),{status:403});assert.equal(credential.calls.length,0);
});

test('a current 401 clears the outer login once, while 403 and stale responses preserve it',async()=>{
 const missing=fixture({token:''});missing.storage.delete('google_id_token');await assert.rejects(missing.request('/api/me'),{status:401});
 assert.equal(missing.calls.length,0);assert.equal(missing.frame.src,'about:blank');assert.deepEqual(missing.logouts,[false]);assert.deepEqual(missing.logins,['登入已失效，請重新登入']);

 const unauthorized=fixture({fetchImpl:async()=>response(401,{error:'raw server detail'})});
 await assert.rejects(unauthorized.request('/api/me'),{status:401,message:'登入已失效，請重新登入'});
 assert.deepEqual(unauthorized.logouts,[false]);assert.deepEqual(unauthorized.logins,['登入已失效，請重新登入']);

 const forbidden=fixture({fetchImpl:async()=>response(403,{error:'權限不足'})});await assert.rejects(forbidden.request('/api/me'),{status:403});
 assert.equal(forbidden.logouts.length,0);assert.equal(forbidden.logins.length,0);

 const stale=fixture({fetchImpl:async(_url,_options,{state})=>{state.token='new-session';return response(401)}});
 await assert.rejects(stale.request('/api/me'),{status:403});assert.equal(stale.logouts.length,0);assert.equal(stale.logins.length,0);
});

test('late successful data is discarded after an account, scope, or frame navigation change',async()=>{
 for(const change of [
  h=>{h.state.me={...h.me}},
  h=>{h.frame.dataset.workspaceScope='other|'+school},
  h=>{h.frameWindow.location=new URL('/uniform-event-admin.html?embedded=school&workspaceService=uniform&workspaceSchool='+school+'&task=other',origin)}
 ]){
  let release;const pending=new Promise(resolve=>{release=resolve});
  const h=fixture({fetchImpl:async()=>{await pending;return response(200,{secret:'old-account'})}}),request=h.request('/api/me');change(h);release();
  await assert.rejects(request,{status:403});assert.equal(h.logouts.length,0);
 }
});

test('concurrent 401 responses invalidate the current outer session only once',async()=>{
 let release;const pending=new Promise(resolve=>{release=()=>resolve(response(401))});
 const h=fixture({fetchImpl:async()=>pending}),first=h.request('/api/me'),second=h.request('/api/students');release();
 const results=await Promise.allSettled([first,second]),statuses=results.map(result=>result.reason?.status).sort();
 assert.deepEqual(statuses,[401,403]);assert.deepEqual(h.logouts,[false]);assert.deepEqual(h.logins,['登入已失效，請重新登入']);
});

test('the child uses the shell only for the exact uniform workspace and fails closed when it is missing',async()=>{
 const source=childSource.slice(childSource.indexOf('function schoolUniformWorkspaceTransport(){'),childSource.indexOf('function abortableRequest('));
 const parent={location:{origin},schoolUniformWorkspaceRequest:(caller,path)=>({caller,path})},window={parent};
 const valid=runInNewContext(source+';schoolUniformWorkspaceTransport',{window,location:{origin,search:'?embedded=school&workspaceService=uniform&workspaceSchool='+school},URLSearchParams,Promise,Object,Error});
 assert.deepEqual(valid()('/api/me'),{caller:window,path:'/api/me'});
 const finance=runInNewContext(source+';schoolUniformWorkspaceTransport',{window,location:{origin,search:'?embedded=school&workspaceService=finance&workspaceSchool='+school},URLSearchParams,Promise,Object,Error});
 assert.deepEqual(finance()('/api/me'),{caller:window,path:'/api/me'});
 const noParentWindow={parent:{location:{origin}}};
 const missing=runInNewContext(source+';schoolUniformWorkspaceTransport',{window:noParentWindow,location:{origin,search:'?embedded=school&workspaceService=uniform&workspaceSchool='+school},URLSearchParams,Promise,Object,Error});
 await assert.rejects(missing()('/api/me'),{status:503});
 for(const search of ['?embedded=school','?embedded=school&embedded=school&workspaceService=uniform&workspaceSchool='+school,'?embedded=school&workspaceService=uniform&workspaceService=finance&workspaceSchool='+school]){
  const malformed=runInNewContext(source+';schoolUniformWorkspaceTransport',{window,location:{origin,search},URLSearchParams,Promise,Object,Error});
  await assert.rejects(malformed()('/api/me'),{status:503});
 }
 const frameWindow={parent,frameElement:{id:'awUniformFrame'}};
 const frameClaim=runInNewContext(source+';schoolUniformWorkspaceTransport',{window:frameWindow,location:{origin,search:'?embedded=school&workspaceService=finance&workspaceSchool='+school},URLSearchParams,Promise,Object,Error});
 await assert.rejects(frameClaim()('/api/me'),{status:503});
 const standaloneWindow={};standaloneWindow.parent=standaloneWindow;
 const standalone=runInNewContext(source+';schoolUniformWorkspaceTransport',{window:standaloneWindow,location:{origin,search:''},URLSearchParams,Promise,Object,Error});assert.equal(standalone(),null);
});

test('finance uses the parent session only in the assigned school finance frame',async()=>{
 const setup={financeFrame:true,frameService:'finance',token:'cookie-session'};
 const h=fixture(setup);
 for(const path of ['/api/me','/api/students','/api/uniform-events/requests?view=payment-notifications','/api/uniform-events/parent-loans?view=procurement','/api/uniform-events/dinner-payment-account?activityId=dinner-a']){
  await h.request(path);
  assert.equal(h.calls.at(-1).options.headers['X-Google-ID-Token'],'cookie-session');
 }
 await h.request('/api/uniform-events/payment-resolution',{method:'PATCH',body:'{}'});
 for(const path of ['/api/uniform-events/inventory','/api/uniform-events/requests?view=payment-notifications&view=payment-notifications','/api/uniform-events/dinner-payment-account']){
  await assert.rejects(h.request(path),{status:403});
 }
 for(const change of [{financeVerifier:false},{frameSchool:'other-school'},{frameService:'uniform'}]){
  const denied=fixture({...setup,...change});
  await assert.rejects(denied.request('/api/me'),{status:403});assert.equal(denied.calls.length,0);
 }
 const revoked=fixture({...setup,fetchImpl:async(_path,_options,{state})=>{
  state.me.capabilities.financeVerifier=false;return response();
 }});
 await assert.rejects(revoked.request('/api/me'),{status:403});
});

test('all protected modules loaded by the uniform admin use the shared request transport',()=>{
 const files=['competition-roster-preview.js','competition-uniform-returns.js','dinner-bank-admin.js','payment-notification-admin.js','tshirt-admin-shortcuts.js','tshirt-eligibility-csv.js','tshirt-parent-loans.js','tshirt-procurement-admin.js'];
 for(const file of files){
  const source=readFileSync(new URL('../app/'+file,import.meta.url),'utf8');
  assert.doesNotMatch(source,/fetch\(\s*["']\/api\//,file);assert.match(source,/uniformEventRequest/,file);
 }
});
