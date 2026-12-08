---
description: 拉取最新代码并执行看守任务（新功能补漏规划 或 架构与Bug深度验收，自动同步 docs/ 文档）
---

1. **拉取远程最新代码**：
   - 在终端执行 `git pull --rebase`，确保本地代码与 AI Studio 推送到 GitHub 的最新版本一致。
2. **读取上下文与近期变更**：
   - 读取 `docs/ROADMAP.md` 以及最近的 `git log -n 3`、`git diff HEAD~1`。
3. **执行对应看守模式**：
   - **模式 A（用户在提新功能需求）**：
     - 扮演【产品架构师】，对照 `.agent/rules/linenmail-supervisor.md` 进行边缘场景补漏（协议差异、SQLite 迁移、便携模式路径、异常兜底）。
     - 将补全后的需求规格写入或更新至 `docs/ROADMAP.md`。
     - 在对话中输出一段可直接复制给 AI Studio 的《施工专用 Prompt》。
   - **模式 B（无新功能设想，仅输入 /guard）**：
     - 同步开启【架构师 + Bug 猎人】双视角：
       1. 在终端运行 `npm run build` 和 `cargo check --manifest-path src-tauri/Cargo.toml` 验证编译。
       2. 逐条对照 `.agent/rules/linenmail-supervisor.md` 的架构红线与 4 项 Bug 猎杀清单审查变更代码。
       3. 将问题按 `[严重/闪退级]`、`[逻辑/体验级]`、`[架构建议]` 分级写入 `docs/REVIEW_REPORT.md`（标明 **[PASS]** 或 **[REJECT]**），若发现问题，直接在对话中输出一段可直接复制给 AI Studio 的《Bug 修复专用 Prompt》。
4. **文档精准提交与推送**：
   - 在模式 A / 模式 B 生成或更新 `docs/` 下的文档后，**仅执行** `git add docs/`（严禁使用 `git add .`，防止误提交 `cargo check` 产生的 `src-tauri/Cargo.lock` 等编译副产物或无关文件）。
   - 检查暂存区是否有变更再提交：`git diff --cached --quiet || git commit -m "docs(guard): update supervisor report"`。
   - 执行 `git push` 推送至远程仓库（若因远程有新提交导致 push 被拒，先执行 `git pull --rebase` 再重新 `git push`）。
   - 推送成功后，在回复末尾明确提示用户：*“最新看守文档已同步至 GitHub，可在 AI Studio 右侧点击 Sync 拉取，并直接引用 `docs/REVIEW_REPORT.md` 或 `docs/ROADMAP.md` 施工。”*