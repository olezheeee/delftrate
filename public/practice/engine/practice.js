/* eslint-disable @typescript-eslint/no-unused-expressions */
// The practice page of any course. The page (index.html) says which course; course.json has its topics, notes, videos and
// question types, q/<topic>.json the questions with their answers, q/exam.json the predicted exams, figs.js the figures
// of the parts. The Calculus 1B page is the model; it is older and has its own copy of this code.
// The format of the data is described in content/resources/README.md ("Practice pages").
const C=await fetch('course.json').then(r=>r.json()),FIG=(await import(new URL('figs.js',location.href))).default;
const $=i=>document.getElementById(i),esc=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;'),bare=s=>esc(String(s).replace(/<[^>]+>|\$/g,''));
const load=(k,d)=>{try{return localStorage.getItem(k)??d}catch{return d}},save=(k,v)=>{try{localStorage.setItem(k,v)}catch{}};
// what is remembered in this browser is kept per course; the menu and the videos are shared by all of them
const key=k=>'prep-'+C.key+'-'+k,read=(k,d)=>{try{return JSON.parse(load(key(k),''))??d}catch{return d}},keep=(k,v)=>save(key(k),JSON.stringify(v));
const tex=el=>{if(!window.renderMathInElement)return;renderMathInElement(el,{delimiters:[{left:'$$',right:'$$',display:true},{left:'$',right:'$',display:false}],throwOnError:false});
 // a full stop or comma stays on the line of the formula before it
 el.querySelectorAll('.katex').forEach(k=>{if(k.closest('.katex-display,.nb'))return;const w=k.parentNode.className===''&&k.parentNode.tagName==='SPAN'&&k.parentNode.childNodes.length===1?k.parentNode:k,n=w.nextSibling,m=n?.nodeType===3&&/^[.,;:?!)%°’]+/.exec(n.data),B=k.querySelectorAll('.katex-html>.base'),b=B[B.length-1];
  if(!m||!b)return;const s=document.createElement('span');s.className='nb';s.textContent=m[0];n.data=n.data.slice(m[0].length);b.append(s)})};
const T=Object.fromEntries(C.topics.map(t=>[t.id,t])),ids=C.topics.map(t=>t.id);
// a part has a colour by its place in the list
const G=C.parts,col=g=>'c'+(G.findIndex(x=>x.id===g)+1);
let solid=new Set(read('solid',[])),cur=load(key('cur'),'');if(!T[cur])cur='';
// LOCAL: a developer's own computer. The recorded lectures are only there (too large for the repository), and so are
// the tools for checking (?scan, #sheet-...). The lecture slides and the real papers in s/ are shown everywhere.
const LOCAL=/^(localhost|127\.0\.0\.1)$/.test(location.hostname);
const get=u=>fetch(u).then(r=>{if(!r.ok)throw 0;return r.json()});

/* reads a formula that was typed and compares two of them by calculating both */
const CK=(()=>{
const FN={sin:Math.sin,cos:Math.cos,tan:Math.tan,arcsin:Math.asin,arccos:Math.acos,arctan:Math.atan,ln:Math.log,log:Math.log,exp:Math.exp,sinh:Math.sinh,cosh:Math.cosh,sqrt:Math.sqrt,cbrt:Math.cbrt,abs:Math.abs};
const NM={asin:'arcsin',acos:'arccos',atan:'arctan'},GR=['alpha','beta','gamma','omega','theta','rho','epsilon','varepsilon','delta','lambda','sigma','tau','phi','eta','nu','mu'];
const fact=v=>{if(Math.abs(v-Math.round(v))>1e-9||v<0||v>150)return NaN;let r=1;for(let i=2;i<=Math.round(v);i++)r*=i;return r};
const binom=(a,k)=>{let r=1;for(let i=0;i<Math.round(k);i++)r*=(a-i)/(i+1);return r};
function lex(s){
 s=s.replace(/\\(left|right|displaystyle|quad|qquad|,|;|!|:| )/g,' ').replace(/\\[dt]frac/g,'\\frac').replace(/\\(cdot|times)/g,'*').replace(/\\infty|∞|\binfinity\b|\binf\b/g,' Infinity ')
  .replace(/[−–]/g,'-').replace(/[·×]/g,'*').replace(/÷/g,'/').replace(/π/g,' pi ').replace(/√/g,' sqrt ').replace(/²/g,'^2').replace(/³/g,'^3').replace(/⁴/g,'^4').replace(/γ/g,' gamma ').replace(/ω/g,' omega ').replace(/\*\*/g,'^').replace(/,(?=\d{3}\b)/g,'');
 const t=[];let i=0,m;
 while(i<s.length){const r=s.slice(i);
  if(m=/^\s+/.exec(r)){i+=m[0].length;continue}
  if(m=/^(\d+(\.\d+)?|\.\d+)/.exec(r)){t.push({k:'n',v:+m[0],s:m[0]});i+=m[0].length;continue}
  if(m=/^Infinity/.exec(r)){t.push({k:'n',v:Infinity,s:'∞'});i+=8;continue}
  if(m=/^\\?([yY])_?\{?([12])\}?(\s*\((t|x)\))?/.exec(r)){t.push({k:'v',v:'y'+m[2]});i+=m[0].length;continue}
  if(m=/^([cCaA])_?\{?(\d)\}?/.exec(r)){t.push({k:'v',v:m[1].toLowerCase()+m[2]});i+=m[0].length;continue}
  if(m=/^S_\{?([N\d])\}?/.exec(r)){t.push({k:'v',v:'S'});i+=m[0].length;continue}
  if(m=/^\\?([a-zA-Z]+)/.exec(r)){let w=m[1],b=r[0]==='\\',f=0;
   const names=['varepsilon','epsilon','sigma','tau','phi','arcsin','arccos','arctan','binom','lambda','alpha','gamma','omega','theta','delta','frac','sqrt','cbrt','asin','acos','atan','sinh','cosh','beta','sin','cos','tan','exp','log','abs','rho','eta','ln','pi','mu','nu'];
   const n=names.find(n=>b?w===n||w.startsWith(n):w.toLowerCase().startsWith(n));
   if(n){f=n.length;i+=(b?1:0)+f;const q=NM[n]||n;t.push(q==='pi'?{k:'n',v:Math.PI,s:'π'}:GR.includes(q)?{k:'v',v:q==='varepsilon'?'epsilon':q}:{k:'f',v:q});continue}
   if(b)throw 'cmd '+w;
   const c=w[0];i++;t.push(c==='e'?{k:'n',v:Math.E,s:'e'}:{k:'v',v:c});continue}
  if('+-*/^()[]{}|!,'.includes(r[0])){t.push({k:r[0]});i++;continue}
  throw 'char '+r[0]}
 return t}
function parse(s){
 const t=lex(s);let p=0,bar=0;const pk=()=>t[p]?.k,eat=k=>{if(pk()!==k)throw 'need '+k;p++};
 const C={'(':')','[':']','{':'}'};
 const sum=()=>{let a=term();while(pk()==='+'||pk()==='-'){const o=t[p++].k;a=[o,a,term()]}return a};
 const term=()=>{if(pk()==='-'){p++;return ['neg',term()]}if(pk()==='+'){p++;return term()}
  let a=fac();for(;;){const k=pk();if(k==='*'||k==='/'){p++;const g=pk()==='-'?(p++,1):0;let b=fac();if(g)b=['neg',b];a=[k,a,b]}else if(starts())a=['*',a,fac(),1];else return a}};
 const starts=()=>{const k=pk();return k==='n'||k==='v'||k==='f'||k==='('||k==='['||k==='{'||k==='|'&&!bar};
 const post=a=>{for(;;){if(pk()==='!'){p++;a=['!',a]}else if(pk()==='^'){p++;a=['^',a,expo()]}else return a}};
 const expo=()=>{if(pk()==='-'){p++;return ['neg',expo()]}if(pk()==='+')p++;const tok=t[p];
  if(tok?.k==='f')return fac();const a=prim();return pk()==='^'?(p++,['^',a,expo()]):pk()==='!'?(p++,['!',a]):a};
 const grp=()=>{const o=pk();p++;const sb=bar;bar=0;const a=sum();bar=sb;eat(C[o]);return a};
 const one=()=>pk()==='{'?grp():tokDigit();
 const tokDigit=()=>{const q=t[p];if(q?.k==='n'&&/^\d{2,}$/.test(q.s)){const d=q.s[0];t[p]={k:'n',v:+q.s.slice(1),s:q.s.slice(1)};return ['n',+d,d]}return prim()};
 const prim=()=>{const q=t[p];if(!q)throw 'end';
  if(q.k==='n'){p++;return ['n',q.v,q.s]}if(q.k==='v'){p++;return ['v',q.v]}
  if('([{'.includes(q.k))return grp();
  if(q.k==='|'){p++;bar++;const a=sum();bar--;eat('|');return ['f','abs',a]}
  if(q.k==='f')return fun();throw 'tok '+q.k};
 const fun=()=>{const f=t[p++].v;
  if(f==='frac'){const a=one(),b=one();return ['/',a,b,2]}
  if(f==='binom'){if(pk()==='('){p++;const a=sum();eat(',');const b=sum();eat(')');return ['b',a,b]}const a=one(),b=one();return ['b',a,b]}
  if(f==='sqrt'){if(pk()==='['){p++;const n=sum();eat(']');return ['r',one(),n]}return ['f','sqrt',pk()==='('||pk()==='{'?grp():tokDigit()]}
  let e=null;if(pk()==='^'){p++;e=expo()}
  let a;if(pk()==='('||pk()==='{')a=grp();else if(pk()==='|'&&!bar)a=prim();else{a=pk()==='f'?fun():pw();while(pk()==='n'||pk()==='v'||pk()==='f'&&['frac','sqrt'].includes(t[p].v))a=['*',a,pw(),1]}
  if(e&&e[0]==='neg'&&e[1][1]===1&&f==='sin')return ['f','arcsin',a];
  const r=['f',f,a];return e?['^',r,e]:r};
 const pw=()=>post(prim());const fac=()=>post(prim());
 const a=sum();if(p<t.length)throw 'rest';return a}
function ev(a,V){switch(a[0]){case 'n':return a[1];case 'v':return a[1] in V?V[a[1]]:NaN;case '+':return ev(a[1],V)+ev(a[2],V);case '-':return ev(a[1],V)-ev(a[2],V);case '*':return ev(a[1],V)*ev(a[2],V);case '/':return ev(a[1],V)/ev(a[2],V);case 'neg':return -ev(a[1],V);
 case '^':{const b=ev(a[1],V),e=ev(a[2],V);if(b<0&&Math.abs(e-Math.round(e))>1e-9){for(const d of [3,5,7]){const n=e*d;if(Math.abs(n-Math.round(n))<1e-9)return Math.pow(-b,e)*(Math.round(n)%2?-1:1)}}return Math.pow(b,e)}
 case '!':return fact(ev(a[1],V));case 'b':return binom(ev(a[1],V),ev(a[2],V));case 'r':{const v=ev(a[1],V),n=ev(a[2],V);return n%2&&v<0?-Math.pow(-v,1/n):Math.pow(v,1/n)}case 'f':return FN[a[1]](ev(a[2],V))}}
const vars=(a,S=new Set())=>{if(a[0]==='v')S.add(a[1]);else a.slice(1).forEach(x=>Array.isArray(x)&&vars(x,S));return S};
let sd=1;const rnd=()=>(sd=(sd*48271)%2147483647)/2147483647;
const INT=['n','N','k'],PAR=v=>/^(c\d?|C\d?|a[01]|[ABDEFKC])$/.test(v);
const near=(a,b,t=1e-7)=>a===b||isFinite(a)&&isFinite(b)&&Math.abs(a-b)<=t*Math.max(1e-3,Math.abs(a),Math.abs(b));
function pts(vs,n=26){sd=7;return Array.from({length:n},(_,i)=>{const o={};for(const v of vs)o[v]=INT.includes(v)?1+i%9:v==='S'?rnd()*3:(.15+1.7*rnd())*(i%3===2?-1:1);return o})}
/* same value everywhere (dec: a rounded decimal is accepted for a number) */
function same(A,B,o={}){const vs=new Set([...vars(A),...vars(B)]);if(o.C){vs.delete('C')}
 const P=pts(vs);if(o.C)P.forEach(p=>p.C=0);
 if(!vs.size){const a=ev(A,{C:0}),b=ev(B,{C:0});return near(a,b)||typeof o.dec==='number'&&o.dec<1&&Math.abs(a-b)<=o.dec||!!o.dec&&!(o.dec<1)&&isFinite(b)&&Math.abs(a-b)<=1.01e-3*Math.abs(b)}
 let ok=0,d=null;for(const p of P){const a=ev(A,p),b=ev(B,p);if(!isFinite(b)||o.C&&!isFinite(a))continue;if(!isFinite(a))return false;
  if(o.C){if(d===null){d=a-b;ok++;continue}if(!near(a-b,d,1e-6)&&Math.abs(a-b-d)>1e-7*Math.abs(b))return false}else if(!near(a,b))return false;ok++}
 return ok>2}
/* same family of functions: the constants may have other names or another order */
function span(A,B){const go=X=>{const vs=[...vars(X)],pr=vs.filter(PAR),fr=vs.filter(v=>!PAR(v));return {pr,fr,X}},a=go(A),b=go(B),P=pts(new Set([...a.fr,...b.fr]),40).map(p=>{for(const k in p)if(!INT.includes(k))p[k]=Math.abs(p[k]);return p});
 const col=g=>{const z={};g.pr.forEach(k=>z[k]=0);const at=o=>P.map(p=>ev(g.X,{...p,...z,...o})),q=at({}),F=g.pr.map(k=>at({[k]:1}).map((v,i)=>v-q[i]));
  const t=at(Object.fromEntries(g.pr.map((k,i)=>[k,i+2])));if(t.some((v,i)=>!near(v,q[i]+F.reduce((s,f,j)=>s+(j+2)*f[i],0),1e-6)))return null;return {q,F}};
 const x=col(a),y=col(b);if(!x||!y||[x,y].some(g=>[g.q,...g.F].flat().some(v=>!isFinite(v))))return false;
 const orth=()=>{const Q=[];const res=v=>{let w=v.slice();for(let r=0;r<2;r++)for(const q of Q){const c=q.reduce((s,z,i)=>s+z*w[i],0);w=w.map((z,i)=>z-c*q[i])}return w},nr=v=>Math.hypot(...v);return {add(v){const w=res(v),n=nr(w);if(n>1e-7*nr(v)&&n>1e-9){Q.push(w.map(z=>z/n));return 1}return 0},has(v){return nr(res(v))<=1e-6*Math.max(nr(v),1)}, get n(){return Q.length}}};
 const s=orth(),u=orth();x.F.forEach(f=>s.add(f));y.F.forEach(f=>u.add(f));
 return s.n===u.n&&y.F.every(f=>s.has(f))&&x.F.length===s.n&&u.has(x.q.map((v,i)=>v-y.q[i]))}
/* interval: (-1, 3], (-inf, 2) */
function ival(s){const m=/^\s*(\\left)?\s*([([])(.+),(.+?)(\\right)?\s*([)\]])\s*$/.exec(s.replace(/≤/g,''));if(!m)throw 'interval';return [m[2],ev(parse(m[3]),{}),ev(parse(m[4]),{}),m[6]]}
const list=s=>s.replace(/\band\b|;/g,',').replace(/[{}]/g,m=>m).split(',').map(x=>x.replace(/^\s*\$?\s*[a-z](_\d)?\s*=/i,'')).flatMap(x=>/±|\\pm|\+-|\+\/-/.test(x)?[x.replace(/±|\\pm|\+\/?-/,'+'),x.replace(/±|\\pm|\+\/?-/,'-')]:[x]).map(parse);
const strip=s=>s.replace(/^\s*[a-zA-Z](_?\w)?('*|_\w+)?(\([a-z](,[a-z])?\))?\s*(=|≈)/,'').replace(/=\s*$/,'');
/* 1 right, 0 wrong, -1 can't be read */
function check(f,s){const [k,,v]=f;try{
 if(k==='i'){let a;try{a=ival(s)}catch{return -1}const b=ival(v);if(isNaN(a[1])||isNaN(a[2]))return -1;return +(a[0]===b[0]&&a[3]===b[3]&&near(a[1],b[1])&&near(a[2],b[2]))}
 if(k==='s'){const a=list(s),b=list(v);return +(b.every(x=>a.some(y=>same(y,x)))&&a.every(x=>b.some(y=>same(x,y))))}
 const A=parse(strip(s)),B=parse(v);
 if(k==='g')return +span(A,B);if(k==='p')return +span(['+',parse(f[3]),A],['+',parse(f[3]),B]);if(k==='C')return +same(A,B,{C:1});
 return +same(A,B,{dec:f[3]<1?f[3]:/\d?\.\d/.test(s)||f[3]})}catch{return -1}}
/* shows how the typed answer was read */
function tx(a,p=0){const w=(s,q)=>q<p?'\\left('+s+'\\right)':s;switch(a[0]){
 case 'n':return a[2]==='e'?'e':a[2]==='π'?'\\pi ':a[2]==='∞'?'\\infty ':a[2]??String(a[1]);
 case 'v':return a[1].length===2&&/\d/.test(a[1])?a[1][0]+'_'+a[1][1]:GR.includes(a[1])?'\\'+a[1]+' ':a[1]==='S'?'S_N':a[1];
 case '+':return w(tx(a[1],1)+'+'+tx(a[2],1.5),1);case '-':return w(tx(a[1],1)+'-'+tx(a[2],1.5),1);case 'neg':return w('-'+tx(a[1],1.5),1);
 case '*':{const l=tx(a[1],2),r=tx(a[2],2.2);return w(l+(/^[\d]/.test(r)||!a[3]&&/\d$/.test(l)&&/^\\frac/.test(r)?'\\cdot ':' ')+r,2)}
 case '/':return '\\frac{'+tx(a[1])+'}{'+tx(a[2])+'}';
 case '^':{const b=a[1][0]==='f'&&a[1][1]!=='abs'||'/r'.includes(a[1][0])?'\\left('+tx(a[1])+'\\right)':tx(a[1],3.5);return b+'^{'+tx(a[2])+'}'}
 case '!':return tx(a[1],4)+'!';case 'b':return '\\binom{'+tx(a[1])+'}{'+tx(a[2])+'}';case 'r':return '\\sqrt['+tx(a[2])+']{'+tx(a[1])+'}';
 case 'f':return a[1]==='sqrt'?'\\sqrt{'+tx(a[2])+'}':a[1]==='cbrt'?'\\sqrt[3]{'+tx(a[2])+'}':a[1]==='abs'?'\\left|'+tx(a[2])+'\\right|':'\\'+a[1]+'\\left('+tx(a[2])+'\\right)'}}
function show(f,s){try{if(f[0]==='i'){const m=/^\s*([([])(.+),(.+)([)\]])\s*$/.exec(s);return m[1]+tx(parse(m[2]))+',\\,'+tx(parse(m[3]))+m[4]}if(f[0]==='s')return list(s).map(x=>tx(x)).join(',\\;');return tx(parse(strip(s)))}catch{return ''}}
return {parse,ev,vars,same,span,check,show,tx,ival,list}})();

/* ---- answers. A question has fields F, each of a kind k, with a prompt p:
   mc     o: the options, the right one first (shown in a mixed order, unless fix is set, and then c is the index of the right one)
   tf     c: true or false            multi  o: the options, c: the indexes of all right ones
   num    v: the number, u: its unit, tol: how far off is right (0.01 = 1 %), abs: the same as a plain difference, alt: other right values
   expr   v: the formula              self   pts: the marking points [text, points], for an answer on paper */
const shuf=(n,s)=>{let x=[...s].reduce((h,c)=>(h*33^c.charCodeAt(0))>>>0,5381)%2147483646+1;const a=[...Array(n).keys()];for(let i=n-1;i>0;i--){x=x*48271%2147483647;const j=x%(i+1);[a[i],a[j]]=[a[j],a[i]]}return a};
const optsOf=(f,s)=>f.k==='tf'?[['True',f.c===true],['False',f.c===false]]:f.k==='multi'?f.o.map((o,i)=>[o,f.c.includes(i)]):f.fix?f.o.map((o,i)=>[o,i===f.c]):shuf(f.o.length,s).map(i=>[f.o[i],i===0]);
const isO=f=>'mc tf multi'.split(' ').includes(f.k),auto=F=>F?.some(f=>f.k!=='self');
const round=v=>{const a=Math.abs(v);return a!==0&&(a>=1e5||a<1e-3)?v.toExponential(3).replace(/\.?0+e/,'e').replace(/e\+?(-?)(\d+)/,' \\cdot 10^{$1$2}'):String(+v.toPrecision(4))};
// a number as people type it: 3.49, 3,49, 3.49 m/s, 1.2e5, 1.2*10^5, 3/4
// One comma before exactly three digits can be thousands (1,234) or a decimal comma (0,125). It is a decimal
// comma after a zero, and with dec; otherwise thousands. judge takes the answer when either reading is right.
const toNum=(s,dec)=>{let x=s.trim().replace(/[−–]/g,'-').replace(/^[a-zA-Z_ΔδσρωαθµμνητφΩ ]+=\s*/,'').replace(/(\d)\s+(?=\d{3}\b)/g,'$1');
 const one=/^-?\d{1,3},\d{3}([^\d,.]|$)/.test(x);
 if(/^-?\d+,\d+(\D|$)/.test(x)&&(!/^-?\d{1,3}(,\d{3})+(\.|\D|$)/.test(x)||one&&(dec||/^-?0+,/.test(x))))x=x.replace(',','.');else x=x.replace(/,(?=\d{3})/g,'');
 const m=/^([-+]?(?:\d+\.?\d*|\.\d+))\s*(?:[eE]([-+]?\d+)|(?:[*x×·]\s*10\s*\^?\s*\(?([-+]?\d+)\)?))?\s*(°|%|[a-zA-ZµμΩ][^\d]*[\d²³⁻¹^/·*\-a-zA-Z² ]*)?$/.exec(x);
 if(m)return +m[1]*10**+(m[2]??m[3]??0);
 try{const v=CK.ev(CK.parse(x),{});return isFinite(v)?v:NaN}catch{return NaN}};
// alt: other values that are right too, such as the result with the spare value that a paper offers for an earlier part
const okNum=(f,x)=>[f.v,...(f.alt||[])].some(v=>Math.abs(x-v)<=Math.max(f.abs??0,Math.max(f.tol??.01,.005)*Math.abs(v),1e-12));
const sameSet=(a,b)=>a.length===b.length&&a.every(x=>b.includes(x));
// 1 right, 0 wrong, -1 can't be read, null not filled in (or not for the computer to judge)
const judge=(F,s,v)=>F.map((f,i)=>{const x=v[i];if(f.k==='self'||x==null||x===''||Array.isArray(x)&&!x.length)return null;
 if(f.k==='multi')return +sameSet(x,f.c);if(isO(f))return +optsOf(f,s+i)[x][1];
 if(f.k==='num'){const n=toNum(x);return isNaN(n)?-1:+(okNum(f,n)||okNum(f,toNum(x,1)))}return CK.check(['e','',f.v,f.tol??0],x)});
/* v: what was filled in, r: the judgement, open: the answers are shown */
const fields=(F,s,v=[],r=[],open)=>`<div class="fs">${F.map((f,i)=>{const R=r[i],c=R===1?' yes':R===0||R===-1?' no':'',L=f.p?`<p id="${s}l${i}">${f.p}</p>`:'',by=f.p?`aria-labelledby="${s}l${i}"`:'aria-label="Your answer"';
 if(f.k==='self')return open?`<div class="f">${L}<ul class="marks">${f.pts.map(([t,p],j)=>`<li><label><input type="checkbox" data-m="${i}-${j}" data-w="${p}" ${v[i]?.includes(j)?'checked':''}><span>${t}</span><b>${p}</b></label></li>`).join('')}</ul></div>`:L?`<div class="f">${L}</div>`:'';
 if(isO(f)){const o=optsOf(f,s+i),M=f.k==='multi',on=j=>M?v[i]?.includes(j):v[i]===j,pic=o.some(x=>/<svg|<img/.test(x[0])),sm=!pic&&o.every(x=>bare(x[0]).length<26&&!x[0].includes('\\frac')),show=open||R===1;
  return `<div class="f${c}">${L}<div class="op${pic?' g':sm?' s':''}" role="${M?'group':'radiogroup'}" ${by}>${o.map((x,j)=>`<button type="button" role="${M?'checkbox':'radio'}" aria-checked="${!!on(j)}" data-o="${i}-${j}" class="${on(j)&&(R===0||open)&&!x[1]?'no':show&&x[1]?'yes':''}"><i>${on(j)&&(R===0||open)&&!x[1]?'✗':show&&x[1]?'✓':M?'':'ABCDEFGH'[j]}</i><span>${x[0]}</span></button>`).join('')}</div></div>`}
 const V=R===1?'✓ Right':R===-1?'I can’t read this. Type a number, such as 12.5 or 1.2e5.':R===0?(open?'✗ Right answer: ':'✗ Not right yet'):open?'Answer: ':'',A=f.k==='num'?'$'+(f.show??round(f.v))+'$'+(f.u?' '+f.u:''):'$'+(f.show??f.v)+'$';
 return `<div class="f${c}">${L}<div class="ti"><input type="text" ${f.k==='num'?'inputmode="text"':''} data-t="${i}" ${by} placeholder="${f.k==='num'?'a number':'a formula'}" value="${esc(v[i]||'').replace(/"/g,'&quot;')}" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done">${f.u?`<span class="un">${f.u}</span>`:''}${f.k==='expr'?'<span class="pv"></span>':''}</div>${V?`<p class="v">${V}${open&&R!==1?A:''}</p>`:''}</div>`}).join('')}</div>`;
const KEYS=[['π','pi'],['√','sqrt('],['xⁿ','^('],['θ','theta'],['ω','omega'],['( )','()'],['a/b','/']];
const keys=F=>F.some(f=>f.k==='expr')?`<div class="keys" role="group" aria-label="Symbols">${KEYS.map(k=>`<button type="button" data-k="${k[1]}" aria-label="Insert ${k[1]}">${k[0]}</button>`).join('')}<details class="how2"><summary>How to type</summary><p>Any equal form is right. <code>x^2</code> <code>1/2</code> <code>sqrt(3)</code> <code>m*g/2</code></p></details></div>`:'';
const grab=el=>{const v=[];el.querySelectorAll('[data-t]').forEach(i=>v[i.dataset.t]=i.value.trim());el.querySelectorAll('[role=radio][aria-checked=true]').forEach(b=>{const [i,j]=b.dataset.o.split('-');v[i]=+j});
 el.querySelectorAll('[role=checkbox]').forEach(b=>{const [i,j]=b.dataset.o.split('-');v[i]=v[i]||[];if(b.getAttribute('aria-checked')==='true')v[i].push(+j)});el.querySelectorAll('[data-m]').forEach(b=>{const [i,j]=b.dataset.m.split('-');v[i]=v[i]||[];if(b.checked)v[i].push(+j)});return v};
const SPEC={},specOf=i=>{const c=i.closest('[data-s]');return c&&SPEC[c.dataset.s]};
const prev=i=>{const p=i.parentNode.querySelector('.pv'),s=i.value.trim(),F=specOf(i);if(!p||!F)return;if(!s){p.textContent='';return}const t=CK.show(['e'],s);if(t&&window.katex)katex.render(t,p,{throwOnError:false});else p.textContent='…'};
let lastIn=null;
document.addEventListener('focusin',e=>{if(e.target.matches?.('[data-t]'))lastIn=e.target});
document.addEventListener('input',e=>{if(e.target.matches?.('[data-t]'))prev(e.target)});
document.addEventListener('mousedown',e=>{if(e.target.closest?.('[data-k]'))e.preventDefault()});
document.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.matches?.('[data-t]')){e.preventDefault();(e.target.closest('.card')?.querySelector('[data-a=check]')||e.target.closest('li')?.querySelector('[data-pc]'))?.click()}
 const o=e.target.closest?.('.op button');if(o&&/^Arrow/.test(e.key)){const a=[...o.parentNode.children],n=a[(a.indexOf(o)+(/Down|Right/.test(e.key)?1:a.length-1))%a.length];e.preventDefault();n.focus()}});
document.addEventListener('click',e=>{const k=e.target.closest('[data-k]'),o=e.target.closest('[data-o]');
 if(k){const box=k.closest('.card,li'),i=lastIn&&box.contains(lastIn)?lastIn:box.querySelector('[data-t]'),t=k.dataset.k,a=i.selectionStart??i.value.length,z=i.selectionEnd??a;i.value=i.value.slice(0,a)+t+i.value.slice(z);i.focus();const p=a+t.length-(t==='()'?1:0);i.setSelectionRange(p,p);prev(i)}
 if(o){if(o.getAttribute('role')==='checkbox')o.setAttribute('aria-checked',o.getAttribute('aria-checked')!=='true');else o.parentNode.querySelectorAll('button').forEach(b=>b.setAttribute('aria-checked',b===o))}});
/* ---- a question: a story shared by several (stem), the question, a picture. A picture is SVG code or the address of an image */
const pic=f=>!f?'':[].concat(f).map(x=>`<div class="qfig">${/^\s*</.test(x)?x:`<img src="${esc(x)}" alt="" loading="lazy">`}</div>`).join('');
const stem=s=>s?`<div class="stem">${s.text||''}${pic(s.fig)}</div>`:'';
const ask=q=>stem(q.stem)+q.q+pic(q.fig);
const box=t=>t?`<p class="tr"><b>The trap.</b> ${t}</p>`:'';
// the solution: one text, or steps [name, text]
const sol=q=>(Array.isArray(q.a)?q.a.map(([n,t])=>`<div class="stp"><b>${n}</b>${t}</div>`).join(''):q.a||'')+pic(q.afig)+box(q.t);

const inG=g=>ids.filter(k=>T[k].g===g),full=k=>(T[k].lab?T[k].lab+': ':'')+T[k].t;
// the figure of a part, drawn by figs.js at moment p of its motion: a whole number is the picture at rest
const shape=(g,p=0,a=0)=>FIG[g]?.draw(p,a)||'';
const fig=g=>`<svg viewBox="0 0 200 80" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" role="img" aria-label="${esc(G.find(x=>x.id===g).alt||'')}">${shape(g)}</svg>`;
// the side menu can be small, with only the numbers. It is small while videos are on, and opens over the page then
const MN='<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 4 4 9l5 5M14 4 9 9l5 5"/></svg>';
let mini=load('calcmap-side','')==='small',peek=false;
const small=()=>document.documentElement.classList.contains('ck')?!peek:mini;
const menuSize=()=>{document.documentElement.classList.toggle('sm',small());document.documentElement.classList.toggle('peek',peek);const b=$('mn');if(b){b.setAttribute('aria-expanded',!small());b.title=small()?'Show menu':'Hide menu';b.querySelector('b').textContent=b.title}};
const shut=()=>{if(peek){peek=false;menuSize()}};
const tick='<span class="ok" role="img" aria-label="Known"></span>';
// questions right per topic, remembered so that the start page can show it without loading every question
let prog=read('prog',{});
function nav(){
 const n=[...solid].filter(k=>T[k]).length;$('cnt').textContent=n?n+' of '+ids.length+' known':'';
 $('cont').textContent=cur?'Continue: '+T[cur].t:'Start';$('cont').href='#'+(cur||ids[0]);
 $('tree').innerHTML=G.map(({id:g,name:t})=>`<section class="pt1 ${col(g)}" data-g="${g}"><header><h2><a href="#${inG(g).find(k=>!solid.has(k))||inG(g)[0]}">${t}</a></h2>${fig(g)}</header><ul class="rows">${inG(g).map(k=>`<li><a href="#${k}"><span class="l">${T[k].n}</span><b>${esc(T[k].t)}</b>${prog[k]?.[0]?`<span class="p">${prog[k][0]} / ${prog[k][1]}</span>`:''}${solid.has(k)?tick:''}</a></li>`).join('')}</ul></section>`).join('');
 $('side').innerHTML=`<button type="button" id="mn" aria-expanded="${!small()}">${MN}<b>Hide menu</b></button>`+G.map(({id:g})=>`<div class="${col(g)}">${inG(g).map(k=>`<a href="#${k}${tab==='notes'?'':'-'+tab}" ${k===cur?'aria-current="page"':''} title="${esc(T[k].t)}"><span>${T[k].n}</span><b>${esc(T[k].t)}</b>${solid.has(k)?tick:''}</a>`).join('')}</div>`).join('');
 $('pick').innerHTML=G.map(({id:g,name:t})=>`<optgroup label="${esc(t)}">${inG(g).map(k=>`<option value="${k}" ${k===cur?'selected':''}>${esc(full(k))}${solid.has(k)?' ✓':''}</option>`).join('')}</optgroup>`).join('');
}
let tab='notes';
const CKB='<button type="button" class="ckbtn" popovertarget="ckp">COOKED ATTENTION SPAN</button>';
const LEV=[['e','Easy'],['m','Medium'],['h','Exam style'],['x','Past exams']];
let done=new Set(read('q',[])),miss=new Set(read('miss',[])),pos=read('pos',{}),skip={};
// the questions of a topic, loaded when they are needed. PAST: real exam questions and papers; after a failed load the next call tries again
const bank={};let PASTP,past={past:[],real:[]},lev='e';
const PAST=()=>PASTP||(PASTP=get('s/past.json').then(p=>{past={past:p.past||[],real:p.real||[]};return p}).catch(()=>{PASTP=null;return null}));PAST();
const fill=k=>bank[k]||(bank[k]=get('q/'+k+'.json').then(a=>bank[k]=a).catch(()=>{delete bank[k];return null}));
const Q=l=>l==='x'?past.past.filter(q=>q.topic===cur):(Array.isArray(bank[cur])?bank[cur]:[]).filter(q=>q.l===l);
const right=a=>a.filter(q=>done.has(q.id)).length;

/* one question at a time. A player shows list() in el; pos remembers where you were in each list */
const PL={};
function play(el,key,list,o={}){
 const p=PL[el.id]={el,key,list,o,open:0,hint:0,i:0,msg:'',end:0,v:[],r:[]};skip[key]=skip[key]||new Set();
 const a=list(),k=a.findIndex(q=>q.id===pos[key]);p.i=k<0?Math.max(0,a.findIndex(q=>!done.has(q.id))):k;
 if(a.length&&right(a)===a.length)p.end=1;draw(p)}
const ARW=(d,l,x)=>`<button type="button" class="ar" data-a="${d}" aria-label="${l}"><svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${x}"/></svg></button>`;
function draw(p){
 const a=p.list(),q=a[p.i],sk=skip[p.key],E=p.el;if(!q){E.innerHTML='';return}
 const st=q=>done.has(q.id)?'r':miss.has(q.id)?'w':sk.has(q.id)?'s':'',SN={r:', right',w:', not right yet',s:', skipped','':''},A=auto(q.F);
 const bar=`<nav class="nums${p.all?' all':''}" aria-label="Questions">${ARW('left','Earlier questions','M11 3 5 9l6 6')}<ol>${a.map((q,i)=>`<li><button type="button" class="num ${st(q)}" data-a="jump" data-i="${i}" aria-label="Question ${i+1}${SN[st(q)]}" ${i===p.i&&!p.end?'aria-current="true"':''}>${i+1}</button></li>`).join('')}</ol>${ARW('right','Later questions','M7 3l6 6-6 6')}</nav>`;
 if(p.end){E.innerHTML=`<div class="card" tabindex="-1">${bar}<div class="ask"><b>You got all ${a.length} right.</b></div><div class="go2">${p.o.next||''}<button class="btn" data-a="again">Go through them again</button></div></div>`;strip(p);return}
 E.innerHTML=`<div class="card" tabindex="-1"><div class="top"><b>${p.i+1} of ${a.length}</b><button class="plain" data-a="all" aria-expanded="${!!p.all}">${p.all?'Show one row':'Show all'}</button><span class="sc"></span></div>${bar}
 <div class="ask">${p.msg?`<p class="mut" style="font-size:16px;margin-bottom:10px">${p.msg}</p>`:''}${q.src?`<span class="src">${q.src}</span>`:''}${ask(q)}</div>
 ${q.F?`<div data-s="q">${fields(q.F,q.id,p.v,p.r,p.open)}</div>${p.open?'':keys(q.F)}`:''}
 <div aria-live="polite">${p.res?`<p class="res${p.res[0]?' y':''}">${p.res[1]}</p>`:''}${p.hint?`<div class="hint"><b>Hint.</b> ${q.h}</div>`:''}${p.open?`<div class="ans">${sol(q)}</div>`:''}</div>
 <div class="go2">${p.open?`<label><input type="checkbox" data-a="ok" ${done.has(q.id)?'checked':''}>${A?'Count it as right':'I got it right'}</label><button class="plain" data-a="hide">Hide solution</button><button class="btn on" data-a="next">Next</button>`:`${A?'<button class="btn on" data-a="check">Check</button>':''}<button class="${A?'plain':'btn on'}" data-a="open">Solution</button>${q.h?`<button class="plain" data-a="hint" ${p.hint?'disabled':''}>Hint</button>`:''}<button class="plain" data-a="skip">Skip</button>`}</div></div>`;
 if(p.seen!==q.id+cur){p.seen=q.id+cur;E.querySelectorAll('.ask,.ask~[data-s]').forEach(e=>e.classList.add('new'))}
 SPEC.q=q.F;
 strip(p);count(p);tex(E);E.querySelectorAll('[data-t]').forEach(prev)}
/* keeps the current circle in the middle of the row, and switches the arrows off at the ends */
function strip(p){const o=p.el.querySelector('.nums ol'),c=o.querySelector('[aria-current]'),[L,R]=p.el.querySelectorAll('.ar'),at=()=>{L.disabled=o.scrollLeft<2;R.disabled=o.scrollLeft+o.clientWidth>o.scrollWidth-2};if(c&&!p.all)o.scrollLeft=c.offsetLeft-(o.clientWidth-c.offsetWidth)/2;at();o.addEventListener('scroll',at,{passive:true});p.el.querySelector('.nums').classList.toggle('fit',!p.all&&L.disabled&&R.disabled)}
function count(p){const e=p.el.querySelector('.sc');if(e)e.textContent=right(p.list())+' right'}
function go(p,i,msg=''){p.i=i;p.open=p.hint=p.end=0;p.v=[];p.r=[];p.res=null;p.msg=msg;const q=p.list()[i];if(q){pos[p.key]=q.id;keep('pos',pos)}draw(p);land(p)}
function land(p){const c=p.el.querySelector('.card');c.focus({preventScroll:true});const t=c.getBoundingClientRect().top;if(t<110||t>innerHeight*.6)c.scrollIntoView()}
function forward(p){
 const a=p.list(),n=a.findIndex((q,i)=>i>p.i&&!done.has(q.id));if(n>=0)return go(p,n);
 const f=a.findIndex(q=>!done.has(q.id));if(f<0){p.end=1;draw(p);land(p);return}
 go(p,f,f===p.i?'This is the last one you haven’t got right yet.':'You’ve reached the end. These are the ones you skipped or didn’t get right.')}
const empty=v=>v.every(x=>x==null||x===''||Array.isArray(x)&&!x.length);
function act(e){
 const b=e.target.closest('[data-a]'),r=b&&b.closest('.pl1');if(!r)return;const p=PL[r.id],q=p.list()[p.i],k=b.dataset.a;
 if(e.type==='change'){if(k==='ok'){done[b.checked?'add':'delete'](q.id);keep('q',[...done]);count(p);{const c=r.querySelectorAll('.num')[p.i];if(b.checked)c.classList.remove('w','s');c.classList.toggle('r',b.checked)}p.o.tick?.()}return}
 const hold=()=>{if(q.F)p.v=grab(r)};
 if(k==='check'){hold();p.r=judge(q.F,q.id,p.v);const n=q.F.filter(f=>f.k!=='self').length,g=p.r.filter(x=>x===1).length;p.msg='';
  if(empty(p.v))p.res=[0,'Fill in or choose an answer first.'];
  else if(g===n){p.res=[1,'Right!'];p.open=1;done.add(q.id);miss.delete(q.id);skip[p.key].delete(q.id);keep('q',[...done]);p.o.tick?.()}
  else p.res=[0,p.r.includes(-1)?'One of your answers can’t be read.':n>1?g+' of '+n+' right.'+(p.r.some((x,i)=>x===null&&q.F[i].k!=='self')?' Not everything is filled in yet.':' Change the ones marked ✗ and check again.'):q.h?'Not right. Try again, or look at the hint.':'Not right. Try again, or look at the solution.'];
  if(p.r.includes(0)&&!done.has(q.id))miss.add(q.id);keep('miss',[...miss]);
  draw(p);r.querySelector(p.open?'[data-a=next]':'[data-a=check]').focus({preventScroll:true});return}
 if(k==='jump')return go(p,+b.dataset.i);
 if(k==='left'||k==='right'){const o=r.querySelector('.nums ol');o.scrollBy({left:(k==='left'?-.8:.8)*o.clientWidth,behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'auto':'smooth'});return}
 if(k==='all'){hold();p.all=!p.all;draw(p);r.querySelector('[data-a=all]').focus({preventScroll:true});return}
 if(k==='open'||k==='hint')hold();
 if(k==='open'){if(auto(q.F)){p.r=judge(q.F,q.id,p.v);p.res=null}p.open=1;p.msg='';p.sk=skip[p.key].delete(q.id);draw(p);r.querySelector('[data-a=next]').focus({preventScroll:true})}
 if(k==='hide'){p.open=0;p.r=[];p.res=null;if(p.sk&&!done.has(q.id))skip[p.key].add(q.id);p.sk=0;draw(p);r.querySelector('[data-a=open]').focus({preventScroll:true})}
 if(k==='hint'&&!p.hint){p.hint=1;draw(p);r.querySelector('[data-a=check],[data-a=open]').focus({preventScroll:true})}
 if(k==='skip'){skip[p.key].add(q.id);forward(p)}
 if(k==='next')forward(p);if(k==='again')go(p,0)}
document.addEventListener('click',act);document.addEventListener('change',act);

function tally(){let a=0,b=0;document.querySelectorAll('[data-f]').forEach(e=>{const k=Q(e.dataset.f),n=right(k);a+=n;b+=k.length;e.hidden=!k.length;e.querySelector('small').textContent=n+' / '+k.length});prog[cur]=[a,b];keep('prog',prog)}
function quiz(){
 const l=lev,has=LEV.filter(x=>Q(x[0]).length),nx=has[has.findIndex(x=>x[0]===l)+1];document.querySelectorAll('[data-f]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.f===lev));
 $('lvd').textContent=bank[cur]&&PASTP?'':'Some questions didn’t load. Reload the page to try again.';
 play($('quiz'),cur+lev,()=>Q(l),{tick:tally,next:nx?`<button class="btn on" data-f2="${nx[0]}">Go to ${nx[1].toLowerCase()}</button>`:''});tally()}
async function openQuiz(){
 const t=cur;await Promise.all([fill(t),PAST()]);if(cur!==t||tab!=='practise'||!$('quiz'))return;
 lev=load('calcmap-lev','e');if(!LEV.some(x=>x[0]===lev)||!Q(lev).length)lev=LEV.find(x=>Q(x[0]).length)?.[0]||'e';quiz()}
// a video is a picture with a play button. The pictures come from YouTube; the player loads only after a click
const Y=id=>'https://www.youtube.com/watch?v='+id,YT='https://i.ytimg.com/vi/';
const PLAY='<i aria-hidden="true"><svg width="22" height="24" viewBox="0 0 22 24"><path d="M3 2l17 10L3 22z" fill="currentColor"/></svg></i>';
// `order`: the videos to watch one after another, numbered along a line
const vids=(a,order)=>`<${order?'ol':'ul'} class="vid${order?' tl':''}">${a.map(([t,c,id])=>`<li><a href="${Y(id)}" target="_blank" rel="noopener" data-yt="${id}"><span class="th">${fig(T[cur].g)}<img src="${YT+id}/mqdefault.jpg" alt="" loading="lazy" referrerpolicy="no-referrer">${PLAY}</span><b>${esc(t)}</b><small>${esc(c||'YouTube')}</small></a></li>`).join('')}</${order?'ol':'ul'}>`;
// the lecture slides: s/<topic>.json lists them [page, title, address, width, height]
const simg=([,t,s,w,h])=>`<button type="button" class="sim" aria-label="Enlarge this slide"><img src="${s}" width="${w||1200}" height="${h||675}" alt="Lecture slide: ${esc(t)}"></button>`;
const SL={},spos={},slides=k=>SL[k]||(SL[k]=get('s/'+k+'.json').catch(()=>{delete SL[k];return null}));
async function deck(){
 const k=cur,L=await slides(k),E=$('deck');if(!E||cur!==k)return;
 document.querySelectorAll('.nt .pvw').forEach(b=>{const s=L?.find(x=>x[0]===+b.dataset.row);if(s)b.innerHTML=`<img src="${s[2]}" width="${s[3]||1200}" height="${s[4]||675}" alt="">`;else b.remove()});
 if(!L){E.previousElementSibling.remove();E.remove();return}
 E.innerHTML=`<div id="big"></div><div class="sbar"><button type="button" class="ar" data-sl="-1" aria-label="Previous slide">${AR[0]}</button><b id="sn" aria-live="polite"></b><button type="button" class="ar" data-sl="1" aria-label="Next slide">${AR[1]}</button></div><ol class="strip">${L.map(([,t,s,w,h],i)=>`<li><button type="button" data-n="${i}" aria-label="Slide ${i+1}: ${esc(t)}"><img src="${s}" width="${w||1200}" height="${h||675}" alt="" loading="lazy"></button></li>`).join('')}</ol>`;
 slide(spos[k]||0)}
const AR=['M11 3 5 9l6 6','M7 3l6 6-6 6'].map(d=>`<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`);
async function slide(i){
 const k=cur,L=await slides(k);if(!L||cur!==k||!$('big'))return;
 i=spos[k]=Math.max(0,Math.min(L.length-1,i));$('big').innerHTML=simg(L[i]);$('sn').textContent=i+1+' of '+L.length;
 $('deck').querySelectorAll('[data-sl]').forEach(b=>b.disabled=b.dataset.sl<0?!i:i===L.length-1);
 const o=$('deck').querySelector('ol');o.querySelectorAll('button').forEach((b,n)=>{if(n===i){b.setAttribute('aria-current','true');o.scrollTo({left:b.parentNode.offsetLeft-o.clientWidth/2+b.offsetWidth/2,behavior:'smooth'})}else b.removeAttribute('aria-current')})}
// recorded lectures: s/rec.json lists them per topic, with the chapters. Only on a developer's own computer, where the files are; elsewhere the page shows the YouTube videos
const REC=LOCAL?get('s/rec.json').catch(()=>null):Promise.resolve(null),hm=t=>{const h=Math.floor(t/3600),m=Math.floor(t%3600/60);return(h?h+':'+String(m).padStart(2,'0'):m)+':'+String(t%60).padStart(2,'0')};
async function openVideos(){
 const k=cur,L=(await REC)?.[k],B=$('vb');if(!B||cur!==k)return;if(!L){B.innerHTML=TAB.vids();return}
 B.innerHTML=`<div class="rec"><video controls playsinline preload="none" poster="${L[0].p}"></video><div class="rl">${L.map((r,i)=>`<section><h2>${r.n}<small>${Math.round((r.e-r.s)/60)} min</small></h2><ol>${r.c.map(([t,n],j)=>`<li><button type="button" data-ch="${i}.${j}"><span>${hm(t)}</span>${n}</button></li>`).join('')}</ol></section>`).join('')}</div></div>`;
 const v=B.querySelector('video'),bs=[...B.querySelectorAll('[data-ch]')];let at=-1,last=0;
 const load=(i,t,go)=>{const r=L[i];if(at!==i){at=i;v.poster=r.p;v.src=r.f+'#t='+t;v.preload='metadata'}else v.currentTime=t;last=t;if(go)v.play().catch(()=>{});show(t)};
 const show=t=>{const j=L[at].c.findLastIndex(c=>c[0]<=t+.5);bs.forEach(b=>{const on=b.dataset.ch===at+'.'+Math.max(0,j);if(on)b.setAttribute('aria-current','true');else b.removeAttribute('aria-current')})};
 load(0,L[0].s);bs[0].removeAttribute('aria-current');
 // the part of this topic ends before the file does: go on with the next recording, or stop
 v.ontimeupdate=()=>{const t=v.currentTime,e=L[at].e;if(last<e&&t>=e&&t-last<2){if(L[at+1])return load(at+1,L[at+1].s,1);v.pause()}last=t;if(!v.paused)show(t)};
 v.onerror=()=>{if(!B.querySelector('.note'))v.insertAdjacentHTML('afterend','<p class="note">This recording can’t be opened. Check that the folder with the lectures is still in its place.</p>')};
 B.onclick=e=>{const b=e.target.closest('[data-ch]');if(!b)return;const[i,j]=b.dataset.ch.split('.').map(Number);load(i,L[i].c[j][0],1);if(v.getBoundingClientRect().top<0)v.scrollIntoView({block:'center',behavior:'smooth'})}}
const HS={sheet:'on the formula sheet',heart:'know by heart'};
const TAB={
 notes:()=>`${T[cur].note?`<p class="note">${T[cur].note}</p>`:''}<dl class="nt">${T[cur].k.map(([a,b,s,h])=>`<div><dt>${a}</dt><dd>${b}${HS[h]?` <span class="hs">${HS[h]}</span>`:''}</dd>${s?`<button type="button" class="pvw" data-row="${s}" aria-expanded="false" aria-label="Lecture slide for ${bare(a)}"></button>`:''}</div>`).join('')}</dl><div class="wo"><b class="h">Watch out</b>${T[cur].w.map(x=>`<p>${x}</p>`).join('')}</div><p class="nx"><a class="go" href="#${cur}-practise">Practise</a></p><h2 class="sub">Lecture slides</h2><div id="deck"></div>`,
 videos:()=>'<div id="vb"></div>',
 vids:()=>vids(T[cur].v||[],1)+(T[cur].vl?.length?`<details class="fold"><summary>Longer lectures</summary>${vids(T[cur].vl)}</details>`:''),
 practise:()=>`<div class="lv" role="group" aria-label="Level">${LEV.map(([l,n])=>`<button data-f="${l}" aria-pressed="false" ${l==='x'?'hidden':''}>${n}<small>&nbsp;</small></button>`).join('')}</div><p class="mut" id="lvd"></p><div id="quiz" class="pl1"></div>${T[cur].book?`<details class="fold"><summary>${C.bookName||'In the book'}</summary>${T[cur].book}</details>`:''}`};
function topic(){
 const n=T[cur],A=$('art'),tabs=[['notes','Notes'],['videos','Videos'],['practise','Practise']].filter(([k])=>k!=='videos'||n.v?.length);if(tab==='videos'&&!n.v?.length)tab='notes';A.className=col(n.g);
 A.innerHTML=`<div class="hd"><div>${n.lab?`<p>${n.lab}</p>`:''}<h1 tabindex="-1">${esc(n.t)}</h1></div><button class="kn" id="sb"></button></div><div class="ckr"><nav class="tabs" aria-label="Parts of this topic">${tabs.map(([k,t])=>`<a href="#${cur}${k==='notes'?'':'-'+k}" ${k===tab?'aria-current="page"':''}>${t}</a>`).join('')}</nav>${tab==='practise'?CKB:''}</div>${TAB[tab]()}`;
 mark();tex(A);if(tab==='practise')openQuiz();if(tab==='videos')openVideos();if(tab==='notes')deck()}
const mark=()=>{const b=$('sb');if(b){const on=solid.has(cur);b.innerHTML=on?tick+'Known':'Mark as known';b.setAttribute('aria-pressed',on)}};

// ---- the exam pages: the question types, one type, the papers, one paper
let EX,EXD,mk='',score=read('score',{});
// q/exam.json is kept once it has loaded. Without the real papers the exam pages still open, and every visit tries the papers again (PAST)
const exam=()=>(EX||(EX=get('q/exam.json').catch(()=>{EX=null;return null}))).then(d=>d?PAST().then(()=>EXD=d):null);
const ty=k=>C.types.find(t=>t.id===k),tops=t=>[t.topic,...(t.also||[])];
const everything=()=>Promise.all(ids.map(fill));
// every question of a type: the real ones first
const xAll=k=>{const t=ty(k);return [...past.past.filter(q=>q.type===k),...tops(t).flatMap(x=>Array.isArray(bank[x])?bank[x]:[]).filter(q=>q.type===k)]};
const seen=t=>t.seen||0,pct=a=>{const n=a.reduce((x,y)=>x+y,0)||1;return a.map(x=>Math.round(100*x/n))};
// the parts and their types, most common first: [part, name, share of all, [[type, share of the part]], how many]
const ranks=()=>{const L=G.map(({id:g,name:t})=>[g,t,C.types.filter(x=>T[x.topic].g===g).sort((a,b)=>seen(b)-seen(a))]).filter(x=>x[2].length).map(x=>[...x,x[2].reduce((n,t)=>n+seen(t),0)]),P=pct(L.map(x=>x[3]));
 return L.map(([g,t,A,n],i)=>{const p=pct(A.map(seen));return [g,t,P[i],A.map((x,k)=>[x,p[k]]),n]}).sort((a,b)=>b[4]-a[4])};
// how often, not how far: the bar has no track, and its full length is the one of all the papers on top
const bar=(p,of,on)=>`<span class="bar" aria-hidden="true"><i style="width:${p}%"></i></span><em>${p?`${on?on+' ':''}<b>${p}%</b>${of?' '+of:''}`:'rare'}</em>`;
const xTabs=p=>`<h1 tabindex="-1">Exam practice</h1><div class="ckr"><nav class="tabs" aria-label="Exam practice"><a href="#exam" ${p?'':'aria-current="page"'}>Question types</a><a href="#exam-papers" ${p?'aria-current="page"':''}>Full exams</a></nav>${CKB}</div>`;
const back=(h,t)=>`<a class="back" href="#${h}"><svg width="16" height="16" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 3 5 9l6 6"/></svg>${t}</a>`;
let openG=null;
function xTypes(){
 const V=$('v-exam'),R=ranks(),S=C.share;openG=openG||new Set();
 V.innerHTML=xTabs(0)+`<div class="xt"><div id="xl"><div class="acc all"><div class="sm0"><span>${S.name}</span>${bar(100,S.all)}</div></div>${R.map(([g,t,p,A])=>`<details class="acc ${col(g)}" data-g="${g}" ${openG.has(g)?'open':''}><summary><span>${t}</span>${bar(p,S.of,S.on)}</summary><p class="mut">${S.within}</p><ul class="rows">${A.map(([x,q])=>`<li><a href="#exam-${x.id}" data-ex="${x.id}"><b>${x.name}</b>${bar(q)}</a></li>`).join('')}</ul></details>`).join('')}</div><aside id="xp" aria-label="Example question"></aside></div>`;
 everything().then(()=>{if($('xl')&&V.contains($('xl')))peekAt(R)});
 V.querySelectorAll('.acc[data-g]').forEach(d=>d.addEventListener('toggle',()=>openG[d.open?'add':'delete'](d.dataset.g)))}
// example questions beside the list, another one every few seconds: of the row under the pointer (or with the focus),
// and of any type when there is none. With the pointer on the question itself it stays, so that it can be read
let exT,exW;
function peekAt(R){
 const L=$('xl'),B=$('xp'),still=matchMedia('(prefers-reduced-motion:reduce)');let now=null,pool=[],i=0,hold=false;clearInterval(exT);clearTimeout(exW);
 const mix=a=>{for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a};
 const of=t=>mix(xAll(t.id).map(q=>[t,q]));
 // of a part: one of each type in turn, the common types first
 const all=g=>{const c=R.find(x=>x[0]===g)[3].map(x=>of(x[0])),o=[];for(let k=0;k<3;k++)c.forEach(l=>l[k]&&o.push(l[k]));return o};
 const any=()=>mix(C.types.map(t=>of(t)[0]).filter(Boolean));
 const draw=()=>{if(!B.isConnected){clearInterval(exT);return}
  if(!B.offsetParent||hold||document.hidden)return;
  if(!now&&i>=pool.length){pool=any();i=0}if(!pool.length)return;
  const [t,q]=pool[i++%pool.length],d=document.createElement('div');d.className='exq '+col(T[t.topic].g);
  d.innerHTML=`<span class="src">${q.src||'Example'}</span><h2>${t.name}</h2><div class="qx">${ask(q)}${q.F?.length===1&&q.F[0].p?`<p>${q.F[0].p}</p>`:''}</div><a class="plain" href="#exam-${t.id}">Practise this type</a>`;tex(d);
  // the old one fades out over the new one, which fades in
  B.querySelectorAll('.out').forEach(e=>e.remove());[...B.children].forEach(e=>{e.classList.add('out');e.inert=true;setTimeout(()=>e.remove(),500)});B.append(d)};
 const turn=()=>{clearInterval(exT);if(!still.matches)exT=setInterval(draw,6000)};
 const show=e=>{const row=e.target.closest('[data-ex],summary');if(!row||row===now)return;
  clearTimeout(exW);exW=setTimeout(()=>{now=row;pool=row.dataset.ex?of(ty(row.dataset.ex)):all(row.parentNode.dataset.g);i=0;draw();turn()},120)};
 // back to any type: the one on show gets its full time first
 const stop=()=>{clearTimeout(exW);if(now){now=null;pool=[];i=0;turn()}};
 B.onpointerenter=()=>hold=true;B.onpointerleave=()=>{hold=false;turn()};
 draw();turn();
 L.addEventListener('pointerover',e=>{if(e.pointerType!=='touch')show(e)});L.addEventListener('pointerleave',stop);
 L.addEventListener('focusin',e=>{if(e.target.matches(':focus-visible'))show(e)});L.addEventListener('focusout',stop)}
async function xDrill(k){
 const t=ty(k);await Promise.all(tops(t).map(fill));if(location.hash!=='#exam-'+k)return;
 const O=ranks().flatMap(x=>x[3].map(y=>y[0])),i=O.findIndex(x=>x.id===k),nx=O[i+1],V=$('v-exam');openG=openG||new Set();openG.add(T[t.topic].g);
 V.innerHTML=`<div class="one ${col(T[t.topic].g)}"><div class="ckr">${back('exam','Question types')}${CKB}</div><h1 tabindex="-1">${t.name}</h1><div id="xq" class="pl1"></div><p class="fold"><a href="#${t.topic}">Notes: ${esc(T[t.topic].t)}</a></p></div>`;
 play($('xq'),'x-'+k,()=>xAll(k),{next:nx?`<a class="btn on" href="#exam-${nx.id}">Next type</a>`:''})}
// a paper: {name, note, secs: [{t, info, qs: [{n, p: points, stem, q, fig, F, a, t}]}]}
const allQ=m=>m.secs.flatMap(s=>s.qs),num=x=>String(+x.toFixed(1));
const papers=E=>[...E.mock.map((m,i)=>['p'+i,'Prediction exam '+(i+1),m]),...past.real.map((m,i)=>['r'+(m.id||i),m.name,m])];
const paper=k=>papers(EXD).find(p=>p[0]===k)?.[2],tot=k=>Object.entries(score).filter(([x])=>x.startsWith(k+'-')).reduce((a,[,v])=>a+v,0);
// the grade: straight lines between the points [[points, grade], ...] of the paper itself (a real paper has its own
// pass mark; null: no grade), or else of C.exam.grade
const mark10=(x,m)=>{const g=m&&'grade' in m?m.grade:C.exam.grade;if(!g)return '';let i=1;while(i<g.length-1&&x>g[i][0])i++;const [[a,b],[c,d]]=[g[i-1],g[i]];return ', grade '+Math.max(1,b+(d-b)*(x-a)/(c-a)).toFixed(1)};
const maxP=m=>allQ(m).reduce((a,q)=>a+q.p,0);
// the minutes of a paper: its own (0: no clock, for a set of questions that is no exam), or else those of the exam
const mins=m=>m?.minutes??C.exam.minutes;
const grade=k=>{const m=paper(k),x=tot(k),M=maxP(m);return num(x)+' of '+num(M)+' points'+mark10(x*C.exam.points/M,m)};
let left=0,clock;
function clockTick(){const e=$('clk');if(!e){clearInterval(clock);left=0;return}left--;e.textContent=left>0?Math.floor(left/3600)+':'+String(Math.floor(left/60)%60).padStart(2,'0')+':'+String(left%60).padStart(2,'0'):'Time’s up';if(left<=0)clearInterval(clock)}
const started=k=>Object.keys(score).some(x=>x.startsWith(k+'-'));
// ---- "Scan the professor": the predicted exams come out of a playful scan, once per account. The professor is a drawing
// of nobody in particular; on a developer's own computer the pictures in s/ take its place. C.profs: how many are scanned at once. SCAN: the address that remembers it for the account
const SCAN='/practice/scan?course='+C.key;
let scanned=null;
const SCAN_MS=10000,PHASES=['Analyzing hidden intentions','Predicting patterns','Adjusting cruelty',C.profs>1?'Looking at their eyes':'Looking at his eyes','Almost done...'];
// true or false. When the account can't be asked, what this browser knows counts
const wasScanned=async()=>{if(scanned!==null)return scanned;
 // to look at it again on a developer's own computer: ?scan in the address
 if(LOCAL&&/[?&]scan\b/.test(location.search))return scanned=false;
 const own=load(key('scan'),'')==='1';
 return scanned=await fetch(SCAN,{cache:'no-store'}).then(r=>{if(!r.ok)throw 0;return r.json()}).then(d=>d.done===true).catch(()=>own)};
const setScanned=()=>{scanned=true;save(key('scan'),'1');fetch(SCAN,{method:'POST',keepalive:true}).catch(()=>{})};
const PROF=`<svg viewBox="0 0 278 371" aria-hidden="true"><rect width="278" height="371" fill="#14303a"/><g fill="none" stroke="#bfe3ea" stroke-opacity=".32" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M48 34H22l13 15-13 15h26M62 58l6-12 6 12M226 26c-8-4-10 4-10 12v22c0 8-3 14-10 10M234 40h22M240 40v18M251 40v18M20 118c10-22 18-22 26 0s16 22 24 0M214 128h44M236 106v44M222 144c6-26 20-34 32-34"/></g>
<path d="M14 371c2-58 32-82 88-96h74c56 14 86 38 88 96z" fill="#3b5f86"/><path d="M104 272l35 52 35-52z" fill="#f4f1ea"/><path d="M130 292h18l-4 14 10 65h-30l10-65z" fill="#d8433b"/><path d="M104 272l-20 14 36 58 19-20zM174 272l20 14-36 58-19-20z" fill="#2f4d6e"/>
<path d="M112 232h54v36c0 20-54 20-54 0z" fill="#d9a27c"/><ellipse cx="74" cy="172" rx="12" ry="20" fill="#d9a27c"/><ellipse cx="204" cy="172" rx="12" ry="20" fill="#d9a27c"/>
<path d="M76 150c0-60 26-86 63-86s63 26 63 86c0 62-26 104-63 104s-63-42-63-104z" fill="#eebb95"/>
<path d="M72 158c-20-14-18-44-2-54-2-22 20-32 30-28-14 16-16 44-18 82zM206 158c20-14 18-44 2-54 2-22-20-32-30-28 14 16 16 44 18 82z" fill="#e4e7ea"/>
<g fill="#fff"><ellipse cx="112" cy="163" rx="15" ry="11"/><ellipse cx="166" cy="163" rx="15" ry="11"/></g><g class="eye" fill="#1c2a33"><circle cx="112" cy="163" r="6"/><circle cx="166" cy="163" r="6"/></g>
<g fill="none" stroke="#1c2a33" stroke-width="4"><rect x="90" y="145" width="44" height="36" rx="13"/><rect x="144" y="145" width="44" height="36" rx="13"/><path d="M134 159q5-5 10 0M90 157l-13-4M188 157l13-4"/></g>
<g fill="none" stroke="#c9ced3" stroke-width="7" stroke-linecap="round"><path class="brl" d="M94 134q17-9 34-1"/><path class="brr" d="M184 134q-17-9-34-1"/></g>
<path d="M139 170q-10 24-4 29t13 1" fill="none" stroke="#c98d67" stroke-width="4" stroke-linecap="round"/><path d="M139 206c-8-6-32-2-38 12 12 4 28 2 38-4 10 6 26 8 38 4-6-14-30-18-38-12z" fill="#dfe3e6"/><path d="M124 226q15 8 30 0" fill="none" stroke="#a9654a" stroke-width="4" stroke-linecap="round"/></svg>`;
const scanCard=()=>`<section class="scan" aria-label="Predicted exams">${C.profs>1?'<div class="duo">':''}${Array.from({length:C.profs||1},(_,i)=>`<div class="fr">${PROF}<img src="prof${i+1}.webp" alt="" onload="this.parentNode.classList.add('has')" onerror="this.remove()"><i class="gr"></i><i class="ln"></i><i class="co"></i></div>`).join('')}${C.profs>1?'</div>':''}<div class="sx"><h2>Predicted exams</h2><button type="button" class="go" id="scan">Scan the professor${C.profs>1?'s':''} to predict the exam</button></div></section>`;
function scan(done){
 const C=document.querySelector('.scan'),X=C.querySelector('.sx'),t0=Date.now();
 X.innerHTML=`<p class="ph" role="status" tabindex="-1"></p><div class="tk" role="progressbar" aria-label="Scan progress" aria-valuemin="0" aria-valuemax="100"><i></i></div>`;
 const [p,b]=X.children;let was=-1;C.classList.add('run');
 // the time comes from the clock, so a tab in the background is done on time too
 const tick=()=>{if(!C.isConnected){clearInterval(id);return}
  const t=Math.min(1,(Date.now()-t0)/SCAN_MS),k=t<1?Math.floor(t*PHASES.length):PHASES.length;
  b.firstChild.style.transform=`scaleX(${t})`;b.setAttribute('aria-valuenow',Math.round(t*100));
  if(k!==was){was=k;C.dataset.p=k;p.textContent=PHASES[k]||'Analysis complete'}
  if(t===1){clearInterval(id);C.classList.remove('run');setScanned();setTimeout(()=>{if(C.isConnected)done()},900)}},id=setInterval(tick,100);
 tick();p.focus({preventScroll:true})}
function xPapers(E,fresh){
 const P=papers(E),li=c=>`<div class="plist"><ul class="rows">${P.filter(p=>p[0][0]===c).map(p=>`<li><a href="#exam-${p[0]}"><b>${p[1]}</b><span class="p">${started(p[0])?grade(p[0]):allQ(p[2]).length+' questions'}</span></a></li>`).join('')}</ul></div>`;
 $('v-exam').innerHTML=xTabs(1)+`<p class="mut msg">${C.exam.line}</p>${C.exam.note?`<p class="note">${C.exam.note}</p>`:''}<div id="pred"${fresh?' class="fresh"':''}>${scanned?li('p'):scanCard()}</div>`+(past.real.length?`<h2 class="sub">${C.exam.realName||'Real papers'}</h2>`+li('r'):PASTP?'':'<p class="mut msg">The real exams didn’t load. Reload the page to try again.</p>');
 if(fresh)$('pred').querySelector('a').focus({preventScroll:true});
 if(!scanned)$('scan').onclick=()=>scan(()=>xPapers(E,1))}
const PV={};
// the points of one question: what the computer can judge, and the marking points that are ticked
// points go in halves; a question of 0.6 points and the like is right or wrong
const step=p=>Number.isInteger(p*2)?.5:p,near=(p,x)=>+(Math.round(x/step(p))*step(p)).toFixed(3);
function worth(q,r,v){const F=q.F,S=F.filter(f=>f.k==='self'),sp=S.flatMap(f=>f.pts).reduce((a,x)=>a+x[1],0),A=F.filter(f=>f.k!=='self'),ap=q.p-Math.min(q.p,sp),w=A.reduce((a,f)=>a+(f.w||1),0)||1;
 return near(q.p,F.reduce((a,f,i)=>a+(f.k==='self'?(v[i]||[]).reduce((b,j)=>b+(f.pts[j]?.[1]||0),0)*(sp>q.p?q.p/sp:1):r[i]===1?ap*(f.w||1)/w:0),0))}
let see;
function xMock(E){
 const V=$('v-exam'),[,name,m]=papers(E).find(p=>p[0]===mk);clearInterval(clock);
 V.innerHTML=`<div class="one"><div class="ckr">${back('exam-papers','Full exams')}${CKB}</div><h1 tabindex="-1">${name}</h1>${m.note?`<p class="note">${m.note}</p>`:''}<div class="sum" id="paper"><span id="ms"></span>${mins(m)?`<span><button class="plain" id="go">Start ${mins(m)/60}-hour clock</button><b id="clk"></b></span>`:''}<nav class="nums all" aria-label="Questions of this exam"><ol>${allQ(m).map(q=>`<li><button type="button" class="num" data-go="${q.n}">${q.n}</button></li>`).join('')}</ol></nav></div><ol class="mq${allQ(m).some(q=>q.n.length>2)?' lg':''}">${m.secs.map(s=>`${s.t?`<li class="hh"><h2>${s.t}</h2>${s.info?`<p class="mut">${s.info}</p>`:''}</li>`:''}${s.qs.map((q,i)=>{const id=mk+'-'+q.n,t=ty(q.type),A=auto(q.F),S=q.F?.some(f=>f.k==='self');SPEC[id]=q.F;PV[id]=q;return `${q.stem&&JSON.stringify(q.stem)!==JSON.stringify(s.qs[i-1]?.stem)?`<li class="sec">${stem(q.stem)}</li>`:''}<li class="${t?col(T[t.topic].g):''}" id="mq${q.n}"><b>${q.n}</b><span class="pt">${num(q.p)} point${q.p===1?'':'s'}</span><div class="part">${q.q}${pic(q.fig)}<div data-s="${id}">${fields(q.F||[],id)}</div>${keys(q.F||[])}</div><div class="chk">${A?`<button class="btn on" data-pc="${id}">Check</button>`:''}<button class="plain" data-ps="${id}" aria-expanded="false">${S?'Show the marking points':'Show answer'}</button><span class="pr" aria-live="polite"></span></div><div class="ans" id="an-${id}" hidden></div><label class="pt">My points <select data-p="${id}" aria-label="My points for question ${q.n}">${['–',...Array(Math.round(q.p/step(q.p))+1).keys()].map(v=>v==='–'?v:near(q.p,v*step(q.p))).map(v=>`<option ${v===(score[id]??'–')?'selected':''}>${v}</option>`).join('')}</select></label></li>`}).join('')}`).join('')}</ol><div class="end">${allQ(m).some(q=>auto(q.F))?'<button class="btn on" id="chkall">Check everything</button>':''}<button class="plain" data-clear="${mk}">Clear my points</button></div></div>`;
 tex(V);$('ms').textContent=grade(mk);circles();
 // the row of numbers follows the question on screen: a paper can have more of them than fit
 const S=V.querySelector('#paper ol');see?.disconnect();see=new IntersectionObserver(es=>es.forEach(e=>{if(!e.isIntersecting)return;const b=S.querySelector(`[data-go="${e.target.id.slice(2)}"]`);S.querySelector('[aria-current]')?.removeAttribute('aria-current');b.setAttribute('aria-current','true');S.scrollTo({left:b.parentNode.offsetLeft-S.clientWidth/2,behavior:'smooth'})}),{rootMargin:'-190px 0px -55% 0px'});
 V.querySelectorAll('.mq>[id^=mq]').forEach(l=>see.observe(l))}
const setPts=(id,v)=>{score[id]=v;keep('score',score);const s=document.querySelector(`[data-p="${id}"]`);if(s)s.value=String(v);$('ms').textContent=grade(mk);circles()};
// checks one question of a paper: marks its fields and gives the points
function checkOne(id,quiet){
 const q=PV[id],B=document.querySelector(`[data-s="${id}"]`),li=B.closest('li'),v=grab(B),r=judge(q.F,id,v),n=q.F.filter(f=>f.k!=='self').length,g=r.filter(x=>x===1).length,out=li.querySelector('.pr');
 if(empty(v)){if(!quiet)out.textContent='Fill in or choose an answer first.';return}
 const open=li.querySelector('[data-ps]').getAttribute('aria-expanded')==='true';B.innerHTML=fields(q.F,id,v,r,open);tex(B);B.querySelectorAll('[data-t]').forEach(prev);
 out.textContent=r.includes(-1)?'One of your answers can’t be read.':g===n?'Right.':n>1?g+' of '+n+' right.':'Not right.';if(!r.includes(-1))setPts(id,worth(q,r,v))}
// green: full points, red: some or none, no colour: not marked yet
const circles=()=>document.querySelectorAll('[data-go]').forEach(b=>{const n=b.dataset.go,s=score[mk+'-'+n],f=PV[mk+'-'+n].p;b.className='num '+(s==null?'':s===f?'r':'w');b.setAttribute('aria-label','Question '+n+(s==null?'':', '+s+' of '+f+' points'))});
document.addEventListener('click',e=>{
 const c=e.target.closest('[data-pc]'),s=e.target.closest('[data-ps]'),g=e.target.closest('[data-go]');
 if(c)checkOne(c.dataset.pc);
 if(g)$('mq'+g.dataset.go).scrollIntoView({behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'auto':'smooth'});
 if(s){const id=s.dataset.ps,q=PV[id],on=s.getAttribute('aria-expanded')!=='true',B=document.querySelector(`[data-s="${id}"]`),A=$('an-'+id),v=grab(B),self=q.F?.some(f=>f.k==='self');
  s.setAttribute('aria-expanded',on);s.textContent=on?(self?'Hide the marking points':'Hide answer'):self?'Show the marking points':'Show answer';
  if(q.F){B.innerHTML=fields(q.F,id,v,on?judge(q.F,id,v):[],on);tex(B);B.querySelectorAll('[data-t]').forEach(prev)}A.hidden=!on||!sol(q);if(on){A.innerHTML=sol(q);tex(A)}}
 if(e.target.id==='chkall'){allQ(paper(mk)).filter(q=>auto(q.F)).forEach(q=>checkOne(mk+'-'+q.n,1));$('paper').scrollIntoView()}});
document.addEventListener('change',e=>{const m=e.target.closest('[data-m]'),B=m?.closest('[data-s]');if(m&&PV[B.dataset.s]){const id=B.dataset.s,v=grab(B);setPts(id,worth(PV[id],judge(PV[id].F,id,v),v))}});
async function openExam(k){const E=await exam(),V=$('v-exam');if(location.hash.slice(1)!==(k?'exam-'+k:'exam'))return;
 if(!E){V.innerHTML='<h1 tabindex="-1">Exam practice</h1><p class="msg">The questions didn’t load. Reload the page to try again.</p>';return}
 // a predicted exam opens only after the scan
 if(k==='papers'||/^p\d+$/.test(k)){await wasScanned();if(location.hash.slice(1)!=='exam-'+k)return;if(!scanned&&k!=='papers'){location.replace('#exam-papers');return}}
 if(k==='papers')xPapers(E);else if(papers(E).some(p=>p[0]===k)){mk=k;xMock(E)}else if(ty(k))await xDrill(k);else xTypes()}

document.addEventListener('keydown',e=>{if(e.key==='Escape'&&peek){shut();$('mn').focus()}});
function route(first){
 peek=false;
 const h=location.hash.slice(1),m=/^(.+?)(?:-(videos|practise))?$/.exec(h),v=m&&T[m[1]]?'topic':/^(exam|sheet)/.test(h)?'exam':'map';
 if(v==='topic'){cur=m[1];tab=m[2]||'notes';save(key('cur'),cur)}
 nav();if(v==='topic')topic();
 for(const k of ['map','topic','exam'])$('v-'+k).hidden=k!==v;
 $('top').querySelectorAll('a').forEach(a=>a.dataset.v.split(' ').includes(v)?a.setAttribute('aria-current','page'):a.removeAttribute('aria-current'));
 cooked(v==='exam'||v==='topic'&&tab==='practise');
 const fin=()=>{scrollTo(0,0);if(first!==true)$('v-'+v).querySelector('h1')?.focus({preventScroll:true})};
 if(h.startsWith('sheet'))sheet(h.slice(6));else if(v==='exam')openExam(h.slice(5)).then(fin);else fin()}
// for checking on a developer's own computer: all questions of a topic with their solutions (#sheet-l1, or #sheet-l1-e3-h7 for some)
async function sheet(h){
 if(!LOCAL)return;const [t,...some]=h.split('-');await PAST();const L=/^[pr]\d+[a-z]?$/.test(t)?allQ(papers(await exam()).find(x=>x[0]===t)[2]).map(q=>({...q,q:`<b>${q.n}</b> (${q.p}) `+q.q,id:t+'-'+q.n})):t==='past'?past.past.filter(q=>!some.length||some.includes(q.topic)):((await fill(t))||[]).filter(q=>!some.length||some.includes(q.id.split('-').pop()));
 $('v-exam').innerHTML=`<div class="sheet">${L.map(q=>`<div class="card" id="q-${q.id}"><p class="mut">${q.id} · ${q.type}</p><div class="ask">${ask(q)}</div>${fields(q.F||[],q.id,[],[],true)}<div class="hint"><b>Hint.</b> ${q.h||''}</div><div class="ans">${sol(q)}</div></div>`).join('')}</div>`;tex($('v-exam'));document.documentElement.dataset.sheet=t}
document.addEventListener('click',e=>{
 const row=e.target.closest('[data-row]'),sm=e.target.closest('.sim'),go=e.target.closest('[data-sl]'),nn=e.target.closest('[data-n]'),vd=e.target.closest('[data-yt]');
 if(row){const d=row.parentNode,on=d.querySelector('.sim');if(on)on.remove();else slides(cur).then(L=>{const s=L?.find(x=>x[0]===+row.dataset.row);if(s&&row.getAttribute('aria-expanded')==='true'&&!d.querySelector('.sim'))row.insertAdjacentHTML('afterend',simg(s))});row.setAttribute('aria-expanded',!on)}
 if(sm){const b=sm.classList.toggle('zoom');sm.setAttribute('aria-label',b?'Make this slide smaller':'Enlarge this slide')}
 if(vd&&!e.metaKey&&!e.ctrlKey&&!e.shiftKey){e.preventDefault();const li=vd.parentNode,id=vd.dataset.yt,t=vd.querySelector('b').textContent;li.className='on';li.innerHTML=`<div class="th"><iframe src="https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0" title="${esc(t)}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></div><p class="vo"><b>${esc(t)}</b><a class="box" href="${Y(id)}" target="_blank" rel="noopener">Open on YouTube</a></p>`}
 if(go)slide((spos[cur]||0)+ +go.dataset.sl);if(nn)slide(+nn.dataset.n);
 if(e.target.closest('#mn')){if(document.documentElement.classList.contains('ck'))peek=!peek;else{mini=!mini;save('calcmap-side',mini?'small':'')}menuSize()}else if(!e.target.closest('#side'))shut();
 if(e.target.closest('#sb')){solid.has(cur)?solid.delete(cur):solid.add(cur);keep('solid',[...solid]);nav();mark()}
 if(e.target.id==='go'){left=mins(paper(mk))*60+1;e.target.remove();clockTick();clock=setInterval(clockTick,1000)}
 const cb=e.target.closest('[data-clear]');
 if(cb){for(const k in score)if(k.startsWith(cb.dataset.clear+'-'))delete score[k];keep('score',score);xMock(EXD);scrollTo(0,0)}
 const f=e.target.closest('[data-f],[data-f2]');
 if(f){lev=f.dataset.f||f.dataset.f2;save('calcmap-lev',lev);quiz();if(f.dataset.f2)land(PL.quiz)}
});
$('v-exam').addEventListener('change',e=>{const p=e.target.dataset.p;
 if(p){const v=e.target.value;v==='–'?delete score[p]:score[p]=+v;keep('score',score);$('ms').textContent=grade(mk);circles()}});
$('pick').addEventListener('change',e=>{location.hash=e.target.value+(tab==='notes'?'':'-'+tab)});
// ---- "Cooked attention span": gameplay videos beside the questions, up to four at once. They run on the practice and exam pages only
const CKV=new URL('../vendor/cooked/',import.meta.url).href;
// [file, name, width / height]: k.mp4 is the video, k.webp its picture in the menu
const CKS=[['gta','GTA',9/16],['planes','Planes',640/274],['subway','Subway',9/16],['minecraft','Minecraft',9/16]];
{const D=$('ckd'),P=$('ckp'),R=document.documentElement,on=new Map();let here=false;
 // red and pulsing until the first click on it
 R.classList.toggle('cknew',!load('calcmap-cooked',''));
 const ic=d=>`<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
 const MUTE=ic('M3 7v4h3l4 3V4L6 7zM13 7l3 4M16 7l-3 4'),LOUD=ic('M3 7v4h3l4 3V4L6 7zM13 6.5a4 4 0 0 1 0 5'),X=ic('M5 5l8 8M13 5l-8 8');
 function menu(){
  P.innerHTML=`<div class="ckl">${CKS.map(([k,n,a])=>`<button type="button" data-ck="${k}" class="${a>1?'wide':''}" aria-pressed="${on.has(k)}"><span><img src="${CKV+k}.webp" alt=""></span><b>${n}</b></button>`).join('')}</div>${on.size?'<button type="button" class="plain" data-ckx>Turn off</button>':''}`}
 const ratio=k=>CKS.find(s=>s[0]===k)[2],at=x=>[...on].filter(([,e])=>e.dataset.at===x).map(([k])=>k),tall=x=>at(x).reduce((n,k)=>n+1/ratio(k),0);
 function put(k){const [,n]=CKS.find(s=>s[0]===k),e=document.createElement('div');e.className='ckv';e.dataset.vid=k;
  e.innerHTML=`<video src="${CKV+k}.mp4" poster="${CKV+k}.webp" muted loop playsinline aria-label="${n} gameplay"></video><p><button type="button" data-cks aria-pressed="false" aria-label="Sound of ${n}">${MUTE}</button><button type="button" data-ckc aria-label="Close ${n}">${X}</button></p>`;
  const v=e.querySelector('video');v.muted=true;
  // start somewhere else every time, where the server can jump into a video
  v.addEventListener('loadedmetadata',()=>{if(v.seekable.length&&v.seekable.end(0)>20)v.currentTime=Math.random()*(v.duration-20)},{once:true});
  on.set(k,e);D.append(e);
  e.dataset.at=ratio(k)>1?'B':tall('L')<tall('R')?'L':'R';e.classList.add('new')}
 const btn=()=>[...document.querySelectorAll('.ckbtn')].find(b=>b.offsetParent);
 const drop=k=>{const e=on.get(k),v=e.querySelector('video');v.pause();v.removeAttribute('src');v.load();e.remove();on.delete(k)};
 // as large as fits: a column at the right and one at the left, the wide one at the bottom between them; or a strip along the bottom of a phone.
 // Only the place of a video changes, never its element, so that it plays on
 function fit(){
  const show=here&&on.size>0,W=R.clientWidth,H=innerHeight,g=10,phone=innerWidth<=760,n=on.size,pad={L:0,R:0,B:0},was=R.classList.contains('ck');
  const set=(k,x,y,w,h)=>{const e=on.get(k);e.style.cssText=`left:${x}px;top:${y}px;width:${w}px;height:${h}px`;if(e.classList.contains('new'))e.offsetWidth,e.classList.remove('new')};
  if(show&&phone){const h=Math.min(H*.26,190,(W-16-g*(n-1))/[...on.keys()].reduce((a,k)=>a+ratio(k),0));let x=(W-[...on.keys()].reduce((a,k)=>a+h*ratio(k),g*(n-1)))/2;
   pad.B=h+16;for(const k of on.keys()){set(k,x,H-h-8,h*ratio(k),h);x+=h*ratio(k)+g}}
  else if(show){
   const m=at('L').length+at('R').length;
   // one side ran empty: share again
   if(m>1)for(const [a,b] of ['LR','RL'])if(!at(a).length)on.get(at(b).at(-1)).dataset.at=a;
   if(m===1)on.get(at('L')[0]||at('R')[0]).dataset.at='R';
   for(const x of 'LR'){const K=at(x);if(!K.length)continue;
    const w=Math.min(m===1?Math.min(290,W*.3):Math.min(320,W*.21),(H-24-g*(K.length-1))/tall(x));
    pad[x]=w+24;let y=(H-w*tall(x)-g*(K.length-1))/2;for(const k of K){set(k,x==='L'?12:W-w-12,y,w,w/ratio(k));y+=w/ratio(k)+g}}
   for(const k of at('B')){const free=W-pad.L-pad.R,h=Math.min(H*.26,220,(free-24)/ratio(k)),w=h*ratio(k);pad.B=h+20;set(k,pad.L+(free-w)/2,H-h-10,w,h)}}
  D.hidden=!show;R.classList.toggle('ck',show);R.classList.toggle('ckb',phone);if(show!==was)peek=false;
  for(const x in pad)R.style.setProperty('--ck'+x,Math.round(pad[x])+'px');
  R.classList.toggle('ckn',show&&!phone&&W-pad.L-pad.R<620);menuSize();
  if(P.matches(':popover-open')&&btn())place(btn());
  on.forEach(e=>{const m=e.querySelector('video');show?m.paused&&m.play().catch(()=>{}):m.pause()})}
 // called on every change of page
 window.cooked=h=>{here=h;if(P.matches(':popover-open'))P.hidePopover();fit()};
 P.addEventListener('beforetoggle',e=>{if(e.newState!=='open')return;const b=btn();if(!b)return;
  R.classList.remove('cknew');save('calcmap-cooked','1');
  menu();place(b)});
 const place=b=>{const r=b.getBoundingClientRect(),w=Math.min(520,innerWidth-24);
  P.style.width=w+'px';P.style.left=Math.max(12,Math.min(r.right-w,R.clientWidth-w-12))+'px';P.style.top=r.bottom+scrollY+8+'px'};
 P.addEventListener('click',e=>{const s=e.target.closest('[data-ck]');
  if(e.target.closest('[data-ckx]')){[...on.keys()].forEach(drop);fit();P.hidePopover();return}
  if(!s)return;const k=s.dataset.ck;
  on.has(k)?drop(k):put(k);fit();menu();P.querySelector(`[data-ck="${k}"]`).focus()});
 D.addEventListener('click',e=>{const t=e.target.closest('.ckv'),s=e.target.closest('[data-cks]');if(!t)return;
  if(s){const v=t.querySelector('video');v.muted=!v.muted;s.setAttribute('aria-pressed',!v.muted);s.innerHTML=v.muted?MUTE:LOUD}
  if(e.target.closest('[data-ckc]')){drop(t.dataset.vid);fit();(D.querySelector('[data-ckc]')||btn())?.focus({preventScroll:true})}});
 addEventListener('resize',fit)}
addEventListener('hashchange',route);route(true);
// ---- motion: always an answer to the pointer, the keyboard or a tap, never by itself
{const still=matchMedia('(prefers-reduced-motion:reduce)'),touch=matchMedia('(hover:none)'),run=new Map();
 let on=null,focus=null,last=0,raf=0;
 // p: where in its motion a figure is, a: how much it moves. Left alone it glides back to rest
 function tick(now){const dt=Math.min(.05,(now-last)/1000);last=now;
  for(const [s,m] of run){
   if(!s.isConnected){run.delete(s);continue}
   const go=s===on||s===focus||m.once>m.p;
   m.a+=((go?1:0)-m.a)*(1-Math.exp(-dt*(go?6:5)));
   if(go)m.p+=dt/m.t*m.a;else m.p+=(Math.round(m.p)-m.p)*(1-Math.exp(-dt*5));
   if(!go&&m.a<.01&&Math.abs(Math.round(m.p)-m.p)<.002){m.f.innerHTML=shape(m.g);run.delete(s);continue}
   m.f.innerHTML=shape(m.g,m.p,m.a)}
  raf=run.size?requestAnimationFrame(tick):0}
 function start(s,once){if(!s||still.matches)return;
  if(!run.has(s))run.set(s,{f:s.querySelector('svg'),g:s.dataset.g,t:FIG[s.dataset.g]?.sec||3,p:0,a:0,once:once?1:0});
  if(!raf){last=performance.now();raf=requestAnimationFrame(tick)}}
 const block=e=>e.target.closest?.('.pt1')||null;
 document.addEventListener('pointerover',e=>{if(e.pointerType==='touch')return;const s=block(e);if(s!==on){on=s;start(s)}});
 document.documentElement.addEventListener('pointerleave',()=>on=null);
 document.addEventListener('focusin',e=>{focus=e.target.matches(':focus-visible')?block(e):null;start(focus)});
 document.addEventListener('focusout',()=>focus=null);
 // no pointer to hover with: a figure moves once when its block is tapped
 document.addEventListener('pointerdown',e=>{if(touch.matches)start(block(e),1)});
 // the light on a button or block follows the pointer
 const LIT='.pt1,.go,.btn,.box,.plain,.tabs a,.lv button,.op button,.keys button,.kn,.back,.fold>summary,.act summary,.acc>summary';
 document.addEventListener('pointermove',e=>{if(e.pointerType==='touch')return;for(let t=e.target.closest?.(LIT);t;t=t.parentElement?.closest(LIT)){const r=t.getBoundingClientRect();t.style.setProperty('--x',e.clientX-r.left+'px');t.style.setProperty('--y',e.clientY-r.top+'px')}},{passive:true})}
