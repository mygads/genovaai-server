import test from 'node:test';
import assert from 'node:assert/strict';
import {boundedDatabaseUrl} from '../src/lib/db-pool';
import {failure} from '../src/modules/v3/core';
test('database pool caps concurrency and keeps caller-supplied lower limits',()=>{
 const base='postgresql://fixture:fixture@db:5432/disposable';
 const first=new URL(boundedDatabaseUrl(base,8)!);
 assert.equal(first.searchParams.get('connection_limit'),'8');assert.equal(first.searchParams.get('pool_timeout'),'5');
 const second=new URL(boundedDatabaseUrl(base+'?schema=public&connection_limit=2&pool_timeout=60',8)!);
 assert.equal(second.searchParams.get('connection_limit'),'2');assert.equal(second.searchParams.get('pool_timeout'),'10');assert.equal(second.searchParams.get('schema'),'public');
 assert.equal(new URL(boundedDatabaseUrl(base+'?connection_limit=1000',4)!).searchParams.get('connection_limit'),'4');
 for(const q of ['connection_limit=0','connection_limit=-1','connection_limit=abc','pool_timeout=0'])assert.throws(()=>boundedDatabaseUrl(base+'?'+q,4));
 assert.equal(boundedDatabaseUrl(undefined,8),undefined);
});
test('database exhaustion returns bounded retryable backpressure without internal details',async()=>{
 for(const code of ['P2024','P2037','P1001','P1017']){
  const response=failure(Object.assign(new Error('private detail'),{code}));
  assert.equal(response.status,503);assert.equal(response.headers.get('retry-after'),'2');assert.deepEqual(await response.json(),{success:false,error:{code:'DATABASE_BUSY'}});
 }
});
