import R from '@dimforge/rapier3d-compat';
import { Chess } from 'chess.js';
import { castleRook, distance, lerp, minimumJerk, movement, squarePoint, type Motor, type Point } from './motor';
import type { Scenario } from './scenarios';

export const stepSize=1/240;
export const pieceHeight:Record<string,number>={p:.050,n:.070,b:.070,r:.060,q:.085,k:.095};
export const pieceRadius:Record<string,number>={p:.0135,n:.016,b:.016,r:.016,q:.018,k:.019};
const init=()=>R.init();
let loading:Promise<void>|undefined;
export function readyPhysics(){return loading??=init();}
export type Pose={key:string;piece:string;color:'w'|'b'; position:Point; rotation:[number,number,number,number]; scale?:number};
export interface PhysicsParameters {
  mass:number; friction:number; restitution:number; speed:number; angular:number; force:number;
  gravity:number; drop:number; error:number; height:number; pieceScale:number; reaction:number;
}
export interface Sample {
  time:number; x:number;y:number;z:number; velocity:number; acceleration:number; omega:number;
  kinetic:number; potential:number; loss:number; impulse:number; contactForce:number; deviation:number; travel:number; tilt:number;
}
export const physicsDefault:PhysicsParameters={mass:.055,friction:.42,restitution:.16,speed:.07,angular:0,force:0,gravity:9.80665,drop:.003,error:.003,height:.108,pieceScale:1,reaction:0};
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
  private readonly liftStart:number;
  readonly releaseAt:number;
  readonly pressAt:number;
  readonly motionEnd:number;
  private readonly captureAt:number;
  private readonly captureSquare:string|null;
  private readonly tray:Point|null;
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
    this.model=movement(scenario,{...motor,clearance:parameters.height});
    this.lift=scenario.id==='impact'?.009:parameters.height+(scenario.action==='knight'?.016:0);
    if(scenario.action==='castle')this.rookMove=castleRook(scenario.to);
    this.captureSquare=scenario.action==='en passant'?scenario.to[0]!+scenario.from[1]:
      scenario.action==='capture'?scenario.to:null;
    const clockOnly=scenario.action==='clock';
    this.tray=this.captureSquare?[(motor.clock==='left'?-1:1)*motor.square*5.2,.018,squarePoint(this.captureSquare,motor.square)[2]]:null;
    this.captureAt=parameters.reaction+(this.captureSquare?this.model.handling:0);
    this.liftStart=this.captureAt+this.model.reach;
    this.releaseAt=this.liftStart+this.model.pickup+this.model.transport+this.model.placement;
    this.motionEnd=this.releaseAt+(this.rookMove?Math.max(.24,this.model.handling):scenario.action==='promotion'?this.model.handling:0);
    this.pressAt=(clockOnly?parameters.reaction:this.motionEnd)+this.model.clockReach;
    this.endTime=this.pressAt+this.model.press+(clockOnly?.15:1.15);
    const handHeight=(pieceHeight[scenario.piece]??.06)*parameters.pieceScale*.66;
    const clockSource:Point=[this.target[0],.025,this.target[2]];
    const fromGrip:Point=[this.from[0],handHeight,this.from[2]];
    const toGrip:Point=[this.target[0]+parameters.error,handHeight+parameters.drop,this.target[2]];
    this.route=clockOnly?[clockSource,this.model.points[5]!] :
      [this.tray?[this.tray[0],.06,this.tray[2]]:this.model.points[0]!,fromGrip,[fromGrip[0],handHeight+this.lift,fromGrip[2]],
        [toGrip[0],handHeight+this.lift,toGrip[2]],toGrip,this.model.points[5]!];
    const board=new Chess(scenario.fen);
    const pieces=board.board().flat();
    for(const piece of pieces){
      if(!piece) continue;
      const moving=piece.square===scenario.from&&scenario.action!=='clock';
      const rook=piece.square===this.rookMove?.from;
      const entry=this.create(piece.square,piece.type,piece.color,squarePoint(piece.square,motor.square),moving||rook||piece.square===this.captureSquare);
      if(rook) this.rook=entry;
      if(piece.square===this.captureSquare) this.victim=entry;
    }
    const tracked=this.entries.find(e=>e.key===scenario.from);
    if(!tracked) throw new Error('Physics scenario has no starting body');
    this.tracked=tracked;
    this.previous=point(tracked.body.translation());
    this.observe(0,0);
  }
  private create(key:string,piece:string,color:'w'|'b',at:Point,held:boolean){
    const p=this.parameters, radius=(pieceRadius[piece]??.014)*p.pieceScale, h=(pieceHeight[piece]??.06)*p.pieceScale;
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
  private segment(from:Point,to:Point,t:number,duration:number){
    return lerp(from,to,minimumJerk(Math.max(0,Math.min(1,t/Math.max(this.dt,duration)))));
  }
  private pickupPath(from:Point,to:Point,t:number,pickup:number,transport:number,placement:number,clearance:number){
    const highFrom:Point=[from[0],clearance,from[2]], highTo:Point=[to[0],clearance,to[2]];
    if(t<pickup)return this.segment(from,highFrom,t,pickup);
    if(t<pickup+transport)return this.segment(highFrom,highTo,t-pickup,transport);
    return this.segment(highTo,to,t-pickup-transport,placement);
  }
  private placementPoint():Point{
    return [this.target[0]+this.parameters.error,this.parameters.drop,this.target[2]];
  }
  get phase(){
    const t=this.elapsed;
    if(t<this.parameters.reaction)return 'Reaction';
    if(this.captureSquare&&t<this.captureAt)return 'Remove captured piece';
    if(this.scenario.action!=='clock'){
      if(t<this.liftStart)return 'Reach';
      if(t<this.liftStart+this.model.pickup)return 'Lift';
      if(t<this.liftStart+this.model.pickup+this.model.transport)return 'Transport';
      if(t<this.releaseAt)return 'Placement';
      if(t<this.motionEnd)return this.rookMove?'Move rook':'Promotion handling';
    }
    if(t<this.pressAt)return 'Reach clock';
    if(t<this.pressAt+this.model.press)return 'Clock press';
    return this.done?'Complete':'Settling';
  }
  advance(){
    if(this.done)return;
    const p=this.parameters, scenario=this.scenario;
    const time=this.elapsed+this.dt;
    if(this.victim){
      if(time>=this.captureAt){
        this.world.removeRigidBody(this.victim.body);
        this.entries=this.entries.filter(e=>e!==this.victim);
        this.victim=undefined;
      }else if(time>p.reaction){
        const captured=squarePoint(this.victim.key,this.motor.square);
        const handling=this.model.handling;
        this.victim.body.setNextKinematicTranslation(vec(this.pickupPath(captured,this.tray!,time-p.reaction,
          handling*.27,handling*.46,handling*.27,Math.max(.10,this.lift))));
      }
    }
    if(scenario.action!=='clock'&&!this.released){
      if(time>this.liftStart&&time<this.releaseAt){
        this.tracked.body.setNextKinematicTranslation(vec(this.pickupPath(this.from,this.placementPoint(),time-this.liftStart,
          this.model.pickup,this.model.transport,this.model.placement,this.lift)));
      } else if(time>=this.releaseAt){
        const position=this.placementPoint();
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
      const progress=(time-this.releaseAt)/Math.max(.24,this.model.handling);
      const phase=(progress-.16)/.84;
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
      contactForce,impulse,deviation:this.scenario.action==='clock'?0:Math.hypot(at[0]-this.target[0],at[2]-this.target[2]),travel:this.travel,
      tilt:Math.acos(Math.max(-1,Math.min(1,1-2*(q.x*q.x+q.z*q.z))))*180/Math.PI});
    this.previous=at;this.velocity=speed;
  }
  get done(){return this.elapsed>=this.endTime;}
  get latest(){return this.samples.at(-1)!;}
  poses():Pose[]{
    return this.entries.map(e=>{
      const q=e.body.rotation();
      return {key:e.key,piece:e.piece,color:e.color,position:point(e.body.translation()),rotation:[q.x,q.y,q.z,q.w],scale:this.parameters.pieceScale*.055/this.motor.square};
    });
  }
  markers(){
    const body=this.tracked.body, com=point(body.worldCom()), pos=point(body.translation());
    const t=this.elapsed, clock=this.model.points[5]!;
    const reachStart=this.route[0]!;
    let hand:Point;
    if(this.scenario.action==='clock'||t>=this.motionEnd){
      const start=this.scenario.action==='clock'?this.parameters.reaction:this.motionEnd;
      const grip=this.rookMove?this.model.clockStart:this.route.at(-2)!;
      hand=t<this.pressAt?this.segment(grip,clock,t-start,this.model.clockReach):
        this.segment(clock,[clock[0],clock[1]-.003,clock[2]],t-this.pressAt,this.model.press);
    }else if(this.victim&&t>=this.parameters.reaction){
      const at=this.victim.body.translation();
      hand=[at.x,at.y+(pieceHeight[this.victim.piece]??.06)*this.parameters.pieceScale*.66,at.z];
    }else if(this.rook&&t>=this.releaseAt){
      const at=this.rook.body.translation();
      const grip:Point=[at.x,at.y+pieceHeight.r!*this.parameters.pieceScale*.66,at.z];
      const reach=Math.max(.24,this.model.handling)*.16;
      hand=this.segment(this.route.at(-2)!,grip,t-this.releaseAt,reach);
    }else if(t<this.liftStart){
      hand=this.segment(reachStart,this.route[1]!,t-this.captureAt,this.model.reach);
    }else{
      hand=[pos[0],pos[1]+(pieceHeight[this.tracked.piece]??.06)*this.parameters.pieceScale*.66,pos[2]];
    }
    return {com,pos,radius:this.tracked.radius,hand,clock,pressed:t>=this.pressAt+this.model.press,
      velocity:point(body.linvel()),force:this.latest.contactForce};

  }
  free(){this.queue.free();this.world.free();}
}
