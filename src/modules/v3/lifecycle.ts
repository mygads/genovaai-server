import {AppError,tenant,lockTenant,session} from './core';
export function pagination(req:Request,defaultLimit:number,max=100){
 const p=new URL(req.url).searchParams;
 const value=(key:string,fallback:number,ceiling:number)=>{const raw=p.get(key);if(raw===null)return fallback;if(!/^\d+$/.test(raw)||Number(raw)>ceiling)throw new AppError('INVALID_PAGINATION');return Number(raw);};
 const take=value('limit',defaultLimit,max),skip=value('offset',0,100000);
 if(!take)throw new AppError('INVALID_PAGINATION');
 return {take,skip};
}
const sessionSelect={id:true,name:true,knowledgeMode:true,archivedAt:true,updatedAt:true,_count:{select:{documents:true,requests:true}}} as const;
export async function archivedSessions(userId:string,req:Request){
 return tenant(userId,tx=>tx.v3Session.findMany({where:{userId,archivedAt:{not:null}},orderBy:[{archivedAt:'desc'},{id:'desc'}],...pagination(req,50),select:sessionSelect}));
}
export async function usage(userId:string){
 return tenant(userId,async tx=>{
  const [sessions,archived,docs,skills,requests,model]=await Promise.all([
   tx.v3Session.count({where:{userId,archivedAt:null}}),
   tx.v3Session.count({where:{userId,archivedAt:{not:null}}}),
   tx.v3Document.aggregate({where:{userId},_sum:{size:true},_count:{id:true}}),
   tx.v3Skill.count({where:{userId}}),tx.v3Request.count({where:{userId}}),tx.v3Request.aggregate({where:{userId},_sum:{llmAttempts:true,usageReports:true,promptTokens:true,completionTokens:true,totalTokens:true}})
  ]);
  return {sessions,archived,documents:docs._count.id,bytes:docs._sum.size||0,skills,requests,modelCalls:model._sum.llmAttempts||0,usageReports:model._sum.usageReports||0,reportedTokens:model._sum.totalTokens||0,maxBytes:100*1024*1024,maxDocuments:100,maxSessions:100};
 });
}
export async function restoreSession(userId:string,id:string){
 return tenant(userId,async tx=>{
  await lockTenant(tx,userId);
  const archived=await tx.v3Session.findFirst({where:{userId,id,archivedAt:{not:null}}});
  if(!archived)throw new AppError('ARCHIVED_SESSION_NOT_FOUND',404);
  if(await tx.v3Session.count({where:{userId,archivedAt:null}})>=100)throw new AppError('SESSION_LIMIT',409);
  await tx.v3Document.updateMany({where:{userId,sessionId:id,status:{in:['queued','processing']}},data:{status:'failed',errorCode:'SESSION_ARCHIVED'}});
  return tx.v3Session.update({where:{userId_id:{userId,id}},data:{archivedAt:null,knowledgeRevision:{increment:1}},select:sessionSelect});
 });
}
export async function purgeSession(userId:string,id:string,confirmName:string){
 return tenant(userId,async tx=>{
  await lockTenant(tx,userId);
  const archived=await tx.v3Session.findFirst({where:{userId,id,archivedAt:{not:null}}});
  if(!archived)throw new AppError('ARCHIVED_SESSION_NOT_FOUND',404);
  if(confirmName!==archived.name)throw new AppError('PURGE_CONFIRMATION_MISMATCH',400);
  await tx.v3Session.delete({where:{userId_id:{userId,id}}});
  return {};
 });
}
