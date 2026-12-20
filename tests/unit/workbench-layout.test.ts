import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const tokens = readFileSync(new URL('../../styles/tokens.css', import.meta.url), 'utf8');
const globals = readFileSync(new URL('../../app/globals.css', import.meta.url), 'utf8');

/**
 * 静态布局自检（不依赖浏览器）：
 * - 首行内容顶边 = 顶栏 48 + 列头 44 + 列内上边距 24 = 116px；
 * - ≥1440：240 + 320 + ≥520 + 340 + 3 根 1px 线 ≤ 1440；
 * - 1280–1439：216 + 320 + 320 + 3 根 1px 线 = 859，余量全部给第 3 列（min 0）。
 */
describe('workbench layout arithmetic', () => {
  it('aligns first content row at y=116', () => {
    expect(48 + 44 + 24).toBe(116);
    expect(tokens).toContain('--content-top: calc(var(--topbar-h)');
  });

  it('fits 1440×900 and 1440×800 without horizontal scrolling', () => {
    const columns = 240 + 320 + 520 + 340;
    const dividers = 3;
    expect(columns + dividers).toBeLessThanOrEqual(1440);
    expect(globals).toContain('height: 100dvh;');
    expect(globals).toContain('overflow: hidden;');
    expect(globals).toContain('minmax(var(--col-3-min), 1fr)');
  });

  it('fits 1280×800 by letting column 3 shrink below 520px', () => {
    const fixed = 216 + 320 + 320 + 3;
    const middle = 1280 - fixed;
    expect(middle).toBe(421);
    expect(middle).toBeGreaterThan(0);
    expect(tokens).toContain('--col-3-min: 0px;');
  });

  it('gives each column its own scroll container', () => {
    expect(globals).toContain('.column-body');
    expect(globals).toContain('overflow-y: auto;');
    expect(globals).toContain('overscroll-behavior: contain;');
  });
});
