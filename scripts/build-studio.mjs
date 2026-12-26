// Build a double-clickable local studio without a dev server or network access.
// Embed only the 11 existing PNGs, so file:// also permits canvas exports.
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = path => readFile(resolve(root, path), 'utf8');
const out = process.argv.indexOf('--out');
const target = out >= 0 ? resolve(process.argv[out+1]) : resolve(root, 'demo/姿态动画室.html');
const model = JSON.parse(await read('runtime/model.json'));
const bundle = { showcase: JSON.parse(await read('demo/sequences/showcase.json')), model: { views: model.views, sequences: model.sequences }, images: {} };
for (const [id,view] of Object.entries(model.views)) {
  const data = await readFile(resolve(root,'assets',view.file));
  bundle.images[id] = 'data:image/png;base64,' + data.toString('base64');
}
const source = await read('demo/studio.html');
const css = await read('demo/studio.css');
const core = (await read('src/pose-sequence.mjs')).replace(/^export /gm, '');
const ui = (await read('demo/studio.mjs')).replace(/^import .*?;\s*/,'');
const script = `window.WHALE_POSES=${JSON.stringify(bundle).replaceAll('<','\\u003c')};\n${core}\n${ui}`;
const html = source.replace('<link rel="stylesheet" href="./studio.css">',()=>'<style>\n'+css+'\n</style>')
  .replace('<script type="module" src="./studio.mjs"></script>',()=>'<script type="module">\n'+script+'\n</script>');
await writeFile(target,html);
console.log('已生成',target);
