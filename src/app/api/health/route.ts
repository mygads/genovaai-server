import {prisma} from '@/lib/prisma';
import { NextResponse } from 'next/server';

export async function GET() {
  try {await prisma.$queryRaw`SELECT 1`;} catch {return NextResponse.json({status:"unavailable"},{status:503});}
  return NextResponse.json(
    {
      status: 'ok',
      service: 'genovaai-server',
      timestamp: new Date().toISOString(),
    },
    { status: 200 }
  );
}
