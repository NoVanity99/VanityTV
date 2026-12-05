import { Component, type ReactNode } from 'react';

/** Last line of defence: an unexpected crash shows a way out instead of a blank screen. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  override render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="auth">
        <div className="auth-panel center">
          <div className="wordmark">
            Vanity<span>TV</span>
          </div>
          <h1>Something went wrong</h1>
          <p className="auth-subtitle">VanityTV hit an unexpected problem. Reloading usually fixes it.</p>
          <button type="button" className="btn btn-primary" autoFocus onClick={() => window.location.reload()}>
            Reload
          </button>
        </div>
      </main>
    );
  }
}
