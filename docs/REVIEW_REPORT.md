# LinenMail 架构与代码验收报告

## 审查元数据

- **验收模式**：模式 B（架构师 + Bug 猎人双视角验收）
- **审查日期**：2026-12-15
- **审查对象**：`f7737a8` + `9a796d8`（除去 `docs/ROADMAP.md` 共 15 个源码文件，+2,350 / -141）
  - `f7737a8` — `feat(mail): add support for email threading headers (in-reply-to & references)`
  - `9a796d8` — `feat(mail): add detailed email header display and metadata lines component`
- **改动文件**：`src-tauri/src/models.rs`、`src-tauri/src/db.rs`、`src-tauri/src/lib.rs`、`src-tauri/src/mail_protocol.rs`、`src/App.tsx`、`src/components/Avatar.tsx`、`src/components/EmailHeaderDetailsPanel.tsx`、`src/components/ThreadConversationReader.tsx`、`src/data/productionDefaults.ts`、`src/types/mail.ts`、`src/utils/emailThreading.ts`、`src/utils/mailHeaderDisplay.ts`、`src/views/AccountSettingsView.tsx`、`src/views/ComposeView.tsx`、`src/views/MainInboxView.tsx`
- **验收结论**：`**[REJECT]**`（发现 **1 项阻断级 P0 Bug** 导致 RFC 5322 `References` 多跳引用链丢失且 Rust 单元测试实测失败；其余前端构建、数据库向后兼容、安全边界及已发送信头/抄送展示改造均高质量达标。修复该 P0 问题并跑绿全部 21 项 Rust 单测后即可快速二次验收通过）

---

## 一、编译与单元测试验证

| 检查项 | 执行环境 / 命令 | 结果 | 实测数据 |
| --- | --- | --- | --- |
| 前端 TypeScript 类型检查 | Node `v22.21.1` / `npx tsc --noEmit` | **PASS** | 退出码 `0`，0 错误 |
| 前端生产构建 | Node `v22.21.1` / `npm run build` | **PASS** | 退出码 `0`，Vite built in `734ms`（`index-CIYA5FiK.js` `1,130.41 kB`，零新增依赖） |
| Rust 后端编译检查 | `cargo check --manifest-path src-tauri/Cargo.toml` | **PASS** | 退出码 `0`，耗时 `24.41s`，**零新增 warning**（仍为历史既有 3 条） |
| Rust 全量库单元测试 | `cargo test --manifest-path src-tauri/Cargo.toml --lib` | **FAIL** | 退出码 `101`，耗时 `6.18s`（**20 passed, 1 failed** — `writes_rfc5322_message_id_in_reply_to_and_references_headers` 失败） |

---

## 二、发现的问题清单

### [P0 · 阻断] `lettre` 循环调用 `.references()` 覆盖历史头导致 `References` 仅保留最后 1 条（单测实测失败）

- **文件与位置**：`src-tauri/src/mail_protocol.rs:1622-1624`（`build_outgoing_mime_message`）
- **实测报错**：
  ```text
  thread 'mail_protocol::compose_mime_tests::writes_rfc5322_message_id_in_reply_to_and_references_headers' panicked at src\mail_protocol.rs:3985:9:
  assertion failed: raw.contains("<root-1@example.com>")
  ```
- **根因定位**：
  - 当前代码使用循环逐条写入：
    ```rust
    for ref_id in &clean_references {
        builder = builder.references(format!("<{}>", ref_id));
    }
    ```
  - 在 `lettre` `0.11.25`（`src/message/mod.rs:335-339`）中，`MessageBuilder::references(self, id: String)` 内部实现为 `self.header(header::References::from(id))`，会**覆盖**已存在的同名 `References` 头；其官方注释明确要求：*`include the angle brackets (<id@domain>), and separate several ids with a space.`*
  - 结果：当 `clean_references` 包含 ≥ 2 条记录时，早期所有 ID（包括最核心的根邮件 `Message-ID`）都会被最后一条覆盖丢弃，导致发往 Gmail / Outlook / Apple Mail 的多轮回复在远端发生会话断链，且自带的 Rust 单元测试直接失败。
- **修复要求**：
  1. 将上述循环替换为将 `clean_references` 拼成单条空格分隔字符串，仅调用一次 `builder.references(...)`：
     ```rust
     if !clean_references.is_empty() {
         let joined_refs = clean_references
             .iter()
             .map(|r| format!("<{}>", r))
             .collect::<Vec<_>>()
             .join(" ");
         builder = builder.references(joined_refs);
     }
     ```
  2. 在 `compose_mime_tests` 中保留原有断言外，额外补充一条多 ID（例如 5~6 个较长 ID）经 `lettre` 序列化（含自动 RFC 5322 折行）后再用 `extract_raw_header_message_ids(&raw_bytes, "references")` 完整还原顺序与数量的往返单测。

---

### [P2 · 顺手优化（非阻断）] 两处细节打磨建议

1. **回复 / 转发引用头复用 `resolveHeaderForMail`**（`src/views/MainInboxView.tsx:758`、`src/views/MainInboxView.tsx:987`）：
   - 对刚发出的本地「已发送」邮件点回复或转发时，当前仍直接拼接 `mail.sender` 与 `mail.email`，会产出 `发件人：我 → lin.chenxi <lin.chenxi@atelier.cn>`。改为读取本次新建的 `resolveHeaderForMail(mail)`（真实 `fromName` / `fromEmail` 及 `toDisplay`）即可与信头展示完全一致、彻底消除残余歧义。
2. **本地已发送与 IMAP 远端 Sent 同步去重优先按 `message_id` 匹配**（`src-tauri/src/db.rs:1174-1217`）：
   - `send_email_blocking` 现已为外发邮件写入明确的 `message_id`，建议 `link_local_sent_if_matching` 在 `msg_id` 非空时优先按 `account_id + folder = 'sent' + remote_uid IS NULL + message_id = ?` 精确命中，再回退到现有的 `subject` + 3 分钟时间窗匹配，可避免短时间内连续发送同主题回复错绑或断网延迟同步导致已发送重复。

---

## 三、已通过的架构红线与 QA 排雷核查

- **零依赖 & 跨平台编译红线**：**PASS** — `package.json` 与 `Cargo.toml` 零新增依赖；Rust 生产路径 **0 处 `.unwrap()` / `.expect()`**；未破坏 Android 与桌面端构建隔离。
- **数据库向后兼容**：**PASS** — `src-tauri/src/db.rs` 通过 6 条幂等 `ALTER TABLE` 为 `emails` / `drafts` / `scheduled_emails` 扩展 `in_reply_to` 与 `references_json`，补建 `idx_emails_in_reply_to` 索引；`models.rs` 全部新增字段均带 `#[serde(default)]`，`UserProfile.conversation_threading` 默认 `false`。
- **安全与边界防护**：**PASS** — `normalize_message_id` 严格拦截 `\r` / `\n` / 控制字符 / 空白 / `<` / `>` / 非 ASCII 与超长值，CRLF 注入单测通过；`handleForwardMail` 转发绝不携带 `inReplyTo` / `references`；`ComposeView` 重置新邮件时正确清空 `inReplyTo` / `references`。
- **会话串归并算法与阅读器（`f7737a8`）**：**PASS** — `src/utils/emailThreading.ts` 零依赖并查集实现协议链优先 + 缺头旧邮件 30 天保守兜底（排除通用主题、严格同账户、不跨越垃圾/废纸篓）；`ThreadConversationReader` 支持历史折叠、按需补拉 HTML、单封独立 AI 翻译、点击会话同步标已读及顶部一键展开/收起。
- **已发送收发件歧义修复 & 抄送与完整信头面板（`9a796d8`）**：**PASS** — `src/utils/mailHeaderDisplay.ts` 与 `src/components/EmailHeaderDetailsPanel.tsx` 清晰区分“我发出”与“对方发出”，彻底消除 `我 → A` 同时显示 `发送至 自己` 的语义矛盾，完整展示多收件人与抄送（极简模式提供抄送徽章与「详情」按钮，完整模式展示独立「抄送：」行与可折叠 `<dl>` 完整信头卡片，且切换邮件时自动收起详情面板）。

---

## 四、给 AI Studio 的《Bug 修复专用 Prompt》

可直接复制以下提示词给 AI Studio 精准修复：

```markdown
请根据 `docs/REVIEW_REPORT.md` 修复本轮验收发现的 1 项 P0 阻断 Bug（以及顺手完成 2 项 P2 细节优化），严禁改动无关模块或引入任何新依赖：

### 1. [P0 · 必改] 修复 `lettre` `References` 头部循环覆盖 Bug
- 文件：`src-tauri/src/mail_protocol.rs`（`build_outgoing_mime_message` 约 1622-1624 行）
- 根因：`lettre` v0.11 的 `MessageBuilder::references(id)` 会覆盖同名头，要求将多个带尖括号的 Message-ID 用单个空格拼接后一次性传入。
- 修改：将 `for ref_id in &clean_references { builder = builder.references(format!("<{}>", ref_id)); }` 替换为：
  ```rust
  if !clean_references.is_empty() {
      let joined_refs = clean_references
          .iter()
          .map(|r| format!("<{}>", r))
          .collect::<Vec<_>>()
          .join(" ");
      builder = builder.references(joined_refs);
  }
  ```
- 测试补充：在 `mail_protocol::compose_mime_tests` 中确认 `writes_rfc5322_message_id_in_reply_to_and_references_headers` 通过，并补充一条包含 5~6 个较长 ID 的 `References` 折行往返解析单元测试，断言 `extract_raw_header_message_ids(&raw_bytes, "references")` 完整按序还原全部 ID。

### 2. [P2 · 顺手优化] 修复回复/转发引用头与远端 Sent 去重精度
- `src/views/MainInboxView.tsx`（`handleForwardMail` 约 758 行、`handleReplyMail` 约 987 行）：生成原始邮件引用头时复用 `resolveHeaderForMail(mail)`，确保已发送邮件的引用头输出真实的 `fromName <fromEmail>` 与 `toDisplay`，不再出现 `发件人：我 → xxx <xxx>`。
- `src-tauri/src/db.rs`（`link_local_sent_if_matching` 约 1174-1217 行）：当 `msg_id` 非空时优先按 `deleted = 0 AND account_id = ?1 AND folder = 'sent' AND remote_uid IS NULL AND message_id = ?2` 精确匹配本地刚发记录，未命中时再回退到原有的 `subject` + 3 分钟时间窗匹配。

### 3. 完工自检要求
- 确保前端 `npx tsc --noEmit`、`npm run build` 0 错误通过；
- 确保 Rust `cargo check --manifest-path src-tauri/Cargo.toml` 无新增 warning，且 `cargo test --manifest-path src-tauri/Cargo.toml --lib` 全部测试（22/22）100% 通过。
```
