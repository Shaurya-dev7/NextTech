import type { ReactNode } from 'react';
import { WifiOff, RefreshCw } from 'lucide-react';
import { Navbar } from './Navbar';
import { Footer } from './Footer';
import { ToastContainer } from './ToastContainer';
import { ErrorBoundary } from './ErrorBoundary';
import { useApp } from '../context/useApp';

export function Layout({ children, hideChrome = false }: { children: ReactNode; hideChrome?: boolean }) {
  const { isBackendOffline, refreshHealth } = useApp();
  const isLocalHost =
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');

  return (
    <div className="min-h-screen flex flex-col bg-parchment text-court-brown">
      {!hideChrome && <Navbar />}
      {isBackendOffline && !hideChrome && (
        <div
          role="status"
          className="bg-tier-high-bg border-b border-tier-high/30 text-tier-high px-4 py-2 text-xs font-mono"
        >
          <div className="mx-auto max-w-7xl flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2 font-medium">
              <WifiOff size={13} />
              {isLocalHost
                ? 'FastAPI backend unreachable on :8000 — displaying local pilot fallback data.'
                : 'Pilot Showcase Mode — set VITE_API_BASE_URL in Vercel to connect live FastAPI + InLegalBERT inference.'}
            </span>
            <button
              type="button"
              onClick={() => refreshHealth()}
              className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded bg-surface-white border border-tier-high/30 text-court-brown font-semibold hover:bg-parchment transition-colors"
            >
              <RefreshCw size={11} /> Retry Connection
            </button>
          </div>
        </div>
      )}
      <main className="flex-1">
        <ErrorBoundary>{children}</ErrorBoundary>
      </main>
      {!hideChrome && <Footer />}
      <ToastContainer />
    </div>
  );
}
