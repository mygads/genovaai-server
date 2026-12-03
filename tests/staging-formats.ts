import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {createCanvas} from '@napi-rs/canvas';
import AdmZip from 'adm-zip';
const base='https://genova.genfity.my.id/api/v3/';
const users=JSON.parse(execFileSync('ssh',['-o','BatchMode=yes','home-server','cat ~/genova-v3-staging/private/accounts.json'],{encoding:'utf8',stdio:['ignore','pipe','pipe']}));
let token='',sid='',passed=0;
function check(label:string,ok:boolean){if(!ok)throw Error(label);console.log('PASS',label);passed++;}
async function req(route:string,method='GET',body?:unknown){
 const headers:Record<string,string>={};if(token)headers.Authorization='Bearer '+token;if(!(body instanceof FormData))headers['Content-Type']='application/json';
 const res=await fetch(base+route,{method,headers,body:body instanceof FormData?body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(20000)});
 const json=await res.json();if(!res.ok)throw Error(method+' '+route+': '+res.status+' '+json.error?.code);return json.data;
}
function pdf(image?:Buffer){
 const stream=image?'q 600 0 0 400 0 0 cm /Im0 Do Q':'BT /F1 20 Tf 72 320 Td (Warehouse fact table measures) Tj ET';
 const objects=image?[Buffer.from('<< /Type /Catalog /Pages 2 0 R >>'),Buffer.from('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'),Buffer.from('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 400] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>'),Buffer.concat([Buffer.from('<< /Type /XObject /Subtype /Image /Width 1200 /Height 800 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+image.length+' >>\nstream\n'),image,Buffer.from('\nendstream')]),Buffer.from('<< /Length '+Buffer.byteLength(stream)+' >>\nstream\n'+stream+'\nendstream')]:[Buffer.from('<< /Type /Catalog /Pages 2 0 R >>'),Buffer.from('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'),Buffer.from('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 400] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>'),Buffer.from('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'),Buffer.from('<< /Length '+Buffer.byteLength(stream)+' >>\nstream\n'+stream+'\nendstream')];
 let out=Buffer.from('%PDF-1.4\n'),offsets=[0];for(let i=0;i<objects.length;i++){offsets.push(out.length);out=Buffer.concat([out,Buffer.from((i+1)+' 0 obj\n'),objects[i],Buffer.from('\nendobj\n')]);}const xref=out.length;return Buffer.concat([out,Buffer.from('xref\n0 '+offsets.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(x=>String(x).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF')]);
}
function scan(){const c=createCanvas(1200,800),ctx=c.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,1200,800);ctx.fillStyle='black';ctx.font='bold 54px Arial';ctx.fillText('DATA WAREHOUSE',90,160);ctx.font='42px Arial';ctx.fillText('Fact table stores measurements.',90,280);ctx.fillText('Tabel fakta menyimpan ukuran.',90,380);return pdf(c.toBuffer('image/jpeg'));}
function ppt(){const z=new AdmZip();z.addFile('[Content_Types].xml',Buffer.from('<Types/>'));z.addFile('ppt/presentation.xml',Buffer.from('<p:presentation/>'));z.addFile('ppt/slides/slide1.xml',Buffer.from('<p:sld><a:t>PPTX dimensional modeling</a:t></p:sld>'));return z.toBuffer();}
function docx(){const z=new AdmZip();z.addFile('[Content_Types].xml',Buffer.from('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'));z.addFile('_rels/.rels',Buffer.from('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'));z.addFile('word/document.xml',Buffer.from('<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>DOCX dimensional modeling</w:t></w:r></w:p></w:body></w:document>'));return z.toBuffer();}
async function main(){
 const user=users[2];token=(await req('auth/login','POST',{email:user.email,password:user.password,client:'extension'})).accessToken;
 sid=(await req('sessions','POST',{name:'Format UAT '+randomUUID()})).id;
 try{
 const cases=[{name:'plain.txt',buffer:Buffer.from('TXT dimensional modeling'),expected:'TXT dimensional modeling'},{name:'notes.md',buffer:Buffer.from('# Markdown\nMD dimensional modeling'),expected:'MD dimensional modeling'},{name:'notes.docx',buffer:docx(),expected:'DOCX dimensional modeling'},{name:'slides.pptx',buffer:ppt(),expected:'PPTX dimensional modeling'},{name:'document.pdf',buffer:pdf(),expected:'Warehouse fact table measures'},{name:'scanned.pdf',buffer:scan(),expected:'Tabel fakta menyimpan ukuran'}];
 for(const item of cases){
 const form=new FormData();form.set('file',new File([new Uint8Array(item.buffer)],item.name));const doc=await req('sessions/'+sid+'/documents','POST',form);check(item.name+' accepted',doc.status==='queued');
 let result;for(let i=0;i<100;i++){const rows=await req('sessions/'+sid+'/documents');result=rows.find((d:{id:string})=>d.id===doc.id);if(['ready','failed'].includes(result.status))break;await new Promise(r=>setTimeout(r,1000));}
 if(result?.status!=='ready')throw Error(item.name+' '+result?.status+' '+result?.errorCode);
 check(item.name+' extracted by actual Docker worker',true);
 const skills=await req('sessions/'+sid+'/skills');const skill=skills.find((s:{section:{document:{id:string}}})=>s.section.document.id===doc.id);if(!skill)throw Error('Skill missing '+item.name);const detail=await req('sessions/'+sid+'/skills/'+skill.id);check(item.name+' source text and provenance',detail.markdown.toLowerCase().includes(item.expected.toLowerCase())&&(item.name!=='scanned.pdf'||detail.section.locator.includes('OCR')));
 }
 }finally{if(sid)await req('sessions/'+sid,'DELETE').catch(()=>{});if(token)await req('auth/logout','POST',{}).catch(()=>{});}
 console.log('FORMAT CHECKS PASSED:',passed);
}
main().catch(e=>{console.error(e instanceof Error?e.message:'Format UAT failed');process.exitCode=1;});
