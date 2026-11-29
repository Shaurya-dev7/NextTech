export function SkeletonTable({ rows = 5 }: { rows?: number }) {
  return (
    <div className="bg-surface-white border border-border-default rounded-lg overflow-hidden">
      <div className="p-4 border-b border-border-default flex items-center justify-between">
        <div className="skeleton h-5 w-48" />
        <div className="skeleton h-8 w-28" />
      </div>
      <div className="divide-y divide-border-default">
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="p-4 flex items-center gap-4">
            <div className="skeleton h-6 w-20 rounded-full" />
            <div className="flex-1 space-y-2">
              <div className="skeleton h-4 w-56" />
              <div className="skeleton h-3 w-80 max-w-full" />
            </div>
            <div className="skeleton h-8 w-24 hidden sm:block" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function SkeletonCard() {
  return (
    <div className="bg-surface-white border border-border-default rounded-lg p-5 space-y-3">
      <div className="skeleton h-4 w-32" />
      <div className="skeleton h-7 w-24" />
      <div className="skeleton h-3 w-full" />
      <div className="skeleton h-3 w-3/4" />
    </div>
  );
}

export function PageFallback() {
  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 py-8 space-y-6">
      <div className="skeleton h-8 w-64" />
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <SkeletonCard />
        <SkeletonCard />
        <SkeletonCard />
      </div>
      <SkeletonTable rows={4} />
    </div>
  );
}
