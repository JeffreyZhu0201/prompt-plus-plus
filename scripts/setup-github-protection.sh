#!/usr/bin/env bash
# 为仓库 main 分支配置 GitHub Ruleset（幂等）：
#   - 禁止删除分支、禁止强推（non-fast-forward）、要求线性历史
#   - 必须通过 Pull Request，只允许 Squash merge（0 个必需审批，适配单人维护）
#   - 必须通过的 CI 状态检查
#
# 用法：
#   sh scripts/setup-github-protection.sh [owner/repo]
# 依赖：已登录且具备仓库管理权限的 GitHub CLI（gh auth status）。

set -euo pipefail

if ! command -v gh >/dev/null 2>&1; then
  echo "错误：未找到 gh CLI，请先安装并执行 gh auth login。" >&2
  exit 1
fi

REPO="${1:-}"
if [ -z "$REPO" ]; then
  REPO="$(gh repo view --json nameWithOwner -q .nameWithOwner)"
fi

PAYLOAD="$(cat <<'JSON'
{
  "name": "protect-main",
  "target": "branch",
  "enforcement": "active",
  "conditions": {
    "ref_name": {
      "include": ["~DEFAULT_BRANCH"],
      "exclude": []
    }
  },
  "rules": [
    { "type": "deletion" },
    { "type": "non_fast_forward" },
    { "type": "required_linear_history" },
    {
      "type": "pull_request",
      "parameters": {
        "required_approving_review_count": 0,
        "dismiss_stale_reviews_on_push": true,
        "require_code_owner_review": false,
        "require_last_push_approval": false,
        "required_review_thread_resolution": false,
        "allowed_merge_methods": ["squash"]
      }
    },
    {
      "type": "required_status_checks",
      "parameters": {
        "strict_required_status_checks_policy": true,
        "do_not_enforce_on_create": false,
        "required_status_checks": [
          { "context": "Typecheck, lint, format, test, build" },
          { "context": "M1 end-to-end verification" }
        ]
      }
    }
  ]
}
JSON
)"

EXISTING_ID="$(gh api "repos/${REPO}/rulesets" --jq '.[] | select(.name == "protect-main") | .id' | head -n 1 || true)"

if [ -n "${EXISTING_ID}" ]; then
  gh api --method PUT "repos/${REPO}/rulesets/${EXISTING_ID}" --input - <<<"${PAYLOAD}" >/dev/null
  echo "已更新 Ruleset protect-main（${REPO}）。如尚未创建 CodeQL 工作流，可先等待其首次运行成功再把 Analyze (javascript-typescript) 加入 required_status_checks。"
else
  gh api --method POST "repos/${REPO}/rulesets" --input - <<<"${PAYLOAD}" >/dev/null
  echo "已创建 Ruleset protect-main（${REPO}）。"
fi
