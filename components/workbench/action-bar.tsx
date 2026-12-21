/**
 * 第 3 列底部操作条（PLAN §3.5.1）。
 * M2 不实现复制/存档：按钮保留完整视觉规格并禁用，tooltip 说明 M3 接入。
 */
export function ActionBar() {
  return (
    <div className="action-bar" role="group" aria-label="复制操作（M3 接入）">
      <span className="action-bar__tip" title="M3 接入：仅复制编译后的文本，不建档">
        <button type="button" className="btn-line" disabled aria-disabled="true">
          仅复制
        </button>
      </span>
      <span className="action-bar__tip" title="M3 接入：保存模板并建档复制">
        <button type="button" className="btn-pill" disabled aria-disabled="true">
          存档并复制
        </button>
      </span>
    </div>
  );
}
