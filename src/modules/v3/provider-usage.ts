import {z} from 'zod';
const amount=z.number().int().min(0).max(10_000_000);
const schema=z.object({prompt_tokens:amount,completion_tokens:amount,total_tokens:amount}).refine(v=>v.total_tokens>=Math.max(v.prompt_tokens,v.completion_tokens));
export type ProviderUsage={promptTokens:number;completionTokens:number;totalTokens:number};
export function parseProviderUsage(value:unknown):ProviderUsage|null{
 const parsed=schema.safeParse(value);
 if(!parsed.success)return null;
 const u=parsed.data;return {promptTokens:u.prompt_tokens,completionTokens:u.completion_tokens,totalTokens:u.total_tokens};
}
