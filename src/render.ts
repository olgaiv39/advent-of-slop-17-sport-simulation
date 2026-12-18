import * as T from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { Pose, RigidTrial } from './rigid';
import type { Point } from './motor';

export type Theme='walnut'|'green';
export type View='player'|'opponent'|'overhead'|'cinematic';
export type Quality='low'|'balanced'|'high';
export interface BoardPiece {square:string;type:string;color:'w'|'b'}
type Options={pick:(square:string)=>void;drag:(from:string,to:string)=>void;lift:(from:string)=>boolean};
const TAU=Math.PI*2;
const files='abcdefgh';
const grid=(s:string)=>new T.Vector3(files.indexOf(s[0]!)-3.5,0,4.5-Number(s[1]));
const inBounds=(x:number,z:number)=>Math.abs(x)<4&&Math.abs(z)<4;
const asSquare=(p:T.Vector3)=>inBounds(p.x,p.z)?files[Math.floor(p.x+4)]!+String(8-Math.floor(p.z+4)):'';
const smooth=matchMedia('(prefers-reduced-motion: reduce)');
const palette={walnut:{light:'#e5c39a',dark:'#825239',edge:'#5c3827'},green:{light:'#e5d7b4',dark:'#416252',edge:'#2d463b'}};
const height:Record<string,number>={p:.91,n:1.27,b:1.27,r:1.09,q:1.55,k:1.73};
const radius:Record<string,number>={p:.247,n:.284,b:.29,r:.29,q:.335,k:.35};

function canvasTexture(draw:(c:CanvasRenderingContext2D)=>void,size=1024){
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=size;
  draw(canvas.getContext('2d')!);
  const texture=new T.CanvasTexture(canvas);
  texture.colorSpace=T.SRGBColorSpace;
  texture.anisotropy=4;
  return texture;
}
function grain(c:CanvasRenderingContext2D,x:number,y:number,w:number,h:number,tone:string,seed:number){
  c.save();
  c.beginPath();c.rect(x,y,w,h);c.clip();c.fillStyle=tone;c.fillRect(x,y,w,h);
  const shade=c.createLinearGradient(x,y,x+w,y+h);
  shade.addColorStop(0,'#fff3d425');shade.addColorStop(.54,'#ffffff00');shade.addColorStop(1,'#29170c34');
  c.fillStyle=shade;c.fillRect(x,y,w,h);
  for(let i=0;i<Math.max(28,h*.95);i++){
    const wave=Math.sin((i+seed)*.319), run=(i*17.331+seed*3.415)%h;
    c.strokeStyle=i%5===0?'#28170735':i%3===0?'#ffe9bd3a':'#47271818';
    c.lineWidth=.25+(i%7)*.12;
    c.beginPath();c.moveTo(x,y+run);c.bezierCurveTo(x+w*.28,y+run+wave*4,x+w*.63,y+run-wave*10,x+w,y+run+wave*5);c.stroke();
  }
  c.restore();
}
function boardTexture(theme:Theme){
  const p=palette[theme];
  return canvasTexture(c=>{
    grain(c,0,0,1024,1024,p.edge,11);
    const start=52, tile=115, extent=tile*8;
    c.strokeStyle='#d5aa6668';c.lineWidth=2;c.strokeRect(17,17,990,990);
    c.strokeStyle='#241a15';c.lineWidth=5;c.strokeRect(start-3,start-3,extent+6,extent+6);
    c.strokeStyle='#ebc17d83';c.lineWidth=1;c.strokeRect(start-7,start-7,extent+14,extent+14);
    for(let row=0;row<8;row++)for(let col=0;col<8;col++){
      const left=start+col*tile,top=start+row*tile;
      grain(c,left,top,tile,tile,(row+col)%2?p.dark:p.light,row*31+col*11);
      c.fillStyle='#ffefc21a';c.fillRect(left,top,tile,1);c.fillRect(left,top,1,tile);
    }
    c.font='18px Georgia';c.fillStyle='#e1bb82';c.textBaseline='middle';c.textAlign='center';
    for(let i=0;i<8;i++){
      const a=start+tile*(i+.5);
      c.fillText(files[i]!,a,994);c.fillText(String(8-i),33,a);
      c.save();c.translate(a,30);c.rotate(Math.PI);c.fillText(files[i]!,0,0);c.restore();
      c.save();c.translate(993,a);c.rotate(Math.PI);c.fillText(String(8-i),0,0);c.restore();
    }
  });
}
function mat(color:number,roughness:number,metalness=0){return new T.MeshStandardMaterial({color,roughness,metalness});}
function cylinder(radius:number,length:number){return new T.CylinderGeometry(radius,radius,length,32);}
function pieceTextures(){
  return {
    ivory:new T.MeshStandardMaterial({map:canvasTexture(c=>grain(c,0,0,256,256,'#e6c6a0',9),256),roughness:.36,metalness:.035}),
    dark:new T.MeshStandardMaterial({map:canvasTexture(c=>grain(c,0,0,256,256,'#352219',14),256),roughness:.31,metalness:.05}),
    felt:mat(0x24453c,.88), shadow:mat(0x33231d,.7),
  };
}
type Wood=ReturnType<typeof pieceTextures>;
const profileBase:[number,number][]=[
  [0,.013],[.80,.013],[.94,.035],[1,.07],[.995,.10],[.94,.133],[.86,.159],
  [.88,.18],[.84,.202],[.72,.224],[.57,.246],[.48,.285],[.41,.331],[.37,.39],[.36,.45],
];
const crowns:Record<string,[number,number][]>={
  p:[[.42,.51],[.52,.535],[.58,.565],[.53,.614],[.42,.64],[.51,.68],[.57,.75],[.56,.83],[.46,.92],[.29,.975],[0,1]],
  r:[[.39,.51],[.46,.545],[.55,.585],[.69,.67],[.76,.70],[.77,.75],[.65,.78],[.66,.84],[0,.84]],
  n:[[.42,.50],[.62,.53],[.64,.57],[.54,.60],[0,.60]],
  b:[[.42,.49],[.55,.52],[.63,.559],[.60,.60],[.49,.62],[.43,.67],[.50,.72],[.47,.78],[.37,.87],[.26,.925],[.13,.955],[0,.955]],
  q:[[.41,.51],[.49,.54],[.58,.57],[.54,.61],[.43,.63],[.46,.68],[.63,.75],[.75,.80],[.72,.84],[.56,.86],[.43,.85],[.25,.84],[0,.84]],
  k:[[.41,.51],[.52,.543],[.62,.575],[.56,.62],[.47,.66],[.50,.70],[.63,.746],[.68,.78],[.60,.808],[.49,.824],[.43,.86],[.35,.88],[0,.882]],
};
function knightGeometry(){
  const s=new T.Shape();
  s.moveTo(-.21,.56);s.bezierCurveTo(-.31,.67,-.29,.87,-.25,1.02);
  s.bezierCurveTo(-.23,1.13,-.14,1.20,-.11,1.21);
  s.lineTo(-.115,1.31);s.quadraticCurveTo(-.04,1.304,-.007,1.234);
  s.lineTo(.059,1.214);s.quadraticCurveTo(.152,1.18,.183,1.113);s.lineTo(.24,1.066);
  s.bezierCurveTo(.30,1.025,.301,.982,.267,.957);
  s.quadraticCurveTo(.235,.928,.185,.942);s.lineTo(.096,.983);
  s.quadraticCurveTo(.132,.831,.174,.755);s.quadraticCurveTo(.199,.70,.19,.603);s.lineTo(.14,.56);s.closePath();
  const g=new T.ExtrudeGeometry(s,{depth:.155,bevelEnabled:true,bevelSize:.034,bevelThickness:.045,bevelSegments:3,curveSegments:12,steps:1});
  g.translate(0,0,-.0775);g.rotateY(-Math.PI/2);return g;
}
function models(materials:Wood){
  const result=new Map<string,T.Group>();
  const extraSphere=new T.SphereGeometry(1,18,14);
  const knight=knightGeometry();
  for(const type of 'pnbrqk'){
    const h=height[type]!, r=radius[type]!;
    const profile=new T.LatheGeometry([...profileBase,...crowns[type]!].map(([x,y])=>new T.Vector2(x*r,y*h)),40);
    for(const side of ['w','b']){
      const wood=side==='w'?materials.ivory:materials.dark,group=new T.Group();
      const mesh=(geometry:T.BufferGeometry,x:number,y:number,z:number,material:T.Material=wood)=>{
        const object=new T.Mesh(geometry,material);
        object.position.set(x,y,z);object.castShadow=true;object.receiveShadow=true;group.add(object);return object;
      };
      mesh(profile,0,0,0);
      mesh(cylinder(r*.92,.018),0,.014,0,materials.felt);
      if(type==='n'){
        mesh(knight,0,0,0);
        for(const x of [-.118,.118]){
          const eye=mesh(extraSphere,x,1.135,.121,materials.shadow);
          eye.scale.set(.011,.013,.014);
        }
        for(let i=0;i<5;i++){
          const mane=mesh(extraSphere,0,.805+i*.076,-.217-i*.004);
          mane.scale.set(.101,.046,.048);
        }
      }
      if(type==='q'){
        for(let i=0;i<8;i++){
          const a=i/8*TAU;
          const finial=mesh(extraSphere,Math.sin(a)*r*.60,h*.855,Math.cos(a)*r*.60);
          finial.scale.setScalar(.046);
        }
        mesh(extraSphere,0,h*.884,0).scale.setScalar(.047);
      }
      if(type==='k'){
        mesh(new RoundedBoxGeometry(.078,.176,.075,2,.014),0,h*.938,0);
        mesh(new RoundedBoxGeometry(.227,.065,.065,2,.011),0,h*.949,0);
      }
      if(type==='b'){
        mesh(extraSphere,0,h*.976,0).scale.setScalar(.046);
        const slit=mesh(new T.BoxGeometry(.012,.137,.009),.092,h*.866,.074,materials.shadow);
        slit.rotation.z=.51;slit.rotation.y=-.3;
      }
      if(type==='r'){
        const block=new RoundedBoxGeometry(.115,.118,.100,2,.01);
        for(let i=0;i<6;i++){
          const a=i/6*TAU, merlon=mesh(block,Math.sin(a)*r*.55,h*.884,Math.cos(a)*r*.55);
          merlon.rotation.y=a;
        }
      }
      result.set(side+type,group);
    }
  }
  return result;
}
const floorTexture=()=>canvasTexture(c=>{
  c.fillStyle='#28413a';c.fillRect(0,0,256,256);
  for(let i=0;i<13000;i++){
    const x=(i*73.619)%256,y=(i*113.699)%256;
    c.fillStyle=i%4?'#0c272130':'#b0a98428';c.fillRect(x,y,1,1);
  }
},256);

export class SceneBoard {
  renderer:T.WebGLRenderer;
  scene=new T.Scene();
  camera=new T.PerspectiveCamera(36,1,.1,65);
  private meshes=new Map<string,T.Group>();
  private templates:Map<string,T.Group>;
  private boardMaterial:T.MeshStandardMaterial;
  private observer:ResizeObserver;
  private rotation='w';
  private view:View='cinematic';
  private zoom=1;
  private orbit=0;
  private orbitEnabled=false;
  private target=new T.Vector3(2.85,10.5,12.55);
  private selected='';
  private legal:string[]=[];
  private recent:string[]=[];
  private hover='';
  private marks=new T.Group();
  private laboratory=new T.Group();
  private overlayTrial:RigidTrial|null=null;
  private labGuide:{clock:T.Mesh<T.BoxGeometry,T.MeshStandardMaterial>; com:T.Mesh;hand:T.Mesh;support:T.Mesh;velocity:T.Line}|null=null;
  private pieceRoot=new T.Group();
  private ray=new T.Raycaster();
  private plane=new T.Plane(new T.Vector3(0,1,0),0);
  private raf=0;
  private revision=0;
  private light:T.DirectionalLight;
  private gesture:{x:number;y:number;square:string;orbit:boolean;dragged:boolean}|null=null;
  private animated:{piece:T.Group;path:T.Vector3[];started:number;duration:number}|null=null;
  private signal=new AbortController();
  private texture:Record<Theme,T.CanvasTexture>;
  private quality:Quality='balanced';
  ready=false;
  constructor(private host:HTMLElement,private actions:Options){
    this.renderer=new T.WebGLRenderer({antialias:true,alpha:false,powerPreference:'low-power'});
    this.renderer.outputColorSpace=T.SRGBColorSpace;
    this.renderer.toneMapping=T.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure=1.30;
    this.renderer.shadowMap.enabled=true;
    this.renderer.shadowMap.type=T.PCFShadowMap;
    this.renderer.domElement.setAttribute('aria-hidden','true');
    this.renderer.domElement.className='board-canvas';
    host.append(this.renderer.domElement);
    this.scene.background=new T.Color(0x182720);
    this.scene.add(new T.HemisphereLight(0xebebdf,0x51402c,1.85));
    this.light=new T.DirectionalLight(0xffe3b2,3.8);
    this.light.position.set(-5.4,11.3,-4.2);this.light.castShadow=true;
    this.light.shadow.mapSize.set(1024,1024);
    Object.assign(this.light.shadow.camera,{left:-7,right:7,top:7,bottom:-7,near:1,far:25});
    this.light.shadow.bias=-.00014;
    this.light.shadow.normalBias=.023;
    this.scene.add(this.light);
    const fill=new T.DirectionalLight(0x9bb7ad,.65);fill.position.set(6,5,6);this.scene.add(fill);
    const cloth=new T.Mesh(new T.PlaneGeometry(42,42),new T.MeshStandardMaterial({map:floorTexture(),roughness:.95}));
    cloth.rotation.x=-Math.PI/2;cloth.position.y=-.466;cloth.receiveShadow=true;this.scene.add(cloth);
    const walnut=new T.MeshStandardMaterial({map:canvasTexture(c=>grain(c,0,0,512,512,'#543322',8),512),roughness:.38});
    const edge=new T.Mesh(new RoundedBoxGeometry(9.03,.37,9.03,4,.09),walnut);
    edge.position.y=-.238;edge.receiveShadow=true;edge.castShadow=true;this.scene.add(edge);
    const seam=new T.Mesh(new RoundedBoxGeometry(8.96,.052,8.96,2,.025),mat(0xad7950,.47,.42));
    seam.position.y=-.076;seam.castShadow=true;this.scene.add(seam);
    this.texture={walnut:boardTexture('walnut'),green:boardTexture('green')};
    this.boardMaterial=new T.MeshStandardMaterial({map:this.texture.walnut,roughness:.50,metalness:.02});
    const surface=new T.Mesh(new T.PlaneGeometry(8.904,8.904),this.boardMaterial);
    surface.rotation.x=-Math.PI/2;surface.receiveShadow=true;this.scene.add(surface);
    this.templates=models(pieceTextures());
    this.scene.add(this.pieceRoot,this.marks,this.laboratory);
    this.camera.position.copy(this.target);this.camera.lookAt(0,0,0);
    this.listeners();
    this.observer=new ResizeObserver(()=>this.resize());this.observer.observe(host);
    this.ready=true;
    this.resize();
  }
  private listeners(){
    const canvas=this.renderer.domElement,signal=this.signal.signal;
    const point=(e:PointerEvent)=>this.pointer(e.clientX,e.clientY);
    canvas.addEventListener('pointerdown',e=>{
      if(e.button!==0&&e.button!==2)return;
      const p=point(e), square=p?asSquare(p):'';
      this.gesture={x:e.clientX,y:e.clientY,square,orbit:e.button===2||e.altKey||this.orbitEnabled,dragged:false};
      canvas.setPointerCapture(e.pointerId);
    },{signal});
    canvas.addEventListener('pointermove',e=>{
      const g=this.gesture;
      const p=point(e), square=p?asSquare(p):'';
      canvas.title=square?'Square '+square:'';
      if(g&&Math.hypot(e.clientX-g.x,e.clientY-g.y)>5){
        if(g.orbit){
          this.orbit+=(e.clientX-g.x)*.006;g.x=e.clientX;g.y=e.clientY;this.reframe();
        }else if(!g.dragged&&g.square){g.dragged=this.actions.lift(g.square);}
      }
      if(g?.dragged&&p){
        this.meshes.get(g.square)?.position.set(p.x,.21,p.z);this.draw();
      }else if(square!==this.hover){this.hover=square;this.highlights();}
    },{signal});
    canvas.addEventListener('pointerup',e=>{
      const g=this.gesture, p=point(e);this.gesture=null;
      if(!g||g.orbit)return;
      const square=p?asSquare(p):'';
      if(g.dragged){
        this.meshes.get(g.square)?.position.copy(grid(g.square));
        this.actions.drag(g.square,square);
      }else if(square)this.actions.pick(square);
      this.draw();
    },{signal});
    canvas.addEventListener('pointercancel',()=>{
      if(this.gesture?.dragged){
        const from=this.gesture.square;
        this.meshes.get(from)?.position.copy(grid(from));this.actions.drag(from,'');
      }
      this.gesture=null;this.draw();
    },{signal});
    canvas.addEventListener('contextmenu',e=>e.preventDefault(),{signal});
    canvas.addEventListener('wheel',e=>{
      if(!e.altKey)return;
      e.preventDefault();this.scale(Math.sign(-e.deltaY)*.10);
    },{signal,passive:false});
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)this.draw();},{signal});
  }
  private pointer(x:number,y:number){
    const bounds=this.renderer.domElement.getBoundingClientRect();
    this.ray.setFromCamera(new T.Vector2((x-bounds.left)/bounds.width*2-1,1-(y-bounds.top)/bounds.height*2),this.camera);
    const intersections=this.ray.intersectObjects(this.pieceRoot.children,true);
    if(intersections.length&&!this.gesture?.dragged){
      let object:T.Object3D|null=intersections[0]!.object;
      while(object&&object.parent!==this.pieceRoot)object=object.parent;
      if(object?.userData.square)return grid(object.userData.square as string);
    }
    return this.ray.ray.intersectPlane(this.plane,new T.Vector3());
  }
  pieces(pieces:BoardPiece[]){
    this.animated=null;
    this.setPoses(pieces.map(p=>({key:p.square,piece:p.type,color:p.color,position:grid(p.square).toArray() as Point,
      rotation:p.color==='b'&&p.type==='n'?[0,1,0,0]:[0,0,0,1]})),1);
  }
  private setPoses(poses:Pose[],scale:number){
    const keys=new Set(poses.map(p=>p.key));
    for(const [key,model] of this.meshes)if(!keys.has(key)){model.removeFromParent();this.meshes.delete(key);}
    for(const pose of poses){
      const shape=pose.color+pose.piece;
      let model=this.meshes.get(pose.key);
      if(!model || model.userData.shape!==shape){
        model?.removeFromParent();
        model=this.templates.get(shape)!.clone(true);
        model.userData={square:pose.key,shape};
        this.meshes.set(pose.key,model);this.pieceRoot.add(model);
      }
      model.position.set(...pose.position).multiplyScalar(scale);
      model.quaternion.set(...pose.rotation);
      model.scale.setScalar(pose.scale??1);
    }
    this.draw();
  }
  animateMove(from:string,to:string,physical:boolean){
    const piece=this.meshes.get(to);
    if(!piece||smooth.matches)return;
    const start=grid(from),end=grid(to);
    this.animated={piece,path:[start,end],started:performance.now(),duration:physical?350:150};
    this.draw();
  }
  private clearLabGuide(){
    this.laboratory.traverse(o=>{
      if(o instanceof T.Line||o instanceof T.Mesh){
        o.geometry.dispose();
        (o.material as T.Material).dispose();
      }
    });
    this.laboratory.clear();
    this.overlayTrial=null;
    this.labGuide=null;
  }
  lab(trial:RigidTrial|null,overlays:boolean){
    if(!trial){if(this.labGuide)this.clearLabGuide();this.draw();return;}
    const size=1/trial.motor.square;
    this.setPoses(trial.poses(),size);
    this.laboratory.visible=overlays;
    if(!overlays)return;
    const convert=(p:Point)=>new T.Vector3(...p).multiplyScalar(size);
    if(this.overlayTrial!==trial){
      this.clearLabGuide();
      const route=new T.Line(new T.BufferGeometry().setFromPoints(trial.route.map(convert)),new T.LineBasicMaterial({color:0xd9b979}));
      const clock=new T.Mesh(new T.BoxGeometry(.37,.08,.28),new T.MeshStandardMaterial({color:0x9a7848}));
      const com=new T.Mesh(new T.SphereGeometry(.088,12,10),new T.MeshBasicMaterial({color:0xffd681}));
      const hand=new T.Mesh(new T.SphereGeometry(.066,12,10),new T.MeshBasicMaterial({color:0xe8c69a}));
      const support=new T.Mesh(new T.RingGeometry(.94,1,18),new T.MeshBasicMaterial({color:0xf7dda4,side:T.DoubleSide}));
      support.rotation.x=-Math.PI/2;
      const velocity=new T.Line(new T.BufferGeometry().setFromPoints([new T.Vector3(),new T.Vector3()]),new T.LineBasicMaterial({color:0x9adaaf}));
      velocity.frustumCulled=false;
      this.laboratory.add(route,clock,com,hand,support,velocity);
      this.overlayTrial=trial;
      this.labGuide={clock,com,hand,support,velocity};
    }
    const marks=trial.markers(), guide=this.labGuide!;
    guide.clock.position.copy(convert(marks.clock));
    guide.clock.position.y-=marks.pressed?.07:.025;
    guide.clock.material.color.setHex(marks.pressed?0xffd681:0x9a7848);
    guide.com.position.copy(convert(marks.com));
    guide.hand.position.copy(convert(marks.hand));
    guide.support.scale.setScalar(marks.radius*size);
    guide.support.position.set(marks.pos[0]*size,.014,marks.pos[2]*size);
    const v=convert(marks.velocity);
    guide.velocity.visible=v.length()>.12;
    if(guide.velocity.visible){
      const o=guide.com.position,vEnd=o.clone().addScaledVector(v,.095);
      const positions=guide.velocity.geometry.getAttribute('position');
      positions.setXYZ(0,o.x,o.y,o.z);positions.setXYZ(1,vEnd.x,vEnd.y,vEnd.z);positions.needsUpdate=true;
    }
  }
  updateMarks(selected:string,legal:string[],recent:string[]){
    this.selected=selected;this.legal=legal;this.recent=recent;this.highlights();
  }
  private highlights(){
    for(const child of [...this.marks.children]){
      const mesh=child as T.Mesh;mesh.geometry.dispose();(mesh.material as T.Material).dispose();this.marks.remove(child);
    }
    const add=(square:string,color:number,opacity:number,point=false)=>{
      if(!square)return;
      const mesh=new T.Mesh(point?new T.CircleGeometry(.115,24):new T.PlaneGeometry(.96,.96),
        new T.MeshBasicMaterial({color,transparent:true,opacity,depthWrite:false}));
      mesh.rotation.x=-Math.PI/2;mesh.position.copy(grid(square));mesh.position.y=.008;
      this.marks.add(mesh);
    };
    this.recent.forEach(square=>add(square,0xe3b66b,.27));
    add(this.hover,0xffe0b0,.12);add(this.selected,0xf5c165,.52);
    this.legal.forEach(square=>add(square,0x253d28,.66,true));
    this.draw();
  }
  settings(view:View,theme:Theme,quality:Quality,side:'w'|'b'){
    this.view=view;this.rotation=side;this.boardMaterial.map=this.texture[theme];this.boardMaterial.needsUpdate=true;
    if(quality!==this.quality){
      this.quality=quality;this.renderer.shadowMap.enabled=quality!=='low';
      const size=quality==='high'?1536:1024;
      this.light.shadow.map?.dispose();this.light.shadow.map=null;this.light.shadow.mapSize.set(size,size);
      this.resize();
    }
    this.reframe();
  }
  allowOrbit(enabled:boolean){this.orbitEnabled=enabled;}
  scale(delta:number){this.zoom=T.MathUtils.clamp(this.zoom+delta,.78,1.55);this.reframe();}
  reset(){this.zoom=1;this.orbit=0;this.reframe();}
  private reframe(){
    const angle=(this.rotation==='b'?Math.PI:0)+this.orbit+(this.view==='cinematic'?.17:0)+(this.view==='opponent'?Math.PI:0);
    const y=this.view==='overhead'?15.7:this.view==='cinematic'?10.8:10.1;
    const z=this.view==='overhead'?.025:this.view==='cinematic'?11.9:12.9;
    const fit=Math.max(1,1.04/this.camera.aspect);
    this.target.set(Math.sin(angle)*z,y,Math.cos(angle)*z).multiplyScalar(fit/this.zoom);
    if(smooth.matches)this.camera.position.copy(this.target);
    this.draw();
  }
  private resize(){
    const w=this.host.clientWidth,h=this.host.clientHeight;
    if(!w||!h)return;
    const quality=this.quality==='high'?1.65:this.quality==='low'?1:1.25;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio,quality,Math.sqrt(1050000/(w*h))));
    this.renderer.setSize(w,h,false);
    this.camera.aspect=w/h;this.camera.updateProjectionMatrix();this.reframe();
  }
  private draw(){
    this.revision++;
    if(this.raf||document.hidden)return;
    this.raf=requestAnimationFrame(this.frame);
  }
  private frame=(time:number)=>{
    this.raf=0;
    if(document.hidden)return;
    const moving=this.camera.position.distanceTo(this.target)>.035;
    this.camera.position.lerp(this.target,moving?.22:1);this.camera.lookAt(0,.15,0);
    if(this.animated){
      const {piece,path,started,duration}=this.animated, fraction=Math.min(1,Math.max(0,(time-started)/duration));
      piece.position.lerpVectors(path[0]!,path[1]!,fraction);
      piece.position.y=Math.sin(Math.PI*fraction)*.47;
      if(fraction===1)this.animated=null;
    }
    if(this.host.clientWidth)this.renderer.render(this.scene,this.camera);
    if(moving||this.animated)this.draw();
  };
  dispose(){
    this.signal.abort();this.observer.disconnect();cancelAnimationFrame(this.raf);
    this.clearLabGuide();this.renderer.dispose();
  }
}
