---
description: 拉取最新代码并执行看守任务（新功能补漏规划 或 施工代码编译与架构验收）
---

1. 在终端执行 `git pull` 确保本地代码与 AI Studio 推送到 GitHub 的最新版本一致。
2. 读取 `docs/ROADMAP.md` 以及最近的 `git log -n 3`、`git diff HEAD~1`。
3. 根据当前状态执行对应任务：
   - **模式 A（用户在提新功能需求）**：
     - 扮演【产品架构师】，对照 `.agent/rules/linenmail-supervisor.md` 进行全面场景补漏。
     - 将补全后的需求规格写入 `docs/ROADMAP.md`。
     - 在对话中直接输出一段**《AI Studio 施工专用 Prompt》**，供用户复制给网页端 AI Studio 执行。
   - **模式 B（AI Studio 刚推送了新代码，需要验收）**：
     - 扮演【质检总监】，在终端运行 `npm run build` 和 `cargo check --manifest-path src-tauri/Cargo.toml` 验证前后端编译。
     - 逐条对照架构红线审查变更代码。
     - 将完整报告写入 `docs/REVIEW_REPORT.md`（标明 **[PASS]** 或 **[REJECT]**），若发现问题，直接在对话中输出一段**《AI Studio 返工修复 Prompt》**。
4. **文档自动提交与推送**：在模式 A / 模式 B 生成或更新 `docs/` 下的 Markdown 文档（如 `docs/ROADMAP.md` 或 `docs/REVIEW_REPORT.md`）后，自动精准暂存该文档（严禁使用 `git add .` 误提交 `src-tauri/Cargo.lock` 等编译副产物或无关文件），执行 `git commit` 并 `git push` 推送至远程仓库，确保云端与本地文档实时同步。