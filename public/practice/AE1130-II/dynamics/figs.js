// the figures on the start page of Dynamics. p: where in its motion a figure is (a whole number: at rest)
const {sin,cos,PI,abs,max,min,hypot,atan2}=Math,W=2*PI,n=v=>v.toFixed(1);
const L=(x,y,X,Y,o='')=>`<path d="M${n(x)} ${n(y)}L${n(X)} ${n(Y)}" ${o}/>`,P=(d,o='')=>`<path d="${d}" ${o}/>`,C=(x,y,r,o='')=>`<circle cx="${n(x)}" cy="${n(y)}" r="${n(r)}" ${o}/>`;
const F='fill="currentColor" stroke="none"',S='opacity=".45"',G='fill="currentColor" fill-opacity=".14"';
const pts=q=>'M'+q.map(([x,y])=>n(x)+' '+n(y)).join('L');
// an arrow, and a value that goes up and down once per round (0 at rest)
const A=(x,y,X,Y,o='')=>{const a=atan2(Y-y,X-x),h=s=>`${n(X-7*cos(a+s*.5))} ${n(Y-7*sin(a+s*.5))}`;return P(`M${n(x)} ${n(y)}L${n(X)} ${n(Y)}M${h(1)}L${n(X)} ${n(Y)}L${h(-1)}`,o)},up=p=>.5-.5*cos(W*p);
export default {
 // a ball on its path, with its velocity along the path
 kin:{sec:3.2,draw(p){const f=x=>[14+172*x,72-248*x*(1-x)],q=[];for(let i=0;i<=30;i++)q.push(f(i/30));const u=((p+.27)%1+1)%1,[x,y]=f(u),s=248*(1-2*u),l=hypot(172,s),o=min(1,u*9,(1-u)*9);
  return P(pts(q),S+' stroke-dasharray="1 7"')+`<g opacity="${n(o)}">`+A(x,y,x+172/l*34,y-s/l*34)+C(x,y,5.5,F)+'</g>'}},
 // a block on a slope: weight, normal force
 force:{sec:3.4,draw(p){const a=.42,d=sin(W*p)*26,x=100+d*cos(a),y=50-d*sin(a),u=[cos(a),-sin(a)],m=[-sin(a),-cos(a)],q=(i,j)=>[x+u[0]*i+m[0]*j,y+u[1]*i+m[1]*j],g=q(0,10);
  return P('M22 76H180V13Z',G)+P(pts([q(-14,1.5),q(14,1.5),q(14,20),q(-14,20)])+'Z','fill="var(--bg)"')+A(...g,g[0],g[1]+31)+A(...q(0,20),...q(0,42))}},
 // swinging balls: energy and momentum are passed on
 energy:{sec:2,draw(p){const c=cos(W*p),l=max(0,c)*.75,r=-max(0,-c)*.75;let s=L(52,8,148,8);
  for(let i=0;i<5;i++){const t=i===0?l:i===4?r:0,x=76+12.5*i;s+=L(x,8,x-52*sin(t),8+52*cos(t),S)+C(x-52*sin(t),8+52*cos(t),6,F)}return s}},
 // crank, rod and slider
 rbkin:{sec:3,draw(p){const t=W*(p+.14),x=58+24*cos(t),y=40-24*sin(t),X=x+Math.sqrt(84*84-(40-y)**2);
  return L(110,53,188,53,S)+C(58,40,24,S+' stroke-dasharray="1 6"')+L(58,40,x,y)+L(x,y,X,40)+P(`M${n(X-14)} 28.5h28v23h-28Z`,G)+C(58,40,4,F)+C(x,y,4,F)+C(X,40,4,F)}},
 // a wheel that rolls without slipping
 rbkin2:{sec:3.4,draw(p){const d=sin(W*p)*44,x=100+d,t=d/27;let s=L(16,72,184,72)+C(x,44,27,G);
  for(let i=0;i<3;i++){const b=t+i*PI/3+.5;s+=L(x-27*cos(b),44-27*sin(b),x+27*cos(b),44+27*sin(b),S)}return s+C(x,44,4,F)+A(x,44,x+44,44)}},
 // a bar that swings on a pin
 rbem:{sec:2.8,draw(p){const t=.8*cos(W*p),q=(l,w)=>[100+l*sin(t)+w*cos(t),12+l*cos(t)-w*sin(t)],b=[];for(let i=-20;i<=20;i++)b.push([100+66*sin(i*.04),12+66*cos(i*.04)]);
  return P(pts(b),S+' stroke-dasharray="1 7"')+P(pts([q(-5,-6),q(60,-6),q(60,6),q(-5,6)])+'Z',G)+C(100,12,3.5,F)+C(...q(28,0),2.5,F)}},
};
