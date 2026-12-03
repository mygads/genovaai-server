import {handle} from '@/modules/v3/api';
export const runtime='nodejs';
export const dynamic='force-dynamic';
type Context={params:Promise<{path:string[]}>};
async function dispatch(request:Request,ctx:Context){return handle(request,(await ctx.params).path);}
export const GET=dispatch;
export const POST=dispatch;
export const PUT=dispatch;
export const PATCH=dispatch;
export const DELETE=dispatch;
