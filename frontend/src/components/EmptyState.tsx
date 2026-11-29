import { Scale } from 'lucide-react';

interface EmptyStateProps {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}

export function EmptyState({ title, description, actionLabel, onAction }: EmptyStateProps) {
  return (
    <div className="bg-surface-white border border-border-default rounded-lg p-10 text-center space-y-3">
      <div className="mx-auto w-12 h-12 rounded-full bg-parchment-dark flex items-center justify-center text-brass-muted">
        <Scale size={24} />
      </div>
      <h3 className="font-heading text-lg font-semibold text-court-brown">{title}</h3>
      <p className="text-sm text-court-brown-light max-w-md mx-auto">{description}</p>
      {actionLabel && onAction && (
        <button
          onClick={onAction}
          className="mt-2 inline-flex items-center px-4 py-2 rounded-md bg-court-brown text-parchment text-sm font-medium hover:bg-court-brown-light transition-colors"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}
