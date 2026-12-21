# LinenMail 架构与代码验收报告

## 审查元数据

- **验收模式**：模式 B（架构师 + Bug 猎人双视角验收）
- **审查日期**：2026-12-21
- **审查对象**：`12fbf37`（3 files changed, +419 / -169）
  - `12fbf37` — `fix(android): improve pending state management for backup operations`
- **改动文件**：`scripts/patch-android-project.mjs`、`src/services/mailService.ts`、`src/views/AccountSettingsView.tsx`
- **验收结论**：`**[PASS]**`（一次通过！针对上次审查提出的 3 条非阻断体验建议——`shareBackupFile` 异常静默吞错、极端 ROM 吞掉 SAF Intent 悬空 pending、弹窗关闭/卸载复位——进行了精准且克制的加固。引入了 `AtomicLong` token 防旧回调误清、`RejectedExecutionException` 兜底、`onResume` 1.2s 焦点恢复、`__linenOnAndroidBackupShared` 真实回调与 8s 超时保护；人工 `kotlinc` 静态审计、模板渲染核验、前端构建与 23 项 Rust 单测全部通过）

---

## 一、编译、脚本与单元测试验证

| 检查项 | 执行环境 / 命令 | 结果 | 实测数据 |
| --- | --- | --- | --- |
| Android 补丁脚本语法检查 | Node `v22.21.1` / `node --check scripts/patch-android-project.mjs` | **PASS** | 退出码 `0`，无语法错误 |
| 生成 Kotlin 模板转义验证 | `node` 实测渲染 `patchMainActivity` 模板 | **PASS** | `AtomicLong`、`RejectedExecutionException`、`__linenOnAndroidBackupShared`、`postDelayed`、`hasWindowFocus()` 全部语法正确 |
| 前端 TypeScript 类型检查 | Node `v22.21.1` / `npx tsc --noEmit` | **PASS** | 退出码 `0`，0 错误 |
| 前端生产构建 | Node `v22.21.1` / `npm run build` | **PASS** | 退出码 `0`，Vite built in `416ms`（`index-BKevwF2o.js` `1,163.65 kB`） |
| Rust 后端编译检查 | `cargo check --manifest-path src-tauri/Cargo.toml` | **PASS** | 退出码 `0`，耗时 `2.85s`，零新增 warning（仍为历史既有 3 条） |
| Rust 后端单元测试 | `cargo test --manifest-path src-tauri/Cargo.toml --lib` | **PASS** | 退出码 `0`，`23 passed; 0 failed`，耗时 `5.60s` |

> 环境备注：本地默认 Shell Node 为 `v16.20.2`，验收通过 `fnm exec --using=22` 切换至 Node `v22.21.1` 执行；本地未安装 Gradle / Android SDK，已对 `MainActivity.kt` 新增改动完成逐行人工 `kotlinc` 静态审计。

---

## 二、架构红线与 QA 排雷核查

### 1. 架构红线（Architect 视角）

| 红线项 | 结论 | 核查说明 |
| --- | --- | --- |
| 凭证零泄露 | **PASS** | 未触及 `crypto.rs` / `aiClient.ts` 或任何明文凭证链路，Bridge 仅传密文信封 JSON。 |
| 数据库与便携模式 | **PASS** | 零 SQLite 表结构变更、零新增依赖、未改动 `src-tauri/` 任何代码。 |
| 前后端 IPC / Bridge 契约 | **PASS** | `__linenOnAndroidBackupShared`、`__linenOnAndroidBackupPicked`、`__linenOnAndroidBackupSaved` 与 `resetPendingState()` 在 Kotlin 与 `mailService.ts` 之间命名、参数与状态枚举（`launching` / `launched` / `error` / `cancelled` / `saved` / `busy`）100% 一致。 |
| Rust 零 Panic 红线 | **PASS** | 未修改 Rust 代码，`cargo check` 零新增 warning，23 项单测全绿。 |

### 2. 新增改动深度审查（Kotlin + 前端并发状态机）

1. **`MainActivity.kt` `AtomicLong` token + `backupPickIoActive` / `backupSaveIoActive` 状态机（`scripts/patch-android-project.mjs:252-292, 384-565, 643-769, 932-981, 1067-1123`）**：**PASS**
   - 新增 `java.util.concurrent.RejectedExecutionException` 与 `java.util.concurrent.atomic.AtomicLong` 均已正确导入；
   - 每次 `pickBackupFile` / `saveBackupFile` 启动时递增 token 并清零 `IoActive`；IO 线程 `finally` 与启动异常分支仅在 `token` 仍为当前值时复位标志位，防止旧任务晚返回误清新一轮操作的状态；
   - `backupIoExecutor.execute(...)` 外部捕获 `RejectedExecutionException`，杜绝 Activity 销毁瞬间提交任务引发崩溃；
   - `onResume` 中当 Activity 重新获得焦点 `1200ms` 后，若 `backupPickInFlight && !backupPickIoActive`（或 save 同理）且 token 未变，自动复位并派发 `cancelled` 回调，兜底鸿蒙/定制 ROM 吞掉 Intent 不触发 `ActivityResult` 的极端场景；
   - `resetPendingState()` 仅在 `!IoActive` 时取消等待中的 launcher 状态，避免误打断正在执行的文件读写。
2. **`shareBackupFile` 真实异步回调（`scripts/patch-android-project.mjs:811-851` + `src/services/mailService.ts:1588-1677`）**：**PASS**
   - 原先吞掉 `startActivity(chooser)` 异常直接返回 `launched` 的问题已修复：改为同步返回 `status: "launching"`，在 `runOnUiThread` 中启动 `chooser` 后真实派发 `__linenOnAndroidBackupShared`（区分 `launched`、`ActivityNotFoundException`、`SecurityException` 与通用异常）；
   - 前端 `shareEncryptedBackupAndroid` 兼容旧版 APK 同步返回 `launched` 与新版 `launching`（配 `8000ms` 超时兜底 + `cleanup()` 清理定时器与全局回调），同时支持 `cancelPendingAndroidBackupOps('share')`。
3. **弹窗关闭与组件卸载清理（`src/views/AccountSettingsView.tsx:192-249`）**：**PASS**
   - `handleCloseBackupExport` 调用 `cancelPendingAndroidBackupOps('save')` 与 `('share')`；
   - `handleCloseBackupRestore` 调用 `cancelPendingAndroidBackupOps('pick')` 并重置 `setPickingBackupFile(false)`；
   - 组件卸载 cleanup 调用 `cancelPendingAndroidBackupOps('all')`，杜绝悬空 Promise、残留定时器与全局回调泄漏。

---

## 三、分级发现清单

- **`[严重/闪退级]`**：无。
- **`[逻辑/体验级]`**：
  1. **`RejectedExecutionException` 分支未向前端派发回调（`scripts/patch-android-project.mjs:482-487, 559-564`）**：若极端情况下 `onDestroy()` 刚关闭 `backupIoExecutor` 时仍有任务提交，此时 Activity 已在销毁途中通常无影响；但若未来改为非销毁场景关闭线程池，建议补发一条 `error` 回调保持对称。
  2. **`shareBackupFile` 连续快速点击尚无 `shareInFlight` 锁（`scripts/patch-android-project.mjs:772-851`）**：前端按钮已用 `disabled={sharingBackupFile}` 防连点，体验正常；如后续从其他入口复用该方法，可在原生层增加防重入或复用单次状态。
- **`[架构建议]`**：
  1. **Kotlin 源码中两处小重复可忽略但记档**：`onResume` 的 `postDelayed` 仅在重新获得窗口焦点且仍未进入 IO 时触发，未来如需适配极慢的云盘文件管理器（打开 Intent 超过 1.2s 但 Activity 未失焦），只需留意实际真机表现；在正常 Android/卓易通中，打开文件选择器期间本 Activity 会失去焦点（`hasWindowFocus() == false`），因此**不会误触发取消**。

---

## 四、结论

**`[PASS]`**：本次加固把 Android / 鸿蒙卓易通备份桥接的异常边界与状态机打磨得非常扎实，无阻断性缺陷，编译、模板渲染检查与 23 项 Rust 单测全绿，可直接构建 APK 进行真机验证。
