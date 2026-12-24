# LinenMail 架构与质量看守验收报告 (`REVIEW_REPORT.md`)

> **审查日期**：2026-12-24  
> **验收提交**：`af8e036`（`feat(account): enhance account management and navigation support` — 双端移动端视觉统一重构总纲 · **批次 M3**）  
> **对应规格**：`docs/DESIGN_MOBILE.md` & `docs/ROADMAP.md`（批次 M3：第 `6 / 10 / 14 / 15` 屏）  
> **最终裁决**：**[REJECT]**（主仓与架构审查全部满分，仅鸿蒙 `AccountView.ets` 存在 2 处 ArkTS 严格类型编译报错，2 行修复后即可全绿收官）

---

## 一、 全链路编译与自动化校验实况

| 校验项 | 执行命令 | 结果 | 详情 |
| :--- | :--- | :---: | :--- |
| 主仓 TS 类型检查与生产构建 | `fnm exec --using=22 cmd /c "npx tsc --noEmit && npm run build"` | **通过 (`0`)** | 101 modules transformed，桌面端 `>= md` 零回归 |
| Rust 后端编译校验 | `cargo check --manifest-path src-tauri/Cargo.toml` | **通过 (`0`)** | 零 `crates/`、`src-tauri/` 或 SQLite 变更 |
| 鸿蒙原生发布构建（DevEco `hvigorw`） | `hvigorw clean --no-daemon && hvigorw assembleHap --mode module -p product=default -p buildMode=release --no-daemon` | **失败 (`1`)** | `AccountView.ets` 仅 2 处 ArkTS 类型错误 |

---

## 二、 审查发现清单（仅 2 处 2 行级编译错误）

### `[严重/编译级]`（必须修复）

1. **`AccountView.ets:529` 对可空字段 `cfg.lastSyncAt` 未做判空保护**
   - **位置**：`harmony/entry/src/main/ets/view/AccountView.ets:529:13`
   - **真实编译报错**：`ERROR: 10605999 ArkTS Compiler Error — 'cfg.lastSyncAt' is possibly 'null' or 'undefined'.`
   - **修复要求**：改为显式判空：
     ```ts
     if (cfg.lastSyncAt !== null && cfg.lastSyncAt !== undefined && cfg.lastSyncAt.length > 0) {
       const syncCount: number = cfg.lastSyncCount ?? 0;
       this.cardDavLastSync = `上次同步：${cfg.lastSyncAt}（${syncCount} 位）`;
     }
     ```

2. **`AccountView.ets:820` 访问了 `AccountItem` 不存在的 `label` 属性**
   - **位置**：`harmony/entry/src/main/ets/view/AccountView.ets:820:43`
   - **真实编译报错**：`ERROR: 10505001 ArkTS Compiler Error — Property 'label' does not exist on type 'AccountItem'.`
   - **源码核实**：`harmony/entry/src/main/ets/model/LinenModels.ets` 中 `AccountItem` 定义的字段为 `description: string` 与 `provider: string`（无 `label` 字段）。
   - **修复要求**：将第 820 行改为：
     ```ts
     Text(`${account.description.length > 0 ? account.description : account.provider} · ${account.imapHost}`)
     ```

---

## 三、 本次已验收通过的亮点（返修时保持无损）
- **双端零文字药丸 & 零桌面按键提示**：自动化扫描证实 `MobileAccountCenter.tsx`、`AccountView.ets`、`OnboardingView.ets` 全部达标（0 处残余药丸、0 处桌面按键文案）。
- **安全区与返回栈完整闭环**：`Index.ets` 已移除 M1 遗留的最后一层临时外包，接入 `accountBackHandler` 到 `onBackPress()`，`AccountView.ets` 全 6 个子视图均接入 `topSafeAreaVp` / `bottomSafeAreaVp` 与 `hideBottomDock` 防锁死复位。
- **凭证安全红线守牢**：主仓与鸿蒙双端在关闭子页、关闭抽屉及提交成功后均清空授权码、加密口令与 CardDAV 密码，绝不回显明文。
