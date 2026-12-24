# LinenMail 架构与代码验收报告

## 审查元数据

- **验收模式**：模式 B（架构师 + Bug 猎人双视角复验 — 全端编译、26 项 Rust 单测 + 本机 DevEco Studio `hvigorw clean && hvigorw assembleHap (release)` 实测 + ArkTS 禁语与合规扫描）
- **审查日期**：2026-12-24
- **审查对象**：`8a10657` + `4749ccb`（返修提交 `4749ccb`：`feat(store): add override account support for sending emails`，2 files changed, `+28 / -12`）
- **改动文件**：
  - `harmony/entry/src/main/ets/view/EmailDetailView.ets`
  - `harmony/entry/src/main/ets/store/LinenStore.ets`
  - （连同前序 `8a10657`：`harmony/entry/src/main/ets/view/SystemSettingsView.ets`、`harmony/entry/src/main/ets/pages/Index.ets`、`src/components/EmailBodyRenderer.tsx`、`src/views/MainInboxView.tsx`）
- **验收结论**：`**[PASS]**`（上一轮拦截的 2 处 `[逻辑/体验级]` 缺陷与 1 处协议相对图片补全均已精准闭环，且额外兼顾了原地切换 `detailEmailId` 与组件卸载重建的双重生命周期场景！全端编译、**26 项 Rust 单测**及本机 DevEco Studio **Release 模式 33/33 任务**全部 0 错误 0 警告绿灯通过，正式放行出包升级！）

---

## 一、全端编译、单测与鸿蒙 Release 构建实测

| 检查项 | 执行环境 / 命令 | 结果 | 实测数据 |
| --- | --- | --- | --- |
| 主仓前端 TypeScript 检查 | Node `v22.21.1` / `npx tsc --noEmit` | **PASS** | 退出码 `0`，0 错误 |
| 主仓前端生产构建 | Node `v22.21.1` / `npm run build` | **PASS** | 退出码 `0`，Vite `8.4.1` built in `450ms`（CSS `112.38 kB`、JS `1,162.68 kB`） |
| 主仓 Rust 壳编译检查 | `cargo check --manifest-path src-tauri/Cargo.toml` | **PASS** | 退出码 `0`，耗时 `2.77s`，零 Rust/SQLite 改动 |
| 共享 Rust 核心单测 | `cargo test --manifest-path crates/linenmail-core/Cargo.toml` | **PASS** | 退出码 `0`，`17 passed; 0 failed`（耗时 `6.75s`） |
| Tauri 壳单元测试 | `cargo test --manifest-path src-tauri/Cargo.toml --lib` | **PASS** | 退出码 `0`，`9 passed; 0 failed`（耗时 `1.72s`） |
| ArkTS 禁语复查 | 全量扫描 `EmailDetailView.ets`、`LinenStore.ets`（`any`/`unknown`/`Record`/`Object.keys`/`for..in`） | **PASS** | 0 违规命中 |
| 鸿蒙 Release HAP 全量干净构建 | DevEco Studio `hvigorw clean && hvigorw assembleHap --mode module -p product=default -p buildMode=release --no-daemon` | **PASS** | **退出码 `0`**，**0 ArkTS Error、0 ArkTS Warning**，33/33 任务（含 `CompileArkTS` `13.46s`、`PackageHap` `655ms`、`SignHap` `2.86s`）`BUILD SUCCESSFUL in 27.29s` |

---

## 二、上轮返修项逐条闭环验证

| 返修项 | 结论 | 源码实证 |
| --- | --- | --- |
| 1. `ArkWeb` 首帧白屏竞态彻底封死 | **PASS** | [EmailDetailView.ets](file:///c:/noWork/LinenMail/harmony/entry/src/main/ets/view/EmailDetailView.ets#L164-L166)、[L225](file:///c:/noWork/LinenMail/harmony/entry/src/main/ets/view/EmailDetailView.ets#L225)、[L726-L737](file:///c:/noWork/LinenMail/harmony/entry/src/main/ets/view/EmailDetailView.ets#L726-L737)：`ensureHtmlLoaded` 严格校验 `!this.webAttached || !this.webInitialPageEnded`；`onControllerAttached` 不再抢跑 `loadData`；`onPageEnd` 先置 `webInitialPageEnded = true` 再加载；`onDisAppear` 同步复位三态；`resetDetailState` 精准使用 `if (!this.webAttached)` 避免原地切换 `detailEmailId` 时误锁守卫。 |
| 2. 多账户吸底快捷回复绑定发件账户 | **PASS** | [LinenStore.ets](file:///c:/noWork/LinenMail/harmony/entry/src/main/ets/store/LinenStore.ets#L892-L900)、[L932-L947](file:///c:/noWork/LinenMail/harmony/entry/src/main/ets/store/LinenStore.ets#L932-L947) 与 [EmailDetailView.ets](file:///c:/noWork/LinenMail/harmony/entry/src/main/ets/view/EmailDetailView.ets#L287-L296)：`sendEmail` 与 `sendEmailNative` 均新增 `overrideAccountId?: string`，优先级为 `overrideAccountId > composePrefill.accountId > defaultAccount`；`sendQuickReply` 显式传入 `item.accountId`，彻底杜绝多账户串号发信。 |
| 3. 协议相对路径图片补全 | **PASS** | [EmailDetailView.ets](file:///c:/noWork/LinenMail/harmony/entry/src/main/ets/view/EmailDetailView.ets#L60-L61)：`buildSandboxedEmailDocument` 已补充 `.replace(/(\ssrc\s*=\s*["'])\/\//gi, '$1https://')`，兼容 `baseUrl: 'about:blank'` 场景下的协议相对图片。 |

---

## 三、分级发现清单

- **`[严重/闪退级]`**：无。
- **`[逻辑/体验级]`**：无。
- **`[架构建议]`**：无（本次发新版 `.app` 上传 AGC 邀请测试前，只需记得把 [app.json5](file:///c:/noWork/LinenMail/harmony/AppScope/app.json5#L5) 里的 `versionCode` 从 `1000000` 递增到 `1000001` 即可直接覆盖在线升级！）。

---

## 四、验收结论

**`[PASS]`**：本次《邮件正文无感智能渲染、长邮件零翻页交互与鸿蒙设置页合规精简》双端改动及返修全部高质量达标，编译、26 项 Rust 单测与 DevEco Studio Release 构建全绿放行！
