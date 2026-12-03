import {account} from '@/modules/v3/account';
export async function POST(req:Request){return account(req,'resend-verification');}
