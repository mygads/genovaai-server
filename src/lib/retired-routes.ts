const legacyPrefixes=['/api/gateway','/api/customer/genovaai','/api/admin/genovaai','/api/payment'] as const;
const legacyAuth=['login','refresh','logout','profile','change-password'] as const;
const at=(p:string,root:string)=>p===root||p.startsWith(root+'/');
export function retiredApi(path:string){return legacyPrefixes.some(root=>at(path,root))||legacyAuth.some(action=>at(path,'/api/auth/'+action));}
export function retiredPage(path:string){return path==='/'||path==='/login'||['/dashboard','/admin','/payment'].some(root=>at(path,root));}
