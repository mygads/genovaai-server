import test from 'node:test';
import assert from 'node:assert/strict';
import {NextRequest} from 'next/server';
import {proxy} from '../src/proxy';
import {retiredApi,retiredPage} from '../src/lib/retired-routes';
test('legacy routes cannot reopen when V3 configuration is missing or disabled',()=>{
 const previous=process.env.GENOVA_V3_ENABLED;
 try{for(const value of [undefined,'0','1']){
  if(value===undefined)delete process.env.GENOVA_V3_ENABLED;else process.env.GENOVA_V3_ENABLED=value;
  for(const route of ['/api/gateway/ask','/api/customer/genovaai/balance','/api/admin/genovaai/users','/api/payment','/api/auth/login','/api/auth/profile']){
   const r=proxy(new NextRequest('https://test.invalid'+route));assert.equal(r.status,410,route);assert.equal(r.headers.get('cache-control'),'no-store');
  }
  assert.equal(proxy(new NextRequest('https://test.invalid/dashboard')).status,307);
  assert.equal(retiredApi('/api/auth/register'),false);assert.equal(retiredApi('/api/v3/provider'),false);assert.equal(retiredApi('/api/auth/forgot-password'),false);assert.equal(retiredPage('/privacy'),false);
 }}finally{if(previous===undefined)delete process.env.GENOVA_V3_ENABLED;else process.env.GENOVA_V3_ENABLED=previous}
});
