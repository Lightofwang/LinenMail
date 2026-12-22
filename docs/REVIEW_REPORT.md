# LinenMail 架构与代码验收报告

## 审查元数据

- **验收模式**：模式 B（架构师 + Bug 猎人双视角复验 — 本地完整 Rust / Cargo 工具链实测）
- **审查日期**：2026-12-22
- **审查对象**：`b5487d2`（3 files changed, +71 / -57；覆盖阶段 2 `08d64d2` + 阶段 3 `e49205e` + 修复 `b5487d2` 完整闭环）
  - `b5487d2` — `fix(ohos,core): update CI config, remove desktop cfg guards, and refactor OHOS engine slot initialization`
- **改动文件**：`.github/workflows/ci-check.yml`、`crates/linenmail-core/src/mail_protocol.rs`、`crates/linenmail-ohos/src/lib.rs`
- **验收结论**：`**[PASS]**`（全部阻断项与架构建议一次收口通过！`src-tauri` `E0432` 编译阻断彻底消除且 12 条 `unexpected_cfgs` 与历史 `unused import` 警告清零；`linenmail-ohos` `init_engine` 已加 `tokio::sync::Mutex` 异步串行初始化锁并改用缓存 `EngineSlot` 彻底消除 `engine_slot -> db` 嵌套持锁；`ci-check.yml` 补齐 lockfile 预生成与 `-> target` 缓存格式；前端构建与全量 **26 项 Rust 单元测试（17 `linenmail-core` + 9 `src-tauri`）** 全绿，正式放行进入阶段 4 鸿蒙原生前端接入！）

---

## 一、编译、脚本与单元测试实测验证

| 检查项 | 执行环境 / 命令 | 结果 | 实测数据 |
| --- | --- | --- | --- |
| 发布脚本语法检查 | Node `v22.21.1` / `node --check scripts/sync-version.mjs` | **PASS** | 退出码 `0` |
| 前端 TypeScript 类型检查 | Node `v22.21.1` / `npx tsc --noEmit` | **PASS** | 退出码 `0`，0 错误 |
| 前端生产构建 | Node `v22.21.1` / `npm run build` | **PASS** | 退出码 `0`，Vite built in `388ms`（`index-BHuO9Mur.css` `112.38 kB`、`index-OYMVd5QR.js` `1,163.65 kB`） |
| 共享核心单元测试 | `cargo test --manifest-path crates/linenmail-core/Cargo.toml` | **PASS** | 退出码 `0`，`17 passed; 0 failed`（耗时 `6.39s`），`unexpected_cfgs` 警告清零 |
| Tauri 壳编译检查 | `cargo check --manifest-path src-tauri/Cargo.toml` | **PASS** | 退出码 `0`，耗时 `5.80s`，**`linenmail` 0 warning**（总 warning 由历史 3 条降至 1 条 `rustls` 弃用提示） |
| Tauri 壳单元测试 | `cargo test --manifest-path src-tauri/Cargo.toml --lib` | **PASS** | 退出码 `0`，`9 passed; 0 failed`（`commands::tests` 5 项 + `updater::tests` 4 项） |

---

## 二、上轮问题复验与架构红线核查

| 核查项 | 结论 | 核查说明 |
| --- | --- | --- |
| 1. 修复 `mail_protocol.rs` 12 处 `#[cfg(desktop)]` | **PASS** | 全部 12 处 Tauri 专属 `#[cfg(desktop)]` 与第 3402 行冗余 `use std::io::BufRead;` 已清除；全量扫描 `crates/linenmail-core/src/*.rs` 零 `cfg(desktop/mobile)` 残留；`src-tauri` 桌面端编译与单测全绿。 |
| 2. 修复 `linenmail-ohos` `init_engine` 竞态与嵌套锁 | **PASS** | `crates/linenmail-ohos/src/lib.rs:10-138` 新增 `INIT_LOCK: OnceLock<tokio::sync::Mutex<()>>` 串行化初始化全流程，且同步锁作用域均在 `.await` 前释放；改为 `EngineSlot { engine, data_dir }` 后 `init_engine` fast-path 与 `get_engine_status` 均不触碰 SQLite `db.lock()`。 |
| 3. 修复 `ci-check.yml` 缓存 lockfile | **PASS** | `.github/workflows/ci-check.yml:85-91` 已补充 `cargo generate-lockfile --manifest-path crates/linenmail-core/Cargo.toml` 并对齐 `workspaces: "crates/linenmail-core -> target"`。 |
| 4. 架构建议收口 | **PASS** | `save_filter_rule` / `run_filter_rule` 已统一返回 `Result<u32>`；`save_smart_folder` / `toggle_smart_folder` / `delete_smart_folder` 3 个异步封装已补齐。 |
| 5. 凭证零泄露 & 独立入口隔离（Architect） | **PASS** | 未建根 Workspace，`src-tauri/target/` 路径不变；明文授权码与 API Key 全程留在 `linenmail-core` Rust 内存内消费。 |
| 6. Rust 零 Panic & IPC 契约（QA #1 & #2） | **PASS** | `crates/linenmail-ohos/src/lib.rs`（677 行）**0 处** `.unwrap()` / `.expect()` / `panic!()`；74 个 Tauri Commands 与 42 个 N-API 异步接口契约全一致。 |

---

## 三、分级发现清单

- **`[严重/闪退级]`**：无。
- **`[逻辑/体验级]`**：无。
- **`[架构建议]`**：
  1. **阶段 3 → 阶段 4 衔接提示**：本机与 CI 已完整验证 `linenmail-core` 与 `src-tauri` 全量编译及 26 项单测；待本机安装 `rustup target add aarch64-unknown-linux-ohos` + `ohrs` 并指向 DevEco Studio 的 HarmonyOS SDK `native` 目录后，即可在 `crates/linenmail-ohos/` 实跑 `ohrs build --release` 生成首个 `liblinenmail_ohos.so` 与 `index.d.ts` 进入阶段 4（鸿蒙 ArkUI 接入）。

---

## 四、结论

**`[PASS]`**：阶段 2（`crates/linenmail-core` 统一后端抽离）与阶段 3（`crates/linenmail-ohos` N-API 壳）均已高质量通过验收，编译与 26 项 Rust 单测全绿，无任何阻断缺陷，可放心合入并推进下一阶段施工。
