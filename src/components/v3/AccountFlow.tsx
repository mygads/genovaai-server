'use client';
import {useState,type FormEvent} from 'react';
export default function AccountFlow(){
 const [name,setName]=useState(''),[email,setEmail]=useState(''),[password,setPassword]=useState(''),[confirmation,setConfirmation]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[success,setSuccess]=useState('');
 async function submit(e:FormEvent){e.preventDefault();setError('');
  if(password!==confirmation){setError('Passwords do not match.');return;}
  if(new TextEncoder().encode(password).length>72){setError('Password must be at most 72 UTF-8 bytes.');return;}
  setBusy(true);
  try{const r=await fetch('/api/auth/register',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name,email,password})});const j=await r.json();if(!r.ok||!j.success)throw Error(j.error||'Registration failed.');setSuccess(j.message);setPassword('');setConfirmation('');}
  catch(e){setError(e instanceof Error?e.message:'Registration failed.');}finally{setBusy(false);}
 }
 return <main className="gv-root gv-auth"><div className="gv-auth-grid"><div><div className="gv-brand"><span><img src="/downloads/extension-logo.png" alt="" width={36} height={36}/></span>GenovaAI <small>V3</small></div><h1>Study on your terms.</h1><p>Your model. Your materials. Private study sessions.</p></div><form className="gv-card" onSubmit={submit}><h2>Create your account</h2><p className="gv-muted">Register and sign in directly. No email verification is required.</p>{error&&<div className="gv-alert" role="alert">{error}</div>}{success?<div className="gv-notice" role="status">{success}</div>:<><label>Full name<input required minLength={2} maxLength={100} value={name} onChange={e=>setName(e.target.value)} autoComplete="name"/></label><label>Email<input required type="email" maxLength={254} value={email} onChange={e=>setEmail(e.target.value)} autoComplete="email"/></label><label>Password<input required type="password" minLength={12} maxLength={72} value={password} onChange={e=>setPassword(e.target.value)} autoComplete="new-password"/></label><label>Confirm password<input required type="password" value={confirmation} onChange={e=>setConfirmation(e.target.value)} autoComplete="new-password"/></label><small>Use at least 12 characters. Keep your password safe; forgotten passwords can only be reset by the super administrator.</small><button className="gv-primary" disabled={busy}>{busy?'Creating account...':'Create account'}</button></>}<a href="/workspace">Back to sign in</a></form></div></main>;
}
