import {pipeline,env} from '@huggingface/transformers';
import fs from 'node:fs';import path from 'node:path';import {performance} from 'node:perf_hooks';
const fixture=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
if(fixture.length<40)throw Error('At least 40 topics required');
env.cacheDir=path.resolve('model-cache');env.allowRemoteModels=false;
const embed=await pipeline('feature-extraction','Xenova/multilingual-e5-small',{revision:'761b726',dtype:'q8',device:'cpu',session_options:{intraOpNumThreads:2,interOpNumThreads:1}});
async function vector(t){const x=await embed(t,{pooling:'mean',normalize:true});return Array.from(x.data)}
const words=t=>new Set((t.toLowerCase().match(/[\p{L}\p{N}]{2,}/gu)||[]).filter(w=>!['the','and','of','in','to','a','yang','dan','di','ke','dengan','untuk','dari','pada'].includes(w)));
const dot=(a,b)=>a.reduce((n,x,i)=>n+x*b[i],0);
const passages=[];for(const [title,text] of fixture)passages.push({main:await vector('passage: '+title+'\n'+text),title:await vector('passage: '+title),lex:words(title+' '+text)});
const results=Object.fromEntries(['lexical','e5','multi_view','hybrid'].map(k=>[k,{n:0,top1:0,recall5:0,mrr:0,misses:[]} ]));const timings=[];
for(let i=0;i<fixture.length;i++)for(const q of fixture[i][2]){const start=performance.now(),v=await vector('query: '+q),qw=words(q);const rows=passages.map((p,j)=>({j,lexical:[...qw].filter(w=>p.lex.has(w)).length/Math.max(1,qw.size),e5:dot(v,p.main),multi_view:0.8*dot(v,p.main)+0.2*dot(v,p.title)}));const lexRank=[...rows].sort((a,b)=>b.lexical-a.lexical);const semRank=[...rows].sort((a,b)=>b.multi_view-a.multi_view);for(const x of rows)x.hybrid=1/(20+semRank.findIndex(r=>r.j===x.j)+1)+(x.lexical>0?0.2/(20+lexRank.findIndex(r=>r.j===x.j)+1):0);for(const [name,result] of Object.entries(results)){const ranked=[...rows].filter(x=>name!=='lexical'||x.lexical>0).sort((a,b)=>b[name]-a[name]);const rank=ranked.findIndex(x=>x.j===i)+1;result.n++;if(rank===1)result.top1++;if(rank&&rank<=5){result.recall5++;result.mrr+=1/rank}else result.misses.push({topic:fixture[i][0],query:q});}timings.push(performance.now()-start)}
for(const [name,r] of Object.entries(results)){r.mrr=Number((r.mrr/r.n).toFixed(4));console.log(JSON.stringify({name,...r}));}
console.log(JSON.stringify({queryP95Ms:Math.round(timings.sort((a,b)=>a-b)[Math.ceil(timings.length*.95)-1]),rssMiB:Math.round(process.memoryUsage().rss/1048576)}));await embed.dispose();