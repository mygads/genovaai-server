import {createPrismaClient} from '../src/lib/prisma-client';
import 'dotenv/config';
import {chromium,expect,type Page} from '@playwright/test';
import {PrismaClient} from '../src/generated/prisma/client';
import {hashPassword} from '../src/lib/auth-genovaai';
import {randomUUID} from 'node:crypto';
const url=process.env.MIGRATION_DATABASE_URL||'';
if(new URL(url).hostname!=='127.0.0.1'||new URL(url).pathname!=='/genova_v3'||process.env.GENOVA_MOCK_PROVIDER!=='1')throw Error('Local disposable fixture only');
const owner=createPrismaClient(url,4),suffix=randomUUID(),email='browser-register-'+suffix+'@example.invalid',adminEmail='browser-admin-'+suffix+'@example.invalid',password=randomUUID(),next=randomUUID(),adminPassword=randomUUID(),reset=randomUUID(),base='http://localhost:8090';
async function main(){
 const browser=await chromium.launch({headless:true,executablePath:process.env.V3_CHROMIUM_PATH});
 let superId='',checks=0;
 async function check(name:string,fn:()=>Promise<void>){await fn();console.log('PASS',name);checks++;}
 const ctx=await browser.newContext(),adminCtx=await browser.newContext(),p=await ctx.newPage(),a=await adminCtx.newPage();
 async function login(page:Page,e:string,pw:string){await page.goto(base+'/workspace');await page.getByLabel('Email',{exact:true}).fill(e);await page.getByLabel('Password',{exact:true}).fill(pw);await page.getByRole('button',{name:'Sign in',exact:true}).click();await expect(page.getByRole('heading',{name:'Overview',exact:true})).toBeVisible({timeout:60000});}
 try{
 await check('Register in browser without mail and immediately sign in',async()=>{
  await p.goto(base+'/register');await p.getByLabel('Full name').fill('Synthetic account');await p.getByLabel('Email',{exact:true}).fill(email);await p.getByLabel('Password',{exact:true}).fill(password);await p.getByLabel('Confirm password').fill(password);await p.getByRole('button',{name:'Create account',exact:true}).click();await expect(p.getByRole('status')).toContainText('Account created');await p.getByRole('link',{name:'Back to sign in'}).click();await login(p,email,password);
 });
 await check('Normal user settings require old password',async()=>{
  await p.getByRole('button',{name:'Settings',exact:true}).click();
  await expect(p.getByRole('heading',{name:'Change password'})).toBeVisible();
  await p.getByLabel('Current password',{exact:true}).fill(randomUUID());await p.getByLabel('New password',{exact:true}).fill(next);await p.getByLabel('Confirm new password').fill(next);await p.getByRole('button',{name:'Change password'}).click();await expect(p.locator('.gv-error[role=alert]')).toContainText('Current password is incorrect');
 });
 await check('Password change signs out user and new password works',async()=>{
  await p.getByLabel('Current password',{exact:true}).fill(password);await p.getByRole('button',{name:'Change password'}).click();await expect(p.getByRole('heading',{name:'Welcome back'})).toBeVisible({timeout:30000});await login(p,email,next);
 });
 await check('Super admin reset modal requires administrator password and matching replacement',async()=>{
  const s=await owner.user.create({data:{email:adminEmail,name:'Synthetic super admin',role:'super_admin',password:await hashPassword(adminPassword)}});superId=s.id;
  await login(a,adminEmail,adminPassword);await a.getByRole('button',{name:'Administration',exact:true}).click();await a.getByLabel('Search users').fill(email);await a.getByRole('button',{name:'Search',exact:true}).click();await a.getByRole('button',{name:'Reset password for '+email,exact:true}).click();
  const modal=a.getByRole('alertdialog',{name:'Reset account password'});await expect(modal.getByRole('button',{name:'Reset password',exact:true})).toBeDisabled();await modal.getByLabel('Your super admin password').fill(adminPassword);await modal.getByLabel('New account password').fill(reset);await modal.getByLabel('Confirm account password').fill(reset);await modal.getByRole('button',{name:'Reset password',exact:true}).click();await expect(modal).toHaveCount(0);await expect(a.getByText('Password reset. Previous sessions revoked.')).toBeVisible();
 });
 await check('Previous browser session is revoked and replacement password works',async()=>{
  await p.reload();await expect(p.getByRole('heading',{name:'Welcome back'})).toBeVisible({timeout:30000});await login(p,email,reset);
 });
 }finally{await browser.close();if(superId)await owner.v3AdminEvent.deleteMany({where:{actorId:superId}});await owner.user.deleteMany({where:{email:{in:[email,adminEmail]}}});}
 console.log('LOCAL ACCOUNT BROWSER CHECKS PASSED:',checks);
}
main().catch(e=>{console.error(e instanceof Error?e.message:'Browser failed');process.exitCode=1;}).finally(()=>owner.$disconnect());
