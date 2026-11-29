import { X, CheckCircle2, AlertCircle, Info, AlertTriangle } from 'lucide-react';
import { useApp } from '../context/AppContext';

export function ToastContainer() {
  const { toasts, removeToast } = useApp();
  if (toasts.length === 0) return null;

  const iconMap = {
    success: <CheckCircle2 size={18} className="text-status-hearing shrink-0" />,
    error: <AlertCircle size={18} className="text-tier-critical shrink-0" />,
    warning: <AlertTriangle size={18} className="text-tier-high shrink-0" />,
    info: <Info size={18} className="text-status-next shrink-0" />,
  };

  const borderMap = {
    success: 'border-l-4 border-l-status-hearing',
    error: 'border-l-4 border-l-tier-critical',
    warning: 'border-l-4 border-l-tier-high',
    info: 'border-l-4 border-l-status-next',
  };

  return (
    <div
      aria-live="polite"
      className="fixed z-50 top-4 left-1/2 -translate-x-1/2 sm:top-auto sm:left-auto sm:translate-x-0 sm:bottom-5 sm:right-5 flex flex-col gap-2.5 w-[calc(100%-2rem)] sm:w-96 pointer-events-none"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={`pointer-events-auto bg-surface-white border border-border-default ${borderMap[toast.type]} rounded-lg shadow-lg p-3.5 flex items-start gap-3 transition-all duration-200`}
        >
          {iconMap[toast.type]}
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold text-court-brown">{toast.title}</p>
            {toast.message && (
              <p className="text-xs text-court-brown-light mt-0.5 leading-relaxed">{toast.message}</p>
            )}
          </div>
          <button
            onClick={() => removeToast(toast.id)}
            className="p-1 rounded text-court-brown-light hover:bg-parchment-dark transition-colors"
            aria-label="Dismiss notification"
          >
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}
