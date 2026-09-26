// 本机修复（2026-09-26）：给 electron-builder 的 **portable 壳**打"禁用 Chromium 沙箱"补丁。
//
// 背景：本机（Windows 11 家庭版 Build 26200）上 Chromium 沙箱初始化失败 —— Electron 在**加载
//   electron/main.cjs 之前**就以 0x80000003（= -2147483645）退出，表现为"双击毫无反应、无窗口、
//   无 stderr、事件日志无记录，只有以管理员身份运行才能打开"。实测对照：
//     · 不带开关 / 只带 --user-data-dir                        → ❌ 0x80000003（与 userData 无关）
//     · 命令行 --no-sandbox / 环境变量 ELECTRON_DISABLE_SANDBOX=1 → ✅ 1~2 秒出窗口
//     · 在 main.cjs 里设 process.env / appendSwitch('no-sandbox') → ❌ 仍然崩（脚本执行时沙箱框架已初始化）
//     · 在 main.cjs 最开头写日志文件                            → 日志文件不存在 ⇒ 崩溃早于主脚本
//   ⇒ 唯一有效位置是"启动内部 exe 的那一层"，也就是这个 portable 壳。
//
// 为什么必须改 node_modules 里的模板：electron-builder 的 portable target **不提供任何注入点**：
//   · NsisTarget.js:275 硬编码 `readFile(templates/nsis/portable.nsi)`，`nsis.script` 不生效；
//   · NsisTarget.js:548 `if (!this.isPortable)` 才 include 用户的 `nsis.include`。
//   所以只能"打包前改写这份模板"。本脚本做法：**以官方模板为基准做两处字符串注入**（而不是整体替换），
//   因此 electron-builder 升级后其余改进仍会保留；原始模板会备份到 build/portable.nsi.orig 供回滚。
//
// 幂等：已含标记则直接跳过；找不到预期行会**报错退出**（模板变了就人工看一眼，不要静默打不上）。
// 用法：node tools/patch-portable-nsi.mjs        （由 package.json 的 dist 脚本自动调用）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MARK = 'NBA_MANAGER_NO_SANDBOX_PATCH';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tpl = path.join(root, 'node_modules', 'app-builder-lib', 'templates', 'nsis', 'portable.nsi');
const bak = path.join(root, 'build', 'portable.nsi.orig');

if (!fs.existsSync(tpl)) {
  console.error('❌ 找不到 portable.nsi 模板：' + tpl + '\n   （请先 npm ci 安装依赖）');
  process.exit(1);
}

let s = fs.readFileSync(tpl, 'utf8');

if (s.includes(MARK)) {
  console.log('✅ portable.nsi 已含无沙箱补丁，跳过');
  process.exit(0);
}

// 0) 首次打补丁前备份官方原始模板（便于回滚 / 审计）
fs.mkdirSync(path.dirname(bak), { recursive: true });
if (!fs.existsSync(bak)) {
  fs.writeFileSync(bak, s, 'utf8');
  console.log('📦 已备份原始模板 → build/portable.nsi.orig');
}

// 1) 定位 ExecWait 那一行（模板若改版会匹配失败 → 报错而不是静默跳过）
const execRe = /^([ \t]*)ExecWait "\$INSTDIR\\\$\{APP_EXECUTABLE_FILENAME\} \$R0" \$0[ \t]*$/m;
const m = s.match(execRe);
if (!m) {
  console.error('❌ 未能在 portable.nsi 中定位 ExecWait 启动行（模板可能已随 electron-builder 升级变化）。');
  console.error('   请人工检查 ' + tpl + ' 中启动内部 exe 的那一行，再更新本脚本。');
  process.exit(1);
}
const indent = m[1];

// 2) 注入：环境变量（覆盖内部 exe 及其所有子进程）+ 命令行参数（双保险）
const injected =
  `${indent}; ${MARK}: force-disable Chromium sandbox for the inner app.\n` +
  `${indent}; 本机 Chromium 沙箱初始化失败会让 Electron 在 main.cjs 之前以 0x80000003 退出（详见 PROJECT_LOG §10.34）。\n` +
  `${indent}System::Call 'Kernel32::SetEnvironmentVariable(t, t)i ("ELECTRON_DISABLE_SANDBOX", "1").r0'\n`;

s = s.replace(execRe, (line) =>
  injected + line.replace('$R0" $0', '$R0 --no-sandbox" $0')
);

fs.writeFileSync(tpl, s, 'utf8');
console.log('✅ 已给 portable.nsi 打好无沙箱补丁：ELECTRON_DISABLE_SANDBOX=1 + 内部 exe 追加 --no-sandbox');
