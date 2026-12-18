import { Chess, type Color, type Move, type Square } from 'chess.js';
import { actionOf, motorDefault, movement, type Motor } from './motor';

export const startFen = new Chess().fen();
export type Promotion = 'q'|'r'|'b'|'n';
export type Phase = 'ready'|'decision'|'selected'|'lifted'|'placement'|'promotion'|'clock'|'finished';
export interface Turn {
  san:string; from:Square; to:Square; side:Color; fen:string; placedAt:number; pressedAt:number|null;
  decisionMs:number; inputMs:number; clockMs:number; estimate:ReturnType<typeof movement>;
  white:number; black:number;
}
export interface Result {winner:Color|null; reason:string}
// Some browsers pause the high-resolution clock during device sleep.
export class MonotonicClock {
  private priorSteady:number|null=null;
  private priorWall:number|null=null;
  private offset=0;
  sample(steady:number,wall:number){
    if(this.priorSteady!==null&&this.priorWall!==null){
      const difference=(wall-this.priorWall)-(steady-this.priorSteady);
      if(difference>2000)this.offset+=difference;
    }
    this.priorSteady=steady;this.priorWall=wall;
    return steady+this.offset;
  }
}
export class Tournament {
  chess:Chess; initial:string; clock:Record<Color,number>; active:Color;
  phase:Phase='ready'; startedAt=0; selectedAt:number|null=null; resumedAt:number|null=null;
  manual=false; result:Result|null=null; turns:Turn[]=[]; rejected=0;
  constructor(public base=180000,public increment=2000,fen=startFen, public motor:Motor={...motorDefault}){
    this.chess=new Chess(fen);
    this.initial=this.chess.fen();
    this.clock={w:base,b:base};
    this.active=this.chess.turn();
    const result=this.positionResult();
    if(result) this.finish(result.winner,result.reason,0);
  }
  remaining(side:Color,now:number) {
    return Math.max(0,this.clock[side]-(this.resumedAt!==null&&this.active===side?Math.max(0,now-this.resumedAt):0));
  }
  start(now:number) {
    if(this.result || this.resumedAt!==null) return;
    this.resumedAt=now;
    this.startedAt=now;
    if(this.phase==='ready') this.phase='decision';
  }
  pause(now:number) {
    if(this.resumedAt===null) return;
    if(this.tick(now)) return;
    this.clock[this.active]=this.remaining(this.active,now);
    this.resumedAt=null;
  }
  tick(now:number) {
    if(!this.result&&this.resumedAt!==null&&this.remaining(this.active,now)<=0){
      const other=this.active==='w'?'b':'w';
      const mate=canPossiblyMate(this.chess,other);
      this.finish(mate?other:null,mate?'Time expired':'Time expired · no possible mate',now);
      return true;
    }
    return false;
  }
  select(now:number) {
    if(this.result||this.phase==='clock') return false;
    this.start(now);
    if(this.tick(now)) return false;
    this.selectedAt=now;
    this.phase='selected';
    return true;
  }
  lift(){if(this.phase==='selected')this.phase='lifted';}
  cancel(){
    if(!this.result&&this.phase!=='clock'){
      this.selectedAt=null;
      this.phase=this.resumedAt===null?'ready':'decision';
    }
  }
  move(input:{from:string;to:string;promotion?:Promotion}, now:number):Move|null {
    if(this.result||this.phase==='clock') return null;
    this.start(now);
    if(this.tick(now)) return null;
    let m:Move;
    try{m=this.chess.move(input);}catch{this.rejected++;this.cancel();return null;}
    const picked=this.selectedAt??now;
    this.phase='placement';
    const estimate=movement({from:m.from,to:m.to,action:actionOf(m),side:m.color},this.motor);
    this.turns.push({san:m.san,from:m.from,to:m.to,side:m.color,fen:m.after,placedAt:now,pressedAt:null,
      decisionMs:Math.max(0,picked-this.startedAt),inputMs:Math.max(0,now-picked),clockMs:0,estimate,
      white:this.remaining('w',now),black:this.remaining('b',now)});
    this.selectedAt=null;
    const result=this.positionResult();
    if(result) this.finish(result.winner,result.reason,now);
    else {
      this.phase='clock';
      if(!this.manual) this.press(now);
    }
    return m;
  }
  press(now:number) {
    if(this.phase!=='clock'||this.result||this.tick(now)) return false;
    const turn=this.turns.at(-1)!;
    this.clock[this.active]=this.remaining(this.active,now)+this.increment;
    this.active=this.chess.turn();
    this.resumedAt=now;
    this.startedAt=now;
    this.phase='decision';
    turn.pressedAt=now;
    turn.clockMs=Math.max(0,now-turn.placedAt);
    turn.white=this.clock.w;
    turn.black=this.clock.b;
    return true;
  }
  finish(winner:Color|null,reason:string,now:number){
    this.clock[this.active]=this.remaining(this.active,now);
    this.resumedAt=null;
    this.result={winner,reason};
    this.chess.setHeader('Result',winner==='w'?'1-0':winner==='b'?'0-1':'1/2-1/2');
    this.phase='finished';
  }
  repetition(){
    const key=(fen:string)=>fen.split(' ').slice(0,4).join(' ');
    const target=key(this.chess.fen());
    return Number(key(this.initial)===target)+this.chess.history({verbose:true}).filter(m=>key(m.after)===target).length;
  }
  claimable(){return this.repetition()>=3||Number(this.chess.fen().split(' ')[4])>=100;}
  private positionResult():Result|null {
    if(this.chess.isCheckmate()) return {winner:this.chess.turn()==='w'?'b':'w',reason:'Checkmate'};
    if(this.chess.isStalemate()) return {winner:null,reason:'Stalemate'};
    if(this.chess.isInsufficientMaterial()) return {winner:null,reason:'Insufficient mating material'};
    if(Number(this.chess.fen().split(' ')[4])>=150) return {winner:null,reason:'75-move rule'};
    if(this.repetition()>=5) return {winner:null,reason:'Fivefold repetition'};
    return null;
  }
}

export function canPossiblyMate(chess:Chess,side:Color) {
  if(chess.isInsufficientMaterial()) return false;
  const board=chess.board().flat().filter(piece=>piece&&piece.type!=='k');
  const ours=board.filter(piece=>piece?.color===side);
  if(!ours.length) return false;
  if(ours.some(piece=>piece&&'pqr'.includes(piece.type))) return true;
  if(ours.length>=2) return true;
  if(ours[0]?.type==='n') return board.some(piece=>piece?.color!==side&&piece?.type!=='q');
  const parity=(square:string)=>(square.charCodeAt(0)+Number(square[1]))%2;
  return board.some(piece=>piece&&piece.color!==side&&
    (piece.type==='p'||piece.type==='n'||(piece.type==='b'&&parity(piece.square)!==parity(ours[0]!.square))));
}

export function formatClock(ms:number){
  const tenth=Math.ceil(Math.max(0,ms)/100);
  if(tenth<=100) return (tenth/10).toFixed(1);
  const secs=Math.ceil(tenth/10);
  return Math.floor(secs/60)+':'+String(secs%60).padStart(2,'0');
}
