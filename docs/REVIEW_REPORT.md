# LinenMail 架构与代码验收报告

## 审查元数据

- **验收模式**：模式 B（架构师 + Bug 猎人双视角复检）
- **审查日期**：2026-12-09
- **审查对象**：`fd7ee2d` — `chore(screenshots): update desktop inbox screenshot and fix script handling`（3 files changed, +79 / -33）
- **改动文件**：`scripts/capture-screenshots.mjs`、`src/views/MainInboxView.tsx`、`docs/screenshots/desktop-inbox.png`
- **综合验收结论**：`**[REJECT]**`（上一轮指出的 3 项代码 Bug 已全部高质量修复并通过实测验证；但目视审查新截图 `desktop-inbox.png` 时发现 **1 处桌面端 1280px 阅读顶栏按钮遮挡左侧标签胶囊的 UI 重叠 Bug**，且 `public/assets/aistudio/` 3.55 MB 历史垃圾图片仍未清理）

---

## 一、编译、静态检查与定向修复验证

| 检查项 | 执行环境 / 命令 | 结果 | 实测数据 |
| --- | --- | --- | --- |
| 前端 TypeScript 类型检查 | Node `v22.21.1` / `npm run lint` | **PASS** | 退出码 `0`，耗时 `1.03s`，0 错误 |
| 前端生产构建 | Node `v22.21.1` / `npm run build` | **PASS** | 退出码 `0`，耗时 `1.22s`（Vite built in `386ms`） |
| Rust 后端编译检查 | `cargo check --manifest-path src-tauri/Cargo.toml` | **PASS** | 退出码 `0`，耗时 `1.50s`（零 Rust 改动） |
| Windows Node 22 Vite 启动修复复测 | `execFileSync(process.execPath, [vite.js, '--version'])` | **PASS** | `VITE_SPAWN_OK=vite/8.4.1 win32-x64 node-v22.21.1`（`EINVAL` 彻底解决） |
| `MainInboxView.tsx` 3 项代码修复复测 | 审查 `fd7ee2d` 代码 diff | **PASS** | `junk` 恢复入口、手机折叠底栏草稿透传、空收件人守卫与右键竞态均已妥善修复 |
| 桌面截图目视 UI 验收 | 检查 `docs/screenshots/desktop-inbox.png` | **FAIL** | 1280px 视口下阅读页顶栏右侧「翻译邮件」向左溢出并遮挡了左侧「■ 设计评审」标签 |
| 冗余静态资源清理复测 | 检查 `public/assets/aistudio` 与 `dist/assets/aistudio` | **FAIL** | `PUBLIC_AISTUDIO_EXISTS=True`、`DIST_AISTUDIO_EXISTS=True`（36 个文件约 3.55 MB 仍在打包产物中） |

---

## 二、架构红线与运行时 Bug 猎杀核查

- **架构红线 1（凭证零泄露）**：**PASS**
- **架构红线 2（数据库与便携模式）**：**PASS**
- **Bug 猎杀清单 1–3（IPC 契约 / Rust 零 Panic / 异步竞态与内存泄漏）**：**PASS**（`scripts/capture-screenshots.mjs` 新增了 `viteProc.on('error')`、`viteProc.on('exit')` 与 `waitForServer` 早退检查；`MainInboxView.tsx` 新增 `pendingQuickReplyMailIdRef` 消除了跨邮件右键「快捷回复」竞态）
- **Bug 猎杀清单 4（布局边界与构建产物）**：**FAIL**（见下方问题 #1、#2）

---

## 三、分级问题清单

### `[逻辑/体验级]`

1. **【新发现 — 截图实锤】桌面端 1280px 常见视口下，阅读页顶栏右侧按钮过多导致「翻译邮件」遮挡左侧个人标签胶囊**
   - **位置**：`src/views/MainInboxView.tsx:1985-2145`（实测现象见 `docs/screenshots/desktop-inbox.png` 右上角）
   - **现象与影响**：在 1280×800 三栏桌面布局下，阅读栏正文宽度约 `580–620px`。本次新增「回复」（及多参与者时的「回复全部」）文字胶囊后，右侧 8–9 个按钮总宽度超出可用空间，而顶栏外层 `flex items-center justify-between` 未设置 `flex-wrap`，导致右侧「翻译邮件」按钮直接覆盖在左侧「■ 设计评审」标签胶囊上方（遮住后半个字）；若同时存在「回复全部」或「恢复到收件箱」，遮挡会进一步恶化。
   - **修复方案**：
     1. 将 `MainInboxView.tsx:1985` 顶栏容器改为 `hidden md:flex flex-wrap items-center justify-between gap-x-3 gap-y-2`，确保空间不足时自然折行，绝不重叠遮挡；
     2. 将 `MainInboxView.tsx:2022` 右侧操作组改为 `relative flex flex-wrap items-center justify-end gap-1 xl:gap-gutter-xs ml-auto`；
     3. 在 `md–lg` 紧凑桌面宽度下适当精简文字胶囊横向内边距（如 `px-2.5 py-1 text-label-sm xl:px-gutter-md xl:py-gutter-xs xl:text-label-md`，并在 `< xl` 时将「翻译邮件」紧凑显示为「翻译」），让 1280px 常见屏幕下标签与主操作按钮能舒展排在同一行且零重叠；
     4. 修复后重新运行 `node scripts/capture-screenshots.mjs` 更新 `docs/screenshots/desktop-inbox.png` 验证效果。

2. **【历史遗留】`public/assets/aistudio/` 目录下 36 张零引用图片（约 3.55 MB）仍未删除**
   - **位置**：`public/assets/aistudio/`
   - **影响**：每次 `npm run build` 仍会被 Vite 原样拷贝到 `dist/assets/aistudio/`，持续膨胀 Windows / macOS / Android 安装包体积。
   - **修复方案**：彻底删除 `public/assets/aistudio/` 目录（若 AI Studio 网页环境不便批量删除二进制图片，可由开发者在本地终端执行 `git rm -r public/assets/aistudio` 提交）。

---

## 四、复检通过条件

1. 修复桌面阅读页顶栏在 1280px 视口下的按钮重叠遮挡问题，并刷新 `docs/screenshots/desktop-inbox.png` 确认视觉零遮挡。
2. 删除零引用的 `public/assets/aistudio/` 目录，确保 `npm run build` 后不再生成 `dist/assets/aistudio/`。
3. 保持 `npm run lint`、`npm run build` 与 `cargo check` 全绿。
