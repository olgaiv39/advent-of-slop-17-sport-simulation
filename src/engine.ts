export interface Evaluation { depth:number; score:string; pv:string; nodes:number }
export interface Search { move:string; lines:Evaluation[] }
export class Stockfish {
  private worker:Worker|null=null;
  private boot:Promise<void>|null=null;
  private rejectBoot:((error:Error)=>void)|null=null;
  private pending:{resolve:(move:Search)=>void;reject:(error:Error)=>void; timer:number; lines:Map<number,Evaluation>}|null=null;
  name='Stockfish 17.1';
  async init() {
    if(this.boot) return this.boot;
    const worker=this.worker=new Worker(new URL('./engine/stockfish.js',document.baseURI));
    this.boot=new Promise<void>((resolve,reject)=>{
      this.rejectBoot=reject;
      const timer=window.setTimeout(()=>{if(this.worker===worker)this.cancel('Stockfish initialization timed out');},14000);
      worker.onerror=event=>{event.preventDefault();clearTimeout(timer);if(this.worker===worker)this.cancel(event.message||'Stockfish failed to load');};
      worker.onmessage=event=>{
        const msg=String(event.data);
        if(msg.startsWith('id name ')) this.name=msg.slice(8);
        else if(msg==='uciok'){
          worker.postMessage('setoption name Hash value 16');
          worker.postMessage('isready');
        } else if(msg==='readyok'){clearTimeout(timer);this.rejectBoot=null;resolve();}
        else this.receive(msg);
      };
      worker.postMessage('uci');
    });
    return this.boot;
  }
  private receive(msg:string) {
    if(!this.pending) return;
    const record=msg.match(/^info depth (\d+).*?multipv (\d+) score (cp|mate) (-?\d+).*? nodes (\d+).*? pv (.+)/);
    if(record){
      const [,depth,line,unit,score,nodes,pv]=record;
      this.pending.lines.set(Number(line),{depth:Number(depth),score:unit==='mate'?'M'+score:(Number(score)/100).toFixed(2),nodes:Number(nodes),pv:pv!});
    }
    const best=msg.match(/^bestmove (\S+)/);
    if(best){
      const {resolve,timer,lines}=this.pending;
      clearTimeout(timer);
      this.pending=null;
      resolve({move:best[1]!,lines:[...lines.entries()].sort((a,b)=>a[0]-b[0]).map(x=>x[1])});
    }
  }
  async search(fen:string,nodes:number,skill=20,multi=1):Promise<Search> {
    await this.init();
    if(!this.worker || this.pending) throw new Error('An engine search is already running');
    const worker=this.worker;
    worker.postMessage('setoption name Skill Level value '+Math.max(0,Math.min(20,skill)));
    worker.postMessage('setoption name MultiPV value '+multi);
    worker.postMessage('position fen '+fen);
    return new Promise((resolve,reject)=>{
      this.pending={resolve,reject,lines:new Map(),timer:window.setTimeout(()=>this.cancel('Stockfish search timed out'),20000)};
      worker.postMessage('go nodes '+Math.max(100,Math.trunc(nodes)));
    });
  }
  cancel(reason='Search cancelled') {
    this.worker?.terminate();
    this.worker=null;
    this.boot=null;
    this.rejectBoot?.(new Error(reason));
    this.rejectBoot=null;
    if(this.pending){
      clearTimeout(this.pending.timer);
      this.pending.reject(new Error(reason));
      this.pending=null;
    }
  }
}
