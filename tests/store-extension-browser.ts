import {chromium,expect} from '@playwright/test';
import {mkdir,rm,readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import path from 'node:path';
const dist=path.resolve('..','genovaai-extension','dist'),profile=path.resolve('test-results','store-'+randomUUID());
async function main(){
 const manifest=JSON.parse(await readFile(path.join(dist,'manifest.json'),'utf8'));
 expect(manifest.host_permissions).toEqual(['https://genova.genfity.my.id/*']);expect(manifest.manifest_version).toBe(3);
 await mkdir(profile,{recursive:true});
 const ctx=await chromium.launchPersistentContext(profile,{headless:true,executablePath:process.env.V3_CHROMIUM_PATH,args:['--disable-extensions-except='+dist,'--load-extension='+dist],viewport:{width:390,height:844}});
 try{
 const worker=ctx.serviceWorkers()[0]||await ctx.waitForEvent('serviceworker',{timeout:30000}),p=await ctx.newPage();
 const errors:string[]=[];p.on('pageerror',e=>errors.push(e.message));
 await p.goto('chrome-extension://'+new URL(worker.url()).host+'/src/options/index.html');
 await expect(p.getByRole('heading',{name:'Sign in'})).toBeVisible();
 await expect(p.getByLabel('Server').locator('option')).toHaveCount(1);
 await expect(p.getByLabel('Server')).toHaveValue('https://genova.genfity.my.id');
 await expect(p.getByRole('link',{name:'Privacy and data use'})).toHaveAttribute('href','https://genova.genfity.my.id/privacy');
 await expect(p.getByRole('button',{name:'Sign in'})).toBeVisible();
 expect(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2)).toBe(true);expect(errors).toEqual([]);
 await p.screenshot({path:path.resolve('test-results','store-extension-login.png'),fullPage:true});
 console.log('PASS store MV3 loads, HTTPS-only selector, privacy disclosure, sign-in layout and responsive viewport');
 }finally{await ctx.close();await rm(profile,{recursive:true,force:true,maxRetries:3});}
}
main().catch(e=>{console.error(e instanceof Error?e.message:'Store browser test failed');process.exitCode=1});
