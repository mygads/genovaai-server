'use client';
import {useEffect,useRef,useState,type FormEvent} from 'react';
type Flow='register'|'forgot-password'|'reset-password'|'verify-email'|'resend-verification';
const copy:Record<Flow,{title:string;description:string;action:string}> = {
 register:{title:'Create your account',description:'Start a private study workspace. Verify your email before signing in.',action:'Create account'},
 'forgot-password':{title:'Reset your password',description:'Request a password reset link for your account.',action:'Send reset link'},
 'reset-password':{title:'Choose a new password',description:'Choose at least 12 characters. Your other sessions will be signed out.',action:'Reset password'},
 'verify-email':{title:'Verify your email',description:'Confirm your address to activate your private study workspace.',action:'Verify email'},
 'resend-verification':{title:'Resend verification',description:'Request a new verification link if your previous one expired.',action:'Send verification link'}
};
export default function AccountFlow({flow}:{flow:Flow}){
 const [name,setName]=useState(''),[email,setEmail]=useState(''),[password,setPassword]=useState(''),[confirmation,setConfirmation]=useState(''),[token,setToken]=useState(''),[loaded,setLoaded]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[success,setSuccess]=useState('');
 const tokenRead=useRef(false);
 const needsToken=flow==='reset-password'||flow==='verify-email',needsPassword=flow==='register'||flow==='reset-password',needsEmail=!needsToken;
 useEffect(()=>{if(tokenRead.current)return;tokenRead.current=true;const url=new URL(window.location.href);const t=url.searchParams.get('token')||'';setToken(t);setLoaded(true);if(t&&needsToken){url.searchParams.delete('token');window.history.replaceState(null,'',url.pathname+url.search);}},[needsToken]);
 async function submit(e:FormEvent){
  e.preventDefault();setError('');setSuccess('');
  if(needsToken&&!token){setError('This link is missing or expired. Request a new link.');return;}
  if(needsPassword&&(password.length<12||new TextEncoder().encode(password).length>72)){setError('Use at least 12 characters and no more than 72 UTF-8 bytes.');return;}
  if(needsPassword&&password!==confirmation){setError('Passwords do not match.');return;}
  const data=flow==='register'?{name,email,password}:flow==='reset-password'?{token,password}:flow==='verify-email'?{token}:{email};
  setBusy(true);
  try{const r=await fetch('/api/auth/'+flow,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),cache:'no-store'});const json=await r.json();if(!r.ok||!json.success)throw Error(json.error||'Request failed. Try again.');setSuccess(json.message||'Request accepted.');setPassword('');setConfirmation('');if(needsToken)setToken('');}
  catch(e){setError(e instanceof Error?e.message:'Request failed. Try again.');}
  finally{setBusy(false);}
 }
 return <main className="gv-root gv-auth"><div className="gv-auth-grid"><div><div className="gv-brand"><span>G</span>GenovaAI <small>V3</small></div><h1>Study on your terms.</h1><p>Your model. Your materials. Private study sessions.</p></div><form className="gv-card" onSubmit={submit}><h2>{copy[flow].title}</h2><p className="gv-muted">{copy[flow].description}</p>{error&&<div className="gv-alert" role="alert">{error}</div>}{success&&<div className="gv-notice" role="status">{success}</div>}{!success&&<>{flow==='register'&&<label>Full name<input required minLength={2} maxLength={100} value={name} onChange={e=>setName(e.target.value)} autoComplete="name"/></label>}{needsEmail&&<label>Email<input required type="email" maxLength={254} value={email} onChange={e=>setEmail(e.target.value)} autoComplete="email"/></label>}{needsPassword&&<><label>Password<input required type="password" minLength={12} maxLength={72} value={password} onChange={e=>setPassword(e.target.value)} autoComplete="new-password"/></label><label>Confirm password<input required type="password" value={confirmation} onChange={e=>setConfirmation(e.target.value)} autoComplete="new-password"/></label></>}{needsToken&&loaded&&!token&&<div className="gv-alert" role="alert">This link is missing or expired. Request a new one.</div>}<button className="gv-primary" disabled={busy||(needsToken&&(!loaded||!token))}>{busy?'Processing…':copy[flow].action}</button></>}<div className="gv-row gv-between gv-wrap"><a href="/workspace">Back to sign in</a>{(flow==='register'||flow==='verify-email')&&<a href="/resend-verification">Resend verification</a>}{flow==='reset-password'&&<a href="/forgot-password">Request new reset link</a>}</div></form></div></main>;
}
