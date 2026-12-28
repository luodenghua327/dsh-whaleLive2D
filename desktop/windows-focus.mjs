import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { unlink, rmdir } from 'node:fs/promises';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

export function parseWindowSample(line) {
  if (line === 'self' || line === 'none') return { kind: line };
  const fields = line.split(' ').map(Number);
  if (fields.length !== 10 || !fields.every(Number.isSafeInteger)) return;
  const [id, left, top, right, bottom, mx, my, mr, mb, flags] = fields;
  if (id < 1 || right <= left || bottom <= top || mr <= mx || mb <= my || flags < 0 || flags > 7) return;
  return { kind: 'window', id, left, top, right, bottom, mx, my, mr, mb,
    moving: !!(flags & 1), maximized: !!(flags & 2), fullscreen: !!(flags & 4) };
}

// 常态不编译、不启动。源文件随包提供，每次只运行刚刚在私有临时目录中编译的程序。
// 控制管道不接受窗口句柄或坐标，只能对仍在前台的同一帧申请顶部净空。
export function watchForeground(userData, onSample, onFailure, onRelease) {
  const compiler = ['Framework64', 'Framework'].map(dir =>
    join(process.env.SystemRoot, 'Microsoft.NET', dir, 'v4.0.30319', 'csc.exe')).find(existsSync);
  if (!compiler) throw Error('系统缺少 .NET Framework 编译器');
  const dir = mkdtempSync(join(userData, 'window-focus-'));
  const binary = join(dir, 'WindowFocus.exe');
  const source = fileURLToPath(new URL('./WindowFocus.cs', import.meta.url));
  const options = { cwd: dir, windowsHide: true };
  let child, stopped = false, timer, pendingRelease = 0;
  const closed = (async () => {
    try {
      await new Promise((resolve, reject) => {
        const compile = spawn(compiler, ['/nologo', '/noconfig', '/optimize+', '/target:exe', '/out:' + binary, source],
          { ...options, stdio: 'ignore', timeout: 15000 });
        compile.once('error', reject);
        compile.once('close', code => code === 0 ? resolve() : reject(Error('无法编译窗口跟随组件')));
      });
      if (stopped) return;
      await new Promise((resolve, reject) => {
        child = spawn(binary, [String(process.pid)], { ...options, stdio: ['pipe', 'pipe', 'ignore'] });
        child.once('error', reject);
        child.once('close', resolve);
        child.stdin.on('error', () => {}); // 退出时可能与最后一次净空请求交错。
        if (pendingRelease) child.stdin.write('press ' + pendingRelease + '\n');
        createInterface({ input: child.stdout, crlfDelay: Infinity }).on('line', line => {
          if (stopped) return;
          const release = /^release ([1-9]\d{0,9})$/.exec(line);
          if (release) { onRelease?.(Number(release[1])); return; }
          const sample = parseWindowSample(line);
          if (sample) onSample(sample);
        });
      });
      if (!stopped) onFailure();
    } catch {
      if (!stopped) onFailure();
    } finally {
      clearTimeout(timer);
      await unlink(binary).catch(() => {});
      await rmdir(dir).catch(() => {});
    }
  })();
  return {
    closed,
    watchRelease(ticket) {
      if (stopped || !Number.isInteger(ticket) || ticket < 0 || ticket > 0x7fffffff) return false;
      if (!child) { pendingRelease = ticket; return true; }
      if (!child.stdin.writable) return false;
      child.stdin.write('press ' + ticket + '\n');
      return true;
    },
    requestSpace(id, pixels) {
      if (stopped || !child?.stdin.writable || !Number.isSafeInteger(id) || !Number.isSafeInteger(pixels)) return;
      child.stdin.write(id + ' ' + pixels + '\n');
    },
    stop() {
      if (stopped) return;
      stopped = true;
      if (child) {
        child.stdin.end();
        // 仅回收本次启动的子进程，不按名称查找或结束其它进程。
        timer = setTimeout(() => { if (child.exitCode === null) child.kill(); }, 1200);
        timer.unref();
      }
    },
  };
}

