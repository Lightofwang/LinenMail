# LinenMail 架构与质量验收报告 (Review Report)

- **验收批次**：轻量 Markdown 发信签名 + 多账户独立签名
- **验收提交**：`fa1318c`（`feat(accounts): add per-account custom email signatures support`）
- **验收时间**：2026-12-31
- **最终结论**：**[PASS]**（严格限定 8 个文件精准落地，前后端/Rust/OHOS 4 大编译与单测门禁全绿，8 项 MD 安全与降级实测断言全通过，零 SQLite 改表、零第三方依赖、零 `dangerouslySetInnerHTML`、Rust 生产代码零 `.unwrap()` / `.expect()`）

---

## 一、编译与自动化校验门禁

| 校验项 | 执行命令 | 结果 | 详情 |
| :--- | :--- | :--- | :--- |
| **前端类型与生产构建** | `fnm exec --using=22 cmd /c "npx tsc --noEmit && npm run build"` | **PASS** | Node `v22.21.1`，0 TS Error，Vite `456ms` 打包成功 |
| **Rust 核心单测** | `cargo test --manifest-path crates/linenmail-core/Cargo.toml` | **PASS** | `32 passed; 0 failed`（含新增 `user_profile_account_signatures_compat_backup_and_delete_cleanup` 覆盖旧 JSON 反序列化兼容、加密备份往返、删号孤立清理） |
| **Tauri 桌面后端编译与单测** | `cargo check` + `cargo test --manifest-path src-tauri/Cargo.toml --lib` | **PASS** | 0 Error，`9 passed; 0 failed` |
| **OHOS N-API 绑定编译检查** | `cargo check --manifest-path crates/linenmail-ohos/Cargo.toml` | **PASS** | 0 Error（`4.12s` 通过） |
| **MD 引擎安全与降级实测** | `npx tsx` 实测 `signatureMarkdown.ts` 8 项断言 | **PASS** | `javascript:` 拒绝、`<script>` 转义、`2 * 3 * 4`/`foo_bar_baz` 防误伤、`mailto:` 折叠、大小写无关邮箱匹配全部通过 |

---

## 二、架构红线与 QA 排雷审查结论

1. **零改表数据模型与跨端备份兼容（`crates/linenmail-core/src/models.rs`、`db.rs`、`src/types/mail.ts`）**：
   - `UserProfile` 新增 `#[serde(default)] pub account_signatures: HashMap<String, String>` 与前端 `accountSignatures?: Record<string, string>` 契约严格一致；
   - `import_config_backup_payload` 在 `merge` 模式下主动合并保留本地已有 `account_signatures`，`replace` 模式全量覆盖；`delete_account` 删除账户后在确认无同邮箱其他账户时自动清理对应归一化邮箱与 `account_id` 键，全程无 `.unwrap()` / `.expect()`。
2. **零依赖安全轻量 Markdown 引擎与双轨发信（`src/utils/signatureMarkdown.ts`、`src/utils/composeRichText.ts`）**：
   - 词法分词器仅支持 `**加粗**`、`*斜体*`、`[文字](url)`、`---` 四项高频语法；链接经 `isSafeExternalUrl` 校验且拦截控制字符与超长 URL，非法协议安全降级为转义纯文本；
   - 预览走 `renderSignatureToReactNodes` 直接生成 React 节点，**零 `dangerouslySetInnerHTML`**；
   - `serializeEditorHtmlForSend` 在纯文本正文叠加 MD 签名时正确开启双轨输出：`plainText` 剥离星号并展开链接，`bodyHtml` 保留完整正文段落并附带暖纸虚线内联样式签名容器；无任何富文本/MD 时仍保持轻量纯文本发信（`bodyHtml: null`）。
3. **双端配置与写信联动体验（`AccountSettingsView.tsx`、`MobileAccountCenter.tsx`、`ComposeView.tsx`）**：
   - 桌面设置页与移动端账户中心均支持「全局默认 + 各绑定账户」作用域切换、4 枚快捷语法插槽按钮、「复制默认签名作为模板 / 恢复跟随默认」以及实时暖纸落款预览；
   - 写信页切换发件账户时，在 `!signatureDirty` 下自动联动目标账户专属/默认签名；一旦用户手工微调本次签名或显式开关则尊重手工改动不覆盖；预览区点击链接不误触进入编辑态。

---

## 三、`[架构建议]`（非阻塞）

1. 若未来鸿蒙原生端也需要同步支持多账户专属签名与轻量 Markdown 预览，只需在 `harmony/` 前端对接已存在于 `UserProfile` JSON 中的 `accountSignatures` 字段并重编 `liblinenmail_ohos.so` 即可，底层 Rust 核心与 SQLite 均已一步到位。
2. 在 `composeRichText.ts:582` 的 `if (!sanitizedHtml && bodyPlainText)` 兜底分支中，当前常规 `contentEditable` 输入均自带 `<br>`/`<div>`；若未来新增纯文本直传 `editorHtml` 场景（无任何标签但含 `\n`），可顺带把纯文本节点里的 `\n` 转为 `<br />` 进一步增强防御。
