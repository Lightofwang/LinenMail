# LinenMail 架构与代码验收报告

## 审查元数据

- **验收模式**：模式 B（架构师 + Bug 猎人双视角验收）
- **审查日期**：2026-12-10
- **审查对象**：`d2e4481` — `feat(settings): add rich markdown renderer for release notes`（2 files changed, +656 / -2）
- **改动文件**：`src/components/ReleaseNotesMarkdown.tsx`（新增）、`src/views/SystemSettingsView.tsx`
- **验收结论**：`**[PASS]**`（一次通过！零依赖纯 React 安全 Markdown 渲染器代码质量极高，零 `dangerouslySetInnerHTML`、零 ReDoS、零死循环、严格外链白名单与移动端 `linen-touch-compact` 全部精准落地）

---

## 一、编译与静态检查验证

| 检查项 | 执行环境 / 命令 | 结果 | 实测数据 |
| --- | --- | --- | --- |
| 前端 TypeScript 类型检查 | Node `v22.21.1` / `npm run lint` | **PASS** | 退出码 `0`，耗时 `1.08s`，0 错误 |
| 前端生产构建 | Node `v22.21.1` / `npm run build` | **PASS** | 退出码 `0`，耗时 `1.35s`（Vite built in `395ms`；`index-DkzWS0rR.js` `1,011.27 kB`） |
| Rust 后端编译检查 | `cargo check --manifest-path src-tauri/Cargo.toml` | **PASS** | 退出码 `0`，耗时 `1.71s`（零 Rust 改动） |
| 依赖体积守卫 | 核查 `package.json` | **PASS** | 零新增第三方依赖 |

---

## 二、架构红线与运行时 Bug 猎杀核查

### 1. 架构红线（Architect 视角）
- **红线 1（凭证与 WebView XSS 零泄露）**：**PASS**
  - `src/components/ReleaseNotesMarkdown.tsx` 全文件零 `dangerouslySetInnerHTML`，100% 输出纯 React JSX 节点；
  - `parseSafeHttpUrl` 使用 `new URL()` 严格校验仅放行 `http:` / `https:` 且非空主机名，彻底阻断 `javascript:`、`data:`、`vbscript:`、`file:` 协议；
  - `SystemSettingsView.tsx:923-938` 统一经由 `mailService.openReleasePage(url)` 交由 Rust 后端白名单校验后在系统默认浏览器打开，绝不导致 WebView 整页跳走。
- **红线 2（数据库与便携模式）**：**PASS** — 零 SQLite Schema、IPC 或文件路径变更。

### 2. 运行时 Bug 猎杀清单（QA 排雷视角）
- **清单 1（解析器防死循环与防 ReDoS 审计）**：**PASS**
  - `preprocessMarkdown` 使用线性 `indexOf` 剥离 HTML 注释（未闭合注释安全截断）；
  - `renderInlineNodes` 设有 `MAX_INLINE_DEPTH = 4` 深度上限，全部 8 条分支均严格单调推进索引 `i`；并在 `[label](url)` 内部传入 `onOpenLink = undefined`，彻底避免 `<button>` 嵌套 `<button>` 非法 DOM；
  - `parseBlocks` 完整覆盖 `#`–`####`、无序/有序列表（含缩进子项）、围栏代码块、引用块、分割线与段落，末端带防御性推进守卫。
- **清单 2（异步状态与组件卸载安全）**：**PASS** — `handleOpenReleaseNoteLink` 在 `.then()` / `.catch()` 中均检查 `isMountedRef.current`，无卸载后 `setState` 风险，且异常优雅展示不产生未捕获 Promise 拒绝。
- **清单 3（移动端触控与窄屏防撑爆）**：**PASS** — `renderLinkElement` 按钮显式标注 `linen-touch-compact`（避免 `< 768px` 行内链接膨胀至 `44px`）与 `break-all`，代码块启用 `overflow-x-auto`，容器高度调优为 `max-h-64` 并带暖纸张柔和圆角边框。
- **清单 4（极端文本容错）**：**PASS** — `scanBareUrl` 正确剥离中文/英文末尾标点与多余不平衡闭合括号，同时保留合法成对括号 URL；未闭合 `` ` `` / `**` / ```` ``` ```` 均安全降级为普通文本。
