// ⚠️ 必须最先执行：Windows 某系统组件会把字面量 %SystemDrive%\ProgramData\Microsoft\Windows\Caches
// 缓存目录创建在"进程工作目录"下（从桌面双击 exe → 桌面残留 %SystemDrive% 文件夹）。
// ① 先记住原始工作目录；② 在加载 electron 前立刻把工作目录切到 exe 所在目录规避；
// ③ 系统组件创建该目录的时机早于本脚本（且 portable 壳自身也会在壳进程 cwd 造一份），
//    故启动后每 3 秒循环删除残留，退出时再兜底一次。
// ⚠️ 沙箱问题（2026-09-26 本机实测，改动启动逻辑前务必先读这段）：
// 本机（Windows 11 家庭版 Build 26200）上 **Chromium 沙箱初始化失败** → Electron 在**加载本文件之前**
//   就以 0x80000003（= -2147483645）退出：双击毫无反应、无窗口、无 stderr、事件日志无记录，
//   只有"以管理员身份运行"才能打开（管理员令牌下沙箱能初始化成功）。
// 证据链（同一个 exe，每项各观察 8 秒）：
//   · 不带开关 / 只带 --user-data-dir                → ❌ 0x80000003（**证明与 userData 无关**）
//   · 命令行 --no-sandbox / 环境变量 ELECTRON_DISABLE_SANDBOX=1 → ✅ 1~2 秒出窗口（5 进程 + 窗口）
//   · 在本文件里 `process.env.ELECTRON_DISABLE_SANDBOX='1'`     → ❌ 仍然崩
//   · 在本文件最前面写日志文件                       → **日志文件根本没生成**，证明崩溃早于本文件执行
// ⇒ **禁用沙箱必须在"启动进程的那一层"完成**，写在本文件里一定太晚（沙箱框架已初始化）。
//   本项目的落点：`build/portable.nsi`（portable 壳在 ExecWait 之前设 ELECTRON_DISABLE_SANDBOX=1，
//   并给内部 exe 追加 --no-sandbox 参数）—— 见 PROJECT_LOG §10.34。
// 下面两行 appendSwitch 历史上被误认为"已经关掉沙箱"（v1.0.1），实测**单独不足以**关掉它，
// 保留仅为兼容"命令行已带 --no-sandbox"的启动方式，不要再把它们当作修复手段。

const _origCwd = (() => { try { return process.cwd(); } catch { return null; } })();
try { process.chdir(require('path').dirname(process.execPath)); } catch { /* 切不动就算了 */ }
const _cleanupSystemDriveDirs = () => {
  const { rmSync } = require('fs');
  const { join, dirname } = require('path');
  const home = process.env.USERPROFILE || '';
  const targets = new Set([
    _origCwd, dirname(process.execPath),
    process.env.PORTABLE_EXECUTABLE_DIR || null,
    home ? join(home, 'Desktop') : null,
    home,
  ]);
  for (const t of targets) {
    if (!t) continue;
    try { rmSync(join(t, '%SystemDrive%'), { recursive: true, force: true }); } catch { /* 删不掉就算了 */ }
  }
};
const _cleanupTimer = setInterval(_cleanupSystemDriveDirs, 3000);
if (_cleanupTimer.unref) _cleanupTimer.unref();
process.on('exit', _cleanupSystemDriveDirs);

const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');

// ---------- 渲染器沙箱开关（⚠️ 历史遗留；真正生效的落点在打包壳，不要以为写在这里就够了）----------
// v1.0.1 起这里有两行 appendSwitch，当时的注释**误以为**这样就已经关掉沙箱。2026-09-26 实测推翻：
//   · 保留沙箱 → 启动阶段崩溃 0x80000003（"双击没反应"）；
//   · 关掉沙箱 → 1~2 秒出窗口 —— 但真正能关掉它的是命令行 `--no-sandbox` 或环境变量
//     `ELECTRON_DISABLE_SANDBOX=1`（二者都在**进程创建时**生效），**不是**下面这两行
//     （它们执行时沙箱框架已初始化，单独使用实测仍然崩，见文件头部的证据链）。
// 本项目的实际落点：`tools/patch-portable-nsi.mjs` → 改写 electron-builder 的 `portable.nsi`，
//   由 portable 壳设 ELECTRON_DISABLE_SANDBOX=1 并给内部 exe 追加 --no-sandbox（PROJECT_LOG §10.34）。
// 保留下面两行：对"外部已带 --no-sandbox"的启动方式无副作用，并顺带关掉 GPU 沙箱。
app.commandLine.appendSwitch('no-sandbox');
app.commandLine.appendSwitch('disable-gpu-sandbox');

// ---------- v1.0.2：userData 写不了会让 app 直接起不来 ----------
// 症状：普通用户双击没反应 / 黑屏，但"以管理员身份运行"就正常——因为 app 初始化必须写 userData
//   （权限策略、目录被提权创建、只读重定向等都会让普通用户写不进去）。
// 策略：**先真实写探针文件探测默认 userData（%APPDATA%\NBA经理）能不能写**——
//   （Windows 上 fs.accessSync(W_OK) 不查 NTFS ACL，容易误报可写）；
//   写不了才回退到 portable exe 所在真实目录（PORTABLE_EXECUTABLE_DIR 优先于临时解压目录）。
function canWriteDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const probe = path.join(dir, `.write_probe_${process.pid}`);
  fs.writeFileSync(probe, '1', 'utf-8');
  fs.unlinkSync(probe);
}
try {
  canWriteDir(app.getPath('userData'));
} catch {
  try {
    const exeDir = process.env.PORTABLE_EXECUTABLE_DIR || path.dirname(process.execPath);
    const fallback = path.join(exeDir, 'NBA经理-data');
    canWriteDir(fallback);
    app.setPath('userData', fallback);
    console.warn('[nba-manager] 默认 userData 不可写，已回退到程序所在目录：' + fallback);
  } catch { /* 实在不行就用默认路径继续尝试 */ }
}

// ---------- 单实例锁：避免开两个窗口写同一个存档 ----------
// ⚠️ 这里**绝对不能** process.exit()：在受限环境（沙箱 / 权限策略 / 驱动）下
//   requestSingleInstanceLock() 可能直接返回 false，一旦 exit 就永远起不来（无窗口、无报错）。
//   正确做法：只 quit()，并在下面的 whenReady 里用 gotLock 挡住建窗（避免"黑屏窗口"）。
// ⚠️ 单实例锁只是"防多开写坏存档"，**失败时绝对不能退出程序**：
//   在受限权限 / 企业安全策略 / 沙箱环境下 requestSingleInstanceLock() 会直接返回 false，
//   一旦在这里 quit，用户看到的就是"双击毫无反应，只有管理员运行才能打开"（v1.0.1 实测症状）。
//   所以锁不可用时退化为"允许开多个窗口"，优先保证游戏能启动。
//   需要临时跳过多开保护：设环境变量 NBA_SKIP_SINGLE_INSTANCE=1。
const gotLock = process.env.NBA_SKIP_SINGLE_INSTANCE === '1' ? true : app.requestSingleInstanceLock();
if (gotLock) {
  app.on('second-instance', () => {
    const win = BrowserWindow.getAllWindows()[0];
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });
} else {
  console.warn('[nba-manager] 单实例锁不可用（受限环境）—— 继续启动，允许多开');
}

// ---------- 窗口 ----------
// v1.1.1：应用图标（打包 extraResources 复制到 resources/icon.png）→ 窗口/任务栏图标与 exe 文件图标一致
function appIcon() {
  try {
    const cand = path.join(path.dirname(process.execPath), 'resources', 'icon.png');
    return fs.existsSync(cand) ? cand : undefined;
  } catch { return undefined; }
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1100,
    minHeight: 700,
    title: 'NBA 经理',
    icon: appIcon(),
    autoHideMenuBar: true,
    backgroundColor: '#0d1117',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false
    }
  });
  win.setMenuBarVisibility(false);

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    win.loadURL(devUrl);
  } else {
    win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }
  return win;
}

// ---------- 存档目录：%APPDATA%/NBA经理/saves ----------
function savesDir() {
  const dir = path.join(app.getPath('userData'), 'saves');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function safeName(name) {
  const n = String(name || '').replace(/[\\/:*?"<>|]/g, '_').replace(/^\.+|\.+$/g, '').trim();
  return n || 'slot';
}

ipcMain.handle('save:write', (e, name, data) => {
  const file = path.join(savesDir(), safeName(name) + '.json');
  const tmp = `${file}.tmp.${process.pid}`;
  try {
    fs.writeFileSync(tmp, JSON.stringify(data), 'utf-8');
    fs.renameSync(tmp, file);
    return { ok: true, file };
  } catch (err) {
    try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch { /* ignore */ }
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
});

ipcMain.handle('save:list', () => {
  const dir = savesDir();
  const out = [];
  for (const f of fs.readdirSync(dir)) {
    if (f.endsWith('.json')) {
      const full = path.join(dir, f);
      try {
        const st = fs.statSync(full);
        out.push({ name: f.replace(/\.json$/, ''), mtime: st.mtimeMs, size: st.size });
      } catch { /* ignore */ }
    }
  }
  out.sort((a, b) => b.mtime - a.mtime);
  return out;
});

ipcMain.handle('save:read', (e, name) => {
  const file = path.join(savesDir(), safeName(name) + '.json');
  if (!fs.existsSync(file)) return { ok: false, error: '存档不存在' };
  try {
    return { ok: true, data: JSON.parse(fs.readFileSync(file, 'utf-8')) };
  } catch (err) {
    return { ok: false, error: '存档损坏: ' + err.message };
  }
});

ipcMain.handle('save:remove', (e, name) => {
  const file = path.join(savesDir(), safeName(name) + '.json');
  if (fs.existsSync(file)) fs.unlinkSync(file);
  return { ok: true };
});

// ---------- 启动 ----------
app.whenReady().then(() => {
  // 注意：这里**不能**用 gotLock 挡住建窗——锁在受限环境下会失败，但窗口必须照建
  createWindow();
  // 自测模式：验证主进程链路后自动退出（构建验证用）
  if (process.env.DSH_AUTOQUIT_MS) {
    setTimeout(() => app.quit(), Number(process.env.DSH_AUTOQUIT_MS));
  }
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  app.quit();
});
