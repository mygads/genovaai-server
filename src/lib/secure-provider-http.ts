import https from 'node:https';
import {lookup} from 'node:dns/promises';
import {isIP} from 'node:net';
import ipaddr from 'ipaddr.js';

export function publicAddress(value:string):boolean{
 try{return ipaddr.process(value).range()==='unicast';}catch{return false;}
}
export function providerUrl(value:string):URL{
 const url=new URL(value);
 if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash||(url.port&&url.port!=='443'))throw Error('Provider must use HTTPS on port 443 without credentials, query or fragment');
 const host=url.hostname.replace(/^\[|\]$/g,'').replace(/\.$/,'').toLowerCase();
 if(!host.includes('.')||host==='localhost'||host.endsWith('.local')||host.endsWith('.internal')||(isIP(host)&&!publicAddress(host)))throw Error('Provider hostname is not public');
 return url;
}
function abortable<T>(work:Promise<T>,signal:AbortSignal):Promise<T>{
 return new Promise((resolve,reject)=>{
  if(signal.aborted){reject(signal.reason);return;}
  const onAbort=()=>reject(signal.reason);
  signal.addEventListener('abort',onAbort,{once:true});
  work.then(resolve,reject).finally(()=>signal.removeEventListener('abort',onAbort));
 });
}
export async function secureProviderFetch(value:string,init:{method?:string;headers?:Record<string,string>;body?:string;signal?:AbortSignal}={}):Promise<Response>{
 const url=providerUrl(value),host=url.hostname.replace(/^\[|\]$/g,'');
 const deadline=AbortSignal.timeout(45000),signal=init.signal?AbortSignal.any([init.signal,deadline]):deadline;
 signal.throwIfAborted();
 const addresses=await abortable(lookup(host,{all:true}),AbortSignal.any([signal,AbortSignal.timeout(5000)]));
 if(!addresses.length||addresses.some(a=>!publicAddress(a.address)))throw Error('Provider resolves to a non-public address');
 const chosen=addresses[0];signal.throwIfAborted();
 return new Promise((resolve,reject)=>{
  const req=https.request(url,{method:init.method||'GET',headers:init.headers,agent:false,family:chosen.family,signal,lookup:(_host,options,callback)=>{
    if(typeof options==='object'&&options.all)callback(null,[chosen]);else callback(null,chosen.address,chosen.family);
  }},res=>{
   if((res.statusCode||0)>=300&&(res.statusCode||0)<400){res.destroy();reject(Error('Provider redirects are not permitted'));return;}
   const chunks:Buffer[]=[];let size=0;
   res.on('data',(chunk:Buffer)=>{size+=chunk.length;if(size>4*1024*1024){res.destroy(Error('Provider response too large'));return;}chunks.push(chunk);});
   res.on('error',reject);
   res.on('end',()=>resolve(new Response([204,205,304].includes(res.statusCode||0)?null:Buffer.concat(chunks),{status:res.statusCode||502,headers:{'content-type':String(res.headers['content-type']||'application/json'),'retry-after':String(res.headers['retry-after']||'')}})));
  });
  req.on('error',reject);req.end(init.body);
 });
}
