import https from 'node:https';
import {lookup} from 'node:dns/promises';
import {isIP} from 'node:net';
import ipaddr from 'ipaddr.js';

export function publicAddress(value: string): boolean {
  try { return ipaddr.process(value).range() === 'unicast'; } catch { return false; }
}
export function providerUrl(value: string): URL {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || (url.port && url.port !== '443')) throw new Error('Provider must use HTTPS on port 443 without credentials, query or fragment');
  const host = url.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase();
  if (!host.includes('.') || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal') || (isIP(host) && !publicAddress(host))) throw new Error('Provider hostname is not public');
  return url;
}
export async function secureProviderFetch(value: string, init: {method?:string; headers?:Record<string,string>; body?:string} = {}): Promise<Response> {
  const url = providerUrl(value);
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const addresses = await Promise.race([lookup(host, {all:true}), new Promise<never>((_,reject)=>{const timer=setTimeout(()=>reject(new Error('Provider DNS timeout')),5000);timer.unref();})]);
  if (!addresses.length || addresses.some(a => !publicAddress(a.address))) throw new Error('Provider resolves to a non-public address');
  const chosen = addresses[0];
  return new Promise((resolve,reject)=>{
    const req = https.request(url,{method:init.method || 'GET',headers:init.headers,agent:false,family:chosen.family,lookup:(_host,options,callback)=>{
      if (typeof options === 'object' && options.all) callback(null,[chosen]);
      else callback(null,chosen.address,chosen.family);
    }},res=>{
      if ((res.statusCode || 0) >= 300 && (res.statusCode || 0) < 400) {res.destroy();reject(new Error('Provider redirects are not permitted'));return;}
      const chunks:Buffer[]=[]; let size=0;
      res.on('data',(chunk:Buffer)=>{size+=chunk.length;if(size>4*1024*1024){res.destroy(new Error('Provider response too large'));return;} chunks.push(chunk);});
      res.on('error',reject);
      res.on('end',()=>resolve(new Response([204,205,304].includes(res.statusCode||0)?null:Buffer.concat(chunks),{status:res.statusCode||502,headers:{'content-type':String(res.headers['content-type']||'application/json'),'retry-after':String(res.headers['retry-after']||'')}})));
    });
    const timer=setTimeout(()=>req.destroy(new Error('Provider request timeout')),45000);
    req.on('error',reject);req.on('close',()=>clearTimeout(timer));
    req.end(init.body);
  });
}
