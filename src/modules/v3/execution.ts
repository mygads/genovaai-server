import {AppError,tenant} from './core';
import type {PrismaClient} from '@/generated/prisma';
export const MAX_MODEL_CALLS=4;
export const EXECUTION_MS=180000;
export type Execution={signal:AbortSignal;beforeCall:()=>Promise<void>};
export function ensureRunning(signal?:AbortSignal){
 if(signal?.aborted)throw signal.reason instanceof AppError?signal.reason:new AppError('REQUEST_CANCELLED',409);
}
export async function consumeCall(client:PrismaClient,userId:string,sessionId:string,requestId:string,signal:AbortSignal){
 ensureRunning(signal);
 const updated=await tenant(userId,tx=>tx.v3Request.updateMany({where:{id:requestId,userId,sessionId,status:'running',deadlineAt:{gt:new Date()},llmAttempts:{lt:MAX_MODEL_CALLS}},data:{llmAttempts:{increment:1}}}),client);
 if(!updated.count){ensureRunning(signal);throw new AppError('MODEL_BUDGET_EXHAUSTED',409);}
 ensureRunning(signal);
}
export function retryDelay(attempt:number,retryAfterMs?:number){return Math.max(Math.min(30000,2000*2**attempt),retryAfterMs||0);}
export function retryAfter(value:string|null,now=Date.now()){
 if(!value?.trim())return undefined;
 const n=Number(value);const ms=Number.isFinite(n)?n*1000:Date.parse(value)-now;
 return Number.isFinite(ms)?Math.min(86400000,Math.max(0,ms)):undefined;
}
