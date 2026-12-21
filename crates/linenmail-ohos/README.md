# `linenmail-ohos` — HarmonyOS NEXT N-API 桥接壳

本 crate 是 **素笺 LinenMail** 的 HarmonyOS NEXT 原生 N-API 适配层，作为独立 Cargo 入口通过相对路径依赖共享纯 Rust 引擎 `../linenmail-core`，所有 I/O、网络、SQLite 与加解密接口均以异步 `Promise` + 统一 `camelCase` JSON DTO 暴露给 ArkTS，避免阻塞 UI 主线程且不暴露任何明文凭据。

## 前置依赖

1. Rust 工具链（`rustup`）与 HarmonyOS 目标平台：
   ```bash
   rustup target add aarch64-unknown-linux-ohos
   ```
2. 安装 `ohrs`（`ohos-rs` 构建工具）：
   ```bash
   cargo install ohrs
   ```
3. 安装 DevEco Studio，并将环境变量 `OHOS_NDK_HOME` 指向 HarmonyOS SDK 的 `native` 目录（例如 `.../HarmonyOS-NEXT-DB/base/native`）。

## 构建 `liblinenmail_ohos.so` 与类型声明

在 `crates/linenmail-ohos/` 目录下执行：

```bash
ohrs build --release
```

构建完成后，将产物拷贝至 `harmony/` 工程对应目录（`.so` 默认已加入根 `.gitignore`，请勿提交二进制库）：

- `dist/arm64-v8a/liblinenmail_ohos.so` → `harmony/entry/libs/arm64-v8a/liblinenmail_ohos.so`
- `dist/index.d.ts` → `harmony/entry/src/main/cpp/types/liblinenmail_ohos/index.d.ts`

## 首期最小垂直闭环接口

- `initEngine(filesDir: string): Promise<void>` — 在应用沙箱 `context.filesDir` 初始化 SQLite 与 `rustls`（`ring`）
- `getEngineStatus(): Promise<string>` — 返回 `{ initialized, dataDir, version }`
- `getWorkspaceSnapshot(): Promise<string>` — 返回完整 `WorkspaceSnapshot` JSON
- `inspectEncryptedBackup(content: string): Promise<string>` — 预检 `.linenbackup` 备份元信息
- `importEncryptedBackupText(content: string, passphrase: string, mode: string): Promise<string>` — 导入主仓加密配置备份（`merge` / `replace`）
- `exportEncryptedBackupText(passphrase: string, appVersion?: string | null): Promise<string>` — 导出与 Win/macOS/Android 互通的 `.linenbackup`
- `syncAllAccounts(): Promise<string>` / `syncAccount(accountId: string): Promise<string>` — 返回 `SyncOutcome` JSON（含 `summary` 与 `incomingNotifications`，供上层派发 `NotificationKit` / `LiveViewKit`）
- `testAccountConnection(inputJson: string): Promise<string>` — 测试 IMAP/SMTP 连通性
