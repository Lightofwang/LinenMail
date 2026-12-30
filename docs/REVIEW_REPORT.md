# LinenMail 架构与质量验收报告 (Review Report)

- **验收批次**：过滤 IMAP 虚拟父容器「其他文件夹」+ 自定义文件夹右键管理（同步 / 全部已读 / 重命名 / 删除）
- **验收提交**：`70813ff`（`feat: add IMAP folder rename and delete operations`）
- **验收时间**：2026-12-30
- **最终结论**：**[REJECT]**（五端编译与全部单元测试均通过，架构安全红线与 Rust 零 Panic 红线均合规；但审查发现 1 项必现 `[严重/闪退级]` CSS `contain: layout` 劫持 `fixed` 弹窗包含块缺陷，以及 3 项 `[逻辑/体验级]` 边缘问题，须修复后二次验收）

---

## 一、编译与自动化校验门禁

| 校验项 | 执行命令 | 结果 | 详情 |
| :--- | :--- | :--- | :--- |
| **前端类型与生产构建** | `fnm exec --using=22 cmd /c "npx tsc --noEmit && npm run build"` | **PASS** | Node `v22.21.1`，0 TS Error，Vite 478ms 打包成功 |
| **Rust 核心单测** | `cargo test --manifest-path crates/linenmail-core/Cargo.toml` | **PASS** | `27 passed; 0 failed`（含虚拟容器过滤、带前缀重命名编码、`db.rs` 级联迁移 3 项新增单测） |
| **Tauri 桌面后端编译与单测** | `cargo check` + `cargo test --manifest-path src-tauri/Cargo.toml --lib` | **PASS** | 0 Error，`9 passed; 0 failed` |
| **OHOS N-API 绑定编译检查** | `cargo check --manifest-path crates/linenmail-ohos/Cargo.toml` | **PASS** | 0 Error（`rename_imap_folder` / `delete_imap_folder` 绑定编译通过） |
| **鸿蒙原生 Release 构建** | `hvigorw assembleHap --mode module -p product=default -p buildMode=release --no-daemon` | **PASS** | `33 tasks` 全部 `BUILD SUCCESSFUL`，0 ArkTS Error / 0 Warning |

---

## 二、架构红线与 QA 排雷审查明细

### 已通过红线检查
- **凭证零泄露**：`rename_imap_folder` / `delete_imap_folder` 全程在 Rust 后端通过 `AccountSecretRecord` 消费解密凭证，未触碰 `crypto.rs` 与 `aiClient.ts`，无明文泄露风险。
- **数据库与便携模式**：零 SQLite 表结构变更，重命名与删除均在 `unchecked_transaction()` 单事务内原子联动 `imap_folders`、`emails`、`filter_rules`，完全兼容旧库与 `portable.flag` 便携目录。
- **前后端 IPC 契约一致**：Tauri 命令（`rename_imap_folder` / `delete_imap_folder`）、前端 `mailService.ts`、OHOS N-API 导出与 `index.d.ts` 参数及返回类型完全一致。
- **Rust 零 Panic 红线**：本次新增全部 Rust 生产代码（`db.rs`、`engine.rs`、`mail_protocol.rs`、`commands.rs`、`linenmail-ohos/src/lib.rs`）均使用 `?` / `map_err` / `ok_or_else`，**0 新增 `.unwrap()` / `.expect()`**。

---

### 发现的问题（按严重度分级）

#### 1. `[严重/闪退级]`（阻塞合入 — 必现 UI/交互不可用）

- **问题 1.1：侧边栏 `<aside>` 的 `[contain:layout_style]` 劫持了右键菜单与重命名/删除弹窗的 `position: fixed` 包含块与层叠上下文**
  - **位置**：`src/components/MailFolderStrip.tsx:1173`（`<aside ... [contain:layout_style]>`）及 `src/components/MailFolderStrip.tsx:1287-1632`（`ctxMenu`、`renameTarget`、`deleteTarget`）
  - **根因**：根据 CSS Containment 规范，`contain: layout` 会为后代 `position: fixed` 元素建立新的包含块并创建独立的 stacking context。当前 `ctxMenu`、`renameTarget` 重命名弹窗与 `deleteTarget` 删除确认弹窗均直接渲染在该 `<aside>` 内部：
    1. 右键菜单使用视口坐标 `e.clientX / e.clientY` 渲染 `fixed z-50`，但相对 `<aside>` 左上角偏移定位，且易被中间邮件列表列遮挡；
    2. **更严重**：重命名与删除确认弹窗的 `fixed inset-0 z-50` 遮罩层会被死死锁死在宽仅 `196px`（收起态更是仅 `52px`）的左侧边栏区域内，`max-w-[360px]` / `max-w-[380px]` 的模态框被强行压扁在窄栏中导致输入框与确认按钮严重错位裁切、无法正常操作。
  - **修复要求**：在 `src/components/MailFolderStrip.tsx` 引入 `createPortal`（`react-dom`），将 `ctxMenu`、`renameTarget` 弹窗、`deleteTarget` 弹窗统一通过 `typeof document !== 'undefined' ? createPortal(..., document.body) : null` 挂载至 `document.body`，彻底脱离 `<aside>` 的 `contain: layout` 束缚。

---

#### 2. `[逻辑/体验级]`

- **问题 2.1：多级自定义子文件夹重命名时，前端预填含 `/` 触发非法字符拦截，且后端重命名后未按层级重算 `display_name`**
  - **位置**：`src/components/MailFolderStrip.tsx:473-495`、`crates/linenmail-core/src/engine.rs:479-510`、`crates/linenmail-core/src/mail_protocol.rs:2725-2768`
  - **根因**：
    1. `classify_imap_folder` 仅剥离 `其他文件夹/` 和 `INBOX/` 顶层前缀；若用户存在嵌套自定义子文件夹（如 `工作项目/禅道bug`），`folder.displayName` 包含 `/`；
    2. `openRenameDialog` 直接预填完整 `folder.displayName`，用户未删掉父前缀时会被 `/[\\/*%]/` 校验直接拦截；
    3. 即使用户只输入新叶名 `缺陷追踪`，`build_renamed_raw_folder_name` 保留了父前缀 `工作项目/`，但 `engine.rs:510` 传给 `db.rename_imap_folder_local(&folder.id, &new_raw_name, &clean_new)` 的 `new_display_name` 仍是裸叶名 `缺陷追踪`，导致重命名后侧栏立刻丢掉父路径显示，下次同步刷新又跳回 `工作项目/缺陷追踪`。
  - **修复要求**：
    1. 将 `mail_protocol.rs::classify_imap_folder` 调整为 `pub(crate)`；在 `engine.rs::rename_imap_folder` 中用 `classify_imap_folder(&new_raw_name, &decode_imap_utf7(&new_raw_name)).1` 计算权威 `new_display_name`，并用 `preview_raw == folder.raw_name` 判定“与当前名称相同”；
    2. 前端 `openRenameDialog` 若检测到 `folder.displayName` 含层级分隔符（`folder.delimiter || '/'`），仅提取最后一段叶名预填输入框，并在弹窗副标题展示所属父路径（如 `上级目录：工作项目`）。

- **问题 2.2：异步重命名/删除期间切换文件夹存在闭包竞态，且裸 `setTimeout` 可能导致提示错乱**
  - **位置**：`src/App.tsx:1301-1365`
  - **根因**：`handleRenameImapFolder` / `handleDeleteImapFolder` 在 `await` 远端 IMAP 完成后读取旧闭包中的 `activeFolder`，若用户在网络请求期间主动切到了其他文件夹，回调返回时会错误把用户强行切回 `renamed.folderKey` 或 `'inbox'`；此外裸 `setTimeout(() => setSyncNotice(null), 3500)` 在连续操作或卸载时未清理。
  - **修复要求**：改用函数式状态更新 `setActiveFolder((prev) => (prev === folder.folderKey ? renamed.folderKey : prev))` 与 `setActiveFolder((prev) => (prev === folder.folderKey ? 'inbox' : prev))`，并使用 `syncNoticeTimerRef` 统一管理（或清除上一次定时）通知定时器。

- **问题 2.3：多账户「全部账户」模式下，右键系统文件夹的未读数取单账户最大值而非多账户求和**
  - **位置**：`src/views/MainInboxView.tsx:379-390`
  - **根因**：`systemUnreadCounts` 遍历 `imapFolders` 时使用 `if ((f.unreadCount || 0) > counts[f.kind]) counts[f.kind] = f.unreadCount`，多账户下多个邮箱的 `sent` / `archive` / `trash` / `junk` 未读数未累加，显示值会小于真实总和。
  - **修复要求**：先按 `kind` 汇总 `imapFolders` 各账户未读总和 `remoteSums[kind]`，再执行 `counts[kind] = Math.max(counts[kind], remoteSums[kind])`。

---

#### 3. `[架构建议]`

1. **右键菜单视口底部裁剪高度微调**：`src/components/MailFolderStrip.tsx:452` 对自定义文件夹右键菜单传入的估算高度为 `178`，实际菜单含标题行、4 按钮、分割线与内边距约 `196–204px`，在窗口最底端右键时底部可能轻微贴边，建议调整估算值为 `208`（系统文件夹含清空回收站时为 `152`）。
2. **鸿蒙 `.so` 产物同步时机**：本次已在 `crates/linenmail-ohos/src/lib.rs` 导出 `rename_imap_folder` / `delete_imap_folder` 并更新 `index.d.ts`，但尚未重编替换 `harmony/entry/libs/arm64-v8a/liblinenmail_ohos.so`；后续鸿蒙端接入文件夹重命名/删除 UI 前，请记得执行 `ohrs build -a arm64 --release` 刷新动态库。
3. **重命名含子目录父文件夹时的级联扩展（后续演进）**：当前 `rename_imap_folder_local` 仅更新当前文件夹行；若未来支持用户直接重命名带有子文件夹的父级目录，可顺带前缀迁移 `raw_name LIKE old_prefix || '%'` 的子文件夹记录。
