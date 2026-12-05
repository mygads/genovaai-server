import {prisma} from '@/lib/prisma';
import { NextResponse } from 'next/server';
import pkg from '../../../../package.json';

export async function GET() {
  try {await prisma.$queryRaw`SELECT 1`;} catch {return NextResponse.json({status:"unavailable"},{status:503});}
  return NextResponse.json(
    {
      status: 'ok',
      service: 'genovaai-server',
      version: pkg.version,
      timestamp: new Date().toISOString(),
    },
    { status: 200, headers: {'Cache-Control':'no-store'} }
  );
}
