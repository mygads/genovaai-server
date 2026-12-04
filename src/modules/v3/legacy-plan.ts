import {createHash} from 'node:crypto';
import {MAX_TEXT,MAX_UPLOAD} from './document-validation';
export type OldSession={id:string;userId:string;sessionId:string;sessionName:string;knowledgeFileIds:string[];knowledgeContext:string|null};
export type OldFile={id:string;userId:string;sessionId:string|null;fileName:string;extractedText:string|null;isActive:boolean};
export type ImportDocument={sourceId:string;userId:string;sessionId:string;name:string;text:string;sha256:string};
export type ImportSession={id:string;userId:string;name:string;documents:ImportDocument[]};
export type ImportPlan={sessions:ImportSession[];issues:Record<string,number>;preservedExtractCopies:number};
const digest=(s:string)=>createHash('sha256').update(s).digest('hex');
const legacyId=(owner:string,id:string)=>'legacy-'+digest(owner+'\0'+id).slice(0,48);
export function planLegacy(sessions:OldSession[],files:OldFile[]):ImportPlan{
 const issues:Record<string,number>={},issue=(code:string)=>{issues[code]=(issues[code]||0)+1};
 const targets=new Map<string,ImportSession>(),fileMap=new Map(files.map(f=>[f.id,f])),refs=new Map<string,Set<string>>();
 for(const s of sessions){
  targets.set(s.id,{id:legacyId(s.userId,s.id),userId:s.userId,name:('Legacy: '+(s.sessionName.trim()||'Session')).slice(0,100),documents:[]});
  for(const id of new Set(s.knowledgeFileIds)){
   const f=fileMap.get(id);
   if(!f){issue('missing_file_link');continue}
   if(f.userId!==s.userId){issue('cross_owner_link');continue}
   if(!refs.has(id))refs.set(id,new Set());refs.get(id)!.add(s.id);
  }
 }
 let preservedExtractCopies=0;
 function add(s:ImportSession,sourceId:string,name:string,text:string){
  const data=text.trim();if(!data){issue('empty_extracted_text');return}
  if(data.length>MAX_TEXT||Buffer.byteLength(data,'utf8')>MAX_UPLOAD){issue('text_over_limit');return}
  const sha256=digest(data);
  if(s.documents.some(x=>x.sha256===sha256)){issue('duplicate_content');return}
  s.documents.push({sourceId,userId:s.userId,sessionId:s.id,name:('Legacy extracted - '+name.replace(/[\x00-\x1f\x7f/\\]/g,'_')).slice(0,190)+'.txt',text:data,sha256});
  preservedExtractCopies++;
 }
 for(const s of sessions)if(s.knowledgeContext?.trim())add(targets.get(s.id)!,'context:'+s.id,'session notes',s.knowledgeContext);
 for(const f of files){
  if(!f.isActive){issue('inactive_file_preserved_legacy');continue}
  const links=new Set(refs.get(f.id)||[]);
  if(f.sessionId){
   const matching=sessions.filter(s=>s.userId===f.userId&&(s.id===f.sessionId||s.sessionId===f.sessionId));
   if(matching.length!==1){issue(matching.length?'ambiguous_session_reference':'unresolved_session_reference');continue}
   links.add(matching[0].id);
  }
  if(links.size!==1){issue(links.size?'ambiguous_multiple_sessions':'unassigned_file');continue}
  const target=targets.get([...links][0])!;
  if(target.userId!==f.userId)throw Error('Owner mapping invariant');
  add(target,f.id,f.fileName,f.extractedText||'');
 }
 return {sessions:[...targets.values()],issues,preservedExtractCopies};
}
