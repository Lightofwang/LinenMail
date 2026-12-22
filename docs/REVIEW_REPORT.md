# LinenMail 架构与代码验收报告

## 审查元数据

- **验收模式**：模式 B（架构师 + Bug 猎人双视角验收 — 主仓编译单测 + 本机 DevEco Studio `hvigorw assembleHap` 实测）
- **审查日期**：2026-12-22
- **审查对象**：`9b150e4`（`feat(harmony): integrate native rust engine and update data models`，17 files changed, `+3909 / -383`，全部位于 `harmony/`）
- **验收结论**：`**[REJECT]**`（`harmony/` 工程在本机 DevEco Studio `hvigorw assembleHap` 实测中 **ArkTS 编译直接失败**（`HVIGOR_EXIT=1`，`ERROR:2 WARN:23`）；叠加 `EmailDetailView` 富文本/纯文本切换必现回退、`LinenFileService` 存在短读截断/URI 解码崩溃/保存标志兼容风险、`backup_config.json` 允许系统云备份导出 `.linenmail.key` 触及隐私红线、以及 `LinenStore` 多处状态回滚与多账户清空回收站分叉缺陷，需按下方分级清单全部修复后再复验。）

---

## 一、编译、单测与工具链实测验证

| 检查项 | 执行环境 / 命令 | 结果 | 实测数据 |
| --- | --- | --- | --- |
| 主仓前端 TypeScript 检查 | Node `v22.21.1` / `npx tsc --noEmit` | **PASS** | 退出码 `0`，0 错误（`harmony/` 隔离生效） |
| 主仓前端生产构建 | Node `v22.21.1` / `npm run build` | **PASS** | 退出码 `0`，Vite built in `372ms`（CSS `112.38 kB`、JS `1,163.65 kB`） |
| 主仓 Tauri 壳编译检查 | `cargo check --manifest-path src-tauri/Cargo.toml` | **PASS** | 退出码 `0`，耗时 `1.70s`，零回归 |
| 共享 Rust 核心单测 | `cargo test --manifest-path crates/linenmail-core/Cargo.toml` | **PASS** | 退出码 `0`，`17 passed; 0 failed`（耗时 `5.56s`） |
| ArkTS 严格语法扫描 | 扫描 `harmony/entry/src/main/ets/**/*.ets`（`any`/`unknown`/解构/展开/`Record`/`for..in`） | **PASS** | 0 违规命中 |
| 鸿蒙依赖安装 | DevEco Studio `ohpm install --all` | **PASS** | 退出码 `0`，耗时 `256ms` |
| 鸿蒙 HAP 构建编译 | DevEco Studio `hvigorw assembleHap --mode module -p product=default -p buildMode=debug --no-daemon` | **FAIL** | **退出码 `1`**，失败于 `:entry:default@CompileArkTS`（`COMPILE RESULT:FAIL {ERROR:2 WARN:23}`） |

### 关键亮点（值得保留）
- **DTO 契约对齐度极高**：`LinenNativeDtos.ets`（433 行）与 `crates/linenmail-core/src/{models,engine}.rs` 及 `crates/linenmail-ohos/src/lib.rs` 的全部 28 个 camelCase JSON 结构体字段、类型与可空性 100% 匹配，且全量遵守 ArkTS 严格类型规范。
- **凭证零泄露红线到位**：`LinenStore.ets` 调用 `invokeLlmChat` 均传 `apiKey: null` 由 Rust 内存内消费；前端无明文凭据回读；主仓 React + Tauri + `linenmail-core` 零回归。

---

## 二、分级缺陷清单

### `[严重/闪退级]`（阻断合入，必须全部修复）

1. **【编译阻断 — `hvigorw` 实测报错】`EmailDetailView.ets:466` 访问不存在的 `OnInterceptRequestEvent.data` 属性，且纯文本/富文本切换必现失败回退**
   - **文件位置**：[EmailDetailView.ets](file:///c:/noWork/LinenMail/harmony/entry/src/main/ets/view/EmailDetailView.ets#L433-L480)
   - **实测报错**：
     ```text
     1 ERROR: 10505001 ArkTS Compiler Error
     Error Message: Property 'data' does not exist on type 'OnInterceptRequestEvent'.
     At File: C:/noWork/LinenMail/harmony/entry/src/main/ets/view/EmailDetailView.ets:466:39
     ```
   - **根因实证**：
     - HarmonyOS SDK 官方类型 `component/web.d.ts:4647-4657` 定义 `OnInterceptRequestEvent` 的属性名为 `request: WebResourceRequest`，并非 `data`。
     - **伴生交互崩溃/回退 Bug（`L433-L461`）**：当用户点击「纯文本」切换 `this.richHtmlMode = false` 销毁 `<Web>` 时，未将 `this.webAttached` 复位为 `false`。再次点击「富文本」时，`L438` `if (this.richHtmlMode && this.webAttached)` 会在新 `<Web>` 尚未 attach 到 `this.webController` 前抢跑调用 `webController.loadData(...)`，触发原生异常落入 `L103 catch` 把 `this.richHtmlMode` 强制置回 `false`，用户永远无法切回富文本。
   - **修复方案**：
     - 将 `L466` 改为 `if (event.request === undefined || event.request === null) { return null; }` 与 `const url: string = event.request.getRequestUrl();`；
     - 拦截远程资源时同时覆盖协议相对路径（`url.indexOf('//') === 0`），并在 `stripScriptTags` 中补充剥离 `<object>` / `<embed>` / `<meta http-equiv="refresh">` 与 `javascript:` 链接，加固 HTML 沙盒；
     - 在关闭 `this.richHtmlMode` 时及 `<Web>` 的 `.onDisAppear()` 回调中将 `this.webAttached = false`；切回富文本时**仅**等待新 `<Web>` 的 `onControllerAttached` 触发 `loadSandboxedHtml`，不再在 `onClick` 中抢跑调用。

2. **【隐私与安全红线】`backup_config.json` 允许鸿蒙系统云备份打包导出 `.linenmail.key` 与 `linenmail.db`**
   - **文件位置**：[backup_config.json](file:///c:/noWork/LinenMail/harmony/entry/src/main/resources/base/profile/backup_config.json#L1-L3)、[module.json5](file:///c:/noWork/LinenMail/harmony/entry/src/main/module.json5#L40-L53)
   - **根因**：`EntryBackupAbility` 当前开启 `"allowToBackupRestore": true` 且未排除应用沙箱 `filesDir` 下的 `.linenmail.key` 与 `linenmail.db`。鸿蒙系统云备份/换机克隆会把本地 AES-256-GCM 主密钥与加密库一起传出设备，直接违背 `ROADMAP.md` 与 `AccountView.ets:856` 的安全承诺（“凭证仅在本地加密存储、零云端中转；跨端迁移仅经独立口令二次加密的 `.linenbackup` 完成”）。
   - **修复方案**：将 `backup_config.json` 修改为 `"allowToBackupRestore": false`（或按鸿蒙 `BackupExtensionAbility` 规范显式禁用敏感文件自动云备份），确保本地设备主密钥永不自动上传云端。

3. **【文件 I/O 崩溃与数据损坏隐患】`LinenFileService.ets` 存在 URI 解码未捕获崩溃、单次 `readSync` 短读截断、`save()` 标志不兼容与自定义后缀过滤风险**
   - **文件位置**：[LinenFileService.ets](file:///c:/noWork/LinenMail/harmony/entry/src/main/ets/service/LinenFileService.ets#L23-L30)、[LinenFileService.ets](file:///c:/noWork/LinenMail/harmony/entry/src/main/ets/service/LinenFileService.ets#L90-L233)
   - **根因实证（4 处叠加缺陷）**：
     1. **`L24` 裸调 `decodeURIComponent(uri)`**：文件名包含原始 `%`（如 `100%报价.pdf`）时直接抛出未捕获 `URIError` 导致选/存文件崩溃。
     2. **`L108, L218` 单次 `fileIo.readSync(file.fd, buffer)` 无循环读满**：跨文件提供者虚拟 FD 或大文件场景单次 `readSync` 可能短读，导致 `.linenbackup` 密文 JSON 被截断或二进制附件静默损坏；同时 `L190` 写二进制时直接传 `bytes.buffer` 未按 `bytes.byteOffset` / `bytes.byteLength` 切片，存在写入越界脏字节风险。
     3. **`L158, L187` `DocumentViewPicker.save()` 后带 `OpenMode.CREATE`**：SDK `@ohos.file.picker.d.ts:608-610` 明确说明 `save()` 默认 `autoCreateEmptyFile = true`（已预创建目标空文件并返回授权 URI），再带 `OpenMode.CREATE` 在真机权限模型下易报错误，应改为 `fileIo.OpenMode.WRITE_ONLY | fileIo.OpenMode.TRUNC`（或 `READ_WRITE | TRUNC`）。
     4. **`L126` 备份选择传入 `['.linenbackup', '.json', '.txt']` 过滤**：SDK `@ohos.file.picker.d.ts:440` 明确说明默认不设 `fileSuffixFilters` 时不进行过滤、显示所有文件。部分鸿蒙系统文件管理器对未注册后缀 `.linenbackup` 的过滤兼容不稳定，建议 `pickBackupFile` 默认不设 `fileSuffixFilters`（由 Rust `inspectEncryptedBackup` 严格校验信封），避免重演“无法选择 `.linenbackup` 文件”的线上问题。此外 `hvigorw` 对本文件报出 **14 条**未处理同步异常警告，所有 `fileIo.*Sync`（含 `finally` 中的 `closeSync`）均应加独立 `try/catch` 保护。

4. **【冷启动假数据闪烁 & `.so` 缺失运行期崩溃风险】`LinenStore.ets` 首帧无条件注入假账户假邮件、`LinenNativeBridge.ets` 静态顶层导入 `.so`**
   - **文件位置**：[LinenNativeBridge.ets](file:///c:/noWork/LinenMail/harmony/entry/src/main/ets/service/LinenNativeBridge.ets#L1)、[LinenStore.ets](file:///c:/noWork/LinenMail/harmony/entry/src/main/ets/store/LinenStore.ets#L113-L167)
   - **根因**：
     - `LinenStore.ets:113-118` 在字段初始化时就无条件填充了 `buildSeedEmails()` / `buildSeedAccounts()`（`zhou@linenmail.cn`）等全部示例数据，随后 `EntryAbility.onCreate` 异步触发 `bootstrapNative`。真机正常启动时用户会先闪见一帧假邮箱与假未读数；若 `bootstrapNative` 异常失败，应用会静默停留在假数据状态，用户误以为已登录账号。
     - `LinenNativeBridge.ets:1` 顶层静态 `import nativeLib from 'liblinenmail_ohos.so';` 在尚未编译产出 `.so` 放到 `libs/arm64-v8a/` 时，真机 ArkRuntime 模块链接阶段可能直接抛加载失败而不是走 `isNativeAvailable() === false` 降级。
   - **修复方案**：
     - `LinenStore` 默认初始数组为空并新增 `@Trace bootstrapping: boolean = true`（以及明确的 `bootstrapFailed` 提示），原生引擎就绪前展示加载态/空态，仅在明确处于无 `.so` 预览态时再按需调用 `loadPreviewSeedData()`；若原生引擎存在但初始化失败，必须在 UI 展示明确错误与重试按钮，绝不静默伪装成示例账号。
     - 核查并明确 `.so` 缺失时的安全加载策略（若真机要支持无 `.so` 预览，评估条件加载或显式提示需先执行 `ohrs build` 生成 `liblinenmail_ohos.so`）。

---

### `[逻辑/体验级]`（重要功能/状态缺陷，建议本轮一并修复）

1. **`LinenStore.ets:601-612` `emptyTrash` 多账户本地与后端状态分叉 + 多处乐观更新缺失败回滚**
   - **文件位置**：[LinenStore.ets](file:///c:/noWork/LinenMail/harmony/entry/src/main/ets/store/LinenStore.ets#L551-L612)、[LinenStore.ets](file:///c:/noWork/LinenMail/harmony/entry/src/main/ets/store/LinenStore.ets#L833-L851)、[LinenStore.ets](file:///c:/noWork/LinenMail/harmony/entry/src/main/ets/store/LinenStore.ets#L1091-L1129)
   - **问题点**：
     - `emptyTrash()` 在 `activeAccountId !== 'all'` 时，本地 `L603` 过滤删除了**全部账户**的 `trash` 邮件，但 Rust 后端只清空了 `activeAccountId` 一个账户；且 `catch` 失败未回滚。
     - `deleteAccountNative`、`setDefaultAccount`、`deleteFilterRule`、`deleteLabel`、`setActiveLlm`、`deleteLlmProfile` 乐观修改本地状态后，若 Rust 调用失败均未回滚本地数组/字段。
     - `restoreEmail`（`L586`）走 `moveEmailToFolder(emailId, 'inbox')`，若原邮件处于归档态（`archived = true`），需同步调用 `updateEmailFlags(..., archived: false)` 或确保归档标志复位，避免归档状态残留。

2. **`EmailDetailView.ets` 异步请求无竞态防护、切换邮件未重置状态、且 `<Web>` 固定 340px 高度嵌套滚动冲突**
   - **文件位置**：[EmailDetailView.ets](file:///c:/noWork/LinenMail/harmony/entry/src/main/ets/view/EmailDetailView.ets#L60-L70)、[EmailDetailView.ets](file:///c:/noWork/LinenMail/harmony/entry/src/main/ets/view/EmailDetailView.ets#L135-L171)、[EmailDetailView.ets](file:///c:/noWork/LinenMail/harmony/entry/src/main/ets/view/EmailDetailView.ets#L448-L453)
   - **问题点**：
     - `aboutToAppear` 拉取 HTML、`toggleTranslation`、`toggleSummary` 均未比对回调返回时的 `this.detailEmailId` 与请求发起时的 `targetEmailId`（及请求序号），快速切换或退出重进邮件会发生旧结果覆盖新页面；缺少 `@Monitor('detailEmailId')` 重置局部阅读态。
     - `<Web>` 固定 `.height(340)` 嵌于外层 `Scroll` 内，长 HTML 邮件无法完整伸展或与外层滚动打架（可考虑结合 `layoutMode(WebLayoutMode.FIT_CONTENT)` 或独立全屏/合理扩展高度）。

3. **回复会话链（`In-Reply-To` / `References`）与 AI 摘要缓存格式未对齐主仓规范**
   - **文件位置**：[LinenStore.ets](file:///c:/noWork/LinenMail/harmony/entry/src/main/ets/store/LinenStore.ets#L677-L685)、[LinenDtoMapper.ets](file:///c:/noWork/LinenMail/harmony/entry/src/main/ets/service/LinenDtoMapper.ets#L466-L489)、[LinenStore.ets](file:///c:/noWork/LinenMail/harmony/entry/src/main/ets/store/LinenStore.ets#L985-L1035)
   - **问题点**：
     - `prepareReply`（`L681`）在 `email.messageId` 为空时错将内部主键 `email.id` 写入 `inReplyToId`，且未保留 `email.references` 完整会话链（`buildSendEmailPayloadDto` 仅传 `[inReplyTo]`，多轮会话会断链）。
     - `summarizeEmailNative` 的 `contentHash` 仅拼 `${email.subject.length}-${email.bodyText.length}`（易碰撞），且未剥离推理模型 `<think>...</think>` 标签、未按主仓结构化 3 行 JSON（`conclusion` / `actionItems` / `deadline`）解析落库。

4. **加密备份缺少「粘贴加密文本恢复」与「复制加密备份文本」兜底通道**
   - **文件位置**：[AccountView.ets](file:///c:/noWork/LinenMail/harmony/entry/src/main/ets/view/AccountView.ets#L170-L260)、[AccountView.ets](file:///c:/noWork/LinenMail/harmony/entry/src/main/ets/view/AccountView.ets#L840-L849)
   - **问题点**：目前只能通过文件选择器保存/恢复 `.linenbackup`，缺少与桌面/Android 端对齐的「复制加密文本（`@kit.BasicServicesKit` `pasteboard`）」与「粘贴加密文本恢复」兜底入口，用户经微信/备忘录跨端传递配置或文件保存取消时会丢失已生成的密文。

5. **既有 UI 与入口遗留缺陷**
   - **`EntryAbility.ets:44`**：`windowStage.getMainWindowSync().setWindowBackgroundColor('#FFF8F6')` 被 `hvigorw` 警告 `This API is unavailable to phone.`（与 `module.json5` `deviceTypes: ["phone"]` 冲突），应移除或改在受支持时机/页面背景处理。
   - **`AccountView.ets:329-345` & `SystemSettingsView.ets:154-175`**：顶部锚点导航 `navRow` 用 `this.activeNav === label`（中文标题）与英文 ID（`'accounts'` / `'filters'`）比较，高亮永远不生效。
   - **`ContactDetailView.ets:98, 108`**：联系人详情的往来附件按钮仍残留阶段一假占位文案（`'定位原邮件 · 阶段二接入'` 与假下载提示），应接入真实 `onOpenEmail` 与 `downloadAttachmentBase64Native` + `saveBase64File`。
   - **`ComposeView.ets:117-148`**：设置页已持久化 `profile.undoSeconds`（5 秒撤回开关），但写信页点击发送直接发出，未实现 5 秒撤回缓冲倒计时。

---

### `[架构建议]`

1. **消除全部 23 条 ArkTS 编译器警告**：将 7 个 View 中重复的 `petShowToast` 抽离为统一的 `common/LinenToast.ets`（内部 `try/catch` 包裹 `promptAction.showToast`），同时为 `LinenFileService.ets`（14 条）与 `LinenNotificationService.ets:90`（1 条）补齐异常捕获，力争 `hvigorw assembleHap` 达到 **0 Error, 0 Warning**。
2. **补齐 N-API 剩余 6 个接口与本地一键构建脚本**：`index.d.ts` 已声明但 `LinenNativeBridge.ets` 暂未封装的 `scheduleEmail` / `cancelScheduledEmail` / `dispatchDueScheduledEmails` / `saveSmartFolder` / `toggleSmartFolder` / `deleteSmartFolder` 可在后续完善定时发信与智能文件夹时补齐；建议在 `scripts/` 提供一键编译 `liblinenmail_ohos.so` 并同步至 `harmony/entry/libs/arm64-v8a/` 的脚本。
3. **通知体验增强**：`LinenNotificationService.ets` 已正确接入 `@kit.NotificationKit` 与夜间免打扰校验，后续可补充 `wantAgent` 实现点击通知栏直达对应邮件详情，并按 `ROADMAP.md` 逐步探索 `@kit.LiveViewKit` 实况窗。

---

## 三、验收结论

**`[REJECT]`**：本次阶段 4 鸿蒙前端接入的整体分层与 DTO 契约设计非常扎实，但在本机 DevEco Studio `hvigorw assembleHap` 实测中存在 **ArkTS 编译阻断错误（`EmailDetailView.ets:466`）**，且存在 **`backup_config.json` 密钥云备份外泄风险、`LinenFileService` 短读/解码崩溃、`EmailDetailView` 富文本切换回退、`LinenStore` 假数据首帧闪烁与 `emptyTrash` 多账户分叉** 等严重/重要缺陷。请施工方严格按照上述清单与对应修复 Prompt 完成修改，待 `hvigorw assembleHap` 实测编译 0 Error 通过且严重缺陷清零后再提交复验。
