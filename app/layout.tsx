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
 * 首帧前写入 data-theme 与 data-body-size，避免深浅色/字号闪动（PLAN §7.8 / §7.3）。
 * 存储键：`pp:theme`（light / dark / system；缺省跟随系统）、`pp:bodySize`（13 / 14 / 16）。
 * 与 `lib/appearance.ts` 的 firstFrameThemeScript 保持一致；不引入 next-themes。
 */
const themeScript = `(function () {
  try {
    var stored = localStorage.getItem('pp:theme');
    var dark =
      stored === 'dark' ||
      ((stored === null || stored === 'system') &&
        window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    var bodySize = localStorage.getItem('pp:bodySize');
    document.documentElement.dataset.bodySize =
      bodySize === '13' || bodySize === '16' ? bodySize : '14';
  } catch (error) {
    document.documentElement.dataset.theme = 'light';
    document.documentElement.dataset.bodySize = '14';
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
