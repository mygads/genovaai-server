import {AppError,tenant,lockTenant} from './core';
import type {PrismaClient,Prisma} from '@/generated/prisma/client';
import type {ProviderUsage} from './provider-usage';
export const MAX_MODEL_CALLS=4;
export const EXECUTION_MS=180000;
export type Execution={signal:AbortSignal;beforeCall:()=>Promise<number|void>;recordUsage?:(call:number,usage:ProviderUsage)=>Promise<void>};
export function ensureRunning(signal?:AbortSignal){
 if(signal?.aborted)throw signal.reason instanceof AppError?signal.reason:new AppError('REQUEST_CANCELLED',409);
}
export async function consumeCall(client:PrismaClient,userId:string,sessionId:string,requestId:string,signal:AbortSignal,lease?:{id:string;token:string}){
 ensureRunning(signal);
 const index=await tenant(userId,async tx=>{
  await lockTenant(tx,userId);ensureRunning(signal);
  if(lease){
   const job=await tx.v3Job.findFirst({where:{id:lease.id,userId,sessionId,resourceId:requestId,kind:'agent',state:'running',leaseToken:lease.token,leaseUntil:{gt:new Date()}},select:{id:true}});
   if(!job)throw new AppError('JOB_LEASE_LOST',409);
  }
  const row=await tx.v3Request.findFirst({where:{id:requestId,userId,sessionId,status:'running'},select:{deadlineAt:true,llmAttempts:true}});
  if(!row)throw new AppError('REQUEST_CANCELLED',409);
  if(!row.deadlineAt||row.deadlineAt.getTime()<=Date.now())throw new AppError('REQUEST_DEADLINE_EXCEEDED',409);
  if(row.llmAttempts>=MAX_MODEL_CALLS)throw new AppError('MODEL_BUDGET_EXHAUSTED',409);
  const updated=await tx.v3Request.update({where:{id:requestId},data:{llmAttempts:{increment:1}},select:{llmAttempts:true}});
  return updated.llmAttempts;
 },client);
 ensureRunning(signal);return index;
}
export async function recordProviderUsage(client:PrismaClient,userId:string,sessionId:string,requestId:string,call:number,usage:ProviderUsage){
 if(!Number.isInteger(call)||call<1||call>MAX_MODEL_CALLS)return;
 if(Object.values(usage).some(v=>!Number.isSafeInteger(v)||v<0||v>10_000_000))return;
 await tenant(userId,async tx=>{
  await lockTenant(tx,userId);
  const row=await tx.v3Request.findFirst({where:{id:requestId,userId,sessionId},select:{llmAttempts:true,usageByCall:true}});
  if(!row||row.llmAttempts<call)return;
  const map=(row.usageByCall&&typeof row.usageByCall==='object'&&!Array.isArray(row.usageByCall)?row.usageByCall:{}) as Record<string,Prisma.JsonValue>;
  if(Object.hasOwn(map,String(call)))return;
  await tx.v3Request.update({where:{id:requestId},data:{
   usageByCall:{...map,[String(call)]:usage} as Prisma.InputJsonObject,
   usageReports:{increment:1},promptTokens:{increment:usage.promptTokens},completionTokens:{increment:usage.completionTokens},totalTokens:{increment:usage.totalTokens}
  }});
 },client);
}
export function retryDelay(attempt:number,retryAfterMs?:number){return Math.max(Math.min(30000,2000*2**attempt),retryAfterMs||0);}
export function retryAfter(value:string|null,now=Date.now()){
 if(!value?.trim())return undefined;
 const n=Number(value);const ms=Number.isFinite(n)?n*1000:Date.parse(value)-now;
 return Number.isFinite(ms)?Math.min(86400000,Math.max(0,ms)):undefined;
}
