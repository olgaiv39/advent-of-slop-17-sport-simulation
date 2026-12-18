import { Chess, type Square } from 'chess.js';
import { tableMarkup, BoardUI } from './board-ui';
import { RigidTrial, physicsDefault, readyPhysics, stepSize, type PhysicsParameters, type Sample } from './rigid';
import { scenarios, type Scenario } from './scenarios';
import { actionOf, motorDefault, type Hand } from './motor';
import { csv, lineChart, svgPng } from './charts';
import { sound } from './sound';

const metrics:Record<string,{units:string;fields:(keyof Sample)[];label:string}>={
  position:{units:'Position (m)',fields:['x','y','z'],label:'Position'},
  velocity:{units:'Speed (m/s)',fields:['velocity'],label:'Linear speed'},
  acceleration:{units:'Acceleration (m/s²)',fields:['acceleration'],label:'Acceleration'},
  omega:{units:'Angular speed (rad/s)',fields:['omega'],label:'Angular speed'},
  energy:{units:'Energy (J)',fields:['kinetic','potential','loss'],label:'Energy and loss'},
  contact:{units:'Force (N)',fields:['contactForce'],label:'Contact force'},
  impulse:{units:'Impulse (N·s)',fields:['impulse'],label:'Contact impulse'},
  deviation:{units:'Deviation (m)',fields:['deviation'],label:'Target deviation'},
  travel:{units:'Travel (m)',fields:['travel'],label:'Travel distance'},
  tilt:{units:'Angle (°)',fields:['tilt'],label:'Tilt from vertical'},
};
const fields:[keyof PhysicsParameters,string,number,number,number][]=[
  ['mass','Mass (kg)',.025,.16,.005],['friction','Contact friction μ',0,1.2,.01],['restitution','Restitution',0,.85,.01],
  ['speed','Release speed (m/s)',0,1,.01],['angular','Spin (rad/s)',0,18,.25],['force','Push over 25 ms (N)',0,6,.1],
  ['gravity','Gravity (m/s²)',0,17,.00001],['drop','Release gap (m)',0,.045,.001],['error','Lateral deviation (m)',-.028,.028,.001],
  ['height','Lift clearance (m)',.015,.145,.001],['pieceScale','Piece size (× standard)',.80,1.15,.01],['reaction','Reaction delay (s)',0,2,.01],
];
const curveColors=['#dfb47b','#8bc2ad','#c591a2'];
export function mountLab(root:HTMLElement){
  let active=true, running=false, trial:RigidTrial|null=null, saved:Sample[]|null=null, nextFrame=0, last=0, carry=0, latestPlot=0, hitAt=0;
  let startTime=0;
  root.innerHTML=`<div class="page-heading"><div><p class="eyebrow">01 / THE MOVEMENT BENCH</p><h2>Physics lab</h2></div><p>Inspect a rigid-body trajectory one 1/240-second step at a time.</p></div>
  <div class="lab-layout">${tableMarkup}<aside class="experiment-controls">
    <div class="section-label"><span>Trial configuration</span><span>SI UNITS</span></div>
    <label>Scenario <select id="lab-scenario">${scenarios.map((s,i)=>`<option value="${i}">${s.name}</option>`).join('')}</select></label>
    <p class="hint" id="lab-note"></p>
    <form id="lab-params"><div class="field-grid">
      ${fields.map(([id,label,min,max,step])=>`<label>${label}<input type="number" name="${id}" min="${min}" max="${max}" step="${step}" value="${physicsDefault[id]}"></label>`).join('')}
      <label>Square size (m)<input name="square" type="number" min=".05" max=".06" step=".001" value=".055"></label>
      <label>Movement speed (×)<input name="motor-speed" type="number" min=".35" max="3" step=".05" value="1"></label>
      <label>Target square<input name="target" maxlength="2" placeholder="Preset" pattern="[a-h][1-8]"></label>
      <label>Hand<select name="hand"><option>right</option><option>left</option></select></label>
      <label>Clock side<select name="clock"><option>right</option><option>left</option></select></label>
      <label>Replay speed<select id="lab-speed"><option value="1">Real time</option><option value=".25">¼ speed</option><option value=".1">⅒ speed</option></select></label>
      <label class="inline"><input id="lab-overlay" type="checkbox" checked> Trajectory and vectors</label>
    </div></form>
    <div class="command-row lab-buttons"><button id="lab-run" class="brass">Run trial</button><button id="lab-pause">Pause</button><button id="lab-step">Single step</button><button id="lab-replay">Replay</button><button id="lab-reset">Reset</button></div>
    <p id="lab-status" class="hint" role="status">Loading the rigid-body solver…</p>
  </aside></div>
  <section class="research-panel"><div class="section-label"><span>Instrument trace</span><div class="command-row"><label>Metric <select id="lab-metric">${Object.entries(metrics).map(([id,m])=>`<option value="${id}">${m.label}</option>`).join('')}</select></label><button id="lab-compare">Keep as reference</button><button id="lab-clear">Clear comparison</button><button id="lab-export">CSV</button><button id="lab-chart">PNG</button></div></div>
    <dl id="lab-summary" class="trial-summary"></dl><div id="lab-trace"></div><p class="hint">Gold marks the centre of mass and reach target. Green represents velocity with a 95 ms scale. The support circle is the projected upright base. Energy loss is the post-release energy residual, including inelastic impacts and damping.</p></section>`;
  const form=root.querySelector<HTMLFormElement>('#lab-params')!;
  const board=new BoardUI(root.querySelector('.table-panel')!,{
    pick(square){(form.elements.namedItem('target') as HTMLInputElement).value=square;},
    lift(){return false;},drag(){},
  });
  const control=root.querySelector<HTMLSelectElement>('#lab-scenario')!;
  const status=root.querySelector<HTMLElement>('#lab-status')!;
  const note=root.querySelector<HTMLElement>('#lab-note')!;
  const trace=root.querySelector<HTMLElement>('#lab-trace')!;
  const metric=root.querySelector<HTMLSelectElement>('#lab-metric')!;
  const speed=root.querySelector<HTMLSelectElement>('#lab-speed')!;
  const overlay=root.querySelector<HTMLInputElement>('#lab-overlay')!;
  const pause=root.querySelector<HTMLButtonElement>('#lab-pause')!;
  const summary=root.querySelector<HTMLElement>('#lab-summary')!;
  let previous:{scenario:Scenario}&ReturnType<typeof inputs>|undefined;
  function scenario():Scenario{
    const s=scenarios[Number(control.value)]!;
    const custom=(form.elements.namedItem('target') as HTMLInputElement).value.trim();
    if(!custom||custom===s.to)return s;
    if(!/^[a-h][1-8]$/.test(custom)) throw new Error('Choose a target square from a1 to h8.');
    if(s.action==='clock')return {...s,to:custom};
    const legal=new Chess(s.fen).moves({square:s.from as Square,verbose:true}).find(m=>m.to===custom);
    const kind=s.piece==='n'?'knight':s.piece==='p'?'pawn':'slide';
    return {...s,to:custom,action:legal?actionOf(legal):kind,free:!legal,
      note:legal?'Custom target · legal move from the preset position.':'Custom target · geometric trial outside the legal move sequence.'};
  }
  function inputs(){
    const data=new FormData(form), p={...physicsDefault};
    for(const [key,,min,max] of fields){
      const value=Number(data.get(key));
      p[key]=Math.max(min,Math.min(max,Number.isFinite(value)?value:physicsDefault[key]));
    }
    const size=Math.max(.05,Math.min(.06,Number(data.get('square'))||.055));
    return {p,motor:{...motorDefault,precision:Math.abs(p.error),square:size,speed:Math.max(.35,Math.min(3,Number(data.get('motor-speed'))||1)),hand:data.get('hand') as Hand,clock:data.get('clock') as Hand}};
  }
  function plot(){
    const m=metrics[metric.value]!;
    if(!trial&&!saved){trace.textContent='Start a trial to record positions, speeds and impacts.';return;}
    const thin=(rows:Sample[],key:keyof Sample):[number,number][]=>rows.map(s=>[s.time,s[key]]);
    const series=m.fields.flatMap((f,i)=>{
      const list=[{label:String(f),color:curveColors[i]!,values:thin(trial?.samples??[],f)}];
      if(saved)list.push({label:String(f)+' · reference',color:['#aad3c3','#8c9cbc','#c5a98b'][i]!,values:thin(saved,f)});
      return list;
    });
    lineChart(trace,series,'Time (s)',m.units);
  }
  function refresh(){
    if(!trial)return;
    const s=trial.latest;
    board.lab(trial,overlay.checked);
    status.textContent=`t ${s.time.toFixed(3)} s · ${trial.phase} · ${s.velocity.toFixed(3)} m/s · tilt ${s.tilt.toFixed(1)}° · error ${(s.deviation*1000).toFixed(1)} mm`;
    if(s.impulse>.012&&s.time-hitAt>.10){hitAt=s.time;sound('impact');}
  }
  function loop(t:number){
    nextFrame=0;
    if(!running||!trial||!active||document.hidden)return;
    carry+=Math.min(.26,(t-(last||t))/1000)*Number(speed.value);last=t;
    while(carry>=stepSize&&!trial.done){trial.advance();carry-=stepSize;}
    refresh();
    if(t-latestPlot>180||trial.done){plot();latestPlot=t;}
    if(trial.done){
      running=false;status.setAttribute('aria-live','polite');pause.disabled=true;
      status.textContent+=' · complete in '+Math.round(performance.now()-startTime)+' ms wall time';
    } else nextFrame=requestAnimationFrame(loop);
  }
  async function prepare(run:boolean,replay=false){
    try{
      await readyPhysics();
      if(!active)return;
      if(!replay&&!form.reportValidity())return;
      const config=replay&&previous?previous:{scenario:scenario(),...inputs()};
      const next=new RigidTrial(config.scenario,config.p,config.motor);
      board.lab(null,false);trial?.free();trial=next;previous=config;
      board.setChess(new Chess(config.scenario.fen));
      note.textContent=config.scenario.note;
      const m=trial.model;
      const facts:[string,string][]=[
        ['Reaction',config.p.reaction.toFixed(2)+' s'],['Reach, lift, carry, place',(m.reach+m.pickup+m.transport+m.placement).toFixed(2)+' s'],
        ['Special handling',m.handling.toFixed(2)+' s'],['Clock reach + press',(m.clockReach+m.press).toFixed(2)+' s'],
        ['Clock travel',(m.clockDistance*100).toFixed(1)+' cm'],
        ['Estimated execution',m.total.toFixed(2)+' s'],
      ];
      summary.innerHTML=facts.map(([name,value])=>`<div><dt>${name}</dt><dd>${value}</dd></div>`).join('');
      running=run;last=0;carry=0;hitAt=0;pause.disabled=false;pause.textContent=run?'Pause':'Resume';
      status.setAttribute('aria-live',run?'off':'polite');
      startTime=performance.now();refresh();plot();
      if(run&&!nextFrame)nextFrame=requestAnimationFrame(loop);
    }catch(error){status.textContent=String(error);}
  }
  control.addEventListener('change',()=>{
    (form.elements.namedItem('target') as HTMLInputElement).value='';
    running=false;void prepare(false);
  });
  root.querySelector('#lab-run')!.addEventListener('click',()=>{running=false;void prepare(true);});
  root.querySelector('#lab-replay')!.addEventListener('click',()=>{running=false;void prepare(true,true);});
  form.addEventListener('submit',event=>{event.preventDefault();running=false;void prepare(true);});
  root.querySelector('#lab-reset')!.addEventListener('click',()=>{
    form.reset();control.value='0';running=false;saved=null;void prepare(false);
  });
  root.querySelector('#lab-pause')!.addEventListener('click',()=>{
    if(!trial||trial.done)return;
    running=!running;
    pause.textContent=running?'Pause':'Resume';
    status.setAttribute('aria-live',running?'off':'polite');
    last=0;if(running&&!nextFrame)nextFrame=requestAnimationFrame(loop);
  });
  root.querySelector('#lab-step')!.addEventListener('click',()=>{
    running=false;pause.textContent='Resume';status.setAttribute('aria-live','polite');
    if(trial&&!trial.done){trial.advance();refresh();plot();pause.disabled=trial.done;}
  });
  overlay.addEventListener('change',refresh);metric.addEventListener('change',plot);
  root.querySelector('#lab-compare')!.addEventListener('click',()=>{if(trial)saved=trial.samples.map(s=>({...s}));plot();});
  root.querySelector('#lab-clear')!.addEventListener('click',()=>{saved=null;plot();});
  root.querySelector('#lab-chart')!.addEventListener('click',()=>void svgPng(trace,'chess-physics-trace.png'));
  root.querySelector('#lab-export')!.addEventListener('click',()=>{
    if(!trial)return;
    const keys=Object.keys(trial.latest) as (keyof Sample)[];
    const headings=['time_s','x_m','y_m','z_m','speed_m_s','acceleration_m_s2','angular_speed_rad_s','kinetic_J','potential_J','post_release_loss_J','impulse_N_s','force_N','target_deviation_m','travel_m','tilt_deg'];
    csv([['run',...headings],...trial.samples.map(s=>['current',...keys.map(k=>s[k])]),
      ...(saved??[]).map(s=>['reference',...keys.map(k=>s[k])])],'chess-physics.csv');
  });
  const visibility=()=>{if(!document.hidden&&running){last=0;if(!nextFrame)nextFrame=requestAnimationFrame(loop);}};
  document.addEventListener('visibilitychange',visibility);
  void prepare(false);
  return ()=>{
    active=false;running=false;cancelAnimationFrame(nextFrame);
    document.removeEventListener('visibilitychange',visibility);
    board.lab(null,false);trial?.free();board.dispose();
  };
}
