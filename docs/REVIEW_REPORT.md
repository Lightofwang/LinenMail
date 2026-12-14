# LinenMail 架构与代码验收报告

## 审查元数据

- **验收模式**：模式 B（架构师 + Bug 猎人双视角验收）
- **审查日期**：2026-12-14
- **审查对象**：`4050f87` — `feat(llm): add delete llm profile support and improve management state`（6 files changed, +533 / -52）
- **改动文件**：`src-tauri/src/db.rs`、`src-tauri/src/commands.rs`、`src-tauri/src/lib.rs`、`src/services/mailService.ts`、`src/App.tsx`、`src/views/SystemSettingsView.tsx`
- **验收结论**：`**[PASS]**`（一次通过！前后端类型检查、Vite 构建、Rust 编译与 16 项库单元测试全绿；AI 翻译与大模型配置已完整打通「新增 / 编辑 / 安全留空保留密钥 / 二次确认删除 / 自动递补激活」全链路，且成功封堵新建测试连通性串号借用他人密钥的安全隐患）

---

## 一、编译与单元测试验证

| 检查项 | 执行环境 / 命令 | 结果 | 实测数据 |
| --- | --- | --- | --- |
| 前端 TypeScript 类型检查 | Node `v22.21.1` / `npx tsc --noEmit` | **PASS** | 退出码 `0`，0 错误 |
| 前端生产构建 | Node `v22.21.1` / `npm run build` | **PASS** | 退出码 `0`，Vite built in `624ms`（`index-CrolNh-_.js` `1,046.19 kB`） |
| Rust 后端编译检查 | `cargo check --manifest-path src-tauri/Cargo.toml` | **PASS** | 退出码 `0`，耗时 `14.51s`，**零新增 warning**（仍为历史既有 3 条） |
| Rust 全量库单元测试 | `cargo test --manifest-path src-tauri/Cargo.toml --lib` | **PASS** | 退出码 `0`，耗时 `5.91s`（**16 passed, 0 failed**，含新增 `test_llm_profile_edit_and_delete_invariants`） |

---

## 二、架构红线与运行时 Bug 猎杀核查

### 1. 架构红线（Architect 视角）
- **红线 1（凭证零泄露 & 密钥串号安全加固）**：**PASS**
  - 打开编辑弹窗时严禁回填明文 API Key（`llmKey` 置空，显示「已安全保存密钥（留空保持不变，输入新密钥将覆盖）」徽章）；关闭弹窗与 Android 返回键（`useMobileBackHandler` → `closeLlmModal`）均立即清空 `llmKey` 与 `showKey`；
  - 编辑模式下点击「测试连通性」显式传入 `profileId: editingLlmId`；后端 `commands.rs:invoke_llm_chat` 仅在 `has_explicit_profile_id || !has_custom_base_url` 时才回退读取数据库已存密钥，彻底杜绝新建自定义网关测试时错误借用其他配置密钥的风险。
- **红线 2（数据库事务与向后兼容）**：**PASS**
  - 无表结构破坏性修改；`save_llm_profile` 升级为 `BEGIN IMMEDIATE` 单事务 + `ON CONFLICT(id) DO UPDATE`（不改变原 `rowid` 顺序），留空 `api_key` 精准保留原 `api_key_enc`，保存后确保只要非空至少有 1 条激活项；
  - `delete_llm_profile` 在单事务中删除目标配置，若删掉的是当前激活项且仍有剩余配置，自动将最新一条置为 `active = 1` 并返回最新激活 `id`；删光返回 `None`。

### 2. 运行时 Bug 猎杀清单（QA 排雷视角）
- **清单 1（前后端 IPC 契约一致性）**：**PASS**
  - `delete_llm_profile(id: String) -> Result<Option<String>, String>` 已注册至 `src-tauri/src/lib.rs`，与 `mailService.deleteLlmProfile(id): Promise<string | null>` 及 `App.tsx` 的 `onDeleteLlm` 严格对齐。
- **清单 2（Rust 零 Panic 红线）**：**PASS**
  - 本次 Rust 生产路径新增代码 0 处 `.unwrap()` / `.expect()`，所有 `.expect()` 均位于 `#[cfg(test)]` 单测中。
- **清单 3（状态一致性、竞态与防误删）**：**PASS**
  - `App.tsx` 的 `onAddLlm` 按 `id` 就地更新且保持非激活模型编辑时不抢占当前启用态，前端内存始终清理 `apiKey: ''`；
  - `SystemSettingsView.tsx` 列表卡片新增与「过滤规则」一致的 `edit` / `delete_outline` 按钮与密钥状态标记，删除带行内二次确认（「确认删除 / 取消」）及 `deletingLlmId` 防重入锁与 `isMountedRef` 卸载保护；
  - 顺手修复了 `temperature` 解析用 `Number.isFinite(parsedTemp)` 代替 `|| 0.3`，允许合法设置 `temperature = 0`。

---

## 三、轻微优化备注（非阻断）

- 无阻塞或明显逻辑缺陷，可直接用于打包与日常使用。
