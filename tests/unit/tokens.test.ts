import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const tokens = readFileSync(new URL('../../styles/tokens.css', import.meta.url), 'utf8');

describe('design tokens (PLAN §7.2–§7.5)', () => {
  it('defines the light paper and ink palette', () => {
    for (const value of [
      '--paper-050: #f5f3ee;',
      '--paper-000: #fbfaf7;',
      '--paper-100: #edeae3;',
      '--paper-200: #e3dfd6;',
      '--line: #dad5ca;',
      '--line-strong: #c4beb1;',
      '--ink-900: #2a2823;',
      '--ink-500: #6f6b62;',
      '--accent-500: #5c6b70;',
      '--accent-050: #e9eeee;',
    ]) {
      expect(tokens).toContain(value);
    }
  });

  it('defines a complete dark palette under [data-theme="dark"]', () => {
    expect(tokens).toContain("[data-theme='dark']");
    for (const value of [
      '--paper-050: #161512;',
      '--paper-000: #1d1b17;',
      '--paper-100: #24221d;',
      '--paper-200: #2c2a24;',
      '--line: #33302a;',
      '--line-strong: #4a463d;',
      '--ink-900: #e9e4d8;',
      '--ink-500: #a39d90;',
      '--accent-500: #93aaa9;',
      '--accent-050: #26302e;',
    ]) {
      expect(tokens).toContain(value);
    }
  });

  it('defines the 4px spacing scale, radii, motion and font stacks', () => {
    expect(tokens).toContain('--space-1: 4px;');
    expect(tokens).toContain('--space-9: 96px;');
    expect(tokens).toContain('--radius-xs: 2px;');
    expect(tokens).toContain('--radius-chip: 4px;');
    expect(tokens).toContain('--radius-pill: 999px;');
    expect(tokens).toContain('--dur-1: 120ms;');
    expect(tokens).toContain('--dur-2: 180ms;');
    expect(tokens).toContain('--dur-3: 240ms;');
    expect(tokens).toContain('--ease: cubic-bezier(0.2, 0, 0.2, 1);');
    expect(tokens).toContain("--font-serif: 'Noto Serif SC', 'Songti SC', 'SimSun', serif;");
    expect(tokens).toContain(
      "--font-sans: 'Noto Sans SC', 'PingFang SC', 'Microsoft YaHei', sans-serif;",
    );
    expect(tokens).toContain(
      "--font-mono: 'JetBrains Mono', 'SFMono-Regular', Consolas, monospace;",
    );
  });

  it('defines the four-column layout and 116px first-content top', () => {
    expect(tokens).toContain('--topbar-h: 48px;');
    expect(tokens).toContain('--column-header-h: 44px;');
    expect(tokens).toContain('--column-pad-y: 24px;');
    expect(tokens).toContain(
      '--content-top: calc(var(--topbar-h) + var(--column-header-h) + var(--column-pad-y));',
    );
    expect(tokens).toContain('--col-1-w: 240px;');
    expect(tokens).toContain('--col-2-w: 320px;');
    expect(tokens).toContain('--col-3-min: 520px;');
    expect(tokens).toContain('--col-4-w: 340px;');
    expect(tokens).toContain('--col-1-w: 216px;');
    expect(tokens).toContain('--col-4-w: 320px;');
  });
});
