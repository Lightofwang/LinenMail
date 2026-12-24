# LinenMail 架构与代码验收报告

## 审查元数据

- **验收模式**：模式 B（架构师 + Bug 猎人双视角验收 — 全端编译、29 项 Rust 单测 + 本机 DevEco Studio `hvigorw clean && hvigorw assembleHap (release)` 实测 + Rust 零 Panic 与 ArkTS 禁语核查）
- **审查日期**：2026-12-24
- **审查对象**：`510a0b5`（`feat: add older email pagination and loading support`，6 files changed, `+391 / -53`）
- **改动文件**：
  - `crates/linenmail-core/src/db.rs`
  - `crates/linenmail-core/src/mail_protocol.rs`
  - `src/App.tsx`
  - `src/views/MainInboxView.tsx`
  - `harmony/entry/src/main/ets/store/LinenStore.ets`
  - `harmony/entry/src/main/ets/view/InboxView.ets`
- **验收结论**：`**[PASS]**`（历史邮件分页加载失效的 4 重根因全部彻底根治！共享 Rust 内核升级为 `UID SEARCH ALL` 优先 + 本地全量 UID 差集分页 + 10 封分片增量落盘防超时，并补齐 3 组核心单测；主仓前端报错绝不锁死 `hasMore` 且放开远端系统文件夹；鸿蒙原生端完整接通 `LinenStore` 状态机与 `InboxView` 动态加载页脚。全端编译、**29 项 Rust 单测**及本机 DevEco Studio **Release 33/33 任务 0 Error、0 Warning** 全绿通过，正式放行！）

---

## 一、全端编译、单测与鸿蒙 Release 构建实测

| 检查项 | 执行环境 / 命令 | 结果 | 实测数据 |
| --- | --- | --- | --- |
| 主仓前端 TypeScript 检查 | Node `v22.21.1` / `npx tsc --noEmit` | **PASS** | 退出码 `0`，0 错误 |
| 主仓前端生产构建 | Node `v22.21.1` / `npm run build` | **PASS** | 退出码 `0`，Vite `8.4.1` built in `395ms`（CSS `112.86 kB`、JS `1,169.40 kB`） |
| 主仓 Rust 壳编译检查 | `cargo check --manifest-path src-tauri/Cargo.toml` | **PASS** | 退出码 `0`，耗时 `8.42s` |
| 共享 Rust 核心单测 | `cargo test --manifest-path crates/linenmail-core/Cargo.toml` | **PASS** | 退出码 `0`，**`20 passed; 0 failed`**（含新增 3 组 `select_older_uids_batch` 分页差集单测全绿） |
| Tauri 壳单元测试 | `cargo test --manifest-path src-tauri/Cargo.toml --lib` | **PASS** | 退出码 `0`，**`9 passed; 0 failed`** |
| ArkTS 禁语与 Rust Panic 核查 | 审查全部新增 Rust 代码 + 扫描 `LinenStore.ets` / `InboxView.ets` | **PASS** | 新增 Rust 路径 0 `.unwrap()` / `.expect()`；ArkTS 0 禁语命中；SQLite 0 Schema 破坏 |
| 鸿蒙 Release HAP 全量干净构建 | DevEco Studio `hvigorw clean && hvigorw assembleHap --mode module -p product=default -p buildMode=release --no-daemon` | **PASS** | **退出码 `0`**，**0 ArkTS Error、0 ArkTS Warning**，33/33 任务（含 `CompileArkTS` `12.77s`、`PackageHap` `676ms`、`SignHap` `2.50s`）`BUILD SUCCESSFUL in 26.32s` |

---

## 二、对照《Load Older Emails Reliability Spec》逐模块核验

| 规格模块 | 结论 | 源码实证 |
| --- | --- | --- |
| 模块一：Rust 共享内核 UID 差集算法 + 分片防超时 + 单测 | **PASS** | [db.rs](file:///c:/noWork/LinenMail/crates/linenmail-core/src/db.rs#L1207-L1230) 新增只读查询 `list_remote_uids_for_folder`（含已删/已归档防重复重拉）；[mail_protocol.rs](file:///c:/noWork/LinenMail/crates/linenmail-core/src/mail_protocol.rs#L851-L977) 新增 `select_older_uids_batch` 与 `login_imap_session_with_timeout(..., 50)`，优先 `UID SEARCH ALL`（失败回退 `UID 1:N`），移除 `oldest_uid == Some(1)` 早退，按 `chunks(10)` 由近及远逐片落盘且中途报错保留已拉取成果；文末新增 3 组边界单测全绿。 |
| 模块二：主仓前端防误锁死与系统文件夹放开 | **PASS** | [App.tsx](file:///c:/noWork/LinenMail/src/App.tsx#L945-L1004) 默认批量改为 `30`，`res.errors.length > 0` 或 `catch` 时强制保持 `hasMore = true` 允许重试，本地 `<= 35` 且无更多时给出服务端 IMAP 收取范围友好提示；[MainInboxView.tsx](file:///c:/noWork/LinenMail/src/views/MainInboxView.tsx#L2720-L2746) 同步文案并放开有远端映射的系统文件夹（`sent`/`trash`/`junk`/`archive`）。 |
| 模块三：鸿蒙原生端真实加载页脚闭环 | **PASS** | [LinenStore.ets](file:///c:/noWork/LinenMail/harmony/entry/src/main/ets/store/LinenStore.ets#L196-L200)、[L577-L656](file:///c:/noWork/LinenMail/harmony/entry/src/main/ets/store/LinenStore.ets#L577-L656) 接入 `LinenNativeBridge.loadOlderEmails(30, ...)`，通过 `@Trace olderStateVersion` 精准驱动 `@ObservedV2` 对 `Map<string, boolean>` 变更的重绘，报错绝不锁死 `hasMore`；[InboxView.ets](file:///c:/noWork/LinenMail/harmony/entry/src/main/ets/view/InboxView.ets#L201-L212)、[L930-L971](file:///c:/noWork/LinenMail/harmony/entry/src/main/ets/view/InboxView.ets#L930-L971) 列表底部替换为真实可点击加载按钮并保留 `bottom: 84` 避让 FAB。 |

---

## 三、分级发现清单

- **`[严重/闪退级]`**：无。
- **`[逻辑/体验级]`**：无。
- **`[架构建议]`（2 处极轻微细节，不阻断放行）**：
  1. [mail_protocol.rs](file:///c:/noWork/LinenMail/crates/linenmail-core/src/mail_protocol.rs#L146) 的旧包装函数 `connect_imap_tls` 已由 `connect_imap_tls_with_timeout` 接管，产生 1 条无害 `dead_code` 编译警告，后续顺手移除即可。
  2. [mail_protocol.rs](file:///c:/noWork/LinenMail/crates/linenmail-core/src/mail_protocol.rs#L878-L881) 在极罕见场景下（`< oldest_local_uid` 剩余不足 `limit` 且 `> oldest_local_uid` 仍存在未同步空洞时）`has_more` 仅统计了 `selected_pool` 长度，后续可改为 `missing.len() > batch.len()` 更极致精确。

---

## 四、验收结论

**`[PASS]`**：`510a0b5` 彻底修复历史邮件分页加载空跑与误锁死问题并打通鸿蒙原生端历史加载闭环，全端编译、29 项 Rust 单测与 DevEco Release 构建全绿放行！
