# LinenMail 架构与代码验收报告

## 审查元数据

- **验收模式**：模式 B（架构师 + Bug 猎人双视角三端跨平台验收）
- **审查日期**：2026-12-10
- **审查对象**：`96cb3f0` — `feat(android): add native APK installation support for updater`（5 files changed, +439 / -42）
- **改动文件**：`scripts/patch-android-project.mjs`、`src-tauri/src/models.rs`、`src-tauri/src/updater.rs`、`src/types/mail.ts`、`src/views/SystemSettingsView.tsx`
- **验收结论**：`**[REJECT]**`（前后端编译、Rust 单测与 Manifest/FileProvider 防冲突设计均非常出色；但深度排雷发现 **1 处真机必现的 `[严重/闪退级]` 路径白名单拦截 Bug**，会导致 Android 真机点击「安装新版 APK」时直接拒绝安装，需定向修复 1 个文件即可复检转 `[PASS]`）

---

## 一、编译、单元测试与跨平台审计

| 检查项 | 执行环境 / 命令 | 结果 | 实测数据 |
| --- | --- | --- | --- |
| 前端 TypeScript 类型检查 | Node `v22.21.1` / `npm run lint` | **PASS** | 退出码 `0`，耗时 `2.80s`，0 错误 |
| 前端生产构建 | Node `v22.21.1` / `npm run build` | **PASS** | 退出码 `0`，耗时 `2.84s`（Vite built in `1.15s`） |
| Rust 后端编译检查 | `cargo check --manifest-path src-tauri/Cargo.toml` | **PASS** | 退出码 `0`，耗时 `24.21s`（零新增 warning） |
| Rust 自动更新单元测试 | `cargo test --manifest-path src-tauri/Cargo.toml --lib updater` | **PASS** | 退出码 `0`，耗时 `46.01s`（**4 passed, 0 failed**） |
| Android 补丁脚本语法检查 | `node --check scripts/patch-android-project.mjs` | **PASS** | 退出码 `0` |
| Rust Android 条件编译块人工审计 | 逐行核查 `updater.rs:949-960` 与 `1069-1110` | **PASS** | 全程零 `.unwrap()` / `.expect()`，符号可见性与 `InstallUpdateResult` 字段对齐无误 |
| Android 真机路径与 Kotlin 桥接审计 | 核查 `lib.rs:183` vs `patch-android-project.mjs:284-293` | **FAIL** | 发现真机必现路径拒绝 Bug（见下方问题 #1） |

---

## 二、架构红线与运行时 Bug 猎杀核查

- **架构红线 1（凭证零泄露 & 最小权限边界）**：**PASS** — 未触碰任何密钥与 `aiClient.ts`；Android 端延续 Rust 安装前二次 SHA-256 校验 + 目录穿越校验。
- **架构红线 2（数据库与便携模式）**：**PASS** — 零 SQLite Schema 变更，桌面端 Windows NSIS / 便携版 / macOS DMG 逻辑无损。
- **Bug 猎杀清单 1–2（IPC 契约一致性 / Rust 零 Panic）**：**PASS** — `InstallUpdateResult.file_path`（`Option<String>` ↔ `filePath?: string | null`）两端严格对齐。
- **Bug 猎杀清单 3（Manifest Merger 防冲突 & `onResume` 防死循环）**：**PASS** — `patchManifest()` 自动探测已有 `FileProvider` 并复用其 `authorities` 与 `@xml/...` 路径文件；`onResume()` 先消费清空 `pendingInstallApkPath` 再检查授权，避免拒绝授权后无限跳转系统设置。
- **Bug 猎杀清单 4（Android 真机私有根目录兼容性）**：**FAIL** — 见下方缺陷 #1。

---

## 三、分级问题清单

### `[严重/闪退级]`

1. **`scripts/patch-android-project.mjs:284-293`：`resolveTrustedApkFile` 遗漏 `applicationContext.dataDir`，导致 Android 真机点击「安装新版 APK」时 100% 被拒绝报错！**
   - **位置**：`scripts/patch-android-project.mjs:284-293`（对照 `src-tauri/src/lib.rs:183`）
   - **根因**：
     - `src-tauri/src/lib.rs:183` 优先采用 `app.path().app_data_dir()` 作为 `db.data_dir`。在 Tauri v2 Android 上，该目录对应应用私有根目录 `applicationContext.dataDir`（例如 `/data/user/0/cn.linenmail.desktop`），而不是 `files/` 子目录；
     - 因此 Rust `updater.rs` 下载的 APK 实际保存在 `/data/user/0/cn.linenmail.desktop/updates/LinenMail_<ver>_android-arm64.apk`；
     - 但 `MainActivity.kt:284-287` 的 `allowedRoots` 仅包含 `applicationContext.filesDir`（`.../files`）与 `applicationContext.cacheDir`（`.../cache`），**漏掉了 `applicationContext.dataDir`**；
     - 真机点击「安装新版 APK」时，`isAllowed` 恒为 `false`，直接返回「拒绝安装非受信任目录的 APK 文件」，导致整个应用内安装功能在真机完全不可用！
   - **修复方案**：
     - 在 `resolveTrustedApkFile` 中将 `allowedRoots` 扩展为同时包含 `applicationContext.dataDir`（API 24+，低版本回退 `File(applicationContext.applicationInfo.dataDir)`）、`applicationContext.filesDir` 与 `applicationContext.cacheDir`；
     - 同时强校验 `candidate.parentFile?.name == "updates"`（进一步收紧安全边界，仅放行应用私有目录 `updates/` 内的 `.apk`）；
     - 放行后，已有的 `resolveApkContentUri`（第 296–311 行）会在 `FileProvider.getUriForFile` 遇到 `dataDir/updates/` 路径抛出 `IllegalArgumentException` 时，自动将其安全复制到 `cacheDir/updates/linenmail-install.apk` 再生成合法 `content://` URI，全链路瞬间贯通！

### `[逻辑/体验级]`

2. **`scripts/patch-android-project.mjs:313-331` & `370-380`：`installApk` 异常分层与 Kotlin 字符串模板清晰度优化**
   - **位置**：`scripts/patch-android-project.mjs:313-331`、`370-380`
   - **现象与建议**：
     1. 建议将 `resolveApkContentUri(targetFile)` 与 `Intent` 构造提前在 `installApk` 中同步完成后，再把已就绪的 `installIntent` 传给 `runOnUiThread { startActivity(installIntent) }`，使 `IOException` / `IllegalArgumentException` 的捕获路径更清晰、确保返回 `"launched"` 前 APK 已完成复制与 `content://` URI 授权准备；
     2. 第 373–379 行在 Kotlin 字符串模板 `${...}` 中嵌套双引号（如 `"\${e.message ?: "请尝试手动安装"}"`）建议提取 `val detail = e.message?.takeIf { it.isNotBlank() } ?: "..."` 写为 `"未找到 Android 系统安装器：$detail"`，代码更干净稳妥。

---

## 四、复检通过条件

1. 修复 `scripts/patch-android-project.mjs` 中 `resolveTrustedApkFile` 遗漏 `applicationContext.dataDir` 的阻断 Bug，并叠加 `candidate.parentFile?.name == "updates"` 校验。
2. 顺带理顺 `installApk` 的同步 URI 准备与 `val detail` 写法。
3. 保持 `npm run lint`、`npm run build`、`cargo check` 与 `node --check scripts/patch-android-project.mjs` 全绿（其他 4 个文件无问题，无需返工）。
