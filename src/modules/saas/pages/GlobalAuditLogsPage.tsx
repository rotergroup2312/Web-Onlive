import { useCallback, useEffect, useState } from 'react';
import { BellRing, ShieldAlert } from 'lucide-react';
import { Button, GlassCard, toast } from '../../../components/ui';
import { useAuthStore } from '../../../lib/store/useAuthStore';
import { AuditLogsTable } from '../components/AuditLogsTable';
import { fetchGlobalAuditLogs, runExpirationCheckApi } from '../services/saasApi';
import type { AuditLogItem } from '../types';

export default function GlobalAuditLogsPage() {
  const role = useAuthStore((s) => s.user.role);
  const isSuperAdmin = role === 'SuperAdmin';

  const [items, setItems] = useState<AuditLogItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [actionFilter, setActionFilter] = useState('');
  const [checking, setChecking] = useState(false);

  const loadLogs = useCallback(async () => {
    if (!isSuperAdmin) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await fetchGlobalAuditLogs({
        action: actionFilter.trim() || undefined,
        limit: 100,
      });
      setItems(res.items);
      setTotal(res.total);
    } catch (err) {
      toast('Xəta', 'error', err instanceof Error ? err.message : 'Audit jurnalı yüklənmədi.');
    } finally {
      setLoading(false);
    }
  }, [isSuperAdmin, actionFilter]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  const handleRunCheck = async () => {
    setChecking(true);
    try {
      const summary = await runExpirationCheckApi();
      toast(
        'Yoxlama tamamlandı',
        'success',
        `${summary.checkedCount} abunəlik yoxlandı, ${summary.notificationsCreated} bildiriş yaradıldı.`
      );
    } catch (err) {
      toast('Xəta', 'error', err instanceof Error ? err.message : 'Yoxlama alınmadı.');
    } finally {
      setChecking(false);
    }
  };

  if (!isSuperAdmin) {
    return (
      <GlassCard className="max-w-xl mx-auto my-10 p-8 text-center flex flex-col items-center gap-3">
        <ShieldAlert className="w-8 h-8 text-red-500" aria-hidden="true" />
        <h1 className="text-lg font-bold">Giriş məhdudlaşdırılıb</h1>
      </GlassCard>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--wo-text-primary)]">
            Qlobal Audit Jurnalı
          </h1>
          <p className="text-sm text-[var(--wo-text-muted)] mt-1">
            Platformadakı bütün vacib dəyişikliklər (kim, nə vaxt, nəyi dəyişdi).
          </p>
        </div>
        <Button variant="secondary" onClick={() => void handleRunCheck()} loading={checking}>
          <BellRing className="w-4 h-4" />
          Bitmə bildirişlərini yoxla
        </Button>
      </div>

      <AuditLogsTable
        items={items}
        total={total}
        loading={loading}
        showTenantColumn
        actionFilter={actionFilter}
        onActionFilterChange={setActionFilter}
        onSearch={() => void loadLogs()}
      />
    </div>
  );
}
