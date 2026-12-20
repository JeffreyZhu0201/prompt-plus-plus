/**
 * 第 3 列底部操作条（PLAN §3.5.1）：右对齐，间距 12px。
 * 次按钮「仅复制」在左（40px / 2px 圆角 / 线框）；
 * 主按钮「存档并复制」在最右（40px / 999px 胶囊）。
 * M0 仅视觉占位，M3 接入剪贴板与建档。
 */
export function ActionBar() {
  return (
    <div className="action-bar" aria-label="复制操作">
      <button type="button" className="btn-line" title="M3 接入：只写剪贴板，不建档">
        仅复制
      </button>
      <button type="button" className="btn-pill" title="M3 接入：保存模板并建档复制">
        存档并复制
      </button>
    </div>
  );
}
