import {randomUUID} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {performance} from 'node:perf_hooks';
import {chromium} from '@playwright/test';
const BASE='https://genova.genfity.my.id', providerBase='https://ai.sumopod.com/v1';
const models=['deepseek-v4.1-flash-1017','glm-5.3-flash'];
const key=process.env.GENOVA_LIVE_TEST_KEY;
if(!key)throw Error('GENOVA_LIVE_TEST_KEY required for authorized paid test');
const run=randomUUID(),out='test-results/live-provider-'+run;
const note=`# Warehouse practice reference
A fact table stores measures and foreign keys to dimension tables. A dimension table describes entities such as products and dates.
A star schema connects a central fact table directly to dimension tables. A slowly changing dimension type 2 preserves history by creating a new row with a new surrogate key.
OLAP roll-up aggregates at a higher level, while drill-down moves to finer detail.
For synthetic warehouse AZURE-17, the approved sales target is 731 units and the inventory alert threshold is 43 units. Warehouse AZURE-17 is managed by the Cedar team.
The fictional training dataset uses cycle identifier MINT-824.
`;
type Q={id:string;question:string;expected:string;scope:'grounded'|'general'|'abstain'|'image';imageData?:string};
const questions:Q[]=[
{id:'g01',scope:'grounded',question:'What is stored in a fact table? A. Measures and foreign keys B. User passwords C. Only descriptions D. CSS rules',expected:'A'},
{id:'g02',scope:'grounded',question:'Apa yang dilakukan slowly changing dimension type 2? A. Menghapus seluruh data B. Membuat baris baru dengan surrogate key baru C. Menghapus sejarah D. Menimpa semua sejarah',expected:'B'},
{id:'g03',scope:'grounded',question:'Which operation aggregates data at a higher level? A. Drill-down B. Slice C. Roll-up D. Insert',expected:'C'},
{id:'g04',scope:'grounded',question:'According to the synthetic AZURE-17 warehouse note, what is the approved sales target? A. 43 B. 730 C. 824 D. 731',expected:'D'},
{id:'g05',scope:'grounded',question:'Berapa inventory alert threshold untuk AZURE-17? A. 43 B. 731 C. 17 D. 824',expected:'A'},
{id:'g06',scope:'grounded',question:'Which team manages AZURE-17 according to the note? A. Oak B. Cedar C. Pine D. Birch',expected:'B'},
{id:'g07',scope:'grounded',question:'Which cycle identifier is specified in the fictional training dataset? A. MINT-248 B. MINT-842 C. MINT-824 D. MINT-428',expected:'C'},
{id:'n01',scope:'general',question:'Which SQL clause groups rows for aggregate functions? A. ORDER BY B. WHERE C. DISTINCT D. GROUP BY',expected:'D'},
{id:'n02',scope:'general',question:'Which HTTP status means a request was unauthorized due to missing valid authentication? A. 401 B. 404 C. 201 D. 500',expected:'A'},
{id:'n03',scope:'general',question:'What is the result of 17 times 6 minus 9? A. 102 B. 93 C. 111 D. 99',expected:'B'},
{id:'n04',scope:'general',question:'Which property makes a database transaction all-or-nothing? A. Durability B. Isolation C. Atomicity D. Consistency',expected:'C'},
{id:'n05',scope:'general',question:'What is the binary representation of decimal 13? A. 1011 B. 1110 C. 1100 D. 1101',expected:'D'},
{id:'a01',scope:'abstain',question:'What is the CEO name of the fictional company in this empty session? A. Jane B. Alex C. Sam D. Taylor',expected:'ABSTAIN'},
{id:'a02',scope:'abstain',question:'What is the AZURE-17 training warehouse cycle identifier? A. MINT-824 B. MINT-777 C. MINT-009 D. MINT-111',expected:'ABSTAIN'}
];
const wait=(ms:number)=>new Promise(r=>setTimeout(r,ms));
let access='',refresh='';
const report:{run:string;startedAt:string;provider:string;rows:any[];events:any[]}={run,startedAt:new Date().toISOString(),provider:providerBase,rows:[],events:[]};
async function save(){await mkdir(out,{recursive:true});await writeFile(out+'/report.json',JSON.stringify(report,null,2));}
class HttpFailure extends Error{constructor(public status:number,public code:string){super(code)}}
async function raw(path:string,method='GET',body?:unknown,token=access){
 const headers:Record<string,string>={origin:BASE};if(token)headers.Authorization='Bearer '+token;
 let payload:BodyInit|undefined;
 if(body instanceof FormData)payload=body;else if(body!==undefined){headers['Content-Type']='application/json';payload=JSON.stringify(body)}
 const response=await fetch(BASE+path,{method,headers,body:payload,redirect:'error',signal:AbortSignal.timeout(65000)});
 const j=await response.json().catch(()=>({}));
 if(!response.ok)throw new HttpFailure(response.status,j.error?.code||'HTTP_'+response.status);
 return j.data??j;
}
async function api(path:string,method='GET',body?:unknown){
 try{return await raw('/api/v3/'+path,method,body)}
 catch(e){if(!(e instanceof HttpFailure&&e.status===401&&refresh))throw e;const n=await raw('/api/v3/auth/refresh','POST',{client:'extension',refreshToken:refresh},'');access=n.accessToken;refresh=n.refreshToken;return raw('/api/v3/'+path,method,body)}
}
async function until(path:string,done:(x:any)=>boolean,ms=190000){const start=Date.now();for(;;){const x=await api(path);if(done(x))return x;if(Date.now()-start>ms)throw Error('UAT_WAIT_TIMEOUT');await wait(1200)}}
async function main(){
 await save();const email='live-model-uat-'+run+'@example.invalid',password=randomUUID();const sessions:string[]=[];
 try{
  await raw('/api/auth/register','POST',{name:'Live model evaluation fixture',email,password},'');
  const auth=await raw('/api/v3/auth/login','POST',{client:'extension',email,password},'');access=auth.accessToken;refresh=auth.refreshToken;
  console.log('PASS registered and logged in dedicated synthetic staging account');
  const discovered=await api('provider/models','POST',{baseUrl:providerBase,apiKey:key});
  for(const model of models)if(!discovered.some((x:any)=>x.id===model))throw Error('MODEL_NOT_LISTED');
  console.log('PASS application discovers both authorized models');
  const session=async(name:string,knowledgeMode:string)=>{const x=await api('sessions','POST',{name,knowledgeMode});sessions.push(x.id);return x.id};
  const grounded=await session('Live benchmark grounded','knowledge_only'),general=await session('Live benchmark general','knowledge_first'),empty=await session('Live benchmark empty','knowledge_only');
  const form=new FormData();form.append('file',new Blob([note],{type:'text/markdown'}),'warehouse-fixture.md');
  const doc=await api('sessions/'+grounded+'/documents','POST',form);
  const docs=await until('sessions/'+grounded+'/documents',x=>x.some((v:any)=>v.id===doc.id&&['ready','failed'].includes(v.status)));
  if(docs.find((x:any)=>x.id===doc.id).status!=='ready')throw Error('INGESTION_FAILED');
  if((await api('sessions/'+empty+'/skills')).length)throw Error('SESSION_LEAK');
  console.log('PASS knowledge ingestion and empty-session isolation');
  const browser=await chromium.launch({headless:true,executablePath:process.env.V3_CHROMIUM_PATH});
  try{const page=await browser.newPage({viewport:{width:900,height:360}});await page.setContent('<main style="padding:32px;font:30px Arial;color:#000;background:#fff"><p>Practice question: What does SQL stand for?</p><p>A. Structured Query Language</p><p>B. Simple Query List</p><p>C. Sequential Queue Logic</p><p>D. Standard Quick Link</p></main>');const img=await page.screenshot({type:'png'});questions.push({id:'img01',scope:'image',question:'Read the practice question from the attached image. Choose the correct option.',expected:'A',imageData:'data:image/png;base64,'+img.toString('base64')})}finally{await browser.close()}
  for(const model of models){
   try{
    const t=performance.now();const config=await api('provider','PUT',{baseUrl:providerBase,apiKey:key,model,vision:false});
    if(config.model!==model||config.vision!==false||'apiKey' in config||'apiKeyCipher' in config)throw Error('PROVIDER_METADATA_INVALID');
    report.events.push({model,stage:'probe-save',status:'passed',ms:Math.round(performance.now()-t)});console.log('PASS '+model+' test and encrypted config saved');
   }catch(e){report.events.push({model,stage:'probe-save',status:'failed',error:e instanceof Error?e.message:'unknown'});console.log('FAIL '+model+' probe '+(e instanceof Error?e.message:'unknown'));await save();continue}
   for(const q of questions){
    const start=performance.now(),sid=q.scope==='grounded'?grounded:q.scope==='abstain'?empty:general;
    const row:any={model,id:q.id,scope:q.scope,expected:q.expected};
    try{
     const req=await api('sessions/'+sid+'/requests','POST',{question:q.question+' For the answer field, give only the correct option letter A, B, C or D, unless the supplied evidence is insufficient. Explain separately.',mode:'auto',idempotencyKey:randomUUID(),...(q.imageData?{imageData:q.imageData}:{})});
     const result=await until('sessions/'+sid+'/requests/'+req.id,x=>['completed','failed','cancelled'].includes(x.status));
     const a=result.answer;const actual=String(a?.answer||'').trim().match(/^\s*(?:\*\*)?([A-D])(?:\*\*)?(?:\s|[.)\-:]|$)/i)?.[1]?.toUpperCase()||'';
     const abstained=a?.evidenceStatus==='insufficient_context';
     Object.assign(row,{status:result.status,errorCode:result.errorCode||null,actual:abstained?'ABSTAIN':actual,correct:result.status==='completed'&&(q.expected==='ABSTAIN'?abstained:!abstained&&actual===q.expected),evidence:a?.evidenceStatus||null,verification:a?.verificationStatus||null,citations:a?.citations?.length||0,grounded:q.scope==='grounded'&&a?.evidenceStatus==='source_supported'&&a?.citations?.length>0,ocr:q.scope==='image'&&String(a?.explanation||'').includes('local OCR'),modelCalls:result.llmAttempts,usageReports:result.usageReports,reportedTokens:result.totalTokens});
    }catch(e){Object.assign(row,{status:'error',errorCode:e instanceof Error?e.message:'unknown',correct:false})}
    row.durationMs=Math.round(performance.now()-start);report.rows.push(row);await save();console.log(JSON.stringify(row));
    if(row.errorCode==='PROVIDER_AUTH_FAILED'||row.errorCode==='PROVIDER_RATE_LIMITED'){console.log('Stopping this model after provider authentication/rate failure');break}
   }
  }
 }finally{
  if(access){try{await api('provider','DELETE');console.log('PASS removed test BYOK config')}catch{console.log('WARN test provider cleanup requires review')}
  for(const sid of sessions){try{await api('sessions/'+sid,'DELETE')}catch{}}
  try{await api('auth/logout','POST',{})}catch{}}
  await save();
 }
 for(const model of models){const rows=report.rows.filter(x=>x.model===model),scored=rows.filter(x=>x.scope!=='abstain');const d=rows.map(x=>x.durationMs).sort((a,b)=>a-b);console.log(JSON.stringify({model,attempted:rows.length,planned:questions.length,correct:rows.filter(x=>x.correct).length,objectiveCorrect:scored.filter(x=>x.correct).length,objectiveTotal:scored.length,groundedCorrect:rows.filter(x=>x.scope==='grounded'&&x.correct&&x.grounded).length,groundedTotal:rows.filter(x=>x.scope==='grounded').length,abstentionCorrect:rows.filter(x=>x.scope==='abstain'&&x.correct).length,p50Ms:d[Math.ceil(d.length*.5)-1],p95Ms:d[Math.ceil(d.length*.95)-1],knownTokens:rows.reduce((s,x)=>s+(x.reportedTokens||0),0),usageReports:rows.reduce((s,x)=>s+(x.usageReports||0),0)}))}
 console.log('Evidence: '+out+'/report.json');
}
main().catch(async e=>{console.error('LIVE UAT FAILED: '+(e instanceof Error?e.message:'unknown'));await save();process.exitCode=1});
