import { cn } from '../../lib/utils/cn';

export interface SkeletonProps {
  className?: string;
}

export function Skeleton({ className }: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'animate-pulse rounded-xl bg-black/10 dark:bg-white/10',
        className
      )}
    />
  );
}

export function TableSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div className="flex flex-col gap-3 py-2">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="grid grid-cols-12 gap-3 items-center py-2">
          <Skeleton className="col-span-4 h-5" />
          <Skeleton className="col-span-3 h-5" />
          <Skeleton className="col-span-2 h-5" />
          <Skeleton className="col-span-3 h-5" />
        </div>
      ))}
    </div>
  );
}
