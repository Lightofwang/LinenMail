# LinenMail 架构与质量看守验收报告 (`REVIEW_REPORT.md`)

> **审查日期**：2026-12-24  
> **验收提交**：`b28782c`（返修 `d07bda2` — 双端移动端视觉统一重构总纲 · **批次 M1**）  
> **对应规格**：`docs/DESIGN_MOBILE.md` & `docs/ROADMAP.md`（批次 M1）  
> **最终裁决**：**[PASS]**（三端编译全绿、0 Error / 0 Warning、6 项返修缺陷全部闭环，可正式推进 **批次 M2**）

---

## 一、 全链路编译与自动化校验实况

| 校验项 | 执行命令 | 结果 | 详情 |
| :--- | :--- | :---: | :--- |
| 主仓 TS 类型检查与生产构建 | `fnm exec --using=22 cmd /c "npx tsc --noEmit && npm run build"` | **通过 (`0`)** | 99 modules transformed，桌面端 `>= md` 零回归 |
| Rust 后端编译校验 | `cargo check --manifest-path src-tauri/Cargo.toml` | **通过 (`0`)** | 零 `crates/`、`src-tauri/` 或 SQLite 变更 |
| 鸿蒙原生发布构建（DevEco `hvigorw`） | `hvigorw clean --no-daemon && hvigorw assembleHap --mode module -p product=default -p buildMode=release --no-daemon` | **通过 (`0`)** | **33/33 任务全部通过（0 ArkTS Error、0 ArkTS Warning）** |

---

## 二、 返修闭环核查明细（6 / 6 全部验证通过）

1. **`ContactsView.ets:231-234` 编译报错根治**：已将 `ListItem` 内非法的 `Blank()` 替换为 `Column().width('100%').height(this.store.bottomSafeAreaVp + 96)`，`CompileArkTS` 零错误通过。
2. **`Index.ets` `TabsController` 切换闭环**：已新增 `private tabsController: TabsController = new TabsController()` 与 `switchTab(tabIndex)`，所有底栏点击及子页跨 Tab 跳转均通过 `changeIndex` 同步驱动。
3. **全面屏沉浸模式下其余 5 页安全区兜底到位**：`Index.ets` 对尚未进入 M2/M3 的 `SystemSettingsView` / `AccountView` 施加安全区包裹，`DraftsView.ets`、`ContactDetailView.ets`、`OnboardingView.ets` 根节点均补齐 `topSafeAreaVp` / `bottomSafeAreaVp` 避让，无挖孔遮挡风险。
4. **`InboxView` 底部抽屉与悬浮底栏层级互斥**：`LinenStore.ets` 新增 `@Trace hideBottomDock` 与 `setHideBottomDock`，`InboxView.ets` 在 `setSheetVisible` 与 `aboutToDisappear` 完整同步开关，`Index.ets` 仅在 `!this.store.hideBottomDock` 时渲染渐变层与 `floatingBottomDock()`。
5. **`EntryAbility.ets` 冷启动避让区二次同步**：`setWindowLayoutFullScreen(true).then(() => this.syncWindowAvoidAreas(mainWin))` 与 `avoidAreaChange` 形成双保险，且 `onWindowStageDestroy` 规范解绑监听。
6. **主仓详情页悬浮回复岛渐变融合**：`MainInboxView.tsx:3905` 已改为 `from-light-surface-container-lowest via-light-surface-container-lowest/85`，与纯白详情阅读纸底无缝衔接。

---

## 三、 架构红线与后续推进建议
- **凭证零泄露 / 零后端侵入**：本批次严格为纯前端与鸿蒙窗口安全区视图层改造，未触碰任何凭证加解密与数据库逻辑。
- **下一步**：直接进入 `docs/ROADMAP.md` **批次 M2**（双端移动端「系统设置」L1 分组总览 → L2 子页 → L3 表单/抽屉重构，对应定稿第 `5 / 7 / 8 / 9 / 11 / 12 / 13` 屏）。
