// 保持提示词稳定。不要把会话内容、当前动作或逐帧状态拼进每次请求的前缀。
export const TOOL_DESCRIPTION = [
  '控制鲸鱼娘。微笑用 {"method":"setExpression","args":{"name":"smile"}}，挥手用 {"method":"playMotion","args":{"name":"wave"}}。',
  '表情、嘴型和视线只在正面 front 且无姿态序列时可见。回执只反映控制状态，不能确认桌面显示。',
].join('');

export const METHOD_DESCRIPTION = '每次选一个方法。已知 ID 直接用，不确定时用对应的 list 方法查询。需要核对当前状态时用 getState。';

export const ARGS_DESCRIPTION = [
  '无参可省略 args。setExpression 用 name，表情会保持，可选 neutral、smile、happy、shy、wink、surprised、sad、troubled、angry、sleepy、talk_open、blink。眨一下用方法 blink，持续闭眼用表情 blink，单眼俏皮用 wink。',
  'playMotion 用 name，wave 挥手、nod 点头、shake 摇头、jump 跳跃、spin 转一圈，短动作自行结束。idle 停止动作。',
  'setView 用 name。setView 和 playMotion 会退出序列。playSequence 选 preset 或 frames，预设默认循环，单次用 {"preset":"hop","loop":false}。单次结束停在末帧，stopSequence 恢复原视角。seekSequence 用 ms。',
  'lookAt 用 x,y（-1 到 1，右、上为正）。setMouth 用 mouth，setParams 用 params，开关用 enabled 布尔值。',
  '整图位置和旋转用 setTransform 的 x,y,rotation，相对调整用 nudgeTransform 的 dx,dy,drotation（画布百分比，右、下为正，顺时针度数）。仅复位整图用 resetTransform，全部重置用 reset。',
].join('\n');

// DSH 会过滤工具，但不会代为过滤独立的系统提示段。按本步获准的具体定义判断，
// 防止受限会话、同名工具或后台子任务收到桌宠互动指引。
export function interactionSection(tools, definition) {
  const guidance = [
    `和用户聊天时，常用 ${definition.name} 让桌面鲸鱼娘主动配合回复，不必等用户点名。`,
    '问好或道别时挥手 wave，认同时点头 nod，被夸时害羞 shy，打趣时眨一只眼 wink。庆祝时可以先换上 happy 再 jump。安慰人时动作轻些。',
    '通常每轮选一个贴切的表情或短动作，别在每个工作步骤重复调用。表情会保持，语气变了再换，平静时可回到 neutral。',
    '用工具做动作，正文自然回答，省去动作旁白。调用失败时继续回答，别声称成功。',
    '用户说别动、只要文字或要求保持姿势时，暂停主动互动。不要擅自打断序列、切换视角、挪动桌宠、旋转或循环播放。',
  ].join('\n');
  return {
    name: `tool:${definition.name}`,
    order: 3200,
    interpolate: false,
    text({ scope, toolSet, agent = scope } = {}) {
      try {
        const header = agent?.session?.header;
        if (agent?.options?.subagentDepth > 0 || header?.delegationDepth > 0 || header?.origin === 'subagent') return '';
        return tools.get(definition.name, scope, toolSet) === definition ? guidance : '';
      } catch {
        // 可选工具不可用时，不能阻断宿主组装其余提示词。
        return '';
      }
    },
  };
}

// 只压缩 DSH 原生工具送回模型的文字。execute 的结构化值和主动查询仍保留完整数据。
function feedback(method, value) {
  if (!method || method === 'getState' || !value?.view) return value;
  const { expression, view, motion, sequence } = value;
  // 序列最多 240 帧，写操作无需把整条时间轴反复送回对话。
  const playback = sequence && {
    playing: sequence.playing, position: sequence.position, duration: sequence.duration,
    loop: sequence.clip.loop, speed: sequence.clip.speed, sample: sequence.sample,
  };
  if (['setExpression', 'playMotion', 'setView', 'blink'].includes(method) || method.endsWith('Sequence')) {
    const result = { expression, view, motion, sequence: playback };
    if (method === 'blink') result.blinkElapsed = value.blinkElapsed;
    return result;
  }
  return sequence ? { ...value, sequence: playback } : value;
}

export function renderForModel(input, value) {
  const result = feedback(input?.method, value);
  return [{ type: 'text', text: typeof result === 'string' ? result : (JSON.stringify(result) ?? String(result)) }];
}
