import {app} from "@azure/functions";
import {getTenantContext,json} from "../lib/auth.js";
import {lineApi} from "../lib/lineMessaging.mjs";
import {resolveTenantLineChannel} from "../lib/lineTenantConfig.js";

const isMessageCount=value=>Number.isSafeInteger(value)&&value>=0;

function quotaResponse(body,status=200){
  const response=json(body,status);
  response.headers["Cache-Control"]="no-store";
  return response;
}

app.http("linePushQuota",{
  methods:["GET"],authLevel:"anonymous",route:"line/push-quota",
  handler:async request=>{
    const context=await getTenantContext(request);
    if(context.error)return context.error;
    const {access,schoolId}=context;
    if(access.role!=="admin")return json({error:"Forbidden"},403);
    try{
      const channel=await resolveTenantLineChannel(schoolId,{allowLegacyBotLookup:false});
      if(!channel.configured)return quotaResponse({status:"not_configured"});

      const options={method:"GET",accessToken:channel.accessToken,timeoutMs:3000};
      const quota=await lineApi("/v2/bot/message/quota",options);
      if(quota?.type==="none")return quotaResponse({status:"unlimited"});
      if(quota?.type!=="limited"||!isMessageCount(quota.value))throw new Error("Invalid LINE quota");

      const limit=quota.value;
      const {totalUsage:usage}=await lineApi("/v2/bot/message/quota/consumption",options);
      if(!isMessageCount(usage))throw new Error("Invalid LINE quota consumption");

      const status=usage>=limit?"exhausted":"available";
      return quotaResponse({status,limit,usage});
    }catch(error){
      console.warn("LINE push quota unavailable",{schoolId,status:error?.status||error?.statusCode});
      return quotaResponse({status:"unavailable"},503);
    }
  }
});
