// the figures on the start page of Introduction to Aerospace Engineering II. p: where in its motion a figure is (a whole number: at rest)
const {sin,cos,PI,abs,max,min,hypot,atan2}=Math,W=2*PI,n=v=>v.toFixed(1);
const L=(x,y,X,Y,o='')=>`<path d="M${n(x)} ${n(y)}L${n(X)} ${n(Y)}" ${o}/>`,P=(d,o='')=>`<path d="${d}" ${o}/>`,C=(x,y,r,o='')=>`<circle cx="${n(x)}" cy="${n(y)}" r="${n(r)}" ${o}/>`;
const F='fill="currentColor" stroke="none"',S='opacity=".45"',G='fill="currentColor" fill-opacity=".14"';
const pts=q=>'M'+q.map(([x,y])=>n(x)+' '+n(y)).join('L');
// an arrow, and a value that goes up and down once per round (0 at rest)
const A=(x,y,X,Y,o='')=>{const a=atan2(Y-y,X-x),h=s=>`${n(X-7*cos(a+s*.5))} ${n(Y-7*sin(a+s*.5))}`;return P(`M${n(x)} ${n(y)}L${n(X)} ${n(Y)}M${h(1)}L${n(X)} ${n(Y)}L${h(-1)}`,o)},up=p=>.5-.5*cos(W*p);
export default {
 // a stress-strain curve
 ma:{sec:3,draw(p){const f=t=>t<.3?[34+18*t/.3,70-42*t/.3]:[52+128*(t-.3)/.7,28-20*sin((t-.3)/.7*2.2)/1*1],q=[];for(let i=0;i<=60;i++)q.push(f(i/60));const u=((p+.3)%1+1)%1,o=min(1,(1-u)*10,u*10);
  return P('M34 4V70H190',S)+P(pts(q))+C(...f(u),5.5,F+` opacity="${n(o)}"`)}},
 // a wing that bends under lift
 st:{sec:3,draw(p){const h=9+15*up(p),y=x=>56-h*((x-24)/160)**2,q=[],r=[];for(let i=0;i<=20;i++){const x=24+8*i;q.push([x,y(x)-7+5*i/20]);r.unshift([x,y(x)+7-5*i/20])}
  return P('M24 26V80M24 34l-9 8M24 48l-9 8M24 62l-9 8')+P(pts([...q,...r])+'Z',G)+[50,82,114,146,176].map((x,i)=>A(x,y(x)-10,x,y(x)-32+i*2,S)).join('')}},
 // stress flowing round a hole
 de:{sec:1.6,draw(p){let s=P('M18 6H182V74H18Z',S)+C(100,40,11,G);for(const [y,g] of [[-14,6],[-24,3],[14,6],[24,3]]){let d='';for(let i=0;i<=32;i++){const x=20+5*i;d+=(i?'L':'M')+x+' '+n(40+y+(y>0?g:-g)*Math.exp(-(((x-100)/20)**2))-(y>0?3:-3)*(g>5?1:0))}s+=P(d,`stroke-dasharray="9 6" stroke-dashoffset="${n(-30*p)}"`)}return s}},
 // a launcher that goes up and lands again
 he:{sec:3.2,draw(p){const u=up(p),y=6-15*u,f=4+16*min(1,u*3)+2*sin(W*p*7)*min(1,u*3);return L(66,74,134,74)+P(`M100 ${n(y)}c8 7 9 14 9 22v26h-18v-26c0-8 1-15 9-22ZM91 ${n(y+38)}l-8 9v8l8-5M109 ${n(y+38)}l8 9v8l-8-5`,G)+C(100,y+20,3.5)+(u>.02?P(`M95 ${n(y+57)}L100 ${n(y+57+f)}L105 ${n(y+57)}`,S):'')+[[34,18],[52,44],[150,14],[168,40]].map(([x,z],i)=>C(x,z+10*u,1.8,F+' '+S)).join('')}},
 // a satellite: fast near the Earth, slow far away
 or:{sec:4,draw(p){const e=.55,a=78,b=a*Math.sqrt(1-e*e)*.52,M=W*(p+.32);let E=M;for(let i=0;i<8;i++)E-=(E-e*sin(E)-M)/(1-e*cos(E));const x=100+a*cos(E),y=40-b*sin(E);
  return `<ellipse cx="100" cy="40" rx="${a}" ry="${n(b)}" ${S}/>`+C(100+a*e,40,12,F)+C(x,y,5.5,'fill="var(--bg)"')+L(x-11,y,x-6,y)+L(x+6,y,x+11,y)}},
 // a ground station talking to a satellite
 en:{sec:1.8,draw(p){const k=((p%1)+1)%1;let s=P('M8 80Q100 48 192 80',G)+P('M52 65l-7 0M48.500 65V54')+P('M38 42a13 13 0 0 0 20 12Z',G)+L(48,48,55,41);
  for(let i=0;i<3;i++){const r=16+18*(i+k),o=min(1,(i+k)*2+.35*(1-k)*(i===0))*max(0,1-(i+k)/3)*1.15;s+=P(`M${n(50+r*cos(-1))} ${n(46+r*sin(-1))}A${n(r)} ${n(r)} 0 0 1 ${n(50+r*cos(-.05))} ${n(46+r*sin(-.05))}`,`opacity="${n(min(1,o))}"`)}
  return s+'<g transform="translate(152 17) rotate(24)">'+P('M-6-6H6V6H-6ZM-11 0H-6M6 0H11M-27-5H-11V5H-27ZM11-5H27V5H11Z',G)+'</g>'}},
 // a spacecraft that turns its panels
 cr:{sec:3,draw(p){const h=19*abs(cos(W*p*.5))+1.5,r=x=>P(`M${x} ${n(40-h)}h44v${n(2*h)}h-44ZM${x+14.7} ${n(40-h)}v${n(2*h)}M${x+29.3} ${n(40-h)}v${n(2*h)}`,G);
  return r(22)+r(134)+L(66,40,82,40)+L(118,40,134,40)+P('M82 24H118V56H82Z',G)+P('M91 24a9 9 0 0 1 18 0M100 15V7')+C(100,40,6)}},
};
