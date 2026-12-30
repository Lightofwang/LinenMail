# LinenMail 架构与质量验收报告 (Review Report)

- **验收批次**：桌面端侧边栏 60fps GPU 合成平滑展开/收起过渡动画
- **验收提交**：`fd2f21d`（`feat(sidebar): add smooth animations for folder sidebar collapse/expand`）
- **验收时间**：2026-12-30
- **最终结论**：**[PASS]**（严格限定 4 个前端文件精准落地，前后端编译门禁全绿，零动画期 Reflow、零右边缘露白、零图标跳动，支持中途反向物理打断与自定义文件夹 CSS Grid 折叠过渡，零架构红线违规）

---

## 一、编译与自动化校验门禁

| 校验项 | 执行命令 | 结果 | 详情 |
| :--- | :--- | :--- | :--- |
| **前端类型与生产构建** | `fnm exec --using=22 cmd /c "npx tsc --noEmit && npm run build"` | **PASS** | Node `v22.21.1`，0 TS Error，Vite `613ms` 打包成功 |
| **Tauri 桌面后端编译检查** | `cargo check --manifest-path src-tauri/Cargo.toml` | **PASS** | 0 Error（`3.28s`，本轮零 Rust / SQLite / IPC 改动） |
| **架构范围与零越界检查** | `git show --stat fd2f21d` | **PASS** | 严格仅改 `MailFolderStrip.tsx`、`index.css`、`MainInboxView.tsx`、`DraftsView.tsx` 4 个文件 |

---

## 二、架构师与 QA 排雷审查结论

1. **双阶段 GPU 合成引擎与零闪跳交接（`src/components/MailFolderStrip.tsx`）**：
   - 收起态（`collapsing`）立即提交 `layoutCollapsed = true`（右侧仅 1 次 Layout），`contentPanRef` 以 `translate3d(+Δ → 0)` 与侧栏覆盖层 `clipPath: inset(0 → Δ round 12px)` 同步 GPU 滑动；
   - 展开态（`expanding`）先保持 `layoutCollapsed = true`（0 次动画期重排、0px 右边缘露白），`contentPanRef` 以 `translate3d(0 → +Δ)` (`fill: 'forwards'`) 右移让位、侧栏覆盖层 `clipPath` 同步揭开，动画结束 `onfinish` 后由 `useLayoutEffect` 在下帧 Paint 前同步 `cancel()` 动画与移除 `willChange`，实现像素级零跳变无缝交接；
   - 中途反向打断逻辑完备：取消旧动画前实时通过 `DOMMatrixReadOnly(getComputedStyle(el).transform).m41` 读取当前视觉位移，按剩余距离比例动态缩放 `duration`（最低 `90ms`），并用递增 `animRunIdRef` 隔离过期回调；
   - 动画期间 `<aside>` 正确切为 `relative z-20 overflow-visible [contain:style]`，避免 `[contain:layout_style]` 裁切覆盖面板；静止态恢复 `[contain:layout_style]`，且原有 `createPortal(..., document.body)` 右键菜单与重命名/删除弹窗零回归，切换时同步清空 `ctxMenu`。
2. **视觉锚点、无障碍与双视图一致体验（`MainInboxView.tsx`、`DraftsView.tsx`、`index.css`）**：
   - 桌面侧栏统一 `px-1.5` + 行内 `pl-2.5` + `w-5` 图标盒，展开态、收起态与动画覆盖层图标中心全部严格锁死在 `26px`（0px 左右跳动）；收起时 `left_panel_open` 反向淡入接力（`.linen-sidebar-fade-inv`），并利用 `savedScrollTopRef` 保持列表滚动位置；
   - `MainInboxView` 与 `DraftsView` 均已接入 `contentPanRef` 包装右侧两列，移动端 `< md` 零视觉回归；
   - 自定义文件夹列表升级为 `.linen-collapse-grid`（`grid-template-rows: 1fr ↔ 0fr` + `tabIndex={-1}` + 箭头 `-rotate-90` 过渡），且全面遵守 `prefers-reduced-motion: reduce`。
3. **内存与事件清理红线**：
   - `window.resize` 监听、`fallbackTimerRef` 定时器、全部 WAAPI `Animation` 实例与 `contentPanRef.current.style.willChange` 均在取消、结束与组件卸载路径彻底清理，无内存泄漏风险。

---

## 三、`[架构建议]`（非阻塞）

1. 当用户拥有 `>= 6` 个自定义文件夹并显示「筛选文件夹...」搜索框时，动画态覆盖面板内包含搜索框（淡出至透明）而收起静止态卸载该搜索框，落位瞬间下方图标列会平滑上移约 `42px`；当前体验已相当利落，若未来追求极致细节，可在动画期对搜索框容器叠加轻微高度收拢或保持顶部固定间距。
