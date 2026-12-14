# LinenMail 架构与代码验收报告

## 审查元数据

- **验收模式**：模式 B（架构师 + Bug 猎人双视角验收）
- **审查日期**：2026-12-14
- **审查对象**：`fbc15b7` — `feat: add encrypted config backup and restore functionality`（10 files changed, +2,796 / -78）
- **改动文件**：`src-tauri/src/crypto.rs`、`src-tauri/src/db.rs`、`src-tauri/src/commands.rs`、`src-tauri/src/models.rs`、`src-tauri/src/lib.rs`、`src/types/mail.ts`、`src/services/mailService.ts`、`src/views/AccountSettingsView.tsx`、`src/views/MainInboxView.tsx`、`src/App.tsx`
- **验收结论**：`**[PASS]**`（一次通过！前后端编译、TypeScript 类型检查与 Rust 15 项单元测试全绿；邮件阅读页「稍后提醒」假占位已彻底清除且未误伤更新横幅；跨平台 `.linenbackup` 配置一键加密备份与恢复满足凭证零泄露、零新增 Cargo 依赖、单事务原子恢复与 Windows/Android 双向无障碍迁移要求）

---

## 一、编译与单元测试验证

| 检查项 | 执行环境 / 命令 | 结果 | 实测数据 |
| --- | --- | --- | --- |
| 前端 TypeScript 类型检查 | Node `v22.21.1` / `npx tsc --noEmit` | **PASS** | 退出码 `0`，耗时 `20s`，0 错误 |
| 前端生产构建 | Node `v22.21.1` / `npm run build` | **PASS** | 退出码 `0`，Vite built in `837ms`（`index-BgP7893M.js` `1,041.78 kB`） |
| Rust 后端编译检查 | `cargo check --manifest-path src-tauri/Cargo.toml` | **PASS** | 退出码 `0`，耗时 `42.51s`，**零新增 warning**（仍为历史既有 3 条） |
| Rust 全量库单元测试 | `cargo test --manifest-path src-tauri/Cargo.toml --lib` | **PASS** | 退出码 `0`，耗时 `6.59s`（**15 passed, 0 failed**，含新增 6 项加解密与跨设备恢复单测） |

---

## 二、架构红线与运行时 Bug 猎杀核查

### 1. 架构红线（Architect 视角）
- **红线 1（凭证零泄露）**：**PASS**
  - `ConfigBackupPayload` 仅设为 `pub(crate)` 并在 Rust 后端内存流转；导出时由本机 `LocalCipher` 解密并立即使用用户口令通过 **PBKDF2-HMAC-SHA256（150,000 次迭代 + 16 字节随机盐）+ AES-256-GCM（12 字节随机向量 + AAD `linenmail-backup-v1`）** 加密成 `.linenbackup` 信封；恢复时在 Rust 后端解密并用目标设备 `LocalCipher` 重新加密入库。
  - 前端与全部 IPC 返回值仅包含统计摘要与强加密后的信封密文，绝无明文授权码、API Key 或 CardDAV 密码外泄；导出/恢复成功及关闭弹窗时前端立即清空口令与密文 state。
- **红线 2（零新增依赖与跨平台/便携模式兼容）**：**PASS**
  - `src-tauri/Cargo.toml` **零新增 crate**（严格复用现有 `sha2`、`aes-gcm`、`rand`、`base64`），保障 Android NDK 交叉编译无回归；
  - 所有 `app.dialog()` 调用均严格包裹于 `#[cfg(desktop)]` 内，`#[cfg(not(desktop))]` 分支不引用任何桌面专属 API；
  - 恢复过程采用单条 SQLite 事务（`BEGIN IMMEDIATE` / `COMMIT` / 失败 `ROLLBACK`），`replace` 模式仅清空 6 张配置表，严禁清空 `emails`、`attachments`、`drafts`、`scheduled_emails` 表；`merge` 模式下同邮箱账户保留本机 `id` 与 `last_uid`，防止历史本地邮件外键断链或重复全量拉取。

### 2. 运行时 Bug 猎杀清单（QA 排雷视角）
- **清单 1（前后端 IPC 契约一致性）**：**PASS**
  - `models.rs` 中 `BackupCounts`、`BackupExportResult`、`PickedBackupFile`、`BackupImportSummary`（均标注 `#[serde(rename_all = "camelCase")]`）与 `src/types/mail.ts` 字段名及可选性逐一匹配；
  - 新增 4 个 Tauri Command（`export_encrypted_backup_desktop`、`export_encrypted_backup_text`、`pick_encrypted_backup_desktop`、`import_encrypted_backup_text`）全部已在 `src-tauri/src/lib.rs` 注册，且重计算与文件 I/O 均运行于 `tokio::task::spawn_blocking` 中。
- **清单 2（Rust 零 Panic 红线与防 DoS 守卫）**：**PASS**
  - 生产路径扫描 0 处 `.unwrap()` / `.expect()`（全部 `.expect()` 均位于 `#[cfg(test)]` 单元测试中）；
  - 解密前强制校验 16 MB 体积上限、`iterations` 合法区间（`10_000..=1_000_000`）、`salt == 16 bytes`、`nonce == 12 bytes` 及固定信封头，错误口令与篡改字段统一返回友好中文报错且单测验证全覆盖。
- **清单 3（异步竞态、内存泄漏与移动端适配）**：**PASS**
  - `AccountSettingsView.tsx` 使用 `isMountedRef` 防卸载后 `setState`，卸载时正确清理 `contactSyncToastTimerRef` 与 `copiedBackupTimerRef`；
  - 导出与恢复两个 `ResponsiveFormSheet` 均注册了 `useMobileBackHandler`，支持 Android 系统物理返回键关闭弹窗；
  - Android 导出同时提供本地目录落盘 + 一键复制加密文本 + Blob 下载，恢复同时支持文件选择与粘贴加密文本，彻底绕开 Android WebView 下载限制；恢复成功后桌面端与 Android 均通过 `onRefreshWorkspace()` 自动调用 `refreshFromSqlite()` 刷新全量工作区。
- **清单 4（减法清理精准度）**：**PASS**
  - `MainInboxView.tsx` 中 `snoozeOpen` 状态、返回键拦截、时钟按钮与下拉菜单已 100% 清除，0 残留；
  - `UpdateNoticeBanner.tsx` 中的软件更新横幅「稍后提醒」关闭按钮完整保留，未受误伤；
  - `AccountSettingsView.tsx` `#security-section` 中原「退出其他设备」「注销账户」假按钮已替换为务实的本地加密存储说明。

---

## 三、轻微优化备注（非阻断）

- **`[架构建议]`**：在 `AccountSettingsView.tsx` 的 `handleSubmitRestoreBackup` 恢复成功后，除调用 `onRefreshWorkspace()` 刷新全局工作区外，后续迭代可顺手再补一行 `void mailService.getCardDavConfig().then((cfg) => cfg && isMountedRef.current && applyCardDavConfig(cfg))`，让当前页面中 CardDAV 卡片外层状态无需再次打开同步弹窗即可同步刷新。
