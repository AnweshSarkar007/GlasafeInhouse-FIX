import React from "react";

export function LoadingState({ label = "Loading dashboard…" }: { label?: string }) {
  return <div className="founder-state founder-state--loading" role="status"><span className="founder-spinner" />{label}</div>;
}

export function EmptyState({ label }: { label: string }) {
  return <div className="founder-state founder-state--empty">{label}</div>;
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const message = error instanceof Error ? error.message : String(error || "Unable to load this section.");
  return <div className="founder-state founder-state--error"><span>{message}</span>{onRetry && <button className="founder-button founder-button--secondary" onClick={onRetry}>Retry</button>}</div>;
}

export function SectionState({ query, empty, children }: { query: { isPending: boolean; isError: boolean; error?: unknown; refetch: () => unknown }; empty: boolean; children: React.ReactNode }) {
  if (query.isPending) return <LoadingState />;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  if (empty) return <EmptyState label="No data matched the selected range." />;
  return <>{children}</>;
}
