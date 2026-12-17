import { motorDefault, movement, type Action, type Hand, type Motor, type MoveSpec, type Side } from './motor';

export const modelVersion='Clock-race surrogate 1.0';
export interface Profile {
  name:string; rating:number; reaction:number; think:number; variability:number; speed:number; precision:number;
  hand:Hand; strategy:number; pressure:number; risk:number; error:number; familiarity:number; fatigue:number;
}
export const profiles:Profile[]=[
  {name:'Positional player',rating:2300,reaction:.31,think:2.55,variability:.49,speed:.83,precision:.92,hand:'right',strategy:.29,pressure:.57,risk:.23,error:.022,familiarity:.34,fatigue:.15},
  {name:'Blitz specialist',rating:2000,reaction:.17,think:1.04,variability:.33,speed:1.33,precision:.76,hand:'right',strategy:.57,pressure:.23,risk:.43,error:.031,familiarity:.64,fatigue:.09},
  {name:'Tactician',rating:2200,reaction:.21,think:1.75,variability:.63,speed:1.08,precision:.82,hand:'left',strategy:.42,pressure:.44,risk:.77,error:.024,familiarity:.43,fatigue:.16},
  {name:'Precise technician',rating:2180,reaction:.27,think:1.66,variability:.26,speed:.92,precision:1.23,hand:'right',strategy:.60,pressure:.31,risk:.21,error:.011,familiarity:.51,fatigue:.09},
  {name:'Experienced competitor',rating:2250,reaction:.22,think:1.54,variability:.30,speed:1.04,precision:.96,hand:'left',strategy:.70,pressure:.31,risk:.38,error:.018,familiarity:.57,fatigue:.11},
];
export interface Experiment {
  a:Profile; b:Profile; base:number; increment:number; runs:number; seed:number; draw:number;
  minMoves:number; maxMoves:number; motor:Motor; overhead:boolean; errorScale:number; label:string;
}
export interface Match {
  score:number; flag:0|1|2; endPly:number; w:number;l:number;d:number;
  thinking:[number,number]; execution:[number,number]; distance:[number,number]; error:[number,number];
}
export const bounded=(x:number,l:number,h:number)=>Math.max(l,Math.min(h,Number.isFinite(x)?x:l));
export function rng(seed:number) {
  let n=seed>>>0;
  return ()=>{
    n=(n+0x6D2B79F5)|0;
    let t=Math.imul(n^(n>>>15),n|1);
    t^=t+Math.imul(t^(t>>>7),t|61);
    return ((t^(t>>>14))>>>0)/4294967296;
  };
}
export const gaussian=(random:()=>number)=>Math.sqrt(-2*Math.log(Math.max(Number.EPSILON,random())))*Math.cos(2*Math.PI*random());
export const expectedScore=(a:number,b:number)=>1/(1+10**((b-a)/400));
export function wdl(a:number,b:number,draw:number) {
  const score=expectedScore(a,b);
  const d=bounded(draw,0,2*Math.min(score,1-score));
  return {win:score-d/2,draw:d,loss:1-score-d/2};
}
export function wilson(k:number,n:number){
  if(n<=0) return [0,1] as const;
  const z=1.959963984540054,p=bounded(k/n,0,1), denominator=1+z*z/n;
  const center=(p+z*z/(2*n))/denominator;
  const span=z*Math.sqrt((p*(1-p)+z*z/(4*n))/n)/denominator;
  return [Math.max(0,center-span),Math.min(1,center+span)] as const;
}
export function boundedMeanInterval(mean:number,n:number,low:number,high:number):[number,number]{
  if(n<=0)return [low,high];
  const half=(high-low)*Math.sqrt(Math.log(40)/(2*n));
  return [Math.max(low,mean-half),Math.min(high,mean+half)];
}
export const actionSamples: {action:Action;weight:number;pairs:[string,string][]}[]=[
  {action:'pawn',weight:.35,pairs:[['e2','e4'],['c4','c5'],['a2','a3'],['h4','h5'],['f3','f4']]},
  {action:'slide',weight:.30,pairs:[['a1','a8'],['c1','h6'],['g2','b7'],['a3','f3'],['e8','e6']]},
  {action:'knight',weight:.14,pairs:[['g1','f3'],['f3','g5'],['d4','c6'],['b1','a3']]},
  {action:'capture',weight:.17,pairs:[['e4','d5'],['h3','c8'],['d5','e4'],['a2','a7']]},
  {action:'castle',weight:.018,pairs:[['e1','g1'],['e1','c1']]},
  {action:'en passant',weight:.004,pairs:[['e5','d6'],['g5','f6']]},
  {action:'promotion',weight:.018,pairs:[['a7','a8'],['g7','h8']]},
];
export function sampleMove(random:()=>number,side:Side):MoveSpec {
  let value=random();
  const group=actionSamples.find(x=>(value-=x.weight)<0)??actionSamples[0]!;
  const pair=group.pairs[Math.floor(random()*group.pairs.length)]!;
  const mirror=(s:string)=>s[0]+String(9-Number(s[1]));
  return {action:group.action,from:side==='w'?pair[0]:mirror(pair[0]),to:side==='w'?pair[1]:mirror(pair[1]),side};
}
export function simulate(config:Experiment,index:number):Match {
  // Common random numbers: index and seed pick the same scenarios across treatments.
  const random=rng((config.seed+Math.imul(index+1,0x9E3779B9))>>>0);
  const mirror=index%2!==0, plies=2*Math.round(config.minMoves+(config.maxMoves-config.minMoves)*random());
  const clock=[Math.max(0,config.base),Math.max(0,config.base)];
  const thinking:[number,number]=[0,0], execution:[number,number]=[0,0], travel:[number,number]=[0,0], errors:[number,number]=[0,0];
  const player=[config.a,config.b];
  for(let ply=0;ply<plies;ply++){
    const slot=(ply+(mirror?1:0))%2, p=player[slot]!, time=clock[slot]!;
    const side=ply%2===0?'w':'b', move=sampleMove(random,side);
    const complexity=.55+random()*1.08, noise=gaussian(random), errorRoll=random();
    const progress=ply/Math.max(1,plies);
    const pressured=1-bounded(time/18,0,1);
    const estimate=config.overhead?movement(move,{...config.motor,hand:p.hand,speed:p.speed}):null;
    const fatigue=1+Math.max(0,p.fatigue)*progress;
    const preference=1-.23*bounded(p.risk,0,1);
    const desired=Math.max(0,p.reaction)+Math.max(0,p.think)*complexity*preference*(1-.38*bounded(p.familiarity,0,1))*
      Math.exp(bounded(noise*p.variability,-2,2))*fatigue*(1+.45*p.pressure*pressured);
    const reserve=Math.max(.08,time/(Math.max(6,(plies-ply)/2))+Math.max(0,config.increment));
    const decision=p.reaction+Math.max(0,Math.min(desired-p.reaction,reserve*(1+p.strategy*2.7)+(desired-p.reaction)*(1-p.strategy)));
    const motorError=estimate && errorRoll<bounded(p.error*config.errorScale*(1+pressured*p.pressure*2.3)*p.speed/Math.max(.15,p.precision),0,.9);
    const executed=(estimate?.total??0)*fatigue+(motorError?.35:0);
    const cost=Math.max(0,decision)+executed;
    const consumed=Math.min(time,cost);
    thinking[slot]!+=Math.min(consumed,Math.max(0,decision));
    execution[slot]!+=Math.max(0,consumed-decision);
    travel[slot]!+=(estimate?.distance??0)*(cost?consumed/cost:0);
    errors[slot]!+=Number(Boolean(motorError));
    if(cost>=time){
      return {score:slot===0?0:1,flag:slot===0?1:2,endPly:ply+1,w:slot===1?1:0,l:slot===0?1:0,d:0,
        thinking,execution,distance:travel,error:errors};
    }
    clock[slot]=time-cost+Math.max(0,config.increment);
  }
  const p=wdl(config.a.rating,config.b.rating,config.draw);
  const draw=random();
  const win=draw<p.win, drawn=draw>=p.win&&draw<p.win+p.draw;
  return {score:win?1:drawn?.5:0,flag:0,endPly:plies,w:Number(win),d:Number(drawn),l:Number(!drawn&&!win),
    thinking,execution,distance:travel,error:errors};
}

export interface Aggregate {
  n:number; win:number;draw:number;loss:number; flags:[number,number]; score:number;
  decision:[number,number]; execution:[number,number]; travel:[number,number]; errors:[number,number];
  meanLength:number; interval:readonly [number,number]; scoreInterval:readonly [number,number];
  convergence:{n:number;score:number}[];
}
export function aggregate(rows:Match[]):Aggregate{
  const sum:Aggregate={n:rows.length,win:0,draw:0,loss:0,flags:[0,0],score:0,decision:[0,0],execution:[0,0],travel:[0,0],
    errors:[0,0],meanLength:0,interval:[0,1],scoreInterval:[0,1],convergence:[]};
  const n=rows.length||1;
  rows.forEach((v,i)=>{
    sum.win+=v.w;sum.draw+=v.d;sum.loss+=v.l;sum.score+=v.score;sum.meanLength+=v.endPly/n;
    if(v.flag) sum.flags[v.flag-1]!++;
    for(const slot of [0,1] as const){
      sum.decision[slot]+=v.thinking[slot]/n;sum.execution[slot]+=v.execution[slot]/n;
      sum.travel[slot]+=v.distance[slot]/n;sum.errors[slot]+=v.error[slot]/n;
    }
    if(i===rows.length-1||(i+1)%Math.max(1,Math.floor(rows.length/30))===0) sum.convergence.push({n:i+1,score:sum.score/(i+1)});
  });
  sum.interval=wilson(sum.win,n);sum.score/=n;
  sum.scoreInterval=boundedMeanInterval(sum.score,rows.length,0,1);
  return sum;
}
export function defaultExperiment():Experiment{
  return {a:{...profiles[0]!},b:{...profiles[1]!},base:60,increment:0,runs:1000,seed:170026,draw:.24,minMoves:23,maxMoves:62,
    motor:{...motorDefault},overhead:true,errorScale:1,label:'The rating gap'};
}
