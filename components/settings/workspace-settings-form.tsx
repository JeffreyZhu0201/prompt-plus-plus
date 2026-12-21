'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';

import { apiErrorMessage, apiFetch, apiFieldErrors } from '@/lib/api/client';
import { LIMITS } from '@/lib/limits';

type WorkspaceSettingsFormProps = {
  workspace: { id: string; name: string; slug: string; plan: string };
  memberCount: number;
};

/** 工作区设置（PLAN §2.2）：MVP 仅改名与查看 slug；成员管理为只读占位。 */
export function WorkspaceSettingsForm({ workspace, memberCount }: WorkspaceSettingsFormProps) {
  const router = useRouter();
  const [name, setName] = useState(workspace.name);
  const [savedName, setSavedName] = useState(workspace.name);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');

  async function saveName(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError('');
    setStatus('');
    const next = name.trim();
    if (!next) {
      setError('工作区名称不能为空');
      return;
    }
    if (next === savedName) {
      setStatus('名称未变化');
      return;
    }
    setBusy(true);
    try {
      await apiFetch<unknown>(`/api/v1/workspaces/${workspace.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ name: next }),
      });
      setName(next);
      setSavedName(next);
      setStatus('已保存工作区名称');
      router.refresh();
    } catch (cause) {
      const fields = apiFieldErrors(cause);
      setError(fields.name ?? apiErrorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <header className="settings-header">
        <p className="type-caption settings-kicker">工作区</p>
        <h1 id="workspace-settings-title" className="type-title">
          工作区设置
        </h1>
        <p className="type-body settings-lead">
          修改工作区名称；分类、模板与成员数据彼此隔离，不会影响其他工作区。
        </p>
      </header>

      <section className="settings-section" aria-labelledby="workspace-basic-title">
        <div className="settings-section__head">
          <h2 id="workspace-basic-title" className="type-heading settings-section__title">
            基本信息
          </h2>
        </div>
        <form className="form settings-form" onSubmit={saveName} noValidate>
          <div className="field">
            <label className="field__label" htmlFor="workspace-name">
              工作区名称
            </label>
            <input
              id="workspace-name"
              className="input"
              type="text"
              maxLength={LIMITS.workspaceName}
              value={name}
              aria-invalid={Boolean(error)}
              onChange={(event) => setName(event.target.value)}
            />
            <p className="field__hint">最多 {LIMITS.workspaceName} 个字符。</p>
            {error ? (
              <p className="field__error" role="alert">
                {error}
              </p>
            ) : null}
          </div>
          <div className="field">
            <span className="field__label">工作区标识（slug）</span>
            <p className="settings-value type-mono">{workspace.slug}</p>
            <p className="field__hint">出现在工作台地址 `/w/{workspace.slug}` 中，暂不支持修改。</p>
          </div>
          <div className="field">
            <span className="field__label">当前方案</span>
            <p className="settings-value">{workspace.plan === 'pro' ? 'Pro' : 'Free'}</p>
          </div>
          <div className="settings-actions">
            <button type="submit" className="btn-line" disabled={busy}>
              {busy ? '保存中…' : '保存名称'}
            </button>
            <span className="settings-status" role="status" aria-live="polite">
              {status}
            </span>
          </div>
        </form>
      </section>

      <section className="settings-section" aria-labelledby="workspace-members-title">
        <div className="settings-section__head">
          <h2 id="workspace-members-title" className="type-heading settings-section__title">
            成员
          </h2>
          <p className="type-caption settings-section__hint">
            成员邀请与角色管理将在后续版本提供。
          </p>
        </div>
        <p className="settings-value type-body">当前成员数：{memberCount}</p>
      </section>
    </>
  );
}
