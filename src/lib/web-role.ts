import {cookies} from 'next/headers';
import {verifyActiveAccessToken} from '@/lib/auth-genovaai';
import {prisma} from '@/lib/prisma';
export async function hasWebSession(){const jar=await cookies();return Boolean(jar.get('genova_access')?.value||jar.get('genova_refresh')?.value);}
export async function webAccount(){
 const cookie=(await cookies()).get('genova_access')?.value;
 if(!cookie)return null;
 const actor=await verifyActiveAccessToken(cookie);
 if(!actor||actor.client!=='web')return null;
 return prisma.user.findFirst({where:{id:actor.userId,isActive:true},select:{id:true,email:true,name:true,role:true}});
}
