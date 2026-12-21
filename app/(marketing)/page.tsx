import Link from 'next/link';
import { redirect } from 'next/navigation';

import { getSessionUser } from '@/lib/auth/session';
import { listWorkspacesForUser } from '@/lib/services/workspaces';

export const dynamic = 'force-dynamic';

export default async function MarketingPage() {
  // 已登录：直接回到个人/首个工作区（PLAN §2.2）
  const user = await getSessionUser();
  if (user) {
    const workspaces = await listWorkspacesForUser(user.id);
    if (workspaces[0]) redirect(`/w/${workspaces[0].slug}`);
  }

  return (
    <main className="min-h-dvh bg-[var(--paper-050)] px-6 py-24 text-[var(--ink-900)]">
      <div className="mx-auto flex w-full max-w-[720px] flex-col gap-12">
        <header className="flex flex-col gap-6">
          <p className="type-caption text-[var(--ink-500)]">PROMPT++ · 提示词工作台</p>
          <h1 className="type-display max-w-[560px] pb-1">
            把提示词从一次性聊天记录，变成可复用、可填空、可版本化的资产。
          </h1>
          <p className="type-lead max-w-[560px] text-[var(--ink-700)]">
            固定指令留在模板里，具体内容留空位。非专业用户只需填空，专业用户维护结构与版本；每一次「存档并复制」都留下可追溯的快照。
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <Link href="/login" className="btn-pill">
              进入工作台
            </Link>
            <span className="type-caption text-[var(--ink-500)]">登录或注册后自动创建个人空间</span>
          </div>
        </header>

        <div className="marketing-rule" />

        <section className="marketing-points" aria-label="产品支点">
          <div className="marketing-point">
            <h2 className="marketing-point__title">模板化</h2>
            <p className="marketing-point__text">
              角色、任务、约束与输出格式，写成可维护的固定指令，而不是每次重写。
            </p>
          </div>
          <div className="marketing-point">
            <h2 className="marketing-point__title">填空化</h2>
            <p className="marketing-point__text">
              产品名、受众、语气等变量留在空位里；打开模板，填几个空位即可用。
            </p>
          </div>
          <div className="marketing-point">
            <h2 className="marketing-point__title">版本化</h2>
            <p className="marketing-point__text">
              「存档并复制」产生不可变快照；相同内容按哈希去重，只累计使用次数。
            </p>
          </div>
        </section>

        <footer className="flex flex-wrap items-center justify-between gap-4 border-t border-[var(--line)] pt-6">
          <span className="type-caption text-[var(--ink-500)]">
            Prompt++ · 扁平化日式侘寂 · 纸色与 1px 线
          </span>
          <span className="type-mono text-[var(--ink-400)]">zh-CN</span>
        </footer>
      </div>
    </main>
  );
}
