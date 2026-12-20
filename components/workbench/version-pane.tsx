/**
 * 第 4 列：版本存档（静态占位）。
 * 首行常驻 latest（当前模板，无 versionNo）；其下为快照行。
 * 版本预览、删除与复制次数统计在 M3 接入。
 */
export function VersionPane() {
  return (
    <section className="workbench__column" aria-label="版本存档">
      <div className="column-header">
        <span className="column-header__title">版本</span>
        <span className="column-header__spacer" />
        <span className="column-header__meta">12 次复制</span>
      </div>

      <div className="column-body column-body--list">
        <ul className="list">
          <li className="latest-row latest-row--selected" aria-current="true">
            <span className="latest-row__badge">latest</span>
            <span className="latest-row__label">当前模板</span>
            <span className="latest-row__time">今天 09:28</span>
          </li>

          <li className="version-row">
            <div className="version-row__head">
              <span className="version-row__no">V12</span>
              <span className="version-row__time">今天 14:02</span>
            </div>
            <p className="version-row__summary">面向独立开发者的产品介绍，语气克制、先结论。</p>
            <p className="version-row__meta">812 字符 · 3 小时前</p>
          </li>

          <li className="version-row">
            <div className="version-row__head">
              <span className="version-row__no">V11</span>
              <span className="version-row__time">昨天 18:20</span>
            </div>
            <p className="version-row__summary">周报：本周进展、风险与需要支持，各三点。</p>
            <p className="version-row__meta">764 字符 · 昨天</p>
          </li>

          <li className="version-row">
            <div className="version-row__head">
              <span className="version-row__no">V10</span>
              <span className="version-row__time">12-15 11:40</span>
            </div>
            <p className="version-row__summary">初版结构与语气约束，面向运营团队。</p>
            <p className="version-row__meta">731 字符 · 12-15</p>
          </li>
        </ul>
      </div>
    </section>
  );
}
