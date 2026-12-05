import {pipeline,env} from '@huggingface/transformers';
import fs from 'node:fs';
import path from 'node:path';
import {performance} from 'node:perf_hooks';
const fixture=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
env.cacheDir=path.resolve('model-cache');env.allowRemoteModels=process.argv.includes('--download');
const started=performance.now();
const model=await pipeline('feature-extraction','onnx-community/gte-multilingual-base',{revision:'2edbf5e',dtype:'q8',device:'cpu',session_options:{intraOpNumThreads:2,interOpNumThreads:1}});
env.allowRemoteModels=false;
console.log(JSON.stringify({model:'gte-multilingual-base',loadMs:Math.round(performance.now()-started),rssMiB:Math.round(process.memoryUsage().rss/1048576)}));
const embed=async t=>Array.from((await model(t,{pooling:'mean',normalize:true})).data);
const dot=(a,b)=>a.reduce((n,x,i)=>n+x*b[i],0);
const vectors=[];for(const [title,body] of fixture)vectors.push({main:await embed(title+'\n'+body),title:await embed(title)});
const metrics={passage:{n:0,top1:0,recall5:0,mrr:0},multiview:{n:0,top1:0,recall5:0,mrr:0}},times=[];
for(let i=0;i<fixture.length;i++)for(const question of fixture[i][2]){
 const t=performance.now(),q=await embed('Represent this sentence for searching relevant passages: '+question);
 const scores=vectors.map((v,j)=>({j,passage:dot(q,v.main),multiview:.8*dot(q,v.main)+.2*dot(q,v.title)}));
 for(const [method,m] of Object.entries(metrics)){const rank=[...scores].sort((a,b)=>b[method]-a[method]).findIndex(s=>s.j===i)+1;m.n++;if(rank===1)m.top1++;if(rank<=5){m.recall5++;m.mrr+=1/rank;}}
 times.push(performance.now()-t);
}
for(const [method,m] of Object.entries(metrics))console.log(JSON.stringify({method,...m,mrr:m.mrr/m.n}));
console.log(JSON.stringify({queryP95Ms:Math.round(times.sort((a,b)=>a-b)[Math.ceil(.95*times.length)-1]),rssMiB:Math.round(process.memoryUsage().rss/1048576)}));
await model.dispose();