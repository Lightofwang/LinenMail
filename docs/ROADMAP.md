# LinenMail 功能基线与演进路线图 (ROADMAP)

## 已完成核心基线 (v1.x)
- [x] **协议与收发**：IMAP (`BODY.PEEK[]`) 增量拉取、SMTP 加密发送、未读/星标/删除状态反向同步 (`mail_protocol.rs`)
- [x] **本地存储与加密**：SQLite (`rusqlite`) 持久化、AES-256-GCM 凭证本地加密 (`db.rs`, `crypto.rs`)
- [x] **附件与便携模式**：原生文件选择与另存为、按需重下载、缓存清理、`portable.flag` 便携目录支持
- [x] **整理与自动化**：智能文件夹、自定义标签、`AND/OR` 过滤规则与历史追溯、黑名单拦截
- [x] **AI 助手与桌面体验**：多模型接口润色/翻译/摘要、系统托盘常驻、定时发信调度、夜间免打扰通知

## 待补齐架构加固与演进池 (Backlog)
- [ ] **P0 - 安全边界加固**：确认 `aiClient.ts` 的 API 请求走 Rust 后端转发，确保解密后的 API Key 彻底不出 Rust 内存
- [ ] **P0 - IMAP 多文件夹与状态机完善**：支持 Sent / Trash / Spam 双向同步，增加 `UIDVALIDITY` 变更检测与服务端彻底删除（Expunge）本地清理
- [ ] **P1 - 跨平台自动更新引擎与发布清单**：基于 Rust 原生 `updater.rs` + 多平台 `latest.json`（含 SHA-256 校验），适配 Windows NSIS / Windows 便携版 / macOS Ad-Hoc DMG / Android APK
- [ ] **P1 - 富文本 HTML 邮件安全渲染**：保留原始 HTML 字段，前端引入 `iframe sandbox` + 远程追踪像素默认拦截开关
- [ ] **P1 - SQLite 并发与搜索优化**：确认开启 `WAL` 模式，引入 FTS5 全文检索索引提升万级邮件搜索速度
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
