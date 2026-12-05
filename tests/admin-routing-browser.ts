import 'dotenv/config';
import {chromium,expect as baseExpect,type Page} from '@playwright/test';
import {randomUUID} from 'node:crypto';
import {mkdir} from 'node:fs/promises';
import {createPrismaClient} from '../src/lib/prisma-client';
import {hashPassword} from '../src/lib/auth-genovaai';
const expect=baseExpect.configure({timeout:30000});
const base=process.env.GENOVA_UI_TEST_URL||'';
const ownerUrl=new URL(process.env.MIGRATION_DATABASE_URL||'');
if(new URL(base).hostname!=='127.0.0.1'||ownerUrl.hostname!=='127.0.0.1'||ownerUrl.pathname!=='/genova_v3'||process.env.GENOVA_MOCK_PROVIDER!=='1'||process.env.GENOVA_LOCAL_UI_FIXTURE!=='1')throw Error('Local disposable UI fixture only');
const db=createPrismaClient(ownerUrl.toString(),4),suffix=randomUUID(),password='Synthetic-local-only-'+randomUUID();
const ids:string[]=[];
async function main(){
 await mkdir('test-results/admin-routing',{recursive:true});const hash=await hashPassword(password);
 const [admin,customer]=await Promise.all(['super_admin','customer'].map((role,i)=>db.user.create({data:{email:'routing-'+i+'-'+suffix+'@example.invalid',name:i?'Synthetic learner':'Synthetic administrator',role,password:hash}})));ids.push(admin.id,customer.id);
 const s=await db.v3Session.create({data:{userId:customer.id,name:'PRIVATE_SESSION_LABEL'}});
 await db.v3Document.create({data:{userId:customer.id,sessionId:s.id,name:'PRIVATE_DOCUMENT_LABEL.txt',mime:'txt',size:7,sha256:'fixture-'+suffix,original:Buffer.from('fixture'),status:'ready'}});
 await db.v3Request.create({data:{userId:customer.id,sessionId:s.id,idempotencyKey:randomUUID(),inputHash:'fixture',question:'PRIVATE_QUESTION_LABEL',model:'fixture-model',knowledgeMode:'knowledge_first',knowledgeRevision:1,providerRevision:1,status:'completed',stage:'completed',llmAttempts:2,usageReports:2,promptTokens:100,completionTokens:20,totalTokens:120}});
 const browser=await chromium.launch({headless:true,executablePath:process.env.V3_CHROMIUM_PATH});
 let checks=0;const errors:string[]=[];
 async function check(label:string,fn:()=>Promise<void>){await fn();console.log('PASS '+label);checks++;}
 async function login(page:Page,email:string){await page.goto(base+'/workspace');await page.getByLabel('Email',{exact:true}).fill(email);await page.getByLabel('Password',{exact:true}).fill(password);await page.getByRole('button',{name:'Sign in',exact:true}).click();}
 try{
  const ac=await browser.newContext({viewport:{width:1440,height:900}}),a=await ac.newPage();a.on('pageerror',e=>errors.push(e.message));
  await check('Unauthenticated administration redirects to login',async()=>{expect((await ac.request.get(base+'/api/v3/me')).status()).toBe(401);await a.goto(base+'/administration');await expect(a).toHaveURL(base+'/workspace');await expect(a.getByRole('heading',{name:'Welcome back'})).toBeVisible();});
  await check('Real admin login navigates to dedicated server route',async()=>{await login(a,admin.email);await expect(a).toHaveURL(base+'/administration',{timeout:60000});await expect(a.getByRole('heading',{name:'Most active users'})).toBeVisible();await expect(a.getByRole('heading',{name:'Usage at a glance'})).toBeVisible();await expect(a.getByText('120',{exact:true})).toBeVisible();await expect(a.getByText('7 B',{exact:true})).toBeVisible();await a.screenshot({path:'test-results/admin-routing/overview.png',fullPage:true});});
  await check('Direct workspace access redirects admin and study APIs deny access',async()=>{await a.goto(base+'/workspace');await expect(a).toHaveURL(base+'/administration');for(const item of ['AI Provider','Sessions','Knowledge','Playground','Extension','History'])await expect(a.locator('nav').getByRole('button',{name:item,exact:true})).toHaveCount(0);for(const path of ['sessions','provider','usage'])expect((await ac.request.get(base+'/api/v3/'+path)).status()).toBe(403);});
  await check('Actual metadata preview matches PostgreSQL and hides private content',async()=>{await a.locator('nav').getByRole('button',{name:'Users',exact:true}).click();await a.getByLabel('Search users').fill(customer.email);await a.getByRole('button',{name:'Search',exact:true}).click();await expect(a.getByRole('button',{name:'Preview '+customer.email})).toBeVisible();await a.getByRole('button',{name:'Preview '+customer.email}).click();const dialog=a.getByRole('dialog',{name:'User activity: '+customer.email});await expect(dialog).toBeVisible();await expect(dialog).toContainText('7 B');await expect(dialog).toContainText('120 tokens');for(const secret of ['PRIVATE_SESSION_LABEL','PRIVATE_DOCUMENT_LABEL','PRIVATE_QUESTION_LABEL'])await expect(dialog).not.toContainText(secret);await a.screenshot({path:'test-results/admin-routing/preview.png',fullPage:true});await a.getByRole('button',{name:'Close preview'}).click();});
  await check('Activity page and mobile view',async()=>{await a.locator('nav').getByRole('button',{name:'Activity & usage',exact:true}).click();await expect(a.getByRole('heading',{name:'Study session activity'})).toBeVisible();await expect(a.getByText('Session '+s.id.slice(-8),{exact:true})).toBeVisible();await a.setViewportSize({width:390,height:844});expect(await a.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2)).toBe(true);await a.screenshot({path:'test-results/admin-routing/activity-mobile.png',fullPage:true});await a.getByRole('button',{name:'My account'}).click();await expect(a.getByRole('button',{name:'Change password',exact:true})).toBeVisible();});
  const uc=await browser.newContext(),u=await uc.newPage();u.on('pageerror',e=>errors.push(e.message));
  await check('Regular user login stays in workspace and cannot access admin route/API',async()=>{await login(u,customer.email);await expect(u.getByRole('heading',{name:'Get started'})).toBeVisible({timeout:60000});await u.goto(base+'/administration');await expect(u).toHaveURL(base+'/workspace');await expect(u.locator('nav').getByRole('button',{name:'AI Provider',exact:true})).toBeVisible();expect((await uc.request.get(base+'/api/v3/admin/monitoring')).status()).toBe(403);});
  await check('No page runtime errors',async()=>{expect(errors).toEqual([])});
 }catch(e){for(const ctx of browser.contexts())for(const p of ctx.pages()){await p.screenshot({path:'test-results/admin-routing/failure-'+browser.contexts().indexOf(ctx)+'.png',fullPage:true}).catch(()=>{});}throw e;}finally{await browser.close()}
 console.log('ADMIN_ROUTING_BROWSER_CHECKS_PASSED='+checks);
}
main().catch(e=>{console.error(e instanceof Error?e.message:'Browser test failed');process.exitCode=1}).finally(async()=>{if(ids.length)await db.user.deleteMany({where:{id:{in:ids}}});await db.$disconnect()});
