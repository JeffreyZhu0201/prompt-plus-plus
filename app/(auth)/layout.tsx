import Link from 'next/link';
import type { ReactNode } from 'react';

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <main className="auth-shell">
      <div className="auth-panel">
        <Link href="/" className="auth-brand type-heading">
          Prompt++
        </Link>
        {children}
      </div>
    </main>
  );
}
