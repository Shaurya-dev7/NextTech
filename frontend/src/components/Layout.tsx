import type { ReactNode } from 'react';
import { Navbar } from './Navbar';
import { Footer } from './Footer';
import { ToastContainer } from './ToastContainer';
import { ErrorBoundary } from './ErrorBoundary';

export function Layout({ children, hideChrome = false }: { children: ReactNode; hideChrome?: boolean }) {
  return (
    <div className="min-h-screen flex flex-col bg-parchment text-court-brown">
      {!hideChrome && <Navbar />}
      <main className="flex-1">
        <ErrorBoundary>{children}</ErrorBoundary>
      </main>
      {!hideChrome && <Footer />}
      <ToastContainer />
    </div>
  );
}
