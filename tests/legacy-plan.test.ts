import test from 'node:test';
import assert from 'node:assert/strict';
import {planLegacy,type OldSession,type OldFile} from '../src/modules/v3/legacy-plan';
const s=(id:string,userId:string,links:string[]=[]):OldSession=>({id,userId,sessionId:'external-'+id,sessionName:id,knowledgeContext:null,knowledgeFileIds:links});
const f=(id:string,userId:string,sessionId:string|null,text='Synthetic source material'):OldFile=>({id,userId,sessionId,fileName:id+'.pdf',extractedText:text,isActive:true});
test('legacy migration plan never crosses owners or silently resolves ambiguous references',()=>{
 const sessions=[s('s1','u1',['a','b','foreign','missing']),s('s2','u1',['b']),s('s3','u2',['foreign'])];
 const files=[f('a','u1','external-s1'),f('b','u1',null),f('foreign','u2','s3'),f('bad','u1','external-s3'),f('unassigned','u1',null),f('empty','u1','s2','')];
 const a=planLegacy(sessions,files),b=planLegacy(sessions,files);
 assert.deepEqual(a,b);assert.equal(a.sessions.length,3);assert.equal(a.preservedExtractCopies,2);
 assert.equal(a.issues.cross_owner_link,1);assert.equal(a.issues.missing_file_link,1);assert.equal(a.issues.ambiguous_multiple_sessions,1);assert.equal(a.issues.unresolved_session_reference,1);assert.equal(a.issues.unassigned_file,1);assert.equal(a.issues.empty_extracted_text,1);
 for(const target of a.sessions)assert.ok(target.documents.every(d=>d.userId===target.userId&&d.sessionId===target.id&&d.name.endsWith('.txt')));
 assert.equal(a.sessions[0].documents[0].sourceId,'a');assert.equal(a.sessions[2].documents[0].sourceId,'foreign');
});
test('legacy notes are data, content copies are deduplicated within one session only',()=>{
 const a={...s('s1','u1',['a','b']),knowledgeContext:'Same notes'},b=s('s2','u1',['c']);
 const p=planLegacy([a,b],[f('a','u1','s1','Same notes'),f('b','u1','s1','Same notes'),f('c','u1','s2','Same notes')]);
 assert.equal(p.preservedExtractCopies,2);assert.equal(p.issues.duplicate_content,2);assert.equal(p.sessions[0].documents[0].sourceId,'context:s1');assert.notEqual(p.sessions[0].id,p.sessions[1].id);
});
