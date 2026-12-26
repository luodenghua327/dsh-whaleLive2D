// panel-guard.mjs —— DSH 界面挂件/管理路由的信任栅栏（纯函数，零依赖，可单测）
// 仿 dsh-whale-widget 的三层校验中的第 ① 层：插件自己的轻量校验（永远先跑，正常浏览器与本地脚本不受影响）：
//   - Host 必须是回环权威（127.x / localhost / ::1）或 DSH_WHALE_TRUSTED_HOSTS 里显式声明的受信主机；
//   - 回环 Host 时，远端地址也必须是回环（防局域网伪造 Host 头）；
//   - 写请求（POST 等）仅允许回环 Host（受信非回环主机只读）；
//   - `Sec-Fetch-Site: cross-site` 一律拒绝；
//   - 带 Origin 时必须与 Host 同源（Origin: null 仅允许 GET/HEAD，例如 file:// 页面读状态）。
// 第 ② 层（宿主 connection.requestRejection，含浏览器鉴权 401）由 src/index.mjs 在请求时委托；不可用则退回仅 ①。

/** 解析受信 Host 列表（逗号分隔；可写 `host` 或 `host:port`）。 */
export function parseTrustedHosts(raw) {
  if (Array.isArray(raw)) return raw.map((s) => String(s).trim().toLowerCase()).filter(Boolean);
  if (typeof raw !== 'string' || !raw.trim()) return [];
  return raw.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
}

/** 回环主机名（去掉 IPv6 方括号后判断）。 */
export function isLoopbackHostname(hostname) {
  if (typeof hostname !== 'string') return false;
  const h = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h === '::1') return true;
  return /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h);
}

/** 回环远端地址（Node socket.remoteAddress 形态）。 */
export function isLoopbackAddress(addr) {
  return typeof addr === 'string' && (addr === '::1' || addr === '127.0.0.1' || addr.startsWith('127.') || addr.startsWith('::ffff:127.'));
}

function isWriteMethod(method) {
  const m = String(method || 'GET').toUpperCase();
  return m !== 'GET' && m !== 'HEAD' && m !== 'OPTIONS';
}

/**
 * 评估挂件/管理路由请求（第 ① 层）。
 * @param {{method?:string, host?:string, origin?:string, secFetchSite?:string, remoteAddress?:string, trustedHosts?:string|string[]}} req
 * @returns {{ok:true, isLoopback:boolean}|{ok:false, status:number, code:string}}
 */
export function evaluatePanelRequest({ method = 'GET', host = '', origin, secFetchSite, remoteAddress, trustedHosts = [] } = {}) {
  let parsed;
  try {
    parsed = new URL(`http://${String(host)}`);
  } catch {
    return { ok: false, status: 403, code: 'forbidden_host' };
  }
  if (!parsed.hostname || parsed.username || parsed.password) return { ok: false, status: 403, code: 'forbidden_host' };
  const hostname = parsed.hostname.toLowerCase();
  const hostPort = parsed.host.toLowerCase();
  const isLoopback = isLoopbackHostname(hostname);
  if (!isLoopback) {
    const trusted = parseTrustedHosts(trustedHosts);
    const allowed = trusted.some((t) => t === hostname || t === hostPort || t === `${hostname}:${parsed.port}`.toLowerCase());
    if (!allowed) return { ok: false, status: 403, code: 'forbidden_host' };
  }
  const write = isWriteMethod(method);
  if (write && !isLoopback) return { ok: false, status: 403, code: 'forbidden_write' };
  if (isLoopback && remoteAddress && !isLoopbackAddress(remoteAddress)) return { ok: false, status: 403, code: 'forbidden_remote' };
  if (String(secFetchSite || '').toLowerCase() === 'cross-site') return { ok: false, status: 403, code: 'forbidden_cross_site' };
  if (origin !== undefined && origin !== null && origin !== '') {
    if (origin === 'null') {
      if (write) return { ok: false, status: 403, code: 'forbidden_origin' };
    } else {
      let o;
      try { o = new URL(origin); } catch { return { ok: false, status: 403, code: 'forbidden_origin' }; }
      if (!(o.protocol === 'http:' || o.protocol === 'https:')) return { ok: false, status: 403, code: 'forbidden_origin' };
      const sameOrigin = o.host.toLowerCase() === hostPort;
      if (!sameOrigin) return { ok: false, status: 403, code: 'forbidden_origin' };
    }
  }
  return { ok: true, isLoopback };
}
