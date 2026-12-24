# 素笺 LinenMail · 移动端唯一视觉设计宪章 (`DESIGN_MOBILE.md`)

> **定稿日期**：2026-12-24  
> **适用范围**：Android（主仓 React 19 + Tailwind CSS `< md` 移动端视图）与 HarmonyOS NEXT（`harmony/` 原生 ArkUI）双端移动端  
> **权威视觉蓝图**：[Google Stitch 15 屏完整画布 · LinenMail Mobile Interface System](https://stitch.google.com/projects/9204964722934404094)  
> **最高纪律**：所有移动端新界面与存量重构必须严格服从本文档，**桌面端（`>= md`）保持既有布局零回归**。

---

## 1. 品牌气质与核心美学方向

- **产品定位**：素笺（LinenMail）—— 隐私优先、沉静克制、原生手感的多账户跨端邮件客户端。
- **核心美学**：**暖纸质感（Warm Linen Paper）** 融合现代原生系统工艺（Apple Mail / HarmonyOS NEXT / Things）—— 留白舒展、层级清晰、零多余装饰噪点。

---

## 2. 全面屏安全区与悬浮底部导航架构（强制铁律）

### 2.1 顶部安全区（避让摄像头挖孔 / 状态栏）
- 严禁任何页面顶栏贴死屏幕 `y = 0`！
- **React / Android 端**：统一依赖 `viewport-fit=cover` + `pt-safe`（`env(safe-area-inset-top, 0px)`），顶栏背景与暖纸画布 `#FFF8F6` 无缝一体透明沉浸，应用导航栏（`44px`）位于顶部安全区正下方。
- **HarmonyOS NEXT 端**：在 `EntryAbility.ets` 开启沉浸式全屏 `setWindowLayoutFullScreen(true)` + 浅色状态栏深色图标，监听 `avoidAreaChange` 将 `AvoidAreaType.TYPE_SYSTEM` 顶部高度（`px2vp`，兜底最小 `36vp`）同步至 `LinenStore.topSafeAreaVp`，所有页面顶栏统一施加 `padding({ top: this.store.topSafeAreaVp })`。

### 2.2 底部安全区（避让全面屏手势小白条）
- 严禁任何可点击按钮、底部抽屉或导航栏紧贴屏幕最底端！
- **React / Android 端**：所有固定底栏、底部主次按钮、Bottom Sheet 必须避让 `env(safe-area-inset-bottom, 0px)`（至少额外保留 `12px–16px` 呼吸距）。
- **HarmonyOS NEXT 端**：监听 `AvoidAreaType.TYPE_NAVIGATION_INDICATOR` 底部手势区高度（`px2vp`，兜底 `20vp`）同步至 `LinenStore.bottomSafeAreaVp`，所有悬浮底栏、底部操作条、弹窗抽屉底部统一留足 `bottomSafeAreaVp` 避让高度。

### 2.3 现代悬浮磨砂底部导航栏（Floating Bottom Dock — 仅 L1 四大主屏）
- **适用页面**：`1. 收件箱`、`4. 联系人`、`5. 系统设置总览`、`6. 账户与跨端同步中心`（L2 / L3 子页严禁显示底部导航栏）。
- **视觉与尺寸（4 屏 100% 位置锁定，切 Tab 零位移）**：
  - 废弃传统贴底通栏白条；
  - 左右留白 `16px/vp`，悬空于底部手势安全区上方（`bottom = safeAreaBottom + 8px/vp`）；
  - 高度 `60px/vp`，圆角 **`22px/vp`**；
  - 材质：暖白半透明磨砂（Web：`rgba(255, 255, 255, 0.88)` + `backdrop-filter: blur(20px)`；鸿蒙：`#E0FFFFFF` + `backgroundBlurStyle(BlurStyle.Thin)`），`0.5px` 极细暖边框 `rgba(221, 193, 179, 0.48)`，柔和暖色悬浮阴影 `0 10px 28px rgba(45, 34, 29, 0.08)`；
  - 内部 4 等分项（`邮件`、`联系人`、`设置`、`账户`）：
    - 选中态：极轻薄浅暖柔底块（`#FFF1EB`，圆角 **`14px/vp`**）+ 赤陶 `#903F00` 实心图标（`21px/vp`）+ `10.5px/vp` SemiBold 文字；
    - 未选中态：`#897267` 描边图标与文字；
    - 邮件未读角标：克制 `6px/vp` 微圆角小徽标（或极小几何圆点），不夸张突兀；
  - 滚动列表底部留足 `112px–120px` 底部内边距（`paddingBottom`），并在悬浮底栏后方叠加轻柔 `#FFF8F6` 底部透明渐变遮罩，让卡片优雅滑入磨砂玻璃之下。
- **收件箱悬浮写信钮（仅第 1 屏）**：
  - `50×50` 圆角方形（圆角 **`16px/vp`**）赤陶 `#903F00` 悬浮按钮，置于悬浮底栏右上方 `12px/vp`（`right: 16`），不挤压 4-Tab 悬浮导航岛宽度。

### 2.4 L2 详情与写信底部栏
- **邮件详情（第 2 屏）**：底部快捷回复条升级为同风格**悬浮磨砂快捷回复岛**（左右留白 `16px/vp`，悬空于底部安全区上方，圆角 **`18px/vp`**，内含 `12px` 柔底输入框 + 无笨重大药丸的清爽赤陶 `回复` / `转发` 图标钮）。
- **写新邮件（第 3 屏）**：底部编辑器工具条轻盈无框并完整避让底部安全区。

---

## 3. 全站「零文字药丸」铁律（CRITICAL）

- **严格禁止对任何含文字的元素使用 `rounded-full` / `999px` 实心大药丸！**
  - 严禁胶囊主按钮（如 `发送`、`回复`、`新建规则`、`保存标签`、`导出`、`取消`）；
  - 严禁胶囊分类筛选 Chip（如收件箱分类、联系人分类、设置锚点条）；
  - 严禁胶囊收件人地址块、胶囊下拉选择器与胶囊状态徽标（`默认`、`双账户`）。
- **`rounded-full` / 正圆仅允许用于 5 类纯几何元素**：
  1. 圆形用户头像（Avatar）
  2. 顶栏 `32×32` 浅暖柔底圆形 `+` 新建图标按钮（`#FFF1EB` 背景 + `#903F00` 18px `+`）
  3. 极小状态圆点 / 标签色点（`6px–10px`）
  4. 原生系统风格开关滑块（`Switch` / `role="switch"`）
  5. 底部手势安全区指示条

### 全端统一圆角与控件映射表

| 控件类型 | 标准圆角 | 形态规范 | Tailwind (React) | ArkUI (`LinenRadii`) |
| :--- | :---: | :--- | :--- | :--- |
| 悬浮底部导航岛 | `22px` | 暖白磨砂 + 0.5px 暖描边 + 柔影 | `rounded-[22px]` | `LinenRadii.dock = 22` |
| 悬浮导航选中柔底 | `14px` | 浅暖 `#FFF1EB` 柔底块 | `rounded-[14px]` | `LinenRadii.dockActive = 14` |
| 详情悬浮回复岛 | `18px` | 暖白磨砂 + 柔影 | `rounded-[18px]` | `LinenRadii.floatingBar = 18` |
| 分组卡片 / 悬浮写信 FAB | `16px` | `#FFFFFF` 卡片 / `50×50` 赤陶 FAB | `rounded-2xl` / `rounded-[16px]` | `LinenRadii.card = 16` |
| 底部抽屉顶角 | `24px` | 仅顶部两角圆角，底部避让安全区 | `rounded-t-3xl` | `LinenRadii.sheet = 24` |
| 全宽主次按钮 / 输入框 | **`12px`** | 高 `44–46px` 现代微圆角矩形 | `rounded-xl` (`12px`) | `LinenRadii.button = 12` |
| Segmented 轨道 / 滑块 | **`10px` / `8px`** | `#F5E5DD` 槽 + `#FFFFFF` 微影滑块 | `rounded-[10px]` / `rounded-lg` | `segmentTrack = 10` / `segmentThumb = 8` |
| 分类轻标签 / 收件人块 / 下拉轻钮 | **`8px`** | 轻柔底 + 细框，绝不用深色实心胶囊 | `rounded-lg` (`8px`) | `LinenRadii.chip = 8` |
| 紧凑状态徽标（`默认` / `双账户` / 未读数） | **`6px`** | 紧致微圆角标 | `rounded-md` (`6px`) | `LinenRadii.badge = 6` |

### 顶栏动作统一规范
- **写信 `发送`**：无框赤陶纸飞机图标或无框赤陶文字 `发送`（`15px` SemiBold `#903F00`），严禁实心药丸。
- **L3 表单 `保存`**：顶栏左侧无框 `取消` + 居中标题 + 右侧无框赤陶 `保存`。
- **L1 / L2 新建入口 `+`**：顶栏右侧 `32×32` 浅暖柔底圆形图标钮（`#FFF1EB` 底 + `#903F00` `+` 图标）。

---

## 4. 严格信息层级（L1 → L2 → L3）与触控纯净度

1. **L1 一级主屏**（4 屏：`邮件`、`联系人`、`设置`、`账户`）：
   - `顶部安全区 + 44px 透明顶栏 + 内容区 + 悬浮磨砂底栏`。
   - **设置 L1 强制收口**：将「自动过滤规则」与「黑名单管理」合并为单一入口行 **`过滤与拦截`**，严禁在一级菜单里拆成两个重复项；废除移动端超长卷轴与顶部横向锚点跳板条！
2. **L2 二级功能页**（无底部导航栏）：
   - `顶部安全区 + 44px 返回顶栏（左 ← + 标题 + 右侧可选 32×32 '+'）+ 主内容 + 底部安全区`。
3. **L3 三级表单编辑页 / 抽屉**（无底部导航栏）：
   - `顶部安全区 + 44px 取消/保存顶栏 + 16px 分组白卡表单（0.5px 细暖分隔线）+ 底部安全区`。
4. **触控纯净度**：手机端**零桌面按键提示**（严禁出现 `Enter`、`↑↓`、`Ctrl`、`Shift` 等字样）。
5. **平台合规红线**：
   - **Android 端**「关于素笺」保留应用内检查更新与 APK 直下安装能力；
   - **鸿蒙端**「关于素笺」严禁展示 GitHub Release 自动更新按钮、版本号检测或镜像代理地址，统一展示华为应用市场（AppGallery）合规更新说明，但跨端 `.linenbackup` 加密配置字段继续无损保留。

---

## 5. 色彩体系（双端完全对齐）

| 语义角色 | Hex 值 | React Token | ArkTS (`LinenColors`) |
| :--- | :--- | :--- | :--- |
| 暖纸画布底 | `#FFF8F6` | `bg-light-background` / `bg-light-surface` | `LinenColors.background` |
| 纯白分组卡片 | `#FFFFFF` | `bg-light-surface-container-lowest` | `LinenColors.surfaceLowest` |
| 浅暖柔底 / 输入框 | `#FFF1EB` | `bg-light-surface-container-low` | `LinenColors.surfaceLow` |
| 分段控件槽底 | `#F5E5DD` / `#FEEAE1` | `bg-[#F5E5DD]` / `bg-light-surface-container` | `LinenColors.surfaceContainer` |
| 极细暖分隔线 | `#DDC1B3` (30–45%) | `border-light-outline-variant/35` | `#59DDC1B3` / `LinenColors.outlineVariant` |
| 赤陶主色 | `#903F00` | `text-light-primary` / `bg-light-primary` | `LinenColors.primary` |
| 青碧辅助色 | `#006A61` | `text-light-secondary` | `LinenColors.secondary` |
| 警示错误色 | `#BA1A1A` | `text-light-error` | `LinenColors.error` |
| 主墨正文 | `#231914` | `text-light-on-surface` | `LinenColors.onSurface` |
| 次墨副文 | `#564338` | `text-light-on-surface-variant` | `LinenColors.onSurfaceVariant` |
| 浅墨提示 | `#897267` | `text-light-outline` | `LinenColors.outline` |

---

## 6. 定稿 15 屏索引与分批落地归属

| 屏号 | 屏幕名称 | 层级 | 落地批次 |
| :---: | :--- | :---: | :---: |
| 01 | 收件箱 (Inbox) | L1 | **M1** |
| 02 | 邮件详情 (Email Detail) | L2 | **M1** |
| 03 | 写新邮件 (Compose) | L2 | **M1** |
| 04 | 联系人 (Contacts) | L1 | **M1** |
| 05 | 系统设置总览 (System Settings) | L1 | **M2** |
| 06 | 账户与跨端同步中心 (Account Center) | L1 | **M3** |
| 07 | 过滤与拦截 (Filter Rules & Blocklist) | L2 | **M2** |
| 08 | AI 大模型配置 (AI Model Config) | L2 | **M2** |
| 09 | 个人标签与抽屉 (Personal Labels) | L2 + Sheet | **M2** |
| 10 | 导出加密配置 (Export Backup) | L2 | **M3** |
| 11 | 新建过滤规则 (Edit Filter Rule) | L3 | **M2** |
| 12 | 添加 AI 模型 (Edit AI Model) | L3 | **M2** |
| 13 | 关于素笺与版本更新 (About & Updates) | L2 | **M2** |
| 14 | 添加邮箱账户 (Add Mail Account) | L2 | **M3** |
| 15 | 恢复加密配置 (Import & Restore) | L2 | **M3** |
