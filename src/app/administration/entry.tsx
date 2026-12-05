'use client';
import {useEffect,useState} from 'react';
import AdminWorkspace from '@/components/v3/AdminWorkspace';
import {api} from '@/components/v3/web-api';
type Account={id:string;name:string|null;email:string;role:string};
export default function AdminEntry({user}:{user:Account}){
 const [error,setError]=useState('');
 useEffect(()=>{const show=(e:PageTransitionEvent)=>{if(e.persisted)window.location.reload()};window.addEventListener('pageshow',show);return ()=>window.removeEventListener('pageshow',show)},[]);
 async function logout(){try{await api('auth/logout',{method:'POST',body:'{}'});window.location.replace('/workspace')}catch(e){setError(e instanceof Error?e.message:'Sign out failed.');}}
 return <>{error&&<div role="alert" className="gv-root gv-alert">{error}</div>}<AdminWorkspace api={api} user={user} onSignOut={()=>void logout()}/></>;
}
