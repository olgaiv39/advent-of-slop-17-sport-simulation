import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { Tournament, MonotonicClock, canPossiblyMate, formatClock } from '../src/game';
import { challenges } from '../src/challenges';
import { scenarios } from '../src/scenarios';

test('chess.js legal moves, flags, promotion, mate and stalemate',()=>{
  const opening=new Chess();
  assert.equal(opening.moves().length,20);
  assert.throws(()=>opening.move('e5'));
  for(const san of ['e4','a6','e5','d5','exd6'])opening.move(san);
  assert.equal(opening.get('d5'),undefined);
  assert.equal(opening.get('d6')?.color,'w');
  const castle=new Chess('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
  castle.move('O-O-O');assert.equal(castle.get('d1')?.type,'r');
  castle.move('O-O');assert.equal(castle.get('f8')?.type,'r');
  for(const promotion of ['q','r','b','n'] as const){
    const c=new Chess('7k/P7/8/8/8/8/8/K7 w - - 0 1');
    assert.equal(c.move({from:'a7',to:'a8',promotion}).promotion,promotion);
  }
  assert.ok(new Chess('7k/6Q1/6K1/8/8/8/8/8 b - - 0 1').isCheckmate());
  assert.ok(new Chess('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1').isStalemate());
});
test('increment is credited only once and a delayed press cannot rescue a flag',()=>{
  const g=new Tournament(1000,250);g.manual=true;
  g.start(0);g.select(190);g.move({from:'e2',to:'e4'},420);
  assert.equal(g.chess.get('e4')?.type,'p');
  assert.equal(g.active,'w');assert.equal(g.remaining('w',610),390);
  assert.equal(g.move({from:'e7',to:'e5'},500),null);
  assert.equal(g.press(820),true);assert.equal(g.press(821),false);
  assert.equal(g.clock.w,430);assert.equal(g.active,'b');
  g.move({from:'e7',to:'e5'},1150);
  assert.equal(g.press(1820),false);assert.equal(g.result?.winner,'w');
  assert.equal(formatClock(10001),'0:11');assert.equal(formatClock(10000),'10.0');assert.equal(formatClock(0),'0.0');
});
test('pause, mate without clock press, and flag with bare king',()=>{
  const game=new Tournament(1000,0,challenges[0]!.fen);
  game.manual=true;game.start(1);game.pause(301);game.start(5000);
  assert.equal(game.remaining('w',5050),650);
  assert.equal(game.move({from:'g6',to:'g7'},5200)?.san,'Qg7#');
  assert.equal(game.phase,'finished');assert.equal(game.result?.winner,'w');
  assert.match(game.chess.pgn(),/\[Result "1-0"\]/);
  const t=new Tournament(100,0,'7k/8/8/8/8/4K3/8/4R3 w - - 0 1');
  t.start(0);t.tick(101);assert.equal(t.result?.winner,null);
  assert.match(t.chess.pgn(),/\[Result "1\/2-1\/2"\]/);
  assert.equal(canPossiblyMate(t.chess,'b'),false);
});
test('claims, fivefold, 75 moves and FEN/PGN round trips',()=>{
  const g=new Tournament(60000,0);
  const cycle=[['g1','f3'],['g8','f6'],['f3','g1'],['f6','g8']];
  for(let i=0;i<4;i++){
    for(const [from,to] of cycle)g.move({from:from!,to:to!},100+i);
    if(i===1){assert.equal(g.repetition(),3);assert.ok(g.claimable());}
  }
  assert.equal(g.result?.reason,'Fivefold repetition');
  const c=new Chess();c.loadPgn(g.chess.pgn());assert.equal(c.fen(),g.chess.fen());
  assert.equal(new Chess(c.fen()).fen(),g.chess.fen());
  const end=new Tournament(1000,0,'7k/8/8/8/8/6K1/8/R7 w - - 149 76');
  end.move({from:'a1',to:'a2'},100);assert.equal(end.result?.reason,'75-move rule');
});
test('lab presets and all challenge FENs represent playable positions',()=>{
  for(const c of challenges){
    const chess=new Chess(c.fen);
    assert.ok(chess.moves().length>0,c.name);
    const reverse=c.fen.split(' ');reverse[1]=chess.turn()==='w'?'b':'w';
    assert.equal(new Chess(reverse.join(' ')).isCheck(),false,c.name+' non-moving king');
    if(c.objective.includes('mate in one'))assert.ok(chess.moves().some(s=>s.endsWith('#')),c.name);
  }
  for(const s of scenarios.filter(s=>!s.free&&s.action!=='clock')){
    const chess=new Chess(s.fen);
    assert.ok(chess.move({from:s.from,to:s.to,...(s.action==='promotion'?{promotion:'q'}:{})}),s.name);
  }
});

test('monotonic time charges the whole interval and never regresses',()=>{
  const clock=new MonotonicClock();
  assert.equal(clock.sample(200),200);
  assert.equal(clock.sample(250),250);
  assert.equal(clock.sample(30250),30250);
  assert.equal(clock.sample(100),30250);
  assert.equal(clock.sample(30300),30300);
});

test('short tactical studies allow every legal mating line and have the advertised depth',()=>{
  function winningMoves(fen:string,limit:number){
    const board=new Chess(fen), attacker=board.turn();
    const cache=new Map<string,boolean>();
    function search(remaining:number):boolean{
      const key=board.fen()+' '+remaining;
      const previous=cache.get(key);
      if(previous!==undefined)return previous;
      const ourTurn=board.turn()===attacker;
      const moves=board.moves({verbose:true});
      if(!moves.length)return board.isCheckmate()&&!ourTurn;
      if(ourTurn&&remaining===0)return false;
      const evaluate=(move:(typeof moves)[number])=>{
        board.move({from:move.from,to:move.to,promotion:move.promotion});
        const found=search(remaining-Number(ourTurn));
        board.undo();
        return found;
      };
      const found=ourTurn?moves.some(evaluate):moves.every(evaluate);
      cache.set(key,found);
      return found;
    }
    return board.moves({verbose:true}).filter(move=>{
      board.move({from:move.from,to:move.to,promotion:move.promotion});
      const wins=search(limit-1);
      board.undo();return wins;
    }).map(move=>move.san);
  }
  for(const [index,length] of [[6,2],[7,3]] as const){
    const fen=challenges[index]!.fen;
    assert.equal(winningMoves(fen,length-1).length,0);
    assert.ok(winningMoves(fen,length).length>0);
  }
  assert.ok(winningMoves(challenges[10]!.fen,1).length>1);
});
