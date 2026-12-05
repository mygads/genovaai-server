'use client';
import {useEffect,useState,useCallback} from 'react';
import {Activity,HardDrive,Layers,Users,Clock,RefreshCw,ChevronLeft,ChevronRight,FileText,Hash,Info} from 'lucide-react';
import type {Api} from './Operations';
export type UsageSummary={openSessions:number;archivedSessions:number;processingSessions:number;documents:number;bytes:number;requests:number;requests30d:number;modelCalls:number;usageReports:number;reportedTokens:number;recentUsers:number;validLogins:number};
type SessionRow={id:string;userId:string;email:string;isActive:boolean;createdAt:string;archivedAt:string|null;lastActivityAt:string;documents:number;bytes:number;requests:number;requests30d:number;modelCalls:number;usageReports:number;reportedTokens:number;processing:number};
type Report={summary:UsageSummary;sessions:SessionRow[];total:number};
export const number=(value:number|undefined)=>typeof value==='number'?value.toLocaleString():'—';
export function bytes(value:number|undefined){if(typeof value!=='number')return '—';if(value===0)return '0 B';if(value<1024)return value+' B';if(value<1024*1024)return (value/1024).toFixed(1)+' KiB';if(value<1024**3)return (value/1024**2).toFixed(1)+' MiB';return (value/1024**3).toFixed(2)+' GiB';}
const time=(value:string|null)=>value?new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short'}).format(new Date(value)):'Never';
export default function AdminMonitoring({api,userId,overview=false,refreshKey=0}:{api:Api;userId?:string;overview?:boolean;refreshKey?:number}){
 const [report,setReport]=useState<Report|null>(null),[state,setState]=useState('all'),[offset,setOffset]=useState(0),[loading,setLoading]=useState(true),[error,setError]=useState('');
 const size=overview?1:15;
 const load=useCallback(async(signal?:AbortSignal)=>{setLoading(true);setError('');try{
  const params=new URLSearchParams({state,limit:String(size),offset:String(offset)});if(userId)params.set('userId',userId);
  const next=await api<Report>('admin/monitoring?'+params.toString(),{signal});if(!signal?.aborted)setReport(next);
 }catch(e){if(!signal?.aborted){setReport(null);setError(e instanceof Error?e.message:'Unable to load monitoring data.');}}finally{if(!signal?.aborted)setLoading(false)}},[api,state,offset,size,userId]);
 useEffect(()=>{const c=new AbortController();void load(c.signal);return ()=>c.abort();},[load,refreshKey]);
 const s=report?.summary;
 const cards=[
  {label:'Seen in last 15 min',value:number(s?.recentUsers),detail:number(s?.validLogins)+' valid login sessions',Icon:Users},
  {label:'Open study sessions',value:number(s?.openSessions),detail:number(s?.archivedSessions)+' archived',Icon:Layers},
  {label:'Sessions processing',value:number(s?.processingSessions),detail:'Queued or running work',Icon:Activity},
  {label:'Document storage',value:bytes(s?.bytes),detail:number(s?.documents)+' retained documents',Icon:HardDrive},
  {label:'Requests / 30 days',value:number(s?.requests30d),detail:number(s?.requests)+' retained requests',Icon:FileText},
  {label:'Reported model tokens',value:number(s?.reportedTokens),detail:number(s?.usageReports)+' usage reports / '+number(s?.modelCalls)+' model calls',Icon:Hash}
 ];
 return <><section className="gv-card gv-monitor-section"><div className="gv-row gv-between gv-wrap"><div><h2>{overview?'Usage at a glance':'Usage summary'}</h2><p className="gv-muted">{userId?'Selected user only':'Customer accounts only'} · Retained history</p></div>{!overview&&<button className="gv-secondary" disabled={loading} onClick={()=>void load()}><RefreshCw size={16}/> Refresh usage</button>}</div>
 {error&&<p role="alert" className="gv-alert">{error}</p>}{loading&&!report&&<p role="status" className="gv-muted">Loading usage statistics…</p>}
 <div className="gv-monitor-grid">{cards.map(({label,value,detail,Icon})=><div className="gv-monitor-stat" key={label}><div className="gv-row gv-between"><small>{label}</small><Icon size={17}/></div><strong>{value}</strong><small>{detail}</small></div>)}</div>
 <div className="gv-monitor-note"><Info size={17}/><span>Document storage counts original upload bytes, not total database disk usage. Token totals depend on provider usage reports and exclude deleted history. BYOK charges are billed by each user's provider; monetary spend is not available.</span></div></section>
 {!overview&&<section className="gv-card gv-monitor-section"><div className="gv-row gv-between gv-wrap"><div><h2>Study session activity</h2><p className="gv-muted">Read-only metadata. Session titles, files, prompts and answers are intentionally hidden.</p></div><label className="gv-monitor-filter">Session status<select value={state} onChange={e=>{setOffset(0);setState(e.target.value)}}><option value="all">All sessions</option><option value="open">Open</option><option value="archived">Archived</option><option value="processing">Processing</option></select></label></div>
 <div className="gv-table"><table className="gv-monitor-table"><thead><tr><th>Session / owner</th><th>Status</th><th>Last activity</th><th>Documents / storage</th><th>AI usage</th></tr></thead><tbody>{(report?.sessions||[]).map(row=><tr key={row.id}><td><strong title={row.id}>Session {row.id.slice(-8)}</strong><small>{row.email}</small></td><td><span className={'gv-badge '+(row.archivedAt?'':row.processing?'':'ok')}>{row.archivedAt?'Archived':row.processing?'Processing':'Open'}</span>{!row.isActive&&<small>Account disabled</small>}</td><td>{time(row.lastActivityAt)}<small>Created {time(row.createdAt)}</small></td><td><strong>{bytes(row.bytes)}</strong><small>{number(row.documents)} documents</small></td><td><strong>{number(row.reportedTokens)} tokens</strong><small>{number(row.requests)} requests · {number(row.modelCalls)} calls</small><small>{number(row.usageReports)} usage reports</small></td></tr>)}</tbody></table></div>
 {!report?.sessions.length&&!loading&&!error&&<div className="gv-empty"><Layers size={24}/>No matching study sessions.</div>}
 <div className="gv-row gv-between"><button className="gv-secondary" disabled={loading||offset===0} onClick={()=>setOffset(v=>Math.max(0,v-size))}><ChevronLeft size={16}/> Previous</button><small>{report?.total||0} sessions · Page {Math.floor(offset/size)+1} of {Math.max(1,Math.ceil((report?.total||0)/size))}</small><button className="gv-secondary" disabled={loading||offset+size>=(report?.total||0)} onClick={()=>setOffset(v=>v+size)}>Next <ChevronRight size={16}/></button></div></section>}</>;
}
