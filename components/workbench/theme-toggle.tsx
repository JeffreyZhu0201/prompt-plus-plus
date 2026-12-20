'use client';

import { useEffect, useState } from 'react';

type Theme = 'light' | 'dark';

function resolvedTheme(): Theme {
  if (typeof document === 'undefined') return 'light';
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
}

/**
 * M0 的极简主题切换：只写 data-theme 与 localStorage（键 pp:theme），
 * 不引入 next-themes。M4 的外观设置页会复用同一存储键。
 */
export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>('light');

  useEffect(() => {
    setTheme(resolvedTheme());
  }, []);

  function toggleTheme() {
    const next: Theme = theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem('pp:theme', next);
    } catch {
      // 隐私模式禁用存储时，仅本次会话生效
    }
    setTheme(next);
  }

  const label = theme === 'dark' ? '切换到浅色' : '切换到深色';

  return (
    <button
      type="button"
      className="topbar__action"
      onClick={toggleTheme}
      aria-label={label}
      title={label}
    >
      {theme === 'dark' ? '浅色' : '深色'}
    </button>
  );
}
