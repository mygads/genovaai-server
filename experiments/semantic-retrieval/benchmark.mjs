import {pipeline,env} from '@huggingface/transformers';
import fs from 'node:fs';
import path from 'node:path';
import {performance} from 'node:perf_hooks';
const raw=fs.readFileSync(path.resolve('../../tests/retrieval-challenge.ts'),'utf8');
const fixture=[...raw.matchAll(/\{title:'([^']*)',text:'([^']*)',q:\['([^']*)','([^']*)'\]\}/g)].map(m=>({title:m[1],text:m[2],q:[m[3],m[4]]}));
if(fixture.length!==12)throw Error('Expected twelve fixtures');
env.cacheDir=path.resolve('model-cache');
const start=performance.now();
const embed=await pipeline('feature-extraction','Xenova/multilingual-e5-small',{revision:'761b726',dtype:'q8',device:'cpu',session_options:{intraOpNumThreads:2,interOpNumThreads:1}});
env.allowRemoteModels=false;
console.log('Local embedding model loaded; ms='+Math.round(performance.now()-start)+'; RSS MiB='+Math.round(process.memoryUsage().rss/1048576));
async function vector(text){const out=await embed(text,{pooling:'mean',normalize:true});return Array.from(out.data);}
const passages=[];
for(const f of fixture)passages.push(await vector('passage: '+f.title+'\n'+f.text));
const dot=(a,b)=>a.reduce((v,x,i)=>v+x*b[i],0);
for(const group of [0,1]){
 let top1=0,top5=0,mrr=0;const misses=[],latencies=[];
 for(let i=0;i<fixture.length;i++){
  const start=performance.now(),q=await vector('query: '+fixture[i].q[group]),r=passages.map((p,index)=>({index,score:dot(q,p)})).sort((a,b)=>b.score-a.score);
  latencies.push(performance.now()-start);const rank=r.findIndex(x=>x.index===i)+1;
  if(rank===1)top1++;if(rank<=5){top5++;mrr+=1/rank;}else misses.push(fixture[i].title);
 }
 console.log(JSON.stringify({group:group?'cross-language paraphrase':'lexical paraphrase',top1,recallAt5:top5,questions:fixture.length,mrr:mrr/fixture.length,queryP95Ms:Math.round([...latencies].sort((a,b)=>a-b).at(-1)),rssMiB:Math.round(process.memoryUsage().rss/1048576),misses}));
}
await embed.dispose();
