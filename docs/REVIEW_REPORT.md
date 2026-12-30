# LinenMail 架构与质量验收报告 (Review Report)

- **验收批次**：过滤 IMAP 虚拟父容器「其他文件夹」+ 自定义文件夹右键管理（同步 / 全部已读 / 重命名 / 删除）— 二次验收
- **验收提交**：`3e07ead`（`fix(mail): improve IMAP folder classification and display path parsing`，基于 `70813ff`）
- **验收时间**：2026-12-30
- **最终结论**：**[PASS]**（前序 REJECT 的 1 项严重缺陷与 3 项逻辑缺陷全部精准修复，5 大编译/测试门禁全绿，架构红线与 Rust 零 Panic 红线 100% 合规）

---

## 一、编译与自动化校验门禁

| 校验项 | 执行命令 | 结果 | 详情 |
| :--- | :--- | :--- | :--- |
| **前端类型与生产构建** | `fnm exec --using=22 cmd /c "npx tsc --noEmit && npm run build"` | **PASS** | Node `v22.21.1`，0 TS Error，Vite `1.24s` 打包成功 |
| **Rust 核心单测** | `cargo test --manifest-path crates/linenmail-core/Cargo.toml` | **PASS** | `27 passed; 0 failed`（含嵌套自定义目录与 `其他文件夹/` 剥离重命名断言全绿） |
| **Tauri 桌面后端编译与单测** | `cargo check` + `cargo test --manifest-path src-tauri/Cargo.toml --lib` | **PASS** | 0 Error，`9 passed; 0 failed` |
| **OHOS N-API 绑定编译检查** | `cargo check --manifest-path crates/linenmail-ohos/Cargo.toml` | **PASS** | 0 Error（4.01s 通过） |
| **鸿蒙原生 Release 构建** | `hvigorw assembleHap --mode module -p product=default -p buildMode=release --no-daemon` | **PASS** | 本轮未触碰 `harmony/`，沿用 `70813ff` 实测 `33 tasks` 全绿、0 ArkTS Error / 0 Warning |

---

## 二、前序问题闭环复核

1. **`[严重/闪退级]` 侧栏 `[contain:layout_style]` 劫持右键菜单与模态弹窗包含块 — 已闭环**
   - `src/components/MailFolderStrip.tsx` 已引入 `createPortal`（`react-dom`），将 `ctxMenu`、`renameTarget` 弹窗、`deleteTarget` 弹窗全部通过 `createPortal(..., document.body)` 脱离 `<aside>` 包含块与堆叠上下文渲染；
   - 同步将 `clampContextPosition` 估算高度上调至 `208`（自定义文件夹）与 `152 / 112`（系统文件夹），窗口底端右键防裁切表现稳健。
2. **`[逻辑/体验级]` 嵌套子文件夹重命名预填 `/` 拦截与后端 `display_name` 失真 — 已闭环**
   - `crates/linenmail-core/src/mail_protocol.rs` 已将 `classify_imap_folder` 设为 `pub(crate)` 并补充嵌套目录 `工作项目/禅道bug` → `工作项目/缺陷追踪` 单元测试；
   - `crates/linenmail-core/src/engine.rs::rename_imap_folder` 改用 `preview_raw == folder.raw_name` 判重，并以 `classify_imap_folder(&new_raw_name, &decode_imap_utf7(&new_raw_name)).1` 计算落库权威 `display_name`（空串兜底回退 `clean_new`）；
   - `src/components/MailFolderStrip.tsx` 新增 `splitFolderDisplayPath`，弹窗输入框仅预填叶名并在标题下方展示 `上级目录：...`，`handleConfirmRename` 比对 `currentLeafName`。
3. **`[逻辑/体验级]` 异步重命名/删除切目录竞态与裸 `setTimeout` — 已闭环**
   - `src/App.tsx` 已改用函数式状态更新 `setActiveFolder((prev) => (prev === folder.folderKey ? ... : prev))` 消除闭包竞态；
   - 新增 `syncNoticeTimerRef` + `showSyncNotice` 并在 `useEffect` 卸载时清理定时器。
4. **`[逻辑/体验级]` 多账户「全部账户」右键系统文件夹未读数未累加 — 已闭环**
   - `src/views/MainInboxView.tsx` 中 `systemUnreadCounts` 已改为先对各账户 `remoteSums[kind]` 求和，再与本地统计取 `Math.max`。

---

## 三、架构红线与后续提醒

- **架构红线全绿**：凭证零泄露（解密凭证仅在 Rust 内部消费）、零破坏性 SQLite 迁移（单事务原子联动 `imap_folders`/`emails`/`filter_rules`）、前后端及 OHOS IPC 契约严格一致、Rust 新增生产代码 **0 `.unwrap()` / `.expect()`**。
- **`[架构建议]`（非阻塞）**：
  1. 后续若在鸿蒙端接入文件夹重命名/删除 UI，请记得先运行 `ohrs build -a arm64 --release` 刷新 `harmony/entry/libs/arm64-v8a/liblinenmail_ohos.so` 动态库。
  2. 当前 `showSyncNotice` 已在 `App.tsx` 就绪，后续迭代中可顺手把旧回调里的裸 `setTimeout(() => setSyncNotice(null), ...)` 逐步收口复用该函数。
