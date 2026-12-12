import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './theme.css';

class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { err: string | null }> {
  state = { err: null as string | null };
  static getDerivedStateFromError(e: unknown) {
    return { err: e instanceof Error ? e.message : String(e) };
  }
  render() {
    if (this.state.err) {
      return (
        <div style={{
          height: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center',
          justifyContent: 'center', gap: 14, background: '#0d1117', color: '#e6edf3', fontFamily: 'sans-serif',
        }}>
          <div style={{ fontSize: 22, fontWeight: 700 }}>界面遇到异常</div>
          <div style={{ color: '#8b98a9', maxWidth: 460, textAlign: 'center', fontSize: 13 }}>{this.state.err}</div>
          <button
            onClick={() => window.location.reload()}
            style={{
              padding: '8px 20px', borderRadius: 8, border: 'none', cursor: 'pointer',
              background: '#f97316', color: '#fff', fontWeight: 600, fontSize: 14,
            }}
          >重新加载界面</button>
        </div>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>
);
