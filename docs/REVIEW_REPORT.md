# LinenMail 架构与代码验收报告

## 审查元数据

- **验收模式**：模式 B（架构师 + Bug 猎人双视角验收 — 全端编译 + 本机 DevEco Studio `hvigorw clean && hvigorw assembleHap (release)` 实测 + ArkTS 语法与合规词扫描 + 深度边界逻辑推演）
- **审查日期**：2026-12-24
- **审查对象**：`8a10657`（`feat(email): enhance reply handling and body rendering security`，6 files changed, `+988 / -532`，纯前端视图与 Store 层，零 Rust / SQLite 变更）
- **改动文件**：
  - `harmony/entry/src/main/ets/view/EmailDetailView.ets`
  - `harmony/entry/src/main/ets/view/SystemSettingsView.ets`
  - `harmony/entry/src/main/ets/pages/Index.ets`
  - `harmony/entry/src/main/ets/store/LinenStore.ets`
  - `src/components/EmailBodyRenderer.tsx`
  - `src/views/MainInboxView.tsx`
- **验收结论**：`**[REJECT]**`（全端编译与 DevEco Studio Release 构建 **0 Error、0 Warning 全绿**，整体架构、长邮件零翻页交互、主仓同步与鸿蒙设置页 AppGallery 合规精简均完成度极高；但深度排雷拦截到 **2 处 `[逻辑/体验级]` 关键隐患**：① `EmailDetailView.ets` 的 `webInitialPageEnded` 仅赋值未读取，导致 `onControllerAttached()` 仍与初始 `about:blank` 抢跑且被 `loadedHtmlSignature` 拦截重试，真机偶发首帧白屏根因尚未彻底封死；② 吸底「快捷回复」直接调用 `sendEmailNative` 未传入当前邮件的 `item.accountId`，多账户场景下会串用默认账户或上次写信残留账户发信。两处均为 ~15 行精准微修，修完即可立刻 `[PASS]`！）

---

## 一、全端编译与合规扫描实测

| 检查项 | 执行环境 / 命令 | 结果 | 实测数据与说明 |
| --- | --- | --- | --- |
| 主仓前端 TypeScript 检查 | Node `v22.21.1` / `npx tsc --noEmit` | **PASS** | 退出码 `0`，0 错误 |
| 主仓前端生产构建 | Node `v22.21.1` / `npm run build` | **PASS** | 退出码 `0`，Vite `8.4.1` built in `376ms`（CSS `112.38 kB`、JS `1,162.68 kB`） |
| 主仓 Rust 壳编译检查 | `cargo check --manifest-path src-tauri/Cargo.toml` | **PASS** | 退出码 `0`，耗时 `3.22s`，零 Rust/SQLite 改动 |
| 鸿蒙 Release HAP 全量干净构建 | DevEco Studio `hvigorw clean && hvigorw assembleHap --mode module -p product=default -p buildMode=release --no-daemon` | **PASS** | **退出码 `0`**，**0 ArkTS Error、0 ArkTS Warning**，33/33 任务（含 `CompileArkTS` `11.01s`、`PackageHap` `550ms`、`SignHap` `2.81s`）`BUILD SUCCESSFUL in 21.71s` |
| ArkTS 禁语与图标映射检查 | 全量扫描 4 个改动 `.ets` 文件 + 核对 `LinenIcon.ets` | **PASS** | 0 违禁语法（`any`/`unknown`/`Record`/`Object.keys`/`for..in`）；所有新增图标名（`paperclip`/`sparkle`/`translate`/`compose`/`send`/`more`/`info`/`shield` 等）均已在 `LinenIcon.ets` 完整注册 |
| 鸿蒙设置页 AppGallery 合规与跨端字段核查 | 关键词扫描 `SystemSettingsView.ets` + `autoCheckUpdates`/`updateMirrorUrl` 透传检查 | **PASS** | `SystemSettingsView.ets` 中 `GitHub`/`ghfast`/镜像加速/假检查更新 **0 残留**；`LinenModels.ets`、`LinenDtoMapper.ets`、`LinenNativeDtos.ets` 完整保留 `autoCheckUpdates` 与 `updateMirrorUrl`，跨端 `.linenbackup` 零丢字段 |

---

## 二、对照《Reader UX & HarmonyOS Polish Spec》逐模块验收

| 规格模块 | 结论 | 核查详情 |
| --- | --- | --- |
| 模块一：双端无感单轨智能渲染（取消纯文本/富文本手动切换） | **PASS** | `EmailBodyRenderer.tsx` 已彻底移除 `preferPlain` 与手动切换按钮；`EmailDetailView.ets` 已移除手动切换开关，仅保留异常降级 `webRenderFailed`。 |
| 模块二：静默 1×1 追踪像素清洗 + `ArkWeb` 首帧防白屏 + 外链安全接管 | **PARTIAL（见问题 #1）** | `stripTrackingPixels`（保护 `data:image/`、严格匹配双边 `0/1` 像素及不可见样式）、`stripScriptTags` 沙盒清洗与 `onLoadIntercept` 拉起系统浏览器实现规范；**但 `webInitialPageEnded` 未接入 `ensureHtmlLoaded` 守卫，导致 `onControllerAttached` 抢跑竞态仍可能被 `loadedHtmlSignature` 吞掉重试**。 |
| 模块三：长邮件零翻页交互（附件置顶 + 顶栏 `📎`/`✨`/`⋯` 抽屉 + 吸底折叠快回条 + 无损带草稿进写信页） | **PARTIAL（见问题 #2）** | 顶栏 44vp 按钮组、附件首屏横向直达条（鸿蒙 + 主仓 `MainInboxView.tsx` 同步完成）、AI 助手底部抽屉（支持切语言/重新生成/复制）、吸底折叠快回条及 `Index.ets` + `LinenStore.prepareReply(email, draftBody)` 无损草稿透传均落地漂亮；**但吸底快回调用 `sendEmailNative` 未绑定 `item.accountId`，多账户场景可能串号发信**。 |
| 模块四：鸿蒙设置页移除 GitHub 更新源（AppGallery 合规精简） | **PASS** | 导航与卡片标题均改为「关于素笺」（`info` 图标），展示版本号、`HarmonyOS NEXT 原生版` 徽标、只读内核状态与华为应用市场更新说明，彻底清除 GitHub 源及镜像配置，且跨端同步字段完好保留。 |

---

## 三、分级发现清单

- **`[严重/闪退级]`**：无。

- **`[逻辑/体验级]`（2 项，本次打回修复后即 `[PASS]`）**：
  1. **`ArkWeb` 首次加载竞态白屏根因未彻底封死（`webInitialPageEnded` 赋值未读）**
     - **位置**：[EmailDetailView.ets](file:///c:/noWork/LinenMail/harmony/entry/src/main/ets/view/EmailDetailView.ets#L127-L128)、[L207-L222](file:///c:/noWork/LinenMail/harmony/entry/src/main/ets/view/EmailDetailView.ets#L207-L222)、[L734-L741](file:///c:/noWork/LinenMail/harmony/entry/src/main/ets/view/EmailDetailView.ets#L734-L741)
     - **问题**：`@Local webInitialPageEnded: boolean = false` 虽在 `onPageEnd()` 中置为 `true`，但全文从未读取该变量；同时 `onControllerAttached()` 仍立即执行 `this.ensureHtmlLoaded(this.emailData.bodyHtml)`，抢先将 `this.loadedHtmlSignature` 置为已加载。若真机上初始 `src: 'about:blank'` 导航覆盖了这次抢跑 `loadData(...)`，紧随其后的 `onPageEnd()` 再调用 `ensureHtmlLoaded` 时会被 `if (this.loadedHtmlSignature === sig) return;` 直接跳过，无法重试，导致首帧仍存在偶发白屏风险。
     - **修复要求**：
       - 在 `ensureHtmlLoaded(rawHtml: string)` 开头将前置条件改为：`if (!this.webAttached || !this.webInitialPageEnded || this.webRenderFailed || rawHtml.trim().length === 0) { return; }`；
       - 在 `onControllerAttached()` 中仅设置 `this.webAttached = true;`（移除抢跑调用，或留给守卫统一拦截）；
       - 在 `onPageEnd()` 中先设置 `this.webInitialPageEnded = true;` 再调用 `this.ensureHtmlLoaded(this.emailData.bodyHtml);`；
       - 在 `onDisAppear()` 中同步重置 `this.webAttached = false; this.webInitialPageEnded = false; this.loadedHtmlSignature = '';`，确保组件销毁重建后也能可靠重载。
       - 这样可 100% 保证所有 `loadData(...)` 都严格发生在 `about:blank` 初始化彻底结束之后，零导航竞态、零死循环。
  2. **多账户场景下吸底「快捷回复」可能串用错误发件账户**
     - **位置**：[EmailDetailView.ets](file:///c:/noWork/LinenMail/harmony/entry/src/main/ets/view/EmailDetailView.ets#L264-L272) 与 [LinenStore.ets](file:///c:/noWork/LinenMail/harmony/entry/src/main/ets/store/LinenStore.ets#L920-L938)
     - **问题**：`LinenStore.sendEmailNative(...)` 内部取发件账户的逻辑是 `this.composePrefill.accountId || defaultAccount.id`。但吸底快捷回复不经过 `prepareReply(email)`，不会把 `composePrefill.accountId` 更新为当前邮件所属的 `item.accountId`。用户在多账户模式下回复**非默认账户**收到的邮件，或之前曾打开过其他账户的写信页留下 `composePrefill.accountId` 残留时，快捷回复会用**错误的发件邮箱**发出！
     - **修复要求**：
       - 在 `LinenStore.sendEmailNative(...)` 末尾增加可选参数 `overrideAccountId?: string`，确定发件账户时优先取 `overrideAccountId`（非空时），其次才取 `this.composePrefill.accountId`，最后回退 `defaultAccount`；
       - 在 `EmailDetailView.sendQuickReply(item)` 调用 `this.store.sendEmailNative(...)` 时，显式传入第 8 个参数 `item.accountId`。

- **`[架构建议]`（可在本次修复时顺手一并捎带，不单独阻断）**：
  1. **协议相对路径图片补全**：因 `ArkWeb.loadData` 的 `baseUrl` 为 `'about:blank'`，HTML 邮件中的协议相对图片路径（如 `<img src="//cdn.example.com/banner.png">`）会被解析成 `about://` 导致裂图。建议在 `buildSandboxedEmailDocument` 的 `safeBody` 预处理中补充 `.replace(/(\ssrc\s*=\s*["'])\/\//gi, '$1https://')`，兼容此类营销/通知邮件图片。

---

## 四、验收结论

**`[REJECT]`（轻度返修）**：整体工程质量与视觉/合规完成度很高，全端编译与 DevEco Release 打包均一次通过零报错；请修复上述 **2 项 `[逻辑/体验级]` 精准缺陷**（约 15 行代码，可顺手捎带协议相对图片补全）并推送后，再执行 `/guard b` 复验放行并打新版 `.app` 上传 AGC。
