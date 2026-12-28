// skill.test.mjs —— 内置技能 dsh-whale-live2d-enhance：SKILL.md 解析、ctx.skills.register 注册与注销（S1–S4）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { apply, parseSkillMarkdown, SKILL_NAME, PLUGIN_ROOT } from '../src/index.mjs';

process.env.WHALE_DESKTOP_DISABLE = '1';
const SKILL_FILE = join(PLUGIN_ROOT, 'skills', SKILL_NAME, 'SKILL.md');
const SKILL_DIR = join(PLUGIN_ROOT, 'skills', SKILL_NAME);
const NO_BRIDGE = { bridgePort: false, autoStartDesktop: false };

test('S1 内置 SKILL.md：frontmatter 解析 + 通过 ctx.skills.register 注册（来源/资源目录/内容）', () => {
  const raw = readFileSync(SKILL_FILE, 'utf8');
  const parsed = parseSkillMarkdown(raw);
  assert.equal(parsed.name, 'dsh-whale-live2d-enhance');
  assert.match(parsed.description, /鲸鱼娘/);
  assert.match(parsed.description, /关键词/);
  assert.match(parsed.content, /^# dsh-whale-live2d 增强实操手册/m);
  assert.ok(!parsed.content.trimStart().startsWith('---'), 'content 不应包含 frontmatter');

  const calls = [];
  const ctx = { provide: () => {}, skills: { register: (s) => { calls.push(s); return () => {}; } } };
  const api = apply(ctx, NO_BRIDGE);
  assert.equal(calls.length, 1, '应注册一次内置技能');
  const reg = calls[0];
  assert.equal(reg.name, 'dsh-whale-live2d-enhance');
  assert.equal(reg.source, 'bundled');
  assert.equal(reg.provider, 'dsh-whale-live2d');
  assert.equal(reg.path, SKILL_FILE);
  assert.equal(reg.resourceBase.kind, 'directory');
  assert.equal(reg.resourceBase.path, SKILL_DIR);
  assert.equal(reg.content, parsed.content);
  assert.equal(reg.description, parsed.description);
  assert.equal(api.skillRegistered, true);
  assert.equal(api.getState().skillRegistered, true);
  assert.equal(api.skillRegisterError, undefined);
});

test('S2 插件收尾注销技能：dispose 后注销、幂等、不重复注销', () => {
  const effects = [];
  let unregistered = 0;
  const ctx = {
    provide: () => {},
    effect: (fn) => { effects.push(fn); },
    skills: { register: () => () => { unregistered += 1; } },
  };
  const api = apply(ctx, NO_BRIDGE);
  assert.equal(api.skillRegistered, true);
  for (const fn of effects) {
    const dispose = fn();
    if (typeof dispose === 'function') dispose();
  }
  assert.equal(unregistered, 1, '收尾应注销一次');
  assert.equal(api.skillRegistered, false);
  assert.equal(api.getState().skillRegistered, false);
  api.unregisterSkill();
  api.unregisterSkill();
  assert.equal(unregistered, 1, '重复调用 unregisterSkill 不应重复注销');
});

test('S3 无 skills 服务时不影响挂载；晚到的 skills（ctx.inject）也能注册', () => {
  // 旧宿主/无 skills 服务：不抛错，仅不注册技能
  const plain = apply({ provide: () => {} }, NO_BRIDGE);
  assert.equal(plain.skillRegistered, undefined);
  assert.equal(Boolean(plain.getState().skillRegistered), false);
  assert.equal(plain.skillRegisterError, undefined);
  assert.equal(typeof plain.invoke, 'function');

  // cordis：skills 晚到，经 ctx.inject(['skills'], ...) 子 fiber 注册
  const calls = [];
  const ctx = {
    provide: () => {},
    inject: (deps, cb) => {
      if (Array.isArray(deps) && deps.includes('skills')) cb({ skills: { register: (s) => { calls.push(s); return () => {}; } } });
      return Promise.resolve();
    },
  };
  const api = apply(ctx, NO_BRIDGE);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].name, 'dsh-whale-live2d-enhance');
  assert.equal(api.skillRegistered, true);
  assert.equal(api.getState().skillRegistered, true);
});

test('S4 SKILL.md 清洗与解析边界：无本机用户名/私有路径，随包版本说明在位', () => {
  const raw = readFileSync(SKILL_FILE, 'utf8');
  assert.doesNotMatch(raw, /33705/, '不应含本机用户名');
  assert.doesNotMatch(raw, /LinuxForAi/, '不应含本机私有路径');
  assert.doesNotMatch(raw, /本机/, '不应保留“本机”措辞');
  assert.match(raw, /随插件 0\.2\.16 打包/);
  assert.match(raw, /0\.2\.15/);
  // 解析边界：无 frontmatter / 缺少 description
  const bare = parseSkillMarkdown('no frontmatter');
  assert.equal(bare.name, 'dsh-whale-live2d-enhance');
  assert.equal(bare.description, '');
  assert.equal(bare.content, 'no frontmatter');
  const noDesc = parseSkillMarkdown('---\nname: custom-name\n---\n# body');
  assert.equal(noDesc.name, 'custom-name');
  assert.equal(noDesc.description, '');
  assert.equal(noDesc.content.trimStart(), '# body');
});
