# API 参考

所有业务接口位于 `/api/v1`，请求与响应使用 camelCase 字段、JSON 编码。除注册、登录与健康检查外，接口都要求已登录会话（Auth.js JWT cookie）。

## 响应与错误约定

成功响应直接返回资源对象或分页对象；错误统一使用以下包络：

```json
{
  "error": {
    "code": "REV_CONFLICT",
    "message": "模板已被其他编辑更新",
    "fields": {}
  }
}
```

常见错误码：

| 错误码                | HTTP 状态 | 说明                                  |
| --------------------- | --------- | ------------------------------------- |
| `UNAUTHENTICATED`     | 401       | 未登录或会话失效                      |
| `FORBIDDEN`           | 403       | 已登录但角色权限不足                  |
| `NOT_FOUND`           | 404       | 资源不存在、已删除或不属于当前租户    |
| `VALIDATION_FAILED`   | 400       | 输入校验失败；`fields` 给出字段级错误 |
| `LIMIT_EXCEEDED`      | 413       | 内容超出长度 / 数量 / 版本上限        |
| `REV_REQUIRED`        | 400       | 写操作缺少 `rev`                      |
| `REV_CONFLICT`        | 409       | 乐观锁冲突，`rev` 与当前值不匹配      |
| `CATEGORY_NAME_TAKEN` | 409       | 同级分类重名                          |
| `CATEGORY_NOT_EMPTY`  | 409       | 分类非空且未指定删除策略              |
| `EMAIL_TAKEN`         | 409       | 邮箱已注册                            |
| `INVALID_CREDENTIALS` | 401       | 登录邮箱或密码错误                    |

列表接口使用游标分页，响应形如 `{ "items": [...], "nextCursor": "..." }`；非法游标返回 `400`。

## 认证与会话

- Auth.js v5 Credentials Provider，JWT 会话：`maxAge` 30 天、`updateAge` 24 小时。
- Cookie 名为 `authjs.session-token`（HTTPS 环境自动使用 `__Secure-` 前缀），`httpOnly`、`sameSite=lax`，生产/HTTPS 下 `secure`。
- 密码使用 bcryptjs cost 12；邮箱统一 `trim + lowercase` 后入库。
- 登录限流：`IP + email`，容量 10 次 / 10 分钟（内存令牌桶，单实例有效）；超限返回 `429` 与 `Retry-After`。
- 注册时依次创建 `User`、`Workspace`、`Membership(owner)`、3 个默认分类并复制 6 条内置模板；任一步失败按逆序补偿，邮箱唯一冲突返回 `409 EMAIL_TAKEN`。

## 接口一览

| 方法   | 路径                                      | 权限                  | 说明                                                                                                   |
| ------ | ----------------------------------------- | --------------------- | ------------------------------------------------------------------------------------------------------ |
| POST   | `/api/v1/auth/register`                   | 公开                  | 注册并创建租户；`201`，设置会话 cookie                                                                 |
| POST   | `/api/v1/auth/login`                      | 公开                  | 登录；返回 `{ user, workspaces, redirectTo }` 并设置 cookie                                            |
| POST   | `/api/v1/auth/logout`                     | 登录                  | `204`，清除会话 cookie                                                                                 |
| GET    | `/api/v1/me`                              | 登录                  | 当前用户、工作区列表、偏好                                                                             |
| PATCH  | `/api/v1/me`                              | 登录                  | 修改昵称、主题 / 字号偏好等资料                                                                        |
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
| GET    | `/api/v1/prompts`                         | 成员（`workspaceId`） | 列表、搜索、分类过滤、排序、游标分页                                                                   |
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

## 关键语义

- **租户隔离**：所有查询都带 `workspaceId`；关联 id 必须属于同一工作区，非成员或跨租户访问一律返回 `404`，不泄露资源是否存在。
- **权限**：owner 可管理成员与工作区设置；editor 可写分类、模板与版本；viewer 只读并可调用复制、编译接口。
- **blocks 与编译**：模板同时维护有序 `blocks` 与 `rawTemplate` 镜像，满足 `parse(render(x)) === x`；重复占位符共享同一值；未知 key 产生 warning。`required` 字段保留以兼容旧数据，但当前 `missing` 恒为 `[]`。
- **乐观锁**：模板与版本快照的写操作都要求 `rev`；不匹配返回 `409 REV_CONFLICT`，不写库。
- **排序**：`sort=updatedAt|copyCount|title|manual`，`order=asc|desc`；重排只写 `sortOrder`，不修改 `rev` 与 `updatedAt`。
- **复制去重与限流**：`contentHash = sha256(normalize(compiledText))`（仅 CRLF→LF 与首尾 trim，不做 Unicode 归一化）；`CopyEvent` 只由 `POST /copies` 写入（「仅复制」不触网）；`clientRequestId` 在同一模板内唯一，outbox 重试回放首次结果不重复计数。去重基准始终是「最新未删除版本（`versionNo` 最大）」的 `contentHash`。
- **版本快照**：`PATCH /versions/:versionId` 只修改该历史快照本身（重算 `compiledText` / `contentHash` / `charCount`），不修改模板 / latest，不生成新版本，也不写 `CopyEvent`；`DELETE` 仅软删除（`deletedAt`），`versionNo` 永不复用；不提供「恢复快照到模板」接口。
- **限额**：模板正文 32 KB、50 个空位、200 个 blocks；编译文本 65,536 字符；未删除版本软上限 200 / 硬上限 500。

## 健康检查

`GET /api/health`（不在 `/api/v1` 下，无需登录）：

- Mongo 正常：`200 {"status":"ok","db":"ok"}`
- Mongo 不可达：`503 {"status":"degraded","db":"down"}`

路由为 `force-dynamic`，连接只在请求内建立，`npm run build` 不需要数据库。
