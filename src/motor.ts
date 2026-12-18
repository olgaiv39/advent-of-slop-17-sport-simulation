export type Side = 'w' | 'b';
export type Hand = 'left' | 'right';
export type Point = [number, number, number];
export type Action = 'pawn' | 'slide' | 'knight' | 'capture' | 'castle' | 'en passant' | 'promotion' | 'clock';
export interface Motor {
  square: number; hand: Hand; clock: Hand; a: number; b: number; speed: number;
  width: number; clearance: number; precision: number;
}
export interface MoveSpec { from: string; to: string; action: Action; side: Side }
export const motorDefault: Motor = {
  square: .055, hand:'right', clock:'right', a:.035, b:.043, speed:1, width:.019, clearance:.106, precision:.006,
};
export const distance = (a:Point,b:Point) => Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
export const lerp = (a:Point,b:Point,t:number):Point => [a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,a[2]+(b[2]-a[2])*t];
export const minimumJerk = (t:number) => t*t*t*(10+t*(-15+6*t));
export function squarePoint(square:string, size:number):Point {
  return [(square.charCodeAt(0)-97-3.5)*size,0,(4.5-Number(square[1]))*size];
}
export function castleRook(target:string){
  const kingside=target[0]==='g', rank=target[1];
  return {from:(kingside?'h':'a')+rank,to:(kingside?'f':'d')+rank};
}
export function fitts(d:number,w:number,a:number,b:number) {
  return Math.max(0,a)+Math.max(0,b)*Math.log2(1+Math.max(0,d)/Math.max(.0005,w));
}
export function movement(move:MoveSpec,m:Motor) {
  const scale=Math.max(.15,m.speed), front=move.side==='w'?1:-1;
  const from=squarePoint(move.from,m.square),to=squarePoint(move.to,m.square);
  const reachStart:Point=[(m.hand==='right'?1:-1)*front*m.square*2,.045,front*m.square*5.1];
  const clock:Point=[(m.clock==='right'?1:-1)*m.square*5.25,.04,0];
  const stage=(d:number,w=m.width)=>fitts(d,w,m.a,m.b)/scale;
  const lift=m.clearance+(move.action==='knight'?.016:0);
  const points:Point[]=[reachStart,[from[0],.035,from[2]],[from[0],lift,from[2]],[to[0],lift,to[2]],[to[0],.025,to[2]],clock];
  const travel=points.slice(1,5).map((p,i)=>distance(p,points[i]!));
  const capturing=move.action==='capture'||move.action==='en passant';
  let capture=0, special=0, extraDistance=0, clockStart=points[4]!;
  if(capturing){
    const captured=squarePoint(move.action==='en passant'?move.to[0]!+move.from[1]:move.to,m.square);
    const tray:Point=[clock[0],.025,captured[2]];
    const horizontal=distance(captured,[tray[0],0,tray[2]]);
    capture=stage(horizontal,.032)+.12;
    extraDistance=horizontal+lift*2+distance(reachStart,captured)+distance(tray,points[1]!)-travel[0]!;
  }else if(move.action==='castle'){
    const rook=castleRook(move.to);
    const square=squarePoint(rook.to,m.square);
    const rookStart=squarePoint(rook.from,m.square);
    clockStart=[square[0],.04,square[2]];
    special=Math.max(.24,stage(distance(square,rookStart))+.18);
    extraDistance=distance(points[4]!,rookStart)+distance(rookStart,square)+lift*2;
  }else if(move.action==='promotion'){
    special=stage(.19)+.25;
    extraDistance=.19;
  }
  const clockDistance=distance(clockStart,clock);
  const phases = {
    reach:move.action==='clock'?0:stage(travel[0]!),
    pickup:move.action==='clock'?0:.07/scale+stage(travel[1]!, .035)*.42,
    transport:move.action==='clock'?0:stage(travel[2]!,.034),
    handling:capture+special,
    placement:move.action==='clock'?0:stage(travel[3]!)*.52+.04/scale,
    clockReach:stage(clockDistance,.030), press:.045/scale,
  };
  return {
    ...phases, total:Object.values(phases).reduce((a,b)=>a+b,0), clockDistance,
    distance:move.action==='clock'?clockDistance:travel.reduce((a,b)=>a+b,clockDistance)+extraDistance, points, clockStart,
  };
}
export function actionOf(move:{piece:string;flags:string;promotion?:string;captured?:string}):Action {
  if(move.promotion) return 'promotion';
  if(/[kq]/.test(move.flags)) return 'castle';
  if(move.flags.includes('e')) return 'en passant';
  if(move.captured) return 'capture';
  return move.piece==='n'?'knight':move.piece==='p'?'pawn':'slide';
}
