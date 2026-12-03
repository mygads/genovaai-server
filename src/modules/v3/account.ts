import {randomBytes} from 'node:crypto';
import {z} from 'zod';
import {prisma} from '@/lib/prisma';
import {hashPassword} from '@/lib/auth-genovaai';
import {EmailService} from '@/services/email-service';
import {AppError,hash} from './core';
type Mailer={configured:()=>boolean;sendVerificationEmail:(email:string,name:string|null,token:string)=>Promise<void>;sendPasswordResetEmail:(email:string,name:string|null,token:string)=>Promise<void>};
const email=z.string().trim().toLowerCase().email().max(254);
const password=z.string().min(12).max(72).refine(p=>Buffer.byteLength(p,'utf8')<=72);
const token=z.string().regex(/^[a-f0-9]{64}$/);
const register=z.object({name:z.string().trim().min(2).max(100),email,password});
const generic='If an eligible account exists, an email will be sent.';
const windows=new Map<string,{n:number;until:number}>();
function throttle(key:string,max:number){
 const now=Date.now();
 if(windows.size>10000){for(const [k,v] of windows)if(v.until<=now)windows.delete(k);if(windows.size>10000)throw new AppError('RATE_LIMITED',429);}
 const id=hash(key),current=windows.get(id);
 if(current&&current.until>now){if(current.n>=max)throw new AppError('RATE_LIMITED',429);current.n++;}
 else windows.set(id,{n:1,until:now+60000});
}
function response(data:unknown,status=200){return Response.json(data,{status,headers:{'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});}
function unavailable():never{throw new AppError('EMAIL_DELIVERY_UNAVAILABLE',503);}
async function body(req:Request){
 const reader=req.body?.getReader();if(!reader)throw new AppError('INVALID_INPUT');
 const chunks:Uint8Array[]=[];let size=0;
 try{while(true){const r=await reader.read();if(r.done)break;size+=r.value.length;if(size>4096){await reader.cancel();throw new AppError('REQUEST_TOO_LARGE',413);}chunks.push(r.value);}}
 finally{reader.releaseLock();}
 try{return JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw new AppError('INVALID_JSON');}
}
export async function account(req:Request,action:'register'|'forgot-password'|'reset-password'|'verify-email'|'resend-verification',mailer:Mailer=EmailService){
 try{
  const expected=process.env.GENOVA_WEB_ORIGIN||new URL(req.url).origin;
  if(req.headers.get('origin')!==expected)throw new AppError('ORIGIN_DENIED',403);
  throttle('account:global',120);
  const input=await body(req);
  if(action==='register'){
   const p=register.parse(input);throttle('register:'+p.email,4);if(!mailer.configured())unavailable();
   const old=await prisma.user.findUnique({where:{email:p.email},select:{id:true}});
   if(old)return response({success:true,message:generic},202);
   const raw=randomBytes(32).toString('hex'),digest=hash(raw);
   let u;
   try{u=await prisma.user.create({data:{name:p.name,email:p.email,password:await hashPassword(p.password),role:'customer',emailVerificationToken:digest,emailVerificationExpires:new Date(Date.now()+24*3600000)},select:{id:true,email:true,name:true}});}
   catch(e){if((e as {code?:string}).code==='P2002')return response({success:true,message:generic},202);throw e;}
   try{await mailer.sendVerificationEmail(u.email,u.name,raw);}
   catch{await prisma.user.deleteMany({where:{id:u.id,emailVerified:null,emailVerificationToken:digest}});unavailable();}
   return response({success:true,message:generic},202);
  }
  if(action==='forgot-password'||action==='resend-verification'){
   const p=z.object({email}).parse(input);throttle(action+':'+p.email,4);if(!mailer.configured())unavailable();
   const u=await prisma.user.findUnique({where:{email:p.email},select:{id:true,email:true,name:true,isActive:true,emailVerified:true}});
   if(!u||!u.isActive||(action==='forgot-password'&&!u.emailVerified)||(action==='resend-verification'&&u.emailVerified))return response({success:true,message:generic});
   const raw=randomBytes(32).toString('hex'),digest=hash(raw);
   if(action==='forgot-password'){
    await prisma.user.update({where:{id:u.id},data:{resetPasswordToken:digest,resetPasswordExpires:new Date(Date.now()+3600000)}});
    try{await mailer.sendPasswordResetEmail(u.email,u.name,raw);}catch{await prisma.user.updateMany({where:{id:u.id,resetPasswordToken:digest},data:{resetPasswordToken:null,resetPasswordExpires:null}});unavailable();}
   }else{
    await prisma.user.updateMany({where:{id:u.id,emailVerified:null},data:{emailVerificationToken:digest,emailVerificationExpires:new Date(Date.now()+24*3600000)}});
    try{await mailer.sendVerificationEmail(u.email,u.name,raw);}catch{await prisma.user.updateMany({where:{id:u.id,emailVerificationToken:digest},data:{emailVerificationToken:null,emailVerificationExpires:null}});unavailable();}
   }
   return response({success:true,message:generic});
  }
  if(action==='verify-email'){
   const p=z.object({token}).parse(input),digest=hash(p.token);
   const r=await prisma.user.updateMany({where:{emailVerificationToken:digest,emailVerificationExpires:{gt:new Date()},emailVerified:null,isActive:true},data:{emailVerified:new Date(),emailVerificationToken:null,emailVerificationExpires:null}});
   if(r.count!==1)throw new AppError('INVALID_OR_EXPIRED_TOKEN',400);
   return response({success:true,message:'Email verified. You can now sign in.'});
  }
  const p=z.object({token,password}).parse(input),digest=hash(p.token);
  const newPassword=await hashPassword(p.password);
  await prisma.$transaction(async tx=>{
   const u=await tx.user.findFirst({where:{resetPasswordToken:digest,resetPasswordExpires:{gt:new Date()},isActive:true,emailVerified:{not:null}},select:{id:true}});
   if(!u)throw new AppError('INVALID_OR_EXPIRED_TOKEN',400);
   const updated=await tx.user.updateMany({where:{id:u.id,resetPasswordToken:digest,resetPasswordExpires:{gt:new Date()}},data:{password:newPassword,resetPasswordToken:null,resetPasswordExpires:null}});
   if(updated.count!==1)throw new AppError('INVALID_OR_EXPIRED_TOKEN',400);
   await tx.userSession.updateMany({where:{userId:u.id},data:{isActive:false}});
  });
  return response({success:true,message:'Password reset. Sign in with your new password.'});
 }catch(e){
  const code=e instanceof AppError?e.code:e instanceof z.ZodError?'INVALID_INPUT':'INTERNAL_ERROR';
  const status=e instanceof AppError?e.status:e instanceof z.ZodError?400:500;
  const message:Record<string,string>={EMAIL_DELIVERY_UNAVAILABLE:'Email delivery is not available. Contact the administrator and try again later.',INVALID_OR_EXPIRED_TOKEN:'This link is invalid, expired or already used.',INVALID_INPUT:'Check the fields. Password must contain at least 12 characters and at most 72 UTF-8 bytes.',RATE_LIMITED:'Too many attempts. Try again in a minute.',ORIGIN_DENIED:'Request origin not permitted.',REQUEST_TOO_LARGE:'Request too large.'};
  return response({success:false,code,error:message[code]||'Request failed. Please try again.'},status);
 }
}
