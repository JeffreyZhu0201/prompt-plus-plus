# Prompt++ 运维手册（RUNBOOK）

适用版本：M4（`compose.prod.yml` 生产拓扑）。规划依据见 [PLAN.md](../PLAN.md) §8。

## 1. 生产拓扑

```
Browser ──▶ nginx (80/443, TLS) ──▶ app (Next.js standalone, 内部 3000) ──▶ mongo (内部 27017)
```

- 仅 `nginx` 对宿主机暴露 `80/443`；`app` 只 `expose: 3000`，`mongo` 不发布端口（仅 compose 内网可达）。
- 数据持久化：`mongo_data` 命名卷（`/data/db`）。
- 配置挂载：`docker/nginx.conf`、`docker/certs`（只读）、`docker/mongo-init.sh`（首次初始化只读）。
- 生产镜像：`docker/Dockerfile` 多阶段构建 → `.next/standalone`，以非 root 用户 `nextjs` 运行；`app` 无开发源码挂载。
- 健康检查：`app` 调 `/api/health`（Mongo 正常 200，不可达 503）；`mongo` 用 `mongosh ping`；`nginx` 用 `nginx -t`。
- 日志：`json-file` 驱动，单文件 10 MB、保留 3 个（每个服务）。
- 重启策略：`unless-stopped`。

## 2. 首次上线

### 2.1 前置

- 一台安装 Docker Engine + Docker Compose v2 的 Linux 主机；域名 A/AAAA 记录指向主机。
- 防火墙只开放 80/443（以及你的 SSH 端口）；不要公开 27017、3000。
- 本机具备 `openssl`、`curl`（用于证书与验收脚本）。

### 2.2 准备环境变量

```bash
cp .env.prod.example .env.prod
# 编辑 .env.prod：
#   APP_URL=https://prompt.example.com
#   AUTH_SECRET=$(openssl rand -base64 48)
#   MONGO_ROOT_PASSWORD=...（长随机串，避免单引号）
#   MONGO_APP_PASSWORD=...（长随机串，避免单引号）
chmod 600 .env.prod
```

`.env.prod` 已被 `.gitignore` 忽略，**不要提交**。`AUTH_SECRET` 轮换会使所有会话立即失效。

### 2.3 TLS 证书（两条路径）

证书挂载目录 `docker/certs/`，nginx 读取：

- `docker/certs/fullchain.pem`（证书 + 中间链）
- `docker/certs/privkey.pem`（私钥，`chmod 600`）

**路径 A：Let's Encrypt（certbot，推荐）**

1. 先让 nginx 启动并响应 ACME HTTP-01 挑战。若使用 webroot，需把宿主机的 `/var/www/certbot` 以只读方式挂到 nginx 容器（可选修改 `compose.prod.yml` 的 `nginx.volumes`）：
   ```yaml
   - ./docker/acme:/var/www/certbot:ro
   ```
   首次签发可用 `certbot certonly --standalone`（临时占用 80 端口）或 DNS-01：
   ```bash
   sudo certbot certonly --standalone -d prompt.example.com
   ```
2. 把签发结果软链/复制到挂载目录（注意 certbot 的 `live/` 是软链，需复制真实文件或挂载整个 `/etc/letsencrypt`）：
   ```bash
   sudo cp -L /etc/letsencrypt/live/prompt.example.com/fullchain.pem docker/certs/fullchain.pem
   sudo cp -L /etc/letsencrypt/live/prompt.example.com/privkey.pem   docker/certs/privkey.pem
   sudo chown "$(id -u):$(id -g)" docker/certs/fullchain.pem docker/certs/privkey.pem
   chmod 600 docker/certs/privkey.pem
   ```
3. 续期（证书有效期 90 天）：certbot 自带 systemd timer/cron 续期后，追加 deploy hook：
   ```bash
   # /etc/letsencrypt/renewal-hooks/deploy/promptpp.sh
   #!/bin/sh
   set -eu
   SRC=/etc/letsencrypt/live/prompt.example.com
   DST=/opt/prompt-plus-plus/docker/certs
   cp -L "$SRC/fullchain.pem" "$DST/fullchain.pem"
   cp -L "$SRC/privkey.pem"   "$DST/privkey.pem"
   chmod 600 "$DST/privkey.pem"
   cd /opt/prompt-plus-plus
   docker compose -f compose.prod.yml --env-file .env.prod exec -T nginx nginx -s reload
   ```
   手动验证续期：`sudo certbot renew --dry-run`。

**路径 B：已有正式证书 / 云厂商证书**

直接把证书链与私钥放到 `docker/certs/fullchain.pem`、`docker/certs/privkey.pem`，更新后执行：

```bash
docker compose -f compose.prod.yml --env-file .env.prod exec nginx nginx -s reload
```

**本地/验收用自签证书（仅测试）**

`npm run verify:prod` 在 `docker/certs` 缺少证书时会用 `openssl` 生成 2 天期自签证书（`CN=localhost`），并自动忽略校验（`curl -k`）。**不要**把自签证书用于生产。

### 2.4 构建并启动

```bash
docker compose -f compose.prod.yml --env-file .env.prod up -d --build
# 查看状态 / 健康
docker compose -f compose.prod.yml --env-file .env.prod ps
```

首次启动后初始化数据（生产镜像只含运行时，使用 `tools` profile 的 builder 镜像执行脚本）：

```bash
# 1) 索引（幂等；生产 autoIndex=false，必须显式创建）
docker compose -f compose.prod.yml --env-file .env.prod --profile tools run --rm tools
# 2) 迁移（baseline 等）
docker compose -f compose.prod.yml --env-file .env.prod --profile tools run --rm tools npm run migrate
# 3) 可选：写入演示工作区（新注册用户已自动获得 6 条内置模板，无需 seed）
docker compose -f compose.prod.yml --env-file .env.prod --profile tools run --rm tools npm run db:seed
```

> `tools` 默认命令是 `npm run db:indexes`；重复执行幂等。

### 2.5 一键验收

```bash
npm run verify:prod
```

脚本依次检查：`compose config` → 构建启动 → `https://<host>/api/health` 返回 200 → HTTP 访问返回 301 且跳转到 `https://` → `docker compose stop mongo` 后 `/api/health` 返回 503 → `start mongo` 后恢复 200。
默认访问 `https://localhost`；若域名/端口不同可覆盖：

```bash
HTTPS_URL=https://prompt.example.com HTTP_URL=http://prompt.example.com STRICT_TLS=1 npm run verify:prod
```

失败时脚本会打印 `app/nginx/mongo` 最近日志。验证结束后自动停止/启动 mongo，栈保持运行；停止栈：

```bash
docker compose -f compose.prod.yml --env-file .env.prod down
```

## 3. 日常运维

### 3.1 常用命令

```bash
C="docker compose -f compose.prod.yml --env-file .env.prod"
$C ps
$C logs -f --tail=100 app
$C logs -f --tail=100 nginx
$C logs -f --tail=100 mongo
$C restart app
$C up -d --build app        # 仅重建 app
$C exec nginx nginx -t      # 校验 nginx 配置
$C exec nginx nginx -s reload
curl -fsS https://prompt.example.com/api/health
```

日志位置：`docker compose logs`（`json-file`，单文件 ≤10 MB × 3；宿主机默认在 `/var/lib/docker/containers/<id>/*-json.log`）。若接入集中日志，可在 compose 里增加 logging driver。

### 3.2 发布 / 回滚

**发布前**：备份（见 §4）→ 运行 `npm run typecheck && npm run lint && npm run format:check && npm test` → 构建。

```bash
git pull
C="docker compose -f compose.prod.yml --env-file .env.prod"
$C --profile tools run --rm tools npm run migrate
$C up -d --build
$C ps
curl -fsS https://prompt.example.com/api/health
```

**回滚（代码/镜像）**：

```bash
git checkout <上一版本 commit 或 tag>
$C up -d --build app
# 若已维护镜像 tag，可改为回退 tag 后 up -d --no-deps app
```

**回滚（数据）**：迁移只做向前兼容；若数据被破坏，使用最近备份恢复（§4.2），恢复前先备份当前库（即使已损坏，保留现场便于排查）。

### 3.3 健康与监控

- 最小监控：`GET https://<host>/api/health` 期望 200（内容 `{"status":"ok","db":"ok"}`）；非 200 / 容器重启 / 5xx 比例告警。
- `app` 容器 healthcheck 每 30s 访问本机 `/api/health`（1s 超时，失败 503）。
- 建议把 `verify:prod` 的 503/200 逻辑用于 uptime 监控（如 Uptime Kuma 加一条 HTTP 检查）。
- 关注：磁盘（`df -h`、`docker system df`）、Mongo 数据卷增长、`json-file` 日志占用。

### 3.4 限流说明

- 登录限流：`IP + email`，10 次 / 10 分钟；超限 429 + `Retry-After`。
- 「存档并复制」按用户 20 次 / 分钟；超限 429 + `Retry-After`（前端冷却倒计时）。
- 当前为**进程内内存桶**：`restart app` 会清零；**仅单实例有效**。若横向扩多实例，需替换为 Redis 等共享存储（PLAN 已知取舍）。
- 反向代理后 `getClientIp` 依赖 `X-Forwarded-For`；请确保只有 nginx 能访问 app，nginx 会覆盖该头为真实客户端地址。

## 4. 备份与恢复

备份脚本：`scripts/backup.sh`（`npm run backup`）

- 默认通过 `compose.prod.yml` 在 `mongo` 容器内执行：
  `mongodump --gzip --archive` → `./backups/promptpp-<UTC时间戳>.archive.gz`，并生成 `.sha256`。
- 保留最近 `BACKUP_KEEP` 份（默认 7），自动清理更旧备份及校验文件。
- `MONGODB_URI` 模式：设置环境变量后使用本机 `mongodump`（需 MongoDB Database Tools）。

**每日定时备份（示例 crontab，03:00）**：

```cron
0 3 * * * cd /opt/prompt-plus-plus && /usr/bin/env sh scripts/backup.sh >> /var/log/promptpp-backup.log 2>&1
```

建议定期把 `./backups/*.archive.gz` 与 `.sha256` 同步到异地对象存储（`aws s3 sync` / `rclone` 等）；备份目录已在 `.gitignore` 中，**不要提交**。

恢复：`scripts/restore.sh`（**必须显式带 `--yes`**，使用 `mongorestore --drop` 覆盖目标库同名集合）

```bash
sh scripts/restore.sh backups/promptpp-20260101-030000.archive.gz --yes
# 或 MONGODB_URI 模式（本机 mongorestore）
MONGODB_URI='mongodb://root:...@127.0.0.1:27017/?authSource=admin' \
  sh scripts/restore.sh backups/promptpp-...archive.gz --yes
```

脚本会先校验 `.sha256`（若存在），恢复后建议执行 `$C exec app` 无法直接校验时用 `$C --profile tools run --rm tools` 或直接访问健康检查与页面。

**恢复演练**（备份 → 清空业务集合 → 恢复 → 核对每个集合文档数）：

```bash
# 危险：会清空业务集合后再恢复；请在演练环境执行，并带 --yes 确认
sh scripts/verify-backup-drill.sh --yes
# 等价：npm run backup:drill -- --yes
```

演练产物保留在 `./backups/drill-<时间戳>/` 便于复核；清空采用逐集合 `deleteMany({})`（保留 `promptpp` 库内的应用账号），恢复走与生产相同的 `restore.sh --drop`。

## 5. 故障排查

| 现象                                   | 排查顺序                                                                                                                                                                                                                                          |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `https://…` 打不开 / 证书错误          | `docker compose ... ps` 看 nginx 是否 running；`docker compose ... logs nginx`；`docker compose ... exec nginx nginx -t`；确认 `docker/certs/fullchain.pem` 与 `privkey.pem` 存在且权限可读；域名是否指向本机、80/443 是否被防火墙放行            |
| HTTP 不跳转 HTTPS                      | 检查 `docker/nginx.conf` 是否挂载进 `/etc/nginx/conf.d/default.conf`；`nginx -s reload`；确认访问的是 80 端口                                                                                                                                     |
| 全站 502 Bad Gateway                   | `app` 未就绪或崩溃：`docker compose ... ps`、`logs app`；检查 `.env.prod` 中 `AUTH_SECRET`/`APP_URL` 是否缺失；`/api/health` 是否 200                                                                                                             |
| `/api/health` 返回 503 `{"db":"down"}` | `mongo` 容器是否运行/healthy：`logs mongo`；`MONGO_APP_PASSWORD` 是否与首次初始化一致（改 `.env.prod` 不会更新已有数据卷里的用户，需用 root 改密或 `db.changeUserPassword`）；`mongo_data` 卷是否可写/磁盘是否满；应用账号是否有 `readWrite` 权限 |
| `/api/health` 突然不恢复 200           | Mongo 恢复后 app 会在下一次请求重连（mongoose 全局缓存）；仍失败则 `restart app`；检查 Mongo 是否仍在启动/磁盘满                                                                                                                                  |
| 登录全部 401/被登出                    | `AUTH_SECRET` 被修改或缺失（轮换会吊销全部 JWT）；`APP_URL` 与外部访问协议不一致（`https` 才会用 `__Secure-` cookie）；确认 nginx 传递 `X-Forwarded-Proto`                                                                                        |
| 登录 429 / 复制 429                    | 属于限流：等待 `Retry-After` 秒。登录按 IP+邮箱 10 次/10 分钟；复制按用户 20 次/分钟。重启 app 会清空内存桶；攻击/压测时检查 nginx 日志与 `X-Forwarded-For`                                                                                       |
| 请求 413                               | 编译后文本超过 65,536 字符、模板正文超 32,768、或 nginx `client_max_body_size`（1m）；按提示精简内容或调整指标                                                                                                                                    |
| 数据「消失」                           | 是否访问了不同 workspace / 账号；模板软删除后不可在工作台恢复但版本仍在；检查 `workspaces.slug` 与 `templates.deletedAt`；必要时从备份恢复                                                                                                        |
| 备份失败                               | 默认模式要求 mongo 容器正在运行且 `.env.prod` 存在；`exec` 报 `mongodump: not found` 时确认镜像为 `mongo:7.0`（自带 tools）；`MONGODB_URI` 模式需安装 MongoDB Database Tools                                                                      |
| 恢复报认证失败                         | compose 模式用容器内 root（`MONGO_INITDB_ROOT_PASSWORD`）；`MONGODB_URI` 模式需带 `authSource=admin` 的 root 或具备恢复权限的账号                                                                                                                 |
| 镜像构建失败                           | 确认 `public/` 存在、`package-lock.json` 与 `package.json` 同步；`docker compose ... build --no-cache app`；查看 `docker build` 输出                                                                                                              |
| 页面样式/JS 丢失（404 `_next`）        | 确认 runner 阶段已复制 `.next/static` 与 `public`；重新 `up -d --build`                                                                                                                                                                           |
| 磁盘报警                               | 清理旧镜像 `docker image prune`、旧日志（compose 已轮转）、旧备份（按保留策略）；Mongo 数据增长见 §6                                                                                                                                              |

**5xx 通用定位**：`logs app` 中查 `status=5xx` 与 `code`；先看 `/api/health` 区分「Mongo 不可达（503）」与「应用异常（500）」。不要记录敏感信息（密码、完整提示词正文）到日志。

## 6. MongoDB 容量与维护

- 单节点、无副本集（PLAN §8.1）：数据全部在 `mongo_data` 卷；备份是唯一灾备手段。
- 容量估算：`docker compose -f compose.prod.yml --env-file .env.prod exec -T mongo sh -c 'mongosh --quiet -u root -p "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin promptpp --eval "db.stats()"'`，或查看各集合：
  `db.getCollectionNames().map(c => [c, db[c].countDocuments(), db[c].stats().size])`。
- 主要增长来源：`promptversions`（每次内容变化产生不可变快照，每模板软上限 200 / 硬上限 500）与 `copyevents`（去重不会新建版本，但每次复制仍写事件）。定期清理不用的模板与版本可释放空间，但 MongoDB 不会立即把磁盘文件还给系统。
- `--wiredTigerCacheSizeGB 0.5`（`compose.prod.yml`）适合 2 GB 内存在的小型部署；更大内存可按 50% 内存调整。
- 数据卷迁移/扩容：先在旧主机备份 → 新主机恢复（`restore.sh`）；不要直接拷贝运行中的 WiredTiger 文件。
- 索引由 `npm run db:indexes` 显式建立（生产 `autoIndex: false`）；发布后若索引缺失，先跑 tools profile。
- 监控 `db.serverStatus().mem` / `db.stats().dataSize` 与宿主机磁盘；磁盘使用率 ≥80% 时提前扩容或归档。

## 7. 安全清单

- 不提交 `.env.prod`、证书私钥、`backups/`、本地自签证书（`.gitignore` 已配置）。
- 生产使用 HTTPS；HSTS/`X-Content-Type-Options`/`X-Frame-Options`/`Referrer-Policy` 已由 nginx 添加。
- `app` 以非 root `nextjs` 运行，`mongo`/`nginx` 启用 `no-new-privileges`。
- 仅暴露 80/443；定期 `docker compose ... ps` 确认 mongo 无发布端口。
- 定期轮换 `MONGO_APP_PASSWORD`（更新库内用户与 `.env.prod` 后重启 app）与 `AUTH_SECRET`（会使全部会话失效）。
