// the figures on the start page of Aerospace Materials. p: where in its motion a figure is (a whole number: at rest)
const {sin,cos,PI,abs,max,min,hypot,atan2}=Math,W=2*PI,n=v=>v.toFixed(1);
const L=(x,y,X,Y,o='')=>`<path d="M${n(x)} ${n(y)}L${n(X)} ${n(Y)}" ${o}/>`,P=(d,o='')=>`<path d="${d}" ${o}/>`,C=(x,y,r,o='')=>`<circle cx="${n(x)}" cy="${n(y)}" r="${n(r)}" ${o}/>`;
const F='fill="currentColor" stroke="none"',S='opacity=".45"',G='fill="currentColor" fill-opacity=".14"';
const pts=q=>'M'+q.map(([x,y])=>n(x)+' '+n(y)).join('L');
// an arrow, and a value that goes up and down once per round (0 at rest)
const A=(x,y,X,Y,o='')=>{const a=atan2(Y-y,X-x),h=s=>`${n(X-7*cos(a+s*.5))} ${n(Y-7*sin(a+s*.5))}`;return P(`M${n(x)} ${n(y)}L${n(X)} ${n(Y)}M${h(1)}L${n(X)} ${n(Y)}L${h(-1)}`,o)},up=p=>.5-.5*cos(W*p);
export default {
 // material that goes round
 intro:{sec:4.5,draw(p){let s='';for(let i=0;i<3;i++){const a=W*(p+i/3)-.6,b=a+1.55,q=t=>[100+31*cos(t),40+31*sin(t)],[x,y]=q(a),[X,Y]=q(b),h=k=>{const d=b+PI/2-.12;return `${n(X-9*cos(d+k*.55))} ${n(Y-9*sin(d+k*.55))}`};
   s+=P(`M${n(x)} ${n(y)}A31 31 0 0 1 ${n(X)} ${n(Y)}M${h(1)}L${n(X)} ${n(Y)}L${h(-1)}`)}
  return s+P('M100 27l11.5 6.5v13L100 53l-11.5-6.5v-13ZM88.5 33.500 100 40l11.500-6.500M100 40v13',G)}},
 // a crystal whose upper rows slip over the lower ones, one atom further each time
 structure:{sec:2.6,draw(p){const k=((p%1)+1)%1,e=k*k*(3-2*k)*22;let s='';for(let r=0;r<4;r++)for(let i=-1;i<8;i++){const x=23+22*i+(r<2?e:0),o=max(0,min(1,(x-12)/11,(188-x)/11));if(o>0)s+=C(x,10+20*r,6,(r<2?F:G)+` opacity="${n(o)}"`)}
  return s+L(10,40,190,40,S+' stroke-dasharray="1 6"')}},
 // a plate with a crack that grows
 failure:{sec:2.8,draw(p){const u=up(p),l=20+44*u,g=1.5+3.5*u;return P(`M58 8H142V72H58V${n(40+g)}L${n(58+l)} 40L58 ${n(40-g)}Z`,G)+[70,100,130].map(x=>A(x,8,x,-5-3*u)+A(x,72,x,85+3*u)).join('')+C(58+l,40,2.5,F)}},
 // a dislocation that bows out between particles
 tune:{sec:3,draw(p){const b=7+17*up(p);let d='M18 40';const X=[18,59,100,141,182];for(let i=1;i<5;i++)d+=`Q${n((X[i-1]+X[i])/2)} ${n(40-2*b)} ${X[i]} 40`;
  return P(d)+X.slice(1,4).map(x=>C(x,40,7,F)).join('')+[[38,66],[80,66],[121,66],[162,66],[80,8],[121,8]].map(([x,y])=>C(x,y,5,F+' '+S)).join('')}},
};
