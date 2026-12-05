import {randomUUID} from 'node:crypto';
import {NextResponse} from 'next/server';
import {z} from 'zod';
import {prisma} from '@/lib/prisma';
import {comparePassword,generateAccessToken,generateRefreshToken,hashRefreshToken,verifyRefreshToken,invalidateSession} from '@/lib/auth-genovaai';
import {AppError,hash,identity,limit,tenant,result,lockTenant} from './core';

const credentials=z.object({email:z.string().email().max(254),password:z.string().min(1).max(256),client:z.enum(['web','extension']).default('web')});
const refreshSchema=z.object({refreshToken:z.string().min(1).max(1024).optional(),client:z.enum(['web','extension']).default('web')});
const attempts=new Map<string,{count:number;until:number}>();
function origin(req:Request){
  const expected=process.env.GENOVA_WEB_ORIGIN||new URL(req.url).origin;
  if(req.headers.get('origin')!==expected)throw new AppError('ORIGIN_DENIED',403);
}
function throttle(key:string,maximum=8){
  const now=Date.now();
  if(attempts.size>10000){for(const [k,v] of attempts){if(v.until<now)attempts.delete(k);}if(attempts.size>10000)throw new AppError('RATE_LIMITED',429);}
  const item=attempts.get(key);
  if(item&&item.until>now){if(item.count>=maximum)throw new AppError('RATE_LIMITED',429);item.count++;}
  else attempts.set(key,{count:1,until:now+60000});
}
const cookies=(r:NextResponse,accessToken:string,refreshToken:string)=>{
  const options={httpOnly:true,secure:process.env.NODE_ENV==='production',sameSite:'strict' as const,path:'/'};
  r.cookies.set('genova_access',accessToken,{...options,maxAge:900});
  r.cookies.set('genova_refresh',refreshToken,{...options,maxAge:7*86400});
  return r;
};
export async function signIn(req:Request,body:unknown){
  const input=credentials.parse(body);
  if(input.client==='web')origin(req);
  const email=input.email.trim().toLowerCase();
  throttle(hash('login:global'),120);throttle(hash('login:'+email));
  const user=await prisma.user.findUnique({where:{email},select:{id:true,email:true,name:true,role:true,isActive:true,password:true}});
  if(!user||!user.isActive||!(await comparePassword(input.password,user.password)))throw new AppError('INVALID_CREDENTIALS',401);
  if(input.client==='extension'&&user.role!=='customer')throw new AppError('ADMIN_WEB_ONLY',403);
  await tenant(user.id,tx=>limit(tx,user.id,'auth_login',10));
  const sessionId=randomUUID();
  const payload={userId:user.id,email:user.email,role:user.role,sessionId,client:input.client};
  const accessToken=await generateAccessToken(payload),refreshToken=await generateRefreshToken(payload);
  await tenant(user.id,async tx=>{
    await lockTenant(tx,user.id);
    const stillValid=await tx.user.findFirst({where:{id:user.id,isActive:true,email:user.email,password:user.password,role:user.role},select:{id:true}});
    if(!stillValid)throw new AppError('INVALID_CREDENTIALS',401);
    await tx.user.update({where:{id:user.id},data:{lastLoginAt:new Date(),lastSeenAt:new Date()}});
    await tx.userSession.create({data:{id:sessionId,userId:user.id,token:hashRefreshToken(refreshToken),expiresAt:new Date(Date.now()+7*86400000),userAgent:(req.headers.get('user-agent')||'').slice(0,500)}});
  });
  const safe={id:user.id,name:user.name,email:user.email,role:user.role};
  if(input.client==='extension')return result({user:safe,accessToken,refreshToken,expiresIn:900});
  return cookies(NextResponse.json({success:true,data:{user:safe}},{headers:{'Cache-Control':'no-store'}}),accessToken,refreshToken);
}
export async function refresh(req:Request,body:unknown){
  const input=refreshSchema.parse(body);
  if(input.client==='web')origin(req);
  const cookie=req.headers.get('cookie')?.split(';').map(x=>x.trim()).find(x=>x.startsWith('genova_refresh='))?.slice(15);
  const old=input.client==='extension'?input.refreshToken:cookie;
  if(!old)throw new AppError('UNAUTHORIZED',401);
  const payload=await verifyRefreshToken(old);
  if(!payload?.userId||!payload.sessionId)throw new AppError('UNAUTHORIZED',401);
  const user=await prisma.user.findFirst({where:{id:payload.userId,isActive:true},select:{email:true,role:true}});
  if(!user)throw new AppError('UNAUTHORIZED',401);
  if(user.role!=='customer'&&(input.client!=='web'||payload.client!=='web'))throw new AppError('ADMIN_WEB_ONLY',403);
  const current={...payload,email:user.email,role:user.role};
  const accessToken=await generateAccessToken(current),refreshToken=await generateRefreshToken(current);
  const updated=await prisma.userSession.updateMany({where:{id:payload.sessionId,userId:payload.userId,isActive:true,token:hashRefreshToken(old),expiresAt:{gt:new Date()}},data:{token:hashRefreshToken(refreshToken),lastUsed:new Date()}});
  if(updated.count!==1)throw new AppError('UNAUTHORIZED',401);
  await prisma.user.updateMany({where:{id:payload.userId,isActive:true},data:{lastSeenAt:new Date()}});
  if(input.client==='extension')return result({accessToken,refreshToken,expiresIn:900});
  return cookies(NextResponse.json({success:true,data:{}},{headers:{'Cache-Control':'no-store'}}),accessToken,refreshToken);
}
export async function signOut(req:Request){
  const user=await identity(req);await invalidateSession(user.sessionId);
  const r=NextResponse.json({success:true,data:{}},{headers:{'Cache-Control':'no-store'}});
  r.cookies.delete('genova_access');r.cookies.delete('genova_refresh');return r;
}
