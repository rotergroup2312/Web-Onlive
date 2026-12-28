import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { RefreshCw, RotateCcw } from 'lucide-react';
import { Badge, Button, EmptyState, GlassCard, Skeleton, toast } from '../../../components/ui';
import { fetchQueueJobs, formatDateTimeAz, retryQueueJob } from '../services/crmApi';
import type { CrmQueueJobDto } from '../types';

export default function CrmQueuePage() {
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('');
  const [jobs, setJobs] = useState<CrmQueueJobDto[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchQueueJobs(statusFilter);
      setJobs(res.items);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Növbə yüklənmədi.', 'error');
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[var(--wo-text-primary)]">İnteqrasiya Növbəsi və Xəta Loqu</h1>
          <p className="text-sm text-[var(--wo-text-muted)]">
            Uğursuz webhook və import sorğuları itmir — loqda saxlanır və təkrar cəhd edilə bilir.
          </p>
        </div>
        <div className="flex gap-2">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-9 rounded-xl px-3 text-xs glass-surface-subtle border border-[var(--wo-glass-border)] text-[var(--wo-text-primary)]"
          >
            <option value="">Bütün statuslar</option>
            <option value="PENDING">PENDING</option>
            <option value="COMPLETED">COMPLETED</option>
            <option value="FAILED_RETRY">FAILED_RETRY</option>
            <option value="DEAD_LETTER">DEAD_LETTER</option>
          </select>
          <Button variant="secondary" size="sm" onClick={() => void load()}>
            <RefreshCw className="w-4 h-4" /> Yenilə
          </Button>
        </div>
      </div>

      <GlassCard className="p-0 overflow-hidden">
        {loading ? (
          <div className="p-5 flex flex-col gap-3">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : jobs.length === 0 ? (
          <div className="p-8">
            <EmptyState title="Növbədə qeyd yoxdur" description="Webhook, API və import sorğuları burada izlənəcək." />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="border-b border-[var(--wo-glass-border)] text-xs uppercase text-[var(--wo-text-muted)]">
                <tr>
                  <th className="px-4 py-3">Kanal</th>
                  <th className="px-4 py-3">Mənbə</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Cəhd</th>
                  <th className="px-4 py-3">Xəta</th>
                  <th className="px-4 py-3">Tarix</th>
                  <th className="px-4 py-3 text-right">Əməliyyat</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--wo-glass-border)]">
                {jobs.map((j) => (
                  <tr key={j.id}>
                    <td className="px-4 py-3 font-medium">{j.channelName}</td>
                    <td className="px-4 py-3 text-xs uppercase">{j.sourceType}</td>
                    <td className="px-4 py-3">
                      <Badge tone={j.status === 'COMPLETED' ? 'success' : j.status === 'DEAD_LETTER' ? 'danger' : 'warning'}>
                        {j.status}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-xs">{j.attempts}/{j.maxAttempts}</td>
                    <td className="px-4 py-3 text-xs text-red-600 dark:text-red-400 max-w-xs truncate">
                      {j.lastError || '—'}
                    </td>
                    <td className="px-4 py-3 text-xs whitespace-nowrap">{formatDateTimeAz(j.createdAt)}</td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex justify-end gap-1.5">
                        {j.createdLeadId && (
                          <Link to={`/crm/leads/${j.createdLeadId}`}>
                            <Button size="sm" variant="ghost">Müraciət</Button>
                          </Link>
                        )}
                        {(j.status === 'FAILED_RETRY' || j.status === 'DEAD_LETTER' || j.status === 'PENDING') && (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={async () => {
                              try {
                                const res = await retryQueueJob(j.id);
                                toast(`Status: ${res.status}`, res.status === 'COMPLETED' ? 'success' : 'warning');
                                void load();
                              } catch (err) {
                                toast(err instanceof Error ? err.message : 'Təkrar cəhd alınmadı.', 'error');
                              }
                            }}
                          >
                            <RotateCcw className="w-3.5 h-3.5" /> Təkrar cəhd et
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>
    </div>
  );
}
