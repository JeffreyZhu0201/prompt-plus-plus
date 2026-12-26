# Prompt++

[![CI](https://github.com/JeffreyZhu0201/prompt-plus-plus/actions/workflows/ci.yml/badge.svg)](https://github.com/JeffreyZhu0201/prompt-plus-plus/actions/workflows/ci.yml)
[![CodeQL](https://github.com/JeffreyZhu0201/prompt-plus-plus/actions/workflows/codeql.yml/badge.svg)](https://github.com/JeffreyZhu0201/prompt-plus-plus/actions/workflows/codeql.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A520.9-339933?logo=node.js&logoColor=white)](package.json)

**Prompt++** 是一个可自托管的多用户 AI 提示词工作台：把提示词从「一次性聊天记录」变成**可复用、可填空、可版本化、可追溯**的团队资产。

基于 Next.js 15 App Router、MongoDB 7 与 Docker，内置认证与多租户隔离、四栏工作台、版本快照、复制存档、无障碍与生产部署脚本。

## 功能特性

### 工作台

- **四栏布局**：分类树、模板列表、填写 / 编辑区、版本列表；响应式支持 ≥1440 四列、1280–1439 紧凑四列、1024–1279 版本抽屉、768–1023 图标轨 + 浮层、<768 只读提示。
- **分类管理**：最多 3 层；拖拽排序与 `Alt+↑/↓` 键盘重排；重命名、移动、reparent / archive 删除策略；模板计数。
- **模板管理**：新建、编辑信息、复制、删除；标签 chip 输入；自定义分类下拉；workspace 全量搜索；排序（最近更新 / 最近复制 / 标题 / 手动排序）；手动排序支持拖拽；游标分页「加载更多」。
- **填写与编辑**：`blocks` 提示词模板（text / short / long / select 空位，同 key 共享值）；固定文字与空位共用公共 `Block` 类型，编辑态每块前后有「＋」插入文字块 / 空位，新块自动聚焦；固定文字与空位元数据的行内编辑；随内容自动扩宽 / 换行 / 增高的输入框，点击编辑保持相同尺寸不遮挡相邻文字；600ms 防抖保存、网络退避重试、`rev` 乐观锁与 409 冲突处理（载入最新 / 另存为副本 / 放弃本地）；草稿保存在 `localStorage`。
- **复制与存档**：
  - **仅复制**：本地编译后写入剪贴板，不发起网络请求；
  - **存档并复制**：生成不可变版本快照，按内容哈希去重计数，`clientRequestId` 幂等，离线时写入 outbox 并在恢复后自动补存档，剪贴板不可用时提供手动复制兜底；
  - 快捷键：`⌘/Ctrl+Enter`、`⌘/Ctrl+Shift+Enter`、`⌘/Ctrl+E`、`⌘/Ctrl+S`。
- **版本**：不可变快照列表、点击预览、悬停延迟加载纯文本浮层；owner / editor 可编辑快照（乐观锁）与软删除；版本号永不复用。
- **内置模板**：注册时在新用户的 workspace 内复制 6 条模板（周报生成、商品文案、邮件润色、会议纪要、面试题、小红书文案），保持租户隔离。
- **外观与无障碍**：浅色 / 深色 / 跟随系统，13 / 14 / 16px 正文字号，首帧无闪白；地标与跳转链接、键盘导航、焦点管理、`aria-live`、`prefers-reduced-motion`、深浅色对比度单元测试。

### 平台与工程

- **认证**：Auth.js v5 Credentials + JWT（30 天会话、24 小时滑动续期、httpOnly cookie）、bcryptjs cost 12、登录限流（IP + email）。
- **多租户**：User / Workspace / Membership / Category / PromptTemplate / PromptVersion / CopyEvent；所有查询按 `workspaceId` 隔离，非成员一律 404；角色 owner / editor / viewer。
- **API**：统一错误包络、zod 校验、游标分页、`rev` 乐观锁、显式索引（`autoIndex: false`）与幂等迁移脚本；完整契约见 [docs/API.md](docs/API.md)。
- **部署与运维**：多阶段 Dockerfile（Next standalone、非 root）、`compose.prod.yml`（app / mongo / nginx）、TLS 与安全头、健康检查（Mongo 正常 200 / 不可用 503）、备份恢复与演练脚本，详见 [docs/RUNBOOK.md](docs/RUNBOOK.md)。
- **工程质量**：TypeScript strict、ESLint、Prettier、Vitest（单元 + 集成）、GitHub Actions CI、CodeQL、Dependabot。

## 技术栈

- **应用**：Next.js 15（App Router）+ React 19 + TypeScript strict
- **样式**：Tailwind CSS v4（CSS 变量 token，见 [styles/tokens.css](styles/tokens.css)）
- **数据**：MongoDB 7 + Mongoose 8
- **认证与校验**：Auth.js v5、bcryptjs、zod
- **客户端状态**：TanStack Query v5、Zustand v5、URL query 状态
- **UI 基础件**：Radix UI（Dialog / DropdownMenu / ContextMenu）、react-hook-form、lucide-react
- **测试与质量**：Vitest、Testing Library、jsdom、mongodb-memory-server
- **部署**：Docker Compose、nginx、Next.js standalone

## 架构

```text
Browser
  │  HTTPS (80 → 443 301)
  ▼
nginx (TLS, 安全头, gzip)
  ▼
Next.js 15 App Router (standalone, 非 root)
  ├─ app/(app)|(auth)|(marketing)   Server Components + HydrationBoundary
  ├─ app/api/v1/**                  Route Handlers（统一 handler / 错误包络）
  │    └─ lib/services/**          业务规则、租户隔离、乐观锁、限流
  │         └─ lib/db/**           Mongoose 模型与显式索引
  └─ components/** + stores/**     客户端交互（React Query / Zustand / localStorage）
  ▼
MongoDB 7（仅 compose 内网可达；命名卷持久化）
```

- **服务端数据**：RSC 按 URL query 预取数据，通过相同的 query key 水合到 TanStack Query；客户端变更后按依赖失效缓存，删除 / 编辑采用乐观更新与回滚。
- **URL 即状态**：`c`（分类）、`p`（模板）、`q`（搜索）、`sort`、`scope`、`v`（版本预览）驱动工作台；刷新、分享、后退保持状态。
- **本地状态**：Zustand 管理 UI 交互；草稿、outbox、外观偏好等使用带命名空间前缀的 `localStorage` 键。
- **模板编译**：`blocks` 与 `rawTemplate` 双向可逆，客户端与服务端共用同一套编译逻辑；服务端写路径始终重新编译，不信任客户端哈希。
- **首屏预算**：工作台首屏 JS 保持在 **180 kB gzip** 以内；编辑会话、对话框、版本预览与拖拽逻辑按需动态加载。

## 快速开始

### 前置条件

- Node.js ≥ 20.9 与 npm
- MongoDB 7（本机安装，或使用 Docker Compose 提供的容器）
- Docker Engine / Docker Desktop（使用 Compose 或部署生产栈时需要）

### 本机开发（npm）

```bash
cp .env.example .env
# 编辑 .env，至少替换 AUTH_SECRET：openssl rand -base64 32

npm ci
docker compose up -d mongo   # 若本机已有 MongoDB 7，可跳过

npm run db:indexes           # 建立全部索引（幂等）
npm run migrate              # 执行未执行的迁移（含 baseline）
npm run db:seed              # 可选：写入演示工作区、分类与内置模板（幂等）
npm run dev
```

打开 <http://localhost:3000> 注册新账号，或使用 `db:seed` 创建的演示账号（默认值见 `scripts/db-seed.ts`，可用 `SEED_EMAIL` / `SEED_PASSWORD` 覆盖）。

### Docker Compose（开发栈：app + mongo）

```bash
cp .env.example .env         # 填写 AUTH_SECRET
docker compose up -d --build
docker compose logs -f app

# 容器内首次初始化
docker compose exec app npm run db:indexes
docker compose exec app npm run migrate
docker compose exec app npm run db:seed   # 可选
```

- 数据库管理（可选）：`docker compose --profile tools up -d`，访问 <http://127.0.0.1:8081>（账号见 `compose.yml`）。
- 停止：`docker compose down`；同时清空本地 Mongo 数据：`docker compose down -v`。

### 主要路由

| 路径                          | 说明                                    |
| ----------------------------- | --------------------------------------- |
| `/`                           | 落地页                                  |
| `/login`、`/register`         | 登录、注册                              |
| `/w/<workspaceSlug>`          | 四栏工作台（非成员 404）                |
| `/settings/profile`           | 个人资料、修改密码、退出                |
| `/settings/appearance`        | 主题与正文字号                          |
| `/w/<workspaceSlug>/settings` | 工作区设置（owner 可改名）              |
| `/api/health`                 | 健康检查（Mongo 正常 200 / 不可用 503） |

## 环境变量

### 开发环境（`.env`）

从 `.env.example` 复制；`.env*` 已被 `.gitignore` 忽略，不要提交真实密钥。

| 变量                      | 必填 | 默认 / 说明                                                                                |
| ------------------------- | ---- | ------------------------------------------------------------------------------------------ |
| `NODE_ENV`                | ✅   | `development` / `production`                                                               |
| `MONGODB_URI`             | ✅   | npm 用 `mongodb://127.0.0.1:27017/promptpp`；compose 内为 `mongodb://mongo:27017/promptpp` |
| `MONGODB_DB`              | ❌   | 默认 `promptpp`（URI 未带库名时使用）                                                      |
| `MONGODB_URI_TEST`        | ❌   | 集成测试目标；不设则使用 `mongodb-memory-server`                                           |
| `AUTH_SECRET`             | ✅   | ≥32 字节随机；轮换会使所有会话失效                                                         |
| `AUTH_URL`                | ✅   | 外部可访问地址，如 `http://localhost:3000`                                                 |
| `AUTH_TRUST_HOST`         | prod | 反向代理后设为 `true`                                                                      |
| `RATE_LIMIT_DISABLED`     | ❌   | `1` 关闭登录 / 复制限流（仅本地调试；测试保持 `0`）                                        |
| `SEED_EMAIL`              | ❌   | `db:seed` 演示账号邮箱；默认值见 `scripts/db-seed.ts`                                      |
| `SEED_PASSWORD`           | ❌   | `db:seed` 演示账号密码；默认值仅用于本地演示                                               |
| `NEXT_TELEMETRY_DISABLED` | ❌   | 建议 `1`                                                                                   |

### 生产环境（`.env.prod`）

从 `.env.prod.example` 复制，只放在部署主机；详见 [docs/RUNBOOK.md](docs/RUNBOOK.md)。

| 变量                  | 必填 | 说明                                                      |
| --------------------- | ---- | --------------------------------------------------------- |
| `APP_URL`             | ✅   | 外部可访问的 `https://` 地址（compose 注入为 `AUTH_URL`） |
| `AUTH_SECRET`         | ✅   | ≥32 字节随机；轮换会使全部会话失效                        |
| `MONGO_ROOT_PASSWORD` | ✅   | Mongo root 密码（初始化、健康检查、备份脚本使用）         |
| `MONGO_APP_PASSWORD`  | ✅   | 应用账号 `app` 密码（仅 `readWrite` 于 `promptpp`）       |

## 常用脚本

| 命令                     | 作用                                                           |
| ------------------------ | -------------------------------------------------------------- |
| `npm run dev`            | 启动开发服务器                                                 |
| `npm run build`          | 生产构建（`output: standalone`）                               |
| `npm run start`          | 启动生产构建                                                   |
| `npm run typecheck`      | `tsc --noEmit`                                                 |
| `npm run lint`           | ESLint（flat config）                                          |
| `npm run format:check`   | Prettier 格式检查                                              |
| `npm run test`           | Vitest 单元测试 + 集成测试                                     |
| `npm run check`          | typecheck + lint + test                                        |
| `npm run db:indexes`     | 创建 / 校验全部索引（幂等）                                    |
| `npm run db:seed`        | 写入演示工作区、分类与 6 条内置模板（幂等）                    |
| `npm run migrate`        | 执行未执行的迁移                                               |
| `npm run migrate:status` | 查看迁移状态                                                   |
| `npm run verify:m1`      | 端到端验收（初始化脚本 ×2 + HTTP 主流程）                      |
| `npm run health`         | 检查 `/api/health`                                             |
| `npm run verify:docker`  | 校验 compose 配置、启动并检查健康接口                          |
| `npm run verify:prod`    | 生产栈一键验收（配置 → 启动 → HTTPS 200 → HTTP 301 → 503/200） |
| `npm run backup`         | 备份 Mongo 到 `backups/`（gzip archive + sha256）              |
| `npm run restore`        | 从备份恢复（需 `--yes`）                                       |
| `npm run backup:drill`   | 备份 → 清库 → 恢复 → 核对演练（需 `--yes`）                    |

## 测试

```bash
npm test                          # 全部单元 + 集成
npm run test -- tests/unit        # 仅单元 / 组件测试
npm run test -- tests/integration # 仅集成测试
```

- **单元测试**（无需数据库）：模板编译与转义、限流令牌桶、设计 token 与对比度、URL 状态、组件交互 / 可访问性、编辑器状态机、复制与 outbox 编排、拖拽与排序纯函数、内置模板等。
- **集成测试**：覆盖跨租户隔离、API 契约与错误码、登录 / 复制限流、注册流程、分类与模板 CRUD、reorder、版本快照读写与并发、复制去重与幂等。优先启动 `mongodb-memory-server`；也可通过 `MONGODB_URI_TEST` 指向本地 MongoDB。两者都不可用时，集成用例会显式 skip 并输出原因，不会伪造通过。
- **CI**：GitHub Actions 在 push 与 pull request 上执行 typecheck、lint、format check、test、build、docker compose 配置校验与端到端验收；CodeQL 与 Dependabot 负责安全扫描与依赖更新。

## 部署与运维

生产拓扑为 `nginx → app → mongo`，只有 nginx 暴露 80 / 443。完整步骤（TLS 证书、首次上线、日常运维、备份恢复、故障排查、安全清单）见 [docs/RUNBOOK.md](docs/RUNBOOK.md)。

```bash
cp .env.prod.example .env.prod   # 填写 APP_URL、AUTH_SECRET 与 Mongo 密码
docker compose -f compose.prod.yml --env-file .env.prod up -d --build
docker compose -f compose.prod.yml --env-file .env.prod --profile tools run --rm tools npm run db:indexes
docker compose -f compose.prod.yml --env-file .env.prod --profile tools run --rm tools npm run migrate
npm run verify:prod              # 验收脚本
```

升级前请先备份：`npm run backup`（或按 RUNBOOK 使用 `backup.sh`），并确认迁移脚本已审阅、可回滚。

## 目录结构

```text
app/
├─ (marketing)/ | (auth)/ | (app)/      页面与布局（落地页、认证、工作台、设置）
├─ api/health/                         健康检查
├─ api/auth/[...nextauth]/             Auth.js 路由
└─ api/v1/                             业务 REST API
auth.ts                                Auth.js 配置
middleware.ts                          注入 x-pathname 供登录后跳回
components/
├─ workbench/                          四栏工作台、编辑器、版本、对话框
├─ settings/ | auth/ | ui/             设置页、认证表单、通用 UI 基础件
stores/workbench-store.ts              工作台 UI 状态（Zustand）
lib/
├─ api/                                错误包络、handler、分页、DTO
├─ auth/                               会话、权限、注册、密码、限流
├─ db/                                 Mongoose 连接、模型、索引
├─ prompt/                             blocks / compile 纯函数
├─ query/                              TanStack Query keys / 函数 / 乐观更新
├─ schemas/                            zod 输入 schema
├─ seed/                               内置模板与安装逻辑
├─ services/                           业务服务层（分类、模板、版本、复制……）
├─ workbench/                          工作台纯函数、状态机、URL 状态、outbox
└─ appearance.ts                       主题 / 字号偏好
scripts/                               db:indexes、db:seed、迁移、验收、备份恢复
migrations/                            迁移列表（仅追加）
styles/tokens.css                      浅色 / 深色设计 token
docker/                                Dockerfile、nginx.conf、mongo-init.sh、证书说明
tests/unit/ | tests/integration/       Vitest 测试
docs/                                  API.md、RUNBOOK.md
.github/                               CI、CodeQL、Dependabot、Issue / PR 模板
```

## 文档

- [CONTRIBUTING.md](CONTRIBUTING.md) — 开发流程、提交规范、分支与 PR 规则、质量门禁
- [CLAUDE.md](CLAUDE.md) — 面向 AI 协作者的项目上下文、架构约束与 Git 工作规范
- [docs/API.md](docs/API.md) — API 契约、错误码与关键语义
- [docs/RUNBOOK.md](docs/RUNBOOK.md) — 生产部署、证书、备份恢复与故障排查
- [PLAN.md](PLAN.md) — 产品与技术设计规划（历史设计文档）
- [SECURITY.md](.github/SECURITY.md) — 安全策略与漏洞报告方式

## 贡献

欢迎提交 Issue 与 Pull Request。开始之前请阅读 [CONTRIBUTING.md](CONTRIBUTING.md) 与 [行为准则](.github/CODE_OF_CONDUCT.md)。所有进入 `main` 的变更都需要通过 PR 与 CI 检查。

## 安全

请勿在公开 Issue 中披露安全漏洞；报告方式见 [SECURITY.md](.github/SECURITY.md)。不要在仓库中提交 `.env`、`.env.prod`、TLS 证书、私钥或数据库备份。

## 许可证

本项目基于 [MIT License](LICENSE) 开源。
