const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { chromium } = require('playwright');

const config = require('../.github/ci.json');
const base = new URL(process.argv[2]);
const out = 'qa-output';
const errors = [];

async function run(browser, viewport, touch) {
  const context = await browser.newContext({viewport,hasTouch:touch,isMobile:touch,reducedMotion:'reduce'});
  const page = await context.newPage();
  page.setDefaultTimeout(9000);
  const local = url => url.startsWith(base.origin+'/');
  page.on('pageerror',error=>errors.push(error.message));
  page.on('response',response=>{
    if(local(response.url())&&response.status()>=400&&!response.url().endsWith('/favicon.ico')){
      errors.push(`${response.status()} ${response.url()}`);
    }
  });
  page.on('requestfailed',request=>{
    if(local(request.url())&&!request.failure()?.errorText.includes('ERR_ABORTED')){
      errors.push(`${request.failure()?.errorText} ${request.url()}`);
    }
  });
  try {
    assert.ok((await page.goto(base.href)).ok());
    await page.waitForFunction(()=>customElements.get('advent-badge')!==undefined);
    assert.equal(Number(await page.locator('advent-badge').getAttribute('day')),config.day);
    assert.ok((await page.title()).trim());
    if(config.ready)await page.locator(config.ready).first().waitFor({state:'visible'});
    if(config.journey)await require('./ci-journey.cjs')({page,touch,assert,base});
    await page.waitForLoadState('networkidle');
    if(config.profile!=='BASIC'){
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),
        `Horizontal overflow at ${viewport.width} × ${viewport.height}`);
    }
    await page.screenshot({path:`${out}/viewport-${viewport.width}.png`});
    assert.deepEqual(errors,[]);
  } catch(error) {
    await page.screenshot({path:`${out}/failure-${viewport.width}.png`}).catch(()=>undefined);
    throw error;
  } finally {await context.close();}
}

(async()=>{
  await fs.mkdir(out,{recursive:true});
  const browser = await chromium.launch({executablePath:process.env.CHROME_BIN || undefined});
  try {
    await run(browser,{width:1440,height:900},false);
    if(config.profile!=='BASIC')await run(browser,{width:390,height:844},true);
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
