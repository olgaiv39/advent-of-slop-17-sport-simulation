import { Chess, type Square, type Move } from 'chess.js';
import type { RigidTrial } from './rigid';
import { tableMarkup, BoardUI } from './board-ui';
import { Tournament, MonotonicClock, startFen, formatClock, type Promotion, type Turn } from './game';
import { challenges } from './challenges';
import { Stockfish, type Evaluation } from './engine';
import { motorDefault, actionOf, movement, type Hand } from './motor';
import { profiles, type Profile } from './statistics';
import { escape, saveFile, lineChart, csv } from './charts';
import { audioSettings, effects, music, sound } from './sound';
import type { Quality, Theme } from './render';

const controls=['1+0','1+1','2+1','3+0','3+2','5+0','5+3','10+0','10+5','15+10','Custom'];
const savedKey='grandmasters-table-save-v1';
const bestKey='grandmasters-table-best-v1';
const timeline=new MonotonicClock();
const now=()=>timeline.sample(performance.now());
type Opponent='local'|'cpu'|'demo';
const defaults={opponent:'local' as Opponent,color:'w' as 'w'|'b'|'random',control:'3+2',base:180,increment:2,
  skill:13,manual:false,physical:false,hand:'right' as Hand,side:'right' as Hand,theme:'walnut' as Theme,quality:'balanced' as Quality,demoSpeed:2};
let preferences={...defaults};
try{
  const s=JSON.parse(localStorage.getItem(savedKey)??'{}').preferences??{};
  for(const k of Object.keys(defaults) as (keyof typeof defaults)[]){
    const value=s[k], expected=defaults[k];
    if(typeof value===typeof expected)Object.assign(preferences,{[k]:value});
  }
  if(!['local','cpu','demo'].includes(preferences.opponent))preferences.opponent=defaults.opponent;
  if(!['w','b','random'].includes(preferences.color))preferences.color=defaults.color;
  if(!controls.includes(preferences.control))preferences.control=defaults.control;
  if(!['walnut','green'].includes(preferences.theme))preferences.theme=defaults.theme;
  if(!['low','balanced','high'].includes(preferences.quality))preferences.quality=defaults.quality;
  if(!['left','right'].includes(preferences.hand))preferences.hand=defaults.hand;
  if(!['left','right'].includes(preferences.side))preferences.side=defaults.side;
  preferences.base=Math.max(1,Math.min(7200,Number(preferences.base)||defaults.base));
  preferences.increment=Math.max(0,Math.min(60,Number(preferences.increment)||0));
  preferences.skill=Math.max(0,Math.min(20,Number(preferences.skill)||0));
}catch{ preferences={...defaults}; }
const readBest=():Record<string,number>=>{
  try{const a=JSON.parse(localStorage.getItem(bestKey)??'{}');return a&&typeof a==='object'?a:{};}catch{return {};}
};
let nextDemo:{a:Profile;b:Profile;speed:number;base:number;increment:number}|null=null;
export function seedDemo(a:Profile,b:Profile,speed:number,base:number,increment:number){
  nextDemo={a:{...a},b:{...b},speed,base,increment};
}
const pieceNames:Record<Promotion,string>={q:'Queen',r:'Rook',b:'Bishop',n:'Knight'};
const tabs=(value:string,options:readonly string[])=>options.map(t=>`<option value="${escape(t)}"${value===t?' selected':''}>${escape(t)}</option>`).join('');
const colorName=(side:string)=>side==='w'?'White':'Black';
const downloadText=(data:string,name:string,type='text/plain')=>saveFile(new Blob([data],{type}),name);
const num=(n:number)=>Math.round(n*100)/100;
function parsedControl(s:string){
  const [min,add]=s.split('+').map(Number);
  return [min!*60,add!] as const;
}

export function mountPlay(root:HTMLElement,challengeMode:boolean){
  let active=true, settings={...preferences};
  const demo=challengeMode?null:nextDemo;
  if(!challengeMode)nextDemo=null;
  if(demo){settings.opponent='demo';settings.demoSpeed=demo.speed;settings.base=demo.base;settings.increment=demo.increment;settings.control='Custom';}
  let virtualTime=0;
  const matchTime=()=>settings.opponent==='demo'?virtualTime:now();
  let entry=0,duration=10,player:'w'|'b'=settings.color==='b'?'b':'w';
  const base=(fen=startFen)=>{
    const g=new Tournament((challengeMode?duration:settings.base)*1000,(challengeMode?0:settings.increment)*1000,fen,
      {...motorDefault,hand:settings.hand,clock:settings.side});
    g.manual=settings.manual;
    return g;
  };
  if(challengeMode)settings.opponent='cpu';
  let game=base(challengeMode?challenges[entry]!.fen:undefined);
  if(!challengeMode&&!demo){
    try{
      const data=JSON.parse(localStorage.getItem(savedKey)??'null');
      if(data?.pgn&&data.initial&&Array.isArray(data.turns)){
        const position=new Chess();position.loadPgn(data.pgn);
        const initial=position.history({verbose:true})[0]?.before??position.fen();
        if(initial===data.initial && data.turns.length===position.history().length){
          game=base(initial);
          game.chess=position;
          game.turns=data.turns.every((t:Turn)=>typeof t.san==='string'&&typeof t.fen==='string'&&t.estimate&&Number.isFinite(t.placedAt))?data.turns:[];
          game.clock.w=Math.max(0,Number(data.white)||0);game.clock.b=Math.max(0,Number(data.black)||0);
          game.active=data.awaiting&&game.turns.at(-1)?game.turns.at(-1)!.side:position.turn();
          game.phase=data.awaiting?'clock':'ready';
          if(data.result?.reason&&[null,'w','b'].includes(data.result.winner))
            game.finish(data.result.winner,String(data.result.reason),matchTime());
        }
      }
    }catch{ /* Ignore corrupted or incompatible sessions. */ }
  }
  if(challengeMode)player=game.chess.turn();
  let selected='',replay=-1,job=0,searching=false,thinkingTimer:number|undefined,enginePressCost=0,promotion:{from:string;to:string}|null=null;
  let analysis:Evaluation[]=[];
  let physicalTrial:RigidTrial|null=null, physicsFrame=0, motionToken=0;
  let message='Select a piece to begin, or start the clocks.';
  let bestRecorded=false;
  const engine=new Stockfish();
  root.innerHTML=`
    ${challengeMode?`<div class="challenge-strip"><div><p class="eyebrow">01 / THE ENDGAME DESK</p><h2>Last 10 Seconds</h2></div>
      <label>Position <select id="challenge-position">${challenges.map((c,i)=>`<option value="${i}">${i+1}. ${c.name}</option>`).join('')}</select></label>
      <label>Clock <select id="challenge-duration"><option>5</option><option selected>10</option><option>15</option><option>30</option><option>Custom</option></select></label>
      <label id="challenge-custom" hidden>Seconds <input id="custom-duration" type="number" min="1" max="300" value="10"></label><button type="button" class="brass" data-retry>Start / retry</button></div><p class="challenge-objective" id="objective"></p>`:''}
    <div class="play-layout">
      ${tableMarkup}
      <aside class="play-console" aria-label="Match console">
        <section class="clock-unit" aria-label="Tournament clock">
          <div class="section-label"><span>Tournament clock</span><span class="clock-control"></span></div>
          <div class="chess-clock">
            <div class="clock-tops"><button data-clock="w" aria-label="Press White clock"></button><button data-clock="b" aria-label="Press Black clock"></button></div>
            <div class="clock-face"><div data-clock-face="w"><span>WHITE</span><strong id="white-time"></strong></div><div data-clock-face="b"><span>BLACK</span><strong id="black-time"></strong></div></div>
            <div class="clock-serial"><span><i></i> FISCHER</span><button type="button" data-start>Start clocks</button></div>
          </div>
          <p class="match-status" id="match-status" role="status"></p>
        </section>
        <section class="match-record">
          <div class="section-label"><span>Scoresheet</span><span id="ply-count">0 plies</span></div>
          <ol class="move-list" aria-label="Move history"></ol>
          <div class="record-actions"><button data-replay="-2" aria-label="First position">«</button><button data-replay="-1" aria-label="Previous position">‹</button><button data-replay="1" aria-label="Next position">›</button><button data-replay="2" aria-label="Live position">»</button><button data-analyze>Analyse</button>${challengeMode?'<button data-review>Review attempt</button>':''}</div>
          <div id="analysis" class="analysis" hidden></div>
        </section>
        <details class="side-section settings-panel"><summary>Match settings</summary>
          <form id="match-config">
            <div class="field-grid">
            ${challengeMode?'':`<label>Opponent <select name="opponent"><option value="local">Two players</option><option value="cpu"${settings.opponent==='cpu'?' selected':''}>Stockfish</option><option value="demo"${settings.opponent==='demo'?' selected':''}>Engine demonstration</option></select></label>
            <label>Play as <select name="color"><option value="w">White</option><option value="b"${settings.color==='b'?' selected':''}>Black</option><option value="random"${settings.color==='random'?' selected':''}>Random</option></select></label>
            <label>Time control <select name="control">${tabs(settings.control,controls)}</select></label>
            <label>Engine skill <input name="skill" type="number" value="${settings.skill}" min="0" max="20"></label>
            <label>Custom seconds <input name="base" type="number" value="${settings.base}" min="1" max="7200"></label>
            <label>Increment (s) <input name="increment" type="number" value="${settings.increment}" min="0" max="60" step=".1"></label>
            <label>Demo speed <select name="demoSpeed">${tabs(String(settings.demoSpeed),['1','2','4','8'])}</select></label>`}
            <label>Dominant hand <select name="hand">${tabs(settings.hand,['left','right'])}</select></label>
            <label>Clock side <select name="side">${tabs(settings.side,['left','right'])}</select></label>
            <label>Finish turn <select name="manual"><option value="auto">Automatic</option><option value="manual"${settings.manual?' selected':''}>Manual clock</option></select></label>
            <label>Interaction <select name="physical"><option value="digital">Digital</option><option value="physical"${settings.physical?' selected':''}>Physical</option></select></label>
            <label>Set <select name="theme"><option value="walnut">Walnut &amp; maple</option><option value="green"${settings.theme==='green'?' selected':''}>Green &amp; ivory</option></select></label>
            <label>Quality <select name="quality">${tabs(settings.quality,['low','balanced','high'])}</select></label>
            </div><button class="brass" type="submit">${challengeMode?'Apply and retry':'Apply and reset match'}</button>
          </form>
          <div class="audio-switches"><label><input type="checkbox" data-audio="effects"${effects?' checked':''}> Sound effects</label><label><input type="checkbox" data-audio="music"${music?' checked':''}> Room music</label></div>
        </details>
        <details class="side-section"><summary>Position &amp; notation</summary>
          <label for="notation">FEN or PGN</label><textarea id="notation" rows="3" spellcheck="false"></textarea>
          <div class="command-row"><button data-import="fen">Load FEN</button><button data-import="pgn">Load PGN</button><button data-export="fen">Export FEN</button><button data-export="pgn">Export PGN</button></div>
          <form id="keyboard-move"><label for="move-text">Enter SAN or coordinate move</label><div class="command-row"><input id="move-text" autocomplete="off" placeholder="Nf3 or g1f3"><button>Play move</button></div></form>
        </details>
        <div class="command-row match-actions"><button data-pause>Pause</button><button data-claim>Claim draw</button><button data-resign>Resign</button><button data-reset>Reset</button><button data-rematch hidden>Rematch</button></div>
      </aside>
    </div>
    <section class="timing-panel">
      <div class="section-label"><span>Move telemetry</span><button data-time-csv>CSV</button></div>
      <div id="telemetry">Browser timings and physical-model estimates appear after a move.</div>
    </section>
    <dialog id="promotion-dialog" aria-label="Choose promotion piece"><h3>Promote pawn</h3><div class="command-row">${Object.entries(pieceNames).map(([v,n])=>`<button data-promote="${v}">${n}</button>`).join('')}</div></dialog>`;
  const status=root.querySelector<HTMLElement>('#match-status')!;
  const board=new BoardUI(root.querySelector('.table-panel')!,{pick,drag,lift});
  const record=root.querySelector<HTMLOListElement>('.move-list')!;
  const promo=root.querySelector<HTMLDialogElement>('#promotion-dialog')!;
  const field=root.querySelector<HTMLTextAreaElement>('#notation')!;
  const setStatus=(text:string)=>{message=text;status.textContent=text;};
  const canPlay=()=>active&&!game.result&&game.phase!=='clock'&&replay<0&&
    settings.opponent!=='demo'&&(settings.opponent!=='cpu'||game.chess.turn()===player)&&!searching;
  const displayPos=()=>replay<0?game.chess:new Chess(replay===0?game.initial:game.chess.history({verbose:true})[replay-1]!.after);
  const recent=()=>{const moves=game.chess.history({verbose:true});const m=moves[(replay<0?moves.length:replay)-1];return m?[m.from,m.to]:[];};
  function stopMotion(){
    motionToken++;
    cancelAnimationFrame(physicsFrame);
    physicalTrial?.free();
    physicalTrial=null;
  }
  async function physicalPlacement(move:Move){
    if(matchMedia('(prefers-reduced-motion: reduce)').matches)return;
    const token=++motionToken;
    try{
      const {RigidTrial,readyPhysics,physicsDefault}=await import('./rigid');
      await readyPhysics();
      if(!active||token!==motionToken||game.chess.fen()!==move.after)return;
      const motor={...game.motor,speed:1.75};
      const trial=physicalTrial=new RigidTrial({id:'turn',name:move.san,fen:move.before,from:move.from,to:move.to,
        side:move.color,action:actionOf(move),piece:move.piece,note:''}, {...physicsDefault,drop:.002,speed:.025,error:0},motor);
      const start=performance.now();
      const frame=(frameTime:number)=>{
        if(token!==motionToken||!active)return;
        const t=Math.min(trial.endTime,(frameTime-start)/1000*3.5);
        while(trial.latest.time<t&&!trial.done)trial.advance();
        if(t>=trial.endTime-.53||trial.done){showBoard();return;}
        board.lab(trial,false);physicsFrame=requestAnimationFrame(frame);
      };
      physicsFrame=requestAnimationFrame(frame);
    }catch{if(active&&token===motionToken)board.animate(move.from,move.to,true);}
  }
  function showBoard(){
    stopMotion();
    const legal=selected?game.chess.moves({square:selected as Square,verbose:true}).map(move=>move.to):[];
    board.setChess(displayPos(),selected,[...new Set(legal)],recent());
  }
  function stash(){
    if(challengeMode||demo)return;
    try{
      const time=matchTime();
      localStorage.setItem(savedKey,JSON.stringify({preferences:settings,initial:game.initial,pgn:game.chess.pgn(),turns:game.turns,
        white:game.remaining('w',time),black:game.remaining('b',time),result:game.result,awaiting:game.phase==='clock'}));
    }catch{}
  }
  function stats(){
    const moves=game.turns;
    const time=moves.reduce((a,t)=>a+t.inputMs+t.clockMs,0),
      thought=moves.reduce((a,t)=>a+t.decisionMs,0),
      model=moves.reduce((a,t)=>a+t.estimate.total,0),
      reach=moves.reduce((a,t)=>a+t.estimate.clockReach,0), travel=moves.reduce((a,t)=>a+t.estimate.distance,0);
    const last=moves.at(replay>0?replay-1:-1);
    const host=root.querySelector<HTMLElement>('#telemetry')!;
    if(!last){host.textContent='Browser timings and physical-model estimates appear after a move.';return;}
    host.innerHTML=`<div class="measure-grid"><div><small>Decision interval</small><strong>${num(last.decisionMs/1000)} s</strong></div><div><small>Browser execution</small><strong>${num((last.inputMs+last.clockMs)/1000)} s</strong></div><div><small>Modelled move</small><strong>${num(last.estimate.total)} s</strong></div><div><small>Modelled hand travel</small><strong>${num(travel)} m</strong></div></div>
      <details class="side-section"><summary>Phase breakdown &amp; clock history</summary>
      <p>${time+thought?num(100*time/(time+thought)):0}% of recorded interaction time spent executing. Model total ${num(model)} s, including ${num(reach)} s reaching the clock. Invalid placements ${game.rejected}.</p>
      <p>Model for ${escape(last.san)} · reach ${num(last.estimate.reach)} s · pickup ${num(last.estimate.pickup)} s · transport ${num(last.estimate.transport)} s · handling ${num(last.estimate.handling)} s · placement ${num(last.estimate.placement)} s · reach clock ${num(last.estimate.clockReach)} s · press ${num(last.estimate.press)} s.</p>
      <div class="time-chart"></div></details>`;
    lineChart(host.querySelector('.time-chart')!,[
      {label:'White',values:moves.map((t,i)=>[i+1,t.white/1000])},
      {label:'Black',values:moves.map((t,i)=>[i+1,t.black/1000])},
    ],'Ply','Clock (s)');
  }
  function updateClock(){
    const t=matchTime();
    if(game.tick(t)){cancelEngine();promotion=null;if(promo.open)promo.close();setStatus(game.result!.reason);refresh();stash();}
    const w=game.remaining('w',t),b=game.remaining('b',t);
    for(const [side,value,id] of [['w',w,'white-time'],['b',b,'black-time']] as const){
      const own=root.querySelector<HTMLElement>('#'+id)!;
      const text=formatClock(value);if(own.textContent!==text)own.textContent=text;
      const face=own.parentElement!;
      face.classList.toggle('active',game.active===side&&!game.result&&game.resumedAt!==null);
      face.classList.toggle('low',value<=10000);
      root.querySelector<HTMLButtonElement>(`[data-clock="${side}"]`)!.disabled=Boolean(game.result||game.active!==side||game.phase!=='clock');
    }
    const start=root.querySelector<HTMLButtonElement>('[data-start]')!;
    start.disabled=game.resumedAt!==null||Boolean(game.result);start.textContent=game.resumedAt!==null?'Running':game.result?'Stopped':'Start clocks';
  }
  function refresh(){
    board.appearance(settings.theme,settings.quality);
    root.querySelector('.play-layout')?.classList.toggle('clock-left',settings.side==='left');
    root.querySelector('.clock-control')!.textContent=challengeMode?duration+' s':((settings.control==='Custom'?settings.base+'s + '+settings.increment:settings.control)+' · '+(settings.opponent==='local'?'Two players':settings.opponent==='demo'?'Engine demo':'Stockfish'));
    updateClock();showBoard();
    const history=game.chess.history();
    record.innerHTML=history.length?history.map((san,i)=>`<li><button data-ply="${i+1}" class="${replay===i+1?'current':''}"><span>${i%2===0?Math.floor(i/2+1)+'.':''}</span>${san}</button></li>`).join('')
      :'<li class="sheet-empty">The scoresheet is empty.</li>';
    if(replay<0)record.scrollTop=record.scrollHeight;
    root.querySelector('#ply-count')!.textContent=history.length+' plies';
    root.querySelector<HTMLButtonElement>('[data-claim]')!.disabled=!game.claimable()||Boolean(game.result)||game.phase==='clock';
    root.querySelector<HTMLButtonElement>('[data-pause]')!.disabled=Boolean(game.result||challengeMode||settings.opponent==='cpu');
    root.querySelector<HTMLButtonElement>('[data-pause]')!.textContent=game.resumedAt===null?'Resume practice':'Pause practice';
    root.querySelector<HTMLButtonElement>('[data-rematch]')!.hidden=challengeMode||!game.result;
    if(game.result){
      const {winner,reason}=game.result;
      setStatus((winner?colorName(winner)+' wins':'Draw')+' · '+reason);
      if(challengeMode&&winner===player&&!bestRecorded){
        bestRecorded=true;
        const best=readBest(), key=entry+':'+duration, remain=game.clock[player];
        if(remain>(best[key]??-1)){best[key]=remain;try{localStorage.setItem(bestKey,JSON.stringify(best));}catch{}}
      }
    }else if(game.phase==='clock') setStatus(colorName(game.active)+' has moved. Press the active clock or Space.');
    else if(replay>=0)setStatus('Replay · ply '+replay+' of '+history.length);
    else if(game.chess.isCheck())setStatus(colorName(game.chess.turn())+' to move · check.');
    else if(!searching&&!message.startsWith('Illegal')&&!message.startsWith('Choose'))setStatus(colorName(game.chess.turn())+' to move.');
    if(challengeMode){
      const c=challenges[entry]!, best=readBest()[entry+':'+duration];
      root.querySelector('#objective')!.textContent=c.category+' · '+c.objective+(Number.isFinite(best)?' Personal best: '+formatClock(best!)+' s remaining.':'');
    }
    stats();
  }
  function commit(from:string,to:string,p?:Promotion,byEngine=false){
    if(!byEngine&&!canPlay())return;
    if(!p){
      const legal=game.chess.moves({square:from as Square,verbose:true}).filter(m=>m.to===to&&m.promotion);
      if(legal.length){promotion={from,to};game.phase='promotion';promo.showModal();return;}
    }
    const m=game.move({from,to,promotion:p},matchTime());
    selected='';
    if(!m){
      if(game.result){cancelEngine();refresh();stash();}
      else{setStatus('Illegal placement. Try a highlighted square.');refresh();}
      return;
    }
    setStatus(colorName(game.chess.turn())+' to move.');
    if(!byEngine||game.manual)sound(m.captured?'capture':'piece');
    refresh();
    // Standard promotion variants keep the legally chosen piece visible.
    if(settings.physical&&!m.promotion)void physicalPlacement(m);
    else board.animate(m.from,m.to,false);
    stash();
    if(byEngine&&game.phase==='clock'){
      clearTimeout(thinkingTimer);
      const estimate=movement({side:m.color,from:m.from,to:m.to,action:actionOf(m)},game.motor);
      thinkingTimer=window.setTimeout(()=>{if(active&&game.phase==='clock'){
        if(settings.opponent==='demo')virtualTime+=enginePressCost;
        press();
      }},settings.opponent==='demo'?enginePressCost/Math.max(1,settings.demoSpeed):settings.physical?estimate.clockReach*1000:130);
    }else next();
  }
  function pick(square:string){
    if(!canPlay()||promotion)return;
    const target=game.chess.get(square as Square);
    if(selected&&selected!==square&&target?.color!==game.chess.turn()){commit(selected,square);return;}
    if(selected===square){selected='';game.cancel();showBoard();return;}
    if(target?.color===game.chess.turn()&&game.select(matchTime())){selected=square;showBoard();updateClock();}
  }
  function lift(from:string){
    if(!canPlay()||game.chess.get(from as Square)?.color!==game.chess.turn())return false;
    if(from!==selected){if(!game.select(matchTime()))return false;selected=from;}
    game.lift();return true;
  }
  function drag(from:string,to:string){
    if(!to||from===to){selected='';game.cancel();showBoard();return;}
    commit(from,to);
  }
  function press(){
    if(game.result)return;
    const pressed=game.press(matchTime());
    if(!pressed&&!game.result)return;
    if(pressed){sound('clock');setStatus(colorName(game.chess.turn())+' to move.');}
    else cancelEngine();
    refresh();stash();
    if(pressed)next();
  }
  function cancelEngine(){
    job++;clearTimeout(thinkingTimer);searching=false;engine.cancel();
  }
  function next(){
    if(!active||searching||game.result||game.phase==='clock'||replay>=0||game.resumedAt===null||
        (settings.opponent!=='demo'&&(settings.opponent!=='cpu'||game.chess.turn()===player)))return;
    const token=++job, fen=game.chess.fen(), side=game.chess.turn();
    const profile=demo?(side==='w'?demo.a:demo.b):profiles[4]!;
    const speed=Math.max(1,settings.demoSpeed||1);
    const skill=demo?Math.max(0,Math.min(20,Math.round((profile.rating-1300)/55))):settings.opponent==='demo'?(side==='w'?settings.skill:Math.max(0,settings.skill-4)):settings.skill;
    const nodes=2500+skill*800;
    searching=true;setStatus(colorName(side)+' · Stockfish is searching');
    void engine.search(fen,nodes,skill).then(result=>{
      if(!active||token!==job||game.chess.fen()!==fen)return;
      const uci=result.move;
      if(!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uci)){searching=false;setStatus('The engine has no legal reply.');return;}
      const legal=game.chess.moves({square:uci.slice(0,2) as Square,verbose:true}).find(m=>m.to===uci.slice(2,4)&&(m.promotion??'')===uci.slice(4));
      if(!legal){searching=false;setStatus('Stockfish returned an invalid reply. Reset or analyse the position.');return;}
      const execution=movement({side,from:legal.from,to:legal.to,action:actionOf(legal)},{...game.motor,hand:profile.hand,speed:profile.speed});
      const decision=(profile.reaction+profile.think*.36)*1000;
      const delay=settings.opponent==='demo'?(decision+execution.total*1000)/speed:95;
      thinkingTimer=window.setTimeout(()=>{
        if(token!==job||!active||game.chess.fen()!==fen)return;
        searching=false;
        if(settings.opponent==='demo'){
          virtualTime+=decision;
          game.select(virtualTime);
          enginePressCost=game.manual?(execution.clockReach+execution.press)*1000:0;
          virtualTime+=execution.total*1000-enginePressCost;
        }
        commit(legal.from,legal.to,legal.promotion as Promotion|undefined,true);
      },delay);
    }).catch(error=>{
      if(active&&token===job){searching=false;setStatus('Stockfish unavailable · '+String(error.message));}
    });
  }
  function reset(rematch=false){
    const startingFen=rematch?game.initial:challengeMode?challenges[entry]!.fen:undefined;
    cancelEngine();if(promo.open)promo.close();promotion=null;selected='';replay=-1;analysis=[];bestRecorded=false;virtualTime=0;
    const out=root.querySelector<HTMLElement>('#analysis')!;out.hidden=true;
    game=base(startingFen);
    if(!rematch)player=challengeMode?game.chess.turn():settings.color==='random'?(Math.random()<.5?'w':'b'):settings.color;
    board.orient(player);setStatus('Select a piece to begin, or start the clocks.');refresh();stash();
  }
  async function analyse(){
    if(searching){setStatus('Wait for the current engine reply.');return;}
    const analysisHost=root.querySelector<HTMLElement>('#analysis')!;
    const token=++job, position=displayPos(), fen=position.fen();
    analysisHost.hidden=false;analysisHost.textContent='Loading Stockfish and evaluating this position…';
    searching=true;
    try{
      const result=await engine.search(fen,90000,20,3);
      if(!active||token!==job)return;
      analysis=result.lines;
      const list=analysis.map(line=>{
        const variation=new Chess(fen), san:string[]=[];
        for(const uci of line.pv.split(/\s+/).slice(0,6)){
          try{san.push(variation.move({from:uci.slice(0,2),to:uci.slice(2,4),promotion:uci.slice(4)||undefined}).san);}catch{break;}
        }
        return `<li><b>${escape(line.score)}</b> ${escape(san.join(' '))} <small>d${line.depth}</small></li>`;
      }).join('');
      analysisHost.innerHTML=`<h3>${escape(engine.name)}</h3><p>Evaluation for ${colorName(position.turn())} to move.</p><ol>${list||'<li>No continuation in this position.</li>'}</ol>`;
    }catch(error){if(active&&token===job)analysisHost.textContent=String(error);}
    finally{if(token===job){searching=false;next();}}
  }
  async function reviewAttempt(){
    const moves=game.chess.history({verbose:true});
    const userMoves=moves.map((move,index)=>({move,index})).filter(({move})=>move.color===player);
    const host=root.querySelector<HTMLElement>('#analysis')!;
    host.hidden=false;
    if(!game.result||!userMoves.length||searching){host.textContent='Finish an attempt before reviewing the moves.';return;}
    const token=++job;searching=true;
    const rows:string[]=[];
    const centipawns=(value:string)=>{
      if(value.startsWith('M'))return Math.sign(Number(value.slice(1)))*10000;
      return Number(value)*100;
    };
    try{
      for(const {move,index} of userMoves){
        if(!active||token!==job)return;
        host.innerHTML='<h3>Attempt review</h3><p>Evaluating '+(rows.length+1)+' of '+userMoves.length+' player moves…</p><ol>'+rows.join('')+'</ol>';
        const before=await engine.search(move.before,45000,20);
        const after=new Chess(move.after);
        const reply=after.isGameOver()?null:await engine.search(move.after,45000,20);
        if(!active||token!==job)return;
        const best=before.lines[0]?.score;
        const subsequent=after.isCheckmate()?10000:reply?.lines[0]?-centipawns(reply.lines[0].score):0;
        const missed=best!==undefined&&centipawns(best)>160&&subsequent<85;
        const bestMove=before.move;
        let san=bestMove;
        if(/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(bestMove)){
          try{san=new Chess(move.before).move({from:bestMove.slice(0,2),to:bestMove.slice(2,4),promotion:bestMove.slice(4)||undefined}).san;}catch{}
        }
        const t=game.turns[index];
        rows.push(`<li><b>${escape(move.san)}</b> ${t?num((t.decisionMs+t.inputMs+t.clockMs)/1000)+' s · ':''}engine ${escape(san)}${missed?' · winning edge missed':''}</li>`);
      }
      host.innerHTML='<h3>Attempt review</h3><p>Finite-budget engine evaluations flag major losses of winning advantage.</p><ol>'+rows.join('')+'</ol>';
    }catch(error){if(active&&token===job)host.textContent=String(error);}
    finally{if(token===job)searching=false;}
  }
  root.addEventListener('click',click);
  function click(event:MouseEvent){
    const b=(event.target as Element).closest<HTMLButtonElement>('button');if(!b)return;
    if(b.hasAttribute('data-start')){game.start(matchTime());setStatus(colorName(game.chess.turn())+' to move.');refresh();next();}
    else if(b.dataset.clock===game.active)press();
    else if(b.hasAttribute('data-reset'))reset();
    else if(b.hasAttribute('data-rematch'))reset(true);
    else if(b.hasAttribute('data-retry')){
      const custom=root.querySelector<HTMLInputElement>('#custom-duration')!;
      duration=Number(root.querySelector<HTMLSelectElement>('#challenge-duration')!.value)||Math.max(1,Math.min(300,Number(custom.value)||10));
      reset();game.start(matchTime());refresh();next();
    }else if(b.hasAttribute('data-pause')){
      if(game.resumedAt===null)game.start(matchTime());
      else{game.pause(matchTime());cancelEngine();}
      refresh();stash();next();
    }else if(b.hasAttribute('data-resign')&&!game.result){
      cancelEngine();const side=settings.opponent==='cpu'?player:game.active;game.finish(side==='w'?'b':'w','Resignation',matchTime());refresh();stash();
    }else if(b.hasAttribute('data-claim')&&game.claimable()){
      cancelEngine();game.finish(null,'Draw claimed',matchTime());refresh();stash();
    }else if(b.dataset.promote&&promotion){
      const target=promotion;promotion=null;promo.close();commit(target.from,target.to,b.dataset.promote as Promotion);
    }else if(b.dataset.replay||b.dataset.ply){
      cancelEngine();selected='';
      const n=game.chess.history().length,current=replay<0?n:replay;
      replay=b.dataset.ply?Number(b.dataset.ply):b.dataset.replay==='-2'?0:b.dataset.replay==='2'?-1:Math.max(0,Math.min(n,current+Number(b.dataset.replay)));
      if(replay===n)replay=-1;refresh();next();
    }else if(b.hasAttribute('data-analyze'))void analyse();
    else if(b.hasAttribute('data-review'))void reviewAttempt();
    else if(b.dataset.export==='fen'){
      field.value=displayPos().fen();downloadText(field.value,'grandmasters-table.fen');
    }else if(b.dataset.export==='pgn'){
      field.value=game.chess.pgn();
      downloadText(field.value,'grandmasters-table.pgn','application/x-chess-pgn');
    }else if(b.dataset.import){
      try{
        const imported=new Chess();
        if(b.dataset.import==='pgn')imported.loadPgn(field.value);else imported.load(field.value.trim());
        cancelEngine();selected='';replay=-1;
        game=base(imported.history({verbose:true})[0]?.before??imported.fen());
        for(const m of imported.history({verbose:true})){
          const manual=game.manual;game.manual=false;game.move({from:m.from,to:m.to,promotion:m.promotion as Promotion|undefined},0);game.manual=manual;
        }
        if(!game.result){game.resumedAt=null;game.phase='ready';game.clock={w:game.base,b:game.base};}
        refresh();stash();
      }catch{setStatus('Could not load this '+b.dataset.import.toUpperCase()+'. Check the notation.');}
    }else if(b.hasAttribute('data-time-csv')){
      csv([['ply','SAN','placed_monotonic_ms','pressed_monotonic_ms','decision_ms','browser_move_ms','browser_clock_ms','model_execution_s','model_clock_reach_s','model_distance_m'],
        ...game.turns.map((t,i)=>[i+1,t.san,t.placedAt,t.pressedAt,t.decisionMs,t.inputMs,t.clockMs,t.estimate.total,t.estimate.clockReach,t.estimate.distance])],'chess-timing.csv');
    }
  }
  promo.addEventListener('cancel',()=>{promotion=null;selected='';game.cancel();showBoard();});
  root.querySelector('#match-config')!.addEventListener('submit',event=>{
    event.preventDefault();
    const f=new FormData(event.currentTarget as HTMLFormElement);
    const get=(name:string)=>String(f.get(name)??'');
    if(!challengeMode){
      settings.opponent=get('opponent') as Opponent;settings.color=get('color') as typeof settings.color;settings.control=get('control');
      const [baseSec,increment]=settings.control==='Custom'?[Number(get('base')),Number(get('increment'))]:parsedControl(settings.control);
      settings.base=Math.max(1,baseSec||1);settings.increment=Math.max(0,increment||0);
      settings.skill=Math.max(0,Math.min(20,Number(get('skill'))));settings.demoSpeed=Math.max(1,Number(get('demoSpeed'))||1);
    }
    settings.hand=get('hand') as Hand;settings.side=get('side') as Hand;settings.manual=get('manual')==='manual';
    settings.physical=get('physical')==='physical';settings.theme=get('theme') as Theme;settings.quality=get('quality') as Quality;
    if(!challengeMode)preferences={...settings};reset();
  });
  root.querySelector('#keyboard-move')!.addEventListener('submit',event=>{
    event.preventDefault();if(!canPlay())return;
    const input=root.querySelector<HTMLInputElement>('#move-text')!, value=input.value.trim();
    const uci=value.match(/^([a-h][1-8])([a-h][1-8])([qrbn])?$/i);
    if(uci)commit(uci[1]!,uci[2]!,uci[3] as Promotion|undefined);
    else{
      const m=game.chess.moves({verbose:true}).find(x=>x.san.replace(/[+#]$/,'')===value.replace(/[+#]$/,''));
      if(m)commit(m.from,m.to,m.promotion as Promotion|undefined);else setStatus('Illegal or ambiguous notation.');
    }
    input.value='';
  });
  root.querySelector('#challenge-position')?.addEventListener('change',e=>{entry=Number((e.target as HTMLSelectElement).value);reset();});
  root.querySelector('#challenge-duration')?.addEventListener('change',e=>{
    const value=(e.target as HTMLSelectElement).value;
    root.querySelector<HTMLElement>('#challenge-custom')!.hidden=value!=='Custom';
    if(value!=='Custom'){duration=Number(value);reset();}
  });
  root.querySelectorAll<HTMLInputElement>('[data-audio]').forEach(input=>input.addEventListener('change',()=>audioSettings(input.dataset.audio as 'effects'|'music',input.checked)));
  const keyboard=(event:KeyboardEvent)=>{
    if(event.code==='Space'&&game.phase==='clock'&&!/BUTTON|INPUT|SELECT|TEXTAREA/.test((event.target as HTMLElement).tagName)){
      event.preventDefault();press();
    }
  };
  const pagehide=()=>stash();
  document.addEventListener('keydown',keyboard);window.addEventListener('pagehide',pagehide);
  let warned=false;
  const clockTimer=window.setInterval(()=>{
    if(!active)return;
    updateClock();
    if(game.resumedAt!==null&&game.remaining(game.active,matchTime())<=3000){if(!warned)sound('warning');warned=true;}else warned=false;
  },60);
  board.orient(player);refresh();
  return ()=>{
    active=false;clearInterval(clockTimer);cancelEngine();stopMotion();game.pause(matchTime());stash();board.dispose();
    document.removeEventListener('keydown',keyboard);window.removeEventListener('pagehide',pagehide);root.removeEventListener('click',click);
  };
}
