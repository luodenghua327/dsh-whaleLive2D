import test from 'node:test';
import assert from 'node:assert/strict';
import { apply, buildToolDefinition, createWhaleLive2d, TOOL_NAME } from '../src/index.mjs';
import { METHODS } from '../src/controller.mjs';

const config = { bridgePort: false, autoStartDesktop: false };

function harness() {
  const definitions = new Map(), sections = new Map(), disposers = [];
  const tools = {
    register(def) {
      definitions.set(def.name, def);
      return () => definitions.delete(def.name);
    },
    get(name, scope, toolSet) {
      return toolSet ? toolSet.view(scope).get(name) : definitions.get(name);
    },
  };
  const systemPrompt = {
    section(section) {
      assert.ok(!sections.has(section.name));
      sections.set(section.name, section);
      return () => sections.delete(section.name);
    },
  };
  const ctx = { tools, systemPrompt, effect: fn => disposers.push(fn()) };
  return {
    ctx, definitions, sections,
    text: context => [...sections.values()].map(section => section.text(context)).join(''),
    dispose: () => disposers.splice(0).reverse().forEach(fn => fn()),
  };
}

test('互动指引只给本步可用的原工具，子任务、受限和同名覆盖均不引导', () => {
  const h = harness();
  const api = apply(h.ctx, config);
  assert.equal(h.sections.size, 1);
  const scope = { options: {}, session: { header: {} } };
  const admitted = { view: key => key === scope ? h.definitions : new Map() };
  const text = h.text({ scope, toolSet: admitted });
  assert.ok(text.includes(TOOL_NAME));
  for (const word of ['主动', '挥手', 'wave', '点头', 'nod', 'shy', 'wink', 'happy', 'jump', 'neutral', '只要文字', '保持姿势', '循环']) {
    assert.ok(text.includes(word), word);
  }
  assert.equal(api.getState().revision, 0, '装配提示本身不应触发动作');
  api.playSequence({ name: 'CUSTOM_POSE_NAME', frames: [{ view: 'front' }] });
  assert.equal(h.text({ scope, toolSet: admitted }), text, '动态状态不进入提示词前缀');
  assert.equal(h.text({ scope: {}, toolSet: admitted }), '');
  const shadow = new Map([[TOOL_NAME, { ...h.definitions.get(TOOL_NAME) }]]);
  assert.equal(h.text({ scope, toolSet: { view: () => shadow } }), '');
  assert.equal(h.text({ scope, agent: { options: { subagentDepth: 1 } } }), '');
  assert.equal(h.text({ scope: { session: { header: { delegationDepth: 1 } } } }), '');
  assert.equal(h.text({ scope: { session: { header: { origin: 'subagent' } } } }), '');
  h.ctx.tools.get = () => { throw new Error('service unavailable'); };
  assert.equal(h.text({ scope }), '');
  h.dispose();
  assert.equal(h.sections.size, 0);
  assert.equal(h.definitions.size, 0);
  api.unregisterTool();
});

test('延迟加载 tools 只注册一次，停用和手动注销不留提示段', () => {
  const h = harness();
  let ready;
  const parent = {
    effect: h.ctx.effect,
    inject(keys, callback) { if (keys.includes('tools')) ready = callback; },
  };
  assert.equal(apply(parent, { ...config, enabled: false }), undefined);
  assert.equal(ready, undefined);
  const api = apply(parent, config);
  assert.equal(h.text(), '');
  ready(h.ctx);
  ready(h.ctx);
  assert.equal(h.sections.size, 1);
  assert.ok(h.text().includes(TOOL_NAME));
  api.unregisterTool();
  assert.equal(h.sections.size, 0);
  assert.equal(h.definitions.size, 0);
  h.dispose();
});

test('tools 已就绪时也跟随服务重载，旧清理函数不会撤掉新指引', async () => {
  const parent = harness(), first = harness(), next = harness();
  let ready;
  const api = apply({
    ...first.ctx,
    effect: parent.ctx.effect,
    inject(keys, callback) {
      if (!keys.includes('tools')) return;
      ready = callback;
      ready(first.ctx);
    },
  }, config);
  assert.ok(first.text().includes(TOOL_NAME));
  const old = api.unregisterTool;
  await first.definitions.get(TOOL_NAME).execute({ method: 'setExpression', args: { name: 'shy' } });
  first.dispose();
  assert.equal(api.toolRegistered, false);
  assert.equal(first.definitions.size, 0);
  assert.equal(first.sections.size, 0);
  ready(next.ctx);
  old();
  assert.equal(api.toolRegistered, true);
  assert.equal(next.sections.size, 1);
  assert.ok(next.text().includes(TOOL_NAME));
  assert.equal((await next.definitions.get(TOOL_NAME).execute({ method: 'getState' })).expression, 'shy');
  parent.dispose();
  assert.equal(next.definitions.size, 0);
  assert.equal(next.sections.size, 0);
  next.dispose();
});

test('工具登记失败不加指引，缺少或无法登记提示段时工具仍可用', async () => {
  const h = harness();
  const denied = apply({ ...h.ctx, tools: { ...h.ctx.tools, register() { throw new Error('unavailable'); } } }, config);
  assert.ok(denied.toolRegisterError);
  assert.equal(h.sections.size, 0);
  for (const systemPrompt of [undefined, { section() { throw new Error('duplicate'); } }]) {
    const api = apply({ ...h.ctx, systemPrompt }, config);
    assert.equal(api.toolRegistered, true);
    assert.equal(Boolean(api.promptRegisterError), Boolean(systemPrompt));
    assert.equal((await h.definitions.get(TOOL_NAME).execute({ method: 'getState' })).view, 'front');
    api.unregisterTool();
  }
  h.dispose();
});

test('工具参数枚举与控制器一致，说明中的表情、动作和 JSON 示例可直接执行', async () => {
  let now = 0;
  const api = createWhaleLive2d({ now: () => now });
  const def = buildToolDefinition(api);
  const { method, args } = def.parameters.properties;
  assert.deepEqual(method.enum, METHODS);
  assert.notEqual(method.enum, METHODS);
  const words = new Set(args.description.match(/[a-zA-Z_]+/g));
  for (const { id } of [...api.listExpressions(), ...api.listMotions()]) assert.ok(words.has(id), id);
  const examples = [...def.description.matchAll(/\{"method":.*?\}\}/g)].map(m => JSON.parse(m[0]));
  assert.equal(examples.length, 2);
  const smile = await def.execute(examples[0]);
  assert.equal(smile.expression, 'smile');
  const wave = await def.execute(examples[1]);
  assert.equal(wave.motion.name, 'wave');
  now += wave.motion.duration + 0.1;
  assert.equal(api.getState().motion, null);
  assert.equal(api.getState().expression, 'smile');
  const preset = JSON.parse(args.description.match(/\{"preset":.*?\}/)[0]);
  const { sequence } = await def.execute({ method: 'playSequence', args: preset });
  assert.equal(sequence.clip.loop, false);
  now += sequence.duration / 1000 + 0.1;
  assert.equal(api.getState().sequence.playing, false);
  assert.equal(api.getState().sequence.position, sequence.duration);
  assert.equal((await def.execute({ method: 'stopSequence' })).sequence, null);
});

test('常用互动仅缩短原生文本回执，保留结构化值、完整查询和错误', async () => {
  const def = buildToolDefinition(createWhaleLive2d({ now: () => 0 }));
  async function run(method, args) {
    const input = { method, args };
    const value = await def.execute(input);
    const original = structuredClone(value);
    const [{ type, text }] = def.output.render(input, value);
    assert.equal(type, 'text');
    assert.deepEqual(value, original);
    return { value, result: JSON.parse(text), text };
  }
  const wave = await run('playMotion', { name: 'wave' });
  assert.equal(wave.result.motion.name, 'wave');
  assert.ok(wave.text.length < JSON.stringify(wave.value).length / 2);
  assert.equal((await run('setExpression', { name: 'happy' })).result.expression, 'happy');
  assert.equal((await run('blink')).result.blinkElapsed, 0);
  const frames = Array.from({ length: 240 }, () => ({ view: 'turn_back', duration: 60 }));
  const sequence = await run('playSequence', { frames, loop: false });
  assert.equal(sequence.value.sequence.clip.frames.length, 240);
  assert.equal(sequence.result.sequence.loop, false);
  assert.equal(sequence.result.sequence.sample.view, 'turn_back');
  assert.ok(sequence.text.length < 500);
  const moved = await run('setTransform', { rotation: 90 });
  assert.equal(moved.result.transform.rotation, 90);
  assert.doesNotMatch(moved.text, /"frames"/);
  const state = await run('getState');
  assert.deepEqual(state.result, state.value);
  assert.equal(state.result.sequence.clip.frames.length, 240);
  const presets = await run('listSequences');
  assert.deepEqual(presets.result, presets.value);
  await assert.rejects(run('playMotion', { name: 'invalid' }), { code: 'unknown_motion' });
});
