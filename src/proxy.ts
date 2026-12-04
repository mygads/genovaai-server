import {NextResponse,type NextRequest} from 'next/server';
import {retiredApi,retiredPage} from './lib/retired-routes';
// Legacy billing/gateway/admin code is retained for migration history only.
// Missing/disabled V3 configuration must never reopen legacy routes.
export function proxy(request:NextRequest){
 const path=request.nextUrl.pathname;
 if(retiredApi(path))return NextResponse.json({success:false,error:{code:'LEGACY_API_DISABLED'}},{status:410,headers:{'Cache-Control':'no-store'}});
 if(retiredPage(path))return NextResponse.redirect(new URL('/workspace',request.url));
 return NextResponse.next();
}
export const config={matcher:['/','/login','/dashboard/:path*','/admin/:path*','/payment/:path*','/api/payment/:path*','/api/auth/:path*','/api/gateway/:path*','/api/customer/genovaai/:path*','/api/admin/genovaai/:path*']};
