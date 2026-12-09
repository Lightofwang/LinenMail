# LinenMail 架构与代码验收报告 (REVIEW_REPORT)

## 1. 审查元数据
- **审查时间**：2026-12-09 09:57 (UTC+8)
- **审查视角**：首席架构师 & 深度排雷官 (Supervisor & QA)
- **审查范围**：
  - `9d3e745` — `feat(notifications): add default notification style and color settings`（9 个变更文件，对应 `docs/ROADMAP.md` 默认新邮件弹窗与过滤器差异化提醒规格书）
  - 顺带核查前序布局提交：`d9f9cd5` — `refactor(ui): fix layout overflow in settings views`
- **验收结论**：**[PASS]**

> **总体评价**：提交 `9d3e745` 完整实现了「Layer 1 全局开关/夜间免打扰 + Layer 2 全局默认新邮件弹窗样式与独立测试 + Layer 3 过滤规则三态样式与防挤出排序」。前后端类型检查、生产构建、`cargo check` 与新增单元测试全部一次性通过，未引入任何 `.unwrap()` / `.expect()` 或数据库破坏性变更，准予合入。

---

## 2. 编译、单元测试与产物验证结果

| 检查项 | 执行环境 / 命令 | 结果 | 耗时 | 关键输出 / 告警摘要 |
| --- | --- | --- | --- | --- |
| TypeScript 类型检查 | `fnm use 22.21.1` → `npm run lint` (`tsc --noEmit`) | **PASS** (exit 0) | 5.73s | 0 错误 |
| 前端生产构建 | `fnm use 22.21.1` → `npm run build` | **PASS** (exit 0) | 6.05s | Vite built in 735ms；`dist/index.html` (1.58 kB)、`dist/assets/index-DRzl3ubj.css` (96.34 kB)、`dist/assets/index-Co2GRA-4.js` (985.95 kB) |
| Rust 后端检查 | `cargo check --manifest-path src-tauri/Cargo.toml` | **PASS** (exit 0) | 22.51s | 检查 `linenmail v1.0.1` 通过；仅 3 条既有非阻塞 warning（`src-tauri/src/lib.rs:174`、`src-tauri/src/mail_protocol.rs:3024`、`src-tauri/src/db.rs:21`） |
| Rust 单元测试 | `cargo test --manifest-path src-tauri/Cargo.toml commands::tests` | **PASS** (exit 0) | 36.45s | `3 passed; 0 failed`：`test_resolve_notify_value_fallback_chain`、`test_select_top_incoming_notifications_keeps_latest_within_same_tier`、`test_select_top_incoming_notifications_preserves_urgent_over_normal` |
| 生产打包核查 | 检查 `dist/assets/` | **PASS（附建议）** | — | `DIST_DEMO_LEAK=false`（`demoFixtures` 未打入生产 JS）；`DIST_AISTUDIO_EXISTS=True`（历史调试图待 README 截图任务一并清理） |

---

## 3. 架构红线 & 运行时 Bug 猎杀清单复查

### 一、架构红线（Architect 视角）
1. **凭证零泄露红线**：**PASS** — 本次未触碰任何凭证加解密或 AI 请求链路。
2. **数据库与便携模式兼容红线**：**PASS**
   - `SystemSettingsState`（`src-tauri/src/models.rs:290-293`）新增 `default_notify_color` 与 `default_notify_style`，均带 `#[serde(default = ...)]` 并存于既有 `kv_store` JSON，零改表且 100% 向后兼容老版本 `linenmail.db` 与 `portable.flag` 便携模式。
   - 过滤规则三态复用 `filter_rules` 已有列（`notify_enabled`、`notify_color`、`notify_style`）。

### 二、运行时 Bug 猎杀清单（QA 排雷视角）
1. **前后端 IPC 契约一致性**：**PASS** — `src-tauri/src/models.rs`、`commands.rs` 与 `src/types/mail.ts`、`src/data/productionDefaults.ts`、`src/views/SystemSettingsView.tsx` 的 `camelCase` 字段名及 `Option<T>` / `null` 约束完全匹配。
2. **Rust 零 Panic 红线**：**PASS** — 扫描 `9d3e745` 新增及修改的 Rust 代码，`.unwrap()` / `.expect()` 命中数为 **0**，全部通过安全组合子与错误传播处理。
3. **异步竞态与内存泄漏**：**PASS**
   - `SystemSettingsView.tsx:166-282` 新增的 `ruleToastTimerRef`、`defaultToastTimerRef`、`rulePreviewTimerRef` 均在组件卸载时清理并配合 `isMountedRef` 守卫。
   - `handleTestDefaultToast`（`SystemSettingsView.tsx`）在触发 `sendTestNotification` 前先 `await mailService.saveSystemSettings(...)`，消除了设置刚切换后测试仍读到旧配置的竞态。
4. **极端邮件与多规则优先级边界**：**PASS**
   - `db.rs:1950-2016` 多规则命中支持「静默优先（`notify_enabled == Some(false)`） > 专属样式（`urgent > wax-seal > letterpress > minimal`） > 跟随默认」。
   - `commands.rs:1534-1580` 批量同步超过 3 条通知时，通过 `select_top_incoming_notifications` 优先保留高优先级过滤器提醒（`urgent` / `wax-seal` 等），同级保留最新到达邮件。

---

## 4. 分级问题汇总

### `[严重/闪退级]`
- 无。

### `[逻辑/体验级]`（非阻断）
1. **`incoming_notification_priority` 未参考全局默认样式权重**（`src-tauri/src/commands.rs:1534-1560`）：当前仅根据规则自身 `n.notify_style` 计分；若人工改库构造“只填 `notify_color`、不填 `notify_style`，且全局默认样式恰好为 `urgent`”的罕见配置，会按普通自定义规则计分（优先级 `3` 而非 `5`）。当前前端 UI 选中专属样式时双字段齐写，不影响正常使用。

### `[架构建议]`（非阻断）
1. **清理 `public/assets/aistudio/` 历史调试图片**：`d9f9cd5` 新增的 `public/assets/aistudio/image_c875d907.png` 与既有调试截图目前仍随 `public/` 复制进 `dist/assets/aistudio/`，建议按 `docs/ROADMAP.md` 中已规划的《README 真实页面截图与文档展示升级》任务一并清理。
