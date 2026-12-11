# LinenMail 架构与代码验收报告

## 审查元数据

- **验收模式**：模式 B（架构师 + Bug 猎人双视角验收）
- **审查日期**：2026-12-11
- **审查对象**：`d9203be` — `refactor(notifications): update notification styles and color mapping for labels`（3 files changed, +699 / -469）
- **改动文件**：`src-tauri/src/commands.rs`、`src/utils/filterNotificationStyles.ts`、`src/views/SystemSettingsView.tsx`
- **验收结论**：`**[PASS]**`（一次通过！前后端编译与 Rust 全量单元测试全绿，桌面默认弹窗固定为低调不可改的「极简微笺」，过滤规则专属样式与个人标签色自动联动 3 级分层精准对齐，Android 端已彻底隐藏 Windows 桌面弹窗配置且编辑旧规则不破坏桌面端样式）

---

## 一、编译与单元测试验证

| 检查项 | 执行环境 / 命令 | 结果 | 实测数据 |
| --- | --- | --- | --- |
| 前端 TypeScript 类型检查 | Node `v22.21.1` / `npm run lint` | **PASS** | 退出码 `0`，耗时 `5.59s`，0 错误 |
| 前端生产构建 | Node `v22.21.1` / `npm run build` | **PASS** | 退出码 `0`，耗时 `5.40s`（Vite built in `708ms`；`index-xSAKDs9-.js` `1,017.56 kB`） |
| Rust 后端编译检查 | `cargo check --manifest-path src-tauri/Cargo.toml` | **PASS** | 退出码 `0`，耗时 `22.91s`（零新增 warning） |
| Rust 全量库单元测试 | `cargo test --manifest-path src-tauri/Cargo.toml --lib` | **PASS** | 退出码 `0`，耗时 `24.14s`（**9 passed, 0 failed**） |

---

## 二、架构红线与运行时 Bug 猎杀核查

### 1. 架构红线（Architect 视角）
- **红线 1（凭证零泄露）**：**PASS** — 未触碰任何密钥或 `aiClient.ts`。
- **红线 2（数据库向后兼容与便携模式）**：**PASS** — SQLite `system_settings` 表与 `models.rs` 中既有的 `default_notify_color` / `default_notify_style` 字段完整保留不删列，老库直接升级零风险；后端派发默认弹窗时强制采用固定低调常量 `terracotta` + `minimal`。

### 2. 运行时 Bug 猎杀清单（QA 排雷视角）
- **清单 1（前后端 3 级分层契约严格对齐）**：**PASS**
  - Rust `src-tauri/src/commands.rs:1501-1600` 与前端 `src/utils/filterNotificationStyles.ts:9-11, 231-307` 常量与映射表逐字一致：
    1. 过滤规则显式自定义样式（优先级最高，支持 `urgent` / `wax-seal` 等防挤出）；
    2. 带个人标签邮件自动映射标签 `dot_class` 色（`jade` / `amber` / `cobalt` / `obsidian` / `crimson` / `terracotta`）+ `letterpress`（素笺信封），且优先级高于普通来信；
    3. 普通未分类默认新邮件固定为低调的 `terracotta` + `minimal`（极简微笺），且设置页不再允许全局篡改。
- **清单 2（Rust 零 Panic 红线与跨平台条件编译）**：**PASS** — `commands.rs` 新增代码零 `.unwrap()` / `.expect()`，`deliver_incoming_mail_notifications` 标注了 `#[allow(unused_variables)] labels: &[LabelItem]` 保证 Android 目标编译无警告。
- **清单 3（Android 端彻底隔离 & 跨端编辑无损守卫）**：**PASS**
  - `SystemSettingsView.tsx` 引入 `isMobileNative = mailService.isMobileNative()`：
    - 手机端彻底隐藏所有 Windows 桌面右下角弹窗文案、默认样式说明、规则配色/卡片选择与测试弹窗按钮，改为简洁的「新邮件系统通知」开关与规则「开启通知 / 静默免打扰」两态切换；
    - 手机端编辑已有过滤规则时通过 `editingOriginalNotifyColor` / `editingOriginalNotifyStyle` 原封保留原桌面端专属弹窗样式，不误清空配置。
- **清单 4（桌面设置页清爽化）**：**PASS** — 已彻底移除占满一屏的 6 配色 / 4 造型 / 预览图大面板，替换为单行低调说明 + 轻量「测试默认样式」按钮 + 「前往过滤规则定制 →」跳转。

---

## 三、轻微优化备注（非阻断）

- **`[架构建议]`**：`SystemSettingsView.tsx:1879` 处的「关闭窗口时最小化到系统托盘」开关为桌面专属行为，后续顺手维护设置页时也可以加上 `!isMobileNative && (...)` 在 Android 端一并隐藏，使移动端设置项更加纯粹。
