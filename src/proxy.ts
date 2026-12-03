import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { verifyProxyAccessToken } from './lib/proxy-auth';

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (process.env.GENOVA_V3_ENABLED === '1') {
    if (pathname.startsWith('/api/gateway') || pathname.startsWith('/api/customer/genovaai') || pathname.startsWith('/api/admin/genovaai') || pathname.startsWith('/api/payment') || /^\/api\/auth\/(login|refresh|logout|profile|change-password)(?:\/|$)/.test(pathname)) {
      return NextResponse.json({success:false,error:{code:'LEGACY_API_DISABLED'}},{status:410});
    }
    if (pathname==='/' || pathname==='/login' || pathname.startsWith('/dashboard') || pathname.startsWith('/admin') || pathname.startsWith('/payment')) {
      return NextResponse.redirect(new URL('/workspace',request.url));
    }
  }
  
  // Genova AI API routes protection
  if (pathname.startsWith('/api/gateway') || 
      pathname.startsWith('/api/customer/genovaai')) {
    
    const authHeader = request.headers.get('authorization');
    
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return NextResponse.json({
        success: false,
        error: 'Authorization token required',
      }, { status: 401 });
    }
    
    const token = authHeader.substring(7);
    const payload = await verifyProxyAccessToken(token);
    
    if (!payload) {
      return NextResponse.json({
        success: false,
        error: 'Invalid or expired token',
      }, { status: 401 });
    }
    
    // Add user info to request headers for downstream use
    const requestHeaders = new Headers(request.headers);
    requestHeaders.set('x-user-id', payload.userId);
    requestHeaders.set('x-user-email', payload.email);
    requestHeaders.set('x-user-role', payload.role);
    requestHeaders.set('x-session-id', payload.sessionId);
    
    return NextResponse.next({
      request: {
        headers: requestHeaders,
      },
    });
  }
  
  // Admin routes protection
  if (pathname.startsWith('/api/admin/genovaai')) {
    const authHeader = request.headers.get('authorization');
    
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return NextResponse.json({
        success: false,
        error: 'Authorization token required',
      }, { status: 401 });
    }
    
    const token = authHeader.substring(7);
    const payload = await verifyProxyAccessToken(token);
    
    if (!payload) {
      return NextResponse.json({
        success: false,
        error: 'Invalid or expired token',
      }, { status: 401 });
    }
    
    // Check if user is admin
    if (payload.role !== 'admin' && payload.role !== 'super_admin') {
      return NextResponse.json({
        success: false,
        error: 'Admin access required',
      }, { status: 403 });
    }
    
    // Add user info to request headers
    const requestHeaders = new Headers(request.headers);
    requestHeaders.set('x-user-id', payload.userId);
    requestHeaders.set('x-user-email', payload.email);
    requestHeaders.set('x-user-role', payload.role);
    requestHeaders.set('x-session-id', payload.sessionId);
    
    return NextResponse.next({
      request: {
        headers: requestHeaders,
      },
    });
  }
  
  return NextResponse.next();
}

export const config = {
  matcher: [
    '/', '/login', '/dashboard/:path*', '/admin/:path*', '/payment/:path*', '/api/payment/:path*', '/api/auth/:path*',
    '/api/gateway/:path*',
    '/api/customer/genovaai/:path*',
    '/api/admin/genovaai/:path*',
  ],
};
