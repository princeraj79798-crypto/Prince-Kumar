import { CheckCircle2, AlertCircle, Info, X, MessageCircle } from 'lucide-react';

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info';
  message: string;
  whatsappUrl?: string;
  actionLabel?: string;
}

export function ToastContainer({
  toasts,
  onDismiss,
}: {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}) {
  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-5 right-5 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none no-print">
      {toasts.map((toast) => {
        const icon =
          toast.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
          ) : toast.type === 'error' ? (
            <AlertCircle className="w-4 h-4 text-red-700 shrink-0 mt-0.5" />
          ) : (
            <Info className="w-4 h-4 text-gold-600 shrink-0 mt-0.5" />
          );
        const borderClass =
          toast.type === 'success'
            ? 'border-emerald-200'
            : toast.type === 'error'
              ? 'border-red-200'
              : 'border-gold-300';

        return (
          <div
            key={toast.id}
            role="status"
            className={`pointer-events-auto flex items-start gap-3 px-4 py-3 bg-white border ${borderClass} rounded-lg shadow-lg animate-panel-in`}
          >
            {icon}
            <div className="flex-1 min-w-0">
              <p className="text-sm text-slate-800 leading-snug">{toast.message}</p>
              {toast.whatsappUrl && (
                <a
                  href={toast.whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-2 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-emerald-700 text-white text-xs font-medium hover:bg-emerald-800 transition-colors"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  {toast.actionLabel || 'Send on WhatsApp'}
                </a>
              )}
            </div>
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              aria-label="Dismiss notification"
              className="text-slate-400 hover:text-slate-700 shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
