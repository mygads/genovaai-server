import {z} from 'zod';
import {prisma} from '@/lib/prisma';
import {hashPassword} from '@/lib/auth-genovaai';
import {AppError,hash} from './core';
import {newPassword} from './passwords';
const register=z.object({name:z.string().trim().min(2).max(100),email:z.string().trim().toLowerCase().email().max(254),password:newPassword});
const windows=new Map<string,{n:number;until:number}>();
function throttle(key:string,max:number){
 const now=Date.now();
 if(windows.size>10000){for(const [k,v] of windows)if(v.until<=now)windows.delete(k);if(windows.size>10000)throw new AppError('RATE_LIMITED',429);}
 const id=hash(key),current=windows.get(id);
 if(current&&current.until>now){if(current.n>=max)throw new AppError('RATE_LIMITED',429);current.n++;}
 else windows.set(id,{n:1,until:now+60000});
}
function response(data:unknown,status=200){return Response.json(data,{status,headers:{'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});}
async function body(req:Request){
 const reader=req.body?.getReader();if(!reader)throw new AppError('INVALID_INPUT');
 const chunks:Uint8Array[]=[];let size=0;
 try{while(true){const r=await reader.read();if(r.done)break;size+=r.value.length;if(size>4096){await reader.cancel();throw new AppError('REQUEST_TOO_LARGE',413);}chunks.push(r.value);}}
 finally{reader.releaseLock();}
 try{return JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw new AppError('INVALID_JSON');}
}
export async function account(req:Request,action:'register'|'forgot-password'|'reset-password'|'verify-email'|'resend-verification'){
 try{
  if(action!=='register')throw new AppError('EMAIL_FLOW_DISABLED',410);
  const expected=process.env.GENOVA_WEB_ORIGIN||new URL(req.url).origin;
  if(req.headers.get('origin')!==expected)throw new AppError('ORIGIN_DENIED',403);
  throttle('register:global',30);
  const p=register.parse(await body(req));throttle('register:'+p.email,4);
  try{await prisma.user.create({data:{name:p.name,email:p.email,password:await hashPassword(p.password),role:'customer',isActive:true},select:{id:true}});}
  catch(e){if((e as {code?:string}).code==='P2002')throw new AppError('ACCOUNT_ALREADY_EXISTS',409);throw e;}
  return response({success:true,message:'Account created. Sign in with your email and password.'},201);
 }catch(e){
  const code=e instanceof AppError?e.code:e instanceof z.ZodError?'INVALID_INPUT':'INTERNAL_ERROR';
  const status=e instanceof AppError?e.status:e instanceof z.ZodError?400:500;
  const message:Record<string,string>={EMAIL_FLOW_DISABLED:'Email verification and recovery are disabled. Contact the super administrator if you cannot sign in.',ACCOUNT_ALREADY_EXISTS:'This email is already registered.',INVALID_INPUT:'Check the fields. Password must contain at least 12 characters and at most 72 UTF-8 bytes.',RATE_LIMITED:'Too many attempts. Try again in a minute.',ORIGIN_DENIED:'Request origin not permitted.',REQUEST_TOO_LARGE:'Request too large.'};
  return response({success:false,code,error:message[code]||'Request failed. Please try again.'},status);
 }
}
