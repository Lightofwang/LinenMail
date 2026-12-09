# LinenMail 架构与代码验收报告

## 审查元数据

- **验收模式**：模式 B（架构师 + Bug 猎人双视角验收）
- **审查日期**：2026-12-09
- **审查对象**：`ff19d27` — `feat(compose): add smart reply prefill and cursor positioning`（3 files changed, +597 / -159）
- **改动文件**：`src/App.tsx`、`src/views/ComposeView.tsx`、`src/views/MainInboxView.tsx`
- **综合验收结论**：`**[REJECT]**`（本次 `ff19d27` 全端回复体验重构核心实现质量优秀、编译全绿、零安全/架构红线违规；但存在 **1 处手机端垃圾邮件文件夹功能回退**、**1 处手机折叠底栏草稿透传遗漏**，且仓库仍未清理上一轮 `7bdc4bc` 遗留的 **2 项阻断问题**，建议合并轻量收口后即刻复检转 `[PASS]`）

---

## 一、编译与静态检查验证

| 检查项 | 执行环境 / 命令 | 结果 | 实测数据 |
| --- | --- | --- | --- |
| 前端 TypeScript 类型检查 | Node `v22.21.1` / `npm run lint` | **PASS** | 退出码 `0`，耗时 `1.03s`，0 错误 |
| 前端生产构建 | Node `v22.21.1` / `npm run build` | **PASS** | 退出码 `0`，耗时 `1.35s`（Vite built in `448ms`，`index-CJ8Jb0ig.js` `995.83 kB`） |
| Rust 后端编译检查 | `cargo check --manifest-path src-tauri/Cargo.toml` | **PASS** | 退出码 `0`，耗时 `1.64s`（仅 3 条既有非阻塞 warning，本次零 Rust 改动） |

---

## 二、架构红线与运行时 Bug 猎杀核查（针对 `ff19d27`）

### 1. 架构红线审查
- **红线 1（凭证零泄露）**：**PASS**（纯前端 UI 与交互重构，未触碰任何凭证或 `aiClient.ts`）。
- **红线 2（数据库与便携模式）**：**PASS**（零 SQLite Schema 或文件存储路径变更）。

### 2. 运行时 Bug 猎杀清单
- **清单 1（前后端 IPC 契约一致性）**：**PASS**（复用现有 `ComposePrefill` 与 `onSendQuickReply`，新增 `onReplyEmail` 仅在前端组件间透传，与 Rust 后端完全兼容）。
- **清单 2（Rust 零 Panic 红线）**：**PASS**（无 Rust 改动）。
- **清单 3（异步竞态与内存泄漏）**：**PASS（附 1 项低风险竞态建议）**
  - 原 `MainInboxView.tsx` 裸 `setTimeout` 已全部迁移至 `replyToastTimerRef`、`focusReplyTimerRef` 并在 unmount 时 `clearTimeout`；
  - `ComposeView.tsx:238-254` 的 `requestAnimationFrame` 已在 cleanup 中 `cancelAnimationFrame`；
  - 切换 `activeMail?.id` 时已同步复位 `quickReply`、`mobileQuickReplyOpen` 与 `textarea` 内联高度。
- **清单 4（极端邮件边界与规格对齐）**：**PASS（附 2 处体验/回退修复项）**
  - `extractEmailAddresses` + `buildReplyTargets` 对 `"姓名 <addr>"`、带逗号显示名、多分隔符、重复地址、大小写及在 `sent` 文件夹避免“回复给自己”处理严谨；
  - 移动端快捷回复芯片、关闭按钮、恢复按钮与操作按钮全部补齐 `linen-touch-compact`，彻底根治 44px 高度膨胀；
  - PC 顶栏新增「回复 / 回复全部」，快捷回复区升级 `auto-grow` 与显式 `open_in_full` 按钮；移动端默认折叠底栏、顶栏「返回」不换行。

---

## 三、分级问题清单

### `[严重/闪退级]`（上一轮 `7bdc4bc` 遗留，尚未修复）

1. **`scripts/capture-screenshots.mjs` 在 Windows（Node.js 22+）直接运行必抛 `Error: spawn EINVAL` 崩溃**
   - **位置**：`scripts/capture-screenshots.mjs:243-258`
   - **根因**：直接对 `vite.cmd` / `npx.cmd` 调用 `spawn()` 而未传 `shell: true`（或未改用 `spawn(process.execPath, [viteJsEntry, ...])`），在 Windows Node `v22.21.1` 下实测同步抛出 `EINVAL`。
   - **修复方案**：优先通过 `process.execPath` 直接启动 `node_modules/vite/bin/vite.js`（零 `.cmd` 依赖、无需 `shell: true`、`finally` 可精准杀进程），`npx` 降级分支在 Windows 上补 `shell: process.platform === 'win32'`，并监听 `viteProc.on('error', ...)`。

### `[逻辑/体验级]`

2. **【本次 `ff19d27` 功能回退】手机端精简顶栏后，「垃圾邮件（`junk`）」文件夹详情页丢失「恢复到收件箱」按钮**
   - **位置**：`src/views/MainInboxView.tsx:3404`（对比移除前的 `MainInboxView.tsx:1704`）
   - **现象与影响**：原手机端顶栏在 `activeFolder === 'trash' || activeFolder === 'junk'` 时均提供「恢复至收件箱」按钮。本次将该按钮从顶栏移除并收敛至 `more_vert` 底部操作菜单，但第 3404 行仅判断了 `isEmailInTrash(mobileSheetMail, imapFolders)`（`src/utils/folderMatching.ts:53-56` 仅匹配 `trash`，不含 `junk`），导致手机端用户在垃圾邮件详情页**无法恢复邮件至收件箱**（只显示「归档」）。
   - **修复方案**：将 `MainInboxView.tsx:3404` 条件修正为：
     ```tsx
     {(isEmailInTrash(mobileSheetMail, imapFolders) ||
       activeFolder === 'junk' ||
       emailBelongsToFolder(mobileSheetMail, 'junk', imapFolders)) &&
     onRestoreEmail ? (
     ```

3. **【本次 `ff19d27` 体验遗漏】手机端折叠底栏「回复」按钮未带入已输入但收起的快捷回复草稿**
   - **位置**：`src/views/MainInboxView.tsx:2631-2652`
   - **现象与影响**：手机顶栏「回复」（第 1927 行）与桌面顶栏「回复」（第 2056 行）均正确传入 `quickReply`（`handleReplyMail(activeMail, 'reply', quickReply)`），但手机折叠底栏的「回复」按钮（第 2647 行）仅调用 `handleReplyMail(activeMail, 'reply')`。若用户在手机快捷框输入了半段文字后点击收起，再点击折叠底栏「回复」，草稿不会被带入完整写信页且仍残留在底部 state 中。
   - **修复方案**：
     - 将第 2647 行改为 `onClick={() => handleReplyMail(activeMail, 'reply', quickReply)}`；
     - 第 2641 行折叠底栏触发条文案在 `quickReply.trim()` 非空时优先提示 `[草稿] ${quickReply.trim()}`，避免用户忘记已写内容。

4. **【上一轮 `7bdc4bc` 遗留】`public/assets/aistudio/` 下 36 张零引用历史图片（约 3.55 MB）仍未清理**
   - **位置**：`public/assets/aistudio/`
   - **影响**：全仓库零引用（`REF_COUNT=0`），但每次 `npm run build` 仍会被 Vite 复制到 `dist/assets/aistudio/`，持续污染 Windows/macOS/Android 安装包体积。
   - **修复方案**：删除整个 `public/assets/aistudio/` 目录。

### `[架构建议]`

5. **边界健壮性微调（`MainInboxView.tsx`）**
   - **位置 1**：`src/views/MainInboxView.tsx:2655` — 当极端畸形邮件缺失 `email` 与 `recipient` 导致 `activeMailReplyTarget` 为空字符串时，快捷回复收件人芯片会显示空白边框胶囊，建议改为 `replyRecipientVisible && activeMailReplyTarget`。
   - **位置 2**：`src/views/MainInboxView.tsx:2809-2812` — 右键非当前选中的邮件并点击「快捷回复」时，`onSelectEmail(ctxTargetMail.id)` 与 `focusQuickReplyInput(true)` 同 tick 触发，在 `< md` 窄窗下紧接着的 `useEffect([activeMail?.id])` 会将 `mobileQuickReplyOpen` 重置为 `false`（桌面端 `md:flex` 不受影响）。可通过 ref 标记待展开的 `pendingQuickReplyMailId` 规避竞态。

---

## 四、复检通过条件

1. 修复 `src/views/MainInboxView.tsx:3404` 手机端底部操作菜单在 `junk` 文件夹下缺失「恢复到收件箱」的回退问题；补全手机折叠底栏「回复」透传 `quickReply` 草稿。
2. 修复 `scripts/capture-screenshots.mjs` 的 Windows Node 22+ `spawn EINVAL` 崩溃并删除零引用的 `public/assets/aistudio/` 目录。
3. 保持 `npm run lint`、`npm run build` 与 `cargo check` 全绿且 `dist/assets/aistudio/` 不再生成。
