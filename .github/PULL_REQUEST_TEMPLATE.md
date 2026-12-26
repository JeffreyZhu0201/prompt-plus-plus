## 变更摘要

<!-- 用 1–3 条说明这个 PR 做了什么、为什么这样做。 -->

-

Closes #

## 变更类型

- [ ] 新功能（feat）
- [ ] 缺陷修复（fix）
- [ ] 重构 / 性能（refactor / perf）
- [ ] 测试 / 文档 / 构建 / CI（test / docs / build / ci）
- [ ] 破坏性变更（请说明迁移方式）

## 验证方式

- [ ] `npm run typecheck`
- [ ] `npm run lint`
- [ ] `npm run format:check`
- [ ] `npm test`
- [ ] `npm run build`（涉及路由、依赖、首屏 chunk 时必填）
- [ ] 涉及 UI 时已在本机 `npm run dev` 手动验证（浅色 / 深色 / 键盘路径）

<!-- 补充实际执行的命令、结果或截图；未能执行的验证请明确说明原因。 -->

## 自查清单

- [ ] 未提交 `.env`、密钥、证书、备份等敏感文件
- [ ] API / 数据模型变更已同步 zod schema、服务层、索引或迁移脚本和 `docs/API.md`
- [ ] 新增或修改的行为有对应单元 / 集成测试
- [ ] 用户可见文案使用中文，沿用现有设计 token 与无障碍约定
- [ ] 行为或命令变更已更新 README / CONTRIBUTING / RUNBOOK
- [ ] 没有无关的格式化或重构混入本 PR
