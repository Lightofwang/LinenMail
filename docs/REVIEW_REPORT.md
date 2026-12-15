# LinenMail 架构与代码验收报告

## 审查元数据

- **验收模式**：模式 B（架构师 + Bug 猎人双视角验收）
- **审查日期**：2026-12-15
- **审查对象**：`c34ea25`（11 files changed, +113 / -53）
  - `c34ea25` — `docs: update readme screenshots and visual previews`
- **改动文件**：`README.md`、`scripts/capture-screenshots.mjs`、`src/App.tsx`、`src/services/mailService.ts`、`docs/screenshots/{desktop-inbox,desktop-compose-ai,desktop-settings,desktop-toast-styles,mobile-inbox,mobile-detail,mobile-compose}.png`
- **验收结论**：`**[PASS]**`（一次通过！7 张 2x 高清全端真实界面截图已完整刷新并与 `README.md` 一一对应，全部使用脱敏演示数据且严格位于 `docs/screenshots/` 零污染安装包；`src/App.tsx` 与 `src/services/mailService.ts` 的预览参数严格包裹在 `import.meta.env.DEV` 内，生产构建 tree-shake 零残留；前后端编译全绿）

---

## 一、编译与构建验证

| 检查项 | 执行环境 / 命令 | 结果 | 实测数据 |
| --- | --- | --- | --- |
| 前端 TypeScript 类型检查 | Node `v22.21.1` / `npx tsc --noEmit` | **PASS** | 退出码 `0`，0 错误 |
| 前端生产构建 | Node `v22.21.1` / `npm run build` | **PASS** | 退出码 `0`，Vite built in `442ms`（`index-DQDZj5wa.js` `1,155.05 kB`） |
| Rust 后端编译检查 | `cargo check --manifest-path src-tauri/Cargo.toml` | **PASS** | 退出码 `0`，耗时 `3.63s`，**零新增 warning**（仍为历史既有 3 条） |

---

## 二、架构红线与 QA 排雷核查

1. **生产构建隔离红线（`import.meta.env.DEV`）**：**PASS**
   - `src/App.tsx` 新增的 `mobileDetail` 预览参数严格受 `if (!import.meta.env.DEV || mailService.isDesktop()) return null;` 守卫；
   - `src/services/mailService.ts` 新增的 `isDevMobileDemoPreview()` 严格受 `if (!import.meta.env.DEV || typeof window === 'undefined') return false;` 守卫，生产环境由 Vite 静态消除，绝不会影响桌面/Android 正式包运行时判断。
2. **安装包体积零污染与隐私红线**：**PASS**
   - 全部 7 张截图（桌面 4 张 + 移动端 3 张）均存放在 `docs/screenshots/`，未污染 `public/` 与 `dist/`；
   - 实图抽检 `desktop-inbox.png`、`desktop-settings.png`、`mobile-inbox.png`、`mobile-detail.png`、`mobile-compose.png`：画质清晰（2x DPR）、完整展示了最新 8 项减法后的「AI 助手 ⌄」顶栏、5 项精简系统设置、单行 44px 移动顶栏与 6 封同屏列表，全程使用脱敏虚拟演示数据，零个人隐私泄露。
3. **README 链接与脚本健壮性**：**PASS**
   - `README.md` 内 7 处 `./docs/screenshots/*.png` 路径与仓库文件 100% 匹配，无裂图；
   - `scripts/capture-screenshots.mjs` 支持通过 `SCREENSHOT_BASE_URL` 复用已有开发服务器，并在 `finally` 中安全判空关闭临时 Vite 进程。

---

## 三、结论

无阻断项与回归风险，文档预览与代码均已达到直接发布标准。
