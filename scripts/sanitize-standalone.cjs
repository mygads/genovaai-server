// Next.js tracing may include local .env, uploads and test data. Never ship these.
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve('.next','standalone');
if(!fs.existsSync(path.join(root,'server.js')))throw Error('Standalone build missing');
const privateNames=new Set(['uploads','.genova-v3','test-results','tests','.git']);
for(const entry of fs.readdirSync(root)){
 if(entry.startsWith('.env')||privateNames.has(entry))fs.rmSync(path.join(root,entry),{recursive:true,force:true});
}
for(const entry of fs.readdirSync(root))if(entry.startsWith('.env')||privateNames.has(entry))throw Error('Private build artifact remained');
console.log('Standalone private artifacts removed.');
