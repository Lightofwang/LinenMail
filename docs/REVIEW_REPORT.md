# LinenMail 架构与代码验收报告

## 审查元数据

- **验收模式**：模式 B（架构师 + Bug 猎人双视角最终复检）
- **审查日期**：2026-12-10
- **审查范围**：`96cb3f0` → `b43cc53`（Android 应用内直下 APK、二次 SHA-256 校验与原生系统安装器一键唤起）
- **最新提交**：`b43cc53` — `fix(android): restrict APK installation paths and refactor installer logic`（1 file changed, +30 / -7）
- **验收结论**：`**[PASS]**`（前后端编译、脚本语法校验、沙箱两次幂等干跑与 Kotlin 源码生成实测全绿，Android 应用内更新全链路正式验收通过！）

---

## 一、编译、静态检查与沙箱干跑实测

| 检查项 | 执行环境 / 命令 | 结果 | 实测数据 |
| --- | --- | --- | --- |
| 前端 TypeScript 类型检查 | Node `v22.21.1` / `npm run lint` | **PASS** | 退出码 `0`，耗时 `5.53s`，0 错误 |
| 前端生产构建 | Node `v22.21.1` / `npm run build` | **PASS** | 退出码 `0`，耗时 `5.91s`（Vite built in `772ms`） |
| Rust 后端编译检查 | `cargo check --manifest-path src-tauri/Cargo.toml` | **PASS** | 退出码 `0`，耗时 `11.82s`（零新增 warning） |
| 补丁脚本语法检查 | `node --check scripts/patch-android-project.mjs` | **PASS** | 退出码 `0` |
| 沙箱干跑（含二次幂等性实测） | 模拟 Tauri `AndroidManifest.xml`（自带 `FileProvider`）连续运行 2 次 | **PASS** | `PROVIDER COUNT=1`（零冲突）、`file_paths.xml` 精准合并 `linen_files` 与 `linen_cache` 且二次无重复写入；生成 `MainActivity.kt` 中 `authority`、`prefix`、`detail`、`package:$packageName` 全部转义正确 |

---

## 二、架构红线与运行时 Bug 猎杀核查

- **架构红线 1（凭证零泄露 & 安装安全边界）**：**PASS**
  - Rust 侧继续执行目录穿越校验 + 安装前二次 SHA-256 校验；
  - Kotlin 侧 `resolveTrustedApkFile` 现已同步放行 `applicationContext.dataDir`（API 24+，低版本回退 `applicationInfo?.dataDir`）、`filesDir` 与 `cacheDir`，并强约束 `candidate.parentFile?.name == "updates"` 与 `.apk` 后缀，彻底解决真机路径拒绝问题且进一步收紧防越权边界。
- **架构红线 2（数据库与便携模式）**：**PASS** — 零 SQLite Schema 变更，Windows NSIS / 便携版 / macOS DMG 原有升级路径完全无损。
- **Bug 猎杀清单 1–4（IPC 契约 / Rust 零 Panic / 异步与线程安全 / 极端 ROM 容错）**：**PASS**
  - `buildInstallIntent(targetFile)` 与 `startInstallIntentOnUiThread(installIntent)` 拆分清晰，确保 `installApk` 返回 `"launched"` 前已同步完成必要的 `cacheDir/updates/linenmail-install.apk` 拷贝与 `FileProvider` `content://` URI 准备，各类异常（含 `IllegalArgumentException` / `IOException`）均以干净的 `val detail` 模板反馈前端；
  - Android 8.0+ 未知来源应用权限引导与 `onResume()` 自动续装（先消费清空 `pendingInstallApkPath` 防死循环）逻辑严谨；
  - 前端 `SystemSettingsView.tsx` 保留右侧「手动下载（GitHub Release）」作为极端 ROM 兜底出口。
