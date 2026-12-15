# LinenMail 架构与代码验收报告

## 审查元数据

- **验收模式**：模式 B（架构师 + Bug 猎人双视角验收）
- **审查日期**：2026-12-15
- **审查对象**：`9cc99e9`（8 files changed, +444 / -454，净减 10 行）
  - `9cc99e9` — `feat(mail): support instant send when undoSeconds is zero and clean up minimal reading props`
- **改动文件**：`src/App.tsx`、`src/types/mail.ts`、`src/components/EmailHeaderDetailsPanel.tsx`、`src/components/ThreadConversationReader.tsx`、`src/views/AccountSettingsView.tsx`、`src/views/ComposeView.tsx`、`src/views/MainInboxView.tsx`、`src/views/SystemSettingsView.tsx`
- **验收结论**：`**[PASS]**`（一次全绿通过！「大道至简」8 项产品减法与信息架构精简重构 100% 精准兑现，零 Rust 破坏、零新增依赖、产物体积净减，老库与 `.linenbackup` 加密备份完全向后兼容；前后端 TypeScript 类型检查、Vite 构建、Rust 编译与全部 23 项库单元测试全绿）

---

## 一、编译与单元测试验证

| 检查项 | 执行环境 / 命令 | 结果 | 实测数据 |
| --- | --- | --- | --- |
| 前端 TypeScript 类型检查 | Node `v22.21.1` / `npx tsc --noEmit` | **PASS** | 退出码 `0`，0 错误 |
| 前端生产构建 | Node `v22.21.1` / `npm run build` | **PASS** | 退出码 `0`，Vite built in `475ms`（`index-9sPWNy23.js` `1,155.02 kB`，净减 `2.38 kB`） |
| Rust 后端编译检查 | `cargo check --manifest-path src-tauri/Cargo.toml` | **PASS** | 退出码 `0`，耗时 `5.21s`，**零新增 warning**（仍为历史既有 3 条） |
| Rust 全量库单元测试 | `cargo test --manifest-path src-tauri/Cargo.toml --lib` | **PASS** | 退出码 `0`，耗时 `6.26s`（**23 passed, 0 failed**） |

---

## 二、8 项产品减法逐条核查

1. **减法 1（移除空壳「自动转发与休假回复」）**：**PASS** — `SystemSettingsView.tsx` 左侧导航与主内容区均已彻底移除 `forwarding-section`，且保留 Rust `models.rs` 历史字段保证老配置反序列化兼容。
2. **减法 2（移除快捷回复伪 AI 按钮）**：**PASS** — `MainInboxView.tsx` 已删除硬编码模板的 `handleAiSuggestReply` 及 `auto_awesome` 伪 AI 按钮，无任何残留。
3. **减法 3（移除「极简阅读模式」套娃开关，确立唯一清爽信头）**：**PASS** — 账户页开关已移除；`EmailHeaderDetailsPanel.tsx` 与 `ThreadConversationReader.tsx` 统一收敛为唯一默认清爽信头（真实发件人 + 真实收件人 + 文件夹 + 可点击抄送徽章/多收件人详情按钮 + 展开后展示完整信头与 `TLS 已加密`）。
4. **减法 4（偏好全面归位设置页 + 账户职责纯粹化）**：**PASS** — `AccountSettingsView.tsx` 已彻底移除 `preferences-section` 与签名卡三档撤回选择器；`App.tsx` 将 `profile` 与 `onUpdateProfile` 透传至 `SystemSettingsView.tsx`，在「偏好、通知与同步」区块统一内联「会话串阅读模式」「启用单键快捷键（`!isMobileNative` 桌面独有）」「发信后允许 5 秒撤回」与「夜间静默免打扰（21:00–08:00）」，彻底消除跨页跳转提示条。
5. **减法 5（设置页 7 块瘦身为 5 块，黑名单并入「过滤与拦截」）**：**PASS** — 左侧导航精简为 5 项（`过滤与拦截`、`个人标签`、`AI 大模型配置`、`偏好、通知与同步`、`软件更新与关于`）；`filters-section` 内通过二选一分段标签切换「自动过滤规则」与「发件人黑名单」，并保留旧锚点 `blocklist-section` / `forwarding-section` 的优雅映射兼容。
6. **减法 6（桌面端阅读顶栏合并「AI 助手 ⌄」下拉）**：**PASS** — `MainInboxView.tsx` 将单封阅读顶栏的「3 行提炼」与「翻译邮件」合并为 `AI 助手 ⌄` 胶囊菜单，完整支持动态加载/展开/缓存文案、与 `tagPickerOpen` 双向互斥、切邮件重置、`Escape` 与点击空白自动关闭；移动端 `more_vert` 菜单与长邮件/缓存轻胶囊零回归。
7. **减法 7（撤回发送精简为 5 秒单开关 + 修复 `0 || 5` 假值 Bug）**：**PASS** — `types/mail.ts` 已放宽 `undoSeconds: number`，设置开关开=5/关=0（兼容老用户 10/30 视为开启）；`ComposeView.tsx:914-921` 已修复为严格 `typeof profile.undoSeconds === 'number' ? profile.undoSeconds : 5`，并在 `delaySec <= 0` 时直接 `dispatchRealSend(payload)` 跳过倒计时立即发送。
8. **减法 8（清理「智能文件夹」幽灵文案）**：**PASS** — `AccountSettingsView.tsx` 导出与恢复弹窗仅在 `smartFoldersCount > 0` 时展示该项，日常不再显示无对应 UI 的 `智能文件夹：0 个`。

---

## 三、架构红线终验

- **凭证与数据兼容红线**：**PASS** — 零改动 Rust 持久化结构与加密路径，老 `linenmail.db` 与 `.linenbackup` 加密备份 100% 兼容。
- **异步安全与内存红线**：**PASS** — 新增 `aiMenuOpen` 全局事件监听复用于既有 `useEffect` 清理链，无泄漏、无竞态。
- **结论**：无任何阻断项，本轮 8 项「大道至简」产品减法重构可直接纳入下一版本打包发布。
