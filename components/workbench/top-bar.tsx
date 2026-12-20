import { LogoutButton } from './logout-button';
import { ThemeToggle } from './theme-toggle';

type TopBarProps = {
  workspaceSlug: string;
};

export function TopBar({ workspaceSlug }: TopBarProps) {
  return (
    <header className="workbench__topbar topbar" aria-label="工作台顶栏">
      <span className="topbar__brand type-heading">Prompt++</span>
      <span className="topbar__crumb type-label">/ {workspaceSlug}</span>
      <span className="topbar__spacer" />

      <button
        type="button"
        className="topbar__search"
        title="全局搜索（M2 接入，⌘K）"
        aria-label="全局搜索，M2 接入"
      >
        <span>搜索模板与分类</span>
        <span className="topbar__search-key">⌘K</span>
      </button>

      <ThemeToggle />
      <LogoutButton />
      <span className="topbar__avatar" aria-hidden="true">
        P
      </span>
    </header>
  );
}
