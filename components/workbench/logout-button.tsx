'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

export function LogoutButton() {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  async function handleLogout() {
    setPending(true);
    try {
      await fetch('/api/v1/auth/logout', { method: 'POST' });
    } finally {
      router.push('/login');
      router.refresh();
    }
  }

  return (
    <button
      type="button"
      className="ghost-btn"
      onClick={handleLogout}
      disabled={pending}
      title="退出登录"
    >
      {pending ? '退出中…' : '退出'}
    </button>
  );
}
