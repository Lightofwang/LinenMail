# LinenMail 鸿蒙原生版功能同步看板

> **目标项目**：`harmony/` (`com.denee.LinenMailHarmony` · HarmonyOS `targetSdkVersion 26.0.0`)  
> **上游共享后端与规格书**：Monorepo 根目录 `../docs/ROADMAP.md` 与 `../crates/linenmail-core/`（已并入主仓，规划走统一 Rust 后端 + ArkTS 原生前端）  
> **状态统计**：已完成 `0 / 18` 模块（当前为纯 ArkUI 原型，待接入 `liblinenmail_ohos.so`） · 并入日期 `2026-12-21`

---

## 模块进度总览 (Phase 0 – Phase 4)

| ID | 阶段 | 模块名称 | 优先级 | 依赖 | 状态 | 上游基线 | 鸿蒙超越点 (Parity+) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `M01` | P0 | 视觉设计系统与暖纸张主题 | P0 | - | `not_started` | 待同步 | 浅/深纸感双主题 + 原生弹簧触感 |
| `M02` | P0 | 本地加密数据库与安全凭证底座 | P0 | - | `not_started` | 待同步 | HUKS 硬件级密钥 + RelationalStore WAL/FTS |
| `M03` | P0 | 应用导航骨架与一多响应框架 | P0 | M01 | `not_started` | 待同步 | 手机/折叠屏/平板一多断点响应式导航 |
| `M04` | P1 | IMAP/SMTP 邮件协议引擎与 MIME 解析 | P1 | M02 | `not_started` | 待同步 | BODY.PEEK + UIDVALIDITY 状态机（待定 ArkTS/Rust 路线） |
| `M05` | P1 | 邮箱引导向导与多账户管理 | P1 | M01-M04 | `not_started` | 待同步 | 一键常用邮箱预设 + 去冗余纯净化账户页 |
| `M06` | P1 | 收件箱列表、文件夹条与增量同步 | P1 | M02-M05 | `not_started` | 待同步 | LazyForEach 万级列表 + 原生左滑手势 |
| `M07` | P1 | 邮件详情阅读、清爽信头、安全 HTML 与附件 | P1 | M06 | `not_started` | 待同步 | ArkWeb 沙盒防追踪 + SaveButton 安全控件 |
| `M08` | P1 | 写信、回复/回复全部、内联图与 5 秒撤回 | P1 | M04,M05,M07 | `not_started` | 待同步 | 折叠快捷回复 + 剪贴板插图 + 5 秒防呆撤回 |
| `M09` | P2 | 草稿箱与定时发送队列 | P2 | M02,M04,M08 | `not_started` | 待同步 | WorkScheduler 可靠定时队列 + 远端草稿同步 |
| `M10` | P2 | 本地全文搜索、拼音检索与高亮 | P2 | M02,M06 | `not_started` | 待同步 | RelationalStore FTS 全文检索 + 中文拼音命中 |
| `M11` | P2 | RFC 5322 会话串阅读模式 | P2 | M04,M07 | `not_started` | 待同步 | 原生手风琴式会话折叠与引用清理 |
| `M12` | P2 | 个人标签、自动过滤规则与黑名单 | P2 | M02,M06 | `not_started` | 待同步 | 合并「过滤与拦截」单卡片分段视图 |
| `M13` | P2 | 联系人通讯录与 CardDAV / VCF / CSV 同步 | P2 | M02,M05 | `not_started` | 待同步 | 往来附件聚合 + 按需对接系统 ContactsKit |
| `M14` | P3 | 大模型配置与 AI 助手（翻译 / 润色 / 3 行提炼） | P3 | M02,M07,M08 | `not_started` | 待同步 | HUKS 内存消费 Key + Think 剥离 + 哈希缓存 |
| `M15` | P3 | 极简 5 块系统设置与缓存管理 | P3 | M01-M03,M12 | `not_started` | 待同步 | 直接落地精简 5 块设置，无历史包袱 |
| `M16` | P3 | `.linenbackup` 加密配置跨端备份与恢复 | P3 | M02,M05,M12,M14,M15 | `not_started` | 待同步 | 与安卓/桌面端 100% 互通且桌面字段无损透传 |
| `M17` | P4 | 鸿蒙原生通知、后台代理提醒与实况窗 | P4 | M06,M08,M12,M15 | `not_started` | 待同步 | LiveViewKit 同步/发送胶囊 + 原生通知快捷动作 |
| `M18` | P4 | 鸿蒙生态增强（Intents / ShareKit / 生物锁）与更新 | P4 | M07,M15 | `not_started` | 待同步 | 系统分享直达附件 + 指纹/面容应用锁 + 意图直达 |

---

## 明确不搬运的历史包袱与桌面冗余 (`excludedLegacyItems`)

1. **Windows/macOS 托盘与无边框窗口拖动**（仅 `.linenbackup` 透传 `minimizeToTray` 字段）
2. **Windows 绿色便携模式 (`portable.flag` / `linenmail-data/`)**
3. **Windows 右下角 4 款 Webview 悬浮弹窗**（鸿蒙端改为原生 `NotificationKit` + `LiveViewKit`）
4. **单键快捷键与数字键 `1–9` 标签角标**（仅 `.linenbackup` 透传 `enableShortcuts` 字段）
5. **桌面 OS 外部文件拖拽监听与提示**
6. **上游「大道至简 8 项减法」已淘汰项**：空壳自动转发/休假开关、快捷回复伪 AI 按钮、极简阅读模式套娃开关、撤回 `5/10/30s` 三档选择器（改 5 秒单开关）、智能文件夹幽灵计数文案
7. **Android 应用内直下 APK 与自安装器**（遵循鸿蒙分发规范）

---

## 日常使用快捷指令

- **检查安卓最近更新并给出本轮同步建议**：
  `帮我检查安卓版 LinenMail 最近有什么新改动，按当前进度给我一版鸿蒙同步建议`
- **深入拆解并施工某个模块**：
  `我要开始同步 M01（或 M02），请输出详细方案与施工清单`
- **刷新同步进度**：
  `M01 已完成验收，更新同步账本和看板`

---

## 同步变更记录

- `2026-12-15`：初始化同步账本 [sync-ledger.json](./sync-ledger.json) 与看板，锚定上游 `v1.1.4` (`c81e63921ea6c4706cd83ab71bfac00042da694d`)。
