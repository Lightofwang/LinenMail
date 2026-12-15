# LinenMail 架构与代码验收报告

## 审查元数据

- **验收模式**：模式 B（架构师 + Bug 猎人双视角二次验收）
- **审查日期**：2026-12-15
- **审查对象**：`f7737a8` + `9a796d8` + `b786c4c`
  - `f7737a8` — `feat(mail): add support for email threading headers (in-reply-to & references)`
  - `9a796d8` — `feat(mail): add detailed email header display and metadata lines component`
  - `b786c4c` — `feat(mail): improve email threading and reference handling`（3 files changed, +141 / -85）
- **改动文件（本轮修复）**：`src-tauri/src/mail_protocol.rs`、`src-tauri/src/db.rs`、`src/views/MainInboxView.tsx`
- **验收结论**：`**[PASS]**`（二次验收全绿通过！上一轮指出的 P0 `lettre` `References` 头部循环覆盖 Bug 与 2 项 P2 细节优化已全部精准闭环；前后端 TypeScript 类型检查、Vite 构建、Rust 编译与全部 22 项库单元测试 100% 通过）

---

## 一、编译与单元测试验证

| 检查项 | 执行环境 / 命令 | 结果 | 实测数据 |
| --- | --- | --- | --- |
| 前端 TypeScript 类型检查 | Node `v22.21.1` / `npx tsc --noEmit` | **PASS** | 退出码 `0`，0 错误 |
| 前端生产构建 | Node `v22.21.1` / `npm run build` | **PASS** | 退出码 `0`，Vite built in `939ms`（`index-ejvX8jIE.js` `1,130.36 kB`，零新增依赖） |
| Rust 后端编译检查 | `cargo check --manifest-path src-tauri/Cargo.toml` | **PASS** | 退出码 `0`，耗时 `26.91s`，**零新增 warning**（仍为历史既有 3 条） |
| Rust 全量库单元测试 | `cargo test --manifest-path src-tauri/Cargo.toml --lib` | **PASS** | 退出码 `0`，耗时 `8.51s`（**22 passed, 0 failed**） |

---

## 二、上一轮问题闭环核查

1. **[P0 已闭环] `lettre` `References` 头部循环覆盖 Bug**（`src-tauri/src/mail_protocol.rs:1622-1629`）
   - 已改为非空时将 `clean_references` 逐项包上尖括号并以单个空格拼接，一次性调用 `builder.references(joined_refs)`；
   - 原失败单测 `writes_rfc5322_message_id_in_reply_to_and_references_headers` 已通过；
   - 新增 `roundtrips_multi_id_folded_references_header_in_order` 单测（6 条长 Message-ID 经 `lettre` 自动折行序列化后再由 `extract_raw_header_message_ids` 还原），完整通过顺序与数量校验。
2. **[P2 已闭环] 回复 / 转发引用头复用 `resolveHeaderForMail`**（`src/views/MainInboxView.tsx:808-860`、`src/views/MainInboxView.tsx:979-1028`）
   - `handleForwardMail` 与 `handleReplyMail` 均统一使用 `resolveHeaderForMail(mail)` 输出真实发件人、收件人与抄送信息，消除本地已发送邮件引用块出现 `发件人：我 → xxx <xxx>` 的残余歧义；
   - `handleForwardMail` 仍严格不携带 `inReplyTo` / `references`。
3. **[P2 已闭环] 远端 Sent 去重优先按 `message_id` 精确匹配**（`src-tauri/src/db.rs:1195-1226`）
   - `link_local_sent_if_matching` 现优先按 `deleted = 0 AND account_id = ?1 AND folder = 'sent' AND remote_uid IS NULL AND message_id = ?2` 精确命中本地刚发记录，未命中再回退到原有的 `subject` + 3 分钟时间窗匹配，彻底避免短时间多封同主题回复错绑或断网补同步重复入库。

---

## 三、架构红线终验

- **零新增重型依赖与安全边界**：**PASS** — `package.json` 与 `Cargo.toml` 零新增依赖；Rust 生产路径 **0 处 `.unwrap()` / `.expect()`**；CRLF 头注入拦截单测通过。
- **数据库向后兼容**：**PASS** — 6 条 `ALTER TABLE` 幂等迁移 + `idx_emails_in_reply_to` 索引，`UserProfile.conversation_threading` 默认 `false`，老库零破坏升级。
- **功能完整度**：**PASS** — RFC 5322 `Message-ID` / `In-Reply-To` / `References` 收发闭环、可选「会话串」阅读模式、已发送邮件收发件消歧与抄送/完整信头详情面板均已通过验证，可直接纳入下一版本打包发布。
