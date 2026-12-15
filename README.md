# 素笺 LinenMail

> 回归纸张般宁静的轻量邮件客户端 — 基于 **Tauri v2 + Rust + React 19 + 嵌入式 SQLite** 构建，支持 Windows、macOS 与 Android。

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

---

## 📸 界面预览（Screenshots）

### 🖥️ 桌面端界面（Windows / macOS）

<p align="center">
  <img src="./docs/screenshots/desktop-inbox.png" alt="素笺 LinenMail 三栏桌面主界面" width="100%" />
  <br />
  <sub><b>桌面端三栏主界面</b> — 暖纸张质感阅读栏、会话串切换、统一「AI 助手」提炼/翻译入口与简洁快捷回复</sub>
</p>

<table>
  <tr>
    <td width="50%" align="center" valign="top">
      <img src="./docs/screenshots/desktop-compose-ai.png" alt="写信编辑与 AI 润色助手" width="100%" />
      <br />
      <sub><b>写信编辑与 AI 润色助手</b> — 收件人芯片、多附件管理、落款签名、定时发送与一键 AI 美化</sub>
    </td>
    <td width="50%" align="center" valign="top">
      <img src="./docs/screenshots/desktop-settings.png" alt="精简系统设置工作台" width="100%" />
      <br />
      <sub><b>系统设置工作台</b> — 精简 5 项左侧导航、过滤规则与发件人黑名单分栏、AI 模型与偏好/通知统一管理</sub>
    </td>
  </tr>
</table>

<p align="center">
  <img src="./docs/screenshots/desktop-toast-styles.png" alt="Windows 右下角 4 款新邮件弹窗样式" width="84%" />
  <br />
  <sub><b>Windows 右下角新邮件弹窗</b> — 素笺信封、急件封条、朱印请柬、极简微笺 4 款纸感样式与过滤规则三态联动</sub>
</p>

### 📱 移动端界面（Android）

<table>
  <tr>
    <td width="33.3%" align="center" valign="top">
      <img src="./docs/screenshots/mobile-inbox.png" alt="Android 移动端收件箱列表" width="250" />
      <br />
      <sub><b>收件箱列表</b> — 单行极简顶栏、快捷筛选、悬浮写信按钮与底部导航</sub>
    </td>
    <td width="33.3%" align="center" valign="top">
      <img src="./docs/screenshots/mobile-detail.png" alt="Android 移动端邮件阅读页" width="250" />
      <br />
      <sub><b>邮件阅读页</b> — 暖纸张正文排版、简洁收发头、附件卡片与底部快捷回复</sub>
    </td>
    <td width="33.3%" align="center" valign="top">
      <img src="./docs/screenshots/mobile-compose.png" alt="Android 移动端写信与 AI 润色" width="250" />
      <br />
      <sub><b>写信与 AI 润色</b> — 触控友好收件人芯片、多附件、定时发送与一键美化</sub>
    </td>
  </tr>
</table>

---

## ✨ 核心特性

### 📬 真实 IMAP / SMTP 加密收发
- 原生支持 **QQ 邮箱、网易 163、Gmail、Outlook / Microsoft 365、腾讯企业邮及任意标准 IMAP/SMTP 邮箱**。
- 内置邮箱初始化连接向导，提供 **IMAP (SSL/TLS) 与 SMTP (SSL/STARTTLS) 实时双向握手测试**。
- 采用 `BODY.PEEK[]` 增量拉取邮件，同步过程不会误改服务端未读状态，并支持未读 / 星标 / 删除状态反向同步及桌面端 **IMAP IDLE 实时推送**。
- 支持多邮箱账户管理、默认发件账户切换、定时发送队列与草稿箱自动持久化；支持 CardDAV 通讯录同步。

### 🗄️ 本地嵌入式 SQLite 数据库与安全加密
- 内置 **SQLite (`rusqlite` bundled)**，邮件正文、附件索引、联系人、个人标签、智能文件夹、过滤规则与系统配置全部本地落盘，断网也可离线检索阅读。
- 所有邮箱授权码与 AI 模型 API Key 均在 Rust 后端通过 **AES-256-GCM** 加密后存储，明文凭证永不暴露给前端界面。
- 邮件正文采用安全纯文本提取解析，彻底隔绝恶意 HTML 与追踪像素。

### 📎 原生附件处理与缓存管理
- 调用系统原生文件选择器添加附件，支持拖拽添加与真实 MIME 多附件发送。
- 点击附件直接弹出系统 **「另存为」原生保存对话框**；即使清理了本地附件缓存，再次下载时也会按需从 IMAP 服务器重新拉取。
- 系统设置内实时展示本地附件缓存与 SQLite 数据库占用空间，支持一键清理缓存。

### 🗂️ 高效整理、个人标签与智能助手
- **个人标签自定义颜色与快捷键**：统一管理邮件个人标签与多套配色，可在阅读栏、列表右键菜单或直接按数字键 `1–9` 手动贴标签（按 `0` 清除），也可在自动过滤规则中选用。
- **多条件自动化过滤规则**：支持 `AND / OR` 组合条件，新邮件到达时自动执行放入指定文件夹、打标签、归档、标星、标记已读，并支持一键追溯历史邮件；内置发件人/域名黑名单拦截。
- **自定义大模型助手**：支持配置任意 OpenAI 兼容或 Anthropic Claude 原生协议接口（OpenAI、Claude、DeepSeek、本地 Ollama 及自定义中转网关），提供整封邮件多语种翻译（结果自动本地缓存）与写信一键润色。

### 🖥️ Windows 原生桌面体验与差异化弹窗提醒
- **默认新邮件弹窗 + 过滤规则差异化提醒**：支持配置全局默认新邮件右下角弹窗配色与 4 款纸感卡片造型（**素笺信封 / 急件封条 / 朱印请柬 / 极简微笺**）并一键独立测试；每条自动过滤规则支持 **「跟随全局默认 / 专属自定义样式 / 静默免打扰」** 三态联动，高优先级规则自动防挤出，不抢占输入焦点，点击直达信件；内置夜间免打扰模式（21:00–08:00）。
- **系统托盘常驻**：支持点击关闭按钮最小化至右下角托盘，托盘菜单一键打开主界面、立即同步或撰写新邮件。
- **双分发模式**：同时提供 **NSIS 简体中文安装版** 与 **绿色免安装便携版**（支持 U 盘随身携带）。

### 🔄 跨平台自动更新（SHA-256 完整性校验）
- 基于 Rust 原生轻量更新引擎与 GitHub Releases 多平台清单（`latest.json`），支持 **Windows NSIS 安装版**、**Windows 便携版无损自替换**（100% 保留同级 `portable.flag` 与 `linenmail-data/`）、**macOS Universal DMG 挂载引导** 与 **Android ARM64 APK 校验下载**。
- 内置可选国内镜像加速前缀与直连 GitHub 自动回退机制；无论直连或镜像下载，均在本地执行强制 **SHA-256** 完整性校验与白名单 URL 核验。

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

- **桌面与移动容器**：Tauri v2 · Rust · `tauri-plugin-dialog` · `tauri-plugin-notification`
- **邮件协议与 TLS 安全栈**：`imap` · `lettre` · `mail-parser` · `rustls`（pure-Rust `ring`，零 OpenSSL 外部依赖）
- **本地存储、加密与更新校验**：`rusqlite`（SQLite 源码内置编译）· `aes-gcm`（AES-256-GCM）· `sha2`（SHA-256 完整性校验）
- **前端界面**：React 19 · TypeScript · Tailwind CSS v4 · Vite · Lucide Icons

---

## 📂 项目结构

```text
LinenMail/
├── .github/workflows/
│   ├── release.yml                  # 统一多平台发版流水线（汇聚产物并生成唯一 latest.json）
│   ├── build-windows.yml            # Windows NSIS 安装包与绿色便携版构建
│   ├── build-macos.yml              # macOS Universal DMG 构建
│   └── build-android.yml            # Android ARM64 APK 构建
├── docs/
│   ├── ROADMAP.md                   # 功能基线、规格书与演进路线图
│   ├── REVIEW_REPORT.md             # 架构与代码验收报告
│   └── screenshots/                 # README 脱敏真实界面截图（不进入应用打包产物）
├── scripts/
│   ├── generate-latest-json.mjs     # 扫描发版资产计算 SHA-256 并生成 latest.json
│   ├── capture-screenshots.mjs      # 基于脱敏演示数据的自动化真实页面截屏脚本
│   ├── sync-version.mjs             # 跨配置文件版本号同步脚本
│   └── patch-android-project.mjs    # Android 工程配置补丁脚本
├── src/                             # React 19 + TypeScript 前端界面
│   ├── views/                       # 收件箱、撰写、草稿、联系人、账户与系统设置视图
│   ├── components/                  # 侧边栏、邮件详情、4 款桌面弹窗卡片等通用组件
│   ├── services/mailService.ts      # Tauri IPC invoke 桥接与本地数据服务层
│   ├── types/mail.ts                # 前后端领域类型定义
│   ├── data/                        # 生产默认配置与仅开发态可见的脱敏演示数据
│   └── utils/                       # 通知样式预设、大模型客户端、文件夹匹配工具
├── src-tauri/                       # Tauri v2 + Rust 后端
│   ├── src/
│   │   ├── lib.rs                   # 托盘常驻、IMAP IDLE 实时推送与定时发信调度器
│   │   ├── commands.rs              # Tauri IPC 命令集合（收发、通知、更新、对话框）
│   │   ├── db.rs                    # SQLite Schema 迁移、邮件/标签/规则持久化
│   │   ├── mail_protocol.rs         # IMAP/SMTP rustls 收发、MIME 解析与附件缓存
│   │   ├── updater.rs               # 跨平台自动更新引擎（SemVer、镜像回退、SHA-256、便携替换）
│   │   ├── carddav.rs               # CardDAV 通讯录同步客户端
│   │   ├── crypto.rs                # AES-256-GCM 本地凭证加解密
│   │   └── models.rs                # 前后端通信数据结构
│   ├── icons/                       # 多平台应用图标资源
│   ├── capabilities/                # Tauri v2 安全权限声明
│   ├── Cargo.toml
│   └── tauri.conf.json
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
- **凭证安全**：邮箱授权码与 AI API Key 仅以密文形式存于本地数据库，对应的随机 256-bit 密钥保存在本机数据目录的 `.linenmail.key` 文件中。

---

## 📄 开源协议

本项目基于 **[MIT License](./LICENSE)** 开源，可自由使用、修改与分发。
