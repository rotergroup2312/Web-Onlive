import { useMemo, useState, type ReactNode } from 'react';
import { ArrowUpDown, ArrowUp, ArrowDown, ChevronLeft, ChevronRight, AlertCircle } from 'lucide-react';
import { cn } from '../../lib/utils/cn';
import { Button } from './Button';
import { EmptyState } from './EmptyState';
import { TableSkeleton } from './Skeleton';

export interface TableColumn<T> {
  key: string;
  header: string;
  sortable?: boolean;
  align?: 'left' | 'right' | 'center';
  sortAccessor?: (row: T) => string | number;
  render: (row: T) => ReactNode;
  hideOnMobileCard?: boolean;
}

export interface TableProps<T> {
  data: T[];
  columns: TableColumn<T>[];
  rowKey: (row: T) => string;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  pageSize?: number;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: ReactNode;
  onRowClick?: (row: T) => void;
  mobileCardRender?: (row: T) => ReactNode;
}

export function Table<T>({
  data,
  columns,
  rowKey,
  loading = false,
  error = null,
  onRetry,
  pageSize = 8,
  emptyTitle = 'Məlumat tapılmadı',
  emptyDescription = 'Axtarış və ya filtr kriteriyalarına uyğun qeyd yoxdur.',
  emptyAction,
  onRowClick,
  mobileCardRender,
}: TableProps<T>) {
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);

  const sortedData = useMemo(() => {
    if (!sortKey) return data;
    const col = columns.find((c) => c.key === sortKey);
    if (!col) return data;
    return [...data].sort((a, b) => {
      const av = col.sortAccessor
        ? col.sortAccessor(a)
        : String((a as Record<string, unknown>)[sortKey] ?? '');
      const bv = col.sortAccessor
        ? col.sortAccessor(b)
        : String((b as Record<string, unknown>)[sortKey] ?? '');
      if (typeof av === 'number' && typeof bv === 'number') {
        return sortDir === 'asc' ? av - bv : bv - av;
      }
      return sortDir === 'asc'
        ? String(av).localeCompare(String(bv), 'az')
        : String(bv).localeCompare(String(av), 'az');
    });
  }, [data, columns, sortKey, sortDir]);

  const totalPages = Math.max(1, Math.ceil(sortedData.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * pageSize;
  const pageRows = sortedData.slice(startIdx, startIdx + pageSize);

  const toggleSort = (key: string) => {
    if (sortKey !== key) {
      setSortKey(key);
      setSortDir('asc');
    } else if (sortDir === 'asc') {
      setSortDir('desc');
    } else {
      setSortKey(null);
    }
    setPage(1);
  };

  if (loading) {
    return <TableSkeleton rows={Math.min(pageSize, 6)} />;
  }

  if (error) {
    return (
      <EmptyState
        icon={<AlertCircle className="w-7 h-7 text-red-500" />}
        title="Məlumat yüklənmədi"
        description={error}
        action={
          onRetry ? (
            <Button variant="secondary" onClick={onRetry}>
              Yenidən yoxla
            </Button>
          ) : undefined
        }
      />
    );
  }

  if (data.length === 0) {
    return (
      <EmptyState
        title={emptyTitle}
        description={emptyDescription}
        action={emptyAction}
      />
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Desktop Table */}
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-[var(--wo-glass-border)] text-[11px] font-bold text-[var(--wo-text-muted)]">
              {columns.map((col) => (
                <th
                  key={col.key}
                  className={cn(
                    'py-3 px-3 whitespace-nowrap',
                    col.align === 'right' && 'text-right',
                    col.align === 'center' && 'text-center'
                  )}
                >
                  {col.sortable ? (
                    <button
                      type="button"
                      onClick={() => toggleSort(col.key)}
                      className={cn(
                        'inline-flex items-center gap-1.5 hover:text-[var(--wo-text-primary)] transition-colors cursor-pointer',
                        col.align === 'right' && 'flex-row-reverse'
                      )}
                    >
                      <span>{col.header}</span>
                      {sortKey === col.key ? (
                        sortDir === 'asc' ? (
                          <ArrowUp className="w-3.5 h-3.5 text-[#FF4E00]" />
                        ) : (
                          <ArrowDown className="w-3.5 h-3.5 text-[#FF4E00]" />
                        )
                      ) : (
                        <ArrowUpDown className="w-3.5 h-3.5 opacity-50" />
                      )}
                    </button>
                  ) : (
                    col.header
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--wo-glass-border)]/60 text-sm">
            {pageRows.map((row) => (
              <tr
                key={rowKey(row)}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                className={cn(
                  'transition-colors hover:bg-black/[0.03] dark:hover:bg-white/[0.04]',
                  onRowClick && 'cursor-pointer'
                )}
              >
                {columns.map((col) => (
                  <td
                    key={col.key}
                    className={cn(
                      'py-3.5 px-3 align-middle',
                      col.align === 'right' && 'text-right',
                      col.align === 'center' && 'text-center'
                    )}
                  >
                    {col.render(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile Responsive Card View (< md) */}
      <div className="flex flex-col gap-3 md:hidden">
        {pageRows.map((row) => (
          <div
            key={rowKey(row)}
            onClick={onRowClick ? () => onRowClick(row) : undefined}
            className={cn(
              'glass-surface-subtle rounded-2xl p-4 flex flex-col gap-2.5',
              onRowClick && 'cursor-pointer active:scale-[0.99] transition-transform'
            )}
          >
            {mobileCardRender ? (
              mobileCardRender(row)
            ) : (
              columns
                .filter((c) => !c.hideOnMobileCard)
                .map((col) => (
                  <div
                    key={col.key}
                    className="flex items-center justify-between gap-3 text-xs"
                  >
                    <span className="text-[var(--wo-text-muted)] shrink-0">{col.header}</span>
                    <div className="text-right font-medium text-[var(--wo-text-primary)]">
                      {col.render(row)}
                    </div>
                  </div>
                ))
            )}
          </div>
        ))}
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[var(--wo-glass-border)] text-xs text-[var(--wo-text-muted)]">
          <span className="tabular-nums">
            {startIdx + 1}–{Math.min(startIdx + pageSize, sortedData.length)} / {sortedData.length} qeyd
          </span>
          <div className="flex items-center gap-1.5">
            <Button
              variant="secondary"
              size="sm"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              leftIcon={<ChevronLeft className="w-3.5 h-3.5" />}
            >
              Əvvəlki
            </Button>
            <span className="px-2.5 font-semibold text-[var(--wo-text-primary)] tabular-nums">
              {safePage} / {totalPages}
            </span>
            <Button
              variant="secondary"
              size="sm"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              rightIcon={<ChevronRight className="w-3.5 h-3.5" />}
            >
              Növbəti
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
