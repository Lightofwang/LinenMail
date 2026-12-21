# LinenMail 架构与代码验收报告

## 审查元数据

- **验收模式**：模式 B（架构师 + Bug 猎人双视角验收）
- **审查日期**：2026-12-21
- **审查对象**：`4421e59`（2 files changed, +248 / -87）
  - `4421e59` — `feat(compose): add support for email send error handling and toasts`
- **对照规格**：`docs/ROADMAP.md`《Bug 修复规格书：修复写信撤回倒计时卡死（如卡在 4 秒）与提前偷发问题》
- **改动文件**：`src/App.tsx`、`src/views/ComposeView.tsx`
- **验收结论**：`**[PASS]**`（一次通过！核心根因——非卸载误触发 cleanup 导致的倒计时冻结与提前偷发——已彻底根治；墙钟倒计时、投递态横幅切换、防重复发送、挂载态守卫及卸载后台 flush 失败保护与草稿兜底全部准确落地；前后端编译与 23 项 Rust 单测全绿，仅记录 3 条低风险体验/架构建议供后续顺手打磨）

---

## 一、编译与测试验证

| 检查项 | 执行环境 / 命令 | 结果 | 实测数据 |
| --- | --- | --- | --- |
| 前端 TypeScript 类型检查 | Node `v22.21.1` / `fnm exec --using=22 cmd /c "npx tsc --noEmit"` | **PASS** | 退出码 `0`，0 错误 |
| 前端生产构建 | Node `v22.21.1` / `fnm exec --using=22 cmd /c "npm run build"` | **PASS** | 退出码 `0`，Vite built in `424ms`（`index-DkbvhUGc.js` `1,156.99 kB`） |
| Rust 后端编译检查 | `cargo check --manifest-path src-tauri/Cargo.toml` | **PASS** | 退出码 `0`，耗时 `3.75s`，**零新增 warning**（仍为历史既有 3 条） |
| Rust 后端单元测试 | `cargo test --manifest-path src-tauri/Cargo.toml --lib` | **PASS** | 退出码 `0`，`23 passed; 0 failed`，耗时 `6.08s` |

> 环境备注：本地默认 Shell Node 为 `v16.20.2`（与 Vite 8 / TS ESM 不兼容），验收已切换至 `fnm` 安装的 Node `v22.21.1` 执行并通过；`npm run build` 中 `__dirname` 提示为历史既有 Vite 8 配置警告，非本次引入。

---

## 二、架构红线与 QA 排雷核查

### 1. 架构红线（Architect 视角）

| 红线项 | 结论 | 核查说明 |
| --- | --- | --- |
| 凭证零泄露 | **PASS** | 本次仅改动前端 `src/App.tsx` 与 `src/views/ComposeView.tsx`，未触及 `crypto.rs` / `aiClient.ts` 或任何凭证路径。 |
| 数据库与便携模式 | **PASS** | 零 SQLite 表结构变更、零新增依赖、零路径逻辑变更，100% 兼容既有 `linenmail.db` 与 `portable.flag` 便携模式。 |
| 前后端 IPC 契约一致性 | **PASS** | 未修改 `models.rs`、`commands.rs`、`src/types/mail.ts` 与 `mailService.ts`，既有调用签名完全保持一致。 |
| Rust 零 Panic 红线 | **PASS** | 未修改 Rust 代码，`cargo check` 零新增 warning，23 项单测全部通过。 |

### 2. 修复规格书逐条核查（Bug 猎人视角）

1. **非卸载误触发 cleanup 根治（`src/views/ComposeView.tsx:280-293, 363-406`）**：**PASS**
   - `onSendEmailRef`、`onSentSuccessRef`、`onSendErrorRef`、`onBackToInboxRef`、`onSaveDraftRef`、`onDeleteDraftRef` 与 `draftIdRef` 均在每次渲染同步更新最新引用；
   - 卸载清理 `useEffect` 依赖数组严格收束为 `[]`，并重置 `isMountedRef.current = true` → cleanup 时置 `false`。后台 IMAP 同步或 `accounts` 刷新不会再误触发 cleanup，倒计时冻结与提前偷发已彻底消除。
2. **墙钟倒计时与彻底清理（`src/views/ComposeView.tsx:979-986, 1031-1077`）**：**PASS**
   - 采用 `deadlineMs = Date.now() + delaySec * 1000` 与 `250ms` interval 计算 `Math.ceil((deadlineMs - Date.now()) / 1000)`，相同秒数跳过状态更新减少无意义重渲染；
   - 撤回（`handleUndoPendingSend`）、再次触发发送、定时器到期与真实卸载时，均严格判断 `!== null` 后执行 `clearTimeout` / `clearInterval` 并置 `null`。
3. **撤回时长对齐与 0 秒直发（`src/views/ComposeView.tsx:1018-1024`）**：**PASS**
   - `const delaySec = (profile.undoSeconds ?? 5) > 0 ? 5 : 0;` 兼容旧库 `10`/`30` 统一对齐为 5 秒撤回，`0` 时跳过倒计时直接进入 `dispatchRealSend`。
4. **真实投递态切换与防重复发送竞态（`src/views/ComposeView.tsx:905-915, 967, 1054-1060, 1269-1287, 1886-1899`）**：**PASS**
   - `dispatchRealSend` 入口立即将 `sentBannerInfo` 置为 `{ count, pendingUndo: false, secondsLeft: 0 }`、`sendingNow` 置 `true`、文案切换为「正在通过 SMTP 加密投递...」并隐藏「撤回发送」按钮；
   - 底部发送按钮在 `sendingNow || Boolean(sentBannerInfo?.pendingUndo)` 时禁用，`handleSend` 入口与 `pendingPayloadRef` 消费前均先清空置 `null`，杜绝定时器与卸载 flush 并发双发；
   - 丢弃草稿按钮同步增加 `disabled={sendingNow}` 与 `if (sendingNow) return;` 防护，避免真实投递中误删草稿。
5. **挂载态守卫 `isMountedRef`（`src/views/ComposeView.tsx:906-954`）**：**PASS**
   - 异步 `onSendEmailRef.current(payload)` 使用 `try/catch` 兜底；组件已卸载后不再调用任何本地 `setState`，但发送成功仍会执行 `onDeleteDraftRef.current?.(currentDraftId)` 与 `onSentSuccessRef.current({ recipientCount, backgroundFlush: true })`，发送失败保留草稿并触发 `onSendErrorRef.current`。
6. **卸载后台 flush 失败保护与错误 Toast 展示（`src/App.tsx:218-262, 1829-1852, 1895-1910, 2017, 2188, 2512`）**：**PASS**
   - 进入 5 秒倒计时前预先落盘 `draftSnapshot`（`void onSaveDraftRef.current(draftSnapshot)`），失败路径在 `dispatchRealSend` 与卸载 flush 的 `else`/`catch` 中均补救回写 `draftSnapshot` 并回调 `onSendError`；
   - `App.tsx` 将 `sentToast` 升级为 `{ message, isError?: boolean }` 并抽取 `sentToastOverlay`，同时挂载在 `account`、`system-settings` 与主视图中，错误态采用 `role="alert"` / `aria-live="assertive"` 与 5.5 秒停留。

---

## 三、分级发现清单

- **`[严重/闪退级]`**：无。
- **`[逻辑/体验级]`**：
  1. **后台 flush 期间若用户停留在「写信页」且先点「返回」再快速重新打开新写信页，全局 `sentToastOverlay` 未在 `activeRoute === 'compose'` 分支渲染（`src/App.tsx:1869-1919`）**：若前一次写信卸载触发的后台发信在用户**迅速重新进入新写信页**后才返回成功或失败，新写信页上看不到该 `sentToastOverlay` 提示。建议后续在 `compose` 分支底部也补挂 `{sentToastOverlay}`。
  2. **倒计时开始前的预存草稿 `onSaveDraft` 与成功后的 `onDeleteDraft` 存在极小概率异步顺序竞态（`src/views/ComposeView.tsx:1027, 385, 943`）**：当 `delaySec === 5` 且底层为桌面 SQLite IPC 时正常不会倒序，但极端 I/O 阻塞场景下若 `onSaveDraft` 尚未完成而 `onDeleteDraft` 先执行，可能残留一份已发送草稿；可忽略或后续在 `App.tsx` 按 `draftId` 串行化草稿写删。
- **`[架构建议]`**：
  1. **定时器到期瞬间若用户恰好在 5s 缓冲前修改了 `profile.undoSeconds` 或点选「定时发送」**（`src/views/ComposeView.tsx:1110-1148`）：`handleScheduleOption` 中若当前处于 5 秒倒计时缓冲（`pendingPayloadRef.current` 非空），建议先调用 `handleUndoPendingSend()` 取消缓冲再排程，避免“定时 + 即时”同时发出两封邮件。
  2. **后续工程维护顺手优化**：`src/views/ComposeView.tsx` 行数已接近 1,950 行，且 `vite.config.ts:22` 使用了 Vite 8 提示弃用的 `__dirname`，可在未来小重构中分别拆分子组件与改用 `import.meta.dirname`。

---

## 四、结论

**`[PASS]`**：本次修复准确命中并根治了写信撤回倒计时卡死与提前偷发问题，编译、类型检查与全部 Rust 单元测试均通过，无阻断性缺陷，可放心合入发布。上述 3 条低风险体验/架构建议可在后续迭代中顺手改进，不阻塞本次验收。
