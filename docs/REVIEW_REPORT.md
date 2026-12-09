# LinenMail 架构与代码验收报告

## 审查元数据

- **验收模式**：模式 B（架构师 + Bug 猎人双视角最终复检）
- **审查日期**：2026-12-09
- **审查范围**：`7bdc4bc` → `ff19d27` → `fd7ee2d` → `e339859`（README 真实截图与截屏脚本 + 全端邮件回复体验重构 + 桌面阅读顶栏响应式排版修复）
- **最新代码提交**：`e339859` — `docs: update desktop inbox screenshot / refactor(view): improve desktop reader toolbar layout wrapping`（2 files changed, +74 / -55）
- **验收结论**：`**[PASS]**`（前后端编译全绿、架构红线与 4 项运行时 Bug 猎杀清单全部通过、1280px 桌面截图视觉零遮挡，全端回复体验重构与文档升级正式验收通过！）

---

## 一、编译、静态检查与实测验证汇总

| 检查项 | 执行环境 / 命令 | 结果 | 实测数据 |
| --- | --- | --- | --- |
| 前端 TypeScript 类型检查 | Node `v22.21.1` / `npm run lint` | **PASS** | 退出码 `0`，耗时 `1.16s`，0 错误 |
| 前端生产构建 | Node `v22.21.1` / `npm run build` | **PASS** | 退出码 `0`，耗时 `1.42s`（Vite built in `445ms`，`index-DVa4PIKd.js` `997.00 kB`） |
| Rust 后端编译检查 | `cargo check --manifest-path src-tauri/Cargo.toml` | **PASS** | 退出码 `0`，耗时 `1.75s`（仅 3 条既有非阻塞 warning，零 Rust 新增风险） |
| Windows Node 22 截屏脚本验证 | `execFileSync(process.execPath, [vite.js, '--version'])` | **PASS** | `VITE_SPAWN_OK=vite/8.4.1 win32-x64 node-v22.21.1`（已彻底消除 `spawn EINVAL`） |
| 生产包演示数据隔离验证 | 核查 `dist/assets/*.js` | **PASS** | `demoFixtures.ts` 与 `DemoToastShowcase.tsx` 已被完全 tree-shake 剔除，零泄露 |
| 桌面截图目视 UI 复检 | 审查新 `docs/screenshots/desktop-inbox.png`（172 KB） | **PASS** | 1280×800 视口下「■ 设计评审」与「翻译 / 回复 / 转发 / 图标操作组」单行舒展排布、留白清晰、零重叠遮挡 |

---

## 二、架构红线与运行时 Bug 猎杀核查

### 1. 架构红线（Architect 视角）
- **红线 1（凭证零泄露）**：**PASS** — 全程未触碰任何凭证加解密逻辑与 `aiClient.ts`，脱敏截图数据完全隔离于 `import.meta.env.DEV`。
- **红线 2（数据库与便携模式）**：**PASS** — 零 SQLite Schema 变更，完全向后兼容默认安装版与 `portable.flag` 便携版。

### 2. 运行时 Bug 猎杀清单（QA 排雷视角）
- **清单 1（前后端 IPC 契约一致性）**：**PASS** — 完整复用 `ComposePrefill` 与 `onSendQuickReply`，零协议/契约偏差。
- **清单 2（Rust 零 Panic 红线）**：**PASS** — 无新增 Rust 代码。
- **清单 3（异步竞态与内存泄漏）**：**PASS** — 所有定时器统一纳入 `useRef` 并在 unmount 清理；`ComposeView` 光标定位 `requestAnimationFrame` 已做取消清理；跨邮件右键快捷回复通过 `pendingQuickReplyMailIdRef` 消除展开态竞态；`snoozeOpen` 下拉菜单已迁入独立 `relative` 容器并使用 `right-0 top-full mt-1.5` 防止折行偏移。
- **清单 4（极端边界与全端交互闭环）**：**PASS** — `extractEmailAddresses` / `buildReplyTargets` 健壮解析多格式地址并避免回复给自己；移动端快捷回复收件人芯片与操作按钮全面补齐 `linen-touch-compact`；移动端 `junk` 文件夹恢复入口、折叠底栏草稿透传与空收件人芯片守卫均已补全。

---

## 三、唯一非阻断打包清理提示（本地一键处理）

- **`[架构建议]` `public/assets/aistudio/` 目录下仍有 36 个历史未引用调试图片（约 3.55 MB）**：
  - 实测 `PUBLIC_AISTUDIO_EXISTS=True`、`DIST_AISTUDIO_EXISTS=True`（源码零引用）。由于 AI Studio 网页端环境往往不支持批量删除该托管目录中的历史图片，建议后续发版打包前在本地仓库直接执行以下一次性清理命令，即可为 Windows/macOS/Android 安装包瘦身约 **3.55 MB**：
    ```powershell
    git rm -r public/assets/aistudio
    git commit -m "chore: remove unused aistudio preview assets"
    git push
    ```
