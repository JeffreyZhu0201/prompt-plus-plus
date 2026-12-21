// @vitest-environment jsdom
import { readFileSync } from 'node:fs';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
}));

import { Dialog, DialogContent } from '@/components/ui/dialog';
import { AppearanceSettings } from '@/components/settings/appearance-settings';
import { ProfileSettings } from '@/components/settings/profile-settings';
import {
  applyBodySize,
  applyThemeChoice,
  readStoredBodySize,
  readStoredTheme,
  resolveTheme,
} from '@/lib/appearance';

function mockMatchMedia() {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

beforeEach(() => {
  window.localStorage.clear();
  document.documentElement.removeAttribute('data-theme');
  document.documentElement.removeAttribute('data-body-size');
  mockMatchMedia();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('外观偏好的首帧与持久化（PLAN §7.8 / §7.3）', () => {
  it('resolves light / dark / system and keeps localStorage in sync', () => {
    expect(resolveTheme('system', false)).toBe('light');
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('dark', false)).toBe('dark');

    expect(applyThemeChoice('dark')).toBe('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(readStoredTheme()).toBe('dark');

    applyThemeChoice('system', { prefersDark: true });
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(readStoredTheme()).toBe('system');

    applyBodySize(16);
    expect(document.documentElement.dataset.bodySize).toBe('16');
    expect(readStoredBodySize()).toBe(16);
    applyBodySize(14);
    expect(document.documentElement.dataset.bodySize).toBe('14');
  });

  it('first-frame script applies theme and body size before paint', () => {
    const layout = readFileSync(`${process.cwd()}/app/layout.tsx`, 'utf8');
    expect(layout).toContain("localStorage.getItem('pp:theme')");
    expect(layout).toContain("localStorage.getItem('pp:bodySize')");
    expect(layout).toContain("dataset.theme = dark ? 'dark' : 'light'");
    expect(layout).toContain('dataset.bodySize =');
    expect(layout).toContain('dangerouslySetInnerHTML');
  });

  it('AppearanceSettings applies changes immediately and PATCHes /api/v1/me', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => {
      return new Response(JSON.stringify({ user: { id: 'u1' } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(
      <QueryClientProvider client={client}>
        <AppearanceSettings initialTheme="light" initialBodySize={14} />
      </QueryClientProvider>,
    );

    const darkRadio = screen.getByRole('radio', { name: /深色/ });
    fireEvent.click(darkRadio);
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(window.localStorage.getItem('pp:theme')).toBe('dark');
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/v1/me');
    expect(JSON.parse((fetchMock.mock.calls[0]?.[1] as RequestInit).body as string)).toEqual({
      theme: 'dark',
    });

    const sizeRadio = screen.getByRole('radio', { name: /舒展/ });
    fireEvent.click(sizeRadio);
    expect(document.documentElement.dataset.bodySize).toBe('16');
    expect(window.localStorage.getItem('pp:bodySize')).toBe('16');
    expect(await screen.findByText('已保存字号偏好')).toBeTruthy();
  });
});

describe('ProfileSettings accessible forms', () => {
  it('labels every input and blocks mismatched password confirmation', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    render(<ProfileSettings initialName="甲" email="jia@example.com" />);

    expect(screen.getByLabelText('昵称')).toBeTruthy();
    expect(screen.getByLabelText('登录邮箱')).toBeTruthy();
    expect(screen.getByLabelText('当前密码')).toBeTruthy();
    expect(screen.getByLabelText('新密码')).toBeTruthy();
    expect(screen.getByLabelText('确认新密码')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('当前密码'), { target: { value: 'old-password' } });
    fireEvent.change(screen.getByLabelText('新密码'), { target: { value: 'new-password-1' } });
    fireEvent.change(screen.getByLabelText('确认新密码'), { target: { value: 'new-password-2' } });
    fireEvent.submit(screen.getByLabelText('确认新密码').closest('form')!);

    expect(screen.getByRole('alert').textContent).toContain('两次输入的新密码不一致');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('Dialog 可访问性（Radix）', () => {
  it('exposes a named modal dialog and closes on Escape', () => {
    const onOpenChange = vi.fn();
    render(
      <Dialog open onOpenChange={onOpenChange}>
        <DialogContent title="测试弹窗" description="弹窗说明">
          <input aria-label="示例输入" />
        </DialogContent>
      </Dialog>,
    );
    const dialog = screen.getByRole('dialog', { name: '测试弹窗' });
    expect(dialog).toBeTruthy();
    expect(screen.getByText('弹窗说明')).toBeTruthy();
    expect(screen.getByLabelText('示例输入')).toBeTruthy();
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
