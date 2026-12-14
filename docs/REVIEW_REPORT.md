# LinenMail 架构与代码验收报告

## 审查元数据

- **验收模式**：模式 B（架构师 + Bug 猎人双视角验收）
- **审查日期**：2026-12-14
- **审查对象**：`9b26095` + `5ba6fe0`（8 files changed, +1,015 / -62）
  - `9b26095` — `feat: enhance mobile navigation and inbox view layout`
  - `5ba6fe0` — `feat: improve mobile layout and navigation for views`
- **改动文件**：`src/App.tsx`、`src/components/AccountSwitcher.tsx`、`src/components/MailFolderStrip.tsx`、`src/views/MainInboxView.tsx`、`src/views/ContactsView.tsx`、`src/views/DraftsView.tsx`、`src/views/SystemSettingsView.tsx`、`src/views/AccountSettingsView.tsx`
- **验收结论**：`**[REJECT]**`（整体质量极高、前后端编译全绿、四 Tab 44px 顶栏高度与视觉大一统非常惊艳，但发现 **1 处 Android 全面屏状态栏安全区丢失 Bug**，需 1 行快速修复后复验）

---

## 一、编译与类型验证

| 检查项 | 执行环境 / 命令 | 结果 | 实测数据 |
| --- | --- | --- | --- |
| 前端 TypeScript 类型检查 | Node `v22.21.1` / `npx tsc --noEmit` | **PASS** | 退出码 `0`，0 错误 |
| 前端生产构建 | Node `v22.21.1` / `npm run build` | **PASS** | 退出码 `0`，Vite built in `797ms`（`index-Cgl59cQE.js` `1,072.09 kB`） |
| Rust 后端编译检查 | `cargo check --manifest-path src-tauri/Cargo.toml` | **PASS** | 退出码 `0`，耗时 `11.61s`（纯前端改动，Rust 零变动） |

---

## 二、问题分级清单（按严重度排序）

### 1. `[严重/闪退级]`
- 无。

### 2. `[逻辑/体验级]`（需修复）
- **`src/App.tsx:1913-1928` — 有新版本提示时，「系统设置」页在 Android 全面屏上会丢失顶部安全区，导致顶栏与手机系统状态栏重叠**
  - **根因**：对比 `account` 路由（`App.tsx:1837-1846` 顶部渲染了带 `env(safe-area-inset-top)` 的 `<UpdateNoticeBanner>`，因此传 `hasTopBanner={Boolean(showUpdateBanner && availableUpdate)}` 正确），而 `system-settings` 路由（`App.tsx:1913-1929`）顶部**并未渲染 `<UpdateNoticeBanner>`**（因为设置页自身已有软件更新区块），此时却传入了 `hasTopBanner={Boolean(showUpdateBanner && availableUpdate)}`！
  - **后果**：一旦检测到新版本（`showUpdateBanner === true`），`SystemSettingsView.tsx:1239` 会走 `pt-1` 跳过 `env(safe-area-inset-top)`，导致 Android 刘海/挖孔屏下「系统设置」顶栏直接贴进系统状态栏区域，同时与其余 3 个 Tab 顶部基线错位。
  - **修复方案**：在 `src/App.tsx:1928` 将 `hasTopBanner` 改为 `hasTopBanner={false}`（或移除该 prop 传参，让 `SystemSettingsView` 默认保留顶部安全区）；若希望在系统设置页也展示横幅则应渲染横幅（但系统设置页本身就有更新卡片，不展示横幅、`hasTopBanner={false}` 才是最佳实践）。

### 3. `[架构建议]`（可选顺手优化）
- **`src/views/MainInboxView.tsx:3891` & `src/views/DraftsView.tsx:665`**：移动端右下角悬浮写信按钮（FAB）的显示条件建议顺手增加 `&& !mobileSearchOpen`，避免用户点开搜索栏弹出手机软键盘时，悬浮按钮被键盘顶起或遮挡搜索结果列表。

---

## 三、已通过的架构红线与核心验收项

- **四 Tab 视觉与高度大一统**：**PASS** — 邮件、联系人、草稿箱、设置、账户五大视图移动端（`< md`）已全部统一为 `h-11 px-0.5` 无厚白浮卡暖白通栏、`20px` 主色图标 + `font-headline text-title-lg` 标题；老式厚白 `AppHeader` 在 `< md` 已全面退场。
- **收件箱五层变两层 + 统一抽屉**：**PASS** — 合并原账户条、文件夹条与重复大标题，顶部压缩至 ~86px，`AccountSwitcher` 新增 `variant="inline"` 无裁剪融入 `MailFolderStrip` 底部抽屉，单账户自动不渲染冗余账户区。
- **Android 物理返回键优先级**：**PASS** — `MainInboxView`、`ContactsView`、`DraftsView` 的原地搜索均精准限定 `!mobileDetailOpen && (mobileSearchOpen || isSearching)`，不与详情页返回冲突。
- **桌面端（`>= md`）零回归**：**PASS** — 桌面端 `<AppHeader>`、左侧文件夹边栏、独立 `<AccountSwitcher>`、`<h1>` 大标题与卡片间距均完整保留。
