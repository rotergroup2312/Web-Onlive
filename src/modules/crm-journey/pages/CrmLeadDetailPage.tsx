import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  Eye,
  Play,
  ShieldAlert,
  UserCheck,
} from 'lucide-react';
import {
  Badge,
  Button,
  GlassCard,
  Input,
  Modal,
  Skeleton,
  toast,
} from '../../../components/ui';
import {
  advanceLead,
  completeTask,
  fetchLeadDetail,
  fetchTeamMembers,
  formatDateTimeAz,
  formatSecondsAz,
  markTaskViewed,
  reassignLead,
  revealCustomerPiiApi,
  startTask,
} from '../services/crmApi';
import type { CrmLeadDetailDto, CrmTeamMember, CrmWorkTaskDto } from '../types';

export default function CrmLeadDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [loading, setLoading] = useState(true);
  const [lead, setLead] = useState<CrmLeadDetailDto | null>(null);
  const [team, setTeam] = useState<CrmTeamMember[]>([]);
  const [revealedPii, setRevealedPii] = useState<{ phone: string; email: string } | null>(null);

  const [selectedTransition, setSelectedTransition] = useState('');
  const [outcome, setOutcome] = useState('');
  const [lossReason, setLossReason] = useState('');
  const [fieldUpdates, setFieldUpdates] = useState<Record<string, string>>({});
  const [advancing, setAdvancing] = useState(false);

  const [reassignOpen, setReassignOpen] = useState(false);
  const [newAssigneeId, setNewAssigneeId] = useState('');
  const [reassignReason, setReassignReason] = useState('');

  const [completeModalTask, setCompleteModalTask] = useState<CrmWorkTaskDto | null>(null);
  const [taskOutcome, setTaskOutcome] = useState('');
  const [taskWorkNote, setTaskWorkNote] = useState('');
  const [taskComment, setTaskComment] = useState('');

  const loadDetail = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    try {
      const [detailRes, teamRes] = await Promise.all([
        fetchLeadDetail(id),
        fetchTeamMembers(),
      ]);
      setLead(detailRes.lead);
      setTeam(teamRes.items);
      if (detailRes.lead.availableTransitions[0]) {
        setSelectedTransition(detailRes.lead.availableTransitions[0].toStageId);
      }
      // Auto mark-viewed on open active task
      const openTask = detailRes.lead.tasks.find((t) => !t.firstViewedAt && t.status === 'OPEN');
      if (openTask) {
        await markTaskViewed(openTask.id).catch(() => {});
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Müraciət yüklənmədi.', 'error');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const handleRevealPii = async () => {
    if (!lead) return;
    try {
      const pii = await revealCustomerPiiApi(lead.customer.id);
      setRevealedPii(pii);
      toast('Məxfi əlaqə məlumatı açıldı və audit jurnalına yazıldı.', 'info');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Bu əməliyyat üçün icazəniz yoxdur.', 'error');
    }
  };

  const handleAdvance = async () => {
    if (!lead) return;
    setAdvancing(true);
    try {
      await advanceLead(lead.id, {
        targetStageId: selectedTransition || undefined,
        outcome: outcome || undefined,
        lossReason: lossReason || undefined,
        fieldUpdates,
      });
      toast('Müraciət növbəti mərhələyə keçirildi.', 'success');
      setOutcome('');
      setLossReason('');
      setFieldUpdates({});
      void loadDetail();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Keçid xətası.', 'error');
    } finally {
      setAdvancing(false);
    }
  };

  const handleReassign = async () => {
    if (!lead || !newAssigneeId) return;
    try {
      await reassignLead(lead.id, newAssigneeId, reassignReason);
      toast('Məsul əməkdaş yeniləndi.', 'success');
      setReassignOpen(false);
      void loadDetail();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Yenidən təyin xətası.', 'error');
    }
  };

  const handleCompleteTask = async () => {
    if (!completeModalTask || !taskOutcome.trim()) {
      toast('Nəticəni daxil edin.', 'warning');
      return;
    }
    try {
      await completeTask(completeModalTask.id, {
        outcome: taskOutcome.trim(),
        workNote: taskWorkNote.trim(),
        comment: taskComment.trim(),
      });
      toast('Tapşırıq tamamlandı və vaxtlar dəyişməz qeydə alındı.', 'success');
      setCompleteModalTask(null);
      setTaskOutcome('');
      setTaskWorkNote('');
      setTaskComment('');
      void loadDetail();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Tapşırıq tamamlanmadı.', 'error');
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-52 w-full rounded-3xl" />
      </div>
    );
  }
  if (!lead) return null;

  const custName =
    [lead.customer.firstName, lead.customer.lastName].filter(Boolean).join(' ') ||
    lead.customer.companyName ||
    'Müştəri';

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link to="/crm/leads">
            <Button variant="ghost" size="sm">
              <ArrowLeft className="w-4 h-4" />
            </Button>
          </Link>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-2xl font-bold text-[var(--wo-text-primary)]">{lead.leadCode}</h1>
              <Badge tone={lead.status === 'WON' ? 'success' : lead.status === 'LOST' ? 'danger' : 'info'}>
                {lead.status}
              </Badge>
            </div>
            <p className="text-xs text-[var(--wo-text-muted)] mt-0.5">
              Kanal: <strong>{lead.channel.name}</strong> ({lead.category.name})
              {lead.journey ? ` • Yol: ${lead.journey.name} v${lead.journeyVersionNumber ?? 1}` : ''}
            </p>
          </div>
        </div>
        <Button variant="secondary" onClick={() => { setNewAssigneeId(lead.assignedUserId || ''); setReassignOpen(true); }}>
          <UserCheck className="w-4 h-4" /> Məsulu dəyiş
        </Button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Customer Card */}
        <GlassCard className="flex flex-col gap-3">
          <h2 className="text-sm font-bold text-[var(--wo-text-primary)]">Müştəri məlumatı</h2>
          <div className="text-base font-semibold text-[var(--wo-text-primary)]">{custName}</div>
          {lead.customer.companyName && (
            <div className="text-xs text-[var(--wo-text-muted)]">{lead.customer.companyName}</div>
          )}
          <div className="text-sm text-[var(--wo-text-secondary)]">
            Telefon: <strong className="font-mono">{revealedPii ? revealedPii.phone || '—' : lead.customer.phoneMasked || '—'}</strong>
          </div>
          <div className="text-sm text-[var(--wo-text-secondary)]">
            E-poçt: <strong className="font-mono">{revealedPii ? revealedPii.email || '—' : lead.customer.emailMasked || '—'}</strong>
          </div>
          {!revealedPii && (
            <Button variant="secondary" size="sm" onClick={() => void handleRevealPii()}>
              <Eye className="w-3.5 h-3.5" /> Əlaqəni aç (audit edilir)
            </Button>
          )}
          <div className="h-px bg-[var(--wo-glass-border)] my-1" />
          <div className="text-xs text-[var(--wo-text-muted)]">
            Məsul: <strong className="text-[var(--wo-text-primary)]">{lead.assignedUserName || 'Təyin edilməyib'}</strong>
          </div>
          <div className="text-xs text-[var(--wo-text-muted)]">
            Nəzarətçi: <strong className="text-[var(--wo-text-primary)]">{lead.supervisorUserName || '—'}</strong>
          </div>
          <div className="text-xs text-[var(--wo-text-muted)]">
            Məbləğ: <strong className="text-[var(--wo-text-primary)]">{lead.estimatedValue} {lead.currency}</strong>
          </div>
          {lead.summary && (
            <div className="text-xs p-3 rounded-xl glass-surface-subtle text-[var(--wo-text-secondary)]">
              {lead.summary}
            </div>
          )}
        </GlassCard>

        {/* Stage Advance */}
        <GlassCard className="lg:col-span-2 flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-[var(--wo-text-primary)]">
              Cari mərhələ: {lead.currentStage?.title || 'Yol bağlı deyil'}
            </h2>
            {lead.currentStage && (
              <Badge tone="neutral">SLA: {lead.currentStage.slaMinutes} dəq</Badge>
            )}
          </div>

          {lead.availableTransitions.length > 0 && lead.status !== 'WON' && lead.status !== 'LOST' && (
            <div className="p-4 rounded-2xl glass-surface-subtle flex flex-col gap-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-[var(--wo-text-secondary)] mb-1 block">
                    Növbəti mərhələ
                  </label>
                  <select
                    value={selectedTransition}
                    onChange={(e) => setSelectedTransition(e.target.value)}
                    className="w-full h-10 rounded-xl px-3 text-sm bg-white/70 dark:bg-black/30 border border-[var(--wo-glass-border)] text-[var(--wo-text-primary)]"
                  >
                    {lead.availableTransitions.map((t) => (
                      <option key={t.id} value={t.toStageId}>
                        {t.toStageTitle} {t.label ? `(${t.label})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <Input
                  label="Nəticə / Qeyd"
                  value={outcome}
                  onChange={(e) => setOutcome(e.target.value)}
                  placeholder={lead.currentStage?.outcomes?.[0] || 'Məs: Əlaqə saxlanıldı'}
                />
              </div>

              {(lead.currentStage?.requiredFields ?? []).length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {lead.currentStage!.requiredFields.map((fk) => (
                    <Input
                      key={fk}
                      label={`Məcburi sahə: ${fk}`}
                      value={fieldUpdates[fk] ?? String(lead.customFields[fk] ?? '')}
                      onChange={(e) =>
                        setFieldUpdates((p) => ({ ...p, [fk]: e.target.value }))
                      }
                    />
                  ))}
                </div>
              )}

              <Input
                label="İtirilmə səbəbi (yalnız İtirildi keçidi üçün)"
                value={lossReason}
                onChange={(e) => setLossReason(e.target.value)}
              />

              <div className="flex justify-end">
                <Button loading={advancing} onClick={() => void handleAdvance()}>
                  Mərhələni irəli apar
                </Button>
              </div>
            </div>
          )}

          {/* Tasks & Immutable SLA Timestamps */}
          <h3 className="text-sm font-bold text-[var(--wo-text-primary)] flex items-center gap-2">
            <Clock className="w-4 h-4 text-[#FF4E00]" /> İcra və vaxt qeydiyyatı (dəyişdirilə bilməz)
          </h3>
          <div className="flex flex-col gap-3">
            {lead.tasks.map((task) => (
              <div key={task.id} className="p-4 rounded-2xl border border-[var(--wo-glass-border)] glass-surface-subtle">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <div>
                    <div className="font-semibold text-sm text-[var(--wo-text-primary)]">{task.title}</div>
                    <div className="text-xs text-[var(--wo-text-muted)]">
                      İcraçı: {task.assignedUserName || '—'} • Son vaxt: {formatDateTimeAz(task.dueAt)}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {task.isEscalated && (
                      <Badge tone="danger">
                        <ShieldAlert className="w-3 h-3" /> Eskalasiya
                      </Badge>
                    )}
                    <Badge tone={task.status === 'COMPLETED' ? 'success' : 'warning'}>{task.status}</Badge>
                    {task.status !== 'COMPLETED' && (
                      <>
                        {!task.startedAt && (
                          <Button size="sm" variant="secondary" onClick={async () => { await startTask(task.id); void loadDetail(); }}>
                            <Play className="w-3.5 h-3.5" /> Başla
                          </Button>
                        )}
                        <Button size="sm" onClick={() => setCompleteModalTask(task)}>
                          <CheckCircle2 className="w-3.5 h-3.5" /> Tamamla
                        </Button>
                      </>
                    )}
                  </div>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-[11px] mt-2">
                  <div><span className="text-[var(--wo-text-muted)] block">Yaradılıb</span>{formatDateTimeAz(task.createdAt)}</div>
                  <div><span className="text-[var(--wo-text-muted)] block">Bildiriş</span>{formatDateTimeAz(task.notifiedAt)}</div>
                  <div><span className="text-[var(--wo-text-muted)] block">İlk görmə</span>{formatDateTimeAz(task.firstViewedAt)}</div>
                  <div><span className="text-[var(--wo-text-muted)] block">Başlama</span>{formatDateTimeAz(task.startedAt)}</div>
                  <div><span className="text-[var(--wo-text-muted)] block">Tamamlama</span>{formatDateTimeAz(task.completedAt)}</div>
                  <div><span className="text-[var(--wo-text-muted)] block">Reaksiya / İcra / Gecikmə</span><strong>{formatSecondsAz(task.reactionSeconds)} / {formatSecondsAz(task.executionSeconds)} / {formatSecondsAz(task.delaySeconds)}</strong></div>
                </div>
                {task.outcome && (
                  <div className="text-xs text-[var(--wo-text-secondary)] mt-2 pt-2 border-t border-[var(--wo-glass-border)]">
                    <strong>Nəticə:</strong> {task.outcome} {task.workNote ? `• ${task.workNote}` : ''} {task.comment ? `• ${task.comment}` : ''}
                  </div>
                )}
              </div>
            ))}
          </div>
        </GlassCard>
      </div>

      {/* Stage History */}
      <GlassCard>
        <h2 className="text-sm font-bold text-[var(--wo-text-primary)] mb-3">Mərhələ tarixçəsi</h2>
        <div className="flex flex-col gap-2">
          {lead.stageHistory.map((h) => (
            <div key={h.id} className="flex flex-wrap items-center justify-between gap-2 text-xs py-2 border-b border-[var(--wo-glass-border)] last:border-0">
              <span>
                {h.fromStageTitle ? `${h.fromStageTitle} → ` : ''}
                <strong>{h.toStageTitle}</strong>
                {h.outcome ? ` (${h.outcome})` : ''}
                {h.reason ? ` — ${h.reason}` : ''}
              </span>
              <span className="text-[var(--wo-text-muted)]">
                {h.changedByName || 'Sistem'} • {formatDateTimeAz(h.createdAt)}
              </span>
            </div>
          ))}
        </div>
      </GlassCard>

      <Modal
        open={reassignOpen}
        onClose={() => setReassignOpen(false)}
        title="Məsul əməkdaşı yenidən təyin et"
        footer={
          <>
            <Button variant="secondary" onClick={() => setReassignOpen(false)}>Ləğv et</Button>
            <Button onClick={() => void handleReassign()}>Təsdiqlə</Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <select
            value={newAssigneeId}
            onChange={(e) => setNewAssigneeId(e.target.value)}
            className="w-full h-10 rounded-xl px-3 text-sm glass-surface-subtle border border-[var(--wo-glass-border)] text-[var(--wo-text-primary)]"
          >
            <option value="">Əməkdaş seçin...</option>
            {team.map((u) => (
              <option key={u.id} value={u.id}>{u.fullName} ({u.title})</option>
            ))}
          </select>
          <Input
            label="Səbəb"
            value={reassignReason}
            onChange={(e) => setReassignReason(e.target.value)}
          />
        </div>
      </Modal>

      <Modal
        open={Boolean(completeModalTask)}
        onClose={() => setCompleteModalTask(null)}
        title="Tapşırığı tamamla"
        footer={
          <>
            <Button variant="secondary" onClick={() => setCompleteModalTask(null)}>Ləğv et</Button>
            <Button onClick={() => void handleCompleteTask()}>Tamamla</Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <Input
            label="Nəticə *"
            value={taskOutcome}
            onChange={(e) => setTaskOutcome(e.target.value)}
            placeholder="Məs: Zəng edildi, görüş təyin olundu"
          />
          <Input
            label="Görülən iş"
            value={taskWorkNote}
            onChange={(e) => setTaskWorkNote(e.target.value)}
          />
          <Input
            label="Şərh"
            value={taskComment}
            onChange={(e) => setTaskComment(e.target.value)}
          />
        </div>
      </Modal>
    </div>
  );
}
