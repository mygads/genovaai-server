import {chromium,expect,type Page} from '@playwright/test';
import {mkdir,readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
const base=process.env.GENOVA_UI_TEST_URL||'http://127.0.0.1:8092';
if(new URL(base).hostname!=='127.0.0.1')throw Error('Local UI fixture only');
const dir=path.resolve('test-results','admin-guide');
const sample={id:'synthetic-customer',name:'Sample learner',email:'learner@example.invalid',role:'customer',isActive:true,createdAt:'2026-12-01T00:00:00Z',lastLoginAt:'2026-12-05T12:00:00Z',lastSeenAt:'2026-12-05T12:10:00Z',lastStudyActivityAt:'2026-12-05T12:09:00Z',sessions:3,archived:1,requests:14,requests30d:8,activeLogins:2};
const admin={id:'synthetic-admin',name:'Sample administrator',email:'admin@example.invalid',role:'super_admin'};
const usage={sessions:0,archived:0,documents:0,bytes:0,skills:0,requests:0,maxBytes:104857600,maxDocuments:100,maxSessions:100,modelCalls:0,usageReports:0,reportedTokens:0};
const requests:string[]=[];
async function fixture(p:Page,role:'super_admin'|'customer'){
 await p.route('**/api/v3/**',async route=>{
 const url=new URL(route.request().url()),part=url.pathname.slice('/api/v3/'.length);requests.push(role+':'+part);
 const response=part==='me'?(role==='super_admin'?admin:sample):part==='admin/overview'?{users:2,active:2,customers:1,activeCustomers:1}:part==='admin/users'?{users:[sample],total:1}:part==='admin/events'?[]:part==='usage'?usage:part==='sessions'?[]:part==='provider'?null:undefined;
 if(response===undefined){await route.fulfill({status:403,json:{success:false,error:{code:'FORBIDDEN'}}});return}
 await route.fulfill({status:200,json:{success:true,data:response}});
 });
}
async function main(){
 await mkdir(dir,{recursive:true});const browser=await chromium.launch({headless:true,executablePath:process.env.V3_CHROMIUM_PATH});
 let checks=0;async function check(name:string,fn:()=>Promise<void>){await fn();checks++;console.log('PASS '+name);}
 try{
 const ac=await browser.newContext({viewport:{width:1440,height:900}}),a=await ac.newPage(),errors:string[]=[];a.on('pageerror',e=>errors.push(e.message));await fixture(a,'super_admin');
 await check('Administrative navigation and no study/provider fetches',async()=>{await a.goto(base+'/workspace');await expect(a.getByRole('heading',{name:'Most active users'})).toBeVisible();await expect(a.getByText('Sample learner',{exact:true})).toBeVisible();for(const label of ['AI Provider','Sessions','Knowledge','Playground','Extension','History'])await expect(a.locator('nav').getByRole('button',{name:label,exact:true})).toHaveCount(0);expect(requests.filter(x=>x.startsWith('super_admin:')).every(x=>x==='super_admin:me'||x.startsWith('super_admin:admin/'))).toBe(true);await a.screenshot({path:path.join(dir,'admin-overview.png'),fullPage:true});});
 await check('User metrics, edit and confirmation dialogs',async()=>{await a.locator('nav').getByRole('button',{name:'Users',exact:true}).click();await expect(a.getByText('3 active sessions',{exact:true})).toBeVisible();await expect(a.getByText('8 requests / 30 days')).toBeVisible();await a.getByRole('button',{name:'Edit '+sample.email,exact:true}).click();await expect(a.getByRole('alertdialog',{name:'Edit account'})).toBeVisible();await expect(a.getByRole('alertdialog').getByLabel('Email',{exact:true})).toHaveValue(sample.email);await a.getByRole('button',{name:'Cancel',exact:true}).click();await a.getByRole('button',{name:'Disable '+sample.email}).click();await expect(a.getByRole('alertdialog',{name:'Confirm account status'})).toBeVisible();await a.getByRole('button',{name:'Cancel',exact:true}).click();await a.screenshot({path:path.join(dir,'admin-users.png'),fullPage:true});});
 await check('Admin settings visible and accessible on mobile',async()=>{await a.getByRole('button',{name:'My account',exact:true}).click();await expect(a.getByRole('button',{name:'Edit name and email'})).toBeVisible();await expect(a.getByRole('button',{name:'Change password',exact:true})).toBeVisible();await a.setViewportSize({width:390,height:844});expect(await a.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2)).toBe(true);await a.screenshot({path:path.join(dir,'admin-settings-mobile.png'),fullPage:true});});
 const uc=await browser.newContext({viewport:{width:1440,height:900},acceptDownloads:true}),u=await uc.newPage();u.on('pageerror',e=>errors.push(e.message));await fixture(u,'customer');
 await check('User workspace and account settings',async()=>{await u.goto(base+'/workspace');await expect(u.getByRole('heading',{name:'Get started'})).toBeVisible();await expect(u.locator('nav').getByRole('button',{name:'Users',exact:true})).toHaveCount(0);await u.getByRole('button',{name:'Account settings',exact:true}).click();await expect(u.getByRole('button',{name:'Change password',exact:true})).toBeVisible();});
 await check('Direct ZIP download matches packaged release',async()=>{await u.locator('nav').getByRole('button',{name:'Extension',exact:true}).click();await expect(u.getByRole('heading',{name:'GenovaAI for Chrome'})).toBeVisible();const started=u.waitForEvent('download');await u.getByRole('link',{name:'Download for Chrome'}).click();const download=await started;expect(download.suggestedFilename()).toBe('genovaai-3.0.5.zip');const target=path.join(dir,'download-fixture.zip');await download.saveAs(target);const digest=(data:Buffer)=>createHash('sha256').update(data).digest('hex');expect(digest(await readFile(target))).toBe(digest(await readFile('public/downloads/genovaai-3.0.5.zip')));await u.screenshot({path:path.join(dir,'extension-step-1.png'),fullPage:true});});
 await check('All five illustrated steps and reduced-motion mobile layout',async()=>{for(let i=0;i<4;i++){await u.getByRole('button',{name:'Done, next step'}).click();await expect(u.getByText('STEP '+(i+2)+' OF 5')).toBeVisible();}await u.getByRole('button',{name:'Mark guide complete'}).click();await expect(u.getByRole('progressbar')).toHaveAttribute('aria-valuenow','5');await expect(u.getByRole('status')).toContainText('Guide completed');await u.setViewportSize({width:390,height:844});await u.emulateMedia({reducedMotion:'reduce'});expect(await u.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2)).toBe(true);await u.screenshot({path:path.join(dir,'extension-step-5-mobile.png'),fullPage:true});expect(errors).toEqual([]);});
 }finally{await browser.close();}
 console.log('UI_FIXTURE_CHECKS_PASSED='+checks);
}
main().catch(e=>{console.error(e instanceof Error?e.message:'UI test failed');process.exitCode=1;});
