# 素笺 LinenMail

> 回归纸张般宁静的轻量跨端邮件客户端 — 基于统一 **Rust 核心引擎 (`linenmail-core`) + SQLite + Tauri v2 / React 19 / HarmonyOS ArkUI** 构建，覆盖 **Windows、macOS、Android 与 HarmonyOS**。

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

---

## 📸 界面预览（Screenshots）

### 🖥️ 桌面端界面（Windows / macOS）

<p align="center">
  <img src="./docs/screenshots/desktop-inbox.png" alt="素笺 LinenMail 三栏桌面主界面" width="100%" />
  <br />
  <sub><b>桌面端三栏主界面</b> — 60fps 平滑折叠侧栏、紧凑防挤压列表顶栏（一键全部已读 / 批量多选）、会话串切换、统一「AI 助手」提炼/翻译入口与暖纸张快捷回复</sub>
</p>

<table>
  <tr>
    <td width="50%" align="center" valign="top">
      <img src="./docs/screenshots/desktop-compose-ai.png" alt="写信编辑与 AI 润色助手" width="100%" />
      <br />
      <sub><b>写信编辑与 AI 润色助手</b> — 收件人拼音联想芯片、极简富文本与截图粘贴、轻量 Markdown 多账户落款签名、多附件拖拽、定时发送与 AI 一键美化</sub>
    </td>
    <td width="50%" align="center" valign="top">
      <img src="./docs/screenshots/desktop-settings.png" alt="精简系统设置工作台" width="100%" />
      <br />
      <sub><b>系统设置工作台</b> — 精简 5 项左侧导航、过滤规则与黑名单分栏、个人标签、AI 大模型、加密配置备份与桌面通知统一管理</sub>
    </td>
  </tr>
</table>

<p align="center">
  <img src="./docs/screenshots/desktop-toast-styles.png" alt="Windows 右下角 4 款新邮件弹窗样式" width="84%" />
  <br />
  <sub><b>Windows 右下角新邮件弹窗</b> — 素笺信封、急件封条、朱印请柬、极简微笺 4 款纸感样式与过滤规则三态联动</sub>
</p>

### 📱 移动端界面（Android / 移动适配）

<table>
  <tr>
    <td width="33.3%" align="center" valign="top">
      <img src="./docs/screenshots/mobile-inbox.png" alt="Android 移动端收件箱列表" width="250" />
      <br />
      <sub><b>收件箱列表</b> — 单行极简顶栏、全部已读与批量选择、快捷筛选、账户切换、悬浮写信按钮与底部导航</sub>
    </td>
    <td width="33.3%" align="center" valign="top">
      <img src="./docs/screenshots/mobile-detail.png" alt="Android 移动端邮件阅读页" width="250" />
      <br />
      <sub><b>邮件阅读页</b> — 暖纸张正文排版、安全富文本与追踪像素拦截、附件卡片、AI 助手与底部快捷回复</sub>
    </td>
    <td width="33.3%" align="center" valign="top">
      <img src="./docs/screenshots/mobile-compose.png" alt="Android 移动端写信与 AI 润色" width="250" />
      <br />
      <sub><b>写信与 AI 润色</b> — 触控友好收件人芯片、富文本插图、轻量 Markdown 落款签名、定时发送与一键美化</sub>
    </td>
  </tr>
</table>

---

## ✨ 核心特性

### 📬 真实 IMAP / SMTP 加密收发与高效同步
- 原生支持 **QQ 邮箱、网易 163、Gmail、Outlook / Microsoft 365、腾讯企业邮及任意标准 IMAP/SMTP 邮箱**，内置连接向导与 **IMAP (SSL/TLS) / SMTP (SSL/STARTTLS)** 实时双向握手测试。
- 采用 `BODY.PEEK[]` 增量拉取邮件，同步过程不会误改服务端未读状态；支持未读 / 星标 / 删除 / 移动状态反向同步，以及桌面端 **IMAP IDLE 实时推送**。
- **按真实时间倒序的历史加载**：基于邮件真实 `INTERNALDATE` 倒序分页（彻底消除按 UID 截断导致的跳年断层），支持极速信头批量加载历史邮件与「一键加载全部（可随时中断）」。
- 支持 **多邮箱账户管理**、统一「全部邮箱」与单账户切换、定时发送队列、草稿箱自动持久化；支持 **CardDAV 通讯录同步**、**VCF / CSV 批量导入** 与联系人 **汉字拼音首字母即时联想**。

### 📖 沉浸式阅读与现代写信体验
- **无感安全富文本阅读**：自动智能渲染 HTML 邮件与内联 `cid:` 图片，内置白名单净化器彻底剥离恶意脚本与 1×1 隐形追踪像素，无需手动切换纯文本/网页模式。
- **RFC 5322 会话串模式**：支持按 `Message-ID` / `In-Reply-To` / `References` 与规范化主题聚合往来信件，支持最新回复在上的倒序展开、完整回复与回复全部。
- **轻量 Markdown 发信签名 + 多账户独立签名**：可为每个邮箱账户设置专属签名（未单独配置时自动回退至全局默认签名），内置零依赖安全轻量 Markdown 引擎（支持 `**加粗**`、`*斜体*`、`[文字](https://...)` 安全链接与 `---` 分割线），设置页实时预览；发信自动双轨生成内联 HTML 与纯文本降级，写信切换发件人自动联动且不覆盖手工临时编辑。
- **极简所见即所得写信**：支持加粗/斜体/列表/引用/链接排版、`Ctrl+V` 直接粘贴剪贴板截图（自动打包为内联 `cid:` 图片）、外部文件拖拽附件与本地原生「另存为」保存（清理本地缓存后再次下载可按需从 IMAP 重新拉取）。

### 🗄️ 本地嵌入式 SQLite、凭证加密与跨设备备份
- 内置 **SQLite (`rusqlite` bundled)**，邮件正文、附件索引、联系人、个人标签、自定义文件夹、过滤规则与 AI 摘要/翻译结果全部本地落盘，断网也可离线检索阅读。
- 所有邮箱授权码与 AI 模型 API Key 均在 Rust 引擎中通过 **AES-256-GCM** 加密后落盘，明文凭证永不暴露给前端界面。
- **跨设备加密配置备份（`.linenbackup`）**：支持基于用户口令（**PBKDF2-HMAC-SHA256 + AES-256-GCM**）导出与恢复账户、过滤规则、个人标签、签名、AI 模型与偏好配置，提供 **智能合并（Merge）** 与 **全量覆盖（Replace）** 双模式，桌面端、Android 与鸿蒙均通过原生文件选择器/系统分享完成导入导出。

### 🗂️ 文件夹管理、批量操作与 AI 助手
- **自定义 IMAP 文件夹与批量效率工具**：支持新建、同步、一键全部已读、右键重命名/删除与自定义文件夹整体折叠；列表支持批量多选已读/标星/归档/移动/删除；桌面侧边栏采用 60fps GPU 合成平滑展开/收起过渡与像素级图标对齐。
- **个人标签与自动化过滤规则**：支持多套配色个人标签（数字键 `1–9` 快捷贴标签、`0` 清除）；支持 `AND / OR` 多条件自动过滤规则（放入指定文件夹、贴标签、归档、标星、标记已读、一键追溯历史邮件）与发件人/域名黑名单拦截。
- **统一「AI 助手」**：支持配置任意 OpenAI 兼容或 Anthropic Claude 原生协议接口（OpenAI、Claude、DeepSeek、本地 Ollama 及自定义中转网关），提供 **长邮件/会话串 3 行核心提炼（结论 / 待办 / 截止时间，本地缓存）**、**整封邮件多语种翻译（本地缓存）** 与 **写信一键润色**。

### 🖥️ 原生桌面与多端体验
- **Windows / macOS 原生桌面打磨**：自定义无边框标题栏采用 Win32 原生拖动与移动阈值防误触，流畅支持 Aero Snap 与多屏布局；生产态自动禁用浏览器默认右键与高危调试快捷键，提供素笺原生划词/编辑/链接右键菜单；支持系统托盘常驻、夜间免打扰（21:00–08:00）与 **NSIS 安装版 / 绿色便携版** 双分发。
- **Windows 右下角差异化新邮件弹窗**：内置 4 款纸感卡片造型（**素笺信封 / 急件封条 / 朱印请柬 / 极简微笺**）与过滤规则 **「跟随全局默认 / 专属自定义样式 / 静默免打扰」** 三态联动，高优规则防挤出、不抢占输入焦点、点击直达信件。
- **HarmonyOS 原生端（`harmony/`）**：同一仓库内提供基于 **ArkUI / ArkTS + `linenmail-ohos` Rust N-API** 的原生鸿蒙客户端，与桌面端、Android 共享同一套 `crates/linenmail-core` 引擎与加密备份协议。
- **跨平台自动更新（SHA-256 校验）**：支持 Windows 安装版、便携版无损自替换（保留 `portable.flag` 与 `linenmail-data/`）、macOS Universal DMG 引导与 Android ARM64 APK 下载；支持国内镜像前缀与 GitHub 直连自动回退，全链路强制 SHA-256 完整性校验。

---

## 📦 下载与安装

请前往 **[Releases](https://github.com/Lightofwang/LinenMail/releases)** 页面下载对应平台的正式版本安装包（Windows 安装版 / 便携版、macOS Universal DMG、Android ARM64 APK）。

### 便携模式说明（Windows）
- **默认安装模式**：SQLite 数据库（`linenmail.db`）、本地加密密钥（`.linenmail.key`）和附件缓存保存在 `%LOCALAPPDATA%\cn.linenmail.desktop\`。
- **便携模式**：只要在 `linenmail.exe` 同级目录放置一个空文件 `portable.flag`（或创建 `linenmail-data` 文件夹），程序会自动切换为便携模式，所有数据均读写于同目录下的 `linenmail-data/` 文件夹。

---

## ⚙️ 常用邮箱授权码配置速查

| 邮箱服务商 | IMAP 服务器 | IMAP 端口 | SMTP 服务器 | SMTP 端口 | 授权说明 |
| --- | --- | --- | --- | --- | --- |
| **QQ 邮箱** | `imap.qq.com` | `993` | `smtp.qq.com` | `465` | 网页端「设置 → 账户」开启 IMAP/SMTP 并生成 16 位授权码 |
| **网易 163** | `imap.163.com` | `993` | `smtp.163.com` | `465` | 网页端开启 IMAP/SMTP 服务并获取客户端授权密码 |
| **Gmail** | `imap.gmail.com` | `993` | `smtp.gmail.com` | `465` | 开启 Google 两步验证后生成 16 位应用专用密码 |
| **Outlook / 365** | `outlook.office365.com` | `993` | `smtp.office365.com` | `587` | 587 端口自动启用 STARTTLS 加密 |
| **企业邮箱 / 自定义** | 按管理员提供填写 | `993` | 按管理员提供填写 | `465` / `587` | 支持任意标准 IMAP/SMTP 域名 |

---

## 🛠️ 技术栈

- **统一邮件核心引擎（Pure Rust）**：`crates/linenmail-core` · `imap` · `lettre` · `mail-parser` · `rustls`（`ring` 后端，零 OpenSSL 外部依赖）· `rusqlite`（SQLite 源码内置编译）· `aes-gcm` · `pbkdf2` / `sha2`
- **桌面与 Android 容器**：Tauri v2 · `src-tauri` · `tauri-plugin-dialog` · `tauri-plugin-notification`
- **桌面与 Android 前端界面**：React 19 · TypeScript · Tailwind CSS v4 · Vite · Lucide Icons · `pinyin-pro`
- **HarmonyOS 原生端**：ArkTS / ArkUI (`harmony/`) · `crates/linenmail-ohos` (`napi-ohos` N-API 绑定)

---

## 📂 项目结构

```text
LinenMail/
├── .github/workflows/
│   ├── release.yml                  # 统一多平台发版流水线（汇聚产物并生成唯一 latest.json）
│   ├── build-windows.yml            # Windows NSIS 安装包与绿色便携版构建
│   ├── build-macos.yml              # macOS Universal DMG 构建
│   ├── build-android.yml            # Android ARM64 APK 构建
│   └── ci-check.yml                 # 类型检查与核心单元测试
├── crates/
│   ├── linenmail-core/              # 跨端共享纯 Rust 邮件核心（IMAP/SMTP、SQLite、CardDAV、加密与备份）
│   └── linenmail-ohos/              # 面向 HarmonyOS 的 Rust N-API 桥接层
├── harmony/                         # HarmonyOS 原生 ArkUI 客户端工程
├── docs/
│   ├── ROADMAP.md                   # 功能基线、规格书与演进路线图
│   ├── REVIEW_REPORT.md             # 架构与代码验收报告
│   └── screenshots/                 # README 脱敏真实界面截图（不进入应用打包产物）
├── scripts/
│   ├── capture-screenshots.mjs      # 基于脱敏演示数据的自动化真实页面截屏脚本
│   ├── generate-latest-json.mjs     # 扫描发版资产计算 SHA-256 并生成 latest.json
│   ├── generate-release-notes.mjs   # 基于 Git Tag 区间或手写公告生成发版说明
│   ├── sync-version.mjs             # 跨配置文件版本号同步脚本
│   ├── patch-android-project.mjs    # Android 工程配置补丁脚本
│   └── build-harmony-so.mjs         # 鸿蒙 Rust 原生动态库 (.so) 构建脚本
├── src/                             # React 19 + TypeScript 前端界面（桌面 / Android 共享）
│   ├── views/                       # 收件箱、撰写、草稿、联系人、账户、向导与系统设置视图
│   ├── components/                  # 侧边栏、标题栏、会话串阅读、原生右键菜单、4 款桌面弹窗卡片等
│   ├── services/mailService.ts      # Tauri IPC invoke 桥接与本地数据服务层
│   ├── types/mail.ts                # 前后端领域类型定义
│   ├── data/                        # 生产默认配置与仅开发态可见的脱敏演示数据
│   └── utils/                       # 安全 HTML 净化、轻量 Markdown 签名、AI 摘要/翻译、拼音检索等
├── src-tauri/                       # Tauri v2 壳层（调用 crates/linenmail-core）
│   ├── src/
│   │   ├── lib.rs                   # 托盘常驻、Win32 原生拖动、IMAP IDLE 推送与定时发信调度
│   │   ├── commands.rs              # Tauri IPC 命令集合（收发、通知、备份、更新、对话框）
│   │   ├── updater.rs               # 跨平台自动更新引擎（SemVer、镜像回退、SHA-256、便携替换）
│   │   └── main.rs
│   ├── icons/                       # 多平台应用图标资源
│   ├── capabilities/                # Tauri v2 安全权限声明
│   ├── Cargo.toml
│   └── tauri.conf.json
├── RELEASE_NOTES.md                 # 当前版本发版说明
├── WINDOWS_BUILD.md                 # 详细 Windows 本地与云端构建说明
└── package.json
```

---

## 💻 本地开发与打包

### 环境要求（Windows 10 / 11）
- [Node.js 22+](https://nodejs.org/)
- [Rust 工具链](https://rustup.rs/)（默认 `x86_64-pc-windows-msvc`）
- [Visual Studio Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/)（勾选「使用 C++ 的桌面开发」）
- WebView2 Runtime（Windows 11 及新版 Windows 10 已预装）

### 常用命令

```bash
# 1. 安装前端依赖
npm install

# 2. 启动仅前端开发预览（浏览器访问 http://localhost:3000）
npm run dev

# 3. 启动完整 Tauri 桌面客户端调试模式
npm run tauri:dev

# 4. 打包 Windows NSIS 安装包 (.exe) 与独立可执行文件
npm run tauri:build:nsis

# 5. 仅打包单文件绿色便携版 (.exe)
npm run tauri:build:portable

# 6. （可选）基于脱敏演示数据重新截取 README 界面图至 docs/screenshots/
node scripts/capture-screenshots.mjs
```

更多构建细节请参阅 [WINDOWS_BUILD.md](./WINDOWS_BUILD.md)。

---

## 🔒 隐私与数据声明

- **纯本地架构**：素笺 LinenMail 无任何中心化云端中转服务器，所有 IMAP/SMTP 通信均直接由您的本机发往对应邮件服务商。
- **凭证安全**：邮箱授权码与 AI API Key 仅以密文形式存于本地数据库，对应的随机 256-bit 密钥保存在本机数据目录的 `.linenmail.key` 文件中；跨设备 `.linenbackup` 备份文件全程使用您设定的口令经 PBKDF2-HMAC-SHA256 派生 AES-256-GCM 密钥本地加密。

---

## 📄 开源协议

本项目基于 **[MIT License](./LICENSE)** 开源，可自由使用、修改与分发。
