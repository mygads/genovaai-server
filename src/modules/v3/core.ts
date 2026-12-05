import {createHash} from 'node:crypto';
import {Prisma} from '@/generated/prisma/client';
import {prisma} from '@/lib/prisma';
import {verifyActiveAccessToken} from '@/lib/auth-genovaai';

export class AppError extends Error {
  constructor(public code:string,public status=400,public retryable=false,public retryAfterMs?:number){super(code);}
}
export const hash=(value:string|Buffer)=>createHash('sha256').update(value).digest('hex');
export type Tx=Prisma.TransactionClient;
export async function tenant<T>(userId:string,fn:(tx:Tx)=>Promise<T>,client=prisma,locked=false):Promise<T>{
  return client.$transaction(async tx=>{
    if(locked)await tx.$queryRaw`SELECT set_config('app.user_id', ${userId}, true) FROM pg_advisory_xact_lock(hashtext(${userId}))`;
    else await tx.$queryRaw`SELECT set_config('app.user_id', ${userId}, true)`;
    return fn(tx);
  },{timeout:10000,maxWait:5000});
}
export function lockedTenant<T>(userId:string,fn:(tx:Tx)=>Promise<T>,client=prisma){return tenant(userId,fn,client,true);}
export async function identity(req:Request){
  const raw=req.headers.get('authorization')?.match(/^Bearer (.+)$/)?.[1];
  const cookie=req.headers.get('cookie')?.split(';').map(s=>s.trim()).find(s=>s.startsWith('genova_access='))?.slice(14);
  if(!raw && !cookie)throw new AppError('UNAUTHORIZED',401);
  if(!raw && !['GET','HEAD'].includes(req.method)){
    const origin=req.headers.get('origin');
    if(!origin||origin!==(process.env.GENOVA_WEB_ORIGIN||new URL(req.url).origin))throw new AppError('ORIGIN_DENIED',403);
  }
  const user=await verifyActiveAccessToken(raw||cookie||'');
  if(!user)throw new AppError('UNAUTHORIZED',401);
  if(user.role!=='customer'&&(raw||user.client!=='web'))throw new AppError('ADMIN_WEB_ONLY',403);
  return user;
}
export async function session(tx:Tx,userId:string,id:string){
  const value=await tx.v3Session.findFirst({where:{id,userId,archivedAt:null}});
  if(!value)throw new AppError('SESSION_NOT_FOUND',404);
  return value;
}
export async function limit(tx:Tx,userId:string,operation:string,maximum:number,periodMs=60000){
  const windowStart=new Date(Math.floor(Date.now()/periodMs)*periodMs);
  const row=await tx.v3RateLimit.upsert({where:{userId_operation_windowStart:{userId,operation,windowStart}},create:{userId,operation,windowStart},update:{count:{increment:1}}});
  if(row.count>maximum)throw new AppError('RATE_LIMITED',429);
}
export async function lockTenant(tx:Tx,userId:string){
  await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext(${userId}))`;
}
export function result(data:unknown,status=200){return Response.json({success:true,data},{status,headers:{'Cache-Control':'no-store'}});}
export function failure(error:unknown){
  if(error instanceof AppError)return Response.json({success:false,error:{code:error.code}},{status:error.status,headers:{'Cache-Control':'no-store'}});
  if(error instanceof Error&&error.name==='ZodError')return Response.json({success:false,error:{code:'INVALID_INPUT'}},{status:400,headers:{'Cache-Control':'no-store'}});
  const dbCode=error&&typeof error==='object'&&'code' in error?String(error.code):'';
  if(['P2024','P2037','P1001','P1017'].includes(dbCode))return Response.json({success:false,error:{code:'DATABASE_BUSY'}},{status:503,headers:{'Cache-Control':'no-store','Retry-After':'2'}});
  console.error('V3 unexpected error',error instanceof Error?error.name:'unknown');
  return Response.json({success:false,error:{code:'INTERNAL_ERROR'}},{status:500,headers:{'Cache-Control':'no-store'}});
}
