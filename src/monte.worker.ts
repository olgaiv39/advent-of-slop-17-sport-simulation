import { aggregate, boundedMeanInterval, simulate, type Experiment, type Match } from './statistics';

self.addEventListener('message', (message:MessageEvent<Experiment[]>)=>{
  const configs=message.data, results=[];
  let completed=0;
  const total=configs.reduce((sum,c)=>sum+c.runs,0);
  const pairwise:{mean:number; interval:[number,number]}[]=[];
  let reference:Match[]|undefined;
  const started=performance.now();
  for(const config of configs){
    const rows:Match[]=[];
    for(let i=0;i<config.runs;i++){
      rows.push(simulate(config,i));completed++;
      if(completed%100===0) self.postMessage({kind:'progress',completed,total});
    }
    if(reference){
      const difference=rows.map((r,i)=>r.score-reference![i]!.score);
      const mean=difference.reduce((a,b)=>a+b,0)/difference.length;
      pairwise.push({mean,interval:boundedMeanInterval(mean,difference.length,-1,1)});
    } else reference=rows;
    results.push(aggregate(rows));
  }
  self.postMessage({kind:'results',results,pairwise,milliseconds:performance.now()-started});
});
