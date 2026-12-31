# LinenMail 架构与质量验收报告 (Review Report)

- **验收批次**：根治 Windows 无边框窗口拖动永久死锁（绕开 `tao 0.37.3` `state.dragging` 卡死与 `DesktopTitleBar` 误触发治理）
- **验收提交**：`4e43b25`（`fix(desktop): improve native window dragging on Windows`）
- **验收时间**：2026-12-31
- **最终结论**：**[PASS]**（严格限定 2 个文件精准落地，零新增 Cargo 依赖、零 SQLite 改表、零 `.unwrap()` / `.expect()`，前后端编译与 `src-tauri` 全部 10 项单测一次通过，彻底根除 `tao 0.37.3` Windows 窗口拖动永久死锁）

---

## 一、编译与自动化校验门禁

| 校验项 | 执行命令 | 结果 | 详情 |
| :--- | :--- | :--- | :--- |
| **前端类型与生产构建** | `fnm exec --using=22 cmd /c "npx tsc --noEmit && npm run build"` | **PASS** | Node `v22.21.1`，0 TS Error，Vite `535ms` 打包成功 |
| **Tauri 桌面后端编译与单测** | `cargo check` + `cargo test --manifest-path src-tauri/Cargo.toml --lib` | **PASS** | 0 Error、0 新增 Warning，`10 passed; 0 failed`（含新增多屏负坐标测试 `test_win32_drag_pack_lparam_handles_negative_multimonitor_coords`） |
| **Rust 零 Panic 红线扫描** | `git diff HEAD~1 -- src-tauri/ crates/` 扫描 `.unwrap(` / `.expect(` | **PASS** | 0 命中 |

---

## 二、架构红线与 QA 排雷审查结论

1. **彻底绕开 `tao 0.37.3` 永久死锁与错误 `LPARAM`（`src-tauri/src/commands.rs`）**：
   - 新增私有 `#[cfg(target_os = "windows")] mod win32_drag`，通过系统 `user32` 最小化声明 5 个标准 Win32 FFI（`ReleaseCapture`、`GetCursorPos`、`GetAsyncKeyState`、`GetSystemMetrics`、`PostMessageW`），零新增第三方依赖，不污染 `Cargo.toml` / `Cargo.lock`。
   - `is_primary_mouse_button_down()` 通过 `SM_SWAPBUTTON = 23` 自动兼容左手鼠标用户，且在进入命令与主线程执行前双重校验主鼠标键仍按下，彻底避免松手后悬空消息。
   - `pack_lparam(x, y)` 按 Win32 `MAKELPARAM` 规则保留 `i16` 补码低/高 16 位，经单元测试验证同时支持正坐标与副屏负坐标（`-500, -120`）。
   - `start_window_drag` 通过 `win.hwnd().map_err(...)` 安全取句柄并在 `app.run_on_main_thread` 中调用 `ReleaseCapture() + PostMessageW(WM_NCLBUTTONDOWN, HTCAPTION, lparam)`，全程不触碰 `tao` 内部有毒的 `window_state.dragging` 锁，也去除了 Windows 拖前冗余 `set_focus()` 干扰，完整保留原生 Aero Snap 与拖离最大化重定位体验。
   - 条件编译严格分离 `#[cfg(not(desktop))]`、`#[cfg(target_os = "windows")]`、`#[cfg(all(desktop, not(target_os = "windows")))]` 三分支，确保 Android / macOS / Linux 零回归。
2. **前端标题栏废除零位移盲发与零监听泄漏（`src/components/DesktopTitleBar.tsx`）**：
   - 移除非最大化态 `mousedown` 瞬间的立即 `startWindowDrag` 调用，杜绝单击聚焦或双击最大化（`e.detail === 2`）触发误拖与竞态。
   - 统一按移动阈值（非最大化 `3px` / 最大化 `6px`）单次触发 `mailService.startWindowDrag({ unmaximizeIfNeeded: true, cursorXRatio })`，后端始终以实时 `win.is_maximized()` 为准，彻底消除前后端状态不同步。
   - `dragCleanupRef` 在触发拖动、`mouseup`、`blur` 及组件卸载时均完整解绑 `window` 监听器，零内存泄漏；未叠加 `data-tauri-drag-region`。

---

## 三、`[架构建议]`（非阻塞）

1. `commands.rs` 中 `#[cfg(target_os = "windows")]` 与 `#[cfg(all(desktop, not(target_os = "windows")))]` 分支共用一段约 20 行的「最大化还原并按 `cursor_x_ratio` 重定位到光标下方」逻辑，后续若再维护桌面窗口手势可顺手抽为 `#[cfg(desktop)] fn restore_maximized_window_under_cursor(...)` 复用，减少重复代码。
