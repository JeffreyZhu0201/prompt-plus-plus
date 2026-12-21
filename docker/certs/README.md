# TLS 证书挂载目录

`docker/nginx.conf` 期望以下文件（由宿主机挂载到容器 `/etc/nginx/certs`）：

- `fullchain.pem`：服务器证书 + 中间证书链
- `privkey.pem`：私钥（`chmod 600`）

请勿把真实证书与私钥提交到仓库（`.gitignore` 已忽略 `docker/certs/*`，仅保留本说明与 `.gitkeep`）。

- 生产：使用 Let's Encrypt（certbot）或已有正式证书，更新后执行 `docker compose -f compose.prod.yml --env-file .env.prod exec nginx nginx -s reload`。
- 本地验证：`npm run verify:prod` 在缺失证书时会生成 2 天期自签证书（仅用于本机验证）。

详见 `docs/RUNBOOK.md` 的「TLS 证书」章节。
