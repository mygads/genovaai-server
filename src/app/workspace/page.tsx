import {notFound} from 'next/navigation';
import Workspace from './workspace';
export const dynamic='force-dynamic';
export const metadata={title:'Study workspace'};
export default function Page(){if(process.env.GENOVA_V3_ENABLED!=='1')notFound();return <Workspace/>;}
