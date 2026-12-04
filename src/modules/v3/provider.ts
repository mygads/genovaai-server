import crypto from 'node:crypto';
import {setTimeout as delayTimer} from 'node:timers/promises';
import {z} from 'zod';
import {secureProviderFetch,providerUrl} from '@/lib/secure-provider-http';
import {AppError} from './core';
import {ensureRunning,retryAfter,type Execution} from './execution';
import {parseProviderUsage} from './provider-usage';

export const providerInput=z.object({baseUrl:z.string().min(1).max(500),apiKey:z.string().min(1).max(2048),model:z.string().min(1).max(200)});
export type ProviderInput=z.infer<typeof providerInput>;
export type Provider={baseUrl:string;apiKey:string;model:string;execution?:Execution};
export type Message={role:'system'|'user'|'assistant';content:string|Array<{type:'text';text:string}|{type:'image_url';image_url:{url:string}}>};
function encryptionKey(){
  const value=process.env.CUSTOMER_CREDENTIAL_ENCRYPTION_KEY;
  if(!value)throw new AppError('ENCRYPTION_NOT_CONFIGURED',503);
  const key=Buffer.from(value,'base64');if(key.length!==32)throw new AppError('ENCRYPTION_NOT_CONFIGURED',503);
  return key;
}
export function seal(userId:string,value:string){
  const iv=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',encryptionKey(),iv);
  cipher.setAAD(Buffer.from('genova-v3:'+userId));
  const ciphertext=Buffer.concat([cipher.update(value,'utf8'),cipher.final()]); return ['v1',iv.toString('base64'),cipher.getAuthTag().toString('base64'),ciphertext.toString('base64')].join(':');
}
export function unseal(userId:string,value:string){
  const [version,iv,tag,encrypted]=value.split(':');if(version!=='v1'||!iv||!tag||!encrypted)throw new AppError('CREDENTIAL_INVALID',503);
  const cipher=crypto.createDecipheriv('aes-256-gcm',encryptionKey(),Buffer.from(iv,'base64'));
  cipher.setAAD(Buffer.from('genova-v3:'+userId));cipher.setAuthTag(Buffer.from(tag,'base64'));
  return Buffer.concat([cipher.update(Buffer.from(encrypted,'base64')),cipher.final()]).toString('utf8');
}
export function normalizeBase(value:string){
  try{return providerUrl(value.trim()).toString().replace(/\/+$/,'');}catch{throw new AppError('INVALID_PROVIDER_URL');}
}
const mock=(base:string)=>process.env.NODE_ENV!=='production'&&process.env.GENOVA_MOCK_PROVIDER==='1'&&base==='https://mock.genova.invalid/v1';
async function call(p:Provider,path:string,body?:unknown){
  const base=normalizeBase(p.baseUrl);
  let response:Response;
  try {response=await secureProviderFetch(base+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+p.apiKey,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined,signal:p.execution?.signal});}
  catch(e){ensureRunning(p.execution?.signal);const msg=e instanceof Error?e.message:'';throw new AppError(/public|redirect|HTTPS/.test(msg)?'PROVIDER_URL_DENIED':'PROVIDER_UNREACHABLE',502,!/public|redirect|HTTPS/.test(msg));}
  if(!response.ok){const status=response.status;throw new AppError(status===401||status===403?'PROVIDER_AUTH_FAILED':status===429?'PROVIDER_RATE_LIMITED':status===404?'PROVIDER_ENDPOINT_NOT_FOUND':'PROVIDER_HTTP_ERROR',502,status===429||status>=500,retryAfter(response.headers.get('retry-after')));}
  try{return await response.json();}catch{throw new AppError('PROVIDER_INVALID_RESPONSE',502);}
}
export async function models(p:Provider){
  if(mock(normalizeBase(p.baseUrl))){if(p.apiKey!=='mock-test-key')throw new AppError('PROVIDER_AUTH_FAILED',502);return [{id:'mock-study-model'}];}
  const data=await call(p,'/models');
  return z.object({data:z.array(z.object({id:z.string().max(200)})).max(10000)}).parse(data).data.map(({id})=>({id}));
}
export async function complete(p:Provider,messages:Message[],kind:'test'|'solve'|'verify'|'rewrite',maxTokens=2500){
  ensureRunning(p.execution?.signal);const callIndex=await p.execution?.beforeCall();ensureRunning(p.execution?.signal);
  if(mock(normalizeBase(p.baseUrl))){
    if(p.apiKey!=='mock-test-key')throw new AppError('PROVIDER_AUTH_FAILED',502);
    if(p.execution&&process.env.GENOVA_MOCK_DELAY_MS){const delay=Math.min(5000,Number(process.env.GENOVA_MOCK_DELAY_MS)||0);try{await delayTimer(delay,undefined,{signal:p.execution.signal});}catch(e){ensureRunning(p.execution.signal);throw e;}ensureRunning(p.execution.signal);}
    if(kind==='test')return messages.some(m=>Array.isArray(m.content)&&m.content.some(c=>c.type==='image_url'))?'BLUE':'OK';
    if(kind==='rewrite')return JSON.stringify({terms:['study material']});
    if(kind==='verify')return JSON.stringify({verdict:'uncertain',reason:'Mock provider cannot verify semantic correctness'});
    const text=messages.map(x=>typeof x.content==='string'?x.content:'[image]').join('\n');
    const match=text.match(/"sourceId":"([^"]+)".*?"text":"([^"]+)"/);
    return JSON.stringify({answer:'Mock study response',explanation:'Synthetic response for integration testing only.',citations:match?[{sourceId:match[1],quote:match[2].slice(0,100)}]:[],uncertain:true});
  }
  const data=await call(p,'/chat/completions',{model:p.model,messages,max_tokens:maxTokens});
  const usage=parseProviderUsage(data?.usage);
  if(usage&&typeof callIndex==='number'&&p.execution?.recordUsage){try{await p.execution.recordUsage(callIndex,usage);}catch{console.warn('Provider usage recording unavailable');}}
  ensureRunning(p.execution?.signal);
  const response=z.object({choices:z.array(z.object({message:z.object({content:z.string().max(100000)}),finish_reason:z.string().nullable().optional()})).min(1)}).safeParse(data);
  if(!response.success||!response.data.choices[0].message.content.trim())throw new AppError('PROVIDER_INVALID_RESPONSE',502);
  if(response.data.choices[0].finish_reason==='length')throw new AppError('PROVIDER_OUTPUT_TRUNCATED',502);
  return response.data.choices[0].message.content;
}
const tinyPng='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAYAAACqaXHeAAAAAXNSR0IArs4c6QAAAARzQklUCAgICHwIZIgAAACVSURBVHic7dBBEQAgDMCwgX/PQ0YeNAp6PTO787GrA7QG6ACtATpAa4AO0BqgA7QG6ACtATpAa4AO0BqgA7QG6ACtATpAa4AO0BqgA7QG6ACtATpAa4AO0BqgA7QG6ACtATpAa4AO0BqgA7QG6ACtATpAa4AO0BqgA7QG6ACtATpAa4AO0BqgA7QG6ACtATpAa4AO0B5RNwJ+h1hIFgAAAABJRU5ErkJggg==';
export async function probe(p:Provider,vision=false){
  const answer=await complete(p,[{role:'user',content:'Reply only with OK.'}],'test',256);
  if(answer.trim().toUpperCase()!=='OK')throw new AppError('PROVIDER_TEST_UNEXPECTED',502);
  if(vision){const result=await complete(p,[{role:'user',content:[{type:'text',text:'What is the dominant color of this image? Reply only with the English color name.'},{type:'image_url',image_url:{url:tinyPng}}]}],'test',256);if(result.trim().toUpperCase()!=='BLUE')throw new AppError('VISION_TEST_FAILED',502);}
  return {text:true,vision,model:p.model};
}
