# LinenMail 架构与质量看守验收报告 (`REVIEW_REPORT.md`)

> **审查日期**：2026-12-24  
> **验收提交**：`d07bda2`（`feat(harmony): support safe area handling and update UI radii and components` — 批次 M1）  
> **对应规格**：`docs/DESIGN_MOBILE.md` & `docs/ROADMAP.md`（双端移动端视觉统一重构总纲 · 批次 M1）  
> **最终裁决**：**[REJECT]**（鸿蒙原生发布编译报错退出 + 3 项真机阻断/高危交互缺陷，返修收敛后复验）

---

## 一、 编译与自动化校验实况

| 校验项 | 执行命令 | 结果 | 详情 |
| :--- | :--- | :---: | :--- |
| 主仓 TS 类型检查与生产构建 | `fnm exec --using=22 cmd /c "npx tsc --noEmit && npm run build"` | **通过 (`0`)** | 99 modules transformed，桌面端 `>= md` 零回归 |
| Rust 后端编译校验 | `cargo check --manifest-path src-tauri/Cargo.toml` | **通过 (`0`)** | 零后端代码越界改动 |
| 鸿蒙原生发布构建（DevEco `hvigorw`） | `hvigorw clean --no-daemon && hvigorw assembleHap --mode module -p product=default -p buildMode=release --no-daemon` | **失败 (`1`)** | `:entry:default@CompileArkTS` 报 `10905201` 致命编译错误 |

---

## 二、 审查发现清单（按严重度分级）

### `[严重/闪退级]`（必须修复）

1. **鸿蒙 ArkTS 编译失败：`Blank` 严禁直接嵌套在 `ListItem` 中**
   - **位置**：`harmony/entry/src/main/ets/view/ContactsView.ets:232`
   - **真实编译报错**：
     `ERROR: 10905201 ArkTS Compiler Error — The 'Blank' component can only be nested in the 'Row,Column,Flex' parent component.`
   - **修复要求**：将 `ListItem() { Blank().height(this.store.bottomSafeAreaVp + 96) }` 替换为 `ListItem() { Column().width('100%').height(this.store.bottomSafeAreaVp + 96) }`（或直接在 `List` 组件使用 `.contentEndOffset(this.store.bottomSafeAreaVp + 96)`）。

2. **鸿蒙自定义悬浮底栏 `Tabs` 未绑定 `TabsController`，存在真机点击底栏切不动页面的高危风险**
   - **位置**：`harmony/entry/src/main/ets/pages/Index.ets:105, 265, 272, 286, 294, 297`
   - **根因**：`Tabs({ index: this.activeTab })` 未传入 `TabsController`，`dockItem` 及内部跳转回调仅修改 `@Local activeTab`，在 HarmonyOS ArkUI `@ComponentV2` 中 `Tabs` 构造参数 `index` 不会保证同步驱动页面切换，真机点击底栏极易出现图标高亮切换但页面内容停滞不动的阻断问题。
   - **修复要求**：在 `Index` 中新增 `private tabsController: TabsController = new TabsController()`，封装 `switchTab(tabIndex: number): void { this.activeTab = tabIndex; this.tabsController.changeIndex(tabIndex); }`，`Tabs({ index: this.activeTab, controller: this.tabsController })`，所有底栏 `onClick` 及 `onOpenAccounts / onOpenSystemSettings / onOpenContacts` 统一调用 `this.switchTab(...)`。

3. **鸿蒙开启全局 `setWindowLayoutFullScreen(true)` 后，尚未进入 M2/M3 的 5 个页面顶部撞进摄像头挖孔且底部被悬浮底栏遮挡**
   - **位置**：`harmony/entry/src/main/ets/entryability/EntryAbility.ets:66` 触发全窗口沉浸，波及 `pages/Index.ets:284-301`（`SystemSettingsView`、`AccountView`）及 `NavDestination` 子页 `DraftsView.ets`、`ContactDetailView.ets`、`OnboardingView.ets`
   - **根因**：全屏沉浸模式对整个主窗口生效，但这 5 个页面尚未加任何 `topSafeAreaVp` 避让，M1 真机体验时切到设置/账户或点进草稿箱/联系人详情/添加邮箱，返回键与标题将直接撞进状态栏和摄像头挖孔导致点不到；且设置/账户最底端内容会被悬浮底栏盖住。
   - **修复要求（仅做 M1 最小安全区兜底，绝不提前做 M2/M3 重构）**：
     - 在 `Index.ets` 中对 `SystemSettingsView` 与 `AccountView` 外包 `Column() { ... }.width('100%').height('100%').padding({ top: this.store.topSafeAreaVp, bottom: this.store.bottomSafeAreaVp + 84 }).backgroundColor(LinenColors.background)`（确保 M1 阶段不撞挖孔、底部不被悬浮底栏遮挡，待 M2/M3 正式重构时再按页内接管）；
     - 在 `Index.ets` 的 `pageMap` 中对 `drafts`、`contactDetail`、`onboarding` 三个子页同样通过外层安全区包裹（或在对应 3 个文件顶栏/根节点增加 `padding({ top: this.store.topSafeAreaVp, bottom: this.store.bottomSafeAreaVp })`），确保任意二级页返回键不被挖孔遮挡。

### `[逻辑/体验级]`（必须修复）

4. **鸿蒙 `InboxView` 弹出底部抽屉（切换文件夹/新建文件夹/清空回收站）时被 `Index.ets` 顶层 `floatingBottomDock` 盖住**
   - **位置**：`harmony/entry/src/main/ets/pages/Index.ets:313-322` 与 `harmony/entry/src/main/ets/view/InboxView.ets:1006-1038`
   - **根因**：`floatingBottomDock()` 挂载在 `Index.ets` 最顶层 `Stack`，层级高于 `TabContent` 内部的 `InboxView` 模态抽屉，导致抽屉弹出时悬浮导航栏直接浮在半透明遮罩和抽屉按钮正上方遮挡点击。
   - **修复要求**：在 `LinenStore.ets` 增加 `@Trace hideBottomDock: boolean = false;`（或通过回调通知 `Index.ets`），在 `InboxView` 打开/关闭 `sheetOpen` 时同步切换 `hideBottomDock`（含 `aboutToDisappear` 复位 `false` 防异常锁死），`Index.ets` 仅在 `!this.store.hideBottomDock` 时渲染底部渐变遮罩与 `floatingBottomDock()`。

5. **鸿蒙 `EntryAbility.ets` 应在 `setWindowLayoutFullScreen(true)` Resolve 后再次同步避让区**
   - **位置**：`harmony/entry/src/main/ets/entryability/EntryAbility.ets:66-78`
   - **说明**：当前在 `setWindowLayoutFullScreen(true)` Promise 尚未完成前就调用了 `this.syncWindowAvoidAreas(mainWin)`，建议在 `.then(() => { this.syncWindowAvoidAreas(mainWin); })` 中再同步一次，确保冷启动首帧即可拿到准确 `topSafeAreaVp` / `bottomSafeAreaVp`。

### `[架构建议]`（顺手微调）

6. **主仓移动端邮件详情页悬浮回复岛底部渐变为纯白融合**
   - **位置**：`src/views/MainInboxView.tsx:3905`
   - **说明**：移动端详情页主体背景为纯白 `bg-light-surface-container-lowest`，悬浮回复岛外层渐变目前为 `from-light-background via-light-background/85`，建议顺手改为 `from-light-surface-container-lowest via-light-surface-container-lowest/85 to-transparent`，与白纸详情正文无缝融合。

---

## 三、 本次已验收通过的亮点（返修时请保持无损）
- **主仓 React 移动端整体质量很高**：`MobileBottomNav.tsx` 悬浮磨砂底栏、`MainInboxView.tsx` Segmented Control 与 `50×50` 16px 圆角方形 FAB、悬浮回复岛、`ComposeView.tsx` 无框赤陶顶栏发送、`RecipientAutocompleteInput.tsx` 8px 收件人块、`ContactsView.tsx` 8px 轻选项卡均精准对齐 `docs/DESIGN_MOBILE.md`，且桌面端 `>= md` 保持 100% 零回归。
- **鸿蒙核心四屏与 Theme 改造方向精准**：`LinenTheme.ets` 圆角体系、`InboxView` Segmented Control、`EmailDetailView` 悬浮回复岛、`ComposeView` 去药丸顶栏均严格符合宪章规范。
