# LinenMail 架构与代码验收报告

## 审查元数据

- **验收模式**：模式 B（架构师 + Bug 猎人双视角验收）
- **审查日期**：2026-12-11
- **审查对象**：`886230d` — `feat(account): support deep linking to account sections and manage contacts`（3 files changed, +541 / -370）
- **改动文件**：`src/views/ContactsView.tsx`、`src/views/AccountSettingsView.tsx`、`src/App.tsx`
- **验收结论**：`**[PASS]**`（一次通过！联系人页已彻底回归纯净浏览与互动，CardDAV 同步与 VCF/CSV 导入完整无损迁入「账户与管理」页，且带锚点直达、密码零回显、卸载守卫、定时器清理与 `hasTopBanner` 安全区优化）

---

## 一、编译与静态检查验证

| 检查项 | 执行环境 / 命令 | 结果 | 实测数据 |
| --- | --- | --- | --- |
| 前端 TypeScript 类型检查 | Node `v22.21.1` / `npm run lint` | **PASS** | 退出码 `0`，耗时 `5.37s`，0 错误 |
| 前端生产构建 | Node `v22.21.1` / `npm run build` | **PASS** | 退出码 `0`，耗时 `5.31s`（Vite built in `610ms`；`index-Asi5Vq3P.js` `1,015.32 kB`） |
| Rust 后端编译检查 | `cargo check --manifest-path src-tauri/Cargo.toml` | **PASS** | 退出码 `0`，耗时 `22.38s`（零 Rust 改动） |

---

## 二、架构红线与运行时 Bug 猎杀核查

### 1. 架构红线（Architect 视角）
- **红线 1（凭证零泄露）**：**PASS** — 迁移至 `AccountSettingsView.tsx` 的 CardDAV 表单严格保持不回显明文密码（`hasStoredPassword ? '已加密保存，留空则沿用'`），且提交成功后立即 `setPassword('')`。
- **红线 2（数据库与便携模式）**：**PASS** — 零 SQLite Schema、Rust 后端与 Tauri IPC 契约改动。

### 2. 运行时 Bug 猎杀清单（QA 排雷视角）
- **清单 1（功能无损迁移与三端兼容）**：**PASS** — 桌面端原生文件对话框（`onImportContactsDesktop`）、Android 原生文本导入（`onImportContactsText`）、Web 预览本地解析（`parseClientContactsFile` + `onImportContactsLocalFallback`）及 CardDAV 同步四条路径全部 100% 无损迁移至 `AccountSettingsView.tsx`。
- **清单 2（异步竞态、卸载守卫与内存泄漏）**：**PASS**
  - `ContactsView.tsx` 瘦身净减 300+ 行运维代码，原 `triggerDownload` 裸 `setTimeout` 已改用 `downloadToastTimerRef` + `isMountedRef` 并在卸载时清理；
  - `AccountSettingsView.tsx` 中挂载拉取 `getCardDavConfig()`、弹窗打开刷新配置、`handleCardDavSyncSubmit`、文件导入与 `contactSyncToastTimerRef` 均配有 `active` / `isMountedRef` 守卫与卸载清理；`initialSection` 的 `requestAnimationFrame` 已在 cleanup 中 `cancelAnimationFrame`。
- **清单 3（移动端交互闭环）**：**PASS** — CardDAV 弹窗已接入 `useMobileBackHandler(cardDavOpen, ...)` 支持 Android 返回键关闭；`hasTopBanner` 已消除账户页在存在顶部更新胶囊时的双重 `env(safe-area-inset-top)` 留白；联系人空态点击「前往账户页面管理通讯录 →」可一键平滑定位至 `#contacts-sync-section`。
- **清单 4（极端空态与无障碍）**：**PASS** — 联系人为空且非搜索时才展示温和引导入口，有联系人时界面零运维干扰；`contactSyncToast` 带 `role="status"` 与 `aria-live="polite"`。
