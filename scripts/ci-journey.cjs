const key='grandmasters-table-save-v1';

module.exports=async({page,touch,assert,base})=>{
  await page.addInitScript(()=>{
    window.clockControl={steady:100,wallOffset:0};
    Object.defineProperty(performance,'now',{value:()=>window.clockControl.steady});
    Date.now=()=>1800000000000+window.clockControl.steady+window.clockControl.wallOffset;
  });
  const control=async(steady,wallOffset=0)=>page.evaluate(
    value=>Object.assign(window.clockControl,value),{steady,wallOffset});
  const press=selector=>touch?page.locator(selector).tap():page.locator(selector).click();
  const goto=route=>page.goto(new URL('?flat=1#/'+route,base).href);
  const read=()=>page.evaluate(key=>JSON.parse(localStorage.getItem(key)),key);
  const checkpoint=()=>page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pagehide')));
  const setup=(base,increment,mode)=>page.evaluate(([seconds,add,manual])=>{
    document.querySelector('[name=control]').value='Custom';
    document.querySelector('[name=base]').value=seconds;
    document.querySelector('[name=increment]').value=add;
    document.querySelector('[name=manual]').value=manual?'manual':'auto';
    document.querySelector('#match-config').requestSubmit();
  },[base,increment,mode]);
  const move=value=>page.evaluate(value=>{
    document.querySelector('#move-text').value=value;
    document.querySelector('#keyboard-move').requestSubmit();
  },value);
  await goto('play');
  await press('[data-start]');
  await control(175,3600000);
  // A move and its increment settle the exact elapsed time through the production controller.
  await move('e2e4');
  await checkpoint();
  const moved=await read();
  assert.equal(moved.result,null);
  assert.deepEqual([moved.white,moved.black],[181925,180000]);
  await control(475,-3600000);
  await checkpoint();
  assert.deepEqual([(await read()).white,(await read()).black],[181925,179700]);

  await setup(1,1,true);
  await press('[data-start]');
  const boundary=await page.evaluate(key=>{
    window.clockControl.steady=1474;
    document.querySelector('#move-text').value='e2e4';
    document.querySelector('#keyboard-move').requestSubmit();
    const before=JSON.parse(localStorage.getItem(key));
    // Dispatch Space in the same task as the exact deadline. No interval callback can
    // update the UI or persist the result before the keyboard action does.
    window.clockControl.steady=1475;
    document.body.dispatchEvent(new KeyboardEvent('keydown',{code:'Space',bubbles:true,cancelable:true}));
    return {before,after:JSON.parse(localStorage.getItem(key)),status:document.querySelector('#match-status').textContent};
  },key);
  assert.equal(boundary.before.white,1);
  assert.equal(boundary.before.awaiting,true);
  assert.deepEqual(boundary.after.result,{winner:'b',reason:'Time expired'});
  assert.deepEqual([boundary.after.white,boundary.after.black],[0,1000]);
  assert.match(boundary.status,/Black wins · Time expired/);

  await setup(20,1,true);
  await control(2000);
  await press('[data-start]');
  await control(2400);
  await move('e2e4');
  await control(2520,10000);
  await press('[data-pause]');
  await control(13000,20000);
  await press('[data-pause]');
  await control(13100,20000);
  await checkpoint();
  assert.equal((await read()).white,19380);
  await page.reload();
  await page.locator('[data-start]:enabled').waitFor();
  await control(8000,-3600000);
  await press('[data-start]');
  await control(8200,3600000);
  await press('[data-clock=w]');
  const restored=await read();
  assert.equal(restored.white,20180);
  assert.equal(restored.black,20000);
  assert.equal(restored.turns[0].clockMs,420);
  assert.equal(restored.awaiting,false);

  await goto('challenge');
  assert.equal(await page.locator('#challenge-position option').count(),15);
  await press('[data-retry]');
  const starting=await page.evaluate(()=>window.clockControl.steady);
  await control(starting+9999,86400000);
  await move('g6g7');
  assert.match(await page.locator('#match-status').textContent(),/White wins · Checkmate/);
  const best=await page.evaluate(()=>JSON.parse(localStorage.getItem('grandmasters-table-best-v1')));
  assert.equal(best['0:10'],1);
  if(!touch){
    const workerPage=await page.context().newPage();
    try{await module.exports.workerTiming({page:workerPage,assert,base});}
    finally{await workerPage.close();}
  }
};

module.exports.workerTiming=async({page,assert,base})=>{
  await page.addInitScript(()=>{
    window.workerFixture={steady:100,instance:null,delayed:[]};
    Object.defineProperty(performance,'now',{value:()=>window.workerFixture.steady});
    class ControlledUci {
      constructor(){window.workerFixture.instance=this;}
      postMessage(message){
        if(message==='uci')queueMicrotask(()=>this.onmessage({data:'uciok'}));
        if(message==='isready')queueMicrotask(()=>this.onmessage({data:'readyok'}));
        if(message.startsWith('go '))this.pending=true;
      }
      terminate(){this.terminated=true;}
    }
    const original=window.Worker;
    window.Worker=function(url,...args){
      return String(url).endsWith('/engine/stockfish.js')?new ControlledUci():new original(url,...args);
    };
    const timer=window.setTimeout.bind(window);
    window.setTimeout=(callback,delay,...args)=>{
      if(delay===95){window.workerFixture.delayed.push(()=>callback(...args));return 0;}
      return timer(callback,delay,...args);
    };
  });
  const start=async()=>{
    await page.locator('[data-start]').click();
    await page.waitForFunction(()=>window.workerFixture.instance?.pending);
  };
  const emit=()=>page.evaluate(()=>{
    const worker=window.workerFixture.instance;
    worker.pending=false;
    worker.onmessage({data:'bestmove e2e4'});
  });
  const delayed=()=>page.waitForFunction(()=>window.workerFixture.delayed.length===1);
  const settle=()=>page.evaluate(key=>{
    window.workerFixture.delayed.shift()();
    window.dispatchEvent(new PageTransitionEvent('pagehide'));
    return JSON.parse(localStorage.getItem(key));
  },key);
  await page.goto(new URL('?flat=1#/play',base).href);
  await page.evaluate(()=>{
    document.querySelector('[name=opponent]').value='cpu';
    document.querySelector('[name=color]').value='b';
    document.querySelector('[name=control]').value='Custom';
    document.querySelector('[name=base]').value=1;
    document.querySelector('[name=increment]').value=0;
    document.querySelector('#match-config').requestSubmit();
  });
  await start();
  await emit();
  await delayed();
  await page.locator('[data-reset]').click();
  const reset=await settle();
  assert.equal(reset.turns.length,0);
  assert.deepEqual([reset.white,reset.black],[1000,1000]);
  assert.equal(reset.result,null);

  await start();
  await emit();
  await delayed();
  // Deliver the queued continuation before the next timer's timeout check.
  const expired=await page.evaluate(key=>{
    window.workerFixture.steady=1100;
    window.workerFixture.delayed.shift()();
    return JSON.parse(localStorage.getItem(key));
  },key);
  assert.equal(expired.turns.length,0);
  assert.equal(expired.black,1000);
  assert.deepEqual(expired.result,{winner:'b',reason:'Time expired'});
  assert.match(await page.locator('#match-status').textContent(),/Black wins · Time expired/);
};
