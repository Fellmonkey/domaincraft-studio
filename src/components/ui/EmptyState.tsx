import type { ReactNode } from 'react';

interface EmptyStateProps {
  message: string;
  action?: ReactNode;
}

export default function EmptyState({ message, action }: EmptyStateProps) {
  if (!action) {
    return (
      <p className="text-xs text-muted-foreground text-center py-4">
        {message}
      </p>
    );
  }

  return (
    <div className="text-center py-4 space-y-2">
      <p className="text-xs text-muted-foreground">
        {message}
      </p>
      {action}
    </div>
  );
}
