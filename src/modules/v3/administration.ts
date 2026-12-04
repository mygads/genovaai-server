import {AppError,tenant,lockTenant} from './core';
import {prisma} from '@/lib/prisma';
import {pagination} from './lifecycle';
import {z} from 'zod';
const selectUser={id:true,name:true,email:true,role:true,isActive:true,createdAt:true} as const;
type Actor={userId:string;role:string};
function requireSuper(actor:Actor){if(actor.role!=='super_admin')throw new AppError('FORBIDDEN',403);}
export async function adminOverview(actor:Actor){
 if(!['admin','super_admin'].includes(actor.role))throw new AppError('FORBIDDEN',403);
 const [users,active,queue,execution]=await Promise.all([prisma.user.count(),prisma.user.count({where:{isActive:true}}),tenant(actor.userId,tx=>tx.$queryRaw<Array<{kind:string;state:string;count:number;oldestSeconds:number}>>`SELECT * FROM public.genova_queue_summary()`),tenant(actor.userId,tx=>tx.$queryRaw<Array<{summary:unknown}>>`SELECT public.genova_execution_summary() AS summary`)]);
 return {users,active,queue,execution:execution[0]?.summary};
}
export async function adminUsers(actor:Actor,req:Request){
 requireSuper(actor);
 const query=(new URL(req.url).searchParams.get('q')||'').trim().slice(0,100),page=pagination(req,25,100);
 const where=query?{OR:[{email:{contains:query,mode:'insensitive' as const}},{name:{contains:query,mode:'insensitive' as const}}]}:{};
 const [users,total]=await Promise.all([prisma.user.findMany({where,select:selectUser,orderBy:[{createdAt:'desc'},{id:'desc'}],...page}),prisma.user.count({where})]);
 return {users,total};
}
export async function adminEvents(actor:Actor,req:Request){
 requireSuper(actor);
 return tenant(actor.userId,tx=>tx.v3AdminEvent.findMany({orderBy:[{createdAt:'desc'},{id:'desc'}],...pagination(req,25),select:{id:true,actorId:true,targetId:true,action:true,createdAt:true}}));
}
export async function changeAccountStatus(actor:Actor,targetId:string,body:unknown){
 requireSuper(actor);
 if(targetId===actor.userId)throw new AppError('ADMIN_SELF_CHANGE_DENIED',403);
 const input=z.object({active:z.boolean()}).parse(body);
 return tenant(targetId,async tx=>{
  await lockTenant(tx,targetId);
  const target=await tx.user.findUnique({where:{id:targetId},select:selectUser});
  if(!target)throw new AppError('ACCOUNT_NOT_FOUND',404);
  if(target.role!=='customer')throw new AppError('ADMIN_ROLE_PROTECTED',403);
  const updated=await tx.user.updateMany({where:{id:targetId,role:'customer'},data:{isActive:input.active}});
  if(!updated.count)throw new AppError('ADMIN_ROLE_PROTECTED',403);
  if(!input.active){
   await tx.userSession.updateMany({where:{userId:targetId},data:{isActive:false}});
   await tx.v3Job.updateMany({where:{userId:targetId,state:{in:['queued','running']}},data:{state:'cancelled',leaseToken:null,leaseUntil:null}});
   await tx.v3Request.updateMany({where:{userId:targetId,status:{in:['queued','running']}},data:{status:'cancelled',stage:'cancelled',imageData:null,errorCode:'ACCOUNT_DISABLED'}});
   await tx.v3Document.updateMany({where:{userId:targetId,status:{in:['queued','processing']}},data:{status:'failed',errorCode:'ACCOUNT_DISABLED'}});
  }
  await tx.$queryRaw`SELECT set_config('app.user_id',${actor.userId},true)`;
  await tx.v3AdminEvent.create({data:{actorId:actor.userId,targetId,action:input.active?'account_enabled':'account_disabled'}});
  return {...target,isActive:input.active};
 });
}
