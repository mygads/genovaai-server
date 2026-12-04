import {z} from 'zod';
import {prisma} from '@/lib/prisma';
import {comparePassword,hashPassword} from '@/lib/auth-genovaai';
import {AppError,tenant,lockTenant,limit,type Tx} from './core';
export const newPassword=z.string().min(12).max(72).refine(p=>Buffer.byteLength(p,'utf8')<=72);
const existingPassword=z.string().min(1).max(256);
type Actor={userId:string;role:string;sessionId:string};
const clearTokens={resetPasswordToken:null,resetPasswordExpires:null,emailVerificationToken:null,emailVerificationExpires:null};
async function activeSession(tx:Tx,actor:Actor){
 const active=await tx.userSession.findFirst({where:{id:actor.sessionId,userId:actor.userId,isActive:true,expiresAt:{gt:new Date()}},select:{id:true}});
 if(!active)throw new AppError('UNAUTHORIZED',401);
}
async function replacePassword(tx:Tx,id:string,previous:string,next:string){
 const changed=await tx.user.updateMany({where:{id,password:previous},data:{password:next,...clearTokens}});
 if(!changed.count)throw new AppError('PASSWORD_CHANGED_CONCURRENTLY',409);
 await tx.userSession.updateMany({where:{userId:id},data:{isActive:false}});
}
export async function changePassword(actor:Actor,body:unknown){
 const input=z.object({currentPassword:existingPassword,newPassword}).strict().parse(body);
 // Commit the rate limit separately so failed password checks cannot roll it back.
 await tenant(actor.userId,tx=>limit(tx,actor.userId,'password_change',5));
 const user=await prisma.user.findFirst({where:{id:actor.userId,isActive:true},select:{password:true}});
 if(!user||!await comparePassword(input.currentPassword,user.password))throw new AppError('CURRENT_PASSWORD_INCORRECT',400);
 if(await comparePassword(input.newPassword,user.password))throw new AppError('PASSWORD_UNCHANGED',400);
 const next=await hashPassword(input.newPassword);
 return tenant(actor.userId,async tx=>{
  await lockTenant(tx,actor.userId);await activeSession(tx,actor);
  await replacePassword(tx,actor.userId,user.password,next);
  return {};
 });
}
export async function resetAccountPassword(actor:Actor,targetId:string,body:unknown){
 if(actor.role!=='super_admin'||actor.userId===targetId)throw new AppError('FORBIDDEN',403);
 const input=z.object({adminPassword:existingPassword,newPassword}).strict().parse(body);
 await tenant(actor.userId,tx=>limit(tx,actor.userId,'admin_password_reset',8));
 const admin=await prisma.user.findFirst({where:{id:actor.userId,role:'super_admin',isActive:true},select:{password:true}});
 if(!admin||!await comparePassword(input.adminPassword,admin.password))throw new AppError('CURRENT_PASSWORD_INCORRECT',400);
 const next=await hashPassword(input.newPassword);
 return tenant(targetId,async tx=>{
  // Consistent lock order prevents deadlocks between password/security operations.
  for(const id of [actor.userId,targetId].sort())await lockTenant(tx,id);
  await activeSession(tx,actor);
  const currentAdmin=await tx.user.findFirst({where:{id:actor.userId,role:'super_admin',isActive:true,password:admin.password},select:{id:true}});
  if(!currentAdmin)throw new AppError('UNAUTHORIZED',401);
  const target=await tx.user.findUnique({where:{id:targetId},select:{id:true,role:true,password:true}});
  if(!target)throw new AppError('ACCOUNT_NOT_FOUND',404);
  if(!['customer','admin'].includes(target.role))throw new AppError('ADMIN_ROLE_PROTECTED',403);
  await replacePassword(tx,target.id,target.password,next);
  await tx.$queryRaw`SELECT set_config('app.user_id',${actor.userId},true)`;
  await tx.v3AdminEvent.create({data:{actorId:actor.userId,targetId,action:'password_reset'}});
  return {};
 });
}
