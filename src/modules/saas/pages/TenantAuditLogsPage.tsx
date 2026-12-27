import { useCallback, useEffect, useState } from 'react';
import { toast } from '../../../components/ui';
import { AuditLogsTable } from '../components/AuditLogsTable';
import { fetchTenantAuditLogs } from '../services/saasApi';
import type { AuditLogItem } from '../types';

export default function TenantAuditLogsPage() {
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState<AuditLogItem[]>([]);
  const [total, setTotal] = useState(0);
  const [actionFilter, setActionFilter] = useState('');

  const loadLogs = useCallback(async (actionQuery = '') => {
    setLoading(true);
    try {
      const res = await fetchTenantAuditLogs({
        action: actionQuery.trim() || undefined,
        limit: 50,
      });
      setItems(res.items);
      setTotal(res.total);
    } catch (err) {
      toast(
        err instanceof Error ? err.message : 'Audit jurnalını yükləmək alınmadı.',
        'error'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadLogs('');
  }, [loadLogs]);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[var(--wo-text-primary)]">
          Audit Jurnalı
        </h1>
        <p className="text-sm text-[var(--wo-text-muted)] mt-1">
          Təşkilatınız daxilində aparılan bütün rol, icazə, istifadəçi və abunəlik dəyişiklikləri.
        </p>
      </div>

      <AuditLogsTable
        items={items}
        total={total}
        loading={loading}
        actionFilter={actionFilter}
        onActionFilterChange={setActionFilter}
        onSearch={() => void loadLogs(actionFilter)}
      />
    </div>
  );
}
