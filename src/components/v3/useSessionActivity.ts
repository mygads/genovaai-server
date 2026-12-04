'use client';
import {useEffect,useRef} from 'react';
import type {Api} from './Operations';
type Activity={version:string;knowledgeRevision:number;pending:number};
export function useSessionActivity(api:Api,sessionId:string,accountId:string,activeHint:boolean,refresh:(id:string,knowledgeChanged:boolean)=>Promise<void>,onError:(e:unknown)=>void){
 const refreshRef=useRef(refresh),errorRef=useRef(onError),lastRef=useRef<{scope:string;value:Activity}|null>(null);
 useEffect(()=>{refreshRef.current=refresh;errorRef.current=onError},[refresh,onError]);
 useEffect(()=>{
  if(!sessionId||!accountId)return;
  const scope=accountId+':'+sessionId;
  let stopped=false,waiting=false,timer:ReturnType<typeof setTimeout>|undefined,last=lastRef.current?.scope===scope?lastRef.current.value:undefined,failures=0;
  function schedule(ms:number){if(!stopped){clearTimeout(timer);timer=setTimeout(poll,ms);}}
  async function poll(){
   if(stopped||waiting)return;
   if(document.hidden||!navigator.onLine){schedule(15000);return;}
   waiting=true;
   try{
    const next=await api<Activity>('sessions/'+sessionId+'/activity');
    if(stopped)return;
    if(!last||last.version!==next.version){await refreshRef.current(sessionId,!last||last.knowledgeRevision!==next.knowledgeRevision);if(stopped)return;last=next;lastRef.current={scope,value:next};}
    failures=0;schedule(next.pending>0||activeHint?1500:10000);
   }catch(e){
    if(stopped)return;failures++;if(failures===1)errorRef.current(e);
    schedule(Math.min(30000,1500*2**failures));
   }finally{waiting=false;}
  }
  function wake(){if(!document.hidden&&navigator.onLine&&!waiting){clearTimeout(timer);void poll();}}
  schedule(800);document.addEventListener('visibilitychange',wake);window.addEventListener('online',wake);
  return()=>{stopped=true;clearTimeout(timer);document.removeEventListener('visibilitychange',wake);window.removeEventListener('online',wake);};
 },[api,sessionId,accountId,activeHint]);
}
