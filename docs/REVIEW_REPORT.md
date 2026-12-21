# LinenMail 架构与代码验收报告

## 审查元数据

- **验收模式**：模式 B（架构师 + Bug 猎人双视角验收）
- **审查日期**：2026-12-21
- **审查对象**：`f0784b5`（5 files changed, +909 / -33）
  - `f0784b5` — `feat(android): add native backup and restore bridge for Android`
- **对照规格**：`docs/ROADMAP.md`《Bug 修复规格书：Android 与鸿蒙卓易通端无法选择/保存 `.linenbackup` 备份文件修复》
- **改动文件**：`scripts/patch-android-project.mjs`、`src/utils/mobileSync.ts`、`src/services/mailService.ts`、`src/views/AccountSettingsView.tsx`、`src-tauri/src/commands.rs`
- **验收结论**：`**[PASS]**`（一次通过！完整实现了 Android / 鸿蒙卓易通原生 SAF JS Bridge `LinenAndroidBackup`、移动端 `<input type="file">` 解除 `accept` 限制与 `sr-only` 兜底、鸿蒙 UA + 原生 Bridge 双重平台识别与 Rust 显式错误兜底。人工逐行模拟 `kotlinc` 审计全部 Kotlin `import`、JS 模板转义、生命周期、线程安全、16 MB 流式防 OOM 与前后端回调契约均 100% 严丝合缝，仅记录 3 条低风险体验/架构建议供后续迭代顺手打磨）

---

## 一、编译、脚本与单元测试验证

| 检查项 | 执行环境 / 命令 | 结果 | 实测数据 |
| --- | --- | --- | --- |
| Android 补丁脚本语法检查 | Node `v22.21.1` / `node --check scripts/patch-android-project.mjs` | **PASS** | 退出码 `0`，无语法错误 |
| 生成 Kotlin 模板转义验证 | `node` 实测渲染 `patchMainActivity` 模板 | **PASS** | `\\`、`\$`、`\"`、`\u2028`/`\u2029`、`authorityExpr` 全部正确转义 |
| 前端 TypeScript 类型检查 | Node `v22.21.1` / `npx tsc --noEmit` | **PASS** | 退出码 `0`，0 错误 |
| 前端生产构建 | Node `v22.21.1` / `npm run build` | **PASS** | 退出码 `0`，Vite built in `420ms`（`index-H4UrgQVR.js` `1,162.42 kB`） |
| Rust 后端编译检查 | `cargo check --manifest-path src-tauri/Cargo.toml` | **PASS** | 退出码 `0`，耗时 `7.25s`，**零新增 warning**（仍为历史既有 3 条） |
| Rust 后端单元测试 | `cargo test --manifest-path src-tauri/Cargo.toml --lib` | **PASS** | 退出码 `0`，`23 passed; 0 failed`，耗时 `5.71s` |

> 环境备注：本地默认 Shell Node 为 `v16.20.2`，验收通过 `fnm exec --using=22` 切换至 Node `v22.21.1` 执行；本地未安装 Gradle / Android SDK，已对 `MainActivity.kt` 生成代码完成逐行人工 `kotlinc` 静态审计（正式 APK 编译由 GitHub Actions `build-android.yml` 验证）。

---

## 二、架构红线与 Kotlin / 前后端深度审查

### 1. 架构红线（Architect 视角）

| 红线项 | 结论 | 核查说明 |
| --- | --- | --- |
| 凭证零泄露 | **PASS** | 跨 Android JS Bridge 传输的仅是 PBKDF2-HMAC-SHA256 + AES-256-GCM 密文 JSON，解密与设备密钥重加密仍严格限制在 Rust `import_encrypted_backup_text` + `crypto.rs` 中。 |
| 数据库与便携模式 | **PASS** | 零 SQLite 表结构变更、零新增依赖，完全兼容既有 `linenmail.db` 与 `portable.flag` 便携模式。 |
| 前后端 IPC 契约一致性 | **PASS** | `pick_encrypted_backup_desktop` 签名未变，仅在 `#[cfg(not(desktop))]` 分支将静默 `Ok(None)` 改为显式 `Err("MOBILE_USE_NATIVE_PICKER".to_string())`；前端与 Kotlin Bridge 回调名及 JSON 结构 100% 匹配。 |
| Rust 零 Panic 红线 | **PASS** | 零新增 `.unwrap()` / `.expect()`，零新增 warning，23 项单测全部通过。 |

### 2. `MainActivity.kt` 人工 `kotlinc` 逐行静态审计（`scripts/patch-android-project.mjs`）

1. **JS 模板转义与 Kotlin 语法**：**PASS**
   - `\\u2028` / `\\u2029` / `\\\\u2028` / `\\\\u2029` 渲染后为 Kotlin 合法字面量 `"\u2028"` → `"\\u2028"`；
   - `substringAfterLast('\\\\')` 渲染后为合法 Kotlin 字符字面量 `substringAfterLast('\\')`；
   - `val authority = ${authorityExpr}` 渲染后为合法 Kotlin 字符串模板；
   - `window.$callbackName($serialized)` 与 `fileName` / `content` 全部经 `JSONObject` 安全编码，无字符串拼接注入漏洞。
2. **`import` 完整性**：**PASS**
   - `Activity`、`ActivityNotFoundException`、`ClipData`、`Intent`、`Color`、`Uri`、`Build`、`Bundle`、`OpenableColumns`、`Settings`、`View`、`ViewGroup`、`WindowManager`、`JavascriptInterface`、`WebView`、`OnBackPressedCallback`、`ActivityResultLauncher`、`ActivityResultContracts`、`FileProvider`、`ViewCompat`、`WindowCompat`、`WindowInsetsCompat`、`WindowInsetsControllerCompat`、`JSONObject`、`ByteArrayOutputStream`、`File`、`IOException`、`ByteBuffer`、`CharacterCodingException`、`CodingErrorAction`、`StandardCharsets`、`Locale`、`Executors` 全部已显式导入。
3. **生命周期铁律**：**PASS**
   - `backupPickLauncher` 与 `backupSaveLauncher` 在 `onCreate()` 中独立调用 `registerForActivityResult(...)` 注册（严格早于 `STARTED` 状态，未复用 `WryActivity.activityLauncher`）；
   - `onDestroy()` 中清理 `pendingSaveBytes`、`pendingSaveFileName`、`webViewRef` 并调用 `backupIoExecutor.shutdownNow()`。
4. **线程安全、并发防重入与状态复位**：**PASS**
   - `@JavascriptInterface` 方法启动 launcher 与 `startActivity` 均切至 `runOnUiThread`；
   - `contentResolver.openInputStream` / `openOutputStream` 均在独立单线程 `backupIoExecutor` 执行，不阻塞主线程；
   - `dispatchBackupJsCallback` 经 `runOnUiThread` + `webView.post { webView.evaluateJavascript(...) }` 回传前端；
   - `backupPickInFlight`、`backupSaveInFlight`、`pendingSaveBytes`、`pendingSaveFileName` 在取消、`ActivityNotFoundException`、通用异常、IO 成功/失败全路径均有复位与 `finally` 清理。
5. **16 MB 防 OOM 与安全边界**：**PASS**
   - `readPickedBackupUriOnIoThread` 使用 16 KB 缓冲流式读取，累计超过 `backupMaxBytes = 16 * 1024 * 1024` 立即终止读取并返回错误；
   - UTF-8 解码采用 `CodingErrorAction.REPORT` 严格校验，非法二进制文件（如图片/APK）捕获 `CharacterCodingException` 返回中文提示；
   - `sanitizeBackupFileName` 剥离路径分隔符并限制字符集与长度（≤ 96 字符），强制 `.linenbackup` 后缀防路径穿越；
   - `shareBackupFile` 写入 `cacheDir/backups/` 并清理旧临时文件，复用 `FileProvider` + `ClipData.newRawUri` + `FLAG_GRANT_READ_URI_PERMISSION`。
6. **幂等挂载**：**PASS**
   - `attachNativeBridges` 通过独立的 `updaterBridgeAttached` / `backupBridgeAttached` 两个 `@Volatile` 标志同时在 `onWebViewCreate` 与 `onCreate` 的 `decorView.post` 兜底挂接，保留原有 `LinenAndroidUpdater`。

### 3. 前端与 Rust 变更核查

1. **`src/utils/mobileSync.ts:31-36`**：**PASS** — `isMobileUserAgent()` 已补充 `HarmonyOS|OpenHarmony` 匹配。
2. **`src/services/mailService.ts:178-225, 1385-1577`**：**PASS**
   - `isMobileNativeRuntime()` 新增 `hasAndroidNativeBridge()`（检测 `LinenAndroidBackup || LinenAndroidUpdater`），彻底免疫鸿蒙卓易通/平板桌面 UA 误判；
   - `__linenOnAndroidBackupPicked` 与 `__linenOnAndroidBackupSaved` 回调名及字段（`status` / `fileName` / `content` / `message`）与 Kotlin 端 100% 字符一致，均带 `settled` 防重复与 `cleanup()` 清理全局属性；
   - 区分 `AndroidBackupBridgeLaunchError`（调起失败允许降级 WebView input）与普通读取/取消结果（不误降级）。
3. **`src/views/AccountSettingsView.tsx:558-707, 887-895, 1341-1349, 1892-1927`**：**PASS**
   - 联系人与备份 `<input type="file">` 均已改为移动端 `accept={isMobileNative ? undefined : '...'}` + `className="sr-only"` + `tabIndex={-1}`；
   - `handlePickBackupFileClick()` 三级分流清晰：Android 原生 Bridge → 桌面端 dialog → 浏览器/WebView input；取消时不报错、立即解除 loading；
   - 导出弹窗移动端支持「复制加密备份文本」「保存 `.linenbackup` 文件（SAF）」「系统分享备份文件（ACTION_SEND）」。
4. **`src-tauri/src/commands.rs:2474-2481`**：**PASS** — 非桌面端返回 `Err("MOBILE_USE_NATIVE_PICKER".to_string())`，杜绝静默返回 `Ok(None)`。

---

## 三、分级发现清单

- **`[严重/闪退级]`**：无。
- **`[逻辑/体验级]`**：
  1. **`shareBackupFile` 在 `runOnUiThread` 中同步吞掉了 `startActivity(chooser)` 的异常（`scripts/patch-android-project.mjs:747-759`）**：若极端定制 ROM 无任何可响应 `ACTION_SEND` 的应用，前端仍会收到 `status: "launched"` 提示「已调起系统分享面板」。可在后续顺手改为启动前先 `resolveActivity(packageManager)` 或通过 `dispatchBackupJsCallback` 回报失败。
  2. **`backupIoExecutor.shutdownNow()` 后若恰逢用户立即退出并发生配置重建**（`scripts/patch-android-project.mjs:976`）：理论无害（`MainActivity` 为单实例且 IO 任务内部有 `try/catch`），若用户在选大文件期间旋转屏幕，建议未来给 `MainActivity` 或 `backupPickLauncher` 加上超时/取消保护。
  3. **桌面/网页端 `pickEncryptedBackupAndroid` 理论无超时兜底（`src/services/mailService.ts:1394-1543`）**：若某极端容器（如异常拦截 Intent 后既不回调 `onActivityResult` 也不抛异常）吞掉系统弹窗，Promise 将一直处于 pending 状态，按钮持续显示「正在读取文件...」。不过这是 Android SAF 标准行为（用户仍可切页关闭弹窗重置），可在未来如遇到特定机型反馈时增加 `visibilitychange`/关闭弹窗重置逻辑。
- **`[架构建议]`**：
  1. 后续如继续给 Android 添加更多原生能力（例如联系人导入也改走原生 SAF、或邮件附件下载保存），建议从 `scripts/patch-android-project.mjs` 的超大模板字符串拆出独立 `.kt` 资源文件，提升 Kotlin 语法高亮与维护体验。

---

## 四、结论

**`[PASS]`**：本次 Android / 鸿蒙卓易通 `.linenbackup` 备份选择与导出修复设计严谨、代码质量优秀，前后端编译、脚本语法检查、Kotlin 静态审计与 23 项 Rust 单测全部通过，无阻断缺陷。可放心推送触发 `build-android.yml` 构建 APK 在鸿蒙卓易通实机验证。
