# LinenMail 架构与代码验收报告

## 审查元数据

- **验收模式**：模式 B（架构师 + Bug 猎人双视角复验 — 主仓编译单测 + 本机 DevEco Studio `hvigorw assembleHap` 实测）
- **审查日期**：2026-12-22
- **审查对象**：`01f9e24` + `db41a13`（19 files changed, `+2152 / -649`，覆盖上轮修复与设置页原生规则/标签/模型管理）
  - `01f9e24` — `feat(harmony): improve email threading and native engine bootstrap UI`
  - `db41a13` — `feat(settings): add native filter, label, and LLM profile management`
- **验收结论**：`**[REJECT]**`（上轮 `9b150e4` 的全部严重缺陷与 **23 条历史 ArkTS 警告已高标准清零**！但最新提交 `db41a13` 在 `LinenStore.ets` 预览分支引入了 **3 处模型构造函数参数错误导致 `hvigorw assembleHap` 硬编译失败**，且新实现的过滤规则创建表单与 Rust `db.rs` 存在 **中英文 `field`/`op` 跨层契约错配导致发件人/正文过滤规则 100% 静默失效**；叠加标签编辑色值失配、`AccountView.ets` 裸调剪贴板触发 API 12 受限权限警告及 `ComposeView` 撤回倒计时关闭丢信风险，需完成本次小幅收口后再次复验放行。）

---

## 一、编译、脚本与单元测试实测验证

| 检查项 | 执行环境 / 命令 | 结果 | 实测数据 |
| --- | --- | --- | --- |
| 新增构建脚本语法检查 | Node `v22.21.1` / `node --check scripts/build-harmony-so.mjs` | **PASS** | 退出码 `0` |
| 主仓前端 TypeScript 检查 | Node `v22.21.1` / `npx tsc --noEmit` | **PASS** | 退出码 `0`，0 错误 |
| 主仓前端生产构建 | Node `v22.21.1` / `npm run build` | **PASS** | 退出码 `0`，Vite built in `391ms`（CSS `112.38 kB`、JS `1,163.65 kB`） |
| 主仓 Tauri 壳编译检查 | `cargo check --manifest-path src-tauri/Cargo.toml` | **PASS** | 退出码 `0`，耗时 `1.87s`，零回归 |
| 共享 Rust 核心单测 | `cargo test --manifest-path crates/linenmail-core/Cargo.toml` | **PASS** | 退出码 `0`，`17 passed; 0 failed`（耗时 `5.53s`） |
| ArkTS 严格语法扫描 | 扫描 `harmony/entry/src/main/ets/**/*.ets`（`any`/`unknown`/`Record`/`Object.keys`/`for..in`） | **PASS** | 0 违规命中 |
| 鸿蒙 HAP 构建编译 | DevEco Studio `hvigorw clean && hvigorw assembleHap --mode module -p product=default -p buildMode=debug --no-daemon` | **FAIL** | **退出码 `1`**，失败于 `:entry:default@CompileArkTS`（`COMPILE RESULT:FAIL {ERROR:4 WARN:1}`；3 处构造器报错均在 `LinenStore.ets`，上轮 23 条警告已清零，仅剩 1 条新权限警告） |

---

## 二、上轮 `[REJECT]` 整改复验结论

| 上轮问题 | 复验结果 | 说明 |
| --- | --- | --- |
| 1. `EmailDetailView.ets:466` `event.data` 报错与富文本切换回退 | **PASS** | 已改 `event.request.getRequestUrl()`，补 `//` 与危险标签过滤、`webAttached` 复位与 `onDisAppear`、`requestEpoch` 防竞态、`@Monitor` 重置与 `WebLayoutMode.FIT_CONTENT`，该文件编译 0 Error 0 Warning。 |
| 2. `backup_config.json` 允许云备份导出 `.linenmail.key` | **PASS** | 已改为 `"allowToBackupRestore": false`，密钥云备份外泄风险已清零。 |
| 3. `LinenFileService.ets` 解码/短读/保存标志/后缀过滤与 14 条警告 | **PASS** | `safeDecodeUri`、64KB 循环读满 `readAllBytesSync`、`bytes.buffer.slice`、`WRITE_ONLY \| TRUNC`、`pickBackupFile` 无后缀过滤与全量 `try/catch` 全部落地，14 条警告归零。 |
| 4. `LinenStore.ets` + `Index.ets` 冷启动假数据首帧闪烁 | **PASS** | 默认空数组 + `bootstrapping` 加载页 + `bootstrapFailed` 重试页，仅无 `.so` 时按需加载 `loadPreviewSeedData()`。 |
| 5. `emptyTrash` 多账户分叉、乐观更新回滚、会话链与 3 行摘要 | **PASS** | `emptyTrash` 按 `scopeAccountId` 精确过滤并回滚；多项删除/切换均已加回滚；`prepareReply` 严守 `messageId` 并合并 `references`；`summarizeEmailNative` 已接入 FNV-1a 哈希、`<think>` 剥离与结构化 JSON 解析。 |
| 6. 公共 `LinenToast`、`EntryAbility` 警告、锚点高亮、联系人附件、42 N-API | **PASS** | 上轮 23 条 ArkTS 警告全部清零；`LinenNativeBridge` 已覆盖全部 42 个 N-API 接口并新增 `scripts/build-harmony-so.mjs`。 |

---

## 三、本轮分级缺陷清单

### `[严重/闪退级]`（阻断合入，必须全部修复）

1. **【编译阻断 — `hvigorw` 实测 3 处 `10505001 ArkTS Compiler Error`】`LinenStore.ets` 预览模式构造器参数不匹配**
   - **文件位置**：[LinenStore.ets](file:///c:/noWork/LinenMail/harmony/entry/src/main/ets/store/LinenStore.ets#L1262-L1337)（对照 [LinenModels.ets](file:///c:/noWork/LinenMail/harmony/entry/src/main/ets/model/LinenModels.ets#L261-L344)）
   - **实测报错**：
     ```text
     1 ERROR: 10505001 ArkTS Compiler Error
     Error Message: Expected 11 arguments, but got 7. At File: .../store/LinenStore.ets:1264:25

     2 ERROR: 10505001 ArkTS Compiler Error
     Error Message: Argument of type 'string' is not assignable to parameter of type 'number'. At File: .../store/LinenStore.ets:1300:72

     3 ERROR: 10505001 ArkTS Compiler Error
     Error Message: Expected 1 arguments, but got 7. At File: .../store/LinenStore.ets:1323:9
     ```
   - **根因与修复**：
     - `LinenStore.ets:1264`：`FilterRuleItem` 构造函数要求 **11 个参数** `(id, ruleName, condition, actionText, hits, enabled, logic, actionTag, notifyEnabled, notifyColor, notifyStyle)`，当前只传了 7 个且把 `notifyEnabled`（boolean）误填进了第 7 个 `logic: string`。
     - `LinenStore.ets:1300`：`LabelItem` 构造函数签名为 `(id: string, labelName: string, count: number, color: string)`，当前 `new LabelItem(cleanId, name, colorHex, 0)` 把 `count` 和 `color` 传反。
     - `LinenStore.ets:1321-1329`：`LlmProfileItem` 构造函数仅接收 **1 个 `LlmProfileSeed` 对象**，当前误传 7 个位置参数，应改为 `new LlmProfileItem({ id, profileName, baseUrl, model, apiFormat, active, enableTranslate, enablePolish, hasApiKey, temperature })`。

2. **【跨层业务契约致命错配 — 新建发件人/正文过滤规则 100% 静默失效】`SystemSettingsView.ets` 传英文 `field`/`op`，但 Rust `db.rs` 仅识别中文枚举**
   - **文件位置**：[SystemSettingsView.ets](file:///c:/noWork/LinenMail/harmony/entry/src/main/ets/view/SystemSettingsView.ets#L154-L185)（对照 [db.rs](file:///c:/noWork/LinenMail/crates/linenmail-core/src/db.rs#L4480-L4505) 与 [SystemSettingsView.tsx](file:///c:/noWork/LinenMail/src/views/SystemSettingsView.tsx#L232)）
   - **根因实证**：
     - `crates/linenmail-core/src/db.rs:4480-4490` 中 `email_matches_rule` 仅识别中文枚举 `c.field`（`"发件人"` / `"收件人"` / `"主题"` / `"正文"`）与 `c.op`（`"包含"` / `"不包含"` / `"完全等于"`），其余值一律落入通配分支 `_ => mail.subject.to_lowercase()`。
     - `SystemSettingsView.ets:157-161` 构造 `FilterConditionDto` 时传入了英文 `field: 'sender' | 'subject' | 'body'` 和 `op: 'contains'`。导致鸿蒙端新建的「发件人包含」与「正文包含」规则保存后在 Rust 引擎中**全部被错当成匹配「主题」**，过滤永远不命中预期字段，且备份到桌面端后也无法与桌面端规则编辑器对齐。
   - **修复方案**：将 `condItem` 改为 `field: fieldLabel`（即 `'发件人'` / `'主题'` / `'正文'`）与 `op: '包含'`，与 `crates/linenmail-core/src/db.rs` 及桌面端 100% 对齐。

---

### `[逻辑/体验级]`（实测权限警告、编辑色值漂移、撤回丢信风险）

1. **【权限警告 + 真机必失效】`AccountView.ets:33` 裸调 `systemPasteboard.getData()` 触发受限权限警告**
   - **文件位置**：[AccountView.ets](file:///c:/noWork/LinenMail/harmony/entry/src/main/ets/view/AccountView.ets#L30-L39)、[AccountView.ets](file:///c:/noWork/LinenMail/harmony/entry/src/main/ets/view/AccountView.ets#L669-L678)
   - **实测警告**：`1 WARN: ArkTS:WARN File: AccountView.ets:33:63 To use this API, you need to apply for the permissions: ohos.permission.READ_PASTEBOARD [since 12]`
   - **根因与修复**：HarmonyOS NEXT（API 12+）中 `ohos.permission.READ_PASTEBOARD` 为受限开放权限，普通 `Text` 点击调用 `getData()` 在真机必然鉴权失败。应将第 670 行普通按钮替换为鸿蒙官方安全控件 `PasteButton({ icon: PasteIconStyle.LINES, text: PasteDescription.PASTE, buttonType: ButtonType.Capsule })`，仅在其 `.onClick((_event: ClickEvent, result: PasteButtonOnClickResult) => { if (result === PasteButtonOnClickResult.SUCCESS) { ... } })` 回调中读取剪贴板（如仍需彻底消除静态编译警告，需确认 `PasteButton` 回调规范或通过系统输入法长按 `TextArea` 粘贴）。

2. **【编辑标签颜色必重置 + 预览模式 UI 不刷新】`SystemSettingsView.ets` 与 `LinenDtoMapper.ets` 颜色映射脱节，`LabelItem` 缺 `@ObservedV2/@Trace`**
   - **文件位置**：[SystemSettingsView.ets](file:///c:/noWork/LinenMail/harmony/entry/src/main/ets/view/SystemSettingsView.ets#L16-L22)、[SystemSettingsView.ets](file:///c:/noWork/LinenMail/harmony/entry/src/main/ets/view/SystemSettingsView.ets#L93-L105)、[LinenDtoMapper.ets](file:///c:/noWork/LinenMail/harmony/entry/src/main/ets/service/LinenDtoMapper.ets#L43-L66)、[LinenModels.ets](file:///c:/noWork/LinenMail/harmony/entry/src/main/ets/model/LinenModels.ets#L261-L273)
   - **根因**：
     - `SystemSettingsView.ets:16-22` 的 5 组 `hex`（`#903F00`, `#3A6648`, `#2563EB`, `#7C3AED`, `#DC2626`）与 `LinenDtoMapper.ets:43-66` 从 `dotClass` 反算出的 `hex`（`#B85B1C`, `#346941`, `#395C87`, `#6E4B8A`, `#BA1A1A`）无一匹配。原生模式下编辑任意标签都会匹配失败并静默重置为第 0 项（赤陶橙），改名即意外改色；且未覆盖桌面端标准 `dotClass`（`bg-light-secondary` / `bg-amber-500` / `bg-light-primary` / `bg-emerald-600` / `bg-purple-600` / `bg-light-tertiary`）。
     - `LabelItem` 缺少 `@ObservedV2` 与 `@Trace`，预览模式原地改属性不会触发 ArkUI V2 刷新。
   - **修复方案**：给 `LabelItem` 增加 `@ObservedV2` + `@Trace` 及 `dotClass: string` 字段（由 `mapLabelFromDto` 透传），统一 `LABEL_COLOR_OPTIONS` 与 `mapDotClassToHex` 的色值映射（兼容桌面端 `bg-light-*` 类名），并在 `openEditLabelModal` 中优先按 `dotClass` 匹配。

3. **【撤回倒计时期间关闭页面静默丢信 + 倒计时中未冻结内容】`ComposeView.ets:54-69, 177-200`**
   - **文件位置**：[ComposeView.ets](file:///c:/noWork/LinenMail/harmony/entry/src/main/ets/view/ComposeView.ets#L54-L69)、[ComposeView.ets](file:///c:/noWork/LinenMail/harmony/entry/src/main/ets/view/ComposeView.ets#L177-L200)
   - **根因与修复**：
     - 点击「发送」进入倒计时后若点击关闭或侧滑返回，`clearUndoTimer()` 会直接丢弃待发邮件（既不发也不存草稿）。应改为：若关闭/卸载时 `undoRemaining > 0`，自动将内容保存为草稿并提示「已取消发送并暂存至草稿箱」（或在关闭前冻结/提示）。
     - 倒计时期间应锁定编辑或在用户输入变化时自动撤回倒计时；并将撤回时长归一化为 `this.store.profile.undoSeconds > 0 ? 5 : 0`（兼容老库 `10`/`30` 与设置页「5 秒撤回」文案一致）。

4. **【表单校验与状态同步小瑕疵】**
   - [SystemSettingsView.ets](file:///c:/noWork/LinenMail/harmony/entry/src/main/ets/view/SystemSettingsView.ets#L218-L251)：`handleSaveLlmProfile` 缺少对 `baseUrl` 以 `http://` 或 `https://` 开头的格式校验；`mirrorUrl` 仅在 `aboutToAppear` 初始化，`.linenbackup` 恢复配置后不会同步刷新（建议加 `@Monitor` 或通过 Getter/刷新同步）。
   - [LinenStore.ets](file:///c:/noWork/LinenMail/harmony/entry/src/main/ets/store/LinenStore.ets#L689-L693)：经核查 `crates/linenmail-core/src/engine.rs:511`，`move_email_to_folder(email_id, "inbox")` 内部已自动将 `archived` 置为 `false`，无需在前面额外串行调用 `updateEmailFlags(..., archived: false)`。

---

### `[架构建议]`

1. **高危删除操作补轻量确认**：删除已绑定邮箱账户（`AccountView`）、过滤规则/AI 模型（`SystemSettingsView`）可增加二次确认弹窗避免误触；同时为空规则/空标签/空 AI 模型列表补充引导空态文案。
2. **绿灯后立即进入真机 `.so` 联调**：本轮修复极小且非常聚焦，修完并实测 `hvigorw assembleHap` 0 Error 通过后，即可执行 `OHOS_NDK_HOME=<DevEco-SDK-native> node scripts/build-harmony-so.mjs` 编译出真机 `liblinenmail_ohos.so` 开启真机联调闭环。

---

## 四、验收结论

**`[REJECT]`**：上轮全部严重缺陷与 23 条编译器警告均已高质量修复；但最新提交 `db41a13` 引入了 `LinenStore.ets` **3 处 ArkTS 构造器编译报错**（阻断 HAP 打包）以及 `SystemSettingsView.ets` **过滤规则中英文枚举契约错配**（导致发件人/正文过滤在 Rust 核心中 100% 静默错配成主题过滤）。请按上方清单完成精准修复并复验 `hvigorw assembleHap` 零错误后放行。
