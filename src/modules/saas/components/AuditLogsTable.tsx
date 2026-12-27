import { useState } from 'react';
import { Eye } from 'lucide-react';
import { Button, GlassCard, Input, Modal, Skeleton } from '../../../components/ui';
import type { AuditLogItem } from '../types';

interface AuditLogsTableProps {
  items: AuditLogItem[];
  total: number;
  loading: boolean;
  showTenantColumn?: boolean;
  actionFilter: string;
  onActionFilterChange: (val: string) => void;
  onSearch: () => void;
}

export function AuditLogsTable({
  items,
  total,
  loading,
  showTenantColumn = false,
  actionFilter,
  onActionFilterChange,
  onSearch,
}: AuditLogsTableProps) {
  const [selected, setSelected] = useState<AuditLogItem | null>(null);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex items-end gap-2 w-full sm:w-auto">
          <div className="flex-1 sm:w-72">
            <Input
              label="Əməliyyat filtri"
              placeholder="Məs. PLAN_UPDATED, TENANT_USER_CREATED"
              value={actionFilter}
              onChange={(e) => onActionFilterChange(e.target.value)}
            />
          </div>
          <Button variant="secondary" onClick={onSearch}>
            Filtrələ
          </Button>
        </div>
        <span className="text-xs text-[var(--wo-text-muted)] tabular-nums">
          Cəmi qeyd: {total}
        </span>
      </div>

      <GlassCard className="p-0 overflow-hidden">
        {loading ? (
          <div className="p-4 flex flex-col gap-3">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : items.length === 0 ? (
          <div className="p-10 text-center text-sm text-[var(--wo-text-muted)]">
            Axtarışa uyğun audit qeydi tapılmadı.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="border-b border-[var(--wo-glass-border)] text-xs text-[var(--wo-text-muted)]">
                <tr>
                  <th className="px-4 py-3 font-semibold whitespace-nowrap">Tarix</th>
                  <th className="px-4 py-3 font-semibold whitespace-nowrap">İstifadəçi</th>
                  {showTenantColumn && (
                    <th className="px-4 py-3 font-semibold whitespace-nowrap">Təşkilat</th>
                  )}
                  <th className="px-4 py-3 font-semibold whitespace-nowrap">Əməliyyat</th>
                  <th className="px-4 py-3 font-semibold whitespace-nowrap">Obyekt</th>
                  <th className="px-4 py-3 font-semibold text-right whitespace-nowrap">
                    Detal
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--wo-glass-border)]">
                {items.map((row) => (
                  <tr
                    key={row.id}
                    className="hover:bg-black/[0.02] dark:hover:bg-white/[0.03] transition-colors"
                  >
                    <td className="px-4 py-3 text-xs text-[var(--wo-text-muted)] tabular-nums whitespace-nowrap">
                      {new Date(row.createdAt).toLocaleString('az-AZ')}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-[var(--wo-text-primary)] whitespace-nowrap">
                        {row.actorName}
                      </div>
                      <div className="text-xs text-[var(--wo-text-muted)]">{row.actorRole}</div>
                    </td>
                    {showTenantColumn && (
                      <td className="px-4 py-3 text-xs text-[var(--wo-text-secondary)] whitespace-nowrap">
                        {row.tenantName || 'Platforma'}
                      </td>
                    )}
                    <td className="px-4 py-3 text-xs font-mono text-[var(--wo-text-primary)] whitespace-nowrap">
                      {row.action}
                    </td>
                    <td className="px-4 py-3 text-xs text-[var(--wo-text-secondary)] whitespace-nowrap">
                      {row.entityType} · <span className="font-mono">{row.entityId.slice(0, 12)}</span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Audit detalına bax: ${row.action}`}
                        onClick={() => setSelected(row)}
                      >
                        <Eye className="w-4 h-4" />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>

      <Modal
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={selected ? `${selected.action} · Detallar` : 'Audit Detalı'}
        size="lg"
      >
        {selected && (
          <div className="flex flex-col gap-4 text-xs">
            <div className="flex flex-wrap gap-x-6 gap-y-2 text-[var(--wo-text-muted)]">
              <span>İcraçı: <strong className="text-[var(--wo-text-primary)]">{selected.actorName} ({selected.actorRole})</strong></span>
              <span>Tarix: <strong className="tabular-nums text-[var(--wo-text-primary)]">{new Date(selected.createdAt).toLocaleString('az-AZ')}</strong></span>
              {selected.ipAddress && (
                <span>IP: <strong className="font-mono text-[var(--wo-text-primary)]">{selected.ipAddress}</strong></span>
              )}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <p className="font-semibold text-[var(--wo-text-secondary)] mb-1.5">
                  Əvvəlki vəziyyət
                </p>
                <pre className="p-3 rounded-xl border border-[var(--wo-glass-border)] bg-black/5 dark:bg-white/[0.03] overflow-auto max-h-64 font-mono text-[11px] leading-relaxed">
                  {selected.before ? JSON.stringify(selected.before, null, 2) : '—'}
                </pre>
              </div>
              <div>
                <p className="font-semibold text-[var(--wo-text-secondary)] mb-1.5">
                  Sonrakı vəziyyət
                </p>
                <pre className="p-3 rounded-xl border border-[var(--wo-glass-border)] bg-black/5 dark:bg-white/[0.03] overflow-auto max-h-64 font-mono text-[11px] leading-relaxed">
                  {selected.after ? JSON.stringify(selected.after, null, 2) : '—'}
                </pre>
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
