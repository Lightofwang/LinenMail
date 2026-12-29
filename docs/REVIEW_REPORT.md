# LinenMail 架构与质量验收报告 (Review Report)

- **验收批次**：列表批量多选操作、文件夹一键全部已读与自定义文件夹整体收起（Batch 1）
- **验收提交**：`f05b381`（`feat(core): add mark folder all read and batch email operations`）
- **验收时间**：2026-12-29
- **最终结论**：**[REJECT]**（Rust 核心库 `crates/linenmail-core` 编译失败 6 处错误，需补齐 `#[derive(Clone)]` 后重新验证单测与 OHOS 交叉编译）

---

## 一、编译与自动化测试门禁结果

| 校验项 | 执行命令 | 结果 | 详情 |
| :--- | :--- | :--- | :--- |
| **统一 Rust 核心单测** | `cargo test --manifest-path crates/linenmail-core/Cargo.toml` | **FAIL** | `E0599` × 3 & `E0308` × 3：`AccountSecretRecord` 未实现 `Clone` |
| **Tauri 桌面壳单测** | `cargo test --manifest-path src-tauri/Cargo.toml --lib` | **FAIL** | 依赖 `linenmail-core` 编译中断 |
| **鸿蒙 N-API 交叉编译** | `ohrs build -a arm64 --release` | **FAIL** | 依赖 `linenmail-core` 编译中断 |
| **主仓前端类型检查 & 构建** | `fnm exec --using=22 cmd /c "npx tsc --noEmit && npm run build"` | **PASS** | 0 TypeScript 错误，Vite 462ms 打包成功 |

---

## 二、问题分级清单

### `[严重/闪退级]`（阻断合入，必须修复）

1. **`crates/linenmail-core/src/db.rs:9`：`AccountSecretRecord` 缺少 `#[derive(Clone)]` 导致 Rust 全线编译失败**
   - **触发位置**：`crates/linenmail-core/src/engine.rs:1007-1052`（`batch_operate_emails` 内 `acc_cache` 缓存查询多处调用 `v.clone()` / `fetched.clone()`）。
   - **报错信息**：
     - `error[E0599]: the method clone exists for enum Option<AccountSecretRecord>, but its trait bounds were not satisfied (AccountSecretRecord doesn't satisfy Clone)`
     - 连锁引发 `error[E0308]: match arms have incompatible types`（`&Option<AccountSecretRecord>` vs `Option<AccountSecretRecord>`）。
   - **修复方案**：在 `crates/linenmail-core/src/db.rs:9` 为 `pub struct AccountSecretRecord` 添加 `#[derive(Clone)]`（其内部字段 `ConnectedAccount`、`String`、`u32` 均已实现 `Clone`）。

### `[逻辑/体验级]`（强烈建议顺带修复）

2. **桌面端邮件列表筛选行按钮偏挤（`src/views/MainInboxView.tsx:2645-2735`）**
   - **现状**：桌面端列表列宽仅 `320px–376px`，当前筛选行同时塞入了 4 段分段器（`全部 / 未读 / 星标 / 附件`）+ `会话串` 按钮 + `done_all`（全部已读，34px）+ `checklist`（批量选择，34px），在收件箱有未读时会明显挤压分段器文字空间。
   - **修复方案**：将桌面端（`>= md`）的 `done_all`（全部标为已读）与 `checklist`（批量选择）两颗极轻图标按钮（`w-7 h-7 rounded-lg`）从筛选行移至上方**列表标题行右侧**（`MainInboxView.tsx:2512-2565`，紧邻「共 X 组 / N 未读」旁，且在 `!selectionMode` 时显示），既与移动端顶部栏位置完全统一，又让下方筛选分段器与「会话串」按钮保持充裕呼吸感。

---

## 三、审查通过亮点（无需回滚）

- `mail_protocol.rs`、`db.rs`、`engine.rs`、`src-tauri`、`crates/linenmail-ohos`、`MailFolderStrip.tsx`、`mailService.ts`、`App.tsx` 整体架构与单事务设计非常扎实，零新增 `.unwrap()` / `.expect()`，前端 TypeScript 与 Vite 生产构建一次通过。
- 修复上述 1 处 `#[derive(Clone)]` 编译阻断及 1 处桌面按钮位置优化后即可进入复验。
