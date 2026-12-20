type CategoryRailProps = {
  first?: boolean;
};

/**
 * 第 1 列：分类目录（静态占位）。
 * 分类 CRUD、拖拽与 ⋯ 菜单在 M2 接入。
 */
export function CategoryRail({ first = false }: CategoryRailProps) {
  return (
    <section
      className={first ? 'workbench__column workbench__column--first' : 'workbench__column'}
      aria-label="分类目录"
    >
      <div className="column-header">
        <span className="column-header__title">分类</span>
        <span className="column-header__spacer" />
        <button
          type="button"
          className="icon-btn"
          title="新建分类（M2 接入）"
          aria-label="新建分类"
        >
          ＋
        </button>
      </div>

      <div className="column-body column-body--list">
        <ul className="list">
          <li className="list-row tree-row list-row--selected" aria-current="true">
            <span className="tree-row__label list-row__title">我的模板</span>
            <span className="tree-row__count">12</span>
          </li>
          <li className="list-row tree-row tree-row--depth-1">
            <span className="tree-row__label list-row__title">写作</span>
            <span className="tree-row__count">5</span>
          </li>
          <li className="list-row tree-row tree-row--depth-1">
            <span className="tree-row__label list-row__title">工作</span>
            <span className="tree-row__count">7</span>
          </li>
        </ul>

        <button type="button" className="ghost-btn tree-add" title="新建分类（M2 接入）">
          <span aria-hidden="true">＋</span>
          新建分类
        </button>
      </div>
    </section>
  );
}
