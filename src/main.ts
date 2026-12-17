import './style.css';
import { mountPlay } from './play';
import { methodology } from './method';

type Mode='play'|'challenge'|'physics'|'simulation'|'methodology';
const nav:[Mode,string][]=[['play','Play'],['challenge','Last 10 seconds'],['physics','Physics lab'],['simulation','Simulation']];
const isMode=(value:string):value is Mode=>[...nav.map(x=>x[0]),'methodology'].includes(value as Mode);
const app=document.querySelector<HTMLElement>('#app')!;
app.innerHTML=`
  <a class="skip" href="#workroom">Skip to the table</a>
  <header class="masthead">
    <a class="identity" href="#/play"><span class="crest" aria-hidden="true"><svg viewBox="0 0 42 46" fill="none"><path d="M21 2 38 8v22L21 43 4 30V8Z" stroke="currentColor"/><path d="m21 10-5 8 3 2-4 9h12l-4-9 3-2-5-8Zm-8 22h16" stroke="currentColor" stroke-width="1.3"/><path d="M21 5v4m0 27v4" stroke="currentColor" stroke-width=".8"/></svg></span>
    <span><h1>The Grandmaster’s Table</h1><p>The Physics of Time Pressure</p></span></a>
    <nav aria-label="Laboratory modes">${nav.map(([key,label])=>`<a href="#/${key}">${label}</a>`).join('')}</nav>
    <a class="method-link" href="#/methodology">Methodology <span aria-hidden="true">↗</span></a>
  </header>
  <main id="workroom" tabindex="-1"></main>
  <footer class="colophon"><span>THE GRANDMASTER’S TABLE</span><a href="#/methodology">Methods and sources</a></footer>`;
const room=app.querySelector<HTMLElement>('#workroom')!;
let teardown:(()=>void)|undefined;
let revision=0;
async function route(){
  const raw=location.hash.match(/^#\/([a-z]+)$/)?.[1]??'play', mode:Mode=isMode(raw)?raw:'play';
  teardown?.();teardown=undefined;
  const token=++revision;
  app.querySelectorAll<HTMLAnchorElement>('.masthead nav a,.method-link').forEach(a=>{
    if(a.hash==='#/'+mode)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');
  });
  document.body.dataset.mode=mode;room.innerHTML='';
  if(mode==='play'||mode==='challenge')teardown=mountPlay(room,mode==='challenge');
  else if(mode==='methodology')room.innerHTML=methodology;
  else {
    room.innerHTML='<p class="route-status" role="status">Opening the research desk…</p>';
    try{
      if(mode==='physics'){
        const {mountLab}=await import('./lab');
        if(token===revision)teardown=mountLab(room);
      }else{
        const {mountSimulation}=await import('./simulation');
        if(token===revision)teardown=mountSimulation(room,()=>{location.hash='#/play';});
      }
    }catch(error){if(token===revision)room.textContent='The research desk could not open. '+String(error);}
  }
  window.scrollTo(0,0);
}
app.querySelector('.skip')!.addEventListener('click',event=>{event.preventDefault();room.focus();});
window.addEventListener('hashchange',()=>void route());
void route();
