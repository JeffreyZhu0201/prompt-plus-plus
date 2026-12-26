# 贡献指南

感谢你愿意参与 Prompt++！本文档说明本地开发、分支与提交规范、Pull Request 流程、质量门禁和发布方式。参与本项目即表示你同意遵守 [行为准则](.github/CODE_OF_CONDUCT.md)。

## 开始之前

- 先阅读 [README.md](README.md) 了解功能与架构，[docs/API.md](docs/API.md) 查看 API 契约，[docs/RUNBOOK.md](docs/RUNBOOK.md) 了解部署与运维。
- 搜索现有 Issue 与 PR，避免重复工作。
- 安全漏洞**不要**公开提 Issue，请按 [SECURITY.md](.github/SECURITY.md) 私密报告。
- 重要功能或涉及数据模型 / API 契约 / 依赖的改动，建议先开 Issue 讨论方向，再动代码。

## 开发环境

前置：Node.js ≥ 20.9、npm；MongoDB 7 可用本机服务或 Docker 容器。

```bash
cp .env.example .env
# 至少填写 AUTH_SECRET（openssl rand -base64 32）

npm ci
docker compose up -d mongo   # 或使用本机 MongoDB 7
npm run db:indexes
npm run migrate
npm run db:seed              # 可选：演示数据
npm run dev
```

- 集成测试优先使用 `mongodb-memory-server`；如环境无法运行它，可设置 `MONGODB_URI_TEST=mongodb://127.0.0.1:27017/promptpp_test` 指向本地库。
- `.env`、`.env.prod`、`docker/certs/` 中的证书、`backups/` 均被 `.gitignore` 忽略，**任何情况下都不要提交**。
- 项目中的用户可见文案使用简体中文；代码标识符、提交信息与注释可使用英文或中文，保持与周边代码一致。

## 分支策略

采用主干开发（trunk-based）：`main` 始终保持可部署，所有改动通过短生命周期分支 + Pull Request 合入。

| 分支前缀          | 用途                       |
| ----------------- | -------------------------- |
| `feat/<slug>`     | 新功能                     |
| `fix/<slug>`      | 缺陷修复                   |
| `refactor/<slug>` | 不改变行为的重构           |
| `perf/<slug>`     | 性能优化                   |
| `test/<slug>`     | 仅测试                     |
| `docs/<slug>`     | 仅文档                     |
| `chore/<slug>`    | 依赖、构建、脚本等维护工作 |
| `ci/<slug>`       | 仅 CI 配置                 |

- 分支从最新 `main` 拉出，建议在 1–3 天内合并，避免长分支漂移。
- 分支名使用小写 kebab-case，例如 `feat/version-hover-preview`、`fix/reorder-cursor`。
- 合并后删除远端分支；不要对 `main` 强推或重写历史。

## 提交信息规范

采用 [Conventional Commits](https://www.conventionalcommits.org/)，标题格式：

```text
<type>(<scope>): <简短摘要>
```

- **type**：`feat`、`fix`、`docs`、`style`、`refactor`、`perf`、`test`、`build`、`ci`、`chore`、`revert`。
- **scope**（可选，推荐）：`api`、`auth`、`db`、`workbench`、`editor`、`versions`、`copies`、`settings`、`a11y`、`seed`、`deploy`、`ci`、`docs`、`deps` 等模块名。
- 摘要使用祈使语气、简洁明确，不加句号，建议不超过 72 字符（中文可更短）。
- 正文说明「为什么改」、关键取舍与验证方式；破坏性变更在正文或 footer 中用 `BREAKING CHANGE:` 说明迁移方式。
- 引用 Issue：`Closes #123`、`Refs #456`。
- 禁止提交包含密钥、真实邮箱列表或生产数据的提交信息。

示例：

```text
feat(versions): allow editing saved version snapshots

- PATCH /api/v1/prompts/:id/versions/:versionId with rev optimistic lock
- recompute compiledText/contentHash without touching latest template
- show unsaved-change confirmation when leaving edit mode

Closes #42
```

## Pull Request 流程

1. 同步主干并创建分支：

   ```bash
   git switch main && git pull --ff-only
   git switch -c feat/my-change
   ```

2. 完成开发与本地验证（见下方「质量门禁」），提交。
3. 推送分支并创建 PR：

   ```bash
   git push -u origin feat/my-change
   gh pr create --fill
   ```

   或使用 GitHub 网页创建。PR 会自动带上 [Pull Request 模板](.github/PULL_REQUEST_TEMPLATE.md)，请补齐变更摘要、验证方式与自查清单。

4. 等待 CI 全部通过，并在 PR 中回应评审意见。`main` 分支保护要求以下三个检查全部通过：
   - `Typecheck, lint, format, test, build`（类型检查、Lint、格式、单测 / 集成测试、生产构建、compose 配置校验）
   - `M1 end-to-end verification`（端到端验收：索引 / 迁移脚本幂等 + HTTP 主流程）
   - `Analyze (javascript-typescript)`（CodeQL 安全扫描）
5. 审查通过后使用 **Squash merge** 合并到 `main`，并删除分支。Squash 后提交信息沿用 PR 标题（Conventional Commits 格式）。
6. 破坏性变更需在 PR 描述中写明迁移步骤，并更新文档与 `.env.example`（如新增环境变量）。
7. 合并后切回 `main` 同步并确认 `main` 上的 CI / CodeQL 为绿色；若需要发布，按「发布流程」打 tag 并部署。

### 端到端流程速查

```bash
# 0. 同步主干（本地有未推送提交时先 push 或确认归属）
git switch main
git fetch origin --prune
git pull --ff-only
git status -sb

# 1. 创建短生命周期分支
git switch -c feat/<slug>

# 2. 开发与提交（小步提交，Conventional Commits）
npm run test -- tests/unit/<file>   # 快速反馈，按需迭代
npm run format
git add <相关文件>
git commit -m "feat(<scope>): <摘要>"

# 3. 本地质量门禁（与 CI 对齐）
npm run check && npm run format:check
npm run build                        # 涉及路由 / 依赖 / 首屏 chunk 时必跑

# 4. 推送并创建 PR
git push -u origin feat/<slug>
gh pr create --fill

# 5. 等待必需检查通过（CI + CodeQL）；PR 落后于 main 时更新分支
gh pr checks
gh pr update-branch                  # 或本地 rebase 后 git push --force-with-lease

# 6. Squash 合并并删除远端分支
gh pr merge <number> --squash --delete-branch

# 7. 合并后清理与确认
git switch main && git pull --ff-only
git branch -d feat/<slug>             # 若用 rebase，用 -D
gh run list --branch main --limit 3
```

补充规则：

- 一个 PR 只做一件事；不要把无关的重构、格式化或依赖升级混入功能 PR。
- PR 合并前必须保持与最新 `main` 同步（Ruleset 的严格状态检查会阻止落后分支合入）。
- 合并策略固定为 **Squash**，禁止 Merge commit 与 Rebase merge；PR 标题即最终提交信息，务必符合 Conventional Commits。
- Dependabot 自动开的依赖 PR 同样走上述流程；major 版本升级需人工评估兼容性、跑完整门禁后再合并，不要直接合并红色 PR。
- 修复线上紧急问题从最新 `main` 拉 `fix/<slug>` 分支，流程与功能开发一致；需要发布时打 patch 版本 tag。

### 维护者：启用分支保护

仓库维护者可在本地运行一次以下脚本，为 `main` 启用 Ruleset（要求 PR、Squash 合并、线性历史、禁止强推 / 删除、必需 CI 与 CodeQL 检查）：

```bash
gh auth status          # 需要 repo 管理权限
sh scripts/setup-github-protection.sh
```

脚本是幂等的：重复运行会更新同名 Ruleset。启用后，直接向 `main` 推送会被拒绝。

## 质量门禁

提交 PR 前请在本地执行（与 CI 一致）：

```bash
npm run typecheck       # TypeScript 严格检查
npm run lint            # ESLint
npm run format:check    # Prettier 格式检查（可先 npm run format）
npm test                # Vitest 单元 + 集成
npm run build           # 涉及路由 / 依赖 / 首屏 chunk 时必跑
```

- 涉及 UI 的改动请在本机 `npm run dev` 手动验证浅色 / 深色、键盘路径与响应式断点。
- 涉及生产 Docker / nginx / 备份脚本的改动，请在有 Docker 环境的机器上执行 `npm run verify:prod` 与 `npm run backup:drill -- --yes`，并在 PR 中说明实际结果。
- 未能执行的验证必须如实说明原因；不要声称未运行的检查已通过。

## 编码规范

### 通用（TypeScript）

- 保持 `strict` 通过；避免 `any`、`@ts-ignore` 与无说明的 `as`。确需时在附近注释原因。
- 优先复用 `lib/` 现有工具与纯函数，不在组件里重复业务规则。
- 导入使用 `@/` 别名；客户端组件在文件顶部声明 `'use client'`。
- 不引入新依赖前先确认现有依赖能满足需求；新增依赖需在 PR 中说明理由，并注意首屏 bundle 预算。

### 服务端 API 与数据层

- 路由文件保持薄：解析参数 → zod 校验 → 调用 `lib/services` → 返回统一响应；错误通过 `lib/api/error` / `lib/api/handler` 输出统一包络。
- 所有业务查询必须带 `workspaceId` 约束；跨租户或资源不存在统一返回 `404`，不泄露资源是否存在；权限不足返回 `403`。
- 写操作遵循既有乐观锁（`rev`）、软删除（`deletedAt`）、游标分页与限流模式。
- 新增或修改字段时同步更新：Mongoose 模型、`lib/schemas/*`、服务层、DTO 类型、测试，以及 `docs/API.md`（如影响 API 契约）。
- 索引为显式创建（`autoIndex: false`）：修改索引请在 `lib/db/indexes.ts` 同步并确保 `npm run db:indexes` 幂等；数据迁移只在 `migrations/` **追加**新迁移，不修改已发布的迁移。
- 新增环境变量必须同步 `.env.example` / `.env.prod.example`、README 环境变量表与 `docs/RUNBOOK.md`（如影响部署）。

### 前端与视觉

- 颜色、间距、圆角、阴影一律使用 [styles/tokens.css](styles/tokens.css) 或既有样式类中的 CSS 变量；不要新增色板或偏离既有扁平化视觉风格。
- 用户可见文案使用中文；所有交互控件需有可访问名称，键盘可操作，焦点可见，动态状态使用 `role="status"` / `aria-live` 或 `role="alert"`。
- 工作台首屏 JS 预算为 **180 kB gzip**：不要在首屏路径静态引入编辑器、对话框、拖拽、版本预览等较重的客户端代码，使用 `next/dynamic` 或异步 chunk。
- 组件测试放在 `tests/unit/*.test.tsx`，纯函数测试放在 `tests/unit/*.test.ts`。

### 测试

- 缺陷修复应附带能复现问题的测试；新功能覆盖正常路径、权限 / 租户边界与错误分支。
- 涉及数据库或 API 行为的改动在 `tests/integration/` 增加用例。
- 测试不得依赖真实网络、真实生产数据库或本地固定端口；集成测试使用 `mongodb-memory-server` 或 `MONGODB_URI_TEST`。
- 不要用 skip 掩盖失败；环境不满足导致 skip 时在 PR 中说明。

### 文档

- 行为、命令、环境变量、API 契约或部署方式变化时，更新对应文档（README、CONTRIBUTING、docs/API.md、docs/RUNBOOK.md）。
- 变更历史通过 PR、Release Notes 与 Git 历史追溯，不要在 README 中追加阶段开发日志。
- `PLAN.md` 作为历史设计文档保留，一般不在功能 PR 中改写；若实现与设计有长期偏差，在对应文档或 PR 中说明。

## 发布流程

维护者在 `main` 上通过 CI 后发布版本：

1. 确认工作区干净、与 `origin/main` 同步且 CI 全绿。
2. 按 [Semantic Versioning](https://semver.org/lang/zh-CN/) 打 tag，例如：

   ```bash
   git tag -a v0.4.0 -m "v0.4.0"
   git push origin v0.4.0
   gh release create v0.4.0 --generate-notes
   ```

3. 部署时按 [docs/RUNBOOK.md](docs/RUNBOOK.md) 执行升级、迁移与验收，先备份再操作。

## 报告问题与建议

- Bug 与功能建议请使用仓库的 Issue 模板（`.github/ISSUE_TEMPLATE/`）。
- 提交前请脱敏日志、截图与配置，不要粘贴密钥、Cookie、用户数据或完整 `.env`。
- 安全问题请通过 GitHub 私密漏洞报告，见 [SECURITY.md](.github/SECURITY.md)。

## 许可证

提交贡献即表示你同意将贡献以 [MIT License](LICENSE) 授权。
