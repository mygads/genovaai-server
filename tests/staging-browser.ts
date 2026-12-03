import {chromium,expect,type Page} from '@playwright/test';
import {execFileSync} from 'node:child_process';
import {mkdir,rm} from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
const base='https://genova.genfity.my.id';
const accounts=JSON.parse(execFileSync('ssh',['-o','BatchMode=yes','home-server','cat ~/genova-v3-staging/private/accounts.json'],{encoding:'utf8',stdio:['ignore','pipe','pipe']})) as Array<{email:string;password:string;role:string}>;
const exe=process.env.V3_CHROMIUM_PATH;
const dir=path.resolve('test-results','staging-public'),profile=path.join(dir,'profile-'+randomUUID());
let count=0;
async function check(name:string,fn:()=>Promise<void>){await fn();console.log('PASS',name);count++;}
async function nav(p:Page,name:string){await p.locator('nav').getByRole('button',{name,exact:true}).click();}
async function login(p:Page,a:typeof accounts[number]){await p.goto(base+'/workspace');await p.getByLabel('Email',{exact:true}).fill(a.email);await p.getByLabel('Password',{exact:true}).fill(a.password);await p.getByRole('button',{name:'Sign in',exact:true}).click();await expect(p.getByRole('heading',{name:'Overview',exact:true})).toBeVisible({timeout:30000});}
async function main(){
 await mkdir(dir,{recursive:true});
 const browser=await chromium.launch({headless:true,executablePath:exe});
 try{
 const admin=await browser.newContext({viewport:{width:1440,height:900}}),a=await admin.newPage();
 await check('Public TLS admin login and secure cookies',async()=>{await login(a,accounts[0]);const cookies=await admin.cookies();for(const name of ['genova_access','genova_refresh']){const c=cookies.find(v=>v.name===name);expect(c?.httpOnly).toBe(true);expect(c?.secure).toBe(true);expect(c?.sameSite).toBe('Strict');}expect(await a.evaluate(()=>localStorage.length)).toBe(0);});
 await check('Super admin administration panel',async()=>{await nav(a,'Administration');await expect(a.getByText(/total accounts/)).toBeVisible();await a.screenshot({path:path.join(dir,'superadmin.png'),fullPage:true});});
 await check('Admin overview and provider page render',async()=>{await nav(a,'Overview');await expect(a.getByRole('heading',{name:'Get started'})).toBeVisible();await nav(a,'AI Provider');await expect(a.getByRole('heading',{name:'One active model per account'})).toBeVisible();});
 const ctx=await browser.newContext({viewport:{width:1440,height:900},acceptDownloads:true}),p=await ctx.newPage(),errors:string[]=[];p.on('pageerror',e=>errors.push(e.message));
 await check('Public customer login, admin nav absent',async()=>{await login(p,accounts[1]);await expect(p.locator('nav').getByRole('button',{name:'Administration'})).toHaveCount(0);});
 const name='Browser staging '+randomUUID().slice(0,8);
 await check('Create session and edit settings',async()=>{await nav(p,'Sessions');await p.getByLabel('New session').fill(name);await p.getByRole('button',{name:'Create',exact:true}).click();await expect(p.getByRole('status')).toContainText('Session created');await p.getByLabel('Name',{exact:true}).fill(name+' edited');await p.getByRole('button',{name:'Save',exact:true}).click();await expect(p.getByRole('status')).toContainText('Saved');await expect(p.getByRole('button',{name:new RegExp(name+' edited')})).toBeVisible();});
 await check('Upload through actual Cloudflare and worker',async()=>{await nav(p,'Knowledge');await p.getByLabel('Upload document').setInputFiles({name:'browser-notes.md',mimeType:'text/markdown',buffer:Buffer.from('# Warehouse testing\nA fact table contains measures. BROWSER_STAGING_TEST')});await expect(p.getByText('ready',{exact:true})).toBeVisible({timeout:30000});await p.getByRole('button',{name:/Warehouse testing/}).click();await expect(p.getByRole('dialog')).toContainText('BROWSER_STAGING_TEST');await p.screenshot({path:path.join(dir,'skill-preview.png'),fullPage:true});const download=p.waitForEvent('download');await p.getByRole('button',{name:'Download SKILL.md'}).click();expect((await download).suggestedFilename()).toBe('SKILL.md');await p.getByRole('button',{name:'Close preview'}).click();await p.screenshot({path:path.join(dir,'knowledge.png'),fullPage:true});});
 await check('Search skills and reset search',async()=>{await p.getByLabel('Search skills').fill('nonexistent');await expect(p.getByRole('button',{name:/Warehouse testing/})).toHaveCount(0);await p.getByLabel('Search skills').fill('Warehouse');await expect(p.getByRole('button',{name:/Warehouse testing/})).toBeVisible();});
 await check('Delete document confirm and cancel',async()=>{await p.getByRole('button',{name:'Delete browser-notes.md'}).click();await expect(p.getByRole('alertdialog')).toBeVisible();await p.getByRole('button',{name:'Cancel',exact:true}).click();await expect(p.locator('tr').filter({hasText:'browser-notes.md'})).toBeVisible();await p.getByRole('button',{name:'Delete browser-notes.md'}).click();await p.getByRole('button',{name:'Confirm',exact:true}).click();await expect(p.getByText('No documents yet.')).toBeVisible();});
 await check('Playground prevents requests without provider',async()=>{await nav(p,'Playground');await p.getByLabel('Question').fill('Explain fact tables.');await expect(p.getByRole('button',{name:'Ask',exact:true})).toBeDisabled();await expect(p.getByText('Connect a tested provider first.')).toBeVisible();});
 await check('History and extension pages',async()=>{await nav(p,'History');await expect(p.getByText('No requests yet.')).toBeVisible();await nav(p,'Extension');await expect(p.getByRole('heading',{name:'GenovaAI browser extension'})).toBeVisible();await nav(p,'Settings');await expect(p.getByRole('heading',{name:'Account'})).toBeVisible();});
 await check('Mobile navigation and overflow',async()=>{await p.setViewportSize({width:390,height:844});await p.getByRole('button',{name:'Toggle menu'}).click();await nav(p,'Overview');expect(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2)).toBe(true);await p.screenshot({path:path.join(dir,'mobile.png'),fullPage:true});expect(errors).toEqual([]);});
 await check('Session archive and logout',async()=>{await p.getByRole('button',{name:'Toggle menu'}).click();await nav(p,'Sessions');await p.getByRole('button',{name:'Archive',exact:true}).click();await p.getByRole('button',{name:'Confirm',exact:true}).click();await expect(p.getByRole('button',{name:new RegExp(name+' edited')})).toHaveCount(0);await p.getByRole('button',{name:'Toggle menu'}).click();await p.getByRole('button',{name:'Sign out',exact:true}).click();await expect(p.getByRole('heading',{name:'Welcome back'})).toBeVisible();});
 const ctxB=await browser.newContext(),b=await ctxB.newPage();
 await check('Second user login has isolated session data',async()=>{await login(b,accounts[2]);await nav(b,'Sessions');await expect(b.getByRole('button',{name:new RegExp(name)})).toHaveCount(0);await b.getByRole('button',{name:'Sign out',exact:true}).click();await expect(b.getByRole('heading',{name:'Welcome back'})).toBeVisible();});
 await admin.close();await ctx.close();await ctxB.close();
 }finally{await browser.close();}
 const extPath=path.resolve('..','genovaai-extension','dist');
 const ext=await chromium.launchPersistentContext(profile,{headless:true,executablePath:exe,args:['--disable-extensions-except='+extPath,'--load-extension='+extPath]});
 try{await check('Staging MV3 connects to public HTTPS, logs in, isolates user',async()=>{
 const sw=ext.serviceWorkers()[0]||await ext.waitForEvent('serviceworker',{timeout:20000});const p=await ext.newPage();await p.goto('chrome-extension://'+new URL(sw.url()).host+'/src/options/index.html');
 await p.getByLabel('Email').fill(accounts[2].email);await p.getByLabel('Password').fill(accounts[2].password);await p.getByRole('button',{name:'Sign in',exact:true}).click();await expect(p.getByLabel('Study session')).toBeVisible({timeout:30000});await expect(p.getByText('No provider configured',{exact:false})).toBeVisible();await p.screenshot({path:path.join(dir,'extension.png'),fullPage:true});await p.getByRole('button',{name:'Sign out',exact:true}).click();await expect(p.getByRole('heading',{name:'Sign in'})).toBeVisible();});
 }finally{await ext.close();await rm(profile,{recursive:true,force:true,maxRetries:3});}
 console.log('PUBLIC BROWSER CHECKS PASSED:',count);
}
main().catch(e=>{console.error(e instanceof Error?e.message:'Unknown browser failure');process.exitCode=1;});
