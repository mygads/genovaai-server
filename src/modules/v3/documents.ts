import {AppError} from './core';
import AdmZip from 'adm-zip';
import {PDFParse} from 'pdf-parse';
import mammoth from 'mammoth';

export const MAX_UPLOAD=10*1024*1024;
export const MAX_TEXT=1_000_000;
export type Section={locator:string;title:string;text:string;ordinal:number};
export function detectDocument(name:string,buffer:Buffer){
  const ext=name.toLowerCase().split('.').at(-1);
  if(!ext||!['txt','md','pdf','docx','pptx'].includes(ext))throw new AppError('UNSUPPORTED_DOCUMENT',415);
  if(!buffer.length||buffer.length>MAX_UPLOAD)throw new AppError('DOCUMENT_SIZE_LIMIT',413);
  if(ext==='pdf'&&!buffer.subarray(0,5).equals(Buffer.from('%PDF-')))throw new AppError('DOCUMENT_SIGNATURE_MISMATCH',415);
  if(['docx','pptx'].includes(ext)&&!buffer.subarray(0,4).equals(Buffer.from([80,75,3,4])))throw new AppError('DOCUMENT_SIGNATURE_MISMATCH',415);
  if(['txt','md'].includes(ext)){
    try{const text=new TextDecoder('utf-8',{fatal:true}).decode(buffer);if(text.includes('\0'))throw Error('binary');}
    catch{throw new AppError('INVALID_TEXT_ENCODING',415);}
  }
  return ext;
}
function validateArchive(buffer:Buffer,required:string){
  let zip:AdmZip;
  try{zip=new AdmZip(buffer);}catch{throw new AppError('INVALID_ARCHIVE',415);}
  const entries=zip.getEntries();
  let total=0;
  if(entries.length>3000)throw new AppError('ARCHIVE_LIMIT',413);
  for(const e of entries){
    const name=e.entryName.replace(/\\/g,'/');
    if(name.startsWith('/')||/^[a-z]:/i.test(name)||name.split('/').includes('..'))throw new AppError('INVALID_ARCHIVE',415);
    total+=e.header.size;
    if(e.header.size>20*1024*1024||total>60*1024*1024||e.header.size>Math.max(1,e.header.compressedSize)*300)throw new AppError('ARCHIVE_LIMIT',413);
  }
  if(!zip.getEntry('[Content_Types].xml')||!zip.getEntry(required))throw new AppError('DOCUMENT_SIGNATURE_MISMATCH',415);
  return zip;
}
export function chunkSections(raw:Array<{locator:string;text:string;title?:string}>):Section[]{
  const result:Section[]=[];let total=0;
  for(const part of raw){
    const text=part.text.replace(/\r\n?/g,'\n').replace(/\u0000/g,'').trim();
    total+=text.length;if(total>MAX_TEXT)throw new AppError('DOCUMENT_TEXT_LIMIT',413);
    let start=0;
    while(start<text.length){
      let end=Math.min(start+5000,text.length);
      if(end<text.length){const next=text.lastIndexOf('\n',end);if(next>start+2500)end=next;}
      const chunk=text.slice(start,end).trim();
      if(chunk)result.push({locator:part.locator,title:(part.title||chunk.split('\n')[0]).slice(0,150),text:chunk,ordinal:result.length+1});
      if(end===text.length)break;
      start=Math.max(start+1,end-200);
    }
  }
  if(!result.length)throw new AppError('NO_TEXT_OCR_REQUIRED',422);
  if(result.length>500)throw new AppError('DOCUMENT_SECTION_LIMIT',413);
  return result;
}
function xmlText(xml:string){
  return [...xml.matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/g)].map(m=>m[1].replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g,(_,v:string)=>{
    if(v[0]==='#'){const n=v[1]==='x'?parseInt(v.slice(2),16):parseInt(v.slice(1),10);return n>=0&&n<=0x10ffff?String.fromCodePoint(n):'';}
    return ({amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"} as Record<string,string>)[v]||'';
  })).join('\n');
}
export async function extract(name:string,buffer:Buffer):Promise<Section[]>{
  const type=detectDocument(name,buffer);
  if(type==='txt'||type==='md'){
    const text=new TextDecoder('utf-8',{fatal:true}).decode(buffer);
    // Keep heading hierarchy and source offsets; untrusted content remains data.
    const parts=text.split(/(?=^#{1,6}\s)/m);
    return chunkSections(parts.map((text,i)=>({locator:'Text section '+(i+1),text})));
  }
  if(type==='pdf'){
    const parser=new PDFParse({data:buffer});
    try{
      const info=await parser.getInfo();
      if(info.total>200)throw new AppError('DOCUMENT_PAGE_LIMIT',413);
      const value=await parser.getText();
      const missing=value.pages.filter(p=>!p.text.trim()).map(p=>p.num);
      const ocr=missing.length?await (await import('./ocr')).recognizeScannedPages(parser,missing):new Map<number,string>();
      return chunkSections(value.pages.map(p=>({locator:'Page '+p.num+(ocr.has(p.num)?' (OCR)':''),text:ocr.get(p.num)||p.text})));
    }finally{await parser.destroy();}
  }
  if(type==='docx'){
    validateArchive(buffer,'word/document.xml');
    const data=await mammoth.extractRawText({buffer});
    return chunkSections([{locator:'Document text',text:data.value}]);
  }
  const zip=validateArchive(buffer,'ppt/presentation.xml');
  const slides=zip.getEntries().filter(e=>/^ppt\/slides\/slide\d+\.xml$/.test(e.entryName)).sort((a,b)=>Number(a.entryName.match(/slide(\d+)/)?.[1])-Number(b.entryName.match(/slide(\d+)/)?.[1]));
  if(slides.length>200)throw new AppError('DOCUMENT_PAGE_LIMIT',413);
  return chunkSections(slides.map(e=>({locator:'Slide '+e.entryName.match(/slide(\d+)/)?.[1],text:xmlText(e.getData().toString('utf8'))})));
}
export function compileSkill(section:Section,documentName:string,sourceId:string){
  const name=section.title.slice(0,100)||'Study material';
  const stop=new Set(['yang','dengan','untuk','dalam','dari','pada','adalah','atau','sebagai','juga','this','that','with','from','have','which','their','there','about','will']);
  const words=(section.title+' '+section.title+' '+section.text).toLowerCase().match(/[\p{L}\p{N}]{4,}/gu)||[];
  const counts=new Map<string,number>();for(const w of words)if(!stop.has(w))counts.set(w,(counts.get(w)||0)+1);
  const keywords=[...counts].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])).slice(0,18).map(([w])=>w);
  const description=('Study reference for '+name+' ('+documentName+'; '+section.locator+'). Topics: '+keywords.slice(0,8).join(', ')).slice(0,1000);
  // JSON-quoted YAML scalar values prevent injected front matter.
  const metadata=['---','name: '+JSON.stringify(name),'description: '+JSON.stringify(description),'version: 2','source_id: '+JSON.stringify(sourceId),'keywords: '+JSON.stringify(keywords),'---'].join('\n');
  return {name,description,version:2,markdown:metadata+'\n\n# Source material\n\n'+section.text};
}
