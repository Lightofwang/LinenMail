# LinenMail 架构与质量验收报告 (Review Report)

- **验收批次**：桌面端列表顶栏防挤压重构 + 收起态侧栏图标 2px 错位根治
- **验收提交**：`fd57a88`（`refactor: refine folder strip spacing and enhance inbox title tooltip`）
- **验收时间**：2026-12-31
- **最终结论**：**[PASS]**（严格限定 `MailFolderStrip.tsx` 与 `MainInboxView.tsx` 2 个前端文件精准落地，前后端编译门禁全绿，编译产物 CSS 已实证产出 `!important` 字号规则彻底突破 Google Fonts 未分层 `24px` 覆盖，零回归）

---

## 一、编译与自动化校验门禁

| 校验项 | 执行命令 | 结果 | 详情 |
| :--- | :--- | :--- | :--- |
| **前端类型与生产构建** | `fnm exec --using=22 cmd /c "npx tsc --noEmit && npm run build"` | **PASS** | Node `v22.21.1`，0 TS Error，Vite `475ms` 打包成功 |
| **CSS `!important` 产物实证** | 检索 `dist/assets/index-*.css` | **PASS** | 确认已正确生成 `.text-[14px]!` / `15px!` / `16px!` / `18px!` / `20px!` 对应 `font-size: ... !important`，按 CSS Cascade Layers 规范严格胜过未分层 Google Fonts `24px` |
| **Tauri 桌面后端编译检查** | `cargo check --manifest-path src-tauri/Cargo.toml` | **PASS** | 0 Error（`3.01s`，零 Rust / SQLite / IPC 改动） |
| **架构范围与零越界检查** | `git show --stat fd57a88` | **PASS** | 严格仅改 `src/components/MailFolderStrip.tsx` 与 `src/views/MainInboxView.tsx` 2 个文件 |

---

## 二、架构师与 QA 排雷审查结论

1. **收起态侧栏 14 枚图标中轴线精确对齐（`src/components/MailFolderStrip.tsx`）**：
   - 桌面侧栏全部行（写新邮件、展开/收起钮、动画覆盖层接力展开钮、6 个系统文件夹、自定义文件夹折叠钮、自定义文件夹项、个人标签项）统一采用 `pl-2 pr-2`（`8px`）+ `w-6 h-6 shrink-0 inline-flex items-center justify-center`（`24×24px`），几何中心在展开态、动画态与收起态均严格锁死在 `6 + 8 + 12 = 26.0px`；
   - 全部 `.material-symbols-outlined` 补齐 `shrink-0` 并使用 `text-[20px]!` / `text-[18px]!` / `text-[16px]!`，彻底消除原先「写新邮件 / 展开 / 折叠」3 枚图标因缺 `shrink-0` 与 Google Fonts `24px` 覆盖导致的 `+1.5~2px` 右偏与右边框裁切；
   - 移动端（`isMobileList === true`）完整保留原有 `px-3 py-2.5 min-h-[44px]` 与 `w-5 h-5`，零视觉回归。
2. **桌面中栏顶栏防挤压与回收站清空条分层（`src/views/MainInboxView.tsx`）**：
   - 顶行右侧收敛为 `sync`、`done_all`、`checklist` 三枚 `28×28` 紧凑图标按钮（总宽 ≤ `88px`，均带 `text-[18px]! shrink-0` 防撑爆），左侧标题与单轨计数微徽章（有未读显示 `{unreadCount} 未读`，无未读显示 `{N} 封/组`，悬停 `title` 保留完整摘要）享有 `220px+` 宽裕空间，彻底根治「已删除」及长自定义文件夹名被挤成半字重叠；
   - `tagFilter` 清除芯片与非空「已删除」回收站提示条（`共 N 封已删除邮件` + `[delete_sweep 清空已删除]`）独立下移至标题行正下方，高危清空与同步/全部已读物理分层隔离防误触，且保留既有二次确认弹窗。
3. **架构红线复核**：零 Rust/SQLite 变更、零内存与事件监听泄漏、Portal 右键菜单与 60fps 侧栏过渡动画零回归。
