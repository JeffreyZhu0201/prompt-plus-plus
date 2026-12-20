'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';

type LoginFormProps = {
  nextPath: string;
};

export function LoginForm({ nextPath }: LoginFormProps) {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);

    try {
      const response = await fetch('/api/v1/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const payload = (await response.json().catch(() => null)) as {
        redirectTo?: string;
        error?: { message?: string };
      } | null;

      if (!response.ok) {
        const retryAfter = response.headers.get('retry-after');
        setError(
          (payload?.error?.message ?? '登录失败，请稍后重试') +
            (response.status === 429 && retryAfter ? `（${retryAfter} 秒后重试）` : ''),
        );
        return;
      }

      router.push(nextPath !== '/' ? nextPath : (payload?.redirectTo ?? '/'));
      router.refresh();
    } catch {
      setError('网络异常，请稍后重试');
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="auth-section" aria-labelledby="login-title">
      <header className="auth-heading">
        <p className="type-caption">继续你的提示词工作台</p>
        <h1 id="login-title" className="type-title">
          登录
        </h1>
      </header>

      <form className="auth-form" onSubmit={handleSubmit} noValidate>
        <div className="auth-field">
          <label htmlFor="login-email">邮箱</label>
          <input
            id="login-email"
            className="auth-input"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            required
          />
        </div>

        <div className="auth-field">
          <label htmlFor="login-password">密码</label>
          <input
            id="login-password"
            className="auth-input"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
          />
        </div>

        {error ? (
          <p className="auth-error type-label" role="alert">
            {error}
          </p>
        ) : null}

        <div className="auth-actions">
          <button type="submit" className="btn-pill" disabled={pending}>
            {pending ? '登录中…' : '登录'}
          </button>
          <Link
            href={nextPath !== '/' ? `/register?next=${encodeURIComponent(nextPath)}` : '/register'}
            className="auth-switch type-label"
          >
            还没有账号？注册
          </Link>
        </div>
      </form>
    </section>
  );
}
