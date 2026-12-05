import {createPrismaClient} from './prisma-client';
import {PrismaClient} from '../generated/prisma/client';
import {boundedDatabaseUrl} from './db-pool';
// Next.js may load multiple route bundles. Reuse a client per process and
// connect lazily on the first query; compilation must not contact a database.
declare global { var prisma: PrismaClient | undefined; }
export const prisma=global.prisma??createPrismaClient(process.env.DATABASE_URL,8);
global.prisma=prisma;
export default prisma;
