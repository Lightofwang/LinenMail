# LinenMail 架构与质量验收报告 (Review Report)

- **验收批次**：PC 桌面端禁用浏览器默认右键菜单与原生上下文菜单治理
- **验收提交**：`101c845`（`feat(desktop): add context menu guard component`）
- **验收时间**：2026-12-30
- **最终结论**：**[PASS]**（严格限定 2 个前端文件精准落地，前后端编译门禁全绿，5 类右键上下文分流与生产桌面高危快捷键防护完备，零业务菜单冲突、零移动端回归、零内存泄漏）

---

## 一、编译与自动化校验门禁

| 校验项 | 执行命令 | 结果 | 详情 |
| :--- | :--- | :--- | :--- |
| **前端类型与生产构建** | `fnm exec --using=22 cmd /c "npx tsc --noEmit && npm run build"` | **PASS** | Node `v22.21.1`，0 TS Error，Vite `635ms` 打包成功 |
| **Tauri 桌面后端编译检查** | `cargo check --manifest-path src-tauri/Cargo.toml` | **PASS** | 0 Error（`3.91s`，零 Rust / SQLite / IPC 改动） |
| **架构范围与零越界检查** | `git show --stat 101c845` | **PASS** | 严格仅新建 `DesktopContextMenuGuard.tsx` 与修改 `src/main.tsx` |

---

## 二、架构师与 QA 排雷审查结论

1. **五类桌面右键上下文精细分流（`src/components/DesktopContextMenuGuard.tsx`）**：
   - **业务菜单零冲突**：冒泡阶段 `contextmenu` 首行判断 `if (e.defaultPrevented) { setMenu(null); return; }`，既 100% 放行侧栏文件夹（`MailFolderStrip`）与邮件列表行（`MainInboxView`）专属右键菜单，又会在打开业务菜单时自动收起可能残留的文本上下文菜单；
   - **可编辑区域原生编辑菜单**：覆盖 `<input>`（排除非文本类型）、`<textarea>` 与 `contentEditable` 写信编辑器，提供素笺风格「剪切 / 复制 / 粘贴 / 全选」；主动禁止 `type="password"` 密码框右键剪切/复制（允许粘贴授权码），符合安全最佳实践；
   - **焦点与 React 19 受控保真**：所有菜单按钮绑定 `onMouseDown={(ev) => ev.preventDefault()}` 防失焦；`<input>`/`<textarea>` 通过原生 prototype value setter + `setSelectionRange` + `dispatchEvent(new Event('input', { bubbles: true }))` 保证受控状态同步；`contentEditable` 克隆保存 `Range` 并在操作前还原选区，剪贴板操作具备 `navigator.clipboard` → `execCommand` → 2 秒轻提示「请按 Ctrl+V 粘贴」多层降级；
   - **阅读区划词与链接菜单**：仅在有划选文字或命中经 `isSafeExternalUrl` 校验的 `http:`/`https:`/`mailto:` 链接时展示「复制 / 复制链接地址 / 在浏览器中打开」，空白处、按钮、设置项及 `ToastOverlayApp`（`silentOnly={isToastWindow}`）彻底静默禁用 Edge 浏览器默认菜单。
2. **高危浏览器快捷键防护与跨端边界**：
   - 冒泡阶段 `keydown` 尊重 `e.defaultPrevented`，仅在生产桌面环境（`!import.meta.env.DEV`）拦截 `F5`、`F7`、`Ctrl/Cmd+R`（含 `Shift`）、`Ctrl/Cmd+P`、`Ctrl/Cmd+S`、`Ctrl/Cmd+U`、`Alt+ArrowLeft/ArrowRight`，开发模式完整保留调试快捷键；
   - 通过 `isMobileUserAgent()` + `window.matchMedia('(pointer: coarse)')` 对移动端/触控端放行，零手势干扰。
3. **Portal 防裁切与内存清理红线**：
   - 菜单与提示条统一通过 `createPortal(..., document.body)` 渲染于 `z-[70]`/`z-[75]`，经 `useLayoutEffect` 实测 `getBoundingClientRect()` 做视口 `8px` 边界防溢出裁剪；
   - 全部全局事件监听（`contextmenu`、`keydown`、`mousedown`、`scroll`、`resize`、`blur`）与 `toastTimerRef` 定时器均在 `useEffect` 清理函数中对称释放，无泄漏隐患。

---

## 三、`[架构建议]`（非阻塞）

1. 当前 `mailto:` 链接右键已支持「复制链接地址」（复制内容为 `mailto:user@example.com`），后续若需进一步细化体验，可为 `mailto:` 额外提供「复制邮箱地址」（剥离 `mailto:` 前缀）或直接跳转写信页预填收件人。
