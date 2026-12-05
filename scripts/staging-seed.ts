import {createPrismaClient} from '../src/lib/prisma-client';
import {readFile} from 'node:fs/promises';
import {PrismaClient} from '../src/generated/prisma/client';
import {hashPassword} from '../src/lib/auth-genovaai';
const db=createPrismaClient();
async function main(){
 const accounts=JSON.parse(await readFile('/run/genova/accounts.json','utf8')) as Array<{email:string;name:string;password:string;role:string}>;
 if(!process.env.DATABASE_URL?.endsWith('/genova_v3'))throw Error('Staging only');
 for(const a of accounts){
  if(!['super_admin','customer'].includes(a.role)||a.password.length<24)throw Error('Invalid account seed');
  const exists=await db.user.findUnique({where:{email:a.email},select:{id:true,role:true}});
  if(exists){if(exists.role!==a.role)throw Error('Existing role conflict');continue;}
  await db.user.create({data:{email:a.email,name:a.name,password:await hashPassword(a.password),role:a.role,emailVerified:new Date(),isActive:true}});
 }
 console.log('Staging accounts provisioned: '+accounts.map(a=>a.email+' ('+a.role+')').join(', '));
}
main().catch(e=>{console.error('Account setup failed:',e.name);process.exitCode=1}).finally(()=>db.$disconnect());
