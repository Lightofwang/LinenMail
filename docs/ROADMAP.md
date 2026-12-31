# LinenMail 功能基线与演进路线图 (ROADMAP)

## 已完成核心基线 (v1.x)
- [x] **协议与收发**：IMAP (`BODY.PEEK[]`) 增量拉取、SMTP 加密发送、未读/星标/删除状态反向同步 (`mail_protocol.rs`)
- [x] **本地存储与加密**：SQLite (`rusqlite`) 持久化、AES-256-GCM 凭证本地加密 (`db.rs`, `crypto.rs`)
- [x] **附件与便携模式**：原生文件选择与另存为、按需重下载、缓存清理、`portable.flag` 便携目录支持
- [x] **整理与自动化**：智能文件夹、自定义标签、`AND/OR` 过滤规则与历史追溯、黑名单拦截
- [x] **AI 助手与桌面体验**：多模型接口润色/翻译/摘要、系统托盘常驻、定时发信调度、夜间免打扰通知

## 待补齐架构加固与演进池 (Backlog)
- [ ] **P0 - 根治 Windows 无边框窗口偶发无法拖动（绕开 `tao 0.37.3` `state.dragging` 永久死锁 + 移动阈值触发）**：彻底根治 PC 端（如弹出更新横幅、单击/双击标题栏后）按住标题栏无法拖动窗口、直到拖动边框 Resize 才恢复的底层死锁——`tao 0.37.3` 的 `start_dragging()` 仅在 `WM_EXITSIZEMOVE` 时重置 `state.dragging`，一旦单击/双击/失焦未进入系统拖拽循环便永久锁死且误传栈地址给 `LPARAM`；改为 Windows 端在 `commands.rs` 使用零外部依赖的原生 `user32` Win32 `ReleaseCapture + PostMessageW(WM_NCLBUTTONDOWN, HTCAPTION, MAKELPARAM(x, y))` 并校验主鼠标键仍按下（完整保留 Aero Snap 与多屏负坐标），同时前端 `DesktopTitleBar.tsx` 废除 `mousedown` 零位移立即触发，统一按移动阈值（非最大化 `3px` / 最大化 `6px`）单次触发拖动，兼顾 macOS/Linux/Android 零回归
- [x] **P0 - 历史邮件分页跳年断层根治（按真实 `INTERNALDATE` 时间倒序分页 + 废除 `MIN(remote_uid)` 锚点截断）**：彻底修复“今年 5 月下一封直接跳到 2020 年、中间年份缺失”的 3 重根因——废除 `select_older_uids_batch` 中 `u < MIN(remote_uid)` 过滤导致的早期小 UID 锚点中毒跳过中间数年邮件；引入压缩序列段 `UID FETCH (UID INTERNALDATE)` 与进程级 TTL 缓存，使初次同步（30 封）与「加载更早邮件」均严格按真实服务器接收时间 `(internal_date DESC, uid DESC)` 从新到旧无缝推进（免疫腾讯企业邮/迁移邮箱非单调 UID 与移回老邮件大 UID），且初次同步游标取服务器最大 UID 防止旧邮件误触发新来信通知；全量正文拉取补齐 `INTERNALDATE` 与合法日期区间兜底
- [x] **P1 - 桌面端侧边栏 60fps GPU 合成平滑展开/收起过渡动画**：彻底解决早期 `transition-[width]` 每帧引发右侧富文本 HTML `iframe` 与三栏全页 Reflow 卡顿、以及后来删掉动画过于生硬的痛点——采用「双阶段 GPU 合成滑动（`translate3d` + `clip-path`）+ 0 帧动画期重排 + 0px 右边缘露白 + 图标水平锚点纹丝不动 + 文字平滑淡入淡出」，同步覆盖 `MainInboxView` 与 `DraftsView`，并顺带为自定义文件夹分组补齐 CSS Grid `grid-template-rows` 顺滑折叠过渡与 `prefers-reduced-motion` 无障碍降级
- [x] **P1 - PC 桌面端禁用浏览器默认右键菜单与高危快捷键（去网页套壳感 + 素笺原生文本编辑/链接菜单）**：彻底移除 Edge WebView2 默认弹出的「返回 / 刷新 / 另存为 HTML / 打印 / 更多工具共享」网页菜单，在保留已有文件夹与邮件业务右键菜单的前提下，为输入框/写信编辑器提供素笺风格「剪切 / 复制 / 粘贴 / 全选」、为正文划词与链接提供「复制 / 复制链接 / 浏览器打开」轻浮层菜单，并在生产环境桌面端拦截 `F5`/`Ctrl+R`/`Ctrl+P`/`Ctrl+S`/`Ctrl+U`/`Alt+←→` 防整页重载与误打断，开发模式保留调试快捷键且移动端零干扰
- [x] **P1 - 桌面端列表顶栏防挤压重构 + 收起态侧栏图标 2px 错位根治**：重构 `MainInboxView.tsx` 桌面端中栏（`320–360px`）标题栏，将「同步」与「全部已读 / 批量选择」统一收敛为 `28×28` 图标按钮组并将「清空已删除」与 `tagFilter` 下移至标题下方独立轻条；同时根治 `MailFolderStrip.tsx` 收起态顶部「写新邮件 / 展开 / 折叠自定义文件夹」3 枚图标因 Google Fonts 未分层 `.material-symbols-outlined { font-size: 24px }` 覆盖 Tailwind v4 `@layer utilities` 且缺少 `shrink-0` 导致的 `+1.5~2px` 右偏与右侧裁切，统一 `w-6 h-6` 图标槽 + `shrink-0` + `text-[20px]!` 实现全列 14 枚图标中心精确锁定 `26px` 零偏差
- [x] **P1 - 轻量 Markdown 发信签名 + 多账户独立签名**：在 `UserProfile` 中以归一化邮箱为 key 零改表新增 `accountSignatures`（天然向后兼容旧库与跨端加密备份）；零第三方库支持 4 项安全 MD 语法（`**加粗**`、`*斜体*`、`[文字](https://...)` 安全白名单链接、`---` 分割线），发信时双轨输出兼容各大邮箱的内联 HTML 与剥离符号的干净纯文本；设置页与移动端支持按账户配置 + 实时预览，写信页切换发件账户自动联动对应签名（不覆盖手工临时改动）
- [ ] **P0 - 安全边界加固**：确认 `aiClient.ts` 的 API 请求走 Rust 后端转发，确保解密后的 API Key 彻底不出 Rust 内存
- [ ] **P0 - Android / 鸿蒙卓易通端加密备份文件选择与导出修复**：移除移动端 `<input type="file">` 对自定义扩展名 `.linenbackup` 的 `accept` 过滤（解决 Tauri/wry `MimeTypeMap` 丢弃未知后缀导致文件置灰不可选），在 `MainActivity.kt` 新增原生 Android SAF（`ACTION_OPEN_DOCUMENT` / `ACTION_CREATE_DOCUMENT` + `ACTION_SEND`）JS Bridge `LinenAndroidBackup` 彻底兼容鸿蒙卓易通与各类安卓 ROM，并加固 `isMobileUserAgent` 鸿蒙 UA 识别防止误走桌面空命令
- [x] **P1 - Monorepo 合并与统一 Rust 后端（`crates/linenmail-core` + `crates/linenmail-ohos` + `harmony/`）**：保住根目录 React + Tauri 结构零破坏，将鸿蒙原生 ArkUI 工程脱敏迁入 `harmony/`，抽离零 Tauri 依赖的纯 Rust 共享引擎 `crates/linenmail-core`，通过独立入口 `path` 依赖保持既有 Win/macOS/Android CI 路径不变，鸿蒙端经 `napi-ohos`（`ohrs`）编译 `liblinenmail_ohos.so` 对接原生前端
- [x] **P0 - 鸿蒙端品牌图标补齐与 Android 移动端极简双层 UI 视觉对齐**：替换 `harmony/` 残留的 DevEco 默认蓝色四方块桌面图标与启动页为素笺赤陶火漆信封品牌图标、加固 `LinenIcon.ets` 真机 SVG 着色与实心选中态图标，并将鸿蒙收件箱「4–5 层叠罗汉顶栏（~260vp）」按 `docs/screenshots/mobile-inbox.png` 与既有 `f248147`/`7eef165` 规格压缩为「44vp 极简主顶栏 + 34vp 紧凑筛选条 + 右下角悬浮写信 FAB + 统一账户/文件夹底部抽屉」，实现四 Tab 顶栏基线与列表纸张流样式 100% 对齐最新 Android 版
- [x] **P0 - 邮件正文无感智能渲染、长邮件零翻页交互与鸿蒙设置页合规精简**：双端移除「纯文本 / 富文本」手动切换改为自动单轨安全渲染；修复鸿蒙 `ArkWeb` 首次加载竞态白屏并改为默认直出图文 + 后台静默清洗 1×1 追踪像素（移除打扰式「显示远程图」横幅）；重构鸿蒙详情页（并同步主仓附件置顶直达）实现附件、AI 翻译/摘要吸顶/置顶触达 + 吸底一体化折叠快回条；移除鸿蒙设置页中的 GitHub 更新源与镜像配置，对齐华为应用市场（AppGallery）分发合规要求
- [x] **P0 - 移动端邮件详情页头部视觉与布局精修**：解决手机端详情页上半屏被吸顶固定且右侧时间列硬挤发件人信息导致 `<邮箱>` 断字换行（如 `.c` / `n>`）与头像右侧堆叠 4–5 行的问题；重构 `EmailHeaderDetailsPanel` 为「2 行全宽紧致头部 + 始终可展开的全宽详情卡片」，手机端 `< md` 释放主题与发件人随正文自然滚动，统一移动端现代标题排版，并同步微调 `ThreadConversationReader` 与鸿蒙 `EmailDetailView.ets` 保持双端审美一致
- [x] **P0 - 历史邮件分页加载失效根治与鸿蒙端闭环补齐**：根治手机端初次同步 30 封后点击「加载更早邮件」静默空跑并误报「已加载全部历史邮件」的 4 重根因——将 Rust 核心 `load_older_emails_blocking` 升级为 `UID SEARCH ALL` 回退 + 本地已存 UID 全量差集计算（避免 `UID 1:N` 服务端空返回与 `MIN(remote_uid)` 锚点卡死）+ 每批 `10` 封分片拉取落盘防超时；修复前端 `App.tsx` 报错时误锁死 `hasMore = false` 并放开系统文件夹历史加载；同步为鸿蒙原生端 `LinenStore.ets` + `InboxView.ets` 接通真实「加载更早邮件」交互闭环
- [x] **P0 - 双端写信页移动端视觉重塑与鸿蒙联系人联想补齐**：彻底修复安卓/移动端写信页（`ComposeView.tsx` + `RecipientAutocompleteInput.tsx`）联系人下拉框缩成窄条香肠、残留桌面文案「↑↓ 选择 · Enter 确认」、富文本工具栏双行臃肿、底部「落款签名」被 `overflow-hidden` 腰斩裁切及框套框浪空间问题；同步为鸿蒙原生端（`ComposeView.ets` + `LinenStore.ets`）补齐收件人/抄送即时联系人联想（支持姓名、邮箱、角色及高频汉字拼音首字母匹配）与多账户发件人显示对齐
- [ ] **P0 - IMAP 多文件夹与状态机完善**：支持 Sent / Trash / Spam 双向同步，增加 `UIDVALIDITY` 变更检测与服务端彻底删除（Expunge）本地清理
- [x] **P1 - 跨平台自动更新引擎与发布清单**：基于 Rust 原生 `updater.rs` + 多平台 `latest.json`（含 SHA-256 校验），适配 Windows NSIS / Windows 便携版 / macOS Ad-Hoc DMG / Android APK
- [x] **P1 - Windows 默认新邮件弹窗与过滤器差异化样式体系**：支持全局默认新邮件右下角提醒样式（可独立配置与测试），并与过滤规则的「跟随默认 / 专属覆盖 / 静默免打扰」三态模型联动
- [ ] **P1 - 全端邮件回复体验重构**：PC 与移动端统一提供「回复 / 回复全部」进入完整写信页（含原邮件引用与抄送去重），修复手机端快捷回复联系人芯片高度异常暴涨与返回按钮竖排换行，升级自适应增高输入框与移动端折叠底栏
- [ ] **P1 - 富文本 HTML 邮件安全渲染**：保留原始 HTML 字段，前端引入 `iframe sandbox` + 远程追踪像素默认拦截开关
- [ ] **P1 - SQLite 并发与搜索优化**：确认开启 `WAL` 模式，引入 FTS5 全文检索索引提升万级邮件搜索速度
- [ ] **P2 - README 产品介绍升级与真实脱敏截图体系**：基于脱敏演示数据生成桌面/移动端/弹窗样式真实截图至 `docs/screenshots/`，清理 `public/assets/aistudio/` 冗余调试图片并同步更新 `README.md`
- [x] **P1 - AI 助手按需长邮件 3 行提炼（结论 / 待办 / 截止时间）**：支持单封长邮件与会话串整串按需提炼，强制结构化 3 行输出（兼容推理模型 `<think>` 剥离与 JSON 容错）、智能裁剪省 Token、SQLite 按 `cache_key + content_hash` 本地缓存与防竞态渲染
- [ ] **P1 - 「大道至简」8 项产品减法与信息架构精简重构**：移除空壳转发休假/伪 AI 回复/极简阅读套娃开关，偏好开关统一归位设置页，黑名单并入过滤与拦截（7 块变 5 块），桌面阅读顶栏合并「AI 助手 ⌄」，撤回发送精简为 5 秒单开关，清理智能文件夹幽灵文案
- [ ] **P2 - 现代邮箱 OAuth2 认证**：支持 Gmail / Outlook XOAUTH2 授权流与自动续期

---

## 功能规格书：跨平台自动更新 (Auto-Updater Spec)

### 1. 架构选型与 4 大分发形态兼容策略
LinenMail 当前存在 **Windows NSIS 安装版**、**Windows 便携版 (`portable.flag`)**、**macOS Universal DMG（Ad-Hoc 免付费签名）** 与 **Android ARM64 APK** 四种分发形态。官方 `tauri-plugin-updater` 强依赖付费代码签名/公证且无法直接覆盖便携版与 Android APK，因此采用 **Rust 原生轻量更新引擎 (`src-tauri/src/updater.rs`) + GitHub Releases 多平台清单 (`latest.json`) + 强制 SHA-256 完整性校验**：

1. **Windows NSIS 安装版（`!portable_mode`）**
   - 下载 `LinenMail_{ver}_x64-setup.exe` 到 `data_dir/updates/` → 校验 SHA-256。
   - **安全退出协议（必查）**：先设置全局 `ALLOW_FORCE_EXIT = true`（绕过 `lib.rs` 中 `main` 窗口最小化到托盘拦截及 `mail-toast` 窗口关闭拦截），发送停止信号终止全部 IMAP IDLE 后台线程并释放 `linenmail.db` SQLite 句柄，防止安装器覆盖 `linenmail.exe` 时报错 `Access Denied / 进程占用`。
   - 以标准参数拉起安装器（如非静默安装或带 `/S` 自动重启钩子；推荐默认静默升级后自动拉起新版本，或向用户提示即将重启安装）并调用 `app.exit(0)`。

2. **Windows 便携版（`portable_mode == true`，存在 `portable.flag` 或 `linenmail-data/`）**
   - **严禁拉起 NSIS 安装器**（否则会把程序装进 `%LOCALAPPDATA%` 导致用户便携数据失联）。
   - 下载 `LinenMail_{ver}_x64-portable.exe` 到 `data_dir/updates/` → 校验 SHA-256 → 复制为 `exe_dir/linenmail.exe.new`。
   - 执行安全退出协议后，拉起短生命周期（无黑框 / 隐藏窗口 `CREATE_NO_WINDOW`）的替换脚本（`cmd.exe` 或 PowerShell）：轮询等待原 PID 完全退出 → 将旧 `linenmail.exe` 重命名为 `linenmail.exe.bak` → 将 `linenmail.exe.new` 重命名为 `linenmail.exe` → 启动新 `linenmail.exe` → `app.exit(0)`。
   - 100% 保留同级目录 `portable.flag` 与 `linenmail-data/`；新版本启动时自动清理 `exe_dir` 下的 `linenmail.exe.bak` / `linenmail.exe.new`。

3. **macOS Universal DMG（Ad-Hoc 免付费签名版）**
   - 因当前 `.github/workflows/build-macos.yml` 使用 `codesign --sign -` 且用户需执行 `xattr -cr /Applications/LinenMail.app`，原地静默替换 `.app` 极易触发 Gatekeeper“已损坏”拦截。
   - 策略：下载 `LinenMail_{ver}_universal.dmg` 至 `data_dir/updates/` → 校验 SHA-256 → 通过系统 `open` 命令挂载打开 DMG，并在 UI 弹窗给出清晰的一键复制 `xattr -cr /Applications/LinenMail.app` 引导步骤。

4. **Android ARM64 APK**
   - **编译隔离红线**：`updater.rs` 中所有桌面专用进程替换/窗口退出逻辑必须严格使用 `#[cfg(desktop)]` 条件编译隔离，严禁在 `Cargo.toml` 全局引入不支持 `aarch64-linux-android` 的桌面 crate。
   - 移动端检测到 `latest.json` 新版本后，展示更新日志并通过受白名单校验的 HTTPS 下载链接引导系统浏览器下载 `LinenMail_{ver}_android-arm64.apk`。
   - **CI 签名提醒**：必须在 GitHub Repository Secrets 配置固定 `ANDROID_KEYSTORE_BASE64`，否则 CI 回退随机生成的自签名证书会导致 Android 报“签名冲突”无法覆盖安装。

---

### 2. 网络容灾、安全红线与异常状态机
1. **国内网络与镜像容灾**
   - 清单地址优先顺序：若用户配置了 `updateMirrorUrl`（例如 `https://ghfast.top/` 或自建反代前缀），优先请求镜像拼接后的 `latest.json`，失败后自动回退直连 GitHub Releases URL：
     `https://github.com/Lightofwang/LinenMail/releases/latest/download/latest.json`
   - 元数据请求超时严格限制为 `10s`（单源），避免弱网长期卡死。
   - **安全铁律**：无论是否通过镜像站下载安装包，**必须**用清单中的 `sha256`（Hex 小写/大写无关）在本地流式/分块校验通过后才允许进入安装阶段；校验失败立即删除损坏文件并报错。
2. **SemVer 严格比较（防降级）**
   - 解析 `major.minor.patch` 与可选预发布标识（如 `1.0.2-beta.1`），仅当 `remote_version > current_version` 时判定 `hasUpdate = true`。本地开发版本号高于或等于线上最新 Release 时严禁诱导降级。
3. **完整下载与交互状态机**
   - 状态流转：`idle` → `checking` → `available` / `up_to_date` → `downloading`（通过 Tauri Event `linenmail://update-progress` 节流推送 `downloadedBytes` / `totalBytes` / `percent`，每 ~150ms 至多发一次，支持 `AtomicBool` 中途取消）→ `verifying` → `ready_to_install` → `installing` → `error`。
   - 启动静默检查：应用就绪 **延迟 8 秒** 后再异步发起首次检查（受 `autoCheckUpdates` 开关控制，默认开启），不阻塞冷启动与首轮 IMAP 收信；支持「跳过此版本（`skippedUpdateVersion`）」。
   - **未保存内容保护**：若用户正在写信页（`activeRoute === 'compose'`）点击立即安装，前端须先自动存草稿或弹窗二次确认，防止正文丢失。
4. **存储与便携目录兼容**
   - 临时下载目录统一位于 `db.data_dir.join("updates")`，天然兼容 Windows `%LOCALAPPDATA%` 与 `portable.flag` 便携目录；同时在 `lib.rs` 启动初始化阶段清理过期或非当前目标版本的残余安装包，避免长期占用磁盘。
5. **URL 白名单红线**
   - 严禁在后端或前端硬编码任何私钥或 GitHub Token。
   - `open_release_page` 等外链打开命令必须由 Rust 后端校验目标 URL 仅允许 `https://` 协议，且域名属于 `github.com/Lightofwang/LinenMail` 或用户主动保存的合法 `https://` 镜像源。

---

### 3. 前后端边界与数据模型设计
1. **依赖清单 (`src-tauri/Cargo.toml`)**
   - `reqwest` features 增加 `"stream"`（用于分块流式下载并汇报实时进度）。
   - 新增纯 Rust 轻量依赖 `sha2 = "0.10"`（桌面与 Android 通用）。
2. **数据模型与数据库兼容 (`src-tauri/src/models.rs`、`src/types/mail.ts`、`src-tauri/src/db.rs`)**
   - `SystemSettingsState` 新增以下向后兼容字段（存储于既有 `kv_store` 的 `system_settings` JSON 中，**无需破坏性改表，天然向后兼容旧版 `linenmail.db`**）：
     - `auto_check_updates: bool`（`#[serde(default = "default_true")]`，默认 `true`）
     - `skipped_update_version: String`（`#[serde(default)]`，默认 `""`）
     - `update_mirror_url: String`（`#[serde(default)]`，默认 `""`）
   - 前端 `SystemSettingsState` 同步新增可选字段：`autoCheckUpdates?: boolean`、`skippedUpdateVersion?: string`、`updateMirrorUrl?: string`。
3. **Rust 后端核心模块 (`src-tauri/src/updater.rs`、`src-tauri/src/lib.rs`、`src-tauri/src/commands.rs`)**
   - **`updater.rs`**：定义 `UpdateAssetInfo`、`UpdateManifest`、`UpdateCheckResult`、`UpdateProgressEvent`、`AppVersionInfo`；实现 SemVer 解析对比、当前平台/运行形态识别（`windows-nsis` / `windows-portable` / `macos-universal` / `android-arm64`）、多源清单获取、带取消令牌的流式下载与 SHA-256 校验、平台分流安装与安全退出触发。
   - **`lib.rs`**：新增全局退出标志（如 `ALLOW_FORCE_EXIT: AtomicBool`）与全局后台任务停止广播/标志，在 `on_window_event(CloseRequested)` 中优先放行更新触发的退出，并在安装器/替换脚本启动前关闭 IMAP IDLE 线程；启动时自动清理 `linenmail.exe.bak` / `.new` 与过期 `updates/` 缓存文件。
   - **`commands.rs`** 暴露 6 个 Tauri Commands（并在 `lib.rs` `generate_handler!` 注册）：
     1. `get_app_version_info() -> Result<AppVersionInfo, String>`（返回 `version`、`platform`、`channel`、`portableMode`）
     2. `check_for_updates(state, force_include_skipped: bool) -> Result<UpdateCheckResult, String>`
     3. `download_update_package(app, state, target_version: String) -> Result<String, String>`（返回校验通过后的本地路径或平台下载 URL）
     4. `cancel_update_download() -> Result<(), String>`
     5. `install_downloaded_update(app, state, file_path: String) -> Result<(), String>`
     6. `open_release_page(url: Option<String>) -> Result<(), String>`
4. **前端服务与界面 (`src/services/mailService.ts`、`src/views/SystemSettingsView.tsx`、`src/App.tsx`)**
   - `mailService.ts`：封装上述 6 个命令与 `onUpdateProgress` 事件监听（非 Tauri 浏览器预览模式返回模拟/优雅降级，不报错）。
   - `SystemSettingsView.tsx`：左侧导航与主内容区新增「软件更新与关于 (`#about-section`)」区块，展示当前版本号与运行形态标签（如 `桌面安装版` / `便携版` / `macOS` / `Android`）、自动检查更新开关、可选国内镜像加速前缀输入、「立即检查更新」按钮、更新日志预览、下载进度条 + 取消按钮、一键安装/打开 DMG 引导按钮，以及手动前往 GitHub Releases 链接。
   - `App.tsx`：启动后延迟 8 秒后台静默检查更新（开启 `autoCheckUpdates` 时）；检测到未跳过的新版本时展示非侵入式顶部/底部通知横幅或弹窗，提供「立即更新」「稍后提醒」「跳过此版本」三项操作。

---

### 4. CI/CD 发布清单 (`latest.json`) 与防覆盖设计
1. **规范 `latest.json` Schema**
   ```json
   {
     "version": "1.0.2",
     "pubDate": "2026-12-08T10:00:00Z",
     "notes": "RELEASE_NOTES.md 内容或本次更新摘要",
     "platforms": {
       "windows-nsis": {
         "url": "https://github.com/Lightofwang/LinenMail/releases/download/v1.0.2/LinenMail_1.0.2_x64-setup.exe",
         "sha256": "<64-char-hex>",
         "size": 12345678
       },
       "windows-portable": {
         "url": "https://github.com/Lightofwang/LinenMail/releases/download/v1.0.2/LinenMail_1.0.2_x64-portable.exe",
         "sha256": "<64-char-hex>",
         "size": 12345678
       },
       "macos-universal": {
         "url": "https://github.com/Lightofwang/LinenMail/releases/download/v1.0.2/LinenMail_1.0.2_universal.dmg",
         "sha256": "<64-char-hex>",
         "size": 23456789
       },
       "android-arm64": {
         "url": "https://github.com/Lightofwang/LinenMail/releases/download/v1.0.2/LinenMail_1.0.2_android-arm64.apk",
         "sha256": "<64-char-hex>",
         "size": 34567890
       }
     }
   }
   ```
2. **并发上传防覆盖改造（关键坑点）**
   - 当前 `.github/workflows/build-windows.yml`、`build-macos.yml`、`build-android.yml` 是 3 个独立并发工作流，如果在各自工作流内直接生成并上传 `latest.json`，后完成的平台会**覆盖**先完成平台写入的平台条目。
   - 改造方案：新建 `scripts/generate-latest-json.mjs` 脚本（扫描汇聚后的 `release-assets/` 文件计算 SHA-256 与文件大小并生成唯一 `latest.json`），同时调整 CI 工作流（如将 `v*` tag 发布汇聚到统一 `release.yml` 多 Job 工作流，由 `needs: [build-windows, build-macos, build-android]` 的最终 `publish-release` Job 统一下载 3 个平台的 Artifacts、执行 `node scripts/generate-latest-json.mjs` 并一次性通过 `softprops/action-gh-release@v2` 发布全部二进制包与 `latest.json`）。

---

### 5. 给施工 AI 的可直接复制指令
> 请严格参照本规格书第 1–4 节及仓库根目录 `GEMINI.md` 施工，完整 Prompt 见本次架构师对话输出《AI Studio 施工专用 Prompt》。

---

## 功能规格书：默认新邮件弹窗与过滤器差异化提醒 (Desktop Toast Notification Spec)

### 1. 现状根因剖析
当前 Windows 右下角原生 Webview 弹窗窗口（`mail-toast`）底层其实已经会为收件箱未读新邮件触发，但产品交互与实现存在 4 处导致“像只有过滤器才弹窗、且默认样式与过滤器样式混在一起”的根因：
1. **设置入口误导且无默认样式配置 (`src/views/SystemSettingsView.tsx:1583-1597`)**：总开关标题写为「Windows 桌面右下角过滤器提醒弹窗」，描述也只提及过滤规则，缺少「全局默认新邮件弹窗样式（配色 + 卡片造型）」配置面板以及「测试默认弹窗」按钮。
2. **普通新邮件样式被后端硬编码且测试命令张冠李戴 (`src-tauri/src/commands.rs:1520-1527, 1740-1778`)**：
   - 未命中过滤规则的新邮件在 `deliver_incoming_mail_notifications` 中被硬编码回退为 `"terracotta"` + `"letterpress"`，用户无法自定义默认提醒样式。
   - `send_test_notification` 会主动查找第一条带自定义样式的过滤规则来顶替测试弹窗，导致用户测试不到真正的默认提醒效果。
3. **过滤规则无法区分「跟随默认」与「专属自定义」(`src/views/SystemSettingsView.tsx:323-325, 351-353, 425-427`)**：新建过滤规则时前端默认把 `notifyColorValue = 'terracotta'`、`notifyStyleValue = 'letterpress'` 写死落库，导致日后修改全局默认样式时，未特意配置样式的规则无法跟随变化，且视觉上普通邮件与默认规则混同。
4. **批量来信截断挤掉重要规则提醒 (`src-tauri/src/commands.rs:1503`)**：单次同步若收到 > 3 封新邮件，当前直接截取 `notifications[len-3..]`，可能把更早抓取到的高优先级过滤器提醒（如 `urgent` 急件）挤掉。

---

### 2. 三层提醒优先级与向后兼容设计
本方案**无需修改 SQLite 表结构**（零破坏性迁移，100% 兼容老版本 `linenmail.db` 与 `portable.flag` 便携模式）：

1. **Layer 1：全局总开关与夜间免打扰**
   - 受 `system_settings.desktop_notifications`（总开关）与 `user_profile.quiet_night_mode`（21:00–08:00 夜间免打扰）门控；并在系统设置通知区块直观提示当前是否开启了夜间免打扰。
2. **Layer 2：全局默认新邮件弹窗样式（存储于现有 `kv_store` 的 `system_settings` JSON）**
   - 在 `SystemSettingsState`（`src-tauri/src/models.rs` 与 `src/types/mail.ts`）新增两个带 `#[serde(default)]` 的向后兼容字段：
     - `default_notify_color: String`（`#[serde(default = "default_notify_color")]`，默认 `"terracotta"`）
     - `default_notify_style: String`（`#[serde(default = "default_notify_style")]`，默认 `"letterpress"`）
   - 任何普通新邮件（未命中过滤规则，或命中的过滤规则选择「跟随全局默认样式」）在弹窗时均读取上述全局默认配置。
3. **Layer 3：过滤规则三态样式模式（复用现有 `filter_rules` 三列零改表）**
   - **跟随全局默认**（新规则默认推荐）：`notify_enabled = Some(true)`，且 `notify_color = None`、`notify_style = None`。命中时继承全局 `default_notify_color` 与 `default_notify_style`，同时卡片头部标明命中的规则名以区别于普通邮件。
   - **专属自定义样式**：`notify_enabled = Some(true)`，且至少指定 `notify_color` 或 `notify_style`（前端三态切换到自定义时可配置双项；若仅单项非空，缺失项仍回退全局默认而非写死常数）。
   - **静默免打扰**：`notify_enabled = Some(false)`。正常收信与执行分类动作，但**静默不弹窗**。
   - **多规则同时命中优先级 (`src-tauri/src/db.rs:1949-2009`)**：
     - 任意命中规则设置 `notify_enabled == Some(false)` → `notify_muted = true`（静默优先）。
     - 否则，带专属自定义样式的规则优先于「跟随默认」的规则；多条都带专属样式时，按紧急度优先（`urgent > wax-seal > letterpress > minimal`），同紧急度按列表顺序优先。

---

### 3. 边缘场景与 QA 排雷补漏
1. **批量同步来信防挤出排序 (`src-tauri/src/commands.rs:1503`)**：
   - 当一次同步产生超过 3 条通知时，优先保留命中了带专属样式过滤规则的新邮件（按 `urgent > wax-seal > 其他自定义规则 > 跟随默认规则 > 普通新邮件` 排序截取前 3 条，同优先级保留最新到达的邮件），绝不让普通订阅邮件把加急规则提醒挤出队列。
2. **默认弹窗 vs 过滤器弹窗视觉区分 (`src/components/FilterToastCard.tsx`)**：
   - 未命中任何规则（`!item.ruleId`）的默认新邮件弹窗：头部标识为常规「新邮件」（不使用规则徽标样式，默认交互文案如“素笺新邮件提醒 / 点击查看详情”）。
   - 命中过滤规则（`Boolean(item.ruleId)`）的弹窗：头部带 `filter_alt` 规则图标 + 规则名称，与普通新邮件一目了然区分。
3. **测试入口彻底分离**：
   - 设置页「发送默认样式测试弹窗」触发 `send_test_notification`，**固定读取当前 `system_settings` 中的 `default_notify_color` 与 `default_notify_style`** 生成预览（`ruleId: null, ruleName: null`），不再盗用自定义过滤规则。
   - 过滤规则编辑弹窗内保留「在 Windows 右下角真机预览」按钮（调用 `preview_filter_toast`），在规则选择「跟随全局默认」时将全局默认配色/样式解析后传入预览。
4. **规则动作与静音联动提示 (`src/views/SystemSettingsView.tsx`)**：
   - 后端已有逻辑 `if collect_notifications && mail.unread && !mail.archived && !filter_outcome.notify_muted`。若用户在规则中勾选了「标为已读」或「自动归档」，编辑弹窗内应给出清晰提示：“提示：已勾选自动标为已读或自动归档，命中该规则的邮件默认不再弹出提醒。”，避免用户误以为弹窗故障。
5. **QA 红线约束**：
   - Rust 后端严禁新增任何 `.unwrap()` 或 `.expect()`。
   - `SystemSettingsState`、`FilterToastItem` 的 `camelCase` 与 `Option<T>` 序列化契约在 `models.rs` 与 `src/types/mail.ts` 严格一致。
   - `SystemSettingsView.tsx` / `FilterToastCard.tsx` 定时器与异步状态遵守卸载清理，防止竞态与内存泄漏。

---

### 4. 前后端改动文件范围
- **Rust 后端**：`src-tauri/src/models.rs`、`src-tauri/src/db.rs`、`src-tauri/src/commands.rs`
- **前端**：`src/types/mail.ts`、`src/data/productionDefaults.ts`、`src/utils/filterNotificationStyles.ts`、`src/components/FilterToastCard.tsx`、`src/views/SystemSettingsView.tsx`

### 5. 给施工 AI 的可直接复制指令
> 请严格参照本规格书及仓库根目录 `GEMINI.md` 施工，完整 Prompt 见本次架构师对话输出《AI Studio 施工专用 Prompt》。

---

## 功能规格书：全端邮件回复体验重构 (Reply UX Overhaul Spec)

### 1. 现状根因定位（对照 PC / 手机端真实界面）
1. **手机端快捷回复联系人芯片高度暴涨，挤压输入框仅剩 2 行**
   - `src/index.css:180-192` 对移动端（`< 768px`）内所有未标注 `.linen-touch-compact` 的 `<button>` 强制设置了 `min-height: 44px; min-width: 44px`。
   - `src/views/MainInboxView.tsx:2385-2403` 中快捷回复收件人芯片的 `×` 关闭按钮（`w-5 h-5`）与 `+ 恢复收件人` 按钮**漏加了 `linen-touch-compact`**（对比 `RecipientAutocompleteInput.tsx:184` 已正确加了 `linen-touch-compact`），导致 `×` 被撑成 `44×44px` 巨型方块、整行芯片高近 `50px`。
   - 同时 `<textarea rows={2}>` 固定两行且不支持自动增高，底部操作栏按钮也各自占据 `44px`，整体压缩得无法舒适输入。
2. **PC 端与移动端缺乏显式的“完整写信页回复”入口，体验割裂**
   - `MainInboxView.tsx:1802-1846` 桌面阅读页顶栏只有「翻译邮件」和「转发」，**缺失「回复」与「回复全部」主操作按钮**。
   - 底部快捷框左下角“展开完整信纸”按钮（`MainInboxView.tsx:2431-2451`）误用了 `attach_file`（回形针）图标，用户误以为是加附件而找不到完整回复入口；且跳转 `ComposeView` 时**未附带原邮件引用正文**。
3. **移动端阅读页底部长期被大回复框占据 + 顶栏「返回」换行**
   - 手机端底部常驻展开整个快捷回复框，阅读长邮件时下半屏始终被占用约 35% 高度。
   - `MainInboxView.tsx:1645` 手机端顶栏「← 返回」缺少 `whitespace-nowrap shrink-0`，且右侧并排放置 6 个 `w-11`（264px）按钮，在 360px 窄屏上把「返回」挤成竖排两行。

---

### 2. 全端体验改造方案（纯前端重构，零后端 / SQLite 变更）

#### 一、统一完整回复构造器 (`handleReplyMail`)
在 `src/views/MainInboxView.tsx` 中新增与 `handleForwardMail` 对齐的 `handleReplyMail(mail, mode: 'reply' | 'reply-all', draftBody?: string)`：
1. **主题防重复**：检查 `REPLY_SUBJECT_RE`，无前缀时自动添加 `回复：`（或保留已有 `Re:` / `回复：`）。
2. **智能收件人 & 抄送计算（规避“回复给自己”边缘坑）**：
   - 构造当前用户自有邮箱集合（全部 `accounts` 邮箱 + `userEmail`，统一小写）。
   - `reply` 模式：正常收件箱邮件回复 `mail.email`；若是在「已发送 (`sent`)」文件夹回复自己发出的邮件，则从 `mail.recipient` 提取对方邮箱，避免回复给自己。
   - `reply-all` 模式：解析 `mail.email`、`mail.recipient`、`mail.cc`（兼容 `"姓名 <addr@domain.com>"` 与逗号/分号分隔），去重并剔除用户自己的所有已绑定邮箱；主收件人放入 `recipients`，其余参与者放入 `cc`。
3. **原邮件引用块与草稿无缝衔接**：
   - 自动在回复正文下方拼接规范引用块（`\n\n---------- 原始邮件 ----------\n发件人：...\n时间：...\n主题：...\n\n<原邮件纯文本正文>`）。
   - 若用户已在底部快捷框输入了一半内容（`draftBody`），无损保留在引用块最上方，跳转 `ComposeView` 后立即清空 `quickReply` 防止重复发送。

#### 二、PC 桌面端（`>= md`）双模式回复体验
1. **顶栏显式主入口**：在阅读页顶部工具栏「转发」按钮左侧新增：
   - **「回复」** 主按钮（图标 `reply`，直接打开完整 `ComposeView`）；
   - 当原邮件存在除自己与发件人外的其他收件人/抄送人时，同步显示 **「回复全部」**（图标 `reply_all`）。
2. **右键菜单与快捷键增强**：
   - 右键菜单保留「快捷回复 (`R`)」的同时新增「在完整信纸中回复 (`Shift + R`)」与「回复全部 (`A`)」（多参与者时）。
3. **底部快捷回复区升级（保留给一句话秒回，不再憋屈）**：
   - 收件人芯片严格单行紧凑（`linen-touch-compact`，高 ~26px）；
   - `<textarea>` 支持 **自适应增高 (`auto-grow`)**：默认 2–3 行，随内容平滑扩展至最高 `180px`（约 7 行）后再滚动，清空或切换邮件时自动复位高度；
   - 左下角替换误导性的回形针图标，明确放置 **「展开完整写信页」** 按钮（图标 `open_in_full`，带文字或清晰 tooltip），一键将当前已敲文字连同原邮件引用无缝带入完整 `ComposeView`。

#### 三、手机端（`< md`）轻盈折叠底栏 + 紧凑芯片 + 顶栏修复
1. **默认折叠底栏（把 ~90% 高度还给正文阅读）**：
   - 未展开快捷回复时，详情页底部仅保留一条约 `52–56px` 高的紧凑动作条：左侧提供轻巧的「快速回复…」输入触发条，右侧提供「回复」（直达全屏 `ComposeView`）与「转发」图标/按钮（含 `pb-safe` 底部安全区适配）。
2. **展开态紧凑快捷回复框**：
   - 点击「快速回复…」后展开紧凑回复面板并自动聚焦 `textarea`；
   - 顶部收件人行采用极简紧凑单行（总高度 `≤ 32px`）：收件人芯片的 `×` 按钮、`+ 恢复收件人` 以及右上角「展开全屏写信页 (`open_in_full`)」「收起 (`keyboard_arrow_down`)」均加上 `linen-touch-compact`，彻底杜绝 44px 膨胀；
   - 中间 `<textarea>` 初始 `rows={3}` 并支持 `auto-grow` 自动增高至 5–6 行，软键盘弹出时保障输入框与发送按钮清晰可见。
3. **全屏回复页体验**：点击「回复 / 回复全部」或快捷框右上角 `open_in_full` 后直接进入完整 `ComposeView`（收件人芯片已由 `RecipientAutocompleteInput.tsx:184` 的 `linen-touch-compact` 保证紧凑），提供大屏完整写作、加附件、加抄送、AI 润色与自动存草稿体验。
4. **修复手机端详情顶栏「返回」竖排换行 (`MainInboxView.tsx:1640-1758`)**：
   - 返回按钮添加 `whitespace-nowrap shrink-0`；
   - 右侧常驻图标精简为 4 个最高频按钮（例如：回复 / 标星 / 删除 / `more_vert` 更多），将其余翻译、转发、归档等操作收敛于已有的 `more_vert` 底部操作菜单（确保 360px 窄屏顶栏宽松不换行）。

---

### 3. QA 排雷与边缘场景清单
1. **状态复位与草稿防丢**：切换 `activeMail.id` 时同步清空 `quickReply`、重置 `textarea` 内联高度（`style.height = 'auto'`）并收起移动端快捷回复展开态；点击「展开完整信纸」后清空底部 `quickReply`。
2. **定时器清理防内存泄漏**：将 `MainInboxView.tsx:789` 的裸 `setTimeout(() => setReplyToast(null), 2600)` 改为 `useRef<number | null>` 管理并在组件卸载时 `clearTimeout`。
3. **极端邮箱头解析容错**：兼容空 `recipient` / `cc`、带中文显示名尖括号 `"张三 <a@b.com>"`、重复地址及大小写差异，严禁产生空字符串收件人芯片。
4. **零后端破坏**：本次完全复用现有 `ComposePrefill`、`onForwardEmail`（或新增语义别名回调）与 `onSendQuickReply`，不修改 Rust 后端或 SQLite 结构。

---

### 4. 改动文件范围
- `src/views/MainInboxView.tsx`（核心改动）
- `src/views/ComposeView.tsx`（如有需微调移动端回复引用光标默认落在顶部，使打开完整回复页时输入光标直接停在引用块最上方第 1 行）
- `src/App.tsx`（如需透传独立 `onReplyEmail` 回调或复用 `openCompose`）

### 5. 给施工 AI 的可直接复制指令
> 请严格参照本规格书及仓库根目录 `GEMINI.md` 施工，完整 Prompt 见本次架构师对话输出《AI Studio 施工专用 Prompt》。

---

## 功能规格书：README 真实页面截图与文档展示升级 (README Screenshots Spec)

### 1. 核心避坑清单（4 大红线）
1. **构建产物零污染（严禁存放于 `public/`）**：
   - `README.md` 引用的全部展示截图必须统一存放于 `docs/screenshots/` 目录。**严禁**放入 `public/`（否则 Vite 打包时会自动全量复制到 `dist/`，直接膨胀 Windows/macOS/Android 安装包体积）。
   - 顺手清理历史冗余：当前 `public/assets/aistudio/` 下存在 36 个未在源码（`src/` 与 `index.html`）中引用的调试图片与截图（合计约 3.7 MB），应在施工中核实零引用后一并清理，仅保留 `public/apple-touch-icon.png`、`public/favicon.png` 与 `src/assets/images/linenmail_app_icon_1796396538004.jpg`。
2. **隐私信息零泄露红线**：
   - 严禁直接把个人真实邮箱账号、真实邮件主题/正文、联系人信息、私密 AI 中转地址或本机用户名目录截进公开 GitHub 仓库的截图。
   - 截图必须基于仓库内置的脱敏演示数据 `src/data/demoFixtures.ts`（林晨曦、陈思远、苏婉清等虚拟场景数据；生产构建下经 `import.meta.env.DEV` 静态剔除，不进入安装包）截取 **100% 真实渲染界面**。
3. **杜绝裂图与第三方外链依赖**：
   - `README.md` 一律采用相对路径（`./docs/screenshots/<name>.png`）引用仓库内截图，禁止依赖第三方不稳定图床。
   - **铁律**：严禁在 `docs/screenshots/` 尚未真实写入对应 PNG 文件之前就在 `README.md` 中提前插入死链接，避免 GitHub 首页出现破损图片图标。
4. **体积与多主题阅读体验**：
   - 桌面端截图推荐视口 `1280×800` 或 `1440×900`，移动端截图推荐视口 `390×844`（2x DPR 或清晰 1x），单张图片建议压缩控制在 `≤ 300 KB` 以内；
   - GitHub README 排版兼顾桌面端与深色/浅色主题，推荐使用带柔和圆角视觉的 Markdown 表格或居中 HTML `<img src="./docs/screenshots/..." width="..." alt="..." />` 布局。

---

### 2. 核心页面截图清单（`docs/screenshots/`）
建议精选以下 **5 张** 覆盖桌面、写信 AI、特色通知、系统配置与移动端的真实界面截图：
1. `docs/screenshots/desktop-inbox.png` — **三栏桌面主界面**（收件箱列表 + 暖纸张阅读栏 + 侧边栏智能文件夹/标签）
2. `docs/screenshots/desktop-compose-ai.png` — **写信编辑与 AI 润色/翻译助手**（展示收件人芯片、正文编辑与 AI 辅助区）
3. `docs/screenshots/desktop-toast-styles.png` — **Windows 右下角 4 款新邮件弹窗样式**（集中展示 `FilterToastCard` 的素笺信封、急件封条、朱印请柬、极简微笺四种真实卡片渲染）
4. `docs/screenshots/desktop-settings.png` — **系统设置工作台**（展示自动过滤规则、自定义标签配色、AI 大模型、更新设置等核心配置）
5. `docs/screenshots/mobile-inbox.png` — **移动端 / Android 响应式收件箱界面**（390×844 窄屏视图与底部导航栏）

---

### 3. 可复现的真实页面截图方案（Dev-only 视图路由 + 自动化截屏脚本）
1. **前端开发态快捷入口（仅 `import.meta.env.DEV` 生效，生产打包 0 残留）**：
   - 在 `src/App.tsx` 开发预览模式（`import.meta.env.DEV && !mailService.isDesktop()`）下读取 URL 查询参数 `?demoView=`：
     - `inbox`：自动打开主收件箱并选中第一封示例邮件（`mail-1`）；
     - `compose`：自动进入写信页并预填一段脱敏商务回复示例；
     - `settings`：自动进入系统设置页面（支持可选 `&section=filters-section|labels-section|llm-section|sync-section|about-section` 滚动定位）；
     - `toast-showcase`：仅在 `DEV` 下渲染一个居中画板，横向/网格呈现 4 款真实 `FilterToastCard` 组件实例（`autoDismiss={false}`），便于一次截取高质量弹窗样式图。
   - **生产包安全验证**：上述逻辑必须完全包裹在 `import.meta.env.DEV` 条件分支内，确保 `npm run build` 打包后 `demoFixtures.ts` 依然被完整 tree-shake 剔除。
2. **自动化截屏脚本 (`scripts/capture-screenshots.mjs`)**：
   - 脚本启动 `npx vite --port 4173 --strictPort`，优先尝试探测本地可用的 Playwright 或系统 Chrome/Edge Headless，依次访问 `?demoView=inbox`、`compose`、`toast-showcase`、`settings`（桌面视口）与 `?demoView=inbox`（移动端 `390×844` 视口）截取高清 PNG 保存至 `docs/screenshots/`，结束后自动关闭临时进程。
   - 若执行环境（如部分网页端容器）未安装无头浏览器，脚本应打印明确的手动截屏操作指引并友好退出，不破坏正常开发/构建流程。

---

### 4. `README.md` 内容与真实截图同步升级要点
1. **新增「📸 界面预览（Screenshots）」板块**（置于标题简介之后、核心特性之前）：
   - 主图全宽展示 `desktop-inbox.png`；
   - 下方用 2×2 网格表格展示 `desktop-compose-ai.png`、`desktop-toast-styles.png`、`desktop-settings.png` 与 `mobile-inbox.png`（配合简短中文说明与宽度控制）。
2. **修正与同步已过时的文档说明**：
   - **技术栈修正**：将过时的 `native-tls` 更正为当前实际使用的 `rustls`（pure-Rust `ring`，零 OpenSSL 外部依赖）。
   - **能力清单同步**：补全「跨平台自动更新（SHA-256 校验 + 便携版无损自替换）」「Windows 右下角默认新邮件弹窗 + 过滤规则差异化样式」「个人标签自定义颜色与快捷键」等已落地功能。
   - **项目结构同步**：补全 `.github/workflows/release.yml`、`build-macos.yml`、`build-android.yml`、`src-tauri/src/updater.rs`、`src-tauri/src/carddav.rs` 等现有模块。

---

### 5. 给施工 AI 的可直接复制指令
> 请严格参照本规格书及仓库根目录 `GEMINI.md` 施工，完整 Prompt 见本次架构师对话输出《AI Studio 施工专用 Prompt》。

---

## 功能规格书：全端邮件回复体验重构 (Reply UX Overhaul Spec)

### 1. 现状根因定位（对照 PC / 手机端真实界面）
1. **手机端快捷回复联系人芯片高度暴涨，挤压输入框仅剩 2 行**
   - `src/index.css:180-192` 对移动端（`< 768px`）内所有未标注 `.linen-touch-compact` 的 `<button>` 强制设置了 `min-height: 44px; min-width: 44px`。
   - `src/views/MainInboxView.tsx:2385-2403` 中快捷回复收件人芯片的 `×` 关闭按钮（`w-5 h-5`）与 `+ 恢复收件人` 按钮**漏加了 `linen-touch-compact`**（对比 `RecipientAutocompleteInput.tsx:184` 已正确加了 `linen-touch-compact`），导致 `×` 被撑成 `44×44px` 巨型方块、整行芯片高近 `50px`。
   - 同时 `<textarea rows={2}>` 固定两行且不支持自动增高，底部操作栏按钮也各自占据 `44px`，整体压缩得无法舒适输入。
2. **PC 端与移动端缺乏显式的“完整写信页回复”入口，体验割裂**
   - `MainInboxView.tsx:1802-1846` 桌面阅读页顶栏只有「翻译邮件」和「转发」，**缺失「回复」与「回复全部」主操作按钮**。
   - 底部快捷框左下角“展开完整信纸”按钮（`MainInboxView.tsx:2431-2451`）误用了 `attach_file`（回形针）图标，用户误以为是加附件而找不到完整回复入口；且跳转 `ComposeView` 时**未附带原邮件引用正文**。
3. **移动端阅读页底部长期被大回复框占据 + 顶栏「返回」换行**
   - 手机端底部常驻展开整个快捷回复框，阅读长邮件时下半屏始终被占用约 35% 高度。
   - `MainInboxView.tsx:1645` 手机端顶栏「← 返回」缺少 `whitespace-nowrap shrink-0`，且右侧并排放置 6 个 `w-11`（264px）按钮，在 360px 窄屏上把「返回」挤成竖排两行。

---

### 2. 全端体验改造方案（纯前端重构，零后端 / SQLite 变更）

#### 一、统一完整回复构造器 (`handleReplyMail`)
在 `src/views/MainInboxView.tsx` 中新增与 `handleForwardMail` 对齐的 `handleReplyMail(mail, mode: 'reply' | 'reply-all', draftBody?: string)`：
1. **主题防重复**：检查 `REPLY_SUBJECT_RE`，无前缀时自动添加 `回复：`（或保留已有 `Re:` / `回复：`）。
2. **智能收件人 & 抄送计算（规避“回复给自己”边缘坑）**：
   - 构造当前用户自有邮箱集合（全部 `accounts` 邮箱 + `userEmail`，统一小写）。
   - `reply` 模式：正常收件箱邮件回复 `mail.email`；若是在「已发送 (`sent`)」文件夹回复自己发出的邮件，则从 `mail.recipient` 提取对方邮箱，避免回复给自己。
   - `reply-all` 模式：解析 `mail.email`、`mail.recipient`、`mail.cc`（兼容 `"姓名 <addr@domain.com>"` 与逗号/分号分隔），去重并剔除用户自己的所有已绑定邮箱；主收件人放入 `recipients`，其余参与者放入 `cc`。
3. **原邮件引用块与草稿无缝衔接**：
   - 自动在回复正文下方拼接规范引用块（`\n\n---------- 原始邮件 ----------\n发件人：...\n时间：...\n主题：...\n\n<原邮件纯文本正文>`）。
   - 若用户已在底部快捷框输入了一半内容（`draftBody`），无损保留在引用块最上方，跳转 `ComposeView` 后立即清空 `quickReply` 防止重复发送。

#### 二、PC 桌面端（`>= md`）双模式回复体验
1. **顶栏显式主入口**：在阅读页顶部工具栏「转发」按钮左侧新增：
   - **「回复」** 主按钮（图标 `reply`，直接打开完整 `ComposeView`）；
   - 当原邮件存在除自己与发件人外的其他收件人/抄送人时，同步显示 **「回复全部」**（图标 `reply_all`）。
2. **右键菜单与快捷键增强**：
   - 右键菜单保留「快捷回复 (`R`)」的同时新增「在完整信纸中回复 (`Shift + R`)」与「回复全部 (`A`)」（多参与者时）。
3. **底部快捷回复区升级（保留给一句话秒回，不再憋屈）**：
   - 收件人芯片严格单行紧凑（`linen-touch-compact`，高 ~26px）；
   - `<textarea>` 支持 **自适应增高 (`auto-grow`)**：默认 2–3 行，随内容平滑扩展至最高 `180px`（约 7 行）后再滚动，清空或切换邮件时自动复位高度；
   - 左下角替换误导性的回形针图标，明确放置 **「展开完整写信页」** 按钮（图标 `open_in_full`，带文字或清晰 tooltip），一键将当前已敲文字连同原邮件引用无缝带入完整 `ComposeView`。

#### 三、手机端（`< md`）轻盈折叠底栏 + 紧凑芯片 + 顶栏修复
1. **默认折叠底栏（把 ~90% 高度还给正文阅读）**：
   - 未展开快捷回复时，详情页底部仅保留一条约 `52–56px` 高的紧凑动作条：左侧提供轻巧的「快速回复…」输入触发条，右侧提供「回复」（直达全屏 `ComposeView`）与「转发」图标/按钮（含 `pb-safe` 底部安全区适配）。
2. **展开态紧凑快捷回复框**：
   - 点击「快速回复…」后展开紧凑回复面板并自动聚焦 `textarea`；
   - 顶部收件人行采用极简紧凑单行（总高度 `≤ 32px`）：收件人芯片的 `×` 按钮、`+ 恢复收件人` 以及右上角「展开全屏写信页 (`open_in_full`)」「收起 (`keyboard_arrow_down`)」均加上 `linen-touch-compact`，彻底杜绝 44px 膨胀；
   - 中间 `<textarea>` 初始 `rows={3}` 并支持 `auto-grow` 自动增高至 5–6 行，软键盘弹出时保障输入框与发送按钮清晰可见。
3. **全屏回复页体验**：点击「回复 / 回复全部」或快捷框右上角 `open_in_full` 后直接进入完整 `ComposeView`（收件人芯片已由 `RecipientAutocompleteInput.tsx:184` 的 `linen-touch-compact` 保证紧凑），提供大屏完整写作、加附件、加抄送、AI 润色与自动存草稿体验。
4. **修复手机端详情顶栏「返回」竖排换行 (`MainInboxView.tsx:1640-1758`)**：
   - 返回按钮添加 `whitespace-nowrap shrink-0`；
   - 右侧常驻图标精简为 4 个最高频按钮（例如：回复 / 标星 / 删除 / `more_vert` 更多），将其余翻译、转发、归档等操作收敛于已有的 `more_vert` 底部操作菜单（确保 360px 窄屏顶栏宽松不换行）。

---

### 3. QA 排雷与边缘场景清单
1. **状态复位与草稿防丢**：切换 `activeMail.id` 时同步清空 `quickReply`、重置 `textarea` 内联高度（`style.height = 'auto'`）并收起移动端快捷回复展开态；点击「展开完整信纸」后清空底部 `quickReply`。
2. **定时器清理防内存泄漏**：将 `MainInboxView.tsx:789` 的裸 `setTimeout(() => setReplyToast(null), 2600)` 改为 `useRef<number | null>` 管理并在组件卸载时 `clearTimeout`。
3. **极端邮箱头解析容错**：兼容空 `recipient` / `cc`、带中文显示名尖括号 `"张三 <a@b.com>"`、重复地址及大小写差异，严禁产生空字符串收件人芯片。
4. **零后端破坏**：本次完全复用现有 `ComposePrefill`、`onForwardEmail`（或新增语义别名回调）与 `onSendQuickReply`，不修改 Rust 后端或 SQLite 结构。

---

### 4. 改动文件范围
- `src/views/MainInboxView.tsx`（核心改动）
- `src/views/ComposeView.tsx`（如有需微调移动端回复引用光标默认落在顶部，使打开完整回复页时输入光标直接停在引用块最上方第 1 行）
- `src/App.tsx`（如需透传独立 `onReplyEmail` 回调或复用 `openCompose`）

### 5. 给施工 AI 的可直接复制指令
> 请严格参照本规格书及仓库根目录 `GEMINI.md` 施工，完整 Prompt 见本次架构师对话输出《AI Studio 施工专用 Prompt》。


---

## 功能规格书：自动化发版更新日志与 `latest.json` 联动机制 (Auto Release Notes Spec)

### 1. 现状根因定位（为什么 `v1.0.7` / `v1.0.8` / `v1.0.9` 的 Release 说明一模一样）
1. **安装包本身是最新的（无构建复用问题）**：经查 `v1.0.7` (`637b58c`)、`v1.0.8` (`d9f9cd5`)、`v1.0.9` (`0ae3ec1`) 指向不同提交，各版本 `latest.json` 中多平台安装包的字节大小与 `sha256` 均各不相同。
2. **Release 页面与自动更新弹窗正文停留在 `v1.0.7` 的根因**：
   - `v1.0.7`（`637b58c`）在仓库根目录新增静态文件 `RELEASE_NOTES.md`，随后 `.github/workflows/release.yml:67-69` 改为固定读取 `body_path: RELEASE_NOTES.md` 且关闭了 `generate_release_notes: false`；
   - `scripts/generate-latest-json.mjs:162-169` 同样固定读取根目录 `RELEASE_NOTES.md` 写入 `latest.json.notes`；
   - 由于打新 tag（`v1.0.8`、`v1.0.9`）前未手动改写 `RELEASE_NOTES.md`，导致 GitHub Release 页面正文与客户端自动更新弹窗持续展示 `v1.0.7` 的旧文案。

---

### 2. 根治方案：手写优先 + Tag 区间 Git 历史自动生成（双通道统一输出）

#### 一、新增脚本 `scripts/generate-release-notes.mjs`
负责为每次发版生成唯一且准确的版本更新日志（支持传入 `--version <semver>`、`--tag <vX.Y.Z>`、`--notes-file RELEASE_NOTES.md`、`--out build-release-notes.md`、`--repo <owner/repo>`）：
1. **模式 1 — 精确版本手写覆盖（最高优先级）**：
   - 读取 `RELEASE_NOTES.md`，仅当文件中明确标注了与当前发布版本一致的版本标记（支持以下任一种格式，忽略大小写与前导 `v`）：
     - 顶部注释标记：`<!-- version: 1.0.10 -->`
     - Markdown 版本标题：`## v1.0.10` 或 `## 素笺 LinenMail v1.0.10`
   - 确认匹配当前发版版本号时，直接采用 `RELEASE_NOTES.md` 内容（自动去除 `<!-- version: ... -->` 注释行），杜绝旧版本的静态文案被误用到新版本。
2. **模式 2 — 自动按 Git Tag 区间生成结构化中文日志（默认自动兜底）**：
   - 若 `RELEASE_NOTES.md` 不存在或标注的不是当前版本号，自动查询完整 Git 历史：
     - 列出全部 `v*` tag 并按 **真实 SemVer 数值三元组**（严禁字典序！）排序，精准定位严格小于当前版本的最大 tag（例如发 `v1.0.10` 时自动定位到 `v1.0.9`；首次发版无上一 tag 时回退取最近 20 条非合并提交）。
     - 执行 `git log <prevTag>..<currRef> --no-merges --pretty=format:%H%x1f%h%x1f%s` 获取区间内全部提交。
     - **智能降噪过滤**：自动忽略纯看守文档/流水线噪音提交（如 `^docs\(guard\):`、`^chore\(release\):`、`^Merge `），避免把 `docs(guard): update supervisor report` 刷屏到面向用户的更新日志中。
     - **Conventional Commits 分组排版**：
       - `### ✨ 新增功能`（`feat`）
       - `### 🐛 问题修复`（`fix`）
       - `### 🎨 体验优化与重构`（`refactor`、`perf`、`style`）
       - `### 📝 文档与工程维护`（其余有效提交如 `docs`、`chore`、`ci`、`build`）
       - 保留简洁可读描述并在行尾附带短哈希 `(<shortHash>)`；若过滤后为空则回退展示未过滤的原始 commit（最多 10 条），保证正文永不为空。
     - **统一附加固定尾注**：
       - 固定追加「### 📦 安装包说明」（Windows NSIS / 便携版、macOS Universal、Android ARM64 说明）；
       - 存在 `<prevTag>` 时末尾追加 GitHub 完整对比链接：`完整变更对比：https://github.com/<repo>/compare/<prevTag>...<currTag>`。

#### 二、改造 `.github/workflows/release.yml`（避开 2 个高危 CI 坑）
1. **必避大坑 1 — `actions/checkout@v4` 必须配置 `fetch-depth: 0`**：
   - 默认 `fetch-depth: 1` 仅浅克隆 1 条提交，会导致查不到历史 tag 与区间 commit！必须在 `publish-release` job 的 `Checkout repository` 步骤显式添加 `fetch-depth: 0`。
2. **必避大坑 2 — 生成的临时日志严禁放入 `release-assets/`**：
   - 发布步骤使用 `files: release-assets/*`，若放进 `release-assets/` 会被误上传为 Release 下载附件！
   - 必须输出到仓库根目录临时文件 `build-release-notes.md`（并加入 `.gitignore`），随后**同时喂给两个下游**：
     - `node scripts/generate-release-notes.mjs --out build-release-notes.md`
     - `node scripts/generate-latest-json.mjs --dir release-assets --out release-assets/latest.json --notes-file build-release-notes.md --strict`
     - `softprops/action-gh-release@v2` 使用 `body_path: build-release-notes.md`（保持 `generate_release_notes: false` 避免重复拼接）。
   - 确保 **GitHub Release 页面正文** 与 **客户端自动更新弹窗（`latest.json.notes`）** 100% 同步、每发一版自动更新！

#### 三、更新 `RELEASE_NOTES.md` 版本标记
- 在 `RELEASE_NOTES.md` 首行添加 `<!-- version: 1.0.7 -->`（明确标记现有文案归属 `v1.0.7`），并附加简短维护说明：日常发版无需修改该文件，CI 自动按 tag 区间生成日志；大版本如需手写精编公告，只需将首行改为对应 `<!-- version: x.y.z -->` 即可覆盖。

---

### 3. QA 排雷与边缘场景清单
1. **跨平台安全调用 Git**：`scripts/generate-release-notes.mjs` 统一使用 `execFileSync('git', [...], { encoding: 'utf8' })`（避免 shell 注入与 Windows 引号转义问题），命令失败时优雅降级不中断发版。
2. **SemVer 排序避坑**：解析 `vX.Y.Z` 数值三元组对比大小（防止字典序下 `v1.0.10 < v1.0.9`）。
3. **`workflow_dispatch` 手动触发兼容**：非 `refs/tags/v*` 触发时，`currRef` 回退为 `HEAD`，选取仓库内最新 `v*` tag 作为基准对比生成预览日志，不崩溃退出。
4. **零应用代码与零后端影响**：严禁修改 `src/` 与 `src-tauri/` 下的任何文件。

---

### 4. 改动文件范围
- `scripts/generate-release-notes.mjs`（新增）
- `.github/workflows/release.yml`（启用 `fetch-depth: 0` 并串联动态日志生成）
- `RELEASE_NOTES.md`（补充 `<!-- version: 1.0.7 -->` 标记，防止继续误用于后续版本）
- `.gitignore`（忽略临时生成的 `build-release-notes.md`）

### 5. 给施工 AI 的可直接复制指令
> 请严格参照本规格书及仓库根目录 `GEMINI.md` 施工，完整 Prompt 见本次架构师对话输出《AI Studio 施工专用 Prompt》。


---

## 功能规格书：自动更新后台周期检查、唤醒补查与防缓存优化 (Auto Update Periodic Check Spec)

### 1. 现状根因定位（为什么发布 `v1.0.9` 后挂机 1 小时未收到新版本提醒）
1. **一次性定时器缺陷（核心根因）**：
   - `src/App.tsx:250-271` 仅使用 `window.setTimeout(..., 8000)` 在应用启动 8 秒后静默检查 **1 次**，此后无任何后台周期轮询或窗口激活补查机制。
   - LinenMail 为托盘常驻邮件客户端，若用户在 `v1.0.9` 发布前已启动 `v1.0.8` 并一直挂机，或开机第 8 秒因网络未就绪/超时被 `.catch(() => {})` 静默吞掉，客户端在整个生命周期内都不会再主动检测新版本。
2. **React StrictMode 误杀启动检查的隐患**：
   - `src/App.tsx:252-253` 在 `useEffect` 内将 `startupUpdateCheckRanRef.current = true` 且未在 cleanup 中重置，在开发态 StrictMode 双挂载下第一次 timer 被清除、第二次直接被 ref 拦截跳过。
3. **缺少“上次检查时间”与后台结果联动**：
   - `SystemSettingsView.tsx` 仅展示 `当前已是最新版本 (vX.Y.Z)` 而无上次检查时间；且 `App.tsx` 后台自动检查返回「无更新」时未记录 `lastUpdateCheckAt`，用户难以分辨看到的是 1 小时前的旧状态还是刚查过的最新状态。
4. **HTTP 清单请求缺少无缓存头**：
   - `src-tauri/src/updater.rs:563-575` 的 `fetch_manifest` 未携带 `Cache-Control: no-cache` / `Pragma: no-cache` 请求头，在系统代理或部分国内反代/镜像节点下可能返回过期缓存的 `latest.json`。

---

### 2. 升级方案（向后兼容，零 SQLite Schema 变更）

#### 一、前端常驻后台定时调度 + 休眠/切回补查（`src/App.tsx`）
1. **统一更新检查执行器 (`runUpdateCheck`)**：
   - 使用 `updateCheckInFlightRef` 防止后台定时、切回补查与手动检查并发重入；
   - 记录 `lastUpdateCheckAtRef`（时间戳 ms）与状态 `lastUpdateCheckAt: number | null`，每次检查成功（无论是否有更新）均更新检查时间；
   - 当发现新版本（`res.hasUpdate === true`）：
     - 自动静默检查模式下尊重 `skippedUpdateVersion`（若等于已跳过版本则不弹横幅，但仍更新状态供设置页查阅）；
     - 检测到新版本时立即 `setAvailableUpdate(res)` 与 `setUpdateBannerDismissed(false)` 展示顶部非侵入式升级横幅。
2. **三段式自动检查触发策略**（均受 `systemSettings.autoCheckUpdates !== false` 与 `mailService.isDesktop()` 门控）：
   - **首次检查**：应用启动 **8 秒后**执行首次静默检查；若本次因网络异常/超时失败，自动安排 **1 次 5 分钟后退避重试**（彻底解决开机未连网漏检问题）。
   - **后台周期轮询**：每 **2 小时**（`2 * 60 * 60 * 1000` ms）在后台静默检查一次（桌面常驻挂机不漏新版本）。
   - **窗口激活/唤醒防抖补查**：监听 `window` 的 `focus` 与 `document` 的 `visibilitychange`（切回可见时），若距上次检查（`lastUpdateCheckAtRef`）已超过 **30 分钟**（`30 * 60 * 1000` ms），延迟 1.5 秒自动补查一次（完美覆盖电脑睡眠唤醒、托盘长时间最小化后重新打开的场景）。
3. **彻底修复 StrictMode 定时器清理**：
   - 移除有缺陷的 `startupUpdateCheckRanRef` 拦截；所有 `setTimeout` / `setInterval` 及 `focus`/`visibilitychange` 监听均在 `useEffect` cleanup 中完整卸载清理，避免内存泄漏与 StrictMode 丢定时器。
4. **同步状态至设置页**：
   - 将 `lastUpdateCheckAt` 与 `lastUpdateCheckResult`（或合并后的最新 `UpdateCheckResult`）透传给 `SystemSettingsView`，同时当用户在设置页手动点击「立即检查更新」成功后，反向同步更新 `App.tsx` 的 `lastUpdateCheckAt`（避免刚手动查完又触发自动补查）。

#### 二、设置页文案与状态清晰化（`src/views/SystemSettingsView.tsx`）
1. **开关文案准确化**：
   - 标题改为：**「自动静默检查更新」**；
   - 说明文案改为：**「启动 8 秒后检查，并在后台每 2 小时及重新回到应用时（距上次超过 30 分钟）静默检查新版本，发现新版后以非侵入式横幅提醒」**。
2. **状态栏展示上次检查时间**：
   - 在 `当前已是最新版本 (vX.Y.Z)` 或新版本提示卡片中，补充显示 `上次检查：HH:mm`（如今天检查过则显示 `今天 HH:mm`，跨天显示 `MM-DD HH:mm`），让用户一眼确认检查新鲜度。

#### 三、Rust 后端清单防缓存头（`src-tauri/src/updater.rs`）
1. 在 `fetch_manifest`（第 563–575 行）发送 `GET` 请求时附带标准无缓存请求头：
   - `Cache-Control: no-cache, no-store, max-age=0`
   - `Pragma: no-cache`
2. 保持既有 `validate_mirror_url` / `validate_download_url` 安全白名单、10 秒超时与镜像失败自动回退 GitHub 官方源逻辑不变，严禁引入 `.unwrap()` / `.expect()`。

---

### 3. QA 排雷与边缘场景清单
1. **开关即时生效**：当用户在设置中关闭「自动静默检查更新」时，后续周期轮询与窗口唤醒补查立即停止；重新开启时恢复调度，但不触发死循环请求。
2. **休眠/托盘常驻防风暴**：`focus` 与 `visibilitychange` 往往会连续触发，必须依靠 `updateCheckInFlightRef` + 30 分钟冷却门控确保绝不重复并发请求 GitHub。
3. **无网络/代理异常零打扰**：后台静默检查与 5 分钟重试失败时仅静默忽略，绝不弹出错误弹窗打扰用户阅读邮件；仅手动点击「立即检查更新」时展示清晰报错。
4. **零数据库与 IPC 契约破坏**：不修改 `db.rs`、`models.rs`、`commands.rs` 的 IPC 签名，前端与后端 100% 向后兼容。

---

### 4. 改动文件范围
- `src/App.tsx`（后台周期轮询、失败 5 分钟重试、窗口唤醒 30 分钟防抖补查、修复 StrictMode 定时器清理、透传 `lastUpdateCheckAt`）
- `src/views/SystemSettingsView.tsx`（清晰化开关说明文案、展示「上次检查时间」、与 `App.tsx` 同步手动检查时间）
- `src-tauri/src/updater.rs`（`fetch_manifest` 增加 `Cache-Control` / `Pragma` 无缓存请求头）

### 5. 给施工 AI 的可直接复制指令
> 请严格参照本规格书及仓库根目录 `GEMINI.md` 施工，完整 Prompt 见本次架构师对话输出《AI Studio 施工专用 Prompt》。


---

## 功能规格书：全端新版本提示条「素笺」纸感视觉重构 (Update Banner UX Polish Spec)

### 1. 现状问题定位（对照手机端实拍截图）
1. **配色严重割裂**：`src/App.tsx:1703` 使用了 `bg-light-secondary-container/75`（荧光薄荷绿通栏色块），与「素笺」全站暖亚麻纸色（`#FFF8F6` / `#FFFDFC`）和胡桃木棕（`bg-light-primary`）视觉体系冲突明显，像突兀的外部广告条。
2. **手机端高度暴涨至 ~110px 且强制折两行**：
   - `src/App.tsx:1714-1734` 的「立即更新 / 稍后提醒 / 跳过此版本」三个按钮全部**漏加 `linen-touch-compact`**，触发 `src/index.css:180-192` 的移动端 `< 768px` 全局 `min-height: 44px; min-width: 44px` 规则，被撑成 3 个巨型药丸按钮并被迫折到第二行。
3. **安全区与顶部卡片割裂**：
   - `updateBannerElement` 挂载在 `src/App.tsx:2066`（内容安全区容器之外），缺乏 `env(safe-area-inset-top)` 保护，通栏紧贴状态栏下方，同时又与下方自带 `pt-[calc(0.625rem+env(safe-area-inset-top,0px))]` 的 `AppHeader` 容器产生双重顶距与视觉断层。
4. **沉浸场景打扰**：手机端打开邮件全屏阅读（`mobileDetailOpen`）或全屏写信（`compose`）时仍常驻显示，挤压宝贵竖屏空间。

---

### 2. 重构方案（纯前端 UI 升级，零后端 / SQLite 变更）

#### 一、抽离独立组件 `src/components/UpdateNoticeBanner.tsx`
将原内联在 `src/App.tsx:1699-1737` 的横幅抽离为独立轻量组件，统一全端「素笺」暖纸张美学：
- **统一暖纸张材质（彻底移除荧光薄荷绿）**：
  - 表面背景：`bg-gradient-to-r from-[#FFF6EC] via-[#FFFBF7] to-[#FFF4E8]`（或 `bg-light-surface-container-lowest` 叠加暖杏底色）
  - 精致细边：`border border-light-primary/20`
  - 柔和浮影：`shadow-[0_6px_20px_-6px_rgba(139,69,19,0.12)]`
  - 圆角卡片形态：`rounded-2xl md:rounded-xl`（与下方 `AppHeader` 的卡片语言浑然一体）
- **手机端（`< md`）极简单行悬浮胶囊（总高严格控制在 `44–48px`，360px 窄屏 100% 不折行）**：
  - 容器：`flex md:hidden items-center justify-between gap-2 px-3 py-2`
  - 左侧：柔和暖棕圆角小图标（`w-7 h-7 rounded-lg bg-light-primary/12 text-light-primary`，图标 `system_update` 或 `auto_awesome`）+ 单行紧凑标题 `新版本 v{latestVersion}`（`font-label text-label-md font-medium text-light-on-surface truncate`）。
  - 右侧（`flex items-center gap-1.5 shrink-0`，**每个按钮必须显式添加 `linen-touch-compact`**）：
    1. **主操作「更新」**：`linen-touch-compact h-7 px-3 rounded-full bg-light-primary text-light-on-primary active:bg-light-primary-container font-label text-label-sm font-medium whitespace-nowrap`；
    2. **弱操作「跳过」**：`linen-touch-compact h-7 px-2 rounded-full text-light-on-surface-variant active:bg-light-surface-container font-label text-label-sm whitespace-nowrap`（触发跳过此版本）；
    3. **关闭按钮 `×`**：`linen-touch-compact w-7 h-7 rounded-full inline-flex items-center justify-center text-light-on-surface-variant active:bg-light-surface-container`（`aria-label="稍后提醒"`，点击关闭本次横幅）。
  - 宽度校验（360px 极限窄屏）：可用宽 `312px`；左侧 `~124px` + 右侧 `~128px` = `~252px`，留白充裕，绝不换行、绝不膨胀。
- **桌面端（`>= md`）纤细纸感提示胶囊（单行高 `40–44px`）**：
  - 容器：`hidden md:flex items-center justify-between gap-3 px-4 py-2`
  - 左侧：暖棕圆角徽章图标 + `发现素笺新版本 v{latestVersion}` + 轻量说明标签（如 `新功能与体验优化`，`< lg` 可隐藏防挤）；
  - 右侧（单行 `shrink-0`）：`立即更新`（暖棕实心胶囊） + `稍后提醒`（轻量浅底按钮 `bg-light-surface-container-low hover:bg-light-surface-container`） + `跳过此版本`（弱文字按钮） + 精致关闭 `×`。

#### 二、挂载位置与安全区修复（`src/App.tsx`）
1. **主工作区路由（`inbox` / `drafts` / `contacts`）**：
   - 将 `<UpdateNoticeBanner />` 移入已有 `px-3 pt-[calc(0.625rem+env(safe-area-inset-top,0px))] md:px-6 ... gap-2.5 md:gap-3` 的主内容容器内部、置于 `<AppHeader />` 正上方；
   - 如此在手机端它与 `AppHeader` 左右完美对齐、共享唯一一份顶部 `safe-area-inset-top` 安全留白（彻底消除状态栏穿透与双重顶距）。
   - **移动端读信免打扰**：当 `mobileDetailOpen === true` 时，手机端自动隐藏该胶囊（`mobileDetailOpen ? 'hidden md:block shrink-0' : 'shrink-0'`），把全部空间留给阅读与回复。
2. **写信页（`compose`）与账户设置页（`account-settings`）**：
   - 写信页手机端（`< md`）默认隐藏更新横幅以保持沉浸式写作（`hidden md:block px-6 pt-2`），桌面端在顶部居中对齐展示，点击仍正常触发草稿保护确认框；
   - 账户设置页保留展示，外层做好 `px-3 pt-[calc(0.5rem+env(safe-area-inset-top,0px))] md:px-6 md:pt-2` 边距对齐，杜绝贴边与状态栏重叠。

---

### 3. QA 排雷与边缘场景清单
1. **触控规则免疫**：组件内所有 `<button>` 必须带有 `linen-touch-compact`，防止在 `< 768px` 下被 `src/index.css` 强行撑成 44px 高块。
2. **长版本号不撑爆**：极端带预发布后缀版本号（如 `v1.10.0-beta.1`）在 360px 屏下由左侧容器 `min-w-0` + 文案 `truncate` 自动省略，绝不把右侧「更新 / 跳过 / ×」挤出屏幕。
3. **无障碍与反馈完整**：所有图标按钮保留 `aria-label`、`title`、键盘 `focus-visible` 焦点环与移动端 `active:` 按压态。
4. **零逻辑破坏**：复用既有 `handleTriggerUpdateFromBanner`、`handleSkipAvailableUpdate`、`setUpdateBannerDismissed(true)` 与 `composeUpdateConfirmDialog`，不修改任何 Rust 或 IPC 代码。

---

### 4. 改动文件范围
- `src/components/UpdateNoticeBanner.tsx`（新增独立美观组件）
- `src/App.tsx`（替换原内联 `updateBannerElement`，调整挂载位置与移动端读信/写信免打扰与安全区对齐）

### 5. 给施工 AI 的可直接复制指令
> 请严格参照本规格书及仓库根目录 `GEMINI.md` 施工，完整 Prompt 见本次架构师对话输出《AI Studio 施工专用 Prompt》。


---

## 功能规格书：CI/CD 触发治理、轻重分层与发版抗脆弱优化 (CI/CD Pipeline Governance Spec)

### 1. 现状痛点与隐患定位
1. **每次提交文档均触发三端重型编译（极度浪费额度并加剧 Runner 排队）**：
   - `.github/workflows/build-windows.yml`、`build-macos.yml`、`build-android.yml` 均配置了 `on: push: branches: [main, master]` 且**没有任何 `paths-ignore` 或 `concurrency` 控制**。
   - 每次提交 `docs/REVIEW_REPORT.md`、`docs/ROADMAP.md`、`README.md`、`.agent/` 等纯文档文件，都会同时触发一轮 Windows + macOS + Android 全量 Rust/Tauri 打包（macOS 分钟消耗倍率高且极易排队失败，如 `v1.1.0` 发版时遭遇 `The job was not acquired by Runner of type hosted`）。
2. **过时 Actions 与 Node.js 20 弃用警告**：
   - 当前工作流仍使用 `actions/checkout@v4`、`actions/setup-node@v4`、`actions/setup-java@v4`、`actions/upload-artifact@v4`、`actions/download-artifact@v4`、`gradle/actions/setup-gradle@v4`，GitHub Actions 已明确发出 Node.js 20 强制迁移与 `setup-java@v4` 弃用告警。
3. **缺少超时保护与手动应急降级能力**：
   - 三端构建 job 均未设置 `timeout-minutes`；`workflow_dispatch` 手动联调测试包时，若某单一平台（如 macOS）遇 GitHub Runner 故障，无法先汇总其余平台产物进行测试。

---

### 2. 架构升级方案（轻重分层 + 0 无效构建）

#### 一、三端重型打包工作流转为「按需 / 发版触发」
修改 `.github/workflows/build-windows.yml`、`.github/workflows/build-macos.yml`、`.github/workflows/build-android.yml`：
1. **移除 `push: branches: [main, master]` 自动触发**，仅保留：
   ```yaml
   on:
     workflow_call:
     workflow_dispatch:
   ```
   - 正式发版：推送 `v*` tag 时由 `release.yml` 通过 `workflow_call` 统一调度三端并发打包；
   - 平时测包：随时可在 GitHub Actions 页面点击对应工作流的 `Run workflow`（`workflow_dispatch`）单端按需打包。
2. **补充超时与防挂死保护**：三个 job 均新增 `timeout-minutes: 45`。
3. **升级全部核心 Actions 至已验证稳定的 `@v5`（Node 24 原生兼容，消除弃用警告）**：
   - `actions/checkout@v5`
   - `actions/setup-node@v5`
   - `actions/setup-java@v5`
   - `actions/upload-artifact@v5`
   - `actions/download-artifact@v5`
   - `gradle/actions/setup-gradle@v5`

#### 二、新增超轻量日常质检工作流 `.github/workflows/ci-check.yml`
替代原先在 `push main` 上跑 20 分钟三端打包的笨重做法，每次真正改动代码时在 `ubuntu-latest` 上 1 分钟完成快速验收：
1. **精准路径过滤（改文档 0 触发）**：
   ```yaml
   on:
     push:
       branches: [main, master]
       paths-ignore:
         - 'docs/**'
         - '.agent/**'
         - '**/*.md'
         - 'LICENSE'
         - '.gitignore'
     pull_request:
       branches: [main, master]
       paths-ignore:
         - 'docs/**'
         - '.agent/**'
         - '**/*.md'
         - 'LICENSE'
         - '.gitignore'
   ```
2. **并发自动取消旧任务**：
   ```yaml
   concurrency:
     group: ci-check-${{ github.ref }}
     cancel-in-progress: true
   ```
3. **质检步骤（注意仓库无 `package-lock.json`，必须使用 `npm install` 严禁写 `npm ci`！）**：
   - `actions/checkout@v5` + `actions/setup-node@v5`（`node-version: 22`）
   - `npm install`
   - `npm run lint`（TypeScript 零错误检查）
   - `npm run build`（前端生产构建检查，同时校验 `dist/assets/aistudio` 不存在、防止历史垃圾图回流）
   - `node --check` 批量语法校验 `scripts/` 下的全部 `.mjs` 工具脚本（`sync-version.mjs`、`generate-latest-json.mjs`、`generate-release-notes.mjs`、`patch-android-project.mjs`、`capture-screenshots.mjs`）
   - 设置 `timeout-minutes: 15`。

#### 三、增强统一发版流水线 `.github/workflows/release.yml`
1. **同步升级 Actions 至 `@v5`**（`actions/checkout@v5`、`actions/setup-node@v5`、`actions/download-artifact@v5`、`actions/upload-artifact@v5`），保留 `fetch-depth: 0` 与 `build-release-notes.md` 动态日志联动。
2. **新增 `workflow_dispatch` 可选应急测试参数 `allow_partial`（boolean，默认 `false`）**：
   - **正常 `push` `v*` tag 发版（严格模式）**：`publish-release` 仍要求 `needs: [build-windows, build-macos, build-android]` 全部成功且调用 `generate-latest-json.mjs ... --strict`，确保对外正式发布的 `Latest` 永远四渠道齐全、绝不缺平台。
   - **手动 `workflow_dispatch` 且勾选 `allow_partial: true`（应急测包模式）**：`publish-release` 放行部分成功场景（`if: success() || (github.event_name == 'workflow_dispatch' && inputs.allow_partial == true && (needs.build-windows.result == 'success' || needs.build-macos.result == 'success' || needs.build-android.result == 'success'))`），下载产物时容错并省略 `--strict`，仅上传合并后的 `latest.json` Artifact 供维护者下载自测（`action-gh-release` 仍严格受 `if: startsWith(github.ref, 'refs/tags/v')` 守卫，**绝不污染线上 Release**）。
3. **为 `publish-release` 增加 `timeout-minutes: 15`**。

---

### 3. QA 排雷与边缘场景清单
1. **严禁使用 `npm ci`**：本仓库未提交 `package-lock.json`，任何工作流写成 `npm ci` 都会立即失败，必须统一使用 `npm install`。
2. **严禁破坏 `workflow_call` 传递与 `secrets: inherit`**：`release.yml` 调用 `build-android.yml` 必须保留 `secrets: inherit`（用于 Android APK 签名密钥）。
3. **发版 tag 绝不自动取消**：`release.yml` 不应设置 `cancel-in-progress: true`，防止连续打 tag 时意外中断正在发版的任务。
4. **Action 版本真实性**：全部升级的 `@v5` 版本均已实测确认为 GitHub 官方已发布稳定 tag，且兼容 `merge-multiple: true`、`retention-days` 等既有入参。
5. **零应用代码与零后端变更**：本次严格只改 `.github/workflows/` 下的 YAML 文件，严禁改动 `src/`、`src-tauri/` 与 `scripts/`。

---

### 4. 改动文件范围
- `.github/workflows/build-windows.yml`（移除 `push main` 自动打包、加 `timeout-minutes: 45`、升级 Actions 至 `@v5`）
- `.github/workflows/build-macos.yml`（移除 `push main` 自动打包、加 `timeout-minutes: 45`、升级 Actions 至 `@v5`）
- `.github/workflows/build-android.yml`（移除 `push main` 自动打包、加 `timeout-minutes: 45`、升级 Actions 至 `@v5`）
- `.github/workflows/release.yml`（升级 Actions 至 `@v5`、增加 `workflow_dispatch` 的 `allow_partial` 测试容错开关与 `timeout-minutes: 15`）
- `.github/workflows/ci-check.yml`（新增 1 分钟轻量前端 & 脚本质检工作流，带 `paths-ignore` 跳过文档提交）

### 5. 给施工 AI 的可直接复制指令
> 请严格参照本规格书及仓库根目录 `GEMINI.md` 施工，完整 Prompt 见本次架构师对话输出《AI Studio 施工专用 Prompt》。


---

## 功能规格书：软件更新说明安全 Markdown 渲染器 (Release Notes Markdown Renderer Spec)

### 1. 现状痛点与安全红线
1. **现状问题**：`src/views/SystemSettingsView.tsx:2198-2202` 直接以 `whitespace-pre-wrap` 纯文本渲染 `updateResult.notes`，导致 GitHub Release / `latest.json` 中的 `##`、`###`、`- **scope**：`、`` `*-setup.exe` `` 以及 `https://github.com/.../compare/...` 原样裸露，观感粗糙。
2. **核心安全红线（绝对零 XSS 注入）**：
   - `updateResult.notes` 来自远程网络（GitHub 或用户配置的第三方镜像 `latest.json`）；
   - **严禁使用 `dangerouslySetInnerHTML`**，**严禁引入重型第三方富文本/HTML 解析库**，必须通过纯 React JSX 节点树渲染，天然利用 React 文本转义杜绝一切 XSS 风险。
3. **Tauri WebView 外链安全红线**：
   - 严禁直接使用未拦截的 `<a href="...">` 导致 Tauri WebView 整页跳转白屏或执行 `javascript:` / `data:` 协议；
   - Markdown 中的链接点击必须统一走 `onOpenLink(url)`（由 `SystemSettingsView` 接入已有的 `mailService.openReleasePage(url)`，经 Rust 后端 `validate_release_page_url` 白名单校验后在系统浏览器打开；非白名单链接报错优雅提示或仅做纯文本展示）。

---

### 2. 实现方案（零依赖纯 React 安全渲染器）

#### 一、新增独立组件 `src/components/ReleaseNotesMarkdown.tsx`
编写轻量、零外部依赖的纯 React Markdown 渲染组件（`interface ReleaseNotesMarkdownProps { content: string; onOpenLink?: (url: string) => void }`）：
1. **输入清洗**：先剥离首尾空白与残留 HTML 注释（`<!-- ... -->`），统一换行符 `\r\n` → `\n`。
2. **块级语法解析（逐行状态机，零正则回溯风险）**：
   - **标题**：支持 `#` / `##` / `###` / `####`：
     - `#` / `##`：`font-headline text-title-sm font-semibold text-light-on-surface`（首块无多余上边距，后续块带清晰段前距）；
     - `###` / `####`：`font-title text-label-lg font-semibold text-light-primary`（暖棕小标题，清晰区分「✨ 新增功能 / 🐛 问题修复 / 🎨 体验优化与重构 / 📦 安装包说明」）。
   - **无序列表**（`- ` / `* ` / `+ `，支持缩进子项）与 **有序列表**（`1. `）：
     - 使用语义 `<ul>` / `<ol>`，带柔和暖棕圆点或等宽数字序标与优雅行距。
   - **围栏代码块**（```` ``` ````）：
     - 渲染为浅暖底等宽圆角 `<pre><code>` 块（`overflow-x-auto bg-light-surface-container-low rounded-lg p-2.5 font-mono text-[11px]`）。
   - **引用块（`> `）** 与 **水平分割线（`---` / `***`）**。
   - **普通段落**：连续非空普通行合并为 `<p>`，保持舒适行高 `leading-relaxed`。
3. **行内语法解析（单次线性扫描，输出 `React.ReactNode[]`）**：
   - **行内代码**：`` `code` `` → `font-mono text-[11px] bg-light-surface-container-low text-light-primary px-1.5 py-0.5 rounded border border-light-outline-variant/25`
   - **加粗**：`**bold**` / `__bold__` → `<strong className="font-semibold text-light-on-surface">`
   - **斜体**：`*italic*` → `<em className="italic">`
   - **删除线**：`~~strike~~` → `<del className="line-through opacity-75">`
   - **链接**：支持 `[label](https://...)` 以及裸链接 `https://...` / `http://...`（自动剔除末尾中文/英文句号括号等标点干扰）：
     - 仅允许 `https://` 或 `http://` 协议；
     - 渲染为行内按钮（`<button type="button" onClick={() => onOpenLink?.(url)} className="linen-touch-compact inline text-left text-light-primary underline decoration-light-primary/40 hover:decoration-light-primary break-all cursor-pointer">`），**必须带 `linen-touch-compact`** 防止手机端行内链接被撑成 `44px` 巨型空行！
     - 若未传入 `onOpenLink`，退化为只读强调文本，绝不直接导航 WebView。

#### 二、接入系统设置更新卡片（`src/views/SystemSettingsView.tsx`）
1. 替换 `src/views/SystemSettingsView.tsx:2198-2202` 的纯文本 `<div>{updateResult.notes}</div>` 为：
   ```tsx
   {updateResult.notes && (
     <div className="rounded-xl bg-light-surface-container-lowest border border-light-outline-variant/25 px-4 py-3.5 max-h-64 overflow-y-auto">
       <ReleaseNotesMarkdown
         content={updateResult.notes}
         onOpenLink={handleOpenReleaseNoteLink}
       />
     </div>
   )}
   ```
2. 新增 `handleOpenReleaseNoteLink(url: string)`：
   - 调用 `mailService.openReleasePage(url)` 在系统默认浏览器安全打开（复用到 Rust 后端白名单核验）；
   - 捕获非白名单或打开失败错误，通过现有 `setUpdateError` 或轻量提示优雅反馈，绝不产生未捕获 Promise 拒绝。

---

### 3. QA 排雷与边缘场景清单
1. **零 XSS 验证**：若 `notes` 包含 `<script>alert(1)</script>`、`<img src=x onerror=alert(1)>`、`[点我](javascript:alert(1))`，全部安全转义为普通纯文本，零脚本执行、零可点击非法协议链接。
2. **移动端行内链接不撑高**：所有行内链接 `<button>` 必须带 `linen-touch-compact`，避免触碰 `src/index.css:180-192` 的 `< 768px` `min-height: 44px` 规则。
3. **极端格式容错**：未闭合的 `` ` ``、`**`、```` ``` ```` 或超长无空格 URL（如 `compare/v1.0.9...v1.1.1`）不导致死循环、不崩溃且通过 `break-words` / `break-all` 避免横向撑爆卡片。
4. **零后端与零依赖变更**：不新增 `package.json` 依赖，不修改 Rust 后端或 SQLite。

---

### 4. 改动文件范围
- `src/components/ReleaseNotesMarkdown.tsx`（新增零依赖纯 React 安全 Markdown 渲染器）
- `src/views/SystemSettingsView.tsx`（接入 `ReleaseNotesMarkdown` 与安全外链回调）

### 5. 给施工 AI 的可直接复制指令
> 请严格参照本规格书及仓库根目录 `GEMINI.md` 施工，完整 Prompt 见本次架构师对话输出《AI Studio 施工专用 Prompt》。


---

## 功能规格书：Android 应用内直下 APK（SHA-256 校验）与原生安装器一键唤起 (Android In-App APK Update Spec)

### 1. 现状原因定位（为什么目前 Android 跳转到浏览器下载）
1. Rust 后端 `src-tauri/src/updater.rs` 的 `download_update_package_async` 已经完整支持全平台流式下载、镜像加速与 GitHub 回退、进度事件推送与 SHA-256 强制校验，但首版为了跳过 Android 原生 `FileProvider` 与 `REQUEST_INSTALL_PACKAGES` 适配：
   - `src-tauri/src/updater.rs:1069-1089` 的 `#[cfg(target_os = "android")]` 直接返回 `action: "open_url"`；
   - `src/views/SystemSettingsView.tsx:2257-2268` 将 `android-arm64` 分支硬编码为「前往下载新版 APK」并跳系统浏览器。
2. 目标体验：让 Android 端与 Windows 端一样，支持 **App 内直接下载 APK（实时进度条 + 可取消 + 镜像加速/回退 + 强制 SHA-256 校验）→ 一键唤起 Android 系统原生 APK 安装器覆盖升级**（首次自动引导开启「允许安装未知应用」权限并在返回 App 后自动续装），同时保留「手动下载（GitHub Release）」作为极端 ROM 兜底。

---

### 2. 全链路架构设计（零引入第三方不稳定 Tauri 插件，复用现有补丁体系）

#### 一、前后端 IPC 契约最小化兼容扩展
1. **`src-tauri/src/models.rs`**：在 `InstallUpdateResult` 新增可选字段（100% 向后兼容）：
   ```rust
   #[serde(default, skip_serializing_if = "Option::is_none")]
   pub file_path: Option<String>,
   ```
2. **`src/types/mail.ts`**：
   - `InstallUpdateResult.action` 联合类型补充 `'install_android_apk'`；
   - 新增可选字段 `filePath?: string | null`。
3. **所有既有 `InstallUpdateResult` 构造处**（Windows NSIS / Windows 便携版 / macOS DMG / 非三端兜底）均补齐 `file_path: None`。

#### 二、Rust 后端统一校验与返回受信任 APK 路径（`src-tauri/src/updater.rs`）
1. **放开 `resolve_confined_update_file` 为全平台共用**（移除 `#[cfg(desktop)]` 限制）：保证 Android 与桌面端享有同等强度的目录穿越防护（仅允许 `data_dir/updates/` 内的常规文件）。
2. **改造 `install_downloaded_update_async` 的 `#[cfg(target_os = "android")]` 分支**：
   - 校验 `downloaded` 非空，校验 `expected_hash` 为合法 64 位 SHA-256；
   - 调用 `resolve_confined_update_file(&data_dir, &pkg.file_path)?` 核验路径未逃逸出 `updates/` 目录且文件名以 `.apk` 结尾；
   - 在 `tokio::task::spawn_blocking` 中执行 **安装前二次 SHA-256 校验**，不通过立即删除损坏 APK 并报错；
   - 校验通过后返回：
     ```rust
     Ok(InstallUpdateResult {
         action: "install_android_apk".to_string(),
         message: "正在调起 Android 系统安装器...".to_string(),
         download_url: None,
         file_path: Some(canon_file.to_string_lossy().to_string()),
     })
     ```
   - 严禁使用 `.unwrap()` / `.expect()`，全程 `?` / `map_err` 优雅返回中文错误。

#### 三、Android 原生 Manifest + `FileProvider` + Kotlin 安装桥接（`scripts/patch-android-project.mjs`）
1. **幂等补丁 `AndroidManifest.xml`（防 Manifest Merger 冲突！）**：
   - 若尚未包含 `android.permission.REQUEST_INSTALL_PACKAGES`，紧随 `INTERNET` 权限后安全注入：
     `<uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />`
   - **FileProvider 防冲突策略**：
     - 检测 `AndroidManifest.xml` 中是否已有 `androidx.core.content.FileProvider`：
       - 若**已存在**：解析其 `android:resource="@xml/<name>"` 对应的 `app/src/main/res/xml/<name>.xml`（并记录其 `authorities` 模式），确保其中包含 `<files-path name="linen_files" path="." />` 与 `<cache-path name="linen_cache" path="." />`（幂等追加，不重复插入）；
       - 若**不存在**：创建 `app/src/main/res/xml/linen_file_paths.xml`（包含上述 `files-path` 与 `cache-path`），并在 `<application>` 结束标签前注入标准 `<provider android:name="androidx.core.content.FileProvider" android:authorities="${applicationId}.fileprovider" android:exported="false" android:grantUriPermissions="true">`。
2. **增强 `MainActivity.kt` 原生安装桥接（`window.LinenAndroidUpdater`）**：
   - 保留现有全部沉浸状态栏、刘海安全区与返回手势桥接（`__linenHandleAndroidBack`）逻辑无损；
   - 通过 `override fun onWebViewCreate(webView: WebView)` 以及 `onCreate` 中 `window.decorView.post { findWebView(...) }` 双重幂等挂载 `webView.addJavascriptInterface(AndroidUpdaterBridge(), "LinenAndroidUpdater")`（以 `updaterBridgeAttached` 标志防重复注册）；
   - **`AndroidUpdaterBridge.installApk(apkPath: String): String`**（返回 JSON 字符串，安全且线程隔离）：
     1. **强路径白名单校验（防任意文件注入）**：解析 `File(apkPath).canonicalFile`，验证文件存在、后缀 `.apk`，且 `canonicalPath` 必须位于 `applicationContext.filesDir.canonicalPath` 或 `applicationContext.cacheDir.canonicalPath`（或其 `updates` 子目录）之内；否则直接返回 `{"status":"error","message":"拒绝安装非受信任目录的 APK 文件"}`；
     2. **FileProvider 路径兜底**：优先直接用 `FileProvider.getUriForFile(this, "${applicationContext.packageName}.fileprovider", apkFile)`；若因符号链接（如 `/data/data/` vs `/data/user/0/`）或特定 ROM 抛出 `IllegalArgumentException`，自动将已校验 APK 安全复制到 `File(cacheDir, "updates/linenmail-install.apk")` 再生成 `content://` URI；
     3. **Android 8.0+（API 26+）未知来源授权引导与自动续装**：
        - 若 `Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !packageManager.canRequestPackageInstalls()`：
          - 保存 `pendingInstallApkPath = targetFile.absolutePath`；
          - 在 `runOnUiThread` 中启动 `Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:$packageName"))`（加 `FLAG_ACTIVITY_NEW_TASK`）；
          - 返回 `{"status":"needs_permission","message":"请在系统设置中开启“允许来自此来源的应用”，返回素笺后将自动拉起安装器"}`；
        - 已具备安装权限时：在 `runOnUiThread` 中启动标准系统安装 Intent：
          ```kotlin
          val intent = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(apkUri, "application/vnd.android.package-archive")
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
          }
          startActivity(intent)
          ```
          并返回 `{"status":"launched","message":"已调起系统安装器，请按提示完成更新"}`；
     4. **`onResume()` 自动续装**：覆写 `onResume()`，若 `pendingInstallApkPath != null` 且已满足 `canRequestPackageInstalls()`，立即清空 `pendingInstallApkPath` 并在确认文件存在后自动调起 `launchApkInstaller(File(path))`（免用户二次点击）；若用户未授权就返回，同样清空 `pendingInstallApkPath` 避免反复弹窗死循环！
     5. 所有异常（如 `ActivityNotFoundException` / `SecurityException`）均 `try/catch` 捕获并返回 `{"status":"error","message":"..."}`，绝不导致 App 闪退。

#### 四、前端统一全平台下载与安装交互（`src/views/SystemSettingsView.tsx`）
1. **移除 `android-arm64` 单独跳浏览器的硬编码分支**（`SystemSettingsView.tsx:2257-2268` 与 `893`）：
   - Android 端现在与其他平台完全一致：
     - 未下载时展示 **「下载更新包 (XX MB)」**（实时进度条 + 取消下载 + 镜像加速/回退 + SHA-256 校验）；
     - 下载校验完成后展示 **「安装新版 APK」** 主按钮；
     - 右侧仍保留 **「手动下载（GitHub Release）」** 作为兜底入口。
2. **扩展 `handleInstallUpdate` 处理 `action === 'install_android_apk'`**：
   - 调用 `mailService.installDownloadedUpdate()` 获取经过 Rust 二次 SHA-256 校验的 `res.filePath`；
   - 检测 `(window as Window & { LinenAndroidUpdater?: { installApk: (p: string) => string } }).LinenAndroidUpdater`：
     - 存在时调用 `installApk(res.filePath)` 并解析返回的 JSON：
       - `status === 'launched'` 或 `'needs_permission'`：通过 `setInstallNotice(parsed.message)` 清晰反馈；
       - `status === 'error'`：展示明确错误提示并引导点击右侧「手动下载（GitHub Release）」；
     - 若原生桥接不存在（如旧壳环境/非 Android），优雅提示并保留手动下载指引，绝不抛未捕获异常。
3. **补充签名一致性运维提示**：
   - 若要实现 Android 覆盖安装无损保留本地数据（不提示「签名冲突」），需确保 GitHub 仓库 Secrets 已配置固定的 `ANDROID_KEYSTORE_BASE64`、`ANDROID_KEYSTORE_PASSWORD`、`ANDROID_KEY_ALIAS`、`ANDROID_KEY_PASSWORD`（否则 `.github/workflows/build-android.yml` 每次生成的临时自签名证书不同，系统会要求先卸载旧版）。

---

### 3. QA 排雷与边缘场景清单
1. **严禁 `file://` URI**：Android 7+ 必须使用 `FileProvider` `content://` URI + `FLAG_GRANT_READ_URI_PERMISSION`，否则必抛 `FileUriExposedException` 闪退。
2. **Gradle Manifest Merger 零冲突**：`patch-android-project.mjs` 必须检测已有 `FileProvider` 并原地合并 `res/xml/*.xml`，绝不盲目重复声明第二个 `FileProvider`。
3. **线程安全**：`@JavascriptInterface` 运行在 `JavaBridge` 线程，`startActivity` 必须切回 `runOnUiThread`。
4. **二次安装与权限被拒防循环**：`onResume()` 无论是否授权都要消费并清空 `pendingInstallApkPath`，防止用户取消授权返回后无限跳回系统设置。
5. **跨平台编译保障**：改动后必须在桌面端通过 `npm run lint`、`npm run build`、`cargo check --manifest-path src-tauri/Cargo.toml` 及 `node --check scripts/patch-android-project.mjs`，且 Rust 中 Android 专属分支不能破坏 Windows/macOS 编译。

---

### 4. 改动文件范围
- `src-tauri/src/models.rs`（`InstallUpdateResult` 新增可选 `file_path: Option<String>`）
- `src-tauri/src/updater.rs`（`resolve_confined_update_file` 全平台共用；Android 分支启用二次 SHA-256 校验并返回 `install_android_apk` + `file_path`）
- `scripts/patch-android-project.mjs`（注入 `REQUEST_INSTALL_PACKAGES`、幂等配置 `FileProvider` 路径 XML、在 `MainActivity.kt` 注入 `LinenAndroidUpdater` 原生安装桥接与 `onResume` 自动续装）
- `src/types/mail.ts`（同步 `InstallUpdateResult` 类型）
- `src/views/SystemSettingsView.tsx`（Android 接入内置下载进度条 + SHA-256 校验 + 唤起原生安装器，保留手动下载兜底）

### 5. 给施工 AI 的可直接复制指令
> 请严格参照本规格书及仓库根目录 `GEMINI.md` 施工，完整 Prompt 见本次架构师对话输出《AI Studio 施工专用 Prompt》。


---

## 功能规格书：信息架构解耦 — 联系人同步与导入迁移至「账户与管理」页 (Contacts Sync & Import Relocation Spec)

### 1. 产品定位与改造目标
1. **职责清晰解耦**：
   - **「邮件」与「联系人」主标签**：专注内容展示、检索、阅读与沟通互动（浏览联系人、查看往来附件/邮件记录、标星常用、快速写信），页面顶部保持极简纸感呼吸感，不堆砌数据源同步/导入等运维操作按钮。
   - **「账户与管理」页 (`AccountSettingsView.tsx`)**：作为统一的外部数据源连接中心，与「关联邮箱账户」并列承接 **「通讯录同步与导入」**（CardDAV 企业/云端通讯录同步 + 本地 VCF/CSV 联系人导入）。
2. **零后端与零协议破坏**：完全复用现有 `mailService.getCardDavConfig` / `syncCardDavContacts` / `importContactsFile` / `importContactsText` 与 Rust `carddav.rs` / SQLite 持久化逻辑，不改动 Rust 后端或数据库表结构。

---

### 2. 改造明细（3 个前端文件）

#### 一、精简「联系人」页回归纯粹展示（`src/views/ContactsView.tsx`）
1. **移除运维操作 UI 与状态**：
   - 删除顶部按钮区（「同步企业通讯录」「导入 VCF / CSV」）、隐藏 `<input type="file">`、同步提示横幅 `syncToast`、整个 CardDAV `ResponsiveFormSheet` 弹窗及相关状态（`cardDavOpen`、`selectedPresetId`、`serverUrl`、`useDefaultAccount`、`username`、`password`、`hasStoredPassword`、`lastSyncInfo`、`syncingCardDav`、`cardDavError`、`cardDavSuccess`、`importingFile`）与处理函数（`handleCardDavSyncSubmit`、`handleImportFileClick`、`handleBrowserFilePick`）；
   - 清理不再使用的 import（`ResponsiveFormSheet`、`CARDDAV_PRESETS`、`mailService`、`CardDavConfigInput`、`CardDavConfigState`、`ContactSyncResult`、`DirectoryContact`、`parseClientContactsFile`、`useMobileBackHandler`）。
2. **精简 Props 接口**：
   - 移除 `defaultAccountEmail`、`onSyncCardDav`、`onImportContactsDesktop`、`onImportContactsText`、`onImportContactsLocalFallback`；
   - 新增可选轻量引导回调：`onManageContactsInAccount?: () => void`。
3. **空态温和引导（不喧宾夺主）**：
   - 当联系人列表为空且非搜索状态时，文案更新为「暂无联系人，可前往「账户与管理」同步企业通讯录或导入 VCF / CSV」，并在下方提供一个轻盈文字按钮「前往账户页面管理通讯录 →」（触发 `onManageContactsInAccount?.()`）；有联系人时页面零运维按钮干扰。
4. **顺带修复定时器泄漏**：将 `triggerDownload`（原第 115 行）中的裸 `setTimeout(() => setDownloadToast(null), 2800)` 改为 `useRef<number | null>` 管理并在组件卸载时 `clearTimeout`。

#### 二、「账户与管理」页新增「通讯录同步与导入」区块（`src/views/AccountSettingsView.tsx`）
1. **Props 与锚点直达扩展**：
   - 新增 Props：
     - `directoryContactCount?: number`（当前已同步/导入通讯录人数）
     - `onSyncCardDav: (input: CardDavConfigInput) => Promise<ContactSyncResult>`
     - `onImportContactsDesktop: () => Promise<ContactSyncResult | null>`
     - `onImportContactsText?: (content: string, fileName: string) => Promise<ContactSyncResult | null>`
     - `onImportContactsLocalFallback: (imported: DirectoryContact[], fileName: string) => void`
     - `initialSection?: string | null`、`onInitialSectionConsumed?: () => void`（与 `SystemSettingsView` 对齐，支持外部直达滚动到 `#contacts-sync-section`）
     - `hasTopBanner?: boolean`（可选：当外部上方存在更新提示条时，移动端头部改用 `pt-2` 避免二次叠加 `safe-area-inset-top`）
2. **左侧分组导航新增第 2 项**：
   - 在 `accounts-section`（关联邮箱账户）正下方新增：`{ id: 'contacts-sync-section', icon: 'contacts', label: '通讯录同步与导入' }`。
3. **右侧新增独立卡片 `<section id="contacts-sync-section">`**（置于「关联邮箱账户」与「邮件签名与发信设置」之间）：
   - 标题：**「通讯录同步与导入」**，说明：「同步企业邮箱 / 云端 CardDAV 通讯录，或导入本地 VCF / CSV 联系人文件，同步后自动展示在「联系人」标签与写信收件人补全中。」
   - **状态概览条**（`bg-light-surface-container-low rounded-lg px-3.5 py-2.5`）：
     - 页面挂载时静默读取 `mailService.getCardDavConfig()`（需带 `active` 卸载守卫），直接展示当前已导入/同步通讯录人数（`directoryContactCount`）及上次 CardDAV 同步记录（若有），无需点开弹窗即可查看状态。
   - **操作按钮组**：
     1. **「同步企业通讯录」**（暖棕主按钮，打开迁移过来的 CardDAV `ResponsiveFormSheet` 表单，完整保留预设服务商切换、默认邮箱账号复用 `defaultAccount?.email || profile.primaryEmail`、加密密码留空沿用、提交后立即 `setPassword('')`、错误/成功提示及 `useMobileBackHandler` 返回手势）；
     2. **「导入 VCF / CSV」**（次级胶囊按钮，桌面端走原生文件选择器 `onImportContactsDesktop`，Android/Web 走隐藏 `<input type="file" accept=".vcf,.csv,text/vcard,text/csv">` + `onImportContactsText` / `onImportContactsLocalFallback`）；
     3. **轻量快捷链接「查看联系人 →」**（调用 `onNavigate('contacts')`，同步或导入成功后方便一键前往联系人标签浏览）。
   - **操作反馈条**：使用 `useRef<number | null>` 管理 `contactSyncToast` 自动隐藏定时器并在组件卸载时 `clearTimeout`。

#### 三、路由透传调整（`src/App.tsx`）
1. 新增状态 `accountInitialSection: string | null` 及辅助函数 `handleOpenAccountSection(sectionId: string)`（切换至 `account-settings` 并设定目标锚点）；
2. 将 `onSyncCardDav`、`onImportContactsDesktop`、`onImportContactsText`、`onImportContactsLocalFallback` 四个回调从 `<ContactsView>` 完整迁移至 `<AccountSettingsView>`，并传入 `directoryContactCount={directoryContacts.length}`、`initialSection={accountInitialSection}`、`onInitialSectionConsumed={() => setAccountInitialSection(null)}`、`hasTopBanner={Boolean(showUpdateBanner && availableUpdate)}`；
3. `<ContactsView>` 仅保留纯粹展示与互动所需 Props，并传入 `onManageContactsInAccount={() => handleOpenAccountSection('contacts-sync-section')}`。

---

### 3. QA 排雷与边缘场景清单
1. **安全红线保持不变**：CardDAV 密码仍在 Rust `crypto.rs` 加密落盘，前端不回显明文且提交后立即清空 `password` state。
2. **移动端返回手势不丢**：`AccountSettingsView` 中的 CardDAV 弹窗必须接入 `useMobileBackHandler(cardDavOpen, () => setCardDavOpen(false))`，支持 Android 返回键关闭弹窗。
3. **跨平台导入路径完整保留**：桌面端走 `mailService.importContactsFile()`（原生系统文件对话框），Android 原生端走 `<input type="file">` + `onImportContactsText`，Web 预览走 `parseClientContactsFile` + `onImportContactsLocalFallback`，三端行为 100% 无损迁移。
4. **定时器与异步卸载守卫**：新增的 `getCardDavConfig()` 异步调用与 toast 定时器均需带 `cancelled` / `clearTimeout` 清理，防组件切换后 `setState` 警告。

---

### 4. 改动文件范围
- `src/views/ContactsView.tsx`（移除同步/导入按钮、弹窗与冗余 Props，保留纯粹展示与空态跳转引导）
- `src/views/AccountSettingsView.tsx`（新增「通讯录同步与导入」分组与 CardDAV/VCF/CSV 完整能力，支持锚点直达）
- `src/App.tsx`（迁移联系人同步/导入回调至 `AccountSettingsView`，透传空态跳转回调与 `hasTopBanner`）

### 5. 给施工 AI 的可直接复制指令
> 请严格参照本规格书及仓库根目录 `GEMINI.md` 施工，完整 Prompt 见本次架构师对话输出《AI Studio 施工专用 Prompt》。


---

## 功能规格书：桌面弹窗层级收口（固定低调默认 + 过滤/标签差异化提醒）与移动端设置隔离 (Toast Hierarchy & Mobile Cleanup Spec)

### 1. 现状问题与产品本意回归
1. **全局默认弹窗样式过度暴露，违背「重点分层」初衷**：
   - 当前 `SystemSettingsView.tsx:1897-2025` 将「全局默认新邮件弹窗样式」展开为 6 种配色 + 4 种卡片造型 + 实时预览卡片，占满整屏；
   - 产品本意是：**普通默认邮件只是低关注度的默认提醒，样式固定且低调不可改；只有用户主动设置了「自动过滤规则专属样式」或「个人标签」的邮件，才以醒目差异化卡片样式弹出，让用户一眼聚焦真正重要邮件。**
2. **Android 移动端错误暴露 Windows 专属设置**：
   - 当前 `SystemSettingsView.tsx` 未区分 `mailService.isMobileNative()`，导致 Android App 内仍大篇幅展示「Windows 桌面右下角新邮件提醒弹窗」「发送默认样式测试弹窗」以及过滤规则内的「Windows 右下角新邮件提醒样式」和配色/测试按钮，毫无意义且造成困惑。

---

### 2. 重构方案（前端精简 + Rust 固定默认与标签色联动，零 SQLite 破坏）

#### 一、桌面弹窗 3 级固定视觉层级（Rust `src-tauri/src/commands.rs` + 前端 `src/utils/filterToastStyles.ts`）
定义系统固定低调默认常量（不可被用户全局修改）：
- **`FIXED_DEFAULT_NOTIFY_COLOR = "terracotta"`**（温润陶土）
- **`FIXED_DEFAULT_NOTIFY_STYLE = "compact"`**（极简微笺 — 轻巧紧凑低打扰，一眼区分普通邮件）

新邮件到达桌面端时，按以下严格 3 级优先级决定弹窗配色与卡片造型：
1. **优先级 1（过滤规则显式自定义样式）**：
   - 若命中过滤规则且配置了专属 `notify_color` / `notify_style`：严格采用该规则定制的配色与卡片造型（如急件封条、朱印请柬等）；
2. **优先级 2（带有个人标签的邮件自动联动标签色！）**：
   - 若未配规则专属样式，但该邮件带有个人标签（`n.tag` 非空，例如过滤规则自动贴了个人标签）：
   - 自动按该标签在 `labels` 表中配置的 `dot_class` 映射为对应醒目配色，并采用 **`letterpress`（素笺信封）** 卡片样式（与普通「极简微笺」一眼拉开层级，且弹窗头部醒目展示标签名）：
     - `bg-light-secondary` / `bg-emerald-600` → `"jade"`（松烟青玉）
     - `bg-amber-500` / `bg-amber-600` → `"amber"`（鎏金琥珀）
     - `bg-light-tertiary` → `"indigo"`（靛青公函）
     - `bg-purple-600` → `"obsidian"`（玄墨尊享）
     - `bg-rose-600` / `bg-red-600` → `"crimson"`（朱砂急件）
     - `bg-light-primary` / 其他 → `"terracotta"`（赤陶朱印）
3. **优先级 3（普通未分类默认新邮件）**：
   - 统一强制使用固定低调默认样式 **`terracotta` + `compact`（极简微笺）**，忽略历史遗留的 `systemSettings.default_notify_color` / `default_notify_style` 覆写值。
- **数据库向后兼容红线**：`src-tauri/src/db.rs`、`models.rs`、`src/types/mail.ts` 中的 `default_notify_color` / `default_notify_style` 字段**原样保留不删列**，确保老版本 `linenmail.db` 零报错平滑兼容。
- **通知优先级防挤出**：`incoming_notification_priority` 保持「规则自定义样式 (`3`) > 命中规则或带个人标签 (`2`) > 普通默认来信 (`1`)」。

#### 二、精简系统设置页 + 精准隔离 Android 移动端（`src/views/SystemSettingsView.tsx`）
引入 `const isMobileNative = mailService.isMobileNative();`：
1. **桌面端「同步与通知」区块（`!isMobileNative`）**：
   - **彻底移除**整个「全局默认新邮件弹窗样式」配置面板（删除 6 种默认配色按钮、4 种默认卡片样式按钮及默认弹窗大预览图）；
   - 保留「Windows 桌面右下角新邮件提醒弹窗」总开关 + 夜间静默免打扰状态条；
   - 开启开关时，仅展示一条极简紧凑的固定说明栏（单行/两行）：
     - 文案：「普通新邮件统一采用系统默认低调样式（极简微笺，不可修改）；命中带**个人标签**或配置了**专属样式**的过滤规则时，将自动弹出高辨识度卡片提醒。」
     - 右侧可选保留 1 个轻量按钮「测试默认样式」（弹出固定的 `terracotta` + `compact` 预览）与 1 个文字跳转「前往过滤规则定制 →」（调用 `scrollToSection('filters-section')`）。
2. **Android 移动端「同步与通知」区块（`isMobileNative`）**：
   - **完全隐藏**「Windows 桌面右下角新邮件提醒弹窗」字样、默认弹窗说明及测试弹窗按钮；
   - 替换为贴合手机端的简洁开关：**「新邮件系统通知」**（复用 `systemSettings.desktopNotifications ?? true` 控制 Android 系统通知栏推送），副标题：「收到未读新邮件时通过手机系统通知栏提醒，可在账户设置开启夜间免打扰」；保留下方的夜间免打扰状态栏。
3. **过滤规则编辑弹窗 & 规则列表的平台适配**：
   - **桌面端（`!isMobileNative`）**：
     - 保留「3. Windows 右下角新邮件提醒样式」三态切换，文案升级为更贴切的表述：
       - `default` → **「默认 / 跟随标签色」**（实时预览自动反映：若本规则选了「添加个人标签」，立即预览对应标签色 + `素笺信封`；未选标签则预览固定低调的 `极简微笺`！）
       - `custom` → **「专属醒目样式」**（6 配色 + 4 造型 + 实时预览 + 发送测试弹窗）
       - `muted` → **「静默免打扰」**
     - 规则创建时若用户点选了「专属醒目样式」，默认预选高辨识度配色/造型（如 `crimson` + `urgent` 或当前标签映射色 + `letterpress`），无需用户再和低调默认混淆。
   - **Android 移动端（`isMobileNative`）**：
     - 规则编辑弹窗中**隐藏**整套「Windows 右下角新邮件提醒样式（配色 / 卡片造型 / 示意图 / 测试弹窗）」，仅保留一个清爽的开关/两态选择：**「新邮件通知提醒」**（开启通知 / 静默免打扰，仅读写 `notifyEnabled`，不覆盖保留已有的桌面端 `notifyColor` / `notifyStyle` 字段！）；
     - 规则列表卡片中**隐藏**桌面弹窗配色徽章与「测试弹窗」按钮，仅在关闭通知时显示「静默免打扰」标签。

---

### 3. QA 排雷与边缘场景清单
1. **跨端编辑规则绝不丢失桌面配置**：在 Android 上编辑一条原本在 Windows 配置过专属弹窗样式的过滤规则（保持「开启通知」状态）并保存时，**不要把原有的 `rule.notifyColor` / `rule.notifyStyle` 清空成 `null`**，保证多端配置互不破坏。
2. **桌面预览与开发模式不受影响**：`mailService.isMobileNative()` 仅在 `isTauriRuntime() && isMobileUserAgent()`（即真正 Android App 内）为 `true`，Windows 桌面端与开发态浏览器预览均保持完整桌面设置体验。
3. **Rust 零 Panic & 编译跨平台安全**：`commands.rs` 中根据 `labels` 映射标签色必须使用纯 `Option` / `match` 匹配，严禁 `.unwrap()` / `.expect()`；并保持 `cargo test --lib` 全绿。
4. **数据库向后兼容**：不删除 `system_settings` 表中任何已有列，老库直接升级零迁移风险。

---

### 4. 改动文件范围
- `src-tauri/src/commands.rs`（固定默认弹窗样式为 `terracotta` + `compact`；传入 `labels` 支持带个人标签邮件自动映射标签色 + `letterpress` 醒目卡片；更新 `incoming_notification_priority`）
- `src/utils/filterToastStyles.ts`（统一固定默认常量 `FIXED_DEFAULT_NOTIFY_COLOR` / `FIXED_DEFAULT_NOTIFY_STYLE` 与 `mapLabelDotClassToNotifyColor` 映射辅助函数，供前端预览与后端对齐）
- `src/views/SystemSettingsView.tsx`（移除全局默认弹窗样式配置面板、桌面端改为固定低调说明+跳转过滤器、Android 端彻底隐藏 Windows 桌面弹窗配置与规则弹窗样式面板）

### 5. 给施工 AI 的可直接复制指令
> 请严格参照本规格书及仓库根目录 `GEMINI.md` 施工，完整 Prompt 见本次架构师对话输出《AI Studio 施工专用 Prompt》。


---

## 功能规格书：移除「稍后提醒」占位 + 配置一键加密备份与恢复 (Remove Snooze & Encrypted Config Backup Spec)

> **制定日期**：2026-12-11
> **架构基线**：`2ee320e`（v1.1.3）
> **目标**：做减法 + 做强刚需——彻底移除邮件阅读顶栏中不实用的假占位功能「稍后提醒（Snooze）」，同时新增跨平台（Windows 安装版/便携版、macOS、Android）通用、端到端密码学加密的 **「配置一键加密备份与恢复（`.linenbackup`）」** 功能，实现换机或重装客户端 10 秒安全迁移全部账户与规则。

---

### 1. 需求拆解与避坑边界

#### 1.1 做减法：彻底删除「稍后提醒（Snooze）」假占位
- **清理目标**：仅清理邮件阅读工具栏上的「稍后提醒」UI 与无用状态（`src/views/MainInboxView.tsx`）：
  - 删除 `snoozeOpen` 状态定义（`L292`）；
  - 删除移动端返回键拦截 `useMobileBackHandler(snoozeOpen, () => setSnoozeOpen(false))`（`L347`）；
  - 删除所有 `setSnoozeOpen(false)` 重置语句（`L595`、`L663`、`L668`、`L2007`、`L2151`）；
  - 删除桌面阅读顶栏的时钟图标按钮（`schedule` / `aria-label="稍后提醒"`）及其弹出菜单（`今天 16:00` / `明早 09:00` / `下周一 09:30`，`L2260-2298`）。
- **严禁误伤**：
  - **保留** `src/components/UpdateNoticeBanner.tsx` 中的更新横幅「稍后提醒」关闭按钮（该按钮用于本次会话暂不提醒软件更新，与邮件稍后提醒无关）；
  - **保留** 阅读顶栏其余有效操作（翻译、转发、归档、标签、星标、删除）及写信中的「定时发送（`scheduled_emails`）」。
- **顺手清理安全区假按钮**：`src/views/AccountSettingsView.tsx` 中 `#security-section` 底部两个早期原型假按钮（「退出其他设备」提示“已退出其他 2 台设备的会话授权”与「注销账户」假按钮）不符合素笺纯本地离线客户端定位，本次一并替换为务实的本地加密存储与数据目录说明，将重心让位给「配置一键加密备份与恢复」。

#### 1.2 做加法：配置一键加密备份与恢复（`.linenbackup`）
- **纳入备份的轻量配置范围（全部在 Rust 后端统一读写，典型文件大小 5 KB – 50 KB）**：
  1. `accounts`：全部已关联邮箱账户配置（`email`、`badge_char`、`description`、`is_default`、`provider`、`imap_host`、`imap_port`、`smtp_host`、`smtp_port`），以及用旧机 `LocalCipher` 解密后的明文 `auth_code`（仅存在于加密前的内存 JSON 中，**严禁返回前端**）；
  2. `llm_profiles`：全部 AI 模型配置（`id`、`name`、`base_url`、`model`、`temperature`、`active`、`enable_translate`、`enable_polish`）及解密后的明文 `api_key`；
  3. `carddav_config`（`kv_store`）：CardDAV 通讯录同步配置（`server_url`、`username`、`use_default_account`）及解密后的明文 `password`；
  4. `labels`：全部自定义个人标签及配色类名；
  5. `filter_rules`：全部自动过滤规则（含逻辑、条件、动作及桌面弹窗 `notify_enabled` / `notify_color` / `notify_style` 配置）；
  6. `smart_folders`：全部智能文件夹规则；
  7. `directory_contacts`：通讯录联系人（保留 `email`、`name`、`role`、`department`、`source`、`updated_at`）；
  8. `user_profile`（`kv_store`）：个人资料、头像首字、默认发件签名、极简阅读/快捷键/夜间免打扰偏好；
  9. `system_settings`（`kv_store`）：系统设置（AI 默认翻译语言、自动同步频率、桌面弹窗开关、自动检查更新开关、国内镜像加速地址等）；
  10. `starred_contacts`（`kv_store`）：星标常用联系人列表。
- **明确不纳入备份（UI 清晰告知用户）**：
  - 不包含历史邮件正文（`emails`）、附件二进制缓存（`attachments`）、`imap_folders` 同步游标、译文缓存、草稿与定时发送队列。恢复配置后，客户端直接按恢复的邮箱账户从 IMAP 服务器重新同步邮件，避免备份包动辄几百 MB 无法跨手机/电脑便捷传输。

---

### 2. 端到端架构与防踩坑详细设计

#### 2.1 密码学与 `.linenbackup` 文件信封设计（`src-tauri/src/crypto.rs`）
- **零新增依赖（Zero-New-Crate）**：严格复用 `Cargo.toml` 现有依赖 `sha2 = "0.10"`、`aes-gcm = "0.10"`、`rand = "0.8"`、`base64 = "0.22"`，**不要在 `Cargo.toml` 新增 crate**，确保 Windows/macOS/Android NDK 三端构建零回归。
- **密钥派生与认证加密**：
  - 在 `crypto.rs` 中基于 `sha2::Sha256` 实现标准 RFC 2104 **HMAC-SHA256** 与 RFC 2898 **PBKDF2-HMAC-SHA256**（默认迭代次数 `BACKUP_KDF_ITERATIONS = 150_000`，随机 16 字节 `salt`）；
  - 使用派生出的 32 字节密钥，通过 `Aes256Gcm` + 随机 12 字节 `nonce` + AAD 关联认证数据（`b"linenmail-backup-v1"`）加密 UTF-8 JSON 明文载荷；
  - 备份口令硬校验：导出时强制 `passphrase.chars().count() >= 6`（去首尾空白前/后保持明确一致，推荐不自动 trim 用户口令字符，仅检查非空且长度 >= 6，避免前后空格不一致）。
- **`.linenbackup` 标准信封格式（UTF-8 JSON）**：
  ```json
  {
    "app": "LinenMail",
    "format": "linenmail-backup-v1",
    "kdf": "pbkdf2-hmac-sha256",
    "iterations": 150000,
    "salt": "<base64-16bytes>",
    "nonce": "<base64-12bytes>",
    "createdAt": "2026-12-11T17:00:00+08:00",
    "appVersion": "1.1.3",
    "ciphertext": "<base64-aes256gcm-ciphertext-and-tag>"
  }
  ```
- **防 DoS 与健壮性校验**：
  - 限制输入备份文本最大长度 `<= 16 * 1024 * 1024`（16 MB），避免用户误选超大文件导致内存暴涨；
  - 解密前强制校验 `app == "LinenMail"`、`format == "linenmail-backup-v1"`、`kdf == "pbkdf2-hmac-sha256"`、`iterations` 处于 `10_000..=1_000_000` 合法区间、`salt.len() == 16`、`nonce.len() == 12`；
  - 解密失败统一返回友好中文错误：`备份口令错误或备份文件已被篡改/损坏`（严禁泄露内部解密细节）；
  - 提供轻量的 `inspect_backup_envelope(raw: &str) -> Result<BackupEnvelopeMeta, String>`（仅解析外层明文元信息 `created_at` / `app_version`，不需口令），方便导入界面先校验文件合法性并向用户展示备份时间与来源版本。
- **强制单元测试**：在 `crypto.rs` 中编写 `#[cfg(test)]` 单元测试，至少覆盖：
  1. 正常口令加密 → 解密往返内容完全一致；
  2. 错误口令解密必定报错；
  3. 篡改 `ciphertext`、`salt`、`nonce` 任意字节必定解密失败；
  4. 恶意超大 `iterations`（如 `50_000_000`）与过短口令被拒绝。

#### 2.2 SQLite 导出构建与单事务原子恢复（`src-tauri/src/db.rs`）
- **凭证零泄露红线**：
  - 新增内部结构体 `ConfigBackupPayload`（包含各配置项与仅在 Rust 内存流转的明文凭证字段），**严禁作为任何 Tauri Command 的直接返回值暴露给前端**；
  - 导出时：`db.export_config_backup_payload()` 使用当前设备 `self.cipher.decrypt(...)` 解密 `accounts.auth_code_enc`、`llm_profiles.api_key_enc`、`carddav_config.password_enc`（若某条历史损坏密文解密失败，降级为空字符串并记录告警，不中断整包导出）；
  - 导入时：`db.import_config_backup_payload(&payload, mode)` 使用目标设备的 `self.cipher.encrypt(...)` 对每条凭证重新加密入库，实现跨 Windows/macOS/Android 不同 `.linenmail.key` 设备的无缝无缝迁移！
- **单事务原子写入（`BEGIN IMMEDIATE` / `COMMIT` / 失败 `ROLLBACK`）**：
  - 任何 SQL 错误立即回滚，绝不留下半截损坏配置；
  - 支持两种明确恢复模式（默认 `merge`）：
    1. **`merge`（智能合并，默认推荐）**：
       - `accounts`：按 `LOWER(email)` 匹配。若本机已存在同邮箱，**保留本机既有 `id` 与 `last_uid` / `last_sync_at`**（防止本机已有 `emails.account_id` 外键断链或触发重复全量拉取！），仅更新 `badge_char`、`description`、`provider`、`imap_host`、`imap_port`、`smtp_host`、`smtp_port`，且当备份中 `auth_code` 非空时更新 `auth_code_enc`；若不存在则按备份信息插入（`last_uid = 0`、`last_sync_at = NULL`）；最终确保全局至多 1 个 `is_default = 1`；
       - `llm_profiles`：按 `id` 或 `(name, base_url, model)` 匹配更新或插入（备份 `api_key` 非空时重加密更新）；若恢复后本机无 `active = 1` 的配置且备份中有激活项，则保留激活态；
       - `labels`：按 `name` 冲突更新 `dot_class`；
       - `filter_rules` / `smart_folders`：按 `id` `INSERT OR REPLACE`；
       - `directory_contacts`：按 `LOWER(email)` 合并（严格遵循现有 `carddav/import` 优先于 `email` 来源的防降级合并逻辑）；
       - `kv_store`：`user_profile`、`system_settings`、`carddav_config`（当备份包含有效 `server_url` 时写入并重加密密码）按备份更新，`starred_contacts` 与现有列表取并集去重。
    2. **`replace`（清空旧配置后覆盖恢复）**：
       - 在同一事务内清空 `accounts`、`llm_profiles`、`labels`、`filter_rules`、`smart_folders`、`directory_contacts`，再按备份全量写入（所有账户 `last_uid = 0`）；同时覆写 `user_profile`、`system_settings`、`starred_contacts`、`carddav_config`；
       - **严禁清空 `emails`、`attachments`、`drafts` 表**，保护用户历史本地邮件不被误删。
- **返回结构化统计摘要 `BackupCounts` / `BackupImportSummary`**：
  - 包含：`accounts_count`、`llm_profiles_count`、`filter_rules_count`、`labels_count`、`smart_folders_count`、`contacts_count`、`has_carddav`、`restored_profile`、`restored_settings`、`mode`、`created_at`、`app_version`；
  - 并在 `db.rs` 中编写 `#[cfg(test)]` 单元测试：模拟“设备 A（Key A）导出加密包 → 设备 B（独立目录 Key B）解密导入（分别测试 `merge` 与 `replace`）”验证授权码/API Key/CardDAV 密码均可在设备 B 正常解密且原邮件表不受损。

#### 2.3 跨平台 Tauri IPC 命令与前端服务桥接（`src-tauri/src/commands.rs` + `lib.rs` + `src/services/mailService.ts`）
- **所有加解密与文件读写必须在 `tokio::task::spawn_blocking` 中执行**（`150_000` 次 PBKDF2 在手机上约耗时 100–300ms，不能阻塞 UI/异步线程）。
- **新增 4 个 Tauri Commands（全部注册至 `src-tauri/src/lib.rs` 的 `tauri::generate_handler!`）**：
  1. `export_encrypted_backup_desktop(app, state, passphrase: String) -> Result<Option<BackupExportResult>, String>`
     - `#[cfg(desktop)]`：校验口令长度 `>= 6` → 生成 `.linenbackup` 加密文本 → 弹出 `app.dialog().file().set_title("导出素笺加密配置备份").set_file_name(&default_name).add_filter("素笺加密备份", &["linenbackup", "json"]).blocking_save_file()` → 用户取消返回 `Ok(None)`；选定路径则写入磁盘，返回 `Ok(Some(BackupExportResult { file_name, saved_path: Some(path), content: None, counts, created_at }))`。
     - `#[cfg(not(desktop))]`：直接走下方移动端逻辑，返回 `Ok(Some(...))`。
  2. `export_encrypted_backup_text(app, state, passphrase: String) -> Result<BackupExportResult, String>`
     - 全端可用（Android 主路径 + 桌面端“复制加密文本”备选）：生成 `.linenbackup` 加密文本；同时在 `#[cfg(not(desktop))]` 下尝试顺手写入一份到本地 `download_dir()` / `app_data_dir()/backups/<file_name>`（写入失败不报错阻断，仅将 `saved_path` 置 `None`），并在 `content` 中返回**已 AES-256-GCM 强加密后的密文 JSON 字符串**（零明文凭证！）。
  3. `pick_encrypted_backup_desktop(app) -> Result<Option<PickedBackupFile>, String>`
     - `#[cfg(desktop)]`：弹出系统打开文件框（过滤器 `linenbackup`, `json`, `txt`）→ 读取文件内容（校验 `<= 16 MB`）→ 调用 `inspect_backup_envelope` 校验合法性 → 返回 `Ok(Some(PickedBackupFile { file_name, content, created_at, app_version }))`（取消返回 `Ok(None)`）；
     - `#[cfg(not(desktop))]`：返回 `Ok(None)`（移动端使用 `<input type="file">` 与粘贴文本）。
  4. `import_encrypted_backup_text(state, content: String, passphrase: String, mode: String) -> Result<BackupImportSummary, String>`
     - 全端统一恢复入口：`mode` 仅接受 `"merge"` 或 `"replace"`（非法值返回错误）→ 调用 `crypto::decrypt_backup_envelope` 解密 → 反序列化 `ConfigBackupPayload` → 在事务中写入 SQLite 并返回 `BackupImportSummary`。
- **`src/services/mailService.ts` 封装**：
  - 导出类型定义（置于 `src/types.ts`）：`BackupCounts`、`BackupExportResult`、`PickedBackupFile`、`BackupImportSummary`、`BackupImportMode = 'merge' | 'replace'`；
  - 封装上述 4 个 IPC 方法，非 Tauri 预览环境抛出清晰中文提示：「配置加密备份与恢复仅在素笺桌面端或 Android 客户端中可用」。

#### 2.4 前端 UI 交互设计（`src/views/AccountSettingsView.tsx` + `src/App.tsx`）
- **入口落位**：在 `AccountSettingsView.tsx` 的 `#security-section`（「安全与设备管理」卡片）内：
  - 上半部分保留运行环境与数据目录展示；
  - 中间新增 **「配置一键加密备份与恢复」** 主操作区块（延续「素笺」暖白纸张无硬边框风格）：
    - 简明说明：「一键打包邮箱账户与授权码、AI 模型与 API Key、自动过滤规则、标签、智能文件夹、CardDAV 通讯录、签名与系统设置，使用您设定的独立口令进行 AES-256-GCM 端到端加密（不含邮件正文与大附件缓存，跨 Windows / Android 通用）。」
    - 操作按钮组：**「导出加密备份」**（主色胶囊）与 **「从备份恢复配置」**（次色胶囊），移动端注意使用 `linen-touch-compact` 与防挤压换行布局。
  - 下半部分移除原本无实际功能的「退出其他设备」「注销账户」假按钮，改为一行克制的本地隐私安全提示（如：「所有账户授权码、API Key 与邮件均仅存储在您的本地设备，使用独立本地密钥加密，无任何云端中转。」）。
- **导出弹窗（`ResponsiveFormSheet` + `useMobileBackHandler` 注册 Android 返回键）**：
  - 两个口令输入框（**设置备份加密口令（至少 6 位）** + **确认备份加密口令**，支持密码可见性切换，关闭弹窗后立即清空 state）；
  - 醒目安全提示（暖琥珀色调）：「备份口令仅用于本地加密，不会上传或保存；若遗忘口令，将无法解密该备份文件。」
  - **桌面端提交**：调用 `exportEncryptedBackupDesktop(passphrase)` → 弹系统保存框 → 保存成功后在卡片/弹窗展示已导出的统计摘要（同时提供可选「改用复制加密文本」辅助入口，方便桌面直接粘给手机）；
  - **Android 移动端提交**：调用 `exportEncryptedBackupText(passphrase)` → 成功后展示导出结果区：
    - 展示已加密打包的各项数量与本地保存路径（若有）；
    - 提供 **「复制加密备份文本」**（一键复制进剪贴板，带“已复制”反馈——完美绕开 Android WebView `<a download>` 静默失效的坑！）与 **「保存 .linenbackup 文件」**（Blob 尝试下载）双按钮。
- **恢复弹窗（`ResponsiveFormSheet` + `useMobileBackHandler` 注册 Android 返回键）**：
  - 两种载入方式清晰切换：**「选择备份文件」** 与 **「粘贴加密文本」**：
    - 选择文件：桌面端点击调用 `pickEncryptedBackupDesktop()`；Android/移动端点击触发隐藏 `<input type="file" accept=".linenbackup,.json,application/json,text/plain">` 读取文本，前端做轻量 JSON 信封头校验（`app === 'LinenMail'` 且 `format === 'linenmail-backup-v1'`）并展示文件名、备份时间与客户端版本；
    - 粘贴文本：`<textarea>` 粘贴 `.linenbackup` 加密文本，同样即时识别并显示备份时间与版本（彻底解决手机端文件管理器识别不到自定义后缀的痛点）。
  - 恢复策略单选卡片：
    - **「智能合并（推荐）」**：保留本机现有配置与本地邮件，按邮箱与名称合并新增或更新；
    - **「覆盖旧配置」**：清空当前账户、规则、标签与 AI 配置后完全按备份重建（不删除本地历史邮件）。
  - 输入解密口令 → 点击「验证口令并恢复配置」→ 提交过程中禁用重复点击 → 恢复成功后：
    1. 立即清空口令与密文文本 state；
    2. 调用 `App.tsx` 传入的 `onRefreshWorkspace()`（复用已有 `refreshFromSqlite()`），全量刷新账户、AI 配置、过滤规则、标签、智能文件夹、通讯录、个人资料与系统设置；
    3. 弹窗展示详细恢复统计摘要，并提示「已自动载入新配置，返回收件箱点击同步即可拉取最新邮件」。

---

### 3. QA 排雷与边缘场景清单
1. **Android 交叉编译零报错**：所有 `app.dialog()` 调用严格包裹在 `#[cfg(desktop)]` 下，`#[cfg(not(desktop))]` 分支不可引用 `tauri_plugin_dialog`，防止 Android Release CI 编译失败。
2. **绝不泄露明文凭证**：禁止在前端 `console.log`、IPC 响应或错误消息中打印任何邮箱授权码、AI API Key、CardDAV 密码或用户输入的备份口令。
3. **Android 端 WebView 下载静默失效兜底**：Android 导出必须同时提供“一键复制加密备份文本”+“本地写入备份文件”+“Blob 下载”，恢复端必须同时提供“文件选择”+“粘贴加密文本”，确保跨手机/电脑任意渠道（微信文件传输助手、局域网剪贴板、网盘）都能 100% 完成迁移。
4. **重复合并保护本机邮件关联**：`merge` 模式下同邮箱账户必须复用本机 `accounts.id` 与 `last_uid`，严禁替换 `id` 导致历史 `emails.account_id` 变孤儿或重复拉取全部历史邮件。
5. **Android 物理返回键支持**：导出与恢复两个 `ResponsiveFormSheet` 均需注册 `useMobileBackHandler`，按系统返回键关闭弹窗而非退出 App。
6. **不误删软件更新「稍后提醒」**：仅移除 `MainInboxView.tsx` 中邮件阅读顶栏的 Snooze 时钟按钮，严禁修改 `UpdateNoticeBanner.tsx`。

---

### 4. 改动文件范围
- `src/views/MainInboxView.tsx`（彻底移除邮件阅读顶栏「稍后提醒 / Snooze」假占位按钮、下拉菜单及相关状态）
- `src-tauri/src/crypto.rs`（基于现有 `sha2` + `aes-gcm` 实现 PBKDF2-HMAC-SHA256 + AES-256-GCM 备份信封加解密、信封头校验与单元测试）
- `src-tauri/src/db.rs`（新增配置备份导出载荷构建、单事务 `merge`/`replace` 跨机重加密恢复逻辑与双设备往返单元测试）
- `src-tauri/src/commands.rs`（新增 `export_encrypted_backup_desktop`、`export_encrypted_backup_text`、`pick_encrypted_backup_desktop`、`import_encrypted_backup_text` 四个命令）
- `src-tauri/src/lib.rs`（在 `tauri::generate_handler!` 注册上述 4 个新命令）
- `src/types.ts`（新增配置加密备份/恢复相关 TypeScript 类型定义）
- `src/services/mailService.ts`（封装 4 个配置备份/恢复 IPC 方法）
- `src/views/AccountSettingsView.tsx`（在 `#security-section` 新增「配置一键加密备份与恢复」卡片与导出/恢复 `ResponsiveFormSheet`，清理无意义的假按钮）
- `src/App.tsx`（向 `AccountSettingsView` 透传 `onRefreshWorkspace` 回调，确保恢复后立即全量刷新 SQLite 状态）

### 5. 给施工 AI 的可直接复制指令
> 请严格参照本规格书及仓库根目录 `GEMINI.md` 施工，完整 Prompt 见本次架构师对话输出《AI Studio 施工专用 Prompt》。


---

## 功能修复规格书：AI 翻译与大模型配置支持编辑与删除 (LLM Profile Edit & Delete Spec)

> **制定日期**：2026-12-14
> **架构基线**：`281a036`（v1.1.3+）
> **问题现状**：设置页「邮件翻译与 AI 大模型配置（`#llm-section`）」中，已添加的 AI 模型列表项右侧仅提供「启用此模型」按钮，全链路（Rust DB / IPC / 前端服务 / `App.tsx` / `SystemSettingsView.tsx`）均缺失 **编辑** 与 **删除** 能力，用户一旦配错网关地址、模型 ID 或需更换/清理 API Key 无法修改与删除。

---

### 1. 根因分析与必须规避的 5 个核心暗坑

1. **后端缺失删除接口**：`db.rs`、`commands.rs`、`lib.rs`、`mailService.ts` 仅有 `save_llm_profile` 与 `activate_llm_profile`，完全没有 `delete_llm_profile`。
2. **编辑留空 API Key 时的「测试连通性」串号/泄密大坑（高危安全坑）**：
   - `db.rs:2248` 的 `save_llm_profile` 已支持「编辑时前端 `api_key` 留空则保留库中原 `api_key_enc`」，但前端 `handleTestLlm` 目前**未传 `profileId`**，且 `commands.rs:1131` 在 `req.profile_id` 为 `None` 时会无条件回退读取“当前激活模型”的 `api_key`！
   - 若用户编辑一个**非激活模型**并留空 API Key 点击「测试连通性」，或**新建模型**时漏填 API Key 点击测试，后端可能错误地把**另一个已存模型的 API Key** 发送到新输入的第三方 `base_url` 网关！
   - **修复方案**：
     - 前端编辑已有模型时，测试连通性必须显式传入 `profileId: editingLlmId`；
     - 后端 `invoke_llm_chat` 仅在「显式传入 `profile_id`」或「未传入自定义 `base_url`（常规走已存模型）」时才从 SQLite 回退读取已存密钥；当 `profile_id` 为空且前端显式传了自定义 `base_url`（新建测试场景）时，**严禁**借用数据库其他配置的 `api_key`。
3. **删除当前激活模型后的递补激活不变式**：
   - 删除 `active = 1` 的配置后，若库中仍有其他 AI 模型，必须在单事务中自动将剩余最新一条（`ORDER BY rowid DESC LIMIT 1`）设为 `active = 1`，并将最新生效的 `Option<String>` 返回前端同步状态；若删光所有模型则返回 `None`，界面自然回到「尚未配置 AI 大模型」空状态。
4. **编辑非激活模型不误抢占当前启用态**：
   - 新增模型保持默认「保存并启用（`active: true`）」；
   - 编辑已有模型时必须保留其原有 `active` 状态与 `enableTranslate` / `enablePolish` 字段（不强行把正在编辑的备用模型设为当前激活；仅当全局没有任何激活模型时自动兜底激活），且 `App.tsx` 需按 `id` 就地更新（`upsert`），不可每次都 `unshift` 复制新项。
5. **凭证零泄露与防误删体验**：
   - 打开编辑弹窗时**绝不**把原 API Key 明文回填给前端，输入框保持空值 `''`；若 `hasApiKey === true`，展示柔和状态提示「已安全保存密钥（留空保持不变，输入新密钥将覆盖）」；关闭弹窗（取消 / ESC / Android 返回键）时立即清空 `llmKey` 与 `showKey`。
   - 删除提供轻量二次确认（行内「确认删除 / 取消」胶囊，避免桌面或手机端手滑误删带密钥的配置）。

---

### 2. 分层施工规格

#### 2.1 Rust 数据库层（`src-tauri/src/db.rs`）
1. **新增 `delete_llm_profile(&self, id: &str) -> Result<Option<String>, String>`**：
   - 在单条 SQLite 事务（`BEGIN IMMEDIATE` / `COMMIT` / 失败 `ROLLBACK`）中执行：
     - `DELETE FROM llm_profiles WHERE id = ?1`；
     - 查询当前是否仍有 `active = 1` 的记录；若无，则查找 `SELECT id FROM llm_profiles ORDER BY rowid DESC LIMIT 1`，若存在则执行 `UPDATE llm_profiles SET active = 1 WHERE id = ?1` 并返回 `Some(next_id)`；否则返回 `None`；若原本已有其他 `active = 1` 的记录则返回该记录的 `id`。
2. **加固 `save_llm_profile(&self, profile: &LlmProfile) -> Result<(), String>`**：
   - 保持现有「当 `profile.api_key` 为空时按 `id` 复用原有 `api_key_enc`」逻辑；
   - 将 `UPDATE active = 0` 与 `INSERT OR REPLACE` 包裹在单事务中；若写入后表中不存在任何 `active = 1` 的配置，自动把刚保存的 `profile.id` 置为 `active = 1`。
3. **新增数据库单元测试（`#[cfg(test)]`）**：
   - 测试「编辑已有配置留空 `api_key` 保留原密文 + 更新 `base_url`/`model`」、「编辑覆盖新 `api_key`」、「编辑非激活配置不改变原激活项」、「删除当前激活配置自动递补下一条」、「删光最后一条返回 `None`」。

#### 2.2 Rust IPC 与安全加固（`src-tauri/src/commands.rs` + `src-tauri/src/lib.rs`）
1. **新增 Tauri Command `delete_llm_profile(state: State<'_, AppState>, id: String) -> Result<Option<String>, String>`**，并注册至 `src-tauri/src/lib.rs` 的 `tauri::generate_handler!`。
2. **加固 `invoke_llm_chat`（`src-tauri/src/commands.rs`）**：
   - 判断 `has_explicit_profile_id = req.profile_id.as_deref().map(|s| !s.trim().is_empty()).unwrap_or(false)` 与 `has_custom_base_url = req.base_url.as_deref().map(|s| !s.trim().is_empty()).unwrap_or(false)`；
   - 仅当 `has_explicit_profile_id || !has_custom_base_url` 时才调用 `db.get_llm_profile_secret(req.profile_id.as_deref())?`；避免新建模型测试连通性时误借用其他模型的已存 `api_key`。

#### 2.3 前端服务与状态管理（`src/services/mailService.ts` + `src/App.tsx`）
1. **`src/services/mailService.ts`**：
   - 新增 `async deleteLlmProfile(id: string): Promise<string | null>`（Tauri 环境调用 `invoke<string | null>('delete_llm_profile', { id })`，Web 预览模式返回 `null`）。
2. **`src/App.tsx`**：
   - 改造 `onAddLlm`（或新增 `onSaveLlm`，保持清晰语义）支持按 `id` **新增或就地更新**：
     - 同步清理前端内存态 `apiKey: ''`，保留 `hasApiKey: Boolean(profile.apiKey.trim()) || profile.hasApiKey`；
     - 若该 `id` 已存在：就地替换该条记录；仅当 `profile.active === true` 时将其余条目的 `active` 置为 `false`；
     - 若为新增：插入列表头部，并将其余条目的 `active` 置为 `false`；
     - 若结果中全部条目均为 `active: false` 且列表非空，兜底将第一条置为 `active: true`；
     - 调用 `mailService.saveLlmProfile(profile)` 持久化。
   - 新增 `onDeleteLlm(id: string)` 回调并透传给 `SystemSettingsView`：
     - 乐观或等待 `mailService.deleteLlmProfile(id)` 后从 `llmProfiles` 移除该项，并根据后端返回的 `nextActiveId`（Web 预览态则本地取剩余首项）精准更新 `active` 标识。

#### 2.4 前端设置页 UI 交互（`src/views/SystemSettingsView.tsx`）
1. **模型列表卡片（`#llm-section`）**：
   - 每条模型右侧操作区（移动端自适应换行，按钮使用 `linen-touch-compact`）：
     - 非激活项保留「启用此模型」按钮；
     - 新增 **编辑按钮**（`edit` 图标，风格与同页「过滤规则」编辑按钮一致，`aria-label="编辑模型 ${p.name}"`），点击调用 `openEditLlmModal(p)`；
     - 新增 **删除按钮**（`delete_outline` 图标，风格与「过滤规则」删除按钮一致，`aria-label="删除模型 ${p.name}"`）；点击后切换为行内轻量二次确认（「确认删除」红色小胶囊 + 「取消」小胶囊），防止桌面/手机端手滑误删。
   - 卡片信息行顺手展示密钥状态小标记（`已配置密钥` / `未配置密钥`），一目了然。
2. **复用并升级 AI 模型表单弹窗（`ResponsiveFormSheet`）**：
   - 新增状态 `editingLlmId: string | null`、`editingLlmMeta: { active: boolean; hasApiKey: boolean; enableTranslate?: boolean; enablePolish?: boolean } | null`、`confirmDeleteLlmId: string | null`；
   - **打开新建模式 `openCreateLlmModal()`**：重置 `editingLlmId = null`、`editingLlmMeta = null`、恢复默认模板与空白 `llmKey`、`llmConnStatus = '待验证'`；
   - **打开编辑模式 `openEditLlmModal(profile)`**：
     - 填入 `editingLlmId = profile.id`、`editingLlmMeta`、`llmName = profile.name`、`llmUrl = profile.baseUrl`、`llmModel = profile.model`、`llmTemp = String(profile.temperature)`；
     - 规范化 `llmApiFormat`：`profile.apiFormat === 'anthropic' || (!profile.apiFormat && profile.baseUrl.toLowerCase().includes('anthropic')) ? 'anthropic' : 'openai'`；
     - `llmKey = ''`（严禁回填明文）、`showKey = false`、`activePreset = null`（不误高亮模板）、`llmConnStatus = '待验证'`；
   - **关闭弹窗 `closeLlmModal()`**（同时绑定 `onClose` 与 `useMobileBackHandler`）：清空 `llmKey`、`showKey`、`editingLlmId`、`editingLlmMeta`、`llmConnStatus`；
   - **弹窗文案随模式切换**：
     - 标题：新增「添加自定义大模型」 / 编辑「编辑 AI 大模型配置」；
     - API Key 输入框：编辑且 `editingLlmMeta?.hasApiKey` 为 `true` 时显示 `placeholder="已加密保存，留空保持原密钥，输入新值将覆盖"` 及绿色提示徽章；
     - 测试连通性 `handleTestLlm()`：编辑模式下显式传递 `profileId: editingLlmId`，新建模式下不传 `profileId`（且若 `llmKey` 为空、非本地 `localhost`/`127.0.0.1` 地址时直接提示「请先填写 API Key 再测试连接」）；
     - 主提交按钮：新增「保存并启用模型」 / 编辑「保存修改」。

---

### 3. QA 排雷与验收清单
1. **编辑保留密钥**：修改已有模型名称或 Model ID 且 API Key 留空 → 保存后 `hasApiKey` 仍为 `true`，邮件翻译与「测试连通性」仍可正常调用原加密密钥。
2. **编辑替换密钥**：编辑时填入新 API Key → 保存后立即以新密钥生效，关闭再打开编辑弹窗输入框仍为空（无明文残留）。
3. **测试连通性防串号**：系统存在激活模型 A，用户编辑未激活模型 B 并留空 Key 点测试 → 必须使用 B 的密钥而非 A；新建模型留空 Key 点测试 → 绝不借用 A 的密钥。
4. **删除递补与全删兜底**：
   - 有 2 个模型时删掉当前激活模型 → 另一个自动变为「当前启用」；
   - 删掉最后一个模型 → 列表显示「尚未配置 AI 大模型」空状态，重启客户端后依然干净无残留。
5. **移动端适配**：在窄屏手机视图下，模型卡片按钮组不溢出、编辑弹窗支持 Android 物理返回键关闭并清空口令 state。

---

### 4. 改动文件范围
- `src-tauri/src/db.rs`（新增 `delete_llm_profile` 单事务删除与递补激活、加固 `save_llm_profile` 事务与激活不变式、新增对应单元测试）
- `src-tauri/src/commands.rs`（新增 `delete_llm_profile` 命令、加固 `invoke_llm_chat` 防止新建测试借用其他配置密钥）
- `src-tauri/src/lib.rs`（注册 `commands::delete_llm_profile`）
- `src/services/mailService.ts`（新增 `deleteLlmProfile` IPC 封装）
- `src/App.tsx`（升级 `onAddLlm` 支持编辑就地更新，新增 `onDeleteLlm` 并同步最新激活项）
- `src/views/SystemSettingsView.tsx`（列表卡片新增编辑按钮与行内二次确认删除按钮，复用弹窗支持编辑模式与安全留空密钥测试）

### 5. 给施工 AI 的可直接复制指令
> 请严格参照本规格书及仓库根目录 `GEMINI.md` 施工，完整 Prompt 见本次架构师对话输出《AI Studio 施工专用 Prompt》。


---

## 功能规格书：Android 移动端全量去桌面冗余审计与精简 (Android Desktop-Only Feature Cleanup Spec)

> **制定日期**：2026-12-14
> **架构基线**：`cd35b76`（v1.1.3+）
> **目标**：彻底清查并消除 Android 手机端/平板端中所有仅属于 Windows/macOS 桌面端的设置开关、快捷键徽章、桌面托盘/便携版文案与无效事件监听，让 Android 客户端回归纯粹的原生移动体验；同时**严守跨端配置无损原则**（只做 UI 条件隐藏与文案移动端适配，绝不删改或清空数据库中已有桌面端偏好字段，保证 `.linenbackup` 在 Windows ↔ Android 双向迁移零丢失）。

---

### 1. 统一判断标准与架构铁律

1. **唯一判定条件**：全前端统一复用 `mailService.isMobileNative()`（即 `isTauriRuntime() && isMobileUserAgent()`）：
   - 仅在真正的 Android App（Tauri 移动端运行时）为 `true`；
   - Windows / macOS 桌面客户端及开发态桌面浏览器预览均为 `false`，**零影响桌面端任何现有功能**。
2. **跨端配置无损红线**：
   - `profile.enableShortcuts`、`systemSettings.minimizeToTray`、`systemSettings.syncFrequency` 等所有数据库字段及加密备份字段**保持原样不动**；
   - 在 Android 上修改同一页面的其他开关（如「极简阅读模式」「夜间免打扰」「自动检查更新」）时，绝不可把隐藏掉的桌面配置覆盖为空或错误默认值。

---

### 2. 全仓库 Android 端去桌面冗余清查清单（共 4 个视图、10 处精确改造）

#### 2.1 `src/views/AccountSettingsView.tsx`（账户与资料页 — 2 处）
1. **隐藏「启用单键快捷键」开关并同步修正分组名称（`L854`、`L1129`、`L1149-1168`）**：
   - 手机触屏无 `J/K/E/R/F` 单键键盘操作，当 `isMobileNative` 为 `true` 时：
     - 隐藏整条「启用单键快捷键」开关项及其配套分割线（避免出现连续双分割线）；
     - 左侧锚点导航项（`L854`）与卡片标题（`L1129`）由「阅读与快捷键偏好」改为「阅读与免打扰偏好」（桌面端保持「阅读与快捷键偏好」）。
2. **「安全与设备管理」运行环境说明去便携版/沙盒路径冗余（`L1201-1205`）**：
   - Android 端无 `portableMode` 便携模式，且 `/data/user/0/cn.linenmail.desktop/files` 沙盒路径对手机用户无可读价值；
   - `isMobileNative` 为 `true` 时显示简洁文案：`运行环境：素笺 Android 客户端（本地 SQLite 加密存储）`；
   - 桌面端保持原有便携模式与数据目录完整展示。

#### 2.2 `src/views/SystemSettingsView.tsx`（系统设置页 — 4 处）
3. **隐藏「关闭窗口时最小化到系统托盘」开关（`L2056-2075`）**：
   - Android 无窗口关闭拦截、无系统托盘、无桌面后台常驻守护进程；
   - 当 `isMobileNative` 为 `true` 时，隐藏「关闭窗口时最小化到系统托盘」开关行及其上方/下方冗余分割线，保留 `systemSettings.minimizeToTray` 数据库原值不动。
4. **「收件同步频率」文案与「实时推送」展示移动端适配（`L2021-2054`）**：
   - 核查后端 `src-tauri/src/lib.rs`，IMAP IDLE 后台长连接仅在 `#[cfg(desktop)]` 桌面端运行，Android 端依靠「切回前台自动增量同步 + 应用内定时轮询」；
   - 当 `isMobileNative` 为 `true` 时：
     - 副标题改为移动端专属说明：`应用切回前台时自动增量同步新邮件；也可按需设置应用内定时刷新频率或手动同步`（去掉桌面端 IMAP IDLE 技术细节）；
     - 分段按钮中，内部存储值仍保持 `'实时推送' | '每 5 分钟' | '每 15 分钟' | '手动'`（与跨端加密备份 100% 兼容），但 Android 端界面上将 `'实时推送'` 的显示文案映射为 **`切回前台自动`**（桌面端保持 `'实时推送'`），避免误导手机用户以为杀后台也能实时推送。
5. **「个人标签」区去掉右键/数字键说明与 `键 1`–`键 9` 快捷键徽章（`L1579`、`L1634-1641`）**：
   - 当 `isMobileNative` 为 `true` 时：
     - 隐藏每个标签名旁边的 `键 1`–`键 9` 数字快捷键灰底徽章；
     - 卡片副标题改为：`统一管理邮件个人标签与颜色。可在邮件详情操作菜单中为邮件贴标签，也可在自动过滤规则中选择使用。`（去掉“列表右键菜单或直接按数字键 1–9（按 0 清除）”桌面描述）。
6. **「软件更新与关于」卡片描述去掉 `portable.flag` 便携版说明（`L2224-2226`）**：
   - 当 `isMobileNative` 为 `true` 时，描述文案改为：`素笺 LinenMail · 本地优先的极简邮件客户端。所有新版 APK 下载后均会强制校验 SHA-256 完整性，支持应用内直接拉起系统安装。`（桌面端保持原便携版保留 `portable.flag` 说明）。

#### 2.3 `src/views/MainInboxView.tsx`（收件箱与邮件详情页 — 3 处）
7. **Android 端彻底禁用全局单键键盘监听（`L895-896`）**：
   - 组件内定义 `const isMobileNative = mailService.isMobileNative();`；
   - 单键快捷键 `useEffect` 首行改为 `if (!enableShortcuts || isMobileNative) return;`，彻底杜绝 Android 端软键盘/外接键盘误触单键操作。
8. **快速回复框 placeholder 去掉 `Ctrl/⌘ + Enter` 快捷键提示（`L2727`）**：
   - `placeholder={isMobileNative ? '输入回复内容...' : \`输入回复内容，按 ${isMac ? '⌘' : 'Ctrl'} + Enter 快速发送...\`}`。
9. **横屏/折叠屏/平板 Android 设备的键盘图例与标签快捷键角标彻底隔离（`L1848-1868`、`L2148`、`L2169-2171`、`L2198-2202`）**：
   - 邮件列表底栏（`L1848-1891`）：当 `isMobileNative` 为 `true` 时仅隐藏左侧的 `J/K 切换 · E 归档 · R 回复` 键盘图例块，保留右侧同步状态按钮（并通过 `ml-auto` 右对齐）；
   - 顶栏标签选择器弹层（`L2148`、`L2169-2171`、`L2198-2202`）：当 `isMobileNative` 为 `true` 时隐藏「快捷键 1–9」标题和列表右侧数字角标 `1`–`9`（`title` 属性同步去快捷键文案）。

#### 2.4 `src/views/ComposeView.tsx`（写信页 — 1 处）
10. **Android 端跳过 Tauri 桌面 OS 拖拽文件监听并隐藏拖拽提示文案（`L186-188`、`L1151`）**：
    - `L187` 原判断 `if (!mailService.isDesktop()) return;` 在 Android Tauri 中会放行并无意义挂载桌面窗口 `onDragDropEvent`；改为 `if (!mailService.isDesktop() || mailService.isMobileNative()) return;`；
    - 底部工具栏「支持从外部直接拖入文件，自动添加文件名到主题」提示（`L1151`）增加 `!isMobileNative` 判断，避免在 Android 横屏大屏/平板（`>= 640px`）上误显示桌面拖拽提示（同时保留旁边的「添加附件」按钮）。

---

### 3. 明确保留在 Android 端的功能（严禁误删）
- 账户与资料页：关联邮箱账户、通讯录同步与导入（CardDAV / VCF / CSV）、默认邮件签名、发信撤回缓冲时间、极简阅读模式、夜间静默免打扰、配置一键加密备份与恢复；
- 系统设置页：自动过滤规则（保持已有 Android 两态通知开关，继续隐藏 Windows 桌面弹窗样式）、个人标签增删改查、AI 翻译与大模型配置、自动转发与休假回复、黑名单、收件同步频率、新邮件系统通知、清理本地缓存、软件更新与国内镜像加速。

---

### 4. QA 排雷与验收清单
1. **桌面端零回归**：Windows/macOS 桌面端和桌面浏览器预览中，`isMobileNative === false`，所有单键快捷键开关、托盘开关、标签 `键 1–9` 徽章、拖拽提示、`Ctrl + Enter` 提示均保持 100% 原貌。
2. **分割线无双线/空隙**：隐藏「启用单键快捷键」与「关闭窗口时最小化到系统托盘」时，必须连同对应的 `<div className="h-px ...">` 一并条件渲染，绝不残留连续两条分割线。
3. **跨端备份互不破坏**：从 Windows 导出包含 `enableShortcuts: true`、`minimizeToTray: true`、`syncFrequency: "实时推送"` 的 `.linenbackup`，在 Android 恢复后再修改其他设置并重新导出，原桌面端字段值应完整保留。
4. **编译零报错**：`npx tsc --noEmit`、`npm run build`、`cargo check` 全部 0 错误。

---

### 5. 改动文件范围（纯前端改造，不改 Rust / SQLite 结构）
- `src/views/AccountSettingsView.tsx`
- `src/views/SystemSettingsView.tsx`
- `src/views/MainInboxView.tsx`
- `src/views/ComposeView.tsx`

### 6. 给施工 AI 的可直接复制指令
> 请严格参照本规格书及仓库根目录 `GEMINI.md` 施工，完整 Prompt 见本次架构师对话输出《AI Studio 施工专用 Prompt》。


---

## 功能规格书：手机端收件箱顶部极简双层紧致重构 (Mobile Inbox Compact Header & FAB Spec)

> **制定日期**：2026-12-14
> **架构基线**：`908510d`（v1.1.3+）
> **问题现状**：手机端（`< md`）收件箱顶部存在严重的「五层叠罗汉」问题——`AppHeader` 悬浮白胶囊（~72px）+ `AccountSwitcher` 整行胶囊（~56px）+ `MailFolderStrip` 整行胶囊（~56px）+ 重复的 `收件箱 · 共6封` 大标题行（~44px）+ 筛选条（~48px）+ 顶部边距，总计吃掉 **~305px**（近半个屏幕！），导致列表区仅能露出 2–3 封邮件，且「收件箱 / 封数」与「同步/刷新」均重复出现两次。
> **核心目标**：仅针对移动端（`< md`），将顶部五层叠罗汉合并压缩为 **「2 层紧致顶栏（总高 ~86px）+ 右下角悬浮写信 FAB + 统一账户/文件夹底部抽屉」**，直接释放 **>215px** 纵向空间，首屏流畅展示 **6–7 封完整邮件**；**桌面端（`>= md`）100% 保持原貌零变动**。

---

### 1. 移动端收件箱全新双层结构设计（仅 `< md`，桌面 `>= md` 零改动）

#### 1.1 第 1 层：单行极简主顶栏（高度 ~44px，通栏轻底，取消笨重厚白浮卡）
- **由 `MainInboxView` 在 `< md` 独立接管收件箱主顶栏**（`App.tsx` 在 `activeRoute === 'inbox'` 时将外层 `<AppHeader>` 包裹器设为 `hidden md:block`，`drafts`/`contacts` 路由继续保留 `AppHeader`）：
- **常态模式（单行 `h-11`）**：
  - **左侧（统一导航抽屉触发器）**：
    - 点击直接打开合并后的移动端底部抽屉（顶部切换邮箱账户 + 下方切换/新建/刷新全部文件夹）；
    - 显示内容：`[菜单/文件夹图标]` + **当前文件夹名**（如 `收件箱`，粗体 `text-title-lg truncate`）+ 下拉箭头 `expand_more` + 紧凑灰字数量（如 `6` 或 `3 未读`，搜索态显示匹配数）；
    - 若用户多账户且当前选中了某个单账户（`selectedAccountId !== 'all'`），在文件夹名旁以超紧凑胶囊或副标（`text-[11px]`）显示该账户简名（如首字徽章或短备注），不另起新行！
  - **右侧（仅 2 个紧凑图标按钮，`w-9 h-9 linen-touch-compact`）**：
    - **`🔍 搜索`**：点击后第 1 层原地切换为单行圆角搜索输入框（自动 focus、支持清除按钮与关闭按钮，并注册 `useMobileBackHandler` 按 Android 物理返回键关闭并清空搜索），**不额外增加一行高度**；
    - **`🔄 同步`**：合并原先顶栏与文件夹条上重复的两个刷新图标（点击执行 `onSyncNow` 或当前文件夹同步，带旋转态）。
- **搜索激活态（`mobileSearchOpen || searchQuery.trim().length > 0`）**：
  - 第 1 层整行变为紧凑圆角搜索框（`h-10`），含搜索图标、`<input type="search">`、清空按钮与「取消」关闭按钮；
  - 若需要切换「全部文件夹 / 仅当前文件夹」搜索范围，仅在输入关键词有结果时于第 2 层紧凑呈现（平时零占位）。

#### 1.2 第 2 层：紧凑单行横向筛选条（高度 ~34px，单行不换行）
- 采用 `flex items-center justify-between gap-1.5`（左侧横向可滑 `overflow-x-auto no-scrollbar` 绝不折行成两行！）：
  - **左侧筛选胶囊**：`全部` / `未读` / `星标` / `附件`（高度压缩至 `h-7 px-2.5 text-label-sm rounded-full linen-touch-compact`，告别臃肿大按钮）；
  - **右侧轻量上下文操作（按需出现，不另起一行）**：
    - 有 `tagFilter` 时：显示可点击 `×` 清除的紧凑标签胶囊；
    - 在 `trash` 文件夹且非空时：显示紧凑红色「清空」胶囊按钮；
    - 多账户（`accounts.length > 1`）且无上述互斥占用时：显示一枚极轻的账户快切小徽章（如 `全部 2 账户 ▾` 或单账户首字徽章，点击同样打开统一抽屉，方便一眼识别当前账户范围）。

#### 1.3 统一账户与文件夹底部抽屉（复用升级 `MailFolderStrip`）
- 改造 `src/components/MailFolderStrip.tsx` 的 `layout="mobile-inline"` 模式：
  - 新增可选受控 Props：
    - `mobileOpenControlled?: boolean`、`onMobileOpenChange?: (open: boolean) => void`（允许外部主顶栏触发打开抽屉，且保留既有非受控回退，不破坏 `DraftsView` 等其他调用方！）；
    - `hideMobileTriggerBar?: boolean`（收件箱移动端传入 `true`，彻底隐藏原来占 52px 的独立横条）；
    - `mobileDrawerHeader?: React.ReactNode`（抽屉顶部插槽：在收件箱移动端，将多账户 `<AccountSwitcher>` 或紧致内联账户列表直接渲染在抽屉顶部，点击账户即可切换并关闭抽屉或联动刷新文件夹列表！）。
- **原有完整能力 100% 保留在抽屉内**：
  - 账户切换（全部邮箱 / 单个邮箱 / 管理邮箱账户）；
  - 全部核心文件夹（收件箱 / 已发送 / 草稿箱 / 归档 / 已删除 / 垃圾邮件）与自定义 IMAP 文件夹；
  - 文件夹搜索（自定义文件夹 >= 6 个时显示）、新建邮箱文件夹、刷新文件夹列表；
  - 完整保留 `useMobileBackHandler` 支持 Android 系统物理返回键关闭抽屉。

#### 1.4 移动端右下角悬浮写信按钮（FAB）
- 在 `MainInboxView.tsx` 中，当处于移动端列表态（`md:hidden`、`!mobileDetailOpen`、且当前未打开文件夹抽屉/操作菜单/清空确认弹窗）时，于右下角渲染一枚精致的素笺赤陶色悬浮写信按钮（FAB）：
  - 定位：`fixed right-4 bottom-[calc(4.5rem+env(safe-area-inset-bottom,0px))] z-30`（刚好悬于 `MobileBottomNav` 上方，单手大拇指轻松触达）；
  - 造型：`w-13 h-13` 圆形或 `h-12 px-4 rounded-full` 紧凑胶囊（`bg-light-primary text-light-on-primary shadow-[0_8px_24px_-4px_rgba(144,63,0,0.42)] active:scale-95 transition-transform`），含 `edit_square` 图标（圆形推荐更省遮挡面积，`aria-label="写信"`）；
  - 邮件列表底部预留 `pb-24 md:pb-0`，保证滚动到最底部时最后一封邮件也能完整避开 FAB 与底栏。

#### 1.5 移动端容器留白与邮件卡片适度紧致化（仅 `< md`）
- **`src/App.tsx` 外容器（`L2135`）**：
  - 移动端在 `activeRoute === 'inbox'` 时将顶部留白与间隙收紧：`px-2.5 pt-[calc(0.25rem+env(safe-area-inset-top,0px))] pb-0 gap-1.5 md:px-6 md:gap-5`（`drafts`/`contacts` 亦将 `gap-4` 适度收紧为 `gap-2.5 md:gap-5`）；
  - 当新版本横幅 `UpdateNoticeBanner` 出现时，紧凑衔接不留巨大空白。
- **`src/views/MainInboxView.tsx` 邮件列表与卡片（仅 `< md`）**：
  - 列表外层 `gap-2.5 md:gap-3` 收紧为 `gap-1.5 md:gap-3`；
  - 列表项间距 `gap-1 md:gap-1.5`；
  - 单个邮件行（`L1626`）：`px-2.5 py-2 md:p-gutter-md`、`gap-2.5 md:gap-gutter-md`、`flex-col gap-0.5 md:gap-gutter-xs`；
  - 发件人+时间（1 行）+ 主题（1 行 `truncate`）+ 预览摘要（1 行 `truncate`），单封邮件移动端高度控制在 **~76–82px**；
  - 桌面端（`md:` 及以上）所有 padding、字体与间距 100% 保持原样！

---

### 2. QA 排雷与边缘场景清单
1. **桌面端（`>= md`）与平板宽屏零回归**：
   - 桌面端 `<AppHeader>`、`<AccountSwitcher>`、`<MailFolderStrip layout="sidebar">`、大标题 `<h1>`、`p-gutter-md` 卡片与无 FAB 状态必须 100% 与改造前一致。
2. **其他路由（`drafts`、`contacts`、`account`、`system-settings`）不受影响**：
   - `App.tsx` 仅在 `activeRoute === 'inbox'` 时于 `< md` 隐藏 `<AppHeader>`；切到草稿箱或联系人时顶部导航搜索栏仍正常工作。
   - `MailFolderStrip` 新增 Props 全部为可选，不破坏 `DraftsView.tsx` 中既有的调用。
3. **Android 物理返回键优先级无冲突**：
   - 手机端收件箱主顶栏展开搜索态时，按返回键关闭搜索并清空 `searchQuery`；
   - 展开统一账户/文件夹底部抽屉时，按返回键先关闭抽屉；
   - 进入邮件详情（`mobileDetailOpen === true`）时，隐藏移动端主顶栏与悬浮写信 FAB，按返回键回到邮件列表。
4. **单账户 vs 多账户兼容**：
   - 单账户用户打开底部抽屉时，不显示多余的账户切换区（直接展示文件夹列表）；
   - 多账户用户打开底部抽屉时，顶部清晰展示「全部邮箱」与各已关联邮箱切换项，切换账户后立即更新收件箱列表与顶部当前账户提示。
5. **移动端触摸与防遮挡**：
   - 顶栏按钮与筛选胶囊添加 `linen-touch-compact` 防止全局 `44px` 规则撑爆高度；
   - 悬浮 FAB 不遮挡邮件详情页、底部抽屉、操作菜单或新建文件夹表单，且列表底部 `pb-24` 确保末条邮件可完整滑出。

---

### 3. 改动文件范围（纯前端改造，不改 Rust / SQLite）
- `src/App.tsx`（收件箱路由 `< md` 隐藏 `<AppHeader>` 并收紧移动端顶部外容器 padding/gap；向 `MainInboxView` 透传 `onSearchChange` 与 `onCompose`）
- `src/components/MailFolderStrip.tsx`（`mobile-inline` 模式新增可选受控开关 `mobileOpenControlled` / `onMobileOpenChange`、`hideMobileTriggerBar` 与 `mobileDrawerHeader` 插槽）
- `src/components/AccountSwitcher.tsx`（可选支持在移动端抽屉内以紧凑内联列表模式展示，或直接复用下拉/卡片态，确保在抽屉内点击顺滑无 `z-index` 裁剪问题）
- `src/views/MainInboxView.tsx`（移动端新增 44px 单行主顶栏 + 34px 紧凑单行筛选条 + 右下角悬浮写信 FAB；隐藏移动端独立的 `AccountSwitcher` 行与重复 `h1` 大标题行；收紧移动端邮件卡片内边距与行距；完整接入统一账户/文件夹抽屉与移动端搜索返回键拦截）

### 4. 给施工 AI 的可直接复制指令
> 请严格参照本规格书及仓库根目录 `GEMINI.md` 施工，完整 Prompt 见本次架构师对话输出《AI Studio 施工专用 Prompt》。


---

## 功能规格书：手机端四大主 Tab 顶部栏视觉与高度大一统 (Mobile Unified Compact Header Spec)

> **制定日期**：2026-12-14
> **问题现状**：手机端（`< md`）重构完收件箱顶栏后，四个主 Tab 的顶栏风格严重割裂：
> - 「邮件（收件箱）」采用 44px 极简暖白通栏（无厚白浮卡、无外阴影），干净紧致；
> - 「联系人」与「草稿箱」仍挂载老式 `AppHeader` 厚白大圆角悬浮胶囊（`素笺 Logo + 搜索 + 同步 + 写信`，~60px），下方又重复出现标题行；
> - 「系统设置」与「账户与管理」仍采用厚白圆角阴影浮卡（`rounded-xl bg-light-surface-container-lowest shadow-...`，~56px）；
> 导致切换底部 Tab 时顶部高度、背景材质与排版位置明显跳动。
> **核心目标**：以新版「邮件（收件箱）」44px 极简原生通栏为唯一视觉标杆，**将手机端（`< md`）全部 4 个底部 Tab（邮件、联系人、设置、账户）以及草稿箱的顶部栏做到像素级视觉大一统**；桌面端（`>= md`）100% 保持原貌零改动！

---

### 1. 手机端（`< md`）统一顶栏视觉标尺（四页一像素不差）

所有 4 个底部 Tab 及草稿箱在 `< md` 下严格遵循以下完全一致的几何与视觉规范：
- **外层顶部留白容器**：
  - 无顶部更新横幅时：`px-3 pt-[calc(0.25rem+env(safe-area-inset-top,0px))] pb-1`；
  - 有顶部更新横幅（`hasTopBanner === true`）时：`px-3 pt-1 pb-1`（不再叠加重复安全区）；
- **顶栏本体样式（仅 `< md`，`md:` 及以上保留原桌面圆角白浮卡）**：
  - **背景**：直接融于页面暖白背景 `bg-light-surface`（**移除**移动端白底浮卡、**移除**圆角卡片与外阴影，仅保留 `md:bg-light-surface-container-lowest md:rounded-xl md:shadow-[0_8px_28px_-6px_rgba(35,25,20,0.06)]`）；
  - **固定高度与内边距**：`h-11 px-0.5 flex items-center justify-between gap-2`（44px 严格对齐，切换任意 Tab 顶部纹丝不动）；
- **左侧统一结构**：
  - `[Material 图标 (20px, text-light-primary, shrink-0)]` + `[页面主标题 (font-headline text-title-lg text-light-on-surface truncate)]` + 可选紧致计数/下拉箭头；
- **右侧统一结构**：
  - 图标按钮统一 `w-9 h-9 rounded-full linen-touch-compact`（无多余大红胶囊按钮），状态提示统一 `font-label text-label-sm text-light-on-surface-variant`。

---

### 2. 五大视图逐页精确对齐方案

1. **`src/App.tsx`**：
   - 将 `<AppHeader>` 的外层包裹容器统一设为 `hidden md:block shrink-0`（移动端 `< md` 彻底不再渲染老式厚白 `AppHeader`，由各视图各自渲染严格同款的 44px 原生通栏；桌面端 `>= md` 保持原样不变）；
   - 移动端（`< md`）主容器在 `inbox` / `drafts` / `contacts` 三个路由统一使用完全一致的外边距：`px-3 pt-[calc(0.25rem+env(safe-area-inset-top,0px))] pb-0 gap-1.5`（有更新横幅时 `pt-1`）；
   - 向 `ContactsView` 与 `DraftsView` 透传 `onSearchChange={setSearchQuery}`（供两页在 44px 顶栏点击 🔍 原地展开单行搜索框）；
   - 向 `SystemSettingsView` 补齐 `hasTopBanner={showUpdateBanner}`（修复设置页在有更新横幅时多出重复顶部安全区的小问题）。

2. **邮件 · 收件箱（`src/views/MainInboxView.tsx`）— 标杆对齐**：
   - 保持现有 44px 极简原生通栏：左侧 `[文件夹图标] 收件箱 ⌄ 6 [单账户极轻标]`，右侧 `[🔍] [🔄]`；
   - 确保顶栏左右内边距（`px-0.5`）、标题字号（`font-headline text-title-lg`）、图标尺寸（`text-[20px] text-light-primary`）与其余 3 个 Tab 完全一致。

3. **联系人（`src/views/ContactsView.tsx`）— 彻底告别老白卡 + 省 90px 高度**：
   - 将原桌面标题行 `<h1>联系人与通讯录</h1>` 改为 `hidden md:flex`；
   - 在 `< md` 且 `!mobileDetailOpen` 时顶部渲染与收件箱 100% 同款的 44px 原生通栏：
     - **常态**：左侧 `[group 图标 (20px, text-light-primary)]` + `联系人`（`font-headline text-title-lg`）+ 紧凑计数 `{filteredContacts.length}`；右侧仅放 `🔍` 搜索图标按钮（`w-9 h-9 linen-touch-compact`）；
     - **搜索激活态**（`mobileSearchOpen || searchQuery.trim().length > 0`）：整行原地切换为单行圆角搜索框（支持中文/拼音首字母检索，注册 `useMobileBackHandler` 支持 Android 返回键关闭并清空）；
   - 紧接下方一行紧凑横向筛选条（`全部联系人 / 星标常用 / 企业·团队`，移动端采用 `h-7 px-2.5 text-label-sm linen-touch-compact` 与收件箱筛选条完全同款！）。

4. **草稿箱（`src/views/DraftsView.tsx`）— 与收件箱同款无缝衔接**：
   - 在 `< md` 且 `!mobileDetailOpen` 时，隐藏原独立的 `<AccountSwitcher>` 行与重复大标题，顶部渲染与收件箱同款的 44px 原生通栏：
     - 左侧：`[drafts 图标] 草稿箱 ⌄` + 计数（点击同样呼出统一账户/文件夹底部抽屉，随时切回收件箱或其他文件夹）；
     - 右侧：`🔍 搜索`（原地展开搜索）+ `🔄 同步`（若有 `canSyncDrafts && onSyncDrafts`）或右下角悬浮写信 FAB。

5. **系统设置（`src/views/SystemSettingsView.tsx`）& 账户与管理（`src/views/AccountSettingsView.tsx`）**：
   - **移动端（`< md`）去厚白浮卡**：两页顶部的 `<header>` 类名统一改为：
     - `w-full min-w-0 h-11 md:h-auto px-0.5 md:bg-light-surface-container-lowest md:rounded-xl md:px-gutter-lg md:py-gutter-md md:shadow-[0_8px_28px_-6px_rgba(35,25,20,0.06)] flex items-center justify-between gap-2 md:gap-gutter-lg`
   - 外层容器顶部留白统一为：
     - `w-full max-w-[1720px] mx-auto px-3 ${hasTopBanner ? 'pt-1' : 'pt-[calc(0.25rem+env(safe-area-inset-top,0px))]'} pb-1 md:px-6 md:pt-3 md:pb-3`
   - 左侧标题在移动端补齐统一 20px 主色图标（`md:hidden` 显示，桌面端保持原返回按钮+分割线+标题不变！）：
     - 系统设置：`tune` 图标 + `系统设置`；
     - 账户与管理：`manage_accounts` 图标 + `账户与管理`；
   - 右侧保留清爽紧凑的 `✓ 更改自动生效` 状态徽章（`font-label text-label-sm text-light-on-surface-variant`）。

---

### 3. QA 验收硬指标
1. **四 Tab 切换零跳动**：在手机竖屏下依次点击底部「邮件 → 联系人 → 设置 → 账户」，顶部 44px 通栏的高度、上下边距、暖白背景材质、左侧图标+标题基线必须完全对齐，无厚白浮卡闪现。
2. **桌面端（`>= md`）100% 零回归**：桌面端 `<AppHeader>`、`ContactsView`、`DraftsView`、`SystemSettingsView`、`AccountSettingsView` 的圆角白底顶栏、返回按钮与阴影全部原封不动。
3. **搜索与返回键体验一致**：联系人页与草稿箱的移动端原地搜索均注册 `useMobileBackHandler`，按 Android 返回键退出并清空关键词。
4. **编译零报错**：`npx tsc --noEmit` 与 `npm run build` 均 0 错误。

---

### 4. 改动文件范围（纯前端改造，不改 Rust / SQLite）
- `src/App.tsx`
- `src/views/MainInboxView.tsx`（核对对齐标尺细节）
- `src/views/ContactsView.tsx`
- `src/views/DraftsView.tsx`
- `src/views/SystemSettingsView.tsx`
- `src/views/AccountSettingsView.tsx`

### 5. 给施工 AI 的可直接复制指令
> 请严格参照本规格书及仓库根目录 `GEMINI.md` 施工，完整 Prompt 见本次架构师对话输出《AI Studio 施工专用 Prompt》。


---

## Bug 修复规格书：根治 PC 端无边框窗口偶发无法拖动问题 (Desktop Frameless Window Drag Reliability Spec)

> **制定日期**：2026-12-14
> **架构基线**：`6175090`（v1.1.4）
> **用户反馈现象**：PC 端（Windows 无边框 `decorations: false`）在某些情况下点击标题栏无法拖动窗口位置，但只要去拖动窗口边缘修改一下窗口大小（Resize），立刻就能正常拖动窗口位置。

---

### 1. 深度根因解剖（为何「偶发拖不动，一 Resize 立刻恢复」）

结合 [DesktopTitleBar.tsx](src/components/DesktopTitleBar.tsx) 与 [lib.rs](src-tauri/src/lib.rs) 代码，锁定以下 4 条叠加根因：
1. **最大化 / Aero Snap 贴边状态下直接 `startDragging()` 在 Windows 无边框窗口失效（主因）**：
   - 无边框窗口（`decorations: false`）没有原生 `WS_CAPTION` 的“拖离最大化还原”机制；当窗口处于 `WS_MAXIMIZE`（双击最大化、拖到顶边触发 Aero Snap 或系统恢复残留最大化）时，直接调 `startDragging()` 发送的 `WM_NCLBUTTONDOWN(HTCAPTION)` 会被 Windows 静默忽略导致窗口纹丝不动；而拖动窗口边框 Resize 会强制退出 `WS_MAXIMIZE` 并刷新非客户区状态，因此一 Resize 立刻恢复。
2. **WebView2 失焦激活期 / 文本选区抢占 `SetCapture` 导致异步 `startDragging()` 被吞**：
   - 当前 `handleDragMouseDown` 未调用 `e.preventDefault()`，也未清理残留选区；且当窗口处于后台未获焦态直接按住标题栏拖动时，WebView2 正在处理 `WM_MOUSEACTIVATE`，异步 IPC 到达 Rust 触发 `start_dragging()` 时容易被 Windows 丢弃；
   - 原代码还写死了 `e.button !== 0 || e.buttons !== 1` 与 `e.detail === 1`（连续快速操作触发 `e.detail >= 3` 时拖动完全被跳过）。
3. **缺少“系统接管失败自愈重试”机制**：
   - 在 Windows 上，只要 `start_dragging()` 成功进入系统拖拽循环，WebView2 就会释放鼠标捕获且**不再收到**后续 `mousemove`；反之如果左键按住拖了 `>= 4px` 前端依然收到了 `mousemove`，100% 说明首次 `start_dragging()` 被系统静默吞掉了，但原代码没有任何自愈重试。
4. **系统托盘恢复顺序隐患**：
   - `src-tauri/src/lib.rs`（3 处）与 `src-tauri/src/commands.rs` 中恢复主窗口写的是 `win.show(); win.unminimize(); win.set_focus();`，在 Windows 上应严格先 `unminimize()` 再 `show()` 再 `set_focus()`，避免残留最小化/失焦幽灵态。

---

### 2. 前后端协同治本方案

#### 2.1 Rust 后端：新增统一窗口拖动命令与规范托盘恢复顺序
1. **新增统一窗口恢复辅助函数（`src-tauri/src/lib.rs` & `commands.rs`）**：
   - 所有桌面端唤醒主窗口路径（托盘「打开 / 写信 / 左键点击」与通知点击唤醒）统一按顺序执行：
     1. `let _ = win.unminimize();`
     2. `let _ = win.show();`
     3. `let _ = win.set_focus();`
2. **新增 Tauri Command `start_window_drag`（`src-tauri/src/commands.rs` + 注册到 `src-tauri/src/lib.rs`）**：
   - 签名：`pub fn start_window_drag(app: AppHandle, unmaximize_if_needed: Option<bool>, cursor_x_ratio: Option<f64>) -> Result<(), String>`
   - **`#[cfg(not(desktop))]`**：直接 `let _ = (app, unmaximize_if_needed, cursor_x_ratio); Ok(())`，确保 Android 交叉编译零警告零报错！
   - **`#[cfg(desktop)]`**：
     - 获取 `main` 窗口 `let Some(win) = app.get_webview_window("main") else { return Ok(()); };`；
     - 若 `win.is_minimized().unwrap_or(false)` 则先 `let _ = win.unminimize();`；
     - 若 `!win.is_focused().unwrap_or(true)` 则先 `let _ = win.set_focus();`；
     - 若 `unmaximize_if_needed.unwrap_or(false) && win.is_maximized().unwrap_or(false)`：
       - 先读取当前物理光标坐标 `cursor_pos = win.cursor_position().ok()`；
       - 执行 `let _ = win.unmaximize();`；
       - 读取还原后的窗口物理外框尺寸 `outer_size = win.outer_size().ok()`，若两者均有效，则将窗口重新定位到光标正下方：
         - `ratio = cursor_x_ratio.unwrap_or(0.5).clamp(0.15, 0.85)`；
         - `target_x = (cursor_pos.x - (outer_size.width as f64) * ratio).round() as i32`；
         - `target_y = (cursor_pos.y - 16.0).round().max(0.0) as i32`；
         - 调用 `let _ = win.set_position(tauri::Position::Physical(tauri::PhysicalPosition::new(target_x, target_y)));`；
     - 最后调用 `win.start_dragging().map_err(|e| format!("窗口拖动启动失败: {}", e))`。
3. **补全桌面权限（`src-tauri/capabilities/desktop.json`）**：
   - 补充 `"core:window:allow-set-focus"`（与现有 `allow-start-dragging`、`allow-unmaximize`、`allow-set-position` 保持完整一致）。

#### 2.2 前端服务层（`src/services/mailService.ts`）
- 新增封装方法：
  ```ts
  async startWindowDrag(options?: {
    unmaximizeIfNeeded?: boolean;
    cursorXRatio?: number;
  }): Promise<void>
  ```
  - 仅在桌面 Tauri 环境（`isTauriRuntime() && !isMobileNativeRuntime()`）调用 `invoke('start_window_drag', { unmaximizeIfNeeded: options?.unmaximizeIfNeeded ?? false, cursorXRatio: options?.cursorXRatio ?? null })`。

#### 2.3 前端标题栏彻底加固（`src/components/DesktopTitleBar.tsx`）
1. **同步最大化与焦点状态**：
   - 除现有挂载与 `onResized` 监听外，增加 `win.onFocusChanged` 监听，每次窗口重新获焦时顺手同步一次 `isMaximized`（防止从托盘恢复或 `Win + ↑/↓` 后状态陈旧）。
   - 所有监听器在 `useEffect` 卸载时严格清理，绝不内存泄漏。
2. **重写 `handleDragMouseDown`（杜绝失焦吞拖、选区抢占与最大化卡死）**：
   - 仅判断 `if (e.button !== 0) return;`（去掉过严的 `e.buttons !== 1` 与 `e.detail === 1` 限制）；
   - 命中交互子元素（`button, a, input, select, textarea, [data-no-drag="true"]`）直接 `return`；
   - **阻止 DOM 选区与默认拖拽竞争**：立即调用 `e.preventDefault()`；
   - **双击（`e.detail === 2`）**：执行 `toggleMaximize()` 并返回；
   - **单次/多击左键按下拖动**：
     - 清除当前残留文本选区（`window.getSelection()?.removeAllRanges()` 防止 WebView2 拖字抢占捕获）；
     - 计算点击点水平比例 `cursorXRatio = rect.width > 0 ? (e.clientX - rect.left) / rect.width : 0.5`；
     - 记录起点 `(startX, startY) = (e.screenX, e.screenY)`，在 `window` 上注册临时一次性 `mousemove` / `mouseup` / `blur` 清理监听（组件卸载时通过 ref 强制清理）：
       - **分支 1（当前 `isMaximized === true`）**：不立刻还原（防误触单击就退出最大化！），等待 `mousemove` 位移 `Math.hypot(ev.screenX - startX, ev.screenY - startY) >= 6` 时，立刻触发 `mailService.startWindowDrag({ unmaximizeIfNeeded: true, cursorXRatio })` 实现丝滑「拖离最大化还原并移动」并移除临时监听；
       - **分支 2（当前 `isMaximized === false`）**：
         - 立即调用 `mailService.startWindowDrag({ unmaximizeIfNeeded: false, cursorXRatio })`；
         - **失焦/被吞自愈兜底**：若调用后 `window` 仍持续收到 `mousemove`（说明本次 `start_dragging` 被 Windows 焦点切换或隐藏最大化态吞掉了！）且位移 `>= 4px`，自动触发 **1 次**自愈重试 `mailService.startWindowDrag({ unmaximizeIfNeeded: true, cursorXRatio })`，然后立即移除临时监听！
   - 标题栏容器补充 `onContextMenu={(e) => e.preventDefault()}`，避免右键弹出 WebView 菜单干扰拖拽；
   - **严禁**给标题栏再叠加 `data-tauri-drag-region` 属性（避免与 `onMouseDown` 双重触发 `start_dragging` 冲突）。

---

### 3. QA 排雷与验收清单
1. **正常拖动**：非最大化状态下按住标题栏左侧（品牌图标/文字）与中间空白区，立即丝滑拖动，不选中任何文字。
2. **最大化拖离还原**：双击标题栏或点最大化按钮进入最大化后，单击标题栏**不会**误还原；按住标题栏拖动 `>= 6px`，窗口自动还原至鼠标指针正下方并丝滑跟随移动。
3. **失焦首次直接拖动**：点击桌面或其他软件让素笺失焦后，鼠标直接移到素笺标题栏按住拖动，无需先点击激活即可一次拖走（若首帧被焦点切换吞掉则 4px 内自动自愈接管）。
4. **托盘最小化恢复后拖动**：点 `×` 最小化到托盘 → 左键托盘图标恢复 → 立刻按住标题栏可正常拖动。
5. **跨平台零回归**：
   - Windows/macOS 控制按钮（最小化、最大化/还原、关闭）与双击标题栏最大化均正常；
   - Android 交叉编译（`#[cfg(not(desktop))]`）0 警告 0 报错；
   - 组件卸载或 `mouseup` / `blur` 时所有临时 `window` 事件监听 100% 清理，零泄漏。

---

### 4. 改动文件范围
- `src-tauri/src/commands.rs`（新增 `start_window_drag` 命令与统一窗口唤醒顺序）
- `src-tauri/src/lib.rs`（注册 `commands::start_window_drag`；托盘唤醒统一先 `unminimize` 再 `show` 再 `set_focus`）
- `src-tauri/capabilities/desktop.json`（补齐 `core:window:allow-set-focus`）
- `src/services/mailService.ts`（新增 `startWindowDrag` IPC 封装）
- `src/components/DesktopTitleBar.tsx`（重写拖拽处理：防选区抢占 + 最大化 6px 拖离还原 + 4px 被吞自愈重试 + `onFocusChanged` 状态同步 + 完整卸载清理）

### 5. 给施工 AI 的可直接复制指令
> 请严格参照本规格书及仓库根目录 `GEMINI.md` 施工，完整 Prompt 见本次架构师对话输出《AI Studio 施工专用 Prompt》。


---

## 功能规格书：写信支持 Ctrl+V 粘贴截图（内联 `cid:` 图片）与极简所见即所得排版 (Compose Inline CID Images & Minimal Rich Editor Spec)

> **制定日期**：2026-12-14
> **架构基线**：`55f8687`（v1.1.4+）
> **目标**：将写信页从「纯 `<textarea>` + 原始 Markdown 符号发纯文本」全面升级为 **零重型第三方依赖的轻量所见即所得（WYSIWYG）极简编辑器**：
> 1. 支持 **PC 端 `Ctrl+V` / `Cmd+V` 直接粘贴截图**（含微信/QQ/Snipaste/Win+Shift+S 等剪贴板图片）与 **全端（PC + Android）点击工具栏「插入图片」**，自动压缩防超限并以标准 RFC 2387/2392 **内联 `cid:` 图片**（`multipart/related` + `Content-Disposition: inline` + `Content-ID`）发出，在 QQ、163、企业微信、Gmail、Outlook、Apple Mail 中直接内联呈现、不污染附件栏；
> 2. 支持 **极简所见即所得排版**（加粗 `Ctrl+B`、斜体 `Ctrl+I`、无序列表、引用块、插入安全链接、插入图片、清除格式），发信自动生成「纯文本 + 内联样式 HTML」双轨 `multipart/alternative` 邮件；
> 3. 全链路打通 **草稿箱保存/续编、定时发送、已发送本地图文回显、AI 一键美化不吞截图**，且数据库升级 100% 向后兼容。

---

### 1. 数据模型与 SQLite 幂等迁移（全链路向后兼容）

#### 1.1 前后端统一数据模型（`src-tauri/src/models.rs` + `src/types/mail.ts`）
- 新增内联图片结构体 `InlineImageAttachment`（Rust `#[serde(rename_all = "camelCase")]`）：
  - `cid: String`（唯一 Content-ID，**不含尖括号**，格式如 `img-1734160000000-ab12@linenmail.local`）
  - `name: String`（如 `screenshot-1.png`）
  - `mime_type: String`（仅允许 `image/png`、`image/jpeg`、`image/webp`、`image/gif`）
  - `size_bytes: i64`
  - `content_base64: String`（纯 Base64 载荷，不含 `data:...;base64,` 前缀）
- 在以下 3 个既有结构中追加可选/默认字段（老客户端、快速回复纯文本场景零破坏）：
  1. `SendEmailPayload`：`body_html: Option<String>`、`#[serde(default)] inline_images: Vec<InlineImageAttachment>`
  2. `DraftItem`：`body_html: Option<String>`、`#[serde(default)] inline_images: Vec<InlineImageAttachment>`
  3. `ScheduledEmailItem`：`body_html: Option<String>`、`#[serde(default)] inline_images: Vec<InlineImageAttachment>`
  4. 前端 `ComposePrefill`（`src/types/mail.ts`）：补充 `bodyHtml?: string | null`、`inlineImages?: InlineImageAttachment[]`。

#### 1.2 SQLite 幂等迁移（`src-tauri/src/db.rs`）
- 在 `run_migrations()` 末尾追加 4 条幂等 `ALTER TABLE`（绝不破坏已有 `linenmail.db` 数据）：
  ```sql
  ALTER TABLE drafts ADD COLUMN body_html TEXT;
  ALTER TABLE drafts ADD COLUMN inline_images_json TEXT NOT NULL DEFAULT '[]';
  ALTER TABLE scheduled_emails ADD COLUMN body_html TEXT;
  ALTER TABLE scheduled_emails ADD COLUMN inline_images_json TEXT NOT NULL DEFAULT '[]';
  ```
- 同步更新 `save_draft`、`list_drafts`、`save_scheduled_email`、`list_scheduled_emails`（查询时用 `COALESCE(inline_images_json, '[]')`），以及 `src-tauri/src/lib.rs:415` 后台定时发送调度器构造 `SendEmailPayload` 时透传 `body_html` 与 `inline_images`。

---

### 2. Rust SMTP MIME 标准构造与「已发送」本地回显（`src-tauri/src/mail_protocol.rs`）

#### 2.1 标准 3 层嵌套 MIME 树（零新增 Cargo crate，直接复用 `lettre 0.11`）
在 `send_email_blocking` 中抽取纯函数 `build_outgoing_mime_message(...)` 便于单元测试，严格按场景构造：
1. **安全与体量校验**：
   - 校验每张内联图片 `mime_type` 仅允许 `image/png` / `image/jpeg` / `image/webp` / `image/gif`；
   - 校验 `cid` 仅含安全字符（`[A-Za-z0-9._@-]`，不含 `< > \r \n` 防邮件头注入）；
   - 单张内联图解码后上限 `2 MB`，整封邮件所有内联图总上限 `6 MB`（超限返回清晰中文提示，不崩溃、零 `.unwrap()`）；
   - 仅打包在 `body_html` 中实际被引用的 `cid:` 图片（忽略已被用户删掉的孤儿项）。
2. **4 种 MIME 组合分支**：
   - **纯文本（无 `body_html` 且无有效 `inline_images`）**：完全保持原逻辑（无普通附件发 `SinglePart::plain`，有普通附件发 `MultiPart::mixed`）。
   - **有 `body_html`、无内联图、无普通附件**：
     `MultiPart::alternative().singlepart(SinglePart::plain(plain)).singlepart(SinglePart::html(html_doc))`
   - **有 `body_html`、无内联图、有普通附件**：
     `MultiPart::mixed().multipart(alt).singlepart(Attachment::new(name).body(bytes, ct))...`
   - **有 `body_html` + 有内联图**（核心标准 RFC 2387）：
     - 先构造 `alt = MultiPart::alternative().singlepart(SinglePart::plain(plain)).singlepart(SinglePart::html(html_doc))`；
     - 再构造 `related = MultiPart::related().multipart(alt)`，遍历有效内联图使用 `lettre::message::Attachment::new_inline(cid.clone()).body(bytes, content_type)` 挂载为内联分部（注意传入 `new_inline` 的 `cid` 不含尖括号，`lettre` 自动生成 `Content-ID: <cid>` 与 `Content-Disposition: inline`）；
     - 若无普通附件 → 直接 `.multipart(related)`；
     - 若同时有普通附件 → 最外层套 `MultiPart::mixed().multipart(related).singlepart(Attachment::new(name).body(bytes, ct))...`！
3. **强制 Rust 单元测试（`mail_protocol.rs` `#[cfg(test)]`）**：
   - 验证「纯文本+内联图+普通附件」生成的原始 MIME 字节流（`msg.formatted()`）同时包含：`multipart/mixed`、`multipart/related`、`multipart/alternative`、`Content-Disposition: inline`、`Content-ID: <img-...>`、`src="cid:img-..."` 以及普通附件的 `Content-Disposition: attachment`；
   - 验证非法 MIME / 超限体积 / 头注入字符被优雅拒绝（零 panic）。

#### 2.2 「已发送」本地图文回显（`mail_protocol.rs`）
- 发信入库 `emails` 表时，若 `payload.body_html` 非空，将 HTML 中匹配的 `src="cid:<cid>"` 替换为安全的 `data:<mime>;base64,<b64>` 存入 `mail.body_html = Some(local_render_html)`（替代原来写死的 `body_html: None`），确保在「已发送」文件夹点开刚发出的邮件立刻完美看到截图与排版！

---

### 3. 前端极简所见即所得编辑器与防踩坑工具（零新增 npm 依赖）

#### 3.1 新建纯工具模块 `src/utils/composeRichText.ts`
统一封装以下纯函数（绝不依赖外部富文本库）：
1. **图片压缩与规范化 `compressInlineImageFile(file: File, currentTotalBytes: number)`**：
   - 仅接受 `image/png`、`image/jpeg`、`image/webp`、`image/gif`；
   - 动图 `image/gif` 若 `<= 2 MB` 保留原二进制不破帧；
   - 静态截图/大图（尤其是 4K 屏幕 PNG 截图）：通过离屏 `<canvas>` 等比限制最大宽/高 `1600px`；若原图大于 `800 KB` 或导出 PNG 仍大于 `1.2 MB`，自动转为高质量 JPEG（`quality = 0.86` 渐进回退至 `0.72`，白底填充防透明变黑）；
   - 严格守卫单图 `<= 2 MB`、整封内联图总计 `<= 6 MB`，超限时抛出友好中文提示（例如「图片总大小超过 6 MB，建议改用附件发送」）；
   - 生成 RFC 合规 `cid`（`img-${Date.now()}-${rand}@linenmail.local`）并返回 `InlineImageAttachment`。
2. **严格白名单 HTML 清洗与序列化**：
   - **编辑态 HTML ↔ 发送态 HTML 互转**：
     - 编辑态 `<img data-cid="..." src="data:image/...;base64,...">`（立即可见、可拖动光标定位、可按 Backspace/Delete 删除）；
     - 发送态自动提取当前 DOM 中仍存活的 `data-cid` 列表（**自动剔除用户已在正文中删除的孤儿截图，绝不误发！**），将 `<img data-cid="xxx" src="data:...">` 转为 `<img src="cid:xxx" alt="图片" style="max-width:100%;height:auto;border-radius:8px;margin:8px 0;display:block;">`；
     - 仅放行安全语义标签白名单：`p`、`div`、`br`、`strong`/`b`、`em`/`i`、`u`、`ul`、`ol`、`li`、`blockquote`、`a`（强制 `href` 仅允许 `https://`、`http://`、`mailto:`，加 `target="_blank" rel="noopener noreferrer"`）、`img`（仅允许受控 `cid:` 或受控 `data:image/`）；
     - 彻底剥离 `<script>`、`<style>`、`<iframe>`、所有 `on*` 事件属性与网页复制带来的脏 class/背景色；
     - 为发出邮件的 `blockquote`、`a`、`ul/ol`、`p` 附加克制的素笺风格**内联 `style`**（不依赖任何 Tailwind class，确保对方在 QQ/Outlook/Gmail 打开美观一致！），并在发信时若开启落款签名，同步将签名 HTML 区块以虚线优雅拼接到邮件 HTML 底部。
3. **纯文本精确提取 `extractPlainTextFromEditorHtml(html: string)`**：
   - 供 `text/plain` 备用分部、字数统计 `charCount`、以及摘要生成使用（保留换行、`- ` 列表、`> ` 引用，图片记为 `[图片]`）。
4. **AI 一键美化护图协议 `serializeHtmlForAiPolish` / `restoreInlineImagesAfterAiPolish`**：
   - 正文含内联截图时，发给 AI 润色前将每张 `<img data-cid="X">` 替换为独立锚点 `[[IMG:X]]`；
   - AI 返回润色正文后，将文本转干净段落并将 `[[IMG:X]]` 精准还原回原内联图片；若 AI 遗漏了某张锚点，自动将该图安全追加到正文末尾，**100% 杜绝 AI 润色吞图**；点击「还原原文」同时完整恢复润色前的 `bodyHtml` 与 `inlineImages`！

#### 3.2 升级写信画布与工具栏（`src/views/ComposeView.tsx`）
1. **极简排版工具栏**（所有按钮必须加 `onMouseDown={(e) => e.preventDefault()}` 保住编辑区选区焦点！）：
   - 保留并升级原有按钮为真所见即所得排版：**加粗**（`Ctrl/Cmd+B`）、**斜体**（`Ctrl/Cmd+I`）、**无序列表**、**引用块**、**插入链接**（点击展开轻量内联输入条填链接地址与文字，不弹丑陋原生 `window.prompt`！）、新增 **插入图片按钮（`image` 图标，PC/Android 通用，触发 `<input type="file" accept="image/*" multiple>`）**、新增 **清除格式按钮（`format_clear`）**；
   - 移动端（`< md`）工具栏支持单行平滑横向滚动（`overflow-x-auto linen-scroll-x`）不折行撑占高度，触摸按钮加 `linen-touch-compact`。
2. **所见即所得正文画布（`<div contentEditable>`）**：
   - 监听 `onPaste`：
     - 若剪贴板包含图片项（`clipboardData.items` 中有 `type.startsWith('image/')`，或 `clipboardData.files` 含图片）：`e.preventDefault()` → 压缩并插入内联截图，顶部状态条即时反馈（如「已粘贴内联截图（248 KB）」）；
     - 若剪贴板仅为富文本/文字：`e.preventDefault()` → 以干净纯文本（保留换行）插入光标位置，彻底杜绝网页脏样式污染；
   - 监听 `onKeyDown`：支持 `Ctrl/Cmd + B` 加粗、`Ctrl/Cmd + I` 斜体、`Ctrl/Cmd + Enter` 快捷发送；
   - 支持点击编辑器内图片显示轻微选中高亮框 + 悬浮/快捷键删除提示（直接按 `Backspace` / `Delete` 或点小删除角标移除）；
   - 回复邮件预填（含 `\n\n---------- ` 原文引用）时，自动将纯文本转为干净段落并把光标定位在引用上方顶部；
   - 草稿续编（`prefill.bodyHtml` + `prefill.inlineImages`）时，自动把 `cid:` 还原为编辑态预览 `data:` URL 完整呈现！
   - 若用户编辑时仅输入纯文本、未做任何富文本排版且未插内联图：发送时可仍按纯文本（或干净极简 HTML），快速回复（`MainInboxView.tsx`）保持轻量纯文本完全零回归！
3. **草稿箱预览与续编（`src/views/DraftsView.tsx` + `src/App.tsx`）**：
   - `App.tsx` 透传 `bodyHtml`、`inlineImages` 到 `onSendEmail`、`onSaveDraft`、`onScheduleEmail`、`openCompose`；
   - Web 预览态写入 `localStorage` 时，对 `drafts` 中的 `inlineImages` 做安全 `try/catch`（或跳过超大 base64 持久化），防止浏览器报 `QuotaExceededError`；
   - `DraftsView.tsx` 展示草稿正文时若含 `bodyHtml` 则内联还原 `cid:` 后通过 `EmailBodyRenderer`（或安全渲染）展示图文效果，点击「继续编辑」完整带回 `bodyHtml` 与 `inlineImages`。

---

### 4. QA 排雷与验收清单
1. **PC `Ctrl+V` 粘贴截图**：用系统截图工具（`Win+Shift+S` / 微信 / QQ / Snipaste）截一张图，在写信正文直接 `Ctrl+V` → 正文光标处立刻看到圆角截图，状态提示压缩后大小；连续粘贴多张图正常换行排列。
2. **删除正文截图不发孤儿图**：贴 2 张图后删掉第 1 张再发送 → 发出的 MIME 中仅含第 2 张 `cid:` 图片，绝不附带已删掉的第 1 张。
3. **普通附件 + 内联截图混发**：同时贴 1 张截图 + 添加 1 个 PDF 附件 → MIME 为 `multipart/mixed` → `multipart/related`（含 `alternative` + `inline` 图）+ `attachment` PDF；收件端正文直接显示截图，附件栏只显示 PDF！
4. **AI 一键美化不吞截图**：正文含文字 + 截图 → 点「AI 一键美化」→ 文字润色完成且截图 100% 保留；点「还原原文」图文一并还原。
5. **草稿 & 定时发送 & 已发送回显**：含截图存草稿重开完整恢复；发信后在「已发送」点开直接可见排版与截图；老库升级零数据丢失。
6. **安全与跨端**：网页粘贴脏 HTML 自动洗净防 XSS；链接仅允许 `http/https/mailto`；Android 端点击「插入图片」可从相册选图内联插入；Rust 生产路径零 `.unwrap()` / `.expect()`，`cargo test --lib`、`npx tsc --noEmit`、`npm run build` 全部通过。

---

### 5. 改动文件范围
- `src-tauri/src/models.rs`（新增 `InlineImageAttachment`，扩展 `SendEmailPayload` / `DraftItem` / `ScheduledEmailItem`）
- `src-tauri/src/db.rs`（`drafts` 与 `scheduled_emails` 幂等 `ALTER TABLE` 迁移及读写同步）
- `src-tauri/src/mail_protocol.rs`（标准 RFC `multipart/mixed` + `multipart/related` + `multipart/alternative` + `Attachment::new_inline` MIME 构造、「已发送」本地图文 `body_html` 回显、以及 MIME 构造单元测试）
- `src-tauri/src/lib.rs`（定时发送后台任务构造 `SendEmailPayload` 透传 `body_html` 与 `inline_images`）
- `src/types/mail.ts`（同步新增 `InlineImageAttachment` 与可选字段）
- `src/utils/composeRichText.ts`（新建：零依赖截图压缩、白名单 HTML 清洗与内联样式转换、`cid:` 双向替换、纯文本提取、AI 润色护图协议）
- `src/views/ComposeView.tsx`（升级为所见即所得极简编辑器 + `Ctrl+V` 截图粘贴 + 插入图片/内联链接输入条 + AI 护图）
- `src/views/DraftsView.tsx`（草稿详情支持内联图文预览与完整续编）
- `src/App.tsx`（透传 `bodyHtml` / `inlineImages` 及 Web 预览 `localStorage` 溢出兜底）

### 6. 给施工 AI 的可直接复制指令
> 请严格参照本规格书及仓库根目录 `GEMINI.md` 施工，完整 Prompt 见本次架构师对话输出《AI Studio 施工专用 Prompt》。


---

## 功能规格书：RFC 5322 回复协议头对齐（`In-Reply-To` / `References`）+ 可选「会话串」阅读模式 (RFC 5322 Reply Threading & Optional Conversation View Spec)

> **制定日期**：2026-12-14
> **架构基线**：`46d3c22`（v1.1.4+）
> **目标**：
> 1. **标准 RFC 5322 回复协议头全链路闭环**：收信解析并持久化 `Message-ID`、`In-Reply-To`、`References`；回复邮件（含底栏快速回复、完整写信回复/全部回复、存草稿续编、定时发送）自动写入标准 `Message-ID`、`In-Reply-To` 与 `References` 邮件头，确保对方在 Gmail、Apple Mail、Outlook、QQ 邮箱、网易 163 中精准归并至同一会话，不再拆成孤立新邮件；
> 2. **可选「会话串（Conversation Thread）」阅读模式**：提供显式开关（默认关闭，尊重传统单封列表习惯，且可随 `.linenbackup` 加密备份同步）；开启后将同会话的往来邮件（含收件箱 + 已发送）按协议链归并为对话时间线，列表去重并显示往来数角标，阅读页历史往来柔和折叠、最新/未读自动展开，点任意一封可独立展开查看、下载附件、翻译或回复。

---

### 1. 数据模型与 SQLite 向后兼容迁移

#### 1.1 前后端模型扩展（`src-tauri/src/models.rs` + `src/types/mail.ts`）
1. **`EmailItem`**（追加 3 个可选/默认协议字段，老数据无缝兼容）：
   - `#[serde(default)] pub message_id: Option<String>`（TS: `messageId?: string | null`）
   - `#[serde(default)] pub in_reply_to: Option<String>`（TS: `inReplyTo?: string | null`）
   - `#[serde(default)] pub references: Vec<String>`（TS: `references?: string[]`）
2. **`SendEmailPayload`、`DraftItem`、`ScheduledEmailItem`**（及前端 `ComposePrefill`）：
   - `#[serde(default)] pub in_reply_to: Option<String>`（TS: `inReplyTo?: string | null`）
   - `#[serde(default)] pub references: Vec<String>`（TS: `references?: string[]`）
3. **`UserProfile`**（`models.rs` + `src/types/mail.ts`）：
   - `#[serde(default)] pub conversation_threading: bool`（TS: `conversationThreading?: boolean`，**默认 `false`**，自动纳入 `kv_store` 与 `.linenbackup` 加密备份）。

#### 1.2 SQLite 幂等迁移（`src-tauri/src/db.rs`）
- 在 `run_migrations()` 末尾追加 6 条幂等 `ALTER TABLE` 与 1 条索引（绝不破坏已有 `linenmail.db` 数据）：
  ```sql
  ALTER TABLE emails ADD COLUMN in_reply_to TEXT;
  ALTER TABLE emails ADD COLUMN references_json TEXT NOT NULL DEFAULT '[]';
  CREATE INDEX IF NOT EXISTS idx_emails_in_reply_to ON emails(in_reply_to);
  ALTER TABLE drafts ADD COLUMN in_reply_to TEXT;
  ALTER TABLE drafts ADD COLUMN references_json TEXT NOT NULL DEFAULT '[]';
  ALTER TABLE scheduled_emails ADD COLUMN in_reply_to TEXT;
  ALTER TABLE scheduled_emails ADD COLUMN references_json TEXT NOT NULL DEFAULT '[]';
  ```
- 同步更新 `db.rs` 中全部相关读写方法：
  - `insert_email`（写入 `message_id`、`in_reply_to`、`references_json`；若 `message_id` 参数为 `None` 则回退取 `email.message_id.as_deref()`）；
  - `list_emails`、`search_emails_local`（查询时 `SELECT ..., message_id, in_reply_to, COALESCE(references_json, '[]')` 并填充 `EmailItem`）；
  - `save_draft`、`list_drafts`、`add_scheduled_email`、`list_scheduled_emails`；
  - `src-tauri/src/lib.rs` 定时发送后台调度构造 `SendEmailPayload` 时透传 `in_reply_to` 与 `references`。

---

### 2. Rust RFC 5322 协议头解析与发信构造（`src-tauri/src/mail_protocol.rs`）

#### 2.1 `Message-ID` 规范化与防头注入守卫
- 新增纯函数 `normalize_message_id(raw: &str) -> Option<String>`：
  - 去除首尾空白及外层 `<` `>`；
  - 严格校验长度 `1..=255`、包含 `@`、不包含任何控制字符（`\r`、`\n`、`\0`）、空白字符或 `<` `>`（彻底杜绝邮件头注入）；
  - 库内与前后端统一流转**规范化裸 ID**（与现有 `emails.message_id` 存储格式 100% 一致）；写入 SMTP 邮件头时统一包裹尖括号 `<id>`。
- 新增 `extract_header_message_ids(value: &mail_parser::HeaderValue<'_>) -> Vec<String>`：
  - 兼容 `HeaderValue::Text`（按空白分割多个 `<id>`）与 `HeaderValue::TextList`（逐项解析并去重）；
  - 在收信解析循环中同步提取 `message_id`、`in_reply_to`（取首条有效 ID）、`references`（有序去重列表，最多保留 30 条）并写入 `EmailItem` 入库。

#### 2.2 发信标准写入 `Message-ID` / `In-Reply-To` / `References`
- 在 `send_email_blocking` 中为每封发出邮件生成显式规范裸 ID：
  - `generated_msg_id = format!("{}.{}.linenmail@{}", now_ms, Uuid::new_v4().simple(), sender_domain)`（`sender_domain` 取发件邮箱 `@` 后域名，兜底 `linenmail.local`）；
- 在 `build_outgoing_mime_message` 中：
  - 写入 `builder = builder.message_id(Some(format!("<{}>", outgoing_msg_id)))`；
  - 若 `payload.in_reply_to` 经 `normalize_message_id` 有效：写入 `builder = builder.in_reply_to(format!("<{}>", clean_reply_to))`；
  - 汇总规范化的 `references` 列表（若 `in_reply_to` 有效且未出现在末尾则自动补齐；超过 20 条时按 RFC 推荐策略**保留第 1 条根 ID + 最近 19 条**，防超 998 字节 SMTP 行长限制），非空时循环调用 `builder = builder.references(format!("<{}>", r))`（或以单条空格拼接，需通过单元测试验证 `lettre 0.11` 输出合法标准头 `References: <id1> <id2>` 且不含重复头或非法换行！）；
- 发信成功入库本地「已发送」`EmailItem` 时，将 `message_id: Some(generated_msg_id)`、`in_reply_to`、`references` 一并写入 `emails` 表，让刚发出的回复立刻能与收件箱原邮件精准串成同一会话！
- **强制 Rust 单元测试（`mail_protocol.rs` `#[cfg(test)]`）**：
  1. 验证回复邮件生成的原始 MIME（`msg.formatted()`）包含 `Message-ID: <...>`、`In-Reply-To: <parent@...>`、`References: <root@...> <parent@...>`；
  2. 验证超长 References（>20 条）自动保留根 ID + 最近 19 条；
  3. 验证包含 `\r\nBcc:` 注入字符的恶意 `in_reply_to` / `references` 被过滤丢弃（零 panic、零头注入）。

---

### 3. 前端回复链路透传与会话归并引擎

#### 3.1 新建零依赖会话归并工具 `src/utils/emailThreading.ts`
1. **`buildReplyThreadHeaders(mail: EmailItem): { inReplyTo: string | null; references: string[] }`**
   - 基于原邮件的 `messageId`、`inReplyTo`、`references` 严格构造 RFC 5322 回复链：
     - `inReplyTo = mail.messageId || null`；
     - `references` = 原 `mail.references`（若为空且有 `mail.inReplyTo` 则先纳入 `mail.inReplyTo`）+ 追加 `mail.messageId`，有序去重并按需裁剪至 20 条（保留根 ID + 最近 19 条）。
2. **`normalizeThreadSubject(subject: string): string`**
   - 递归剥离开头 `Re:`、`Fwd:`、`Fw:`、`回复:`/`回复：`、`答复:`/`答复：`、`转发:`/`转发：`、`[外部邮件]` 等常见前缀并折叠空白；
   - 对空字符串、长度 `< 2` 或通用无意义主题（`（无主题）`、`无主题`、`通知`、`提醒`、`验证码`、`你好`、`测试`）返回空串，**禁止做主题兜底归并**，避免不同人无关邮件误串！
3. **`buildEmailThreads(allEmails: EmailItem[], visibleEmails: EmailItem[]): EmailThreadGroup[]`**
   - **算法（Union-Find 并查集，确保传递闭合）**：
     - 仅纳入非 `deleted`、且（除当前浏览 `trash`/`junk` 外）排除 `trash`/`junk` 的邮件构建会话上下文池（跨 `inbox` + `sent` + `archive` + 自定义文件夹，使「收到 + 我回复」完整串联！）；
     - **第一级（协议链精准归并）**：共享任意规范化 `messageId` / `inReplyTo` / `references` 的邮件合并至同一会话；
     - **第二级（老邮件无头兜底）**：仅对**缺少 `inReplyTo` 与 `references` 的旧邮件**，在**同一 `accountId`**、归一化主题非空且一致、且相邻邮件时间差 `<= 30 天` 时合并至同主题会话；
   - 为每个在 `visibleEmails` 中有命中的会话生成 `EmailThreadGroup`：
     - `threadId`（稳定标识）、`messages`（按 `timestampMs` 升序排列的完整会话时间线）、`latestMessage`（最新一封，若在当前文件夹有匹配则用于列表摘要）、`unreadCount`、`hasUnread`、`hasStarred`、`hasAttachment`、`participantSummary`（如 `林晨曦、我`）、`messageCount`。
4. **全链路回复入口透传**：
   - `MainInboxView.tsx:handleReplyMail`（完整回复 / 全部回复）调用 `buildReplyThreadHeaders(mail)` 透传 `inReplyTo` / `references` 给 `ComposePrefill`；
   - `MainInboxView.tsx:handleSendReply`（底栏快速回复）同样透传 `inReplyTo` / `references` 给 `onSendQuickReply` → `App.tsx:handleSendEmail`；
   - **转发（`handleForwardMail`）绝不携带 `inReplyTo` / `references`**；
   - `ComposeView.tsx` 从 `prefill` 初始化 `replyThreadHeadersRef`（或在草稿续编/定时发信/丢弃草稿时保持同步），发信、存草稿、定时发送均透传 `inReplyTo` 与 `references`；
   - `DraftsView.tsx` 续编草稿时透传 `inReplyTo` 与 `references`。

#### 3.2 可选「会话串」开关与素笺阅读 UI
1. **双入口轻松开关（默认关闭 `false`，关闭时 100% 保持现有一切单封视觉零变动！）**：
   - **入口 1（设置持久化）**：`src/views/AccountSettingsView.tsx` `#preferences-section` 新增开关「会话串阅读模式」（副标题：「将同一回复往来的收件与已发送邮件归并为对话时间线，可随时切换回单封列表」）；
   - **入口 2（收件箱快捷切换）**：`src/views/MainInboxView.tsx` 筛选条右侧增加一枚克制的图标/小胶囊切换按钮（图标 `forum`，`aria-pressed={conversationThreading}`，桌面端带提示「会话串视图」，移动端以紧凑小图标按钮放于筛选条末，一键秒切无需跳页！）。
2. **开启会话串模式时的列表表现（`MainInboxView.tsx`，草稿/已删除/垃圾邮件保持单封不合并）**：
   - 同一会话折叠为 1 条卡片：展示最新一封的发件人（多轮往来显示 `参与人汇总`，如 `林晨曦、我`）、主题、摘要与最新时间；
   - 若 `messageCount >= 2`，在发件人行/时间旁展示一枚素笺风格紧凑数字角标（如 `3`），且任一封未读即显示未读圆点、任一封标星即显示星标；
   - 点击会话卡片选中该会话，右侧（或移动端详情页）进入会话串时间线阅读。
3. **开启会话串模式时的阅读页时间线（`MainInboxView.tsx`，单封会话保持原单封视图不变！）**：
   - 当选中会话包含 `>= 2` 封邮件时：
     - 顶部展示会话共享主题 + `共 N 封往来` 徽章 + 「全部展开 / 折叠历史」按钮；
     - 正文区按**从旧到新**垂直渲染每一封信笺卡片：
       - **默认折叠态**（非最新且已读的历史邮件）：单行柔和卡片（头像 + 发件人 + 「我发出」轻标签 + 单行摘要 + 时间），点击卡片头丝滑展开/收起；
       - **默认展开态**（最新一封 + 所有未读邮件）：完整展示发件/收件头、正文的 `EmailBodyRenderer`（含内联截图、附件下载）、以及每封独立的轻量操作（翻译、回复此封、转发、标星）；
     - 底部快速回复栏默认回复该会话最新一封（自动携带整条 `References` 链），发送成功后新回复立刻以最新一条信笺出现在时间线底部！

---

### 4. QA 排雷与边缘场景清单
1. **关闭会话串（默认）100% 零回归**：默认 `conversationThreading === false`，列表与阅读页与改造前完全一致，但所有回复邮件底层依然自动发出标准 `In-Reply-To` / `References` 协议头。
2. **绝不误串无关邮件**：两个不同收件人的「（无主题）」/「验证码」/「通知」邮件绝不会因主题兜底被合并到一起；跨不同邮箱账户的同主题邮件也不会误合。
3. **转发不带旧线程头**：点「转发」进入写信后发出的邮件不得包含原邮件的 `In-Reply-To` / `References`。
4. **会话内批量操作安全**：会话卡片上的归档/标星/已读/删除操作逻辑清晰（例如点开会话时将选中会话内未读邮件标已读或仅标展开项已读，避免未读红点消不掉！推荐：在会话串模式下点开会话自动清除该会话未读数或允许对展开邮件独立标已读/删除）。
5. **移动端与编译安全**：移动端阅读详情页渲染多封折叠/展开信笺流畅不卡顿、返回键正常退出；`npx tsc --noEmit`、`npm run build`、`cargo check`、`cargo test --lib` 全部通过，Rust 生产路径零 `.unwrap()` / `.expect()`。

---

### 5. 改动文件范围
- `src-tauri/src/models.rs`（`EmailItem`、`SendEmailPayload`、`DraftItem`、`ScheduledEmailItem`、`UserProfile` 扩展字段）
- `src-tauri/src/db.rs`（6 条幂等 `ALTER TABLE` + 索引，同步更新 `emails` / `drafts` / `scheduled_emails` 读写）
- `src-tauri/src/mail_protocol.rs`（RFC 5322 `Message-ID` / `In-Reply-To` / `References` 解析、防头注入、发信写入、已发送入库 `message_id` 与 3 项单元测试）
- `src-tauri/src/lib.rs`（定时发信透传 `in_reply_to` 与 `references`）
- `src/types/mail.ts`（同步 TypeScript 类型）
- `src/utils/emailThreading.ts`（新建：零依赖 RFC 5322 回复头构建、主题归一化、并查集会话归并算法）
- `src/views/ComposeView.tsx`、`src/views/DraftsView.tsx`、`src/App.tsx`（全链路透传 `inReplyTo` / `references` 与 `conversationThreading` 开关）
- `src/views/AccountSettingsView.tsx`（阅读偏好区新增「会话串阅读模式」开关）
- `src/views/MainInboxView.tsx`（收件箱快捷切换开关 + 会话串合并列表卡片 + 多封往来折叠/展开时间线阅读页 + 快速回复与完整回复协议头透传）

### 6. 给施工 AI 的可直接复制指令
> 请严格参照本规格书及仓库根目录 `GEMINI.md` 施工，完整 Prompt 见本次架构师对话输出《AI Studio 施工专用 Prompt》。


---

## Bug 修复规格书：修复已发送邮件收发件人展示歧义并补齐抄送（CC）与完整信头展示 (Email Header Sender/To/CC Display Fix Spec)

> **制定日期**：2026-12-15
> **架构基线**：`a2dbc9a`（v1.1.4+）
> **用户反馈问题**：在「已发送」查看自己发出的邮件时，阅读页头部存在严重歧义与信息缺失：
> 1. 第一行发件人显示为 `我 → lin.chenxi@atelier.cn <lin.chenxi@atelier.cn>`（把发件人与收件人混写，且邮箱重复展示）；
> 2. 第二行硬编码显示 `发送至 zhou@linenmail.cn · 已发送`（`zhou@linenmail.cn` 实为发件人自己，完全颠倒了收发关系！）；
> 3. 发信时填写的**抄送（CC）人**（如 `su...@...`）已存入 `mail.cc`，但阅读页头部完全未渲染，用户看不到任何抄送信息。

---

### 1. 根因定位

- **根因 1**：`src/views/MainInboxView.tsx:2641-2663` 阅读页邮件头未区分「我发出的邮件」与「收到的邮件」，也未读取真实的 `activeMail.recipient` 与 `activeMail.cc`，而是无脑渲染 `activeMail.sender <activeMail.email>` + 硬编码 `发送至 ${mailboxEmail}`。
- **根因 2**：本地发信入库（`src/App.tsx:1386`、`src-tauri/src/mail_protocol.rs:1718`）为了列表展示把 `sender` 拼成了 `我 → xxx`、`email` 存成了首收件人，而 IMAP 同步回来的「已发送」邮件 `sender`/`email` 则是发件人自己——前端阅读页未做统一语义归一化。
- **根因 3**：无论「极简阅读模式（`minimalReading`）」开启与否，阅读页均未渲染 `mail.cc` 抄送行，也缺乏可点击展开的完整信头详情面板。

---

### 2. 统一信头解析与渲染设计（纯前端改造，兼容单封与会话串！）

#### 2.1 统一纯函数 `resolveDisplayEmailHeader`（置于 `src/utils/mailHeaderDisplay.ts` 或 `MainInboxView.tsx` 顶部复用）
给定 `(mail: EmailItem, ctx: { ownEmailsLower: Set<string>; userName: string; fallbackMailboxEmail: string; isSentFolder: boolean; folderLabel: string })`，精准输出无歧义信头：
- **判断 `isSentByMe`**：`ctx.isSentFolder || mail.sender.trim().startsWith('我 → ')`；
- **当 `isSentByMe === true`（我发出的邮件，同时兼容“本地刚发送入库”与“IMAP 同步已发送”）**：
  - `fromName`：若 `mail.email` 属于自己邮箱且 `!mail.sender.startsWith('我 → ')` 则用 `cleanMailText(mail.sender)`，否则用 `ctx.userName || '我'`；
  - `fromEmail`：若 `mail.email` 属于自己邮箱则用 `mail.email`，否则用该邮件所属账户邮箱 `ctx.fallbackMailboxEmail`；
  - `toDisplay`：优先取 `cleanMailText(mail.recipient || '')`；若为空且 `!isOwnEmail(mail.email)` 则回退 `mail.email`；
  - `ccDisplay`：`cleanMailText(mail.cc || '')`；
  - `ccList`：按逗号/分号拆分为数组用于计数与展示；
  - `toList`：按逗号/分号拆分为数组用于计数与展示。
- **当 `isSentByMe === false`（别人发来的邮件）**：
  - `fromName`：`cleanMailText(mail.sender)`；
  - `fromEmail`：`mail.email`（渲染时若 `fromName.toLowerCase() === fromEmail.toLowerCase()` 则不重复渲染 `<fromEmail>`！）；
  - `toDisplay`：优先取 `cleanMailText(mail.recipient || '')`，为空则回退 `ctx.fallbackMailboxEmail`；
  - `ccDisplay`：`cleanMailText(mail.cc || '')`。

#### 2.2 阅读页头部 UI 规范（单封阅读页 + 会话串展开卡片均复用！）
1. **第一行（真实发件人 From）**：
   - 发出的邮件显示：`周明远 <zhou@linenmail.cn>`（不再出现 `我 → xxx <xxx>` 重复歧义！）；
   - 收到的邮件显示：`林晨曦 <lin.chenxi@atelier.cn>`（若发件人名称与邮箱相同则仅显示一次）。
2. **第二行（真实收件人 To + 抄送概览 + 展开按钮）**：
   - 明确显示 **`发送至 {toDisplay}`**（例如已发送邮件清晰显示 `发送至 lin.chenxi@atelier.cn`，再也不会误显示发给自己！）；
   - 末尾附轻灰文件夹标（如 `· 已发送` / `· 收件箱`）；
   - **抄送（CC）可见性硬要求**：
     - **常规模式（`!minimalReading`）**：只要 `ccDisplay` 非空，紧接着独立渲染一行清晰可读的 **`抄送：{ccDisplay}`**（支持搜索 `<HighlightText>` 高亮，自动换行不截断）；
     - **极简阅读模式（`minimalReading === true`）**：保持单行紧凑但**绝不彻底吞掉抄送**——在「发送至 ...」行末展示一枚可点击的紧凑徽章（如 `· 抄送 {ccList.length} 人 ⌄`，仅有 1 位抄送人时可直接显示 `· 抄送 {首个抄送人} ⌄`），点击即可展开完整信头详情！
3. **可展开的完整信头详情面板（`headerDetailsExpanded`）**：
   - 当存在抄送（`ccList.length > 0`）、多位收件人（`toList.length > 1`）或处于极简模式时，在「发送至」行提供轻量展开/收起按钮（`详情 ⌄` / `收起 ⌃`）；
   - 展开后以素笺极简无边框浅暖底卡片（`rounded-lg bg-light-surface-container-low/75 px-3 py-2`）按行对齐列出：
     - **发件人**：`{fromName} <{fromEmail}>`
     - **收件人**：完整 `toDisplay`（全部地址可见、不截断）
     - **抄送**：完整 `ccDisplay`（若非空，全部地址可见、不截断）
     - **时间**：完整时间
     - **文件夹**：所属文件夹（常规模式下还可保留 `TLS 已加密` 轻标）
   - 切换不同邮件时自动重置 `headerDetailsExpanded = false`。

#### 2.3 同步对齐发信列表卡片显示（无歧义）
- 列表卡片在「已发送」文件夹中保持清爽的 `发给：{收件人名/邮箱}` 或 `我 → {收件人}` 标识（便于在列表里一眼看出发给了谁），且不出现重复的 `<email>`；
- 若正在/即将与「会话串阅读模式」协同渲染，会话串中每一封展开的信笺卡片头部**必须共用同一套 `resolveDisplayEmailHeader` 渲染逻辑**，确保发件人、收件人与抄送人（CC）在单封与会话串中 100% 准确统一！

---

### 3. QA 排雷与验收清单
1. **本地刚发送含抄送的邮件**：发给 `lin.chenxi@atelier.cn`、抄送 `su@atelier.cn`，发完打开「已发送」查看该封邮件：
   - 第一行显示发件人自己（如 `周明远 <zhou@linenmail.cn>`），无 `我 → ... <...>` 重复；
   - 第二行显示 `发送至 lin.chenxi@atelier.cn · 已发送`，绝不出现 `发送至 zhou@linenmail.cn`；
   - 抄送 `su@atelier.cn` 清晰可见（常规模式直接展示 `抄送：su@atelier.cn`，极简模式显示抄送徽章并可一键展开看完整邮箱）。
2. **IMAP 同步回来的历史「已发送」邮件**：同样正确显示发件人为自己、发送至真实收件人、抄送清晰展示。
3. **收到的多收件人 + 抄送邮件**：第一行显示发件人（若名称与邮箱相同不重复），第二行显示真实收件人，抄送完整可见且点击可展开全部地址。
4. **搜索高亮与移动端适配**：在窄屏手机上长收件人/长抄送人列表优雅折行不撑破容器，不溢出横滚。
5. **编译零报错**：`npx tsc --noEmit` 与 `npm run build` 均 0 错误。

---

### 4. 改动文件范围
- `src/utils/mailHeaderDisplay.ts`（新建或内联：统一解析收/发件人、真实收件人 `To` 与抄送 `Cc` 的纯辅助函数）
- `src/views/MainInboxView.tsx`（修复单封阅读页及会话串卡片头部的收发件人展示、补齐抄送 `CC` 展示与可展开完整信头详情卡片）

### 5. 给施工 AI 的可直接复制指令
> 请严格参照本规格书及仓库根目录 `GEMINI.md` 施工，完整 Prompt 见本次架构师对话输出《AI Studio 施工专用 Prompt》。

---

## 功能规格书：AI 助手按需「长邮件 3 行提炼（结论 / 待办 / 截止时间）」 (AI 3-Line Email Summary Spec)

> **制定日期**：2026-12-15
> **架构基线**：`204d457`（v1.1.4+）
> **核心目标**：在不破坏素笺极简阅读体验、绝不自动烧 Token 的前提下，为单封长邮件与多封往来「会话串」提供**按需触发**的 AI 3 行结构化提炼，一眼看清 **结论 / 待办 / 截止时间**，并本地落盘缓存复用。

---

### 1. 产品原则与交互体验规范

1. **严格按需触发（零自动调用、零打扰）**
   - 打开邮件或浏览列表时**严禁自动请求大模型**，仅允许在用户主动点击「3 行提炼」/「提炼整串」按钮时触发 API 请求。
   - 若该邮件或会话串已有有效本地缓存（且 `contentHash` 匹配），切换到该邮件时**不自动展开遮挡正文**，仅将按钮文案切换为轻量「查看提炼（已缓存）」，点击即可秒开；用户可一键「收起」「复制要点」或「重新提炼（跳过缓存）」。
2. **长邮件友好提示 + 短邮件不阻断**
   - 当清洗后的正文长度 `>= 320` 字符（或换行 `>= 6` 行），或处于多封往来会话串模式（`messageCount >= 2`）时，视为长邮件/长讨论，视觉上可更清晰呈现提炼入口；
   - 普通短邮件同样允许用户手动点击提炼，但若主题 + 清洗正文总有效字数 `< 12` 字（如空正文或纯图片邮件），则拦截调用并轻提示「邮件正文过短或仅含图片，无需提炼」，避免浪费 Token。
3. **全端克制入口（桌面 + 手机端零挤压）**
   - **桌面端单封阅读页（`MainInboxView.tsx`）**：在阅读顶栏紧邻「翻译邮件」处新增同款暖色胶囊按钮（图标 `summarize`）：
     - 未缓存：`3 行提炼`（窄屏 `提炼`）；
     - 提炼中：旋转 `progress_activity` + `提炼中...`；
     - 已展开：`收起提炼`；
     - 有缓存但未展开：`查看提炼`（`2xl` 宽屏可显示 `查看提炼（已缓存）`）。
   - **桌面端会话串阅读（`isMultiMessageThreadView`）**：
     - 顶部会话标题栏「全部展开 / 折叠历史」左侧新增 **「提炼整串」**（图标 `summarize`），一键提炼整场多封往来的最终结论/待办/截止时间；
     - 会话串内每封展开卡片顶部操作区（紧邻单封翻译图标 `translate`）同步增加紧凑 `w-7 h-7` 单封提炼图标（`summarize`），满足按需提炼其中某一封长邮件的场景。
   - **手机端（`< md`）**：
     - **严禁撑爆 44px 极简顶栏**：不向手机端详情顶栏硬塞新图标，将「AI 3 行提炼」（会话串下为「提炼整串要点」）放入详情页 `more_vert` 更多菜单的靠前位置（紧邻「翻译邮件」）；
     - 对于满足长邮件阈值（`>= 320` 字）或已有本地缓存的邮件，可在正文区域最上方（邮件头下方）放一枚轻盈单行触发胶囊（`linen-touch-compact`，高 `<= 30px`，如「长邮件 · 点击 AI 3 行提炼」或「查看已缓存的 3 行提炼」），展开后原地切换为 3 行提炼卡片。
4. **结构化 3 行结果卡片（纯文本防 XSS）**
   - 置于单封邮件正文最上方（或会话串时间线最上方），采用素笺暖纸张柔和容器（`rounded-xl bg-light-surface-container-low/85 border border-light-primary/15 px-4 py-3`）：
     - **头部一行**：`summarize` 图标 + `AI 3 行提炼`（会话串显示 `AI 整串 3 行提炼`）+ 轻灰模型与缓存标记（如 `AI · deepseek-chat · 已缓存`）+ 右侧紧凑操作按钮：「复制」（复制标准 3 行纯文本）、「重新提炼」（图标 `refresh`）、「收起」（图标 `close`）。
     - **严格 3 行要点**（全部使用 React 纯文本渲染，**严禁 `dangerouslySetInnerHTML`**）：
       1. **结论**（主色微标 `bg-light-primary/12 text-light-primary`）：一句话概括核心信息或最终拍板结论；
       2. **待办**（青绿微标 `bg-light-secondary/12 text-light-secondary`）：清晰列出需跟进的行动项（1–3 项精炼分点或分号分隔；为空时柔灰显示 `暂无明确待办`）；
       3. **截止时间**（有明确截止时间时用暖琥珀色高亮标出，如 `本周五 15:00 前`；未提及时柔灰显示 `未提及明确截止时间`）。
     - **错误与未配置 AI 兜底**：复用 `NO_AI_KEY` 引导态，展示清晰提示与「前往配置 AI 大模型」直达按钮（调用 `onOpenAiSettings`）；网络/模型异常展示可读错误与「重试」按钮。

---

### 2. AI 提示词、正文智能裁剪与容错解析 (`src/utils/emailSummary.ts`)

1. **安全与凭证红线（零新增依赖）**
   - **100% 复用 `mailService.invokeLlmChat`**（走 Rust 后端 `commands.rs:invoke_llm_chat` 解密 API Key 并发起请求），前端绝不直接持明文 API Key 或发起外部直连请求；
   - 复用 `isLlmProfileConfigured(llmProfile)` 校验配置可用性（同时兼容无需 Key 的本地 Ollama / `localhost` 网关）。
2. **正文清洗与智能防爆 Token 裁剪**
   - **单封模式**：复用 `getCleanEmailParagraphs(email.paragraphs, email.bodyHtml, false)`（为空回退 `stripHtmlToCleanParagraphs(email.bodyHtml)`），自动剥离 HTML 标签、`<style>` / `<script>` 与 `data:` Base64 内联图片噪音；
   - **首尾兼顾裁剪**：单封正文上限 `6,000` 字符；超过时保留前 `4,800` 字符 + `\n...[中间内容已省略]...\n` + 末尾 `1,000` 字符（避免丢失写在邮件末尾的截止时间与行动要求）；
   - **会话串整串模式**：按时间升序拼接 `[第 i 封 | 发件人 | 时间]` + 邮件纯文本，总输入上限 `8,000` 字符；超限时优先保留首封根邮件首段与最新 3 封完整正文，确保大模型捕捉**最新反转决策**而非过时旧讨论；
   - **附带上下文元信息**：传入 `subject`、`sender`、`sentAt`（用于辅助理解“明天 / 本周五”等相对时间）以及附件文件名列表（仅文件名，不传内容）。
3. **严格 3 行 System Prompt 与推理模型兼容**
   - 要求大模型以**简体中文**（外文长邮件也直接用简体中文输出 3 行要点，便于一眼扫读）返回**纯 JSON**，无 Markdown 代码块与额外寒暄：
     ```json
     {"conclusion":"一句话核心结论（不超过80字）","actionItems":["具体待办1","具体待办2"],"deadline":"原文提及的明确截止时间，未提及则填null"}
     ```
   - 明确防幻觉规则：**严禁编造邮件中未出现的日期、人名或待办**；若原文未提及明确时间节点，`deadline` 必须为 `null`；待办最多提炼 3 条最关键事项，每条不超过 40 字。
   - **健壮容错解析 `parseEmailSummaryResponse(raw: string)`**：
     1. 先正则剥离推理模型（DeepSeek-R1 / QwQ 等）可能输出的 `<think>[\s\S]*?</think>` 思考块，再去除 ```` ```json ... ``` ```` 围栏；
     2. 尝试匹配首个 `{...}` 并 `JSON.parse`，兼容字段别名（`actionItems` / `todos` / `todo` / `actions`，兼容单字符串或数组）；
     3. 若小模型未按 JSON 输出，降级按行解析 `结论[:：]`、`待办[:：]`、`截止时间[:：]`；若仍无法匹配，则取清洗后的首 1–2 句作为 `conclusion`，确保永不白屏崩溃；
     4. 归一化清洗：剔除 `deadline` 中的 `"无"` / `"暂无"` / `"未提及"` / `"N/A"` / `"none"` / `"null"` 统一规整为 `null`，避免 UI 出现“高亮显示‘无’”的尴尬。
4. **内容指纹 `contentHash`（防旧缓存误导）**
   - 单封邮件：`cacheKey = "single:" + email.id`，`contentHash` 基于清洗后的正文 + 主题 + 附件名计算轻量确定性哈希（如 FNV-1a 32-bit Hex）；当按需拉取远端 HTML 补全了原本空白的正文时，自动失效重算。
   - 会话串整串：`cacheKey = "thread:" + thread.threadId`，`contentHash` 纳入会话内所有按序排列的 `msg.id` 与最新消息时间戳；**一旦会话来了新回复或发了新回复，缓存自动失效**，绝不展示过时结论。

---

### 3. 前后端数据模型、SQLite 迁移与 IPC 契约

1. **统一数据结构 (`src-tauri/src/models.rs` & `src/types/mail.ts`)**
   - 新增 `EmailSummaryRecord`（前后端字段严格 `camelCase` 对齐）：
     - `cacheKey: string` (`cache_key: String`)
     - `emailId: string` (`email_id: String`)
     - `scope: 'single' | 'thread'` (`scope: String`，`#[serde(default = "default_summary_scope")]`)
     - `contentHash: string` (`content_hash: String`，`#[serde(default)]`)
     - `conclusion: string` (`conclusion: String`)
     - `actionItems: string[]` (`action_items: Vec<String>`，`#[serde(default)]`)
     - `deadline: string | null` (`deadline: Option<String>`，`#[serde(default)]`)
     - `providerLabel: string` (`provider_label: String`，`#[serde(default)]`)
     - `updatedAt: string` (`updated_at: String`，`#[serde(default)]`)
2. **SQLite 幂等建表与维护 (`src-tauri/src/db.rs`)**
   - 在 `run_migrations()` 中使用 `CREATE TABLE IF NOT EXISTS email_summaries (...)` 幂等建表并创建 `idx_email_summaries_email` 索引（兼容老库与 `portable.flag` 便携目录，零破坏性改表）：
     ```sql
     CREATE TABLE IF NOT EXISTS email_summaries (
         cache_key TEXT PRIMARY KEY,
         email_id TEXT NOT NULL,
         scope TEXT NOT NULL DEFAULT 'single',
         content_hash TEXT NOT NULL DEFAULT '',
         conclusion TEXT NOT NULL,
         action_items_json TEXT NOT NULL DEFAULT '[]',
         deadline TEXT,
         provider_label TEXT NOT NULL DEFAULT '',
         updated_at TEXT NOT NULL
     );
     CREATE INDEX IF NOT EXISTS idx_email_summaries_email ON email_summaries(email_id);
     ```
   - 新增 `get_email_summary(&self, cache_key: &str) -> Result<Option<EmailSummaryRecord>, String>` 与 `save_email_summary(&self, rec: &EmailSummaryRecord) -> Result<(), String>`；
   - 永久删除单封邮件（`delete_email_permanently`）或清空已删除时，同步 `DELETE FROM email_summaries WHERE email_id = ?1`，避免孤儿缓存堆积。
   - 新增 Rust 单元测试 `test_email_summary_cache_upsert_and_lookup`，覆盖幂等建表、保存、覆盖更新与按 `cache_key` 查询。
3. **Tauri IPC 与前端服务 (`src-tauri/src/commands.rs`、`src-tauri/src/lib.rs`、`src/services/mailService.ts`)**
   - 暴露并注册 2 个 Tauri Commands：`get_email_summary`、`save_email_summary`；
   - `mailService.ts` 封装 `getEmailSummary(cacheKey)` 与 `saveEmailSummary(record)`，Web 预览模式优雅降级至 `localStorage`（`linenmail_summaries_v1`，上限 80 条按 `updatedAt` 淘汰旧记录，防止配额溢出）。

---

### 4. QA 排雷与并发安全红线

1. **快速切换邮件防异步竞态**：`MainInboxView.tsx` 与 `ThreadConversationReader.tsx` 必须通过递增请求序号 `reqSeqRef` 或对比当前激活目标 `cacheKey`，确保切走邮件后才返回的旧 AI 请求绝不覆盖新邮件 UI（允许静默写入本地缓存供下次秒开）。
2. **Rust 零 Panic 红线**：`db.rs` 与 `commands.rs` 新增代码严禁出现 `.unwrap()` / `.expect()`，统一使用 `?` 或 `map_err`。
3. **纯文本安全渲染**：提炼卡片内绝不插入原始 HTML，复制功能附带清晰 toast 反馈（`已复制 3 行要点`），定时器在组件卸载时正确清理。
4. **全端编译与单测验收**：`npx tsc --noEmit`、`npm run build`、`cargo check --manifest-path src-tauri/Cargo.toml` 零错误零新增 warning，`cargo test --manifest-path src-tauri/Cargo.toml --lib` 全部通过（含新增 SQLite 摘要缓存单测）。

---

### 5. 改动文件范围
- **Rust 后端**：`src-tauri/src/models.rs`、`src-tauri/src/db.rs`、`src-tauri/src/commands.rs`、`src-tauri/src/lib.rs`
- **前端**：`src/types/mail.ts`、`src/services/mailService.ts`、`src/utils/emailSummary.ts`（新建）、`src/components/EmailSummaryCard.tsx`（新建）、`src/components/ThreadConversationReader.tsx`、`src/views/MainInboxView.tsx`

### 6. 给施工 AI 的可直接复制指令
> 请严格参照本规格书及仓库根目录 `GEMINI.md` 施工，完整 Prompt 见本次架构师对话输出《AI Studio 施工专用 Prompt》。

---

## 功能规格书：「大道至简」8 项产品减法与信息架构精简重构 (Minimalist Simplification Spec)

> **制定日期**：2026-12-15
> **架构基线**：`3e997c3`（v1.1.4+）
> **核心目标**：全面清理早期原型残留的空壳/伪 AI 功能、收拢割裂的设置与偏好入口、给桌面端阅读顶栏减负，在 **100% 兼容旧版 `linenmail.db` 与 `.linenbackup` 加密备份、零新增依赖、零破坏核心护城河功能** 的前提下，让素笺回归“极简温润、一眼到底”的产品气质。

---

### 0. 向后兼容红线（必守）
- **零数据库破坏性变更**：本次重构**严禁删除** Rust `src-tauri/src/models.rs` 中已落盘的旧字段（`SystemSettingsState.vacation_responder` / `auto_forward`、`UserProfile.minimal_reading` / `undo_seconds`、`BackupCounts.smart_folders_count`），继续保留 `#[serde(default)]`，确保既有 `linenmail.db` 与跨版本 `.linenbackup` 加密备份无损加载。
- **零新增依赖**：不新增任何 npm 或 Cargo 依赖；Rust 生产路径严禁新增 `.unwrap()` / `.expect()`。

---

### 1. 八项减法精准改造规格

#### 减法 1：移除空壳「自动转发与休假回复」区块
- **文件**：`src/views/SystemSettingsView.tsx`
- **做法**：
  - 从左侧导航数组移除 `{ id: 'forwarding-section', ... }`；
  - 删除主内容区整个 `id="forwarding-section"` 区块（`开启休假自动回复`、`自动转发邮件副本` 两个无后端实现的空开关）。

#### 减法 2：移除快捷回复框伪 AI 按钮（`handleAiSuggestReply`）
- **文件**：`src/views/MainInboxView.tsx`
- **做法**：
  - 删除硬编码固定回复模板的 `handleAiSuggestReply` 函数；
  - 移除快捷回复工具栏中挂着 `auto_awesome` 星星图标、标注“AI 一键拟定回复”的伪 AI 按钮，使底部快捷回复栏回归纯粹（输入 + 展开完整信纸 + 发送）。

#### 减法 3：移除「极简阅读模式（`minimalReading`）」套娃开关，确立唯一默认清爽信头
- **文件**：`src/views/AccountSettingsView.tsx`、`src/components/EmailHeaderDetailsPanel.tsx`、`src/components/ThreadConversationReader.tsx`、`src/views/MainInboxView.tsx`
- **做法**：
  - 从设置界面移除「极简阅读模式」开关；
  - 将 `EmailHeaderDetailsPanel` 收敛为**唯一一套默认最舒服的清爽信头**（不再依赖 `minimalReading` 开关在两套样式间切换，`minimalReading` prop 可变为可选兼容项或移除）：
    1. 第一行：真实发件人 `fromName` +（与邮箱不同时）`<fromEmail>`；
    2. 第二行：`发送至 {toDisplay}`（多位收件人简洁显示首收件人 + `等 N 人`）+ `· {folderLabel}` + 若有抄送（`ccList.length > 0`），行末直接展示清晰可点击抄送徽章（1 位直接显示 `· 抄送 {首个抄送人} ⌄`，多位显示 `· 抄送 {N} 人 ⌄`）；无抄送但有多位收件人时显示 `详情 ⌄`；
    3. 点击展开后的浅暖底详情卡片（`expanded`）中完整展示：发件人、全部收件人、全部抄送人、完整时间、文件夹与 `TLS 已加密`（平时不再把冗长的 `· TLS 已加密` 堆在信头主行）。

#### 减法 4：偏好全面归位「系统设置」，「账户与资料」职责纯粹化
- **文件**：`src/App.tsx`、`src/views/SystemSettingsView.tsx`、`src/views/AccountSettingsView.tsx`
- **做法**：
  - **「账户与资料」页彻底瘦身**，只保留“我是谁 + 我的账号数据” 4 个核心块：
    1. 个人资料卡（显示名称、头像首字、编辑资料）；
    2. 默认发件落款签名（移除签名卡底部的撤回发送三档选择器）；
    3. 关联邮箱账户（IMAP/SMTP）；
    4. 通讯录同步与导入（CardDAV / CSV / VCF）；
    5. 安全与设备管理（含 `.linenbackup` 配置一键加密备份与恢复）。
    - **彻底删除**账户页的 `preferences-section`（极简阅读、会话串阅读、单键快捷键、夜间免打扰）及其左侧对应导航项。
  - **「系统设置」页统一承接所有应用偏好**：
    - `App.tsx` 向 `SystemSettingsView` 传入 `profile`（或所需偏好字段）与 `onUpdateProfile`；
    - 在 `sync-section`（见减法 5，更名为 **「偏好、通知与同步」**）中直接内联以下开关：
      1. **会话串阅读模式**（`profile.conversationThreading`）
      2. **启用单键快捷键**（`profile.enableShortcuts`，保持 `{!isMobileNative && ...}` 仅桌面端显示）
      3. **发信后允许 5 秒撤回**（见减法 7）
      4. **新邮件提醒开关**正下方直接内联 **「夜间静默免打扰（21:00–08:00）」** 开关（`profile.quietNightMode`），**彻底删除**原来那条「前往账户与资料调整」的跨页跳转提示条！

#### 减法 5：设置页 7 大区块瘦身为极简 5 块（「黑名单」并入「过滤与拦截」）
- **文件**：`src/views/SystemSettingsView.tsx`
- **做法**：
  - 将原独立的 `blocklist-section`（「发件人黑名单」）合并入 `filters-section`，区块标题更新为 **「过滤与拦截」**；
  - 卡片顶部提供轻量二选一分段标签：`自动过滤规则 (activeRuleCount)` / `发件人黑名单 (blocklist.length)`，点击流畅切换展示内容，保留各自完整增删改与历史追溯能力；
  - 兼容兜底：若外部通过 `initialSection="blocklist-section"` 或 `scrollToSection('blocklist-section')` 定位，自动切换到「发件人黑名单」子标签并平滑滚动至 `filters-section`；
  - 左侧导航栏从 7 项精简为 **5 项**：
    1. `过滤与拦截`（`filters-section`）
    2. `个人标签`（`labels-section`）
    3. `AI 大模型配置`（`llm-section`）
    4. `偏好、通知与同步`（`sync-section`）
    5. `软件更新与关于`（`about-section`）

#### 减法 6：桌面端阅读页顶栏大瘦身（合并「AI 助手 ⌄」下拉菜单）
- **文件**：`src/views/MainInboxView.tsx`
- **做法**：
  - 桌面端单封阅读页顶栏中，将原来并排占位的「3 行提炼」与「翻译邮件」两个长胶囊按钮，合并为一个温润克制的 **`AI 助手 ⌄`**（图标 `auto_awesome`）下拉按钮（新增 `aiMenuOpen` 状态，点击页面空白或按 `Escape` 自动关闭，与 `tagPickerOpen` 互斥）：
    - 按钮状态清晰可见：
      - 请求中（`summaryLoading || translating`）：旋转 `progress_activity` + `AI 处理中...`；
      - 已展开提炼或译文：柔和主/辅色轻高亮（如 `AI 助手 · 提炼` / `AI 助手 · 译文`）；
      - 有缓存但未展开：默认胶囊 + 细微圆点提示；
    - 下拉菜单（`w-56 rounded-xl shadow-[0_16px_40px_-8px_rgba(35,25,20,0.18)]`）仅含 2 项清晰动作：
      1. `summarize` — **3 行要点提炼**（支持动态显示 `3 行提炼` / `查看 3 行提炼（已缓存）` / `收起 3 行提炼`）；
      2. `translate` — **翻译整封邮件**（支持动态显示 `翻译邮件` / `查看译文（已缓存）` / `查看原文`）；
  - 移动端阅读页保持现行极简体验不变（`more_vert` 底部菜单内维持「AI 3 行提炼」与「翻译邮件」独立入口 + 正文顶部轻量长邮件/缓存触发胶囊）；会话串标题栏保持「提炼整串」与「全部展开/折叠历史」。

#### 减法 7：「撤回发送 5s / 10s / 30s 三档」精简为「发信后允许 5 秒撤回」单开关（含假值 Bug 防护）
- **文件**：`src/types/mail.ts`、`src/views/SystemSettingsView.tsx`、`src/views/ComposeView.tsx`
- **做法**：
  - `src/types/mail.ts` 将 `UserProfile.undoSeconds` 类型放宽为 `number`（兼容 `0 | 5 | 10 | 30`）；
  - 在系统设置偏好区用单个 `SwitchToggle` 控制 **「发信后允许 5 秒撤回」**：
    - `checked={(profile.undoSeconds ?? 5) > 0}`；
    - 开启写入 `undoSeconds: 5`，关闭写入 `undoSeconds: 0`；
  - **关键逻辑修复（`src/views/ComposeView.tsx:914`）**：
    - 原代码 `const delaySec = profile.undoSeconds || 5;` 会把合法的 `0` 错误回退为 `5`！
    - 必须改为：`const delaySec = typeof profile.undoSeconds === 'number' ? profile.undoSeconds : 5;`
    - 当 `delaySec <= 0` 时，点击发送跳过倒计时缓冲条，直接调用 `void dispatchRealSend(payload)` 立即发送！

#### 减法 8：清理「智能文件夹」幽灵残留文案与空态降噪
- **文件**：`src/views/AccountSettingsView.tsx`
- **做法**：
  - 在加密备份导出成功摘要与恢复预检/恢复结果弹窗中（原 `AccountSettingsView.tsx:1866, 1981`），仅在 `smartFoldersCount > 0` 时显示旧备份兼容计数，避免默认永远展示无对应界面的 `智能文件夹：0 个` 迷惑用户；
  - 确认 `MailFolderStrip.tsx` 在自定义文件夹为空时不渲染多余分组，侧边栏保持极净。

---

### 2. QA 排雷与验收清单
1. **关闭 5 秒撤回后立即真发**：在设置关闭「发信后允许 5 秒撤回」→ 去写信点击发送，必须**直接发送成功**而不弹 5 秒倒计时条；开启后正常缓冲 5 秒且可点击撤回恢复草稿。
2. **老数据 / 老备份零回归**：老配置里 `undoSeconds: 10` 或 `30` 加载后开关显示为开启；旧版 `.linenbackup` 加密文件可正常预检并恢复，无反序列化报错。
3. **偏好即时生效**：在「系统设置 → 偏好、通知与同步」切换夜间免打扰、会话串阅读模式、单键快捷键、5 秒撤回开关后刷新/重启仍保持，且夜间免打扰开启时通知提示即时联动。
4. **桌面顶栏 `AI 助手 ⌄` 交互**：点击展开菜单、点击「3 行提炼」或「翻译邮件」立即触发并自动收起菜单；点击标签按钮时自动关闭 `AI 助手` 菜单（互斥不重叠）；按 `Escape` 或点击页面空白自动关闭。
5. **移动端与桌面端构建全绿**：`npx tsc --noEmit`、`npm run build`、`cargo check --manifest-path src-tauri/Cargo.toml`、`cargo test --manifest-path src-tauri/Cargo.toml --lib` 全部 0 错误通过。

---

### 3. 改动文件范围（纯前端精简为主，Rust 零破坏）
- `src/types/mail.ts`
- `src/App.tsx`
- `src/components/EmailHeaderDetailsPanel.tsx`
- `src/components/ThreadConversationReader.tsx`
- `src/views/MainInboxView.tsx`
- `src/views/ComposeView.tsx`
- `src/views/SystemSettingsView.tsx`
- `src/views/AccountSettingsView.tsx`

### 4. 给施工 AI 的可直接复制指令
> 请严格参照本规格书及仓库根目录 `GEMINI.md` 施工，完整 Prompt 见本次架构师对话输出《AI Studio 施工专用 Prompt》。

---

## Bug 修复规格书：修复写信撤回倒计时卡死（如卡在 4 秒）与提前偷发问题 (Compose Undo Timer Freeze Fix Spec)

> **制定日期**：2026-12-18
> **架构基线**：`35bc4f2`（v1.1.5）
> **线上复现现象**：写信点击「发送邮件」进入撤回倒计时缓冲后，倒计时在半途（例如 `4 秒后发出`）永久卡死不动；用户点击返回后查看「已发送」，却发现该封邮件其实已经发送成功。

---

### 1. 根因精准定位（已源码实证）

1. **P0 核心真凶：`useEffect` 误将变动引用 `onSendEmail` 放入卸载清理依赖数组（`src/views/ComposeView.tsx:345-362`）**
   - `App.tsx:1357` 中 `handleSendFullEmail` 依赖 `[selectedAccountId, accounts, profile.initial, profile.name, profile.signature]`。
   - 写信倒计时期间，后台 IMAP 同步或刷新（`refreshFromSqlite` / 更新 `lastSyncAt`）会更新 `accounts` 引用，进而导致传给 `<ComposeView onSendEmail={handleSendFullEmail} />` 的函数引用发生变化。
   - 由于 `ComposeView.tsx:345-362` 的 unmount 清理副作用写了依赖 `[onSendEmail]`，React 在 `ComposeView` **根本没有卸载**的情况下立即执行了上一次 effect 的 cleanup：
     - 调用 `window.clearInterval(pendingCountdownRef.current)` → **倒计时当场冻结在当前剩余秒数（如 4 秒）**；
     - 调用 `window.clearTimeout(pendingSendTimerRef.current)` → 取消了原计划的 `dispatchRealSend`；
     - 立即把尚未到期的 `pendingPayloadRef.current` 通过裸 `void onSendEmail(payload)` **提前偷发出去**（剥夺剩余撤回时间），且因未走 `dispatchRealSend`，发出后既不更新 `sentBannerInfo` / `sendingNow`，也不调用 `onSentSuccess` / `onBackToInbox`，页面永久卡死！
2. **P1 伴生缺陷 1：进入真实 SMTP 发送阶段后横幅仍显示 `(0 秒后发出)` 与「撤回发送」按钮（`src/views/ComposeView.tsx:858, 1155-1163`）**
   - `dispatchRealSend` 开始执行时仅设置了 `setSendingNow(true)`，未将 `sentBannerInfo` 切换为 `pendingUndo: false`，导致真实投递期间界面仍误导用户以为还能撤回。
3. **P1 伴生缺陷 2：倒计时采用裸 `setInterval(1000)` 易漂移，且卸载后台发信结果（尤其是失败时）无提示**
   - `setInterval` 递减与 `setTimeout` 容易不同步；
   - 用户在倒计时期间主动点「回到收件箱」触发卸载 flush 发信时，若成功没有 toast、若失败错误被静默吞掉。
4. **P2 体验对齐：老配置 `undoSeconds = 10 / 30` 与新开关文案「5 秒撤回」不一致**
   - 减法 7 已将设置项统一为「发信后允许 5 秒撤回」，但老用户的 `linenmail.db` 中可能仍保留 `undoSeconds = 10` 或 `30`，导致界面显示“10 秒内可随时撤回”与设置文案不一致。

---

### 2. 修复方案（纯前端精准改造，零后端/数据库风险）

1. **彻底根治非卸载误触发 cleanup（`src/views/ComposeView.tsx`）**
   - 新增稳定 Ref 保存最新回调：
     ```ts
     const onSendEmailRef = useRef(onSendEmail);
     onSendEmailRef.current = onSendEmail;
     const onSentSuccessRef = useRef(onSentSuccess);
     onSentSuccessRef.current = onSentSuccess;
     ```
   - 将卸载清理 `useEffect` 的依赖数组**严格改为 `[]`**（仅在组件真正卸载时执行一次）：
     - 清理 `pendingCountdownRef.current` 与 `pendingSendTimerRef.current` 并全部置 `null`；
     - 若 `pendingPayloadRef.current` 非空，消费并置 `null`，通过 `onSendEmailRef.current(payload)` 后台发送；发送成功后调用 `onDeleteDraftRef.current?.(pendingDraftId)` 与 `onSentSuccessRef.current?.({ recipientCount: payload.recipients.length })`（或在 `App.tsx` 中支持后台发送失败时也能给出醒目错误 toast / 保留草稿不丢失）。
2. **倒计时墙钟化 + 进入投递态立即更新横幅 + 防重复发送（`src/views/ComposeView.tsx`）**
   - 统一撤回时长：`(profile.undoSeconds ?? 5) > 0 ? 5 : 0`（兼容老库 `10`/`30` 与设置页「发信后允许 5 秒撤回」完全一致；为 `0` 时保持立即发送）。
   - 使用墙钟 `deadlineMs = Date.now() + delaySec * 1000` + `250ms` 刷新 `secondsLeft = Math.max(0, Math.ceil((deadlineMs - Date.now()) / 1000))`，杜绝倒计时卡秒/漂移。
   - 在 `dispatchRealSend` 入口立即将 `sentBannerInfo` 置为 `{ count: payload.recipients.length, pendingUndo: false, secondsLeft: 0 }`、`setSaveStatus('正在通过 SMTP 投递...')`，横幅即时切换为「正在通过 SMTP 加密投递...」并隐藏「撤回发送」按钮（同时在 `sendingNow || sentBannerInfo?.pendingUndo` 期间禁用底部「发送邮件」按钮防止双击重发）。
   - `dispatchRealSend` 增加组件挂载态守卫 `isMountedRef`（`true` → 卸载置 `false`），避免异步返回后在已卸载组件上多余 `setState`，但仍确保发送成功时正常删除草稿并触发 `onSentSuccessRef.current`！
3. **后台 flush 失败保护（`src/App.tsx` + `src/views/ComposeView.tsx`）**
   - 若用户在倒计时中主动点击「回到收件箱 / 返回收件箱」导致卸载触发后台发送，但最终 `res.ok === false`，`App.tsx` 应弹出清晰的错误通知（例如复用 `showSentToast` 或错误提示条：`邮件发送失败（...），原内容已保留在草稿箱`），并确保在进入倒计时前自动保存一次草稿或保留原草稿，绝不静默丢信！

---

### 3. QA 排雷与验收清单
1. **倒计时期间并发触发后台同步不卡死**：进入写信页点击发送（开启 5 秒撤回）→ 倒计时期间（如第 2 秒）触发同步或 `accounts` 状态刷新 → 倒计时必须丝滑走到 0 秒、切换为「正在通过 SMTP 加密投递...」、发送成功后自动跳转回收件箱并弹 toast，绝不再中途冻结或提前偷发。
2. **撤回拦截 100% 生效**：在倒计时第 2–4 秒点击「撤回发送」，倒计时立即清除、邮件绝不被发出，恢复可编辑状态。
3. **倒计时期间主动点「回到收件箱」**：组件卸载后后台正常发出、删除草稿并在收件箱展示已发送提示；若 SMTP 失败则给出明确错误提示且草稿完整保留。
4. **关闭 5 秒撤回开关**：直接跳过倒计时立即发送。
5. **编译与单测全绿**：`npx tsc --noEmit`、`npm run build`、`cargo check --manifest-path src-tauri/Cargo.toml`、`cargo test --manifest-path src-tauri/Cargo.toml --lib` 全部通过。

---

### 4. 改动文件范围
- `src/views/ComposeView.tsx`（核心修复）
- `src/App.tsx`（如补充后台发送失败提示回调）

### 5. 给施工 AI 的可直接复制指令
> 请严格参照本规格书及仓库根目录 `GEMINI.md` 施工，完整 Prompt 见本次架构师对话输出《AI Studio 施工专用 Prompt》。

---

## Bug 修复规格书：Android 与鸿蒙卓易通端无法选择/保存 `.linenbackup` 备份文件修复 (Android Backup File Picker & Export Fix Spec)

> **制定日期**：2026-12-21
> **架构基线**：`abc224b`（v1.1.5+）
> **线上复现现象**：在鸿蒙手机（卓易通环境）使用 LinenMail Android APP 测试配置同步/恢复功能时，无法选择 `.linenbackup` 备份文件。

---

### 1. 根因精准定位（4 层源码实证 — 核心为 APP 代码缺陷，并非手机/卓易通故障）

1. **P0 主凶：`accept=".linenbackup,.json,application/json,text/plain"` 被 Tauri v2 底层 `wry` 丢弃自定义后缀，导致 `.linenbackup` 全部置灰/隐藏**
   - 源码实证：`src/views/AccountSettingsView.tsx:1202-1209` + `wry-0.57.4/src/android/kotlin/RustWebChromeClient.kt:407-460`。
   - `RustWebChromeClient.getValidTypes()` 调用 `MimeTypeMap.getMimeTypeFromExtension("linenbackup")`，因 `.linenbackup` 不是系统注册扩展名返回 `null` 并直接丢弃；最终传给系统文件选择器的 `Intent.EXTRA_MIME_TYPES` 仅剩 `["application/json", "text/plain"]`。
   - `.linenbackup` 在 Android / 卓易通文件管理器中通常识别为 `application/octet-stream` 或未知 MIME 类型，因此被过滤掉或置灰不可点击。
   - 同理，`src/views/AccountSettingsView.tsx:753` 的联系人导入 `<input accept=".vcf,.csv,text/vcard,text/csv">` 也存在部分国产 ROM / 卓易通置灰隐患，应一并在移动端放开。
2. **P0 叠加坑：Android WebView 缺少原生 SAF 文件选择/保存桥接，且 `<input className="hidden">` 与 `<a href="blob:..." download>` 在 Android WebView / 卓易通中兼容性差**
   - WebView 默认的 `ACTION_GET_CONTENT` 与 `display: none` 文件输入在卓易通等容器环境下易受限或无响应；
   - 移动端导出侧「保存 `.linenbackup` 文件」（`src/views/AccountSettingsView.tsx:529-540`）依赖 `URL.createObjectURL(blob)` + `<a download>`，在 Android WebView 中不会触发系统保存下载。
3. **P1 隐藏坑：`isMobileUserAgent()` 漏判鸿蒙/平板桌面 UA 时会误走桌面空实现**
   - 源码实证：`src/utils/mobileSync.ts:31-36`、`src/views/AccountSettingsView.tsx:180-181, 545-568`、`src-tauri/src/commands.rs:2477-2481`。
   - 一旦 UA 不含 `Android`/`Mobile`（例如某些鸿蒙卓易通/平板桌面模式 UA），`isDesktopNative` 会被误判为 `true`，从而调用 `pick_encrypted_backup_desktop()`；而 Rust 端 `#[cfg(not(desktop))]` 分支直接静默返回 `Ok(None)`，表现为点击按钮毫无反应、无报错。
4. **安全红线确认（凭证零泄露）**
   - `.linenbackup` 本身已是 PBKDF2-HMAC-SHA256 + AES-256-GCM 密文信封，跨 Android JS Bridge 传递的仅为密文 JSON；
   - 解密与本机设备密钥重加密仍严格限制在 Rust 后端 `import_encrypted_backup_text` + `crypto.rs` 中，严禁在前端或 Kotlin 层接触明文邮箱密码 / API Key，100% 遵守架构红线。

---

### 2. 完整修复方案（双保险：原生 SAF Bridge + WebView 兜底，零新增 Cargo 依赖、零改 SQLite 表）

#### 一、Android 原生 SAF Bridge（`scripts/patch-android-project.mjs` → `MainActivity.kt` 注入 `LinenAndroidBackup`）
1. **生命周期铁律**：
   - 在 `MainActivity.onCreate()` 内（`STARTED` 状态之前）独立注册两个 `ActivityResultLauncher<Intent>`：`backupPickLauncher` 与 `backupSaveLauncher`；
   - **严禁**复用 `WryActivity.activityLauncher`（防止与 WebView 文件选择器冲突），**严禁**在点击回调中注册 launcher（防止 `IllegalStateException` 闪退）。
2. **选择备份文件 `pickBackupFile(): String`**：
   - 维护 `@Volatile private var backupPickInFlight = false` 防止连点重入；
   - 必须在 `runOnUiThread` 启动 `Intent(Intent.ACTION_OPEN_DOCUMENT)`，配置 `addCategory(Intent.CATEGORY_OPENABLE)`、`type = "*/*"`（不做扩展名/MIME 过滤，彻底保证 `.linenbackup` 可选）；若捕获 `ActivityNotFoundException`，自动降级为 `Intent.createChooser(Intent(Intent.ACTION_GET_CONTENT).apply { addCategory(Intent.CATEGORY_OPENABLE); type = "*/*" }, "选择素笺加密备份文件")`；
   - 若用户取消（`resultCode != RESULT_OK` 或 `data?.data == null`）：立即重置 `backupPickInFlight = false`，并通过 `webView.post { webView.evaluateJavascript(...) }` 回调前端 `{ status: "cancelled" }`，确保按钮绝不卡在「正在读取文件...」；
   - 若选中 `Uri`：切换至单线程/后台 IO 线程读取 `contentResolver.openInputStream(uri)`：
     - **硬性防 OOM 限流**：流式读取上限 `16 * 1024 * 1024` 字节（16 MB），一旦超出立即停止读取并回调 `{ status: "error", message: "备份文件体积超过 16 MB 上限，已拒绝读取" }`；
     - 通过 `contentResolver.query` 读取 `OpenableColumns.DISPLAY_NAME` 获取真实文件名；
     - 以 UTF-8 解码，使用 `JSONObject` 安全序列化（严禁手拼 JSON 字符串）后在主线程通过 `webView.evaluateJavascript` 回调 `window.__linenOnAndroidBackupPicked(payload)`。
3. **保存备份文件 `saveBackupFile(fileName: String, content: String): String`**：
   - 校验 `content` UTF-8 字节长度 ≤ 16 MB，清洗文件名非法字符；
   - 在 `runOnUiThread` 启动 `Intent(Intent.ACTION_CREATE_DOCUMENT)`（`addCategory(Intent.CATEGORY_OPENABLE)`、`type = "application/octet-stream"`、`putExtra(Intent.EXTRA_TITLE, safeName)`）；
   - 用户确认位置后在后台 IO 线程通过 `contentResolver.openOutputStream(uri)` 写入 UTF-8 字节并回调 `{ status: "saved", fileName }`；用户取消回调 `{ status: "cancelled" }`。
4. **系统分享兜底 `shareBackupFile(fileName: String, content: String): String`**：
   - 将密文写入 `File(cacheDir, "backups/$safeName")`（复用现有 `FileProvider` 的 `linen_cache` 路径，零额外存储权限）；
   - 使用 `Intent.ACTION_SEND` + `EXTRA_STREAM` + `FLAG_GRANT_READ_URI_PERMISSION` + `Intent.createChooser` 调起系统分享（支持微信、QQ、鸿蒙中转站等）。
5. **幂等挂载**：
   - 在 `onWebViewCreate` 与 `onCreate` 的 `decorView.post` 兜底钩子中一并挂载 `LinenAndroidBackup`（参考现有 `LinenAndroidUpdater` 的 `@Volatile` 幂等标志模式）。

#### 二、前端 Bridge 封装与平台判定加固（`src/utils/mobileSync.ts`、`src/services/mailService.ts`）
1. **`src/utils/mobileSync.ts`**：`isMobileUserAgent()` 补充 `HarmonyOS|OpenHarmony` 匹配，避免鸿蒙/卓易通非标准 UA 被漏判。
2. **`src/services/mailService.ts`**：
   - `isMobileNativeRuntime()` 增加原生 Bridge 检测：`Boolean((window as any).LinenAndroidBackup || (window as any).LinenAndroidUpdater)`，只要原生 Android Bridge 存在即 100% 认定为移动端原生环境，彻底免疫桌面模式 UA 误判；
   - 新增 3 个封装方法（Promise + 全局单次回调注册，带 `finally` 清理防泄漏；若 Bridge 不存在返回 `null` 由调用方降级）：
     - `pickEncryptedBackupAndroid(): Promise<PickedBackupFile | { cancelled: true } | null>`
     - `saveEncryptedBackupAndroid(fileName: string, content: string): Promise<{ status: 'saved' | 'cancelled' | 'error'; fileName?: string; message?: string } | null>`
     - `shareEncryptedBackupAndroid(fileName: string, content: string): Promise<{ status: 'launched' | 'error'; message?: string } | null>`

#### 三、前端备份与联系人 `<input type="file">` 兼容修复（`src/views/AccountSettingsView.tsx`）
1. **移除移动端 `accept` 限制并改用 `sr-only`**：
   - 备份文件 `<input ref={backupFileInputRef}>`：移动端 `accept={isMobileNative ? undefined : '.linenbackup,.json,application/json,text/plain'}`，`className` 由 `hidden` 改为 `sr-only`；
   - 联系人导入 `<input ref={fileInputRef}>`：同步改为移动端 `accept={isMobileNative ? undefined : '.vcf,.csv,text/vcard,text/csv'}` 与 `sr-only`。
2. **`handlePickBackupFileClick()` 三级分流**：
   1. 若存在 `LinenAndroidBackup`（Android / 鸿蒙卓易通原生）：优先走 `mailService.pickEncryptedBackupAndroid()`，返回内容仍经 `inspectClientBackupEnvelope` 校验；若返回 `null`（Bridge 不可用）或抛出非取消异常，自动降级触发 `backupFileInputRef.current?.click()`；
   2. 桌面端（`isDesktopNative`）：走 `mailService.pickEncryptedBackupDesktop()`；
   3. 浏览器/兜底：走 `backupFileInputRef.current?.click()`。
3. **移动端导出弹窗闭环**：
   - 点击「保存 `.linenbackup` 文件」时若存在 `LinenAndroidBackup`，优先调用 `saveEncryptedBackupAndroid`（SAF 另存为至用户可见的手机/卓易通目录）并给出成功/取消提示；
   - 移动端并列提供「系统分享备份文件」按钮调用 `shareEncryptedBackupAndroid`（方便直接发微信/QQ/鸿蒙中转站）；非 Android 原生再走 `Blob` 下载。

#### 四、Rust 后端兜底防护（`src-tauri/src/commands.rs`）
- `pick_encrypted_backup_desktop` 的 `#[cfg(not(desktop))]` 分支由静默返回 `Ok(None)` 改为返回明确错误 `Err("MOBILE_USE_NATIVE_PICKER".to_string())`，杜绝因任何未来平台误判导致的“点按钮毫无反应”。

---

### 3. QA 排雷与验收清单
1. **鸿蒙卓易通 & 原生 Android 选择备份**：点击「选择 `.linenbackup` 备份文件」正常拉起系统文件选择器，`.linenbackup` 文件**不再置灰**，选中后正确解析导出时间与版本号，输入正确口令可完整恢复。
2. **取消选择不卡死**：在系统文件选择器中点返回/取消后，状态立即重置、按钮恢复可点击，不卡在「正在读取文件...」。
3. **体积上限与非备份文件防护**：选择 > 16 MB 的视频/APK 或非 UTF-8 二进制文件时，不闪退、不 OOM，给出清晰中文错误提示。
4. **移动端导出闭环**：移动端生成加密备份后，点击「保存 `.linenbackup` 文件」能拉起 SAF 保存到可见目录；点击「系统分享备份文件」能调起系统分享面板；「复制加密备份文本」依然可用。
5. **桌面端零回归 + 编译与脚本验证**：`npx tsc --noEmit`、`npm run build`、`cargo check --manifest-path src-tauri/Cargo.toml`、`cargo test --manifest-path src-tauri/Cargo.toml --lib`、`node --check scripts/patch-android-project.mjs` 全部通过（且 `src-tauri/src/` 零新增 `.unwrap()` / `.expect()`）。

---

### 4. 改动文件范围
- `scripts/patch-android-project.mjs`
- `src/utils/mobileSync.ts`
- `src/services/mailService.ts`
- `src/views/AccountSettingsView.tsx`
- `src-tauri/src/commands.rs`

### 5. 给施工 AI 的可直接复制指令
> 请严格参照本规格书及仓库根目录 `GEMINI.md` 施工，完整 Prompt 见本次架构师对话输出《AI Studio 施工专用 Prompt》。

---

## 架构规格书：Monorepo 合并与统一 Rust 后端（`linenmail-core` + `linenmail-ohos` + `harmony/`）(Unified Rust Core & HarmonyOS Architecture Spec)

> **制定日期**：2026-12-21
> **架构基线**：`2cc6c92`（v1.1.6+）
> **核心目标**：将独立的鸿蒙原生版前端工程（`LinenMailHarmony`，HarmonyOS NEXT / Stage 模型 / ArkUI `@ObservedV2`）与主仓 `LinenMail` 合并为统一 Monorepo，实现 **“统一纯 Rust 后端（`crates/linenmail-core`）+ 双平台薄壳（`src-tauri` & `crates/linenmail-ohos`）+ 双原生前端（React 19 & ArkTS）”**，在不破坏 AI Studio 预览与 Windows / macOS / Android 现有构建链路的前提下，全端共享一套经过实战检验的 IMAP/SMTP/MIME/CardDAV/SQLite/AES-GCM/AI 引擎。

---

### 1. 总体架构与 Monorepo 目录拓扑

为保证 **AI Studio 根目录预览** 与 `.github/workflows/build-{windows,macos,android}.yml` **零路径破坏**，保留仓库根目录 `package.json`、`vite.config.ts`、`src/` 与 `src-tauri/` 位置完全不变，仅新增 `crates/` 与 `harmony/`：

```text
LinenMail/                                # 唯一 Git 仓库
├── package.json / vite.config.ts         # 【不动】继续服务 AI Studio & Tauri 前端
├── tsconfig.json                         # exclude 增加 "harmony", "crates", "src-tauri"
├── src/                                  # 【不动】前端 A：React 19 (Win / macOS / Android)
│
├── crates/                               # 【新增】跨平台共享 Rust 核心与鸿蒙适配壳
│   ├── linenmail-core/                   # 【统一后端核心】纯 Rust（0 Tauri 依赖、0 OHOS 依赖）
│   │   ├── Cargo.toml
│   │   └── src/
│   │       ├── lib.rs                    # 统一导出公共模块与 MailEngine
│   │       ├── models.rs                 # 全端统一数据模型与 serde camelCase DTO
│   │       ├── crypto.rs                 # AES-256-GCM 主密钥与 PBKDF2 .linenbackup 信封
│   │       ├── db.rs                     # SQLite (rusqlite bundled) 幂等迁移、过滤、缓存
│   │       ├── mail_protocol.rs          # IMAP / SMTP / MIME / GBK / 会话串（纯 rustls + ring）
│   │       ├── carddav.rs                # RFC 6352 CardDAV 同步
│   │       └── engine.rs                 # 平台无关 MailEngine（从 commands.rs 抽离的纯业务编排）
│   │
│   └── linenmail-ohos/                   # 【鸿蒙 N-API 壳】基于 napi-ohos + ohrs 编译为 .so
│       ├── Cargo.toml                    # 独立入口：path 依赖 ../linenmail-core
│       ├── build.rs                      # napi_build_ohos::setup()
│       └── src/lib.rs                    # 暴露异步 #[napi] Promise 接口与 JSON DTO 转发
│
├── src-tauri/                            # 【Tauri 壳】位置不动，Cargo.toml 增加 path 依赖 ../crates/linenmail-core
│   └── src/
│       ├── lib.rs / updater.rs           # 桌面托盘、Windows 悬浮通知、便携模式启动、自更新
│       └── commands.rs                   # 瘦身为 Tauri IPC 薄封装，委托调用 linenmail_core
│
└── harmony/                              # 【已迁入】前端 B：HarmonyOS NEXT 原生 ArkUI 工程
    ├── build-profile.json5               # 已脱敏（signingConfigs: []，本地 DevEco 自动签名勿提交）
    └── entry/
        ├── libs/arm64-v8a/               # 存放编译产物 liblinenmail_ohos.so（默认 gitignore）
        └── src/main/ets/                 # 暖纸张 ArkUI 界面 + LinenNativeBridge.ets + LinenStore.ets
```

---

### 2. 关键工程决策与边缘排雷（必守）

1. **采用“独立入口 + 相对 `path` 依赖”而非仓库根 Cargo Workspace（零 CI 破坏红线）**
   - **严禁**在仓库根目录创建覆盖 `src-tauri` 的根 Workspace `Cargo.toml`！
   - 根因：`build-windows.yml`、`build-macos.yml`、`build-android.yml` 均直接定位 `src-tauri/target/...` 与 `src-tauri/Cargo.lock`；若引入根 Workspace，Cargo 会将 `target/` 和 `Cargo.lock` 上移至仓库根目录导致全部发布流水线失效。
   - 正确做法：`src-tauri/Cargo.toml` 与 `crates/linenmail-ohos/Cargo.toml` 各自作为独立入口，分别声明 `linenmail-core = { path = "../crates/linenmail-core" }`（`crates/linenmail-ohos` 使用 `path = "../linenmail-core"`）。由此：
     - `src-tauri/target/` 路径 100% 保持原位，三大发布流水线零回归；
     - `crates/linenmail-ohos`（依赖 `napi-ohos`）与桌面/Android 工具链完全隔离，不会污染 `cargo check --manifest-path src-tauri/Cargo.toml`。
2. **TypeScript 与 CI 隔离红线**
   - `tsconfig.json` 的 `exclude` 必须包含 `"harmony"`、`"crates"`、`"src-tauri"`，防止 `npx tsc --noEmit` 误扫 `harmony/hvigorfile.ts` 触发 `@ohos/hvigor-ohos-plugin` 缺失报错。
   - **Tailwind CSS v4 扫描隔离（顺手加固）**：`src/index.css` 当前使用 `@import "tailwindcss";`，默认扫描仓库根目录未 gitignore 的文件（并入 `harmony/` 后会误扫 `.ets` 产生约 `0.16 kB` 无关 CSS）。阶段 2 施工时顺手在 `src/index.css` 中添加 `@source not "../harmony";`、`@source not "../crates";`、`@source not "../src-tauri";`，确保 Web CSS 打包零污染。
   - `.github/workflows/ci-check.yml` 的 `paths-ignore` 包含 `"harmony/**"`，避免纯鸿蒙 UI 改动触发无关 Web CI。
   - 根目录 `.gitignore` 严格忽略 `crates/*/target/`、`harmony/oh_modules/`、`harmony/.hvigor/`、`harmony/.idea/`、`harmony/local.properties`、`harmony/**/build/` 与 `harmony/entry/libs/**/*.so`。
3. **凭证零泄露与签名脱敏红线**
   - **源码安全**：`harmony/build-profile.json5` 严禁提交任何本机绝对路径（`C:\Users\...`）与调试证书密码（`storePassword` / `keyPassword` / `.p12` / `.cer` / `.p7b`）。开发者在 DevEco Studio 打开 `LinenMail/harmony` 后本地生成调试签名即可，禁止将本地签名变更提交至 Git。
   - **运行时安全**：邮箱密码、授权码、OAuth Token、AI API Key 解密与消费严格锁定在 `crates/linenmail-core` 内存内；无论是 React 前端还是鸿蒙 ArkTS 前端，均**严禁返回或接触明文凭据**（AI 润色/翻译/3 行提炼统一通过 `linenmail-core` 发起 HTTPS 请求）。
4. **数据库向后兼容与路径隔离红线**
   - `crates/linenmail-core` 的 `Database::open(data_dir: PathBuf, portable_mode: bool)` 统一承接既有 SQLite Schema、幂等迁移脚本与 `portable.flag` 逻辑，100% 兼容老版 `linenmail.db` 与 `.linenbackup` 加密备份。
   - 鸿蒙端启动时通过 `initEngine(context.filesDir)` 传入应用沙箱目录（`portable_mode = false`），后续可按需扩展 `KeyProvider` Trait 接入鸿蒙 HUKS 硬件密钥库，且保持 `.linenbackup` PBKDF2-HMAC-SHA256 + AES-256-GCM 信封格式与 Win/macOS/Android **100% 互通**。
5. **Rust 零 Panic 与 ArkTS 异步防卡顿红线**
   - `crates/linenmail-core` 与 `crates/linenmail-ohos` 生产路径严禁新增 `.unwrap()` / `.expect()`，一律使用 `?` / `map_err`。
   - `crates/linenmail-ohos` 中所有网络（IMAP/SMTP/CardDAV/AI）、磁盘 I/O 与加解密方法必须声明为 `#[napi] pub async fn`（基于 `tokio` 异步执行并返回 `Promise`），严禁阻塞鸿蒙 ArkTS 主线程。

---

### 3. 四阶段渐进落地计划

#### 阶段 1：鸿蒙前端脱敏并入与仓库隔离（已完成）
- [x] 将 `LinenMailHarmony` 干净源码复制迁入 `harmony/`（排除 `oh_modules/`、`.hvigor/`、`build/`、`.idea/`、`local.properties`、`.agents/`，保留原目录不动）。
- [x] 脱敏 `harmony/build-profile.json5`（清空 `signingConfigs`）及 `harmony/docs/sync/` 内的本机绝对路径，完成全量隐私复扫 0 泄露。
- [x] 更新根 `.gitignore`、`tsconfig.json`、`.github/workflows/ci-check.yml`，验证 `npx tsc --noEmit`、`npm run build`、`cargo check` 全部绿灯。

#### 阶段 2：抽离共享纯 Rust 核心 `crates/linenmail-core`（下一轮 AI Studio 施工目标）
1. **新建 `crates/linenmail-core/Cargo.toml` 与 `src/lib.rs`**：
   - 仅引入平台无关纯 Rust 依赖：`serde`、`serde_json`、`rusqlite`（`bundled`）、`imap`、`rustls`（`ring`, `std`, `tls12`）、`webpki-roots`、`mail-parser`（`full_encoding`）、`encoding_rs`、`lettre`（`smtp-transport`, `builder`, `rustls-tls`, `hostname`）、`reqwest`（`json`, `rustls-tls`, `stream`）、`tokio`、`chrono`、`uuid`、`aes-gcm`、`sha2`、`rand`、`base64`；**绝不引入 `tauri`、`tauri-plugin-*`、`directories` 等任何框架/桌面 crate**。
2. **无损迁移核心模块（保留全部既有单元测试）**：
   - 将 `src-tauri/src/{models,crypto,db,mail_protocol,carddav}.rs` 迁至 `crates/linenmail-core/src/`；
   - 将相关结构体、字段与函数调整为合适的 `pub` 可见性（保持 `serde` 字段名、默认值与 SQLite 迁移逻辑一字不差）；
   - 确保原 `db::tests`、`crypto::tests`、`mail_protocol::compose_mime_tests` 全部在 `cargo test --manifest-path crates/linenmail-core/Cargo.toml` 下通过。
3. **抽离平台无关业务编排 `crates/linenmail-core/src/engine.rs`**：
   - 定义 `pub struct MailEngine`（持有 `db: Arc<Mutex<Database>>`、`data_dir: PathBuf`、`portable_mode: bool` 等纯 Rust 状态，不依赖 `AppHandle` / `State` / `Emitter`）；
   - 首批至少将以下纯业务逻辑从 `src-tauri/src/commands.rs` 抽入 `MailEngine`（返回纯 `Result<T, String>`）：
     - 工作区初始化与快照读取（`get_workspace_snapshot`、账号/文件夹/邮件/标签/规则/联系人/草稿/设置/资料 CRUD）；
     - 邮件收发与同步核心（`test_account_connection`、`sync_account`、`sync_all_accounts`、`sync_imap_folder`、`load_older_emails`、`send_email`、`update_email_flags`、`batch_update_email_flags`、`delete_email`、`permanent_delete_email`）；
     - 附件缓存、全文搜索、过滤规则执行与 CardDAV 同步；
     - AI 大模型后端转发（润色、翻译、3 行提炼与缓存读写）；
     - `.linenbackup` 加密配置备份核心（`build_encrypted_backup_bundle`、`import_encrypted_backup_text`）。
   - 若同步过程中需要通知上层新邮件列表（供 Tauri 触发 Windows 弹窗或供鸿蒙触发 `NotificationKit`），通过纯数据返回值（如 `SyncOutcome { summary, incoming_notifications }`）返回给平台壳自行派发，绝不把 UI/弹窗耦合进 `linenmail-core`！
4. **瘦身 `src-tauri/`**：
   - `src-tauri/Cargo.toml` 添加 `linenmail-core = { path = "../crates/linenmail-core" }`；
   - `src-tauri/src/commands.rs`、`lib.rs`、`updater.rs` 通过 `use linenmail_core::{...};` 复用模型、数据库、协议与 `MailEngine`，仅保留 Tauri IPC 包装、托盘、Windows 悬浮通知弹窗、桌面 `tauri-plugin-dialog` 文件框、自更新引擎与桌面端既有单元测试（如 `commands::tests`、`updater::tests`）；
   - **全部 Tauri Command 名称、参数名、返回 JSON 结构保持 100% 向后兼容**，前端 `src/services/mailService.ts` 与 `src/types/mail.ts` 零破坏。
5. **版本同步脚本兼容**：
   - 更新 `scripts/sync-version.mjs`：若存在 `crates/linenmail-core/Cargo.toml`，在打 `v*` tag 时同步更新其 `[package] version`。

#### 阶段 3：构建鸿蒙原生 N-API 壳 `crates/linenmail-ohos`（最小垂直闭环）
1. **工程脚手架**：
   - 新建 `crates/linenmail-ohos/`（`crate-type = ["cdylib"]`），依赖 `linenmail-core = { path = "../linenmail-core" }`、`napi-ohos`、`napi-derive-ohos`、`tokio`、`serde_json`，构建脚本 `build.rs` 调用 `napi_build_ohos::setup()`。
   - 使用 `ohrs`（`cargo install ohrs`）+ DevEco Studio 自带 HarmonyOS SDK `native/llvm` 工具链编译 `aarch64-unknown-linux-ohos` 产出 `liblinenmail_ohos.so` 与 `index.d.ts`。
2. **首期最小垂直闭环接口（全异步 Promise + JSON DTO）**：
   - `initEngine(filesDir: string): Promise<void>`（初始化全局单例 `MailEngine`，安装 `rustls::crypto::ring::default_provider()`，打开 `filesDir/linenmail.db`）；
   - `getWorkspaceSnapshot(): Promise<string>`（返回完整 `WorkspaceSnapshot` JSON）；
   - `importEncryptedBackupText(content: string, passphrase: string, mode: string): Promise<string>`（直接导入主仓 `.linenbackup` 加密备份）；
   - `exportEncryptedBackupText(passphrase: string): Promise<string>`；
   - `syncAllAccounts(): Promise<string>` / `syncAccount(accountId: string): Promise<string>`；
   - `testAccountConnection(inputJson: string): Promise<string>`。
   - 后续按需补齐 `sendEmail`、`fetchEmailBody`、`saveAttachment`、`searchEmails`、`runAiAction`、`syncCardDav` 等完整 `MailEngine` 接口。

#### 阶段 4：鸿蒙 ArkUI 前端接入与原生体验超越（`harmony/`）
1. 在 `harmony/entry/src/main/ets/service/` 新增 `LinenNativeBridge.ets` 与 DTO → `@ObservedV2` Mapper：
   - 封装 `liblinenmail_ohos.so` 异步调用与统一错误处理；
   - 将 Rust 返回的统一 camelCase JSON 映射为 `EmailItem`、`AccountItem`、`ContactItem` 等 `@ObservedV2` / `@Trace` 实例，逐步替换 `LinenStore.ets` 中的 `LinenSeedData` 假数据。
2. 发挥鸿蒙原生系统能力：
   - `.linenbackup` 与邮件附件使用鸿蒙原生 `@kit.CoreFileKit` (`DocumentViewPicker`) 选择与保存，彻底绕开卓易通限制；
   - 富文本 HTML 邮件使用 `ArkWeb` 沙盒安全渲染并拦截远程追踪像素；
   - 新邮件提醒接入 `@kit.NotificationKit` 与 `@kit.LiveViewKit` 实况窗。

---

### 4. QA 排雷与验收清单（针对阶段 2 施工验收）
1. **独立核心单测全绿**：`cargo test --manifest-path crates/linenmail-core/Cargo.toml` 全部通过（覆盖加密信封、SQLite 跨端备份合并/覆盖、摘要缓存、LLM 不变量、MIME 构造与头注入防护）。
2. **Tauri 壳编译与单测全绿**：`cargo check --manifest-path src-tauri/Cargo.toml` 与 `cargo test --manifest-path src-tauri/Cargo.toml --lib` 零错误零新增 warning，既有全部 23 项（含迁移至 core 的测试总数）一个不少全部通过。
3. **前端零回归**：`npx tsc --noEmit`、`npm run build`、`node --check scripts/sync-version.mjs` 全部退出码 `0`。
4. **零 Tauri 污染验证**：`crates/linenmail-core/Cargo.toml` 与 `crates/linenmail-core/src/` 中 `tauri` 引用数为 `0`，零新增 `.unwrap()` / `.expect()`。
5. **CI 路径兼容验证**：`src-tauri/target/` 仍为 Tauri 默认构建输出目录，未破坏 `build-windows.yml` / `build-macos.yml` / `build-android.yml` 产物路径。

---

### 5. 给施工 AI 的可直接复制指令（阶段 2）
> 请严格参照本规格书第 1–4 节（重点落实「阶段 2：抽离共享纯 Rust 核心 `crates/linenmail-core`」）及仓库根目录 `GEMINI.md` 施工，完整 Prompt 见本次架构师对话输出《AI Studio 阶段 2 施工专用 Prompt》。

---

## 功能规格书：鸿蒙端品牌图标补齐与 Android 移动端极简双层 UI 视觉对齐 (HarmonyOS Icon & Mobile UI Parity Spec)

> **制定日期**：2026-12-22
> **架构基线**：`f4d27de`（阶段 4 已真机实测装机跑通）
> **真机反馈根因实证**：
> 1. **应用桌面图标 & 启动页缺失品牌图 + 界面图标真机着色隐患**：
>    - `harmony/AppScope/resources/base/media/{background.png, foreground.png}` 与 `harmony/entry/src/main/resources/base/media/{background.png, foreground.png, startIcon.png}` 仍残留 DevEco Studio 默认的**蓝色四方块模板占位图**，未替换为仓库已有的素笺赤陶火漆信封品牌图标（`src-tauri/icons/icon-square.png` & `src-tauri/icons/icon.png`）；
>    - `harmony/entry/src/main/resources/base/element/color.json`（及 `dark/element/color.json`）的 `start_window_background` 为生硬的 `#FFFFFF` / `#000000`，冷启动闪白/闪黑而非素笺暖纸张 `#FFF8F6`；
>    - `harmony/entry/src/main/ets/common/LinenIcon.ets:38` 向 `Image.colorFilter(...)` 直接传裸 `number[]`（未用 `new ColorFilter(matrix)` 包装），且 `ic_mail_filled.svg`、`ic_group_filled.svg`、`ic_sliders_filled.svg`、`ic_account_filled.svg`、`ic_star_filled.svg` 实际上与空心版完全一致（均为 `fill="none" stroke="#000000"`），在部分真机 SVG 渲染管线下易导致图标显示异常或底栏选中态无实心视觉区分。
> 2. **鸿蒙界面停留在旧版多行叠罗汉样式，未对齐最新 Android 移动端极简重构（参考 `docs/screenshots/mobile-inbox.png` 与历史规格 `f248147` / `7eef165`）**：
>    - `harmony/entry/src/main/ets/view/InboxView.ets:579-821` 顶部仍堆砌 5 块 / 4 大行标题栏（品牌白胶囊 `~58vp` + 账户整行条 `48vp` + 文件夹整行条 `54vp` + 重复的 `27vp` 大标题 `~36vp` + 筛选条 `34vp`，合计吃掉 `~260vp` 屏高），「收件箱」与「同步」按钮均重复出现两次，且缺少右下角悬浮写信 FAB；
>    - 邮件列表每行都使用独立厚白圆角块（`#FFFFFF`, `borderRadius(18)`），缺少 Android 最新版「暖纸张底流 + 仅首条/未读轻白卡片」的呼吸感，且四 Tab 顶栏高度、内边距、图标选中态与底栏分割线细节尚未与 `docs/screenshots/mobile-inbox.png` 统一。

---

### 1. 品牌图标、启动页与界面图标全量修复方案

#### 1.1 桌面应用图标与启动页（复用仓库既有高清素笺图标，零新增外部依赖）
1. **源素材定位**：
   - `src-tauri/icons/icon-square.png`（1024×1024 无圆角满铺赤陶火漆信封，最适配 HarmonyOS 桌面图标蒙版统一裁切，绝不出现双层圆角白边）；
   - `src-tauri/icons/icon.png`（1024×1024 带圆角，适合用作 `startIcon.png` 启动屏居中图标）。
2. **鸿蒙资源替换清单**：
   - 新增/更新图标资源文件（可通过轻量 Node/sharp 或直接复用 PNG 并保持体积适中）：
     - 将 `src-tauri/icons/icon-square.png`（推荐输出为 `512×512` 或 `1024×1024` 干净 PNG）分别同步为 `harmony/AppScope/resources/base/media/app_icon.png` 与 `harmony/entry/src/main/resources/base/media/app_icon.png`；
     - 同步替换 `harmony/AppScope/resources/base/media/{background.png, foreground.png}` 与 `harmony/entry/src/main/resources/base/media/{background.png, foreground.png}`（`background.png` 为纯赤陶渐变底 `#903F00 → #B45309`，`foreground.png` 为居中安全区火漆信封，或与 `app_icon.png` 一致），彻底清除全部默认蓝色四方块残留；
     - 更新 `harmony/entry/src/main/resources/base/media/startIcon.png` 为素笺圆角品牌图（推荐 `256×256` PNG，控制包体大小）；
   - **配置引用更新**：
     - `harmony/AppScope/app.json5`：`"icon": "$media:app_icon"`（确保桌面与任务切换器 100% 稳定显示素笺满铺图标）；
     - `harmony/entry/src/main/module.json5`：`EntryAbility` 的 `"icon": "$media:app_icon"`，`"startWindowIcon": "$media:startIcon"`；
     - `harmony/entry/src/main/resources/base/element/color.json` 与 `harmony/entry/src/main/resources/dark/element/color.json`：`start_window_background` 统一改为素笺暖纸张 `#FFF8F6`（冷启动与首页零闪烁衔接）。

#### 1.2 界面内图标真机渲染与实心选中态加固（`LinenIcon.ets` + `ic_*_filled.svg`）
1. **修复 `LinenIcon.ets` 真机着色兼容性**：
   - 将 `.colorFilter(this.tintMatrix())` 升级为标准 ArkUI `new ColorFilter(this.tintMatrix())`（对照 HarmonyOS SDK `component/image.d.ts:1157` 签名 `colorFilter(value: ColorFilter | DrawingColorFilter)`，严禁裸传原始 `number[]`）；
   - 同时确认 `tintMatrix()` 在 HarmonyOS NEXT 真机渲染矩阵中正确将源像素重着色为目标 `RGB`（保留原 Alpha），并开启 `.syncLoad(true)` 消除列表滚动时图标闪烁。
   - **更稳妥的真机双保险建议**：对于单色纯填充型 SVG（`fill="#000000"`）使用 `.fillColor(this.iconColor)`，或将描边型 SVG 统一保留 `stroke="#000000"` + `new ColorFilter(...)`，并在 `LinenIcon.ets` 保证 100% 匹配 API 26 `hvigorw assembleHap` 零错误零警告。
2. **修复实心选中态图标资源**：
   - 修正 `ic_mail_filled.svg`、`ic_star_filled.svg`、`ic_inbox.svg`、`ic_group_filled.svg`、`ic_sliders_filled.svg`、`ic_account_filled.svg` 为真正的实心/高对比选中态矢量图形（参考 `docs/screenshots/mobile-inbox.png` 底栏实心赤陶信封与收件箱顶栏实心赤陶收件箱图标），使底部导航选中态和星标状态一目了然。

---

### 2. 收件箱顶栏与列表彻底对齐 Android 最新版（参考 `docs/screenshots/mobile-inbox.png`）

#### 2.1 收件箱 2 层紧致顶栏（由 ~260vp 压缩至 ~86vp，释放 >170vp 首屏空间）
彻底移除 `InboxView.ets` 中的品牌厚白浮卡、独立整行账户条、独立整行文件夹条与重复的 `27vp` 大标题，严格对齐 `docs/screenshots/mobile-inbox.png`：
1. **第 1 层：44vp 极简原生通栏**（直接融于 `#FFF8F6` 暖纸张背景，无白卡底与阴影，左右内边距 `14vp`）：
   - **常态模式**：
     - **左侧（统一账户+文件夹底部抽屉触发器）**：
       - `[当前文件夹实心图标 20vp, #903F00]` + **当前文件夹名**（如 `收件箱`，`19vp Bold #231914`，`maxLines(1)`）+ 下拉箭头 `chevronDown (16vp, #564338)` + 紧凑状态计数（在 `inbox` 且 `folderUnread > 0` 时显示青碧色 `#006A61` 的 `{folderUnread} 未读`；其他文件夹显示柔和灰字 `{total}`）；
       - 若多账户且当前选中了某个单账户（`activeAccountId !== 'all'`），在标题旁以超紧凑胶囊展示账户短名，不另起新行；
       - 点击左侧整块直接拉起**合并后的「统一账户与文件夹底部抽屉」**。
     - **右侧（仅 2 个紧凑按钮，`36×36vp`）**：
       - `🔍 搜索`：点击后第 1 层原地切换为 `40vp` 单行圆角搜索框（自动占位，含清空 `×` 与「取消」），不额外增加高度；
       - `🔄 同步`：执行全量/当前账户同步（同步中主色高亮），彻底消除此前重复的两个刷新按钮。
2. **第 2 层：34vp 单行紧凑筛选条**（`Row`，左右两端对齐，单行绝不折行）：
   - **左侧横向可滑筛选胶囊**（`height(28)`、`padding({ left: 11, right: 11 })`、`borderRadius(14)`，`fontSize(12)`）：
     - 在 `inbox` 文件夹显示 `全部` / `未读` / `星标` / `附件`（选中态背景 `#F2DFD6` 粗体 `#231914`，未选态背景 `#FFF1EB` 常规 `#564338`）；
     - 在其他文件夹按需保留 `全部` / `未读` / `星标` 或简洁隐藏筛选仅保留右侧上下文操作；
   - **右侧轻量上下文操作（不另起一行）**：
     - 若当前在 `trash` 文件夹且回收站非空：显示紧凑红色「清空」胶囊（点击弹二次确认后清空）；
     - 否则若绑定了多个账户（`accounts.length > 1`）：显示完全复刻 `mobile-inbox.png` 右侧的轻量账户快切胶囊 **`{accounts.length}账户 ↕`**（单账户筛选态显示单账户简名 `↕`，底色 `#FFF1EB`、高 `28vp`、圆角 `14vp`，点击打开统一账户/文件夹底部抽屉）。

#### 2.2 统一账户与文件夹底部抽屉（合并原 `accountSheetContent` + `folderSheetContent`）
- 单一底部抽屉整合两大区块（支持垂直滚动，底部安全区 `padding({ bottom: 26 })`）：
  1. **顶部「邮箱账户」区块**：`全部邮箱`（含总未读数）+ 已绑定各邮箱账户（含头像、邮箱地址、单账户未读角标、当前选中勾选）+ 右上角「管理账户 →」快捷跳转；
  2. **下方「邮件文件夹」区块**：标题行右侧内嵌「新建文件夹 (`folderPlus`)」与「刷新文件夹 (`sync`)」两个紧凑小按钮（不再占用收件箱顶栏空间）；下方列出 `收件箱 / 已发送 / 归档 / 回收站 / 垃圾邮件` + `草稿箱（含草稿数）` + 全部自定义云端 IMAP 文件夹。

#### 2.3 右下角悬浮写信 FAB（完全复刻 `mobile-inbox.png`）
- 在 `InboxView` 根 `Stack({ alignContent: Alignment.BottomEnd })` 中新增圆形悬浮写信按钮：
  - 尺寸 `54×54vp`、`borderRadius(27)`、背景赤陶主色 `LinenColors.primary (#903F00)`、内嵌白色 `compose (22vp)` 图标、暖色投影 `shadow({ radius: 14, color: 'rgba(144,63,0,0.30)', offsetY: 5 })`、`margin({ right: 16, bottom: 16 })`；
  - **防遮挡铁律（对齐主仓 `4550395`）**：仅当 `!this.searchOpen && !this.sheetOpen` 时显示；进入搜索态或打开任意底部抽屉时自动隐藏。

#### 2.4 邮件列表行温润纸张流样式（对齐 `docs/screenshots/mobile-inbox.png`）
- 改造 `EmailListRow`（`InboxView.ets:33-102`）：
  - **去掉“每行厚白砖块”**：常规/已读邮件采用透明底直接融于 `#FFF8F6` 暖纸张背景，仅未读首条或按下/选中态（或未读邮件以柔和极轻白卡 `#FFFFFF` `borderRadius(16)` + 列表项间轻盈分隔）呈现层次，视觉干净通透；
  - **紧凑行内排版**：
    - 左侧 `42×42vp` 薄荷/柔和色圆头像；
    - 第 1 行：未读青碧色 `7vp` 圆点（`#006A61`，仅未读显示）+ 发件人（`15vp`, 未读 `Bold` / 已读 `Medium`）+ 右侧时间（`12vp #564338`）+ 紧凑 `···` 更多按钮（`24×24vp`）；
    - 第 2 行：邮件主题（`14.5vp`, 未读 `Bold` / 已读 `Normal`, `#231914`, 单行省略）；
    - 第 3 行：发件域名（`12vp #903F00`）+ ` · ` + 摘要预览（`12.5vp #564338`, 单行省略）+ 若含附件靠右显示回形针图标（`15vp #564338`）；
  - 列表尾部提示统一为居中小字 `已加载全部历史邮件`（底部留 `84vp` 空白防止最后一条邮件被悬浮 FAB 遮挡！）。

---

### 3. 全 Tab 顶栏统一与底部导航栏对齐（参考 `7eef165` & `mobile-inbox.png`）

1. **四大主 Tab 44vp 极简通栏基线对齐**：
   - **邮件 (`InboxView`)**、**联系人 (`ContactsView`)**、**设置 (`SystemSettingsView`)**、**账户 (`AccountView`)** 四个 Tab 顶栏全部统一为：
     - 高度 `44vp`、左右内边距 `14vp`、透明融于 `#FFF8F6` 背景、左侧 `20vp` 主色 `#903F00` 图标 + `19vp Bold #231914` 标题；
     - 联系人页紧接下方的 `全部联系人 / 星标常用 / 企业·团队` 筛选条高度与收件箱第 2 层完全统一（`height(28)`、`borderRadius(14)`、`fontSize(12)`）；
     - 四个 Tab 之间切换时，顶栏高度、标题基线、背景色完全对齐零跳动。
2. **底部导航栏精修 (`Index.ets`)**：
   - 底部 `Tabs` 导航栏背景使用柔和暖白 `#FFFBF9` / `#FFFFFF`，上方增加 `0.5vp` 细边框线（`#DDC1B3`, opacity `0.55`），barHeight `56vp`；
   - 图标采用修复后的真·实心选中态图标（`mailFilled` / `groupFilled` / `slidersFilled` / `accountFilled`），选中色 `#903F00`、未选色 `#564338`，文字 `11vp`，未读角标 `#006A61` 圆丸贴合邮件图标右上角，与 `docs/screenshots/mobile-inbox.png` 高度一致。

---

### 4. QA 排雷与验收清单
1. **桌面与启动图标真机实证**：卸载重装或覆盖安装到真机后，桌面显示**素笺赤陶火漆信封图标**（彻底告别蓝色四方块），冷启动屏为暖纸张 `#FFF8F6` + 素笺图标，零白屏/黑屏闪烁。
2. **界面图标 100% 清晰可见**：底部 4 个 Tab 选中态为实心赤陶色、未选态为线性暖棕灰；顶栏、筛选、附件、写信 FAB、邮件详情、设置页、账户页全部图标在真机清晰锐利、无透明/缺图/错色。
3. **收件箱 2 层顶栏与屏效**：收件箱顶栏从 4–5 行压缩为 2 层（总高 `≤ 86vp`），首屏流畅露出 6+ 封邮件；搜索态不增高且自动隐藏右下角 FAB；底部留足 `84vp` 安全滚动余量防止末行邮件被 FAB 遮挡；合并抽屉可顺畅切换账户、切换/新建/刷新文件夹与进入草稿箱。
4. **零跨层破坏与零编译告警**：严禁修改 `src/`、`src-tauri/`、`crates/`；严禁提交 `harmony/build-profile.json5` 本地调试签名；本机 DevEco Studio `hvigorw clean && hvigorw assembleHap` 必须 **0 ArkTS Error、0 ArkTS Warning**，主仓 `npx tsc --noEmit`、`npm run build`、`cargo check` 保持零回归。

---

### 5. 改动文件范围（仅 `harmony/` 资源与 ArkUI 视图层，零 Rust/SQLite 变更）
- `harmony/AppScope/app.json5`、`harmony/AppScope/resources/base/media/{app_icon.png,background.png,foreground.png}`
- `harmony/entry/src/main/module.json5`
- `harmony/entry/src/main/resources/base/media/{app_icon.png,background.png,foreground.png,startIcon.png}` 及实心选中态 SVG（`ic_mail_filled.svg`、`ic_star_filled.svg`、`ic_inbox.svg`、`ic_group_filled.svg`、`ic_sliders_filled.svg`、`ic_account_filled.svg`）
- `harmony/entry/src/main/resources/{base,dark}/element/color.json`
- `harmony/entry/src/main/ets/common/{LinenIcon.ets,LinenWidgets.ets}`
- `harmony/entry/src/main/ets/pages/Index.ets`
- `harmony/entry/src/main/ets/view/{InboxView.ets,ContactsView.ets,SystemSettingsView.ets,AccountView.ets}`

### 6. 给施工 AI 的可直接复制指令
> 请严格参照本规格书第 1–5 节及仓库根目录 `GEMINI.md` 施工，完整 Prompt 见本次架构师对话输出《AI Studio 施工专用 Prompt》。

---

## 功能规格书：邮件正文无感智能渲染、长邮件零翻页交互与鸿蒙设置页合规精简 (Reader UX & HarmonyOS Polish Spec)

> **制定日期**：2026-12-23
> **架构基线**：`bd124c3`（`harmony/` 已完成 AGC `bundleName: com.denee.linenmail` 对齐）
> **涉及平台**：鸿蒙原生端（`harmony/`，主力重构）+ 主仓桌面/Android 端（`src/`，同步正文无切换与长邮件附件置顶直达；零 Rust / SQLite 变更）

---

### 1. 真机痛点与源码根因定位

1. **「纯文本 / 富文本」手动切换属于多余的技术心智负担**
   - 现状：`harmony/entry/src/main/ets/view/EmailDetailView.ets:520-531` 与 `src/components/EmailBodyRenderer.tsx:373-384, 415-426` 均在正文上方暴露了「纯文本 / 富文本」或「切换纯文本视图」手动开关。
   - 产品结论（对齐 Apple Mail / Gmail / Outlook 行业标准）：**一般邮件正文绝不应让用户手动切换纯文本与富文本**——凡携带 HTML 正文（`bodyHtml` 非空）直接自动以安全沙盒富文本渲染，纯文本邮件或沙盒异常时自动无缝回退原生暖纸张纯文本排版，实现“打开即最佳阅读形态”。
2. **鸿蒙端“默认开启追踪像素防护，必须点一下「显示远程图」才看得到邮件正文”的 2 重根因**
   - **根因 1（`ArkWeb` 首次加载竞态白屏 Bug）**：`EmailDetailView.ets:539-571` 中 `Web({ src: 'about:blank' })` 在 `onControllerAttached()` 内立即调用 `loadData(...)`，与 `Web` 组件初始 `about:blank` 导航产生竞态；叠加 `onInterceptRequest` 在非 UI 线程直接写入 `@Local blockedRemoteCount += 1` 触发组件重绘，极易导致首次打开时 `WebLayoutMode.FIT_CONTENT` 高度塌陷或被 `about:blank` 覆盖成空白；直到用户点击「显示远程图」二次调用 `loadSandboxedHtml()`，正文才突然渲染出来。
   - **根因 2（一刀切阻断所有远程资源 + 常驻提示横幅）**：`allowRemoteImages` 默认 `false` 且拦截全部 `http://` / `https://` 资源（把正常插图、品牌图、外部样式一并拦掉），还在每封 HTML 邮件顶部挂着一条「已开启追踪像素防护 / 显示远程图」横幅，打断正常读信。
3. **长邮件操作翻页灾难：附件、AI 翻译/摘要、快捷回复全埋在 `Scroll()` 最底部**
   - 源码实证：`EmailDetailView.ets:622-755` 把正文（动辄 3–10 屏）放最前，紧接着才依次堆叠「附件（L648）」→「AI 翻译 / 生成摘要按钮（L666）」→「快捷回复输入框（L713）」，同时最底端（L766）又固定了一条独立的「回复 / 转发」栏，导致：
     - 想给长邮件点「生成摘要」或「AI 翻译」，必须先把长邮件翻到底（与摘要省时间的初衷背道而驰）；
     - 想下载附件也要翻完长正文；
     - 快捷回复既要翻很久才能找到，又和吸底的「回复」按钮重复割裂。
   - 主仓 `src/views/MainInboxView.tsx:3725-3776` 同样仅在正文最下方渲染附件区，长邮件下载附件也需要先滑到底部。
4. **鸿蒙设置页仍残留 GitHub 更新源与镜像配置（无用且有 AGC 审核风险）**
   - 源码实证：`harmony/entry/src/main/ets/view/SystemSettingsView.ets:981, 1277-1372` 仍展示「软件更新与关于」、空壳「自动静默检查更新」开关、「国内镜像加速地址（留空直连 GitHub 官方源；如 `https://ghfast.top`）」输入框与「保存镜像」按钮。
   - 鸿蒙原生版通过华为应用市场（AppGallery / AGC）统一分发与更新，残留 GitHub 镜像/第三方下载源不仅无实际意义，还容易触发华为应用市场“禁止旁路自更新”审核风险。

---

### 2. 详细产品与架构改造方案（零 Rust / SQLite 变更）

#### 模块一：双端正文无感单轨智能渲染（取消手动切换）
1. **鸿蒙端 (`harmony/entry/src/main/ets/view/EmailDetailView.ets`)**：
   - 删除「纯文本 / 富文本」切换按钮及相关 `richHtmlMode` 手动切态入口（保留内部异常降级标志 `webRenderFailed: boolean`，仅当 `ArkWeb` 抛异常时静默回退纯文本段落）。
   - 渲染规则：`this.hasHtmlBody && !this.webRenderFailed` → 自动以 `ArkWeb` 安全沙盒渲染；否则自动以原生暖纸张纯文本段落渲染。
2. **主仓桌面/Android 端 (`src/components/EmailBodyRenderer.tsx`)**：
   - 删除 `preferPlain` 状态以及「切换纯文本视图」（L373-384）和「恢复原邮件排版与图片」（L415-426）手动切换按钮；
   - 渲染规则保持为：`!isTranslated && hasRichHtml` → 自动渲染 `<SafeEmailHtml />`（保留超宽邮件自适应缩放条）；纯文本邮件或翻译态自动渲染结构化纯文本 + 签名块 + 引用折叠卡片。

#### 模块二：鸿蒙端正文默认直出图文 + 静默 1×1 追踪像素清洗 + `ArkWeb` 首帧白屏根治
1. **默认直出图文，彻底取消正文顶部的「已开启追踪像素防护 / 显示远程图」横幅**：
   - 移除 `EmailDetailView.ets:495-536` 的整条盾牌状态栏以及 `allowRemoteImages` / `blockedRemoteCount` / `onInterceptRequest` 拦截逻辑。
2. **HTML 预处理层静默精准过滤隐形追踪像素（零打扰隐私防护）**：
   - 在 `buildSandboxedEmailDocument(rawHtml)` 中新增 `stripTrackingPixels(html: string): string`：
     - 仅精准剔除同时满足**极小尺寸或不可见样式**的远程 `<img>` 信标，例如：
       - `width` 与 `height` 属性均明确为 `0` 或 `1`（如 `width="1" height="1"`、`width="0" height="0"`）；
       - 行内 `style` 明确含 `display\s*:\s*none`、`visibility\s*:\s*hidden`、`opacity\s*:\s*0(?:\D|$)`，或同时含 `width\s*:\s*[01]px` 且 `height\s*:\s*[01]px` 的 `<img>`。
     - **严禁误杀**正常内容图片、大尺寸 Banner、内嵌 `data:image/` 图片与外部排版样式。
   - **安全沙盒底线不降级**：继续严格保留 `stripScriptTags`（剔除 `<script>`、`<iframe>`、`<object>`、`<embed>`、`<meta http-equiv="refresh">`、所有 `on*=` 事件与 `javascript:` 协议）以及 `ArkWeb` 的 `.javaScriptAccess(false)`、`.domStorageAccess(false)`、`.fileAccess(false)`、`.geolocationAccess(false)`、`.mixedMode(MixedMode.None)`。
   - **宽表格/长代码块移动端防裁切**：在 `buildSandboxedEmailDocument` 注入 `pre,code{white-space:pre-wrap;word-break:break-word;}` 与 `table{max-width:100% !important;box-sizing:border-box;}`，并确保 `img{max-width:100% !important;height:auto !important;}`，防止超宽账单/营销邮件裁切右边内容。
3. **根治 `ArkWeb` 首次加载白屏与 `FIT_CONTENT` 高度塌陷**：
   - 新增状态机字段 `@Local loadedHtmlSignature: string = ''` 与 `@Local webInitialPageEnded: boolean = false`（切换 `detailEmailId` 时重置为空 / `false`）；
   - `Web({ src: 'about:blank', controller: this.webController })` 在 `onControllerAttached()` 标记 `this.webAttached = true` 并尝试 `ensureHtmlLoaded()`；在 `onPageEnd()` 当初始 `about:blank` 完成且尚未成功加载当前邮件正文签名时，再次幂等调用 `ensureHtmlLoaded()`（若 `loadedHtmlSignature === currentSignature` 则直接跳过，绝不死循环加载！）；
   - 当 `fetchEmailHtmlNative()` 异步返回完整 `bodyHtml` 后，同样通过 `ensureHtmlLoaded(html)` 渲染（严格校对 `detailEmailId` 与 `requestEpoch` 防快速切换竞态）；
   - **外链点击安全接管（关键边缘补漏）**：通过 `.onLoadIntercept((event) => ...)` 拦截用户在邮件正文内点击的 `http://` / `https://` 导航（放行 `about:blank` 与 `data:`），阻止小 Web 容器原地跳转把邮件冲掉，改用 `UIAbilityContext.startAbility({ action: 'ohos.want.action.viewData', entities: ['entity.system.browsable'], uri: url })` 拉起系统浏览器安全打开！

#### 模块三：长邮件零翻页交互重构（附件置顶 + AI 吸顶就地弹窗 + 吸底折叠快回条）
1. **鸿蒙端 `EmailDetailView.ets` 顶部吸顶栏（`44vp` 统一基线，永不滚走）**：
   - 左侧：`← 返回`（`36×36vp`）+ 精简标题（`layoutWeight(1)`）；
   - 右侧紧凑高频按钮组（不拥挤、任意滚动深度随时触达）：
     - **`📎` 附件图标 + 数量角标**（仅当 `item.allAttachments.length > 0` 时显示）：滑到第 10 屏也能一键弹出「附件底部抽屉」直接点击另存，并复用同一 `downloadingAttId` 锁防重复拉取；
     - **`✨` AI 助手图标**（支持加载中高亮态）：一键弹出轻量「AI 助手底部抽屉」，内置 **「3 行要点提炼」** 与 **「翻译整封邮件」** 两个清晰入口，结果**直接在抽屉内实时展示**（支持一键切换语言/重新生成/复制结果/收起），无论用户在第 1 屏还是第 10 屏点 `✨`，都能就地秒看摘要或译文、滑下关闭继续读原位，零滚动迷失！
     - **`⭐` 标星图标**；
     - **`🗑️` 删除图标**；
     - **`⋯` 更多图标**：弹出轻量「更多操作底部抽屉」，收敛「归档」「设为未读」「贴标签」等次高频操作，让顶栏干净克制。
2. **鸿蒙端 & 主仓端：附件置顶直达条（打开邮件第 1 屏即点即下载）**：
   - **鸿蒙端 (`EmailDetailView.ets`)**：
     - 将附件从正文最下方（L648-664）**彻底移除**，改为紧贴**发件人信息栏下方、分割线与正文正上方**的紧凑单行横向滚动胶囊条（`Scroll` 横向，总高 `~38vp`）：每枚芯片显示 `[图标] 文件名(截断) · 大小 · ↓`（拉取中显示 `拉取中`），单点即触发 `handleSaveAttachment(att)` 直接呼起系统保存器；超过 2 个附件时末尾附「全部 (N)」胶囊一键展开附件底部抽屉。
   - **主仓桌面/Android 端 (`src/views/MainInboxView.tsx`)**：
     - 在单封邮件阅读区正文正上方（`EmailBodyRenderer` 之上）同样渲染紧凑附件直达条（点击直接调用 `onDownloadAttachment`），移除原正文最底部（L3725-3776）的重复附件区，彻底消除 PC 与 Android 长邮件翻到底找附件的痛点。
3. **鸿蒙端：删除正文内嵌快捷回复，升级为吸底一体化折叠快回条（对齐 Android 最新版）**：
   - **彻底删除** `EmailDetailView.ets:713-753` 藏在 `Scroll()` 最底端的冗余「快捷回复」区块；
   - **彻底移除** `EmailDetailView.ets:666-711` 藏在 `Scroll()` 底部的「AI 翻译 / 生成摘要」按钮与结果块（已收归顶栏 `✨ AI` + 顶部已缓存轻量提示胶囊 + AI 底部抽屉）；
   - 将原本仅有「回复 / 转发」的底部吸底栏（`EmailDetailView.ets:766-797`）升级为与主仓 Android（`MainInboxView.tsx:3786-3898`）对齐的 **吸底常驻折叠快回底栏**（固定在 `Scroll()` 外部最底端，永不随正文滚走）：
     - **折叠态（默认，高 `~52vp`，不遮挡正文）**：
       - 左侧（`layoutWeight(1)`）：轻盈圆角输入触发胶囊（图标 `pencil` + `快速回复 ${item.sender}…`，若已有未发送草稿显示 `[草稿] ${this.replyText.trim()}`），点击原地展开快回面板；
       - 右侧：`回复` 主按钮（直达全屏 `ComposeView` 完整写信页）+ `转发` 图标按钮（`40×40vp`）。
     - **展开态（吸底原地展开，贴近软键盘）**：
       - 顶部紧凑行（高 `~28vp`）：`回复 ${item.sender}` + 右侧两枚紧凑图标按钮「展开完整写信页（携带当前已输入文字无缝进入 `ComposeView`）」与「收起（`chevronDown`）」；
       - 输入行：`TextArea({ text: this.replyText, placeholder: '写一句简短回复...' })`（高 `68–88vp`，支持多行输入）+ 右侧圆形赤陶发送按钮（发送中禁用防连点）；
       - 发送成功后自动清空 `replyText` 并收起至折叠态；切换 `detailEmailId` 时同步清空 `replyText` 并收起。
     - **无缝带草稿进完整写信页（`Index.ets` + `LinenStore.ets`）**：
       - 升级 `EmailDetailView` 的 `@Event onReply: (emailId: string, draftBody: string) => void`、`Index.ets::openReply(emailId: string, draftBody: string)` 与 `LinenStore.prepareReply(email: EmailItem, draftBody?: string)`：若传入非空 `draftBody`，自动置于原邮件引用块最上方，并在跳转后清空底部 `replyText`，杜绝重复发送。

#### 模块四：鸿蒙设置页移除 GitHub 更新源（AppGallery 合规精简）
- **改造 `harmony/entry/src/main/ets/view/SystemSettingsView.ets`**：
  1. 导航目录第 5 项（L981）与卡片标题（L1279）：`软件更新与关于` → **`关于素笺`**，图标由 `cloud` 改为 `info`。
  2. **彻底移除**：
     - 「自动静默检查更新」开关（L1310-1315）；
     - 「国内镜像加速地址（可选）」区块（含 `留空直连 GitHub 官方源；如 https://ghfast.top` 输入框与「保存镜像」按钮，L1317-1358）；
     - 伪「检查当前内核状态 / 当前已是最新版本」误导按钮与结果提示（L1295-1308, L1360-1371），同步清理未使用的 `@Local mirrorUrl` / `mirrorUrlEdited` / `checking` / `checkedOnce` 及 `displayedMirrorUrl`。
  3. **精炼后的「关于素笺」卡片**：
     - 标题 `关于素笺` + 版本徽标 `v${this.store.settings.appVersion}` + 标签 `HarmonyOS NEXT 原生版`；
     - 产品简介（共享纯 Rust 加密与 IMAP/SMTP 内核、支持 `.linenbackup` 跨端互通）；
     - 内核运行状态行（只读展示：`Rust 核心引擎 v${this.store.engineVersion} · 运行正常` 或预览模式）；
     - 合规渠道提示行：`版本更新将通过华为应用市场（AppGallery）统一推送与管理`（零 GitHub 字样与外链）。
  4. **跨端备份字段零丢失保障**：**严禁**从 `LinenModels.ets` / `LinenDtoMapper.ets` / `LinenNativeDtos.ets` / Rust `SystemSettingsState` 中删除 `autoCheckUpdates` 与 `updateMirrorUrl` 字段，继续原样透传持久化，确保桌面端 ↔ 鸿蒙端互相导入导出 `.linenbackup` 时桌面端更新配置 100% 完整保留。

---

### 3. QA 排雷与验收清单
1. **正文无感渲染与首帧直出**：在鸿蒙真机打开任意带图/带样式 HTML 邮件，**无需点击任何「显示远程图」或「纯文本/富文本」按钮**，首屏直接完整展示正文与正常图片；纯文本邮件自动以暖纸张段落排版；1×1 隐形追踪像素被静默清洗；点击正文链接安全拉起系统浏览器而非在 Web 容器内跳转覆盖邮件。
2. **长邮件零翻页体验**：
   - 打开带附件的长邮件，首屏正文上方即可一键点击另存附件；滑到正文最深处，点击顶栏 `📎` 同样可呼出附件抽屉下载；
   - 滑到任意位置点顶栏 `✨` 均可秒唤 AI 助手抽屉，就地查看 3 行要点提炼或整封译文；
   - 无论邮件多长，吸底折叠条始终触手可及：点左侧胶囊原地展开快回，点「展开完整写信页」无损带入草稿至 `ComposeView`，点右侧「回复 / 转发」直达完整写信页。
3. **鸿蒙设置页合规纯净**：`SystemSettingsView.ets` 彻底无 `GitHub`、`ghfast`、镜像加速、假自动更新检查文案；「关于素笺」页面清爽展示版本、内核状态与华为应用市场更新说明；`.linenbackup` 跨端导入导出不破坏原有设置字段。
4. **双端严格编译验收**：
   - 鸿蒙端：严禁出现任何 ArkTS 禁止语法（`any` / `unknown` / `Record` / `Object.keys` / `for..in`），DevEco Studio `hvigorw clean && hvigorw assembleHap` 必须 **0 Error、0 Warning**；
   - 主仓：`npm run lint`（`tsc --noEmit`）与 `npm run build` 退出码 `0`；零改动 `src-tauri/`、`crates/` 与 SQLite Schema。

---

### 4. 改动文件范围（纯前端视图层，零 Rust / SQLite 变更）
- **鸿蒙端**：
  - `harmony/entry/src/main/ets/view/EmailDetailView.ets`（核心重构）
  - `harmony/entry/src/main/ets/view/SystemSettingsView.ets`（移除 GitHub 更新源，精简为「关于素笺」）
  - `harmony/entry/src/main/ets/pages/Index.ets`（透传 `onReply(emailId, draftBody)`）
  - `harmony/entry/src/main/ets/store/LinenStore.ets`（`prepareReply` 支持可选 `draftBody` 无损拼接）
- **主仓 Web / 桌面 / Android 端**：
  - `src/components/EmailBodyRenderer.tsx`（移除手动「纯文本 / 富文本」切换按钮）
  - `src/views/MainInboxView.tsx`（将单封邮件附件区置顶至正文正上方直达）

### 5. 给施工 AI 的可直接复制指令
> 请严格参照本规格书第 1–4 节及仓库根目录 `GEMINI.md` 施工，完整 Prompt 见本次架构师对话输出《AI Studio 施工专用 Prompt》。

---

## 功能规格书：移动端邮件详情页头部视觉与布局精修 (Mobile Reader Header Polish Spec)

> **制定日期**：2026-12-24
> **架构基线**：`42a28cf`
> **涉及平台**：主仓移动端/Android/响应式 Web（`src/`，主力重塑）+ 鸿蒙原生端（`harmony/`，同步 10 行时间对齐微调；零 Rust / SQLite 变更）

---

### 1. 真机截图视觉痛点与源码根因定位

对照用户真机实拍截图与源码，移动端邮件详情页上半部分（红框区）存在 **4 大核心布局与排版缺陷**：

1. **右侧 `<time>` 独占一列硬挤中间文本，导致邮箱断字换行成残废（`<xxx.c` + `n>`）且头像右侧堆满 4–5 行**
   - 源码实证：`src/views/MainInboxView.tsx:3415-3434` 与 `src/components/ThreadConversationReader.tsx:457-473` 将 `<time>` 放在最外层 flex 右侧作为兄弟列，强行吃掉 ~95px 宽度，把 `<EmailHeaderMetadataLines>` 全部压缩进中间窄列；叠加 `src/components/EmailHeaderDetailsPanel.tsx:45` 使用 `break-all`，导致 `<wanqing.su@monocle-studio.cn>` 被腰斩成 `<wanqing.su@monocle-studio.c` 与孤零零的 `n>`，`发送至 zhou@linenmail.cn · 收件箱` 也被迫折行，右下方留出大片不协调空白。
2. **手机端（`< md`）将「主题 + 发件人区」永久钉死在 `shrink-0` 吸顶容器中，吞掉近 40% 屏幕阅读高度**
   - 源码实证：`src/views/MainInboxView.tsx:2919` 的 `Pinned Reader Header` 对移动端同样生效，导致顶部 `48px` 返回栏下方又挂一块 ~200px 的固定头，正文滚动条从红框下方才开始，长邮件可读视口被严重压缩。
3. **普通单对单邮件缺少「始终可用的展开/收起详情」机制，且展开后的详情卡被锁在头像右侧窄列里**
   - 源码实证：`EmailHeaderDetailsPanel.tsx:66-92` 仅在有抄送或多人收件时才出现展开按钮；而且展开后的 `<dl>` 渲染在头像右侧的 `flex-1` 内部，在手机端窄屏上依然被头像挤压。
4. **移动端主题字体割裂、与双层分割线视觉偏重；鸿蒙端长邮箱会截断时间**
   - 源码实证：`MainInboxView.tsx:3398` 主题采用 `font-headline`（大号衬线宋体），与手机端无衬线发件人/正文/底栏风格割裂，且顶栏 `border-b` + 固定头 `border-b` 视觉重叠加厚；鸿蒙端 `harmony/entry/src/main/ets/view/EmailDetailView.ets:667` 将 `<email> · fullTime` 拼在同一行，邮箱较长时会把时间截断省略。

---

### 2. 详细重构方案（纯前端视图层，零 Rust / SQLite 变更）

#### 模块一：重构 `src/components/EmailHeaderDetailsPanel.tsx`（黄金 2 行紧致头 + 全宽展开详情卡）
1. **组件接口增强（向后兼容）**：
   - 支持可选传入 `avatar?: React.ReactNode`（允许把头像与 2 行主区包在同一行内，使下方展开的 `<dl>` 详情卡片彻底脱离头像缩进、**100% 占满内容全宽**）以及 `inlineTime?: boolean`（默认 `true`，将 `fullTimeLabel` 直接内置渲染在第 1 行最右侧，不再由外层另起右列挤压第 2 行！）；
   - 同时保留可选 `trailingActions?: React.ReactNode` 以便 `ThreadConversationReader` 在第 1 行右侧并排放置「时间 + 单封 AI 提炼图标按钮」。
2. **默认态严格 2 行全宽布局（绝对零折断、零孤字）**：
   - 外层容器：`<div className="flex flex-col gap-2 min-w-0 flex-1">`
   - 主行容器：`<div className="flex items-center gap-3 min-w-0">`（`items-center` 让头像与 2 行文字垂直居中对齐，告别悬空感；左侧渲染 `avatar`）：
     - **第 1 行**（`<div className="flex items-center justify-between gap-2 min-w-0">`）：
       - 左侧（`flex items-center gap-1.5 min-w-0`）：
         - **发件人姓名**：`font-title font-semibold text-[15px] leading-snug text-light-on-surface truncate`；
         - `我发出` 微标签（仅 `showSelfBadge && header.isSentByMe` 时显示，`shrink-0`）；
         - **桌面端宽屏才展示发件人邮箱**：`hidden sm:inline font-body text-[12.5px] text-light-on-surface-variant truncate`（使用 `truncate` 绝不用 `break-all`！手机端 `< sm` 默认隐藏 `<email>`，点详情卡即可看全）。
       - 右侧（`flex items-center gap-1 shrink-0`）：
         - **时间**：`font-mono text-[12px] text-light-on-surface-variant/90 tabular-nums whitespace-nowrap`（仅与第 1 行同行，绝不挤压第 2 行！）；
         - `trailingActions`（如有）。
     - **第 2 行**（`<div className="flex items-center justify-between gap-2 min-w-0 mt-0.5">`）：
       - 左侧（`flex items-center gap-1.5 min-w-0 flex-1 font-body text-[12.5px] leading-snug text-light-on-surface-variant`）：
         - 单行紧凑摘要（`truncate` 单行截断，绝不折成多行！）：`至 ${compactToDisplay}`，若有 `header.folderLabel` 则拼接 ` · ${header.folderLabel}`（或放在紧跟其后的 `shrink-0` 浅色微字上，确保 `360px` 窄屏也能单行优雅截断不换行）；
         - 若 `hasCc`：紧随一枚精致单行胶囊（`px-1.5 py-0.5 rounded-full bg-light-surface-container-low text-[11px] shrink-0`）显示 `抄送 ${header.ccList.length}人`（或单人姓名截断）。
       - 右侧（`shrink-0`）：**始终展示**轻巧克制的展开/收起触发按钮（`<button type="button" onClick={onToggleExpanded} aria-expanded={expanded}>`）：
         - 文案/图标：`详情` + `expand_more`（展开后为 `收起` + `expand_less`），采用柔和浅暖色胶囊或轻文本按钮（`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[11.5px] text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface whitespace-nowrap shrink-0 cursor-pointer`），确保**任意单封邮件（无论有无抄送）在手机端都能一键查看完整发件人邮箱与全部收件头信息**。
3. **展开态全宽详情卡片（`{expanded && <dl ...>}`）**：
   - 渲染在主行下方，**占满 100% 卡片宽度（不受头像缩进挤压）**；
   - 视觉样式：`rounded-xl bg-light-surface-container-low/80 border border-light-outline-variant/20 px-3.5 py-2.5 text-[12.5px] flex flex-col gap-1.5 min-w-0`；
   - 整齐展示两列字段：`发件人`（姓名 + `<完整邮箱>`）、`收件人`（完整 `toDisplay`）、`抄送`（如有 `ccDisplay`）、`时间`、`文件夹 · TLS 已加密`。

#### 模块二：改造 `src/views/MainInboxView.tsx`（手机端释放头部入滚动流 + 现代利落标题排版）
1. **手机端（`< md`）不再吸顶「主题 + 发件人」，释放 40% 沉浸阅读空间**：
   - 将现有的 `Pinned Reader Header` 外层容器改为仅桌面端吸顶（`hidden md:block shrink-0 px-8 pt-6 pb-5 border-b border-light-surface-container-high`），桌面端（`>= md`）的工具栏、标题、发件人吸顶体验 **100% 保持原样零回归**（但发件人块同步复用重构后的 `<EmailHeaderMetadataLines avatar={...} />`，移除外层挤压时间的兄弟 `<time>`）；
   - 手机端顶部的 `Mobile Sticky Back & Quick Action Bar (< md)` 将底边框柔化为极轻分割线（`border-b border-light-outline-variant/20`），保持紧凑 `48px` 高；
   - 在下方滚动容器 `readerBodyRef` 的内容最顶部，新增仅移动端展示的随滚阅读头部区块（`<div className="md:hidden flex flex-col gap-3 pb-3.5 border-b border-light-outline-variant/25">`）：
     - **可选轻量标签行**（仅当存在 `转发邮件` 标识或 `activeMail.tag` 或会话串 `共 N 封往来` 时才渲染，避免空占高度）；
     - **利落现代移动端标题**：`font-title font-bold text-[19px] leading-[1.38] tracking-[-0.01em] text-light-on-surface break-words`（统一无衬线现代黑体，与正文/底栏/鸿蒙端风格高度一致）；
     - **如果是会话串模式**：紧随标题下方展示紧凑的「提炼整串 / 全部展开」胶囊按钮行；
     - **如果是单封邮件模式**：紧随标题下方渲染 `<EmailHeaderMetadataLines avatar={<Avatar src={activeMail.avatarImg} initials={activeMail.initials} alt={activeHeader.fromName} size="sm" />} ... />`（使用 `32px` 或 `38px` 精致圆形头像，紧致 2 行 + 全宽可展开详情卡！注意：`Avatar` 组件可新增 `size="compact"` = `w-9 h-9` `36px` 让手机端比例达到黄金平衡）。
2. **调整手机端正文容器上内边距**：`readerBodyRef` 在移动端改为 `px-4 pt-3.5 pb-5 md:px-8 md:py-7`，让顶部返回栏与主题之间呼吸感自然紧凑。

#### 模块三：同步更新 `src/components/ThreadConversationReader.tsx`
- 在展开态消息卡片头（L457-473）中，将 `<Avatar>` 传给 `EmailHeaderMetadataLines` 的 `avatar` prop，将原有右侧的 `<time>` 收进第 1 行、其余动作按钮（如单封 AI 提炼按钮）通过 `trailingActions` 传入（记得保留 `onClick={(e) => e.stopPropagation()}` 防误折叠卡片），彻底消除移动端会话串内发件人邮箱被挤压断行的问题。

#### 模块四：鸿蒙端 `harmony/entry/src/main/ets/view/EmailDetailView.ets` 10 行微调对齐
- 优化 `senderRow(item: EmailItem)`（L645-685）：
  - **第 1 行**：`item.sender`（`15fp Bold`，`maxLines(1)` + `Ellipsis` + `layoutWeight(1)`）+ 个人标签胶囊（如有）+ **最右侧 `item.fullTime`**（`11.5fp`，`onSurfaceVariant`，`maxLines(1)` 永不被长邮箱挤掉）；
  - **第 2 行**：`item.emailAddress`（`12fp`，`onSurfaceVariant`，`maxLines(1)` + `Ellipsis` + `layoutWeight(1)`）+ 最右侧 `chevronUp/chevronDown` 展开详情按钮；
  - 整行 `senderRow` 加上 `.onClick(() => { this.expandedHeaders = !this.expandedHeaders; })`，点击任意位置都能丝滑展开/收起 `headerDetails`。

---

### 3. QA 排雷与边缘场景验收清单
1. **360px 极窄手机屏零折断**：发件人名极长、邮箱地址超长（如 `wanqing.su@monocle-studio.cn`）、带多人收件/抄送时，默认态严格保持 **2 行**，绝不出现 `.c` / `n>` 断字换行或右下方大块空白。
2. **手机端滚动沉浸感**：向上滑动正文时，主题与发件人头部平滑随正文滚出视口，顶部仅留 `48px` 极简返回栏，底部保持折叠快回条；向下拉回顶部时主题与发件人立刻完整呈现。
3. **点击展开全宽详情卡**：点击「详情 ∨」后，展开卡片 100% 占满正文宽度（不缩在头像右侧），清晰列出完整发件人邮箱、收件人、抄送、时间与文件夹；在 `ThreadConversationReader` 中点击「详情 ∨」不误触发整封消息折叠（`e.stopPropagation()`）。
4. **桌面端零回归**：`>= md` 桌面宽屏保持原有工具栏与吸顶阅读头布局；全端编译验收 `npx tsc --noEmit`、`npm run build`、`hvigorw clean && hvigorw assembleHap` 必须 **0 Error、0 Warning**，零 ArkTS 禁用语法。

---

### 4. 改动文件范围（纯前端视图层，零 Rust / SQLite 变更）
- `src/components/Avatar.tsx`（可选增加 `compact` = `w-9 h-9` 精致移动端头像尺寸）
- `src/components/EmailHeaderDetailsPanel.tsx`（重构为 2 行全宽紧致头 + 全宽展开详情卡）
- `src/views/MainInboxView.tsx`（手机端 `< md` 释放头部入滚动流、精修主题排版与分割线）
- `src/components/ThreadConversationReader.tsx`（同步升级卡片头，消除移动端发件人挤压）
- `harmony/entry/src/main/ets/view/EmailDetailView.ets`（`senderRow` 时间移至第 1 行右侧永不截断，点击整行展开详情）

### 5. 给施工 AI 的可直接复制指令
> 请严格参照本规格书第 1–4 节及仓库根目录 `GEMINI.md` 施工，完整 Prompt 见本次架构师对话输出《AI Studio 施工专用 Prompt》。

---

## 功能规格书：历史邮件分页加载失效根治与鸿蒙端闭环补齐 (Load Older Emails Reliability Spec)

> **制定日期**：2026-12-24
> **架构基线**：`62f415d`
> **涉及平台**：共享 Rust 内核（`crates/linenmail-core`，零 SQLite 表结构变更）+ 主仓 Web/桌面/Android 前端（`src/`）+ 鸿蒙原生前端（`harmony/`）

---

### 1. 真机复现现象与 4 重源码根因定位

**用户实测现象**：初次同步默认加载 30 封邮件，手机端主动点击「加载更早邮件」时显示「正在静默加载更早邮件...」，片刻后直接切换为「已加载全部历史邮件」，但列表实际上**未新增任何历史邮件**。

经全栈源码链路追踪，定位到 **4 重叠加根因**：

1. **根因 1（Rust 核心 IMAP 协议兼容性 + `MIN(remote_uid)` 锚点脆弱）**
   - 源码实证：`crates/linenmail-core/src/mail_protocol.rs:843-876` 与 `crates/linenmail-core/src/db.rs:1193-1202`。
   - 初次同步使用 `session.uid_search("ALL")`（L356）拉取全部 UID 并取最新 30 封，但 `load_older_emails_blocking` 却改用 **`session.uid_search("UID 1:<min_u - 1>")`**（L858）。网易 163/126、QQ 邮箱、腾讯企业邮及部分 Coremail/Exchange IMAP 服务端对 `UID SEARCH UID 1:N` 范围查询经常直接返回空集 `[]`，导致第 874 行立刻 `return Ok((0, false))`，前端误判「已加载全部历史邮件」。
   - 此外，仅依赖 `MIN(remote_uid)` 作为下界极其脆弱：若库中存在任意一封较早 UID（如历史测试邮件、旧迁移记录或按非严格顺序入库的信件），`u < min_u` 会直接跳过中间数百封尚未拉取的历史邮件！
2. **根因 2（单次 `UID FETCH 50 封完整 MIME` 易在移动网络触发 30 秒超时或服务端截断）**
   - 源码实证：`crates/linenmail-core/src/mail_protocol.rs:895-907` 与 `L180`（`read_timeout = 30s`）。
   - 一次向 IMAP 发出 50 封 `BODY.PEEK[]`（含全部大附件）的巨型 `UID FETCH`，在移动网络或遇大附件时极易超时失败，导致整批 50 封全军覆没、0 封入库。
3. **根因 3（前端报错时永久锁死 `hasMore = false` + 缺少服务端 30 天限制提示 + 漏放开系统文件夹）**
   - 源码实证：`src/App.tsx:954-966` 与 `src/views/MainInboxView.tsx:2720`。
   - 当 `res.errors.length > 0`（单次超时或网络抖动）时，`engine.rs` 返回 `has_more: false`，而 `App.tsx:954` 无条件执行 `setHasMoreOlderByFolder({ [cacheKey]: res.hasMore })`，直接把「加载更早邮件」按钮永久锁死成灰字「已加载全部历史邮件」，用户无法重试；
   - `MainInboxView.tsx:2720` 仅对 `inbox` 与 `imap:` 显示按钮，遗漏了后端 `engine.rs:260-313` 已支持的远端系统文件夹（`sent` / `trash` / `junk` / `archive`）；
   - 当邮箱服务商（如 QQ 邮箱默认设置）在网页端开启了「仅收取最近 30 天邮件」时，服务端确实只暴露 30 封，需要温和提示用户检查邮箱网页端 IMAP 收取范围。
4. **根因 4（鸿蒙原生端 `harmony/` 尚未将已存在的 `loadOlderEmails` N-API 接入 UI）**
   - 源码实证：`crates/linenmail-ohos/src/lib.rs:281` 与 `harmony/entry/src/main/ets/service/LinenNativeBridge.ets:162` 已完备导出 `loadOlderEmails`，但 `harmony/entry/src/main/ets/view/InboxView.ets:917` 底部直接硬编码了静态 `Text('已加载全部历史邮件')`，用户无法在鸿蒙原生端触发历史邮件分页加载。

---

### 2. 详细修复方案（零 SQLite Schema 变更）

#### 模块一：Rust 共享内核历史 UID 差集算法 + 分片拉取加固（`crates/linenmail-core`）
1. **在 `crates/linenmail-core/src/db.rs` 新增只读辅助查询（零表结构迁移）**：
   - `pub fn list_remote_uids_for_folder(&self, account_id: &str, folder_key: &str) -> Result<std::collections::HashSet<u32>, String>`：
     ```sql
     SELECT remote_uid FROM emails
     WHERE account_id = ?1 AND folder = ?2 AND remote_uid IS NOT NULL AND remote_uid > 0
     ```
   - 同步查询该账户该文件夹所有已落盘 UID（含 `deleted = 1` 与 `archived = 1`，避免把用户本地删掉或归档的邮件反复重拉）。
2. **新增纯函数 `select_older_uids_batch`（方便 100% 单元测试覆盖）**：
   - 输入：`server_uids: &[u32]`、`existing_uids: &HashSet<u32>`、`oldest_local_uid: Option<u32>`、`limit: usize`；
   - 算法：
     1. 过滤掉所有已在 `existing_uids` 中的 UID，得到全量未同步候选集 `missing`，升序排序；
     2. 优先从 `missing` 中筛出严格小于 `oldest_local_uid` 的更早邮件（若 `oldest_local_uid` 为 `None` 或该子集为空，则退回使用全部 `missing` 中的最新未同步空洞邮件——彻底解决「偶发极旧 UID 卡死中间全部历史邮件」的问题！）；
     3. 计算 `has_more = selected_pool.len() > limit`，并取 `selected_pool` 末尾（即最接近当前阅读时间线、由近及远）最多 `limit` 个 UID，作为本批待拉取目标（按 UID 从大到小/分片拉取）。
3. **升级 `crates/linenmail-core/src/mail_protocol.rs::load_older_emails_blocking`**：
   - **IMAP 检索双保险（彻底解决 163/126/QQ 范围查询空集）**：
     - 直接优先使用与初次同步完全一致、全球兼容性最高的 **`session.uid_search("ALL")`**（仅返回紧凑 UID 整数列表，几千封仅数 KB，耗时 < 200ms），若 `ALL` 失败再回退 `UID 1:<min_u - 1>`；
     - 取消旧代码第 849 行 `if oldest_uid == Some(1) { return Ok((0, false)); }` 的盲目早退（改由 `select_older_uids_batch` 基于 `existing_uids` 差集判断，只有当服务端确实没有任何未拉取 UID 时才返回 `Ok((0, false))`！）。
   - **分片安全拉取与增量落盘（防 30 秒超时全批作废）**：
     - 放宽历史拉取的 TCP 读超时至 45–60 秒（或对单批待拉取 UID 按 **每片 10 封** 分块逆序拉取 `chunks(10)`，由近及远逐片调用 `fetch_and_store_uids` 立刻写入 SQLite）；
     - 若前几片已成功入库部分邮件、后续某片出现网络/超时错误：
       - **严禁丢弃已拉取结果**！已在 `total_fetched > 0` 时返回 `Ok((total_fetched, true))`（保证前端刷新展示已拉到的邮件且保留「继续加载」按钮）；
       - 仅当首片即失败且 `total_fetched == 0` 时才返回 `Err(...)`，由外层 `engine.rs` 写入 `errors` 且前端绝不锁死 `has_more`。
   - **零 `.unwrap()` 红线**：全路径使用 `?` 或 `map_err`。
4. **补充 `crates/linenmail-core/src/mail_protocol.rs` 单元测试**：
   - 覆盖场景：① 正常分页（120 封已有最新 30 封 → 拉 50 封后 `has_more = true`，再拉 40 封后 `has_more = false`）；② 存在 UID=1 极旧邮件钉子户时，差集算法依然能捞出中间未同步的历史邮件而不误判「已加载全部」；③ 全部已同步时返回空且 `has_more = false`。

#### 模块二：主仓前端防误锁死与系统文件夹放开（`src/App.tsx` + `src/views/MainInboxView.tsx`）
1. **`src/App.tsx::handleLoadOlderEmails`（L944-974）**：
   - 当 `res.errors.length > 0` 时：**保留 `hasMore = true`（不把按钮锁死为「已加载全部历史邮件」）**，若 `res.fetchedCount > 0` 仍调用 `refreshFromSqlite()` 展示已成功落盘的邮件并提示 `已加载 ${res.fetchedCount} 封，部分账户提醒：${res.errors[0]}`；
   - 当 `res.errors.length === 0` 且 `res.fetchedCount === 0 && !res.hasMore` 时，才设置 `hasMore = false`；若当前文件夹本地邮件数 `<= 35`（典型邮箱服务端 30 天限制窗口），提示更友好的 `服务端已无更多可见历史邮件（若仍有更早邮件，请检查邮箱网页端 IMAP 收取范围设置）`，避免用户误以为软件卡死。
2. **`src/views/MainInboxView.tsx`（L2720）**：
   - 扩展加载更多按钮的显示条件，除 `inbox` 和 `imap:` 外，当处于 `sent` / `trash` / `junk` / `archive` 且存在对应 `imapFolders` 映射时同样展示「加载更早邮件」按钮；
   - 移动端/桌面端统一改为清晰文案「加载更早邮件（每次 30 封）」（传入 `batchSize = 30`，大幅缩短移动网络单次等待时间、提升体感速度，与初次同步 30 封保持一致节奏）。

#### 模块三：鸿蒙原生端补齐真实「加载更早邮件」闭环（`harmony/`）
1. **`harmony/entry/src/main/ets/store/LinenStore.ets`**：
   - 新增 `@Trace loadingOlder: boolean = false;` 与无更多历史记录缓存（按 `accountId:folderKey` 维度存储，使用 ArkTS 合法的 `Map<string, boolean>`，严禁 `Record` / `any`）；
   - 新增 `hasMoreOlderFor(folderKey: string, accountId: string): boolean`（默认返回 `true`，仅当成功拉取返回 `hasMore === false && errors.length === 0` 时记为 `false`；账户切换或新增同步重置对应态）；
   - 新增 `async loadOlderEmailsNative(folderKey: string, accountId: string): Promise<string>`：
     - 调用已就绪的 `LinenNativeBridge.loadOlderEmails(30, folderKey === 'inbox' ? null : folderKey, accountId === 'all' ? null : accountId)`；
     - 无论是否部分报错，只要 `res.fetchedCount > 0` 立即调用 `await this.refreshWorkspaceFromNative()` 刷新邮件列表；
     - 仅当 `res.errors.length === 0 && !res.hasMore` 时将当前 `accountId:folderKey` 标记为无更多历史；
     - 返回清晰可读的 Toast 提示文案（成功条数 / 报错提醒 / 服务端已无更多历史提示）。
2. **`harmony/entry/src/main/ets/view/InboxView.ets`（L915-923）**：
   - 将写死的静态 `Text('已加载全部历史邮件')` 替换为真实动态页脚（仅在非搜索态、非标签筛选、且处于 `inbox` 或远端 IMAP/系统同步文件夹时显示加载按钮）：
     - 若 `hasMoreOlder` 为 `true`：渲染精致的柔和圆角按钮（`正在静默加载更早邮件...` / `加载更早邮件（每次 30 封）`），点击调用 `store.loadOlderEmailsNative(...)` 并弹出结果 Toast；
     - 若 `hasMoreOlder` 为 `false`：显示灰字 `已加载全部历史邮件`（底部保留 `bottom: 84` 避开悬浮写信 FAB）。

---

### 3. QA 排雷与验收清单
1. **Rust 单测全绿**：`cargo test --manifest-path crates/linenmail-core/Cargo.toml` 新增 `select_older_uids_batch` 3 组边界单测全部通过，零 `.unwrap()` 新增，零 SQLite Schema 破坏。
2. **协议兼容与分片兜底**：核查 `load_older_emails_blocking` 已改用 `UID SEARCH ALL` + 全量 `existing_uids` 差集 + `chunks(10)` 分片拉取入库，任意中途错误不丢已落盘邮件。
3. **双端编译全绿**：主仓 `npx tsc --noEmit` + `npm run build` 退出码 `0`；`cargo check --manifest-path src-tauri/Cargo.toml` 退出码 `0`；鸿蒙 `hvigorw clean && hvigorw assembleHap` **0 Error、0 Warning**，零 ArkTS 禁用语法。
4. **真机更新提醒**：因本次包含 `crates/linenmail-core` Rust 核心修复，验收通过后需在本地重新执行一次 `ohrs build -a arm64 --release` 更新 `harmony/entry/libs/arm64-v8a/liblinenmail_ohos.so` 并重打 `.app` / APK。

---

### 4. 改动文件范围
- `crates/linenmail-core/src/db.rs`（新增只读查询 `list_remote_uids_for_folder`）
- `crates/linenmail-core/src/mail_protocol.rs`（`load_older_emails_blocking` 升级为 `UID SEARCH ALL` + 差集分页 + 10 封分片落盘 + 3 项单元测试）
- `src/App.tsx`（报错不误锁死 `hasMore`、批量改为 30、友好提示服务端 30 天窗口限制）
- `src/views/MainInboxView.tsx`（文案对齐 30 封、放开有远端映射的系统文件夹加载更多按钮）
- `harmony/entry/src/main/ets/store/LinenStore.ets`（接入 `LinenNativeBridge.loadOlderEmails` 状态机）
- `harmony/entry/src/main/ets/view/InboxView.ets`（列表底部接入真实可点击的「加载更早邮件」页脚按钮）

### 5. 给施工 AI 的可直接复制指令
> 请严格参照本规格书第 1–4 节及仓库根目录 `GEMINI.md` 施工，完整 Prompt 见本次架构师对话输出《AI Studio 施工专用 Prompt》。

---

## 功能规格书：双端写信页移动端视觉重塑与鸿蒙联系人联想补齐 (Compose UX & HarmonyOS Autocomplete Spec)

> **制定日期**：2026-12-24
> **架构基线**：`35dc32e`
> **涉及平台**：主仓移动端/Android/响应式 Web（`src/`）+ 鸿蒙原生端（`harmony/`）；零 Rust / SQLite 变更

---

### 1. 真机截图痛点与双端源码根因定位

1. **主仓移动端/Android 写信页联系人联想框窄成「香肠」，且残留桌面按键提示 `↑↓ 选择 · Enter 确认`**
   - 源码实证：`src/components/RecipientAutocompleteInput.tsx:162, 223-232`。
   - 外层 `className="relative flex-1 min-w-0"` 把绝对定位的下拉框 `w-full` 锁死在收件人中间那条 ~150px 窄列里（左有 `收件人` 44px 标签、右有 `抄送 / 密送` 76px 按钮），导致下拉框内姓名与邮箱全部严重截断（如 `digest@zhib...`、`云栖账单...`）；
   - 头部文案硬编码 `<span>↑↓ 选择 · Enter 确认</span>`，在手机端既被挤折成 2 行错位，又属于无效的物理键盘提示。
2. **主仓移动端写信页「框套框」浪费空间、工具栏双行臃肿、底部「落款签名」被 `overflow-hidden` 裁掉半截**
   - 源码实证：`src/views/ComposeView.tsx:1174, 1205, 1309, 1417-1610, 1689-1790`。
   - 手机端采用外层灰底内边距 + 顶部圆角大白框 + 主体圆角白卡（双层嵌套框）；正文上方工具栏强行拆成两行大粉块占掉 ~96px；最致命的是 `<section className="... flex-1 min-h-0 overflow-hidden">` 叠加所有区域 `shrink-0` 与正文 `min-h-[140px]`，在手机屏高度不足时直接把底部的「落款签名（发信时将自动与正文分隔）」和「编辑 / 本次隐藏」按钮下半截硬生生切掉！
3. **鸿蒙原生端写信页完全缺失联系人联想功能，且顶栏发件人未对齐当前回复账户**
   - 源码实证：`harmony/entry/src/main/ets/view/ComposeView.ets:109, 280-335`。
   - 鸿蒙端 `LinenDtoMapper.ets:393` 已完整聚合 `directoryContacts`（CardDAV/导入/往来采集）与往来邮件联系人至 `LinenStore.contacts`，但 `ComposeView.ets` 的收件人与抄送输入框完全未接入任何联想检索与下拉点选交互，用户只能逐字手敲完整邮箱。

---

### 2. 详细改造方案（纯前端视图层，零 Rust / SQLite 变更）

#### 模块一：重构主仓 `src/components/RecipientAutocompleteInput.tsx`（手机端全宽联想 + 清除桌面按键文案）
1. **解除窄列宽度束缚，实现手机端全宽舒展弹出**：
   - 新增可选属性 `fullWidthDropdown?: boolean`（默认 `false` 保持其他调用方兼容；在 `ComposeView.tsx` 中设为 `true`）：
     - 启用后，移除 `RecipientAutocompleteInput` 自身在 `< sm` 下的 `relative` 定位（改为 `sm:relative`），并由 `ComposeView.tsx` 中包裹收件人/抄送行的整块 `Envelope Metadata` 容器（或对应整行容器 `relative`）作为定位基准，使下拉框在移动端以 **`absolute inset-x-0 top-full mt-1.5 w-full sm:max-w-[440px]`** 占满整张写信页宽度，完整清晰展示姓名、部门与完整邮箱，彻底告别香肠窄框！
2. **手机端彻底移除 `↑↓ 选择 · Enter 确认` 桌面按键提示**：
   - 将 `↑↓ 选择 · Enter 确认` 改为 `<span className="hidden sm:inline">↑↓ 选择 · Enter 确认</span>`（仅宽屏桌面端显示）；
   - 手机端左侧简洁显示 `联系人联想`（有输入时）或 `常用联系人`（空输入聚焦时），右侧改为轻巧的 `轻点选择` 或关闭按钮 `✕`（`sm:hidden`），单行清爽绝不折行。
3. **移动端芯片与触摸体验精修**：
   - 收件人芯片在手机端收紧为轻盈暖调胶囊：`px-2.5 py-0.5 text-[12.5px] bg-light-surface-container text-light-on-surface border border-light-outline-variant/30`（去掉过艳过厚的青绿大药丸感），移动端 `max-w-[160px] sm:max-w-[260px]`；
   - 防触摸滑动误收起：手机端点击/滑动联想列表时保证通过 `onMouseDown={(e) => e.preventDefault()}` + `onClick={() => selectContact(contact)}` 稳定触发选择，避免 `onBlur` 120ms 竞态吞掉点击。

#### 模块二：重塑主仓手机端写信页 `src/views/ComposeView.tsx`（通栏轻盈布局 + 单行工具条 + 永不裁切签名）
1. **消除手机端「框套框」，释放整屏呼吸感**：
   - 最外层容器：手机端取消左右灰边与厚重卡片间隙（`px-0 pt-[env(safe-area-inset-top,0px)] pb-[env(safe-area-inset-bottom,0px)] sm:px-6 sm:py-4 gap-0 sm:gap-4`）；
   - 顶栏 `<header>`：手机端通栏紧凑 `h-12`（`rounded-none sm:rounded-xl shadow-none sm:shadow-[...] border-b border-light-outline-variant/25 sm:border-b-0 px-2.5 sm:px-6 py-1.5 sm:py-3`），左侧极简 `←` 返回 + 简洁状态文案（`text-[12.5px]`），右侧保留丢弃草稿图标；
   - 主体 `<section>`：手机端通栏（`rounded-none sm:rounded-xl shadow-none sm:shadow-[...] px-3.5 py-2.5 sm:px-7 sm:py-5`）。
2. **手机端核心防裁切重构（彻底根治「落款签名」被切半截）**：
   - 将写信纸面内部的 **「收件人/抄送/发件人 + 主题 + 工具条 + 正文 + 落款签名 + 附件条」** 在手机端改为统一的弹性可滚动主区（`<div className="flex-1 min-h-0 overflow-y-auto sm:overflow-hidden flex flex-col gap-2.5 sm:gap-4 linen-scroll">`），仅底部操作栏固定吸底（`shrink-0 border-t border-light-outline-variant/25 pt-2.5`）；
   - 桌面端（`sm:`）内部继续维持正文独立滚动（`sm:flex-1 sm:min-h-0 sm:overflow-hidden`），**桌面端布局与体验 100% 零回归**！
   - 手机端正文区给予舒适最小高度（`min-h-[150px]`）且自然撑高，底部「落款签名」和「附件」完整跟随在正文下方可顺滑滚动查看，**任何屏幕尺寸或弹起软键盘时都绝不会把签名文字和「编辑 / 隐藏」按钮裁掉半截！**
   - 落款签名标题行：括号内长说明改为仅桌面展示（`落款签名` + `<span className="hidden sm:inline">（发信时将自动与正文分隔）</span>`），移动端按钮简洁展示 `编辑` / `隐藏`（`whitespace-nowrap`）。
3. **手机端富文本工具条由臃肿 2 行精简为优雅单行（`40px`）**：
   - 手机端（`< sm`）改为单行横向可滑工具条（`flex items-center gap-1 overflow-x-auto linen-scroll-x bg-light-surface-container-low/80 rounded-xl px-2 py-1`），把手机最常用的 **`📎 附件`、`🖼️ 插图`、`✨ 美化`** 放最左侧触手可及，紧跟细竖线与 `B / I / 列表 / 引用 / 链接 / 清除` 图标按钮，告别两行大块头；桌面端（`sm:`）保持原完整工具栏不变。
4. **收件人行与发件人行紧致化**：
   - 收件人行右侧「抄送 / 密送」在手机端精简为 `抄送`（`sm:hidden` 显示 `抄送`，`hidden sm:inline` 显示 `抄送 / 密送`），把更多宝贵横向空间还给收件人输入框；
   - 发件人 `<select>` 高度收紧至 `32px` 轻盈呈现。

#### 模块三：鸿蒙原生端补齐即时联系人联想 + 发件人对齐（`harmony/`）
1. **新增轻量纯 ArkTS 联系人检索工具 `harmony/entry/src/main/ets/common/ContactSearch.ets`（严禁任何 ArkTS 禁用语法）**：
   - 提供 `searchContactsForCompose(contacts: ContactItem[], emails: EmailItem[], query: string, excludeEmails: string[], limit: number): ContactItem[]`：
     - 自动合并 `contacts`（含 CardDAV / 导入 / 往来采集通讯录）与 `emails` 中的全部往来发件人/收件人，按小写邮箱去重，过滤掉已在 `excludeEmails` 中的地址；
     - 支持 4 种维度打分匹配：
       1. 空查询（输入框刚获焦）：按「星标优先 → 通讯录顺序」返回 Top 6 常用联系人；
       2. 姓名中文/英文前缀与子串匹配；
       3. 邮箱用户名/完整邮箱地址前缀与子串匹配；
       4. 内置零依赖的常用中文姓氏与办公高频汉字拼音首字母映射表（如 `张/王/李/赵/刘/陈/杨/黄/周/吴/苏/林/知/云/飞/财/设/产/项...`），支持用户输入拼音首字母（如 `swq` / `lcx` / `z`）即时命中中文联系人！
2. **在 `harmony/entry/src/main/ets/store/LinenStore.ets` 暴露便捷方法**：
   - 新增 `searchRecipientSuggestions(query: string, excludeEmails: string[], limit: number = 6): ContactItem[]`，调用上述工具函数；
   - 顺手新增 `resolveComposeSenderEmail(accountId: string): string`，按 `accountId` 查找发件账户邮箱，回退默认账户邮箱。
3. **升级 `harmony/entry/src/main/ets/view/ComposeView.ets`**：
   - 新增 `@Local activeSuggestField: string = ''`（`'' | 'to' | 'cc'`）与 `@Local selectedAccountId: string = ''`（`aboutToAppear` 时初始化为 `prefill.accountId` 或默认账户 ID，并在 `executeSendNow` 调用 `sendEmailNative(..., this.selectedAccountId)` 保证多账户发信精准绑定！）；
   - **收件人输入框**：
     - `TextInput` 绑定 `onFocus`（设 `activeSuggestField = 'to'`）、`onChange`（保持 `activeSuggestField = 'to'`；若输入末尾出现 `,` / `;` 且前段含 `@` 自动提交为芯片）；
     - 宽度改为 `.layoutWeight(1)` / `.constraintSize({ minWidth: 110 })`，不再写死 `150`；
   - **抄送输入框**：
     - 同样绑定 `onFocus`（设 `activeSuggestField = 'cc'`）与 `onChange`，取 `ccText` 最后一个逗号 `,` / `;` 后的片段作为检索关键词，点击候选项后自动补全替换末段并追加 `, `；
   - **全宽原生联系人联想卡片**（渲染在 `recipientBlock()` 内部或紧贴其下方，100% 占满信纸宽度，**绝无桌面按键文案**）：
     - 当 `this.activeSuggestField.length > 0` 且候选列表非空时平滑呈现；
     - 顶行轻提示：`联系人联想` / `常用联系人` + 右侧 `收起` 按钮；
     - 内部 `Scroll`（`constraintSize({ maxHeight: 200 })`）列出候选人：每行 `LinenAvatar`（`32vp`）+ 粗体姓名 + 星标微标（如有）+ 单行完整邮箱地址，轻点即选中并加入收件人芯片（或补全抄送）！

---

### 3. QA 排雷与验收清单
1. **主仓移动端（360px–430px 实测视角）**：
   - 点击收件人输入框输入关键字（如 `d` 或 `swq`），联想下拉框 **100% 全宽展开**，姓名与完整邮箱清晰无腰斩，**彻底无 `↑↓ 选择 · Enter 确认` 桌面按键文案**；
   - 手机端无双层圆角大框嵌套，富文本工具条精简为优雅单行；
   - 底部「落款签名」及「编辑 / 隐藏」按钮完整清晰可见、**绝不被 `overflow-hidden` 切掉半截**；
   - 桌面端（`>= sm` / `>= md`）保持原有双栏工具栏、独立滚动正文与键盘快捷键提示零回归。
2. **鸿蒙原生端**：
   - 打开「写新邮件」，聚焦收件人或抄送输入框立刻出现常用联系人联想，输入姓名、拼音首字母或邮箱关键字即时过滤，点击即转芯片；
   - 多账户下回复非默认账户邮件，顶栏正确显示该账户邮箱且发信绑定对应 `selectedAccountId`。
3. **双端严格编译验收**：
   - 主仓 `npx tsc --noEmit` + `npm run build` 退出码 `0`；
   - 鸿蒙端 `hvigorw clean && hvigorw assembleHap (release)` **0 ArkTS Error、0 ArkTS Warning**，严禁出现 `any` / `unknown` / `Record` / `Object.keys` / `for..in`；零改动 `src-tauri/`、`crates/` 与 SQLite Schema。

---

### 4. 改动文件范围（纯前端视图层，零 Rust / SQLite 变更）
- `src/components/RecipientAutocompleteInput.tsx`（支持全宽下拉、移除手机端桌面按键文案、轻量化芯片与防触摸误收起）
- `src/views/ComposeView.tsx`（手机端通栏无框套框、单行紧凑工具条、弹性可滚防裁切落款签名）
- `harmony/entry/src/main/ets/common/ContactSearch.ets`（新增：零依赖纯 ArkTS 联系人检索与高频汉字拼音首字母匹配）
- `harmony/entry/src/main/ets/store/LinenStore.ets`（暴露 `searchRecipientSuggestions` 与 `resolveComposeSenderEmail`）
- `harmony/entry/src/main/ets/view/ComposeView.ets`（接入收件人/抄送全宽联系人联想面板与多账户发件人对齐）

### 5. 给施工 AI 的可直接复制指令
> 请严格参照本规格书第 1–4 节及仓库根目录 `GEMINI.md` 施工，完整 Prompt 见本次架构师对话输出《AI Studio 施工专用 Prompt》。

---

## 架构重构规格书：双端移动端视觉统一与全面屏悬浮导航重构总纲 (Mobile UI Unification — M1 / M2 / M3)

> **制定日期**：2026-12-24
> **唯一视觉设计宪章**：`docs/DESIGN_MOBILE.md`（对应已定稿的 Google Stitch 15 屏全套设计：`https://stitch.google.com/projects/9204964722934404094`）
> **涉及平台**：Android / 响应式移动端（`src/` 仅 `< md` 断点）+ HarmonyOS NEXT 原生端（`harmony/`）
> **绝对红线**：
> 1. **零后端与零数据库变更**：全程不修改 `crates/`、`src-tauri/` 或 SQLite Schema，仅升级双端前端 UI 与鸿蒙窗口安全区接入；
> 2. **桌面端 100% 零回归**：主仓 React 所有移动端重构严格限定在 `< md`（或 `isMobile`）分支，严禁破坏 Windows / macOS 桌面端三栏/双栏布局与快捷键体验；
> 3. **全站零文字药丸铁律**：所有含文字的按钮、分类筛选、收件人块、下拉选择器、状态徽标严禁使用 `rounded-full` / `999px` 大药丸，严格按 `docs/DESIGN_MOBILE.md` 落位 `22px / 18px / 16px / 12px / 10px / 8px / 6px` 现代圆角体系；
> 4. **分三批稳步施工**：为防大面积一次性修改引发回归，严格拆分为 **M1（全面屏安全区基座 + 悬浮底栏 + 核心 4 屏）→ M2（系统设置 L1/L2/L3 重构）→ M3（账户与加密同步中心 L1/L2 重构）**，每批独立编译并通过 `/guard b` 双端验收后再推进下一批。

---

### 批次 M1：全面屏安全区基座、悬浮磨砂底栏与核心四屏去药丸收口（对应定稿第 1 / 2 / 3 / 4 屏）

#### 一、主仓 React 移动端改造（`src/`，严守 `>= md` 桌面端零回归）
1. **`src/components/MobileBottomNav.tsx`（重构为现代悬浮磨砂导航岛 Floating Bottom Dock）**：
   - 废除贴底通栏白条 `fixed bottom-0 inset-x-0 border-t`；
   - 外层在底部叠加一层不可点击穿透的柔和暖纸渐变衬底（`pointer-events-none fixed bottom-0 inset-x-0 z-30 h-28 bg-gradient-to-t from-light-background via-light-background/85 to-transparent md:hidden`）；
   - 悬浮导航岛本体：`md:hidden fixed inset-x-4 z-40` 配合 `bottom-[calc(env(safe-area-inset-bottom,0px)+10px)]`，高度 `h-[60px]`，圆角 `rounded-[22px]`，材质 `bg-white/88 backdrop-blur-xl border border-light-outline-variant/45 shadow-[0_10px_28px_rgba(45,34,29,0.08)]`；
   - 内部 4 等分格（`邮件 / 联系人 / 设置 / 账户`）：选中项内部呈现轻薄浅暖柔底块 `bg-light-surface-container-low rounded-[14px] text-light-primary`，未选中态 `text-light-outline`；未读角标改为紧凑 `rounded-[6px]` 微圆角标签（不再使用大圆胶囊）；
   - 确保 4 个 L1 主页（收件箱、联系人、设置、账户）复用同一锁定坐标的悬浮底栏，切 Tab 零位移跳动。
2. **`src/views/MainInboxView.tsx`（第 1 屏收件箱 & 第 2 屏邮件详情移动端收口）**：
   - **收件箱移动端（`< md`）**：
     - 顶部 3 项邮件分类筛选（全部 / 未读 / 星标等）彻底去除 `rounded-full` 实心药丸，改为标准原生 **Segmented Control**（外槽 `rounded-[10px] bg-[#F5E5DD] p-1`，选中项 `rounded-lg bg-white text-light-primary font-semibold shadow-xs`，未选中项 `text-light-on-surface-variant`，按钮加 `linen-touch-compact` 避免被全局 44px 规则撑成巨高方块）；
     - 顶栏未读数与多账户状态标签改用 `rounded-md`（`6px`）微圆角轻徽标；
     - 悬浮写信按钮（FAB）改为 `50×50` 圆角方形（`w-[50px] h-[50px] rounded-[16px] bg-light-primary text-white shadow-[0_8px_20px_rgba(144,63,0,0.28)]`），定位在悬浮底栏右上方 `12px`（`right-4 bottom-[calc(env(safe-area-inset-bottom,0px)+82px)]`）；
     - 邮件列表滚动容器底部增加 `pb-[120px] md:pb-6`，保证最后一条邮件与「加载更早邮件」按钮完全滚出悬浮底栏上方无遮挡。
   - **邮件详情移动端（`< md`）**：
     - 底部快捷回复栏升级为**悬浮磨砂回复岛**：左右留白 `mx-4`，悬空于底部安全区上方 `bottom-[calc(env(safe-area-inset-bottom,0px)+10px)]`，`rounded-[18px]` 暖白磨砂 `bg-white/90 backdrop-blur-xl border border-light-outline-variant/45 shadow-[0_8px_24px_rgba(45,34,29,0.08)]`；
     - 内部为 `rounded-xl`（`12px`）柔底快捷输入框 + **无笨重大药丸的清爽 `回复` / `转发` 图标按钮**（`rounded-lg` 柔底或无框赤陶图标）；正文区 AI 摘要/翻译等带图标轻标签改为 `rounded-lg`（`8px`）；详情滚动内容底部留足 `pb-28` 避让悬浮回复岛。
3. **`src/views/ComposeView.tsx` & `src/components/RecipientAutocompleteInput.tsx`（第 3 屏写新邮件收口）**：
   - 手机端（`< sm` / `< md`）顶栏或操作区**去除任何 `rounded-full` 大药丸发送/保存按钮**：采用无框赤陶纸飞机图标或无框赤陶 `发送` 文字，底部保留全宽/紧凑 `rounded-xl`（`12px`）微圆角按钮（不采用 `rounded-full` 大胶囊），底部工具条避让 `pb-[calc(env(safe-area-inset-bottom,0px)+8px)]`；
   - `RecipientAutocompleteInput.tsx` 收件人地址块改用现代原生邮件风格 **`rounded-lg`（`8px`）** 柔底微圆角块，不再使用 `rounded-full`。
4. **`src/views/ContactsView.tsx`（第 4 屏联系人收口）**：
   - 手机端（`< md`）顶部联系人分类筛选彻底去除 `rounded-full` 实心深色药丸，改为 **`rounded-lg`（`8px`）微圆角轻选项卡条**（选中态 `bg-light-surface-container-low border border-light-primary/25 text-light-primary font-semibold`，未选中态透明/轻暖灰文本，加 `linen-touch-compact`）；
   - 列表滚动容器底部留足 `pb-[120px] md:pb-6` 避让悬浮底栏。

#### 二、鸿蒙原生端全面屏基座与核心四屏改造（`harmony/`）
1. **`harmony/entry/src/main/ets/entryability/EntryAbility.ets` + `harmony/entry/src/main/ets/store/LinenStore.ets`（全面屏沉浸安全区基座）**：
   - 在 `EntryAbility.onWindowStageCreate` 获取主窗口 `windowStage.getMainWindowSync()`（用 `try/catch` 安全包裹）：
     - 调用 `mainWindow.setWindowLayoutFullScreen(true)`；
     - 调用 `mainWindow.setWindowSystemBarProperties({ statusBarColor: '#00FFF8F6', statusBarContentColor: '#231914', navigationBarColor: '#00FFF8F6', navigationBarContentColor: '#231914' })`；
     - 读取 `getWindowAvoidArea(window.AvoidAreaType.TYPE_SYSTEM).topRect.height` 与 `getWindowAvoidArea(window.AvoidAreaType.TYPE_NAVIGATION_INDICATOR).bottomRect.height`，在加载页面后通过 `uiContext.px2vp(...)`（或 `display.getDefaultDisplaySync().densityPixels`）换算为 `vp` 写入 `LinenStore.shared().updateSafeArea(topVp, bottomVp)`，并注册 `mainWindow.on('avoidAreaChange', ...)` 监听动态变化（如折叠屏/旋转/手势条切换）；
   - 在 `LinenStore.ets` 中新增 `@Trace topSafeAreaVp: number = 38;` 与 `@Trace bottomSafeAreaVp: number = 22;`（默认兜底值防止首帧跳变）及 `updateSafeArea(topVp: number, bottomVp: number): void` 方法。
2. **`harmony/entry/src/main/ets/theme/LinenTheme.ets`（对齐 `DESIGN_MOBILE.md` 零药丸圆角 Token）**：
   - 升级 `LinenRadii`：
     - `dock: number = 22`、`dockActive: number = 14`、`floatingBar: number = 18`、`card: number = 16`、`sheet: number = 24`、`button: number = 12`、`segmentTrack: number = 10`、`segmentThumb: number = 8`、`chip: number = 8`（彻底废除 `999`！）、`badge: number = 6`、`fab: number = 16`。
3. **`harmony/entry/src/main/ets/pages/Index.ets`（废弃传统贴底 `Tabs` 实底栏，升级为自定义悬浮磨砂 `FloatingBottomDock`）**：
   - 改为 `Stack({ alignContent: Alignment.Bottom })`：
     - 底层使用无系统底栏的 `Tabs({ index: this.activeTab }).barHeight(0)`（保留左右手势或极速切换零销毁状态，建议 `.scrollable(false)` 避免与列表滑动手势冲突）承载 4 个一级页面；
     - 顶层悬浮自定义 `floatingBottomDock()`：左右边距 `16vp`，底边距 `this.store.bottomSafeAreaVp + 8`，高度 `60vp`，圆角 `LinenRadii.dock (22)`，背景 `#E6FFFFFF` + `.backgroundBlurStyle(BlurStyle.Thin)` + `0.5vp` `#73DDC1B3` 细描边 + 暖色阴影 `{ radius: 24, color: '#182D221D', offsetX: 0, offsetY: 8 }`；
     - 4 等分按钮（`邮件 / 联系人 / 设置 / 账户`）：选中项外包 `LinenColors.surfaceLow` 圆角 `14vp` 柔底块 + 赤陶图标与文字，未读数采用 `6vp` 微圆角小徽标；
     - 同步优化 `bootstrapErrorView()` 的重试按钮圆角由 `21` 改为 `LinenRadii.button (12)`。
4. **`InboxView.ets` / `EmailDetailView.ets` / `ComposeView.ets` / `ContactsView.ets`（全量接入双端安全区与零文字药丸）**：
   - 全部 4 页顶栏统一叠加 `padding({ top: this.store.topSafeAreaVp })`，绝不撞顶部摄像头挖孔/状态栏；
   - `InboxView.ets`：分类筛选改为原生 Segmented Control（`10vp` `#F5E5DD` 槽 + `8vp` 纯白微影滑块）；顶栏计数/账户徽标改 `6vp`；悬浮写信 FAB 改为 `50×50` `16vp` 圆角方形赤陶按钮，位于悬浮底栏右上方 `12vp`（`margin({ right: 16, bottom: this.store.bottomSafeAreaVp + 80 })`）；列表底部留足 `bottom: this.store.bottomSafeAreaVp + 104`；
   - `EmailDetailView.ets`：底部快捷回复栏改为悬浮磨砂快捷回复岛（左右 `16vp`、距底 `this.store.bottomSafeAreaVp + 8`、`18vp` 圆角、磨砂暖白 + 柔影，内含 `12vp` 输入框 + 无笨重大药丸的赤陶 `回复`/`转发` 图标钮），正文轻标签改 `8vp`；
   - `ComposeView.ets`：顶栏发送按钮改为无框赤陶图标/文字（彻底告别大药丸），收件人芯片改 `8vp` 微圆角柔底块，底部工具条留足 `bottom: this.store.bottomSafeAreaVp + 8`；
   - `ContactsView.ets`：分类筛选去药丸改为 `8vp` 微圆角轻选项卡，列表底部留足避让悬浮底栏高度。

#### 三、M1 批次 QA 验收清单
1. **桌面端零回归**：主仓 `>= md` 视图完全不受 M1 改动影响，`MobileBottomNav` 仅在 `md:hidden` 呈现；
2. **真机安全区实测**：鸿蒙端 `EntryAbility.ets` 正确开启全屏沉浸与 `avoidAreaChange` 监听，所有页面顶部避开挖孔、底部避开小白条；Android 端悬浮底栏避开 `env(safe-area-inset-bottom)`；
3. **零文字药丸验证**：收件箱分类、联系人分类、详情回复栏、写信发送与收件人块、顶栏徽标均已消除 `rounded-full` / `999` 药丸；
4. **双端全绿编译**：`npx tsc --noEmit` + `npm run build` 退出码 `0`；鸿蒙 `hvigorw clean && hvigorw assembleHap (release)` **0 ArkTS Error、0 ArkTS Warning**。

#### 四、M1 批次改动文件范围
- `src/components/MobileBottomNav.tsx`
- `src/views/MainInboxView.tsx`
- `src/views/ComposeView.tsx`
- `src/components/RecipientAutocompleteInput.tsx`
- `src/views/ContactsView.tsx`
- `harmony/entry/src/main/ets/entryability/EntryAbility.ets`
- `harmony/entry/src/main/ets/store/LinenStore.ets`
- `harmony/entry/src/main/ets/theme/LinenTheme.ets`
- `harmony/entry/src/main/ets/pages/Index.ets`
- `harmony/entry/src/main/ets/view/InboxView.ets`
- `harmony/entry/src/main/ets/view/EmailDetailView.ets`
- `harmony/entry/src/main/ets/view/ComposeView.ets`
- `harmony/entry/src/main/ets/view/ContactsView.ets`

---

### 批次 M2：双端移动端「系统设置」L1 → L2 → L3 分层重构（对应定稿第 5 / 7 / 8 / 9 / 11 / 12 / 13 屏）

> **前置条件**：M1 验收 `[PASS]` 后启动。

#### 一、核心架构改造目标（彻底告别移动端超长卷轴与顶部跳板药丸）
1. **L1 系统设置总览（第 5 屏）**：
   - 手机端废除超长平铺页与顶部横向锚点条，改造成原生的分组白卡总览（`16px` 圆角白卡 + `0.5px` 细暖分隔线 + 右侧摘要与箭头 `>`），严格分为 4 组：
     1. **邮件整理**：`过滤与拦截`（**严格合并自动过滤规则 + 黑名单为单一入口！** 右侧显示 `X 条规则 · Y 项拦截`）、`个人标签`（右侧 `X 个标签`）；
     2. **AI 助手**：`AI 大模型配置`（右侧显示当前启用模型名）；
     3. **阅读与同步**：行内直接操作轻开关与选择器（如会话串阅读模式、发信撤回、同步频率、系统通知）；
     4. **应用**：`关于素笺`（右侧显示当前版本号，Android 有新版时附 `6px` 轻量新版本微标）。
   - L1 总览显示悬浮磨砂底栏（`设置` 选中态），底部留足滚过悬浮底栏的安全间距。
2. **L2 二级功能页（推入全屏，隐藏底部导航栏，左 `←` 返回 + 标题 + 右侧可选 `32×32` 柔底 `+` 圆钮）**：
   - **第 7 屏 · 过滤与拦截**：顶部原生 `Segmented Control` 切换「自动过滤规则」与「黑名单管理」；规则卡片简洁展示条件摘要、动作标签与原生开关；顶部右侧 `32×32` `+` 钮打开 L3「新建过滤规则」；
   - **第 8 屏 · AI 大模型配置**：顶部右侧 `32×32` `+` 钮打开 L3「添加 AI 模型」；含默认翻译语言行（`8px` 轻选块）+ 模型卡片列表（`6px` `当前启用` 微标、`12px` / `8px` 轻按钮启用/编辑/删除）；
   - **第 9 屏 · 个人标签与抽屉**：顶部右侧 `32×32` `+` 钮弹出 `24px` 顶角底部抽屉「新建/编辑个人标签」——抽屉含标签名输入框、6 色不撞色圆形色盘、底端对齐第 10 屏标杆的 **`12px` 圆角「取消 / 保存标签」双矩形按钮**（完整避让底部安全区）；
   - **第 13 屏 · 关于素笺与版本更新**：
     - 居中展示应用图标、名称与版本号；
     - **Android 端**保留自动检查更新开关、内联发现新版本卡片（含 Markdown 更新日志 + `12px` 圆角「下载新版 APK / 安装更新」按钮）与镜像加速配置；
     - **鸿蒙端**严格遵守 AppGallery 合规红线：**严禁显示任何 GitHub 检查更新/下载按钮与镜像配置**，展示简洁的「应用市场更新说明」与本地缓存清理/隐私声明。
3. **L3 表单编辑页（左无框 `取消` + 居中标题 + 右无框赤陶 `保存`，全宽表单按钮统一 `12px` 圆角矩形）**：
   - **第 11 屏 · 新建/编辑过滤规则**：匹配逻辑采用原生 `Segmented Control`（`全部满足 / 任一满足`），条件字段与运算符采用 `8px` 微圆角下拉轻按钮，动作开关分组白卡排布；
   - **第 12 屏 · 添加/编辑 AI 模型**：清晰分组白卡（名称、协议格式 `Segmented`、Base URL、Model、API Key 密文输入、启用与翻译/润色能力开关）。

#### 二、双端落实边界
- **主仓 React（`src/views/SystemSettingsView.tsx` + 按需拆分子组件 + `src/App.tsx`）**：
  - 仅在 `< md` 移动端启用 `mobileSubPage: 'overview' | 'filters' | 'labels' | 'llm' | 'about'` 状态机（以及 L3 表单全屏覆层），并完整接入 `useMobileBackHandler` 支持 Android 物理/手势返回键逐级回退；
  - 进入 L2/L3 子页时通过回调通知 `App.tsx` 隐藏 `MobileBottomNav`（与阅读邮件详情一致）；
  - **桌面端（`>= md`）100% 保持既有左侧目录 + 右侧分组布局零回归！**
- **鸿蒙原生端（`harmony/entry/src/main/ets/view/SystemSettingsView.ets` 及子组件 + `Index.ets`）**：
  - 使用 `NavPathStack` 推入 L2 子页（或受控子视图联动隐藏 `Index.ets` 的悬浮底栏），确保返回手势、顶部 `topSafeAreaVp` 与底部 `bottomSafeAreaVp` 全链路闭环；
  - 严禁出现 ArkTS 禁用语法，保持 0 Error / 0 Warning。

#### 三、M2 批次改动文件范围
- `src/views/SystemSettingsView.tsx`（及按需抽离的移动端设置子视图组件）
- `src/App.tsx`（透传移动端二级设置页隐藏底栏状态）
- `harmony/entry/src/main/ets/view/SystemSettingsView.ets`（及按需拆分的 ArkTS 设置子视图文件）
- `harmony/entry/src/main/ets/pages/Index.ets`（支持设置二级页推入或隐藏底栏联动）

---

### 批次 M3：双端移动端「账户与跨端同步中心」L1 → L2 重构（对应定稿第 6 / 10 / 14 / 15 屏）

> **前置条件**：M2 验收 `[PASS]` 后启动。

#### 一、核心架构改造目标（对齐第 6 / 10 / 14 / 15 屏视觉标杆）
1. **L1 账户与跨端同步中心（第 6 屏）**：
   - 废除移动端超长平铺与顶部横向锚点条，重构为清晰卡片化 L1 账户中心（保留悬浮磨砂底栏 `账户` 选中态）：
     - 顶栏右侧 `32×32` 浅暖柔底 `+` 圆钮快捷添加邮箱账户；
     - 顶部个人档案头卡（圆形头像 + 昵称 + 主邮箱 + 轻编辑入口）；
     - **已关联邮箱账户** 分组白卡（状态绿点 + 邮箱名 + `6px` `默认` 微标 + 快捷管理/删改）；
     - **跨端加密同步** 分组白卡（醒目且克制的双入口行：`导出加密配置 (.linenbackup)` → 第 10 屏、`恢复加密配置` → 第 15 屏）；
     - **通讯录与发信偏好** 分组白卡（`通讯录同步与导入 (CardDAV / VCF)`、`发信落款签名`、`本地安全与数据说明`）。
2. **L2 · 导出加密配置（第 10 屏 — 全站按钮视觉标杆）**：
   - 顶栏左 `←` + 居中标题「导出加密配置」；
   - 顶部青碧柔底 AES-256-GCM 端到端加密说明卡（附 `6px` 轻量打包统计徽标：`X 邮箱 / X AI 模型 / X 规则 / X 标签`）；
   - 中间分组白卡：加密口令输入框（带显隐切换 + 实时口令强度条）与确认口令输入框；
   - 底部抬升于安全区上方、全宽 **`12px` 圆角双矩形按钮**：主按钮「导出 `.linenbackup` 文件」（赤陶实底）+ 次按钮「复制加密文本到剪贴板」（纯白细框）。
3. **L2 · 添加邮箱账户（第 14 屏）**：
   - 2×3 常见邮箱服务商快捷预设网格（`12px` 圆角轻白卡，选中态赤陶细描边 + 浅暖柔底）；
   - 邮箱地址与授权码分组白卡（明文不留存、提交清零）；
   - 可折叠「IMAP / SMTP 服务器高级配置」卡片；
   - 底部 `12px` 圆角主次双钮（`测试连接` + `保存并连接账户`）。
4. **L2 · 恢复加密配置（第 15 屏）**：
   - 顶部原生 `Segmented Control` 切换「从文件导入」与「粘贴加密文本」；
   - 文件导入区为 `16px` 圆角暖虚线选区卡片（选定后展示文件名、备份时间与版本校验态）；
   - 恢复模式分组白卡单选（`智能合并（推荐）` / `清空旧配置覆盖`）+ 解密口令输入；
   - 底部抬升于安全区上方的全宽 **`12px` 圆角主按钮**「解密并恢复配置」。

#### 二、双端落实边界
- **主仓 React（`src/views/AccountSettingsView.tsx` + `src/App.tsx`）**：仅 `< md` 移动端启用 L1 → L2 分层页面并接入 `useMobileBackHandler` 与底栏显隐联动，**桌面端（`>= md`）100% 零回归**；完整保留现有 CardDAV / VCF / `.linenbackup` 加密导出与恢复业务逻辑。
- **鸿蒙原生端（`harmony/entry/src/main/ets/view/AccountView.ets` 及子视图 + `OnboardingView.ets` / `Index.ets`）**：100% 对齐第 6 / 10 / 14 / 15 屏结构与 `12vp` 按钮标杆，完整接入 `topSafeAreaVp` / `bottomSafeAreaVp`，复用现有原生 Rust 桥接零改动。

#### 三、M3 批次改动文件范围
- `src/views/AccountSettingsView.tsx`（及按需抽离的移动端账户子视图组件）
- `src/App.tsx`（透传账户二级页隐藏底栏状态）
- `harmony/entry/src/main/ets/view/AccountView.ets`（及按需拆分的 ArkTS 账户/备份子视图）
- `harmony/entry/src/main/ets/view/OnboardingView.ets`（对齐第 14 屏添加邮箱账户 2×3 预设网格与 `12vp` 按钮）
- `harmony/entry/src/main/ets/pages/Index.ets`（如有新增路由或底栏显隐联动）

---

### 给施工 AI 的分批执行总提示
> 每次仅领取**一个批次**（先执行 **批次 M1**，验收通过后再执行 **M2**，最后执行 **M3**），严禁跨批次一次性修改全部文件。施工前必须先完整阅读 `GEMINI.md`、`docs/DESIGN_MOBILE.md` 与对应批次规格书。

---

## 架构重构规格书：PC 桌面端视觉同源统一重构总纲 (Desktop UI Unification — D1 / D2)

> **制定日期**：2026-12-25
> **唯一桌面端设计宪章**：`docs/DESIGN_DESKTOP.md`（对应已定稿的 Google Stitch 11 屏 PC 桌面端蓝图：`https://stitch.google.com/projects/17034992097848577919`）
> **涉及平台**：仅限主仓桌面端视图（`src/` 中 `>= md` 断点与桌面分支）
> **绝对红线**：
> 1. **移动端 `< md` 与鸿蒙端 `harmony/` 100% 零回归**：严禁修改 `MobileBottomNav.tsx`、`MobileSystemSettings.tsx`、`MobileAccountCenter.tsx` 及 `harmony/` 下任何文件；
> 2. **零后端与零窗口拖拽回归**：严禁修改 `crates/`、`src-tauri/` 或 SQLite Schema；严禁破坏 `DesktopTitleBar.tsx` 既有 Tauri 无边框拖拽、双击最大化与双屏还原逻辑；
> 3. **全站零文字药丸 + 严格单层侧栏**：所有桌面端文字按钮、顶栏导航、筛选条、收件人块、下拉选择器、状态徽标彻底告别 `rounded-full` 大胶囊；非邮件页面（写信/联系人/设置/账户）严禁出现多余邮箱文件夹侧栏；
> 4. **分两批稳步施工**：**批次 D1（桌面顶栏壳层 + 收件箱/写信/联系人核心三视图）→ 批次 D2（桌面系统设置 + 账户中心 + 全部 5 类三级弹窗）**，每批独立编译并通过 `/guard b` 验收后再推进下一批。

---

### 批次 D1：PC 桌面壳层顶栏与核心三视图同源重构（对应定稿第 1 / 2 / 3 屏）

#### 一、桌面一体式无边框顶栏重构（`src/components/AppHeader.tsx` + `src/components/DesktopTitleBar.tsx` + `src/App.tsx`）
1. **`src/components/AppHeader.tsx`（仅改造 `>= md` 桌面端，`< md` 保持无损）**：
   - 废除桌面端厚重的独立纯白浮卡（`bg-light-surface-container-lowest rounded-xl shadow-[...]`），改为与暖纸画布自然融合的清透无边框导航带（`md:bg-transparent md:rounded-none md:shadow-none md:border-b md:border-light-outline-variant/25 md:px-4 md:py-2`）；
   - **左侧 4 模块一级导航**：统一呈现 `邮件`（附 `6px` `rounded-md` 未读计数微标）、`联系人`、`系统设置`、`账户与同步`；彻底去除旧版 `rounded-full` 导航胶囊，改为 **`rounded-lg`（`8px`）浅暖柔底 `#FFF1EB` + 赤陶 `#903F00` SemiBold 图标文字** 选中态；
   - **中间命令搜索栏**：改为克制的 **`rounded-[10px]`** 柔暖搜索框（附极淡 `6px` `Ctrl K` 微标）；当处于 `compose` / `system-settings` / `account` 路由时，在桌面端自动隐藏搜索栏保持清爽留白（避免在设置与写信页出现无关邮件搜索框）；
   - **右侧工具区**：移除桌面顶栏旧版笨重的 `rounded-full` 赤陶「写邮件」大药丸（写信入口收口至邮件工作区左侧栏顶部的 `12px` 全宽主钮，或仅在非邮件页需要时保留轻量 `rounded-xl` 入口），保留简洁同步状态（绿点 + 上次同步）、`8px` 轻同步图标按钮与圆形账户头像。
2. **`src/components/DesktopTitleBar.tsx`**：
   - 保持无边框拖拽与最大化/还原逻辑 **100% 无损**，仅微调视觉为更轻薄的暖纸一体化质感（与 `AppHeader` 无缝衔接，无多余硬边与色差）。

#### 二、邮件主工作区三栏重构（`src/components/MailFolderStrip.tsx` + `src/views/MainInboxView.tsx`）
1. **`src/components/MailFolderStrip.tsx`（仅 `layout="sidebar"` 桌面侧栏模式）**：
   - 去除厚重独立白盒套框感，融入暖纸 `#FFF8F6` 左侧边栏（约 `220px` 宽，支持保留既有折叠功能）；
   - 顶部新增（或承接来自 `MainInboxView` 的）全宽 `40px` **`rounded-xl`（`12px`）** 赤陶主按钮「写新邮件」（绝非 `rounded-full` 药丸！）；
   - 文件夹选中行改用 **`rounded-lg`（`8px`）** 浅暖柔底 `#FFF1EB` + `#903F00` 文字图标，未读计数改 **`rounded-md`（`6px`）** 微标；
   - 个人标签列表融入侧栏下方（色点 + 标签名 + 计数 + 右上角轻巧 `+` 跳转）。
2. **`src/views/MainInboxView.tsx`（仅 `>= md` 桌面端分支，`< md` 移动端 100% 不动！）**：
   - **中列邮件列表（`340px`）**：
     - 顶部标题行与未读/账户徽标全部改用 **`rounded-md`（`6px`）**；
     - 筛选条彻底去除旧版 `rounded-full` 筛选胶囊，改为与移动端完全同源的原生 **Segmented Control**（`rounded-[10px] bg-[#F5E5DD] p-[3px]` + 选中项 `rounded-lg bg-white text-light-primary font-semibold shadow-xs`：`全部 / 未读 / 星标 / 附件`）；
     - 邮件行选中态采用柔和暖底 `bg-light-surface-container-low` + `rounded-xl`（`12px`），去掉杂乱硬边。
   - **右列纯白信纸阅读区**：
     - 外层容器采用 **`md:rounded-2xl`（`16px`）** 纯白纸面 + `0.5px` 极细暖边框 + 极柔和暖影；
     - 顶部阅读工具栏（AI 摘要、翻译、转发、归档、标签、星标、删除）按钮全部去除 `rounded-full`，统一 **`rounded-lg`（`8px`）** 轻盈图标按钮；
     - 底部快捷回复面板：输入框 **`rounded-xl`（`12px`）**，操作按钮「发送回复」由 `md:rounded-full` 改为 **`rounded-xl`（`12px`）** 赤陶主按钮，回复收件人芯片保持 `rounded-lg`（`8px`）。

#### 三、写新邮件工作台 & 联系人纯净双栏（`src/views/ComposeView.tsx` + `src/components/RecipientAutocompleteInput.tsx` + `src/views/ContactsView.tsx`）
1. **`src/views/ComposeView.tsx` & `src/components/RecipientAutocompleteInput.tsx`（仅 `sm:` / `md:` 桌面端，`< sm` 保持无损）**：
   - 保持无多余邮箱侧栏的居中单纸面沉浸工作台（`max-w-[980px] mx-auto`），外层纸面采用 **`sm:rounded-2xl`（`16px`）** 纯白卡片 + `0.5px` 极细暖边框；
   - 彻底清除所有 `sm:rounded-full` 胶囊按钮：顶栏「返回收件箱」、丢弃草稿、抄送/密送、富文本工具条按钮、落款签名编辑/隐藏均改为 **`rounded-lg`（`8px`）**；底部「存为草稿」「定时发送」「发送邮件」统一改为 **`rounded-xl`（`12px`）**；
   - `RecipientAutocompleteInput.tsx` 桌面端收件人地址块统一 **`rounded-lg`（`8px`）** 暖柔底（去掉旧版青绿胶囊感）。
2. **`src/views/ContactsView.tsx`（仅 `>= md` 桌面端，`< md` 保持无损）**：
   - 保持无邮箱侧栏、无顶部导入/同步按钮的纯净双栏（左侧 `360px` 联系人列表 + 右侧 `16px` 纯白详情纸面）；
   - 桌面端列表顶部分组筛选彻底去除 `rounded-full` 胶囊，改为 **`rounded-lg`（`8px`）** 轻选项卡；
   - 右侧详情页：`md:rounded-full` 的部门徽标改为 **`rounded-md`（`6px`）**、「写邮件」主按钮改为 **`rounded-xl`（`12px`）**、「往来邮件 / 共享附件」切换改为原生 **Segmented Control**（`rounded-[10px] bg-[#F5E5DD]` + `rounded-lg bg-white`）。

#### 四、D1 批次改动文件范围（零 Rust / SQLite / 鸿蒙 / 移动端组件改动）
- `src/components/DesktopTitleBar.tsx`
- `src/components/AppHeader.tsx`
- `src/components/MailFolderStrip.tsx`
- `src/components/RecipientAutocompleteInput.tsx`
- `src/views/MainInboxView.tsx`
- `src/views/ComposeView.tsx`
- `src/views/ContactsView.tsx`
- `src/App.tsx`（如需向 `AppHeader` / `MainInboxView` 透传少量状态）

---

### 批次 D2：PC 桌面端「系统设置」「账户中心」与全套 5 类三级弹窗重构（对应定稿第 4 / 5 / 6 / 7 / 8 / 9 / 10 / 11 屏）

> **前置条件**：批次 D1 验收 `[PASS]` 后启动。

#### 一、统一桌面弹窗基座（`src/components/ResponsiveFormSheet.tsx`，仅 `md:` 桌面端）
- 遮罩升级为暖黑磨砂 `md:bg-light-on-surface/28 md:backdrop-blur-[2px]`；
- 弹窗卡片升级为 **`md:rounded-2xl`（`16px`）** + `md:border md:border-light-outline-variant/45` + 轻盈暖影；
- 右上角关闭按钮由 `rounded-full` 改为 **`rounded-lg`（`8px`）**，底部操作栏提供清晰暖分隔线。

#### 二、桌面系统设置双栏与三级弹窗重构（`src/views/SystemSettingsView.tsx` 仅 `hidden md:flex` 容器内，严禁碰 `MobileSystemSettings.tsx`）
1. **清爽单层双栏（去重套框）**：
   - 去掉顶部多余的大块白色上下文 Banner 套框，改为清爽的左 `220px` 暖纸分组目录（`8px` 浅暖柔底选中态：`过滤与拦截` [合并规则+黑名单]、`个人标签`、`AI 大模型配置`、`同步与桌面通知`、`关于素笺与更新`）+ 右侧居中 `max-w-[780px]` 的 **`16px`** 纯白分组卡片流；
   - 各卡片右上角新建入口统一改为 **`32×32px` 浅暖柔底圆形 `+` 图标钮**（`w-8 h-8 rounded-full bg-light-surface-container-low text-light-primary`）；
   - 「过滤与拦截」内使用原生 **Segmented Control** 切换「自动过滤规则 / 黑名单管理」；
   - 「AI 大模型配置」中默认翻译语言改 **`rounded-lg`（`8px`）** 轻选块，状态标改 **`rounded-md`（`6px`）**，所有操作钮改 `rounded-lg` / `rounded-xl`；
   - 「关于素笺与版本更新」中更新日志卡片与「下载并安装新版 / 手动下载」全部统一为 **`rounded-xl`（`12px`）** 主次按钮，全文件桌面区 **0 文字药丸**。
2. **三大设置三级弹窗精准对齐定稿第 7 / 8 / 9 屏**：
   - **第 7 屏 · 新建/编辑过滤规则弹窗**：
     - 匹配逻辑：`rounded-[10px]` 槽 + `rounded-lg` 纯白滑块的原生 `Segmented Control`；
     - **多行匹配条件严格固定列宽 Grid 对齐**：`grid grid-cols-[126px_84px_minmax(0,1fr)_32px] items-center gap-2`，字段下拉（`126px`）与运算符下拉（`84px`）设 `w-full justify-between` + `rounded-lg`，同行关键词输入框统一 `rounded-lg`，确保多行上下完全垂直对齐；
     - **执行动作 5 项全员样式统一**：统一收纳进与「匹配条件」同款、左右边缘 100% 对齐的柔暖外容器（`rounded-xl bg-light-surface/70 border border-light-outline-variant/30 p-3`），内部上排 2 列（添加标签 / 移动至文件夹）+ 下排 3 列（星标重点 / 自动标为已读 / 自动归档）全部采用统一的纯白 `rounded-lg` 微圆角小卡片（已勾选带轻淡赤陶细描边 `border-primary/40`）；
     - **Windows 桌面提醒三态**：原生 `Segmented Control`（`默认 / 跟随标签色` | `专属醒目样式` | `静默免打扰`）+ `8px` 色块与卡片造型选择 + 右侧实时微缩预览卡；
     - 底部三钮（`发送测试弹窗` / `取消` / `保存规则`）统一 **`rounded-xl`（`12px`）**。
   - **第 8 屏 · 添加/编辑 AI 模型弹窗**：顶部服务商快捷预设改 `rounded-lg`（`8px`）轻选块，协议格式改原生 `Segmented Control`，能力开关分组清爽，底部 `测试连接 / 取消 / 保存模型` 统一 **`rounded-xl`（`12px`）**。
   - **第 9 屏 · 新建/编辑个人标签弹窗**：`max-w-[440px]` 精致居中弹窗 + 6 色圆形色盘 + `6px` 实时邮件标签预览 + 底部并排 **`rounded-xl`（`12px`）** `取消 / 保存标签` 双矩形按钮。

#### 三、桌面账户中心与三级弹窗重构（`src/views/AccountSettingsView.tsx` 仅 `hidden md:flex` 容器内，严禁碰 `MobileAccountCenter.tsx`）
1. **清爽单层双栏**：左侧 `220px` 账户目录（`8px` 选中态）+ 右侧居中 `max-w-[780px]` 的 **`16px`** 纯白分组卡片（关联邮箱带 `32×32` 圆形 `+` 钮与 `6px` `默认` 微标、CardDAV / VCF 通讯录同步 `12px` 双钮、`.linenbackup` 加密备份青碧说明卡 + `6px` 统计微标 + `12px` 双钮、发信落款签名与本地便携目录说明）；全区 **0 文字药丸**。
2. **两大账户三级弹窗精准对齐定稿第 10 / 11 屏**：
   - **第 10 屏 · 添加邮箱账户弹窗**：2×3 常见邮箱服务商 **`rounded-xl`（`12px`）** 轻白卡网格 + 折叠式 IMAP/SMTP 高级配置 + 底部 `12px` `测试连接 / 取消 / 保存并连接账户`（关闭/提交清空授权码）；
   - **第 11 屏 · 导出与恢复加密配置弹窗**：统一或对齐原生 `Segmented Control` + AES-256-GCM 青碧说明卡 + `6px` 统计微标 + 口令显隐与强度条 + 底部 **`rounded-xl`（`12px`）** 主次矩形按钮（关闭/提交清空口令）。

#### 四、D2 批次改动文件范围（零 Rust / SQLite / 鸿蒙 / 移动端组件改动）
- `src/components/ResponsiveFormSheet.tsx`
- `src/views/SystemSettingsView.tsx`
- `src/views/AccountSettingsView.tsx`

---

## 功能规格书：双端移动端写信页极致精简与邮件详情去重 + 一键回复全部 (Mobile Compose Refinement & Reply-All Spec)

> **制定日期**：2026-12-25
> **架构基线**：`d557671`
> **涉及平台**：主仓移动端（`src/` 仅 `< sm` / `< md` 断点，严保桌面端 100% 零回归）+ 鸿蒙原生端（`harmony/`）；零 Rust / SQLite 变更

---

### 1. 真机截图实证痛点与根因

1. **手机端写信页视觉凌乱、功能重复与多收件人挤占半屏**：
   - **上下双「发送」按钮重复**（`src/views/ComposeView.tsx:1241` 与 `2030`）：顶栏右上角已有无框赤陶 `▷ 发送`，底部又完整保留了一整行 `存草稿 + 定时 + ▷ 发送邮件`，视觉割裂且浪费宝贵书写高度；
   - **多收件人/抄送占满半屏且左侧标签悬空居中**（`ComposeView.tsx:1330, 1363`）：采用 `items-center`，3 个收件人 + 3 个抄送共占 7 行时左侧 `收件人 / 抄送` 悬空飘在正中间；且 `RecipientAutocompleteInput.tsx` 移动端芯片完整拼接 `姓名 <email>` 过长，每人独占一整行；
   - **顶栏草稿状态截断 + 工具条「美化」刺眼高饱和青绿**：顶栏 `草稿已自动保存 · 刚...` 被挤出省略号；`AI 美化` 按钮仍使用刺眼 `bg-light-secondary-container`（`#86F2E4`）而非宪章规范的柔和青碧柔底 `#E6F5F2`。
2. **手机端邮件详情页上下重复 2 个单人「回复」，且缺少一键「回复全部」**：
   - **顶栏与底栏重复放了 2 个单人 `reply` 图标**（`MainInboxView.tsx:2878` 与 `3926`），浪费黄金热区；
   - **高频办公刚需「回复全部（Reply All）」深藏菜单甚至鸿蒙端完全缺失**（`LinenStore.ets` 仅有 `prepareReply`，`LinenIcon.ets` 缺 `replyAll` 图标），群发/多抄送邮件回复极为不便。

---

### 2. 详细改造方案（纯前端与 ArkUI 视图层，零 Rust / SQLite 变更）

#### 模块一：重塑主仓移动端写信页（`src/views/ComposeView.tsx` + `src/components/RecipientAutocompleteInput.tsx`，严保 `sm:` / `md:` 桌面端零回归）
1. **彻底消除手机端上下双「发送」按钮，收口为极致清爽单顶栏**：
   - **手机端顶栏（`< sm`）**：
     - 左侧：`←` 轻返回图标钮 + 极短状态字（`已保存` / `保存中` / `定时已设`，彻底告别 `草稿已自动保存·刚...` 截断！）；
     - 右侧：轻量 `定时发送` 图标钮（`schedule_send`，已设定时则高亮赤陶）+ `存草稿` / `丢弃草稿` 轻量图标钮（`delete_outline`）+ **唯一无框赤陶 `发送` 主动作**（`send` + `发送`）；
   - **手机端底栏（`< sm`）**：
     - **将原有底部「存草稿 / 定时 / 发送邮件」大按钮整行改为 `hidden sm:flex`（仅桌面端显示）**！手机端彻底告别底部重复大按钮，释放 60px+ 净写作高度！
     - 底部仅留一条轻薄安全区缓冲（或当设定了定时发送时展示紧凑的定时时间提示条，点击可修改/取消），「定时发送」弹窗在手机端改为从顶栏定时图标下方优雅展开（`top-12 right-3 sm:top-auto sm:bottom-12 sm:right-0`），确保不被软键盘遮挡！
2. **彻底根治多收件人/抄送占满半屏与左侧标签悬空**：
   - **左侧标签严格顶部对齐**：`ComposeView.tsx` 的收件人行与抄送行容器由 `items-center` 改为 **`items-start`**，左侧 `收件人` / `抄送` 标签加 `pt-1.5`，右侧 `抄送` 按钮加 `mt-0.5`，无论折几行永远稳稳对齐第一行！
   - **移动端收件人芯片精简为紧凑姓名（一行可并排 2–3 人！）**：
     - 在 `RecipientAutocompleteInput.tsx` 中，移动端（`< sm`）芯片内 `formatChipLabel` 仅优先展示**联系人姓名**（如 `王白石`、`行政部`；无姓名则展示邮箱 `@` 前缀，完整邮箱保留在 `title` 属性且桌面端 `sm:` 可继续展示或保持紧凑），单芯片宽度大幅压缩（`max-w-[132px]`），并统一使用 `rounded-lg`（`8px`）浅暖柔底 `bg-light-surface-container-low border border-light-outline-variant/35`，彻底告别一人霸占一整行！
   - **多收件人/抄送一键/失焦自动折叠摘要（仅手机端 `< sm`）**：
     - 新增受控状态 `mobileEnvelopeCollapsed`（当 `recipients.length + ccList.length >= 3` 且用户聚焦到主题或正文输入框时自动收起，点击摘要行立即展开编辑）：
     - 收起态以极简紧凑单行呈现：`收件人` + `王白石、行政部 等 3 人 · 抄送 3 人` + 右侧 `展开 ▾`，瞬间把原本占满半屏的 7 行信头压缩到 `38px`！
3. **工具条配色柔和克制化**：
   - 手机端单行富文本工具条中的 `AI 美化` 按钮背景由刺眼荧光绿 `bg-light-secondary-container`（`#86F2E4`）改为设计宪章规定的柔和青碧柔底 **`bg-[#E6F5F2] text-light-secondary border border-light-secondary/20`**；工具条外层取消过厚胶囊感，采用清爽 `rounded-xl` 轻暖带，右侧可附轻巧的「存草稿」微图标钮。

#### 模块二：重塑主仓移动端邮件详情页去重 + 一键「回复全部」（`src/views/MainInboxView.tsx`，严保 `>= md` 桌面端零回归）
1. **顶栏职责收口为「邮件管理」，彻底删除重复的 `↩` 回复按钮**：
   - `MainInboxView.tsx:2875-2925` 手机端顶栏：
     - **移除**重复的 `reply`（回复邮件）按钮；
     - 替换为 **`AI 摘要/翻译`（`auto_awesome` 图标按钮，与鸿蒙端顶栏完全统一）**，与 `★ 星标`、`🗑 删除`、`⋮ 更多` 组成清爽 4 图标顶栏，且按钮圆角全部由 `rounded-full` 改为 `rounded-lg`（`8px`）！
2. **底部悬浮回复岛职责收口为「沟通闭环」，智能凸显一键「回复全部」**：
   - 基于现有 `buildReplyTargets(sourceMail, ownEmailsLower, 'reply-all', isMailInSentFolder(sourceMail))` 计算 `replyAllTargets`，定义 `isMultiRecipientMail = (replyAllTargets.to.length + replyAllTargets.cc.length) > 1` 与 `replyAllCount = replyAllTargets.to.length + replyAllTargets.cc.length`；
   - **折叠态悬浮回复岛（`!mobileQuickReplyOpen`）**：
     - 左侧：`[快速回复 姓名…]` `rounded-xl`（`12px`）柔底轻框；
     - 右侧图标区（统一 `rounded-lg` 轻钮，绝无笨重大药丸）：
       - 若 **`isMultiRecipientMail === true`（多人邮件）**：展示 **`回复全部`（`reply_all`，赤陶主色 `text-light-primary bg-light-surface-container-low/90` 凸显首选！）+ `回复`（`reply`，次墨）+ `转发`（`forward`，次墨）**；
       - 若 **`isMultiRecipientMail === false`（单人邮件）**：保持极简 **`回复`（`reply`，赤陶主色）+ `转发`（`forward`，次墨）**。
   - **展开快捷回复态（`mobileQuickReplyOpen === true`）**：
     - 新增快捷回复模式状态 `quickReplyMode: 'reply' | 'reply-all'`（切换邮件时自动复位：多人邮件默认可按需切换，点击折叠条快速回复或点击展开态顶部轻切换条 `仅回复发件人` / `回复全部 (${replyAllCount}人)`，发送快捷回复时若选 `reply-all` 自动把 `replyAllTargets.to` 与 `replyAllTargets.cc` 传给发信接口，避免手机快捷回复漏抄送！）。
   - **顺手核查并统一移动端详情内附件卡片圆角**：将附件行统一为 `rounded-xl`（`12px`），杜绝残留胶囊感。

#### 模块三：鸿蒙原生端 100% 同步补齐「回复全部」与写信页紧凑精简（`harmony/`）
1. **图标与数据层补齐 `replyAll` 全链路**：
   - `harmony/entry/src/main/ets/common/LinenIcon.ets`：新增 `replyAll` 双返回箭头矢量图标（严格遵循现有 SVG/Canvas 绘制风格，零外部依赖）；
   - `harmony/entry/src/main/ets/store/LinenStore.ets`：
     - 新增接口 `ReplyAllTargets { to: string[]; cc: string[]; totalCount: number; isMultiParty: boolean }`（纯 ArkTS 强类型，零 `any`）；
     - 新增 `resolveReplyAllTargets(email: EmailItem): ReplyAllTargets`：解析 `email.emailAddress`、`email.to`、`email.cc`（支持按 `,` / `;` 分割与提取 `<...>` 邮箱），按小写去重并过滤当前账户邮箱，分离 `to` 与 `cc`；
     - 新增 `prepareReplyAll(email: EmailItem, draftBody?: string): void`：填充 `recipients = targets.to`、`cc = targets.cc`、`inReplyToId`、`references`、`subject` 与引文；
     - 升级快捷回复发送方法支持传入 `cc: string[]`（或 `replyAll: boolean`），使鸿蒙端快捷回复同样支持一键回复全部。
2. **鸿蒙邮件详情页底部悬浮回复岛同步升级（`harmony/entry/src/main/ets/view/EmailDetailView.ets` + `pages/Index.ets`）**：
   - `Index.ets` 新增 `openReplyAll(emailId: string, draftBody: string = '')` 并透传给 `EmailDetailView` 的 `@Event onReplyAll`；
   - `EmailDetailView.ets`：
     - 顶栏继续保持管理职责（无重复回复图标）；
     - 底部悬浮回复岛（`pinnedReplyBar`）折叠态按 `this.store.resolveReplyAllTargets(item).isMultiParty` 智能展示：多人邮件呈现 **`replyAll`（赤陶主色浅暖柔底）+ `reply` + `forward`**，单人邮件呈现 **`reply`（赤陶主色）+ `forward`**；
     - 展开态顶部在多人邮件时提供轻量 `仅回复发件人 / 回复全部 (N人)` 切换轻块，点击展开完整写信页或直接发送均严格遵循当前所选模式！
3. **鸿蒙写信页多收件人精简与折叠（`harmony/entry/src/main/ets/view/ComposeView.ets`）**：
   - 顶栏保持唯一无框赤陶 `发送`（无重复底栏发送）；
   - 收件人/抄送行标签严格顶部对齐（`VerticalAlign.Top`），收件人芯片优先显示联系人短姓名（减少折行），当 `recipients.length + ccList.length >= 3` 且未聚焦收件人区时支持一键/聚焦正文自动折叠成紧凑单行摘要，轻点即展开编辑。

---

### 3. QA 排雷与验收清单
1. **桌面端 100% 零回归**：主仓 `ComposeView.tsx` 底部「存为草稿 / 定时发送 / 发送邮件」与 `MainInboxView.tsx` 桌面阅读工具栏在 `>= sm` / `>= md` 完全保持原样。
2. **手机端零重复动作**：写信页全屏仅有顶栏 1 个「发送」，邮件详情页全屏顶栏无重复 `↩` 回复、底栏智能提供一键「回复全部」。
3. **快捷回复全员防错发**：展开快捷回复切换 `回复全部` 时，清晰展示目标人数与抄送摘要，且切到另一封邮件时自动重置 `quickReplyMode` 与折叠状态，绝不串号、绝不漏抄送。
4. **三端全绿编译**：主仓 `npx tsc --noEmit && npm run build` 退出码 `0`；`cargo check --manifest-path src-tauri/Cargo.toml` 退出码 `0`；鸿蒙 `hvigorw clean && hvigorw assembleHap (release)` **0 ArkTS Error、0 ArkTS Warning**。

---

### 4. 改动文件范围（纯前端与 ArkUI 视图层，零 Rust / SQLite 变更）
- `src/components/RecipientAutocompleteInput.tsx`（移动端芯片优先显示短姓名、紧致宽度、完整邮箱保留 title）
- `src/views/ComposeView.tsx`（手机端取消底部重复发送大按钮、顶栏整合定时与极简状态、多收件人顶部对齐 + 聚焦正文自动折叠摘要、AI 美化柔和青碧色）
- `src/views/MainInboxView.tsx`（手机端详情顶栏删重复回复换 AI 摘要、底栏悬浮回复岛智能凸显一键「回复全部」+ 展开态单人/全员切换、附件卡统一 `rounded-xl`）
- `harmony/entry/src/main/ets/common/LinenIcon.ets`（新增 `replyAll` 矢量图标）
- `harmony/entry/src/main/ets/store/LinenStore.ets`（新增 `resolveReplyAllTargets` 与 `prepareReplyAll`，快捷回复支持 `cc`）
- `harmony/entry/src/main/ets/pages/Index.ets`（透传 `onReplyAll` 至 `EmailDetailView`）
- `harmony/entry/src/main/ets/view/EmailDetailView.ets`（底部悬浮回复岛与展开态同步支持多人邮件一键「回复全部」）
- `harmony/entry/src/main/ets/view/ComposeView.ets`（多收件人顶部对齐、短姓名芯片与自动折叠摘要）

### 5. 给施工 AI 的可直接复制指令
> 请严格参照本规格书第 1–4 节及仓库根目录 `GEMINI.md` 施工，完整 Prompt 见本次架构师对话输出《AI Studio 施工专用 Prompt》。

---

## 功能规格书：极速信头批量历史加载、一键加载全部（可随时停止）与移动端快速回顶部 (Fast Header-Only History Sync, Load-All & Back-to-Top Spec)

> **制定日期**：2026-12-25
> **架构基线**：`21da256`
> **涉及平台**：统一 Rust 核心层 `crates/linenmail-core` + 主仓前端 `src/` + 鸿蒙原生端 `harmony/`（零 SQLite Schema 破坏，零新增 Tauri/OHOS 命令）

---

### 1. 真实性能瓶颈根因与大邮箱场景分析

1. **为什么之前点「加载更多（30 封）」非常慢？**
   - 源码实证：`crates/linenmail-core/src/mail_protocol.rs:994` 的 `load_older_emails_blocking` 调用了 `fetch_and_store_uids`，而后者使用 **`UID FETCH (UID FLAGS BODY.PEEK[])`** 拉取包含所有内嵌高清图与数 MB 附件二进制在内的整封原始 MIME 邮件。
   - 当真实企业邮箱单个文件夹存在 **944 – 2,768 封**历史邮件（全邮箱超 10,000 封）时，每次点加载更多仅拉 30 封且需重新建连下载数十 MB 流量；若想加载全部，既需连点几十上百次，又极易触发带宽耗尽、内存暴涨与 IMAP 限流断连。
2. **破局目标（性能提速 10–30 倍 + 一键加载全部 + 丝滑回顶）**：
   - **历史加载改为「极速信头批量索引（Header-Only）+ 点开秒拉完整正文与附件（On-Demand Hydrate）」**；
   - **提供「加载更多（100 封）」+「加载全部（实时进度 + 随时可停）」分片流式加载机制**；
   - **移动端（Android + 鸿蒙）增加悬浮「回到顶部」按钮与双击顶栏回顶，并保护千封邮件列表滚动流畅度**。

---

### 2. 全链路架构设计

#### 模块一：统一 Rust 核心层 — 极速信头批量索引 + 按需完整水合（`crates/linenmail-core`）
1. **向后兼容扩展 `LoadOlderResult`（`crates/linenmail-core/src/models.rs:434`）**：
   - 新增可选字段：
     ```rust
     #[serde(default, skip_serializing_if = "Option::is_none")]
     pub remaining_count: Option<usize>,
     ```
   - 同步在 `src/types/mail.ts`（`LoadOlderResult`）与 `harmony/entry/src/main/ets/service/LinenNativeDtos.ets`（`LoadOlderResultDto`）补齐 `remainingCount?: number | null`。
2. **新增极速信头批量拉取 `fetch_and_store_headers_uids`（`crates/linenmail-core/src/mail_protocol.rs`）**：
   - 仅用于 `load_older_emails_blocking`（常规日常新邮件同步 `sync_account_emails_blocking` 保持拉取最新完整正文不变，确保最近来信离线秒开、全文检索无损！）；
   - 使用 RFC 3501 100% 全平台兼容指令：**`(UID FLAGS INTERNALDATE BODY.PEEK[HEADER])`**（每封仅 ~1.5 KB，比 `BODY.PEEK[]` 轻 100–500 倍！）；
   - 将拉回的原始 Header 字节经 `repair_raw_mime_cesu8` 修复，并在末尾补齐 `\r\n\r\n` 后交由现有 `MessageParser::default().parse(...)` 解析：
     - 完整提取 `From / To / Cc / Subject / Date / Message-ID / In-Reply-To / References`、`Seen / Flagged` 标志与 `timestamp_ms`（缺 `Date` 时回退 `INTERNALDATE`）；
     - 通过 `Content-Type` 头判断 `has_attachment`（含 `multipart/mixed` 等特征时可提示，精确附件清单在点开水合时补全）；
     - 落盘字段：`paragraphs = vec![]`（空数组）、`body_html = None`（`NULL` 标识尚未水合正文）、`preview = ""`、`signoff = ""`；
     - 同步自动采集联系人（沿用现有 `harvested_contacts` 逻辑）；
   - **升级 `load_older_emails_blocking` 分片策略与精准剩余数回报**：
     - 将单次 `batch_size` 限制放宽为 `batch_size.clamp(10, 200)`（`engine.rs:251` 同步放宽至 `10..=200`）；
     - `select_older_uids_batch` 同步返回 `(batch_uids, remaining_after_batch)`，从而精确计算 `has_more = remaining_after_batch > 0` 与 `remaining_count = Some(remaining_after_batch)`；
     - 在 `load_older_emails_blocking` 中以 **`chunks(50)`** 分片调用 `fetch_and_store_headers_uids`（50 封信头仅 ~75 KB，1 秒内落盘，单次 100 封仅 2 次往返约 1.5–3 秒！）；若中途报错且 `total_fetched > 0`，保留已落盘成果并返回 `has_more = true`。
   - **新增单元测试**：在 `mail_protocol.rs` 中补充单测验证 `select_older_uids_batch` 精确返回剩余待拉数量 `remaining_after_batch`，及纯 Header 字节补 `\r\n\r\n` 解析不 Panic。
3. **升级现有 `fetch_email_html` 为完整正文与附件按需水合（`crates/linenmail-core/src/db.rs` + `mail_protocol.rs` + `engine.rs`）**：
   - **防重复连网判定**：在 `db.rs` 中检查邮件是否已水合（`body_html IS NOT NULL` 或 `paragraphs_json != '[]'` 视为已水合；仅有 `body_html IS NULL AND paragraphs_json = '[]'` 的信头索引历史邮件或旧缓存缺失 HTML 时才触发远端拉取）；
   - **`mail_protocol.rs` 新增 `fetch_email_full_content_blocking`**：拉取该单封邮件 `BODY.PEEK[]`，解析出完整 `(preview, paragraphs, body_html_or_empty, signoff, attachments)`；
   - **`db.rs` 新增 `hydrate_email_content(...)`**：在单事务内更新 `emails` 表的 `preview`、`paragraphs_json`、`body_html`（纯文本无 HTML 时写入 `""` 空串而非 `NULL`，标记“已完整下载”彻底避免重复联网！）、`signoff`，并幂等写入 `attachments` 元数据（若该邮件尚无附件记录）；
   - **`engine.rs::fetch_email_html`**：自动调用上述水合流程，完成后返回 `Ok(Some(html))`（保持原有返回签名 100% 向后兼容！）。

#### 模块二：主仓前端 — 一键「加载全部（可随时停止）」+ 移动端快速回顶部 + 大列表渲染护航（`src/`）
1. **分片自动循环「加载全部」与按需水合刷新（`src/App.tsx`）**：
   - 将单次「加载更多」默认批大小升级为 **`100`**；
   - 新增状态 `loadingAllOlder: boolean` 与进度对象 `loadAllProgress: { fetched: number; remaining: number | null; folderKey: string } | null`，配合 `cancelLoadAllRef = useRef<boolean>(false)` 控制随时优雅中止；
   - 新增 `handleLoadAllOlderEmails()`：
     - 锁止并发（若已在 `loadingOlder` 或 `loadingAllOlder` 则忽略）；
     - 进入 `while (!cancelLoadAllRef.current)` 循环：调用 `mailService.loadOlderEmails(100, folderKey, accountId)` → 若 `res.fetchedCount > 0` 立即增量刷新工作区邮件列表并累计 `fetched`、更新 `remaining = res.remainingCount ?? null` → 若 `!res.hasMore || res.fetchedCount === 0 || res.errors.length > 0` 结束循环；每批之间微让步 `80ms` 保持 UI 丝滑响应取消点击；
     - **自动安全中止守卫**：当用户切换文件夹（`activeFolder`）、切换账户（`activeAccountId`）、点击「停止加载」或组件卸载时，立即置 `cancelLoadAllRef.current = true` 并在当前 1–2 秒分片结束后干净退出；
   - **点开信头索引邮件水合回刷**：在 `MainInboxView.tsx` 打开邮件触发 `mailService.fetchEmailHtml(email.id)` 成功后，若该邮件原先 `paragraphs.length === 0`，自动静默触发 `onRefreshHydratedEmail` / 局部拉取最新工作区状态，使纯文本正文、摘要与附件列表 1 秒内完整呈现！
2. **列表底部清爽双钮 + 移动端悬浮「快速回到顶部」+ 大列表流畅度（`src/views/MainInboxView.tsx`）**：
   - **列表底部操作区（严格零文字药丸，统一 `12px` 微圆角按钮）**：
     - 普通态：并排提供 **「加载更多（100 封）」**（柔和浅暖次钮）与 **「加载全部」**（赤陶浅暖强调钮，若已知剩余数可显示剩余提示）；
     - 加载全部进行中：展示紧凑进度条/提示 `正在极速加载历史… 已新增 +X 封（剩余约 Y 封）` + 醒目 `12px` **「停止加载」** 按钮；
   - **移动端「快速回到顶部」（`< md` 专属，绝不遮挡内容与底栏）**：
     - 监听邮件列表 `<ul>` 的 `onScroll`，当 `scrollTop > 420` 时将 `showScrollTopBtn` 置为 `true`（切文件夹/搜索自动重置 `false`）；
     - 当 `showScrollTopBtn && !mobileDetailOpen && !mobileSearchOpen && !mobileNavOpen` 时，在**悬浮写信 FAB 正上方 `12px`**（`right-4 bottom-[calc(env(safe-area-inset-bottom,0px)+144px)] z-40`）淡入一颗精致轻巧的 **`42×42` 圆角方形（`rounded-xl` `12px`）暖白磨砂按钮**（`bg-white/90 backdrop-blur-md border border-light-outline-variant/45 shadow-md text-light-on-surface`，向上箭头 `arrow_upward`）；点击后平滑滚回顶部 `scrollTo({ top: 0, behavior: 'smooth' })`；
     - 同步支持**双击移动端顶部标题栏（「收件箱」）一键平滑回顶部**；
   - **千封邮件大列表 WebView 渲染护航**：
     - 当当前列表 `visibleEmails.length > 150` 时，启用渐进式窗口渲染 `renderLimit`（初始 `120`，触底接近时自动每次 `+120`，切换文件夹/筛选/搜索复位为 `120`），避免一次性挂载 2,700 个 DOM 节点卡顿 Android WebView；点击「加载全部」时列表始终 60fps 丝滑！

#### 模块三：鸿蒙原生端 100% 同步落地（`harmony/`）
1. **数据层升级（`harmony/entry/src/main/ets/service/LinenNativeDtos.ets` + `store/LinenStore.ets`）**：
   - `LoadOlderResultDto` 新增 `remainingCount?: number | null;`；
   - `LinenStore.ets`：
     - 将单次加载更多默认批大小升级为 `100`；
     - 新增 `@Trace loadingAllOlder: boolean = false;`、`@Trace loadAllFetched: number = 0;`、`@Trace loadAllRemaining: number = -1;` 与内部取消标志 `private cancelLoadAllFlag: boolean = false;`；
     - 新增 `stopLoadAllOlder(): void` 与 `async loadAllOlderEmailsNative(folderKey: string, accountId: string): Promise<string>`（与主仓一致的分片循环拉取 + 每片增量刷新 + 切文件夹/切账户自动取消）；
     - 在 `fetchEmailHtmlNative(emailId)` 完成后，若该邮件原先 `paragraphs.length === 0`，自动刷新一次本地工作区，确保信头索引的历史邮件点开后纯文本、HTML 与附件完整呈现。
2. **鸿蒙收件箱页脚双钮 + 悬浮回顶部 + 双击顶栏回顶（`harmony/entry/src/main/ets/view/InboxView.ets` + `common/LinenIcon.ets`）**：
   - `LinenIcon.ets` 新增 `arrowUp` 图标（或复用现有旋转/新建极简 `ic_arrow_up.svg`）；
   - `InboxView.ets`：
     - 为主 `List` 绑定 `private mailListScroller: Scroller = new Scroller()`，通过 `onScrollIndex((firstIndex: number) => { this.showBackToTop = firstIndex >= 6; })` 零开销精准感知滚动位置（比像素监听更原生省电！）；
     - 列表底部页脚升级为清爽双钮（`12vp` 圆角）：「加载更多（100 封）」+「加载全部」；加载全部中展示实时进度与「停止加载」按钮；
     - 当 `this.showBackToTop && !this.searchOpen && !this.sheetOpen` 时，在**悬浮写信 FAB 正上方 `12vp`**（`margin({ right: 20, bottom: this.store.bottomSafeAreaVp + 142 })`）渲染 `42×42` `12vp` 圆角暖白磨砂回顶部按钮，点击调用 `this.mailListScroller.scrollToIndex(0, true)` 平滑回顶；
     - 同时给顶栏文件夹标题区增加双击手势回顶（或点击二次回顶），零额外空间占用！

---

### 3. QA 排雷与验收清单
1. **Rust 零 Panic & 单测全绿**：`cargo test --manifest-path crates/linenmail-core/Cargo.toml` 全部通过（含新增的剩余数计算与纯 Header 解析边界单测），`cargo check --manifest-path src-tauri/Cargo.toml` 零报错；严禁引入 `.unwrap()` / `.expect()`。
2. **协议健壮性**：纯 Header 缺失 `Date`、编码为 GBK/CESU-8、无 HTML 纯文本历史邮件点开水合后不重复联网、服务器不支持 `ALL` 时降级兜底全部无回归。
3. **取消与防串号**：加载全部进行中点击「停止加载」或切换文件夹/账户，立即优雅中止且已拉取的邮件完整保留在 SQLite；无并发重复触发。
4. **双端全绿编译与 `.so` 重编提醒**：主仓 `npx tsc --noEmit && npm run build` 退出码 `0`；鸿蒙 `hvigorw clean && hvigorw assembleHap (release)` **0 ArkTS Error、0 ArkTS Warning**；验收 `[PASS]` 后需在本机执行一次 `ohrs build -a arm64 --release` 更新鸿蒙真机 `liblinenmail_ohos.so`。

---

### 4. 改动文件范围
- `crates/linenmail-core/src/models.rs`（`LoadOlderResult` 新增可选 `remaining_count`）
- `crates/linenmail-core/src/db.rs`（新增 `hydrate_email_content` 与已水合状态检查）
- `crates/linenmail-core/src/mail_protocol.rs`（`load_older_emails_blocking` 升级为 `BODY.PEEK[HEADER]` 50 封/片极速索引 + 精准剩余数；新增 `fetch_email_full_content_blocking` 与单测）
- `crates/linenmail-core/src/engine.rs`（放宽 `load_older_emails` 单批上限至 200 并透传 `remaining_count`；`fetch_email_html` 升级为完整正文与附件水合）
- `src/types/mail.ts`（`LoadOlderResult` 新增 `remainingCount?: number | null`）
- `src/App.tsx`（接入分片自动「加载全部」与随时取消控制、单次 100 封、水合后局部刷新）
- `src/views/MainInboxView.tsx`（底部「加载更多 / 加载全部 / 停止」双钮、移动端悬浮回顶部与双击顶栏回顶、大列表渐进渲染护航）
- `harmony/entry/src/main/ets/service/LinenNativeDtos.ets`（`LoadOlderResultDto` 新增 `remainingCount`）
- `harmony/entry/src/main/ets/store/LinenStore.ets`（新增 `loadAllOlderEmailsNative`、`stopLoadAllOlder` 及水合回刷）
- `harmony/entry/src/main/ets/common/LinenIcon.ets` + `harmony/entry/src/main/resources/base/media/ic_arrow_up.svg`（新增回顶图标）
- `harmony/entry/src/main/ets/view/InboxView.ets`（页脚双钮与停止进度条、`Scroller` + `onScrollIndex` 悬浮回顶按钮与顶栏双击回顶）

### 5. 给施工 AI 的可直接复制指令
> 请严格参照本规格书第 1–4 节及仓库根目录 `GEMINI.md` 施工，完整 Prompt 见本次架构师对话输出《AI Studio 施工专用 Prompt》。





---

## 功能规格书：全局圆角刻度与青碧色板校准 + 桌面顶栏与双栏零跳变统一 (Global Radius Token Fix, Soft Teal Palette & Unified Desktop Header Spec)

> **制定日期**：2026-12-25
> **架构基线**：`fba60f7`（v1.1.8 之后）
> **涉及平台**：主仓前端（`src/`，纯 CSS Token + React 视图层；零 Rust / SQLite / 鸿蒙代码变更）

---

### 1. 真机截图实证根因（一次挖出全站大药丸与顶栏跳变的真正元凶）

1. **全站“明明写了 `rounded-md / rounded-lg / rounded-xl`，渲染却全是巨型大药丸”的全局元凶**：
   - 源码实证：`src/index.css:48-52` 的 Tailwind v4 `@theme` 中，历史遗留配置把标准圆角刻度整体**膨胀了 2 倍**：
     ```css
     --radius-sm: 4px;
     --radius-md: 12px;   /* 标准应为 6px —— 20px 高小徽章全部撑成纯圆药丸！ */
     --radius-lg: 16px;   /* 标准应为 8px —— 32px 高顶栏导航/侧栏菜单/小按钮全部撑成药丸！ */
     --radius-xl: 24px;   /* 标准应为 12px —— 40px 高主次按钮（同步企业通讯录/导出加密备份等）全部撑成巨型大药丸！ */
     --radius-full: 9999px;
     ```
   - 这直接导致了「账户与同步」和「系统设置」页内几乎所有文字按钮、导航选中态、分段器与计数徽章全部呈现出巨型药丸观感，违背 `DESIGN_DESKTOP.md` 与 `DESIGN_MOBILE.md` 的「全站零文字药丸（微徽章 6px / 导航与轻钮 8px / 主次按钮 12px / 卡片与弹窗 16px）」宪章！
2. **切换至「账户与同步」页时，顶栏图标、字号、副标题与双栏宽度整体跳变**：
   - **窗口标题栏旧文案**：`src/App.tsx:2126` 仍写 `<DesktopTitleBar subtitle="账户与外观" />`（应统一为 `"账户与同步"`）；
   - **顶栏「联系人」图标跳变**：`AppHeader.tsx:249` 与 `SystemSettingsView.tsx:1541` 使用 **`group`**（双人图标），而 `AccountSettingsView.tsx:1405` 仍为旧图标 **`contacts`**（通讯录本）；
   - **顶栏字号、分割线、品牌字重、头像字体与外层高度不对齐**：
     - `AppHeader.tsx` 与 `SystemSettingsView.tsx`：顶栏导航字号 `text-label-md`、内边距 `px-2.5 lg:px-3 py-1.5`、分割线 `h-4`、应用图标带阴影、右侧头像 `font-label text-label-sm font-semibold`；
     - `AccountSettingsView.tsx:1368-1445`：顶栏导航字号竟是 `text-label-lg`（比其他页大一号导致切页瞬间整排文字放大跳动！）、内边距 `px-3`、分割线 `h-5`、`素笺` 多加了 `font-semibold`、右侧头像字体为 `font-headline text-label-lg`；
   - **双栏主内容容器宽度不一致导致左右偏移**：`SystemSettingsView.tsx:1590` 为 `max-w-[1140px]`，而 `AccountSettingsView.tsx:1453` 为 `max-w-[1200px]`，切页时整页左右平移 30px！
3. **刺眼荧光薄荷绿 `bg-light-secondary-container`（`#86F2E4`）残留**：
   - 源码实证：`src/index.css:15-16` 定义 `--color-light-secondary-container: #86F2E4;`（高饱和刺眼荧光青绿），导致「跨端加密配置备份」整张 AES-256-GCM 卡片、`默认` 徽章、`OpenAI / Claude 兼容` 徽章、`已命中 101 封` 徽章在暖纸页面上异常突兀，与宪章规定的温润纸感青碧柔底（`#E4F4F1` + 深青墨 `#005A52`）严重偏离。

---

### 2. 精确改造方案（纯前端 CSS Token 与视图收口，零业务逻辑改动）

#### 一、全局校准设计 Token：圆角刻度 + 温润青碧柔底（`src/index.css`）
1. **校准 `@theme` 圆角刻度（`src/index.css:48-52`）**：
   ```css
   --radius-sm: 4px;
   --radius-md: 6px;
   --radius-lg: 8px;
   --radius-xl: 12px;
   --radius-2xl: 16px;
   --radius-3xl: 24px;
   --radius-full: 9999px;
   ```
   - 校准后，全站所有写着 `rounded-md`（6px 微徽章）、`rounded-lg`（8px 导航/小按钮）、`rounded-xl`（12px 主次按钮/输入框/内嵌面板）、`rounded-2xl`（16px 白色主卡片/桌面居中弹窗）将立即与 `DESIGN_DESKTOP.md`、`DESIGN_MOBILE.md` 及鸿蒙 `LinenRadii` 达成 100% 像素级统一！
   - 校验：移动端悬浮底栏（`MobileBottomNav.tsx` 使用 `rounded-[22px]`）与桌面弹窗（`ResponsiveFormSheet.tsx` 使用 `md:rounded-2xl` = `16px`）均天然吻合规范，不受负面影响。
2. **校准青碧浅底 Token（`src/index.css:15-16`）**：
   ```css
   --color-light-secondary-container: #E4F4F1;
   --color-light-on-secondary-container: #005A52;
   ```
   - 一次性消除「账户与同步」AES-256-GCM 加密大卡、`默认` 徽章、以及「系统设置」`OpenAI / Claude 兼容` / `已命中 N 封` 等处的刺眼荧光青绿，升级为温润柔和的暖纸青碧调性。

#### 二、桌面顶栏 4 模块零跳变完全同源统一（`src/App.tsx` + `src/views/AccountSettingsView.tsx` + `src/views/SystemSettingsView.tsx`）
1. **修正桌面窗口标题栏副标题（`src/App.tsx:2126`）**：
   - `<DesktopTitleBar subtitle="账户与外观" />` → `<DesktopTitleBar subtitle="账户与同步" />`。
2. **彻底对齐 `AccountSettingsView.tsx` 桌面顶栏与 `AppHeader.tsx` / `SystemSettingsView.tsx`（1 像素都不差！）**：
   - 外层 `<header>` 统一为：`shrink-0 w-full bg-light-surface border-b border-light-outline-variant/35 px-6 py-2 z-20`（内部 `w-full max-w-[1720px] mx-auto flex items-center justify-between gap-4`）；
   - 品牌区统一：`w-8 h-8 rounded-lg object-cover shrink-0 shadow-[0_2px_8px_-2px_rgba(144,63,0,0.28)]` + `<span className="font-headline text-title-lg text-light-on-surface tracking-tight whitespace-nowrap">素笺</span>`；
   - 分割线统一：`h-4 w-px bg-light-outline-variant/45 shrink-0`；
   - 4 个主导航项完全复用同一套图标、字号、间距与圆角：
     - 图标严格统一：**`mail`（邮件） / `group`（联系人） / `tune`（系统设置） / `manage_accounts`（账户与同步）**；
     - 样式严格统一：`folder-tab shrink-0 whitespace-nowrap inline-flex items-center gap-1.5 px-2.5 lg:px-3 py-1.5 rounded-lg font-label text-label-md transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary cursor-pointer`（选中态加 `bg-light-surface-container-low text-light-primary font-semibold` 且图标加 `material-symbols-filled`）；
   - 右侧状态与头像统一：`更改自动生效` 轻提示 + `w-8 h-8 rounded-full bg-light-primary-container text-light-on-primary-container flex items-center justify-center` 内文字统一 `font-label text-label-sm font-semibold`；
   - **可选更优架构**：可直接抽一个轻量共享组件 `src/components/DesktopSubpageHeader.tsx` 供 `SystemSettingsView.tsx` 与 `AccountSettingsView.tsx` 共同复用（传入 `activeRoute: 'system-settings' | 'account'`、`profile`、`onBackToInbox`、`onNavigate`），从根源彻底杜绝两页顶栏再次漂移！
3. **统一「系统设置」与「账户与同步」双栏容器宽度与图标按钮风格**：
   - 将 `AccountSettingsView.tsx:1453` 的 `<main>` 最大宽度由 `max-w-[1200px]` 统一改为 **`max-w-[1140px]`**（并补 `min-w-0 pb-12`），与 `SystemSettingsView.tsx:1590` 完全重合，两页切换时左侧 220px 目录和右侧 780px 白色卡片流纹丝不动；
   - 将 `AccountSettingsView.tsx:1507` 左侧目录项字号统一为与 `SystemSettingsView.tsx` 一致的 `text-label-md`；
   - 将 `AccountSettingsView.tsx:1571` 与 `SystemSettingsView.tsx:1694, 2021, 2146` 卡片右上角的 `+` 按钮由 `rounded-full` 统一改为 **`rounded-lg`**（8px 轻圆角方形，与全站微圆角体系 100% 呼应）；
   - 将 `ResponsiveFormSheet.tsx:72` 移动端顶栏返回按钮的 `rounded-full` 改为 **`rounded-lg`**，消灭最后一处残留文字药丸。

---

### 3. QA 排雷与验收清单
1. **全局圆角回归核验**：修改 `src/index.css` 的 `--radius-*` 后，核验桌面端「邮件 / 联系人 / 写信 / 系统设置 / 账户与同步」与移动端（`< md`）全部视图：
   - 所有主/次按钮为 `12px` 微圆角（绝无大药丸）；
   - 所有顶栏 Tab、左侧导航选中态、工具栏图标钮为 `8px` 微圆角；
   - 所有状态微徽章（`默认`、`1 个账户`、`OpenAI / Claude 兼容`、`已命中 N 封`、`.linenbackup`、`1 邮箱`）为 `6px` 轻方标；
   - 所有白色主卡片与桌面弹窗保持 `16px`（`rounded-2xl`），移动端悬浮底栏保持 `22px`（`rounded-[22px]`），圆形头像与状态小点保持正圆 `rounded-full`。
2. **顶栏零跳变核验**：在「邮件 ↔ 联系人 ↔ 系统设置 ↔ 账户与同步」4 个主标签之间切换时，顶栏高度、Logo、分割线、4 个图标（`mail` / `group` / `tune` / `manage_accounts`）、文字字号与窗口标题副标题完全统一、无抖动。
3. **全绿构建**：`fnm exec --using=22 cmd /c "npx tsc --noEmit && npm run build"` 退出码 `0`，零 TypeScript 错误。

---

### 4. 改动文件范围（纯前端，零 Rust / SQLite / 鸿蒙变更）
- `src/index.css`（校准 `@theme` 圆角刻度 `--radius-md/lg/xl/2xl/3xl` 与柔和青碧色板 `--color-light-secondary-container / on-secondary-container`）
- `src/App.tsx`（修正窗口标题栏 `subtitle="账户与同步"`）
- `src/components/DesktopSubpageHeader.tsx`（推荐新增：统一「系统设置」与「账户与同步」共享桌面顶栏，100% 对齐 `AppHeader.tsx` 图标与字号）
- `src/views/AccountSettingsView.tsx`（接入统一顶栏、`max-w-[1140px]` 与左侧目录字号对齐、`+` 按钮改 `rounded-lg`）
- `src/views/SystemSettingsView.tsx`（接入统一顶栏、`+` 按钮改 `rounded-lg`）
- `src/components/ResponsiveFormSheet.tsx`（移动端返回文字钮 `rounded-full` → `rounded-lg`）

### 5. 给施工 AI 的可直接复制指令
> 请严格参照本规格书第 1–4 节及仓库根目录 `GEMINI.md` 施工，完整 Prompt 见本次架构师对话输出《AI Studio 施工专用 Prompt》。

---

## 功能规格书：会话串视图改为倒序（最新在上）呈现 (Reverse-Chronological Thread View Spec)

> **制定日期**：2026-12-28
> **架构基线**：`1a17541`（v1.1.9 之后）
> **涉及平台**：主仓前端（`src/`，纯视图层 2 个文件；严禁改动 `emailThreading.ts` 底层数组顺序，零 Rust / SQLite / 鸿蒙变更）

---

### 1. 需求背景与架构铁律

1. **用户体验痛点**：
   - 左侧邮件列表按「最新在上」排序，但右侧会话串此前采用 Gmail 正序（旧 → 新），当同一主题往来 3–15 封时，最老的邮件排在顶部，用户最关心的最新邮件反被推至页面底部，阅读方向与国内办公邮箱（Foxmail / 腾讯企业邮 / Outlook）习惯割裂。
2. **核心架构防踩坑红线（切勿修改 `emailThreading.ts`！）**：
   - `src/utils/emailThreading.ts` 生成的 `thread.messages` **必须保持时间正序（旧 → 新）不变**！
   - 原因：`src/utils/emailSummary.ts` 中的 `buildThreadPromptText`（AI 整串提炼上下文顺序）与 `buildThreadSummaryDescriptor`（SQLite 摘要缓存指纹哈希）强依赖 `thread.messages` 按真实时间先后顺序排列；保持底层数据层不变，可确保 **100% 保留已有 AI 摘要缓存不失效，且大模型理解“起因 → 过程 → 最新结论”的时序零错乱**！

---

### 2. 精准改造方案（仅 2 个文件）

#### 一、会话串阅读器视图层倒序渲染（`src/components/ThreadConversationReader.tsx`）
1. **派生倒序展示数组**：
   - 新增 `const orderedMessages = useMemo(() => [...thread.messages].reverse(), [thread.messages]);`（最新一封位于顶部索引 `0`，历史往来按时间倒序依次向下排列，例如：`12月21日 → 12月02日 → 11月25日`）。
2. **渲染与 `isLatest` 判定解耦下标**：
   - 将渲染遍历从 `thread.messages.map(...)` 改为 **`orderedMessages.map((msg, idx) => ...)`**；
   - 将 `isLatest` 判定从脆弱的 `idx === thread.messages.length - 1` 改为显式按 ID 判定：**`const isLatest = msg.id === thread.latestMessage.id;`**；
   - 将展开态卡片的 `aria-label` 改为真实时序编号：`const chronologicalIndex = thread.messages.length - idx;`，`aria-label={isLatest ? '最新往来邮件' : \`第 ${chronologicalIndex} 封往来邮件\`}`；
   - 当用户在当前会话中发出快速回复、新消息出现在顶部时，`latestCardRef`（类型可同步收敛为 `useRef<HTMLElement>(null)`）挂载在顶部最新卡片上，调用 `latestCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })` 丝滑带回顶部视野。

#### 二、默认展开判定稳健化与切换滚顶（`src/views/MainInboxView.tsx`）
1. **默认展开按 `latestMessage.id` 显式匹配（`MainInboxView.tsx:1016-1033`）**：
   - 将 `const lastIdx = activeThread.messages.length - 1; initial[m.id] = i === lastIdx || m.unread;` 改为更稳健的：
     ```ts
     const latestId = activeThread.latestMessage.id;
     activeThread.messages.forEach((m) => {
       initial[m.id] = m.id === latestId || m.unread;
     });
     ```
   - 保持打开多封会话时：最顶部那封最新邮件（以及所有未读邮件）默认展开，更早的已读往来默认折叠在下方；点击「全部展开 / 仅保留最新」同样保持展开全部或仅保留顶部最新一封展开。
2. **切换会话/邮件时阅读区滚动复位至顶部**：
   - 为阅读区外层垂直滚动容器绑定 `ref`（如 `readingPaneScrollRef`），在 `activeMail?.id` 或 `activeThread?.threadId` 变化时将 `scrollTop = 0`，确保从任意长邮件切入新会话时，第一眼直接落在顶部已展开的最新邮件正文上。

---

### 3. QA 排雷与验收清单
1. **排序直观核验**：多封会话串（如 11月25日 / 12月02日 / 12月21日）从上到下依次展示为 **12月21日（默认展开）→ 12月02日（折叠）→ 11月25日（折叠）**。
2. **AI 整串提炼零回归**：`emailThreading.ts` 与 `emailSummary.ts` 零改动，点击「提炼整串」仍按真实时间先后喂给大模型，旧摘要缓存 100% 命中。
3. **点击「全部展开 / 仅保留最新」与会话内快速回复**：快速回复发出后，新发出邮件立即出现在会话最顶部并默认展开且平滑滚入视野；点「仅保留最新」只保留最顶部最新一封展开，下方历史折叠。
4. **全绿构建**：`fnm exec --using=22 cmd /c "npx tsc --noEmit && npm run build"` 退出码 `0`。

---

### 4. 改动文件范围
- `src/components/ThreadConversationReader.tsx`（倒序派生展示、`isLatest` 改按 `latestMessage.id` 判定、无障碍时序标签、快速回复滚顶）
- `src/views/MainInboxView.tsx`（默认展开改按 `latestMessage.id` 判定、切换邮件/会话时阅读区滚动容器自动复位顶部）

### 5. 给施工 AI 的可直接复制指令
> 请严格参照本规格书第 1–4 节及仓库根目录 `GEMINI.md` 施工，完整 Prompt 见本次架构师对话输出《AI Studio 施工专用 Prompt》。

---

## 功能规格书：桌面文件夹侧栏零卡顿瞬切与收起态全列严格中轴对齐 (Sidebar Collapse Performance & Compact Rail Alignment Spec)

> **制定日期**：2026-12-29
> **架构基线**：`95052ce`
> **涉及平台**：主仓前端（`src/`，仅 2 个文件：`src/index.css` + `src/components/MailFolderStrip.tsx`；零 Rust / SQLite / 鸿蒙变更）

---

### 1. 真机截图实证痛点与根因

1. **收起/展开动画极度卡顿掉帧**：
   - 源码实证：`src/components/MailFolderStrip.tsx:890` 对三栏 Flex 左侧 `<aside>` 使用了 **`transition-[width] duration-200`**，且侧栏子项按钮（第 413、505 行）使用了 `transition-all`。
   - **根因**：点击收起/展开时，`transition-[width]` 在 200ms 内逐帧（~12–16 帧）触发整棵三栏 DOM 树的 **全页 Layout / Reflow**——右侧包含上百条邮件列表与复杂富文本 HTML/表格/图片的阅读区被迫每帧重算排版，同时侧栏内部文字/搜索框瞬间挂载卸载，造成肉眼可见的严重卡顿和挤压闪烁。
2. **收起态图标明显歪斜不对齐**：
   - 源码实证：`MailFolderStrip.tsx:396` 文件夹列表容器 `<nav className="... overflow-y-auto linen-scroll ... pr-0.5">` 在自定义文件夹较多时会渲染 **6px 宽的垂直滚动条**，叠加 `pr-0.5`（2px）共从右侧挤占 **8px**；
   - 而 `<nav>` 上方的「写新邮件」（`w-10 h-10 mx-auto`）和「展开侧栏」按钮（`w-7 h-7`，位于 `justify-center` div 内）不受滚动条挤压，导致上方 2 颗按钮中心线位于 `24px`，下方整排文件夹图标中心线被挤偏到 `20px`，整整错位 **4px**！同时窄图标列旁紧贴一根灰竖滚动条，视觉逼仄。

---

### 2. 精准改造方案（仅 2 个文件）

#### 一、新增隐形纵向滚动工具类（`src/index.css`）
- 紧邻 `.linen-scroll-x`（约第 316 行）新增 `.linen-scroll-hidden`：
  ```css
  .linen-scroll-hidden {
    scrollbar-width: none;
    -ms-overflow-style: none;
    -webkit-overflow-scrolling: touch;
  }

  .linen-scroll-hidden::-webkit-scrollbar {
    width: 0px;
    height: 0px;
    display: none;
  }
  ```
  收起态隐藏占位滚动条，同时 100% 保留鼠标滚轮与触控板流畅滚动能力。

#### 二、根治侧栏卡顿 + 收起态全列严格同轴对齐（`src/components/MailFolderStrip.tsx`）
1. **彻底消除宽度重排卡顿（零连续 Reflow）**：
   - 移除 `<aside>`（第 890 行）上的 **`transition-[width] duration-200`**，改为即时零卡顿切换（布局仅发生 1 次 Reflow 而非连续 15 帧重排！），并添加 `[contain:layout_style]` 隔离侧栏渲染层，避免侧栏内悬停/滚动触发右侧阅读区重排；
   - 将侧栏所有文件夹行按钮（第 413、505 行）上的 `transition-all` 全部收敛为 **`transition-colors`**（绝不动画几何属性）。
2. **收起态全列 100% 严格中轴对齐（0px 偏移）**：
   - 收起态 `<aside>` 使用 **`w-[52px] pr-0 items-center`**（展开态保留 `w-[196px] lg:w-[212px] xl:w-[220px] pr-1`）；
   - `<nav>` 容器（第 396 行）：
     - 收起态（`isCompactRail === true`）：使用 **`w-full flex-1 min-h-0 overflow-y-auto linen-scroll-hidden flex flex-col items-center gap-1 pr-0`**（零滚动条占位、零右侧偏移！）；
     - 展开态（`isCompactRail === false`）：保留 `flex-1 min-h-0 overflow-y-auto linen-scroll flex flex-col gap-0.5 pr-0.5`。
   - **收起态从上到下全列统一 `w-10`（40px）宽度与中轴线**：
     1. 顶部「写新邮件」按钮：保持 `w-10 h-10 rounded-xl`；
     2. 「展开侧栏」按钮容器：外层 `w-full flex items-center justify-center`，按钮在收起态由 `w-7 h-7` 升级为 **`w-10 h-9 rounded-lg`**（与上下 40px 图标完全等宽同轴，点击热区也更舒适；展开态保持 `w-7 h-7` 不变）；
     3. 收起态核心文件夹、自定义文件夹与个人标签按钮：统一为 **`w-10 h-9 px-0 justify-center rounded-lg`**（`rowPadding` 在 `isCompactRail` 下改用 `w-10 h-9 px-0 justify-center` 替代原先 `w-full px-0 py-2`），未读状态小圆点继续锚定在按钮右上角 `top-1.5 right-1.5`；
     4. 收起态分割线（自定义文件夹/个人标签上方）：统一为 `w-6 h-px my-1 bg-light-outline-variant/35 shrink-0` 严格居中。

---

### 3. QA 排雷与验收清单
1. **动画零卡顿验证**：在打开复杂 HTML 邮件 + 上百封邮件列表的三栏视图下，连续快速点击收起/展开侧栏按钮，切换干脆利落、无掉帧卡顿、无文字挤压闪烁。
2. **全列垂直对齐验证**：在拥有 10+ 自定义文件夹的收起态下，从上到下「写新邮件 → 展开侧栏 → 收件箱/已发送/草稿箱/归档/回收站/垃圾邮件 → 自定义文件夹 → 个人标签圆点」的水平中心线偏差 **0px**，且滚轮仍可顺畅滚动查看全部自定义文件夹。
3. **展开态与移动端零回归**：展开态保留 `.linen-scroll` 细滚动条与原有布局；`layout="mobile-inline"` 手机抽屉行为 100% 保持原样。
4. **全绿构建**：`fnm exec --using=22 cmd /c "npx tsc --noEmit && npm run build"` 退出码 `0`。

---

### 4. 改动文件范围
- `src/index.css`（新增 `.linen-scroll-hidden` 隐形纵向滚动类）
- `src/components/MailFolderStrip.tsx`（移除 `<aside>` 宽度动画并隔离布局层、收敛 `transition-all` → `transition-colors`、收起态隐藏占位滚动条并统一全列 `w-10` 垂直中轴对齐）

### 5. 给施工 AI 的可直接复制指令
> 请严格参照本规格书第 1–4 节及仓库根目录 `GEMINI.md` 施工，完整 Prompt 见本次架构师对话输出《AI Studio 施工专用 Prompt》。

---

## 功能规格书：桌面端同步状态入口唯一化收口 (Deduplicate Desktop Sync Status Spec)

> **制定日期**：2026-12-29
> **架构基线**：`44386d9`
> **涉及平台**：主仓前端（`src/`，仅 3 个文件：`src/views/MainInboxView.tsx`、`src/components/AppHeader.tsx`、`src/App.tsx`；零 Rust / SQLite / 鸿蒙变更）

---

### 1. 现状问题与根因

- 桌面端三栏界面中同时存在 **2 处重复的「正在同步…」状态与触发按钮**：
  1. **右上角一体式顶栏**（`src/components/AppHeader.tsx:359-388`）：全局同步状态提示 + 旋转同步图标；
  2. **左下角邮件列表底栏**（`src/views/MainInboxView.tsx:3063-3084`）：D1 重构前遗留在快捷键提示栏（`J/K 切换  E 归档  R 回复`）右侧的旧同步按钮。
- 此外，`AppHeader.tsx` 同步区目前将「状态文字」与「同步按钮」拆成两个相邻元素，且未接收 `syncingFolder` 与 `syncNotice` 异常提示。

---

### 2. 精准改造方案（仅 3 个文件）

1. **移除邮件列表底栏的重复同步按钮（`src/views/MainInboxView.tsx:3039-3085`）**：
   - 删除快捷键提示栏右侧的 `<button onClick={() => onSyncNow?.()}>` 同步按钮（第 3063–3084 行）；
   - 底栏在非移动端原生环境（`!isMobileNative`）下回归纯粹轻盈的键盘快捷键提示条（`J/K 切换 · E 归档 · R 回复`）；若 `isMobileNative` 为真则不渲染空底栏容器（避免留白横线）；
   - 保留列表顶部的异常提示横幅（`syncNotice` 报错时的重试条）与移动端顶部同步按钮不变。
2. **收口右上角顶栏为桌面端唯一同步入口（`src/components/AppHeader.tsx`）**：
   - `AppHeaderProps` 新增可选属性 `syncNotice?: string | null;`；
   - 将原本拆分的「静态状态 div + 独立 sync 图标按钮」（第 359–388 行）合二为一，收口为**一颗干净的一体式轻按钮**（`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-light-on-surface-variant hover:bg-light-surface-container-low hover:text-light-on-surface transition-colors duration-state-change cursor-pointer disabled:opacity-65`）：
     - 图标：`sync`（`text-[17px]`，同步中 `animate-spin text-light-primary`；异常时 `text-light-error`）；
     - 文案（`hidden lg:inline font-label text-label-sm tabular-nums whitespace-nowrap`）：
       - `syncing` → `正在同步…`（文字 `text-light-primary`）
       - `hasSyncWarning`（`syncNotice` 含「失败 / 提醒 / 错误」）→ `同步异常`（文字 `text-light-error`）
       - 其余 → `已同步 · ${lastSyncText}`；
     - `title` 保留完整 `syncNotice || \`立即同步邮箱（上次同步：${lastSyncText}）\``，避免小圆点与旋转图标双元素挤在一起，观感更利落清爽。
3. **联动自定义文件夹同步与异常状态（`src/App.tsx:2451-2466`）**：
   - 传给 `<AppHeader>` 的 props 同步升级为：`syncing={syncing || syncingFolder}`、`syncNotice={syncNotice}`，使自定义文件夹同步和同步异常均通过右上角唯一入口精准反馈。

---

### 3. QA 排雷与验收清单
1. **桌面端全屏仅有 1 处同步入口**：点击顶栏同步按钮或自动后台同步时，仅右上角顶栏一处展示「正在同步…」，左下角快捷键栏不再出现重复同步提示。
2. **中等宽度无裁切**：在 `md` / `lg` / `xl` 桌面窗口宽度下，顶栏搜索框、一体式同步按钮与头像间距舒展，零文字重叠或图标裁切。
3. **移动端零回归**：`< md` 移动端收件箱顶部同步按钮与状态反馈保持原样。
4. **全绿构建**：`fnm exec --using=22 cmd /c "npx tsc --noEmit && npm run build"` 退出码 `0`。

---

### 4. 改动文件范围
- `src/views/MainInboxView.tsx`（移除列表底栏重复同步按钮）
- `src/components/AppHeader.tsx`（合并状态文字与同步图标为唯一一体式轻按钮，支持同步异常反馈）
- `src/App.tsx`（透传 `syncing={syncing || syncingFolder}` 与 `syncNotice={syncNotice}` 至 `AppHeader`）

### 5. 给施工 AI 的可直接复制指令
> 请严格参照本规格书第 1–4 节及仓库根目录 `GEMINI.md` 施工，完整 Prompt 见本次架构师对话输出《AI Studio 施工专用 Prompt》。

---

## 功能规格书：鸿蒙端齐平桌面端会话串（最新在上）+ 两项遗留排雷优化 (HarmonyOS Threading Parity & Two Polish Fixes Spec)

> **制定日期**：2026-12-29
> **架构基线**：`a9d592c`
> **涉及平台**：统一 Rust 核心层 `crates/linenmail-core`（1 处核心排雷修复 + 单测）+ 鸿蒙原生端 `harmony/`（零 SQLite Schema 变更，零新增 IPC/N-API 命令，主仓 `src/` 零改动）

---

### 1. 本次解决的 3 项核心目标

1. **【Rust 排雷修复】历史信头加载命中跨文件夹移动规则导致 `remote_uid` 置空**：
   - 源码实证：`crates/linenmail-core/src/mail_protocol.rs:1203-1240` 的 `fetch_and_store_headers_uids` 仅拉取历史信头（尚未下载正文）。若收件箱过滤规则命中了「自动移入 `imap:*` 文件夹」，当前逻辑会将 `mail.remote_uid` 置空并执行 IMAP `UID COPY + \Deleted`，导致该条记录落入目标文件夹后**永久失去 `remote_uid`、无法按需水合正文**。
2. **【鸿蒙体验补齐】详情页按需水合历史邮件时的轻量加载提示**：
   - 源码实证：`harmony/entry/src/main/ets/view/EmailDetailView.ets:1370-1392` 打开刚用极速信头拉回的历史邮件时（`paragraphs.length === 0 && bodyHtml === ''`），后台拉取完整正文与附件的 0.5–1.5 秒期间正文区暂时纯空白，缺少加载态反馈。
3. **【鸿蒙能力齐平】落地与桌面端 100% 同源的「会话串聚合阅读模式（最新在上）」**：
   - 鸿蒙端 `SystemSettingsView.ets:775` 早已具备「会话串阅读模式」开关且 `EmailItem` 已完整映射 `messageId / inReplyTo / references`，但 `InboxView.ets` 与 `EmailDetailView.ets` 尚未接入会话聚合与倒序往来时间线，导致开启开关后视图无变化。

---

### 2. 全链路详细改造方案

#### 模块一：Rust 核心层 — 保护未水合历史信头邮件的 `remote_uid`（`crates/linenmail-core/src/mail_protocol.rs`）
1. **修复 `fetch_and_store_headers_uids`（约第 1203–1240 行）**：
   - 历史信头记录在按需水合前尚未下载正文，**严禁在信头阶段触发跨 IMAP 文件夹移动并清空 `remote_uid`**！
   - 调用 `let outcome = db.evaluate_incoming_email(&mut mail);` 后：
     - 黑名单拦截（`if outcome.blocked { continue; }`）、自动贴个人标签、自动标星、自动已读、自动归档等无损元数据规则均正常生效；
     - 若规则把 `mail.folder` 改成了与原 `folder_key` 不同的 `imap:*` 目标文件夹，**原地恢复 `mail.folder = folder_key.to_string()`，严禁清空 `mail.remote_uid`，并移除 `fetch_and_store_headers_uids` 中的 `pending_imap_moves` 与 `UID COPY / EXPUNGE` 代码块**（日常实时收信 `fetch_and_store_uids` 拉取完整正文后的自动移动 100% 保持不变）。
2. **补充单元测试（`crates/linenmail-core/src/mail_protocol.rs`）**：
   - 新增单测验证辅助逻辑或纯规则防护（例如抽取 `sanitize_header_only_rule_folder(mail: &mut EmailItem, original_folder_key: &str)`），断言历史信头邮件命中 `imap:*` 移动规则后 `mail.folder` 保持 `original_folder_key` 且 `mail.remote_uid` 保持 `Some(uid)` 不被置空。

#### 模块二：鸿蒙端按需水合加载态闭环（`harmony/entry/src/main/ets/`）
1. **补充 `remoteUid` 字段映射（`model/LinenModels.ets` + `service/LinenDtoMapper.ets`）**：
   - `EmailSeed` 新增 `remoteUid?: number;`，`EmailItem` 新增 `remoteUid: number = 0;`（构造函数赋 `seed.remoteUid ?? 0`）；
   - `LinenDtoMapper.ets::mapEmailFromDto` 补齐 `remoteUid: dto.remoteUid ?? 0`。
2. **详情页水合加载提示（`view/EmailDetailView.ets`）**：
   - 新增 `@Local hydratingBody: boolean = false;`（`resetDetailState` 中重置为 `false`）；
   - `fetchHtmlForCurrentEmail()` 中：当目标邮件存在且 `item.paragraphs.length === 0 && item.bodyHtml.trim().length === 0 && item.remoteUid > 0` 时置 `this.hydratingBody = true`，异步拉取结束（`then / catch` 且校验 `this.detailEmailId === targetId && this.requestEpoch === epoch`）后置 `this.hydratingBody = false`；
   - 正文渲染区当 `!this.hasHtmlBody && this.hydratingBody && item.paragraphs.length === 0` 时，展示清爽柔和的加载状态行：
     ```ts
     Row({ space: 8 }) {
       LoadingProgress().width(18).height(18).color(LinenColors.primary)
       Text('正在加载完整邮件正文与附件…')
         .fontSize(13)
         .fontColor(LinenColors.onSurfaceVariant)
     }
     .padding({ top: 12, bottom: 12 })
     ```

#### 模块三：鸿蒙原生端「会话串聚合阅读模式（最新在上）」（`harmony/entry/src/main/ets/`）
> **ArkTS 强类型铁律**：全量使用显式 `class` / `interface` / `Map<K, V>` / `Set<T>`，**严禁 `any` / `unknown` / 无类型对象字面量索引**，严禁 `ListItem() { Blank() }`！

1. **新增纯 ArkTS 会话聚合引擎 `harmony/entry/src/main/ets/common/EmailThreading.ets`**（与主仓 `src/utils/emailThreading.ts` 算法 100% 对齐）：
   - 导出 `EmailThreadGroup` 类：
     - `threadId: string`
     - `messages: EmailItem[]`（底层时间升序：旧 → 新）
     - `orderedMessages: EmailItem[]`（视图倒序：**新 → 旧**，最新一封固定索引 `0`，与桌面端方案 A 一致）
     - `latestMessage: EmailItem`
     - `displayMessage: EmailItem`
     - `messageCount: number`
     - `unreadCount: number`
     - `hasUnread: boolean`
     - `hasStarred: boolean`
     - `hasAttachment: boolean`
     - `subject: string`
     - `participantSummary: string`（如 `胡本华、朱宏亮` 或 `林晨曦、我`）
     - `sortTimestampMs: number`
   - 实现 `normalizeMessageId`、`normalizeThreadSubject`（剥离 `Re:/Fwd:/回复：/转发：/[外部邮件]`，屏蔽泛化短主题）与并查集（Union-Find）聚合函数 `buildEmailThreads(visibleEmails, allScopedEmails, ownEmailsLower, sentFolderKeys): EmailThreadGroup[]`：
     - 优先按 `messageId` / `inReplyTo` / `references` 精确串联（涵盖收件箱 + 已发送往来）；
     - 无协议头时保守采用 30 天时间窗内同规范化主题合并；
     - 同一会话内按 `timestampMs` 升序排列形成 `messages`，派生倒序 `orderedMessages`；外部会话列表按 `sortTimestampMs` 降序排列。
   - 导出辅助函数 `findThreadForEmail(emailId, allScopedEmails, ownEmailsLower, sentFolderKeys): EmailThreadGroup | null`。
2. **`LinenStore.ets` 扩展会话查询与批量已读**：
   - 新增 `getOwnEmailsLower(): Set<string>` 与 `getSentFolderKeys(): Set<string>`；
   - 新增 `getScopedAllEmails(): EmailItem[]`（当前选定账户下排除回收站与垃圾箱的全部邮件，用于跨收件箱/已发送串联）；
   - 新增 `getVisibleThreads(visibleEmails: EmailItem[]): EmailThreadGroup[]` 与 `getThreadForEmail(emailId: string): EmailThreadGroup | null`；
   - 新增 `markEmailsReadBatch(emailIds: string[]): void`（批量将指定未读邮件标记为已读并触发原生同步）。
3. **鸿蒙 `InboxView.ets` 列表支持会话串聚合**：
   - 定义 `get threadingActive(): boolean`：当 `this.store.profile.conversationThreading && this.store.activeFolder !== 'trash' && this.store.activeFolder !== 'junk'` 时开启；
   - `EmailListRow` 新增可选参数 `@Param threadCount: number = 1`、`@Param threadParticipantSummary: string = ''`、`@Param threadSubject: string = ''`、`@Param threadUnread: boolean = false`、`@Param threadHasAttachment: boolean = false`：
     - 当 `threadCount >= 2` 时，发件人行展示 `threadParticipantSummary` + 暖棕数字微徽章 `threadCount`（`LinenRadii.badge`、`backgroundColor(LinenColors.surfaceHigh)`、`fontColor(LinenColors.primary)`），标题行展示 `threadSubject`；
   - 开启 `threadingActive` 时，`List` 渲染 `this.visibleThreads`（每条绑定 `thread.displayMessage` 与聚合元信息），点击某条多封会话行时先将组内其余未读邮件调用 `this.store.markEmailsReadBatch(...)` 一并标为已读，再跳转 `onOpenEmail(thread.latestMessage.id)`；
   - 关闭「会话串阅读模式」时 100% 沿用现有扁平单封列表，零回归。
4. **鸿蒙 `EmailDetailView.ets` 落地「倒序（最新在上）多封会话串阅读体验」**：
   - 新增会话状态：
     - `@Local expandedIds: string[] = [];`（ArkUI V2 `@Local` 数组追踪最稳健，零 `Map` 响应性坑！切换邮件时默认仅包含 `[latestMessage.id]` 以及组内未读邮件 ID）；
     - `@Local hydratingCardId: string = '';`（记录正在按需水合的展开历史卡片 ID）；
   - 计算属性 `get activeThread(): EmailThreadGroup | null` 与 `get isMultiThreadView(): boolean`（`this.store.profile.conversationThreading && activeThread !== null && activeThread.messageCount >= 2`）；
   - **当 `isMultiThreadView === true` 时**：
     - 主题标题下方展示紧凑会话信息行：`共 N 封往来` 微徽章 + 右侧轻按钮 **`全部展开` / `仅保留最新`**；
     - **顶部最新一封（`thread.orderedMessages[0]`）**：完整呈现发件人头、附件条与现有 `ArkWeb` 单轨富文本沙箱（保证全页**最多仅存在 1 个 `Web` 组件实例**，绝对避免多 WebView 内存暴涨与滚动卡顿！）；
     - **下方其余历史往来（`thread.orderedMessages[1..n]`，严格倒序如 `12月02日 → 11月25日`）**：
       - **折叠态**：一行紧凑暖纸轻卡（`LinenColors.surfaceLow`、`LinenRadii.button`），显示小头像、发件人（若自己发出显示 `我发出` 微标）、单行摘要、附件/标星图标与短时间；点击切换展开；
       - **展开态**：纯白暖框卡片（`LinenColors.surfaceLowest`、`LinenRadii.card`），顶部点击可收起（右上角附轻量「回复」图标直接针对该封历史邮件回复），下方渲染附件卡 + 原生正文段落（若该历史邮件尚未水合 `paragraphs.length === 0 && remoteUid > 0`，展开瞬间自动调用 `store.fetchEmailHtmlNative(msg.id)` 并展示 `LoadingProgress` + `正在加载正文…`）；
     - 底部悬浮回复岛（回复 / 回复全部 / 转发 / 快捷回复）默认针对顶部最新一封 `thread.latestMessage`。
   - **当 `isMultiThreadView === false`（单封邮件或关闭会话串模式）时**：100% 沿用现有单封阅读界面，零回归。

---

### 3. QA 排雷与验收清单
1. **Rust 单测与零 Panic 红线**：`cargo test --manifest-path crates/linenmail-core/Cargo.toml` 全部通过（含新增历史信头防移动置空单测），`cargo test --manifest-path src-tauri/Cargo.toml --lib` 全绿，零新增 `.unwrap()` / `.expect()`。
2. **鸿蒙 ArkTS 零错误零警告**：`hvigorw clean --no-daemon && hvigorw assembleHap --mode module -p product=default -p buildMode=release --no-daemon` 全部 tasks `BUILD SUCCESSFUL`，**0 ArkTS Error、0 ArkTS Warning**。
3. **ArkWeb 性能红线**：多封会话全部展开时，整页严格仅存在 1 个 `Web` 沙箱实例（仅用于顶部最新一封），历史展开卡片采用原生 ArkUI 文本与附件列表，滑动 60fps 丝滑无 OOM。
4. **验收后同步 `.so`**：本次涉及 `crates/linenmail-core` 改动，验收 `[PASS]` 后在本机重编最新 `harmony/entry/libs/arm64-v8a/liblinenmail_ohos.so` 给鸿蒙真机使用。

---

### 4. 改动文件范围
- `crates/linenmail-core/src/mail_protocol.rs`（历史信头加载跳过自动跨文件夹移动，防止清空 `remote_uid` + 补单测）
- `harmony/entry/src/main/ets/model/LinenModels.ets`（`EmailSeed` / `EmailItem` 新增 `remoteUid`）
- `harmony/entry/src/main/ets/service/LinenDtoMapper.ets`（映射 `remoteUid`）
- `harmony/entry/src/main/ets/common/EmailThreading.ets`（新增：纯 ArkTS RFC 5322 会话聚合引擎与倒序 `orderedMessages`）
- `harmony/entry/src/main/ets/store/LinenStore.ets`（新增会话查询、`getOwnEmailsLower`、`getSentFolderKeys`、`markEmailsReadBatch`）
- `harmony/entry/src/main/ets/view/InboxView.ets`（接入 `conversationThreading` 会话串聚合列表与计数徽章）
- `harmony/entry/src/main/ets/view/EmailDetailView.ets`（补齐按需水合 `LoadingProgress` 加载提示 + 落地「最新在上」多封会话串折叠/展开阅读体验）

### 5. 给施工 AI 的可直接复制指令
> 请严格参照本规格书第 1–4 节及仓库根目录 `GEMINI.md` 施工，完整 Prompt 见本次架构师对话输出《AI Studio 施工专用 Prompt》。

---

## 功能规格书：列表批量多选操作、文件夹一键全部已读与自定义文件夹整体收起 (Batch Actions, Mark-Folder-Read & Collapsible Custom Folders Spec)

> **制定日期**：2026-12-29
> **架构基线**：`b8428bc`
> **交付节奏**：分两批稳健落地——**Batch 1（本次施工）**：统一 Rust 核心批量引擎 + Tauri / OHOS 双壳命令暴露 + 主仓（PC 桌面端 + Android 移动端）完整功能；**Batch 2（后续齐平）**：鸿蒙原生端（`harmony/`）直连 Batch 1 已暴露的 N-API 补齐同源交互。

---

### 1. 真实办公场景痛点与架构防踩坑红线

1. **千封未读通知清理低效**：企业邮箱中 `jenkins`、`禅道bug` 等文件夹常有数百至上千封未读邮件，逐封点击已读/移动/删除耗时极高。
2. **自定义文件夹过多挤占「个人标签」视野**：当用户拥有 9+ 个自定义文件夹时，左侧栏展开态被一长串文件夹占满，下方的「个人标签」被挤出可视区，且收起态也会排满一长列相同文件夹图标。
3. **协议层防雪崩铁律**：
   - **严禁前端循环逐封调用单条 IPC**（1,000 封会触发 1,000 次 IMAP TLS 建连并遭企业邮限流）；
   - 所有批量操作与文件夹全部已读必须在 Rust 核心层 **单 SQLite 事务落盘 + 按 `(account_id, mailbox_name)` 聚合为单次 IMAP 会话、`chunks(200)` 批量发送 `UID STORE` / `UID COPY`**！

---

### 2. Batch 1 详细改造方案（Rust 核心 + 双壳桥接 + 主仓 PC/Android）

#### 模块一：统一 Rust 核心批量引擎与双壳命令暴露（零 SQLite Schema 变更）
1. **协议层新增 2 个高效批量方法（`crates/linenmail-core/src/mail_protocol.rs`）**：
   - **`sync_flags_batch_to_imap_blocking(rec: &AccountSecretRecord, items: &[(u32, String)], add_flags: &[&str], remove_flags: &[&str]) -> Result<(), String>`**：
     - 将 `items` 按 `mailbox_name` 分组，单次登录 IMAP 会话；对每个文件夹内去重后的 UID 按 **`chunks(200)`** 拼接逗号分隔 `uid_set`，分别执行 `session.uid_store(&uid_set, format!("+FLAGS.SILENT ({})", ...))` 与 `-FLAGS.SILENT (...)`；退出前 `session.logout()`。
   - **`mark_mailbox_all_read_blocking(rec: &AccountSecretRecord, mailbox_name: &str) -> Result<usize, String>`**：
     - 单次登录 IMAP 并 `session.select(mailbox_name)`；
     - 优先执行 `session.uid_search("UNSEEN")` 获取全部未读 UID：若非空，按 `chunks(200)` 执行 `session.uid_store(&uid_set, "+FLAGS.SILENT (\\Seen)")` 并返回标记数量；
     - 若部分老旧/企业 IMAP 服务器对 `UID SEARCH UNSEEN` 返回报错，降级兜底执行 `session.store("1:*", "+FLAGS.SILENT (\\Seen)")`（确保连本地尚未拉取的云端未读也全部置为已读！）。
2. **数据库层单事务批量更新（`crates/linenmail-core/src/db.rs`）**：
   - **`mark_folder_all_read_local(&self, folder_key: &str, account_id: Option<&str>) -> Result<usize, String>`**：
     - 单事务将匹配 `folder_key`（及可选 `account_id`）的 `emails` 行 `unread = 0`（注意 `inbox` 时限定 `archived = 0`；`archive` 时同时涵盖 `archived = 1 OR folder = 'archive'`）；若为 `imap:*` 文件夹或账户下对应 `imap_folders` 映射，同步将 `imap_folders.unread_count = 0`；返回实际由未读变为已读的行数。
   - **`collect_email_remote_refs(&self, email_ids: &[String]) -> Result<Vec<(String, String, Option<(String, u32, String)>)>, String>`**：批量查出每封邮件的 `(email_id, current_folder, Option<(account_id, remote_uid, mailbox_name)>)`，供引擎层按账户聚合云端同步。
   - **`batch_update_emails_local(&self, email_ids: &[String], action: &str, value: Option<&str>) -> Result<usize, String>`**：
     - 单事务内按 `action` 执行本地更新：
       - `"mark_read"` → `unread = 0`
       - `"mark_unread"` → `unread = 1`
       - `"archive"` → `archived = 1, folder = 'archive'`
       - `"move_folder"` → 更新 `folder = target`（若 `target == "inbox"` 则 `archived = 0`，若 `target == "archive"` 则 `archived = 1`；若移动涉及远端变化且跨箱，按需清理旧 `remote_uid` 或保持一致）
       - `"set_tag"` → `tag = value.unwrap_or("")`
       - `"delete"` → 已在回收站的物理删除（含关联附件清理），非回收站的移入 `trash`（`archived = 0, folder = 'trash'`）
     - 同步重算受影响 `imap_folders.unread_count`（或由既有计数查询兜底）。
3. **引擎层暴露 2 个统一异步接口（`crates/linenmail-core/src/engine.rs`）**：
   - **`pub async fn mark_folder_all_read(&self, folder_key: String, account_id: Option<String>) -> Result<usize, String>`**：
     - 先在单事务更新本地数据库并收集需要同步的 `(AccountSecretRecord, mailbox_name)` 列表（解析 `inbox` → `"INBOX"`、`imap:*` → `imap_folders.raw_name`、`sent/archive/trash/junk` → 对应映射 `raw_name`）；
     - 在 `tokio::task::spawn_blocking` 中逐账户/箱调用 `mark_mailbox_all_read_blocking`（单账户网络异常仅记录 stderr 不阻塞其余账户，绝不回滚本地已读）。
   - **`pub async fn batch_operate_emails(&self, email_ids: Vec<String>, action: String, value: Option<String>) -> Result<usize, String>`**：
     - 校验 `action` 白名单（`mark_read` / `mark_unread` / `archive` / `delete` / `move_folder` / `set_tag`），空数组直接返回 `Ok(0)`；
     - 先收集远端引用、执行本地单事务更新，再将远端 IMAP 同步按 `account_id` 聚合并在 `spawn_blocking` 中复用既有 `move_emails_to_folder_batch_blocking`、`expunge_emails_batch_blocking` 与新增 `sync_flags_batch_to_imap_blocking` 一次性批量同步云端！
   - **单元测试（`crates/linenmail-core/src/db.rs`）**：补充至少 2 个单测，覆盖 `mark_folder_all_read_local` 与 `batch_update_emails_local`（已读/贴标/归档/移入文件夹/软删与回收站硬删），严禁 `.unwrap()` / `.expect()`。
4. **双壳薄层同步注册**：
   - Tauri：`src-tauri/src/commands.rs` 新增 `mark_folder_all_read` 与 `batch_operate_emails`，并在 `src-tauri/src/lib.rs` 的 `invoke_handler!` 注册；
   - 鸿蒙 N-API：`crates/linenmail-ohos/src/lib.rs` 同步新增 `#[napi] pub async fn mark_folder_all_read(...)` 与 `#[napi] pub async fn batch_operate_emails(...)`（为 Batch 2 鸿蒙端铺平原生桥接）。

#### 模块二：自定义文件夹整体收起/展开（`src/components/MailFolderStrip.tsx`）
1. **新增持久化折叠状态**：
   - `const CUSTOM_FOLDERS_COLLAPSED_KEY = 'linenmail_custom_folders_collapsed_v1';`
   - 新增状态 `customFoldersCollapsed`（初始化读 `localStorage`，默认 `false`），切换时持久化写回。
2. **展开态侧栏 & 移动端抽屉分组标题升级为可点击折叠栏**：
   - 将原静态「自定义文件夹 + 数量」标题（约第 470 行）改为整行可点击 `<button type="button" aria-expanded={!isCustomCollapsed}>`：
     - 左侧：折叠箭头图标（收起 `chevron_right` / 展开 `expand_more`，`16px`）+ `自定义文件夹`；
     - 右侧：若处于收起态且全部自定义文件夹总未读数 `customFoldersTotalUnread > 0`，显示紧凑柔和青碧未读总计徽章（`rounded-md bg-light-secondary-container text-light-on-secondary-container font-mono text-[11px]`）+ 文件夹数量 `9`；
   - **智能防迷失联动**：当用户输入了文件夹筛选关键词（`normalizedFilter.length > 0`）时，自动强制视为展开以呈现搜索命中结果；点击收起后仅隐藏自定义文件夹列表，下方「个人标签」立刻上移露出。
3. **收起态窄图标列（`isCompactRail === true`）同样支持一键收起自定义文件夹图标**：
   - 在收起态系统文件夹与自定义文件夹之间（原 `w-6 h-px` 分割线处），放置一颗紧凑的 `w-10 h-7 rounded-lg` 折叠图标钮（`unfold_more` / `unfold_less` 或 `folder_open`，悬停 `title` 提示 `展开/收起 N 个自定义文件夹`；收起且含未读时右上角显示 2×2 青碧小圆点），避免 9 个相同的 📁 图标把窄侧栏拉得过长！

#### 模块三：列表批量多选操作 + 文件夹「一键全部已读」（`src/services/mailService.ts` + `src/App.tsx` + `src/views/MainInboxView.tsx`）
1. **服务层封装（`src/services/mailService.ts`）**：
   - 新增 `markFolderAllRead(folderKey: string, accountId?: string | null): Promise<number>` 与 `batchOperateEmails(emailIds: string[], action: BatchEmailAction, value?: string | null): Promise<number>`（定义强类型 `BatchEmailAction = 'mark_read' | 'mark_unread' | 'archive' | 'delete' | 'move_folder' | 'set_tag'`，非桌面/Web 预览优雅兜底返回本地数量）。
2. **状态与乐观更新（`src/App.tsx`）**：
   - 新增 `handleMarkFolderAllRead(folderKey: MailFolder)` 与 `handleBatchOperateEmails(emailIds: string[], action: BatchEmailAction, value?: string | null)`：
     - 先乐观更新本地 React `emails` 与 `imapFolders` 未读计数，即时零延迟反馈；
     - 在桌面/Android 原生端调用 `mailService` 对应批量命令，完成后静默 `refreshFromSqlite()` 校准最终态并弹出简洁 `syncNotice`（如「已将 28 封邮件标为已读」「已将「jenkins」全部标为已读」）。
3. **克制优雅的批量多选与「全部已读」交互（`src/views/MainInboxView.tsx`）**：
   - **进入多选模式（默认 0 视觉噪音）**：
     - 桌面端：筛选栏最右侧新增一颗极轻 `checklist` 图标钮（`title="批量选择"`）；同时每个邮件行在 `md:` 下支持 **hover 头像位置无缝切换为勾选框**（点击勾选直接进入多选模式；多选态下整行点击切换选中，支持 `Shift + 点击` 连续区间勾选、`Esc` 键一键退出多选）；
     - 移动端（`< md`）：支持长按邮件行（500ms 且手指位移 `< 10px`，组件卸载清理 timer）或点击顶部多选入口进入多选模式，并接入 `useMobileBackHandler(selectionMode, clearSelection)` 支持系统返回键退出多选；
     - **切文件夹 / 切账户 / 搜索变化时自动清空选中态并退出多选**（防跨文件夹误删！）；
     - **会话串模式精准展开 ID**：勾选一条多封会话行时，操作对象为该会话内全部邮件 ID（UI 按已选会话/邮件条数清晰计数）。
   - **批量操作工具栏（仅在 `selectionMode === true` 时替换筛选栏出现，严格零药丸 `8px/12px` 微圆角）**：
     - 左侧：全选当前列表勾选框 + `已选 N 封`；右侧：`取消`；
     - 操作按钮栏（柔和浅暖底 `rounded-xl`）：**标为已读**、`标为未读`、`移动`（下拉选择收件箱或任意自定义文件夹）、`标签`（下拉选择个人标签或清除标签）、`归档`、`删除`（回收站内点击删除弹二次确认防误清空）。
   - **文件夹「一键全部已读」入口**：
     - 当当前文件夹非草稿箱且存在未读邮件（或为自定义文件夹 `activeImapFolder?.unreadCount > 0` / 本地 `folderUnreadCount > 0`）时，在筛选栏右侧（多选按钮旁）展示一颗轻巧图标钮 **`done_all`**（`title="将当前文件夹全部标为已读"`）；
     - 点击弹出轻量确认条/确认框（「将「当前文件夹名」全部未读邮件（含云端未读）标为已读？」），确认后触发 `onMarkFolderAllRead`。

---

### 3. QA 排雷与验收清单
1. **Rust 单测 & 零 Panic**：`cargo test --manifest-path crates/linenmail-core/Cargo.toml` 全绿（含新增批量操作与文件夹全部已读单测）；`cargo test --manifest-path src-tauri/Cargo.toml --lib` 全绿；`cargo check --manifest-path crates/linenmail-ohos/Cargo.toml`（或宿主 check）无语法错误；零 `.unwrap()` / `.expect()`。
2. **协议健壮性**：批量操作超过 200 封时自动分片 `UID STORE`，单账户离线或超时不导致其余账户或本地事务失败。
3. **防误操作守卫**：切换文件夹/账户/筛选立即清空多选集合；回收站批量删除与文件夹「全部标为已读」均带二次确认；长按定时器在组件卸载时清理无泄漏。
4. **前端全绿构建**：`fnm exec --using=22 cmd /c "npx tsc --noEmit && npm run build"` 退出码 `0`。

---

### 4. Batch 1 改动文件范围
- `crates/linenmail-core/src/mail_protocol.rs`（新增 `sync_flags_batch_to_imap_blocking` 与 `mark_mailbox_all_read_blocking`）
- `crates/linenmail-core/src/db.rs`（新增 `mark_folder_all_read_local`、`collect_email_remote_refs`、`batch_update_emails_local` + 单元测试）
- `crates/linenmail-core/src/engine.rs`（新增 `mark_folder_all_read` 与 `batch_operate_emails`）
- `src-tauri/src/commands.rs` + `src-tauri/src/lib.rs`（暴露并注册 2 个新 Tauri Command）
- `crates/linenmail-ohos/src/lib.rs`（同步暴露 2 个新 N-API 异步方法，供 Batch 2 鸿蒙端调用）
- `src/types/mail.ts` + `src/services/mailService.ts`（新增 `BatchEmailAction` 与批量调用封装）
- `src/components/MailFolderStrip.tsx`（自定义文件夹整体收起/展开 + 持久化记忆 + 折叠态未读汇总徽章 + 收起态窄列折叠支持）
- `src/App.tsx` + `src/views/MainInboxView.tsx`（批量多选模式、`Shift` 连选、移动端长按多选、批量操作条与文件夹「一键全部已读」）

### 5. 给施工 AI 的可直接复制指令
> 请严格参照本规格书 Batch 1（第 1–4 节）及仓库根目录 `GEMINI.md` 施工，完整 Prompt 见本次架构师对话输出《AI Studio 施工专用 Prompt》。

---

## 功能规格书（Batch 2）：鸿蒙原生端齐平列表批量多选、文件夹一键全部已读与自定义文件夹整体收起 (HarmonyOS Batch Actions, Mark-Folder-Read & Collapsible Custom Folders Spec)

> **制定日期**：2026-12-29
> **架构基线**：`0d80c65`（Batch 1 Rust 统一引擎与 OHOS N-API `markFolderAllRead` / `batchOperateEmails` 已编译就绪并落盘 `liblinenmail_ohos.so`）
> **涉及平台**：纯鸿蒙原生端 `harmony/`（零 Rust / SQLite / 主仓 `src/` 改动；严守 ArkTS V2 强类型：零 `any`/`unknown`、零对象字面量索引、严禁 `ListItem() { Blank() }`）

---

### 1. 本批目标（三端 100% 能力齐平）

在零改动 Rust 核心的前提下，直接对接 Batch 1 已导出的 `markFolderAllRead` 与 `batchOperateEmails` N-API 接口，在鸿蒙原生端完整落地与 PC/Android 同源的三大效率能力：
1. **自定义云端文件夹整体收起/展开**（折叠态展示总未读数青碧徽章）；
2. **当前文件夹「一键全部已读」**（带二次确认底栏抽屉，本地+云端一秒清零）；
3. **邮件列表批量多选操作**（顶栏 `checklist` 按钮或长按邮件行进入多选，支持会话串整组打包、底部悬浮批量操作岛与系统侧滑返回优先退出多选）。

---

### 2. 精确改造明细（纯 `harmony/` 目录）

#### 一、补齐 N-API 类型声明、原生桥接与 Store 方法
1. **`harmony/entry/src/main/cpp/types/liblinenmail_ohos/index.d.ts`**：
   - 在第 6 节（`emptyTrash` 下方）补齐 2 条与 `crates/linenmail-ohos/dist/index.d.ts` 严格一致的声明：
     ```ts
     export const markFolderAllRead: (
       folderKey: string,
       accountId?: string | null
     ) => Promise<number>;
     export const batchOperateEmails: (
       emailIds: string[],
       action: string,
       value?: string | null
     ) => Promise<number>;
     ```
2. **`harmony/entry/src/main/ets/service/LinenNativeBridge.ets`**：
   - 新增 `static async markFolderAllRead(folderKey: string, accountId?: string): Promise<number>`；
   - 新增 `static async batchOperateEmails(emailIds: string[], action: string, value?: string | null): Promise<number>`。
3. **`harmony/entry/src/main/ets/store/LinenStore.ets`**：
   - 新增 `@Trace customFoldersCollapsed: boolean = false;` 与 `toggleCustomFoldersCollapsed(): void`；
   - 新增 `async markFolderAllReadNative(folderKey: string, accountId: string, folderLabel: string): Promise<string>`：
     - 先乐观将本地匹配该文件夹（含 `inbox` / `archive` / `sent` / `trash` / `junk` / `imap:*`）及账户范围的未读邮件 `unread = false`；
     - 若 `this.nativeReady`，调用 `LinenNativeBridge.markFolderAllRead(folderKey, accountId === 'all' ? undefined : accountId)` 并 `await this.reloadWorkspace()` 校准；
     - 返回清爽提示文案如 `已将「${folderLabel}」全部标为已读`。
   - 新增 `async batchOperateEmailsNative(emailIds: string[], action: string, value?: string | null, targetLabel?: string): Promise<string>`：
     - 对 `emailIds` 去重判空；先做轻量本地乐观更新（支持 `mark_read` / `mark_unread` / `archive` / `delete` / `move_folder` / `set_tag`）；
     - 若 `this.nativeReady`，调用 `LinenNativeBridge.batchOperateEmails(uniqueIds, action, value ?? null)` 并 `await this.reloadWorkspace()` 校准（异常时 `reloadWorkspace` 回滚并返回清晰错误提示）；
     - 返回对应操作结果文案（如 `已将 N 封邮件标为已读`、`已将 N 封邮件移入「xxx」`、`已彻底删除 N 封邮件`）。

#### 二、补齐 2 枚极简单色矢量图标
- 新增 `harmony/entry/src/main/resources/base/media/ic_done_all.svg`（双勾图标）与 `ic_checklist.svg`（多选清单图标），严格 24×24 单色描边（`stroke="#000000" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"`）；
- 在 `harmony/entry/src/main/ets/common/LinenIcon.ets` 注册 `doneAll` 与 `checklist` 分支。

#### 三、鸿蒙收件箱落地三项交互（`harmony/entry/src/main/ets/view/InboxView.ets` + `pages/Index.ets`）
1. **自定义云端文件夹整体收起/展开（`workspaceSheetContent`）**：
   - 将原静态 `Text('自定义云端文件夹')` 升级为整行可点击折叠标题行（左侧 `chevronRight` / `chevronDown` + `自定义云端文件夹`，右侧折叠时若存在未读显示青碧柔底未读汇总微徽章 `#E4F4F1` / `#005A52` + 文件夹总数 `this.customImapFolders.length`），点击调用 `this.store.toggleCustomFoldersCollapsed()`；
   - 仅当 `!this.store.customFoldersCollapsed` 时渲染自定义文件夹 `ForEach` 列表；文件夹行右侧优先高亮展示 `folderItem.unreadCount`（青碧微徽章），无未读时再展示 `folderItem.emailCount`。
2. **文件夹「一键全部已读」（带二次确认抽屉）**：
   - 计算属性 `get canMarkFolderAllRead(): boolean`：非搜索态且非草稿箱且（`this.folderUnread > 0` 或当前自定义文件夹 `unreadCount > 0`）；
   - 顶栏右侧操作区（`search` 按钮左侧，`!this.selectionMode` 时）新增 `doneAll`（全部标为已读）与 `checklist`（批量选择，当列表非空时显示）图标钮；
   - 点击 `doneAll` 打开底栏确认抽屉 `sheetMode = 'confirmMarkAllRead'`，展示「确认将「当前文件夹名」全部未读邮件（含云端未读）标为已读？」，确认后调用 `store.markFolderAllReadNative(...)` 并弹出 `showLinenToast`。
3. **列表批量多选与底部悬浮批量操作岛**：
   - 状态（使用 ArkUI V2 响应式数组确保重绘零丢失）：
     - `@Local selectionMode: boolean = false;`
     - `@Local selectedRowKeys: string[] = [];`
     - `@Local batchBusy: boolean = false;`
     - `@Local markingAllRead: boolean = false;`
   - **进入/退出与安全守卫**：
     - 点击顶栏 `checklist` 进入多选，或在列表项上通过 `.gesture(LongPressGesture({ repeat: false, duration: 480 }).onAction(() => { ... }))` 长按直接进入多选并勾选当前项；
     - 进入多选时调用 `this.store.setHideBottomDock(true)` 隐藏主底部悬浮导航栏与悬浮写信 FAB / 回顶部按钮；退出多选（点取消 / 操作完成 / 切换文件夹 / 切换账户 / 切筛选 / 开搜索 / `aboutToDisappear`）统一调用 `clearSelection()` 清空 `selectedRowKeys` 并恢复 `this.store.setHideBottomDock(false)`；
     - **系统侧滑返回优先退出多选**：在 `InboxView` 新增 `@Event onRegisterBackHandler: (handler: (() => boolean) | null) => void`，在 `pages/Index.ets` 中接入 `activeTab === 0` 的 `inboxBackHandler`（多选开启或抽屉打开时侧滑返回先关闭抽屉/退出多选，返回 `true` 拦截退出桌面！）。
   - **会话串兼容**：
     - 多选模式下勾选一条多封会话（`thread.threadId`）时，`getSelectedEmailIds()` 自动收集组内全部 `thread.messages` 的 `id` 去重提交，状态栏清晰展示 `已选 N 封`（若含多封会话可附 `· M 组`）。
   - **UI 呈现（严格零文字药丸，`LinenRadii.button` 12vp / `LinenRadii.chip` 8vp）**：
     - `EmailListRow` 新增 `@Param selectionMode: boolean = false` 与 `@Param rowSelected: boolean = false`：多选态下左侧 42vp 头像区切换为 22×22 圆角方形勾选框（选中态暖棕 `#903F00` + 白色 `check` 图标，整行 `#FFF1EB` 浅暖底高亮），轻点整行切换选中，隐藏右侧 `more` 按钮并禁用左滑手势；
     - 多选态下顶栏 Tier 2 切换为清爽选择头（`全选` 勾选框 + `已选 N 封` + 右侧 `取消` 轻按钮）；
     - 底部贴合安全区（`padding({ left: 14, right: 14, bottom: this.store.bottomSafeAreaVp + 8 })`）浮现暖白磨砂批量操作岛（`LinenRadii.floatingBar`，`#E6FFFFFF` + `BlurStyle.Thin`），均分 6 项紧凑图标+标签按钮：**已读**（`check`）、**未读**（`mail`）、**移动**（`folder`，弹出 `sheetMode = 'batchMove'` 抽屉选收件箱或自定义文件夹）、**标签**（`tag`，弹出 `sheetMode = 'batchTag'` 抽屉选个人标签或清除标签）、**归档**（`archive`）、**删除**（`trash`，回收站内先弹 `sheetMode = 'confirmBatchDelete'` 二次确认）。

---

### 3. QA 排雷与验收清单
1. **鸿蒙 Release 零错误零警告**：`hvigorw clean --no-daemon && hvigorw assembleHap --mode module -p product=default -p buildMode=release --no-daemon` 全部 tasks `BUILD SUCCESSFUL`，**0 ArkTS Error、0 ArkTS Warning**。
2. **底栏与返回手势无冲突**：多选开启时底部主 Dock、写信 FAB、回顶按钮均自动隐藏，底部批量操作岛零重叠；侧滑返回优先关闭抽屉或退出多选，且切到其他 Tab 或返回后 `hideBottomDock` 必恢复 `false`。
3. **无回归边界**：Rust 核心、SQLite 与主仓 `src/` 零改动；关闭多选后点击邮件、会话串折叠展开、左滑已读与极速历史加载均保持原样。

---

### 4. Batch 2 改动文件范围（纯 `harmony/` 目录）
- `harmony/entry/src/main/cpp/types/liblinenmail_ohos/index.d.ts`（补齐 `markFolderAllRead` / `batchOperateEmails` 声明）
- `harmony/entry/src/main/ets/service/LinenNativeBridge.ets`（封装 2 个新原生桥接方法）
- `harmony/entry/src/main/ets/store/LinenStore.ets`（新增 `customFoldersCollapsed`、`markFolderAllReadNative`、`batchOperateEmailsNative`）
- `harmony/entry/src/main/resources/base/media/ic_done_all.svg` + `ic_checklist.svg` + `harmony/entry/src/main/ets/common/LinenIcon.ets`（新增 2 枚单色图标）
- `harmony/entry/src/main/ets/view/InboxView.ets`（自定义文件夹折叠、顶栏一键全部已读 + 确认抽屉、列表长按/按钮批量多选、悬浮批量操作岛与移动/标签/确认删除抽屉）
- `harmony/entry/src/main/ets/pages/Index.ets`（接入 `inboxBackHandler` 使系统侧滑返回优先退出多选/关闭抽屉）

### 5. 给施工 AI 的可直接复制指令
> 请严格参照本规格书 Batch 2（第 1–4 节）及仓库根目录 `GEMINI.md` 施工，完整 Prompt 见本次架构师对话输出《AI Studio 施工专用 Prompt》。

---

## 功能规格书：过滤 IMAP 虚拟父容器「其他文件夹」+ 自定义文件夹右键管理（同步 / 全部已读 / 重命名 / 删除） (Virtual Folder Filtering & Custom Folder Context Menu Spec)

> **制定日期**：2026-12-30
> **架构基线**：`1cd12cc`（v1.2.0 之后）
> **涉及平台**：统一 Rust 核心层 `crates/linenmail-core` + 双壳 `src-tauri/` & `crates/linenmail-ohos/` + 主仓前端 `src/` + 鸿蒙前端空壳兜底过滤（零 SQLite Schema 变更）

---

### 1. 真机反馈与根因实证

1. **「其他文件夹」从哪里来的？**
   - 腾讯企业邮 / QQ 邮箱在 IMAP `LIST "" "*"` 中，会把用户所有自建文件夹统一挂在虚拟根容器 `其他文件夹`（Modified UTF-7：`&UXZO1mWHTvZZOQ-`）下（如 `其他文件夹/git合并`、`其他文件夹/禅道bug`）。
   - `crates/linenmail-core/src/mail_protocol.rs:2630` 已经为所有子文件夹剥离了 `其他文件夹/` 前缀；但腾讯企业邮返回 `其他文件夹` 自身节点时未标准标记 `\Noselect`，导致 `discover_imap_folders_in_session`（`mail_protocol.rs:435`）未能滤除它，误将其作为一条空壳自定义文件夹展示在侧栏中。
2. **自定义文件夹缺少右键快捷管理**：
   - 用户在桌面端侧栏右键自定义文件夹（或系统文件夹）时无任何操作菜单，无法直接重命名、删除服务器文件夹，也无法在不切换文件夹的情况下快速「同步」或「全部标为已读」。

---

### 2. 全链路详细改造方案

#### 模块一：彻底滤除 IMAP 虚拟父容器（Rust 核心 + 双端前端兜底）
1. **Rust 核心层（`crates/linenmail-core/src/mail_protocol.rs`）**：
   - 新增纯函数 `is_virtual_container_folder(decoded: &str, delimiter: &str, all_decoded: &[String]) -> bool`：
     - 将 `decoded.trim()` 转小写，若精确匹配已知邮箱服务商虚拟根容器名：`"其他文件夹"`、`"我的文件夹"`、`"other folders"`、`"[gmail]"`、`"[google mail]"`、`"[qqmail]"`、`"[exmail]"`，返回 `true`；
     - 若存在任意其他文件夹以 `format!("{}{}", decoded.trim(), delimiter)` 开头，且当前文件夹名本身属于无邮件纯分组容器（如上述容器或带 `NameAttribute::NoSelect`），返回 `true`；
   - 在 `discover_imap_folders_in_session`（约第 421–468 行）中先收集全部 `decoded` 列表，再用 `is_virtual_container_folder` 跳过虚拟父容器节点，彻底避免其写入 `imap_folders`；
   - 补充单元测试验证 `其他文件夹`（含子目录 `其他文件夹/禅道bug`）、`[Gmail]` 被正确过滤，而真实子文件夹 `git合并` / `禅道bug` 完整保留。
2. **双端前端老库兜底过滤**：
   - `src/utils/folderMatching.ts::getCustomImapFolders`：除 `f.kind === 'custom'` 外，过滤掉 `isVirtualContainerFolder(f)`（`displayName` 属于上述虚拟根容器且 `emailCount === 0`），使老数据库在下次同步刷新前即刻隐藏空壳「其他文件夹」；
   - `harmony/entry/src/main/ets/view/InboxView.ets`：`customImapFolders` getter 同步加入同等兜底过滤（纯 ArkTS 强类型）。

#### 模块二：Rust 统一核心新增自定义文件夹「重命名」与「删除」（`crates/linenmail-core` + 双壳暴露）
1. **协议层（`crates/linenmail-core/src/mail_protocol.rs`）**：
   - 新增辅助纯函数 `build_renamed_raw_folder_name(old_raw_name: &str, delimiter: &str, new_leaf_name: &str) -> Result<String, String>`：
     - 校验 `new_leaf_name.trim()` 非空且不含 `/`、`\`、`*`、`%`；
     - 保留 `old_raw_name` 最后一个 `delimiter` 之前的原始父路径前缀（例如腾讯企业邮保留 `&UXZO1mWHTvZZOQ-/`），仅将末尾叶段替换为 `encode_imap_utf7(clean_leaf)`；
     - 补充单元测试覆盖带 `其他文件夹/` 父前缀的中文重命名与无前缀重命名！
   - 新增 **`rename_imap_folder_blocking(rec, old_raw_name, delimiter, new_leaf_name) -> Result<String, String>`**：
     - 登录 IMAP 会话，调用 `session.rename(old_raw_name, &new_raw_name)`，返回新 `new_raw_name`（错误转为清晰中文提示）。
   - 新增 **`delete_imap_folder_blocking(rec, raw_name) -> Result<(), String>`**：
     - 登录 IMAP 会话，调用 `session.delete(raw_name)`；若邮箱服务器返回非空或权限拒绝错误，透传明确中文提示（如「删除服务器文件夹失败（请先清空该文件夹内邮件或检查权限）：…」）。
2. **数据库层联动单事务更新（`crates/linenmail-core/src/db.rs`）**：
   - **`rename_imap_folder_local(&self, old_folder_id: &str, new_raw_name: &str, new_display_name: &str) -> Result<ImapFolderItem, String>`**：
     - 仅允许 `kind == 'custom'`；在单 SQLite 事务内原子更新：
       1. `imap_folders` 表更新 `id = "{account_id}:{new_raw_name}"`、`raw_name`、`display_name`、`folder_key = "imap:{account_id}:{new_raw_name}"`；
       2. `emails` 表联动迁移：`UPDATE emails SET folder = ?1 WHERE folder = ?2`（零孤儿邮件！）；
       3. `filter_rules` 表联动迁移：`UPDATE filter_rules SET action_folder = ?1, action_folder_name = ?2 WHERE action_folder = ?3`（零断链规则！）；
     - 返回更新后的 `ImapFolderItem`。
   - **`delete_imap_folder_local(&self, folder_id: &str) -> Result<(), String>`**：
     - 仅允许 `kind == 'custom'`；在单 SQLite 事务内原子清理：
       1. 删除 `imap_folders` 对应行；
       2. 将本地仍归属该 `folder_key` 的残留邮件标记 `deleted = 1`（或安全移出该无效文件夹，保证列表零悬挂引用）；
       3. 将引用该 `folder_key` 的 `filter_rules` 行清空 `action_folder = NULL, action_folder_name = NULL`。
   - 补充 `db.rs` 单元测试覆盖重命名（校验 `emails` 与 `filter_rules` 联动更新）与删除清理边界，严禁 `.unwrap()` / `.expect()`。
3. **引擎层与双壳暴露**：
   - `crates/linenmail-core/src/engine.rs` 新增：
     - `pub async fn rename_imap_folder(&self, folder_id: String, new_name: String) -> Result<ImapFolderItem, String>`（校验仅限 `custom`、与原名不同、先调远端 `rename_imap_folder_blocking` 成功后事务写本地）；
     - `pub async fn delete_imap_folder(&self, folder_id: String) -> Result<(), String>`（校验仅限 `custom`、先调远端 `delete_imap_folder_blocking` 成功后事务清本地）。
   - Tauri：`src-tauri/src/commands.rs` + `src-tauri/src/lib.rs` 注册 `rename_imap_folder` 与 `delete_imap_folder`；
   - 鸿蒙 N-API：`crates/linenmail-ohos/src/lib.rs` + `harmony/entry/src/main/cpp/types/liblinenmail_ohos/index.d.ts` 同步导出 `rename_imap_folder` 与 `delete_imap_folder`。

#### 模块三：桌面端侧栏文件夹右键菜单与弹窗交互（`src/services/mailService.ts` + `src/App.tsx` + `src/views/MainInboxView.tsx` + `src/components/MailFolderStrip.tsx`）
1. **服务层与根状态（`mailService.ts` + `App.tsx`）**：
   - `mailService.ts` 新增 `renameImapFolder(folderId: string, newName: string): Promise<ImapFolderItem>` 与 `deleteImapFolder(folderId: string): Promise<void>`；
   - `App.tsx` 新增 `handleRenameImapFolder(folder: ImapFolderItem, newName: string)` 与 `handleDeleteImapFolder(folder: ImapFolderItem)`：
     - 若当前 `activeFolder === folder.folderKey`：重命名成功后无缝切换到新 `renamed.folderKey`；删除成功后自动安全切回 `'inbox'`；
     - 调用 `refreshFromSqlite()` 刷新全工作区状态并给出清晰 `syncNotice` 反馈。
   - 新增 `handleSyncSpecificImapFolder(folder: ImapFolderItem)`，支持右键直接同步任意未选中的自定义文件夹！
2. **侧栏文件夹右键菜单（`src/components/MailFolderStrip.tsx`）**：
   - 为桌面端侧栏的每个**自定义文件夹按钮**（及系统文件夹如 `收件箱 / 已发送 / 归档 / 已删除 / 垃圾邮件`）绑定 `onContextMenu`（阻止浏览器默认右键菜单，定位为固定浮层 `fixed z-50` 并做视口边界防溢出裁剪，点击外部 / 滚动 / 按 `Esc` 自动关闭）：
   - **自定义文件夹右键菜单（4 项清爽操作，严格 `8px/12px` 暖白轻阴影浮层）**：
     1. **同步此文件夹**（`sync`，调用 `onSyncFolder?.(folder)`）
     2. **全部标为已读**（`done_all`，当 `folder.unreadCount > 0` 时可用，触发 `onMarkFolderAllRead?.(folder.folderKey, folder.displayName)`）
     3. **重命名文件夹**（`drive_file_rename_outline`，打开紧凑暖白重命名弹窗，默认预填 `folder.displayName`，自动聚焦全选，支持 `Enter` 提交、`Esc` 取消、展示服务端错误提示）
     4. 分割线 + **删除文件夹**（`delete_outline`，错误红字，弹出二次确认弹窗说明将同步删除服务器文件夹，若该文件夹有邮件则提示“若服务器不允许删除非空文件夹，请先移走或清空内含邮件”，确认后调用 `onDeleteFolder`）
   - **系统文件夹右键菜单（收件箱 / 已发送 / 归档 / 已删除 / 垃圾邮件）**：
     - 提供 **全部标为已读**（当该系统文件夹有未读且非草稿箱时可用，或收件箱/已删除提供「立即同步」「清空已删除」快捷项），绝不显示重命名与删除！

---

### 3. QA 排雷与验收清单
1. **Rust 单测 & 零 Panic**：`cargo test --manifest-path crates/linenmail-core/Cargo.toml` 全绿（含虚拟容器过滤、带前缀重命名编码、`db.rs` 重命名/删除联动迁移单测），`cargo test --manifest-path src-tauri/Cargo.toml --lib` 全绿，零新增 `.unwrap()` / `.expect()`。
2. **OHOS 交叉编译 & 鸿蒙构建**：`ohrs build -a arm64 --release` 与 `hvigorw assembleHap (release)` 全部零错误零警告。
3. **主仓前端构建**：`fnm exec --using=22 cmd /c "npx tsc --noEmit && npm run build"` 退出码 `0`。
4. **防越权与防孤儿守卫**：系统文件夹不可重命名/删除；重命名当前所在文件夹不丢焦点；删除当前所在文件夹自动回落 `inbox`；右键菜单在窗口底部不会裁切出屏且按 `Esc` / 点击外部干净关闭。

---

### 4. 改动文件范围
- `crates/linenmail-core/src/mail_protocol.rs`（虚拟根容器过滤、`build_renamed_raw_folder_name`、`rename_imap_folder_blocking`、`delete_imap_folder_blocking` + 单测）
- `crates/linenmail-core/src/db.rs`（`rename_imap_folder_local` 联动更新 `emails` & `filter_rules`、`delete_imap_folder_local` + 单测）
- `crates/linenmail-core/src/engine.rs`（新增 `rename_imap_folder` 与 `delete_imap_folder`）
- `src-tauri/src/commands.rs` + `src-tauri/src/lib.rs`（注册 2 个新 Tauri 命令）
- `crates/linenmail-ohos/src/lib.rs` + `harmony/entry/src/main/cpp/types/liblinenmail_ohos/index.d.ts`（同步暴露 2 个新 N-API 命令）
- `src/utils/folderMatching.ts` + `harmony/entry/src/main/ets/view/InboxView.ets`（双端前端空壳虚拟容器兜底过滤）
- `src/services/mailService.ts` + `src/App.tsx` + `src/views/MainInboxView.tsx` + `src/components/MailFolderStrip.tsx`（桌面侧栏右键菜单、重命名弹窗、删除确认弹窗与任意文件夹快捷同步/全已读）

### 5. 给施工 AI 的可直接复制指令
> 请严格参照本规格书第 1–4 节及仓库根目录 `GEMINI.md` 施工，完整 Prompt 见本次架构师对话输出《AI Studio 施工专用 Prompt》。


---

## 功能规格书：历史邮件分页跳年断层根治（按真实 `INTERNALDATE` 倒序分页 + 废除 `MIN(remote_uid)` 锚点截断）(Chronological History Pagination Spec)

> **制定日期**：2026-12-30
> **架构基线**：`c235d3e`
> **涉及平台**：纯统一 Rust 核心层 `crates/linenmail-core`（一次修复同时惠及 Windows / macOS / Android / 鸿蒙 NEXT；零 SQLite 表结构变更、零前端/IPC 契约改动、老库已有断层点「加载更早邮件」自动无损自愈）

---

### 1. 真机反馈与 3 重根因实证

真机实测发现：在收件箱滚动并点击「加载更早邮件」时，**今年 05 月 01 日**的邮件紧接着下一封直接跳到了 **2020/08/18**（早期初始邮件），中间 2020 年底至今年 4 月的大片邮件未按顺序出现。
前端列表与 SQLite 查询均严格按 `timestamp_ms DESC` 排序，问题 **100% 源自 Rust 协议层拉取与选批逻辑的 3 重叠加根因**：

1. **根因一（代码级锚点中毒）：`select_older_uids_batch` 使用 `u < MIN(remote_uid)` 截断缺失集合，跳过中间全部年份**
   - `crates/linenmail-core/src/db.rs:1194` 的 `get_oldest_remote_uid` 取 `SELECT MIN(remote_uid) ...`（且未排除 `deleted = 1` / `archived = 1` 残留行）；
   - `crates/linenmail-core/src/mail_protocol.rs:996-1003` 在 `older_pool = missing.filter(|&u| u < min_u)` 非空时**强制抛弃 `u > min_u` 的全部缺失邮件**；
   - 一旦本地夹杂任意 1 封早期小 UID 邮件（例如 2020 年的 `UID = 20`），`min_u` 瞬间塌缩至 `20`，此后点「加载更早邮件」会优先拉取 `1..19`（2020 年），把 `21..4970`（整整 5 年的中间邮件）整段跳过！
2. **根因二（协议级盲区）：盲目假设 IMAP `UID` 大小严格等于邮件时间先后**
   - `sync_account_blocking`（初次 30 封）、`sync_imap_folder_blocking`（初次 30 封）与 `load_older_emails_blocking`（每次 100 封）均直接对 `UID SEARCH ALL` 结果按整数 `UID` 排序后 `split_off` 尾部；
   - 在腾讯企业邮（Exmail）、QQ 邮箱、网易企业邮及跨系统迁移邮箱中，老邮件被移动/恢复/重索引/导入后往往分配到**极大或非单调的 UID**（例如 2020/08/18 邮件被移回收件箱获得接近今年的超大 UID），按纯 `UID` 截断会直接将 2020 年老邮件抓进初次 30 封或首轮历史批次，造成严重跳年断层。
3. **根因三（日期兜底漏洞）：全量拉取 `fetch_and_store_uids` 未请求 `INTERNALDATE` 且无异常 `Date` 头防御**
   - `fetch_and_store_uids` 未在 `uid_fetch` 中拉取 `INTERNALDATE`，一旦旧系统邮件缺失或格式错误 `Date` 头，`parsed.date()` 返回 `None` 直接落到 `Local::now()`，导致 2020 年邮件错乱置顶；同时异常伪造/错写年份的 `Date` 头（`< 1990` 或 `> now + 7 天`）也应回退至服务器权威接收时间 `INTERNALDATE`。

---

### 2. 架构级根治方案（`crates/linenmail-core/src/mail_protocol.rs`）

#### 模块一：RFC 3501 Sequence Set 压缩器与轻量 `(UID INTERNALDATE)` 时间索引缓存
1. **新增纯函数 `compress_uid_sequence_set(sorted_uids: &[u32]) -> String`**：
   - 将升序去重后的 UID 切片压缩为标准 IMAP 范围串（如 `[1, 2, 3, 5, 7, 8, 9]` → `"1:3,5,7:9"`），杜绝数千个 UID 拼接触发服务器 `BAD Command line too long`；
   - 提供安全分片迭代器/函数 `chunk_uid_sequence_sets(sorted_uids: &[u32], max_uids_per_chunk: usize, max_str_len: usize) -> Vec<String>`（建议 `max_uids_per_chunk = 500`, `max_str_len = 3500`），保证兼容所有国产与海外 IMAP 服务器。
2. **新增进程级内存 TTL 缓存（零重复扫描）**：
   - 使用 `OnceLock<Mutex<HashMap<(String, String), CachedUidDates>>>`（key 为 `(account_id, folder_key)`，记录 `updated_at: Instant` 与 `dates: HashMap<u32, i64>`，TTL = 15 分钟）；
   - 连续点击多次「加载更早邮件」或「一键加载全部」时，仅首次向服务器查询缺失 UID 的 `(UID INTERNALDATE)`（每封仅 ~50 字节，1000 封约 50 KB / ~150ms），后续批次全部直接命中缓存，0 额外网络开销。
3. **新增轻量拉取函数 `fetch_uid_internal_dates_in_session<T>(session, account_id, folder_key, target_uids, limit) -> HashMap<u32, i64>`**：
   - 先从缓存读取未过期的已知 `uid -> internal_date_ms`，仅筛出 `uncached` 集合；
   - **中小邮箱（`uncached.len() <= 8000`，覆盖 95%+ 场景）**：按 `chunk_uid_sequence_sets` 分片执行 `session.uid_fetch(&seq_set, "(UID INTERNALDATE)")`，将全部 `internal_date` 写入缓存并返回完整映射；
   - **万级超大邮箱（`uncached.len() > 8000`）**：
     1. 先从 `uncached` 均匀抽样 24 个 UID（含首 6 + 中 12 + 尾 6）发起 1 次轻量 `UID FETCH (UID INTERNALDATE)`；
     2. 校验抽样序列是否满足时间随 UID 基本单调递增（例如 `>= 90%` 相邻样本满足 `date[i] <= date[i+1] + 86_400_000`）：
        - **单调正常大邮箱**：仅查询 `uncached` 末尾最多 `max(limit * 5, 1000)` 个最大 UID 的 `INTERNALDATE` 写入缓存（既纠偏近期移回老邮件大 UID，又无需首次拉数万条）；
        - **非单调/乱序/迁移大邮箱**：分片拉取最多 `20_000` 个 UID 的 `INTERNALDATE` 建立完整时间索引缓存；
   - **异常降级**：若某服务器对 `(UID INTERNALDATE)` 报错或返回空，绝不中断主流程，记录 `eprintln!` 日志并返回已获取部分或空 Map，下游自动优雅退化为 `uid DESC`。

#### 模块二：彻底重构纯函数 `select_older_uids_by_time`（废除 `u < MIN(remote_uid)` 截断！）
1. **新增核心选批纯函数**：
   ```rust
   pub fn select_older_uids_by_time(
       server_uids: &[u32],
       existing_uids: &std::collections::HashSet<u32>,
       uid_dates_ms: Option<&std::collections::HashMap<u32, i64>>,
       limit: usize,
   ) -> (Vec<u32>, usize)
   ```
   - 计算全量未同步差集 `missing`（过滤 `u > 0 && !existing_uids.contains(&u)` 并去重）；
   - **彻底废除 `oldest_local_uid` / `u < min_u` 过滤逻辑**！
   - 排序策略：
     - 当 `uid_dates_ms` 为 `Some(map)` 且至少部分缺失 UID 有有效时间时：按 `(map.get(&u).copied().unwrap_or(i64::MIN) DESC, u DESC)` 降序排序（确保有真实服务器时间的最新历史邮件永远优先于未知时间邮件），截取前 `limit` 个；
     - 当 `uid_dates_ms` 为 `None` 或全空时：按 `u DESC` 降序排序，截取前 `limit` 个；
   - 返回 `(batch, total_missing.saturating_sub(batch.len()))`。
2. **兼容更新 `select_older_uids_batch`**：
   - 将既有 `select_older_uids_batch` 内部直接委托给 `select_older_uids_by_time(server_uids, existing_uids, None, limit)`（不再按 `oldest_local_uid` 跳过中间缺口），同时保留签名避免破坏既有调用。
3. **`load_older_emails_blocking` 全链路接入**：
   - 检索全量 `server_uids`：优先 `session.uid_search("ALL")`，失败依次回退 `session.uid_search("UID 1:*")` → `UID 1:{min_u - 1}`；
   - 计算 `missing` 列表，调用 `fetch_uid_internal_dates_in_session` 获取真实服务器接收时间映射，传入 `select_older_uids_by_time(&server_uids, &existing_uids, Some(&uid_dates), limit)` 选出本批严格按时间从新到旧排列的 `batch_uids`；
   - **老库自动自愈**：对已出现「2026-05 → 2020-08」断层的现有用户，无需清库或重绑，再点一次「加载更早邮件」即可立刻按时间倒序将 2026-04 ~ 2020-09 缺失邮件无缝补回中间！

#### 模块三：初次同步（30 封）时间序加固 + 游标防旧信误报 + 统一日期防错兜底
1. **初次同步选最新 30 封（`sync_account_blocking` & `sync_imap_folder_blocking`）**：
   - 当 `is_initial_sync && uids.len() > 30` 时，先保存全量服务器水位线 `let server_max_uid = uids.iter().copied().max().unwrap_or(0);`；
   - 通过 `fetch_uid_internal_dates_in_session` 获取真实 `INTERNALDATE`，按 `(internal_date DESC, uid DESC)` 选出时间上**真正最新的 30 封**拉取全量正文；
   - **关键防坑（严禁遗漏）**：初次同步结束写回 `last_uid` 游标时，使用 `max_uid.max(server_max_uid)`（即记录服务器当前最高 UID 水位线）！避免某封 2020 年老邮件拥有比今年最新邮件更大的 UID 时，下次增量同步 `UID (last_uid + 1):*` 把这封 2020 年老邮件误当成“刚收到的新邮件”弹出桌面通知；同时该老邮件会在后续点击「加载更早邮件」时通过全量差集按真实时间正常拉回。
2. **统一日期防错解析器 `resolve_email_timestamp_ms(parsed_date_secs: Option<i64>, internal_date_ms: Option<i64>) -> i64`**：
   - 合理时间边界：`MIN_VALID_TS_MS = 631_152_000_000`（`1990-01-01T00:00:00Z`）至 `now_ms + 7 * 86_400_000`（允许最多 +7 天时钟偏差）；
   - `parsed_date_secs` 转换毫秒后若在合理区间内则优先采用；否则回退 `internal_date_ms`（同样校验非负合理值）；两者皆无才回退 `Local::now().timestamp_millis()`。
   - **修复 `fetch_and_store_uids`**：将其 `uid_fetch` 查询字段补充 `INTERNALDATE`（改为 `"(UID FLAGS INTERNALDATE BODY.PEEK[])"`），并与 `fetch_and_store_headers_uids` 统一调用 `resolve_email_timestamp_ms`。

---

### 3. QA 排雷与单元测试清单
1. **Rust 零 Panic 红线**：`crates/linenmail-core` 新增代码严禁使用任何 `.unwrap()` 或 `.expect()`（缓存锁统一使用 `.lock().ok()` 或 `unwrap_or_else(|e| e.into_inner())` 防毒锁）。
2. **必补单元测试（`crates/linenmail-core/src/mail_protocol.rs`）**：
   - `compress_uid_sequence_set_and_chunking_handles_edge_cases`：覆盖空、单 UID、连续范围、间断混合及长列表分片长度上限；
   - `select_older_uids_by_time_never_skips_middle_years_when_ancient_uid_exists`：模拟本地已有 2026 年 `[4971..5000]` + 1 封 2020 年 `UID = 20`，验证下一批返回 2026 年紧邻缺口而非跳到 `1..19`；
   - `select_older_uids_by_time_orders_by_internaldate_even_when_uids_are_non_monotonic`：模拟 2020 年移回老邮件拥有最大 `UID = 9999`，而 2026 年 4 月邮件为 `UID = 4000`，验证严格按 `INTERNALDATE DESC` 先拉 2026 年 4 月；
   - `resolve_email_timestamp_ms_falls_back_to_internaldate_on_missing_or_corrupt_date`：覆盖缺失 `Date`、1970 异常日期、2099 未来日期回退 `INTERNALDATE` 的边界。
3. **编译与全量测试门禁**：
   - `cargo test --manifest-path crates/linenmail-core/Cargo.toml` 全绿；
   - `cargo check --manifest-path src-tauri/Cargo.toml` & `cargo test --manifest-path src-tauri/Cargo.toml --lib` 全绿；
   - `cargo check --manifest-path crates/linenmail-ohos/Cargo.toml` 全绿。

### 4. 改动文件范围
- `crates/linenmail-core/src/mail_protocol.rs`（核心改造：序列压缩、`(UID INTERNALDATE)` 轻量拉取与进程级 TTL 缓存、`select_older_uids_by_time`、初次同步 30 封时间排序与水位线游标加固、`resolve_email_timestamp_ms`、`fetch_and_store_uids` 补充 `INTERNALDATE` + 4 组单测）
- （可选清理）`crates/linenmail-core/src/db.rs`：保持 `get_oldest_remote_uid` 向后兼容（仅作 `UID SEARCH ALL` 与 `UID 1:*` 双失败时的最后回退），零 SQLite 表结构变更。

### 5. 给施工 AI 的可直接复制指令
> 请严格参照本规格书第 1–4 节及仓库根目录 `GEMINI.md` 施工，完整 Prompt 见本次架构师对话输出《AI Studio 施工专用 Prompt》。


---

## 功能规格书：桌面端侧边栏 60fps GPU 合成平滑展开/收起过渡动画 (Smooth GPU-Composited Sidebar Collapse Animation Spec)

> **制定日期**：2026-12-30
> **架构基线**：`c20a698`
> **涉及平台**：纯主仓前端 React（`src/components/MailFolderStrip.tsx`、`src/views/MainInboxView.tsx`、`src/views/DraftsView.tsx`、`src/index.css`；零 Rust / SQLite / IPC 变更，移动端 `< md` 零干扰）

---

### 1. 历史卡顿根因与设计目标

1. **为什么之前 `transition-[width] duration-200` 会卡成 PPT（并在 `70fc2f7` 被直接移除）？**
   - 三栏 Flex 布局中，`<aside>` 宽度的每一帧动画（200ms × 60fps ≈ 12 帧）都会连带改变右侧 `<article class="flex-1">` 的可用宽度，迫使右侧重型 HTML 邮件 `iframe`、长段落排版、表格与图片**每帧触发整页 Reflow + Repaint**；
   - 中间 120 条邮件列表卡片随 X 坐标每帧偏移而全量重绘；
   - 旧版文件夹按钮使用 `transition-all` 且文字节点在切换瞬间直接卸载/挂载，造成文字折行闪烁与图标左右跳动。
2. **本次改造目标**：
   - **真正的 60/120fps 零卡顿**：220ms 过渡期间右侧邮件阅读区与 HTML `iframe` **0 次 Layout 重排**（仅在开始或结束静止帧执行 1 次最终 Layout），全动画 100% 走 GPU Compositor（`transform: translate3d` + `clip-path` + `opacity`）；
   - **0px 右边缘露白、0px 图标跳动**：展开与收起全过程左右列严丝合缝，窗口最右侧绝不露出背景底色，所有文件夹图标水平 X 坐标原地不动，仅文字与计数徽章平滑淡入/淡出；
   - **双视图一致体验**：`MainInboxView`（收件箱）与 `DraftsView`（草稿箱）共用同一套内聚在 `MailFolderStrip` 内的动画引擎。

---

### 2. 核心架构方案（零第三方库，Web Animations API + CSS 合成层）

#### 模块一：三栏右侧内容区极简包装（`MainInboxView.tsx` & `DraftsView.tsx`）
- 在 `MainInboxView.tsx` 与 `DraftsView.tsx` 中各自新增 `const contentPanRef = useRef<HTMLDivElement | null>(null);`；
- 将 `<MailFolderStrip layout="sidebar" ... />` 之后的「中间列表 `<section>` + 右侧阅读/预览 `<article>`」包裹在一个轻薄 Flex 容器中：
  ```tsx
  <div
    ref={contentPanRef}
    className="flex-1 min-w-0 min-h-0 flex flex-col md:flex-row gap-3 lg:gap-4"
  >
    {/* 原有中间列与右侧列完全保持不变 */}
  </div>
  ```
- 将 `contentPanRef` 作为可选 prop 透传给 `<MailFolderStrip layout="sidebar" contentPanRef={contentPanRef} ... />`；
- **移动端零回归**：`< md` 时侧栏 `<aside>` 为 `hidden`，该包装 `div` 独占 `<main>` 且保持原有 `mobileDetailOpen` 切换逻辑，100% 像素级零变化。

#### 模块二：双阶段 GPU 合成过渡引擎（全内聚于 `src/components/MailFolderStrip.tsx`）
定义统一参数：
- 收起态固定宽度 `COLLAPSED_SIDEBAR_WIDTH = 52`；
- 展开态宽度辅助函数 `getExpandedSidebarWidth()`（与 Tailwind 断点 `w-[196px] lg:w-[212px] xl:w-[220px]` 像素级对齐：`< 1024 → 196`, `1024..1279 → 212`, `>= 1280 → 220`）；
- 动效曲线：`SIDEBAR_ANIM_DURATION_MS = 220`，`SIDEBAR_ANIM_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)'`（温润自然快出慢停，契合素笺纸张质感）。

状态设计：
- `collapsed`（持久化至 `localStorage`，代表用户最终意图）；
- `layoutCollapsed`（决定 `<aside>` 当前真实 Flex 占位宽是 `52px` 还是展开宽）；
- `animPhase: 'idle' | 'collapsing' | 'expanding'` 与 `animDeltaRef` / `activeAnimsRef`（保存当前 `Animation[]` 引用以支持随时安全打断）。

**1. 收起流程（展开 `W_exp` → 收起 `52px`）**：
- 若 `prefers-reduced-motion: reduce` 或非桌面态：直接同步切换 `collapsed = true` + `layoutCollapsed = true`（0ms 直切）；
- 否则：
  1. 关闭已打开的右键菜单 `setCtxMenu(null)` 并取消任何未完旧动画；
  2. 实测当前 `<aside>` 宽度 `expandedWidth = Math.round(asideRef.current?.getBoundingClientRect().width || getExpandedSidebarWidth())`，计算 `delta = Math.max(0, expandedWidth - 52)`；
  3. 立即设置 `layoutCollapsed = true`（`<aside>` 占位一步缩到 `52px`，右侧内容区宽度立刻变为 `W - 52`，**全程仅此 1 次 Layout**）且 `animPhase = 'collapsing'`；
  4. 在 `useLayoutEffect` 中同步启动两组 GPU 动画：
     - **右侧内容包装层 `contentPanRef.current`**：临时设 `willChange = 'transform'`，执行 `animate([{ transform: \`translate3d(\${delta}px, 0, 0)\` }, { transform: 'translate3d(0, 0, 0)' }], { duration: 220, easing })`（视觉上左边缘从 `W_exp` 丝滑左移至 `52px`，右边缘从 `W + delta` 滑回 `W`，**0 白边、0 帧 Reflow**！）；
     - **侧栏覆盖面板（`absolute top-0 left-0 bottom-0`，宽 `expandedWidth`，暖纸底色 `bg-light-surface`，`overflow-hidden`）**：执行 `animate([{ clipPath: 'inset(0px 0px 0px 0px round 12px)' }, { clipPath: \`inset(0px \${delta}px 0px 0px round 12px)\` }], { duration: 220, easing })`，同时内部文字/徽章层在 `110ms` 内 `opacity: 1 → 0` + `translateX: 0 → -6px` 平滑淡出；
  5. 动画 `onfinish` 后清除 `willChange` 并置 `animPhase = 'idle'`，静态落位到纯净 `52px` 窄图标列！

**2. 展开流程（收起 `52px` → 展开 `W_exp`）**：
- 若 `prefers-reduced-motion: reduce` 或非桌面态：直接同步切换 `collapsed = false` + `layoutCollapsed = false`；
- 否则：
  1. 关闭右键菜单并取消旧动画；计算 `expandedWidth = getExpandedSidebarWidth()`、`delta = Math.max(0, expandedWidth - 52)`；
  2. **先保持 `layoutCollapsed = true`**（右侧内容区维持 `W - 52` 宽度，**0 次 Layout 且右边缘绝不露出 1px 背景底色！**），设置 `animPhase = 'expanding'`；
  3. 在 `useLayoutEffect` 中同步启动两组 GPU 动画：
     - **右侧内容包装层 `contentPanRef.current`**：临时设 `willChange = 'transform'`，执行 `animate([{ transform: 'translate3d(0, 0, 0)' }, { transform: \`translate3d(\${delta}px, 0, 0)\` }], { duration: 220, easing, fill: 'forwards' })`（平滑右移让位，右边缘从 `W` 滑向 `W + delta` 被 `<main class="overflow-hidden">` 干净裁切，**0 白边**！）；
     - **侧栏覆盖面板（`absolute top-0 left-0 bottom-0`，宽 `expandedWidth`，`bg-light-surface`）**：执行 `animate([{ clipPath: \`inset(0px \${delta}px 0px 0px round 12px)\` }, { clipPath: 'inset(0px 0px 0px 0px round 12px)' }], { duration: 220, easing })` 平滑揭开，文字与徽章延迟 `35ms` 在 `165ms` 内 `opacity: 0 → 1` + `translateX(-6px → 0)` 温润浮现；
  4. 动画 `onfinish` 时，在同步回调中先 `setLayoutCollapsed(false)` + `setAnimPhase('idle')`，并在紧随的 `useLayoutEffect` 中立刻 `cancel()` 掉 `fill: 'forwards'` 的 `transform` 与移除 `willChange`——视觉左边缘与布局左边缘同在 `expandedWidth` 处像素级无缝交接，**零闪跳**！

#### 模块三：细节防雷、图标零跳动与自定义文件夹分组平滑折叠
1. **动画期间解除 `contain: layout` 裁切**：
   - 静止态（`animPhase === 'idle'`）保留 `[contain:layout_style]`；
   - 动画期（`animPhase !== 'idle'`）临时切为 `relative z-20 overflow-visible [contain:style]`，确保 `absolute` 宽面板能完整超出 `52px` 占位盒被自身 `clip-path` 平滑揭开/收拢，绝不被 `contain: layout` 截断！
2. **图标水平锚点 0px 跳动对齐**：
   - 桌面侧栏统一左右内边距 `px-1.5`（`6px`），收起态 `52px` 内内容宽精确 `40px`；
   - 「写新邮件」按钮与系统/自定义文件夹行图标统一左对齐定位（按钮左侧 `pl-2.5` + `20px` 图标），无论展开态还是收起态，图标中心 X 坐标严格钉死在同一垂直线上，动画时纹丝不动；
   - 全部文字与徽章强制 `whitespace-nowrap shrink-0`，彻底杜绝过渡期折行闪烁。
3. **快速连点、窗口缩放与卸载安全守卫**：
   - 使用递增 `animRunIdRef` 防止过期动画的 `onfinish` 回调错改新状态；
   - 监听 `window.resize`（仅 `animPhase !== 'idle'` 时）：窗口缩放立即取消动画并直接提交到目标静止态；
   - 组件卸载时清理全部 `Animation` 实例与 `contentPanRef.current.style.willChange = ''`，杜绝任何样式残留或内存泄漏。
4. **顺手补齐自定义文件夹分组折叠过渡（`MailFolderStrip.tsx` + `src/index.css`）**：
   - 展开态侧栏及移动端抽屉中，点击「自定义文件夹」折叠标题行时，使用现代 CSS Grid 过渡（`grid-template-rows: 1fr` ↔ `0fr`，`200ms cubic-bezier(0.22, 1, 0.36, 1)`，子容器 `overflow-hidden`）+ 折叠箭头 `transition-transform duration-200` 旋转，收起/展开同样温润顺滑。

---

### 3. QA 排雷与验收清单
1. **前端零错构建**：`fnm exec --using=22 cmd /c "npx tsc --noEmit && npm run build"` 退出码 `0`。
2. **核心视觉与性能自检**：
   - 打开一封长富文本 HTML 邮件，反复点击侧边栏收起/展开：画面 60fps 丝滑无掉帧，右侧窗口边缘无露白、无闪跳；
   - 1 秒内快速连续点击收起/展开 5 次：动画立即反向打断衔接，最终状态与按钮图标一致，不会卡死在偏移态；
   - 展开态与收起态右键文件夹菜单、重命名弹窗、删除确认弹窗（Portal 至 `document.body`）依旧完整正常，且点击收起/展开会自动关闭右键菜单；
   - 草稿箱视图 (`DraftsView`) 同样拥有完全一致的丝滑侧边栏过渡动画；
   - 移动端（`< 768px`）抽屉交互无任何回归。

### 4. 改动文件范围（纯前端）
- `src/components/MailFolderStrip.tsx`（双阶段 GPU 合成侧栏过渡引擎、图标零跳动对齐、自定义文件夹 CSS Grid 折叠过渡）
- `src/views/MainInboxView.tsx`（右侧两列包裹 `contentPanRef` 并透传）
- `src/views/DraftsView.tsx`（右侧两列包裹 `contentPanRef` 并透传）
- `src/index.css`（可选补充侧栏平滑淡入/折叠辅助类及 `prefers-reduced-motion` 兜底）

### 5. 给施工 AI 的可直接复制指令
> 请严格参照本规格书第 1–4 节及仓库根目录 `GEMINI.md` 施工，完整 Prompt 见本次架构师对话输出《AI Studio 施工专用 Prompt》。


---

## 功能规格书：PC 桌面端禁用浏览器默认右键菜单与原生上下文菜单治理 (Desktop Native Context Menu & Shortcut Guard Spec)

> **制定日期**：2026-12-30
> **架构基线**：`d456709`
> **涉及平台**：纯主仓前端 React（新增 `src/components/DesktopContextMenuGuard.tsx`，接入 `src/main.tsx` / `src/App.tsx`；Windows + macOS 双桌面端一次生效，零 Rust/SQLite 变更，移动端/触控端零干扰）

---

### 1. 真机痛点与治理原则

PC 桌面端当前未做全局 WebView 右键拦截，在空白区、阅读区或设置页右键会弹出 **Windows Edge WebView2 默认浏览器菜单**（「返回 Alt+向左键」「刷新 Ctrl+R」「另存为 HTML」「打印 Ctrl+P」「更多工具 → 共享/网页捕获」）：
- 误点「刷新」会重载整个 WebView 导致写信内容与界面状态丢失；
- 「另存为」导出无用的 SPA `index.html`；
- 「打印」将三栏列表直接打印成错乱网页；
- 「共享」触发 Edge 受限组件报错失败。

**治理铁律：彻底消除浏览器套壳菜单，同时 100% 保留并提升真实办公右键刚需（复制、粘贴、链接、已有业务菜单）。**

---

### 2. 五类右键上下文精准分流方案（`src/components/DesktopContextMenuGuard.tsx`）

在冒泡阶段注册全局 `document.addEventListener('contextmenu', handler)`（**`capture = false`**），按以下优先级分流：

1. **已有专属业务菜单（100% 放行不冲突）**：
   - 首行判断 **`if (e.defaultPrevented) return;`**；
   - 侧边栏文件夹右键（`MailFolderStrip.tsx`）与邮件列表行右键（`MainInboxView.tsx`）均已在元素级调用 `e.preventDefault()`，因此天然优先、零冲突。
2. **移动端 / 触控环境零干扰**：
   - 检测 `window.matchMedia('(pointer: coarse)').matches` 或移动端 UA（`Android` / `Mobile` / `HarmonyOS`）：在移动端直接跳过拦截，绝不干扰系统长按选词菜单与邮件列表长按多选。
3. **可编辑输入区域（`<input>` 非 checkbox/radio/button、`<textarea>`、`[contenteditable="true"]`）**：
   - 始终调用 `e.preventDefault()` 拦截 Edge 菜单，并在点击坐标弹出**素笺暖白原生编辑菜单**（`createPortal(..., document.body)`、`fixed z-[70]`、`rounded-xl`，严格零药丸、视口边缘防溢出裁剪）：
     - **剪切**（`content_cut`，快捷键提示 `Ctrl+X` / `⌘X`；仅当有选中文本且非 `readOnly`/`disabled` 时可用）
     - **复制**（`content_copy`，`Ctrl+C` / `⌘C`；仅当有选中文本时可用）
     - **粘贴**（`content_paste`，`Ctrl+V` / `⌘V`；仅当非 `readOnly`/`disabled` 时可用）
     - 分割线 + **全选**（`select_all`，`Ctrl+A` / `⌘A`；当内容非空时可用）
   - **关键焦点与受控状态保真（必查）**：
     - 菜单项按钮必须绑定 **`onMouseDown={(ev) => ev.preventDefault()}`**，防止点击菜单项抢走原输入框/写信富文本编辑器的光标选区；
     - `<input>` / `<textarea>` 的剪切与粘贴必须通过原生 prototype setter（`Object.getOwnPropertyDescriptor(HTMLInputElement.prototype / HTMLTextAreaElement.prototype, 'value')?.set`）写入后设置光标位置并派发 `new Event('input', { bubbles: true })`，确保 React 19 受控 `onChange` 100% 同步；
     - `contentEditable` 写信编辑器内，粘贴优先用 `navigator.clipboard.readText()` + `document.execCommand('insertText', false, text)`（保留撤销栈），剪切用 `writeText` + `document.execCommand('delete')`；若系统/WebView2 拒绝 `clipboard.readText()`，尝试 `document.execCommand('paste')` 兜底，仍失败则展示 2 秒轻提示「请按 Ctrl+V 粘贴」。
4. **阅读区 / 任意非输入区域的「划选文字」或「链接 `<a href>`」**：
   - 调用 `e.preventDefault()`；
   - 检测当前选区 `const selectedText = window.getSelection()?.toString() ?? ''` 以及命中链接 `const anchor = (target as HTMLElement | null)?.closest?.('a[href]')`（验证 `isSafeExternalUrl(href)`，支持 `http://`、`https://`、`mailto:`）；
   - 当 `selectedText.trim().length > 0` 或命中合法 `anchor` 时，弹出极简素笺浮层菜单：
     - 若有划选文字：**复制**（`content_copy`，`Ctrl+C` / `⌘C`）；
     - 若命中合法链接：**复制链接地址**（`link`）+（若为 `http:`/`https:`）**在浏览器中打开**（`open_in_new`，调用 `mailService.openExternalUrl(href)` 安全打开）；
5. **空白处、按钮、标题栏、设置项、通知弹窗（`ToastOverlayApp`）**：
   - 既非可编辑输入、也无划选文字且未命中链接 → 调用 `e.preventDefault()` **静默拦截，不弹出任何菜单**！
   - `ToastOverlayApp`（右下角新邮件弹窗窗口）在 `src/main.tsx` 中同样屏蔽默认 `contextmenu`。

---

### 3. 高危浏览器快捷键防护（仅生产桌面态拦截，开发态保留调试能力）

在同一 `DesktopContextMenuGuard` 中注册冒泡阶段 `keydown` 监听（首行检查 `if (e.defaultPrevented) return;` 尊重写信页等业务快捷键）：
- **仅在生产桌面环境生效**（`!import.meta.env.DEV`，本地 `npm run dev` 保留 `F5`/`Ctrl+R`/`F12` 方便调试）：
  - 拦截 `F5`、`Ctrl/Cmd + R`、`Ctrl/Cmd + Shift + R`（防止整个 App 意外刷新丢失未保存草稿）；
  - 拦截 `Ctrl/Cmd + P`（防止浏览器弹出整页列表打印对话框）；
  - 拦截 `Ctrl/Cmd + S`（防止触发浏览器「保存网页 HTML」；若未来写信页自建草稿保存快捷键并调用了 `e.preventDefault()`，不会冲突）；
  - 拦截 `Ctrl/Cmd + U`（查看网页源码）与 `F7`（Edge 插入光标浏览弹窗）；
  - 拦截 `Alt + ArrowLeft` / `Alt + ArrowRight`（防止 WebView 历史导航回退/前进异常）。

---

### 4. QA 排雷与验收清单
1. **事件与内存清理红线**：全局 `contextmenu`、`keydown`、`mousedown`、`scroll`、`resize`、`blur` 监听及提示定时器均在 `useEffect` 卸载时 100% 清理，零泄漏。
2. **Portal 防裁切与视口边界防溢出**：右键菜单通过 `createPortal(..., document.body)` 渲染，按视口宽高动态防溢出定位，点击外部 / 滚轮 / 按 `Esc` / 窗口失焦立即关闭。
3. **无回归核查**：
   - 侧边栏自定义/系统文件夹右键菜单正常；
   - 邮件列表行右键菜单正常；
   - 写信页 `ComposeView`（含 `contentEditable` 正文与标题/收件人输入框）右键可正常剪切/复制/粘贴/全选，且受控状态实时更新；
   - 阅读邮件正文划选一段文字或右键链接，弹出简洁「复制 / 复制链接 / 浏览器打开」菜单；
   - 空白处右键彻底静默，不再弹出 Edge 的「返回 / 刷新 / 另存为 / 打印 / 更多工具」。
4. **前端编译门禁**：`fnm exec --using=22 cmd /c "npx tsc --noEmit && npm run build"` 退出码 `0`。

### 5. 改动文件范围（纯前端）
- 新增 `src/components/DesktopContextMenuGuard.tsx`（全局原生右键菜单分流、素笺编辑/划词/链接菜单、生产桌面快捷键防护）
- `src/main.tsx`（主应用与 `ToastOverlayApp` 窗口统一挂载右键防护）

### 6. 给施工 AI 的可直接复制指令
> 请严格参照本规格书第 1–5 节及仓库根目录 `GEMINI.md` 施工，完整 Prompt 见本次架构师对话输出《AI Studio 施工专用 Prompt》。


---

## 功能规格书：桌面端列表顶栏防挤压重构（「已删除」标题被挤成半字与按钮重叠根治）(Desktop List Header Anti-Crowding Spec)

> **制定日期**：2026-12-30
> **架构基线**：`4020ffa`（v1.3.0）
> **涉及平台**：纯主仓前端 1 个文件 `src/views/MainInboxView.tsx`（第 2549–2663 行，零后端 / SQLite / 移动端回归）

---

### 1. 真机反馈与像素级根因

桌面端中间列表栏（`md:w-[320px] lg:w-[340px] xl:w-[360px]`）扣掉内边距仅宽 `312–352px`。
当前 `src/views/MainInboxView.tsx:2551-2662` 在标题行右侧 `<div className="flex items-center gap-1.5 shrink-0">` 中同时横向塞入了 **6 个不可收缩元素**：
- `[清空已删除]`（~96px）+ `[同步]`（~64px）+ `共 34 封`（~46px）+ `27 未读`（~52px）+ `done_all`（28px）+ `checklist`（28px）+ 间距（30px）≈ **`344px`**！
- 结果左侧 24px 标题 `<h1>`（「已删除」约 72px）被直接挤剩 0–16px，仅露出半个字「已」并与右侧按钮视觉踩踏；同理，长名称自定义文件夹或激活 `tagFilter` 标签徽章时也会触发同类挤压裁切。

---

### 2. 极简分层重构方案（`src/views/MainInboxView.tsx` 桌面中栏标题区）

#### 一、顶行（Row 1）：纯净「标题 + 单轨计数微徽章 + 统一 28×28 图标动作组」
- **左侧（`flex items-center gap-2 min-w-0 flex-1`）**：
  - 文件夹标题 `<h1>`：保留 `font-headline text-headline-lg text-light-on-surface truncate min-w-0`，`title` 悬停展示完整文件夹名与计数摘要（如 `已删除 · 共 34 封，27 封未读`）；
  - 紧随标题后的紧凑计数微信息（`shrink-0`）：
    - 非搜索态：当 `unreadCount > 0` 时，显示紧凑未读微徽章（`27 未读`，`px-1.5 py-0.5 rounded-md bg-light-primary/10 text-light-primary font-mono text-[11px] font-semibold leading-none`）；当 `unreadCount === 0` 时，仅以淡色等宽字显示简洁总数（如 `34 封` / `12 组`），彻底消除「共 34 封」与「27 未读」双坨占位；
    - 搜索态：下方已有完整的「本地全文匹配 N 封」状态栏，顶行不再重复堆叠「找到 N 封」。
- **右侧动作图标组（`flex items-center gap-0.5 shrink-0`）**：
  - 将「同步此文件夹」由带文字宽按钮统一瘦身为 **`28×28` 紧凑图标按钮**（`w-7 h-7 rounded-lg`，图标 `sync`，同步中 `animate-spin`，`aria-label` 与 `title` 清晰标明「同步此文件夹」），与旁边的 `done_all`（全部标为已读）与 `checklist`（批量选择）视觉高度与间距 100% 统一；
  - 右侧总宽收敛至 **≤ 88px**，即使在最窄的 `md:w-[320px]` 桌面列中，左侧标题与未读徽章依然享有 **220px+** 充裕空间，彻底杜绝任何挤压与重叠。

#### 二、上下文专属轻条（Row 1.5 — 仅在需要时出现，零日常噪音）
1. **「已删除」非空清空条（`activeFolder === 'trash' && folderEmails.length > 0 && onEmptyTrash && !isSearching`）**：
   - 置于标题行下方、分段筛选条上方，采用柔和浅红暖纸轻提示条（`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-light-error-container/35 border border-light-error/15`）：
     - 左侧：轻巧提示文案 `共 ${folderEmails.length} 封已删除邮件`（`font-body text-label-sm text-light-on-surface-variant truncate`）；
     - 右侧：克制醒目的危险操作按钮 **`[delete_sweep 清空已删除]`**（`shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-light-error/10 hover:bg-light-error/18 text-light-error font-label text-label-sm whitespace-nowrap transition-colors cursor-pointer disabled:opacity-60`），点击照常打开既有二次确认弹窗 `setEmptyTrashConfirmOpen(true)`。
   - **安全增益**：将高危「清空已删除」与高频「同步 / 全部已读」物理分层隔离，消除误触清空风险。
2. **标签筛选激活态（`tagFilter` 非空）**：
   - 独立置于标题行下方的一行紧凑芯片条（`flex items-center gap-1.5`），确保长标签名绝不挤占主标题宽度。

---

### 3. 合并追加：收起态侧边栏顶部图标偏右 2px 错位根治（`src/components/MailFolderStrip.tsx`）

#### 一、像素级实证根因（Tailwind v4 层级覆盖 + 缺 `shrink-0` 双重叠加）
通过像素级测量真实截图发现：
- 收起态（`52px`）下方「收件箱 / 已发送 / 草稿箱 / 归档 / 垃圾邮件 / 自定义文件夹 / 标签圆点」图标中心均严格落在按钮几何中心 **`x = 48.5`**；
- 而顶部 **「写新邮件 (`edit_square`)」**、**「展开侧栏 (`left_panel_open`)」** 以及中部的 **「折叠自定义文件夹 (`unfold_less`)」** 3 枚图标全部整体偏右 **`+1.5px ~ +2.0px`**（`x = 50.0 ~ 50.5`），且右边框被 `overflow: hidden` 截掉 1px！
- **精确根因**：
  1. `index.html` 加载的 Google Fonts 样式定义了**未分层（unlayered）**的 `.material-symbols-outlined { font-size: 24px; }`；在 Tailwind CSS v4 中，未分层规则优先级高于 `@layer utilities`，导致 `text-[19px]` / `text-[18px]` 全部失效，图标实际按 **`24px × 24px`**（`width: 1em`）渲染；
  2. 下方文件夹图标在 `<span className="material-symbols-outlined ... shrink-0">` 中带有 `shrink-0`，因此在 `w-5`（`20px`）居中槽内向左右对称各溢出 2px，视觉中心仍保住 `48.5`；
  3. 而上述 3 枚偏右图标**遗漏了 `shrink-0`**，在 `w-5`（`20px`）flex 槽内被压缩到 `20px` 宽，但内部 `24px` 字形从左侧起排并向右溢出被 `overflow: hidden` 裁切，直接造成视觉右偏 2px 与右边框残缺！

#### 二、彻底根治方案（`src/components/MailFolderStrip.tsx`）
1. **统一全部桌面侧栏行的图标槽几何（14 枚图标 0.0px 绝对对齐）**：
   - 将桌面侧栏所有按钮（写新邮件、展开/收起按钮、动画覆盖层接力展开钮、核心系统文件夹、自定义文件夹折叠钮、自定义文件夹项、个人标签项）的水平内边距统一改为 **`pl-2 pr-2`**（`8px`），图标槽统一升级为 **`w-6 h-6 shrink-0 inline-flex items-center justify-center`**（`24px × 24px`）；
   - 精确像素账：`<aside>` `px-1.5`（`6px`）+ 按钮 `pl-2`（`8px`）+ 图标槽 `w-6`（`24px`）+ `pr-2`（`8px`）+ `6px` = **`52px`**，展开态与收起态图标中心全部死锁在 **`26.0px`**！
2. **用 Tailwind v4 `!` 修饰符（`text-[20px]!` / `text-[18px]!`）突破 Google Fonts 未分层 `24px` 覆盖，并全量补齐 `shrink-0`**：
   - 侧栏所有 `.material-symbols-outlined` 统一补齐 **`shrink-0`**，并使用 **`text-[20px]!`**（自定义文件夹折叠钮 `unfold_more`/`unfold_less` 用 `text-[18px]!`），确保字号真正按 `20px` / `18px` 生效，在 `24×24px` 槽内绝对居中、0 裁切、0 偏移；
   - 同步为本规格书第 2 节中 `MainInboxView.tsx` 桌面中栏顶栏的 `sync` / `done_all` / `checklist`（`text-[18px]!`）与 `delete_sweep`（`text-[15px]!`）加上 `!` 与 `shrink-0`，彻底避免 `24px` 大图标撑爆 `28×28` 紧凑按钮！

---

### 4. QA 排雷与验收清单
1. **前端构建门禁**：`fnm exec --using=22 cmd /c "npx tsc --noEmit && npm run build"` 退出码 `0`。
2. **窄屏极限验证**：在 `md`（`320px`）、`lg`（`340px`）、`xl`（`360px`）中栏宽度下，切入「已删除（含未读）」「收件箱」「长名称自定义文件夹」及「叠加标签筛选」四种场景：标题完整清晰不挤字、无任何重叠、所有按钮（清空已删除 / 同步 / 全部已读 / 批量选择）功能与确认弹窗均保持原样。
3. **收起态垂直中轴线验证**：将侧边栏收起至 `52px` 窄图标列，自上而下「写新邮件 / 展开侧栏 / 收件箱 / 已发送 / 草稿箱 / 归档 / 已删除 / 垃圾邮件 / 折叠自定义文件夹 / 自定义文件夹 / 标签圆点」全部 14 枚图标严格居中对齐同一条垂直中轴线，零偏移、零右边框裁切，且展开/收起动画过渡期间图标 0px 横向抖动。
4. **无回归**：移动端（`< md`）顶栏与抽屉、侧栏右键菜单与弹窗均保持原样零影响。

### 5. 改动文件范围
- `src/views/MainInboxView.tsx`（桌面中栏标题区防挤压重构 + 回收站独立清空条 + 顶栏图标字号 `!` 加固）
- `src/components/MailFolderStrip.tsx`（桌面侧栏统一 `pl-2 pr-2` + `w-6 h-6` 图标槽 + 全量补齐 `shrink-0` 与 `text-[20px]!` / `text-[18px]!`）

### 6. 给施工 AI 的可直接复制指令
> 请严格参照本规格书第 1–5 节及仓库根目录 `GEMINI.md` 施工，完整 Prompt 见本次架构师对话输出《AI Studio 施工专用 Prompt》。


---

## 功能规格书：轻量 Markdown 发信签名 + 多账户独立签名 (Lightweight Markdown & Per-Account Email Signature Spec)

> **制定日期**：2026-12-31
> **架构基线**：`36e765c`
> **涉及平台**：统一 Rust 核心模型 `crates/linenmail-core`（仅 `UserProfile` 加向后兼容 `#[serde(default)]` 字段，零 SQLite 改表）+ 主仓前端 React（桌面 & Android 同步生效；跨端加密备份天然携带）

---

### 1. 设计目标与工程红线

1. **克制实用、零冗余依赖**：
   - 不引入重型 Markdown 解析库（避免包体积膨胀与 HTML 注入风险）；仅实现 4 项在邮件名片落款中最实用的安全语法：`**加粗**`、`*斜体*`、`[文字](url)` 超链接、`---` 分割线；
   - 不写 MD 语法的纯文本签名 100% 保持原样无感兼容。
2. **双轨发信兼容性铁律**：
   - 发信时必须同时生成 **兼容主流邮箱的内联样式 HTML（`text/html`）** 与 **剥离 MD 符号的干净纯文本（`text/plain`）**，绝不将原始 `**` 符号暴露给纯文本收件端；
   - 链接必须经过 `isSafeExternalUrl` 严格白名单校验（仅 `http://`、`https://`、`mailto:`），彻底杜绝 `javascript:` / `data:` XSS 注入。
3. **多账户独立签名零改表、永不失联**：
   - 复用存储在 SQLite `kv_store`（`user_profile` JSON）中的 `UserProfile`，新增 `account_signatures: HashMap<String, String>`；
   - **以归一化小写邮箱（`account.email.trim().to_lowercase()`）为键**（读取时兼容回退 `account.id`），既无需修改 `accounts` 表或凭证提交路径，又确保跨设备加密备份（`merge` / `replace`）与删号重绑后永不失联！

---

### 2. 全链路详细改造方案

#### 模块一：数据模型与清理兜底（`crates/linenmail-core/src/models.rs` + `db.rs` + `src/types/mail.ts`）
1. **`crates/linenmail-core/src/models.rs`**：
   - `UserProfile` 新增字段：
     ```rust
     #[serde(default)]
     pub account_signatures: std::collections::HashMap<String, String>,
     ```
   - `UserProfile::default()` 初始化为 `std::collections::HashMap::new()`。
2. **`crates/linenmail-core/src/db.rs`**：
   - `UserProfile` 已随 `ConfigBackupPayload.user_profile` 自动参与加密备份导出与导入，无需改表；
   - 在 `delete_account(&self, account_id: &str)` 删除账户前读取该账户邮箱，删除完成后若本地不再存在同邮箱账户，则顺手清理 `user_profile.account_signatures` 中对应 `email_lower` 与 `account_id` 键（严禁 `.unwrap()` / `.expect()`）；
   - 补充 1 条单元测试验证 `UserProfile.account_signatures` 的 JSON 向后兼容反序列化（旧 JSON 无该字段自动为空 Map）以及跨端加密备份往返保留。
3. **`src/types/mail.ts`**：
   - `UserProfile` 接口同步新增 `accountSignatures?: Record<string, string>;`。

#### 模块二：零依赖安全轻量 Markdown 签名引擎（新增 `src/utils/signatureMarkdown.ts`）
实现并导出以下纯函数（**零第三方依赖、零 `dangerouslySetInnerHTML`**）：
1. **`resolveSignatureForAccount(profile: UserProfile, account?: Pick<ConnectedAccount, 'id' | 'email'> | null): { text: string; isAccountOverride: boolean; accountKey: string | null }`**
   - 计算 `emailKey = account?.email?.trim().toLowerCase() || ''`；
   - 依次查找 `profile.accountSignatures?.[emailKey]` 与 `profile.accountSignatures?.[account?.id || '']`；
   - 若命中非空字符串（`val.trim().length > 0`），返回 `{ text: val, isAccountOverride: true, accountKey: emailKey || account?.id || null }`；否则回退 `{ text: profile.signature || '', isAccountOverride: false, accountKey: emailKey || account?.id || null }`。
2. **`hasSignatureMarkdownSyntax(raw: string): boolean`**
   - 精准检测是否包含：独立 `---`（≥ 3 个 `-`）行、合法 `[label](safeUrl)`、成对紧凑 `**text**`、成对紧凑 `*text*`（注意防误伤孤立 `*` 与 `2 * 3 * 4` 空格乘法）。
3. **`renderSignatureToInlineHtml(raw: string): string`**
   - 逐行解析（`\r\n` 统一为 `\n`）：
     - 独立 `---` 行 → `<hr style="border:none;border-top:1px solid #E5D5CB;margin:6px 0;" />`；
     - 普通行按安全 token 分词器解析 `[label](url)`、`**bold**`、`*italic*`（所有非标签文本一律 `escapeHtml` 严格转义；链接先验 `isSafeExternalUrl`，非法链接降级为转义纯文本）；
     - 内联样式遵循各大邮箱兼容规范：
       - 加粗：`<strong style="font-weight:600;color:#231914;">...</strong>`
       - 斜体：`<em style="font-style:italic;">...</em>`
       - 链接：`<a href="..." target="_blank" rel="noopener noreferrer" style="color:#903F00;text-decoration:underline;">...</a>`
     - 行间使用 `<br />` 连接（`<hr>` 前后不重复多余 `<br />`）。
4. **`renderSignatureToPlainText(raw: string): string`**
   - 独立 `---` 行 → `────────`；
   - `**text**` / `*text*` → 剥离星号输出 `text`；
   - `[label](url)` → 若 `label` 已等于 `url` 或等于剥离 `mailto:` 后的邮箱，则直接输出 `label`，否则输出 `${label} (${url.replace(/^mailto:/i, '')})`。
5. **`renderSignatureToReactNodes(raw: string): React.ReactNode`**
   - 直接复用同一词法分词器返回 React 元素数组（`<strong>`、`<em>`、`<a target="_blank" rel="noopener noreferrer">`、`<hr>`），**完全不碰 `dangerouslySetInnerHTML`**，用于设置页与写信页所见即所得实时预览！

#### 模块三：发信双轨序列化接入（`src/utils/composeRichText.ts`）
改造 `serializeEditorHtmlForSend(editorHtml, inlineImages, signature)`（第 568–587 行）：
1. `plainText` 尾部拼接 `--\n${renderSignatureToPlainText(trimmedSig)}`；
2. 判定 `const sigHasRich = hasSignatureMarkdownSyntax(trimmedSig);`；
3. 若 `ctx.hasRichFormatting || sigHasRich`：
   - 若正文此前尚未生成 HTML（例如纯文本输入），确保 `sanitizedHtml` 包含安全转义后的正文段落 HTML（避免纯正文丢失只剩签名！）；
   - 在 `sanitizedHtml` 末尾附加暖纸虚线签名容器：
     `<div style="margin-top:16px;padding-top:10px;border-top:1px dashed #DFD4CB;color:#6E5D53;font-size:13px;line-height:1.6;">${renderSignatureToInlineHtml(trimmedSig)}</div>`；
   - 返回 `hasRichFormatting: true` 与完整 `bodyHtml`；
4. 若正文与签名均无富文本/MD 语法，保持原有轻量纯文本发信（`bodyHtml: null`）。

#### 模块四：多账户独立签名配置 UI + 实时预览（`AccountSettingsView.tsx` & `MobileAccountCenter.tsx`）
1. **桌面端（`src/views/AccountSettingsView.tsx` `#signature-section`）**：
   - 顶部增加清爽的「签名作用域切换条」（`rounded-lg`，零药丸）：**「全局默认」** + 各已绑定邮箱账户（已配置专属签名的账户旁显示青碧小圆点 `w-1.5 h-1.5 rounded-full bg-light-secondary`）；
   - 编辑框上方提供轻巧的 4 枚快捷语法按钮（点击包裹选区或光标处插入）：`**B**`（加粗）、`*I*`（斜体）、`link`（插入链接模板 `[官网](https://)`）、`horizontal_rule`（插入 `---` 分割线），附带简洁单行语法提示；
   - 选中具体账户且当前留空时，提示「当前留空，发信时自动使用全局默认签名」，并提供一键「复制默认签名作为模板」按钮；已有专属签名时提供「恢复跟随默认」清除按钮；
   - 编辑框下方提供**实时暖纸落款预览框**（`renderSignatureToReactNodes`，边框左暖棕竖线，所见即所得；若当前账户留空，预览区淡灰提示「当前预览：跟随全局默认签名」并展示实际生效效果）。
2. **移动端（`src/components/MobileAccountCenter.tsx` `subPage === 'signature'`）**：
   - 同步支持账户作用域切换（全局默认 / 各绑定账户）与下方实时落款渲染预览，与桌面端 100% 一致。

#### 模块五：写信页发件账户自动联动签名（`src/views/ComposeView.tsx`）
- 初始加载时调用 `resolveSignatureForAccount(profile, initialSenderAccount)` 设置 `signatureText` 与 `includeSignature`；
- 新增 `signatureDirty` 标记（仅当用户在本次写信中主动修改了签名文本框或点击移除/恢复签名时置 `true`）；
- 监听 `selectedSenderAccountId` 变化：当用户切换发件邮箱且 `!signatureDirty` 时，自动切换为新发件账户的专属签名（或回退全局默认），并同步 `includeSignature`；若已手工微调过本次落款，则保持用户改动不覆盖；
- 写信页底部签名预览态（`!editingSignature`）改用 `renderSignatureToReactNodes(signatureText)` 渲染（展示真实加粗、斜体、链接、分割线效果，并在右侧小标签注明「专属签名」或「默认签名」），编辑态底部附带轻量 MD 语法提示。

---

### 3. QA 排雷与验收清单
1. **Rust 编译与单测**：`cargo test --manifest-path crates/linenmail-core/Cargo.toml` 全绿（含 `UserProfile.account_signatures` 反序列化兼容与备份往返单测）；`cargo check --manifest-path src-tauri/Cargo.toml` 与 `cargo check --manifest-path crates/linenmail-ohos/Cargo.toml` 全绿；零 `.unwrap()` / `.expect()`。
2. **前端构建门禁**：`fnm exec --using=22 cmd /c "npx tsc --noEmit && npm run build"` 退出码 `0`。
3. **安全与边界必查**：
   - `[恶意](javascript:alert(1))` 严禁渲染为 `<a>` 标签，必须按纯文本安全转义；
   - `2 * 3 * 4` 或 `foo_bar_baz` 严禁被误斜体；
   - 纯文本正文 + MD 签名发送时，正文内容完整保留在 `bodyHtml` 中绝不丢失，同时 `plainText` 中零原始 `**` 符号；
   - 写信页未改签名时切发件人自动换签名，改过签名后切发件人不覆盖用户手工改动。

### 4. 改动文件范围
- `crates/linenmail-core/src/models.rs` + `crates/linenmail-core/src/db.rs`（`UserProfile.account_signatures` + `delete_account` 孤立清理 + 单元测试）
- `src/types/mail.ts`（`UserProfile.accountSignatures`）
- 新增 `src/utils/signatureMarkdown.ts`（零依赖安全轻量 MD 签名引擎 + React 节点渲染 + 账户签名解析）
- `src/utils/composeRichText.ts`（双轨发信序列化接入）
- `src/views/AccountSettingsView.tsx` + `src/components/MobileAccountCenter.tsx`（多账户独立签名配置 + 快捷语法条 + 实时预览）
- `src/views/ComposeView.tsx`（切换发件账户自动联动签名 + MD 预览渲染）

### 5. 给施工 AI 的可直接复制指令
> 请严格参照本规格书第 1–4 节及仓库根目录 `GEMINI.md` 施工，完整 Prompt 见本次架构师对话输出《AI Studio 施工专用 Prompt》。

---

## Bug 修复规格书：根治 Windows 无边框窗口拖动永久死锁（绕开 `tao 0.37.3` `state.dragging` 卡死与 `DesktopTitleBar` 误触发治理）

> **制定日期**：2026-12-31
> **架构基线**：`714aff2`（`v1.3.1`）
> **用户反馈现象**：PC 桌面端（Windows 无边框 `decorations: false`）在弹出顶部更新提示横幅（`UpdateNoticeBanner`）或日常操作后，按住顶部自定义标题栏无法拖动软件窗口位置；只要拖一下窗口边缘修改窗口大小（Resize），立刻就又能拖动窗口位置了。

---

### 1. 铁证级根因解剖（为何「拖不动，但改一下大小立刻恢复」）

直接审查 `src-tauri/Cargo.lock` 锁定的 `tao 0.37.3` Windows 平台源码（`tao-0.37.3/src/platform_impl/windows/window.rs:485-519` 与 `event_loop.rs:977-985`）以及前端 [DesktopTitleBar.tsx](src/components/DesktopTitleBar.tsx)，锁定 **3 重精确叠加根因**：

1. **终极主因：`tao 0.37.3` Windows `start_dragging()` 存在永久状态死锁**
   - `win.start_dragging()` 底层进入 `tao::handle_os_dragging(HTCAPTION)`：
     - 先把互斥状态 `window_state.dragging` 置为 `true`；若已经是 `true`，直接 `return` 且返回 `Ok(())`，**什么都不做**。
     - 整个 `tao-0.37.3` 代码库中，**唯一**将 `state.dragging` 置回 `false` 的地方是 `event_loop.rs:977-982` 的 `WM_EXITSIZEMOVE` 消息处理！
   - 只要任意一次 `start_dragging()` 调用后 Windows **没有进入系统 Move 模态循环**（因此不会派发 `WM_EXITSIZEMOVE`），例如：
     - 单击标题栏就松手（异步 IPC 到达主线程时左键已松开或未移动）；
     - 双击标题栏最大化/还原（第 1 击 `mousedown` 已将 `dragging = true` 锁死，第 2 击走 `toggleMaximize()` 从未进入 SizeMove 循环）；
     - 窗口处于最大化/失焦态或刚弹出更新横幅时在标题栏轻点激活；
     **`state.dragging` 就会永久卡死在 `true`**，后续无论怎么按住标题栏猛拖，全部被 `tao` 静默丢弃！
   - **同时存在次生 Bug**：`tao-0.37.3/src/platform_impl/windows/window.rs:517` 向 `PostMessageW(WM_NCLBUTTONDOWN)` 传入了 `LPARAM(&points as *const _ as _)`（栈上局部变量地址指针而非 `MAKELPARAM(x, y)` 物理坐标），本身就容易导致异常坐标判断。
   - **为何“改一下窗口大小立刻能拖”**：拖拽窗口边框 Resize 走原生 Win32 `WM_NCHITTEST`，绕开了 `handle_os_dragging`；松手完成 Resize 时 Windows 必然派发 `WM_EXITSIZEMOVE`，**顺带把卡死的 `state.dragging` 重置回 `false`**，死锁瞬间解除！

2. **放大器：`DesktopTitleBar.tsx` 在 `mousedown` 零位移时立即调用 `startWindowDrag`**
   - 当前 `DesktopTitleBar.tsx:157-165` 在非最大化状态下，左键刚按下（尚未移动 1px、还不确定用户是要单击激活窗口还是双击最大化）就立刻发送 `start_window_drag` IPC；
   - 这导致每一次单击标题栏或双击标题栏都会必然踩中上述 `tao` 永久死锁，且第 1 击的拖动 IPC 会与第 2 击的 `toggleMaximize()` 形成竞态。

3. **辅助隐患：`commands.rs:1459-1461` 在拖动前主动 `win.set_focus()` 且未校验主鼠标键仍按下**
   - 在 Windows 上，异步 IPC 到达 Rust 时若用户已松开左键，仍向窗口发送 `WM_NCLBUTTONDOWN` 属于无效空发；而在 `ReleaseCapture()` 之前人为调 `win.set_focus()` 也可能干扰当前鼠标左键上下文（原生 `WM_NCLBUTTONDOWN(HTCAPTION)` 本身会自动激活前置窗口）。

---

### 2. 前后端协同治本方案（零新增第三方 Crate 依赖，全平台零回归）

#### 2.1 Rust 后端（`src-tauri/src/commands.rs`）：Windows 端绕开 `tao::start_dragging` 死锁，走原生 Win32 `WM_NCLBUTTONDOWN`
1. **新增私有模块 `#[cfg(target_os = "windows")] mod win32_drag`**（零 `Cargo.toml` 依赖变更，直接链接系统 `user32`）：
   - 最小化 FFI 声明 5 个标准 Win32 API：
     - `ReleaseCapture() -> i32`
     - `GetCursorPos(lp_point: *mut Point) -> i32`（`#[repr(C)] struct Point { x: i32, y: i32 }`）
     - `GetAsyncKeyState(v_key: i32) -> i16`
     - `GetSystemMetrics(n_index: i32) -> i32`（用 `SM_SWAPBUTTON = 23` 自动兼容左手鼠标用户，判断 `VK_RBUTTON = 0x02` 或 `VK_LBUTTON = 0x01`）
     - `PostMessageW(hwnd: *mut c_void, msg: u32, wparam: usize, lparam: isize) -> i32`
   - 提供 `is_primary_mouse_button_down() -> bool`：`GetAsyncKeyState(primary_vk) < 0`；
   - 提供 `start_native_caption_drag(hwnd_raw: usize) -> bool`：
     - 若 `hwnd_raw == 0 || !is_primary_mouse_button_down()` 直接返回 `false`（用户已松手绝不空发）；
     - 调用 `GetCursorPos(&mut pt)` 读取真实物理屏幕坐标；
     - **严格按 Win32 `MAKELPARAM` 打包坐标（完整支持多显示器副屏负坐标二进制补码）**：
       ```rust
       let x = (pt.x as i16 as u16) as usize;
       let y = (pt.y as i16 as u16) as usize;
       let lparam = (x | (y << 16)) as isize;
       ```
     - 调用 `ReleaseCapture()` 释放 WebView2 鼠标捕获；
     - 发送 `PostMessageW(hwnd_raw as *mut c_void, WM_NCLBUTTONDOWN /* 0x00A1 */, HTCAPTION /* 2 */, lparam) != 0`；
     - **全程不触碰 `tao` 内部有毒的 `window_state.dragging` 锁**，永不死锁，且 100% 保留 Windows 10/11 原生 Aero Snap 顶边最大化、分屏与跨显示器 DPI 拖动体验！

2. **改造 `start_window_drag`（`src-tauri/src/commands.rs:1441`）**：
   - **`#[cfg(not(desktop))]`**：保持 `let _ = (app, unmaximize_if_needed, cursor_x_ratio); Ok(())`，保证 Android 交叉编译零警告零报错；
   - **`#[cfg(target_os = "windows")]`**：
     1. 获取 `main` 窗口 `let Some(win) = app.get_webview_window("main") else { return Ok(()); };`；
     2. 先守卫检查 `if !win32_drag::is_primary_mouse_button_down() { return Ok(()); }`（松手直接忽略）；
     3. 若 `win.is_minimized().unwrap_or(false)` 先 `let _ = win.unminimize();`；
     4. 若 `unmaximize_if_needed.unwrap_or(false) && win.is_maximized().unwrap_or(false)`：保留现有「读取 `cursor_pos` → `win.unmaximize()` → 读取还原后 `outer_size` → 按 `cursor_x_ratio.clamp(0.15, 0.85)` 将窗口重定位至光标正下方」的丝滑拖离还原逻辑；
     5. 读取 `let hwnd_raw = win.hwnd().map_err(|e| format!("获取窗口句柄失败: {}", e))?.0 as usize;`（严禁 `.unwrap()` / `.expect()`）；
     6. 通过 `app.run_on_main_thread(move || { let _ = win32_drag::start_native_caption_drag(hwnd_raw); }).map_err(|e| format!("窗口拖动调度失败: {}", e))?;` 在主线程安全执行（内部会再次校验 `is_primary_mouse_button_down()`，彻底杜绝排队期间松手造成的幽灵拖动）；
   - **`#[cfg(all(desktop, not(target_os = "windows")))]`**：保留原有非 Windows（macOS / Linux）分支的 `win.start_dragging()` 逻辑，零回归。

#### 2.2 前端标题栏（`src/components/DesktopTitleBar.tsx`）：废除零位移盲发，统一移动阈值单次触发
1. **彻底移除 `mousedown` 瞬间（`if (!wasMaximized)` 分支）的立即 `startWindowDrag` 调用**：
   - 左键按下（`e.button === 0` 且未命中交互元素 `button, a, input, select, textarea, [data-no-drag="true"]`）时：
     - `e.preventDefault()` + 清理既有临时监听 `dragCleanupRef.current?.()`；
     - 若 `e.detail === 2`：直接 `getCurrentWindow().toggleMaximize()` 并返回（再也不会在第 1 击偷偷发拖动跟双击最大化打架！）；
     - 清理残留选区 `window.getSelection()?.removeAllRanges()`；
     - 记录起点 `(startX, startY) = (e.screenX, e.screenY)` 与水平比例 `cursorXRatio`（`clamp(0.15, 0.85)`）；
     - 注册临时 `window` 级 `mousemove` / `mouseup` / `blur` 监听：
       - 若 `(ev.buttons & 1) === 0` 立即 `cleanup()`；
       - 仅当移动距离 `Math.hypot(ev.screenX - startX, ev.screenY - startY) >= threshold`（非最大化 `3px` 几乎零感知跟手；最大化 `6px` 防止轻抖误还原）时，立即 `cleanup()` 并**单次调用** `mailService.startWindowDrag({ unmaximizeIfNeeded: true, cursorXRatio })`；
       - 注意 `unmaximizeIfNeeded` 统一传 `true`：因为只有在用户确已拖动超过阈值后才触发，后端始终以实时 `win.is_maximized()` 为准，彻底消除前后端最大化状态不同步引发的卡死！
2. **保留完备清理与跨路由一致体验**：
   - `useEffect` 卸载、`mouseup`、`blur` 时 100% 清理临时监听器，零泄漏；
   - 保持 `DesktopTitleBar` 在全路由及 `UpdateNoticeBanner` 展示期间 `z-40`、`shrink-0`、无遮挡、严禁叠加 `data-tauri-drag-region`。

---

### 3. QA 排雷与验收清单
1. **连续单击标题栏 10 次后再拖动**：每次单击不触发拖动、绝不锁死，第 11 次按住拖动立刻丝滑移动（彻底击毙原 `tao` 永久死锁）。
2. **双击标题栏最大化 → 再双击还原 → 立即拖动**：全程流畅无卡死；最大化状态下单击标题栏不误还原，按住拖动 `>= 6px` 丝滑还原并跟随光标移动。
3. **弹出更新横幅（`UpdateNoticeBanner`）期间拖动**：弹出“发现素笺新版本”横幅后，无论先点击横幅/标题栏还是直接按住顶部标题栏拖动，无需先修改窗口大小即可一次丝滑拖动。
4. **Windows Aero Snap 与多显示器**：拖至屏幕顶边可触发最大化、拖至左右边缘可分屏、在主屏左侧/上方负坐标副屏中拖动窗口位置不瞬移不报错。
5. **编译与安全门禁**：
   - `fnm exec --using=22 cmd /c "npx tsc --noEmit && npm run build"` 0 报错；
   - `cargo check --manifest-path src-tauri/Cargo.toml` 与 `cargo test --manifest-path src-tauri/Cargo.toml --lib` 全绿；
   - Rust 新增代码 0 `.unwrap()` / `.expect()`，且 `#[cfg(target_os = "windows")]` / `#[cfg(all(desktop, not(target_os = "windows")))]` / `#[cfg(not(desktop))]` 三分支完整隔离，不破坏 macOS / Android 构建。

### 4. 改动文件范围
- `src-tauri/src/commands.rs`（新增 `#[cfg(target_os = "windows")] mod win32_drag` 并重构 `start_window_drag` 绕开 `tao` 死锁）
- `src/components/DesktopTitleBar.tsx`（废除 `mousedown` 零位移立即触发，改为统一移动阈值单次触发 + 始终 `unmaximizeIfNeeded: true`）

### 5. 给施工 AI 的可直接复制指令
> 请严格参照本规格书第 1–4 节及仓库根目录 `GEMINI.md` 施工，完整 Prompt 见本次架构师对话输出《AI Studio 施工专用 Prompt》。
