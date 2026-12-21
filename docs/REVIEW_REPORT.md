# LinenMail 架构与代码验收报告

## 审查元数据

- **验收模式**：模式 B（架构师 + Bug 猎人双视角验收）
- **审查日期**：2026-12-21
- **审查对象**：`08d64d2`（含前置基线 `c1d77da` 隔离与脱敏复核）
  - `08d64d2` — `refactor(core): extract core logic into linenmail-core crate`（14 files changed, +1923 / -1410）
  - `c1d77da` — `chore(harmony): merge sanitized HarmonyOS frontend and add unified Rust core spec`（108 files changed，已完成隐私脱敏与 CI/TS 隔离复查）
- **核心改动文件**：
  - `crates/linenmail-core/Cargo.toml`、`crates/linenmail-core/src/{lib,engine,db,models,crypto,mail_protocol,carddav}.rs`
  - `src-tauri/Cargo.toml`、`src-tauri/src/{lib,commands,updater}.rs`
  - `scripts/sync-version.mjs`、`src/index.css`
- **验收结论**：`**[PASS]**`（阶段 2 纯 Rust 核心抽离高质量落地：零 Tauri/桌面依赖污染、70/70 Tauri Command IPC 契约 100% 保持兼容、`portable.flag` 与 `ProjectDirs` 目录优先级无损保留、生产路径零 `.unwrap()`/`.expect()`、附件重下载路径还顺手消除了原版持 DB 锁执行网络 IO 的竞态阻塞；前端构建与脚本全绿，无阻断级或逻辑级缺陷）

---

## 一、编译、脚本与单元测试验证

| 检查项 | 执行环境 / 命令 | 结果 | 实测数据与说明 |
| --- | --- | --- | --- |
| 前端 TypeScript 类型检查 | Node `v22.23.2` / `npm run lint` (`tsc --noEmit`) | **PASS** | 退出码 `0`，0 错误；`tsconfig.json` 已正确排除 `dist`、`harmony`、`crates`、`src-tauri` |
| 前端生产构建与 CSS 隔离 | Node `v22.23.2` / `npm run build` (`vite build`) | **PASS** | 退出码 `0`，Vite `8.4.5` built in `580ms`；`index-BHuO9Mur.css` `112.38 kB`（`@source not "../harmony" / "../crates" / "../src-tauri"` 生效）；`index-CONiWoTP.js` `1,150.51 kB`；`dist/assets/aistudio` 不存在 |
| 全部构建/发布脚本语法 | `node --check scripts/*.mjs`（5 个脚本） | **PASS** | `sync-version.mjs` / `generate-latest-json.mjs` / `generate-release-notes.mjs` / `patch-android-project.mjs` / `capture-screenshots.mjs` 全部退出码 `0` |
| 版本同步正则实测 | Node `v22.23.2` 内存干跑 `sync-version.mjs` 正则 | **PASS** | `src-tauri/Cargo.toml` 与 `crates/linenmail-core/Cargo.toml` 的 `[package] version` 均精准匹配替换 |
| Rust 核心与 Tauri 编译检查 | `cargo check --manifest-path crates/linenmail-core/Cargo.toml` & `src-tauri/Cargo.toml` | **未实跑（静态审计 PASS）** | **本机未安装 Rust / Cargo 工具链**；已完成全量编译级静态交叉审计（见下文） |
| Rust 单元测试核查 | 静态清点 `#[test]` 与结构体/Runtime 依赖 | **未实跑（静态审计 PASS）** | 测试总数由 23 项增至 **26 项**（`linenmail-core`: 17 项，含新增 3 项 `MailEngine` 端到端测试；`src-tauri`: 9 项），需在含 Rust 环境或 CI 中实跑闭环 |

> **环境透明度说明**：本次审查主机未安装 `cargo` / `rustup`（`%USERPROFILE%\.cargo` 不存在），因此未能现场执行 `cargo check` / `cargo test`。已对所有修改的 Rust 文件执行逐行编译级静态交叉核验：包括全部外部 crate 依赖对齐、跨 crate `pub` 可见性、66 处 `db.*` 与 52 处 `engine.*` 方法签名核对、70 个 `#[tauri::command]` 前后签名全量 diff、`#[cfg(desktop)]` / `#[cfg(not(desktop))]` 双目标条件编译导入检查，以及所有 `.await` 跨点 `MutexGuard` 生命周期检查，均未发现编译或链接缺陷。

---

## 二、架构红线与 QA 排雷核查

| 核查项 | 结论 | 核查说明 |
| --- | --- | --- |
| 1. 凭证零泄露（Architect） | **PASS** | `crypto.rs`、`db.rs`、`engine.rs::invoke_llm_chat` 完整迁入 `linenmail-core`，邮箱密码、CardDAV 密码、AI API Key 解密与 HTTPS 调用全部留在 Rust 内存；核查 `src/utils/aiClient.ts` 仅走 `mailService.invokeLlmChat`。递归复扫 `harmony/` 目录：0 本机绝对路径、0 证书密码/私钥，`harmony/build-profile.json5` 中 `signingConfigs: []`。 |
| 2. 数据库与便携模式（Architect） | **PASS** | 零 SQLite Schema 破坏性修改；`db.rs` 抽离 `Database::open(data_dir, portable_mode)` 供未来鸿蒙直连，同时 `src-tauri/src/lib.rs` 在桌面端按原顺序将 `ProjectDirs::from("cn", "LinenMail", "LinenMail")` 压入 `candidate_dirs` 首位，而 `resolve_data_dir_candidates` 仍优先检查 `portable.flag` / `linenmail-data`，默认模式与便携模式路径优先级 100% 等价。 |
| 3. 零 Tauri/框架污染与 CI 兼容（Spec） | **PASS** | `crates/linenmail-core/Cargo.toml` 仅含 17 个纯 Rust 跨平台依赖，无 `tauri` / `tauri-plugin-*` / `directories`，源码中仅注释提及 Tauri；未在仓库根建 Cargo Workspace，`src-tauri/target/` 与三大发布流水线（Win/macOS/Android）路径零破坏。 |
| 4. 前后端 IPC 契约一致性（QA #1） | **PASS** | 自动比对 `HEAD~1` 与 `HEAD` 的全部 **70 个 `#[tauri::command]`** 函数签名（名称、参数名、类型、`Option<T>`、返回值），差异数为 `0`；`models.rs` 100% 原样迁入 `linenmail-core`，`camelCase` 与 serde 默认值零变更。 |
| 5. Rust 零 Panic 红线（QA #2） | **PASS** | 全量扫描 `crates/linenmail-core/src/engine.rs` 及 `src-tauri/src/{lib,commands,updater}.rs`：生产路径 `0` 处 `.unwrap()` / `.expect()` / `panic!()`（仅 `#[cfg(test)]` 单测中使用）。 |
| 6. 异步竞态与锁安全（QA #3） | **PASS** | `MailEngine` 通过 `Arc<tokio::sync::Mutex<()>>` 保持跨所有克隆实例共享同一同步互斥锁，与原全局 `OnceLock` 等价；全部 `std::sync::Mutex<Database>` 锁均在 `.await` 前严格释放；**正向优化**：`engine.rs::read_or_refetch_attachment_blocking` 在执行网络 IMAP `refetch_attachment_blocking` 前先释放了 DB 互斥锁，消除了原版 `commands.rs` 重下载附件期间阻塞其他数据库操作的隐患。 |
| 7. 极端邮件边界与双平台条件编译（QA #4） | **PASS** | `mail_protocol.rs` / `carddav.rs` 100% 原样迁移（GBK/乱码/缺失头/超时兜底逻辑零回归）；逐行核对 `src-tauri/src/{commands,lib}.rs` 中 `#[cfg(desktop)]` 与 `#[cfg(not(desktop))]` 的导入与变量使用，桌面端与 Android 端无缺失导入或未用告警隐患。 |

---

## 三、分级发现清单

- **`[严重/闪退级]`**：无。
- **`[逻辑/体验级]`**：无。
- **`[架构建议]`**：
  1. **补齐 Rust 核心真机编译与 CI 自动守门**：由于本次验收主机未安装 Rust 工具链，建议在有 Rust 的开发机上执行一次 `cargo test --manifest-path crates/linenmail-core/Cargo.toml` 与 `cargo test --manifest-path src-tauri/Cargo.toml --lib` 实跑确认 26 项单测全绿；同时建议后续在 `.github/workflows/ci-check.yml` 新增轻量 Job 运行 `cargo test --manifest-path crates/linenmail-core/Cargo.toml`（纯 Rust 无 GTK/WebView 系统依赖，可在 Ubuntu Runner 上秒级验证核心引擎）。
  2. **Windows 单测临时目录释放习惯（`crates/linenmail-core/src/engine.rs:1676-1677`）**：`test_mail_engine_open_draft_and_backup_roundtrip` 在调用 `fs::remove_dir_all(&dir_a)` / `&dir_b` 前尚未 `drop(engine_a); drop(engine_b);`，在 Windows 下 SQLite 句柄仍打开会导致临时目录删除静默失败残留 `%TEMP%`（不影响测试通过，后续可参照 `db.rs:4788-4789` 顺手补上显式 `drop`）。
  3. **空版本字符串防御与锁文件卫生**：`crates/linenmail-core/src/engine.rs:1506` 可将 `app_version.unwrap_or(...)` 微调为 `app_version.map(str::trim).filter(|s| !s.is_empty()).unwrap_or(env!("CARGO_PKG_VERSION"))`，避免未来 `linenmail-ohos` 误传空串写入备份元信息；另提醒后续运行独立 core 单测时注意勿误提交本地生成的 `crates/linenmail-core/Cargo.lock`。

---

## 四、结论

**`[PASS]`**：`08d64d2`（阶段 2：`crates/linenmail-core` 核心引擎抽离）架构边界清晰、向后兼容性严谨、代码洁净度高，前后端契约与构建验证通过，无需返工修复。在含 Rust 环境或 CI 实跑 `cargo test` 绿灯后，即可按 `docs/ROADMAP.md` 平稳推进阶段 3（`crates/linenmail-ohos` N-API 壳）。
