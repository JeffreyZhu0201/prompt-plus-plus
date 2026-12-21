# Prompt++

把提示词从「一次性聊天记录」变成「可复用、可填空、可版本化资产」的多用户工作台。

当前完成 **M2：四栏工作台 UI**（真实分类树 / 模板列表 / 填写态 / 只读版本列、分类与模板 CRUD、URL 状态、响应式与深浅色）。M1 的认证、数据模型与 API 契约保持兼容；M3 负责编辑模式、CodeMirror、自动保存与「存档并复制」/版本预览。里程碑与数据结构见 [PLAN.md](./PLAN.md)。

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
- **M2**（四栏工作台 UI）：
  - RSC 初始数据 + TanStack Query v5 水合；URL query（`c` / `p` / `q` / `sort` / `scope`）驱动分类、模板、搜索、排序与范围，刷新/分享/后退保持状态；
  - 第 1 列分类树：3 层缩进、展开折叠、模板计数、选中态、右键与 `⋯` 菜单、新建顶级/子分类、重命名、上移/下移、移动到…、删除（reparent / archive 策略对话框）、`CATEGORY_NAME_TAKEN` 等中文提示；
  - 第 2 列模板列表：标题/标签/描述/更新时间、workspace 全量搜索并按分类分组、排序（最近更新/最近复制/标题）、「含子 / 仅当前」、游标「加载更多」、空/错误/骨架态与空分类的「从其他分类移动」；
  - 第 3 列填写态：text / short / long / select 空位输入、同 key 共享值、草稿落 `localStorage`（`pp:draft:{promptId}:{userId}`）；模板新建、编辑信息（标题/描述/分类/标签）、删除（乐观更新、失败回滚）；
  - 第 4 列版本：首行常驻 `latest`、无快照空态「复制后会在这里留下第一条快照。」与只读快照列表（新增 `GET /api/v1/prompts/:id/versions`）；
  - 响应式：≥1280 四列；1024–1279 第 4 列为右侧抽屉（列头「版本 (n)」）；768–1023 64px 图标轨 + 分类/模板浮层；<768 只读提示「请在桌面端编辑」；
  - 外观菜单（浅色/深色/跟随系统，沿用 `pp:theme` 并写回 `/me` 偏好）、统一 Toast、⌘K 搜索聚焦、分类树与模板列表 ↑↓ 键盘导航、Esc 关闭抽屉/浮层；
  - 已登录访问 `/`、`/login`、`/register` 自动跳转工作区；非成员访问工作台 404。

## 技术栈

- Next.js 15（App Router）+ React 19 + TypeScript strict
- Tailwind CSS v4（CSS 变量 token，见 `styles/tokens.css`）
- MongoDB 7 + Mongoose 8（显式索引，`autoIndex: false`）
- Auth.js v5（Credentials + JWT）、bcryptjs（cost 12）、zod
- TanStack Query v5（服务端状态/水合/乐观更新）、Zustand v5（UI 与草稿态）
- Radix UI（Dialog / DropdownMenu / ContextMenu）、react-hook-form、lucide-react
- ESLint（flat config）+ Prettier + Vitest + Testing Library（jsdom）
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
└─ workbench/                    四栏工作台（分类树、模板列表、填写态、版本、对话框、响应式）
stores/workbench-store.ts        工作台 UI 状态（选中镜像、折叠、草稿、抽屉/浮层、模板对话框）
lib/
├─ api/                          错误包络、handler、分页、DTO
├─ auth/                         session、guards、注册、密码、限流
├─ db/                           Mongoose 连接、7 个模型、索引
├─ prompt/                       blocks / compile 纯函数
├─ query/                        TanStack Query keys / 函数 / 乐观更新辅助
├─ schemas/                      zod 输入 schema
├─ workbench/                    工作台 URL 状态、分类树纯函数、日期与 DTO 类型
└─ services/                     workspaces / categories / prompts / versions
scripts/
├─ db-indexes.ts                 npm run db:indexes
├─ db-seed.ts                    npm run db:seed
├─ migrate.ts                    npm run migrate / migrate:status
└─ verify-m1.mjs                 npm run verify:m1
migrations/                      迁移列表（含 baseline）
tests/
├─ unit/                         编译、限流、token、布局、URL 状态、组件/交互渲染测试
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

| 方法   | 路径                           | 权限                  | 说明                                                        |
| ------ | ------------------------------ | --------------------- | ----------------------------------------------------------- |
| POST   | `/api/v1/auth/register`        | 公开                  | 注册并创建租户；`201`，设置会话 cookie                      |
| POST   | `/api/v1/auth/login`           | 公开                  | 登录；返回 `{ user, workspaces, redirectTo }` 并设置 cookie |
| POST   | `/api/v1/auth/logout`          | 登录                  | `204`，清除会话 cookie                                      |
| GET    | `/api/v1/me`                   | 登录                  | 当前用户、工作区列表、偏好                                  |
| PATCH  | `/api/v1/me`                   | 登录                  | 修改昵称等资料                                              |
| POST   | `/api/v1/me/password`          | 登录                  | 校验当前密码后改密；`204`                                   |
| GET    | `/api/v1/workspaces`           | 登录                  | 当前用户的工作区列表                                        |
| POST   | `/api/v1/workspaces`           | 登录                  | 新建工作区并成为 owner                                      |
| GET    | `/api/v1/workspaces/:id`       | 成员                  | 工作区详情与成员数                                          |
| PATCH  | `/api/v1/workspaces/:id`       | owner                 | 改名、默认分类等设置                                        |
| GET    | `/api/v1/categories`           | 成员（`workspaceId`） | 分类树                                                      |
| POST   | `/api/v1/categories`           | owner / editor        | 新建分类；最多 3 层                                         |
| PATCH  | `/api/v1/categories/:id`       | owner / editor        | 改名或移动；重名/成环返回 409/400                           |
| DELETE | `/api/v1/categories/:id`       | owner / editor        | `strategy=reparent\|archive`；非空且无策略 → 409            |
| GET    | `/api/v1/prompts`              | 成员（`workspaceId`） | 列表、搜索、分类过滤、游标分页                              |
| POST   | `/api/v1/prompts`              | owner / editor        | 新建模板（`blocks` 或 `rawTemplate`）                       |
| GET    | `/api/v1/prompts/:id`          | 成员                  | 模板详情                                                    |
| PATCH  | `/api/v1/prompts/:id`          | owner / editor        | 必须带 `rev`；不匹配 → `409 REV_CONFLICT`                   |
| DELETE | `/api/v1/prompts/:id`          | owner / editor        | 软删除；`204`                                               |
| POST   | `/api/v1/prompts/:id/compile`  | 成员                  | 返回 `compiledText`、`missing`、`charCount`、`warnings`     |
| GET    | `/api/v1/prompts/:id/versions` | 成员                  | 版本摘要列表（游标分页，不含 `compiledText`；M2 第 4 列）   |

说明：

- 所有查询都带 `workspaceId`；关联 id 必须属于同一工作区，否则 404。
- 列表使用游标分页：响应 `{ items, nextCursor }`，非法游标返回 `400`。
- 模板保存同时维护有序 `blocks` 与 `rawTemplate` 镜像，重复占位符共享同一值，未知 key 产生 warning。
- 版本列表 `GET /api/v1/prompts/:id/versions` 为 M2 只读接口；版本写入（复制建档）、详情/预览（`v`）与删除属于 M3。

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
- 版本读取：M2 新增只读列表 `GET /api/v1/prompts/:id/versions`（游标分页，不返回 `compiledText`）；版本预览（`v`）、删除、写入快照与对照 `blocks` 仍属 M3。
- 分类删除：当无模板但仍有子分类时，无策略也返回 `409 CATEGORY_NOT_EMPTY`；`reparent` 会把子分类移到父级/默认分类（无落点时提升为顶级），不再遗留孤儿分类。
- 向下兼容：M1 的 84 个测试全部保留并通过，新增 M2 测试后共 **129** 个（单元/组件 93 + 集成 36）。

## M2 实现说明（四栏工作台）

### 数据流与状态

- `app/(app)/w/[workspaceSlug]/page.tsx` 在服务端校验会话 / slug / 成员身份（非成员 404），解析 URL query 后复用 `lib/services` 取：分类树、模板列表首页、选中模板详情、版本列表首页、`me`（用户 + 工作区列表），用与客户端相同的 query key `setQueryData`，经 `HydrationBoundary` 水合。
- TanStack Query 负责服务端数据（分类、模板列表无限分页、模板详情、版本、`me`），失效策略：模板/分类变更后失效对应列表与分类树（模板正文/计数），删除/编辑使用 `onMutate` 快照 + 回滚实现乐观更新（`lib/query/client.ts` 的 `patchCachedPrompt` / `removeCachedPrompt`）。
- Zustand v5 负责 UI 状态：选中分类/模板镜像（URL 是真源）、树折叠、空位草稿、响应式抽屉/浮层、搜索聚焦/关闭信号、模板对话框状态。草稿同步到 `localStorage`（`pp:draft:{promptId}:{userId}`），分类记忆使用 `pp:last-category:{workspaceId}`。
- URL 参数：`c`（分类）、`p`（模板）、`q`（搜索词）、`sort`（`updatedAt|copyCount|title`）、`scope=self`（仅当前分类，缺省含子分类）；`v` 在 M2 暂不支持，带 `v` 进入时提示并清除。切换分类/模板/搜索/排序/范围均先本地更新获得即时反馈，再 `router.replace(..., { scroll: false })`；RSC 返回只接受与当前地址栏一致的状态，避免旧导航响应覆盖自动选择。⌘K（或 Ctrl+K）聚焦列头搜索，Esc 关闭响应式浮层/抽屉。
- 深链与回退：无效 `c` 回退默认分类（`settings.defaultCategoryId` → 第一根分类）并提示「内容不存在或已删除」；无 `c` 时先读上次分类，仍无则用默认分类；`p` 无效或模板 404 时回退列表首个模板并提示。
- 搜索为 workspace 全量（标题/描述/标签，服务端 `$regex`），结果按分类分组显示；正常列表为当前分类（含子分类，可切换仅当前），默认按最近更新。

### 响应式实现（CSS 媒体查询 + Zustand）

| 档位      | 布局                                                                                  |
| --------- | ------------------------------------------------------------------------------------- |
| ≥1440     | 四列 `240 / 320 / minmax(520,1fr) / 340`，三根 1px 竖线                               |
| 1280–1439 | 四列 `216 / 320 / minmax(0,1fr) / 320`（沿用 M0 已确认偏差）                          |
| 1024–1279 | 三列 `216 / 296 / minmax(0,1fr)`，第 4 列固定右侧抽屉（宽 360），列头「版本 (n)」打开 |
| 768–1023  | `64px` 图标轨 + 内容列；分类树 / 模板列表为左侧浮层（宽 ≤320），版本同为右侧抽屉      |
| <768      | 仅显示「请在桌面端编辑」只读提示（隐藏工作台）                                        |

- 抽屉/浮层用 `data-version-drawer` / `data-mobile-panel` 驱动，带半透明遮罩、Esc/遮罩点击关闭；隐藏状态使用 `visibility: hidden` 移出 Tab 顺序。1440×900 与 1280×800 无横向滚动（`overflow: hidden` / `overflow-x: hidden` + 第 3 列 `minmax(0,1fr)`）。
- 深浅色：沿用 `pp:theme` 与首帧 `data-theme` 脚本；新增组件全部只使用既有 CSS token，无新增色板、无渐变、无 >4px 大圆角；弹窗/菜单/Toast 仅使用 `--shadow-float`。

### 与 PLAN / 选型的具体取舍

- **首屏 JS 预算**：生产构建工作台 First Load JS 为 **176 kB gzip**（≤180 kB）。为此：`TemplateDialogs`、分类三个对话框、`MoveTemplateDialog` 用 `next/dynamic` 懒加载；未引入 date-fns（用约 50 行本地日期格式化替代）；Toast 用 Zustand + 原生 DOM，Tooltip 用原生 `title`，外观菜单改用 Radix DropdownMenu；因此 `package.json` 不保留 `date-fns`、`@radix-ui/react-toast`、`@radix-ui/react-tooltip`、`@radix-ui/react-popover`（实际只引入用到的依赖）。
- **新增依赖**：`@tanstack/react-query`、`zustand`、`@radix-ui/react-dialog`、`@radix-ui/react-dropdown-menu`、`@radix-ui/react-context-menu`、`react-hook-form`、`lucide-react`；devDependencies 增加 `@testing-library/react`、`@testing-library/dom`、`jsdom`。
- **M2 边界**：第 3 列编辑模式开关禁用并标注「M3 提供」；底部「仅复制 / 存档并复制」保留完整视觉规格但禁用；CodeMirror、自动保存、409 冲突横幅、版本预览与写入（`POST /copies`）、outbox 均留到 M3；第 4 列快照只读、不可点击预览。
- **分类删除语义**：有模板或子分类时要求策略；`reparent` 将直属模板移到父级/默认分类、子分类上移；`archive` 软删除整棵子树。
- **Vitest 5 缓存**：本机项目目录为受限挂载盘，`vitest.config.ts` 将 `cacheDir` / `fsModuleCachePath` 指向 `/tmp/promptpp-vitest-cache-m2`，并设置 `oxc.jsx.runtime = 'automatic'` 以支持 TSX 组件测试。
- **验证方式**：`typecheck`、`lint`、`format:check`、`test`（129）、生产 `next build`（在 /tmp 副本执行，沙箱挂载目录无法清理 `.next`）；用生产构建 + 临时 MongoDB 走 HTTP 验证未登录 307 → /login、注册 → 工作台 SSR 200、四栏与模板/空位渲染、非成员 404、无效深链回退、`/versions` 空列表。未引入 Playwright / 真实浏览器，1440/1280/1024 档以 CSS 规则与静态算术测试校验，未做像素截图比对。

## 下一步（M3）

- 第 3 列编辑模式开关与状态机（FILL / EDIT / SAVING / CONFLICT / PREVIEW）；
- CodeMirror 6 源码编辑器、`{{key}}` token 装饰与空位元数据浮层、空位清单；
- 600ms 防抖自动保存（PATCH 带 `rev`）、409 冲突横幅、多标签页兜底；
- 「存档并复制」/「仅复制」：客户端编译、剪贴板与兜底弹层、`POST /copies`、outbox；
- 版本快照写入与去重、第 4 列行点击预览（`v`）与删除、快照文本复制。
