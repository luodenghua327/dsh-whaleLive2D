// 把正面需要的图片和运行时内联。离线文件不需要本地服务器。
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { puppetFiles } from '../runtime/whale-puppet.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = path => readFile(resolve(root,path),'utf8');
const idx = process.argv.indexOf('--out');
const target = idx>=0 ? resolve(process.argv[idx+1]) : resolve(root,'demo/待机与补画.html');
const model = JSON.parse(await read('runtime/model.json'));
const { label, set } = model.views.front;
model.views = {front: {label,set,puppet:true}};
delete model.sequences;
delete model.motions.spin;
const images = {};
for (const file of puppetFiles(model)) {
  const png = await readFile(resolve(root,'assets',file));
  images[file] = 'data:image/png;base64,' + png.toString('base64');
}
// transform-bounds 必须在 controller 之前内联（controller 用它的 normalizeTransform / TRANSFORM_SPEC）。
// 内联后所有文件共用一个模块作用域：transform-bounds 的 clamp 与 runtime/idle-pose.mjs 的 clamp 同名，
// 故仅在内联副本里把前者改名为 clampTransform（源文件导出名保持 clamp，desktop/stage.mjs 等照常 import）。
const files = ['src/pose-sequence.mjs','src/transform-bounds.mjs','src/controller.mjs','runtime/idle-pose.mjs',
  'runtime/idle-rig.mjs','runtime/head-press.mjs','runtime/grip.mjs','runtime/motion-playback.mjs',
  'runtime/whale-puppet.mjs','demo/idle.mjs'];
const code = (await Promise.all(files.map(async (f) => {
  let s = await read(f);
  s = s.replace(/^import .*?;\s*$/gm,'').replace(/^export /gm,'');
  if (f === 'src/transform-bounds.mjs') s = s.replace(/\bclamp\b/g,'clampTransform');
  return s;
}))).join('\n');
const data = JSON.stringify({model,images}).replaceAll('<','\\u003c');
const css = await read('demo/idle.css');
const html = (await read('demo/idle.html'))
  .replace('<link rel="stylesheet" href="./idle.css">',()=>'<style>\n'+css+'\n</style>')
  .replace('<script type="module" src="./idle.mjs"></script>',()=>'<script type="module">\nwindow.WHALE_IDLE='+data+';\n'+code+'\n</script>');
await writeFile(target,html);
console.log('已生成',target);
