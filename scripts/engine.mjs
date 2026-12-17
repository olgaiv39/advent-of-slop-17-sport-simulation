import { copyFile, mkdir, readdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const root = dirname(require.resolve('stockfish/package.json'));
const release = '17.1';
const binaries = join(root, 'src');
const directories = [binaries, join(root, 'bin')];
const output = new URL('../public/engine/', import.meta.url);
await mkdir(output, { recursive: true });
for (const directory of directories) {
  const files = await readdir(directory).catch(() => []);
  const single = files.find(file => file.includes(release) && file.includes('lite-single') && file.endsWith('.js'));
  if (!single) continue;
  const stem = single.slice(0, -3);
  const related = files.filter(file => file.startsWith(stem) && file.endsWith('.wasm'));
  if (related.length !== 1 || related[0] !== stem + '.wasm') {
    throw new Error('Expected the unsplit Stockfish lite-single Wasm build');
  }
  await copyFile(join(directory, single), new URL('stockfish.js', output));
  await copyFile(join(directory, related[0]), new URL('stockfish.wasm', output));
  const license = (await readdir(root)).find(file => /^(copying|license)(\.txt)?$/i.test(file));
  if (!license) throw new Error('Stockfish GPL notice unavailable');
  await copyFile(join(root, license), new URL('COPYING.txt', output));
  console.log('Prepared locally hosted Stockfish engine:', single, related[0]);
  process.exit(0);
}
throw new Error('Could not locate the pinned Stockfish lite-single build in the npm package');
