# 🏀 NBA 经理（单机版）

一款离线单机 NBA 球队经理游戏（Electron 33 + React 19 + TypeScript + Vite）。从选队、建队风格、
阵容轮换、交易、自由市场、选秀大会到季后赛与赛季奖项全流程经营，含真实 NBA 2K27 评分名单、
真实球员头像与 50 张 NBA 官方比赛照片背景。

当前版本 **v1.0.3**（公测版）。本机打包壳已内建"禁沙箱"补丁（`tools/patch-portable-nsi.mjs`）并启用便携版内置压缩（`portable.useZip: true`），绕开非交互环境下 7-Zip `0xC0000142` 报错并加快双击解压启动。

## 功能亮点

- 真实名单（NBA 2K27 公开评分 · 2026-27 赛季 · 450 人 + 自由球员 115 人），球员全中文化
- 18 项 2K 风格技能面板 + 总评平衡算法（均值 + 长处补偿）；2K 官方评分与算法总评并列展示
- 潜力 1-10 星成长体系（18-25 黄金期 ×3 / 26-29 稳步期 ×2 × 出场时间系数，自动加点优先突出能力、单项 ≤90）
- 双位置系统（主/副位置拖拽互换、能力自动适配；**换位不影响交易身价**）
- 赛季奖项（MVP / DPOY / 最佳第六人 / 最佳新秀 + 最佳阵容 / 防守阵容 / 新秀阵容，均带场均数据）与 FMVP
- 可操作的选秀大会（80 人池、60 签：30 首轮先选 + 30 次轮；乐透 14 队抽签；新秀薪资阶位；
  未来 3 年首轮/次轮签可交易，签位价值随战绩浮动）
- 自由市场 7 天窗口 + 简化劳资（工资帽 1.54 亿 / 税线 1.87 亿 / 硬顶 2 亿）
- 交易估值模型（75 能力基线、每 +10 翻倍）+ **核心壁垒**（OVR ≥85 只能用同等或更强的核心换）
  + **队内前二当家 1.5 倍要价** + 球员锁定（不被 AI 报价）
- 球队定位（争冠 / 补强 / 重建）：20 场后按战绩修正（胜率 <20% 直接重建）；
  40 场后落后本分区第 8 ≥10 个胜场也直接重建
- 球队气质（青春风暴·球星成色二选一 + 铁血·更衣室·商业三选一）、羁绊标签、执教风格
- 伤病系统（同步到阵容卡片）、球队动态事件的处理选项、季后赛 7 列对位图与提前晋级展示
- UI：50 张 NBA 官方比赛照片 5 秒轮换（主菜单与游戏内都可见）、新手规则页 / 老手直入分流、
  位置卡片内直接改上场时间与球权（拖拽排序 / 拖到另一列主副互换）、数据榜全量实时（常规赛 / 季后赛分开）

## 运行方式

```bash
npm ci            # 安装依赖（Node 18+）
npm run dev       # 开发模式（浏览器预览）
npm run build     # 仅构建前端
npm run dist      # 打补丁 + 构建 + 打包 Windows 便携版（release/）
```

打包产物为免安装的 `NBA-Manager-x.y.z.exe`（Windows x64），并在 release 里附一个兜底启动器
`备用启动（双击没反应时用）.cmd`。工程从本地直接构建，无需联网。

⚠️ **本机打包/测试的三条注意事项**（详见 `PROJECT_LOG.md` §10.34–§10.36）：
- `npm run dist` 的第一步会跑 `tools/patch-portable-nsi.mjs`，给 electron-builder 的 `portable.nsi`
  注入"禁沙箱"（否则本机双击打不开）；升级 electron-builder 后若该脚本定位不到模板行会报错退出（预期保护）。
- 打包/构建前把 `$env:TEMP` / `$env:TMP` 指到项目内目录，否则 esbuild 可能报
  `remove %TEMP%\esbuild-<hash>: Access is denied`。
- 在 DSH 会话里跑 exe / ui-smoke 之前先 `Remove-Item Env:ELECTRON_RUN_AS_NODE`，
  否则 Electron 会以纯 Node 模式启动（`bad option`、退出码 9），看起来像"exe 坏了"。

## 项目结构

```
src/             前端与游戏引擎（React + TypeScript）
  engine/        引擎：类型/生成/模拟/赛季/交易/休赛期/奖项/自测
  ui/            界面组件（含 backdrops.ts 背景轮换）
  assets/        球队 logo（NBA 官方 CDN SVG）、球员头照、50 张主菜单背景
electron/        Electron 主进程（单实例锁降级 / userData 探测与回退 / 存档读写）
build/           打包资源（icon.png、portable.nsi.orig = electron-builder 官方模板备份）
tools/           数据转换、抓取与构建脚本（含 patch-portable-nsi.mjs 打包补丁）
使用说明.txt      完整玩法与规则说明（顶部是最新版本段）
PROJECT_LOG.md   项目迁移档案（需求演化史、引擎规则速查、源码/UI 地图、验证链、踩坑经验）
HANDOFF_PROMPT.md 新会话开场白
```

## 数据来源与版权

- 名单数据来自 NBA 2K27 公开评分（2kratings.com 数据源），仅供个人娱乐，请勿公开传播或商用
- 球队图标与球员头照来自 NBA 官方公开 CDN，打包为本地资源仅做个人游戏展示
- 主菜单背景为 NBA 官网各版块的官方比赛照片（`tools/fetch-nba-photos.ps1` 抓取并统一压缩为 1920×1080）
- 劳资规则为简化版，与真实 NBA 劳资协议有差距

## 自测

```bash
cmd /c node_modules\.bin\tsc.cmd -p .\tsconfig.json
cmd /c node_modules\.bin\esbuild.cmd src/engine/selfTest.ts --bundle --platform=node --format=cjs --outfile=tools/.selfTest.cjs
node tools/.selfTest.cjs
```

虚构 + 真实名单双跑全季模拟、季后赛、休赛期、奖项、交易、选秀、存档迁移等 390+ 断言（全绿才发版）。
