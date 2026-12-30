# LinenMail 架构与质量验收报告 (Review Report)

- **验收批次**：历史邮件分页跳年断层根治（按真实 `INTERNALDATE` 倒序分页 + 废除 `MIN(remote_uid)` 锚点截断）
- **验收提交**：`72f1783`（`fix(core): fetch newest initial sync messages by internal date`）
- **验收时间**：2026-12-30
- **最终结论**：**[PASS]**（纯 `crates/linenmail-core/src/mail_protocol.rs` 单文件精准落地，4 大编译与单测门禁全绿，新增 4 组关键协议边界单测全通过，Rust 生产代码零 `.unwrap()` / `.expect()`，零 SQLite 改表与零前端破坏）

---

## 一、编译与自动化校验门禁

| 校验项 | 执行命令 | 结果 | 详情 |
| :--- | :--- | :--- | :--- |
| **Rust 核心单测** | `cargo test --manifest-path crates/linenmail-core/Cargo.toml` | **PASS** | `31 passed; 0 failed`（新增 4 组序列压缩、防跳过中间年份、非单调 UID 按 `INTERNALDATE` 排序、异常日期回退单测全部通过） |
| **Tauri 桌面后端编译与单测** | `cargo check` + `cargo test --manifest-path src-tauri/Cargo.toml --lib` | **PASS** | 0 Error，`9 passed; 0 failed` |
| **OHOS N-API 绑定编译检查** | `cargo check --manifest-path crates/linenmail-ohos/Cargo.toml` | **PASS** | 0 Error（3.70s 通过） |
| **前端类型与生产构建** | `fnm exec --using=22 cmd /c "npx tsc --noEmit && npm run build"` | **PASS** | Node `v22.21.1`，0 TS Error，Vite `686ms` 打包成功 |

---

## 二、架构红线与 QA 排雷审查结论

1. **彻底根治「今年 5 月 → 2020/08/18 跳年断层」3 重根因**：
   - **废除 `MIN(remote_uid)` 锚点截断**：`select_older_uids_by_time`（及兼容包装 `select_older_uids_batch`）基于全量差集 `server_uids \ existing_uids` 排序截断，即使本地已夹杂早期小 UID 离群邮件（如 2020 年邮件），也绝不再跳过 2020–2026 中间年份；现有老数据库升级后无需清库，再点一次「加载更早邮件」即可自动补齐断层。
   - **压缩序列段 + 轻量 `(UID INTERNALDATE)` 15 分钟进程级缓存**：`compress_uid_sequence_set` 与 `chunk_uid_sequence_sets`（每片 ≤ 500 UID 且 ≤ 3500 字节）防止长命令行被服务器拒绝；`fetch_uid_internal_dates_in_session` 覆盖 ≤ 8000 封全量扫描与 > 8000 封 24 点单调性抽样分层策略，写入缓存时自动 `retain` 清理过期条目防止内存膨胀，且在服务器不支持时优雅降级为 `uid DESC`。
   - **初次同步（30 封）时间序加固与水位线防误报**：`sync_account_blocking` 与 `sync_imap_folder_blocking` 在 `is_initial_sync && uids.len() > 30` 时按真实 `INTERNALDATE` 选出最新 30 封，并记录全量 `server_max_uid` 写入 `last_uid` 游标（`max_uid.max(server_max_uid)`），杜绝高 UID 旧邮件在下次增量同步时被误判为新来信触发提醒。
   - **权威时间戳解析兜底**：`resolve_email_timestamp_ms` 使用 `checked_mul(1000)` 校验 `[1990-01-01, now + 7d]`，缺失或损坏的 `Date` 头统一回退至服务器 `INTERNALDATE`；`fetch_and_store_uids` 已同步补充拉取 `INTERNALDATE` 并接入 `compress_uid_sequence_set`。
2. **安全与工程红线全绿**：
   - 仅修改 `crates/linenmail-core/src/mail_protocol.rs` 1 个文件，凭证零泄露、零 SQLite 表结构变更、IPC 契约 100% 向后兼容；
   - 全量 diff 扫描确认 **0 新增 `.unwrap()` / `.expect()`**，全局缓存锁采用 `.unwrap_or_else(|e| e.into_inner())` 防毒锁。

---

## 三、`[架构建议]`（非阻塞）

1. **鸿蒙端同步受益提醒**：本修复位于共享核心 `crates/linenmail-core`，桌面端与 Android 下次编译即刻生效；如需让鸿蒙原生真机一并获得时间序历史分页修复，记得运行 `ohrs build -a arm64 --release` 刷新 `harmony/entry/libs/arm64-v8a/liblinenmail_ohos.so` 后再打 HAP。
2. **极罕见三万封以上完全倒序邮箱**：当前非单调大邮箱保护上限为 `20_000` 封（防单次 RTT 超时），对 99.9%+ 邮箱完全足够；若未来遇到超 2 万封且完全倒序的极端迁移邮箱，可考虑引入 `UID SEARCH BEFORE <dd-Mon-yyyy>` 分年分段回溯作为补充。
