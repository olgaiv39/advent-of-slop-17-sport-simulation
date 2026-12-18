import { Chess } from 'chess.js';
import { startFen } from './game';
import type { MoveSpec } from './motor';

export interface Scenario extends MoveSpec { id:string; name:string; fen:string; piece:string; free?:boolean; note:string }
const open = (moves:string[]) => {
  const chess=new Chess();
  for(const san of moves) chess.move(san);
  return chess.fen();
};
const towers='r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1';
export const scenarios:Scenario[]=[
  {id:'pawn',name:'e2–e4 · opening pawn',fen:startFen,from:'e2',to:'e4',side:'w',action:'pawn',piece:'p',note:'A straight two-square placement and a reach to the clock.'},
  {id:'bishop',name:'Long bishop · c4–g8',fen:'7k/8/8/8/2B5/8/8/K7 w - - 0 1',from:'c4',to:'g8',side:'w',action:'slide',piece:'b',note:'A long diagonal with a curved lift and descent.'},
  {id:'knight',name:'Knight over its neighbours · g1–f3',fen:startFen,from:'g1',to:'f3',side:'w',action:'knight',piece:'n',note:'Clearance keeps the asymmetric knight above standing neighbours.'},
  {id:'rook',name:'Long rook · a1–a8',fen:'7k/8/8/8/8/8/8/R6K w - - 0 1',from:'a1',to:'a8',side:'w',action:'slide',piece:'r',note:'Long travel with a wide, weighted base.'},
  {id:'capture',name:'Capture · e4×d5',fen:open(['e4','d5']),from:'e4',to:'d5',side:'w',action:'capture',piece:'p',note:'The captured piece is removed during the modelled handling phase.'},
  {id:'short',name:'Kingside castling · O–O',fen:towers,from:'e1',to:'g1',side:'w',action:'castle',piece:'k',note:'The king moves first. The rook is then relocated with a separate body trajectory.'},
  {id:'long',name:'Queenside castling · O–O–O',fen:towers,from:'e1',to:'c1',side:'w',action:'castle',piece:'k',note:'The larger rook travel increases the two-piece path.'},
  {id:'promote',name:'Promotion · a7–a8=Q',fen:'7k/P7/8/8/8/8/8/K7 w - - 0 1',from:'a7',to:'a8',side:'w',action:'promotion',piece:'p',note:'At release the pawn body is replaced with a queen. The timing model includes the extra handling.'},
  {id:'rush',name:'Rushed placement · release test',fen:startFen,from:'e2',to:'e4',side:'w',action:'pawn',piece:'p',free:true,note:'A faster horizontal release applies residual velocity and angular motion.'},
  {id:'impact',name:'Adjacent piece collision',fen:'7k/8/8/8/8/4P3/3PN3/K7 w - - 0 1',from:'e2',to:'e3',side:'w',action:'knight',piece:'n',free:true,note:'An intentionally low, illegal physical motion brings the knight into contact with a neighbouring pawn. The laboratory does not change the legal chess position.'},
  {id:'clock',name:'Reach and press the clock',fen:startFen,from:'e2',to:'e4',side:'w',action:'clock',piece:'p',note:'The marker leaves the selected location for the clock. The pieces stay at rest.'},
  {id:'queen',name:'Long queen · a2–h2',fen:'7k/8/8/8/8/8/Q7/K7 w - - 0 1',from:'a2',to:'h2',side:'w',action:'slide',piece:'q',note:'A full-rank traverse isolates the horizontal transport phase.'},
  {id:'en-passant',name:'En passant · e5×d6',fen:open(['e4','a6','e5','d5']),from:'e5',to:'d6',side:'w',action:'en passant',piece:'p',note:'The hand removes the pawn from d5. The moving pawn lands on the separate square d6.'},
];
