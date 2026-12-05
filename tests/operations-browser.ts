import {createPrismaClient} from '../src/lib/prisma-client';
import 'dotenv/config';
import {chromium,expect,type Page} from '@playwright/test';
import {PrismaClient} from '../src/generated/prisma/client';
import {hashPassword} from '../src/lib/auth-genovaai';
import {randomUUID} from 'node:crypto';
import {mkdir} from 'node:fs/promises';
const ownerUrl=process.env.MIGRATION_DATABASE_URL||'';
if(!ownerUrl.includes('127.0.0.1')||process.env.GENOVA_MOCK_PROVIDER!=='1')throw Error('Local disposable fixture only');
const owner=createPrismaClient(ownerUrl,4),id=randomUUID(),password='Synthetic-local-only-'+id;
const base='http://localhost:8090';
let count=0;
async function check(name:string,fn:()=>Promise<void>){await fn();console.log('PASS',name);count++;}
async function nav(p:Page,name:string){await p.locator('nav').getByRole('button',{name,exact:true}).click();}
async function login(p:Page,email:string){await p.goto(base+'/workspace');await p.getByLabel('Email',{exact:true}).fill(email);await p.getByLabel('Password',{exact:true}).fill(password);await p.getByRole('button',{name:'Sign in',exact:true}).click();await expect(p.getByRole('heading',{name:'Overview',exact:true})).toBeVisible({timeout:60000});}
async function main(){
 const users=await Promise.all(['super_admin','customer','customer'].map(async(role,i)=>owner.user.create({data:{email:'local-ops-'+i+'-'+id+'@example.invalid',password:await hashPassword(password),name:'Synthetic '+i,role,emailVerified:new Date()}})));
 await mkdir('test-results/v3-browser',{recursive:true});
 const browser=await chromium.launch({headless:true,executablePath:process.env.V3_CHROMIUM_PATH});
 const ctx=await browser.newContext({viewport:{width:1440,height:900}}),adminCtx=await browser.newContext({viewport:{width:1440,height:900}});
 const p=await ctx.newPage(),a=await adminCtx.newPage(),name='Lifecycle '+id.slice(0,8);
 try{
 await check('Account totals and storage meter',async()=>{await login(p,users[1].email);await expect(p.getByLabel('Storage used')).toBeVisible();});
 await check('Accessible confirmation dialog and keyboard focus',async()=>{
  await nav(p,'Sessions');await p.getByLabel('New session').fill(name);await p.getByRole('button',{name:'Create',exact:true}).click();await expect(p.getByRole('button',{name:new RegExp(name)})).toBeVisible();await p.getByRole('button',{name:'Archive',exact:true}).click();
  const dialog=p.getByRole('alertdialog');await expect(dialog).toBeVisible();await expect(dialog.getByRole('button',{name:'Cancel'})).toBeFocused();await p.keyboard.press('Shift+Tab');await expect(dialog.getByRole('button',{name:'Confirm'})).toBeFocused();await p.keyboard.press('Escape');await expect(dialog).toHaveCount(0);await expect(p.getByRole('button',{name:'Archive',exact:true})).toBeFocused();
 });
 const archiveRow=()=>p.locator('.gv-card').filter({has:p.getByRole('heading',{name:'Archived sessions'})}).locator('.gv-row.gv-between.gv-wrap').filter({hasText:name});
 await check('Archive and restore session',async()=>{await p.getByRole('button',{name:'Archive',exact:true}).click();await p.getByRole('alertdialog').getByRole('button',{name:'Confirm'}).click();await expect(archiveRow()).toBeVisible();await archiveRow().getByRole('button',{name:'Restore',exact:true}).click();await expect(p.getByRole('button',{name:new RegExp(name)})).toBeVisible();await p.getByRole('button',{name:new RegExp(name)}).click();});
 await check('Permanent deletion requires typed confirmation',async()=>{await p.getByRole('button',{name:'Archive',exact:true}).click();await p.getByRole('alertdialog').getByRole('button',{name:'Confirm'}).click();await archiveRow().getByRole('button',{name:'Permanently delete'}).click();const dialog=p.getByRole('alertdialog',{name:'Permanently delete session'});await expect(dialog.getByRole('button',{name:'Delete permanently'})).toBeDisabled();await dialog.getByLabel('Type session name to confirm').fill(name);await dialog.getByRole('button',{name:'Delete permanently'}).click();await expect(archiveRow()).toHaveCount(0);});
 await check('Super admin user metadata, queue and audit view',async()=>{await login(a,users[0].email);await nav(a,'Users');await expect(a.getByRole('heading',{name:'Users',exact:true})).toBeVisible();await expect(a.getByRole('columnheader',{name:'Study activity',exact:true})).toBeVisible();await a.getByLabel('Search users').fill(users[2].email);await a.getByRole('button',{name:'Search',exact:true}).click();await expect(a.getByRole('button',{name:'Disable '+users[2].email})).toBeVisible();await a.screenshot({path:'test-results/v3-browser/admin-operations.png',fullPage:true});});
 await check('Synthetic account status change and audit',async()=>{await a.getByRole('button',{name:'Disable '+users[2].email}).click();await a.getByRole('alertdialog').getByRole('button',{name:'Confirm'}).click();await expect(a.getByRole('button',{name:'Enable '+users[2].email})).toBeVisible();await a.getByRole('button',{name:'Enable '+users[2].email}).click();await a.getByRole('alertdialog').getByRole('button',{name:'Confirm'}).click();await expect(a.getByRole('button',{name:'Disable '+users[2].email})).toBeVisible();await nav(a,'Audit log');await expect(a.getByText('account enabled',{exact:false}).first()).toBeVisible();});
 await check('Mobile layout fits viewport',async()=>{await p.setViewportSize({width:390,height:844});expect(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2)).toBe(true);await p.screenshot({path:'test-results/v3-browser/lifecycle-mobile.png',fullPage:true});});
 }finally{await browser.close();await owner.v3AdminEvent.deleteMany({where:{actorId:users[0].id}});await owner.user.deleteMany({where:{email:{endsWith:id+'@example.invalid'}}});}
 console.log('LOCAL OPERATIONS BROWSER CHECKS PASSED:',count);
}
main().catch(e=>{console.error(e instanceof Error?e.message:'Browser failed');process.exitCode=1;}).finally(()=>owner.$disconnect());
