# LinenMail 架构与代码验收报告 (REVIEW_REPORT)

## 1. 审查元数据
- **审查时间**：2026-12-08 11:53 (UTC+8)
- **审查角色**：LinenMail 首席架构师 & 质量看守人 (Supervisor)
- **审查范围**：
  - 返工提交：`c97116a` — `feat(updater): refactor update mechanism and state`（5 个变更文件）
  - 关联前序：`cca5b38` — `ci: refactor release pipeline and add updater support`（跨平台自动更新引擎与统一发布流水线整体闭环验收）
- **验收结论**：**[PASS]**

> **总体评价**：上一轮报告（`b7ba03c`）指出的全部 **3 项 P0 阻断缺陷**、**1 项 P1 并发竞态** 与 **1 项 P2 前端细节** 均已按规范高质量整改闭环；前后端类型检查、生产构建、`cargo check` 与新增单元测试全部一次性通过，架构红线全面满足要求，准予合入与发版。

---

## 2. 编译与单元测试验证结果

| 检查项 | 执行环境 / 命令 | 结果 | 耗时 | 关键输出 / 告警摘要 |
| --- | --- | --- | --- | --- |
| TypeScript 类型检查 | `fnm use 22.21.1` → `npm run lint` (`tsc --noEmit`) | **PASS** (exit 0) | 5.89s | 0 错误 |
| 前端生产构建 | `fnm use 22.21.1` → `npm run build` | **PASS** (exit 0) | 6.82s | Vite built in 914ms；`dist/index.html` (1.58 kB)、`dist/assets/index-CXRjAUjK.css` (96.58 kB)、`dist/assets/index-2-rG9gWp.js` (973.79 kB)；仅既有 `__dirname` 与 chunk > 500 kB 非阻塞提示 |
| Rust 后端检查 | `cargo check --manifest-path src-tauri/Cargo.toml` | **PASS** (exit 0) | 26.49s | 检查 `linenmail v1.0.1` 通过；仅 3 条既有非阻塞 warning（`src-tauri/src/lib.rs:174`、`src-tauri/src/mail_protocol.rs:3024`、`src-tauri/src/db.rs:21`） |
| Rust 单元测试 | `cargo test --manifest-path src-tauri/Cargo.toml updater::tests` | **PASS** (exit 0) | 44.26s | `4 passed; 0 failed`：`test_semver_comparison`、`test_release_url_allowlist`、`test_strip_windows_verbatim_prefix`、`test_mirror_modes_and_asset_url_construction` 全部通过 |

---

## 3. 架构红线复查结论（对照 `.agent/rules/linenmail-supervisor.md`）

1. **凭证零泄露与安全边界红线**：**PASS**
   - `download_update_package` 与 `install_downloaded_update` 已将权威检查结果（`last_update_check`）与已校验包信息（`last_downloaded_update`）完全锚定在 Rust 后端 `AppState` 内存中，前端不再传入 `download_url`、`channel` 或 `expected_sha256`。
   - 外链与下载地址白名单（仅允许 HTTPS 官方仓库域名或已配置镜像域名）与强制 SHA-256 校验完整无旁路，未硬编码任何私钥或 GitHub Token。
2. **协议与异步非阻塞红线**：**PASS**
   - 流式下载与进度节流全异步执行，通过 `ActiveDownloadGuard`（RAII `Drop` + `Arc::ptr_eq` 精确核销）彻底消除重复下载与取消令牌串扰竞态。
   - `ALLOW_FORCE_EXIT` 与 `stop_all_idle_workers` 正确协调 Windows 托盘与 IMAP IDLE 线程退出，避免升级覆盖时文件占用。
3. **SQLite 升级与便携模式兼容红线**：**PASS**
   - `SystemSettingsState` 新增字段全部带 `#[serde(default)]` 并存于既有 `kv_store` JSON 中，完全向后兼容老版本 `linenmail.db`。
   - Windows 便携版基于 `std::env::current_exe()` 动态识别运行文件名，并在 `resolve_confined_update_file` 及启动清理中剥离 Windows `\\?\` / `\\?\UNC\` verbatim 前缀，100% 保留 `portable.flag` 与 `linenmail-data/`；`#[cfg(desktop)]` / `#[cfg(target_os = "android")]` 编译隔离规范。

---

## 4. 上轮问题整改闭环清单

| 编号 | 问题摘要 | 状态 | 整改实证位置 |
| --- | --- | --- | --- |
| **P0-1** | 下载/安装信任前端传参，未锚定 Rust 内存状态 | **[CLOSED]** | `src-tauri/src/commands.rs:23-29, 2037-2165`、`src-tauri/src/lib.rs:225-232`、`src/services/mailService.ts:1213-1231`、`src/views/SystemSettingsView.tsx:663-702` |
| **P0-2** | 便携版硬编码 `linenmail.exe` 及未剥离 `\\?\` verbatim 前缀 | **[CLOSED]** | `src-tauri/src/updater.rs:356-367, 519-531, 954, 1124-1148`（含单测 `test_strip_windows_verbatim_prefix`） |
| **P0-3** | 国内 GitHub 反代前缀镜像拼接失效（404） | **[CLOSED]** | `src-tauri/src/updater.rs:298-352, 594-636`（支持 `Directory`、`ProxyPrefix`、`Template` 三模式及自动回退，含单测 `test_mirror_modes_and_asset_url_construction`） |
| **P1-1** | 下载任务缺少并发互斥与独立取消令牌 | **[CLOSED]** | `src-tauri/src/commands.rs:31-48, 2080-2101, 2131-2139`（`ActiveDownloadGuard` + 互斥锁校验） |
| **P2-1** | 前端 Toast 定时器未清理及镜像提示缺少示例 | **[CLOSED]** | `src/views/SystemSettingsView.tsx:158-159, 241-252, 595-614, 729-736, 1699, 1716` |

---

## 5. 发版上线前运维提示（非阻塞）
1. **统一发布触发**：后续发布新版本只需推送 `v*` 标签（例如 `git tag v1.0.2 && git push origin v1.0.2`），将由 `.github/workflows/release.yml` 汇聚 Windows（NSIS + 便携版）、macOS（Universal DMG）与 Android（ARM64 APK）构建产物并生成唯一一份包含 4 个渠道及各自 `sha256` 的 `latest.json` 上传至 GitHub Release。
2. **Android 覆盖签名密钥**：请确认 GitHub Repository Secrets 已配置固定的 `ANDROID_KEYSTORE_BASE64`、`ANDROID_KEYSTORE_PASSWORD`、`ANDROID_KEY_ALIAS`、`ANDROID_KEY_PASSWORD`，以确保已安装旧版 APK 的用户可直接覆盖升级新版本而不报签名冲突。
