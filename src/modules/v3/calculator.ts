// Exact arithmetic for explicitly written, unambiguous expressions only.
// Never evaluate arbitrary JavaScript or infer quantities from prose.
type Fraction={n:bigint;d:bigint};
const abs=(v:bigint)=>v<BigInt(0)?-v:v;
function gcd(a:bigint,b:bigint):bigint{a=abs(a);b=abs(b);while(b){const r=a%b;a=b;b=r;}return a||BigInt(1);}
function frac(n:bigint,d=BigInt(1)):Fraction{
 if(!d)throw Error('division by zero');
 if(d<BigInt(0)){n=-n;d=-d;}
 const g=gcd(n,d);n/=g;d/=g;
 if(abs(n).toString().length>120||d.toString().length>120)throw Error('arithmetic limit');
 return {n,d};
}
function display(f:Fraction){
 if(f.d===BigInt(1))return f.n.toString();
 let d=f.d,twos=0,fives=0;
 while(d%BigInt(2)===BigInt(0)){d/=BigInt(2);twos++;}
 while(d%BigInt(5)===BigInt(0)){d/=BigInt(5);fives++;}
 const places=Math.max(twos,fives);
 if(d!==BigInt(1)||places>60)return f.n.toString()+'/'+f.d.toString();
 const scaled=abs(f.n)*BigInt(10)**BigInt(places)/f.d;
 const digits=scaled.toString().padStart(places+1,'0');
 return (f.n<BigInt(0)?'-':'')+digits.slice(0,-places)+'.'+digits.slice(-places);
}
export function calculateExpression(question:string):{expression:string;answer:string}|null{
 const expression=question.trim().replace(/^(?:(?:berapa(?:\s+hasil)?|hitung(?:lah)?|calculate|compute|what\s+is)\s*:?\s*)/i,'').replace(/\s*(?:=\s*)?\?\s*$/,'').replace(/\s*=\s*$/,'').replace(/[×]/g,'*').replace(/[÷]/g,'/').replace(/[−]/g,'-').trim();
 if(!expression||expression.length>200||!/^[\d.()+*/\s-]+$/.test(expression)||!/\d/.test(expression)||!/[+*/-]/.test(expression))return null;
 // Reject ambiguous repeated signs and formatting such as "1 2".
 if(/\d\s+\d|[+*/]\s*[+*/]/.test(expression))return null;
 const tokens=expression.match(/\d+(?:\.\d+)?|[()+*/-]/g)||[];
 if(tokens.join('')!==expression.replace(/\s+/g,'')||tokens.length>80)return null;
 let i=0;
 const atom=():Fraction=>{
  const t=tokens[i++];
  if(t==='-'||t==='+'){const value=atom();return t==='-'?frac(-value.n,value.d):value;}
  if(t==='('){const x=sum();if(tokens[i++]!==')')throw Error('parenthesis');return x;}
  if(!t||!/^\d+(?:\.\d+)?$/.test(t)||t.length>32)throw Error('number');
  const [whole,decimal='']=t.split('.');return frac(BigInt(whole+decimal),BigInt(10)**BigInt(decimal.length));
 };
 const product=():Fraction=>{
  let x=atom();
  while(tokens[i]==='*'||tokens[i]==='/'){const op=tokens[i++],y=atom();x=op==='*'?frac(x.n*y.n,x.d*y.d):frac(x.n*y.d,x.d*y.n);}
  return x;
 };
 const sum=():Fraction=>{
  let x=product();
  while(tokens[i]==='+'||tokens[i]==='-'){const op=tokens[i++],y=product();x=frac(x.n*y.d+(op==='+'?BigInt(1):-BigInt(1))*y.n*x.d,x.d*y.d);}
  return x;
 };
 try{const value=sum();if(i!==tokens.length)return null;return {expression,answer:display(value)};}catch(e){if(e instanceof Error&&e.message==='division by zero')return null;return null;}
}
