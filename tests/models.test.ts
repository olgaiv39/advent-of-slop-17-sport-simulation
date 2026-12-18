import test from 'node:test';
import assert from 'node:assert/strict';
import R from '@dimforge/rapier3d-compat';
import { physicsDefault, readyPhysics, RigidTrial, stepSize } from '../src/rigid';
import { scenarios } from '../src/scenarios';
import { fitts, minimumJerk, motorDefault, movement } from '../src/motor';
import { aggregate, boundedMeanInterval, defaultExperiment, expectedScore, simulate, wdl, wilson } from '../src/statistics';

test('minimum-jerk endpoints, Fitts monotonicity and paired hand/clock reach',()=>{
  assert.equal(minimumJerk(0),0);assert.equal(minimumJerk(1),1);assert.equal(minimumJerk(.5),.5);
  assert.ok(fitts(.2,.015,.035,.043)>fitts(.1,.015,.035,.043));
  const move={from:'g1',to:'f3',action:'knight',side:'w'} as const;
  const r=movement(move,motorDefault), l=movement(move,{...motorDefault,clock:'left'});
  assert.ok(r.clockReach<l.clockReach);
  assert.ok(r.total>r.transport&&r.distance>.4);
});
test('WDL normalization, expected score and well-formed confidence intervals',()=>{
  for(const gap of [-4000,-400,-200,0,200,400,4000]){
    const x=wdl(gap,0,.4);
    assert.ok([x.win,x.draw,x.loss].every(p=>p>=0&&p<=1));
    assert.ok(Math.abs(x.win+x.draw+x.loss-1)<1e-12);
    assert.ok(Math.abs(x.win+x.draw/2-expectedScore(gap,0))<1e-12);
  }
  const [lo,hi]=wilson(50,100);assert.ok(lo<.5&&hi>.5);
  assert.ok(wilson(500,1000)[1]<hi);
  assert.ok(boundedMeanInterval(0,1000,0,1)[1]>0);
  assert.ok(boundedMeanInterval(.1,1000,-1,1)[0]>.01);
});
test('paired reproducibility, zero-overhead baseline and increment accounting',()=>{
  const c=defaultExperiment(), rows=Array.from({length:500},(_,i)=>simulate(c,i));
  assert.deepEqual(rows,rows.map((_,i)=>simulate(c,i)));
  const aggregateResult=aggregate(rows);
  assert.equal(aggregateResult.win+aggregateResult.draw+aggregateResult.loss,500);
  const noPhysical={...c,overhead:false,errorScale:0,a:{...c.a},b:{...c.a}};
  const symmetric=aggregate(Array.from({length:2500},(_,i)=>simulate(noPhysical,i)));
  assert.equal(symmetric.execution[0],0);assert.equal(symmetric.execution[1],0);
  assert.ok(Math.abs(symmetric.score-.5)<.065);
  const extra=aggregate(rows.map((_,i)=>simulate({...c,increment:2},i)));
  assert.ok(extra.flags[0]+extra.flags[1]<=aggregateResult.flags[0]+aggregateResult.flags[1]);
  const zero={...c,errorScale:0,base:0};
  assert.equal(simulate(zero,0).error[0],0);
  assert.equal(simulate(zero,0).flag,1);assert.equal(simulate(zero,1).flag,2);
});
test('Rapier free fall converges and frictionless linear and angular motion persist',async()=>{
  await readyPhysics();
  function free(dt:number){
    const w=new R.World({x:0,y:-9.80665,z:0});w.timestep=dt;
    const b=w.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(0,5,0).setLinvel(.6,0,0));
    w.createCollider(R.ColliderDesc.ball(.015).setMass(.05),b);b.setAngvel({x:0,y:0,z:2},true);
    for(let i=0;i<Math.round(.5/dt);i++)w.step();
    const out=[b.translation().x,b.translation().y,b.linvel().x,b.linvel().y,b.angvel().z];
    w.free();return out;
  }
  const coarse=free(1/90), fine=free(1/240),target=5-.5*9.80665*.25;
  assert.ok(Math.abs(fine[1]!-target)<.018);
  assert.ok(Math.abs(fine[1]!-target)<Math.abs(coarse[1]!-target)+.007);
  assert.ok(Math.abs(fine[0]!-.3)<.004&&Math.abs(fine[2]!-.6)<.002&&Math.abs(fine[3]!+4.903325)<.013);
  assert.ok(Math.abs(fine[4]!-2)<.01);
});
test('controlled impacts retain momentum and approach the chosen restitution',async()=>{
  await readyPhysics();
  for(const speed of [1,6]){
    const w=new R.World({x:0,y:0,z:0});w.timestep=stepSize;w.maxCcdSubsteps=4;
    const a=w.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(-.08,0,0).setLinvel(speed,0,0).setCcdEnabled(true));
    const b=w.createRigidBody(R.RigidBodyDesc.dynamic().setCcdEnabled(true));
    for(const body of [a,b])w.createCollider(R.ColliderDesc.ball(.02).setMass(1).setRestitution(.65).setFriction(0),body);
    for(let i=0;i<85;i++)w.step();
    const x=a.linvel().x,y=b.linvel().x;
    assert.ok(Math.abs(x+y-speed)<.035*speed);
    assert.ok(Math.abs((y-x)/speed-.65)<.15,JSON.stringify({speed,x,y}));w.free();
  }
});
test('friction slows a sliding body, low release rests, and a tipped piece topples',async()=>{
  await readyPhysics();
  function slide(mu:number){
    const w=new R.World({x:0,y:-9.80665,z:0});w.timestep=stepSize;
    w.createCollider(R.ColliderDesc.cuboid(5,.1,5).setTranslation(0,-.1,0).setFriction(mu));
    const body=w.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(0,.026,0).setLinvel(1,0,0).lockRotations());
    w.createCollider(R.ColliderDesc.cuboid(.025,.025,.025).setMass(.08).setFriction(mu),body);
    for(let i=0;i<72;i++)w.step();
    const speed=body.linvel().x;w.free();return speed;
  }
  assert.ok(slide(0)>.97&&slide(.4)<.26);
  const calm=new RigidTrial(scenarios[0]!,{...physicsDefault,speed:0,error:0},motorDefault);
  const rush=new RigidTrial(scenarios[8]!,{...physicsDefault,speed:.39,angular:16,drop:.021},motorDefault);
  for(const trial of [calm,rush])while(!trial.done)trial.advance();
  assert.ok(calm.latest.velocity<.04&&calm.latest.tilt<15);
  assert.ok(rush.samples.some(s=>s.tilt>28));
  assert.ok(rush.samples.every(s=>Number.isFinite(s.kinetic)&&s.kinetic>=0));
  assert.ok(rush.samples.some(s=>s.impulse>0));
  calm.free();rush.free();
});
test('every configured lab trial remains finite, step schedules are reproducible',async()=>{
  await readyPhysics();
  for(const scenario of scenarios){
    const a=new RigidTrial(scenario,physicsDefault,motorDefault);
    const b=new RigidTrial(scenario,physicsDefault,motorDefault);
    let steps=0;while(!a.done){a.advance();steps++;}
    for(let i=0;i<steps;i+=4)for(let j=0;j<4&&i+j<steps;j++)b.advance();
    assert.ok(a.samples.every(s=>Object.values(s).every(Number.isFinite)),scenario.name);
    assert.ok(Math.abs(a.latest.deviation-b.latest.deviation)<.00001);
    a.free();b.free();
  }
});

test('special-move bodies follow the legal colour and capture squares',async()=>{
  await readyPhysics();
  const castle=new RigidTrial({...scenarios[5]!,fen:'r3k2r/8/8/8/8/8/8/R3K2R b KQkq - 0 1',
    from:'e8',to:'g8',side:'b'}, {...physicsDefault,speed:0,error:0},motorDefault);
  const ep=new RigidTrial({...scenarios[4]!,fen:'7k/8/8/3pP3/8/8/8/K7 w - d6 0 1',
    from:'e5',to:'d6',action:'en passant'}, {...physicsDefault,speed:0,error:0},motorDefault);
  for(const trial of [castle,ep])while(!trial.done)trial.advance();
  const rook=castle.poses().find(p=>p.key==='h8')!;
  assert.ok(Math.abs(rook.position[0]-.0825)<.004, JSON.stringify(rook.position));
  assert.ok(!ep.poses().some(p=>p.key==='d5'));
  castle.free();ep.free();
});

test('lab reactions, motion phases, piece size and a recorded clock press stay in SI units', async()=>{
  await readyPhysics();
  const pawn=scenarios.find(s=>s.id==='pawn')!, clock=scenarios.find(s=>s.id==='clock')!;
  const slow=new RigidTrial(pawn,{...physicsDefault,reaction:.3,pieceScale:1.13},motorDefault);
  const fast=new RigidTrial(pawn,{...physicsDefault,reaction:.3},{...motorDefault,speed:1.7});
  const press=new RigidTrial(clock,{...physicsDefault,reaction:.2},motorDefault);
  assert.ok(fast.releaseAt<slow.releaseAt);
  assert.ok(Math.abs(slow.poses().find(p=>p.key==='e2')!.scale!-1.13)<1e-12);
  for(let i=0;i<60;i++)slow.advance();
  assert.equal(slow.phase,'Reaction');
  assert.ok(slow.latest.travel<1e-9);
  while(slow.latest.time<slow.releaseAt-slow.model.placement*.85)slow.advance();
  assert.ok(slow.latest.y>physicsDefault.height*.85);
  assert.ok(!press.markers().pressed);
  while(!press.done)press.advance();
  const marker=press.markers();
  assert.ok(marker.pressed);
  assert.ok(Math.abs(marker.hand[1]-marker.clock[1]+.003)<1e-10);
  assert.equal(press.latest.deviation,0);
  slow.free();fast.free();press.free();
});
