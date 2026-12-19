import type { ReactNode } from 'react';
import { Database, Plus } from 'lucide-react';

interface EmptyStateProps {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  secondaryLabel?: string;
  onSecondary?: () => void;
  secondaryLoading?: boolean;
  icon?: ReactNode;
}

export function EmptyState({
  title,
  description,
  actionLabel,
  onAction,
  secondaryLabel,
  onSecondary,
  secondaryLoading,
  icon,
}: EmptyStateProps) {
  return (
    <div className="bg-white border border-slate-200 rounded-xl px-6 py-12 text-center">
      <div className="mx-auto w-12 h-12 rounded-xl bg-slate-100 text-navy-900 flex items-center justify-center mb-4">
        {icon || <Database className="w-6 h-6" />}
      </div>
      <h3 className="text-base font-semibold text-navy-900">{title}</h3>
      <p className="text-sm text-slate-500 mt-1.5 max-w-md mx-auto leading-relaxed">{description}</p>
      {(actionLabel || secondaryLabel) && (
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          {actionLabel && onAction && (
            <button
              type="button"
              onClick={onAction}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-navy-900 rounded-lg hover:bg-navy-800 transition-colors"
            >
              <Plus className="w-4 h-4" />
              {actionLabel}
            </button>
          )}
          {secondaryLabel && onSecondary && (
            <button
              type="button"
              onClick={onSecondary}
              disabled={secondaryLoading}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-navy-900 bg-gold-50 border border-gold-300 rounded-lg hover:bg-gold-100 disabled:opacity-60 transition-colors"
            >
              {secondaryLoading ? 'Loading sample portfolio...' : secondaryLabel}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
