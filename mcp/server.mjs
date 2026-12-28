#!/usr/bin/env node
// dsh-whale-live2d —— MCP 兜底通道（独立进程，stdio，JSON-RPC 2.0，按行分隔）
// 零 npm 依赖。与插件 AI 控制 API 共用 WhaleController。
//
// 用法：
//   node mcp/server.mjs                          独立状态（进程内）
//   node mcp/server.mjs --bridge http://127.0.0.1:8765
//        把调用转发给插件的本机控制桥，这样 MCP 与插件/演示页共享同一状态
//   也可用环境变量 WHALE_BRIDGE_URL。
//
// 工具：
//   whale_invoke(method, args)   通用入口，method 见 whale_list 返回的 methods
//   whale_get_state()
//   whale_list()                 列出表情、视角（大角度/转身）、动作、嘴型、参数、方法
//   whale_set_expression(name)
//   whale_set_view(name)         切换视角：front / 大角度 angle_* / 转身 turn_*
//   whale_play_motion(name, duration?)
//   whale_play_sequence({ preset | frames, speed?, duration?, loop? })
//   whale_set_opacity(opacity) / whale_set_size(size) / whale_set_dock(enabled) / whale_reset_appearance()

import { createInterface } from 'node:readline';
import { createWhaleLive2d } from '../src/index.mjs';
import { METHODS, PARAM_SPEC, TRANSFORM_SPEC, APPEARANCE_SPEC } from '../src/controller.mjs';

const argv = process.argv.slice(2);
let bridge = process.env.WHALE_BRIDGE_URL || null;
const bi = argv.indexOf('--bridge');
if (bi >= 0 && argv[bi + 1]) bridge = argv[bi + 1];

const local = createWhaleLive2d();

async function call(method, args = {}) {
  if (bridge) {
    const res = await fetch(new URL('/api/invoke', bridge), {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ method, args }),
    });
    const data = await res.json();
    if (!res.ok || data.ok === false) {
      const err = new Error(data.error?.message ?? data.error ?? ('bridge HTTP ' + res.status));
      err.code = data.error?.code ?? 'bridge_error';
      err.available = data.error?.available;
      throw err;
    }
    return data.result ?? data;
  }
  return local.invoke(method, args);
}

const str = (desc, extra = {}) => ({ type: 'string', description: desc, ...extra });
export const TOOLS = [
  { name: 'whale_invoke', description: '通用入口：调用鲸鱼娘控制方法。method ∈ ' + METHODS.join(', '),
    inputSchema: { type: 'object', properties: { method: str('方法名'), args: { type: 'object', description: '方法参数' } }, required: ['method'] } },
  { name: 'whale_get_state', description: '读取当前表情、视角、嘴型、参数、动作状态，以及桌宠透明度 opacity、显示宽度 size、窗口吸附 dock 和桌面运行/连接状态', inputSchema: { type: 'object', properties: {} } },
  { name: 'whale_list', description: '列出全部可选项：表情、视角（大角度面对屏幕 / 整体转身）、动作、嘴型、参数', inputSchema: { type: 'object', properties: {} } },
  { name: 'whale_set_expression', description: '切换表情，如 happy, smile, surprised, sad, angry, shy, sleepy, wink, troubled, neutral, blink, talk_open',
    inputSchema: { type: 'object', properties: { name: str('表情 id') }, required: ['name'] } },
  { name: 'whale_set_view', description: '切换视角：front；大角度面对屏幕 angle_look_up, angle_look_down, angle_turn_left_face_viewer, angle_turn_right_face_viewer；整体转身 turn_three_quarter_left, turn_three_quarter_right, turn_side_left, turn_side_right, turn_back_three_quarter, turn_back',
    inputSchema: { type: 'object', properties: { name: str('视角 id') }, required: ['name'] } },
  { name: 'whale_play_sequence', description: '按时间切换单张姿态图，可提供 preset，或用 frames 自定义整段动作。时长单位为毫秒，位置为舞台百分比，旋转为顺时针度数。可用 speed（0.1–8）或 duration（总播放毫秒数，二选一）控制速度。',
    inputSchema: { type: 'object', properties: {
      name: str('动作名称'), preset: str('预设 id，见 whale_list 的 sequences'), loop: { type: 'boolean' }, speed: { type: 'number', minimum: .1, maximum: 8 },
      duration: { type: 'number', minimum: 100, maximum: 60000, description: '总播放时长（毫秒），按总时长自动换算播放速度，与 speed 二选一' },
      frames: { type: 'array', minItems: 1, maxItems: 240, items: { type: 'object', required: ['view'], properties: {
        view: str('姿态 id'), duration: { type: 'integer', minimum: 16, maximum: 60000 },
        x: { type: 'number', minimum: -150, maximum: 150 }, y: { type: 'number', minimum: -150, maximum: 150 },
        scale: { type: 'number', minimum: .05, maximum: 5 }, rotation: { type: 'number', minimum: -3600, maximum: 3600 },
        arc: { type: 'number', minimum: -100, maximum: 100 },
        ease: str('到下一帧的过渡', { enum: ['smooth','linear','in','out','step'] }), teleport: { type: 'boolean' }, flip: { type: 'boolean' }
      } } }
    } } },
  { name: 'whale_play_motion', description: '播放单个动作：idle 停止, nod 点头, shake 摇头, wave 挥手, jump 跳跃, spin 转圈（依次切换转身视角）。可指定 duration 毫秒时长（100–10000），不传用默认时长。',
    inputSchema: { type: 'object', properties: {
      name: str('动作 id（idle/nod/shake/wave/jump/spin）'),
      duration: { type: 'number', minimum: 100, maximum: 10000, description: '本次动作总时长（毫秒），每次调用独立' },
    }, required: ['name'] } },
  { name: 'whale_set_opacity', description: '调整鲸鱼娘整体透明度（0.2–1，默认 1），与桌面右键菜单共用同一状态。',
    inputSchema: { type: 'object', properties: { opacity: { type: 'number', minimum: 0.2, maximum: 1 } }, required: ['opacity'] } },
  { name: 'whale_set_size', description: '调整鲸鱼娘显示宽度（180–640 像素，默认 360，1px 步进，比右键菜单三档更精细），吸附时保持露出高度与水平比例。',
    inputSchema: { type: 'object', properties: { size: { type: 'number', minimum: 180, maximum: 640, description: '显示宽度（像素）' } }, required: ['size'] } },
  { name: 'whale_set_dock', description: '开启或关闭窗口吸附模式（吸附前台窗口顶部，保留呆毛牵引与露出高度）。',
    inputSchema: { type: 'object', properties: { enabled: { type: 'boolean' } }, required: ['enabled'] } },
  { name: 'whale_reset_appearance', description: '恢复默认透明度（1）和默认显示宽度（360），不影响吸附、表情和动作。',
    inputSchema: { type: 'object', properties: {} } },
  { name: 'whale_set_transform', description: '整体图像实时位移/旋转：对整个画面做真实几何平移与顺时针旋转（不是切换视角状态）。x/y 为画布宽高百分比（-100..100），rotation 为角度（-360..360）；渲染时始终保证整个头部留在渲染范围内，身体/裙摆/尾巴可超出被裁切。可只传其中部分字段（增量合并到当前值）。',
    inputSchema: { type: 'object', properties: {
      x: { type: 'number', minimum: -100, maximum: 100, description: '左右位移（画布宽度百分比，右为正）' },
      y: { type: 'number', minimum: -100, maximum: 100, description: '上下位移（画布高度百分比，下为正）' },
      rotation: { type: 'number', minimum: -360, maximum: 360, description: '顺时针旋转角度（度）' },
    } } },
  { name: 'whale_nudge_transform', description: '在当前整体位移/旋转基础上做相对调整：dx/dy（画布宽高百分比增量）、drotation（角度增量，顺时针）。用于连贯的实时位移或旋转过程。',
    inputSchema: { type: 'object', properties: {
      dx: { type: 'number', minimum: -100, maximum: 100, description: '左右增量（画布宽度百分比）' },
      dy: { type: 'number', minimum: -100, maximum: 100, description: '上下增量（画布高度百分比）' },
      drotation: { type: 'number', minimum: -360, maximum: 360, description: '顺时针旋转角度增量（度）' },
    } } },
  { name: 'whale_reset_transform', description: '把整体图像位移与旋转复位为 0（不会改变表情/视角/动作）。',
    inputSchema: { type: 'object', properties: {} } },
];

async function runTool(name, a = {}) {
  switch (name) {
    case 'whale_invoke': return call(a.method, a.args ?? {});
    case 'whale_get_state': return call('getState');
    case 'whale_list': return {
      expressions: await call('listExpressions'),
      views: await call('listViews'),
      motions: await call('listMotions'),
      sequences: await call('listSequences'),
      mouths: await call('listMouths'),
      params: PARAM_SPEC,
      transform: TRANSFORM_SPEC,
      appearance: APPEARANCE_SPEC,
      methods: METHODS,
    };
    case 'whale_set_expression': return call('setExpression', { name: a.name });
    case 'whale_set_view': return call('setView', { name: a.name });
    case 'whale_play_sequence': return call('playSequence', a);
    case 'whale_play_motion': return call('playMotion', a.duration === undefined ? { name: a.name } : { name: a.name, duration: a.duration });
    case 'whale_set_transform': return call('setTransform', a);
    case 'whale_nudge_transform': return call('nudgeTransform', a);
    case 'whale_reset_transform': return call('resetTransform');
    case 'whale_set_opacity': return call('setOpacity', { opacity: a.opacity });
    case 'whale_set_size': return call('setSize', { size: a.size ?? a.width });
    case 'whale_set_dock': return call('setDock', { enabled: a.enabled });
    case 'whale_reset_appearance': return call('resetAppearance');
    default: { const e = new Error('未知工具: ' + name); e.code = 'unknown_tool'; throw e; }
  }
}

const SERVER_INFO = { name: 'dsh-whale-live2d', version: '0.2.14' };
const PROTOCOLS = new Set(['2024-11-05', '2025-03-26', '2025-06-18']);

function send(msg) { process.stdout.write(JSON.stringify(msg) + '\n'); }

export async function handle(msg) {
  const { id, method, params } = msg;
  const isNotification = id === undefined || id === null;
  try {
    let result;
    switch (method) {
      case 'initialize': {
        const pv = params?.protocolVersion;
        result = { protocolVersion: PROTOCOLS.has(pv) ? pv : '2024-11-05', capabilities: { tools: {} }, serverInfo: SERVER_INFO };
        break;
      }
      case 'notifications/initialized': case 'notifications/cancelled': return null;
      case 'ping': result = {}; break;
      case 'tools/list': result = { tools: TOOLS }; break;
      case 'tools/call': {
        try {
          const out = await runTool(params?.name, params?.arguments ?? {});
          result = { content: [{ type: 'text', text: JSON.stringify(out, null, 1) }], structuredContent: out, isError: false };
        } catch (e) {
          const err = { code: e.code ?? 'error', message: e.message, available: e.available };
          result = { content: [{ type: 'text', text: JSON.stringify({ error: err }) }], isError: true };
        }
        break;
      }
      default:
        if (isNotification) return null;
        return { jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found: ' + method } };
    }
    if (isNotification) return null;
    return { jsonrpc: '2.0', id, result };
  } catch (e) {
    if (isNotification) return null;
    return { jsonrpc: '2.0', id, error: { code: -32603, message: e.message } };
  }
}

const isMain = process.argv[1] && (process.argv[1].endsWith('server.mjs'));
if (isMain) {
  const rl = createInterface({ input: process.stdin });
  rl.on('line', async (line) => {
    const t = line.trim();
    if (!t) return;
    let msg;
    try { msg = JSON.parse(t); } catch { send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); return; }
    const reply = await handle(msg);
    if (reply) send(reply);
  });
}
