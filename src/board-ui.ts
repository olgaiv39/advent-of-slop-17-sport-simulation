import type { Chess } from 'chess.js';
import type { BoardPiece, Quality, SceneBoard, Theme, View } from './render';
import type { RigidTrial } from './rigid';
import { escape } from './charts';

const glyphs:Record<string,string>={
  p:'<circle cx="30" cy="12" r="7"/><path d="M25 19h10c0 12 4 15 9 23v5H16v-5c6-7 9-12 9-23Z"/>',
  r:'<path d="M14 8h9v7h4V8h7v7h4V8h8v14l-6 7 4 13v5H16v-5l4-13-6-7Z"/>',
  n:'<path d="M17 42c0-7 3-13 9-18l2-4-10 5-6-6 11-9 5-8 5 5c13 3 14 14 12 33l2 7H14Z"/><circle class="eye" cx="30" cy="13" r="1.5"/>',
  b:'<path d="M29 5c10 6 13 13 8 21l-2 2c1 6 5 11 8 15v4H17v-4c3-4 7-9 8-15-6-5-7-10 4-23Z"/><path class="detail" d="m33 9-6 11"/>',
  q:'<path d="m15 17 10 5 5-12 5 12 10-5-6 17 5 9v4H16v-4l5-9Z"/><circle cx="14" cy="13" r="3"/><circle cx="30" cy="7" r="3"/><circle cx="46" cy="13" r="3"/>',
  k:'<path d="M26 4h8v6h6v6h-6v8c7 0 11 4 7 10l-2 3 6 6v4H15v-4l6-6-2-3c-4-6 0-10 7-10v-8h-6v-6h6Z"/>',
};
const names:Record<string,string>={p:'pawn',n:'knight',b:'bishop',r:'rook',q:'queen',k:'king'};
type Actions={pick:(square:string)=>void;drag:(from:string,to:string)=>void;lift:(from:string)=>boolean};
export const tableMarkup=`<section class="table-panel" aria-label="Chess table">
  <div class="table-label"><span><i></i> Tournament table</span><span class="render-mode">Preparing perspective</span></div>
  <div class="board-stage"><div class="board-grid" role="group" aria-label="Accessible chess squares"></div></div>
  <div class="board-tools"><label>View <select data-camera aria-label="Camera view"><option value="cinematic">Cinematic</option><option value="player">Player</option><option value="opponent">Opponent</option><option value="overhead">Overhead</option></select></label>
  <button type="button" data-orbit aria-pressed="false">Orbit</button><button type="button" data-flip>Flip</button><button type="button" data-zoom="-1" aria-label="Zoom out">−</button><button type="button" data-zoom="1" aria-label="Zoom in">+</button>
  <button type="button" data-camera-reset>Reset view</button><button type="button" data-flat aria-pressed="false">2D board</button></div>
  </section>`;
export class BoardUI {
  private stage:HTMLElement;
  private squareGrid:HTMLElement;
  private label:HTMLElement;
  private scene:SceneBoard|null=null;
  private board:BoardPiece[]=[];
  private selected='';
  private legal:string[]=[];
  private recent:string[]=[];
  private view:View='cinematic';
  private quality:Quality='balanced';
  private theme:Theme='walnut';
  private orientation:'w'|'b'='w';
  private flat=false;
  private orbit=false;
  private disposed=false;
  private trial:RigidTrial|null=null;
  private overlays=true;
  private lastCount='';
  private initPromise:Promise<void>;
  constructor(private root:HTMLElement,private actions:Actions){
    this.stage=root.querySelector('.board-stage')!;
    this.squareGrid=root.querySelector('.board-grid')!;
    this.label=root.querySelector('.render-mode')!;
    this.stage.addEventListener('keydown',e=>this.keyboard(e));
    this.stage.addEventListener('click',event=>{
      const square=(event.target as HTMLElement).closest<HTMLButtonElement>('[data-square]')?.dataset.square;
      if(square)this.actions.pick(square);
    });
    let pressed='';
    this.squareGrid.addEventListener('pointerdown',event=>{
      pressed=(event.target as HTMLElement).closest<HTMLButtonElement>('[data-square]')?.dataset.square??'';
    });
    this.squareGrid.addEventListener('pointerup',event=>{
      const end=(event.target as HTMLElement).closest<HTMLButtonElement>('[data-square]')?.dataset.square;
      if(pressed&&end&&end!==pressed&&this.actions.lift(pressed)) {
        this.actions.drag(pressed,end);
        // The click normally falls on the common ancestor for different origin and destination.
        event.preventDefault();
      }
      pressed='';
    });
    root.querySelector('[data-camera]')!.addEventListener('change',e=>{this.view=(e.target as HTMLSelectElement).value as View;this.configure();});
    root.querySelector('[data-orbit]')!.addEventListener('click',()=>{this.orbit=!this.orbit;this.configure();});
    root.querySelector('[data-flip]')!.addEventListener('click',()=>this.orient(this.orientation==='w'?'b':'w'));
    root.querySelectorAll<HTMLButtonElement>('[data-zoom]').forEach(btn=>btn.addEventListener('click',()=>this.scene?.scale(Number(btn.dataset.zoom)*.13)));
    root.querySelector('[data-camera-reset]')!.addEventListener('click',()=>this.scene?.reset());
    root.querySelector('[data-flat]')!.addEventListener('click',()=>{
      this.flat=!this.flat;
      this.configure();
    });
    this.initPromise=this.create();
  }
  private async create(){
    if(new URLSearchParams(location.search).has('flat')){this.flat=true;this.configure();return;}
    try{
      const probe=document.createElement('canvas').getContext('webgl2');
      if(!probe){this.flat=true;this.configure();return;}
      probe.getExtension('WEBGL_lose_context')?.loseContext();
      const {SceneBoard}=await import('./render');
      if(this.disposed)return;
      this.scene=new SceneBoard(this.stage,this.actions);
      this.stage.querySelector('canvas')?.addEventListener('webglcontextlost',event=>{
        event.preventDefault();this.flat=true;this.configure();
      });
      this.configure();this.update3D();
    }catch{this.flat=true;this.configure();}
  }
  ready(){return this.initPromise;}
  private configure(){
    this.stage.classList.toggle('has-webgl',Boolean(this.scene&&!this.flat));
    this.stage.dataset.theme=this.theme;
    this.label.textContent=this.scene&&!this.flat?'3D perspective':'Analytical board · 2D';
    const toggle=this.root.querySelector<HTMLButtonElement>('[data-flat]')!;
    toggle.setAttribute('aria-pressed',String(this.flat));
    toggle.textContent=this.flat?'3D board':'2D board';
    toggle.disabled=this.flat&&!this.scene;
    const orbit=this.root.querySelector<HTMLButtonElement>('[data-orbit]')!;
    orbit.disabled=!this.scene||this.flat;
    orbit.setAttribute('aria-pressed',String(this.orbit&&!orbit.disabled));
    this.scene?.allowOrbit(this.orbit&&!orbit.disabled);
    this.scene?.settings(this.view,this.theme,this.quality,this.orientation);
    this.drawGrid();
  }
  orient(side:'w'|'b'){this.orientation=side;this.configure();}
  appearance(theme:Theme,quality:Quality){this.theme=theme;this.quality=quality;this.configure();}
  setChess(chess:Chess,selected='',legal:string[]=[],recent:string[]=[]){
    this.trial=null;this.selected=selected;this.legal=legal;this.recent=recent;
    this.board=chess.board().flat().filter(p=>p!==null).map(p=>({square:p.square,type:p.type,color:p.color}));
    this.drawGrid();this.update3D();
  }
  animate(from:string,to:string,physical:boolean){this.scene?.animateMove(from,to,physical);}
  lab(trial:RigidTrial|null,overlays:boolean){
    this.trial=trial;this.overlays=overlays;
    this.scene?.lab(trial,overlays);
  }
  private update3D(){
    if(this.trial){this.scene?.lab(this.trial,this.overlays);return;}
    this.scene?.lab(null,false);
    this.scene?.pieces(this.board);
    this.scene?.updateMarks(this.selected,this.legal,this.recent);
  }
  private drawGrid(){
    const active=(document.activeElement as HTMLElement)?.dataset.square;
    const signature=JSON.stringify([this.board,this.orientation,this.selected,this.legal,this.recent]);
    if(signature===this.lastCount)return;
    this.lastCount=signature;
    const ranks=this.orientation==='w'?'87654321':'12345678', files=this.orientation==='w'?'abcdefgh':'hgfedcba';
    this.squareGrid.innerHTML=[...ranks].map((rank,y)=>[...files].map((file,x)=>{
      const square=file+rank,piece=this.board.find(p=>p.square===square);
      const classes=[(x+y)%2?'dark':'light',this.selected===square?'selected':'',this.legal.includes(square)?'legal':'',this.recent.includes(square)?'recent':''];
      return `<button data-square="${square}" type="button" class="${classes.join(' ')}" aria-label="${square}${piece?', '+(piece.color==='w'?'white ':'black ')+names[piece.type]:', empty'}" tabindex="${square===(active??files[0]!+ranks[0]!)?'0':'-1'}">
      ${x===0?`<small class="rank">${rank}</small>`:''}${y===7?`<small class="file">${file}</small>`:''}
      ${piece?`<svg viewBox="0 0 60 51" class="${piece.color}" aria-hidden="true">${glyphs[piece.type]}</svg>`:''}</button>`;
    }).join('')).join('');
    if(active)this.squareGrid.querySelector<HTMLButtonElement>(`[data-square="${escape(active)}"]`)?.focus({preventScroll:true});
  }
  private keyboard(event:KeyboardEvent){
    const button=(event.target as HTMLElement).closest<HTMLButtonElement>('[data-square]');
    if(!button)return;
    const direction:Record<string,number>={ArrowRight:1,ArrowLeft:-1,ArrowUp:-8,ArrowDown:8};
    if(!(event.key in direction))return;
    event.preventDefault();
    const nodes=[...this.squareGrid.querySelectorAll<HTMLButtonElement>('button')];
    const i=nodes.indexOf(button), next=nodes[Math.max(0,Math.min(63,i+direction[event.key]!))]!;
    button.tabIndex=-1;next.tabIndex=0;next.focus({preventScroll:true});
  }
  dispose(){this.disposed=true;this.scene?.dispose();}
}
