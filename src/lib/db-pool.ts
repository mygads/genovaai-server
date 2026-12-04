// Bound PostgreSQL connections per process. Four runtime services must not
// independently expand pools based on the host's CPU count.
export function boundedDatabaseUrl(value:string|undefined,maxConnections:number):string|undefined{
 if(!value)return undefined;
 const url=new URL(value);
 if(!['postgresql:','postgres:'].includes(url.protocol))throw Error('PostgreSQL database URL required');
 if(!Number.isInteger(maxConnections)||maxConnections<1||maxConnections>16)throw Error('Invalid database pool budget');
 const limit=url.searchParams.get('connection_limit');
 const configured=limit===null?maxConnections:Number(limit);
 if(!Number.isSafeInteger(configured)||configured<1)throw Error('Invalid database connection_limit');
 url.searchParams.set('connection_limit',String(Math.min(configured,maxConnections)));
 const timeout=url.searchParams.get('pool_timeout');
 const seconds=timeout===null?5:Number(timeout);
 if(!Number.isSafeInteger(seconds)||seconds<1)throw Error('Invalid database pool_timeout');
 url.searchParams.set('pool_timeout',String(Math.min(seconds,10)));
 return url.toString();
}
