import { Component, type ReactNode } from 'react';

/** Shows a way forward instead of a blank page if rendering ever crashes. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main>
        <h1>This page stopped working</h1>
        <p>Reload to carry on. Appointments you have already booked are safe.</p>
        <div className="actions">
          <button className="button" onClick={() => window.location.reload()}>
            Reload
          </button>
        </div>
      </main>
    );
  }
}
