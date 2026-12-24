import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';

const digest = value => createHash('sha256').update(value).digest('hex');
const config = JSON.parse(await readFile('.github/ci.json', 'utf8'));
const manifest = 'ci-release.json';

function attributes(tag) {
  return Object.fromEntries([...tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)]
    .map(([,name,double,single]) => [name.toLowerCase(),double ?? single]));
}

async function verifyBuild(origin, release) {
  assert.match(release,/^[a-f0-9]{40}$/);
  const root = resolve('dist');
  const html = await readFile(resolve(root,'index.html'),'utf8');
  assert.match(html, /<title>[^<]+<\/title>/i, 'Missing document title');
  assert.ok(!html.includes('%VITE_SITE_URL%'), 'Vite site URL was not resolved');
  const badge = attributes(html.match(/<advent-badge\b[^>]*>/i)?.[0] ?? '');
  assert.equal(Number(badge.day), config.day, 'Missing or incorrect Advent badge');
  assert.ok(badge.name,'Missing badge name');

  const assets = new Set(['index.html','preview.png',...(config.requiredAssets ?? [])]);
  const canonical = new URL(origin);
  const tagPattern = /<(script|link|img|source|video|audio)\b[^>]*>/gi;
  for (const [tag,kind] of html.matchAll(tagPattern)) {
    const attr = attributes(tag);
    const ref = attr.src ?? attr.poster ??
      (kind.toLowerCase()==='link' && /stylesheet|modulepreload|preload|icon/.test(attr.rel ?? '') ? attr.href : undefined);
    if (!ref || ref.startsWith('#') || /^(data|blob):/.test(ref)) continue;
    const url = new URL(ref,canonical);
    if (url.origin !== canonical.origin) continue;
    assert.ok(url.pathname.startsWith(canonical.pathname), `Local asset escapes the Pages subpath: ${ref}`);
    const path = decodeURIComponent(url.pathname.slice(canonical.pathname.length));
    if (path) assets.add(path);
  }
  assert.ok([...assets].some(file=>/\.(?:m?js)$/.test(file)), 'Missing compiled JavaScript entry');
  const entries = {};
  for (const file of assets) {
    const source = resolve(root,file);
    assert.ok(source.startsWith(root+sep),`Invalid manifest path: ${file}`);
    const data = await readFile(source);
    assert.ok(data.length,`Empty build asset: ${file}`);
    entries[file] = digest(data);
    if(file==='preview.png'){
      assert.equal(data.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
      assert.deepEqual([data.readUInt32BE(16),data.readUInt32BE(20)],config.preview ?? [1200,630]);
    }
  }
  await writeFile(resolve(root,manifest),JSON.stringify({release,day:config.day,assets:entries},null,2)+'\n');
  console.log(`Verified ${assets.size} build artifacts for Day ${config.day} at ${release}`);
}

async function fetchFile(base, file) {
  const url = new URL(file,base);
  assert.ok(url.href.startsWith(base.href),`Unexpected release asset: ${file}`);
  const response = await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(8000)});
  assert.ok(response.ok,`${file}: HTTP ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}

async function verifyPublished(origin, release, production) {
  const base = new URL(origin.replace(/\/$/,'')+'/');
  if(production)assert.equal(base.href,config.site,'Unexpected publication URL');
  let error;
  for(let attempt=1;attempt<=10;attempt++){
    try {
      const current = JSON.parse(await fetchFile(base,manifest+'?revision='+release));
      assert.equal(current.release,release,'Pages is still serving a different revision');
      assert.equal(current.day,config.day,'Unexpected published Advent day');
      assert.ok(current.assets['index.html'] && current.assets['preview.png'],'Incomplete release manifest');
      const home = await fetchFile(base,'');
      assert.equal(digest(home),current.assets['index.html'],'Root HTML has not propagated');
      const files = Object.entries(current.assets);
      for(let index=0;index<files.length;index+=5){
        await Promise.all(files.slice(index,index+5).map(async([file,expected])=>{
          assert.equal(digest(await fetchFile(base,file)),expected,`Published asset bytes differ: ${file}`);
        }));
      }
      console.log(`Verified deployed revision ${release} with ${files.length} matching assets at ${base}`);
      return;
    } catch (problem) {
      error = problem;
      console.log(`Verification attempt ${attempt}/10: ${problem.message}`);
      if(attempt<10) await new Promise(done=>setTimeout(done,7000));
    }
  }
  throw new Error('Deployment reported success but the live verification did not converge',{cause:error});
}

const [mode,origin,release] = process.argv.slice(2);
assert.ok(origin && release && ['build','served','published'].includes(mode),'Usage: node scripts/verify-site.mjs build|served|published base-url revision');
if(mode==='build') await verifyBuild(origin.replace(/\/$/,'')+'/',release);
else await verifyPublished(origin,release,mode==='published');
