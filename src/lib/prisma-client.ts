import {PrismaClient} from '../generated/prisma/client';
import {PrismaPg} from '@prisma/adapter-pg';
import {boundedDatabaseUrl} from './db-pool';
// pg does not understand Prisma v6's URL pool parameters. Convert them explicitly.
export function createPrismaClient(value=process.env.DATABASE_URL,max=8):PrismaClient{
 const configured=boundedDatabaseUrl(value,max);
 const url=new URL(configured||'postgresql://invalid:invalid@127.0.0.1:1/invalid?connection_limit=1&pool_timeout=1');
 const connections=Number(url.searchParams.get('connection_limit')),timeout=Number(url.searchParams.get('pool_timeout'));
 url.searchParams.delete('connection_limit');url.searchParams.delete('pool_timeout');
 const adapter=new PrismaPg({connectionString:url.toString(),max:connections,connectionTimeoutMillis:timeout*1000,idleTimeoutMillis:10000});
 return new PrismaClient({adapter,log:[],transactionOptions:{maxWait:5000,timeout:10000}});
}
