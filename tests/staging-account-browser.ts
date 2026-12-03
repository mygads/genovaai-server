import {chromium,expect} from '@playwright/test';
import {mkdir} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
const base='https://genova.genfity.my.id';
async function main(){
 await mkdir('test-results/staging-public',{recursive:true});
 const b=await chromium.launch({headless:true,executablePath:process.env.V3_CHROMIUM_PATH});
 let checks=0;
 async function check(name:string,fn:()=>Promise<void>){await fn();checks++;console.log('PASS',name);}
 try{
 const context=await b.newContext({viewport:{width:390,height:844}}),p=await context.newPage();
 await check('Public account pages responsive and consistent',async()=>{
  for(const [route,heading] of [['register','Create your account'],['forgot-password','Reset your password'],['resend-verification','Resend verification'],['verify-email','Verify your email'],['reset-password','Choose a new password']]){
   const res=await p.goto(base+'/'+route);expect(res?.status()).toBe(200);await expect(p.getByRole('heading',{name:heading})).toBeVisible();expect(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2)).toBe(true);await expect(p.getByRole('link',{name:'Back to sign in'})).toBeVisible();
  }
 });
 await check('Security headers present',async()=>{const res=await p.goto(base+'/register');const h=res!.headers();expect(h['referrer-policy']).toBe('no-referrer');expect(h['x-content-type-options']).toBe('nosniff');expect(h['x-frame-options']).toBe('DENY');expect(h['content-security-policy']).toContain("frame-ancestors 'none'");});
 await check('Registration rejects mismatched password locally',async()=>{
  await p.getByLabel('Full name').fill('Staging synthetic test');
  await p.getByLabel('Email',{exact:true}).fill('account-uat-'+randomUUID()+'@example.invalid');
  await p.getByLabel('Password',{exact:true}).fill('Temporary-Password-1234');
  await p.getByLabel('Confirm password').fill('Different-Password-1234');
  await p.getByRole('button',{name:'Create account'}).click();await expect(p.locator('.gv-alert')).toContainText('Passwords do not match');
 });
 await check('Email not configured is visible, not false success',async()=>{
  await p.getByLabel('Confirm password').fill('Temporary-Password-1234');const waiting=p.waitForResponse(r=>r.url().endsWith('/api/auth/register'));await p.getByRole('button',{name:'Create account'}).click();expect((await waiting).status()).toBe(503);await expect(p.locator('.gv-alert')).toContainText('Email delivery is not available');
 });
 await check('Verification rejects invalid token and removes query from address bar',async()=>{
  await p.goto(base+'/verify-email?token='+'f'.repeat(64));await expect(p.getByRole('button',{name:'Verify email'})).toBeEnabled();expect(p.url()).not.toContain('token=');await p.getByRole('button',{name:'Verify email'}).click();await expect(p.locator('.gv-alert')).toContainText('invalid, expired or already used');
 });
 await check('Reset rejects invalid token',async()=>{
  await p.goto(base+'/reset-password?token='+'f'.repeat(64));await p.getByLabel('Password',{exact:true}).fill('Temporary-Password-1234');await p.getByLabel('Confirm password').fill('Temporary-Password-1234');await p.getByRole('button',{name:'Reset password'}).click();await expect(p.locator('.gv-alert')).toContainText('invalid, expired or already used');
 });
 await check('Cross-origin registration rejected',async()=>{const res=await context.request.post(base+'/api/auth/register',{headers:{origin:'https://untrusted.example'},data:{name:'Synthetic',email:'nobody@example.invalid',password:'Temporary-Password-1234'}});expect(res.status()).toBe(403);});
 await p.goto(base+'/register');await p.screenshot({path:'test-results/staging-public/register-mobile.png',fullPage:true});
 await context.close();
 }finally{await b.close();}
 console.log('PUBLIC ACCOUNT CHECKS PASSED:',checks);
}
main().catch(e=>{console.error(e instanceof Error?e.message:'Account UAT failed');process.exitCode=1;});
