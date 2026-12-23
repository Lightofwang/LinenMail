# LinenMail 架构与代码验收报告

## 审查元数据

- **验收模式**：模式 B（架构师 + Bug 猎人双视角验收）
- **审查日期**：2026-12-23
- **审查对象**：`354cbc5`（1 file changed, +2 / -2）
  - `354cbc5` — `chore(harmony): align bundleName and vendor with AGC app config`
- **改动文件**：`harmony/AppScope/app.json5`
- **验收结论**：`**[PASS]**`（纯 HarmonyOS AGC 应用标识对齐：`bundleName` 由 `com.denee.LinenMailHarmony` 规范化为全小写 `com.denee.linenmail`，`vendor` 由占位 `example` 对齐为 `denee`；全仓检索确认零运行态代码/配置硬编码旧包名，零跨层回归，零凭证或本地签名泄露，前端与脚本校验全绿）

---

## 一、编译、脚本与配置校验

| 检查项 | 执行环境 / 命令 | 结果 | 实测数据与说明 |
| --- | --- | --- | --- |
| 主仓前端 TypeScript 检查 | Node `v22.23.2` / `npm run lint` (`tsc --noEmit`) | **PASS** | 退出码 `0`，0 错误 |
| 主仓前端生产构建 | Node `v22.23.2` / `npm run build` (`vite build`) | **PASS** | 退出码 `0`，Vite `8.4.5` built in `772ms`（CSS `112.38 kB`、JS `1,150.51 kB`）；`dist/assets/aistudio` 不存在 |
| 全量 Node 辅助脚本语法 | `node --check scripts/*.mjs`（含 `build-harmony-so.mjs` 共 6 个） | **PASS** | 全部退出码 `0` |
| `app.json5` 结构与 AGC 规范 | 静态核查 `harmony/AppScope/app.json5` | **PASS** | JSON5 语法合法；`bundleName`（19 字符、三段反向域名、纯小写）与 `vendor` 符合 HarmonyOS NEXT / AGC 规范，其余字段未受影响 |
| Rust 后端编译与单测 | `cargo check` / `cargo test` | **跳过（本机无 Rust 工具链且本次零 Rust 改动）** | 本提交仅改动 `harmony/AppScope/app.json5`，未触碰 `src-tauri/` 与 `crates/`（前置 `45d051b` 已在同一 Rust 基线下验证 `cargo check` 与 26 项单测全绿） |

---

## 二、架构红线与 QA 排雷核查

| 核查项 | 结论 | 核查说明 |
| --- | --- | --- |
| 1. 凭证与签名零泄露（Architect） | **PASS** | 未触碰 `crypto.rs`、`aiClient.ts` 及 `harmony/build-profile.json5`（`signingConfigs: []` 保持干净脱敏）。 |
| 2. 数据库与便携模式（Architect） | **PASS** | 零 SQLite Schema 变更，未触碰 `src-tauri/`、`crates/` 或桌面便携模式路径；鸿蒙 `EntryAbility.ets` 通过 `this.context.filesDir` 动态获取沙箱路径，不硬编码包名。 |
| 3. 前后端 IPC / N-API 契约一致性（QA #1） | **PASS** | 未改动任何 Tauri Command、Rust 模型、`linenmail-ohos` N-API 或前端 Service/DTO 契约。 |
| 4. Rust 零 Panic 与异步安全（QA #2 / #3） | **PASS** | 未改动任何 Rust 或 React/ArkTS 业务代码；核查 `EntryAbility.ets`、`LinenNotificationService.ets`、`module.json5`、`Ability.test.ets` 均无旧包名硬编码。 |
| 5. 旧 `bundleName` 全仓残留扫描（QA #4） | **PASS** | 全仓检索 `LinenMailHarmony` / `com.denee`：运行态代码、清单、脚本中 **0 处残留**；仅 2 处非运行态文档（`harmony/docs/sync/SYNC_BOARD.md:3`、`harmony/docs/sync/sync-ledger.json:5`）仍记有历史旧名。 |

---

## 三、分级发现清单

- **`[严重/闪退级]`**：无。
- **`[逻辑/体验级]`**：无。
- **`[架构建议]`**：
  1. **真机换包名数据迁移与签名提示**：`bundleName` 由 `com.denee.LinenMailHarmony` 变更为 `com.denee.linenmail` 后，真机系统会将其识别为全新应用与独立沙箱（`context.filesDir` 变更）。若旧测试包内已有需保留的测试配置，请先导出 `.linenbackup` 后再卸载旧包并在 DevEco Studio 重新配置匹配 `com.denee.linenmail` 的 AGC 签名（勿提交本地签名文件至 Git）。
  2. **同步看板文档顺手更新（可选）**：`harmony/docs/sync/SYNC_BOARD.md:3` 与 `harmony/docs/sync/sync-ledger.json:5` 仍写有旧包名 `com.denee.LinenMailHarmony`，后续刷新鸿蒙同步看板时可一并改为 `com.denee.linenmail`。
  3. **上一轮 `e26f996` 遗留的 2 处轻微体验优化**：`harmony/entry/src/main/ets/view/InboxView.ets` 多账户单选时顶栏未读数口径与非收件箱文件夹未读/星标筛选生效仍可按需在后续版本顺手收敛。

---

## 四、验收结论

**`[PASS]`**：`354cbc5` 改动极简克制、符合 AGC 上架规范且无任何运行态旧包名残留或跨层回归，可直接通过验收并在 DevEco Studio 按新 `bundleName` 重新签名出包测试。
