import {notFound,redirect} from 'next/navigation';
import Workspace from './workspace';
import {webAccount,hasWebSession} from '@/lib/web-role';
export const dynamic='force-dynamic';
export const metadata={title:'Study workspace',robots:{index:false,follow:false}};
export default async function Page(){if(process.env.GENOVA_V3_ENABLED!=='1')notFound();const account=await webAccount();if(account&&account.role!=='customer')redirect('/administration');return <Workspace restoreSession={await hasWebSession()}/>;}
