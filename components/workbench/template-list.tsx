/**
 * 第 2 列：模板列表（静态占位）。
 * 搜索、排序、范围切换与新建在 M2 接入。
 */
export function TemplateList() {
  return (
    <section className="workbench__column" aria-label="模板列表">
      <div className="column-header">
        <span className="column-header__title">模板</span>
        <span className="column-header__spacer" />
        <button
          type="button"
          className="icon-btn"
          title="新建模板（M2 接入）"
          aria-label="新建模板"
        >
          ＋
        </button>
      </div>

      <div className="column-body column-body--list">
        <ul className="list">
          <li className="list-row list-row--selected" aria-current="true">
            <span className="list-row__title">周报生成</span>
            <span className="list-row__meta">今天 · 复制 12 次</span>
          </li>
          <li className="list-row">
            <span className="list-row__title">商品文案</span>
            <span className="list-row__meta">昨天 · 复制 8 次</span>
          </li>
          <li className="list-row">
            <span className="list-row__title">邮件润色</span>
            <span className="list-row__meta">12-16 · 复制 5 次</span>
          </li>
          <li className="list-row">
            <span className="list-row__title">会议纪要</span>
            <span className="list-row__meta">12-15 · 复制 3 次</span>
          </li>
        </ul>

        <button type="button" className="ghost-btn tree-add" title="新建模板（M2 接入）">
          <span aria-hidden="true">＋</span>
          新建模板
        </button>
      </div>
    </section>
  );
}
