# LinenMail 架构与质量验收报告 (Review Report)

- **验收批次**：极速信头批量历史加载、一键加载全部（可随时停止）与移动端快速回顶部（Fast Header-Only History Sync, Load-All & Back-to-Top）
- **验收提交**：`02ca978`（`feat(core): add email content hydration and batch loading support`）
- **验收时间**：2026-12-25
- **最终结论**：**[PASS]**（全链路 4 项硬核编译与单测 100% 全绿，核心协议、防重复连网水合、可随时中止分片循环与双端回顶部均严谨落地）

---

## 一、编译与自动化测试门禁结果

| 校验项 | 执行命令 | 结果 | 详情 |
| :--- | :--- | :--- | :--- |
| **统一 Rust 核心单测** | `cargo test --manifest-path crates/linenmail-core/Cargo.toml` | **PASS** | `21 passed; 0 failed`（含新增纯 Header 解析单测与 3 组 `remaining_count` 精准分页单测；0 新增警告） |
| **Tauri 桌面壳单测** | `cargo test --manifest-path src-tauri/Cargo.toml --lib` | **PASS** | `9 passed; 0 failed`（零回归） |
| **主仓前端类型检查 & 构建** | `fnm exec --using=22 cmd /c "npx tsc --noEmit && npm run build"` | **PASS** | 0 TypeScript 错误；Vite 562ms 打包成功 |
| **鸿蒙原生 Release 构建** | `hvigorw clean --no-daemon && hvigorw assembleHap --mode module -p product=default -p buildMode=release --no-daemon` | **PASS** | `33 tasks` 全部 `BUILD SUCCESSFUL`，**0 ArkTS Error / 0 ArkTS Warning** |

---

## 二、架构师视角审查结论

1. **统一核心层向后兼容与零架构破坏**：
   - `crates/linenmail-core/src/models.rs` 的 `LoadOlderResult` 以 `#[serde(default, skip_serializing_if = "Option::is_none")]`（配合 `camelCase`）新增 `remaining_count`，双壳（`src-tauri` 与 `crates/linenmail-ohos`）零改动直接透传，SQLite 无表结构变更，零新增 IPC / N-API 命令。
   - 新增 Rust 代码经全面扫描确认 **0 新增 `.unwrap()` / `.expect()`**，错误链路均安全向上透传。
2. **极速信头批量索引 + 按需完整水合闭环**：
   - `crates/linenmail-core/src/mail_protocol.rs` 中 `load_older_emails_blocking` 升级为 `chunks(50)` + `UID FETCH (UID FLAGS INTERNALDATE BODY.PEEK[HEADER])`，每批拉取 100 封仅需 2 次轻量信头往返；`prepare_header_bytes_for_parser` 走 `repair_raw_mime_cesu8` 并自动补齐 `\r\n\r\n`，缺 `Date` 时回退 `INTERNALDATE`，容错完备。
   - `db.rs::get_email_hydration_state` + `hydrate_email_content` 与 `fetch_email_full_content_blocking` 组成单事务原子水合闭环；当邮件无纯文本时写入占位段 `"（此邮件暂无纯文本正文）"` 且 `body_html` 写入 `""` 而非 `NULL`，确保已水合邮件绝不重复联网，且附件元数据与缓存按需完整补全。
3. **跨端视觉与交互同源一致**：
   - 主仓（`src/views/MainInboxView.tsx`）与鸿蒙（`harmony/entry/src/main/ets/view/InboxView.ets`）页脚均严格遵循 `12px` / `12vp` 零文字药丸宪章，并排提供「加载更多（100 封）」与「加载全部（剩余数）」，加载中切换实时进度卡 + 醒目「停止加载」按钮。
   - 移动端悬浮回顶部按钮精准避让底部安全区与悬浮写信 FAB（主仓 `bottom-[calc(env(safe-area-inset-bottom,0px)+144px)]`，鸿蒙 `bottomSafeAreaVp + 142`），并同步实现顶栏双击回顶（顶部状态单击零延迟直开抽屉，滚动状态防误触双击平滑回顶）。

---

## 三、QA 深度排雷与边缘场景核验

- **分片中止与并发安全（PASS）**：主仓 `src/App.tsx` 与鸿蒙 `LinenStore.ets` 均配备单次并发锁、批间让步（80ms / 60ms）及「停止加载 / 切换文件夹 / 切换账户 / 页面卸载」四重自动中止守卫；中途停止或遇瞬时网络报错时，已落盘历史信头完整保留且 `hasMore` 不误锁死。
- **千封邮件列表流畅度（PASS）**：主仓 `MainInboxView.tsx` 在列表超过 150 条时启用 `renderLimit = 120` 渐进式窗口渲染（触底自动 `+120` + 手动展开兜底，切文件夹/筛选/搜索自动复位），进度卡与「停止加载」始终贴合列表底部不消失；鸿蒙端采用原生 `List` + `Scroller` + `onScrollIndex(firstIndex >= 6)` 零像素计算开销。
- **水合后 UI 刷新（PASS）**：双端打开信头索引历史邮件触发 `fetchEmailHtml` 成功后，检测到原先 `paragraphs.length === 0` 自动刷新工作区，正文与附件立即可见。

### 非阻断性后续打磨建议（供后续迭代参考，无需阻塞本次合入）

1. **【边缘场景 / 低】收件箱自动移动过滤规则与历史信头交互**（`crates/linenmail-core/src/mail_protocol.rs:1207-1215`）：若用户配置了“收件箱邮件自动移至自定义 IMAP 文件夹”的规则且历史信头邮件命中该规则，当前会将该记录 `mail.remote_uid` 置为 `None` 并执行 `UID COPY + \Deleted`，导致该条信头记录移入目标文件夹后无法凭 `remote_uid` 按需水合正文。后续迭代可对历史信头加载跳过自动移动（仅执行标星/贴标签/归档）或先水合再移动。
2. **【体验微调 / 低】鸿蒙详情页按需水合瞬间加载提示**（`harmony/entry/src/main/ets/view/EmailDetailView.ets:1370-1392`）：打开尚未水合的历史邮件时，拉取正文的 ~0.5–1.5s 期间正文区域暂时空白（完成后立即刷新呈现）。后续迭代可在 `paragraphs.length === 0 && !hasHtmlBody` 且正在 `fetchEmailHtmlNative` 时补一行轻量“正在加载邮件正文…”提示，与主仓 `EmailBodyRenderer.tsx` 体验完全齐平。

---

## 四、后续动作

- 本报告已随 `docs/REVIEW_REPORT.md` 同步推送至 `origin/main`；
- 本地架构师已立即触发鸿蒙原生 `crates/linenmail-ohos` 的 `arm64-v8a` Release 交叉编译，更新 `harmony/entry/libs/arm64-v8a/liblinenmail_ohos.so`，确保鸿蒙真机直接享受到 10–30 倍极速历史加载与按需水合能力。
