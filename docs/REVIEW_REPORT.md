# LinenMail 架构与质量验收报告 (Review Report)

- **验收批次**：桌面文件夹侧栏零卡顿瞬切与收起态全列严格中轴对齐（Sidebar Collapse Performance & Compact Rail Alignment）
- **验收提交**：`70fc2f7`（`fix(ui): improve compact rail folder list layout and scrollbars`）
- **验收时间**：2026-12-29
- **最终结论**：**[PASS]**（严格仅改动 `src/index.css` 与 `src/components/MailFolderStrip.tsx`，宽度重排卡顿与收起态错位均彻底根治，编译门禁全绿通过）

---

## 一、编译与类型校验门禁

| 校验项 | 执行命令 | 结果 | 详情 |
| :--- | :--- | :--- | :--- |
| **TypeScript 类型检查 & 生产构建** | `fnm exec --using=22 cmd /c "npx tsc --noEmit && npm run build"` | **PASS** | 0 错误，Vite 446ms 成功打包（102 modules） |
| **Rust 后端编译检查** | `cargo check --manifest-path src-tauri/Cargo.toml` | **PASS** | 零报错，本次无 Rust / SQLite / 鸿蒙改动 |

---

## 二、架构师与 QA 双视角审查结论

1. **彻底消除收起/展开掉帧卡顿（`src/components/MailFolderStrip.tsx`）**：
   - 移除三栏左侧 `<aside>` 上的 `transition-[width] duration-200`，杜绝 200ms 内逐帧触发全页邮件列表与富文本阅读区的连续 Layout/Reflow；补充 `[contain:layout_style]` 将侧栏渲染边界隔离。
   - 文件夹列表项上的 `transition-all` 全部精准收敛为 `transition-colors`，消除切换瞬间几何尺寸过渡抖动。
2. **收起态全列 0px 垂直中轴对齐（`src/index.css` + `src/components/MailFolderStrip.tsx`）**：
   - `src/index.css` 新增 `.linen-scroll-hidden`，收起态 `<nav>` 使用 `linen-scroll-hidden` 并移除 `pr-0.5`，彻底消除 6px 垂直滚动条 + 2px 内边距造成的右侧 8px 挤压偏移，同时保留滚轮流畅滚动。
   - 收起态 `<aside>` 使用 `w-[52px] pr-0 items-center`，从上到下全列按钮统一 `w-10`（写新邮件 `w-10 h-10`、展开侧栏 `w-10 h-9`、核心/自定义文件夹与个人标签 `w-10 h-9 px-0`）与居中 `w-6 h-px` 分割线，全列中心线完全重合。
3. **无回归核验**：
   - 展开态保留 `.linen-scroll` 细滚动条与原有 `w-full` 行布局；移动端抽屉（`layout="mobile-inline"`）完全未受影响。
