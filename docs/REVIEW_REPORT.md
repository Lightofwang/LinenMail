# LinenMail 架构与代码验收报告

## 审查元数据

- **验收模式**：模式 B（架构师 + Bug 猎人双视角验收）
- **审查日期**：2026-12-14
- **审查对象**：`7f7d752` + `1ba29d7`（16 files changed, +2,273 / -306）
  - `7f7d752` — `feat(desktop): add window management commands and helpers`
  - `1ba29d7` — `feat: support HTML bodies and inline images in drafts and scheduled emails`
- **改动文件**：`src-tauri/capabilities/desktop.json`、`src-tauri/src/commands.rs`、`src-tauri/src/db.rs`、`src-tauri/src/lib.rs`、`src-tauri/src/mail_protocol.rs`、`src-tauri/src/models.rs`、`src/App.tsx`、`src/components/DesktopTitleBar.tsx`、`src/index.css`、`src/services/mailService.ts`、`src/types/mail.ts`、`src/utils/aiClient.ts`、`src/utils/composeRichText.ts`、`src/utils/folderMatching.ts`、`src/views/ComposeView.tsx`、`src/views/DraftsView.tsx`
- **验收结论**：`**[PASS]**`（一次通过！前后端 TypeScript 类型检查、Vite 构建、Rust 编译与 18 项库单元测试全绿；PC 端无边框窗口偶发拖不动已从最大化拖离还原、失焦/被吞自愈重试与托盘唤醒顺序全链路根治；写信页零依赖升级为所见即所得极简编辑器，完整打通 `Ctrl+V` 截图自动压缩、标准 RFC 2387/2392 内联 `cid:` 发信、AI 润色护图、草稿续编、定时发送与已发送本地图文回显）

---

## 一、编译与单元测试验证

| 检查项 | 执行环境 / 命令 | 结果 | 实测数据 |
| --- | --- | --- | --- |
| 前端 TypeScript 类型检查 | Node `v22.21.1` / `npx tsc --noEmit` | **PASS** | 退出码 `0`，0 错误 |
| 前端生产构建 | Node `v22.21.1` / `npm run build` | **PASS** | 退出码 `0`，Vite built in `707ms`（`index-Bps4pn6e.js` `1,095.78 kB`） |
| Rust 后端编译检查 | `cargo check --manifest-path src-tauri/Cargo.toml` | **PASS** | 退出码 `0`，耗时 `29.33s`，**零新增 warning**（仍为历史既有 3 条） |
| Rust 全量库单元测试 | `cargo test --manifest-path src-tauri/Cargo.toml --lib` | **PASS** | 退出码 `0`，耗时 `6.18s`（**18 passed, 0 failed**，含新增 2 项 MIME 构造与安全校验单测） |

---

## 二、架构红线与运行时 Bug 猎杀核查

### 1. 架构红线（Architect 视角）
- **红线 1（零新增重型依赖与凭证安全）**：**PASS** — `package.json` 与 `Cargo.toml` 均零新增依赖；未触碰任何凭证加解密路径。
- **红线 2（数据库向后兼容与跨平台编译隔离）**：**PASS**
  - `src-tauri/src/db.rs` 通过 4 条幂等 `ALTER TABLE` 扩展 `drafts` 与 `scheduled_emails` 的 `body_html` 与 `inline_images_json` 列，老库升级零破坏；
  - `commands.rs` 中 `start_window_drag` 与 `restore_and_focus_main_window` 严格使用 `#[cfg(desktop)]` / `#[cfg(not(desktop))]` 隔离，保障 Android 交叉编译零报错；
  - 后台定时发送调度器（`src-tauri/src/lib.rs`）已正确透传 `body_html` 与 `inline_images`。

### 2. 核心功能与 Bug 猎杀核查（QA 排雷视角）
- **模块 A — PC 无边框窗口拖动自愈（`7f7d752`）**：**PASS**
  - `commands.rs:start_window_drag` 解除最小化、补获焦，并在最大化拖离时按 `cursor_x_ratio`（`0.15..=0.85`）与多显示器 `monitor_top` 安全定位到光标正下方再拉起 `start_dragging()`；
  - `lib.rs` 与 `commands.rs` 全部 4 处主窗口唤醒已统一为 `restore_and_focus_main_window`（严格 `unminimize → show → set_focus`）；
  - `DesktopTitleBar.tsx` 去掉过严的 `e.buttons === 1` / `e.detail === 1` 限制，补齐 `e.preventDefault()`、清除选区、`onContextMenu` 拦截、最大化 `6px` 拖离还原、非最大化 `4px` 被吞自动重试、`onFocusChanged` 刷新最大化态及组件卸载时完整 listener 清理；未混用 `data-tauri-drag-region`，无双重触发冲突。
- **模块 B — 写信 `Ctrl+V` 内联截图 & 极简排版 & MIME 协议（`1ba29d7`）**：**PASS**
  - **MIME 协议与安全防线**：`mail_protocol.rs:build_outgoing_mime_message` 完整实现纯文本 / `alternative` / `related(alternative + inline)` / `mixed(related + attachment)` 四分支，`prepare_validated_inline_images` 严格拦截非白名单 MIME（如 SVG）、CID 头注入字符与 2 MB / 6 MB 超限，自动剔除已被删掉的孤儿图片，生产路径 **0 处 `.unwrap()` / `.expect()`**，且通过单测断言原始 `formatted()` MIME 字节流全部关键头；
  - **已发送本地回显**：`send_email_blocking` 将内联 `cid:` 解析为安全 `data:` URL 写入 `emails.body_html`，发出即所见；
  - **零依赖富文本与压缩**：`src/utils/composeRichText.ts` 实现离屏 `<canvas>` 1600px 限幅与 PNG→白底 JPEG 渐进压缩（GIF 保帧）、DOMParser 白名单 XSS 清洗、链接协议校验、素笺内联 `style` 转换及 `[[IMG:cid]]` AI 美化护图协议（连同 `aiClient.ts` 系统提示词同步加固，且遗漏锚点自动兜底追加）；
  - **草稿续编与 Web 配额兜底**：`DraftsView.tsx` 支持 `EmailBodyRenderer` 内联图文预览与带图续编；`App.tsx` Web 预览 `localStorage` 溢出时优雅降级仅剥离大 `inlineImages` base64 保证工作区正常保存。

---

## 三、轻微优化备注（非阻断）

- 无阻断项，本次 2 项大改动均可直接纳入下一版本打包发布。
