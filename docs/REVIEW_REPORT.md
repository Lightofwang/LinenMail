# LinenMail 架构与代码验收报告

## 审查元数据

- **验收模式**：模式 B（架构师 + Bug 猎人双视角验收）
- **审查日期**：2026-12-10
- **审查对象**：`57a3e6c` — `ci: update GitHub Actions workflows and dependencies`（5 files changed, +104 / -28）
- **改动文件**：`.github/workflows/ci-check.yml`（新增）、`.github/workflows/build-windows.yml`、`.github/workflows/build-macos.yml`、`.github/workflows/build-android.yml`、`.github/workflows/release.yml`
- **验收结论**：`**[PASS]**`（一次通过！轻重分层 CI 治理、文档零触发过滤、全量 Actions `@v5` 升级、超时保护与 `allow_partial` 应急测包安全隔离全部精准达标，零业务代码侵入）

---

## 一、编译、静态检查与脚本/YAML 校验

| 检查项 | 执行环境 / 命令 | 结果 | 实测数据 |
| --- | --- | --- | --- |
| 前端 TypeScript 类型检查 | Node `v22.21.1` / `npm run lint` | **PASS** | 退出码 `0`，耗时 `4.00s`，0 错误 |
| 前端生产构建 | Node `v22.21.1` / `npm run build` | **PASS** | 退出码 `0`，耗时 `5.88s`（Vite built in `622ms`） |
| Rust 后端编译检查 | `cargo check --manifest-path src-tauri/Cargo.toml` | **PASS** | 退出码 `0`，耗时 `7.71s`（零 Rust 改动） |
| 5 个 `.mjs` 工具脚本语法校验 | `node --check scripts/*.mjs` | **PASS** | 全部 5 个脚本退出码 `0` |
| 5 个工作流 YAML 缩进与结构核查 | 逐文件审查 `.github/workflows/*.yml` | **PASS** | 全文件 `HAS_TAB=False`，所有表达式与步进契约准确无误 |

---

## 二、架构红线与运行时 Bug 猎杀核查

### 1. 架构红线（Architect 视角）
- **红线 1（凭证零泄露与最小权限）**：**PASS** — 零 `src/` 与 `src-tauri/` 业务改动；新增 `ci-check.yml` 遵循最小权限原则仅声明 `permissions: { contents: read }`；`release.yml` 完整保留 `build-android` 的 `secrets: inherit`。
- **红线 2（数据库与便携模式）**：**PASS** — 零 SQLite Schema 与便携版打包逻辑破坏。

### 2. CI/CD 排雷清单核查
- **清单 1（文档零触发 & 重型打包解耦）**：**PASS**
  - `build-windows.yml`、`build-macos.yml`、`build-android.yml` 已全部移除 `push: branches: [main, master]`，仅保留 `workflow_call`（发版调用）与 `workflow_dispatch`（按需手动单端打包）；
  - 新增 `ci-check.yml` 监听 `push` / `pull_request`（`main` / `master`）并配置 `paths-ignore: ["docs/**", ".agent/**", "**/*.md", "LICENSE", ".gitignore"]` 与 `concurrency: cancel-in-progress: true`，从此提交看守报告、路线图或 README 彻底实现 **0 构建消耗**。
- **清单 2（依赖安装防踩坑）**：**PASS** — `ci-check.yml` 正确使用 `npm install`（避开仓库无 `package-lock.json` 用 `npm ci` 报错的大坑），并内置 `dist/assets/aistudio` 防回流检查。
- **清单 3（Actions `@v5` 升级与超时保护）**：**PASS** — 全部 5 个工作流中的 `actions/checkout`、`actions/setup-node`、`actions/setup-java`、`actions/upload-artifact`、`actions/download-artifact`、`gradle/actions/setup-gradle` 均已统一升级至实测可用的 `@v5`（原生 Node 24 支持）；三端打包 job 统一配置 `timeout-minutes: 45`，`ci-check` 与 `publish-release` 配置 `timeout-minutes: 15`。
- **清单 4（`release.yml` 应急测包安全隔离）**：**PASS**
  - 正常 `push` `v*` tag 发版继续严格要求三端全部成功并传递 `--strict`，保障正式版 `latest.json` 四渠道齐全；
  - `workflow_dispatch` 勾选 `allow_partial: true` 时可汇总已成功平台产物生成测试 Artifact，且 `softprops/action-gh-release@v2` 仍受 `if: startsWith(github.ref, 'refs/tags/v')` 严格隔离，绝不污染线上正式 Release。
