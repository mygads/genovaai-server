import test from 'node:test';
import assert from 'node:assert/strict';
import {calculateExpression} from '../src/modules/v3/calculator';
import {solve} from '../src/modules/v3/agent';
test('exact arithmetic observes precedence, parentheses, signed values and decimal fractions',()=>{
 for(const [q,a] of [['Berapa hasil 12+5*3?','27'],['hitung (12+5)*3','51'],['0.1 + 0.2','0.3'],['-2 * (3+4)','-14'],['1/3','1/3'],['1/8','0.125'],['-1/4','-0.25']])assert.equal(calculateExpression(q)?.answer,a,q);
 for(const q of ['calculate 1/0','1 2+3','2(3+4)','Which answer: 2+3? A. 4 B. 5','how many apples is 2+3','2+3; console.log(1)','123456789012345678901234567890123456789+1'])assert.equal(calculateExpression(q),null,q);
});
test('knowledge-first exact expression does not use a provider; knowledge-only still requires sources',async()=>{
 const p={baseUrl:'https://not-used.invalid',apiKey:'unused',model:'unused'};
 const result=await solve(p,'calculate 6/4',null,'knowledge_first','auto',[],async()=>{});
 assert.equal(result.answer,'1.5');assert.equal(result.llmCalls,0);assert.equal(result.verificationStatus,'deterministic');
 const blocked=await solve(p,'calculate 6/4',null,'knowledge_only','auto',[],async()=>{});
 assert.equal(blocked.evidenceStatus,'insufficient_context');
});
