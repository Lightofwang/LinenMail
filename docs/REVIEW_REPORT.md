# LinenMail 架构与代码验收报告 (REVIEW_REPORT)

## 1. 审查元数据
- **审查时间**：2026-12-07 17:19 (UTC+8)
- **审查角色**：LinenMail 首席架构师 & 质量看守人 (Supervisor)
- **审查范围**：
  - `eb7d049` — `feat: add support for custom label colors`
  - `3c5e0c3` — `docs: add builder engineering standards to GEMINI.md`
- **验收结论**：**[REJECT]**

> **结论说明**：前后端编译与 TypeScript 类型检查均已通过，但本次变更在 **SQLite 持久化**、**前后端数据一致性** 与 **构建产物清洁度** 上存在确凿的阻断级问题（P0 × 2、P1 × 2），需要打回由 AI Studio 按《返工修复 Prompt》修正后重提验收。

---

## 2. 编译与类型验证结果

| 检查项 | 执行环境 / 命令 | 结果 | 耗时 | 关键输出 / 告警摘要 |
| --- | --- | --- | --- | --- |
| Rust 后端检查 | `cargo check --manifest-path src-tauri/Cargo.toml` | **PASS** (exit 0) | 227.60s | 3 条既有非阻塞 warning：`src-tauri/src/lib.rs:139` (`deprecated`)、`src-tauri/src/mail_protocol.rs:3024` (`unused_imports`)、`src-tauri/src/db.rs:21` (`dead_code`)；另有 `imap-proto v0.10.2` future-incompat 提示 |
| 前端生产构建 | `fnm use 22.21.1` → `npm run build` | **PASS** (exit 0) | 1.84s | Vite built in 513ms；`dist/index.html` (1.58 kB)、`dist/assets/index-CQCDtv97.css` (95.89 kB)、`dist/assets/index-D6pTiblg.js` (949.34 kB)。非阻塞提示：`vite.config.ts:22:40` `__dirname` 提示及 chunk > 500 kB 提示 |
| TypeScript 检查 | `fnm use 22.21.1` → `npm run lint` (`tsc --noEmit`) | **PASS** (exit 0) | 1.02s | 0 错误 |
| 产物与样式实证 | 检查 `dist/assets/` | **发现污染** | — | 1) `dist/assets/aistudio/` 存在且包含 38 个文件（含本次新增 `image_4f774c1f.png`、`image_95c264c3.png`、`image_c30260c1.png`）；2) `dist/assets/index-CQCDtv97.css` 成功生成了 `bg-amber-500`、`bg-emerald-600`、`bg-purple-600` |

---

## 3. 架构红线逐条核查（对照 `.agent/rules/linenmail-supervisor.md`）

1. **凭证零泄露红线**：**基本通过（存在可顺手加固的边缘点）**
   - 本次提交未触碰 `src-tauri/src/crypto.rs` 或 AI 请求链路；`src/utils/aiClient.ts` 在 Tauri 环境下经 `mailService.invokeLlmChat` 走 Rust 端 `commands.rs:invoke_llm_chat` 转发，`db.rs:list_llm_profiles` 返回给前端的 `api_key` 为空串且以 `has_api_key` 标识。
   - **边缘加固建议**：
     - `src-tauri/src/commands.rs:549-555`：`update_email_flags` 在仅修改 `tag`（`unread` 和 `starred` 均为 `None`）时，仍先查询 `get_email_remote_ref` 并调用 `get_account_with_secret` 解密账号凭证，随后因 `cmds` 为空而不消费。
     - `src/App.tsx:1649-1655`：`onAddLlm` 直接把刚创建的 `newProfile`（包含前端输入的明文 `apiKey`）放入 React state；建议落库后将内存 state 中该 profile 的 `apiKey` 清空并置 `hasApiKey: Boolean(newProfile.apiKey.trim()) || newProfile.hasApiKey`。
2. **协议与异步非阻塞红线**：**存在局部并发风险**
   - 本次未修改 `mail_protocol.rs` 与 `lib.rs` 主循环。
   - `src/App.tsx:1609-1616`：重命名标签时在前端循环每一封命中邮件并发起 N 次 `void mailService.updateEmailFlags(m.id, { tag: name })` IPC 调用，造成多次数据库互斥锁争抢以及上述无谓的 N 次凭证解密。
3. **SQLite 升级与便携模式兼容红线**：**不通过（存在持久化缺陷与级联缺失）**
   - 未破坏已有 `linenmail.db` 表结构与 `portable.flag` 逻辑。
   - `src-tauri/src/db.rs:2099-2108` 的 `save_label` 更新语句遗漏 `dot_class`，导致编辑颜色无法持久化；且改名/删标签未在 SQLite 事务内同步更新 `emails.tag` 与 `filter_rules.action_tag`。

---

## 4. 详细问题清单

### [P0-1] 编辑标签颜色无法持久化（重启后恢复原色）
- **位置**：`src-tauri/src/db.rs:2099-2108`
- **现象与成因**：
  `save_label` 的 SQL 为：
  ```sql
  INSERT INTO labels (id, name, dot_class) VALUES (?1, ?2, ?3)
  ON CONFLICT(id) DO UPDATE SET name = excluded.name
  ```
  冲突更新子句遗漏了 `dot_class = excluded.dot_class`。用户在「系统设置 → 个人标签」修改已有标签颜色后，当前会话 React state 会更新颜色，但重启应用重新加载 SQLite 后颜色会回退为旧值。
- **修复要求**：在 `ON CONFLICT(id) DO UPDATE` 中同时更新 `dot_class = excluded.dot_class`。

### [P0-2] React updater 内产生副作用，且标签重命名/删除在 SQLite 中缺少原子级联
- **位置**：
  - `src/App.tsx:1599-1634`（`onRenameLabel`、`onDeleteLabel`）
  - `src-tauri/src/db.rs:2099-2115`（`save_label`、`delete_label`）
- **现象与成因**：
  1. `src/App.tsx:1602-1620` 在 `setLabels((prev) => ...)` 和 `setEmails((prev) => ...)` 的 state updater 内部直接调用 `void mailService.saveLabel(...)` 与循环调用 `void mailService.updateEmailFlags(...)`，违反 React 纯函数 updater 原则（StrictMode / 并发渲染下会重复执行 IPC），且多封邮件时并发触发 N 次 IPC 与账号解密。
  2. `src/App.tsx:1622-1634` 的 `onDeleteLabel` 只在内存 state 清空了 `m.tag`，**完全没有更新数据库中的 `emails.tag`**，导致重启后被删除标签仍残留在邮件上。
  3. `src-tauri/src/db.rs` 的 `save_label` 改名时未同步更新 `emails.tag` 与 `filter_rules.action_tag`，`delete_label` 未同步清理 `emails.tag`（并视需要处理 `filter_rules`）。
- **修复要求**：
  - **后端（`db.rs`）**：
    - `save_label` 在同一事务（或连接操作）中先查询该 `id` 对应的旧 `name`；更新 `labels` 的 `name` 与 `dot_class`；若旧 `name` 存在且与新 `name` 不同，则原子执行 `UPDATE emails SET tag = ?1 WHERE tag = ?2` 与 `UPDATE filter_rules SET action_tag = ?1 WHERE action_tag = ?2`。
    - `delete_label` 先查询该 `id` 对应的 `name`，再在同一事务中删除 `labels` 记录并执行 `UPDATE emails SET tag = '' WHERE tag = ?1`。
  - **前端（`App.tsx`）**：
    - 移除 `setLabels`/`setEmails` updater 中的一切 `mailService.*` 调用与逐封 `updateEmailFlags` 循环。
    - 改为在事件处理函数中先执行业务逻辑与状态更新，并在外部单次调用 `mailService.saveLabel` / `mailService.deleteLabel`，同时同步更新本地 `labels`、`emails`、`filters`（命中旧标签名的 `actionTag`）与 `tagFilter`。

### [P1-1] 未引用 AI Studio 截图资产污染仓库与构建产物
- **位置**：`public/assets/aistudio/image_4f774c1f.png`、`public/assets/aistudio/image_95c264c3.png`、`public/assets/aistudio/image_c30260c1.png`
- **现象与成因**：提交 `eb7d049` 引入的 3 张图片在 `src/` 与 `index.html` 中均无任何引用，但位于 `public/` 目录下会被 Vite 原样复制到 `dist/assets/aistudio/`，平白增加约 179 KB 安装包体积。
- **修复要求**：删除本次新增的 `public/assets/aistudio/image_4f774c1f.png`、`image_95c264c3.png`、`image_c30260c1.png`（若本次仅需清理这 3 个文件可直接删除；注意切勿误删其他已有引用资产，若 `public/assets/aistudio/` 仍存在其他历史截图，请先核实是否被代码引用后再另案清理）。

### [P1-2] 缺少标签重名校验且 IPC 异常被静默吞掉，易导致前后端状态分裂
- **位置**：
  - `src-tauri/src/db.rs:254`（`name TEXT NOT NULL UNIQUE`）
  - `src/views/SystemSettingsView.tsx:445-455`（`handleSaveLabel`）
  - `src/App.tsx:1589-1621`（`void mailService.saveLabel(...)`）
- **现象与成因**：
  数据库 `labels.name` 设有 `UNIQUE` 约束，但前端新建或重命名标签时未检查是否与已有标签重名（仅判断非空），且 `App.tsx` 使用 `void mailService.saveLabel(...)` 忽略异常。当用户输入重复名称时，前端 UI 会“假装保存成功”，而 SQLite 抛出 `UNIQUE constraint failed: labels.name` 失败，重启后修改丢失或错乱。
- **修复要求**：
  1. 在 `SystemSettingsView.tsx` 的标签弹窗内增加内联错误提示状态；`handleSaveLabel` 对输入做 `trim()` 后，校验是否与除当前 `editingLabelId` 外的其他标签重名（建议按忽略大小写或严格去空格后比较），重名时阻止关闭弹窗并展示提示。
  2. `App.tsx` 与 `SystemSettingsView.tsx` 对 `onAddLabel` / `onRenameLabel` 等待 `saveLabel` 结果或提供错误回调，失败时向用户提示并避免状态静默失真。

### [P2] 交互细节与冗余调用优化
1. **「管理个人标签…」入口错位**（`src/views/MainInboxView.tsx:1948-1962`、`src/App.tsx:1833`）：当前直接复用 `onOpenAiSettings`，跳转「系统设置」后停留在顶部而非 `#labels-section`。建议新增专用回调（或传入带 section 参数的跳转）直达 `#labels-section` 个人标签管理区。
2. **快捷键提示 Timer 未清理**（`src/views/MainInboxView.tsx:681-695`、`778-781`）：数字键 `1–9` / `0` 手写 `window.setTimeout(() => setReaderNotice(null), 2200)` 且与 `showNotice` 未共用带 `useRef` 清理的定时器，连续按键时前一次定时器会提前把最新提示清掉。
3. **标签浮层定位硬编码**（`src/views/MainInboxView.tsx:1876-1880`）：`tagPickerOpen` 浮层使用固定 `right-24 top-11`，在回收站文件夹隐藏「归档/提醒」按钮或窄屏操作栏换行时可能偏离标签按钮。建议使用 `relative` 包裹触发按钮与浮层，配合 `right-0 top-full mt-1.5` 相对定位。
4. **`update_email_flags` 无谓解密账号凭证**（`src-tauri/src/commands.rs:549-555`）：仅修改 `tag` 或 `archived`（即 `unread.is_none() && starred.is_none()`）时无需回写 IMAP `\Seen`/`\Flagged` 标志，应先判断 `if unread.is_some() || starred.is_some()` 再查询远端引用和账号凭证。
