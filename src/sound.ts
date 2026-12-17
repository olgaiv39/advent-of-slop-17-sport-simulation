let engine:AudioContext|undefined;
let musicTimer:number|undefined;
export let effects=false;
export let music=false;
function context(){
  engine??=new AudioContext();
  void engine.resume().catch(()=>{});
  return engine;
}
export function audioSettings(kind:'effects'|'music',enabled:boolean){
  if(kind==='effects')effects=enabled;else music=enabled;
  if(enabled)context();
  if(music&&!musicTimer){
    const motif=[196,293.66,349.23,293.66,220,329.63,392,329.63];
    let i=0;
    musicTimer=window.setInterval(()=>{
      if(!document.hidden) tone(motif[i++%motif.length]!,.016,.65,'sine',0.0);
    },850);
  }else if(!music&&musicTimer){clearInterval(musicTimer);musicTimer=undefined;}
}
function tone(hz:number,volume:number,duration:number,type:OscillatorType,delay:number){
  const audio=context(), wave=audio.createOscillator(), gain=audio.createGain(), t=audio.currentTime+delay;
  wave.type=type; wave.frequency.value=hz;
  gain.gain.setValueAtTime(.0001,t);gain.gain.exponentialRampToValueAtTime(volume,t+.008);
  gain.gain.exponentialRampToValueAtTime(.0001,t+duration);
  wave.connect(gain);gain.connect(audio.destination);wave.start(t);wave.stop(t+duration+.012);
}
export function sound(event:'piece'|'capture'|'clock'|'warning'|'impact'){
  if(!effects)return;
  const h={piece:190,capture:137,clock:440,warning:390,impact:104}[event];
  tone(h,.055,.073,event==='warning'?'sine':'triangle',0);
  if(event==='capture'||event==='impact')tone(h*1.6,.035,.075,'sine',.032);
}
