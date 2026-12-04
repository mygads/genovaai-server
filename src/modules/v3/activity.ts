import {tenant,session} from './core';
export async function activity(userId:string,sessionId:string){
 return tenant(userId,async tx=>{
  const current=await session(tx,userId,sessionId);
  const [documents,requests,pending]=await Promise.all([
   tx.v3Document.aggregate({where:{userId,sessionId},_count:{id:true},_max:{updatedAt:true}}),
   tx.v3Request.aggregate({where:{userId,sessionId},_count:{id:true},_max:{updatedAt:true}}),
   tx.v3Job.count({where:{userId,sessionId,state:{in:['queued','running']}}})
  ]);
  return {version:[current.knowledgeRevision,current.updatedAt.getTime(),documents._count.id,documents._max.updatedAt?.getTime()||0,requests._count.id,requests._max.updatedAt?.getTime()||0,pending].join(':'),knowledgeRevision:current.knowledgeRevision,pending};
 });
}
