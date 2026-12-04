import {chromium,expect} from '@playwright/test';
import {mkdir} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
const base=process.env.V3_UAT_BASE_URL||'https://genova.genfity.my.id';
async function main(){
 await mkdir('test-results/account',{recursive:true});
 const b=await chromium.launch({headless:true,executablePath:process.env.V3_CHROMIUM_PATH});
 let checks=0;async function check(name:string,fn:()=>Promise<void>){await fn();checks++;console.log('PASS',name);}
 try{
 const ctx=await b.newContext({viewport:{width:390,height:844}}),p=await ctx.newPage();
 await check('Registration is responsive; no email verification link',async()=>{
  const r=await p.goto(base+'/register');expect(r?.status()).toBe(200);
  await expect(p.getByRole('heading',{name:'Create your account'})).toBeVisible();
  await expect(p.getByRole('link',{name:'Back to sign in'})).toBeVisible();
  await expect(p.locator('a[href*="verification"],a[href*="verify-email"],a[href*="forgot-password"]')).toHaveCount(0);
  expect(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2)).toBe(true);
 });
 await check('Login offers registration but no forgotten-password action',async()=>{
  await p.goto(base+'/workspace');await expect(p.getByRole('heading',{name:'Welcome back'})).toBeVisible();
  await expect(p.getByRole('link',{name:'Create account'})).toBeVisible();await expect(p.locator('a[href*="forgot-password"],a[href*="reset-password"]')).toHaveCount(0);
 });
 await check('Retired account pages redirect and remove token from URL',async()=>{
  for(const route of ['forgot-password','reset-password','verify-email','resend-verification']){
   await p.goto(base+'/'+route+'?token='+'f'.repeat(64));await expect(p).toHaveURL(base+'/workspace');await expect(p.getByRole('heading',{name:'Welcome back'})).toBeVisible();
  }
 });
 await check('Retired public APIs return 410',async()=>{
  for(const route of ['forgot-password','reset-password','verify-email','resend-verification']){
   const r=await ctx.request.post(base+'/api/auth/'+route,{headers:{origin:base},data:{}});expect(r.status()).toBe(410);
  }
 });
 await check('Security headers',async()=>{const r=await p.goto(base+'/register');const h=r!.headers();expect(h['referrer-policy']).toBe('no-referrer');expect(h['x-content-type-options']).toBe('nosniff');expect(h['x-frame-options']).toBe('DENY');});
 await check('Mismatched registration passwords rejected locally',async()=>{
  await p.getByLabel('Full name').fill('Synthetic validation');await p.getByLabel('Email',{exact:true}).fill('validate-'+randomUUID()+'@example.invalid');await p.getByLabel('Password',{exact:true}).fill(randomUUID());await p.getByLabel('Confirm password').fill(randomUUID());
  await p.getByRole('button',{name:'Create account'}).click();await expect(p.locator('.gv-alert')).toContainText('Passwords do not match');
 });
 await check('Cross-origin registration is rejected',async()=>{const r=await ctx.request.post(base+'/api/auth/register',{headers:{origin:'https://untrusted.example'},data:{}});expect(r.status()).toBe(403);});
 await ctx.close();
 }finally{await b.close();}
 console.log('ACCOUNT PUBLIC CHECKS PASSED:',checks);
}
main().catch(e=>{console.error(e instanceof Error?e.message:'Account UAT failed');process.exitCode=1;});
