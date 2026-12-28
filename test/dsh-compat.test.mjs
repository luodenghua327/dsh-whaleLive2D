import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as mod from '../src/index.mjs';
import { apply, createWhaleLive2d, SERVICE_NAME, TOOL_NAME, FEATURE_SPECS, feature, validateSpecs } from '../src/index.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
// 单元测试不启动/不安装桌面悬浮窗；需要测桌宠时显式传 autoStartDesktop:false 或用 desktop-manager 单测。
process.env.WHALE_DESKTOP_DISABLE = '1';

const silent = { info() {}, warn() {}, error() {}, debug() {} };

/** 模拟 dsh/cordis fiber ctx：读取未 inject 的服务抛 cannot get property；set 抛 cannot set property。 */
function makeDshCtx(services = {}) {
  const provided = {};
  let toolsDefs;
  const toolsSvc = {
    register(def) {
      // 按 dsh ToolsService.register 的最小约束校验
      assert.equal(typeof def.name, 'string');
      assert.equal(typeof def.description, 'string');
      assert.ok(def.parameters && typeof def.parameters === 'object', 'parameters 应为 JSON Schema 对象');
      assert.equal(def.parameters.type, 'object');
      assert.ok(Array.isArray(def.parameters.required) && def.parameters.required.includes('method'));
      assert.ok(def.output && typeof def.output === 'object', '必须声明 output');
      assert.ok(def.output.schema && typeof def.output.schema === 'object', 'output.schema 应为对象');
      assert.equal(typeof def.output.render, 'function', 'output.render 必须是函数');
      assert.equal(typeof def.execute, 'function', 'execute 必须是函数');
      toolsDefs.set(def.name, def);
      return () => toolsDefs.delete(def.name);
    },
  };
  toolsDefs = new Map();
  const store = { tools: toolsSvc, ...services };
  const effects = [];
  const base = {
    provide(name, value) { provided[name] = value; },
    reflect: { get: (name) => store[name] },
    logger: silent,
    effect(fn) { const dispose = fn(); if (typeof dispose === 'function') effects.push(dispose); return dispose; },
    // 真实 cordis 的 fiber ctx 有 on/inject；本 mock 不驱动注入行/挂件/自动启桌宠（由隔离 DSH 实测覆盖）。
    on: undefined,
    inject: undefined,
  };
  const proxy = new Proxy(base, {
    get(target, prop) {
      if (prop in target) return target[prop];
      // fiber ctx：只有本插件 provide 过的服务可直接读；未 inject 的服务（tools / pilosa / lfai）读取抛错。
      if (prop in provided) return provided[prop];
      throw new Error(`cannot get property "${String(prop)}" without inject`);
    },
    set(_target, prop) {
      throw new Error(`cannot set property "${String(prop)}" without provide`);
    },
  });
  return { ctx: proxy, provided, toolsDefs, effects };
}

test('D1 模块命名空间：dsh/cordis 兼容形态（命名 apply + inject，无 default 导出）', () => {
  assert.equal(typeof mod.apply, 'function');
  assert.ok(Array.isArray(mod.inject));
  assert.deepEqual(mod.inject, []);
  assert.equal(Object.prototype.hasOwnProperty.call(mod, 'default'), false, '不应导出 default（会遮蔽命名 inject）');
  assert.equal(typeof mod.createWhaleLive2d, 'function');
  assert.equal(mod.SERVICE_NAME, 'whaleLive2d');
});

test('D2 真 dsh fiber ctx：provide 先行、可选服务守卫、注册 dsh ToolDefinition 并真实调用', async () => {
  const { ctx, provided, toolsDefs, effects } = makeDshCtx();
  // apply 前读取 ctx.tools 会抛 cannot get property（模拟 fiber ctx）
  assert.throws(() => ctx.tools, /without inject/);
  const api = apply(ctx, { enabled: true, bridgePort: false, autoStartDesktop: false });
  assert.equal(provided[SERVICE_NAME], api, '应 provide whaleLive2d 服务');
  assert.equal(ctx[SERVICE_NAME], api, 'provide 后应可读 ctx.whaleLive2d');
  assert.equal(api.toolRegisterError, undefined, `不应有工具登记错误：${api.toolRegisterError}`);
  assert.equal(toolsDefs.size, 1);
  const def = toolsDefs.get(TOOL_NAME);
  assert.ok(def, '应经 ctx.tools.register 登记指令');
  assert.equal(def.risk, 'low');
  assert.equal(def.parameters.additionalProperties, false);
  assert.deepEqual(Object.keys(def.parameters.properties).sort(), ['args', 'method']);
  // execute 调控制 API
  const r1 = await def.execute({ method: 'setExpression', args: { name: 'happy' } }, {});
  assert.equal(r1.expression, 'happy');
  const r2 = await def.execute({ method: 'getState' }, {});
  assert.equal(r2.view, 'front');
  assert.equal(r2.feature.id, 'WHALE-LIVE2D');
  // output.render 返回 ContentBlock[]
  const blocks = def.output.render({ method: 'getState' }, r2);
  assert.ok(Array.isArray(blocks) && blocks.length === 1 && blocks[0].type === 'text');
  assert.equal(JSON.parse(blocks[0].text).expression, 'happy');
  // 错误方法应抛带 code 的错误
  await assert.rejects(() => def.execute({ method: 'nope' }, {}), (e) => e.code === 'unknown_method');
  // cordis fiber 释放：ctx.effect 的清理函数自动注销工具（并清理桌宠），避免旧工具残留在模型工具表
  assert.ok(effects.length >= 3, '应通过 ctx.effect 注册清理（桥关闭 / 工具注销 / 桌宠释放）');
  for (const f of effects) f();
  assert.equal(toolsDefs.size, 0, 'fiber 释放后工具应从工具表移除');
  assert.equal(api.toolRegistered, false);
  // 直接调用 unregisterTool 幂等
  api.unregisterTool();
  assert.equal(toolsDefs.size, 0);
});

test('D3 pilosa / 旧 lfai mock ctx 与 plain ctx.tools 仍可用', () => {
  const provided = {};
  const registered = [];
  const noBridge = { bridgePort: false, autoStartDesktop: false };
  const mockCtx = { provide: (k, v) => { provided[k] = v; }, pilosa: { tools: { register: (t) => { registered.push(t); return () => {}; } } } };
  const api = apply(mockCtx, noBridge);
  assert.equal(provided[SERVICE_NAME], api);
  assert.equal(registered[0].name, TOOL_NAME);
  assert.equal(registered[0].risk, 'low');
  assert.equal(typeof registered[0].execute, 'function');
  // 旧 lfai 宿主（ctx.lfai.tools）仍兼容
  const legacy = [];
  apply({ provide: () => {}, lfai: { tools: { register: (t) => { legacy.push(t); return () => {}; } } } }, noBridge);
  assert.equal(legacy[0].name, TOOL_NAME);
  // plain ctx.tools（无 provide 的旧宿主）
  const registered2 = [];
  const plain = { tools: { register: (t) => { registered2.push(t); return () => {}; } } };
  const api2 = apply(plain, noBridge);
  assert.equal(plain[SERVICE_NAME], api2, '无 provide 时回退直接赋值 ctx.whaleLive2d');
  assert.equal(registered2[0].name, TOOL_NAME);
  // enabled=false 不挂载
  assert.equal(apply(plain, { enabled: false }), undefined);
  // 没有 tools 服务时不报错，服务照常提供
  const bare = {};
  const api3 = apply(bare, noBridge);
  assert.equal(bare[SERVICE_NAME], api3);
  assert.equal(api3.toolRegisterError, undefined);
});

test('D4 控制桥：默认 8765；false/null 关闭；数字端口（0=随机）启动，状态回执带分级标记', async () => {
  // 纯解析函数（不实际监听 8765，避免和正在运行的 DSH 插件抢端口）
  assert.equal(mod.DEFAULT_BRIDGE_PORT, 8765);
  assert.equal(mod.resolveBridgePort({}, {}), 8765);
  assert.equal(mod.resolveBridgePort({}, { DSH_WHALE_BRIDGE_PORT: '19999' }), 19999);
  assert.equal(mod.resolveBridgePort({ bridgePort: 18888 }, {}), 18888);
  assert.equal(mod.resolveBridgePort({ bridgePort: 0 }, {}), 0);
  assert.equal(mod.resolveBridgePort({ bridgePort: false }, {}), null);
  assert.equal(mod.resolveBridgePort({ bridgePort: null }, {}), null);
  assert.equal(mod.resolveAutoStartDesktop({}, {}), true);
  assert.equal(mod.resolveAutoStartDesktop({ autoStartDesktop: false }, {}), false);
  assert.equal(mod.resolveAutoStartDesktop({}, { WHALE_DESKTOP_DISABLE: '1' }), false);

  const { ctx } = makeDshCtx();
  const off = apply(ctx, { bridgePort: false, autoStartDesktop: false });
  assert.equal(off.bridge, undefined);
  assert.equal(off.bridgeReady, undefined, 'bridgePort:false 不应启动控制桥');
  assert.equal(apply(ctx, { bridgePort: null, autoStartDesktop: false }).bridgeReady, undefined);
  const zero = apply(ctx, { bridgePort: 0, autoStartDesktop: false });
  assert.ok(zero.bridgeReady && typeof zero.bridgeReady.then === 'function', '数字端口 0（随机）应启动');
  (await zero.bridgeReady).close();

  const onCtx = {};
  const api = apply(onCtx, { bridgePort: 0, bridgeHost: '127.0.0.1', autoStartDesktop: false });
  assert.ok(api.bridgeReady && typeof api.bridgeReady.then === 'function', '显式端口才启动');
  const b = await api.bridgeReady;
  try {
    assert.ok(b.port > 0);
    const st = await (await fetch(`${b.url}api/state`)).json();
    assert.equal(st.feature.id, 'WHALE-LIVE2D');
    assert.equal(st.feature.enabled, true);
    assert.equal(api.getFeature().bridgeEnabled, true);
    const inv = await (await fetch(`${b.url}api/invoke`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ method: 'setView', args: { name: 'turn_back' } }),
    })).json();
    assert.equal(inv.ok, true);
    assert.equal(inv.result.view, 'turn_back');
  } finally {
    b.close();
  }
});

test('D5 统一分级标记（可选档）：固定五字段 + 不变式 + 默认关/实际 enabled 如实置位', () => {
  assert.equal(validateSpecs(), true);
  const spec = FEATURE_SPECS['WHALE-LIVE2D'];
  assert.deepEqual(spec, { tier: 'optional', optional: true, defaultEnabled: false });
  const f = feature('WHALE-LIVE2D', true);
  assert.deepEqual(Object.keys(f), ['id', 'tier', 'optional', 'defaultEnabled', 'enabled']);
  assert.deepEqual(f, { id: 'WHALE-LIVE2D', tier: 'optional', optional: true, defaultEnabled: false, enabled: true });
  const api = createWhaleLive2d();
  const st = api.getState();
  assert.deepEqual(st.feature, { id: 'WHALE-LIVE2D', tier: 'optional', optional: true, defaultEnabled: false, enabled: true });
  assert.equal(api.getFeature().bridgeEnabled, false);
  assert.throws(() => feature('NOPE', true), /unknown feature id/);
});

test('D6 许可口径：MIT（LICENSE / LICENSE-ASSETS / package.json / README / pilosa.plugin.json），作者确认素材来源，保留非官方声明', () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.license, 'MIT');
  assert.equal(pkg.name, 'dsh-whale-live2d');
  assert.deepEqual(pkg.dsh, { bundle: { patch: './cordis.patch.yml' } });
  assert.equal(pkg.private, undefined, '公开发布包不应带 private');
  assert.ok(Array.isArray(pkg.files) && pkg.files.includes('pilosa.plugin.json'), 'files 含 pilosa.plugin.json');
  const lic = readFileSync(join(ROOT, 'LICENSE'), 'utf8');
  assert.match(lic, /^MIT License/);
  assert.match(lic, /dsh-whale-live2d contributors/);
  const assets = readFileSync(join(ROOT, 'LICENSE-ASSETS.md'), 'utf8');
  assert.match(assets, /MIT/);
  assert.match(assets, /非官方/);
  assert.match(assets, /DeepSeek 官方无关/);
  assert.match(assets, /AI/);
  assert.match(assets, /不构成法律结论/);
  assert.match(assets, /作者本人/);
  assert.doesNotMatch(assets, /仅限\*\*非商业\*\*/);
  const assetsDoc = readFileSync(join(ROOT, 'ASSETS.md'), 'utf8');
  assert.match(assetsDoc, /dsh-whale-widget/);
  assert.match(assetsDoc, /MIT/);
  assert.doesNotMatch(assetsDoc, /仅限本地非商业使用/);
  assert.doesNotMatch(assetsDoc, /请勿外传/);
  const provenance = readFileSync(join(ROOT, 'PROVENANCE.md'), 'utf8');
  assert.match(provenance, /MeteorNOX/);
  assert.match(provenance, /TohsakaRin/);
  assert.match(provenance, /author confirms/i);
  assert.match(provenance, /大肥鱼/);
  const readme = readFileSync(join(ROOT, 'README.md'), 'utf8');
  assert.match(readme, /MIT License/);
  assert.match(readme, /非官方/);
  assert.match(readme, /作者本人/);
  assert.doesNotMatch(readme, /仅限本地非商业使用/);
  const decl = JSON.parse(readFileSync(join(ROOT, 'pilosa.plugin.json'), 'utf8'));
  assert.equal(decl.schema, 'pilosa.plugin/1');
  assert.equal(decl.id, 'dsh-whale-live2d');
  assert.equal(decl.form, 'pilosa-plugin');
  assert.equal(decl.commands[0].name, 'dsh-whale-live2d__invoke');
  assert.equal(decl.license, 'MIT');
  assert.equal(decl.config.bridgePort, null, '声明文件 bridgePort 默认关闭');
  assert.ok(existsSync(join(ROOT, 'demo', 'page-drag.mjs')));
  // DSH 界面挂件随包：客户端脚本 + files 白名单含 client/
  assert.ok(existsSync(join(ROOT, 'client', 'client.js')), '应带 DSH 界面挂件 client/client.js');
  assert.ok(Array.isArray(pkg.files) && pkg.files.includes('client'), 'files 白名单应包含 client');
  assert.ok(pkg.dsh && pkg.dsh.bundle && pkg.dsh.bundle.patch, '应声明 dsh.bundle.patch');
  assert.equal(pkg.private, undefined, '公开包不应 private');
  // 内置技能随包：skills/dsh-whale-live2d-enhance/SKILL.md
  const skillPath = join(ROOT, 'skills', 'dsh-whale-live2d-enhance', 'SKILL.md');
  assert.ok(existsSync(skillPath), '应带内置技能 skills/dsh-whale-live2d-enhance/SKILL.md');
  assert.ok(Array.isArray(pkg.files) && pkg.files.includes('skills'), 'files 白名单应包含 skills');
  const skillDoc = readFileSync(skillPath, 'utf8');
  assert.match(skillDoc, /^---\nname: dsh-whale-live2d-enhance\ndescription: /);
  assert.doesNotMatch(skillDoc, /33705|LinuxForAi/);
});