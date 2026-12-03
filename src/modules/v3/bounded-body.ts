import {AppError} from './core';
export async function boundedBytes(req:Request,max:number){
 const reader=req.body?.getReader();if(!reader)throw new AppError('INVALID_INPUT');
 const chunks:Uint8Array[]=[];let size=0;
 try{while(true){const item=await reader.read();if(item.done)break;size+=item.value.length;if(size>max){await reader.cancel();throw new AppError('REQUEST_TOO_LARGE',413);}chunks.push(item.value);}}
 finally{reader.releaseLock();}
 return Buffer.concat(chunks);
}
