const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { chromium } = require('playwright');

const subpath='/advent-of-slop-17-sport-simulation/';
const url=process.env.LIVE_URL||'http://127.0.0.1:4173'+subpath;
const sizes=[[1920,1080],[1440,900],[1366,768],[1280,800],[1024,768],[768,1024],[430,932],[390,844],[375,667],[844,390]];
const errors=[];
const delay=(ms)=>new Promise(resolve=>setTimeout(resolve,ms));
async function session(browser,width,height,flat=false) {
  const handheld=width<500||height<500;
  const context=await browser.newContext({viewport:{width,height},hasTouch:handheld,isMobile:width<500,reducedMotion:'reduce',acceptDownloads:true});
  const page=await context.newPage();page.setDefaultTimeout(13000);
  page.on('pageerror',err=>errors.push(err.message));
  page.on('console',message=>{if(message.type()==='error')errors.push((message.location().url||'browser')+' '+message.text());});
  page.on('response',resp=>{if(resp.url().startsWith(url)&&resp.status()>=400)errors.push(resp.url()+' '+resp.status());});
  await page.goto(url+(flat?'?flat=1':''));
  await page.locator('.board-stage .board-grid button').first().waitFor();
  return {page,context};
}
async function fit(page){
  const layout=await page.evaluate(()=>({
    viewport:document.documentElement.clientWidth, width:document.documentElement.scrollWidth,
    imageFailures:[...document.images].filter(i=>i.complete&&!i.naturalWidth).length,
  }));
  assert.ok(layout.width<=layout.viewport,JSON.stringify(layout));
  assert.equal(layout.imageFailures,0);
}
async function square(page,name) {
  const button=page.locator(`[data-square="${name}"]`);
  await button.focus();
  await page.keyboard.press('Enter');
}
async function play(page,from,to){await square(page,from);await square(page,to);}
async function screenshot(page,name){
  await page.evaluate(()=>{document.activeElement?.blur();window.scrollTo(0,0);});
  await page.mouse.move(1,1);
  await fit(page);
  await page.screenshot({path:'qa-output/'+name+'.jpg',type:'jpeg',quality:86,animations:'disabled',fullPage:name==='physics'});
}
const button=(page,name)=>page.getByRole('button',{name,exact:true});
async function openSettings(page){
  const d=page.locator('.settings-panel');
  if(await d.getAttribute('open')===null)await d.locator('summary').click();
}
async function manualAndFiles(page) {
  await openSettings(page);
  await page.locator('[name=manual]').selectOption('manual');
  await page.locator('[name=physical]').selectOption('physical');
  await button(page,'Apply and reset match').click();
  await play(page,'e2','e4');
  await page.getByText('White has moved.',{exact:false}).waitFor();
  await play(page,'e7','e5');
  assert.match(await page.locator('#ply-count').innerText(),/1 plies/i);
  await button(page,'Press White clock').click();
  await play(page,'e7','e5');
  await button(page,'Press Black clock').click();
  assert.match(await page.locator('#ply-count').innerText(),/2 plies/i);
  await page.reload();await page.getByText('2 plies',{exact:true}).waitFor();
  await page.locator('summary').filter({hasText:'Position & notation'}).click();
  const fen='7k/P7/8/8/8/8/8/K7 w - - 0 1';
  await page.locator('#notation').fill(fen);
  await button(page,'Load FEN').click();
  const f=page.waitForEvent('download');await button(page,'Export FEN').click();
  assert.equal((await fs.readFile(await (await f).path(),'utf8')).trim(),fen);
  await play(page,'a7','a8');await button(page,'Knight').click();
  assert.match(await page.locator('.move-list').innerText(),/a8=N/);
  await page.locator('#notation').fill('1. d4 d5 2. c4 e6 *');await button(page,'Load PGN').click();
  const g=page.waitForEvent('download');await button(page,'Export PGN').click();
  assert.match(await fs.readFile(await (await g).path(),'utf8'),/1\. d4 d5 2\. c4 e6/);
  await button(page,'First position').click();assert.match(await page.locator('#match-status').innerText(),/Replay/);
  await button(page,'Live position').click();
  await button(page,'Resign').click();
  await button(page,'Rematch').click();
  assert.match(await page.locator('#ply-count').innerText(),/0 plies/i);
  console.log('Manual clocks, duplicate press protection, persistence, FEN, PGN, replay and underpromotion passed.');
}
async function engine(page){
  await openSettings(page);
  await page.locator('[name=opponent]').selectOption('cpu');
  await page.locator('[name=manual]').selectOption('auto');
  await page.locator('[name=physical]').selectOption('digital');
  await button(page,'Apply and reset match').click();
  await play(page,'e2','e4');
  await page.getByText('2 plies',{exact:true}).waitFor({timeout:26000});
  await button(page,'Analyse').click();
  await page.locator('#analysis h3').filter({hasText:/Stockfish/}).waitFor({timeout:26000});
  await button(page,'Reset').click();
  await play(page,'d2','d4');
  await button(page,'Reset').click();
  await delay(350);
  assert.match(await page.locator('#ply-count').innerText(),/0 plies/i);
  console.log('Stockfish returned a legal reply, completed analysis and discarded the cancelled continuation.');
}
async function challenges(page){
  await page.getByRole('link',{name:'Last 10 seconds',exact:true}).click();
  await page.locator('#challenge-position').waitFor();
  assert.equal(await page.locator('#challenge-position option').count(),15);
  await page.locator('#challenge-position').selectOption('0');
  await screenshot(page,'challenge');
  await button(page,'Start / retry').click();
  await play(page,'g6','g7');
  assert.match(await page.locator('#match-status').innerText(),/White wins.*Checkmate/);
  assert.match(await page.locator('#objective').innerText(),/Personal best/);
  await screenshot(page,'endgame');
  for(let i=1;i<15;i++){
    await page.locator('#challenge-position').selectOption(String(i));
    assert.equal(await page.locator('.board-grid button').count(),64);
    assert.ok((await page.locator('#objective').innerText()).trim().length>20);
  }
  console.log('All 15 challenge positions opened; mate in one saved a personal best.');
}
async function certify(page){
  const file=await fs.readFile('src/challenges.ts','utf8');
  const fens=[...file.matchAll(/fen:'([^']+)'/g)].map(x=>x[1]);
  assert.equal(fens.length,15);
  const certifications=await page.evaluate(async fens=>{
    const worker=new Worker(new URL('./engine/stockfish.js',document.baseURI));
    const send=(line)=>worker.postMessage(line), scores=[];
    const until=(command,matcher)=>new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(new Error('Engine certification timed out: '+command)),22000);
      worker.onmessage=({data})=>{
        const text=String(data), value=matcher(text);
        if(value){clearTimeout(timer);resolve(value);}
      };
      send(command);
    });
    try{
      await until('uci',line=>line==='uciok');
      send('setoption name Hash value 16');
      send('setoption name Skill Level value 20');
      await until('isready',line=>line==='readyok');
      for(const fen of fens){
        let evaluation='';
        send('position fen '+fen);
        const best=await until('go nodes 140000',line=>{
          const m=line.match(/score (cp|mate) (-?\d+)/);
          if(m)evaluation=m[1]+' '+m[2];
          return line.startsWith('bestmove ')?line.split(' ')[1]:null;
        });
        scores.push({fen,evaluation,best});
      }
      return scores;
    }finally{worker.terminate();}
  },fens);
  await fs.writeFile('qa-output/challenge-verification.json',JSON.stringify(certifications,null,2));
  assert.equal(certifications[6].evaluation,'mate 2');
  assert.equal(certifications[7].evaluation,'mate 3');
  for(const item of certifications){
    const [unit,value]=item.evaluation.split(' ');
    console.log('Stockfish challenge:',item.evaluation,item.best,item.fen);
    assert.ok(Number(value)>=(unit==='mate'?1:135),JSON.stringify(item));
  }
}
async function lab(page,live=false) {
  await page.getByRole('link',{name:'Physics lab',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('#lab-status')?.textContent?.startsWith('t '),{},{timeout:20000});
  assert.equal(await page.locator('#lab-summary').evaluate(node=>getComputedStyle(node).display),'grid');
  const t=Date.now();
  await button(page,'Run trial').click();
  await page.getByText('complete in',{exact:false}).waitFor({timeout:18000});
  console.log('Physics trial browser wall time:',Date.now()-t,'ms.');
  if(live)return;
  await button(page,'Keep as reference').click();
  await page.locator('#lab-metric').selectOption('energy');
  await screenshot(page,'physics');
  const file=page.waitForEvent('download');
  await page.locator('#lab-export').click();
  const data=await fs.readFile(await(await file).path(),'utf8');
  assert.ok(data.includes('kinetic_J')&&data.split('\n').length>300);
  const count=await page.locator('#lab-scenario option').count();
  assert.equal(count,13);
  for(let i=1;i<count;i++){
    await page.locator('#lab-scenario').selectOption(String(i));
    await page.waitForFunction(()=>document.querySelector('#lab-status')?.textContent?.startsWith('t 0.000'));
    await button(page,'Single step').click();
    assert.match(await page.locator('#lab-status').innerText(),/t 0.004/);
  }
  await page.locator('#lab-scenario').selectOption({label:'Reach and press the clock'});
  await page.locator('#lab-params [name=reaction]').fill('.31');
  await button(page,'Run trial').click();
  await page.getByText('complete in',{exact:false}).waitFor({timeout:18000});
  assert.match(await page.locator('#lab-summary').innerText(),/0.31 s/);
  console.log('All 13 lab instruments opened; CSV, fixed step and the clock trial passed.');
}
async function monte(page,live=false) {
  await page.getByRole('link',{name:'Simulation',exact:true}).click();
  await page.getByText('Worker complete',{exact:false}).waitFor({timeout:42000});
  if(!live){
    await page.locator('[name=runs]').selectOption('10000');
    await button(page,'Run experiment').click();
    await button(page,'Cancel').click();
    await page.getByText('Experiment cancelled.',{exact:true}).waitFor();
    await page.locator('[name=runs]').selectOption('1000');
    await button(page,'Run experiment').click();
    await page.getByText('Worker complete',{exact:false}).waitFor({timeout:42000});
  }
  const first=await page.locator('#sim-table').innerText();
  await button(page,'Run experiment').click();
  await page.getByText('Worker complete',{exact:false}).waitFor({timeout:42000});
  assert.equal(await page.locator('#sim-table').innerText(),first);
  console.log('Monte Carlo:',await page.locator('#sim-status').innerText());
  if(!live)await screenshot(page,'monte-carlo');
  const download=page.waitForEvent('download');await button(page,'Download report PNG').click();
  const blob=await download, raw=await fs.readFile(await blob.path());
  assert.equal(raw.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  assert.equal(raw.readUInt32BE(16),1440);
  assert.equal(raw.readUInt32BE(20),1024);
  if(!live){
    await blob.saveAs('qa-output/experiment-report.png');
    const configEvent=page.waitForEvent('download');await button(page,'JSON').click();
    const config=JSON.parse(await fs.readFile(await(await configEvent).path(),'utf8'));
    assert.equal(config.config[0].seed,170026);
    const csvEvent=page.waitForEvent('download');await button(page,'CSV').click();
    assert.match(await fs.readFile(await(await csvEvent).path(),'utf8'),/Paired CI/);
    for(const id of ['placement','increment','precision','cost','pgn']){
      await page.locator(`[data-experiment="${id}"]`).click();
      await button(page,'Run experiment').click();
      await page.locator('#sim-table tbody tr').first().waitFor({timeout:42000});
    }
    await page.locator('[data-experiment=increment]').click();
    await page.locator('[name=runs]').selectOption('10000');
    await button(page,'Run experiment').click();
    await page.getByText('Worker complete',{exact:false}).waitFor({timeout:45000});
    assert.deepEqual(await page.locator('#sim-table tbody tr td:first-child').allTextContents(),['1+0','1+1','1+2','1+3','1+5']);
    console.log('10,000 runs per increment condition:',await page.locator('#sim-status').innerText());
  }
}
async function main(){
  await fs.mkdir('qa-output',{recursive:true});
  const browser=await chromium.launch({executablePath:process.env.CHROME_BIN||undefined,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  try{
    if(process.env.LIVE_URL){
      const {page,context}=await session(browser,1440,900);
      await page.locator('.board-stage.has-webgl canvas').waitFor({timeout:18000});
      await engine(page);
      await page.getByRole('link',{name:'Last 10 seconds',exact:true}).click();
      await button(page,'Start / retry').click();
      await play(page,'g6','g7');
      await page.getByText('White wins · Checkmate',{exact:true}).waitFor();
      await page.locator('summary').filter({hasText:'Position & notation'}).click();
      const pgn=page.waitForEvent('download');await button(page,'Export PGN').click();
      assert.match(await fs.readFile(await(await pgn).path(),'utf8'),/\[Result "1-0"\]/);
      await lab(page,true);
      await monte(page,true);
      await page.goBack();
      await page.getByRole('heading',{name:'Physics lab',exact:true}).waitFor();
      assert.deepEqual(errors,[]);
      await context.close();
      console.log('Live site: WebGL, chess moves, Stockfish, seeded experiment and report download passed.');
      return;
    }
    for(const [w,h] of sizes){
      const {page,context}=await session(browser,w,h);
      await page.locator('.board-stage.has-webgl canvas').waitFor({timeout:18000});
      const canvasReady=await page.evaluate(()=>Math.round(performance.now()));
      await delay(240);await fit(page);
      assert.equal(await page.locator('advent-badge').getAttribute('day'),'17');
      if(w===1440){
        await screenshot(page,'desktop');
        const measurement=await page.evaluate(()=>({
          observedAtMs:Math.round(performance.now()),
          resources:performance.getEntriesByType('resource').map(e=>[new URL(e.name).pathname,e.transferSize]),
        }));
        const cdp=await context.newCDPSession(page);
        const heap=await cdp.send('Runtime.getHeapUsage');
        console.log('Desktop resource observation:',JSON.stringify({...measurement,firstCanvasReadyMs:canvasReady,usedJsHeapBytes:heap.usedSize}));
        await cdp.detach();
        await page.locator('advent-badge').getByRole('button',{name:'Share'}).click();
        await page.locator('advent-badge').getByRole('link',{name:'LinkedIn'}).waitFor();
        await page.keyboard.press('Escape');
        await page.locator('[data-camera]').selectOption('player');
        const pace=await page.evaluate(()=>new Promise(resolve=>{
          const frames=[];let before=performance.now();
          function frame(now){frames.push(now-before);before=now;if(frames.length<20)requestAnimationFrame(frame);else resolve(frames);}
          requestAnimationFrame(frame);
        }));
        console.log('Software WebGL/UI frame interval (20 rAFs):',Math.round(pace.reduce((a,b)=>a+b)/pace.length),'ms mean');
        await delay(400);await screenshot(page,'player');
        await page.locator('[data-camera]').selectOption('overhead');await delay(450);await screenshot(page,'overhead');
        await page.locator('[data-camera]').selectOption('cinematic');
      }
      if(w===390)await screenshot(page,'mobile');
      if(w===390||w===1440){
        await button(page,'2D board').click();
        if(w===390){
          await page.locator('[data-square=e2]').tap();await page.locator('[data-square=e4]').tap();
        }else{
          const a=await page.locator('[data-square=e2]').boundingBox(), b=await page.locator('[data-square=e4]').boundingBox();
          await page.mouse.move(a.x+a.width/2,a.y+a.height/2);await page.mouse.down();
          await page.mouse.move(b.x+b.width/2,b.y+b.height/2,{steps:10});await page.mouse.up();
        }
      } else if(w===1280){
        await page.locator('[data-camera]').selectOption('overhead');
        await delay(350);
        const box=await page.locator('.board-canvas').boundingBox();
        const scale=box.height/(2*15.55*Math.tan(Math.PI/10));
        async function raycast(name,worldX,worldZ){
          const canvas=page.locator('.board-canvas');
          const startX=box.x+box.width/2+worldX*scale, startY=box.y+box.height/2+worldZ*scale;
          const offsets=[0,-8,8,-17,17,-29,29,-45,45];
          for(const y of offsets)for(const x of offsets){
            await page.mouse.move(startX+x,startY+y);
            const title=await canvas.getAttribute('title');
            if(title==='Square '+name){await page.mouse.click(startX+x,startY+y);return;}
          }
          assert.fail('No visible WebGL hit target for '+name);
        }
        await raycast('e2',.5,2.5);
        assert.ok(await page.locator('[data-square=e2].selected').count());
        await raycast('e4',.5,.5);
        console.log('Overhead WebGL raycasting matched e2 and e4.');
      } else await play(page,'e2','e4');
      assert.match(await page.locator('#ply-count').innerText(),/1 plies/i);
      await context.close();
      console.log('Viewport passed',w,h);
    }
    const fallback=await session(browser,390,844,true);
    assert.match(await fallback.page.locator('.render-mode').innerText(),/2D/);
    await play(fallback.page,'e2','e4');await fallback.context.close();
    const desktop=await session(browser,1440,900);
    await manualAndFiles(desktop.page);
    await engine(desktop.page);
    await challenges(desktop.page);
    await certify(desktop.page);
    await lab(desktop.page);
    await monte(desktop.page);
    await desktop.context.close();
    const preview=await session(browser,1200,630);
    await preview.page.locator('.board-stage.has-webgl canvas').waitFor();
    for(const [from,to] of [['e2','e4'],['e7','e5'],['g1','f3'],['b8','c6'],['f1','b5'],['a7','a6']])await play(preview.page,from,to);
    await preview.page.evaluate(()=>document.activeElement?.blur());
    await delay(500);
    await preview.page.screenshot({path:'public/preview.png',animations:'disabled'});
    const timing=await preview.page.evaluate(()=>performance.getEntriesByType('resource').map(e=>[new URL(e.name).pathname,e.transferSize,Math.round(e.duration)]));
    console.log('Preview 1200 × 630; resource timing',JSON.stringify(timing));
    assert.deepEqual(errors,[]);
    await preview.context.close();
  }finally{await browser.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
