import test from 'node:test';
import assert from 'node:assert/strict';
import { MonotonicClock, Tournament } from '../src/game';

const whiteMove={from:'e2',to:'e4'};
const blackMove={from:'e7',to:'e5'};

test('delayed frames charge all observed time and repeated reads charge it once',()=>{
  const timeline=new MonotonicClock();
  const game=new Tournament(20000,250);
  game.start(timeline.sample(100));
  for(const elapsed of [100,500,1000,2500,5000,10000]){
    const now=timeline.sample(100+elapsed);
    assert.equal(game.tick(now),false);
    assert.equal(game.remaining('w',now),20000-elapsed);
    assert.equal(game.remaining('w',timeline.sample(now)),20000-elapsed);
    assert.equal(game.remaining('b',now),20000);
  }
  assert.equal(game.tick(timeline.sample(20100)),true);
  assert.deepEqual(game.result,{winner:'b',reason:'Time expired'});
  assert.equal(game.tick(timeline.sample(40100)),false);
});

test('both sides switch only after a legal move, with a single Fischer increment',()=>{
  const game=new Tournament(1000,250);
  game.start(100);
  assert(game.select(110));
  game.lift();
  assert.equal(game.phase,'lifted');
  game.cancel();
  assert.equal(game.phase,'decision');
  assert.equal(game.move({from:'e2',to:'e5'},200),null);
  assert.equal(game.active,'w');
  assert.equal(game.remaining('w',200),900);
  assert(game.move(whiteMove,1099));
  assert.equal(game.active,'b');
  assert.equal(game.remaining('w',1099),251);
  assert.equal(game.remaining('b',1099),1000);
  assert.equal(game.press(1100),false);
  assert(game.move(blackMove,2098));
  assert.equal(game.active,'w');
  assert.deepEqual(game.clock,{w:251,b:251});
  assert.equal(game.turns[1]!.clockMs,0);
});

test('placement and clock press reject the exact deadline and a late move',()=>{
  for(const deadline of [1000,1001]){
    const game=new Tournament(1000,250);
    game.start(0);
    assert.equal(game.move(whiteMove,deadline),null);
    assert.deepEqual(game.chess.history(),[]);
    assert.deepEqual(game.clock,{w:0,b:1000});
    assert.equal(game.result?.reason,'Time expired');

    const manual=new Tournament(1000,250);
    manual.manual=true;
    manual.start(0);
    assert(manual.move(whiteMove,999));
    assert.equal(manual.active,'w');
    assert.equal(manual.press(deadline),false);
    assert.equal(manual.result?.winner,'b');
    assert.deepEqual(manual.clock,{w:0,b:1000});
    assert.deepEqual(manual.chess.history(),['e4']);
  }
  const manual=new Tournament(1000,250);
  manual.manual=true;
  manual.start(0);
  assert(manual.move(whiteMove,998));
  assert(manual.press(999));
  assert.equal(manual.press(999),false);
  assert.equal(manual.turns[0]!.clockMs,1);
  assert.deepEqual(manual.clock,{w:251,b:1000});
});

test('pending manual telemetry counts only charged time across pause and resume',()=>{
  const game=new Tournament(20000,1000);
  game.manual=true;
  game.start(300);
  assert(game.move(whiteMove,600));
  game.pause(900);
  game.pause(999);
  assert.equal(game.remaining('w',11000),19400);
  game.start(11000);
  assert(game.press(11200));
  assert.deepEqual(game.clock,{w:20200,b:20000});
  assert.equal(game.turns[0]!.clockMs,500);
});

test('restored pending clocks use charged totals and cannot escape zero',()=>{
  const game=new Tournament(20000,1000);
  game.manual=true;
  game.start(10000);
  assert(game.move(whiteMove,10400));
  game.pause(10520);

  const resumed=new Tournament(20000,1000);
  resumed.manual=true;
  resumed.chess.loadPgn(game.chess.pgn());
  resumed.phase='clock';
  resumed.turns=structuredClone(game.turns);
  resumed.clock={...game.clock};
  resumed.start(2000);
  assert(resumed.press(2300));
  assert.equal(resumed.turns[0]!.clockMs,420);
  assert.equal(resumed.clock.w,20180);
  assert.equal(resumed.active,'b');

  const expired=new Tournament(20000,1000);
  expired.manual=true;
  expired.chess.loadPgn(game.chess.pgn());
  expired.phase='clock';
  expired.clock.w=0;
  expired.turns=structuredClone(game.turns);
  assert.equal(expired.press(100),false);
  assert.equal(expired.result?.winner,'b');
  assert.equal(expired.clock.w,0);
});

test('promotion cannot bypass the clock and a mating placement before zero stands',()=>{
  const setup='7k/P7/8/8/8/8/8/K7 w - - 0 1';
  const g=new Tournament(1000,250,setup);
  g.start(0);
  g.select(200);
  g.phase='promotion';
  assert.equal(g.move({from:'a7',to:'a8',promotion:'q'},1000),null);
  assert.equal(g.chess.get('a7')?.type,'p');
  assert.equal(g.result?.reason,'Time expired · no possible mate');

  const mate=new Tournament(1000,250,'7k/8/6QK/8/8/8/8/8 w - - 0 1');
  mate.manual=true;
  mate.start(0);
  assert.equal(mate.move({from:'g6',to:'g7'},999)?.san,'Qg7#');
  assert.equal(mate.press(1000),false);
  assert.deepEqual(mate.result,{winner:'w',reason:'Checkmate'});
  assert.equal(mate.clock.w,1);
});
