import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';
import { createWhaleLive2d, startBridge } from '../src/index.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

function client(args = []) {
  const p = spawn(process.execPath, [join(ROOT, 'mcp/server.mjs'), ...args], { stdio: ['pipe', 'pipe', 'inherit'] });
  const rl = createInterface({ input: p.stdout });
  const pending = new Map();
  rl.on('line', (l) => { const m = JSON.parse(l); pending.get(m.id)?.(m); pending.delete(m.id); });
  let id = 0;
  return {
    rpc(method, params) { const i = ++id; p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: i, method, params }) + '\n'); return new Promise((r) => pending.set(i, r)); },
    notify(method) { p.stdin.write(JSON.stringify({ jsonrpc: '2.0', method }) + '\n'); },
    raw(s) { p.stdin.write(s + '\n'); },
    close() { p.kill(); },
  };
}

test('MCP：初始化、工具列表、列出表情与两套视角', async t => {
  const c = client();
  t.after(() => c.close());
  const init = await c.rpc('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 't', version: '0' } });
  assert.equal(init.result.protocolVersion, '2025-03-26');
  c.notify('notifications/initialized');
  const tools = (await c.rpc('tools/list')).result.tools.map((t) => t.name);
  assert.deepEqual(tools.sort(), ['whale_get_state', 'whale_invoke', 'whale_list', 'whale_nudge_transform', 'whale_play_motion', 'whale_play_sequence', 'whale_reset_appearance', 'whale_reset_transform', 'whale_set_dock', 'whale_set_expression', 'whale_set_opacity', 'whale_set_size', 'whale_set_transform', 'whale_set_view']);
  const list = (await c.rpc('tools/call', { name: 'whale_list', arguments: {} })).result.structuredContent;
  assert.equal(list.expressions.length, 12);
  assert.equal(list.sequences.length, 6);
  assert.equal(list.views.filter((v) => v.set === 'large_angle').length, 4);
  assert.equal(list.views.filter((v) => v.set === 'turnaround').length, 6);
});

test('MCP：切换新增表情、大角度视角、转身视角，错误可见', async () => {
  const c = client();
  let r = (await c.rpc('tools/call', { name: 'whale_set_expression', arguments: { name: 'angry' } })).result;
  assert.equal(r.structuredContent.expression, 'angry');
  r = (await c.rpc('tools/call', { name: 'whale_set_view', arguments: { name: 'angle_turn_left_face_viewer' } })).result;
  assert.equal(r.structuredContent.viewSet, 'large_angle');
  r = (await c.rpc('tools/call', { name: 'whale_invoke', arguments: { method: 'setView', args: { name: 'turn_back' } } })).result;
  assert.equal(r.structuredContent.viewSet, 'turnaround');
  r = (await c.rpc('tools/call', { name: 'whale_play_motion', arguments: { name: 'spin' } })).result;
  assert.equal(r.structuredContent.motion.name, 'spin');
  r = (await c.rpc('tools/call', { name: 'whale_get_state', arguments: {} })).result;
  assert.equal(r.structuredContent.view, 'turn_back');
  const bad = (await c.rpc('tools/call', { name: 'whale_set_view', arguments: { name: 'nope' } })).result;
  assert.equal(bad.isError, true);
  const unknown = await c.rpc('no/such');
  assert.equal(unknown.error.code, -32601);
  c.close();
});

test('MCP --bridge：与插件控制桥共享状态', async t => {
  const api = createWhaleLive2d();
  const b = await startBridge(api, { port: 0 });
  const c = client(['--bridge', b.url]);
  t.after(() => { c.close(); b.close(); });
  await c.rpc('tools/call', { name: 'whale_set_view', arguments: { name: 'turn_side_left' } });
  await c.rpc('tools/call', { name: 'whale_set_expression', arguments: { name: 'shy' } });
  assert.equal(api.getState().view, 'turn_side_left');
  assert.equal(api.getState().expression, 'shy');
  api.invoke('setView', { name: 'angle_look_down' });
  const s = (await c.rpc('tools/call', { name: 'whale_get_state', arguments: {} })).result.structuredContent;
  assert.equal(s.view, 'angle_look_down');
  const seq = (await c.rpc('tools/call', { name: 'whale_play_sequence', arguments: { preset: 'tumble' } })).result;
  assert.equal(seq.structuredContent.sequence.playing, true);
  assert.equal(api.getState().sequence.clip.name, '空中翻转');
  const { clip } = seq.structuredContent.sequence;
  assert.equal(clip.idlePreset, 'tumble');
  assert.equal(clip.frames[0].scale, 1);
  assert.equal(clip.frames.at(-1).scale, 1);
  assert.equal(clip.frames.at(-1).rotation, 360);
  api.pauseSequence();
  api.seekSequence(900);
  const paused = (await c.rpc('tools/call', { name: 'whale_get_state', arguments: {} })).result;
  assert.equal(paused.structuredContent.sequence.position, 900);
  assert.equal(paused.structuredContent.sequence.playing, false);
  await c.rpc('tools/call', { name: 'whale_invoke', arguments: { method: 'stopSequence' } });
  assert.equal(api.getState().sequence, null);
  const bad = (await c.rpc('tools/call', { name: 'whale_set_expression', arguments: { name: 'xx' } })).result;
  assert.equal(bad.isError, true);
  assert.match(bad.content[0].text, /unknown_expression/);
  // 整体图像实时位移/旋转：MCP → 桥 → 控制器状态
  const tf = (await c.rpc('tools/call', { name: 'whale_set_transform', arguments: { x: 25, y: -20, rotation: 45 } })).result;
  assert.deepEqual(tf.structuredContent.transform, { x: 25, y: -20, rotation: 45 });
  assert.deepEqual(api.getState().transform, { x: 25, y: -20, rotation: 45 });
  const nudged = (await c.rpc('tools/call', { name: 'whale_nudge_transform', arguments: { dx: 10, dy: 5, drotation: -15 } })).result;
  assert.deepEqual(nudged.structuredContent.transform, { x: 35, y: -15, rotation: 30 });
  assert.deepEqual(api.getState().transform, { x: 35, y: -15, rotation: 30 });
  const badTf = (await c.rpc('tools/call', { name: 'whale_set_transform', arguments: { scale: 2 } })).result;
  assert.equal(badTf.isError, true);
  const resetTf = (await c.rpc('tools/call', { name: 'whale_reset_transform', arguments: {} })).result;
  assert.deepEqual(resetTf.structuredContent.transform, { x: 0, y: 0, rotation: 0 });
  const listTf = (await c.rpc('tools/call', { name: 'whale_list', arguments: {} })).result.structuredContent;
  assert.equal(listTf.transform.rotation.max, 360);
  assert.equal(listTf.appearance.opacity.default, 1);
  // 桌宠外观与动作时长：MCP → 桥 → 控制器状态
  const op = (await c.rpc('tools/call', { name: 'whale_set_opacity', arguments: { opacity: 0.65 } })).result;
  assert.equal(op.structuredContent.opacity, 0.65);
  assert.equal(api.getState().opacity, 0.65);
  const sz = (await c.rpc('tools/call', { name: 'whale_set_size', arguments: { size: 333 } })).result;
  assert.equal(sz.structuredContent.size, 333);
  const dk = (await c.rpc('tools/call', { name: 'whale_set_dock', arguments: { enabled: true } })).result;
  assert.equal(dk.structuredContent.dock, true);
  const rs = (await c.rpc('tools/call', { name: 'whale_reset_appearance', arguments: {} })).result;
  assert.deepEqual([rs.structuredContent.opacity, rs.structuredContent.size, rs.structuredContent.dock], [1, 360, true]);
  const mo = (await c.rpc('tools/call', { name: 'whale_play_motion', arguments: { name: 'wave', duration: 2500 } })).result;
  assert.equal(mo.structuredContent.motion.durationMs, 2500);
  assert.equal(mo.structuredContent.motion.duration, 2.5);
  const seqDur = (await c.rpc('tools/call', { name: 'whale_play_sequence', arguments: { preset: 'hop', loop: false, duration: 1500 } })).result;
  assert.ok(Math.abs(seqDur.structuredContent.sequence.duration / seqDur.structuredContent.sequence.clip.speed - 1500) < 1e-6);
  const badDur = (await c.rpc('tools/call', { name: 'whale_play_motion', arguments: { name: 'wave', duration: 20 } })).result;
  assert.equal(badDur.isError, true);
  assert.match(badDur.content[0].text, /bad_duration/);
  c.close();
  b.close();
});
