import {notFound,redirect} from 'next/navigation';
import {webAccount} from '@/lib/web-role';
import AdminEntry from './entry';
import '../workspace/workspace.css';
export const dynamic='force-dynamic';
export const metadata={title:'Administration',robots:{index:false,follow:false}};
export default async function Page(){
 if(process.env.GENOVA_V3_ENABLED!=='1')notFound();
 const account=await webAccount();
 if(!account||!['admin','super_admin'].includes(account.role))redirect('/workspace');
 return <AdminEntry user={account}/>;
}
