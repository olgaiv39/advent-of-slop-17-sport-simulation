import { Chess } from 'chess.js';
import { csv, escape, lineChart, saveFile, svgPng, type Series } from './charts';
import { actionOf, motorDefault, movement, type Action, type Hand, type MoveSpec } from './motor';
import { actionSamples, bounded, defaultExperiment, expectedScore, gaussian, modelVersion, profiles, rng, sampleMove, type Aggregate, type Experiment, type Profile } from './statistics';
import { seedDemo } from './play';

const experiments=[
  ['rating','The rating gap','Evaluate the nominal 2300–2000 comparison across seven Fischer controls.'],
  ['placement','Clock placement','Pair identical moves across both clock sides and handedness settings.'],
  ['increment','The value of one second','Compare the same virtual match schedules with 0, 1, 2, 3 and 5 seconds of increment.'],
  ['precision','Precision versus speed','Vary movement speed under an explicit error and recovery model.'],
  ['cost','The cost of a move','Compare the execution distributions for different move types.'],
  ['pgn','Same game, different conditions','Load a PGN and hold its moves fixed while changing the modelled conditions.'],
] as const;
type ExperimentId=typeof experiments[number][0];
const tunables:[keyof Profile,string,number,number,number][]=[
  ['rating','Nominal rating',0,4000,10],['reaction','Reaction (s)',0,3,.01],['think','Decision scale (s)',0,15,.01],
  ['variability','Log-time spread',0,2,.01],['speed','Movement speed factor',.15,4,.01],['precision','Precision factor',.15,3,.01],
  ['strategy','Time allocation',0,1,.01],['pressure','Pressure response',0,2,.01],['risk','Risk preference',0,1,.01],
  ['error','Baseline error probability',0,1,.001],['familiarity','Familiarity',0,1,.01],['fatigue','Fatigue factor',0,2,.01],
];
const preset=(profile:Profile,index:number)=>profiles.map((p,i)=>`<option value="${i}"${i===index?' selected':''}>${p.name}</option>`).join('')+'<option value="custom">Custom player</option>';
const examplePgn='1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 6. Re1 b5 7. Bb3 d6 8. c3 O-O *';
const percent=(x:number)=>(x*100).toFixed(1)+'%';
const f=(n:number,d=2)=>Number(n.toFixed(d)).toString();
const profilesFields=(p:Profile,suffix:string)=>`<div class="field-grid">${tunables.map(([k,label,min,max,step])=>
  `<label>${label}<input type="number" name="${suffix}-${k}" min="${min}" max="${max}" step="${step}" value="${p[k]}"></label>`).join('')}
  <label>Hand<select name="${suffix}-hand"><option${p.hand==='right'?' selected':''}>right</option><option${p.hand==='left'?' selected':''}>left</option></select></label></div>`;

interface Report {
  name:string; notes:string; config:Experiment[]; results:Aggregate[];
  rows:(string|number)[][]; series:Series[]; x:string;y:string; elapsed:number;
}
export function mountSimulation(root:HTMLElement, goPlay:()=>void){
  const initial=defaultExperiment();
  let active=true, worker:Worker|null=null, report:Report|null=null;
  root.innerHTML=`<div class="page-heading"><div><p class="eyebrow">02 / THE EXPERIMENT DESK</p><h2>Simulation</h2></div><p>Change one condition at a time and see how it changes the match.</p></div>
  <div class="experiment-tabs" aria-label="Select experiment">${experiments.map(([id,name],i)=>`<button data-experiment="${id}" aria-pressed="${i===0}"><span>${String.fromCharCode(65+i)}</span>${name}</button>`).join('')}</div>
  <div class="sim-layout"><section class="research-panel sim-results">
    <div class="section-label"><span id="experiment-title">The rating gap</span><span class="model-badge">MODEL 1.0</span></div>
    <p id="experiment-note">${experiments[0][2]}</p>
    <div id="sim-headline" class="sim-headline"></div><div id="sim-figure"></div><div id="sim-table"></div>
    <details class="side-section" id="more-results" hidden><summary>Convergence, expected score &amp; movement density</summary><div id="sim-more"></div></details>
    <div class="command-row exports"><button data-report="png">Download report PNG</button><button data-report="csv">CSV</button><button data-report="json">JSON</button><button data-report="chart">Chart PNG</button></div>
    </section>
  <aside class="experiment-controls">
    <div class="section-label"><span>Experiment inputs</span><button id="sim-reset">Reset</button></div>
    <form id="simulation-config">
      <div class="field-grid">
        <label>Runs per condition <select name="runs">${[100,500,1000,5000,10000].map(n=>`<option value="${n}"${n===1000?' selected':''}>${n.toLocaleString('en-US')}</option>`).join('')}</select></label>
        <label>Seed <input name="seed" value="170026" type="number" min="0" max="4294967295"></label>
        <label>Base seconds <input name="base" type="number" min="1" max="3600" value="60"></label>
        <label>Increment (s) <input name="increment" type="number" min="0" max="60" step=".1" value="0"></label>
        <label>Clock side <select name="clock"><option>right</option><option>left</option></select></label>
        <label>Square size (m) <input name="square" type="number" min=".05" max=".06" step=".001" value=".055"></label>
        <label>Fitts intercept (s) <input name="a" type="number" min="0" max=".3" step=".001" value=".035"></label>
        <label>Fitts slope (s/bit) <input name="b" type="number" min="0" max=".3" step=".001" value=".043"></label>
        <label>Draw baseline <input name="draw" type="number" min="0" max="1" step=".01" value=".24"></label>
        <label>Error multiplier <input name="errorScale" type="number" min="0" max="8" step=".05" value="1"></label>
        <label>Min. moves / side <input name="minMoves" type="number" min="1" max="150" value="23"></label>
        <label>Max. moves / side <input name="maxMoves" type="number" min="1" max="150" value="62"></label>
        <label class="inline"><input name="overhead" type="checkbox" checked> Physical overhead</label>
      </div>
      <label id="sim-pgn" hidden>PGN <textarea name="pgn" rows="5">${examplePgn}</textarea></label>
      ${['a','b'].map((side,i)=>`<details class="side-section"><summary>Player ${side.toUpperCase()} profile</summary>
      <label>Preset <select name="preset-${side}">${preset(i===0?initial.a:initial.b,i)}</select></label>
      <div data-player="${side}">${profilesFields(i===0?initial.a:initial.b,side)}</div></details>`).join('')}
      <div class="command-row"><button type="submit" class="brass">Run experiment</button><button type="button" id="sim-cancel" disabled>Cancel</button></div>
      <progress max="1" value="0" hidden></progress><p id="sim-status" class="hint" role="status">Ready. Parameters are explicit experimental assumptions.</p>
    </form>
    <div class="engine-demo"><div class="section-label"><span>Watch a legal engine match</span></div><p>Stockfish evaluates actual positions. Selected profiles configure search strength and modelled delays.</p>
    <div class="command-row"><label>Speed <select id="demo-speed"><option>1</option><option selected>2</option><option>4</option><option>8</option></select></label><button id="demo-launch">Open match</button></div></div>
  </aside></div>`;
  const form=root.querySelector<HTMLFormElement>('#simulation-config')!;
  const status=root.querySelector<HTMLElement>('#sim-status')!;
  const progress=root.querySelector<HTMLProgressElement>('progress')!;
  const note=root.querySelector<HTMLElement>('#experiment-note')!;
  const headline=root.querySelector<HTMLElement>('#sim-headline')!;
  const figure=root.querySelector<HTMLElement>('#sim-figure')!;
  const table=root.querySelector<HTMLElement>('#sim-table')!;
  const extras=root.querySelector<HTMLElement>('#more-results')!;
  const cancel=root.querySelector<HTMLButtonElement>('#sim-cancel')!;
  let selected:ExperimentId='rating';
  function input(){
    const d=new FormData(form);
    const get=(k:string,lo:number,hi:number)=>bounded(Number(d.get(k)),lo,hi);
    function profile(side:string){
      const selected=String(d.get('preset-'+side)), p={...(profiles[Number(selected)]??profiles[0]!)};
      if(selected==='custom')p.name='Custom player '+side.toUpperCase();
      for(const [key,,min,max] of tunables)Object.assign(p,{[key]:get(side+'-'+key,min,max)});
      p.hand=d.get(side+'-hand')==='left'?'left':'right';
      return p;
    }
    const min=get('minMoves',1,150);
    return {a:profile('a'),b:profile('b'),runs:get('runs',100,10000),seed:get('seed',0,4294967295),base:get('base',1,3600),
      increment:get('increment',0,60),motor:{...motorDefault,clock:d.get('clock') as Hand,square:get('square',.05,.06),a:get('a',0,.3),b:get('b',0,.3)},
      draw:get('draw',0,1),minMoves:min,maxMoves:Math.max(min,get('maxMoves',1,150)),overhead:d.has('overhead'),errorScale:get('errorScale',0,8),
      label:experiments.find(e=>e[0]===selected)![1]};
  }
  function stop(message='Experiment cancelled.'){
    worker?.terminate();worker=null;progress.hidden=true;cancel.disabled=true;status.textContent=message;
  }
  function choose(id:ExperimentId){
    selected=id;stop('Ready for a new experiment.');
    const exp=experiments.find(e=>e[0]===id)!;
    root.querySelector('#experiment-title')!.textContent=exp[1];
    root.querySelector('#sim-pgn')!.toggleAttribute('hidden',id!=='pgn');
    note.textContent=exp[2];headline.innerHTML='';figure.innerHTML='';table.innerHTML='';
    extras.hidden=true;report=null;
    root.querySelectorAll<HTMLButtonElement>('[data-experiment]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.experiment===id)));
  }
  root.querySelectorAll<HTMLButtonElement>('[data-experiment]').forEach(b=>b.addEventListener('click',()=>choose(b.dataset.experiment as ExperimentId)));
  for(const s of ['a','b']){
    const field=form.elements.namedItem('preset-'+s) as HTMLSelectElement;
    const container=root.querySelector<HTMLElement>(`[data-player="${s}"]`)!;
    field.addEventListener('change',()=>{const p=profiles[Number(field.value)];if(p)container.innerHTML=profilesFields(p,s);});
    container.addEventListener('change',()=>{field.value='custom';});
  }
  root.querySelector('#sim-reset')!.addEventListener('click',()=>{
    form.reset();root.querySelector('[data-player="a"]')!.innerHTML=profilesFields(initial.a,'a');
    root.querySelector('[data-player="b"]')!.innerHTML=profilesFields(initial.b,'b');choose('rating');
  });
  root.querySelector('#demo-launch')!.addEventListener('click',()=>{
    const c=input();
    seedDemo(c.a,c.b,Number(root.querySelector<HTMLSelectElement>('#demo-speed')!.value),c.base,c.increment);goPlay();
  });
  cancel.addEventListener('click',()=>stop());
  form.addEventListener('submit',event=>{
    event.preventDefault();
    const c=input();
    if(selected==='rating'||selected==='increment')monte(c);
    else {
      stop('Computing the paired observations…');
      try{derived(c);}catch(error){status.textContent=String(error);}
    }
  });
  function monte(c:Experiment){
    stop();
    const options=selected==='rating'?[[60,0],[60,1],[180,0],[180,2],[300,0],[300,3],[600,0]]:[0,1,2,3,5].map(increment=>[c.base,increment]);
    const configs=options.map(([base,increment])=>({...c,base:base!,increment:increment!}));
    progress.hidden=false;progress.value=0;cancel.disabled=false;status.textContent='Sampling clock races…';
    const current=worker=new Worker(new URL('./monte.worker.ts',import.meta.url),{type:'module'});
    current.onerror=event=>{event.preventDefault();if(worker===current)stop(event.message||'The experiment worker stopped.');};
    current.onmessage=event=>{
      if(!active||worker!==current)return;
      const data=event.data;
      if(data.kind==='progress'){
        progress.value=data.completed/data.total;status.textContent=data.completed.toLocaleString()+' / '+data.total.toLocaleString()+' samples';
      }else if(data.kind==='results'){
        const results=data.results as Aggregate[];
        const rows:(string|number)[][]=[['Control','A wins','Draws','A losses','A score','A flags','B flags','A flag rate','B flag rate','A decision s','A execution s','B decision s','B execution s','A win CI low','A win CI high','A score CI low','A score CI high','Paired difference','Paired CI low','Paired CI high']];
        configs.forEach((v,i)=>{
          const r=results[i]!, pair=data.pairwise[i-1];
          rows.push([`${v.base/60}+${v.increment}`,r.win,r.draw,r.loss,f(r.score,4),...r.flags,...r.flags.map(n=>percent(n/r.n)),f(r.decision[0]),f(r.execution[0]),f(r.decision[1]),f(r.execution[1]),
            ...r.interval.map(x=>f(x,4)),...r.scoreInterval.map(x=>f(x,4)),i?f(pair.mean,4):'Baseline',i?f(pair.interval[0],4):'',i?f(pair.interval[1],4):'']);
        });
        const labels=configs.map(v=>v.base/60+'+'+v.increment);
        const metrics=results.map((r,i)=>[i+1,r.score*100] as [number,number]);
        const baseline=expectedScore(c.a.rating,c.b.rating)*100;
        report={name:c.label,notes:'Model estimates · conditional on these assumptions. Paired comparisons share a seed and sampled positions.',
          config:configs,results,rows,series:[{label:'A model score',values:metrics},{label:'Rating-only baseline',values:metrics.map(([x])=>[x,baseline])}],
          x:'Condition index',y:'Score (%)',elapsed:data.milliseconds};
        showReport();
        const r=results[0]!;
        headline.innerHTML=`<div><small>${escape(labels[0])} · A expected score</small><strong>${percent(r.score)}</strong></div><div><small>95% sampling interval</small><strong>${percent(r.scoreInterval[0])}–${percent(r.scoreInterval[1])}</strong></div><div><small>Runs per condition</small><strong>${c.runs.toLocaleString()}</strong></div>`;
        figure.insertAdjacentHTML('beforebegin',`<div id="outcome-bar" class="wdl" aria-label="Wins ${r.win}, draws ${r.draw}, losses ${r.loss}"><span style="width:${r.win/r.n*100}%"></span><span style="width:${r.draw/r.n*100}%"></span><span style="width:${r.loss/r.n*100}%"></span></div>`);
        extras.hidden=false;
        const more=root.querySelector<HTMLElement>('#sim-more')!;
        more.innerHTML='<div class="convergence"></div><div class="expectation"></div><div class="heatmaps"></div>';
        lineChart(more.querySelector('.convergence')!,[{label:'First condition',values:r.convergence.map(p=>[p.n,p.score*100])}],'Runs','Converged score (%)');
        lineChart(more.querySelector('.expectation')!,[{label:'Elo expected score',values:Array.from({length:41},(_,i)=>[-400+i*20,100*expectedScore(-400+i*20,0)])}],'Rating gap (points)','Expected score (%)');
        heatmaps(more.querySelector('.heatmaps')!,c.seed);
        stop('Worker complete · '+Math.round(data.milliseconds)+' ms compute time. Seed '+c.seed+'.');
      }
    };
    current.postMessage(configs);
  }
  function derived(c:Experiment){
    const t=performance.now(), random=rng(c.seed);
    const picks=Array.from({length:c.runs},(_,i)=>sampleMove(random,i%2?'b':'w'));
    let rows:(string|number)[][]=[], series:Series[]=[], x='',y='',notes='';
    let config=[c];
    if(selected==='placement'){
      const conditions=[['right','right'],['right','left'],['left','right'],['left','left']] as const;
      const means=conditions.map(([hand,clock])=>{
        const values=picks.map(move=>movement(move,{...c.motor,hand,clock,speed:c.a.speed}));
        return [hand,clock,values.reduce((sum,m)=>sum+m.total,0)/values.length,
          values.reduce((sum,m)=>sum+m.clockReach,0)/values.length,values.reduce((sum,m)=>sum+m.distance,0)/values.length] as const;
      });
      const base=picks.map(move=>movement(move,{...c.motor,hand:'right',clock:'right',speed:c.a.speed}).total);
      rows=[['Hand','Clock','Execution s/move','Clock reach s/move','Travel m/move','Extra s over sample','95% paired lower s/move','95% paired upper s/move'],...means.map(([h,k,e,r,d])=>{
        const differences=picks.map((move,i)=>movement(move,{...c.motor,hand:h,clock:k,speed:c.a.speed}).total-base[i]!);
        const delta=e-means[0]![2],variance=differences.reduce((sum,n)=>sum+(n-delta)**2,0)/Math.max(1,differences.length-1);
        const half=1.96*Math.sqrt(variance/differences.length);
        return [h,k,f(e),f(r),f(d,3),f(delta*picks.length),f(delta-half,4),f(delta+half,4)];
      })];
      series=[{label:'Clock reach',values:means.map((r,i)=>[i+1,r[3]])},{label:'Entire move',values:means.map((r,i)=>[i+1,r[2]])}];
      x='Hand/clock condition';y='Seconds per move';notes='The two hands and clock positions use an identical synthetic sequence.';
    }else if(selected==='precision'){
      const speed=Array.from({length:16},(_,i)=>.55+i*.105);
      rows=[['Speed factor','Mean execution s','Mean recovered s','Miss rate','Mean absolute deviation mm']];
      const practice=picks.slice(0,Math.min(2500,picks.length));
      const noise=practice.map(()=>gaussian(random)), errors=practice.map(()=>random());
      for(const s of speed){
        let cost=0,penalty=0,misses=0,abs=0;
        practice.forEach((move,i)=>{
          const deviation=Math.abs(noise[i]!)*motorDefault.precision*s/c.a.precision*c.errorScale;
          const miss=deviation>c.motor.width/2||errors[i]!<Math.min(.9,c.a.error*c.errorScale*s/c.a.precision);
          cost+=movement(move,{...c.motor,speed:s,hand:c.a.hand}).total;
          penalty+=miss?.35:0;misses+=Number(miss);abs+=deviation;
        });
        rows.push([f(s),f(cost/practice.length,4),f((cost+penalty)/practice.length,4),f(misses/practice.length,4),f(1000*abs/practice.length,3)]);
      }
      series=[{label:'Execution',values:rows.slice(1).map(r=>[Number(r[0]),Number(r[1])])},
        {label:'With corrective time',values:rows.slice(1).map(r=>[Number(r[0]),Number(r[2])])}];
      x='Speed factor';y='Seconds per move';notes='Gaussian placement spread grows with speed. An error adds an illustrative 0.35 s recovery.';
    }else if(selected==='cost'){
      const kinds=[...actionSamples.map(k=>k.action),'clock' as const];
      const histogram=(values:number[])=>{
        const bins=Array<number>(16).fill(0);
        values.forEach(v=>bins[Math.min(15,Math.floor(v/.15))]!++);
        return bins.map((n,i)=>[(i+.5)*.15,n/values.length*100] as [number,number]);
      };
      rows=[['Action','Mean (s)','10th percentile (s)','90th percentile (s)','Sample count']];
      series=kinds.map(action=>{
        const examples=actionSamples.find(m=>m.action===action)?.pairs;
        const sample=action==='clock'?picks.map(m=>({...m,action})):picks.map((m,i)=>{
          const pair=examples![i%examples!.length]!;
          const mirror=(s:string)=>s[0]+String(9-Number(s[1]));
          return {side:m.side, action,from:m.side==='w'?pair[0]:mirror(pair[0]),to:m.side==='w'?pair[1]:mirror(pair[1])};
        });
        const values=sample.map(m=>movement(m,{...c.motor,hand:c.a.hand,speed:c.a.speed*Math.exp(.13*gaussian(random))}).total).sort((a,b)=>a-b);
        rows.push([action,f(values.reduce((a,b)=>a+b,0)/values.length,3),f(values[Math.floor(values.length*.1)]!,3),
          f(values[Math.floor(values.length*.9)]!,3),values.length]);
        return {label:action,values:histogram(values)};
      });
      x='Execution duration (s)';y='Within-action frequency (%)';notes='Synthetic path and speed draws form the distributions. The last bin pools values above 2.25 s.';
    }else{
      const data=new FormData(form), chess=new Chess();
      chess.loadPgn(String(data.get('pgn')));
      const match=chess.history({verbose:true});
      if(!match.length)throw new Error('Provide a PGN with at least one legal move.');
      let left=0,right=0;const lc=[c.base,c.base],rc=[c.base,c.base];
      config=(['left','right'] as const).map(clock=>({...c,motor:{...c.motor,clock}}));
      rows=[['Ply','Move','Left clock execution s','Right clock execution s','Left condition mover clock s','Right condition mover clock s']];
      series=[{label:'Left clock',values:[]},{label:'Right clock',values:[]}];
      match.forEach((m,i)=>{
        const move:MoveSpec={action:actionOf(m),from:m.from,to:m.to,side:m.color};
        const profile=m.color==='w'?c.a:c.b;
        const motor={...c.motor,hand:profile.hand,speed:profile.speed};
        const l=movement(move,{...motor,clock:'left'}).total;
        const r=movement(move,{...motor,clock:'right'}).total;
        left+=l;right+=r;const j=m.color==='w'?0:1;
        const consume=(time:number,seconds:number)=>time<=seconds?0:time-seconds+c.increment;
        lc[j]=consume(lc[j]!,l);rc[j]=consume(rc[j]!,r);
        rows.push([i+1,m.san,f(l,3),f(r,3),f(lc[j]!,3),f(rc[j]!,3)]);
        series[0]!.values.push([i+1,left]);series[1]!.values.push([i+1,right]);
      });
      x='Ply in supplied game';y='Cumulative execution (s)';notes='Left and right use the same PGN, colour-specific profiles, square size and increment. The clocks include predicted execution only; a clock stays at zero after a flag.';
    }
    report={name:c.label,notes,config,results:[],rows,series,x,y,elapsed:performance.now()-t};
    showReport();headline.innerHTML=`<div><small>Paired evaluation</small><strong>${rows.length-1} rows</strong></div><div><small>Seed</small><strong>${c.seed}</strong></div>`;
    status.textContent='Computed in '+Math.round(report.elapsed)+' ms.';
  }
  function showReport(){
    if(!report)return;
    root.querySelector('#outcome-bar')?.remove();
    lineChart(figure,report.series,report.x,report.y);
    const [head,...rest]=report.rows;
    table.innerHTML=`<p class="hint">${escape(report.notes)}</p><div class="data-scroll" tabindex="0"><table><thead><tr>${head!.map(h=>`<th>${escape(h)}</th>`).join('')}</tr></thead><tbody>${rest.map(row=>`<tr>${row.map(c=>`<td>${escape(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  }
  root.querySelectorAll<HTMLButtonElement>('[data-report]').forEach(b=>b.addEventListener('click',()=>{
    if(!report){status.textContent='Run an experiment before exporting.';return;}
    if(b.dataset.report==='csv')csv(report.rows,'grandmasters-table-experiment.csv');
    else if(b.dataset.report==='json')saveFile(new Blob([JSON.stringify({model:modelVersion,...report},null,2)],{type:'application/json'}),'grandmasters-table-experiment.json');
    else if(b.dataset.report==='chart')void svgPng(figure,'grandmasters-table-chart.png');
    else exportReport(report);
  }));
  function warmStart(){monte(initial);}
  warmStart();
  return ()=>{active=false;worker?.terminate();};
}
function heatmaps(host:HTMLElement,seed:number){
  const random=rng(seed);
  const moves=Array.from({length:300},(_,i)=>sampleMove(random,i%2?'w':'b'));
  const batches=[
    {label:'Placement endpoints (synthetic frequency)',values:moves.map(m=>m.to),weight:()=>1},
    {label:'Clock reach (mean seconds by board square)',values:moves.map(m=>m.to),weight:(i:number)=>movement(moves[i]!,motorDefault).clockReach},
  ];
  host.innerHTML=batches.map(({label,values,weight},n)=>{
    const grid=Array<number>(64).fill(0),counts=Array<number>(64).fill(0);
    values.forEach((s,i)=>{const index=(8-Number(s[1]))*8+s.charCodeAt(0)-97;grid[index]!+=weight(i);counts[index]!++;});
    if(n===1)grid.forEach((v,i)=>{grid[i]=counts[i]?v/counts[i]!:0;});
    const max=Math.max(...grid);
    return `<div><h3>${label}</h3><div class="heat" role="img" aria-label="${label}">${grid.map((v,i)=>`<span title="${'abcdefgh'[i%8]}${8-Math.floor(i/8)} · ${f(v,3)}" style="--heat:${.08+v/max*.88}"></span>`).join('')}</div></div>`;
  }).join('');
}
function exportReport(report:Report){
  const canvas=document.createElement('canvas');canvas.width=1440;canvas.height=1024;
  const c=canvas.getContext('2d')!, config=report.config[0]!;
  c.fillStyle='#192923';c.fillRect(0,0,1440,1024);
  c.strokeStyle='#bc9968';c.lineWidth=2;c.strokeRect(34,34,1372,956);
  c.fillStyle='#d3ab73';c.font='19px monospace';c.fillText('THE GRANDMASTER’S TABLE  /  EXPERIMENT REPORT',72,87);
  c.font='66px Georgia';c.fillStyle='#f4e7ca';c.fillText(report.name,70,169,1300);
  c.font='26px Georgia';c.fillText(`${config.a.name} (${config.a.rating})  vs  ${config.b.name} (${config.b.rating})`,72,222,1280);
  c.font='20px monospace';c.fillStyle='#b9cac2';c.fillText(`Seed ${config.seed}  /  ${config.runs} runs per condition  /  ${config.motor.square} m squares  /  clock ${config.motor.clock}`,72,267,1296);
  c.fillText(`${config.base} s + ${config.increment} s  /  Fitts a=${config.motor.a}s, b=${config.motor.b}s/bit  /  error scale ${config.errorScale}`,72,300,1296);
  const r=report.results[0];
  if(r){
    c.fillStyle='#f3dfb9';c.fillText(`First condition: ${r.win} wins  /  ${r.draw} draws  /  ${r.loss} losses`,72,349,1260);
    c.fillText(`A score ${percent(r.score)}  /  95% sampling interval ${percent(r.scoreInterval[0])}–${percent(r.scoreInterval[1])}`,72,383,1260);
  }
  const series=report.series;
  const points=series.flatMap(s=>s.values), lowX=Math.min(...points.map(p=>p[0])), highX=Math.max(...points.map(p=>p[0])),
    highY=Math.max(1,...points.map(p=>p[1]));
  const left=120,right=1337,top=476,bottom=792;
  const bx=(x:number)=>left+(x-lowX)/Math.max(1,highX-lowX)*(right-left);
  const by=(y:number)=>bottom-y/highY*(bottom-top);
  c.font='16px monospace';c.fillStyle='#bbc9bd';
  for(let i=0;i<5;i++){
    const y=by(highY*i/4);c.strokeStyle='#526158';c.beginPath();c.moveTo(left,y);c.lineTo(right,y);c.stroke();
    c.fillText(f(highY*i/4,1),65,y+5);
  }
  c.fillText(report.y,120,452);c.fillText(report.x,120,830);
  for(const [i,s] of series.entries()){
    c.strokeStyle=s.color??['#e1b877','#95c2aa','#be93a2'][i%3]!;
    c.lineWidth=3;c.beginPath();s.values.forEach(([x,y],j)=>j?c.lineTo(bx(x),by(y)):c.moveTo(bx(x),by(y)));c.stroke();
    c.fillStyle=c.strokeStyle;c.fillText(s.label,120+(i%5)*238,853+Math.floor(i/5)*23,221);
  }
  c.fillStyle='#e7d6b7';c.font='18px Georgia';c.fillText(report.notes,72,920,1296);
  c.font='15px monospace';c.fillText(modelVersion+'  /  olgaiv39.github.io/advent-of-slop-17-sport-simulation/',72,959,1296);
  canvas.toBlob(blob=>{if(blob)saveFile(blob,'grandmasters-table-report.png');},'image/png');
}
