import React, { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App.tsx';

class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error.message || String(error) };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          style={{
            padding: 32,
            maxWidth: 640,
            margin: '48px auto',
            background: '#ffffff',
            border: '1px solid #fecaca',
            borderRadius: 12,
            color: '#991b1b',
          }}
        >
          <h1 style={{ margin: '0 0 8px', fontSize: 18 }}>화면 렌더링 중 오류가 발생했습니다</h1>
          <pre style={{ margin: 0, whiteSpace: 'pre-wrap', fontSize: 13 }}>{this.state.message}</pre>
        </div>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
