import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import {runInNewContext} from "node:vm";

const read=path=>readFileSync(new URL("../"+path,import.meta.url),"utf8");
const apiSource=read("api/src/functions/linePushQuota.js").replace(/^import .*;\n/gm,"");
const workspace=read("app/school-admin-workspace.js");
const quotaPath="/v2/bot/message/quota";
const usagePath=quotaPath+"/consumption";

function quotaApi({role="admin",authError,configured=true,quota={type:"limited",value:200},usage=200,providerError}={}){
  const calls=[],warnings=[];
  let endpoint;
  runInNewContext(apiSource,{
    app:{http:(_name,definition)=>{endpoint=definition}},
    getTenantContext:async()=>({access:{role},schoolId:"authorized-school",error:authError}),
    json:(jsonBody,status=200)=>({jsonBody,status,headers:{}}),
    resolveTenantLineChannel:async(schoolId,options)=>{
      calls.push([schoolId,options.allowLegacyBotLookup]);
      return {configured,accessToken:"school-credential"};
    },
    lineApi:async(path,options)=>{
      calls.push([path,options.method,options.accessToken]);
      if(providerError)throw providerError;
      return path===quotaPath?quota:{totalUsage:usage};
    },
    console:{warn:(...args)=>warnings.push(args)}
  });
  const readQuota=async()=>{
    assert.equal(endpoint.route,"line/push-quota");
    assert.equal(String(endpoint.methods),"GET");
    const result=await endpoint.handler({query:new URLSearchParams({schoolId:"another-school"})});
    return JSON.parse(JSON.stringify(result));
  };
  return {calls,warnings,readQuota};
}

test("only authenticated school admins can read the quota for their authorized school",async()=>{
  const absent=quotaApi({authError:{status:401}});
  assert.equal((await absent.readQuota()).status,401);
  assert.deepEqual(absent.calls,[]);
  const teacher=quotaApi({role:"teacher"});
  assert.equal((await teacher.readQuota()).status,403);
  assert.deepEqual(teacher.calls,[]);

  const admin=quotaApi();
  const response=await admin.readQuota();
  assert.deepEqual(response.jsonBody,{status:"exhausted",limit:200,usage:200});
  assert.equal(response.headers["Cache-Control"],"no-store");
  assert.deepEqual(admin.calls,[
    ["authorized-school",false],
    [quotaPath,"GET","school-credential"],
    [usagePath,"GET","school-credential"]
  ]);
});

test("available, over-limit, unlimited and unconfigured accounts remain distinct",async()=>{
  for(const [usage,expected] of [[199,"available"],[201,"exhausted"],[0,"available"]]){
    assert.equal((await quotaApi({usage}).readQuota()).jsonBody.status,expected);
  }
  const unlimited=quotaApi({quota:{type:"none"}});
  assert.equal((await unlimited.readQuota()).jsonBody.status,"unlimited");
  assert.equal(unlimited.calls.length,2);
  const unconfigured=quotaApi({configured:false});
  assert.equal((await unconfigured.readQuota()).jsonBody.status,"not_configured");
  assert.equal(unconfigured.calls.length,1);
});

test("LINE read errors and malformed counts cannot be mistaken for exhausted quota",async()=>{
  for(const options of [{providerError:{status:429}},{quota:{type:"limited"}},{usage:-1},{usage:"200"}]){
    const {readQuota,warnings}=quotaApi(options);
    const response=await readQuota();
    assert.equal(response.status,503);
    assert.deepEqual(response.jsonBody,{status:"unavailable"});
    assert.equal(warnings.length,1);
    assert.doesNotMatch(JSON.stringify(warnings),/school-credential/);
  }
});

test("only verified exhaustion renders the billing link and the provider counts",()=>{
  const start=workspace.indexOf(" function linePushQuotaHtml("),end=workspace.indexOf(" async function loadTasks(",start);
  const render=runInNewContext(workspace.slice(start,end)+";linePushQuotaHtml");
  const html=render({status:"exhausted",usage:200,limit:200});
  assert.match(html,/LINE 推播額度已達上限/);
  assert.match(html,/200／200 則/);
  assert.match(html,/https:\/\/manager\.line\.biz\//);
  for(const status of ["available","unlimited","unavailable","not_configured"]){
    assert.equal(render({status,usage:200,limit:200}),"");
  }
  assert.equal(render({status:"exhausted",usage:"200",limit:200}),"");
  assert.equal(render({status:"exhausted",usage:199,limit:200}),"");
  assert.match(workspace,/void loadLinePushQuota\(key\)/);
  assert.match(workspace,/<div data-line-push-quota role="status"><\/div><div data-todo-body>/);
});

test("quota refreshes do not let an earlier school's response replace the current warning",async()=>{
  let school="a",renders=0;
  const pending=[];
  const start=workspace.indexOf(" let linePushQuota="),end=workspace.indexOf(" function linePushQuotaHtml(",start);
  const ui=runInNewContext(workspace.slice(start,end)+";({loadLinePushQuota,getValue:()=>linePushQuota.value})",{
    api:path=>{
      assert.equal(path,"/api/line/push-quota");
      return new Promise(resolve=>pending.push(resolve));
    },
    state:{me:{role:"admin"}},taskScopeKey:()=>school,organize:()=>{renders++}
  });
  const earlier=ui.loadLinePushQuota("a");
  await ui.loadLinePushQuota("a");
  assert.equal(pending.length,1);

  school="b";
  const current=ui.loadLinePushQuota("b");
  pending[1]({status:"available"});
  await current;
  pending[0]({status:"exhausted"});
  await earlier;
  assert.equal(ui.getValue().status,"available");
  assert.equal(renders,1);
});
