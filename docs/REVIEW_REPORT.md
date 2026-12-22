# LinenMail 架构与代码验收报告

## 审查元数据

- **验收模式**：模式 B（架构师 + Bug 猎人双视角验收 — 本地含完整 Rust / Cargo 工具链实测）
- **审查日期**：2026-12-22
- **审查对象**：`c1d77da..630a967`（累计 21 files changed, +2727 / -1436）
  - `08d64d2` — `refactor(core): extract core logic into linenmail-core crate`
  - `e49205e` — `feat(ohos): add linenmail-ohos N-API crate and CI workflow`
- **对照规格**：`docs/ROADMAP.md`《架构规格书：Monorepo 合并与统一 Rust 后端（`linenmail-core` + `linenmail-ohos` + `harmony/`）》阶段 2 & 阶段 3
- **验收结论**：`**[REJECT]**`（本机实跑 Rust 编译抓出 **1 处 `[严重/编译阻断级]` 真凶**：`crates/linenmail-core/src/mail_protocol.rs` 残留 12 处 Tauri 专属 `#[cfg(desktop)]`，导致 `src-tauri` 桌面端直接编译失败 `error[E0432]`，Windows / macOS Release CI 会全红！外加 `e49205e` 尚未修复的 1 处 `[严重/闪退级]` `init_engine` 并发主密钥竞态与嵌套持锁、1 处 `[逻辑/体验级]` CI lockfile 缓存问题。除这 3 处明确问题外，整体拆分架构、零 Tauri 耦合、凭证零泄露、74 个 Tauri IPC 契约与 `linenmail-core` 17 项单测表现均十分扎实）

---

## 一、编译、脚本与单元测试实测验证

| 检查项 | 执行环境 / 命令 | 结果 | 实测数据与说明 |
| --- | --- | --- | --- |
| 发布脚本语法检查 | Node `v22.21.1` / `node --check scripts/sync-version.mjs` | **PASS** | 退出码 `0` |
| 前端 TypeScript 类型检查 | Node `v22.21.1` / `npx tsc --noEmit` | **PASS** | 退出码 `0`，0 错误 |
| 前端生产构建 | Node `v22.21.1` / `npm run build` | **PASS** | 退出码 `0`，Vite built in `438ms`；Tailwind `@source not` 生效，`index-BHuO9Mur.css` 降至 `112.38 kB` |
| 共享核心单元测试 | `cargo test --manifest-path crates/linenmail-core/Cargo.toml` | **PASS（含 14 条警告）** | 退出码 `0`，`17 passed; 0 failed`（耗时 `5.78s`），但爆出 12 条 `unexpected cfg condition name: desktop` 警告 |
| Tauri 壳编译检查 | `cargo check --manifest-path src-tauri/Cargo.toml` | **FAIL** | 退出码 **`101`**：`error[E0432]: unresolved import linenmail_core::mail_protocol::run_account_imap_idle_loop`（`src-tauri/src/lib.rs:14`） |
| Tauri 壳单元测试 | `cargo test --manifest-path src-tauri/Cargo.toml --lib` | **FAIL** | 退出码 **`101`**：因同一 `E0432` 编译错误阻塞，无法运行 `commands::tests` 与 `updater::tests` |

---

## 二、架构红线与 QA 排雷核查

| 核查项 | 结论 | 核查说明 |
| --- | --- | --- |
| 1. 独立入口与目录隔离（Architect） | **PASS** | 未建根 Cargo Workspace（`ROOT_CARGO_TOML=False`），`src-tauri/target/` 原位不变；`crates/linenmail-core` 零 `tauri` 依赖引用；`src/index.css` `@source not` 生效，CSS 回归 `112.38 kB`。 |
| 2. 凭证零泄露（Architect） | **PASS** | `MailEngine::invoke_llm_chat`、IMAP/SMTP/CardDAV 与 `.linenbackup` 加解密全部留在 Rust 内存中消费凭据，React 与 ArkTS 均不接触明文密码或 API Key。 |
| 3. 数据库与便携模式兼容（Architect） | **PASS** | `db.rs` 幂等迁移与 `portable.flag` 逻辑无损迁入 `linenmail-core`，跨设备加密备份合并/覆盖与摘要缓存单测全绿。 |
| 4. 前后端 IPC 契约一致性（QA #1） | **PASS** | 对比 `c1d77da..HEAD`，`src-tauri/src/commands.rs` 全部 74 个导出函数名称 **0 增 0 删 0 破坏**；`linenmail-ohos` 全部 `MailEngine` 调用签名匹配。 |
| 5. Rust 零 Panic 红线（QA #2） | **PASS** | 扫描 `crates/linenmail-core/src/{engine,lib}.rs`、`crates/linenmail-ohos/src/lib.rs`、`src-tauri/src/{commands,lib}.rs` 全部生产路径：**0 处 `.unwrap()` / `.expect()`**（仅 `engine.rs` `#[cfg(test)]` 单测中使用 `.expect()`）。 |
| 6. 跨 Crate 条件编译正确性 | **FAIL** | `crates/linenmail-core/src/mail_protocol.rs` 残留 12 处 Tauri 专属 `#[cfg(desktop)]`，导致 `src-tauri` 桌面端直接编译失败（详见下方 `[严重/闪退级]` #1）。 |
| 7. 异步竞态与锁安全（QA #3） | **FAIL** | `crates/linenmail-ohos/src/lib.rs:68-101` 的 `init_engine` 缺失异步串行锁且存在 `engine_slot -> db` 嵌套持锁（详见下方 `[严重/闪退级]` #2）。 |
| 8. CI 流水线可靠性 | **FAIL** | `.github/workflows/ci-check.yml:85-91` 缺失 `Cargo.lock` 预生成步骤且 `workspaces` 格式未对齐（详见下方 `[逻辑/体验级]` #1）。 |

---

## 三、分级发现清单

### `[严重/闪退级]`（2 项阻断项，必须修复）

1. **【编译阻断 / CI 必挂】`crates/linenmail-core/src/mail_protocol.rs` 残留 12 处 `#[cfg(desktop)]`，导致 `src-tauri` 桌面端编译直接报错 `E0432`**
   - **实测错误**：`cargo check --manifest-path src-tauri/Cargo.toml` 退出码 `101`：
     - `error[E0432]: unresolved import linenmail_core::mail_protocol::run_account_imap_idle_loop`（`src-tauri/src/lib.rs:14`）
     - `note: found an item that was configured out`（`crates/linenmail-core/src/mail_protocol.rs:3788`）
   - **根因定位**：`cfg(desktop)` 并非 Rust 内置编译条件，而是 `src-tauri/build.rs` 中 `tauri_build::build()` 单独注入给 `src-tauri` crate 的自定义 cfg。`mail_protocol.rs` 迁入独立纯 Rust crate `crates/linenmail-core` 后，`cfg(desktop)` 恒为 `false`，导致整套纯 Rust IMAP IDLE 实现（行 `3276, 3284, 3298, 3307, 3322, 3331, 3348, 3394, 3441, 3456, 3486, 3788`）被静默剔除并触发 12 条 `unexpected_cfgs` 警告。
   - **精准修复方案**：
     - 直接删除 `crates/linenmail-core/src/mail_protocol.rs` 中的全部 12 处 `#[cfg(desktop)]`（这些函数仅依赖 `std` 与 `rustls`，零桌面 crate 依赖，且对外公开的 `pub fn run_account_imap_idle_loop` 在库 crate 中不会触发 dead_code 警告）；
     - 顺手删除第 3402 行历史冗余的 `use std::io::BufRead;`（消除既有 unused import 警告）；
     - `src-tauri/src/lib.rs` 中调用端的 `#[cfg(desktop)]` 保持不变。

2. **`crates/linenmail-ohos/src/lib.rs:68-101`：`init_engine` 存在冷启动并发双开竞态（可致 `.linenmail.key` 主密钥损坏/分裂）及 `engine_slot -> db` 嵌套持锁风险**
   - **根因定位**：
     1. `init_engine(files_dir)` 无异步串行互斥锁。鸿蒙 Stage 模型中若 `EntryAbility.onCreate()` 与首屏 Store 懒加载并发触发两次 `initEngine(filesDir)`，两者同时通过 fast-path 并在后台并发执行 `MailEngine::open()`。首次安装 `.linenmail.key` 尚不存在时，两个线程竞争进入 `LocalCipher::load_or_create()` 会互覆两把不同的随机 AES-256 主密钥，导致先保存的账号授权码 / AI API Key 重启后永久无法解密；同时双开会破坏 `sync_lock` 互斥。
     2. 第 79–88 行在持有全局 `engine_slot()` 同步 `std::sync::Mutex` 时，在 Tokio 异步线程内调用 `existing.data_dir()`（内部同步获取 `db.lock()`），长耗时 SQLite 操作期间会形成嵌套持锁卡死异步工作线程与全部并发 N-API 调用。
   - **精准修复方案**：
     1. 新增模块级异步初始化锁：`static INIT_LOCK: OnceLock<tokio::sync::Mutex<()>> = OnceLock::new();`，在 `init_engine` 非空校验后获取 `let _init_guard = init_lock().lock().await;`，全程串行化 fast-path 检查、`MailEngine::open` 与写入全局槽位。
     2. 将全局槽位由 `Option<MailEngine>` 改为 `Option<EngineSlot>`（`#[derive(Clone)] struct EngineSlot { engine: MailEngine, data_dir: PathBuf }`），`init_engine` fast-path 与 `get_engine_status` 直接读取缓存的 `data_dir`，彻底消除 `engine_slot -> db` 嵌套持锁。

### `[逻辑/体验级]`（1 项）

1. **`.github/workflows/ci-check.yml:85-91`：`rust-core-test` Job 缺失 `Cargo.lock` 预生成步骤且 `workspaces` 未显式写 `-> target`**
   - **根因定位**：`.gitignore` 已忽略 `crates/*/Cargo.lock`，直接运行 `Swatinem/rust-cache@v2`（且 `workspaces: crates/linenmail-core` 未写 `-> target`）会导致缓存键缺失 lockfile，每次 CI 从零编译 `rusqlite`（bundled C）与 `ring`。
   - **修复方案**：在 `Swatinem/rust-cache@v2` 前补齐 `cargo generate-lockfile --manifest-path crates/linenmail-core/Cargo.toml`（与 `build-{windows,macos,android}.yml` 一致），并将缓存配置改为 `workspaces: "crates/linenmail-core -> target"`。

### `[架构建议]`（可本次顺手一并收口）

1. **统一 `crates/linenmail-ohos/src/lib.rs:481, 491` 计数返回类型为 `Result<u32>`**：将 `save_filter_rule` 与 `run_filter_rule` 返回值由 `Result<i64>` 改为 `Result<u32>`（`u32::try_from(matched.max(0)).unwrap_or(u32::MAX)`），与 `sync_imap_folder`、`empty_trash` 一致，确保 ArkTS `index.d.ts` 稳定生成 `Promise<number>`。
2. **补齐 SmartFolder 3 个薄封装（可选）**：在 `crates/linenmail-ohos/src/lib.rs` 第 8 节顺手导出 `save_smart_folder` / `toggle_smart_folder` / `delete_smart_folder`，与 `MailEngine` 接口 100% 对等。

---

## 四、结论

**`[REJECT]`**：请立即修复上述 2 项 `[严重/闪退级]`（**特别是 `mail_protocol.rs` 12 处 `#[cfg(desktop)]` 导致的 `src-tauri` 编译直接失败** + `init_engine` 并发初始化竞态与嵌套持锁）及 1 项 `[逻辑/体验级]`（`ci-check.yml` 缓存 lockfile 预生成），并可顺手收口 2 条架构建议。修复后务必确保 `crates/linenmail-core`（17 项）与 `src-tauri`（9 项，合计 26 项）全部编译并通过单测，再提交执行 `/guard b` 复验放行！
