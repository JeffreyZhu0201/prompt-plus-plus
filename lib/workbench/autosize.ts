/**
 * 行内编辑器的自动尺寸估算（PLAN §6.5 / 2026-12-22 优化）：
 * - 宽度随最长行增长，达到 maxWidth 后换行；
 * - 高度按换行后的视觉行数增长，元素在文档流内占位，不覆盖相邻文字。
 *
 * 浏览器中组件会用隐藏镜像元素实测字体宽度并覆盖估算值；
 * jsdom 下无法测量布局，以本纯函数的结果作为可断言的确定性回退。
 */
export type AutoSizeOptions = {
  charWidth?: number;
  lineHeight?: number;
  paddingX?: number;
  paddingY?: number;
  minWidth?: number;
  minHeight?: number;
  maxWidth?: number;
};

export type AutoSizeResult = { width: number; height: number; lines: number };

export const AUTO_SIZE_DEFAULTS = {
  charWidth: 14,
  lineHeight: 28,
  paddingX: 8,
  paddingY: 8,
  minWidth: 48,
  minHeight: 28,
  maxWidth: 520,
} as const;

export function estimateAutoSize(text: string, options: AutoSizeOptions = {}): AutoSizeResult {
  const charWidth = options.charWidth ?? AUTO_SIZE_DEFAULTS.charWidth;
  const lineHeight = options.lineHeight ?? AUTO_SIZE_DEFAULTS.lineHeight;
  const paddingX = options.paddingX ?? AUTO_SIZE_DEFAULTS.paddingX;
  const paddingY = options.paddingY ?? AUTO_SIZE_DEFAULTS.paddingY;
  const minWidth = options.minWidth ?? AUTO_SIZE_DEFAULTS.minWidth;
  const minHeight = options.minHeight ?? AUTO_SIZE_DEFAULTS.minHeight;
  const maxWidth = options.maxWidth ?? AUTO_SIZE_DEFAULTS.maxWidth;

  const hardLines = text.length > 0 ? text.split('\n') : [''];
  const longest = hardLines.reduce((max, line) => Math.max(max, Array.from(line).length), 0);
  const naturalWidth = longest * charWidth + paddingX;
  const width = Math.max(minWidth, Math.min(maxWidth, Math.ceil(naturalWidth)));
  const usableWidth = Math.max(charWidth, width - paddingX);
  const charsPerLine = Math.max(1, Math.floor(usableWidth / charWidth));

  let visualLines = 0;
  for (const line of hardLines) {
    const length = Array.from(line).length;
    visualLines += Math.max(1, Math.ceil(length / charsPerLine));
  }

  const height = Math.max(minHeight, Math.ceil(visualLines * lineHeight + paddingY));
  return { width, height, lines: visualLines };
}
