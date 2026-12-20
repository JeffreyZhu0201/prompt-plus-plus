import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import './globals.css';

export const metadata: Metadata = {
  title: {
    default: 'Prompt++',
    template: '%s · Prompt++',
  },
  description: '把提示词从一次性聊天记录，变成可复用、可填空、可版本化的资产。',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#F5F3EE' },
    { media: '(prefers-color-scheme: dark)', color: '#161512' },
  ],
};

/**
 * 首帧前写入 data-theme，避免深浅色闪白（PLAN §7.8）。
 * 存储键：pp:theme（light / dark / system；缺省跟随系统）。
 * M0 不引入 next-themes，token 已双主题就绪。
 */
const themeScript = `(function () {
  try {
    var stored = localStorage.getItem('pp:theme');
    var dark =
      stored === 'dark' ||
      ((stored === null || stored === 'system') &&
        window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  } catch (error) {
    document.documentElement.dataset.theme = 'light';
  }
})();`;

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
