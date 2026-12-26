# 安全策略

## 支持的版本

只有 `main` 分支上的最新提交（以及基于它发布的最近一个 tag）接收安全修复。旧 tag 不再单独维护。

## 报告漏洞

**请不要通过公开 Issue、PR 或 Discussion 报告安全漏洞。**

请使用 GitHub 的私密漏洞报告：

1. 打开仓库的 **Security** → **Advisories** → **Report a vulnerability**；
2. 或直接访问 <https://github.com/JeffreyZhu0201/prompt-plus-plus/security/advisories/new> 选择本仓库；
3. 说明受影响的提交 / 版本、复现步骤、影响范围与可能的修复建议，并附上脱敏后的证据。

维护者会尽快确认收到报告，并在修复发布后与你协调公开披露。请给修复与部署留出合理时间，不要在修复前公开细节。

## 报告时请注意

- 不要附带真实用户的邮箱、密码、会话 cookie、`.env` / `.env.prod` 内容、TLS 私钥或备份文件；
- 如怀疑凭据已泄露，请同时轮换 `AUTH_SECRET`、MongoDB 账号密码以及受影响用户密码；
- 部署相关问题（TLS、防火墙、nginx、备份）可先参考 [docs/RUNBOOK.md](../docs/RUNBOOK.md) 的安全清单。

## 范围

以下问题属于本仓库的安全范围：

- 认证绕过、会话伪造或密码重置逻辑缺陷；
- 跨租户数据泄露（读取 / 修改其他 workspace 的分类、模板、版本或复制记录）；
- 权限提升（viewer / editor / owner 越权）；
- API 注入、XSS、CSRF、SSRF、限流绕过等应用层漏洞；
- 部署配置（Dockerfile、compose、nginx、备份脚本）导致的敏感信息暴露或远程代码执行。

以下通常不在范围内：

- 未开启 HTTPS 的本地开发环境；
- 需要已获得管理员权限或物理访问才能利用的问题；
- 第三方依赖本身的已知漏洞——请优先向上游报告，同时欢迎告知我们以便及时升级；
- 社会工程或钓鱼攻击。
