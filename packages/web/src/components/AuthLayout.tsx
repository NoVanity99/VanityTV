import type { ReactNode } from 'react';

/** Centered single-column layout shared by the pre-sign-in screens. */
export function AuthLayout({ title, subtitle, children }: { title: string; subtitle?: ReactNode; children: ReactNode }) {
  return (
    <main className="auth">
      <div className="auth-panel">
        <div className="wordmark" aria-label="VanityTV">
          Vanity<span>TV</span>
        </div>
        <h1>{title}</h1>
        {subtitle ? <p className="auth-subtitle">{subtitle}</p> : null}
        {children}
      </div>
    </main>
  );
}
