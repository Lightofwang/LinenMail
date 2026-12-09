# LinenMail 架构与代码验收报告

## 审查元数据

- **验收模式**：模式 B（架构师 + Bug 猎人双视角验收）
- **审查日期**：2026-12-09
- **审查对象**：`7bdc4bc` — `docs: add application screenshots and update README overview`（10 files changed, +744 / -46）
- **当前远程 HEAD**：`474704c`（`docs(guard): add reply UX overhaul spec for mobile and desktop`；注：AI Studio 尚未针对该新需求提交业务代码，本轮验收针对最新未验收的代码提交 `7bdc4bc`）
- **验收结论**：`**[REJECT]**`（应用主逻辑、5 张脱敏截图与 `README.md` 质量优秀，但存在 1 项 Windows 平台脚本直接崩溃 Bug 与 1 项 3.55 MB 历史冗余图片漏清理导致安装包污染，需轻量修复后复检）

---

## 一、编译、静态检查与产物验证

| 检查项 | 执行环境 / 命令 | 结果 | 关键实测数据 |
| --- | --- | --- | --- |
| 前端 TypeScript 类型与静态检查 | Node `v22.21.1` / `npm run lint` | **PASS** | 退出码 `0`，耗时 `5.51s`，0 错误 |
| 前端生产构建 | Node `v22.21.1` / `npm run build` | **PASS** | 退出码 `0`，耗时 `6.41s`（Vite built in `872ms`；`dist/assets/index-wM4VXSZ1.js` `986.07 kB`） |
| Rust 后端编译检查 | `cargo check --manifest-path src-tauri/Cargo.toml` | **PASS** | 退出码 `0`，耗时 `13.00s`（仅 3 条既有非阻塞 warning，本次提交未改动 Rust 代码） |
| 生产包演示数据隔离检查 | 检索 `dist/assets/*.js` | **PASS** | `DIST_DEMO_LEAK=false`（`demoFixtures.ts` 与 `DemoToastShowcase.tsx` 已被完全 tree-shake 剔除） |
| 历史冗余静态资源清理检查 | 核查 `public/assets/aistudio/` 与 `dist/assets/aistudio/` | **FAIL** | `REF_COUNT=0`，但目录内仍有 **36 个文件（3,724,991 字节 ≈ 3.55 MB）** 未删除，且 `DIST_AISTUDIO_EXISTS=True` |
| 截屏脚本 Windows Node 22 兼容性复现 | Node `v22.21.1` 复现 `spawn(vite.cmd, ...)` | **FAIL** | 同步抛出 `SYNC_ERR: EINVAL spawn EINVAL` |

### 截图与 README 人工目视审查

- 已逐张目视检查 `docs/screenshots/` 全部 5 张图片：
  - `docs/screenshots/desktop-inbox.png`（173 KB）— 暖纸张三栏主界面，排版清晰，脱敏数据完整。
  - `docs/screenshots/desktop-compose-ai.png`（91 KB）— 写信编辑 + AI 润色入口，布局干净。
  - `docs/screenshots/desktop-toast-styles.png`（122 KB）— 4 款纸感桌面弹窗集中展示，视觉质感出色。
  - `docs/screenshots/desktop-settings.png`（132 KB）— 系统设置工作台，准确展示全局默认弹窗与过滤规则三态联动。
  - `docs/screenshots/mobile-inbox.png`（143 KB）— 390×844 移动端窄屏收件箱与底部导航，清晰度良好。
- 5 张图均满足单张 ≤ 500 KB、无真实账号/密码/API Key 泄露、`README.md` 全部使用相对路径 `./docs/screenshots/...` 且已将旧的 `native-tls` 描述同步更新为 `rustls`。

---

## 二、架构红线与运行时 Bug 猎杀核查

### 1. 架构红线审查
- **红线 1（SQLite 表结构兼容性）**：**PASS**（本次提交未修改 `src-tauri/src/db.rs` 或数据库 Schema）。
- **红线 2（前端职责边界与安全隔离）**：**PASS**（`src/App.tsx` 中 `?demoView=` 逻辑严格限定在 `import.meta.env.DEV && !mailService.isDesktop()` 内，动态 `import()` 隔离，跳过 `localStorage` 持久化，且未触碰任何真实凭证逻辑）。

### 2. 运行时 Bug 猎杀清单
- **清单 1（Rust Panic 零容忍）**：**PASS**（无 Rust 代码改动）。
- **清单 2（异步状态与前端竞态）**：**PASS**（`src/App.tsx` 动态加载 `DemoToastShowcase` 与 `demoFixtures` 均带有 `cancelled` 卸载守卫与 `.catch()` 兜底 `setWebStorageReady(true)`）。
- **清单 3（数据一致性与类型对齐）**：**PASS**（`src/data/demoFixtures.ts` 新增的 `DEMO_COMPOSE_PREFILL` 与 `FilterRuleItem` 新字段对齐）。
- **清单 4（跨平台构建产物与脚本健壮性）**：**FAIL**（见下方缺陷 #1 与 #2）。

---

## 三、分级问题清单

### `[严重/闪退级]`

1. **`scripts/capture-screenshots.mjs` 在 Windows（Node.js 20.12.2+ / 22+）直接执行必抛 `Error: spawn EINVAL` 崩溃**
   - **位置**：`scripts/capture-screenshots.mjs:243-258`、`scripts/capture-screenshots.mjs:287-293`
   - **根因**：受 Node.js CVE-2024-27980 安全修复影响，在 Windows 上直接对 `.cmd`（`node_modules/.bin/vite.cmd` 或 `npx.cmd`）调用 `child_process.spawn()` 且未传 `shell: true` 时会直接同步抛出 `Error: spawn EINVAL`（已在本机 Node `v22.21.1` 实测复现：`SYNC_ERR: EINVAL spawn EINVAL`）。而 `README.md:159` 与 `183` 明确要求在 Windows + Node.js 22+ 环境下运行 `node scripts/capture-screenshots.mjs`，导致新交付的自动化截屏工具在项目主力平台上开箱即崩。
   - **修复方案**：
     - 优先直接通过 Node 自身启动 Vite 入口脚本，避免依赖 `.cmd` 和 `shell: true`：
       ```js
       const viteJsEntry = path.join(ROOT_DIR, 'node_modules', 'vite', 'bin', 'vite.js');
       const useLocalVite = fs.existsSync(viteJsEntry);
       const viteCmd = useLocalVite ? process.execPath : process.platform === 'win32' ? 'npx.cmd' : 'npx';
       const viteArgs = useLocalVite
         ? [viteJsEntry, '--port', String(PORT), '--strictPort', '--host', '127.0.0.1', '--bypass-lock']
         : ['vite', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1', '--bypass-lock'];
       const viteProc = spawn(viteCmd, viteArgs, {
         cwd: ROOT_DIR,
         stdio: ['ignore', 'pipe', 'pipe'],
         shell: !useLocalVite && process.platform === 'win32',
         env: { ...process.env, BROWSER: 'none' },
       });
       ```
     - 直接以 `process.execPath` 启动 `vite.js` 后，不仅彻底规避 Windows `EINVAL` 报错，同时 `finally` 中的 `viteProc.kill()` 也能直接终止 Vite Node 进程而不留下孤儿进程；为兜底 `npx.cmd` 分支，也建议监听 `viteProc.on('error', ...)` 防止未捕获异常中断 `finally` 清理。

### `[逻辑/体验级]`

2. **规格漏项：`public/assets/aistudio/` 下的 36 张历史未引用图片（约 3.55 MB）未清理，持续污染打包产物**
   - **位置**：`public/assets/aistudio/`（共 36 个 `.png` / `.jpg` 等历史设计调试文件，总计 `3,724,991` 字节）
   - **现象与影响**：全仓库在 `src/`、`index.html`、`README.md` 中对 `aistudio` 的引用数为 `0`，但该目录未被删除。由于文件位于 `public/` 目录下，Vite 在 `npm run build` 时会无条件原样复制到 `dist/assets/aistudio/`（实测 `DIST_AISTUDIO_EXISTS=True`），导致 Windows 安装包、便携版、macOS DMG 与 Android APK 全部平白多打包约 3.55 MB 无用资源。
   - **修复方案**：删除 `public/assets/aistudio/` 整个目录，重新执行 `npm run build` 确认 `dist/assets/aistudio` 不再存在。

### `[架构建议]`

3. **`scripts/capture-screenshots.mjs` 系统浏览器降级路径的移动端视口说明**
   - **位置**：`scripts/capture-screenshots.mjs:210-229`
   - **说明**：`captureWithSystemChrome` 在无 Playwright 环境下降级调用 Chrome/Edge `--headless=new` 时，针对 `mobile-inbox.png` 仅设置了 `--window-size=390,844` 与 `--force-device-scale-factor=2`，未附加移动设备 User-Agent（`--user-agent=...`）。虽然当前 LinenMail 移动端布局主要依赖 CSS 断点与视口宽度，不会影响渲染，但建议在 `shot.isMobile` 时补上标准移动端 UA 参数，保证降级路径与 Playwright 截图行为高度一致。

---

## 四、复检通过条件

1. 修复 `scripts/capture-screenshots.mjs` 的 Windows Node 22+ `spawn` 启动逻辑，确保在 Windows PowerShell + Node 22 环境下运行 `node scripts/capture-screenshots.mjs` 不再报 `EINVAL` 且退出时无残留 Vite 进程。
2. 删除零引用的 `public/assets/aistudio/` 目录，确保 `npm run build` 产物中不再生成 `dist/assets/aistudio/`。
3. 保持 `npm run lint`、`npm run build` 与 `cargo check` 全绿，且不引入新的非必要改动。
