'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';

type RegisterFormProps = {
  nextPath: string;
};

export function RegisterForm({ nextPath }: RegisterFormProps) {
  const router = useRouter();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);

    try {
      const response = await fetch('/api/v1/auth/register', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name, email, password }),
      });
      const payload = (await response.json().catch(() => null)) as {
        workspace?: { slug?: string };
        error?: { message?: string; fields?: Record<string, string> };
      } | null;

      if (!response.ok) {
        const fieldMessage = payload?.error?.fields
          ? Object.values(payload.error.fields)[0]
          : undefined;
        setError(fieldMessage ?? payload?.error?.message ?? '注册失败，请稍后重试');
        return;
      }

      const slug = payload?.workspace?.slug;
      router.push(nextPath !== '/' ? nextPath : slug ? `/w/${slug}` : '/');
      router.refresh();
    } catch {
      setError('网络异常，请稍后重试');
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="auth-section" aria-labelledby="register-title">
      <header className="auth-heading">
        <p className="type-caption">注册后自动创建你的个人空间</p>
        <h1 id="register-title" className="type-title">
          创建账号
        </h1>
      </header>

      <form className="auth-form" onSubmit={handleSubmit} noValidate>
        <div className="auth-field">
          <label htmlFor="register-name">昵称</label>
          <input
            id="register-name"
            className="auth-input"
            type="text"
            autoComplete="nickname"
            maxLength={40}
            value={name}
            onChange={(event) => setName(event.target.value)}
            required
          />
        </div>

        <div className="auth-field">
          <label htmlFor="register-email">邮箱</label>
          <input
            id="register-email"
            className="auth-input"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            required
          />
        </div>

        <div className="auth-field">
          <label htmlFor="register-password">密码</label>
          <input
            id="register-password"
            className="auth-input"
            type="password"
            autoComplete="new-password"
            minLength={10}
            maxLength={128}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
          />
          <p className="auth-hint type-caption">至少 10 个字符。</p>
        </div>

        {error ? (
          <p className="auth-error type-label" role="alert">
            {error}
          </p>
        ) : null}

        <div className="auth-actions">
          <button type="submit" className="btn-pill" disabled={pending}>
            {pending ? '创建中…' : '创建账号'}
          </button>
          <Link
            href={nextPath !== '/' ? `/login?next=${encodeURIComponent(nextPath)}` : '/login'}
            className="auth-switch type-label"
          >
            已有账号？登录
          </Link>
        </div>
      </form>
    </section>
  );
}
