import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const tokensCss = readFileSync(new URL('../../styles/tokens.css', import.meta.url), 'utf8');
const globalsCss = readFileSync(new URL('../../app/globals.css', import.meta.url), 'utf8');

type Palette = Record<string, string>;

function parseVars(block: string): Palette {
  const vars: Palette = {};
  for (const match of block.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/gi)) {
    vars[match[1]] = match[2].trim();
  }
  return vars;
}

function blockAfter(selector: string): Palette {
  const index = tokensCss.indexOf(selector);
  if (index < 0) throw new Error(`missing selector ${selector}`);
  const open = tokensCss.indexOf('{', index);
  let depth = 0;
  for (let i = open; i < tokensCss.length; i += 1) {
    if (tokensCss[i] === '{') depth += 1;
    if (tokensCss[i] === '}') {
      depth -= 1;
      if (depth === 0) return parseVars(tokensCss.slice(open, i));
    }
  }
  throw new Error(`unclosed block ${selector}`);
}

function resolveColor(vars: Palette, name: string, seen = new Set<string>()): string {
  const value = vars[name];
  if (!value) throw new Error(`missing token ${name}`);
  const alias = /^var\((--[a-z0-9-]+)\)$/i.exec(value);
  if (alias) {
    if (seen.has(alias[1])) throw new Error(`cycle at ${name}`);
    seen.add(alias[1]);
    return resolveColor(vars, alias[1], seen);
  }
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value);
  if (!hex) throw new Error(`non-hex token ${name}=${value}`);
  const raw = hex[1];
  return (raw.length === 6 ? raw : raw.replace(/(.)/g, '$1$1')).toLowerCase();
}

function luminance(hex: string): number {
  const channels = [0, 2, 4].map(
    (offset) => Number.parseInt(hex.slice(offset, offset + 2), 16) / 255,
  );
  const [r, g, b] = channels.map((value) =>
    value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const light = blockAfter(':root {');
const dark = blockAfter("[data-theme='dark'] {");

describe('M4 对比度审计（PLAN §7.2 / §7.8：正文 ≥4.5:1，辅助 ≥3:1）', () => {
  it.each([
    ['light', light],
    ['dark', dark],
  ])('%s: main text meets 4.5:1 on paper surfaces', (_name, palette) => {
    for (const surface of ['--paper-050', '--paper-000', '--paper-100']) {
      const bg = resolveColor(palette, surface);
      for (const text of ['--ink-900', '--ink-700']) {
        const ratio = contrast(resolveColor(palette, text), bg);
        expect(ratio, `${text} on ${surface} = ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it.each([
    ['light', light],
    ['dark', dark],
  ])('%s: secondary / status / focus colors meet 3:1 or 4.5:1', (_name, palette) => {
    for (const surface of ['--paper-050', '--paper-000', '--paper-100']) {
      const bg = resolveColor(palette, surface);
      const ink500 = contrast(resolveColor(palette, '--ink-500'), bg);
      expect(ink500, `ink-500 on ${surface}`).toBeGreaterThanOrEqual(3);
      for (const status of ['--danger', '--warn', '--success']) {
        const ratio = contrast(resolveColor(palette, status), bg);
        expect(ratio, `${status} on ${surface} = ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(3);
      }
      const focus = contrast(resolveColor(palette, '--focus-ring'), bg);
      expect(focus, `focus-ring on ${surface} = ${focus.toFixed(2)}`).toBeGreaterThanOrEqual(3);
    }
    const softText = contrast(
      resolveColor(palette, '--accent-soft-text'),
      resolveColor(palette, '--accent-050'),
    );
    expect(
      softText,
      `accent-soft-text on accent-050 = ${softText.toFixed(2)}`,
    ).toBeGreaterThanOrEqual(4.5);
    const placeholder = contrast(
      resolveColor(palette, '--ink-400'),
      resolveColor(palette, '--paper-000'),
    );
    expect(placeholder).toBeGreaterThanOrEqual(3);
  });

  it('does not use pure black/white in the token palette', () => {
    expect(tokensCss).not.toMatch(/#fff(?:fff)?\b/i);
    expect(tokensCss).not.toMatch(/#000(?:000)?\b/i);
  });
});

describe('M4 无障碍静态约束', () => {
  it('keeps a visible focus ring and reduced-motion rules', () => {
    expect(globalsCss).toMatch(/:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--focus-ring\)/);
    expect(globalsCss).toContain('@media (prefers-reduced-motion: reduce)');
    expect(globalsCss).toContain('.sr-only');
    expect(globalsCss).toContain('.skip-link');
    expect(tokensCss).toContain('--focus-ring: var(--accent-500);');
  });

  it('does not remove outlines from interactive focus-visible selectors', () => {
    const focusVisibleBlocks = globalsCss.match(/[^{}]*:focus-visible[^{}]*\{[^}]*\}/g) ?? [];
    expect(focusVisibleBlocks.length).toBeGreaterThan(0);
    for (const block of focusVisibleBlocks) {
      expect(block).not.toMatch(/outline:\s*none/);
    }
  });
});
