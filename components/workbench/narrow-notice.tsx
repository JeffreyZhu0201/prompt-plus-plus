import Link from 'next/link';

/**
 * <768 只读提示（PLAN §7.9）：MVP 不做移动端编辑。
 * 默认隐藏；仅在窄于 768px 的视口通过 CSS 显示。
 */
export function NarrowNotice({ workspaceSlug }: { workspaceSlug: string }) {
  return (
    <main className="narrow-notice" aria-labelledby="narrow-title">
      <p className="type-heading narrow-notice__brand">Prompt++</p>
      <h1 id="narrow-title" className="type-title">
        请在桌面端编辑
      </h1>
      <p className="type-body narrow-notice__text">
        工作台需要至少 768px 宽的窗口。当前窗口较窄，仅提供只读提示；请在桌面端登录后查看并填写 /w/
        {workspaceSlug} 的模板。
      </p>
      <div className="narrow-notice__actions">
        <Link href="/" className="btn-line">
          返回首页
        </Link>
        <Link href="/login" className="btn-pill">
          去登录
        </Link>
      </div>
    </main>
  );
}
