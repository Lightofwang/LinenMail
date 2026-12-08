# LinenMail 架构与代码验收报告 (REVIEW_REPORT)

## 1. 审查元数据
- **审查时间**：2026-12-08 10:54 (UTC+8)
- **审查角色**：LinenMail 首席架构师 & 质量看守人 (Supervisor)
- **审查范围**：
  - `cca5b38` — `ci: refactor release pipeline and add updater support`（共 14 个变更文件）
- **验收结论**：**[REJECT]**

> **总体评价**：本次提交整体工程质量较高——前后端编译与 `tsc` 一次性通过、`#[cfg(desktop)]` / `#[cfg(target_os = "android")]` 平台隔离规范、`.github/workflows/release.yml` 汇聚 3 个 reusable workflow 生成唯一 `latest.json` 成功解决并发覆盖问题、Windows 便携版 PowerShell 替换脚本采用环境变量传参避免命令注入、SQLite `SystemSettingsState` 全字段 `#[serde(default)]` 向后兼容、写信页更新前有草稿保护弹窗。但在**安全信任边界**、**Windows 便携版/NSIS 路径兼容性**、**国内镜像反代拼接**与**下载并发控制**上存在 **3 个 P0 阻断级缺陷** 与 **1 个 P1 并发竞态**，需定点返工修复后复审。

---

## 2. 编译与类型验证结果

| 检查项 | 执行环境 / 命令 | 结果 | 耗时 | 关键输出 / 告警摘要 |
| --- | --- | --- | --- | --- |
| TypeScript 检查 | `fnm use 22.21.1` → `npm run lint` (`tsc --noEmit`) | **PASS** (exit 0) | 5.50s | 0 错误 |
| 前端生产构建 | `fnm use 22.21.1` → `npm run build` | **PASS** (exit 0) | 5.90s | Vite built in 639ms；`dist/index.html` (1.58 kB)、`dist/assets/index-TxcQPMgc.css` (96.62 kB)、`dist/assets/index-CXZo3ykv.js` (973.80 kB)；仅既有 `__dirname` 与 chunk > 500 kB 提示 |
| Rust 后端检查 | `cargo check --manifest-path src-tauri/Cargo.toml` | **PASS** (exit 0) | 24.15s | 新增锁定 `wasm-streams v0.4.2`，检查 `sha2 v0.10.9`、`reqwest v0.12.28`、`linenmail v1.0.1` 通过；仅 3 条既有 warning（`src-tauri/src/lib.rs:175`、`src-tauri/src/mail_protocol.rs:3024`、`src-tauri/src/db.rs:21`） |
| Rust 单元测试 | `cargo test --manifest-path src-tauri/Cargo.toml updater::tests` | **PASS** (exit 0) | 137s | `2 passed; 0 failed`（`test_semver_comparison`、`test_release_url_allowlist` 通过） |
| 仓库资源检查 | `git log -n 3 --stat -- public/assets/aistudio` | **PASS** | — | 本次提交 `cca5b38` 未新增任何未引用图片资产 |

---

## 3. 架构红线逐条核查（对照 `.agent/rules/linenmail-supervisor.md`）

1. **凭证零泄露与安全边界红线**：**不通过（存在 P0-1 信任边界越界）**
   - 未泄露邮箱密码、授权码或 AI API Key，也未在代码或 CI 中硬编码私钥或 GitHub Token；`validate_release_page_url` 与 `validate_download_url` 对域名和协议做了白名单校验。
   - **越界问题（P0-1）**：`download_update_package` 与 `install_downloaded_update` 直接信任前端传回的 `expected_sha256`、`download_url` 与 `channel`，未将权威校验基准锚定在 Rust 后端内存中。
2. **协议与异步非阻塞红线**：**基本通过（存在 P1-1 下载并发竞态）**
   - `updater.rs` 下载全程使用异步流式分块并按 ~120ms 节流推送 `linenmail://update-progress`，`ALLOW_FORCE_EXIT` 与 `stop_all_idle_workers` 已正确接入 `lib.rs` 主循环及 `CloseRequested` 钩子。
   - **并发问题（P1-1）**：缺少下载互斥锁且全局共享单一 `update_cancel_flag`，快速取消后重下或重复触发下载存在 `.part` 文件并发写与取消信号串扰风险。
3. **SQLite 升级与便携模式兼容红线**：**不通过（存在 P0-2 便携版 exe 硬编码）**
   - `SystemSettingsState` 新增字段全部使用 `#[serde(default)]` 并存于既有 `kv_store` JSON 中，完全向后兼容老版本 `linenmail.db`；更新缓存目录位于 `db.data_dir.join("updates")`，兼容 `%LOCALAPPDATA%` 与便携目录。
   - **便携版兼容性问题（P0-2）**：便携版替换逻辑硬编码目标程序名为 `linenmail.exe`，当用户直接运行 `LinenMail_x.y.z_x64-portable.exe` 或自行重命名 exe 时替换会失效或写入错位；同时 `fs::canonicalize()` 产生的 Windows `\\?\` verbatim 前缀未剥离即直接传给 NSIS 安装器与 PowerShell。

---

## 4. 详细问题清单

### [P0-1] 安全信任边界缺陷：下载与安装命令直接信任前端传入的 `expected_sha256`、`download_url` 和 `channel`
- **位置**：
  - `src-tauri/src/commands.rs:2024-2075`
  - `src-tauri/src/updater.rs:638-662, 982-1029`
  - `src/services/mailService.ts`（`downloadUpdatePackage`、`installDownloadedUpdate`）
- **现象与成因**：
  `commands.rs` 的 `download_update_package` 直接接收前端传递的 `download_url`、`version`、`channel`、`file_name`、`expected_sha256`；`install_downloaded_update` 同样直接信任前端传递的 `file_path` 与 `expected_sha256`。安全校验锚点被放在了前端 IPC 参数中，而非 Rust 后端从 `latest.json` 解析并锁定的状态。
- **修复要求**：
  - 在 `AppState` 中新增 `last_update_check: Arc<Mutex<Option<UpdateCheckResult>>>` 与 `last_downloaded_update: Arc<Mutex<Option<UpdateDownloadResult>>>`（或等价缓存结构）。
  - `check_for_updates` 成功后将可信的 `UpdateCheckResult` 缓存在 Rust `AppState` 中。
  - `download_update_package` 仅从前端接收目标 `version`（校验与 `last_update_check.latest_version` 一致），完全由 Rust 后端从 `last_update_check` 读取 `download_url`、`channel`、`file_name`、`sha256`、`size` 执行下载与校验，并在成功后写入 `last_downloaded_update`。
  - `install_downloaded_update` 仅使用 Rust 内存中缓存的 `last_downloaded_update`（以及 `last_update_check` 中的对应 `sha256` / `download_url`）执行二次 SHA-256 校验与安装，不再信任前端传入的哈希、渠道或文件路径。

### [P0-2] Windows 便携版硬编码 `linenmail.exe`，且 NSIS / 替换脚本路径未剥离 Windows `\\?\` verbatim 前缀
- **位置**：
  - `src-tauri/src/updater.rs:459-464`（`cleanup_stale_update_artifacts`）
  - `src-tauri/src/updater.rs:878-888`（`resolve_confined_update_file`）
  - `src-tauri/src/updater.rs:1047-1057, 1087`（`install_downloaded_update_async`）
- **现象与成因**：
  1. CI `build-windows.yml` 同时产出 `LinenMail_{ver}_x64-portable.exe`（单文件便携版）和压缩包内的 `linenmail.exe`。当前 `updater.rs:1052` 硬编码 `let target_exe = exe_dir.join("linenmail.exe")`，若用户直接下载运行 `LinenMail_1.0.2_x64-portable.exe` 或自行重命名程序名，更新替换的不是当前正在运行的 exe 进程，重启后仍运行旧文件且启动清理也不会删掉真正的 `.bak`/`.new`。
  2. `resolve_confined_update_file` 调用 `fs::canonicalize()`，在 Windows 上会返回带 `\\?\C:\...` verbatim 前缀的 `PathBuf`。直接将带 `\\?\` 前缀的路径传给 `std::process::Command::new(&canon_file)` 拉起 NSIS 安装器或写入环境变量，部分 NSIS 安装器自解压逻辑对 `\\?\` 前缀路径兼容性较差，可能触发 `Error launching installer`。
- **修复要求**：
  1. **动态识别当前可执行文件名**：便携版升级直接以 `current_exe` 作为 `target_exe`（通过 `current_exe.file_name()` 动态构造 `<exe_name>.new` 与 `<exe_name>.bak`）；`cleanup_stale_update_artifacts` 也应基于 `current_exe.file_name()` 动态清理 `<exe_name>.bak`/`.new`（同时兼容清理历史 `linenmail.exe.bak`/`.new`）。
  2. **剥离 Windows verbatim 前缀**：新增路径规范化辅助函数（如 `strip_windows_verbatim_prefix(path: PathBuf) -> PathBuf`），在完成 `fs::canonicalize()` 目录逃逸检查后，将普通盘符路径的 `\\?\C:\...` 剥离还原为 `C:\...`（保留 `\\?\UNC\` 的 UNC 转换），再传递给 `Command::new` 与 PowerShell 环境变量。

### [P0-3] 国内 GitHub 加速前缀镜像模式拼接逻辑失效（必然 404）
- **位置**：
  - `src-tauri/src/updater.rs:298-307, 526-575`
  - `src/views/SystemSettingsView.tsx:1679`
- **现象与成因**：
  `SystemSettingsView.tsx:1679` 说明“可填写自建镜像目录或 GitHub 加速前缀”，但 `updater.rs:298-307` 的 `build_mirror_manifest_url` 无论用户填什么都只做 `{mirror}/latest.json` 拼接，下载资产时也只做 `{mirror}/{file_name}` 拼接。如果用户填写常见 GitHub 加速反代前缀（如 `https://ghfast.top` 或 `https://ghproxy.net`），请求会变成 `https://ghfast.top/latest.json`，必然 404 失败并被迫每次都回退 GitHub 直连，反代加速完全失效。
- **修复要求**：
  - 在 `updater.rs` 中同时兼容三种镜像模式，并准确记录命中的模式以用于后续二进制包下载 URL 拼接：
    1. **模板模式**（镜像字符串包含 `{url}`）：分别用目标 GitHub 清单 URL 和 GitHub Release 资产 URL 替换 `{url}`（进行 URL 编码或规范拼接）。
    2. **静态目录镜像模式**：先请求 `{mirror}/latest.json`（或镜像地址以 `/latest.json` 结尾时直接请求）；若该方式成功，后续资产包下载优先拼接为 `{mirror}/{file_name}`。
    3. **GitHub 反代加速前缀模式**：若静态目录模式请求失败，自动尝试反代前缀格式 `{mirror}/https://github.com/Lightofwang/LinenMail/releases/latest/download/latest.json`；若该方式成功，后续资产包下载 URL 拼接为 `{mirror}/{asset.url}`（即带完整原始 GitHub 下载 URL 的反代路径）。
    4. 若上述镜像尝试均失败，再回退直连 GitHub 官方 `GITHUB_LATEST_MANIFEST_URL`。
  - 无论哪种镜像模式，都必须继续执行 `validate_download_url` 域名/协议检查与 **SHA-256 强制校验**。
  - 在 `updater.rs` 的 `#[cfg(test)]` 中补充单元测试覆盖静态目录镜像、反代前缀镜像与 `{url}` 模板拼接逻辑。

### [P1-1] 下载任务缺少并发互斥保护且全局复用单一 `AtomicBool` 取消标志
- **位置**：
  - `src-tauri/src/commands.rs:26, 2024-2062`
  - `src-tauri/src/updater.rs:697`
- **现象与成因**：
  `AppState` 中仅有一个全局 `update_cancel_flag: Arc<AtomicBool>`，且 `download_update_package_async` 在第 697 行无条件将其重置为 `false`、无并发互斥锁。如果用户快速点击下载/取消并立即再次发起下载，或者前后端状态短暂不同步导致两次调用重叠，两个异步任务会同时写同一个 `.part` 临时文件并互相干扰取消标志。
- **修复要求**：
  - 将 `AppState` 的取消控制改为受互斥锁保护的当前任务令牌：`active_download_cancel: Arc<Mutex<Option<Arc<AtomicBool>>>>`（或 `active_download: Arc<Mutex<Option<ActiveDownloadToken>>>`）。
  - 发起下载前原子检查：若当前已有未结束的下载任务，立即返回错误提示（如“已有更新包正在下载，请等待或先取消”）；否则创建本次任务独享的 `Arc<AtomicBool>` 写入 `AppState`，并用 RAII `Drop` guard 确保任务结束（成功、失败或取消）时自动清除 `AppState` 中的活跃令牌。
  - `cancel_update_download` 仅取出当前活跃任务的 `Arc<AtomicBool>` 并置为 `true`。

### [P2-1] 前端交互细节优化
- **位置**：`src/views/SystemSettingsView.tsx:270, 591, 1715`
- **建议**：
  1. `setMirrorSavedToast` 与 `setCopiedXattr` 的 `window.setTimeout` 建议参考 `MainInboxView.tsx` 使用 `useRef` 清理旧定时器，防止连续点击触发提示提前消失或组件卸载后调用 setState。
  2. 镜像输入框说明文案补充明确示例（例如：目录镜像 `https://mirror.example.com/linenmail` 或 GitHub 反代前缀 `https://ghfast.top`）。
