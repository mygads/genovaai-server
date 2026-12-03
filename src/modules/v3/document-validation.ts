import {AppError} from './core';
export const MAX_UPLOAD=10*1024*1024;
export const MAX_TEXT=1_000_000;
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
