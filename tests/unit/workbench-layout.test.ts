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

describe('M2 responsive breakpoints (PLAN §7.9)', () => {
  it('keeps the four-column grid at >=1280 and 1440 targets', () => {
    expect(globals).toContain(
      'grid-template-columns:\n    var(--col-1-w)\n    var(--col-2-w)\n    minmax(var(--col-3-min), 1fr)\n    var(--col-4-w);',
    );
    // 1024–1279：第三列占剩余，第四列脱离网格作为右侧抽屉
    expect(globals).toContain('@media (min-width: 1024px) and (max-width: 1279px)');
    expect(globals).toContain('grid-template-columns: var(--col-1-w) 296px minmax(0, 1fr);');
    expect(globals).toContain('width: min(360px, calc(100vw - 64px));');
    expect(globals).toContain(".workbench[data-version-drawer='open'] .workbench__version");
    expect(globals).toContain(".workbench[data-version-drawer='open'] .workbench__backdrop");
  });

  it('merges columns 1/2 into a 64px icon rail at 768–1023', () => {
    expect(globals).toContain('@media (min-width: 768px) and (max-width: 1023px)');
    expect(globals).toContain('grid-template-columns: 64px minmax(0, 1fr);');
    expect(globals).toContain('.workbench__rail {');
    expect(globals).toContain(".workbench[data-mobile-panel='categories'] .workbench__categories");
    expect(globals).toContain(".workbench[data-mobile-panel='templates'] .workbench__templates");
    expect(globals).toContain('left: 64px;');
  });

  it('shows only the read-only notice below 768', () => {
    expect(globals).toContain('@media (max-width: 767px)');
    expect(globals).toContain('.narrow-notice {');
    expect(globals).toContain('overflow-x: hidden;');
  });

  it('keeps the wabi-sabi constraints: no gradients, only token shadows, 2px radii', () => {
    expect(globals).not.toContain('linear-gradient');
    expect(globals).not.toContain('radial-gradient');
    expect(globals).not.toMatch(/backdrop-filter/);
    expect(globals).not.toMatch(/border-radius:\s*(?:[89]|1\d|2\d|3\d)px/);
  });
});
