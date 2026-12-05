import {chromium,expect} from '@playwright/test';
import {createHash} from 'node:crypto';
import {mkdir,readFile} from 'node:fs/promises';
import path from 'node:path';
const base='https://genova.genfity.my.id';
async function main(){
 const dir=path.resolve('test-results','public-release');await mkdir(dir,{recursive:true});
 const browser=await chromium.launch({headless:true,executablePath:process.env.V3_CHROMIUM_PATH});
 try{
 const ctx=await browser.newContext({viewport:{width:1440,height:900}}),page=await ctx.newPage(),errors:string[]=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.goto(base+'/workspace',{waitUntil:'domcontentloaded'});
 await expect(page.getByRole('heading',{name:'Welcome back'})).toBeVisible({timeout:30000});
 await expect(page.getByRole('button',{name:'Sign in',exact:true})).toBeVisible();
 await expect(page.getByText(/separate account management panel/)).toBeVisible();
 await page.screenshot({path:path.join(dir,'login-desktop.png'),fullPage:true});
 console.log('PASS deployed login page and new role guidance');
 await page.setViewportSize({width:390,height:844});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2)).toBe(true);await page.screenshot({path:path.join(dir,'login-mobile.png'),fullPage:true});
 console.log('PASS mobile login has no horizontal overflow');
 for(const endpoint of ['/api/v3/sessions','/api/v3/provider','/api/v3/admin/users'])expect((await ctx.request.get(base+endpoint)).status()).toBe(401);
 console.log('PASS unauthenticated protected endpoints');
 const response=await ctx.request.get(base+'/downloads/genovaai-3.0.5.zip');expect(response.status()).toBe(200);
 const digest=(b:Buffer)=>createHash('sha256').update(b).digest('hex');
 expect(digest(await response.body())).toBe(digest(await readFile('public/downloads/genovaai-3.0.5.zip')));
 console.log('PASS actual public ZIP matches repository release');
 expect(errors).toEqual([]);console.log('PASS no browser page errors');
 }finally{await browser.close()}
}
main().catch(e=>{console.error(e instanceof Error?e.message:'Public smoke failed');process.exitCode=1});
