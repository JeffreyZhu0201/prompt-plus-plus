'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';

import { apiErrorMessage, apiFetch, apiFieldErrors } from '@/lib/api/client';

type ProfileSettingsProps = {
  initialName: string;
  email: string;
};

/** 个人资料（PLAN §2.2）：昵称、修改密码、退出登录。 */
export function ProfileSettings({ initialName, email }: ProfileSettingsProps) {
  const router = useRouter();
  const [name, setName] = useState(initialName);
  const [savedName, setSavedName] = useState(initialName);
  const [nameBusy, setNameBusy] = useState(false);
  const [nameStatus, setNameStatus] = useState('');
  const [nameError, setNameError] = useState('');

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordStatus, setPasswordStatus] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const [logoutBusy, setLogoutBusy] = useState(false);

  async function saveName(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (nameBusy) return;
    const next = name.trim();
    setNameError('');
    setNameStatus('');
    if (!next) {
      setNameError('昵称不能为空');
      return;
    }
    if (next === savedName) {
      setNameStatus('昵称未变化');
      return;
    }
    setNameBusy(true);
    try {
      await apiFetch<unknown>('/api/v1/me', {
        method: 'PATCH',
        body: JSON.stringify({ name: next }),
      });
      setName(next);
      setSavedName(next);
      setNameStatus('已保存昵称');
      router.refresh();
    } catch (cause) {
      const fields = apiFieldErrors(cause);
      setNameError(fields.name ?? apiErrorMessage(cause));
    } finally {
      setNameBusy(false);
    }
  }

  async function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (passwordBusy) return;
    setPasswordError('');
    setPasswordStatus('');
    setFieldErrors({});

    const errors: Record<string, string> = {};
    if (!currentPassword) errors.currentPassword = '请输入当前密码';
    if (Array.from(newPassword).length < 10) errors.newPassword = '新密码至少 10 个字符';
    if (newPassword && newPassword !== confirmPassword) {
      errors.confirmPassword = '两次输入的新密码不一致';
    }
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }

    setPasswordBusy(true);
    try {
      await apiFetch<void>('/api/v1/me/password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPasswordStatus('密码已更新，下次登录请使用新密码');
    } catch (cause) {
      const fields = apiFieldErrors(cause);
      if (Object.keys(fields).length > 0) setFieldErrors(fields);
      else setPasswordError(apiErrorMessage(cause));
    } finally {
      setPasswordBusy(false);
    }
  }

  async function logout() {
    if (logoutBusy) return;
    setLogoutBusy(true);
    try {
      await apiFetch<unknown>('/api/v1/auth/logout', { method: 'POST' });
    } catch {
      // 会话可能已过期，仍回到登录页
    } finally {
      setLogoutBusy(false);
      router.push('/login');
      router.refresh();
    }
  }

  return (
    <>
      <header className="settings-header">
        <p className="type-caption settings-kicker">账号</p>
        <h1 id="profile-title" className="type-title">
          个人资料
        </h1>
        <p className="type-body settings-lead">管理昵称、登录邮箱与密码。</p>
      </header>

      <section className="settings-section" aria-labelledby="profile-basic-title">
        <div className="settings-section__head">
          <h2 id="profile-basic-title" className="type-heading settings-section__title">
            基本信息
          </h2>
        </div>
        <form className="form settings-form" onSubmit={saveName} noValidate>
          <div className="field">
            <label className="field__label" htmlFor="profile-email">
              登录邮箱
            </label>
            <input
              id="profile-email"
              className="input"
              type="email"
              value={email}
              readOnly
              aria-readonly="true"
            />
            <p className="field__hint">邮箱暂不支持修改。</p>
          </div>
          <div className="field">
            <label className="field__label" htmlFor="profile-name">
              昵称
            </label>
            <input
              id="profile-name"
              className="input"
              type="text"
              autoComplete="nickname"
              maxLength={40}
              value={name}
              aria-invalid={Boolean(nameError)}
              onChange={(event) => setName(event.target.value)}
            />
            {nameError ? (
              <p className="field__error" role="alert">
                {nameError}
              </p>
            ) : null}
          </div>
          <div className="settings-actions">
            <button type="submit" className="btn-line" disabled={nameBusy}>
              {nameBusy ? '保存中…' : '保存昵称'}
            </button>
            <span className="settings-status" role="status" aria-live="polite">
              {nameStatus}
            </span>
          </div>
        </form>
      </section>

      <section className="settings-section" aria-labelledby="profile-password-title">
        <div className="settings-section__head">
          <h2 id="profile-password-title" className="type-heading settings-section__title">
            修改密码
          </h2>
          <p className="type-caption settings-section__hint">至少 10 个字符，允许任意字符。</p>
        </div>
        <form className="form settings-form" onSubmit={changePassword} noValidate>
          <div className="field">
            <label className="field__label" htmlFor="profile-current-password">
              当前密码
            </label>
            <input
              id="profile-current-password"
              className="input"
              type="password"
              autoComplete="current-password"
              value={currentPassword}
              aria-invalid={Boolean(fieldErrors.currentPassword)}
              onChange={(event) => setCurrentPassword(event.target.value)}
            />
            {fieldErrors.currentPassword ? (
              <p className="field__error" role="alert">
                {fieldErrors.currentPassword}
              </p>
            ) : null}
          </div>
          <div className="field">
            <label className="field__label" htmlFor="profile-new-password">
              新密码
            </label>
            <input
              id="profile-new-password"
              className="input"
              type="password"
              autoComplete="new-password"
              minLength={10}
              maxLength={128}
              value={newPassword}
              aria-invalid={Boolean(fieldErrors.newPassword)}
              onChange={(event) => setNewPassword(event.target.value)}
            />
            {fieldErrors.newPassword ? (
              <p className="field__error" role="alert">
                {fieldErrors.newPassword}
              </p>
            ) : null}
          </div>
          <div className="field">
            <label className="field__label" htmlFor="profile-confirm-password">
              确认新密码
            </label>
            <input
              id="profile-confirm-password"
              className="input"
              type="password"
              autoComplete="new-password"
              maxLength={128}
              value={confirmPassword}
              aria-invalid={Boolean(fieldErrors.confirmPassword)}
              onChange={(event) => setConfirmPassword(event.target.value)}
            />
            {fieldErrors.confirmPassword ? (
              <p className="field__error" role="alert">
                {fieldErrors.confirmPassword}
              </p>
            ) : null}
          </div>
          {passwordError ? (
            <p className="form__error" role="alert">
              {passwordError}
            </p>
          ) : null}
          <div className="settings-actions">
            <button type="submit" className="btn-line" disabled={passwordBusy}>
              {passwordBusy ? '更新中…' : '更新密码'}
            </button>
            <span className="settings-status" role="status" aria-live="polite">
              {passwordStatus}
            </span>
          </div>
        </form>
      </section>

      <section className="settings-section" aria-labelledby="profile-session-title">
        <div className="settings-section__head">
          <h2 id="profile-session-title" className="type-heading settings-section__title">
            会话
          </h2>
          <p className="type-caption settings-section__hint">
            退出后需要重新登录；本机草稿仍保留在浏览器。
          </p>
        </div>
        <div className="settings-actions">
          <button
            type="button"
            className="btn-line"
            onClick={() => void logout()}
            disabled={logoutBusy}
          >
            {logoutBusy ? '退出中…' : '退出登录'}
          </button>
        </div>
      </section>
    </>
  );
}
