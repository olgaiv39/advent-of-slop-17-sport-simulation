export interface Challenge { name:string; category:string; fen:string; objective:string }
export const challenges:Challenge[]=[
  {name:'The queen’s last step',category:'King and queen',fen:'7k/8/5KQ1/8/8/8/8/8 w - - 0 1',objective:'Find a mate in one.'},
  {name:'A rook on the eighth',category:'King and rook',fen:'7k/8/6K1/8/8/8/8/R7 w - - 0 1',objective:'Find a mate in one.'},
  {name:'Two diagonals',category:'King and two bishops',fen:'7k/5K2/8/2B5/4B3/8/8/8 w - - 0 1',objective:'Find a mate in one.'},
  {name:'The checking promotion',category:'Pawn race',fen:'k7/7P/6K1/8/8/8/1p6/8 w - - 0 1',objective:'Use a promotion with tempo and convert.'},
  {name:'A new queen',category:'Promotion',fen:'7k/P7/6K1/8/8/8/8/8 w - - 0 1',objective:'Promote and convert the advantage.'},
  {name:'The back rank',category:'Mate in one',fen:'6k1/5ppp/8/8/8/8/R7/6K1 w - - 0 1',objective:'Find a mate in one.'},
  {name:'Box the king',category:'Queen technique',fen:'7k/8/5K2/8/8/8/8/5Q2 w - - 0 1',objective:'Convert the compact queen ending.'},
  {name:'Divide the board',category:'Rook technique',fen:'5k2/8/5K2/8/8/8/8/R7 w - - 0 1',objective:'Use the opposition and convert.'},
  {name:'An extra rook',category:'Tactical conversion',fen:'r5k1/6pp/8/8/8/8/6PP/R2R2K1 w - - 0 1',objective:'Find the forcing back-rank breakthrough.'},
  {name:'Rook and runner',category:'Rook endgame',fen:'4k3/P7/8/8/8/8/6r1/R6K w - - 0 1',objective:'Promote with a useful tempo and convert.'},
  {name:'Watch the escape square',category:'Stalemate avoidance',fen:'7k/5K2/8/6Q1/8/8/8/8 w - - 0 1',objective:'Checkmate without leaving a stalemate.'},
  {name:'Passed pawn against the king',category:'Defensive resources',fen:'8/8/1k6/8/3KP3/8/8/8 w - - 0 1',objective:'Keep the opposition and promote.'},
  {name:'Black on the move',category:'Mate in one',fen:'r7/8/8/8/8/6k1/8/7K b - - 0 1',objective:'Find a mate in one as Black.'},
  {name:'The waiting king',category:'Stalemate avoidance',fen:'k7/8/1K1Q4/8/8/8/8/8 w - - 0 1',objective:'Convert without removing Black’s last legal move prematurely.'},
  {name:'The distant king',category:'Pawn technique',fen:'7k/8/3P4/3K4/8/8/8/8 w - - 0 1',objective:'Escort the pawn and convert.'},
];
