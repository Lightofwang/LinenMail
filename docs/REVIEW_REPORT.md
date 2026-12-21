# LinenMail 架构与代码验收报告

## 审查元数据

- **验收模式**：模式 B（架构师 + Bug 猎人双视角验收）
- **审查日期**：2026-12-21
- **审查对象**：`e49205e`（9 files changed, +758 / -4）
  - `e49205e` — `feat(ohos): add linenmail-ohos N-API crate and CI workflow`
- **改动文件**：
  - `crates/linenmail-ohos/{Cargo.toml,build.rs,README.md,src/lib.rs}`
  - `crates/linenmail-core/src/{engine.rs,mail_protocol.rs}`
  - `.github/workflows/ci-check.yml`、`.gitignore`、`scripts/sync-version.mjs`
- **验收结论**：`**[REJECT]**`（整体架构方向与上次 3 条建议收口非常到位：独立入口零污染、全异步 Promise、凭证零泄露、零 `.unwrap()`/`.expect()`、28 处 `MailEngine` 方法调用签名全匹配；但检出 1 处 `[严重/闪退级]` 冷启动并发初始化主密钥竞态与嵌套持锁缺陷，以及 1 处 `[逻辑/体验级]` CI 缓存缺少 lockfile 预生成问题，需完成这两项小范围加固后再放行进入阶段 4 鸿蒙前端接入）

---

## 一、编译、脚本与单元测试验证

| 检查项 | 执行环境 / 命令 | 结果 | 实测数据与说明 |
| --- | --- | --- | --- |
| 前端 TypeScript 类型检查 | Node `v22.23.2` / `npm run lint` (`tsc --noEmit`) | **PASS** | 退出码 `0`，0 错误 |
| 前端生产构建 | Node `v22.23.2` / `npm run build` (`vite build`) | **PASS** | 退出码 `0`，Vite `8.4.5` built in `710ms`；`index-BHuO9Mur.css` `112.38 kB`、`index-CONiWoTP.js` `1,150.51 kB`；`dist/assets/aistudio` 不存在 |
| 全部构建/发布脚本语法 | `node --check scripts/*.mjs`（5 个脚本） | **PASS** | 全部退出码 `0` |
| 版本同步正则实测 | Node `v22.23.2` 内存干跑 `sync-version.mjs` | **PASS** | `src-tauri/Cargo.toml`、`crates/linenmail-core/Cargo.toml`、`crates/linenmail-ohos/Cargo.toml` 均精准匹配 `[package] version` |
| Rust 核心与 OHOS 壳编译 | `cargo check` / `cargo test` | **未实跑（静态审计）** | 本机未安装 Rust / Cargo 工具链；已完成 39 个 `#[napi]` 接口与 `linenmail-core` 的逐行静态交叉审计，发现以下并发与 CI 缺陷 |

---

## 二、架构红线与 QA 排雷核查

| 核查项 | 结论 | 核查说明 |
| --- | --- | --- |
| 1. 凭证零泄露（Architect） | **PASS** | `crates/linenmail-ohos/src/lib.rs` 中 `invoke_llm_chat`、`sync_all_accounts`、`sync_carddav_contacts`、`export_encrypted_backup_text` 等全部在 Rust 内存中解密消费凭据，严禁明文 `auth_code` / `api_key` / `password` 越过 N-API 边界进入 ArkTS。 |
| 2. 数据库与目录隔离（Architect） | **PASS** | 保持独立入口 `path = "../linenmail-core"`，未建根 Cargo Workspace，`src-tauri/target/` 零受影响；`init_engine` 直接传入沙箱 `filesDir` 且 `portable_mode = false`；上轮建议的 `app_version` 空串过滤、单测显式 `drop`、`crates/*/Cargo.lock` 忽略均已妥善落地。 |
| 3. N-API 与核心方法契约一致性（QA #1） | **PASS（含建议）** | 全部 28 个 `engine.*` 方法调用及 `SyncOutcome` / `SyncedMailNotification` 的 `#[serde(rename_all = "camelCase")]` 序列化字段 100% 匹配；建议统一 `save_filter_rule` / `run_filter_rule` 返回类型为 `Result<u32>`（见架构建议）。 |
| 4. Rust 零 Panic 红线（QA #2） | **PASS** | 扫描 `crates/linenmail-ohos/src/lib.rs`（653 行）：`0` 处 `.unwrap()` / `.expect()` / `panic!()`，全部错误经 `Error::from_reason` 优雅返回 ArkTS rejected Promise。 |
| 5. 异步竞态与锁安全（QA #3） | **FAIL** | **`init_engine` 无异步初始化串行锁，且在 `engine_slot()` 锁内嵌套调用 `existing.data_dir()` 同步锁 DB**，详见下方 `[严重/闪退级]`。 |
| 6. CI 流水线可靠性 | **FAIL** | `.github/workflows/ci-check.yml` 的 `rust-core-test` Job 缺少 `cargo generate-lockfile` 预生成步骤且 `workspaces` 未显式写 `-> target`，详见下方 `[逻辑/体验级]`。 |

---

## 三、分级发现清单

### `[严重/闪退级]`

1. **`crates/linenmail-ohos/src/lib.rs:68-101`：`init_engine` 存在冷启动并发双开竞态（可致 `.linenmail.key` 主密钥损坏/分裂）及 `engine_slot -> db` 嵌套持锁阻塞异步线程风险**
   - **根因定位**：
     1. **冷启动并发竞态**：`init_engine(files_dir)` 未加异步串行互斥锁。鸿蒙 Stage 模型中若 `EntryAbility.onCreate()` 与首屏 Store 懒加载并发触发两次 `initEngine(filesDir)`，两者会同时通过 `guard.as_ref()` 为 `None` 的快速路径，并同时在后台线程池执行 `MailEngine::open(target_dir, false)`。在首次安装 `.linenmail.key` 尚不存在时，两个线程竞争进入 `LocalCipher::load_or_create(&data_dir)`（`crates/linenmail-core/src/crypto.rs:30-58`），会生成并相互覆盖写入**两把不同的 32 字节随机 AES-256 主密钥**（甚至一方读到半写文件误判为 `.linenmail.key.corrupt` 后重建密钥），导致先写入的账号授权码/AI API Key 在重启后**永久无法解密**；即使密钥已存在，双开也会导致两个 SQLite 连接竞态执行 `run_migrations()` 并使已克隆旧引擎的调用方持有独立 `sync_lock`，破坏同步互斥。
     2. **嵌套持锁阻塞 Tokio 异步线程**：第 79–88 行在持有全局 `engine_slot()` 同步 `std::sync::Mutex` 期间，直接在异步函数中调用 `existing.data_dir()`（内部同步获取 `db.lock()`）。若此时 `spawn_blocking` 正在执行长耗时 SQLite 操作（如导入备份、历史同步），将同时卡住 Tokio 异步工作线程与整个全局 `engine_slot()` 锁，阻塞所有其他 N-API 并发请求。
   - **修复方案**：
     1. 新增模块级异步初始化锁：`static INIT_LOCK: OnceLock<tokio::sync::Mutex<()>> = OnceLock::new();`，在 `init_engine` 参数非空校验之后、fast-path 检查之前获取 `let _init_guard = init_lock().lock().await;`，全程串行化 fast-path 检查、`MailEngine::open` 与写入全局槽位。
     2. 将全局槽位由 `Option<MailEngine>` 改为 `Option<EngineSlot>`（例如 `#[derive(Clone)] struct EngineSlot { engine: MailEngine, data_dir: PathBuf }`），使 `init_engine` 的 fast-path 与 `get_engine_status` 均直接比较/读取缓存的 `data_dir`，彻底消除 `engine_slot -> db` 嵌套持锁与在异步线程同步锁 DB 的隐患。

### `[逻辑/体验级]`

1. **`.github/workflows/ci-check.yml:85-91`：`rust-core-test` Job 在调用 `Swatinem/rust-cache@v2` 前缺失 `Cargo.lock` 预生成步骤**
   - **根因定位**：同次提交已在 `.gitignore` 添加 `crates/*/Cargo.lock`，仓库不追踪 `crates/linenmail-core/Cargo.lock`。但 `ci-check.yml` 直接调用 `Swatinem/rust-cache@v2`（且 `workspaces: crates/linenmail-core` 未显式写 `-> target`），与本仓 `build-windows.yml:33-43`、`build-macos.yml:33-42`、`build-android.yml:124-133` 的成熟配置不一致，会导致 `rust-cache@v2` 缺失 lockfile 哈希引发缓存未命中/告警，每次 CI 都被迫从零编译 `rusqlite`（bundled C 源码）与 `ring`。
   - **修复方案**：在 `Swatinem/rust-cache@v2` 步骤前增加：
     ```yaml
     - name: Ensure Cargo.lock exists
       run: |
         if [ ! -f "crates/linenmail-core/Cargo.lock" ]; then
           cargo generate-lockfile --manifest-path crates/linenmail-core/Cargo.toml
         fi
     ```
     并将缓存步骤配置对齐为 `workspaces: "crates/linenmail-core -> target"`。

### `[架构建议]`

1. **统一 `crates/linenmail-ohos/src/lib.rs:481, 491` 的计数返回类型为 `Result<u32>`**：当前 `sync_imap_folder`（302 行）和 `empty_trash`（427 行）均返回 `Result<u32>`，而 `save_filter_rule` / `run_filter_rule` 返回 `Result<i64>`。建议改为 `Result<u32>`（`u32::try_from(matched.max(0)).unwrap_or(u32::MAX)`），在 ArkTS `index.d.ts` 中稳定生成 `Promise<number>`，规避未来升级 `napi-ohos` 时 `i64` 语义变化风险。
2. **补齐 SmartFolder 3 个薄封装（可选）**：可在 `crates/linenmail-ohos/src/lib.rs` 第 8 节顺手导出 `save_smart_folder` / `toggle_smart_folder` / `delete_smart_folder`，与 `MailEngine` 及 `WorkspaceSnapshot.smartFolders` 实现 100% 接口对等。
3. **补充 `crates/linenmail-ohos` 宿主侧 `cargo check` / `ohrs build` 实测**：待本轮修复合入后，建议在已配置 `OHOS_NDK_HOME` 与 `ohrs` 的环境实跑 `ohrs build --release` 核验 `napi-ohos` features（是否需显式附加 `"napi8"`）并生成首个 `index.d.ts`。

---

## 四、结论

**`[REJECT]`**：请按上述 2 项阻断/逻辑问题（`init_engine` 异步串行初始化与缓存 `data_dir` 消除嵌套锁、`ci-check.yml` 补齐 `cargo generate-lockfile` 与 `workspaces` 格式）及架构建议完成轻量修复，修复后再次执行 `/guard b` 复验即可放行进入阶段 4（鸿蒙前端接入）。
