# Prompt++

把提示词从「一次性聊天记录」变成「可复用、可填空、可版本化资产」的多用户工作台。

当前完成 **M4：打磨与部署**（深浅色/字号偏好与设置页、无障碍审计与对比度单测、注册时复制 6 条内置模板、生产 Dockerfile / compose / nginx / 备份恢复脚本与 [RUNBOOK](./docs/RUNBOOK.md)）。M1–M3 的认证、API 契约、四栏工作台、编辑与存档复制保持兼容；里程碑与数据结构见 [PLAN.md](./PLAN.md)。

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
- **M3**（编辑、存档与复制）：
  - 服务端：`POST /api/v1/prompts/:id/copies`（按 `rev` 乐观锁、服务端重编译、`sha256` 内容哈希去重、不可变 `PromptVersion`、`CopyEvent` 仅此路径写入、版本号单调整数、软 200/硬 500 版本上限、`clientRequestId` 幂等回放、20 次/分钟/用户限流）；`GET/DELETE /api/v1/prompts/:id/versions/:versionId`（只读快照含 blocks/values/compiledText、软删除、无 restore）；`POST /api/v1/prompts/:id/duplicate`（409「另存为副本」保留本地正文）；列表附 `useCount`；
  - 编辑模式开关与状态机（FILL / EDIT / SAVING / CONFLICT / PREVIEW，按 promptId 记忆偏好）；无权限或 archived 禁用并提示；
  - CodeMirror 6 源码编辑器（动态 chunk，纯文本 + `{{key}}` token 高亮、点击元数据浮层编辑 label/hint/必填/输入类型/选项、IME 组合期暂停解析与保存）、可折叠空位清单、32KB/50 空位/200 blocks 超限提示；
  - 600ms 防抖自动保存（PATCH `rev` + blocks），网络失败 1/2/4s 退避重试 3 次，409 冲突横幅（载入最新 / 另存为副本 / 放弃本地）；
  - 底部操作条：`[ 仅复制 ]`（纯本地编译 + 剪贴板，不触网、不建档/不计数/不写 outbox）与 `[ 存档并复制 ]`（编辑态 dirty 先 flush → 剪贴板 → `POST /copies`）；⌘/Ctrl+Enter、⌘/Ctrl+Shift+Enter、⌘/Ctrl+E、⌘/Ctrl+S；必填校验并聚焦首个缺失空位；
  - 剪贴板失败/非安全上下文 → 手动复制兜底弹层（只读 textarea 全选），「存档并复制」仍继续建档；
  - 断网/超时 8s → 文本已复制、存档入 `localStorage` outbox（`pp:outbox:{userId}`，携带 `clientRequestId`），恢复网络/定时/下次操作自动补存档并刷新第 4 列与 `copyCount`；断网横幅；
  - 第 4 列：首行常驻 `latest`、快照行（V 编号 / 相对时间 / 字数 / 使用次数）、点击进入第 3 列只读预览（顶部 32px 横幅「正在查看 V{n} 快照 · 时间」+ 返回 latest；预览态仅「复制此快照文本」）；删除快照二次确认 + 软删除；新版本 2s 高亮；
  - 首屏 JS 保持 **178 kB gzip**（≤180 kB）：编辑会话/复制/outbox/预览与 CodeMirror 均在异步 chunk，首屏由静态外壳渲染 RSC 填写态。
- **M4**（打磨与部署）：
  - **外观与设置**：新增 `/settings/appearance`（浅色 / 深色 / 跟随系统 + 正文 13/14/16px）、`/settings/profile`（昵称、修改密码、退出）、`/w/[workspaceSlug]/settings`（owner 改名、查看 slug/成员数，非 owner 只读提示）；顶栏账号菜单增加入口；外观菜单与设置页共用 `lib/appearance.ts`，沿用 `pp:theme` 并新增 `pp:bodySize` 首帧脚本（无闪白），字号只影响 body / lead；`/me` 偏好新设备登录时在本地无记录时自动同步；
  - **无障碍**：工作台 `<main>` + 顶栏 `banner` 地标与「跳到编辑区」跳转链接；焦点环提升为实色 `accent-500`（对纸底 ≥4.5:1）+ 柔光 `--focus-halo`；深色下强调底文字改用 `--accent-soft-text`（≥4.5:1）；版本快照行去掉「按钮套按钮」；菜单与空位浮层的键盘焦点、Esc 关闭，以及 Radix Dialog 的标题/描述/焦点陷阱；`aria-live`/`role=status|alert`、`prefers-reduced-motion`、`sr-only`、表单 label 与 `aria-invalid` 回归；新增 `tests/unit/m4-a11y-contrast.test.ts` 静态计算深浅色对比度；
  - **内置 6 条模板**：周报生成 / 商品文案 / 邮件润色 / 会议纪要 / 面试题 / 小红书文案（`lib/seed/templates.ts`，含固定文本、必填/可选 blank、input 类型、label/hint/选项与默认值）；注册时通过 `installBuiltinTemplates` **复制到新用户自己的 workspace**（保留租户隔离，不新建全局共享工作区）；`db:seed` 仍写演示工作区，幂等；
  - **生产部署**：`docker/Dockerfile`（多阶段 → Next standalone → 非 root `nextjs`）、`compose.prod.yml`（app / mongo / nginx；mongo 不暴露端口；健康检查；restart、内存限制、日志轮转；`env_file: .env.prod`；可选 `tools` profile 跑索引/迁移）、`docker/nginx.conf`（80→443 301、TLS 挂载、HSTS 等安全头、gzip、反代 app:3000、`/api/health` 透传）、`docker/mongo-init.sh`、`docker/certs/README.md`、`.env.prod.example`；`scripts/verify-prod.sh`（config → up → https 200 → HTTP 301 → Mongo 停机 503 → 恢复 200）；`scripts/backup.sh` / `restore.sh`（`--yes` 确认）/ `verify-backup-drill.sh`；运维手册 [docs/RUNBOOK.md](./docs/RUNBOOK.md)。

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
├─ (app)/settings/               个人资料 / 外观与字号（layout 含设置导航）
├─ (app)/w/[workspaceSlug]/      工作台（校验工作区成员）
│  └─ settings/page.tsx          工作区设置（owner 改名/查看 slug）
└─ api/
   ├─ health/route.ts            健康检查
   ├─ auth/[...nextauth]/        Auth.js 路由
   └─ v1/                        M1 业务 API
auth.ts                          Auth.js 配置（JWT、cookie、回调）
middleware.ts                    注入 x-pathname，供登录后跳回
components/
├─ appearance-sync.tsx           账号外观偏好 → localStorage（本地无记录时）
├─ auth/                         登录/注册表单
├─ settings/                     设置页导航、外壳、外观/资料/工作区表单
└─ workbench/                    四栏工作台（分类树、模板列表、填写态、版本、对话框、响应式）
stores/workbench-store.ts        工作台 UI 状态（选中镜像、折叠、草稿、抽屉/浮层、模板对话框）
lib/
├─ api/                          错误包络、handler、分页、DTO
├─ auth/                         session、guards、注册、密码、限流
├─ db/                           Mongoose 连接、7 个模型、索引
├─ prompt/                       blocks / compile 纯函数
├─ query/                        TanStack Query keys / 函数 / 乐观更新辅助
├─ schemas/                      zod 输入 schema
├─ seed/                         6 条内置模板定义 + installBuiltinTemplates（注册/seed 共用）
├─ workbench/                    工作台 URL 状态、分类树纯函数、日期与 DTO 类型
├─ appearance.ts                 主题/字号偏好读写与首帧逻辑（客户端共享）
└─ services/                     workspaces / categories / prompts / versions / copies
scripts/
├─ db-indexes.ts                 npm run db:indexes
├─ db-seed.ts                    npm run db:seed（演示工作区；幂等）
├─ migrate.ts                    npm run migrate / migrate:status
├─ verify-m1.mjs                 npm run verify:m1
├─ verify-prod.sh                npm run verify:prod（生产栈一键验收）
├─ backup.sh / restore.sh        备份 / 恢复（restore 需 --yes）
└─ verify-backup-drill.sh        npm run backup:drill -- --yes（备份→清库→恢复→核对）
migrations/                      迁移列表（含 baseline）
tests/
├─ unit/                         编译、限流、token、布局、URL 状态、组件/交互渲染测试
├─ integration/                  真实 Mongo 下的跨租户与 API 契约测试
└─ setup.ts                      测试环境变量
styles/tokens.css                浅色/深色设计 token
docker/
├─ Dockerfile.dev                开发镜像
├─ Dockerfile                    生产多阶段镜像（standalone、非 root）
├─ nginx.conf                    生产反代（TLS/301/安全头/gzip/健康透传）
├─ mongo-init.sh                 首次启动创建 app 账号（readWrite promptpp）
└─ certs/                        TLS 挂载目录（证书不提交；含说明）
compose.yml                      开发：app + mongo (+ mongo-express profile=tools)
compose.prod.yml                 生产：app + mongo + nginx (+ tools profile)
docs/RUNBOOK.md                  上线、证书续期、备份恢复、故障排查、回滚
migrations/                      迁移列表（含 baseline）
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

| 方法   | 路径                                      | 权限                  | 说明                                                                                                   |
| ------ | ----------------------------------------- | --------------------- | ------------------------------------------------------------------------------------------------------ |
| POST   | `/api/v1/auth/register`                   | 公开                  | 注册并创建租户；`201`，设置会话 cookie                                                                 |
| POST   | `/api/v1/auth/login`                      | 公开                  | 登录；返回 `{ user, workspaces, redirectTo }` 并设置 cookie                                            |
| POST   | `/api/v1/auth/logout`                     | 登录                  | `204`，清除会话 cookie                                                                                 |
| GET    | `/api/v1/me`                              | 登录                  | 当前用户、工作区列表、偏好                                                                             |
| PATCH  | `/api/v1/me`                              | 登录                  | 修改昵称等资料                                                                                         |
| POST   | `/api/v1/me/password`                     | 登录                  | 校验当前密码后改密；`204`                                                                              |
| GET    | `/api/v1/workspaces`                      | 登录                  | 当前用户的工作区列表                                                                                   |
| POST   | `/api/v1/workspaces`                      | 登录                  | 新建工作区并成为 owner                                                                                 |
| GET    | `/api/v1/workspaces/:id`                  | 成员                  | 工作区详情与成员数                                                                                     |
| PATCH  | `/api/v1/workspaces/:id`                  | owner                 | 改名、默认分类等设置                                                                                   |
| GET    | `/api/v1/categories`                      | 成员（`workspaceId`） | 分类树                                                                                                 |
| POST   | `/api/v1/categories`                      | owner / editor        | 新建分类；最多 3 层                                                                                    |
| PATCH  | `/api/v1/categories/:id`                  | owner / editor        | 改名或移动；重名/成环返回 409/400                                                                      |
| POST   | `/api/v1/categories/reorder`              | owner / editor        | 同父级全量有序重排（`orderedIds` 需恰好覆盖该父级全部分类）；批量写 `sortOrder`                        |
| DELETE | `/api/v1/categories/:id`                  | owner / editor        | `strategy=reparent\|archive`；非空且无策略 → 409                                                       |
| GET    | `/api/v1/prompts`                         | 成员（`workspaceId`） | 列表、搜索、分类过滤、游标分页                                                                         |
| POST   | `/api/v1/prompts`                         | owner / editor        | 新建模板（`blocks` 或 `rawTemplate`）                                                                  |
| GET    | `/api/v1/prompts/:id`                     | 成员                  | 模板详情                                                                                               |
| PATCH  | `/api/v1/prompts/:id`                     | owner / editor        | 必须带 `rev`；不匹配 → `409 REV_CONFLICT`；换分类时追加目标分类 sortOrder 末尾                         |
| POST   | `/api/v1/prompts/reorder`                 | owner / editor        | 同分类全量有序重排（`orderedIds` 需恰好覆盖该分类全部模板）；只写 `sortOrder`                          |
| DELETE | `/api/v1/prompts/:id`                     | owner / editor        | 软删除；`204`                                                                                          |
| POST   | `/api/v1/prompts/:id/compile`             | 成员                  | 返回 `compiledText`、`missing`、`charCount`、`warnings`                                                |
| POST   | `/api/v1/prompts/:id/copies`              | 成员                  | 存档并复制：201 新建版本 / 200 去重计数；`rev` 过期 409；20 次/分钟限流                                |
| POST   | `/api/v1/prompts/:id/duplicate`           | owner / editor        | 复制模板（可选 blocks/rawTemplate/title 覆盖，供冲突「另存副本」）                                     |
| GET    | `/api/v1/prompts/:id/versions`            | 成员                  | 版本摘要列表（游标分页，`useCount`、不含 `compiledText/values`）                                       |
| GET    | `/api/v1/prompts/:id/versions/:versionId` | 成员                  | 单版本快照（blocks + values + compiledText + contentHash；含 `rev`）                                   |
| PATCH  | `/api/v1/prompts/:id/versions/:versionId` | owner / editor        | 编辑快照 blocks/values（`rev` 乐观锁）；重算 compiledText/contentHash；不触碰模板/latest，不产生新版本 |
| DELETE | `/api/v1/prompts/:id/versions/:versionId` | owner / editor        | 软删除快照；版本号永不复用                                                                             |

说明：

- 所有查询都带 `workspaceId`；关联 id 必须属于同一工作区，否则 404。
- 列表使用游标分页：响应 `{ items, nextCursor }`，非法游标返回 `400`。
- 模板保存同时维护有序 `blocks` 与 `rawTemplate` 镜像，重复占位符共享同一值，未知 key 产生 warning。
- 版本快照：`GET /versions/:versionId` 返回快照供第 3 列预览；2026-12-22 起 owner/editor 可用 `PATCH /versions/:versionId` 编辑该快照（不提供恢复/回写模板接口）；`DELETE` 仅软删除（`deletedAt`），`versionNo` 不复用。
- 复制去重与限流：`contentHash = sha256(normalize(compiledText))`（仅 CRLF→LF 与首尾 trim，不做 Unicode 归一化）；`CopyEvent` 只由 `POST /copies` 写入（「仅复制」不触网）；`clientRequestId` 在同一模板内唯一，outbox 重试回放首次结果不重复计数。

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

生产环境使用 `.env.prod`（从 `.env.prod.example` 复制，已被 `.gitignore` 忽略）：

| 变量                  | 必填 | 说明                                                      |
| --------------------- | ---- | --------------------------------------------------------- |
| `APP_URL`             | ✅   | 外部可访问的 `https://` 地址（compose 注入为 `AUTH_URL`） |
| `AUTH_SECRET`         | ✅   | ≥32 字节随机；轮换会使全部会话失效                        |
| `MONGO_ROOT_PASSWORD` | ✅   | Mongo root 密码（初始化、健康检查、备份脚本使用）         |
| `MONGO_APP_PASSWORD`  | ✅   | 应用账号 `app` 密码（仅 `readWrite` 于 `promptpp`）       |

`.env.prod` 只放在部署主机，不提交；`.env.prod.example` 仅占位。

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

- **单元测试**（不需要数据库）：编译 20+ fixtures（转义 `{{`、重复 key、未知 key、emoji、CRLF、空 blank、中文、超长、`parse(render(x)) === x`）、token bucket、设计 token、四栏布局；M4 新增 6 条模板结构/编译、深浅色对比度静态计算（读取 `styles/tokens.css`）、首帧/外观/资料表单与 Dialog 可访问性测试。
- **集成测试**：优先启动 `mongodb-memory-server`；若环境不能下载/运行 Mongo，可用 `MONGODB_URI_TEST` 指向本地库。两者都不可用时，集成用例会**显式 skip 并在输出中给出原因**，不会伪造通过。
- 集成覆盖：7 个跨租户读写场景（分类读/写/模板读/写/删、版本读、编译均 404）、API 契约（成功与 400/401/403/404/409/413/429）、登录限流、注册唯一冲突、分类深度/重名/移动/删除策略、rev 冲突与游标分页；M3 `tests/integration/copies.test.ts` 13 个用例（去重/新版本/409/必填/413/硬软上限/幂等回放/跨租户与 viewer 权限/限流/详情/软删除/duplicate/hash 向量）；M4 `tests/integration/register-builtin.test.ts` 验证新注册用户获得 6 条属于自身 workspace 的模板、分类计数正确、跨租户读 404、重复注册不重复插入。
- M3 单元/组件（63 个）：编辑状态机全部迁移与守卫、`{{key}}` token 扫描与转义、草稿 blocks 派生与限额、`runCopyOnly`/`runSaveAndCopy` 顺序与失败分支、剪贴板与 outbox、CodeMirror token 高亮/IME 暂停、ActionBar/ModeSwitch/ConflictBanner/BlankChecklist/FillDocument 只读预览、VersionPane 预览/删除/高亮、EditorBody 端到端组件流（必填、存档并复制、仅复制零请求、兜底弹层、键盘、预览、元数据编辑 + 防抖自动保存、⌘S、409 载入最新/另存副本、断网 outbox + 自动补存档）、EditorPane 静态首屏 + 动态 chunk 切换。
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
- 向下兼容：M1 的 84 个测试全部保留并通过；M2 后共 **129** 个（单元/组件 93 + 集成 36）；M3 后共 **205** 个（单元/组件 156 + 集成 49）。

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
- **Vitest 5 缓存**：本机项目目录为受限挂载盘，`vitest.config.ts` 将 `cacheDir` / `fsModuleCachePath` 指向 `/tmp/promptpp-vitest-cache-m3`，并设置 `oxc.jsx.runtime = 'automatic'` 以支持 TSX 组件测试。
- **验证方式**：`typecheck`、`lint`、`format:check`、`test`（129）、生产 `next build`（在 /tmp 副本执行，沙箱挂载目录无法清理 `.next`）；用生产构建 + 临时 MongoDB 走 HTTP 验证未登录 307 → /login、注册 → 工作台 SSR 200、四栏与模板/空位渲染、非成员 404、无效深链回退、`/versions` 空列表。未引入 Playwright / 真实浏览器，1440/1280/1024 档以 CSS 规则与静态算术测试校验，未做像素截图比对。

## M3 实现说明（编辑、存档与复制）

### 服务端

- **`POST /api/v1/prompts/:id/copies`**（`lib/services/copies.ts` + `app/api/v1/prompts/[id]/copies/route.ts`）：
  - 成员均可调用（含 viewer）；`rev !== 当前模板 rev` → `409 REV_CONFLICT`（不写版本/事件）；
  - `values` 只保留模板中存在的 key 且忽略空串/未知 key；服务端用 `compile(normalize(blocks), values)` 重编译，不信任 `clientContentHash`；必填缺失 → `400 VALIDATION_FAILED`（`fields` 给出缺失 key）；编译结果 >65,536 字符 → `413 LIMIT_EXCEEDED`；
  - 与**最新未删除版本**的 `contentHash` 相同 → 仅插入 `CopyEvent`（`deduped:true`、`versionId` 指向该版本）+ `copyCount+1` + `lastCopiedAt`，返回 `200 { deduped:true, copyCount, copyId, version, dedupeOfVersionNo }`；
  - 否则检查未删除版本数硬上限 500（超出 413）→ 原子 `$inc versionCounter` 分配 `versionNo`（不匹配 rev 则 409，插入失败留下编号空洞属 PLAN 允许）→ 插入不可变 `PromptVersion`（blocks 深拷贝、values Map、compiledText、contentHash、charCount、source=`copy`）→ 更新 `lastVersionNo/copyCount/lastCopiedAt` → 写 `CopyEvent(deduped:false)`，返回 `201`；达到软上限 200 时响应 `softLimitReached:true` 提示清理；
  - `clientRequestId` 幂等：`CopyEvent` 建 partial unique 索引 `{templateId, clientRequestId}`（仅字符串），重复提交直接回放首次结果（`replayed:true`，不再计数）；
  - 复制限流 20 次/分钟/用户（内存令牌桶，`RATE_LIMIT_DISABLED=1` 可关；超限 `429` + `Retry-After`）。
- **版本**（`lib/services/versions.ts`）：`getVersionForMember` 返回完整只读快照 + `useCount`；`deleteVersionForMember` 软删除（`deletedAt`，已删除/跨租户/错模板 404；viewer 403）；`listVersionsForMember` 过滤已删除并按 `versionId` 聚合 `CopyEvent` 得到 `useCount`。
- **`POST /api/v1/prompts/:id/duplicate`**（owner/editor）：复制模板到同分类，新 `rev=1`、无历史版本；支持 `title/description/rawTemplate/blocks/tags` 覆盖，冲突「另存为副本」用本地 blocks 覆盖以保留用户草稿。
- **模型/索引**：`PromptVersion` 增加 `deletedAt` 与 `{templateId, deletedAt, createdAt}` 索引；`CopyEvent` 增加 `clientRequestId` 与部分唯一索引；`db:indexes` 校验同步更新；`LIMITS` 增加版本软/硬上限与复制限流参数。
- **`PromptDraft`**：未实现服务端草稿集合（PLAN 标注为可选）；空位值继续使用 M2 的 `localStorage`（`pp:draft:{promptId}:{userId}`），跨设备续填留待后续。

### 客户端

- **代码分割与首屏**：`editor-pane.tsx` 保留列头、编辑开关与静态填写态（RSC/首屏可交互，178 kB gzip）；挂载后异步加载 `editor-body.tsx`（编辑会话、复制、outbox、版本预览），CodeMirror、版本预览、兜底弹窗、删除确认对话框、outbox 横幅各自独立异步 chunk。
- **编辑模式**：`usePromptEditor` + `editor-machine.ts`（纯 reducer）实现 FILL/EDIT/SAVING/CONFLICT/PREVIEW；编辑内容 = `rawTemplate` + 空位元数据（`parse` 派生稳定复用 id 的 blocks）；600ms 防抖 PATCH `{rev, blocks}`（仅变更块与 rev），成功更新 rev/缓存并显示「已保存 HH:mm」；网络/5xx 指数退避 1s/2s/4s 重试 3 次；409 进入冲突横幅；⌘/Ctrl+E 切换编辑模式（关闭前先 flush，失败保留编辑态并提示）；`editor-controller` 在切模板/分类/进入预览前为 dirty 提供 flush 守卫。
- **CodeMirror 6**：`source-editor.tsx` 动态加载 `@codemirror/state/view/commands`，`lineWrapping` 纯文本，自研 ViewPlugin 高亮 `{{key}}`（忽略 `\{{` 转义与非法 key）；点击 token 打开绝对定位元数据浮层编辑 label/hint/必填/输入类型/选项（同 key 共享）；IME `compositionstart→compositionend` 期间不回调 onChange/不触发保存；空位清单折叠条显示 key/label/必填/错误与超限警告。
- **复制编排**：`lib/workbench/copy-actions.ts` 纯函数（依赖注入、可单测）：
  - `仅复制`：必填校验 → 本地编译（`compile` 与服务端一致）→ 写剪贴板；**无任何 fetch/POST/PATCH/outbox**；剪贴板失败只打开兜底弹层；
  - `存档并复制`：必填校验（聚焦首个缺失空位）→ 编辑态 dirty 先 flush（失败中止、不碰剪贴板）→ 同步在用户手势内写剪贴板（失败仍继续）→ `POST /copies`（8s 超时）→ 成功刷新第 4 列缓存并 2s 高亮新版本/去重提示；409 进入冲突；429 进入冷却倒计时并禁用按钮；网络失败写入 outbox；
  - 剪贴板：`lib/workbench/clipboard.ts` 识别非安全上下文/不可用/拒绝，统一由 `CopyFallbackDialog`（只读 textarea 全选 + ⌘C/Ctrl+C 提示）兜底。
- **Outbox**：`lib/workbench/outbox.ts`（localStorage `pp:outbox:{userId}`）+ `useOutboxSync` 挂载时/`online`/20s 定时/下次操作重放；成功更新缓存并失效版本列表与详情；409/404/永久错误移除并提示未建档；网络/401/429/5xx 保留重试。仅「存档并复制」写入。
- **版本预览与删除**：`v` URL 参数驱动第 3 列切换为 `VersionPreview`（`GET /versions/:versionId`，只读渲染 blocks + values，缺失显示「（未填写）」）；顶部 32px 横幅 V chip + 时间 +「返回 latest」；预览态隐藏两复制按钮，仅「复制此快照文本」；点 `latest`/横幅/Esc/切模板/切分类退出预览并恢复进入前模式（编辑态进入前已 flush）；404 提示「该版本已删除」并退出。第 4 列行可点击（选中态 2px 竖线），owner/editor 可删除（确认对话框 → 软删除 → 缓存移除）；新版本高亮 2s；无快照空态文案保留。

### 与 PLAN 的偏差与取舍（M3）

- **编辑区首屏拆分**：为满足 ≤180 kB gzip，M3 交互代码整体位于异步 chunk（首屏静态外壳仍渲染 RSC 填写态与列头）；CodeMirror 另行动态 chunk。
- **标题/描述编辑**：仍通过第 3 列「编辑信息」对话框（M2 既有权衡），未改为内联失焦自动保存；编辑模式自动保存覆盖正文 blocks 与空位元数据。
- **关闭编辑模式且有 dirty 时 flush 失败**：保留编辑态并 toast 提示重试（不提供丢弃确认弹窗）；PLAN 要求的「先 flush，失败拒绝」一致。
- **空位填写值**：按本次任务说明在填写态（开关 OFF）编辑；编辑态通过元数据浮层维护空位定义与默认值，切换回填写态后填写。
- **删除版本不影响 `lastVersionNo`**：版本号永不复用；删除最新版本后下一次复制会分配更大的新版本号。列表 `useCount` 由 `CopyEvent` 聚合（含去重命中）。
- **新增 `POST /prompts/:id/duplicate`**：PLAN §5.2 列出但 M1/M2 未实现，M3 为 409「另存为副本」补齐，并允许正文覆盖以保留本地草稿。
- **`GET /prompts/:id/copies`**（PLAN §5.2 可选列表端点）未实现（非 M3 交付项）；`PromptDraft` 未落库。
- **复制限流**：实现 20 次/分钟/用户内存桶；`RATE_LIMIT_DISABLED=1` 时跳过（与登录限流一致）。
- **测试与验证**：
  - `npm run typecheck`、`npm run lint`、`npm run format:check` 全绿；`npm test` = **205** 个测试全通过（单元/组件 156 + 集成 49；M1/M2 原有 129 个保持通过）；
  - 生产构建在 `/tmp` 副本完成（沙箱挂载盘无法清理 `.next`）：工作台 First Load JS **178 kB gzip**；
  - 用生产构建 + 临时 `mongodb-memory-server` 启动 `next start` 走真实 HTTP：注册 → 建模板 → 存档 V1 → 同内容去重 copyCount=2 → 不同内容 V2 → 旧 rev 409 → 必填 400 → 跨租户 404 → 列表/详情（hash 对照）→ PATCH 后旧 rev 409 / 新 rev V3 → duplicate → 删除 V1 后 404/列表排除 → 工作台 SSR HTML 含首屏填写态与编辑开关 → 未登录 307 跳转 / copies 401，全部通过；真实浏览器像素级/剪贴板手势路径未用 Playwright 验证（组件测试覆盖了剪贴板 API 成功/拒绝/兜底、outbox、预览与状态机）。

## M4 实现说明（打磨与部署）

### 外观与字号（PLAN §2.2 / §7.3 / §7.8）

- 路由：`/settings/appearance`（主题 + 正文 13/14/16px + 预览）、`/settings/profile`（昵称、修改密码、退出登录）、`/w/[workspaceSlug]/settings`（owner 改名、查看 slug/成员数；非 owner 显示只读提示）。
- `lib/appearance.ts` 为外观菜单与设置页共用：主题选项 `light` / `dark` / `system`，存储键 `pp:theme`；字号 `13` / `14` / `16`，存储键 `pp:bodySize`；`app/layout.tsx` 的首帧内联脚本在渲染前同时写 `data-theme` 与 `data-body-size`，避免闪白/字号跳动。
- 字号通过 `html[data-body-size='13'|'16']` 覆盖 `--type-body-*` / `--type-lead-*`（默认 14 沿用 token）；设置页 `PATCH /api/v1/me`，`AppearanceSync` 仅在本机 localStorage 无记录时用 `/me` 偏好补齐（不覆盖本机选择）。
- 顶栏账号菜单新增「个人资料 / 外观与字号 / 工作区设置（owner）」。设置页沿用纸色 + 1px 线 + 行式单选项，无卡片墙、无新色板。
- 偏差：PLAN §7.8 提到 `next-themes`，实现沿用首帧脚本 + `localStorage`（与既有 M0/M1 偏差一致，避免增加客户端依赖）；PLAN 只规定 13/14/16 字号，未规定行高，派生为 13→body 13/22、lead 15/26，16→body 16/26、lead 18/30。

### 无障碍（a11y）审计与修复

- 地标：工作台根节点改为 `<main aria-label="Prompt++ 工作台">`，顶栏 `role="banner"`，新增首个可聚焦的「跳到编辑区」链接；设置页使用 `<main id="settings-main">` 与 `<nav aria-label="设置导航">`；认证/营销页保留 `<main>`。
- 焦点：全局 `:focus-visible` 2px `--focus-ring`（改为 `var(--accent-500)`，对纸底 ≥4.5:1，叠加 `--focus-halo`）；`menu-item`、版本行、表单/空位输入均有可见焦点；删除菜单容器/弹层内容焦点环的同时保留可交互项焦点；空位元数据浮层打开时移入焦点、关闭时归还触发元素、Esc 关闭。
- 可访问名与语义：图标按钮均带 `aria-label` + `title`；设置页表单项全部 `<label htmlFor>`；版本快照行由「`li role=button` 内嵌删除按钮」改为「预览 button + 同级删除 button」，消除嵌套交互元素；分类树/模板行 `row-menu-btn` 采用 roving tabindex（仅当前项可 Tab），保留 ↑↓/Enter/Space、⌘K、Esc、⌘E/⌘S/⌘Enter/⌘Shift+Enter。
- 动态状态：保存状态、复制按钮、outbox/版本预览横幅使用独立 `role=status aria-live=polite`（按钮不再嵌在 live region 内），错误用 `role=alert`；Toast 支持 `aria-atomic`；修正行内空位 `aria-describedby` 指向不存在 hint 节点的问题。
- 动效：全局与骨架/旋转器均响应 `prefers-reduced-motion: reduce`；Radix Dialog 自带焦点陷阱、Esc 关闭、`aria-labelledby/description`（测试覆盖命名与 Esc）。
- 对比度：`tests/unit/m4-a11y-contrast.test.ts` 解析 `tokens.css` 的 `:root` 与 `[data-theme='dark']` 计算 WCAG 相对亮度——正文 `ink-900`/`ink-700` 对 paper-050/000/100 ≥ 4.5:1；辅助 `ink-500`、状态色、焦点环 ≥ 3:1；`--accent-soft-text` 对 `accent-050` ≥ 4.5:1（深色 `accent-600` 对 `accent-050` 原为 4.45:1，故新增 `--accent-soft-text: var(--accent-500)` 用于 chip/标签，不改 PLAN 的色值 token）。
- 边界：未运行真实浏览器/Lighthouse（沙箱无 Chrome；见下方验收对照）；组件测试覆盖语义与键盘路径，不替代视觉管线检查。

### 6 条内置模板（种子）

- 定义位于 `lib/seed/templates.ts`：周报生成（工作）、商品文案（我的模板）、邮件润色（写作）、会议纪要（工作）、面试题（工作）、小红书文案（写作）；每条含固定文本与带 label/hint/input/options/defaultValue 的 `{{key}}` 空位。
- 注册流程（`lib/auth/register.ts`）在创建 3 个分类后调用 `installBuiltinTemplates`，把 6 条模板复制进新用户自己的 workspace（`workspaceId`、`createdBy` 均属于该用户），并更新分类 `templateCount`（我的模板 1 / 写作 2 / 工作 3）。无全局共享模板、无跨租户读取，租户隔离不变；补偿路径按 `workspaceId` 清理半成品模板。
- `npm run db:seed` 复用同一 `installBuiltinTemplates`（按 workspace + 标题幂等），继续写入演示工作区 `ws-demo-seed`。注册失败（如邮箱重复）不会产生重复模板。
- 历史账号不会自动追加模板（避免改动已有租户数据）；演示账号可运行 `db:seed`，或在编辑模式新建模板。
- 测试：`tests/unit/m4-seed-templates.test.ts` 校验 6 条模板 blocks 往返与可编译；`tests/integration/register-builtin.test.ts` 用 mongodb-memory-server 实测注册 → 6 份模板 → 分类计数 → 跨租户 404 → 重复注册 409 不重复。

### 生产部署与运维

- 文件：`docker/Dockerfile`、`compose.prod.yml`、`docker/nginx.conf`、`docker/mongo-init.sh`、`docker/certs/README.md`、`.env.prod.example`、`scripts/verify-prod.sh`、`scripts/backup.sh`、`scripts/restore.sh`、`scripts/verify-backup-drill.sh`、[docs/RUNBOOK.md](./docs/RUNBOOK.md)。
- 部署步骤见 RUNBOOK：准备 `.env.prod` → 放置证书（Let's Encrypt 或已有证书；本地验证可自签）→ `docker compose -f compose.prod.yml --env-file .env.prod up -d --build` → `--profile tools` 跑 `db:indexes` / `migrate` → `npm run verify:prod`。
- TLS 两条路径：certbot（HTTP-01/DNS-01 + deploy hook 拷贝证书并 `nginx -s reload`）与自有证书直接放入 `docker/certs/`；详见 RUNBOOK。
- 备份/恢复：`backup.sh` 通过 compose exec 或 `MONGODB_URI` 走 `mongodump --gzip --archive`，写 `.sha256` 并保留最近 N 份；`restore.sh` 必须 `--yes`，使用 `mongorestore --drop`；`verify-backup-drill.sh --yes` 执行备份→清空业务集合（保留应用账号）→恢复→逐集合文档数比对。
- 偏差/取舍：
  - 生产 standalone 镜像不含 `tsx`/迁移脚本运行环境，新增可选 `tools` profile（复用 Dockerfile `builder` 目标）执行 `db:indexes` / `migrate` / `db:seed`；默认启动只跑 app/mongo/nginx。
  - nginx 使用 `default_server`/`_`，不写死域名（证书按路径挂载）；`server_name` 可按需改为实际域名。
  - `verify-prod.sh` 默认用 `curl -k` 接受本地自签证书（`STRICT_TLS=1` 可强制校验证书）；缺失证书且 `ALLOW_SELF_SIGNED=1` 时生成 2 天期自签证书到被忽略的 `docker/certs/`。
  - Dockerfile 构建阶段使用占位 `AUTH_SECRET` 仅满足 Next 构建（未写入 runner 层）；运行时真实密钥由 `.env.prod` 注入。
  - 备份脚本默认保留 7 份（可由 `BACKUP_KEEP` 覆盖）；VPN/对象存储异地复制未内置，见 RUNBOOK 建议。
- 已做的验证：`compose.prod.yml` / `compose.yml` 用 PyYAML 解析 + 断言（端口、健康检查、restart、logging、volumes）；`nginx.conf` 括号配对与关键指令静态检查；全部 `scripts/*.sh` 与 `docker/mongo-init.sh` `sh -n` 语法检查及参数缺失/无 docker 的错误路径；`restore.sh` 缺 `--yes` 与文件不存在均返回 2。**未实测**：实际 `docker compose up`、`nginx -t`、`verify:prod` 的 200/301/503、`mongodump`/`mongorestore` 演练（本机无 docker/nginx/mongodump/mongorestore）。本地在装有 Docker 的机器上执行 `npm run verify:prod` 与 `npm run backup:drill -- --yes` 即可完成实测。

### M4 验收对照（PLAN §10）

| 验收项                                           | 状态                                                                  | 依据 / 本地命令                                                                                                                                   |
| ------------------------------------------------ | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| 生产拓扑一键起，`https://` 可访问，HTTP 自动跳转 | 静态校验通过；**未实测**（无 docker/nginx）                           | `npm run verify:prod`（config→up→https 200→HTTP 301→503/200）                                                                                     |
| `/api/health` Mongo 停机 503、恢复 200           | 200 与停机 503 已用生产构建烟测实测；恢复 200 **未实测**（无 docker） | 生产烟测（见下）；`npm run verify:prod` 第 5 步                                                                                                   |
| 备份 → 清库 → 恢复演练成功                       | 脚本语法/错误路径通过；**未实测**（无 mongodump/mongorestore）        | `npm run backup:drill -- --yes`                                                                                                                   |
| Lighthouse Accessibility ≥95、Performance ≥85    | **未实测**（沙箱无 Chrome/Lighthouse）；对比度/语义静态测试通过       | 本地 Chrome DevTools Lighthouse 或 `npx lighthouse http://localhost:3000 --only-categories=accessibility,performance --chrome-flags="--headless"` |
| 深浅色切换无闪白，对比度达标                     | 首帧脚本单测 + 对比度计算单测通过；真实浏览器视觉**未实测**           | `npm test -- tests/unit/m4-a11y-contrast.test.ts`；本地肉眼/DevTools 切换                                                                         |
| 6 条种子模板可被新用户直接使用                   | **已实测**（mongodb-memory-server 集成 + 单测）                       | `npm test -- tests/integration/register-builtin.test.ts tests/unit/m4-seed-templates.test.ts`                                                     |

### 测试与验证（M4）

- `npm run typecheck`、`npm run lint`、`npm run format:check` 全绿。
- `npm test` = **226** 个测试全通过（单元/组件 175 + 集成 51；既有 205 个全部保留通过，新增 21 个：种子 7、对比度/静态 a11y 7、外观/资料/Dialog 5、注册集成 2；另在既有 shell 测试追加地标断言）。
- 生产构建在 `/tmp` 副本执行成功（沙箱挂载盘无法清理 `.next`）：Next.js 15.5.31 输出工作台 First Load JS **180 kB**（按 manifest 逐文件 gzip -9 实测合计 **179.4 kB**，≤180 kB 预算）；新增 `/settings/appearance` 118 kB、`/settings/profile` 107 kB、`/w/[slug]/settings` 111 kB。
- 用生产构建 + 临时 `mongodb-memory-server` 做真实 HTTP 烟测（全部通过）：`/api/health` 200 → 注册 201 → 新用户 `GET /api/v1/prompts` 返回 6 条内置模板 → 工作台 SSR 200 → `/settings/appearance`、`/settings/profile`、`/w/[slug]/settings` SSR 200 → `PATCH /me {theme:'dark', bodySize:16}` 200 且 `GET /me` 偏好更新 → 对内置「周报生成」`POST /copies` 201 生成 V1、同内容再次提交 200 去重 `copyCount=2` → 停止 Mongo 后 `/api/health` 返回 **503** `{"status":"degraded","db":"down"}`。
- 未引入 Playwright/Lighthouse 依赖，真实浏览器像素、剪贴板手势、Lighthouse 分数、Docker/nginx/TLS 实际启动与 `mongodump`/`mongorestore` 演练未实测（沙箱无 docker/nginx/Chrome/mongodump），未编造分数；对应本地命令已写入 RUNBOOK 与验收表。

## 2026-12-22 优化（10 项需求）

> 本节为最新实现说明，覆盖此前 M3 中与本次需求冲突的描述（尤其是 Q-06「版本只读预览」现改为可编辑并保存快照）。

### 1. 第 1 列分类拖拽排序

- 新增 `POST /api/v1/categories/reorder`（`lib/services/categories.ts#reorderCategories` + `app/api/v1/categories/reorder/route.ts`）：owner/editor 提交 `{ workspaceId, parentId, orderedIds }`；`orderedIds` 必须去重且恰好覆盖该父级全部未删除分类（否则 400），父级/工作区不属于当前租户一律 404，viewer 403；事务式 `bulkWrite` 写 `sortOrder=(i+1)*100` 并刷新 `updatedAt`。
- UI：`CategoryTree` 开启 HTML5 拖拽（仅同父级兄弟可放置，跨父级仍走「移动到…」），`data-drop=before|after` 显示 2px accent 细线；`CategoryRail` 先乐观重排 `['categories', workspaceId]` 缓存，失败回滚快照并 toast+失效重取；拖拽期间忽略并发重排。键盘新增 `Alt+↑/↓` 重排同父级兄弟（菜单原有上移/下移复用同一批量接口）。
- 纯函数：`lib/workbench/reorder.ts`（`computeDropOrder` / `computeMoveOrder` / `applyCategoryOrderToTree`）。

### 2. 第 2 列模板手动排序、拖拽、复制与删除

- 模型：`PromptTemplate` 新增 `sortOrder`（默认 0）与索引 `prompttemplates_workspace_category_sort`（`db:indexes` 已同步，需执行一次 `npm run db:indexes` 创建新索引）。
- 排序：列表查询 `sort` 新增 `manual`（`SORT_ORDER.manual='asc'`，按 `sortOrder asc, _id asc`，游标分页支持）；默认仍是 `updatedAt desc`，`updatedAt/copyCount/title` 行为不变；排序菜单新增「手动排序」选项。新建/复制模板与跨分类移动时 `sortOrder = 当前分类最大 sortOrder + 100`（追加末尾）；历史模板缺省 `sortOrder=0`，无需数据迁移，手动模式下按 0 在前、`_id` 决定同值顺序。
- 新增 `POST /api/v1/prompts/reorder`（`lib/services/prompts.ts#reorderPrompts`）：与分类重排同样要求 `orderedIds` 恰覆盖该分类全部未删除模板；只写 `sortOrder`（**不改 `rev`/`updatedAt`**，避免影响乐观锁与「最近更新」排序）；跨租户/不存在分类 404，viewer 403。
- UI：仅当「手动排序 + 仅当前分类 + 非搜索 + 已加载全部分页（无 nextCursor）+ editor+」时启用拖拽；拖拽乐观重排缓存（`lib/workbench/reorder-client.ts` 动态 chunk），失败回滚 + toast；切到其它排序方式不显示拖拽。
- 模板行菜单（`TemplateRow` 的 `⋯` 与右键菜单共用）：编辑信息 / 复制模板 / 删除模板。复制调用既有 `POST /api/v1/prompts/:id/duplicate`，成功后 toast「已复制为…」、写入详情/空版本缓存、失效列表与分类计数并选中新模板，因此新副本会出现在列表中。删除复用既有 DELETE 与乐观移除逻辑。

### 3. 「编辑模板信息」标签 chip 输入

- 新增 `components/ui/tag-input.tsx` 与 `lib/workbench/tags.ts`：输入文字后按 `Tab`（或 Enter、中英文逗号）生成 `#tag` chip 并清空输入框；输入为空时 `Tab` 不拦截（正常移动焦点）；空输入 `Backspace` 删除最后一个标签；chip 上 `×` 可删除。
- 去重（忽略 `#` 前缀与首尾空白）、单个标签 ≤16 字、最多 8 个沿用 schema 常量，超限给出中文提示并保留输入；提交时会把尚未按 Tab 的合法文本并入标签。

### 4. 编辑弹窗紧凑排版与自定义分类下拉

- `components/ui/category-select.tsx`：纸色 + 1px 线 + 2px 圆角的 `combobox/listbox` 自定义下拉（不使用原生 `<select>`）；键盘 ↑↓ 移动、Enter 选择、Esc 关闭（不关闭外层弹窗）、Home/End、Tab 关闭并移动焦点；点击外部关闭；当前项带勾选标记与 `aria-selected`。
- 新建模板弹窗与编辑模板信息弹窗的分类字段均改用该组件；`form--compact` + `.modal-body:has(.form--compact)` 收紧字段间距、输入高度、textarea 最小高度与底部间距。

### 5. 第 3 列行内编辑（取代 CodeMirror 源码编辑器）

- 编辑模式改为与填写态相同的版式（`components/workbench/inline-editor.tsx`）：
  - 固定文字带下划实线可编辑指示；点击（或聚焦后 Enter/Space）就地出现 `AutoSizeTextarea`；失去焦点、Enter（Shift+Enter 换行）或 600ms 防抖自动保存（`PATCH` 带 `rev`）；Esc 撤销本次文字改动并 flush；失焦/Enter 会立即 `flush` 而不是只等防抖。
  - 每个空位右侧显示 `⋯` 按钮（`aria-label="<label> 空位设置"`），打开 `BlankSettingsPanel`（`components/workbench/blank-settings-panel.tsx`）：名称（label）、提示（hint）、输入类型（单行/多行/下拉，select 时含选项）；**不包含「必填」项**。点击外部或 Esc 关闭并把焦点还给触发按钮。
  - 编辑模式关闭时恢复原填写态：固定文字只读，仅空位可填值。
- **必填移除与兼容**：`required` 字段继续保留在 Mongoose 模型、zod schema 与 `blocks` DTO 中（旧数据与 API 兼容），但 UI 不再显示，`lib/prompt/compile.ts` 不再把缺失写入 `missing`（恒为 `[]`，字段保留），`POST /copies` 因此不再因未填空位返回 400；客户端保存时显式写 `required:false` 并在 `sanitizeBlocksForSave` 中兜底。`FillDocument`/只读渲染去掉 ` *` 与 `aria-required`；必填相关旧测试按新语义调整（旧数据含 `required:true` 仍可正常读写与编译）。
- **依赖移除**：删除 `components/workbench/source-editor.tsx`、`blank-popover.tsx`、`blank-checklist.tsx`、`lib/prompt/tokens.ts`、`tests/unit/source-editor.test.tsx`；从 `package.json`/`package-lock.json` 移除 `@codemirror/commands|state|view`。`use-prompt-editor.ts` 改为以 `blocks` 为草稿主数据（无 `rawTemplate` 源码状态），保留 600ms 防抖、网络退避重试、409 冲突横幅、另存副本（携带本地 blocks）、⌘S/⌘E/⌘Enter/⌘Shift+Enter 快捷键。
- 新增 `components/workbench/auto-size-textarea.tsx` 与 `lib/workbench/autosize.ts`：编辑框随文字长度自动扩宽，达到上限后换行并自动增高，在文档流中占位（不使用绝对定位），空位输入与固定文字编辑框一致；浏览器中通过隐藏镜像元素实测字体宽度，jsdom 回退到纯函数估算。

### 6. 操作条按钮收紧

- `.action-bar .btn-line` / `.btn-pill` 高度 40→32px、padding 0 14px、字号 14→13px、最小宽度收紧（胶囊圆角保留），操作条 padding 24→20px、间距 12→8px；同一 `action-bar` 内的版本预览操作按钮同步收紧。

### 7. 第 4 列版本列紧凑化、标题提示与悬停预览

- 版本行高 72→56px、padding 8/12→6/12、gap 4→2，删除按钮位置与占位同步收紧；版本列表不再渲染「复制后会在这里留下第一条快照。」空态段落，改为列头「版本」标题的可访问 tooltip（`role=tooltip`、`tabIndex=0`、`:hover/:focus-within` 显示，`aria-describedby` 关联）。
- 悬停/聚焦版本行 350ms 后由动态 chunk（`VersionHoverLayer`）按需 `GET /versions/:versionId` 并弹出纯文字 `compiledText` 浮层（固定定位、`pointer-events:none`、不获取焦点、不产生写请求、不遮挡点击；Esc 关闭；离开行即关闭；GET 结果缓存 60s）。
- 注意：浮层不拦截鼠标，因此浮层显示时指针离开版本行会触发关闭；如需停留查看较长文本可在版本预览中打开快照。

### 8. 版本快照可编辑并保存（覆盖 Q-06）

- 服务端 `PATCH /api/v1/prompts/:id/versions/:versionId`（`lib/services/versions.ts#patchVersionForMember` + 路由 PATCH）：owner/editor；校验模板/版本归属与软删除（跨租户/不存在/已删除 404），viewer 403，未登录 401；schema 校验 `{ rev, blocks, values? }`；重算 `compiledText`、`contentHash = sha256(normalize(compiledText))`、`charCount`，编译文本超过 65,536 字符 → `413 LIMIT_EXCEEDED`，blocks/空位数量沿用 200/50 上限。
- **并发保护**：`PromptVersion` 新增 `rev`（从 1 开始，仅编辑快照时 +1）与 `updatedAt`（首次为 null）；PATCH 以 `rev` 做乐观锁，不匹配 → `409 REV_CONFLICT` 不写库；兼容 2026-12-22 之前没有 `rev` 字段的历史快照（按 rev=1 匹配 `{rev:1}` 或字段不存在，随后写入 rev=2）。
- **语义**：只修改该历史快照本身；不修改模板/latest 的 `blocks`、`rawTemplate`、`rev`、`lastVersionNo`、`copyCount`，不产生新版本，不写 `CopyEvent`；版本号不变。
- **对去重的影响**：`POST /copies` 总是与「最新未删除版本（versionNo 最大）」的 `contentHash` 比较。若被编辑的快照正是最新版本，其 `contentHash` 变化会改变后续复制的去重比较基准（例如最新 V1 被编辑为与某组 values 相同的内容，则后续相同内容命中 `deduped:true` 且不新增版本；原内容则会新建 V2）；若编辑的是较旧版本，不影响最新版本的去重判断。编辑不会回写 `useCount`/`CopyEvent` 历史。
- UI：`VersionPreview` 只读态提供「编辑快照」；进入后以 `InlineEditor` 编辑 blocks/values（空位同样支持「⋯」设置面板，无必填），底部为「取消编辑 / 保存快照」并显示「编辑中 / 未保存」；保存调用 PATCH 并更新详情缓存、失效版本列表，toast「已保存 V{n} 快照」后回到只读态；取消/返回 latest/Esc 在有未保存修改时弹出 `放弃未保存的快照修改？` 确认（继续编辑 / 放弃修改）；viewer 不显示编辑快照按钮。原有「复制此快照文本」保留（仅写剪贴板）。

### 9. 第 3 列顶部按钮迁移与模板行右键菜单

- 第 3 列标题区不再渲染「编辑信息」「删除」按钮；动作统一迁至第 2 列模板行的 `⋯` 下拉与右键菜单（编辑信息 / 复制模板 / 删除模板），Radix ContextMenu 阻止浏览器默认菜单并处理视口边缘碰撞；菜单键盘可达（Enter/Space/方向键/Esc）。viewer 不显示菜单与拖拽。

### 10. 首屏 JS 预算与验证

- 编辑/弹窗/版本预览等仍为动态 chunk；为抵消新增行内编辑/排序的静态代码，把首屏填写态拆为轻量 `StaticFillDocument`（含交互的 `FillDocument`/`InlineEditor` 留在 `editor-body` 异步 chunk），并把 `reorder` 纯函数、`reorder-client`、`duplicate-client`、`version-hover-preview` 均改为按需动态 import。
- 生产构建（`/tmp` 副本）成功：Next 报告工作台 First Load JS **180 kB**；按 Next `getJsPageSizeInKb` 实测 **179,977 字节（179.98 kB 十进制 / 175.76 KiB）**，≤180 kB 预算。
- 测试：`tests/unit/m5-ui.test.tsx`（TagInput Tab/Backspace/限额、自定义下拉键盘与外部点击、TemplateRow ⋯ 菜单与右键菜单、CategoryTree 拖拽/Alt 键盘、CategoryRail 乐观更新与失败回滚、TemplateList 手动拖拽与复制、AutoSizeTextarea）、`tests/unit/m5-version.test.tsx`（版本悬停预览延迟/GET/Esc/不抢焦点、快照编辑保存 PATCH、未保存确认、viewer 只读、第 3 列按钮移除）、`tests/unit/reorder-tags-autosize.test.ts`、`tests/unit/m3-prompt.test.ts`（必填移除后的规范化）、`tests/integration/reorder-versions.test.ts`（分类/模板 reorder 租户隔离与校验、sort=manual 持久化/游标、sortOrder 不改 rev/updatedAt、版本 PATCH 权限/并发/重算/限额/旧快照兼容/去重影响）。
- 总计 **256** 个测试全部通过（单元/组件 198 + 集成 58）；`typecheck`、`lint`、`format:check` 全绿。
- 验证限制：沙箱无 Playwright/真实浏览器，拖拽（HTML5 DnD）与右键菜单通过 jsdom 事件 + 纯函数单测验证（未做真实浏览器像素/手势实测）；`next build` 在 /tmp 副本执行；真实浏览器拖拽体验与深浅色视觉请在本机 `npm run dev` 复核。

## 后续可选增强

- `PromptDraft` 落库跨设备续填、`GET /copies` 使用记录、`@tanstack/react-virtual` 版本列表虚拟滚动；
- 多实例部署时把登录/复制限流迁移到 Redis；
- 证书自动续期容器化（certbot sidecar）与可选 CSP nonce；
- 历史账号批量导入 6 条内置模板的管理脚本。
