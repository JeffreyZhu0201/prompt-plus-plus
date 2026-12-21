'use client';

import { useQueryClient } from '@tanstack/react-query';
import { Check, Monitor, Moon, Sun } from 'lucide-react';
import { useEffect, useState } from 'react';

import { apiErrorMessage, apiFetch } from '@/lib/api/client';
import {
  BODY_SIZE_OPTIONS,
  THEME_OPTIONS,
  applyBodySize,
  applyThemeChoice,
  type BodySizeChoice,
  type ThemeChoice,
} from '@/lib/appearance';
import { meQueryOptions } from '@/lib/query/client';

const THEME_ICONS = {
  light: Sun,
  dark: Moon,
  system: Monitor,
} as const;

type AppearanceSettingsProps = {
  initialTheme: ThemeChoice;
  initialBodySize: BodySizeChoice;
};

/** 外观设置（PLAN §2.2 / §7.3 / §7.8）：主题 + 正文字号（仅 body/lead）。 */
export function AppearanceSettings({ initialTheme, initialBodySize }: AppearanceSettingsProps) {
  const queryClient = useQueryClient();
  const [theme, setTheme] = useState<ThemeChoice>(initialTheme);
  const [bodySize, setBodySize] = useState<BodySizeChoice>(initialBodySize);
  const [busy, setBusy] = useState<'theme' | 'bodySize' | null>(null);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');

  // 跟随系统时监听设备外观变化
  useEffect(() => {
    if (theme !== 'system' || typeof window === 'undefined') return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const listener = () => applyThemeChoice('system', { prefersDark: media.matches });
    media.addEventListener('change', listener);
    return () => media.removeEventListener('change', listener);
  }, [theme]);

  async function saveTheme(next: ThemeChoice) {
    if (busy) return;
    setTheme(next);
    applyThemeChoice(next);
    setError('');
    setStatus('');
    setBusy('theme');
    try {
      await apiFetch<unknown>('/api/v1/me', {
        method: 'PATCH',
        body: JSON.stringify({ theme: next }),
      });
      setStatus('已保存主题偏好');
      void queryClient.invalidateQueries({ queryKey: meQueryOptions().queryKey });
    } catch (cause) {
      setError(`主题已在本地生效，但保存到账号失败：${apiErrorMessage(cause)}`);
    } finally {
      setBusy(null);
    }
  }

  async function saveBodySize(next: BodySizeChoice) {
    if (busy) return;
    setBodySize(next);
    applyBodySize(next);
    setError('');
    setStatus('');
    setBusy('bodySize');
    try {
      await apiFetch<unknown>('/api/v1/me', {
        method: 'PATCH',
        body: JSON.stringify({ bodySize: next }),
      });
      setStatus('已保存字号偏好');
      void queryClient.invalidateQueries({ queryKey: meQueryOptions().queryKey });
    } catch (cause) {
      setError(`字号已在本地生效，但保存到账号失败：${apiErrorMessage(cause)}`);
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <header className="settings-header">
        <p className="type-caption settings-kicker">外观</p>
        <h1 id="appearance-title" className="type-title">
          主题与字号
        </h1>
        <p className="type-body settings-lead">
          选择界面明暗与正文字号。选择会立即生效并保存到账号；未登录设备沿用上次保存的偏好。
        </p>
      </header>

      <section className="settings-section" aria-labelledby="theme-title">
        <div className="settings-section__head">
          <h2 id="theme-title" className="type-heading settings-section__title">
            主题
          </h2>
          <p className="type-caption settings-section__hint">默认跟随系统；切换无闪白。</p>
        </div>
        <fieldset className="settings-fieldset">
          <legend className="sr-only">主题</legend>
          <div className="settings-options">
            {THEME_OPTIONS.map((option) => {
              const Icon = THEME_ICONS[option.value];
              const checked = theme === option.value;
              return (
                <label
                  key={option.value}
                  className={`settings-option${checked ? ' settings-option--active' : ''}`}
                >
                  <input
                    type="radio"
                    name="theme"
                    value={option.value}
                    checked={checked}
                    disabled={busy !== null}
                    onChange={() => void saveTheme(option.value)}
                  />
                  <span className="settings-option__icon" aria-hidden="true">
                    <Icon size={16} strokeWidth={1.5} />
                  </span>
                  <span className="settings-option__body">
                    <span className="settings-option__label">{option.label}</span>
                    <span className="settings-option__hint">{option.hint}</span>
                  </span>
                  {checked ? (
                    <Check
                      size={15}
                      strokeWidth={1.5}
                      aria-hidden="true"
                      className="settings-option__check"
                    />
                  ) : null}
                </label>
              );
            })}
          </div>
        </fieldset>
      </section>

      <section className="settings-section" aria-labelledby="body-size-title">
        <div className="settings-section__head">
          <h2 id="body-size-title" className="type-heading settings-section__title">
            正文字号
          </h2>
          <p className="type-caption settings-section__hint">只影响正文与填写态提示词。</p>
        </div>
        <fieldset className="settings-fieldset">
          <legend className="sr-only">正文字号</legend>
          <div className="settings-options">
            {BODY_SIZE_OPTIONS.map((option) => {
              const checked = bodySize === option.value;
              return (
                <label
                  key={option.value}
                  className={`settings-option${checked ? ' settings-option--active' : ''}`}
                >
                  <input
                    type="radio"
                    name="bodySize"
                    value={option.value}
                    checked={checked}
                    disabled={busy !== null}
                    onChange={() => void saveBodySize(option.value)}
                  />
                  <span className="settings-option__body">
                    <span className="settings-option__label">
                      {option.label}
                      <span className="settings-option__size">{option.value}px</span>
                    </span>
                    <span className="settings-option__hint">{option.hint}</span>
                  </span>
                  {checked ? (
                    <Check
                      size={15}
                      strokeWidth={1.5}
                      aria-hidden="true"
                      className="settings-option__check"
                    />
                  ) : null}
                </label>
              );
            })}
          </div>
        </fieldset>
      </section>

      <section className="settings-section settings-preview" aria-labelledby="preview-title">
        <div className="settings-section__head">
          <h2 id="preview-title" className="type-heading settings-section__title">
            预览
          </h2>
        </div>
        <p className="type-lead editor-paragraph">
          你是一位资深编辑。请为新产品写一段面向团队成员的介绍。
        </p>
        <p className="type-body text-muted editor-paragraph">
          正文层级示例：把固定指令留在模板里，把需要变化的部分留成空位。
        </p>
      </section>

      <div className="settings-feedback" aria-live="polite">
        {status ? (
          <p className="settings-status" role="status">
            {status}
          </p>
        ) : null}
        {error ? (
          <p className="form__error" role="alert">
            {error}
          </p>
        ) : null}
      </div>
    </>
  );
}
