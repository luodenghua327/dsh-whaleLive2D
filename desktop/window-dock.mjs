// 窗口上沿、鼠标和桌宠均在同一显示器的 DIP 坐标系里计算。
// Win32 返回物理像素。跨屏窗口的两个角可能属于不同屏，不能分别按两套 DPI 转换。
import { clamp } from '../src/transform-bounds.mjs';
import { FRONT_HEAD_BOX } from '../demo/page-drag.mjs';
import { HEAD_ANCHOR } from './stage.mjs';

export const WAIST = 1170;
export const TUFT = 480;
// 按头可停在呆毛。仅在揪毛且继续跟随时，给下一次按头留出一段头顶。
export const CROWN = 640;
// 存原画裁线，换桌宠大小或 DPI 不改变露出的部位。
export const dockCut = value => Number.isFinite(value) ? clamp(Math.round(value), TUFT, WAIST) : WAIST;
export const tugReturnCut = value => Math.max(CROWN, dockCut(value));
export const dockSeam = (height, cut = WAIST) => Math.round(height * dockCut(cut) / 2048);
export const dockRatio = value => Number.isFinite(value) ? clamp(value, 0, 1) : .5;

export function dragCut(cut, dy, height) {
  return dockCut(cut - dy * 2048 / height);
}

// 越过拖动阈值时锁定方向。横拖不改变高度，纵拖不带偏挂靠位置。
export const dockAxis = (head, dx, dy) => head && Math.abs(dy) > Math.abs(dx) ? 'height' : 'slide';
export const RETURN_MS = 480;
export function returnWeight(ms) {
  const t = clamp(ms / RETURN_MS, 0, 1);
  return (1 - t) ** 3 * (Math.cos(9*t) + Math.sin(9*t)/3);
}

// 暂时提起时最多露到腰线，松手后按原有比例与裁线回弹。不会写入持久化设置。
export function tugPosition(base, edge, anchor, dx, dy) {
  const { left, right, min, max } = perchRange(base, edge);
  const x = Math.round(clamp(anchor.left + dx, clamp(left,min,max), clamp(right,min,max)));
  const cut = dragCut(anchor.cut, dy, base.height);
  return { x, cut };
}

// 从真正停住的画面回弹。过冲不能把已经可抓的头顶再次压到窗沿以下。
export function returnPosition(base, edge, anchor, from, ms) {
  const weight = returnWeight(ms);
  const left = perchPosition(base, edge, anchor.ratio, anchor.cut).x;
  const dx = (from.x - left) * weight;
  const dy = (anchor.cut - from.cut) * weight * base.height / 2048;
  const pos = tugPosition(base, edge, { left, cut: anchor.cut }, dx, dy);
  return { x: pos.x, cut: Math.max(Math.min(CROWN, from.cut), pos.cut) };
}

export function windowEdge(sample, display) {
  const { bounds, scaleFactor } = display;
  const left = bounds.x + (sample.left - sample.mx) / scaleFactor;
  const right = bounds.x + (sample.right - sample.mx) / scaleFactor;
  const top = bounds.y + (sample.top - sample.my) / scaleFactor;
  return { left, right, top, display };
}

// 窗沿要接得住两侧耳鳍，另留出摇头、点按和圆角的空间。窄于头部时居中。
export function perchRange(base, edge) {
  const { width } = base;
  const area = edge.display.workArea;
  const anchor = width * HEAD_ANCHOR.x;
  const min = Math.ceil(area.x - width * FRONT_HEAD_BOX.left);
  const max = Math.floor(area.x + area.width - width * FRONT_HEAD_BOX.right);
  const inset = Math.min((edge.right - edge.left) / 2, Math.ceil(width * .43) + 14);
  const left = edge.left + inset - anchor;
  const right = edge.right - inset - anchor;
  return { left, right, min, max };
}

export function slideRatio(base, edge, x, previous) {
  const { left, right, min, max } = perchRange(base, edge);
  return right > left ? dockRatio((clamp(x, min, max) - left) / (right - left)) : dockRatio(previous);
}

const highestTop = (base, edge) => edge.display.workArea.y - Math.floor(base.height * FRONT_HEAD_BOX.top) + 8;
const physicalTop = (edge, y) => (y - edge.display.bounds.y) * edge.display.scaleFactor;

export function perchPosition(base, edge, ratio, cut = WAIST) {
  const { left, right, min, max } = perchRange(base, edge);
  const x = Math.round(clamp(left + (right - left) * dockRatio(ratio), min, max));
  // 多留一点呆毛在呼吸、眨眼、点按时的空间。裁线固定，避免窗口随呼吸移动。
  const area = edge.display.workArea;
  const seam = dockSeam(base.height, cut);
  const minY = highestTop(base, edge);
  const maxY = area.y + area.height - seam;
  const y = clamp(Math.round(edge.top) - seam, minY, maxY);
  // 目标是相对屏幕顶边的绝对净空，不能将同一个差值累加多次。
  const clearance = Math.ceil(physicalTop(edge, minY + seam));
  return { x, y, clearance, needsRoom: Math.round(edge.top) < minY + seam };
}

// 从用户选定的高度向下收，找到窗沿上方能放下的最大裁线。最小值是呆毛。
export function visibleCut(base, edge, cut) {
  const top = highestTop(base, edge);
  const space = Math.round(edge.top) - top;
  const tuft = dockSeam(base.height, TUFT);
  // 系统把申请的净空向上取整到物理像素。125% 下 41 DIP 变为 52 px，
  // 再换算为 41.6 DIP 时依然只能算呆毛，不能因取整多露一条头发。
  if (space <= tuft || Math.round(physicalTop(edge, edge.top)) <= Math.ceil(physicalTop(edge, top + tuft))) return TUFT;
  // 反解 round(height * line / 2048) <= space，整数边界不依赖近似小数。
  return Math.min(dockCut(cut), dockCut(Math.ceil((space + .5) * 2048 / base.height) - 1));
}

// 第一段以窗沿为支点蓄力，再被向上推出去。完全离屏后才在原屏上方展开全身。
// 落地采用匀加速和两次衰减的抛物线回跳。两段可以位于不同的显示器。
export const FLIGHT = Object.freeze({ anticipation: 155, gone: 465, drop: 565, land: 1095, end: 1485 });
export function flightFrame(ms, start, home, startTop, homeTop) {
  const { anticipation, gone, drop, land, end } = FLIGHT;
  if (ms < drop) {
    const t = clamp((ms - anticipation) / (gone - anticipation), 0, 1);
    const off = startTop - dockSeam(home.height, start.cut) - 4;
    return { phase: 'push', x: start.x, y: Math.round(start.y + (off - start.y) * t * t) };
  }
  if (ms < land) {
    const t = (ms - drop) / (land - drop);
    const off = homeTop - Math.ceil(home.height * .88) - 4;
    return { phase: 'fall', x: home.x, y: Math.round(off + (home.y - off) * t * t) };
  }
  if (ms >= end) return { phase: 'done', x: home.x, y: home.y };
  const elapsed = ms - land;
  const t = elapsed < 240 ? clamp((elapsed - 45) / 195, 0, 1) : (elapsed - 240) / 150;
  const lift = (elapsed < 240 ? .047 : .012) * home.height * 4 * t * (1 - t);
  return { phase: 'land', x: home.x, y: home.y - Math.round(lift) };
}

