import R from '@dimforge/rapier3d-compat';
import { Chess } from 'chess.js';
import { distance, lerp, minimumJerk, movement, squarePoint, type Motor, type Point } from './motor';
import type { Scenario } from './scenarios';

export const stepSize=1/240;
export const pieceHeight:Record<string,number>={p:.050,n:.070,b:.070,r:.060,q:.085,k:.095};
export const pieceRadius:Record<string,number>={p:.0135,n:.016,b:.016,r:.016,q:.018,k:.019};
const init=()=>R.init();
let loading:Promise<void>|undefined;
export function readyPhysics(){return loading??=init();}
export type Pose={key:string;piece:string;color:'w'|'b'; position:Point; rotation:[number,number,number,number]};
export interface PhysicsParameters {
  mass:number; friction:number; restitution:number; speed:number; angular:number; force:number;
  gravity:number; drop:number; error:number; height:number;
}
export interface Sample {
  time:number; x:number;y:number;z:number; velocity:number; acceleration:number; omega:number;
  kinetic:number; potential:number; loss:number; impulse:number; contactForce:number; deviation:number; travel:number; tilt:number;
}
export const physicsDefault:PhysicsParameters={mass:.055,friction:.42,restitution:.16,speed:.07,angular:0,force:0,gravity:9.80665,drop:.003,error:.003,height:.108};
const vec=(p:Point)=>({x:p[0],y:p[1],z:p[2]});
const point=(p:{x:number;y:number;z:number}):Point=>[p.x,p.y,p.z];
interface Entry { key:string;piece:string;color:'w'|'b'; body:R.RigidBody; radius:number }
export class RigidTrial {
  readonly world:R.World;
  readonly queue:R.EventQueue;
  readonly samples:Sample[]=[];
  readonly model:ReturnType<typeof movement>;
  readonly route:Point[];
  private entries:Entry[]=[];
  private tracked:Entry;
  private rook:Entry|undefined;
  private victim:Entry|undefined;
  private rookMove:{from:string;to:string}|undefined;
  private from:Point;
  private target:Point;
  private elapsed=0;
  private released=false;
  private releaseEnergy=0;
  private previous:Point;
  private velocity:Point=[0,0,0];
  private travel=0;
  private motionTime:number;
  readonly endTime:number;
  readonly lift:number;
  constructor(readonly scenario:Scenario,readonly parameters:PhysicsParameters,readonly motor:Motor,readonly dt=stepSize){
    this.world=new R.World({x:0,y:-parameters.gravity,z:0});
    this.world.timestep=dt;
    this.world.numSolverIterations=8;
    this.world.maxCcdSubsteps=4;
    this.queue=new R.EventQueue(true);
    const top=4.18*motor.square;
    this.world.createCollider(R.ColliderDesc.cuboid(top,.013,top).setTranslation(0,-.013,0)
      .setFriction(parameters.friction).setRestitution(parameters.restitution));
    this.world.createCollider(R.ColliderDesc.cuboid(.8,.02,.8).setTranslation(0,-.17,0).setFriction(parameters.friction));
    this.from=squarePoint(scenario.from,motor.square);
    this.target=squarePoint(scenario.to,motor.square);
    this.previous=this.from;
    this.model=movement(scenario,{...motor,clearance:parameters.height});
    this.lift=scenario.id==='impact'?.009:parameters.height+(scenario.action==='knight'?.012:0);
    this.route=scenario.action==='clock'?[this.model.points[4]!,this.model.points[5]!]:[this.model.points[0]!,this.from,[this.from[0],this.lift,this.from[2]],[this.target[0],this.lift,this.target[2]],this.target,this.model.points[5]!];
    this.motionTime=Math.max(.24,this.model.pickup+this.model.transport+this.model.placement);
    this.endTime=this.model.reach+this.motionTime+this.model.handling+this.model.clockReach+1.25;
    const rank=scenario.side==='w'?'1':'8', kingside=scenario.to[0]==='g';
    if(scenario.action==='castle')this.rookMove={from:(kingside?'h':'a')+rank,to:(kingside?'f':'d')+rank};
    const captured=scenario.action==='en passant'?scenario.to[0]!+scenario.from[1]:
      scenario.action==='capture'?scenario.to:null;
    const board=new Chess(scenario.fen);
    const pieces=board.board().flat();
    for(const piece of pieces){
      if(!piece) continue;
      const moving=piece.square===scenario.from&&scenario.action!=='clock';
      const rook=piece.square===this.rookMove?.from;
      const entry=this.create(piece.square,piece.type,piece.color,squarePoint(piece.square,motor.square),moving||rook);
      if(rook) this.rook=entry;
      if(piece.square===captured) this.victim=entry;
    }
    const tracked=this.entries.find(e=>e.key===scenario.from);
    if(!tracked) throw new Error('Physics scenario has no starting body');
    this.tracked=tracked;
    this.observe(0,0);
  }
  private create(key:string,piece:string,color:'w'|'b',at:Point,held:boolean){
    const p=this.parameters, radius=(pieceRadius[piece]??.014)*this.motor.square/.055, h=pieceHeight[piece]??.06;
    const desc=(held?R.RigidBodyDesc.kinematicPositionBased():R.RigidBodyDesc.dynamic())
      .setTranslation(at[0],at[1],at[2]).setCcdEnabled(true).setAngularDamping(.07).setLinearDamping(.015);
    if(piece==='n'&&color==='b') desc.setRotation({x:0,y:1,z:0,w:0});
    const body=this.world.createRigidBody(desc);
    const collider=(shape:R.ColliderDesc,mass:number)=>{
      this.world.createCollider(shape.setMass(mass).setFriction(p.friction).setRestitution(p.restitution)
        .setActiveEvents(R.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(.015),body);
    };
    collider(R.ColliderDesc.cylinder(h*.10,radius).setTranslation(0,h*.10,0),p.mass*.63);
    collider(R.ColliderDesc.cylinder(h*.23,radius*.53).setTranslation(0,h*.43,0),p.mass*.22);
    if(piece==='n') collider(R.ColliderDesc.cuboid(radius*.54,h*.17,radius*.66).setTranslation(0,h*.81,radius*.28),p.mass*.15);
    else collider(R.ColliderDesc.ball(h*.15).setTranslation(0,h*.84,0),p.mass*.15);
    const entry={key,piece,color,body,radius};
    this.entries.push(entry);
    return entry;
  }
  private liftedProgress(t:number){
    const s=minimumJerk(Math.max(0,Math.min(1,t)));
    const from=this.from,to=this.target;
    const position=lerp(from,to,s);
    const isImpact=this.scenario.id==='impact';
    const separate=Math.max(0,Math.min(1,t/.23,(1-t)/.22));
    position[1]=this.parameters.drop+this.lift*(isImpact?Math.sin(Math.PI*s):minimumJerk(separate));
    position[0]+=this.parameters.error*s;
    return position;
  }
  advance(){
    if(this.done)return;
    const p=this.parameters, scenario=this.scenario;
    const time=this.elapsed+this.dt;
    const start=this.model.reach+(['capture','en passant'].includes(scenario.action)?this.model.handling:0);
    if(this.victim&&time>=start){
      this.world.removeRigidBody(this.victim.body);
      this.entries=this.entries.filter(e=>e!==this.victim);
      this.victim=undefined;
    }
    if(scenario.action!=='clock'&&!this.released){
      const fraction=(time-start)/this.motionTime;
      if(fraction>0&&fraction<1){
        this.tracked.body.setNextKinematicTranslation(vec(this.liftedProgress(fraction)));
      } else if(fraction>=1){
        const position=this.liftedProgress(1);
        if(scenario.action==='promotion'){
          const {key,color,body}=this.tracked;
          this.world.removeRigidBody(body);
          this.entries=this.entries.filter(entry=>entry.body!==body);
          this.tracked=this.create(key,'q',color,position,false);
        } else {
          this.tracked.body.setTranslation(vec(position),true);
          this.tracked.body.setBodyType(R.RigidBodyType.Dynamic,true);
        }
        const d=Math.hypot(this.target[0]-this.from[0],this.target[2]-this.from[2])||1;
        const speed=p.speed*(scenario.id==='rush'?3:1);
        this.tracked.body.setLinvel({x:speed*(this.target[0]-this.from[0])/d,y:0,z:speed*(this.target[2]-this.from[2])/d},true);
        this.tracked.body.setAngvel({x:p.angular+(scenario.id==='rush'?4:0),y:p.angular*.3,z:p.angular*.4},true);
        if(p.force) this.tracked.body.applyImpulse({x:p.force*.025,y:0,z:0},true);
        this.released=true;
        this.releaseEnergy=this.energy().total;
      }
    }
    if(this.rook&&this.rookMove){
      const from=squarePoint(this.rookMove.from,this.motor.square);
      const to=squarePoint(this.rookMove.to,this.motor.square);
      const phase=(time-start-this.motionTime)/Math.max(.24,this.model.handling);
      if(phase>0&&phase<1){
        const horizontal=Math.max(0,Math.min(1,(phase-.25)/.50));
        const vertical=Math.max(0,Math.min(1,phase/.25,(1-phase)/.25));
        const position=lerp(from,to,minimumJerk(horizontal));
        position[1]=.003+Math.max(.112,this.lift)*minimumJerk(vertical);
        this.rook.body.setNextKinematicTranslation(vec(position));
      }else if(phase>=1){
        this.rook.body.setBodyType(R.RigidBodyType.Dynamic,true);
        this.rook.body.setTranslation(vec([to[0],.003,to[2]]),true);
        this.rook.body.setLinvel({x:0,y:0,z:0},true);
        this.rook.body.setAngvel({x:0,y:0,z:0},true);
        this.rook=undefined;
      }
    }
    this.world.step(this.queue);
    let force=0;
    this.queue.drainContactForceEvents(event=>{
      const tracked=this.tracked.body;
      const handles=Array.from({length:tracked.numColliders()},(_,i)=>tracked.collider(i).handle);
      if(handles.includes(event.collider1())||handles.includes(event.collider2())) force+=event.totalForceMagnitude();
    });
    this.elapsed=time;
    this.observe(force,force*this.dt);
  }
  private energy(){
    const body=this.tracked.body,m=body.mass()||this.parameters.mass;
    const v=body.linvel(),w=body.angvel(),i=body.principalInertia();
    const kinetic=.5*(m*(v.x*v.x+v.y*v.y+v.z*v.z)+(i.x+i.y+i.z)/3*(w.x*w.x+w.y*w.y+w.z*w.z));
    const potential=m*this.parameters.gravity*body.worldCom().y;
    return {kinetic,potential,total:kinetic+potential};
  }
  private observe(contactForce:number,impulse:number){
    const b=this.tracked.body, at=point(b.translation()), speed=point(b.linvel()), w=point(b.angvel());
    const energy=this.energy(), q=b.rotation();
    this.travel+=distance(at,this.previous);
    this.samples.push({time:this.elapsed,x:at[0],y:at[1],z:at[2],velocity:Math.hypot(...speed),
      acceleration:this.elapsed?distance(speed,this.velocity)/this.dt:0,omega:Math.hypot(...w),
      kinetic:energy.kinetic,potential:energy.potential,loss:this.released?Math.max(0,this.releaseEnergy-energy.total):0,
      contactForce,impulse,deviation:Math.hypot(at[0]-this.target[0],at[2]-this.target[2]),travel:this.travel,
      tilt:Math.acos(Math.max(-1,Math.min(1,1-2*(q.x*q.x+q.z*q.z))))*180/Math.PI});
    this.previous=at;this.velocity=speed;
  }
  get done(){return this.elapsed>=this.endTime;}
  get latest(){return this.samples.at(-1)!;}
  poses():Pose[]{
    return this.entries.map(e=>{
      const q=e.body.rotation();
      return {key:e.key,piece:e.piece,color:e.color,position:point(e.body.translation()),rotation:[q.x,q.y,q.z,q.w]};
    });
  }
  markers(){
    const body=this.tracked.body, com=point(body.worldCom()), pos=point(body.translation());
    const fraction=Math.min(1,this.elapsed/Math.max(.01,this.endTime-1));
    const section=Math.min(this.route.length-2,Math.floor(fraction*(this.route.length-1)));
    const hand=lerp(this.route[section]!,this.route[section+1]!,minimumJerk(Math.min(1,fraction*(this.route.length-1)-section)));
    return {com,pos,radius:this.tracked.radius,hand,velocity:point(body.linvel()),force:this.latest.contactForce};
  }
  free(){this.queue.free();this.world.free();}
}
