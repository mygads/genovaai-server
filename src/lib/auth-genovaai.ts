import {createHash,randomUUID} from 'node:crypto';
import 'dotenv/config';
import { SignJWT, jwtVerify } from 'jose';
import * as bcrypt from 'bcryptjs';
import { prisma } from './prisma';

function getTokenSecret(name: 'JWT_SECRET' | 'REFRESH_SECRET'): Uint8Array {
  const value = process.env[name];
  if (!value) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error(`${name} is required`);
    }
    return new TextEncoder().encode(`${name.toLowerCase()}-development-placeholder-min-32-chars`);
  }
  if(process.env.NODE_ENV==='production'&&Buffer.byteLength(value,'utf8')<32)throw new Error(name+' is too short');
  return new TextEncoder().encode(value);
}

export function hashRefreshToken(token:string):string { return createHash("sha256").update(token).digest("hex"); }

export interface TokenPayload {
  userId: string;
  email: string;
  role: string;
  sessionId: string;
  client?: 'web'|'extension';
}

export function isAdminRole(role?: string | null): boolean {
  return role === 'admin' || role === 'super_admin';
}

/**
 * Generate Access Token (15 minutes)
 */
export async function generateAccessToken(payload: TokenPayload): Promise<string> {
  const token = await new SignJWT({ ...payload })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('15m')
    .sign(getTokenSecret('JWT_SECRET'));
  
  return token;
}

/**
 * Generate Refresh Token (long-lived: 7 days)
 */
export async function generateRefreshToken(payload: TokenPayload): Promise<string> {
  const token = await new SignJWT({ ...payload })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setJti(randomUUID())
    .setExpirationTime('7d')
    .sign(getTokenSecret('REFRESH_SECRET'));
  
  return token;
}

/**
 * Verify Access Token
 */
export async function verifyAccessToken(token: string): Promise<TokenPayload | null> {
  try {
    const { payload } = await jwtVerify(token, getTokenSecret('JWT_SECRET'),{algorithms:['HS256'],requiredClaims:['iat','exp']});
    const tokenPayload = payload as unknown as TokenPayload;
    if (typeof tokenPayload.userId!=='string'||!tokenPayload.userId||typeof tokenPayload.sessionId!=='string'||!tokenPayload.sessionId) return null;
    return tokenPayload;
  } catch (error) {
    // Invalid tokens are an expected negative path; never log credential material.
    return null;
  }
}

export async function verifyActiveAccessToken(token: string): Promise<TokenPayload | null> {
  const tokenPayload = await verifyAccessToken(token);
  if (!tokenPayload) return null;

  const session = await prisma.userSession.findFirst({
    where: {
      id: tokenPayload.sessionId,
      userId: tokenPayload.userId,
      isActive: true,
      expiresAt: { gt: new Date() },
      user: { isActive: true },
    },
    select: { id: true, lastUsed:true,user: {select:{role:true,email:true}} },
  });

  if (!session) return null;

  if(Date.now()-session.lastUsed.getTime()>60000){const updated=await prisma.userSession.updateMany({where:{id:tokenPayload.sessionId,isActive:true,lastUsed:{lt:new Date(Date.now()-60000)}},data:{lastUsed:new Date()}});if(updated.count)await prisma.user.updateMany({where:{id:tokenPayload.userId,isActive:true},data:{lastSeenAt:new Date()}});}

  return {...tokenPayload,role:session.user.role,email:session.user.email};
}

/**
 * Verify Refresh Token
 */
export async function verifyRefreshToken(token: string): Promise<TokenPayload | null> {
  try {
    const { payload } = await jwtVerify(token, getTokenSecret('REFRESH_SECRET'),{algorithms:['HS256'],requiredClaims:['iat','exp','jti']});
    if(typeof payload.userId!=='string'||!payload.userId||typeof payload.sessionId!=='string'||!payload.sessionId)return null;
    return payload as unknown as TokenPayload;
  } catch (error) {
    // Invalid tokens are an expected negative path; never log credential material.
    return null;
  }
}

/**
 * Hash password
 */
export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 10);
}

/**
 * Compare password
 */
export async function comparePassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

/**
 * Generate device fingerprint
 */
export function generateDeviceFingerprint(userAgent: string, ip: string): string {
  const combined = `${userAgent}-${ip}`;
  return Buffer.from(combined).toString('base64').substring(0, 32);
}

/**
 * Create user session in database
 */
export async function createUserSession(
  userId: string,
  token: string,
  deviceInfo: string,
  ipAddress: string,
  userAgent: string
): Promise<string> {
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days
  
  const session = await prisma.userSession.create({
    data: {
      userId,
      token: hashRefreshToken(token),
      deviceInfo,
      ipAddress,
      userAgent,
      isActive: true,
      expiresAt,
    },
  });
  
  return session.id;
}

/**
 * Validate session exists and is active
 * Validates session exists, is active, not expired, and token matches.
 * This ensures the refresh token stored in DB matches the one being used.
 */
export async function validateSession(sessionId: string, token: string): Promise<boolean> {
  const session = await prisma.userSession.findFirst({
    where: {
      id: sessionId,
      token: hashRefreshToken(token),
      user: {isActive:true},
      isActive: true,
      expiresAt: {
        gt: new Date(),
      },
    },
  });
  
  if (session) {
    // Update last used
    await prisma.userSession.update({
      where: { id: sessionId },
      data: { lastUsed: new Date() },
    });
    return true;
  }
  
  console.log('❌ Session validation failed:', {
    sessionId,
    tokenProvided: !!token,
    reason: !session ? 'Session not found, inactive, expired, or token mismatch' : 'Unknown'
  });
  
  return false;
}

/**
 * Invalidate session (logout)
 */
export async function invalidateSession(sessionId: string): Promise<void> {
  await prisma.userSession.updateMany({
    where: { id: sessionId },
    data: { isActive: false },
  });
}

/**
 * Cleanup expired sessions
 */
export async function cleanupExpiredSessions(): Promise<number> {
  const result = await prisma.userSession.deleteMany({
    where: {
      OR: [
        { expiresAt: { lt: new Date() } },
        { isActive: false },
      ],
    },
  });
  
  return result.count;
}
