import test from 'node:test';
import assert from 'node:assert/strict';
import {publicAddress, providerUrl} from '../src/lib/secure-provider-http';
test('SSRF address filter rejects private, local, reserved and mapped addresses',()=>{
  for (const ip of ['127.0.0.1','10.0.0.1','172.16.0.1','192.168.0.1','169.254.169.254','100.64.0.1','0.0.0.0','::1','::ffff:127.0.0.1','fc00::1','fe80::1','224.0.0.1','192.0.2.1']) assert.equal(publicAddress(ip),false,ip);
  assert.equal(publicAddress('8.8.8.8'),true);
});
test('provider URL rejects credentials, non-HTTPS, local and arbitrary ports',()=>{
  for (const url of ['http://example.com','https://user:pass@example.com','https://localhost','https://127.0.0.1','https://2130706433','https://example.com:8080','https://example.com?secret=1','https://example.com#x','https://host.internal']) assert.throws(()=>providerUrl(url),url);
  assert.equal(providerUrl('https://api.example.com/v1').pathname,'/v1');
});
