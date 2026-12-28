// 只用于同一台 Windows 机器上的 Node 控制桥和 Electron 主进程。两个进程的
// hrtime 都来自系统性能计数器。用微秒整数避免系统时钟调整、JSON BigInt 和精度损失。
export const desktopTick = () => Number(process.hrtime.bigint() / 1000n);

const fields = ['opacity', 'size', 'dock'];
const commands = new Map([
  ['setOpacity', ['opacity']], ['setSize', ['size']], ['setDock', ['dock']],
  ['resetAppearance', ['opacity', 'size']], ['reset', fields],
]);

// 不把接收回执的时刻算作操作。只有实际工具调用和本机编辑才参与同字段排序。
// 仅在控制桥内记住三个操作时刻，不返回给聊天模型，也不写入桌宠配置。
export function desktopUpdates(controller, tick = desktopTick) {
  const latest = { opacity: 0, size: 0, dock: 0 };
  controller.onChange((_state, reason) => {
    const keys = commands.get(reason);
    if (!keys) return;
    const at = tick();
    for (const key of keys) latest[key] = at;
  });
  return (state, revs) => {
    if (state?.instanceId && state.instanceId !== controller.instanceId) {
      throw Object.assign(new Error('控制桥已重启，需重新同步桌宠'), { code: 'desktop_reconnect' });
    }
    const edits = state?.edits;
    if (!edits || typeof edits !== 'object') return controller.syncDesktop(state, revs);
    const expected = { ...revs };
    const candidates = [];
    const now = tick();
    for (const key of fields) {
      if (!Object.hasOwn(edits, key)) continue;
      const at = edits[key];
      // 新编辑可基于较旧的显示值发生。普通状态回传仍须严格匹配原版本。
      if (!Number.isSafeInteger(at) || at <= latest[key] || at > now ||
          !Number.isSafeInteger(revs?.[key]) || revs[key] < 0 || revs[key] > controller.appearanceRev[key]) {
        expected[key] = -1;
        continue;
      }
      expected[key] = controller.appearanceRev[key];
      candidates.push(key);
    }
    const result = controller.syncDesktop(state, expected);
    // 无效字段已由控制器忽略，不能用无效值占住后续编辑的顺序。
    for (const key of candidates) {
      if (state[key] === result[key]) latest[key] = Math.max(latest[key], edits[key]);
    }
    return result;
  };
}
