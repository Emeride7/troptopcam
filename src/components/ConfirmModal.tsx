import { useEffect, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  /** Si défini, l'utilisateur doit saisir exactement ce texte pour valider */
  requireExactText?: string;
}

interface ConfirmModalProps {
  open: boolean;
  options: ConfirmOptions | null;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmModal({ open, options, onConfirm, onCancel }: ConfirmModalProps) {
  const [typedText, setTypedText] = useState('');

  useEffect(() => {
    if (open) setTypedText('');
  }, [open, options]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onCancel]);

  if (!open || !options) return null;

  const requiresMatch = Boolean(options.requireExactText);
  const canConfirm = !requiresMatch || typedText.trim() === options.requireExactText?.trim();

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${
                options.danger ? 'bg-red-50 text-red-600' : 'bg-amber-50 text-amber-600'
              }`}
            >
              <AlertTriangle className="h-5 w-5" />
            </div>
            <h3 id="confirm-modal-title" className="text-base font-bold text-slate-900">
              {options.title}
            </h3>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Fermer"
            className="rounded-lg p-2 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-slate-600">
          {options.message}
        </p>

        {requiresMatch && (
          <div className="mt-4">
            <label className="mb-1.5 block text-xs font-medium text-slate-700">
              Saisissez <span className="font-mono-num font-semibold text-slate-900">{options.requireExactText}</span> pour confirmer :
            </label>
            <input
              type="text"
              value={typedText}
              onChange={(e) => setTypedText(e.target.value)}
              placeholder={options.requireExactText}
              autoFocus
              className="font-mono-num w-full rounded-lg border border-slate-300 px-3 py-2 text-base focus:border-[var(--primary)] focus:outline-none sm:text-sm"
            />
          </div>
        )}

        <div className="mt-6 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[44px] flex-1 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 sm:flex-none"
          >
            {options.cancelLabel || 'Annuler'}
          </button>
          <button
            type="button"
            disabled={!canConfirm}
            onClick={onConfirm}
            className={`min-h-[44px] flex-1 rounded-lg px-4 py-2 text-sm font-semibold text-white transition-colors disabled:cursor-not-allowed disabled:opacity-45 sm:flex-none ${
              options.danger
                ? 'bg-red-600 hover:bg-red-700'
                : 'bg-[var(--primary)] hover:opacity-90'
            }`}
          >
            {options.confirmLabel || 'Confirmer'}
          </button>
        </div>
      </div>
    </div>
  );
}
