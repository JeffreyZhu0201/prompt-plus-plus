import { CategoryRail } from './category-rail';
import { EditorPane } from './editor-pane';
import { TemplateList } from './template-list';
import { TopBar } from './top-bar';
import { VersionPane } from './version-pane';

type WorkbenchShellProps = {
  workspaceSlug: string;
};

/**
 * 四栏工作台骨架（PLAN §3.2 / §7.5）。
 *
 * 1440+：240 / 320 / minmax(520px, 1fr) / 340
 * 1280–1439：216 / 320 / minmax(0, 1fr) / 320
 * 四列各自滚动；整页不滚动；列间仅 1px 细线。
 * 首行内容顶边 = 顶栏 48 + 列头 44 + 列内上边距 24 = 116px。
 */
export function WorkbenchShell({ workspaceSlug }: WorkbenchShellProps) {
  return (
    <div className="workbench">
      <TopBar workspaceSlug={workspaceSlug} />
      <CategoryRail first />
      <TemplateList />
      <EditorPane />
      <VersionPane />
    </div>
  );
}
