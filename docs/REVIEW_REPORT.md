# LinenMail 架构与代码验收报告

## 审查元数据

- **验收模式**：模式 B（架构师 + Bug 猎人双视角验收）
- **审查日期**：2026-12-09
- **审查对象**：`39d6330` — `ci: automate release notes generation based on git tags`（4 files changed, +410 / -3）
- **改动文件**：`scripts/generate-release-notes.mjs`（新增）、`.github/workflows/release.yml`、`RELEASE_NOTES.md`、`.gitignore`
- **验收结论**：`**[PASS]**`（一次通过！前后端编译全绿、4 项脚本场景实测全部精准命中、CI 两大高危避坑全部落实、零应用代码侵入，且 `dist/assets/aistudio/` 已确认彻底清除）

---

## 一、编译、静态检查与脚本全场景实测

| 检查项 | 执行环境 / 命令 | 结果 | 实测数据 |
| --- | --- | --- | --- |
| 前端 TypeScript 类型检查 | Node `v22.21.1` / `npm run lint` | **PASS** | 退出码 `0`，耗时 `7.20s`，0 错误 |
| 前端生产构建 | Node `v22.21.1` / `npm run build` | **PASS** | 退出码 `0`，耗时 `7.90s`（Vite built in `951ms`） |
| Rust 后端编译检查 | `cargo check --manifest-path src-tauri/Cargo.toml` | **PASS** | 退出码 `0`，耗时 `16.17s`（零 Rust 改动） |
| 构建产物冗余清理复验 | 检查 `dist/assets/aistudio` | **PASS** | `DIST_AISTUDIO_EXISTS=False`（`f4642ca` 已彻底清除约 3.55 MB 垃圾图） |
| 场景 1：历史版本区间自动生成 | `--version 1.0.9 --tag v1.0.9` | **PASS** | 精准定位 `v1.0.8..v1.0.9`，过滤 `docs(guard):` 等噪音（`5/13`），正确分入「✨ 新增功能」「📝 文档与工程维护」并附 `compare/v1.0.8...v1.0.9` |
| 场景 2：精确版本手写覆盖 | `--version 1.0.7 --tag v1.0.7` | **PASS** | 精准命中 `RELEASE_NOTES.md`（`<!-- version: 1.0.7 -->`）并自动剥离顶部注释 |
| 场景 3：未来两位数 SemVer 排序 | `--version 1.0.10 --tag v1.0.10` | **PASS** | 正确采用 SemVer 数值排序定位 `v1.0.9..HEAD`（规避字典序坑），生成 `compare/v1.0.9...v1.0.10` |
| 场景 4：`workflow_dispatch` 手动触发 | `GITHUB_REF=refs/heads/main` | **PASS** | 优雅回退至 `v1.0.9..HEAD` 生成预览日志，零崩溃 |

---

## 二、架构红线与运行时 Bug 猎杀核查

### 1. 架构红线（Architect 视角）
- **红线 1（凭证零泄露）**：**PASS** — 零 `src/` 与 `src-tauri/` 业务代码改动，不涉及任何密钥或 Token。
- **红线 2（数据库与便携模式）**：**PASS** — 零 SQLite Schema 与本地存储路径改动。

### 2. 运行时 Bug 猎杀清单（QA 排雷视角）
- **清单 1（CI 与 `latest.json` 双通道契约一致性）**：**PASS**
  - `.github/workflows/release.yml:34-35` 已配置 `actions/checkout@v4` 的 `fetch-depth: 0`；
  - `build-release-notes.md` 输出在仓库根目录（不在 `release-assets/` 下，已加入 `.gitignore`，绝不会被 `files: release-assets/*` 误上传为 Release 附件）；
  - 同一份 `build-release-notes.md` 同时提供给 `scripts/generate-latest-json.mjs --notes-file` 与 `softprops/action-gh-release@v2` 的 `body_path`，确保 GitHub Release 页面正文与客户端自动更新弹窗说明 100% 同步。
- **清单 2（跨平台安全执行）**：**PASS** — 全程使用 `execFileSync('git', ...)`，无 shell 拼接注入与 Windows 引号转义风险，所有 `git` 调用均有 `try/catch` 兜底。
- **清单 3（SemVer 边界与空提交兜底）**：**PASS** — 完整实现含 prerelease 的 SemVer 比较器；过滤噪音后为空时自动回退保留区间前 10 条提交；无历史 tag 或 0 提交时亦有安全兜底文案，永不产空正文。
- **清单 4（旧文案防误用）**：**PASS** — `RELEASE_NOTES.md` 首行已标注 `<!-- version: 1.0.7 -->`，后续 `v1.0.10+` 发版不会再误读旧版说明。

---

## 三、轻微架构备注（非阻断）

- **`[架构建议]`**：`scripts/generate-release-notes.mjs:187` 的 HTML 注释清理正则已能完美清除 `RELEASE_NOTES.md` 顶部维护注释；后续打 `v1.0.10` 及以上新版本标签时，日常无需再改动 `RELEASE_NOTES.md`，若某个里程碑大版本想手写中文长文公告，只需将 `RELEASE_NOTES.md` 首行改为对应 `<!-- version: X.Y.Z -->` 并更新正文即可自动覆盖。
