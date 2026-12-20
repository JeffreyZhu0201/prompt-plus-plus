# Prompt++

把提示词从「一次性聊天记录」变成「可复用、可填空、可版本化资产」的多用户工作台。

当前完成 **M1：认证 + 数据模型 + 基础 API**。M0 的四栏视觉骨架、设计 token 与健康检查保持不变；M2 起接入真实工作台交互，M3 做编辑器与版本。里程碑与数据结构见 [PLAN.md](./PLAN.md)。

## 已完成范围

- **M0**：Next.js 15 App Router、四栏工作台骨架、浅/深色设计 token、`/api/health`、Docker Compose 开发栈。
- **M1**：
  - 7 个 Mongoose 模型（User / Workspace / Membership / Category / PromptTemplate / PromptVersion / CopyEvent），软删除、索引与幂等 `db:indexes`；
  - Auth.js v5 Credentials + JWT（30 天会话、24 小时滑动续期、httpOnly cookie）；
  - 注册时自动创建用户 → 工作区 → owner 成员 → 3 个默认分类，失败按逆序补偿；
  - 登录限流（IP + 邮箱，10 次 / 10 分钟，`429` + `Retry-After`）；
  - `/api/v1` 下的 me / workspaces / categories / prompts / compile 接口；
  - 编译函数（`blocks` 与 `rawTemplate` 双向可逆）、zod 校验、统一错误包络；
  - 跨租户隔离：非成员读写一律 `404`，不泄露资源是否存在；
  - 单元测试 50 个、集成测试 34 个，以及 `npm run verify:m1` 端到端验收。

## 技术栈

- Next.js 15（App Router）+ React 19 + TypeScript strict
- Tailwind CSS v4（CSS 变量 token，见 `styles/tokens.css`）
- MongoDB 7 + Mongoose 8（显式索引，`autoIndex: false`）
- Auth.js v5（Credentials + JWT）、bcryptjs（cost 12）、zod
- ESLint（flat config）+ Prettier + Vitest
- Docker Compose 开发栈（`node:20-alpine` + `mongo:7.0`）

## 目录

```
app/
├─ layout.tsx                    根布局、首帧主题脚本
├─ globals.css                   Tailwind + tokens + 工作台/认证样式
├─ (marketing)/page.tsx          落地页
├─ (auth)/login|register/        登录、注册页
├─ (app)/layout.tsx              会话守卫（未登录 → /login?next=）
├─ (app)/w/[workspaceSlug]/      工作台（校验工作区成员）
└─ api/
   ├─ health/route.ts            健康检查
   ├─ auth/[...nextauth]/        Auth.js 路由
   └─ v1/                        M1 业务 API
auth.ts                          Auth.js 配置（JWT、cookie、回调）
middleware.ts                    注入 x-pathname，供登录后跳回
components/
├─ auth/                         登录/注册表单
└─ workbench/                    四栏骨架与退出按钮
lib/
├─ api/                          错误包络、handler、分页、DTO
├─ auth/                         session、guards、注册、密码、限流
├─ db/                           Mongoose 连接、7 个模型、索引
├─ prompt/                       blocks / compile 纯函数
├─ schemas/                      zod 输入 schema
└─ services/                     workspaces / categories / prompts / versions
scripts/
├─ db-indexes.ts                 npm run db:indexes
├─ db-seed.ts                    npm run db:seed
├─ migrate.ts                    npm run migrate / migrate:status
└─ verify-m1.mjs                 npm run verify:m1
migrations/                      迁移列表（含 baseline）
tests/
├─ unit/                         编译、限流、token、布局等纯测试
├─ integration/                  真实 Mongo 下的跨租户与 API 契约测试
└─ setup.ts                      测试环境变量
styles/tokens.css                浅色/深色设计 token
docker/Dockerfile.dev            开发镜像
compose.yml                      app + mongo (+ mongo-express profile=tools)
```

## 本地开发

前置：Node.js ≥ 20.9、npm；若用 Docker 方式还需 Docker Desktop / Docker Engine。

先准备环境变量：

```bash
cp .env.example .env
# 编辑 AUTH_SECRET；可用 openssl rand -base64 32 生成
```

> `.env` 已被 `.gitignore` 忽略。`.env.example` 只放开发占位值，不要提交真实密钥。

### 方式一：npm（本机运行 Next.js）

```bash
# 如果本机没有 MongoDB 7，只用容器启动 Mongo：
docker compose up -d mongo

npm install
npm run db:indexes    # 建立全部索引（幂等，可重复执行）
npm run db:seed       # 可选：写入演示工作区、3 个分类、6 个模板（幂等）
npm run migrate       # 执行未执行的迁移（含 baseline）
npm run dev
```

打开：

- 落地页：<http://localhost:3000>
- 注册：<http://localhost:3000/register>
- 登录：<http://localhost:3000/login>
- 工作台：注册后跳到 `/w/<workspaceSlug>`

### 方式二：docker compose（app + mongo 一起）

```bash
docker compose up -d --build       # 首次或改依赖后
docker compose logs -f app         # 查看日志
```

容器内首次启动后，在 app 容器里执行一次数据初始化：

```bash
docker compose exec app npm run db:indexes
docker compose exec app npm run db:seed   # 可选
docker compose exec app npm run migrate
```

- 查看数据库（可选）：`docker compose --profile tools up -d`，然后访问 <http://127.0.0.1:8081>（admin / compose 中配置的密码）。
- 停止：`docker compose down`；清空本地 Mongo 数据：`docker compose down -v`。

app 源码通过 bind mount 挂载，`node_modules` 与 `.next` 使用匿名卷；`WATCHPACK_POLLING=true` 适配 macOS / Windows 的文件监听。

## 认证与租户

### 会话

- Auth.js v5 Credentials Provider，JWT 会话：`maxAge` 30 天、`updateAge` 24 小时。
- Cookie 名 `authjs.session-token`（HTTPS 环境自动使用 `__Secure-` 前缀），`httpOnly`、`sameSite=lax`、生产/HTTPS 下 `secure`。
- 密码使用 bcryptjs cost 12；邮箱统一 `trim + lowercase` 后入库。
- `app/(app)/layout.tsx` 在服务端校验会话，未登录重定向到 `/login?next=<原路径>`；工作台页再校验工作区成员，非成员一律 404。

### 注册流程（PLAN §9.3）

1. 校验输入并创建 `User`；
2. 创建 `Workspace`，名称「{昵称}的空间」，slug 为 `ws-` + 8 位 nanoid（碰撞时重试）；
3. 创建 `Membership`（role `owner`）；
4. 创建 3 个根分类：我的模板 / 写作 / 工作（sortOrder 100 / 200 / 300）；
5. 写入 `workspace.settings.defaultCategoryId`；
6. 任一步失败按创建顺序逆序补偿删除，返回统一错误；邮箱唯一索引冲突返回 `409 EMAIL_TAKEN`。

### 登录限流

- 维度：`IP + email`；容量 10 次 / 10 分钟，内存 token bucket，单实例有效（多实例部署时需替换为 Redis，见 PLAN）。
- 超限返回 `429` 与 `Retry-After`（秒）。
- 测试时可用 `RATE_LIMIT_DISABLED=1` 关闭；`npm test` 默认保持开启，以便验证第 11 次拒绝。

## API

所有业务接口位于 `/api/v1`，使用 camelCase 字段与统一错误包络：

```json
{ "error": { "code": "REV_CONFLICT", "message": "模板已被其他编辑更新", "fields": {} } }
```

常见错误码：`UNAUTHENTICATED`(401)、`FORBIDDEN`(403)、`NOT_FOUND`(404)、`VALIDATION_FAILED`(400)、`LIMIT_EXCEEDED`(413)、`REV_REQUIRED`(400)、`REV_CONFLICT`(409)、`CATEGORY_NAME_TAKEN`(409)、`CATEGORY_NOT_EMPTY`(409)、`EMAIL_TAKEN`(409)、`INVALID_CREDENTIALS`(401)。

| 方法   | 路径                          | 权限                  | 说明                                                        |
| ------ | ----------------------------- | --------------------- | ----------------------------------------------------------- |
| POST   | `/api/v1/auth/register`       | 公开                  | 注册并创建租户；`201`，设置会话 cookie                      |
| POST   | `/api/v1/auth/login`          | 公开                  | 登录；返回 `{ user, workspaces, redirectTo }` 并设置 cookie |
| POST   | `/api/v1/auth/logout`         | 登录                  | `204`，清除会话 cookie                                      |
| GET    | `/api/v1/me`                  | 登录                  | 当前用户、工作区列表、偏好                                  |
| PATCH  | `/api/v1/me`                  | 登录                  | 修改昵称等资料                                              |
| POST   | `/api/v1/me/password`         | 登录                  | 校验当前密码后改密；`204`                                   |
| GET    | `/api/v1/workspaces`          | 登录                  | 当前用户的工作区列表                                        |
| POST   | `/api/v1/workspaces`          | 登录                  | 新建工作区并成为 owner                                      |
| GET    | `/api/v1/workspaces/:id`      | 成员                  | 工作区详情与成员数                                          |
| PATCH  | `/api/v1/workspaces/:id`      | owner                 | 改名、默认分类等设置                                        |
| GET    | `/api/v1/categories`          | 成员（`workspaceId`） | 分类树                                                      |
| POST   | `/api/v1/categories`          | owner / editor        | 新建分类；最多 3 层                                         |
| PATCH  | `/api/v1/categories/:id`      | owner / editor        | 改名或移动；重名/成环返回 409/400                           |
| DELETE | `/api/v1/categories/:id`      | owner / editor        | `strategy=reparent\|archive`；非空且无策略 → 409            |
| GET    | `/api/v1/prompts`             | 成员（`workspaceId`） | 列表、搜索、分类过滤、游标分页                              |
| POST   | `/api/v1/prompts`             | owner / editor        | 新建模板（`blocks` 或 `rawTemplate`）                       |
| GET    | `/api/v1/prompts/:id`         | 成员                  | 模板详情                                                    |
| PATCH  | `/api/v1/prompts/:id`         | owner / editor        | 必须带 `rev`；不匹配 → `409 REV_CONFLICT`                   |
| DELETE | `/api/v1/prompts/:id`         | owner / editor        | 软删除；`204`                                               |
| POST   | `/api/v1/prompts/:id/compile` | 成员                  | 返回 `compiledText`、`missing`、`charCount`、`warnings`     |

说明：

- 所有查询都带 `workspaceId`；关联 id 必须属于同一工作区，否则 404。
- 列表使用游标分页：响应 `{ items, nextCursor }`，非法游标返回 `400`。
- 模板保存同时维护有序 `blocks` 与 `rawTemplate` 镜像，重复占位符共享同一值，未知 key 产生 warning。
- 版本只读预览（`ModelVersion` 模型与索引已就绪），版本列表/预览接口属于 M3。

## 环境变量

| 变量                      | 必填 | 默认 / 说明                                                                                |
| ------------------------- | ---- | ------------------------------------------------------------------------------------------ |
| `NODE_ENV`                | ✅   | `development` / `production`                                                               |
| `MONGODB_URI`             | ✅   | npm 用 `mongodb://127.0.0.1:27017/promptpp`；compose 内为 `mongodb://mongo:27017/promptpp` |
| `MONGODB_DB`              | ❌   | 默认 `promptpp`（URI 未带库名时使用）                                                      |
| `MONGODB_URI_TEST`        | ❌   | 集成测试目标；不设则使用 `mongodb-memory-server`                                           |
| `AUTH_SECRET`             | ✅   | ≥32 字节随机；认证使用，轮换会使所有会话失效                                               |
| `AUTH_URL`                | ✅   | 外部可访问地址，如 `http://localhost:3000`                                                 |
| `AUTH_TRUST_HOST`         | prod | 反向代理后设为 `true`                                                                      |
| `RATE_LIMIT_DISABLED`     | ❌   | `1` 关闭登录限流（仅本地调试；测试保持 `0`）                                               |
| `SEED_EMAIL`              | ❌   | 默认本地演示账号（见 `scripts/db-seed.ts`），可用该变量覆盖                                |
| `SEED_PASSWORD`           | ❌   | 默认 `promptpp-seed-2026`，仅本地演示                                                      |
| `NEXT_TELEMETRY_DISABLED` | ❌   | 建议 `1`                                                                                   |

生产环境的 Mongo 账号、`APP_URL`、SMTP 等变量在 M4 部署时补齐（见 PLAN §8.6）。

## 健康检查

```bash
curl -s http://localhost:3000/api/health
# Mongo 正常：200 {"status":"ok","db":"ok"}
# Mongo 不可达：503 {"status":"degraded","db":"down"}
```

- 路由为 `force-dynamic`，连接只在请求内建立，`npm run build` 不需要数据库。
- 连接使用全局缓存与 1s 超时（PLAN §8.7）。
- Docker 一键验证：`npm run verify:docker`（等价于 `sh scripts/verify-docker.sh`）。

## 常用脚本

| 命令                     | 作用                                         |
| ------------------------ | -------------------------------------------- |
| `npm run dev`            | 启动开发服务器                               |
| `npm run build`          | 生产构建（`output: standalone`）             |
| `npm run start`          | 启动生产构建                                 |
| `npm run typecheck`      | `tsc --noEmit`                               |
| `npm run lint`           | ESLint（flat config）                        |
| `npm run format:check`   | Prettier 格式检查                            |
| `npm run test`           | Vitest 单测 + 集成测试                       |
| `npm run check`          | typecheck + lint + test                      |
| `npm run db:indexes`     | 创建/校验全部索引（幂等）                    |
| `npm run db:seed`        | 写入演示工作区、分类与 6 个模板（幂等）      |
| `npm run migrate`        | 执行迁移                                     |
| `npm run migrate:status` | 查看迁移状态                                 |
| `npm run verify:m1`      | M1 端到端验收（数据库脚本 ×2 + HTTP 主流程） |
| `npm run health`         | `curl -fsS http://localhost:3000/api/health` |
| `npm run verify:docker`  | compose 配置、启动并检查健康接口             |

## 测试

```bash
npm test                 # 全部单元 + 集成
npm run test -- tests/unit
npm run test -- tests/integration
```

- **单元测试**（不需要数据库）：编译 20+ fixtures（转义 `{{`、重复 key、未知 key、emoji、CRLF、空 blank、中文、超长、`parse(render(x)) === x`）、token bucket、设计 token、四栏布局。
- **集成测试**：优先启动 `mongodb-memory-server`；若环境不能下载/运行 Mongo，可用 `MONGODB_URI_TEST` 指向本地库。两者都不可用时，集成用例会**显式 skip 并在输出中给出原因**，不会伪造通过。
- 集成覆盖：7 个跨租户读写场景（分类读/写、模板读/写/删、版本读、编译均 404）、API 契约（成功与 400/401/403/404/409/413/429）、登录限流、注册唯一冲突、分类深度/重名/移动/删除策略、rev 冲突与游标分页。
- Vitest 配置把 `next/server` 与 `server-only` 映射到测试替身，`next-auth`/`@auth/core` 内联转换。

## M1 端到端验收

```bash
npm run verify:m1
```

脚本会：

1. 使用 `MONGODB_URI_TEST`/`MONGODB_URI`，或启动临时 `mongodb-memory-server`；
2. 依次执行 `db:indexes` ×2、`db:seed` ×2（校验 6 模板 / 3 根分类不重复）、`migrate` ×2；
3. 未提供 `VERIFY_BASE_URL` 时启动 `next dev -p 3100`；
4. 通过 HTTP 走：未登录重定向 → 注册 → 工作台 → `/me` → 建分类 → 建模板 → PATCH rev 成功/冲突 → 编译 → 错误/正确登录 → 退出；
5. 逐项打印 PASS/FAIL，失败时非 0 退出。

## 布局与视觉要点

- 视口 ≥1440：`240 / 320 / minmax(520px, 1fr) / 340`；1280–1439：`216 / 320 / 第 3 列自适应 / 320`。
- 四列各自滚动，页面本身不滚动；列间只有 1px 细线，无阴影、无卡片、无渐变。
- 首行内容顶边统一为 **116px** = 顶栏 48 + 列头 44 + 列内上边距 24（PLAN §7.5）。
- 浅色 paper `#F5F3EE` / ink `#2A2823`，深色 paper `#161512` / ink `#E9E4D8`；样式集中在 `styles/tokens.css`。
- 主题首帧由 `app/layout.tsx` 的内联脚本写入 `data-theme`，存储键 `pp:theme`（`light` / `dark` / `system`）。M1 未引入 `next-themes`。
- 登录/注册页复用现有 wabi-sabi token，只新增认证区排版样式，未引入新色板或大圆角卡片。

### 已知偏差（PLAN §7.9 的宽度算术冲突）

PLAN 在 1280–1439 指定 `216 + 320 + ≥520 + 320`，再加三根 1px 竖线合计 **1379px**，大于 1280px。两项验收（「第 3 列 ≥520」与「1280×800 无横向滚动」）在该视口无法同时成立。

实现取舍：

- ≥1440：严格使用 `minmax(520px, 1fr)`；
- 1280–1439：第 3 列改为 `minmax(0, 1fr)`，1280 时实际宽 **421px**，保证不出现横向滚动。

该偏差记录在此与 `styles/tokens.css` 注释中；若后续要恢复 ≥520，需要在 1280 档调整第 1/2/4 列宽度或改为 PLAN §7.9 的抽屉方案。

## 与 PLAN 的实现偏差

- 新增错误码 `EMAIL_TAKEN`、`CATEGORY_NAME_TAKEN`、`INVALID_CREDENTIALS`，用于把唯一冲突/凭据错误与通用校验错误区分开。
- 分类删除：`reparent` 将直属模板移到父级/默认分类并 `rev+1`，直属子分类整体上移；`archive` 软删除整棵子树。返回 `{ movedTemplates, deletedId }`。
- 模板 PATCH 同时支持块编辑与纯 `rawTemplate` 输入；纯 raw 输入会复用已有块 id 与 blank 元数据，保证 `parse(render(x)) === x`。
- 提示词列表额外支持 `sort=updatedAt|createdAt|title` 与 `order=asc|desc`（PLAN 只要求游标分页）。
- `lib/db/mongoose.ts` 移除 `server-only` 标记，使 `db:indexes` / `db:seed` / `migrate` 脚本可以复用同一连接层；数据库层仍只在服务端/脚本中使用。
- 版本列表/预览接口未实现（M3），但 `PromptVersion` 模型、唯一索引与按租户读取的服务函数已就绪。

## 下一步（M2）

- 中间列接入真实分类树与模板列表，复用 `lib/services`，不再使用占位数据；
- 前端会话与工作区切换接 `/api/v1/me`、`/api/v1/workspaces`；
- 新建/编辑模板先走 M1 契约；版本写入与编辑器留到 M3；
- 列表滚动加载直接消费 `nextCursor`。
