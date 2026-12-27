// Harness 0.2.2 的主对话事件 → 只发给本插件启动的桌宠。控制器、工具与 HTTP 桥不接触正文。
const TAIL = 384;
const FLUSH_MS = 64;
const THINK_REFRESH_MS = 30000;
const tail = text => text.slice(-TAIL).replace(/^[\uDC00-\uDFFF]/, '');

function mainAgent(agent) {
  if (!agent || typeof agent !== 'object') return false;
  const header = agent.session?.header;
  return !(agent.options?.subagentDepth > 0 || header?.delegationDepth > 0 || header?.origin === 'subagent');
}

export function createAssistantBubbles(ctx, { schedule = setTimeout, cancel = clearTimeout, now = Date.now } = {}) {
  let send, current, timer, disposed = false;
  const seen = new WeakMap();
  const off = [];

  function clear(hide = true) {
    if (timer != null) cancel(timer);
    timer = current = undefined;
    if (hide) send?.({ mode: 'clear' });
  }
  function think() {
    current.thinking = true;
    current.lastThink = now();
    send({ mode: 'thinking' });
  }
  function flush(done = false) {
    timer = undefined;
    const text = tail([...current.parts.values()].join('\n')).trim();
    if (text) {
      current.thinking = false;
      send({ mode: 'reply', text, done });
    } else if (done) send({ mode: 'clear' });
    else if (!current.thinking) think();
  }
  function finish() {
    if (timer != null) cancel(timer);
    flush(true);
    current = undefined;
  }
  function begin(agent, id) {
    const wasThinking = current?.thinking && current.agent === agent;
    const lastThink = current?.lastThink;
    clear(false);
    current = { agent, id, parts: new Map(), thinking: wasThinking, lastThink, hasTools: false };
    if (!wasThinking || now() - lastThink >= THINK_REFRESH_MS) think();
  }
  function stream({ agent, frame }) {
    if (!frame || frame.attemptId == null || !Number.isSafeInteger(frame.revision)) return;
    if (frame.revision <= (seen.get(agent) ?? 0)) return;
    seen.set(agent, frame.revision);
    if (frame.type === 'start') return begin(agent, frame.attemptId);
    if (!current || current.agent !== agent || current.id !== frame.attemptId) return;
    if (frame.type === 'end') {
      // Harness 会将失败的请求也提交成 assistant/attempt。等待重试或工具结果时
      // 继续显示本地词，不能把失败的半句当成本轮最终回复。
      if (frame.outcome?.kind !== 'committed') clear();
      else if (frame.outcome.eventType === 'assistant/attempt' || current.hasTools) begin(agent);
      else finish();
      return;
    }
    if (frame.type !== 'chunk') return;
    const c = frame.chunk;
    // 白名单。推理只识别类型，绝不读取其文本；关键词在显示端本地选择。
    if (c?.type === 'reasoning-delta') {
      // 推理可能紧接首段可见文字到来。取消尚未刷新的旧回复，保持关键词；
      // 长时间仍有活动时只发空载荷续期，避免桌面端兜底计时器提前收起气泡。
      if (timer != null) cancel(timer);
      timer = undefined;
      if (!current.thinking || now() - current.lastThink >= THINK_REFRESH_MS) think();
      return;
    }
    if (!Number.isSafeInteger(c?.index)) return;
    if (c.type === 'block-end' && c.block?.type === 'tool-call') {
      current.hasTools = true;
      return;
    }
    const append = c.type === 'text-delta';
    if (!append && !(c.type === 'block-end' && c.block?.type === 'text')) return;
    const text = append ? c.text : c.block.text;
    if (typeof text !== 'string') return;
    const parts = current.parts;
    // 按块覆盖最终值，限制单块长度和块数。即使超长回答也不会累积整段对话。
    parts.set(c.index, tail((append ? parts.get(c.index) ?? '' : '') + tail(text)));
    if (parts.size > 8) parts.delete(parts.keys().next().value);
    if (timer == null) timer = schedule(flush, FLUSH_MS);
  }
  function listen(event, fn) {
    if (typeof ctx?.on !== 'function') return;
    const release = ctx.on('agent/' + event, data => {
      // 显示失败不能打断宿主的推理或回复。
      try { if (send && mainAgent(data?.agent)) fn(data); } catch { /* 旧宿主 / 退出期间 */ }
    }, { global: true });
    if (typeof release === 'function') off.push(release);
  }
  try {
    listen('assistant-stream', stream);
    listen('status', ({ agent, status }) => {
      if (status === 'running' && current?.agent !== agent) begin(agent);
      else if (status === 'idle' && current?.agent === agent) finish();
    });
    for (const event of ['disposed', 'error']) listen(event, ({ agent }) => {
      if (current?.agent === agent) clear();
      if (event === 'disposed') seen.delete(agent);
    });
  } catch { /* 不支持全局事件的宿主仍能使用其它功能 */ }
  return {
    connect(deliver) {
      clear(false);
      if (!disposed) send = deliver;
    },
    dispose() {
      disposed = true;
      clear();
      send = undefined;
      for (const release of off.splice(0)) release();
    },
  };
}
