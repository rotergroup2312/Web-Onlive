import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Plus,
  Rocket,
  Save,
  ShieldCheck,
  Trash2,
  Zap,
} from 'lucide-react';
import {
  Badge,
  Button,
  GlassCard,
  Input,
  Skeleton,
  toast,
} from '../../../components/ui';
import {
  ensureJourneyDraft,
  fetchJourneyDetail,
  fetchTeamMembers,
  publishJourneyApi,
  saveJourneyDraftApi,
  validateJourneyApi,
} from '../services/crmApi';
import type {
  CrmAutomationRuleDto,
  CrmJourneyDetailDto,
  CrmJourneyStageDto,
  CrmJourneyTransitionDto,
  CrmTeamMember,
} from '../types';

const NODE_W = 200;
const NODE_H = 78;

const STAGE_TYPE_COLORS: Record<string, string> = {
  START: 'border-sky-500/60 bg-sky-500/10',
  STEP: 'border-[var(--wo-glass-border-strong)] bg-white/80 dark:bg-zinc-900/80',
  DECISION: 'border-amber-500/60 bg-amber-500/10',
  WON: 'border-emerald-500/60 bg-emerald-500/10',
  LOST: 'border-red-500/60 bg-red-500/10',
};

export default function CrmJourneyBuilderPage() {
  const { id } = useParams<{ id: string }>();
  const canvasRef = useRef<HTMLDivElement | null>(null);

  const [loading, setLoading] = useState(true);
  const [journey, setJourney] = useState<CrmJourneyDetailDto | null>(null);
  const [team, setTeam] = useState<CrmTeamMember[]>([]);

  const [stages, setStages] = useState<CrmJourneyStageDto[]>([]);
  const [transitions, setTransitions] = useState<CrmJourneyTransitionDto[]>([]);
  const [automations, setAutomations] = useState<CrmAutomationRuleDto[]>([]);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'stage' | 'edges' | 'auto'>('stage');

  const [validationErrors, setValidationErrors] = useState<
    Array<{ code: string; message: string; stageId?: string }>
  >([]);
  const [validationOk, setValidationOk] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);

  const [dragState, setDragState] = useState<{
    stageKey: string;
    offsetX: number;
    offsetY: number;
  } | null>(null);

  const loadJourney = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    try {
      const [jRes, tRes] = await Promise.all([fetchJourneyDetail(id), fetchTeamMembers()]);
      setJourney(jRes.journey);
      setTeam(tRes.items);

      let workingVer =
        jRes.journey.versions.find((v) => v.status === 'DRAFT') ?? jRes.journey.versions[0];
      if (!jRes.journey.versions.find((v) => v.status === 'DRAFT') && workingVer) {
        await ensureJourneyDraft(id, workingVer.id);
        const refreshed = await fetchJourneyDetail(id);
        setJourney(refreshed.journey);
        workingVer =
          refreshed.journey.versions.find((v) => v.status === 'DRAFT') ??
          refreshed.journey.versions[0];
      }

      if (workingVer) {
        setStages(workingVer.stages);
        setTransitions(workingVer.transitions);
        setAutomations(workingVer.automationRules);
        setValidationErrors(workingVer.validationErrors ?? []);
        if (workingVer.stages[0]) setSelectedKey(workingVer.stages[0].stageKey);
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Yol yüklənmədi.', 'error');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void loadJourney();
  }, [loadJourney]);

  // Pointer drag handling
  useEffect(() => {
    if (!dragState) return;
    const onMove = (e: PointerEvent) => {
      const rect = canvasRef.current?.getBoundingClientRect();
      if (!rect) return;
      const x = Math.max(12, Math.round(e.clientX - rect.left - dragState.offsetX));
      const y = Math.max(12, Math.round(e.clientY - rect.top - dragState.offsetY));
      setStages((prev) =>
        prev.map((s) =>
          s.stageKey === dragState.stageKey ? { ...s, positionX: x, positionY: y } : s
        )
      );
    };
    const onUp = () => setDragState(null);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [dragState]);

  const addStage = (stageType: CrmJourneyStageDto['stageType']) => {
    const idx = stages.length + 1;
    const key = `${stageType.toLowerCase()}_${Date.now().toString(36)}`;
    const newStage: CrmJourneyStageDto = {
      stageKey: key,
      title:
        stageType === 'WON'
          ? 'Uğurlu (Satış)'
          : stageType === 'LOST'
          ? 'İtirildi'
          : stageType === 'DECISION'
          ? `Qərar ${idx}`
          : `Mərhələ ${idx}`,
      stageType,
      assigneeType: 'CHANNEL_RULE',
      assigneeRefId: null,
      slaMinutes: stageType === 'WON' || stageType === 'LOST' ? 0 : 60,
      requiredFields: [],
      outcomes: [],
      positionX: 80 + ((stages.length % 3) * 240),
      positionY: 80 + Math.floor(stages.length / 3) * 140,
      sortOrder: stages.length,
    };
    setStages((p) => [...p, newStage]);
    setSelectedKey(key);
    setActiveTab('stage');
  };

  const removeSelectedStage = () => {
    if (!selectedKey) return;
    setStages((p) => p.filter((s) => s.stageKey !== selectedKey));
    setTransitions((p) =>
      p.filter((t) => t.fromStageKey !== selectedKey && t.toStageKey !== selectedKey)
    );
    setAutomations((p) => p.filter((a) => a.stageKey !== selectedKey));
    setSelectedKey(null);
  };

  const handleSaveDraft = async () => {
    if (!id) return;
    setSaving(true);
    try {
      const res = await saveJourneyDraftApi(id, {
        stages,
        transitions,
        automationRules: automations,
      });
      setJourney(res.journey);
      setValidationErrors(res.validation.errors);
      setValidationOk(res.validation.valid);
      toast(
        res.validation.valid
          ? 'Qaralama saxlanıldı və validasiyadan keçdi.'
          : `Qaralama saxlanıldı (${res.validation.errors.length} xəta aşkarlandı).`,
        res.validation.valid ? 'success' : 'warning'
      );
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Qaralama saxlanılmadı.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleValidate = async () => {
    if (!id) return;
    try {
      await saveJourneyDraftApi(id, { stages, transitions, automationRules: automations });
      const res = await validateJourneyApi(id);
      setValidationErrors(res.errors);
      setValidationOk(res.valid);
      toast(
        res.valid
          ? 'Yol tam düzgündür — aktivləşdirməyə hazırdır.'
          : `${res.errors.length} validasiya xətası var.`,
        res.valid ? 'success' : 'error'
      );
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Yoxlama xətası.', 'error');
    }
  };

  const handlePublish = async () => {
    if (!id) return;
    setSaving(true);
    try {
      await saveJourneyDraftApi(id, { stages, transitions, automationRules: automations });
      const res = await publishJourneyApi(id);
      setJourney(res.journey);
      setValidationErrors([]);
      setValidationOk(true);
      toast('Müştəri yolu aktivləşdirildi! Köhnə müraciətlər öz versiyasında qorunur.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Aktivləşdirmə mümkün olmadı.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const selectedStage = stages.find((s) => s.stageKey === selectedKey) ?? null;

  if (loading) {
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-96 w-full rounded-3xl" />
      </div>
    );
  }
  if (!journey) return null;

  const canvasWidth = Math.max(820, ...stages.map((s) => s.positionX + NODE_W + 80));
  const canvasHeight = Math.max(460, ...stages.map((s) => s.positionY + NODE_H + 80));

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link to="/crm/journeys">
            <Button variant="ghost" size="sm">
              <ArrowLeft className="w-4 h-4" />
            </Button>
          </Link>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-[var(--wo-text-primary)]">
              {journey.name}
            </h1>
            <p className="text-xs text-[var(--wo-text-muted)]">
              Blokları sürüşdürün, keçidlər və Trigger → Şərt → Əməliyyat avtomatlaşdırmaları qurun.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" onClick={() => void handleValidate()}>
            <ShieldCheck className="w-4 h-4" /> Yoxla
          </Button>
          <Button variant="secondary" size="sm" loading={saving} onClick={() => void handleSaveDraft()}>
            <Save className="w-4 h-4" /> Qaralamanı saxla
          </Button>
          <Button size="sm" loading={saving} onClick={() => void handlePublish()}>
            <Rocket className="w-4 h-4" /> Aktivləşdir
          </Button>
        </div>
      </div>

      {/* Validation Banner */}
      {validationErrors.length > 0 && (
        <GlassCard className="border border-red-500/40 bg-red-500/10 py-3">
          <div className="flex items-start gap-2 text-xs text-red-700 dark:text-red-300">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="flex flex-col gap-1">
              <strong>Aktivləşdirmədən əvvəl aşağıdakı xətalar düzəldilməlidir:</strong>
              {validationErrors.map((err, i) => (
                <div key={i}>• {err.message}</div>
              ))}
            </div>
          </div>
        </GlassCard>
      )}
      {validationOk && validationErrors.length === 0 && (
        <GlassCard className="border border-emerald-500/40 bg-emerald-500/10 py-2.5">
          <div className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-300">
            <CheckCircle2 className="w-4 h-4" />
            <span>Dövr və nəticəsiz mərhələ aşkarlanmadı — yol aktivləşdirməyə hazırdır.</span>
          </div>
        </GlassCard>
      )}

      {/* Stage Palette */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold text-[var(--wo-text-muted)] mr-1">Mərhələ əlavə et:</span>
        <Button size="sm" variant="secondary" onClick={() => addStage('STEP')}>
          <Plus className="w-3.5 h-3.5" /> Addım
        </Button>
        <Button size="sm" variant="secondary" onClick={() => addStage('DECISION')}>
          <Plus className="w-3.5 h-3.5" /> Qərar
        </Button>
        <Button size="sm" variant="secondary" onClick={() => addStage('WON')}>
          <Plus className="w-3.5 h-3.5" /> Uğurlu (WON)
        </Button>
        <Button size="sm" variant="secondary" onClick={() => addStage('LOST')}>
          <Plus className="w-3.5 h-3.5" /> İtirildi (LOST)
        </Button>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 items-start">
        {/* Visual Drag-and-Drop Canvas */}
        <GlassCard className="xl:col-span-2 p-0 overflow-auto">
          <div
            ref={canvasRef}
            className="relative select-none"
            style={{
              width: canvasWidth,
              height: canvasHeight,
              backgroundImage:
                'radial-gradient(circle, rgba(148,163,184,0.28) 1px, transparent 1px)',
              backgroundSize: '20px 20px',
            }}
          >
            {/* SVG Cubic Bezier Edges */}
            <svg
              className="absolute inset-0 pointer-events-none"
              width={canvasWidth}
              height={canvasHeight}
            >
              <defs>
                <marker
                  id="crm-arrow"
                  markerWidth="10"
                  markerHeight="10"
                  refX="8"
                  refY="3"
                  orient="auto"
                >
                  <path d="M0,0 L0,6 L9,3 z" fill="#FF4E00" />
                </marker>
              </defs>
              {transitions.map((edge, idx) => {
                const from = stages.find((s) => s.stageKey === edge.fromStageKey);
                const to = stages.find((s) => s.stageKey === edge.toStageKey);
                if (!from || !to) return null;
                const x1 = from.positionX + NODE_W;
                const y1 = from.positionY + NODE_H / 2;
                const x2 = to.positionX;
                const y2 = to.positionY + NODE_H / 2;
                const dx = Math.max(60, Math.abs(x2 - x1) * 0.5);
                const d = `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
                const mx = (x1 + x2) / 2;
                const my = (y1 + y2) / 2 - 8;
                return (
                  <g key={idx}>
                    <path
                      d={d}
                      fill="none"
                      stroke="#FF4E00"
                      strokeWidth="2.2"
                      strokeOpacity="0.85"
                      markerEnd="url(#crm-arrow)"
                    />
                    {edge.label && (
                      <text
                        x={mx}
                        y={my}
                        textAnchor="middle"
                        fontSize="11"
                        fontWeight="600"
                        fill="#FF4E00"
                      >
                        {edge.label}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>

            {/* Draggable Stage Nodes */}
            {stages.map((stage) => {
              const selected = stage.stageKey === selectedKey;
              return (
                <div
                  key={stage.stageKey}
                  onPointerDown={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    setSelectedKey(stage.stageKey);
                    setActiveTab('stage');
                    setDragState({
                      stageKey: stage.stageKey,
                      offsetX: e.clientX - rect.left,
                      offsetY: e.clientY - rect.top,
                    });
                  }}
                  style={{
                    left: stage.positionX,
                    top: stage.positionY,
                    width: NODE_W,
                    height: NODE_H,
                  }}
                  className={`absolute rounded-2xl border-2 px-3.5 py-2.5 cursor-grab active:cursor-grabbing shadow-md transition-shadow ${
                    STAGE_TYPE_COLORS[stage.stageType] || STAGE_TYPE_COLORS.STEP
                  } ${selected ? 'ring-2 ring-[#FF4E00] shadow-xl' : ''}`}
                >
                  <div className="flex items-center justify-between gap-1 mb-1">
                    <Badge tone={stage.stageType === 'WON' ? 'success' : stage.stageType === 'LOST' ? 'danger' : stage.stageType === 'START' ? 'info' : 'neutral'}>
                      {stage.stageType}
                    </Badge>
                    {stage.slaMinutes > 0 && (
                      <span className="text-[10px] font-semibold text-[var(--wo-text-muted)]">
                        {stage.slaMinutes} dəq
                      </span>
                    )}
                  </div>
                  <div className="text-xs font-bold text-[var(--wo-text-primary)] truncate">
                    {stage.title}
                  </div>
                </div>
              );
            })}
          </div>
        </GlassCard>

        {/* Right Inspector Panel */}
        <GlassCard className="flex flex-col gap-4">
          <div className="flex gap-1.5 border-b border-[var(--wo-glass-border)] pb-3">
            {([
              ['stage', 'Mərhələ'],
              ['edges', 'Keçidlər'],
              ['auto', 'Avtomatlaşdırma'],
            ] as const).map(([key, label]) => (
              <Button
                key={key}
                size="sm"
                variant={activeTab === key ? 'primary' : 'ghost'}
                onClick={() => setActiveTab(key)}
              >
                {label}
              </Button>
            ))}
          </div>

          {activeTab === 'stage' && (
            selectedStage ? (
              <div className="flex flex-col gap-3">
                <Input
                  label="Mərhələ adı"
                  value={selectedStage.title}
                  onChange={(e) =>
                    setStages((p) =>
                      p.map((s) =>
                        s.stageKey === selectedStage.stageKey ? { ...s, title: e.target.value } : s
                      )
                    )
                  }
                />
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-xs font-semibold text-[var(--wo-text-secondary)] mb-1 block">Növ</label>
                    <select
                      value={selectedStage.stageType}
                      onChange={(e) =>
                        setStages((p) =>
                          p.map((s) =>
                            s.stageKey === selectedStage.stageKey
                              ? { ...s, stageType: e.target.value as CrmJourneyStageDto['stageType'] }
                              : s
                          )
                        )
                      }
                      className="w-full h-10 rounded-xl px-2 text-xs glass-surface-subtle border border-[var(--wo-glass-border)] text-[var(--wo-text-primary)]"
                    >
                      <option value="START">START</option>
                      <option value="STEP">STEP</option>
                      <option value="DECISION">DECISION</option>
                      <option value="WON">WON</option>
                      <option value="LOST">LOST</option>
                    </select>
                  </div>
                  <Input
                    label="SLA (dəqiqə)"
                    type="number"
                    value={String(selectedStage.slaMinutes)}
                    onChange={(e) =>
                      setStages((p) =>
                        p.map((s) =>
                          s.stageKey === selectedStage.stageKey
                            ? { ...s, slaMinutes: Number(e.target.value) || 0 }
                            : s
                        )
                      )
                    }
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[var(--wo-text-secondary)] mb-1 block">Məsul təyinatı</label>
                  <select
                    value={selectedStage.assigneeType}
                    onChange={(e) =>
                      setStages((p) =>
                        p.map((s) =>
                          s.stageKey === selectedStage.stageKey
                            ? { ...s, assigneeType: e.target.value }
                            : s
                        )
                      )
                    }
                    className="w-full h-10 rounded-xl px-2 text-xs glass-surface-subtle border border-[var(--wo-glass-border)] text-[var(--wo-text-primary)]"
                  >
                    <option value="CHANNEL_RULE">Kanal qaydasına görə</option>
                    <option value="FIXED_USER">Sabit əməkdaş</option>
                  </select>
                </div>
                {selectedStage.assigneeType === 'FIXED_USER' && (
                  <select
                    value={selectedStage.assigneeRefId || ''}
                    onChange={(e) =>
                      setStages((p) =>
                        p.map((s) =>
                          s.stageKey === selectedStage.stageKey
                            ? { ...s, assigneeRefId: e.target.value || null }
                            : s
                        )
                      )
                    }
                    className="w-full h-10 rounded-xl px-2 text-xs glass-surface-subtle border border-[var(--wo-glass-border)] text-[var(--wo-text-primary)]"
                  >
                    <option value="">Əməkdaş seç...</option>
                    {team.map((u) => (
                      <option key={u.id} value={u.id}>{u.fullName}</option>
                    ))}
                  </select>
                )}
                <Input
                  label="Məcburi sahələr (vergüllə)"
                  value={selectedStage.requiredFields.join(', ')}
                  onChange={(e) =>
                    setStages((p) =>
                      p.map((s) =>
                        s.stageKey === selectedStage.stageKey
                          ? {
                              ...s,
                              requiredFields: e.target.value
                                .split(',')
                                .map((x) => x.trim())
                                .filter(Boolean),
                            }
                          : s
                      )
                    )
                  }
                />
                <Input
                  label="Mümkün nəticələr (vergüllə)"
                  value={selectedStage.outcomes.join(', ')}
                  onChange={(e) =>
                    setStages((p) =>
                      p.map((s) =>
                        s.stageKey === selectedStage.stageKey
                          ? {
                              ...s,
                              outcomes: e.target.value
                                .split(',')
                                .map((x) => x.trim())
                                .filter(Boolean),
                            }
                          : s
                      )
                    )
                  }
                />
                <Button variant="danger" size="sm" onClick={removeSelectedStage}>
                  <Trash2 className="w-3.5 h-3.5" /> Mərhələni sil
                </Button>
              </div>
            ) : (
              <p className="text-xs text-[var(--wo-text-muted)]">
                Redaktə üçün kanvas üzərində mərhələ seçin.
              </p>
            )
          )}

          {activeTab === 'edges' && (
            <div className="flex flex-col gap-3">
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  if (stages.length < 2) return;
                  setTransitions((p) => [
                    ...p,
                    {
                      fromStageKey: stages[0].stageKey,
                      toStageKey: stages[1].stageKey,
                      label: 'Növbəti',
                      outcomeMatch: '',
                      conditionJson: '{}',
                      priority: p.length,
                    },
                  ]);
                }}
              >
                <Plus className="w-3.5 h-3.5" /> Yeni keçid əlavə et
              </Button>
              {transitions.map((edge, idx) => (
                <div key={idx} className="p-3 rounded-xl glass-surface-subtle flex flex-col gap-2 text-xs">
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={edge.fromStageKey}
                      onChange={(e) =>
                        setTransitions((p) =>
                          p.map((t, i) => (i === idx ? { ...t, fromStageKey: e.target.value } : t))
                        )
                      }
                      className="h-9 rounded-lg px-2 bg-white/70 dark:bg-black/30 border border-[var(--wo-glass-border)]"
                    >
                      {stages.map((s) => (
                        <option key={s.stageKey} value={s.stageKey}>{s.title}</option>
                      ))}
                    </select>
                    <select
                      value={edge.toStageKey}
                      onChange={(e) =>
                        setTransitions((p) =>
                          p.map((t, i) => (i === idx ? { ...t, toStageKey: e.target.value } : t))
                        )
                      }
                      className="h-9 rounded-lg px-2 bg-white/70 dark:bg-black/30 border border-[var(--wo-glass-border)]"
                    >
                      {stages.map((s) => (
                        <option key={s.stageKey} value={s.stageKey}>{s.title}</option>
                      ))}
                    </select>
                  </div>
                  <Input
                    placeholder="Etiket (məs: Təklif göndərildi)"
                    value={edge.label}
                    onChange={(e) =>
                      setTransitions((p) =>
                        p.map((t, i) => (i === idx ? { ...t, label: e.target.value } : t))
                      )
                    }
                  />
                  <Input
                    placeholder='Şərt JSON (məs: {"estimatedValue":{"gte":1000}})'
                    value={edge.conditionJson}
                    onChange={(e) =>
                      setTransitions((p) =>
                        p.map((t, i) => (i === idx ? { ...t, conditionJson: e.target.value } : t))
                      )
                    }
                  />
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setTransitions((p) => p.filter((_, i) => i !== idx))}
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Sil
                  </Button>
                </div>
              ))}
            </div>
          )}

          {activeTab === 'auto' && (
            <div className="flex flex-col gap-3">
              <Button
                size="sm"
                variant="secondary"
                onClick={() =>
                  setAutomations((p) => [
                    ...p,
                    {
                      stageKey: selectedKey,
                      name: 'Yeni avtomatlaşdırma',
                      triggerEvent: 'ON_LEAD_CREATED',
                      conditionJson: '{}',
                      actionType: 'CREATE_TASK',
                      actionConfigJson: '{"title":"Geri zəng et","dueMinutes":30}',
                      isActive: true,
                      sortOrder: p.length,
                    },
                  ])
                }
              >
                <Zap className="w-3.5 h-3.5" /> Qayda əlavə et
              </Button>
              {automations.map((rule, idx) => (
                <div key={idx} className="p-3 rounded-xl glass-surface-subtle flex flex-col gap-2 text-xs">
                  <Input
                    placeholder="Qayda adı"
                    value={rule.name}
                    onChange={(e) =>
                      setAutomations((p) =>
                        p.map((r, i) => (i === idx ? { ...r, name: e.target.value } : r))
                      )
                    }
                  />
                  <select
                    value={rule.triggerEvent}
                    onChange={(e) =>
                      setAutomations((p) =>
                        p.map((r, i) => (i === idx ? { ...r, triggerEvent: e.target.value } : r))
                      )
                    }
                    className="h-9 rounded-lg px-2 bg-white/70 dark:bg-black/30 border border-[var(--wo-glass-border)]"
                  >
                    <option value="ON_LEAD_CREATED">Trigger: Müraciət yarandıqda</option>
                    <option value="ON_STAGE_ENTER">Trigger: Mərhələyə daxil olduqda</option>
                    <option value="ON_TASK_OVERDUE">Trigger: Gecikmə olduqda</option>
                  </select>
                  <select
                    value={rule.actionType}
                    onChange={(e) =>
                      setAutomations((p) =>
                        p.map((r, i) => (i === idx ? { ...r, actionType: e.target.value } : r))
                      )
                    }
                    className="h-9 rounded-lg px-2 bg-white/70 dark:bg-black/30 border border-[var(--wo-glass-border)]"
                  >
                    <option value="CREATE_TASK">Əməliyyat: Tapşırıq yarat</option>
                    <option value="SEND_NOTIFICATION">Əməliyyat: Bildiriş göndər</option>
                    <option value="ASSIGN_USER">Əməliyyat: Məsul təyin et</option>
                    <option value="CHANGE_STATUS">Əməliyyat: Status dəyiş</option>
                    <option value="ESCALATE_SUPERVISOR">Əməliyyat: Rəhbərə eskalasiya</option>
                  </select>
                  <Input
                    placeholder="Şərt JSON"
                    value={rule.conditionJson}
                    onChange={(e) =>
                      setAutomations((p) =>
                        p.map((r, i) => (i === idx ? { ...r, conditionJson: e.target.value } : r))
                      )
                    }
                  />
                  <Input
                    placeholder="Əməliyyat JSON"
                    value={rule.actionConfigJson}
                    onChange={(e) =>
                      setAutomations((p) =>
                        p.map((r, i) => (i === idx ? { ...r, actionConfigJson: e.target.value } : r))
                      )
                    }
                  />
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setAutomations((p) => p.filter((_, i) => i !== idx))}
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Sil
                  </Button>
                </div>
              ))}
            </div>
          )}
        </GlassCard>
      </div>
    </div>
  );
}
