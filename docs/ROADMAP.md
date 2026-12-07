# LinenMail 功能基线与演进路线图 (ROADMAP)

## 已完成核心基线 (v1.x)
- [x] **协议与收发**：IMAP (`BODY.PEEK[]`) 增量拉取、SMTP 加密发送、未读/星标/删除状态反向同步 (`mail_protocol.rs`)
- [x] **本地存储与加密**：SQLite (`rusqlite`) 持久化、AES-256-GCM 凭证本地加密 (`db.rs`, `crypto.rs`)
- [x] **附件与便携模式**：原生文件选择与另存为、按需重下载、缓存清理、`portable.flag` 便携目录支持
- [x] **整理与自动化**：智能文件夹、自定义标签、`AND/OR` 过滤规则与历史追溯、黑名单拦截
- [x] **AI 助手与桌面体验**：多模型接口润色/翻译/摘要、系统托盘常驻、定时发信调度、夜间免打扰通知

## 待补齐架构加固与演进池 (Backlog)
- [ ] **P0 - 安全边界加固**：确认 `aiClient.ts` 的 API 请求走 Rust 后端转发，确保解密后的 API Key 彻底不出 Rust 内存
- [ ] **P0 - IMAP 多文件夹与状态机完善**：支持 Sent / Trash / Spam 双向同步，增加 `UIDVALIDITY` 变更检测与服务端彻底删除（Expunge）本地清理
- [ ] **P1 - 富文本 HTML 邮件安全渲染**：保留原始 HTML 字段，前端引入 `iframe sandbox` + 远程追踪像素默认拦截开关
- [ ] **P1 - SQLite 并发与搜索优化**：确认开启 `WAL` 模式，引入 FTS5 全文检索索引提升万级邮件搜索速度
- [ ] **P2 - 现代邮箱 OAuth2 认证**：支持 Gmail / Outlook XOAUTH2 授权流与自动续期