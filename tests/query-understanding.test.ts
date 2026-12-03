import 'dotenv/config';
import test from 'node:test';
import assert from 'node:assert/strict';
import {rewriteQuery} from '../src/modules/v3/query-understanding';
import {boundedBytes} from '../src/modules/v3/bounded-body';
test('query rewrite is bounded and uses only the configured mock provider',async()=>{
 const p={baseUrl:'https://mock.genova.invalid/v1',apiKey:'mock-test-key',model:'mock-study-model'};
 assert.equal(await rewriteQuery(p,'How do dimensions work?',null),'study material');
});
test('actual stream size is bounded even if length header lies',async()=>{
 const req=new Request('http://localhost/upload',{method:'POST',body:'0123456789',headers:{'content-length':'2'}});
 await assert.rejects(()=>boundedBytes(req,5),/REQUEST_TOO_LARGE/);
 const small=new Request('http://localhost/upload',{method:'POST',body:'1234'});assert.equal((await boundedBytes(small,5)).toString(),'1234');
});
