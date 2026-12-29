# LinenMail 架构与质量验收报告 (Review Report)

- **验收批次**：鸿蒙端齐平桌面端会话串（最新在上）+ 两项遗留排雷优化（HarmonyOS Threading Parity & Two Polish Fixes）
- **验收提交**：`0e59a35`（`feat(mail): prevent unhydrated header-only email folder moves and support thread hydration`）
- **验收时间**：2026-12-29
- **最终结论**：**[PASS]**（4 项跨端编译与测试门禁 100% 全绿，Rust 核心排雷、鸿蒙水合加载态及纯 ArkTS 强类型会话串全部高质落地）

---

## 一、编译与自动化测试门禁结果

| 校验项 | 执行命令 | 结果 | 详情 |
| :--- | :--- | :--- | :--- |
| **统一 Rust 核心单测** | `cargo test --manifest-path crates/linenmail-core/Cargo.toml` | **PASS** | `22 passed; 0 failed`（含新增 `header_only_rule_folder_guard_preserves_remote_uid_and_folder` 单测；0 新增警告） |
| **Tauri 桌面壳单测** | `cargo test --manifest-path src-tauri/Cargo.toml --lib` | **PASS** | `9 passed; 0 failed`（零回归） |
| **主仓前端类型检查 & 构建** | `fnm exec --using=22 cmd /c "npx tsc --noEmit && npm run build"` | **PASS** | 0 错误，Vite 434ms 打包成功（主仓 `src/` 零改动） |
| **鸿蒙原生 Release 构建** | `hvigorw clean --no-daemon && hvigorw assembleHap --mode module -p product=default -p buildMode=release --no-daemon` | **PASS** | `33 tasks` 全部 `BUILD SUCCESSFUL`，**0 ArkTS Error / 0 ArkTS Warning** |

---

## 二、架构师与 QA 双视角审查结论

1. **Rust 核心层未水合信头防丢 `remote_uid` 排雷修复（`crates/linenmail-core/src/mail_protocol.rs`）**：
   - 新增纯函数 `sanitize_header_only_rule_folder(mail, original_folder_key)`，在 `fetch_and_store_headers_uids` 中仅保留黑名单拦截、自动贴标签、标星、已读、归档等无损元数据动作，遇到 `imap:*` 跨文件夹移动规则时原地恢复原文件夹并完整保留 `remote_uid`，同步移除多余的 `pending_imap_moves` 与 `UID COPY / EXPUNGE`；日常实时收信 `fetch_and_store_uids` 完全不受影响。
   - 新增单测同时覆盖 `imap:*` 阻断与本地 `archive` 放行两条分支，零 `.unwrap()` / `.expect()`。
2. **鸿蒙按需水合加载态闭环与加分修复（`LinenModels.ets` / `LinenDtoMapper.ets` / `LinenStore.ets` / `EmailDetailView.ets`）**：
   - `EmailSeed` / `EmailItem` 补齐 `remoteUid: number = 0`；`LinenDtoMapper.ets` 主动增加 `isUnhydratedHeader` 守卫，修复了未水合历史信头邮件原本被 `dto.preview` 误填进 `paragraphs` 导致长度非 0 的潜在暗雷，确保水合触发与加载提示 100% 精准。
   - `EmailDetailView.ets` 对主正文与展开历史卡片分别实现带 `detailEmailId` + `requestEpoch` 竞态校验的 `LoadingProgress` 柔和加载态。
3. **鸿蒙原生端「会话串聚合阅读模式（最新在上）」（`EmailThreading.ets` / `LinenStore.ets` / `InboxView.ets` / `EmailDetailView.ets`）**：
   - 新增 494 行纯 ArkTS 强类型 `EmailThreading.ets`（零 `any` / 零 `unknown` / 零索引字面量），100% 对齐主仓 RFC 5322 并查集 + 30 天保守规范化主题合并算法，并同时产出底层升序 `messages` 与视图倒序 `orderedMessages`（索引 0 恒为最新一封）。
   - `InboxView.ets` 接通 `store.profile.conversationThreading`（自动排除回收站/垃圾箱），`EmailListRow` 展示参与者摘要、暖棕数字微徽章与主题，点击多封会话自动批量标为已读并进入最新一封。
   - `EmailDetailView.ets` 落地「共 N 封往来 · 最新在上 + 全部展开/仅保留最新」：顶部最新一封复用全页唯一 `ArkWeb` 沙箱实例，下方历史往来按时间倒序紧凑折叠，点击展开原地按需水合与原生排版渲染，兼顾 60fps 流畅度与零多 WebView OOM 风险。

---

## 三、后续动作

- 验收报告已同步推送至 `origin/main`；
- 本地架构师已立即触发鸿蒙原生 `ohrs build -a arm64 --release` 重编更新 `harmony/entry/libs/arm64-v8a/liblinenmail_ohos.so`，确保鸿蒙真机直接搭载最新 Rust 核心修复。
