import {AppError,tenant,lockTenant,limit,type Tx} from './core';
import {prisma} from '@/lib/prisma';
import {comparePassword} from '@/lib/auth-genovaai';
import {pagination} from './lifecycle';
import {z} from 'zod';
const selectUser={id:true,name:true,email:true,role:true,isActive:true,createdAt:true,lastLoginAt:true,lastSeenAt:true} as const;
type Actor={userId:string;role:string;sessionId?:string};
function requireSuper(actor:Actor){if(actor.role!=='super_admin')throw new AppError('FORBIDDEN',403);}
export async function adminOverview(actor:Actor){
 if(!['admin','super_admin'].includes(actor.role))throw new AppError('FORBIDDEN',403);
 const [users,active,customers,activeCustomers,queue,execution]=await Promise.all([prisma.user.count(),prisma.user.count({where:{isActive:true}}),prisma.user.count({where:{role:'customer'}}),prisma.user.count({where:{role:'customer',isActive:true}}),tenant(actor.userId,tx=>tx.$queryRaw<Array<{kind:string;state:string;count:number;oldestSeconds:number}>>`SELECT * FROM public.genova_queue_summary()`),tenant(actor.userId,tx=>tx.$queryRaw<Array<{summary:unknown}>>`SELECT public.genova_execution_summary() AS summary`)]);
 return {users,active,customers,activeCustomers,queue,execution:execution[0]?.summary};
}
export async function adminUsers(actor:Actor,req:Request){
 requireSuper(actor);
 const params=new URL(req.url).searchParams,query=(params.get('q')||'').trim().slice(0,100),page=pagination(req,25,100);
 const role=z.enum(['all','customer']).parse(params.get('role')||'all');
 const status=z.enum(['all','active','disabled']).parse(params.get('status')||'all'),sort=z.enum(['newest','activity','login','sessions','requests','storage','tokens']).parse(params.get('sort')||'newest');
 const rows=await tenant(actor.userId,tx=>tx.$queryRaw<Array<{data:unknown}>>`SELECT public.genova_admin_user_page(${query},${status},${sort},${role},${page.take}::int,${page.skip}::int) AS data`);
 return rows[0].data;
}
export async function adminEvents(actor:Actor,req:Request){
 requireSuper(actor);
 return tenant(actor.userId,tx=>tx.v3AdminEvent.findMany({orderBy:[{createdAt:'desc'},{id:'desc'}],...pagination(req,25),select:{id:true,actorId:true,targetId:true,action:true,createdAt:true}}));
}
async function ensureAdmin(tx:Tx,actor:Actor,previous?:string){
 const user=await tx.user.findFirst({where:{id:actor.userId,role:'super_admin',isActive:true,...(previous?{password:previous}:{})},select:{id:true}});
 const session=actor.sessionId&&await tx.userSession.findFirst({where:{id:actor.sessionId,userId:actor.userId,isActive:true,expiresAt:{gt:new Date()}},select:{id:true}});
 if(!user||!session)throw new AppError('UNAUTHORIZED',401);
}
async function reauth(actor:Actor,value:string){
 requireSuper(actor);
 await tenant(actor.userId,tx=>limit(tx,actor.userId,'admin_sensitive',8));
 const u=await prisma.user.findFirst({where:{id:actor.userId,role:'super_admin',isActive:true},select:{password:true}});
 if(!u||!await comparePassword(value,u.password))throw new AppError('CURRENT_PASSWORD_INCORRECT',400);
 return u.password;
}
async function lockBoth(tx:Tx,actor:Actor,targetId:string){for(const id of new Set([actor.userId,targetId].sort()))await lockTenant(tx,id);}
const email=z.string().trim().toLowerCase().email().max(254);
const proof=z.string().min(1).max(256);
async function audit(tx:Tx,actor:Actor,targetId:string,action:string){
 await tx.$queryRaw`SELECT set_config('app.user_id',${actor.userId},true)`;
 await tx.v3AdminEvent.create({data:{actorId:actor.userId,targetId,action}});
}
export async function editAccount(actor:Actor,targetId:string,body:unknown){
 requireSuper(actor);
 const input=z.object({email,name:z.string().trim().min(1).max(100),adminPassword:proof}).strict().parse(body);
 const previous=await reauth(actor,input.adminPassword);
 return tenant(actor.userId,async tx=>{
  await lockBoth(tx,actor,targetId);await ensureAdmin(tx,actor,previous);
  const target=await tx.user.findUnique({where:{id:targetId},select:selectUser});
  if(!target)throw new AppError('ACCOUNT_NOT_FOUND',404);
  if(target.role!=='customer'&&target.id!==actor.userId)throw new AppError('ADMIN_ROLE_PROTECTED',403);
  if(await tx.user.findFirst({where:{email:input.email,id:{not:targetId}},select:{id:true}}))throw new AppError('EMAIL_ALREADY_USED',409);
  const changed=target.email!==input.email;
  let updated;
  try{updated=await tx.user.update({where:{id:targetId},data:{email:input.email,name:input.name,...(changed?{emailVerified:null,emailVerificationToken:null,emailVerificationExpires:null,resetPasswordToken:null,resetPasswordExpires:null}:{})},select:selectUser});}
  catch(e){if(e&&typeof e==='object'&&'code' in e&&e.code==='P2002')throw new AppError('EMAIL_ALREADY_USED',409);throw e;}
  if(changed)await tx.userSession.updateMany({where:{userId:targetId},data:{isActive:false}});
  await audit(tx,actor,targetId,changed?'email_changed':'profile_updated');
  return {...updated,signInAgain:changed&&targetId===actor.userId};
 });
}
export async function deleteAccount(actor:Actor,targetId:string,body:unknown){
 requireSuper(actor);if(targetId===actor.userId)throw new AppError('ADMIN_SELF_CHANGE_DENIED',403);
 const input=z.object({confirmEmail:z.string().max(254),adminPassword:proof}).strict().parse(body);
 const previous=await reauth(actor,input.adminPassword);
 return tenant(actor.userId,async tx=>{
  await lockBoth(tx,actor,targetId);await ensureAdmin(tx,actor,previous);
  const [row]=await tx.$queryRaw<Array<{code:string}>>`SELECT public.genova_delete_customer(${targetId},${input.confirmEmail}) AS code`;
  if(row.code!=='DELETED')throw new AppError(row.code,row.code==='ACCOUNT_NOT_FOUND'?404:row.code==='ADMIN_ROLE_PROTECTED'?403:409);
  await audit(tx,actor,targetId,'account_deleted');return {};
 });
}
export async function changeAccountStatus(actor:Actor,targetId:string,body:unknown){
 requireSuper(actor);
 if(targetId===actor.userId)throw new AppError('ADMIN_SELF_CHANGE_DENIED',403);
 const input=z.object({active:z.boolean()}).strict().parse(body);
 return tenant(targetId,async tx=>{
  await lockBoth(tx,actor,targetId);await ensureAdmin(tx,actor);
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
  await audit(tx,actor,targetId,input.active?'account_enabled':'account_disabled');
  return {...target,isActive:input.active};
 });
}

export async function adminMonitoring(actor:Actor,req:Request){
 requireSuper(actor);
 const params=new URL(req.url).searchParams, target=z.string().max(100).parse(params.get("userId")||""), state=z.enum(["all","open","archived","processing"]).parse(params.get("state")||"all"), page=pagination(req,15,50);
 const [row]=await tenant(actor.userId,tx=>tx.$queryRaw<Array<{data:unknown}>>`SELECT public.genova_admin_monitor(${target},${state},${page.take}::int,${page.skip}::int) AS data`);
 if(!row?.data)throw new AppError("ACCOUNT_NOT_FOUND",404);return row.data;
}
