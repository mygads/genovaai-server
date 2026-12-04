import {PrismaClient} from '../generated/prisma';
// Next.js may load multiple route bundles. Reuse a client per process and
// connect lazily on the first query; compilation must not contact a database.
declare global { var prisma: PrismaClient | undefined; }
export const prisma=global.prisma??new PrismaClient({log:[]});
global.prisma=prisma;
export default prisma;
