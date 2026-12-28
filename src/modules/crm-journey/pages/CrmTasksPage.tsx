import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Eye, Play, ShieldAlert } from 'lucide-react';
import {
  Badge,
  Button,
  EmptyState,
  GlassCard,
  Input,
  Modal,
  Skeleton,
  toast,
} from '../../../components/ui';
import {
  completeTask,
  fetchTasks,
  formatDateTimeAz,
  formatSecondsAz,
  markTaskViewed,
  startTask,
} from '../services/crmApi';
import type { CrmWorkTaskDto } from '../types';

export default function CrmTasksPage() {
  const [scope, setScope] = useState<'mine' | 'overdue' | 'all'>('all');
  const [loading, setLoading] = useState(true);
  const [tasks, setTasks] = useState<CrmWorkTaskDto[]>([]);
  const [completing, setCompleting] = useState<CrmWorkTaskDto | null>(null);
  const [outcome, setOutcome] = useState('');
  const [workNote, setWorkNote] = useState('');
  const [comment, setComment] = useState('');

  const loadTasks = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchTasks(scope);
      setTasks(res.items);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Tapşırıqlar yüklənmədi.', 'error');
    } finally {
      setLoading(false);
    }
  }, [scope]);

  useEffect(() => {
    void loadTasks();
  }, [loadTasks]);

  const handleComplete = async () => {
    if (!completing || !outcome.trim()) {
      toast('Nəticəni daxil edin.', 'warning');
      return;
    }
    try {
      await completeTask(completing.id, { outcome: outcome.trim(), workNote, comment });
      toast('Tapşırıq tamamlandı.', 'success');
      setCompleting(null);
      setOutcome('');
      setWorkNote('');
      setComment('');
      void loadTasks();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Xəta baş verdi.', 'error');
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[var(--wo-text-primary)]">Tapşırıqlar və SLA</h1>
          <p className="text-sm text-[var(--wo-text-muted)]">
            Hər tapşırığın ilk görmə, başlama, tamamlama və gecikmə vaxtları dəyişməz şəkildə qeydə alınır.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {([
            ['all', 'Hamısı'],
            ['mine', 'Mənim'],
            ['overdue', 'Gecikənlər'],
          ] as const).map(([key, label]) => (
            <Button
              key={key}
              variant={scope === key ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => setScope(key)}
            >
              {label}
            </Button>
          ))}
        </div>
      </div>

      <GlassCard className="p-0 overflow-hidden">
        {loading ? (
          <div className="p-5 flex flex-col gap-3">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
        ) : tasks.length === 0 ? (
          <div className="p-8">
            <EmptyState title="Tapşırıq yoxdur" description="Seçilmiş filtr üzrə aktiv tapşırıq tapılmadı." />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="border-b border-[var(--wo-glass-border)] text-xs uppercase text-[var(--wo-text-muted)]">
                <tr>
                  <th className="px-4 py-3">Tapşırıq / Müraciət</th>
                  <th className="px-4 py-3">Məsul</th>
                  <th className="px-4 py-3">Son vaxt</th>
                  <th className="px-4 py-3">Reaksiya / İcra / Gecikmə</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Əməliyyat</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--wo-glass-border)]">
                {tasks.map((t) => (
                  <tr key={t.id} className="hover:bg-black/[0.02] dark:hover:bg-white/[0.03]">
                    <td className="px-4 py-3">
                      <Link to={`/crm/leads/${t.leadId}`} className="font-semibold text-[var(--wo-text-primary)] hover:text-[#FF4E00]">
                        {t.title}
                      </Link>
                      <div className="text-xs text-[var(--wo-text-muted)]">
                        {t.customerName || '—'} • {t.channelName || '—'}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-[var(--wo-text-secondary)]">
                      {t.assignedUserName || '—'}
                    </td>
                    <td className="px-4 py-3 text-xs whitespace-nowrap">
                      {formatDateTimeAz(t.dueAt)}
                    </td>
                    <td className="px-4 py-3 text-xs whitespace-nowrap">
                      {formatSecondsAz(t.reactionSeconds)} / {formatSecondsAz(t.executionSeconds)} / {formatSecondsAz(t.delaySeconds)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1.5">
                        <Badge tone={t.status === 'COMPLETED' ? 'success' : t.status === 'IN_PROGRESS' ? 'warning' : 'info'}>
                          {t.status}
                        </Badge>
                        {t.isEscalated && (
                          <Badge tone="danger">
                            <ShieldAlert className="w-3 h-3" />
                          </Badge>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        {!t.firstViewedAt && (
                          <Button size="sm" variant="ghost" onClick={async () => { await markTaskViewed(t.id); void loadTasks(); }}>
                            <Eye className="w-3.5 h-3.5" />
                          </Button>
                        )}
                        {t.status !== 'COMPLETED' && !t.startedAt && (
                          <Button size="sm" variant="secondary" onClick={async () => { await startTask(t.id); void loadTasks(); }}>
                            <Play className="w-3.5 h-3.5" /> Başla
                          </Button>
                        )}
                        {t.status !== 'COMPLETED' && (
                          <Button size="sm" onClick={() => setCompleting(t)}>
                            <CheckCircle2 className="w-3.5 h-3.5" /> Tamamla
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

      <Modal
        open={Boolean(completing)}
        onClose={() => setCompleting(null)}
        title="Tapşırığı tamamla"
        footer={
          <>
            <Button variant="secondary" onClick={() => setCompleting(null)}>Ləğv et</Button>
            <Button onClick={() => void handleComplete()}>Tamamla</Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <Input label="Nəticə *" value={outcome} onChange={(e) => setOutcome(e.target.value)} />
          <Input label="Görülən iş" value={workNote} onChange={(e) => setWorkNote(e.target.value)} />
          <Input label="Şərh" value={comment} onChange={(e) => setComment(e.target.value)} />
        </div>
      </Modal>
    </div>
  );
}
