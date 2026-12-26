# CLAUDE.md — Prompt++ 项目协作指南

本文件面向在此仓库工作的 AI 协作者（Claude Code 等），说明项目结构、不可破坏的约束、Git 工作规范与 agent 行为要求。人类贡献者请先阅读 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 项目概览

Prompt++ 是一个可自托管的多用户 AI 提示词工作台：分类树、模板列表、填写 / 编辑区、版本快照四栏布局；支持可填空 `blocks` 模板、行内编辑、存档复制去重、乐观锁冲突处理、离线 outbox、多租户隔离与生产 Docker 部署。

- 技术栈：Next.js 15 App Router、React 19、TypeScript strict、Tailwind CSS v4（CSS 变量 token）、MongoDB 7 + Mongoose 8、Auth.js v5、TanStack Query v5、Zustand v5、Vitest。
- 文档入口：`README.md`（功能与快速开始）、`docs/API.md`（API 契约）、`docs/RUNBOOK.md`（部署运维）、`PLAN.md`（历史设计文档）。
- UI 文案与文档以简体中文为主。

## 常用命令

```bash
npm run dev            # 开发服务器（需要 MongoDB 与 .env）
npm run typecheck      # tsc --noEmit
npm run lint           # ESLint
npm run format:check   # Prettier 检查（npm run format 自动修复）
npm test               # Vitest 单元 + 集成
npm run check          # typecheck + lint + test
npm run build          # 生产构建（output: standalone）；涉及路由 / 依赖 / 首屏 chunk 时必跑
npm run db:indexes     # 显式建立 / 校验索引（幂等）
npm run migrate        # 执行迁移（npm run migrate:status 查看状态）
npm run db:seed        # 演示数据（幂等）
npm run verify:m1      # 端到端验收脚本
npm run verify:prod    # 生产栈验收（需要 Docker）
npm run backup:drill -- --yes  # 备份恢复演练（需要 Docker / mongodump，危险，仅演练环境）
```

## 代码地图

| 路径                                           | 职责                                                                         |
| ---------------------------------------------- | ---------------------------------------------------------------------------- |
| `app/api/v1/**`                                | REST Route Handlers（薄层）：参数解析 → zod 校验 → `lib/services` → 统一响应 |
| `app/api/health/`                              | 健康检查（Mongo 正常 200 / 不可用 503，`force-dynamic`）                     |
| `app/(marketing)` / `app/(auth)` / `app/(app)` | 落地页、登录注册、工作台与设置页（RSC + 会话守卫）                           |
| `components/workbench/`                        | 四栏工作台、内联编辑器、版本列表 / 预览 / 悬停、对话框、outbox 同步          |
| `components/ui/`                               | 通用 UI 基础件（Dialog、Menu、Tooltip、TagInput、CategorySelect 等）         |
| `stores/workbench-store.ts`                    | 工作台 UI 状态（Zustand），URL query 才是选中态真源                          |
| `lib/api/`                                     | 错误包络、handler 包装、游标分页、DTO                                        |
| `lib/auth/`                                    | 会话、权限守卫、注册、密码哈希、内存限流                                     |
| `lib/services/`                                | 业务规则（分类、模板、版本、复制、工作区），含租户隔离与乐观锁               |
| `lib/db/`                                      | Mongoose 连接、7 个模型、显式索引定义                                        |
| `lib/prompt/`                                  | `blocks` / `compile` / `hash` 纯函数（前后端共用）                           |
| `lib/schemas/`                                 | zod 输入 schema 与共享常量（如标签上限）                                     |
| `lib/query/`                                   | TanStack Query client、key、乐观更新辅助                                     |
| `lib/workbench/`                               | 编辑器状态机、复制编排、outbox、拖拽排序、URL 状态、本地存储键               |
| `lib/seed/`                                    | 6 条内置模板与 `installBuiltinTemplates`（注册与 seed 共用）                 |
| `styles/tokens.css`                            | 浅色 / 深色设计 token（颜色、间距、圆角、动效）                              |
| `migrations/`                                  | 迁移列表（只追加，不修改已发布迁移）                                         |
| `tests/unit/` / `tests/integration/`           | 单元 / 组件测试与真实 Mongo 集成测试                                         |

## 核心不变量（改动时必须保持）

### 租户隔离与权限

- 所有业务查询必须带 `workspaceId` 约束；关联资源也必须属于同一 workspace。
- 非成员或跨租户访问一律返回 `404`（不是 `403`），不泄露资源是否存在；权限不足（如 viewer 写操作）才返回 `403`。
- 角色：`owner`（工作区设置 / 成员）、`editor`（分类、模板、版本写操作）、`viewer`（只读，可编译与复制）。
- 写操作错误统一使用 `lib/api/error` 的包络 `{ error: { code, message, fields } }`；不要新增与现有错误码冲突的含义。

### API 与数据语义

- Stage 约定：`PATCH /prompts/:id` 与 `PATCH /versions/:versionId` 必须携带 `rev`，不匹配返回 `409 REV_CONFLICT` 且不写库；服务端必须重新编译，不信任客户端 `compiledText` / `contentHash`。
- 列表使用游标分页 `{ items, nextCursor }`；非法游标返回 `400`。
- 删除均为软删除（`deletedAt`）；版本号（`versionNo`）永不复用；`CopyEvent` 只由 `POST /prompts/:id/copies` 写入（「仅复制」不触网）。
- 复制去重：`contentHash = sha256(normalize(compiledText))`，仅 CRLF→LF 与首尾 trim，不做 Unicode 归一化；比较基准是「最新未删除版本（`versionNo` 最大）」；`clientRequestId` 在同一模板内唯一并支持幂等回放。
- 版本快照 PATCH 只改快照自身，不触碰模板 / latest、不产生新版本、不写 `CopyEvent`；不提供恢复快照到模板的接口。
- `blocks` 与 `rawTemplate` 需保持 `parse(render(x)) === x` 可逆；`required` 字段为兼容旧数据保留，但 UI 不再展示，`missing` 恒为 `[]`，不要删除该字段或改变其存储兼容性。
- 限额（`lib/limits.ts`）：正文 32 KB、50 个空位、200 个 blocks、编译文本 65,536 字符、版本软上限 200 / 硬上限 500；复制限流 20 次/分钟/用户，登录限流按 IP + email 10 次/10 分钟。不要随意放宽或绕过。
- 重排接口（`/categories/reorder`、`/prompts/reorder`）要求 `orderedIds` 去重且恰好覆盖该父级 / 分类全部未删除项；重排只写 `sortOrder`，**不修改 `rev` 与 `updatedAt`**。
- 新增错误码、字段或端点时同步更新 `lib/schemas`、服务层、测试与 `docs/API.md`。

### 数据库

- `autoIndex: false`：任何新索引都必须写入 `lib/db/indexes.ts`，并保证 `npm run db:indexes` 可重复执行。
- 数据迁移只在 `migrations/index.ts` 追加，不修改已发布迁移；写操作保持幂等与可回滚意识。
- 不要针对用户提供的真实数据库连接执行破坏性操作（drop、清库、`restore --yes` 等）。

### 前端、样式与无障碍

- 只使用 `styles/tokens.css` 中的 token 或既有样式类；不新增色板、渐变、大圆角或阴影体系；深浅色都要可读（已有对比度单测）。
- 工作台首屏 JS 预算 **180 kB gzip**：编辑会话、对话框、版本预览、拖拽客户端等重代码保持 `next/dynamic` / 异步 chunk；首屏填写态使用轻量 `StaticFillDocument`；新增静态 import 前先确认 bundle 影响。
- URL query（`c` / `p` / `q` / `sort` / `scope` / `v`）是工作台选中态真源；不要把导航状态只放进 Zustand。
- 本地存储键带前缀，不要重命名已有键（会丢用户草稿 / 设置）：`pp:theme`、`pp:bodySize`、`pp:draft:{promptId}:{userId}`、`pp:outbox:{userId}`、`pp:last-category:{workspaceId}`。
- 交互必须键盘可达、有可访问名称与可见焦点；动态状态用 `role="status"` / `aria-live` 或 `role="alert"`；不要引入嵌套交互元素（按钮套按钮）。
- 用户可见文案使用简体中文，保持现有语气；不要随手改产品文案与设计规格。

### 测试与验证

- 改动必须补或更新测试：纯逻辑放 `tests/unit/*.test.ts`，组件交互放 `tests/unit/*.test.tsx`，涉及 DB / API 行为放 `tests/integration/`。
- 集成测试依赖 `mongodb-memory-server` 或 `MONGODB_URI_TEST`；不要把测试写成依赖真实网络或固定生产数据。
- `vitest.config.ts` 的 `cacheDir` / `fsModuleCachePath` 指向 `/tmp/promptpp-vitest-cache-m3` 以避开挂载盘 EPERM，不要随意改回 `node_modules`。

## Git 工作规范

- 采用主干开发：`main` 受保护（Ruleset `protect-main`：禁止删除 / 强推、要求线性历史、只允许 Squash merge、要求分支为最新）；所有改动通过短生命周期分支与 Pull Request 进入。不要直接向 `main` 推送，不要执行 `git reset --hard`、`git clean -fd`、`git push --force`、删除分支等破坏性操作（对 **feature 分支** 必要时只可使用 `--force-with-lease`）。
- 分支命名：`feat/<slug>`、`fix/<slug>`、`refactor/<slug>`、`perf/<slug>`、`test/<slug>`、`docs/<slug>`、`chore/<slug>`、`ci/<slug>`，小写 kebab-case；一个分支 / PR 只做一件事。
- 提交信息遵循 Conventional Commits：`<type>(<scope>): <摘要>`，例如 `feat(versions): allow editing saved version snapshots`、`fix(api): keep reorder idempotent`；正文写清原因、取舍与验证方式；引用 Issue 用 `Closes #123`。
- PR 标题与最终 Squash 提交保持一致（Squash 后它就是 `main` 的历史提交），必须符合 Conventional Commits；合并方式统一 **Squash merge** 并删除分支。
- 必需检查（分支保护强制，全绿才能合并）：
  - `Typecheck, lint, format, test, build`
  - `M1 end-to-end verification`
  - `Analyze (javascript-typescript)`（CodeQL）
- 任何情况下都不要提交 `.env`、`.env.*`（示例文件除外）、TLS 证书 / 私钥、`backups/`、真实密钥或生产数据。
- 涉及 Git 提交时，提交信息末尾附：

  ```text
  Co-Authored-By: Claude Code <noreply@anthropic.com>
  ```

- 发布与部署（打语义化 tag、创建 GitHub Release、生产升级）仍需用户明确要求后由维护者执行；不要在功能 PR 中擅自改版本号、创建 release 或部署生产。

### 功能交付流程（默认：开 PR → 检查 → 合并）

**用户已授权**：每次完成功能开发、缺陷修复、文档或配置变更后，**默认直接按以下流程完成交付，无需再逐次询问是否提交 / 开 PR / 合并**；直到 PR 以 Squash merge 合入 `main` 并确认 `main` 的 CI 与 CodeQL 通过。纯信息查询、方案讨论或用户明确说「先不要提交」的任务除外。

执行前先 `git status` 检查：只把本次相关文件纳入提交；工作区若有用户未提交的无关改动，不要覆盖或用 `git add -A` 混入。若本地 `main` 有未推送提交，先移到分支并 `rebase` 到最新 `origin/main`，保持本地 `main` 与 `origin/main` 同步。

```bash
# 0. 同步远程主干
git fetch origin --prune
git switch main
git pull --ff-only
git status -sb

# 1. 从最新 main 创建短生命周期分支
git switch -c feat/<slug>

# 2. 开发、补测试、格式化并提交
npm run format
git add <仅本次相关文件>
git commit -m "<type>(<scope>): <摘要>"

# 3. 本地质量门禁（与 CI 对齐）
npm run typecheck
npm run lint
npm run format:check
npm test
npm run build   # 涉及路由、依赖或首屏 chunk 时必跑

# 4. 推送并创建 PR（补齐 PR 模板）
git push -u origin feat/<slug>
gh pr create --fill

# 5. 等待并检查必需检查；失败则修复、提交、push 后重新检查
gh pr checks --watch

# 6. 三项必需检查全部通过后合并（Squash + 删除远端分支）
gh pr merge <number> --squash --delete-branch

# 7. 合并后同步 main、清理分支并确认 main 上 CI / CodeQL 通过
git switch main
git pull --ff-only
git branch -D feat/<slug>
gh run list --branch main --limit 5
```

规则与异常处理：

- **只有必需检查全绿才可合并**；禁止使用 `--admin`、绕过分支保护、关闭检查或把失败标成通过。
- PR 落后于 `main` 时先更新分支：`gh pr update-branch`，或在本地 `git fetch origin && git rebase origin/main && git push --force-with-lease`；出现冲突先解决并在本地重新验证。
- PR 标题即 Squash 提交信息，创建前按 Conventional Commits 拟定；合并后在回复中报告 PR 编号、合并 commit、各检查结果。
- 遇到以下情况**暂停并向用户报告**，不要强行推进：必需检查持续失败且原因无法在本次任务范围内修复；改动需要破坏性 API / 数据迁移、依赖 major 升级或触及安全敏感配置；PR 存在未解决的冲突或需要用户做产品取舍。
- 合并后若用户要求发布，再按 [CONTRIBUTING.md](CONTRIBUTING.md) 的发布流程打 tag / 创建 Release，并按 [docs/RUNBOOK.md](docs/RUNBOOK.md) 备份后再部署。

## Agent 行为指南

### 动手之前

1. 先读本文件、`CONTRIBUTING.md` 与相关目录代码；涉及 API 时读 `docs/API.md`，涉及部署时读 `docs/RUNBOOK.md`。
2. 检查 `git status`：若工作区有用户未提交的改动，不要覆盖、回退或格式化无关文件。
3. 多文件改动、数据模型 / API 契约变更、依赖增删、不可逆操作前，先说明计划；有产品取舍或歧义时询问用户。
4. 不要修改 `PLAN.md`（历史设计文档）与已发布迁移；不要编辑 `.next/`、`node_modules/`、`tsconfig.tsbuildinfo` 等生成物。

### 编写代码时

- 遵循现有分层与命名，优先复用 `lib/` 中的纯函数、服务、schema 和错误工具；不要为小改动引入新依赖或新抽象。
- 保持 TypeScript strict 通过；新增 `any`、禁用 lint 规则或 `as unknown as` 前先找类型正确的写法，确有必要时加注释说明。
- 不破坏 API 兼容性与已有数据：保留 `required` 兼容字段、已有错误码、本地存储键、路由与响应字段；新增字段优先可选。
- 客户端 / 服务端边界要清晰：密钥、Mongo 访问只能在服务端或脚本中使用；`server-only` 工具不要引入客户端组件。
- 测试与实现一起改；不要修改既有测试来「通过」错误实现（除非需求明确改变行为，如移除必填校验）。
- 用户可见文本用简体中文；代码注释解释「为什么」，不复述代码。

### 验证与交付

- 完成改动后至少运行：`npm run typecheck`、`npm run lint`、`npm run format:check`、`npm test`；涉及路由、依赖或首屏 chunk 时再运行 `npm run build`。
- 无法在本地验证的部分（真实浏览器拖拽 / 像素、Docker / nginx / TLS、备份恢复演练）必须如实报告，不得声称已验证或编造通过结果。
- 最终回复说明：改了哪些文件、关键决策、实际执行的检查与结果、未验证项与后续建议。
- 默认按上方「功能交付流程」提交、开 PR、等待门禁全绿后 Squash 合并；只 `git add` 本次相关文件，确认未混入 `.env` 等敏感文件。

### 遇到问题时

- 测试或构建失败时先读完整错误输出定位原因，不要盲目重试或删除测试。
- 不确定产品行为时保留现状并询问用户，不要自行发明规格或大改 UI。
- 发现与本次任务无关的缺陷可记录并告知用户，不要顺手大改无关代码。
