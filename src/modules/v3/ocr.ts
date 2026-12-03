import {copyFile,mkdtemp,rm} from 'node:fs/promises';
import {createRequire} from 'node:module';
import path from 'node:path';
import os from 'node:os';
import {createWorker,OEM,type Worker} from 'tesseract.js';
import {imageSize} from 'image-size';
import type {PDFParse} from 'pdf-parse';
import {AppError} from './core';
const requireLocal=createRequire(path.join(process.cwd(),'package.json'));
export const OCR_MAX_PAGES=12;
function timed<T>(work:Promise<T>,ms:number):Promise<T>{
 let timer:ReturnType<typeof setTimeout>;
 return Promise.race([work,new Promise<T>((_,reject)=>{timer=setTimeout(()=>reject(new AppError('OCR_TIMEOUT',422)),ms);})]).finally(()=>clearTimeout(timer!));
}
async function withOcr<T>(fn:(worker:Worker,deadline:()=>number)=>Promise<T>){
 const dir=await mkdtemp(path.join(os.tmpdir(),'genova-ocr-'));
 const start=Date.now(),deadline=()=>Math.max(1,100000-(Date.now()-start));
 let worker:Worker|undefined,pending:Promise<Worker>|undefined;
 try{
  await Promise.all(['eng','ind'].map(async code=>{
   const folder=path.dirname(requireLocal.resolve('@tesseract.js-data/'+code+'/package.json'));
   await copyFile(path.join(folder,'4.0.0_best_int',code+'.traineddata.gz'),path.join(dir,code+'.traineddata.gz'));
  }));
  pending=createWorker(['eng','ind'],OEM.LSTM_ONLY,{langPath:dir,cacheMethod:'none',gzip:true,errorHandler:()=>{}});
  worker=await timed(pending,Math.min(30000,deadline()));
  return await fn(worker,deadline);
 }catch(e){if(!worker&&pending)void pending.then(w=>w.terminate()).catch(()=>{});if(e instanceof AppError)throw e;throw new AppError('OCR_FAILED',422);}
 finally{if(worker)await worker.terminate();await rm(dir,{recursive:true,force:true});}
}
async function readImage(worker:Worker,data:Buffer,deadline:()=>number){
 let dim;try{dim=imageSize(data);}catch{throw new AppError('INVALID_IMAGE',422);}
 if(!dim.width||!dim.height||dim.width*dim.height>10_000_000||!['png','jpg','webp'].includes(dim.type||''))throw new AppError('OCR_IMAGE_LIMIT',422);
 const result=await timed(worker.recognize(data),deadline());
 const text=result.data.text.trim();
 if(text.length<3||result.data.confidence<35)throw new AppError('OCR_TEXT_UNCERTAIN',422);
 return text;
}
export async function recognizeScannedPages(parser:PDFParse,pages:number[]){
 if(pages.length>OCR_MAX_PAGES)throw new AppError('OCR_PAGE_LIMIT',422);
 return withOcr(async(worker,deadline)=>{
  const result=new Map<number,string>();
  for(const num of pages){
   const shot=await timed(parser.getScreenshot({partial:[num],desiredWidth:1600,imageBuffer:true,imageDataUrl:false}),deadline());
   const page=shot.pages[0];
   if(!page?.data?.length||page.width*page.height>10_000_000)throw new AppError('OCR_IMAGE_LIMIT',422);
   result.set(num,await readImage(worker,Buffer.from(page.data),deadline));
  }
  return result;
 });
}
export async function recognizeStudyImage(image:string){
 const match=image.match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/);
 if(!match)throw new AppError('INVALID_IMAGE',422);
 const buffer=Buffer.from(match[2],'base64');
 if(!buffer.length||buffer.length>1500000)throw new AppError('OCR_IMAGE_LIMIT',422);
 return withOcr((worker,deadline)=>readImage(worker,buffer,deadline));
}
