export const escape=(value:unknown)=>String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
export function saveFile(blob:Blob,name:string){
  const href=URL.createObjectURL(blob);
  const a=document.createElement('a');a.href=href;a.download=name;document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(href),2500);
}
export function csv(rows:unknown[][],name:string){
  const content=rows.map(row=>row.map(cell=>'"'+String(cell??'').replaceAll('"','""')+'"').join(',')).join('\n');
  saveFile(new Blob([content],{type:'text/csv;charset=utf-8'}),name);
}
type Pair=[number,number];
export interface Series {label:string; values:Pair[]; color?:string}
export function lineChart(host:HTMLElement, series:Series[], xName:string,yName:string){
  const pts=series.flatMap(s=>s.values).filter(([x,y])=>Number.isFinite(x)&&Number.isFinite(y));
  if(!pts.length){host.textContent='Run an experiment to plot its measurements.';return;}
  const loX=Math.min(...pts.map(p=>p[0])),hiX=Math.max(...pts.map(p=>p[0]))||1;
  const loY=Math.min(0,...pts.map(p=>p[1])),maximum=Math.max(...pts.map(p=>p[1]));
  const hiY=maximum===loY?loY+1:maximum;
  const width=640,height=249,left=66,right=612,top=18,bottom=195;
  const x=(value:number)=>left+(value-loX)/((hiX-loX)||1)*(right-left);
  const y=(value:number)=>bottom-(value-loY)/(hiY-loY)*(bottom-top);
  const fmt=(n:number)=>Math.abs(n)<.01&&n!==0?n.toExponential(1):Number(n.toPrecision(3)).toString();
  const ticks=Array.from({length:5},(_,i)=>i/4);
  const paths=series.map((data,i)=>{
    const points=data.values.filter(([x,y])=>Number.isFinite(x)&&Number.isFinite(y));
    return '<path d="'+points.map(([a,b],j)=>(j?'L':'M')+x(a).toFixed(2)+' '+y(b).toFixed(2)).join(' ')+
      '" stroke="'+(data.color??(i?'#86b1a1':'#d7ad72'))+'" fill="none" stroke-width="2.4" vector-effect="non-scaling-stroke"/>';
  }).join('');
  host.innerHTML=`<svg class="chart-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escape(yName)} against ${escape(xName)}. ${series.map(s=>escape(s.label)).join(', ')}">
    ${ticks.map(f=>`<line x1="${left}" y1="${y(loY+f*(hiY-loY))}" x2="${right}" y2="${y(loY+f*(hiY-loY))}" stroke="#3b5046"/><text x="${left-7}" y="${y(loY+f*(hiY-loY))+4}" text-anchor="end">${fmt(loY+f*(hiY-loY))}</text><text x="${x(loX+f*(hiX-loX))}" y="${bottom+19}" text-anchor="middle">${fmt(loX+f*(hiX-loX))}</text>`).join('')}
    <text x="339" y="238" text-anchor="middle">${escape(xName)}</text><text transform="translate(15 108) rotate(-90)" text-anchor="middle">${escape(yName)}</text>${paths}
    <line data-pointer x1="0" x2="0" y1="${top}" y2="${bottom}" stroke="#e8d1a1" opacity="0"/>
  </svg><div class="chart-key">${series.map((s,i)=>`<span style="--series:${s.color??(i?'#86b1a1':'#d7ad72')}">${escape(s.label)}</span>`).join('')}</div>
  <output class="chart-readout" aria-live="polite">${escape(yName)} · ${fmt(loY)} to ${fmt(hiY)}</output>`;
  const svg=host.querySelector('svg')!, marker=svg.querySelector('[data-pointer]')!, output=host.querySelector('output')!;
  svg.addEventListener('pointermove',event=>{
    const rect=svg.getBoundingClientRect(), fraction=Math.max(0,Math.min(1,((event.clientX-rect.left)/rect.width*width-left)/(right-left)));
    const value=loX+(hiX-loX)*fraction;
    marker.setAttribute('x1',String(x(value)));marker.setAttribute('x2',String(x(value)));marker.setAttribute('opacity','1');
    output.textContent=fmt(value)+' '+xName+' · '+series.map(s=>{
      const nearest=s.values.reduce<Pair|undefined>((best,p)=>!best||Math.abs(p[0]-value)<Math.abs(best[0]-value)?p:best,undefined);
      return s.label+' '+(nearest?fmt(nearest[1]):'—');
    }).join(' / ');
  });
  svg.addEventListener('pointerleave',()=>marker.setAttribute('opacity','0'));
}
export async function svgPng(host:HTMLElement,name:string){
  const svg=host.querySelector('svg');
  if(!svg) return;
  const copy=svg.cloneNode(true) as SVGElement;
  copy.setAttribute('xmlns','http://www.w3.org/2000/svg');
  copy.setAttribute('width','1280');copy.setAttribute('height','498');
  copy.querySelectorAll('text').forEach(t=>{t.setAttribute('fill','#f2e7d2');t.setAttribute('font-family','monospace');t.setAttribute('font-size','12');});
  const data=new XMLSerializer().serializeToString(copy);
  const href=URL.createObjectURL(new Blob([data],{type:'image/svg+xml;charset=utf-8'}));
  try{
    const img=new Image();img.src=href;await img.decode();
    const canvas=document.createElement('canvas');canvas.width=1280;canvas.height=498;
    const c=canvas.getContext('2d')!;c.fillStyle='#192823';c.fillRect(0,0,1280,498);c.drawImage(img,0,0);
    canvas.toBlob(blob=>{if(blob)saveFile(blob,name);},'image/png');
  }finally{URL.revokeObjectURL(href);}
}
