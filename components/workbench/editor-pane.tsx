import { ActionBar } from './action-bar';
import { ModeSwitch } from './mode-switch';

/**
 * 第 3 列：详情 / 编辑器（静态占位）。
 * 编辑模式开关只切换视觉状态；自动保存、校验与 CodeMirror 在 M2/M3 接入。
 */
export function EditorPane() {
  return (
    <section className="workbench__column" aria-label="编辑区">
      <div className="column-header">
        <span className="column-header__title">编辑区</span>
        <span className="column-header__spacer" />
        <ModeSwitch />
      </div>

      <div className="column-body column-body--editor">
        <article className="editor-doc">
          <div className="editor-heading">
            <h1 className="type-title editor-title">周报生成</h1>
            <p className="type-caption editor-subtitle">
              更新于今天 09:28 · 已复制 12 次 · M0 静态占位
            </p>
          </div>

          <div className="editor-text">
            <p className="editor-paragraph">
              你是资深的团队管理者与写作顾问。请根据下面的信息，为
              <span className="blank-inline">产品名称</span>
              撰写一份面向
              <span className="blank-inline">目标受众</span>
              的周报。
            </p>
            <p className="editor-paragraph">
              语气：克制、具体、不堆砌形容词。结构：本周进展、风险与需要支持、下周计划。每部分不超过三点。
            </p>
            <div className="blank-block" aria-hidden="true">
              <span className="blank-block__label">补充素材</span>
              <span className="blank-block__hint">粘贴会议速记或关键数字（占位，不保存）</span>
            </div>
            <p className="editor-paragraph">
              输出格式：Markdown 列表；先结论后细节；不编造未提供的数据。
            </p>
          </div>
        </article>
      </div>

      <ActionBar />
    </section>
  );
}
