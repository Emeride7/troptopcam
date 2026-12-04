import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import type { ToastMessage } from '../types';

interface ToastContainerProps {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}

export function ToastContainer({ toasts, onDismiss }: ToastContainerProps) {
  if (toasts.length === 0) return null;

  return (
    <div
      className="no-print fixed bottom-5 left-1/2 z-50 flex w-full max-w-md -translate-x-1/2 flex-col gap-2 px-4"
      aria-live="polite"
    >
      {toasts.map((toast) => {
        const styleMap = {
          success: 'border-emerald-200 bg-emerald-950 text-white',
          error: 'border-red-300 bg-red-900 text-white',
          warning: 'border-amber-200 bg-amber-900 text-white',
          info: 'border-slate-700 bg-slate-900 text-white',
        };
        const Icon =
          toast.type === 'success'
            ? CheckCircle2
            : toast.type === 'error' || toast.type === 'warning'
            ? AlertCircle
            : Info;

        return (
          <div
            key={toast.id}
            className={`flex items-center justify-between gap-3 rounded-lg border px-4 py-3 text-sm font-medium shadow-lg transition-all ${styleMap[toast.type]}`}
          >
            <div className="flex items-center gap-2.5">
              <Icon className="h-4 w-4 shrink-0" />
              <span>{toast.text}</span>
            </div>
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              aria-label="Fermer la notification"
              className="rounded p-1 text-white/70 hover:bg-white/10 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
